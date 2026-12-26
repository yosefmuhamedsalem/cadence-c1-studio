/**
 * ============================================================================
 * Cadence — C1 Speaking Studio | Google Sheets Sync Backend
 * ============================================================================
 * HOW TO DEPLOY (takes ~2 minutes):
 * 1. Create a new Google Sheet (e.g., "Cadence C1 Speaking Data").
 * 2. Open Extensions -> Apps Script.
 * 3. Delete any code in Code.gs and paste this entire file.
 * 4. Click Deploy -> New deployment -> Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone (keep the URL private to your own devices)
 * 5. Copy the Web App URL and paste it into Cadence -> Settings -> Google Sheets Sync.
 *
 * NOTE: The first request automatically creates 4 formatted tabs:
 *       Sessions | ErrorPatterns | Vocabulary | QuizLogs
 * ============================================================================
 */

var TAB_SESSIONS = 'Sessions';
var TAB_PATTERNS = 'ErrorPatterns';
var TAB_VOCAB = 'Vocabulary';
var TAB_QUIZ = 'QuizLogs';

function ensureSheets_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var specs = [
    { name: TAB_SESSIONS, headers: ['id', 'sessionNumber', 'createdAt', 'mode', 'persona', 'topicLabel', 'diagnosticStep', 'durationSec', 'cefrLevel', 'overallScore', 'grammar', 'fluency', 'vocabulary', 'pronunciation', 'coherence', 'mistakesCount', 'jsonPayload'] },
    { name: TAB_PATTERNS, headers: ['id', 'name', 'category', 'severity', 'count', 'advice', 'lastSeenAt'] },
    { name: TAB_VOCAB, headers: ['id', 'term', 'definition', 'example', 'sessionNumber', 'createdAt', 'correctCount', 'nextReviewAt'] },
    { name: TAB_QUIZ, headers: ['id', 'createdAt', 'score', 'total', 'sourceSummary'] }
  ];
  specs.forEach(function (spec) {
    var sheet = ss.getSheetByName(spec.name);
    if (!sheet) {
      sheet = ss.insertSheet(spec.name);
      sheet.appendRow(spec.headers);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, spec.headers.length)
        .setFontWeight('bold')
        .setBackground('#0F5C4D')
        .setFontColor('#FFFFFF');
    }
  });
  return ss;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function upsertRowsById_(sheet, headers, records, rowBuilder) {
  if (!records || !records.length) return 0;
  var data = sheet.getDataRange().getValues();
  var rowIndexById = {};
  for (var i = 1; i < data.length; i++) {
    var id = String(data[i][0] || '');
    if (id) rowIndexById[id] = i + 1;
  }

  var toAppend = [];
  records.forEach(function (rec) {
    var row = rowBuilder(rec);
    var id = String(row[0]);
    if (rowIndexById[id]) {
      sheet.getRange(rowIndexById[id], 1, 1, headers.length).setValues([row]);
    } else {
      toAppend.push(row);
    }
  });

  if (toAppend.length) {
    var startRow = sheet.getLastRow() + 1;
    sheet.getRange(startRow, 1, toAppend.length, headers.length).setValues(toAppend);
  }
  return records.length;
}

function buildSessionRow_(s) {
  var r = s.report || {};
  var sc = r.scores || {};
  return [
    s.id,
    s.sessionNumber || 1,
    s.createdAt || new Date().toISOString(),
    s.mode || 'normal',
    s.persona || 'coach',
    s.topicLabel || '',
    s.diagnosticLabel || '',
    s.durationSec || 0,
    r.cefrLevel || '',
    r.overallScore || 0,
    sc.grammar || 0,
    sc.fluency || 0,
    sc.vocabulary || 0,
    sc.pronunciation || 0,
    sc.coherence || 0,
    (r.mistakes || []).length,
    JSON.stringify(s)
  ];
}

function buildPatternRow_(p) {
  return [
    p.id,
    p.name || '',
    p.category || '',
    p.severity || 'medium',
    p.count || 1,
    p.advice || '',
    p.lastSeenAt || new Date().toISOString()
  ];
}

function buildVocabRow_(v) {
  return [
    v.id,
    v.term || '',
    v.definition || '',
    v.example || '',
    v.sessionNumber || 1,
    v.createdAt || new Date().toISOString(),
    v.correctCount || 0,
    v.nextReviewAt || 0
  ];
}

function buildQuizRow_(q) {
  return [
    q.id,
    q.createdAt || new Date().toISOString(),
    q.score || 0,
    q.total || 0,
    q.sourceSummary || ''
  ];
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var payload = JSON.parse(e.postData.contents || '{}');
    var ss = ensureSheets_();
    var action = payload.action || 'syncAll';

    if (action === 'upsertSession' && payload.session) {
      upsertRowsById_(ss.getSheetByName(TAB_SESSIONS), new Array(17), [payload.session], buildSessionRow_);
      if (payload.patterns) {
        upsertRowsById_(ss.getSheetByName(TAB_PATTERNS), new Array(7), payload.patterns, buildPatternRow_);
      }
      if (payload.vocab) {
        upsertRowsById_(ss.getSheetByName(TAB_VOCAB), new Array(8), payload.vocab, buildVocabRow_);
      }
      return jsonOut_({ ok: true, synced: 'session' });
    }

    if (action === 'syncAll') {
      var counts = {
        sessions: upsertRowsById_(ss.getSheetByName(TAB_SESSIONS), new Array(17), payload.sessions || [], buildSessionRow_),
        patterns: upsertRowsById_(ss.getSheetByName(TAB_PATTERNS), new Array(7), payload.patterns || [], buildPatternRow_),
        vocab: upsertRowsById_(ss.getSheetByName(TAB_VOCAB), new Array(8), payload.vocab || [], buildVocabRow_),
        quizLogs: upsertRowsById_(ss.getSheetByName(TAB_QUIZ), new Array(5), payload.quizLogs || [], buildQuizRow_)
      };
      return jsonOut_({ ok: true, counts: counts });
    }

    return jsonOut_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function readSheetObjects_(sheet, mapFn) {
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    var item = mapFn(values[i]);
    if (item) out.push(item);
  }
  return out;
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'ping';
    var ss = ensureSheets_();

    if (action === 'ping') {
      return jsonOut_({ ok: true, app: 'Cadence C1 Sync', status: 'ready' });
    }

    if (action === 'pull') {
      var sessions = readSheetObjects_(ss.getSheetByName(TAB_SESSIONS), function (row) {
        try {
          return JSON.parse(String(row[16] || '{}'));
        } catch (err) {
          return null;
        }
      });
      var patterns = readSheetObjects_(ss.getSheetByName(TAB_PATTERNS), function (row) {
        return {
          id: String(row[0]),
          name: String(row[1]),
          category: String(row[2]),
          severity: String(row[3] || 'medium'),
          count: Number(row[4]) || 1,
          advice: String(row[5] || ''),
          lastSeenAt: String(row[6] || '')
        };
      });
      var vocab = readSheetObjects_(ss.getSheetByName(TAB_VOCAB), function (row) {
        return {
          id: String(row[0]),
          term: String(row[1]),
          definition: String(row[2]),
          example: String(row[3]),
          sessionNumber: Number(row[4]) || 1,
          createdAt: String(row[5] || ''),
          correctCount: Number(row[6]) || 0,
          nextReviewAt: Number(row[7]) || 0
        };
      });
      var quizLogs = readSheetObjects_(ss.getSheetByName(TAB_QUIZ), function (row) {
        return {
          id: String(row[0]),
          createdAt: String(row[1] || ''),
          score: Number(row[2]) || 0,
          total: Number(row[3]) || 0,
          sourceSummary: String(row[4] || '')
        };
      });
      return jsonOut_({ ok: true, sessions: sessions, patterns: patterns, vocab: vocab, quizLogs: quizLogs });
    }

    return jsonOut_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}
