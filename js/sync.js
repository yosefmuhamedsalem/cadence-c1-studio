/* ============================================================================
   Google Sheets Cloud Sync Client (via Google Apps Script Web App)
   Uses text/plain POST to avoid CORS preflight failures on GAS Web Apps.
   Audio clips stay local in IndexedDB; Sheets syncs all text/stats/reports.
   ============================================================================ */

export async function pushToSheets(syncUrl, payload) {
  if (!syncUrl || !syncUrl.startsWith('https://script.google.com/')) {
    return { skipped: true, reason: 'No valid Apps Script URL configured' };
  }
  const res = await fetch(syncUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    throw new Error(`Sync HTTP ${res.status}`);
  }
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || 'Apps Script returned an error');
  }
  return json;
}

export async function pullFromSheets(syncUrl) {
  if (!syncUrl || !syncUrl.startsWith('https://script.google.com/')) {
    throw new Error('Please enter a valid Google Apps Script Web App URL in Settings.');
  }
  const sep = syncUrl.includes('?') ? '&' : '?';
  const res = await fetch(`${syncUrl}${sep}action=pull&t=${Date.now()}`, {
    method: 'GET'
  });
  if (!res.ok) {
    throw new Error(`Pull HTTP ${res.status}`);
  }
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || 'Failed to pull data from Google Sheets');
  }
  return json;
}

export async function syncSessionRecord(syncUrl, session, patterns, vocab) {
  return pushToSheets(syncUrl, {
    action: 'upsertSession',
    session: {
      ...session,
      // Guard against oversized transcripts in single spreadsheet cells
      transcript: (session.transcript || []).slice(-120)
    },
    patterns,
    vocab
  });
}

export async function syncAllRecords(syncUrl, { sessions, patterns, vocab, quizLogs }) {
  return pushToSheets(syncUrl, {
    action: 'syncAll',
    sessions,
    patterns,
    vocab,
    quizLogs
  });
}
