/* ============================================================================
   Cadence — Main Application Controller
   English-Only Immersion · American Accent · 80% Speaking Pace
   Tablet-First PWA + Gemini Live API + PDF Reports + Google Sheets Sync
   ============================================================================ */

import {
  DEFAULT_SETTINGS,
  PREBUILT_VOICES,
  DIAGNOSTIC_SESSIONS,
  SESSION_MODES,
  PERSONAS,
  TOPICS,
  buildLiveSystemInstruction
} from './config.js';
import { db } from './db.js';
import { syncSessionRecord, syncAllRecords, pullFromSheets } from './sync.js';
import { GeminiLiveEngine } from './gemini-live.js';
import { generateSessionReport } from './report-engine.js';
import { downloadReportPDF } from './pdf-export.js';
import { renderTrendChartSVG, renderSkillsRadarBarSVG } from './charts.js';
import { buildRecallQuizQueue, countDueRecallItems } from './quiz.js';

/* ---------- App State ---------- */
const state = {
  view: 'studio',
  progressTab: 'overview',
  settings: { ...DEFAULT_SETTINGS },
  sessions: [],
  patterns: [],
  vocab: [],
  samples: [],
  quizLogs: [],

  // Pre-session selections
  setup: {
    useDiagnostic: true,
    diagnosticStep: 1,
    mode: 'normal',
    persona: 'coach',
    topicId: 'daily-life',
    customTopic: '',
    interactionMode: 'ptt'
  },

  // Selected report inside Reports view
  activeReportId: null,
  reportFilter: 'all',

  // Quiz runtime state
  quiz: {
    queue: [],
    index: 0,
    score: 0,
    answered: null,
    finished: false
  },

  // Live call runtime state
  live: {
    engine: null,
    active: false,
    startedAt: 0,
    timerId: null,
    rafId: null,
    meta: null,
    transcriptShown: false,
    sampleUrls: new Map()
  }
};

/* ---------- Utilities ---------- */
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function uid(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric'
  });
}

function fmtTimer(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function toast(message) {
  const box = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s';
    setTimeout(() => el.remove(), 220);
  }, 3000);
}

function computeStreak(sessions) {
  if (!sessions.length) return 0;
  const days = new Set(
    sessions.map((s) => new Date(s.createdAt).toISOString().slice(0, 10))
  );
  let streak = 0;
  const cursor = new Date();
  // Allow streak to continue if user practiced yesterday even if not yet today
  const todayKey = cursor.toISOString().slice(0, 10);
  if (!days.has(todayKey)) cursor.setDate(cursor.getDate() - 1);
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function getCompletedDiagnosticSteps() {
  const set = new Set();
  state.sessions.forEach((s) => {
    if (s.diagnosticStepNumber) set.add(s.diagnosticStepNumber);
  });
  return set;
}

function getNextDiagnosticStep() {
  const done = getCompletedDiagnosticSteps();
  for (const step of DIAGNOSTIC_SESSIONS) {
    if (!done.has(step.step)) return step.step;
  }
  return null;
}

function setSyncIndicator(mode, text) {
  const dot = document.getElementById('railSyncDot');
  const lbl = document.getElementById('railSyncText');
  if (!dot || !lbl) return;
  dot.className = `status-dot ${mode}`;
  lbl.textContent = text;
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme || 'light');
}

function updateRailStats() {
  const streak = computeStreak(state.sessions);
  const totalMin = Math.round(
    state.sessions.reduce((acc, s) => acc + (s.durationSec || 0), 0) / 60
  );
  document.getElementById('railStreak').textContent = `${streak}d`;
  document.getElementById('railMinutes').textContent = `${totalMin} min total`;

  const due = countDueRecallItems(state.sessions, state.vocab);
  ['railQuizBadge', 'mobileQuizBadge'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (due > 0) {
      el.textContent = due;
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  if (state.settings.sheetsSyncUrl) {
    setSyncIndicator('online', 'Sheets connected');
  } else {
    setSyncIndicator('', 'Local storage');
  }
}

/* ---------- Navigation ---------- */
function switchView(viewName) {
  state.view = viewName;
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`)?.classList.add('active');
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderCurrentView() {
  updateRailStats();
  if (state.view === 'studio') renderStudioView();
  else if (state.view === 'quiz') renderQuizView();
  else if (state.view === 'reports') renderReportsView();
  else if (state.view === 'progress') renderProgressView();
  else if (state.view === 'settings') renderSettingsView();
}

/* ---------- VIEW 1: STUDIO (Pre-Session Setup) ---------- */
function renderStudioView() {
  const container = document.getElementById('view-studio');
  const doneDiag = getCompletedDiagnosticSteps();
  const nextDiag = getNextDiagnosticStep();
  const hasKey = Boolean(state.settings.apiKey?.trim());
  const dueQuiz = countDueRecallItems(state.sessions, state.vocab);
  const activeDiagObj =
    state.setup.useDiagnostic && nextDiag
      ? DIAGNOSTIC_SESSIONS.find((d) => d.step === state.setup.diagnosticStep) ||
        DIAGNOSTIC_SESSIONS.find((d) => d.step === nextDiag)
      : null;

  const selectedMode = activeDiagObj
    ? SESSION_MODES.find((m) => m.id === activeDiagObj.mode)
    : SESSION_MODES.find((m) => m.id === state.setup.mode);
  const selectedPersona = activeDiagObj
    ? PERSONAS.find((p) => p.id === activeDiagObj.persona)
    : PERSONAS.find((p) => p.id === state.setup.persona);
  const selectedTopic = activeDiagObj
    ? TOPICS.find((t) => t.id === activeDiagObj.topicId) || { label: activeDiagObj.title }
    : TOPICS.find((t) => t.id === state.setup.topicId) || TOPICS[0];

  const topicLabelDisplay =
    !activeDiagObj && state.setup.customTopic.trim()
      ? state.setup.customTopic.trim()
      : activeDiagObj
      ? `Diagnostic ${activeDiagObj.step}: ${activeDiagObj.title}`
      : selectedTopic.label;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Speaking Studio</h1>
        <p class="page-desc">English-only immersion · General American accent · ${state.settings.speakingSpeed}% measured pace. Corrections are saved for your end-of-session PDF report.</p>
      </div>
      <div class="header-actions">
        <span class="tag tag-mono">US · ${state.settings.speakingSpeed}%</span>
        <span class="tag tag-accent">${esc(state.settings.liveModel)}</span>
      </div>
    </div>

    ${
      !hasKey
        ? `
        <div class="banner banner-amber">
          <div>
            <div class="banner-title">Connect your free Gemini API Key to start live voice sessions</div>
            <div class="banner-sub">Uses Google AI Studio’s free tier (no credit card required). Your key stays stored locally on this device.</div>
          </div>
          <button class="btn btn-amber btn-sm" id="btnGoSettingsKey">Add API Key</button>
        </div>`
        : ''
    }

    ${
      dueQuiz > 0 || state.sessions.length === 0
        ? `
        <div class="banner banner-accent">
          <div>
            <div class="banner-title">Optional Pre-Session Recall Quiz</div>
            <div class="banner-sub">${
              state.sessions.length === 0
                ? 'Warm up with the C1 Starter Pack before Diagnostic Session 1.'
                : `${dueQuiz} spaced-repetition questions ready from recent and earlier sessions (6–10+ sessions ago).`
            }</div>
          </div>
          <button class="btn btn-primary btn-sm" id="btnJumpQuiz">Start Warm-Up Quiz</button>
        </div>`
        : ''
    }

    ${
      nextDiag
        ? `
        <div class="surface mb-20">
          <div class="diag-strip" style="margin-bottom:0">
            <div>
              <div class="section-label" style="margin-bottom:4px">Phase 1 · Diagnostic Assessment (${doneDiag.size}/5 complete)</div>
              <p class="text-secondary" style="font-size:13.5px">Complete 5 focused speaking calls so Cadence accurately maps your current CEFR level and recurring error patterns.</p>
            </div>
            <label class="flex-gap" style="cursor:pointer;font-size:13px;font-weight:600">
              <input type="checkbox" id="chkUseDiag" ${state.setup.useDiagnostic ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent)" />
              Use Diagnostic Step
            </label>
          </div>
          <div class="diag-steps">
            ${DIAGNOSTIC_SESSIONS.map((d) => {
              const isDone = doneDiag.has(d.step);
              const isCurr = d.step === nextDiag;
              const isSel = state.setup.useDiagnostic && state.setup.diagnosticStep === d.step;
              return `
                <button type="button" class="diag-step ${isDone ? 'done' : isCurr ? 'current' : ''} ${isSel ? 'selected' : ''}" data-diag="${d.step}">
                  <div class="num">${isDone ? 'DONE' : `STEP ${d.step}/5`}</div>
                  <div class="name">${esc(d.title)}</div>
                </button>`;
            }).join('')}
          </div>
        </div>`
        : ''
    }

    <div class="setup-grid">
      <div class="setup-stack">
        <!-- Session Mode -->
        <div class="surface">
          <div class="section-label">1. Session Mode</div>
          <div class="choice-grid-2">
            ${SESSION_MODES.map(
              (m) => `
              <button type="button" class="choice-tile ${!activeDiagObj && state.setup.mode === m.id ? 'selected' : activeDiagObj && activeDiagObj.mode === m.id ? 'selected' : ''}" data-mode="${m.id}">
                <span class="t-title">${esc(m.label)}</span>
                <span class="t-desc">${esc(m.desc)}</span>
              </button>`
            ).join('')}
          </div>
        </div>

        <!-- AI Persona -->
        <div class="surface">
          <div class="section-label">2. AI Speaking Persona</div>
          <div class="choice-grid-2">
            ${PERSONAS.map(
              (p) => `
              <button type="button" class="choice-tile ${!activeDiagObj && state.setup.persona === p.id ? 'selected' : activeDiagObj && activeDiagObj.persona === p.id ? 'selected' : ''}" data-persona="${p.id}">
                <span class="t-title">${esc(p.label)}</span>
                <span class="t-desc">${esc(p.desc)}</span>
              </button>`
            ).join('')}
          </div>
        </div>

        <!-- Topic Selection -->
        <div class="surface">
          <div class="section-label">3. Topic Focus</div>
          <div class="topic-grid">
            ${TOPICS.map(
              (t) => `
              <button type="button" class="topic-chip ${!activeDiagObj && state.setup.topicId === t.id ? 'selected' : activeDiagObj && activeDiagObj.topicId === t.id ? 'selected' : ''}" data-topic="${t.id}">
                ${esc(t.label)}
              </button>`
            ).join('')}
          </div>
          <div class="field mt-16">
            <label for="customTopicInput">Or enter a specific scenario / custom topic</label>
            <input class="input" id="customTopicInput" type="text" placeholder="e.g., Pitching a Kaizen automation budget to my plant director..." value="${esc(state.setup.customTopic)}" />
          </div>
        </div>
      </div>

      <!-- Sticky Launch Panel -->
      <aside class="surface launch-panel">
        <div>
          <div class="section-label" style="margin-bottom:6px">Session Blueprint</div>
          <h2 style="font-family:var(--font-serif);font-size:22px;font-weight:500;line-height:1.25">${esc(topicLabelDisplay)}</h2>
          ${
            activeDiagObj
              ? `<p class="text-muted mt-12">${esc(activeDiagObj.focus)}</p>`
              : `<p class="text-muted mt-12">${esc(selectedTopic.desc)}</p>`
          }
        </div>

        <div class="meta-list">
          <div class="meta-row"><span class="k">Mode</span><span class="v">${esc(selectedMode?.label || 'Natural')}</span></div>
          <div class="meta-row"><span class="k">Persona</span><span class="v">${esc(selectedPersona?.label || 'Coach')}</span></div>
          <div class="meta-row"><span class="k">Accent &amp; Pace</span><span class="v">American · ${state.settings.speakingSpeed}%</span></div>
          <div class="meta-row"><span class="k">Duration</span><span class="v">Open (no limit)</span></div>
          <div class="meta-row"><span class="k">Corrections</span><span class="v">PDF Report at end</span></div>
        </div>

        <div>
          <div class="section-label" style="margin-bottom:8px">Speaking Control</div>
          <div class="segmented" role="group" aria-label="Interaction mode">
            <button type="button" class="seg-btn ${state.setup.interactionMode === 'ptt' ? 'active' : ''}" data-imode="ptt">Push-to-Talk</button>
            <button type="button" class="seg-btn ${state.setup.interactionMode === 'handsfree' ? 'active' : ''}" data-imode="handsfree">Hands-Free Live</button>
          </div>
          <p class="text-muted mt-12" style="font-size:12px">You can switch between Push-to-Talk and Hands-Free anytime during the call.</p>
        </div>

        <button class="btn btn-primary btn-lg" id="btnStartLive" style="width:100%">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
          Start Speaking Session
        </button>
      </aside>
    </div>
  `;

  // Event listeners
  container.querySelector('#btnGoSettingsKey')?.addEventListener('click', () => switchView('settings'));
  container.querySelector('#btnJumpQuiz')?.addEventListener('click', () => {
    startNewQuiz();
    switchView('quiz');
  });

  container.querySelector('#chkUseDiag')?.addEventListener('change', (e) => {
    state.setup.useDiagnostic = e.target.checked;
    renderStudioView();
  });

  container.querySelectorAll('[data-diag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.setup.useDiagnostic = true;
      state.setup.diagnosticStep = Number(btn.dataset.diag);
      renderStudioView();
    });
  });

  container.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.setup.useDiagnostic = false;
      state.setup.mode = btn.dataset.mode;
      renderStudioView();
    });
  });

  container.querySelectorAll('[data-persona]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.setup.useDiagnostic = false;
      state.setup.persona = btn.dataset.persona;
      renderStudioView();
    });
  });

  container.querySelectorAll('[data-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.setup.useDiagnostic = false;
      state.setup.topicId = btn.dataset.topic;
      state.setup.customTopic = '';
      renderStudioView();
    });
  });

  container.querySelector('#customTopicInput')?.addEventListener('input', (e) => {
    state.setup.customTopic = e.target.value;
    if (e.target.value.trim()) state.setup.useDiagnostic = false;
  });

  container.querySelectorAll('[data-imode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.setup.interactionMode = btn.dataset.imode;
      renderStudioView();
    });
  });

  container.querySelector('#btnStartLive')?.addEventListener('click', launchLiveSession);
}

/* ---------- LIVE SPEAKING SESSION ---------- */
async function launchLiveSession() {
  if (!state.settings.apiKey?.trim()) {
    toast('Add your Gemini API Key in Settings first.');
    switchView('settings');
    return;
  }

  const nextDiag = getNextDiagnosticStep();
  const diagObj =
    state.setup.useDiagnostic && nextDiag
      ? DIAGNOSTIC_SESSIONS.find((d) => d.step === state.setup.diagnosticStep) ||
        DIAGNOSTIC_SESSIONS.find((d) => d.step === nextDiag)
      : null;

  const mode = diagObj ? diagObj.mode : state.setup.mode;
  const persona = diagObj ? diagObj.persona : state.setup.persona;
  const topicId = diagObj ? diagObj.topicId : state.setup.topicId;
  const topicObj = TOPICS.find((t) => t.id === topicId);
  const topicLabel = diagObj
    ? `Diagnostic ${diagObj.step}: ${diagObj.title}`
    : state.setup.customTopic.trim() || topicObj?.label || 'Speaking Session';

  const meta = {
    mode,
    modeLabel: SESSION_MODES.find((m) => m.id === mode)?.label || mode,
    persona,
    personaLabel: PERSONAS.find((p) => p.id === persona)?.label || persona,
    topicId,
    topicLabel,
    diagnosticStep: diagObj,
    diagnosticStepNumber: diagObj?.step || null,
    diagnosticLabel: diagObj ? `Diagnostic ${diagObj.step}/5` : ''
  };

  state.live.meta = meta;
  state.live.transcriptShown = Boolean(state.settings.showTranscript);
  state.live.startedAt = Date.now();
  state.live.active = true;

  // Populate overlay
  const overlay = document.getElementById('liveOverlay');
  document.getElementById('liveModeBadge').textContent = diagObj ? meta.diagnosticLabel : meta.modeLabel;
  document.getElementById('livePersonaBadge').textContent = meta.personaLabel;
  document.getElementById('liveSpeedBadge').textContent = `US · ${state.settings.speakingSpeed}%`;
  document.getElementById('liveTopicHeading').textContent = topicLabel;
  document.getElementById('liveTimer').textContent = '00:00';
  document.getElementById('liveTranscript').innerHTML = '';
  document.getElementById('liveTranscript').classList.toggle('hidden', !state.live.transcriptShown);
  document.getElementById('btnToggleTranscript').textContent = state.live.transcriptShown ? 'Hide Transcript' : 'Show Transcript';
  document.getElementById('sampleRecDot').classList.add('hidden');
  document.getElementById('sampleRecLabel').textContent = 'Save Voice Sample';
  updateLiveButtonsUI();
  setLiveStateLabel('Connecting to Gemini Live...', '');
  overlay.classList.add('open');

  // Timer
  clearInterval(state.live.timerId);
  state.live.timerId = setInterval(() => {
    const elapsed = (Date.now() - state.live.startedAt) / 1000;
    document.getElementById('liveTimer').textContent = fmtTimer(elapsed);
  }, 1000);

  // Build prompt
  const systemInstruction = buildLiveSystemInstruction({
    settings: state.settings,
    mode,
    persona,
    topicId,
    customTopic: state.setup.customTopic,
    diagnosticStep: diagObj,
    weakPatterns: state.patterns.slice(0, 4),
    targetVocab: state.vocab.slice(0, 4)
  });

  // Start Gemini Live Engine
  const engine = new GeminiLiveEngine({
    onState: (st) => {
      if (st === 'ready') {
        setLiveStateLabel(engine.interactionMode === 'ptt' ? 'Ready — Tap or hold to speak' : 'Listening...', '');
        updateLiveButtonsUI();
      } else if (st === 'recording') {
        setLiveStateLabel('Listening to you...', 'speaking');
        updateLiveButtonsUI();
      } else if (st === 'listening') {
        setLiveStateLabel('Listening (Hands-Free)...', '');
        updateLiveButtonsUI();
      } else if (st === 'thinking') {
        setLiveStateLabel('Processing your response...', '');
        updateLiveButtonsUI();
      } else if (st === 'speaking') {
        setLiveStateLabel('Cadence is speaking (US · ' + state.settings.speakingSpeed + '%)...', 'speaking');
        updateLiveButtonsUI();
      } else if (st === 'reconnecting') {
        setLiveStateLabel('Reconnecting seamlessly...', '');
      } else if (st === 'reconnected') {
        setLiveStateLabel('Session resumed seamlessly', '');
      }
    },
    onTranscriptInterim: (role, text) => {
      renderInterimTranscript(role, text);
    },
    onTranscriptFinal: (entry) => {
      appendFinalTranscript(entry);
    },
    onError: (msg) => {
      setLiveStateLabel(msg, 'error');
      toast(msg);
    }
  });

  state.live.engine = engine;
  startVisualizerLoop();

  try {
    await engine.start({
      apiKey: state.settings.apiKey.trim(),
      model: state.settings.liveModel || 'gemini-live-1',
      voiceName: state.settings.voiceName || 'Puck',
      interactionMode: state.setup.interactionMode,
      systemInstruction
    });
  } catch (err) {
    setLiveStateLabel(err.message, 'error');
    toast(err.message);
  }
}

function setLiveStateLabel(text, cls) {
  const el = document.getElementById('liveStateLabel');
  el.textContent = text;
  el.className = `live-state-label ${cls || ''}`;
}

function updateLiveButtonsUI() {
  const eng = state.live.engine;
  const iMode = eng ? eng.interactionMode : state.setup.interactionMode;
  const pttBtn = document.getElementById('pttButton');
  const pttLbl = document.getElementById('pttLabel');
  const modeBtn = document.getElementById('btnToggleLiveMode');
  const styleBtn = document.getElementById('btnTogglePttStyle');

  modeBtn.textContent = iMode === 'ptt' ? 'Mode: Push-to-Talk' : 'Mode: Hands-Free';
  styleBtn.classList.toggle('hidden', iMode !== 'ptt');
  styleBtn.textContent = state.settings.pttStyle === 'hold' ? 'Hold-to-Talk' : 'Tap Mode';

  pttBtn.classList.remove('recording', 'handsfree-on');
  if (iMode === 'handsfree') {
    pttBtn.classList.add('handsfree-on');
    pttLbl.textContent = 'Live Mic Active (Tap to Interrupt)';
  } else if (eng?.pttActive) {
    pttBtn.classList.add('recording');
    pttLbl.textContent = state.settings.pttStyle === 'hold' ? 'Release to Send' : 'Tap to Send';
  } else {
    pttLbl.textContent = state.settings.pttStyle === 'hold' ? 'Hold to Speak' : 'Tap to Speak';
  }
}

function appendFinalTranscript(entry) {
  const box = document.getElementById('liveTranscript');
  box.querySelector(`.tx-interim-${entry.role}`)?.remove();
  const row = document.createElement('div');
  row.className = 'tx-line';
  row.innerHTML = `<span class="tx-role ${entry.role}">${entry.role === 'user' ? 'YOU' : 'AI'}</span><span class="tx-text">${esc(entry.text)}</span>`;
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

function renderInterimTranscript(role, text) {
  const box = document.getElementById('liveTranscript');
  let row = box.querySelector(`.tx-interim-${role}`);
  if (!row) {
    row = document.createElement('div');
    row.className = `tx-line tx-interim-${role}`;
    row.style.opacity = '0.72';
    box.appendChild(row);
  }
  row.innerHTML = `<span class="tx-role ${role}">${role === 'user' ? 'YOU' : 'AI'}</span><span class="tx-text">${esc(text)}</span>`;
  box.scrollTop = box.scrollHeight;
}

function startVisualizerLoop() {
  cancelAnimationFrame(state.live.rafId);
  const canvas = document.getElementById('audioVisualizer');
  const ctx = canvas.getContext('2d');
  const bars = 28;
  const smooth = new Float32Array(bars);

  const draw = () => {
    if (!state.live.active) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const eng = state.live.engine;
    const isDark = state.settings.theme === 'dark';
    const userLvl = eng?.userLevel || 0;
    const aiLvl = eng?.aiLevel || 0;
    const energy = Math.max(userLvl, aiLvl);
    const activeColor = eng?.isSpeaking || eng?.pttActive ? (isDark ? '#e29852' : '#c26d2d') : (isDark ? '#3ea890' : '#0f5c4d');
    const mutedColor = isDark ? '#394249' : '#d8d3c8';
    const t = performance.now() * 0.0045;

    const gap = 7;
    const barW = (W - gap * (bars - 1)) / bars;

    for (let i = 0; i < bars; i++) {
      const distCenter = 1 - Math.abs(i - (bars - 1) / 2) / ((bars - 1) / 2);
      const wave = 0.35 + 0.65 * Math.abs(Math.sin(t + i * 0.42));
      const targetH = Math.max(10, (12 + energy * H * 0.78 * wave) * (0.35 + 0.65 * distCenter));
      smooth[i] += (targetH - smooth[i]) * 0.24;

      const x = i * (barW + gap);
      const y = (H - smooth[i]) / 2;
      ctx.fillStyle = energy > 0.04 ? activeColor : mutedColor;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, smooth[i], barW / 2);
      ctx.fill();
    }

    state.live.rafId = requestAnimationFrame(draw);
  };
  draw();
}

async function endLiveSession() {
  const eng = state.live.engine;
  if (!eng) {
    closeLiveOverlay();
    return;
  }

  const durationSec = Math.max(1, Math.round((Date.now() - state.live.startedAt) / 1000));
  const meta = { ...state.live.meta, durationSec };

  // Show analyzing overlay
  const analyzing = document.getElementById('analyzingOverlay');
  analyzing.classList.add('open');
  document.getElementById('analyzingTitle').textContent = 'Capturing audio delivery notes...';
  document.getElementById('analyzingSub').textContent = 'Finishing the live stream and preparing your detailed C1 evaluation.';

  let deliveryAudit = '';
  try {
    deliveryAudit = await eng.requestDeliveryAudit(6500);
  } catch {
    deliveryAudit = '';
  }

  const { transcript, sample } = await eng.stop();
  closeLiveOverlay();

  // Persist optional recorded audio sample locally
  const userLines = transcript.filter((t) => t.role === 'user');
  if (sample && sample.blob && sample.blob.size > 0) {
    const sampleRecord = {
      id: uid('sample'),
      createdAt: new Date().toISOString(),
      sessionNumber: state.sessions.length + 1,
      topicLabel: meta.topicLabel,
      durationSec: sample.durationSec,
      mimeType: sample.mimeType,
      blob: sample.blob
    };
    await db.saveSample(sampleRecord);
    state.samples.unshift(sampleRecord);
    toast('Voice sample saved locally to Progress → Voice Archive.');
  }

  if (userLines.length === 0) {
    analyzing.classList.remove('open');
    toast('No spoken learner turns captured — session was not scored.');
    renderCurrentView();
    return;
  }

  document.getElementById('analyzingTitle').textContent = 'Generating your C1 PDF Report...';
  document.getElementById('analyzingSub').textContent = 'Analyzing every sentence, grouping error patterns, and crafting C1 upgrades.';

  const sessionNumber = state.sessions.length + 1;
  try {
    const report = await generateSessionReport({
      settings: state.settings,
      sessionMeta: meta,
      transcript,
      deliveryAudit,
      pastPatterns: state.patterns,
      sessionNumber
    });

    const sessionRecord = {
      id: uid('sess'),
      sessionNumber,
      createdAt: new Date().toISOString(),
      mode: meta.mode,
      modeLabel: meta.modeLabel,
      persona: meta.persona,
      personaLabel: meta.personaLabel,
      topicId: meta.topicId,
      topicLabel: meta.topicLabel,
      diagnosticStepNumber: meta.diagnosticStepNumber,
      diagnosticLabel: meta.diagnosticLabel,
      durationSec,
      deliveryAudit,
      transcript,
      report
    };

    await db.saveSession(sessionRecord);
    state.sessions.unshift(sessionRecord);

    // Merge recurring error patterns
    const updatedPatterns = [];
    for (const p of report.errorPatterns || []) {
      const normName = String(p.name || '').trim().toLowerCase();
      if (!normName) continue;
      let existing = state.patterns.find((x) => x.name.trim().toLowerCase() === normName);
      if (existing) {
        existing.count = (existing.count || 1) + (Number(p.occurrences) || 1);
        existing.severity = p.severity || existing.severity;
        existing.advice = p.advice || existing.advice;
        existing.lastSeenAt = sessionRecord.createdAt;
      } else {
        existing = {
          id: uid('pat'),
          name: p.name.trim(),
          category: p.category || 'Grammar',
          severity: p.severity || 'medium',
          count: Number(p.occurrences) || 1,
          advice: p.advice || '',
          lastSeenAt: sessionRecord.createdAt
        };
        state.patterns.push(existing);
      }
      await db.savePattern(existing);
      updatedPatterns.push(existing);
    }
    state.patterns.sort((a, b) => (b.count || 0) - (a.count || 0));

    // Save new vocabulary for Spaced-Repetition Recall Quiz
    const addedVocab = [];
    for (const v of report.newVocab || []) {
      if (!v.term) continue;
      const exists = state.vocab.find((x) => x.term.toLowerCase() === v.term.toLowerCase());
      if (exists) continue;
      const vRec = {
        id: uid('voc'),
        term: v.term,
        definition: v.definition || '',
        example: v.example || '',
        sessionNumber,
        createdAt: sessionRecord.createdAt,
        correctCount: 0,
        nextReviewAt: Date.now()
      };
      await db.saveVocab(vRec);
      state.vocab.unshift(vRec);
      addedVocab.push(vRec);
    }

    // Advance default diagnostic step for next time
    const nextD = getNextDiagnosticStep();
    if (nextD) state.setup.diagnosticStep = nextD;
    else state.setup.useDiagnostic = false;

    // Optional auto-sync to Google Sheets
    if (state.settings.autoSync && state.settings.sheetsSyncUrl) {
      setSyncIndicator('syncing', 'Syncing...');
      syncSessionRecord(state.settings.sheetsSyncUrl, sessionRecord, updatedPatterns, addedVocab)
        .then(() => setSyncIndicator('online', 'Synced to Sheets'))
        .catch(() => setSyncIndicator('error', 'Sync pending'));
    }

    state.activeReportId = sessionRecord.id;
    toast(`Session #${sessionNumber} analyzed — ${report.cefrLevel} (${report.overallScore}/100)`);
    switchView('reports');
  } catch (err) {
    toast(`Report failed: ${err.message}`);
    renderCurrentView();
  } finally {
    analyzing.classList.remove('open');
  }
}

function closeLiveOverlay() {
  state.live.active = false;
  clearInterval(state.live.timerId);
  cancelAnimationFrame(state.live.rafId);
  state.live.engine = null;
  document.getElementById('liveOverlay').classList.remove('open');
}

/* ---------- VIEW 2: RECALL QUIZ (6-10+ Sessions Spaced Repetition) ---------- */
function startNewQuiz() {
  const queue = buildRecallQuizQueue(state.sessions, state.vocab, state.patterns, 6);
  state.quiz = {
    queue,
    index: 0,
    score: 0,
    answered: null,
    finished: false
  };
}

function renderQuizView() {
  const container = document.getElementById('view-quiz');
  if (!state.quiz.queue.length) startNewQuiz();
  const qz = state.quiz;
  const isStarter = qz.queue[0]?.source === 'Starter Pack';

  if (qz.finished) {
    const pct = Math.round((qz.score / Math.max(1, qz.queue.length)) * 100);
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Recall Quiz</h1>
          <p class="page-desc">Spaced-repetition warm-up from earlier sessions and recurring error patterns.</p>
        </div>
      </div>
      <div class="quiz-card" style="text-align:center">
        <span class="tag tag-accent mb-12">${isStarter ? 'Starter Pack' : 'Recall Complete'}</span>
        <div style="font-family:var(--font-mono);font-size:48px;font-weight:700;color:var(--accent);margin:8px 0">${qz.score}/${qz.queue.length}</div>
        <h2 style="font-size:20px;margin-bottom:8px">${pct >= 80 ? 'Sharp recall — ready to speak!' : 'Solid warm-up — keep these in mind today.'}</h2>
        <p class="text-secondary" style="margin-bottom:24px">You scored ${pct}% on this review set. No repeat-after-me drills — just active recognition before your conversation.</p>
        <div class="flex-gap" style="justify-content:center">
          <button class="btn btn-primary" id="btnQuizToStudio">Go to Speaking Studio</button>
          <button class="btn btn-secondary" id="btnQuizRetake">New Quiz Set</button>
        </div>
      </div>
    `;
    container.querySelector('#btnQuizToStudio').addEventListener('click', () => switchView('studio'));
    container.querySelector('#btnQuizRetake').addEventListener('click', () => {
      startNewQuiz();
      renderQuizView();
    });
    return;
  }

  const item = qz.queue[qz.index];
  const progress = Math.round(((qz.index + (qz.answered !== null ? 1 : 0)) / qz.queue.length) * 100);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Recall Quiz</h1>
        <p class="page-desc">Tests your memory on phrases and error patterns from 6–10+ sessions ago plus recent sessions.</p>
      </div>
      <div class="header-actions">
        <span class="tag ${isStarter ? 'tag-amber' : 'tag-accent'}">${esc(item.source)}</span>
      </div>
    </div>

    <div class="quiz-card">
      <div class="flex-gap" style="justify-content:space-between">
        <span class="section-label" style="margin:0">Question ${qz.index + 1} of ${qz.queue.length} · ${esc((item.type || 'upgrade').toUpperCase())}</span>
        <span class="tag tag-mono">Score: ${qz.score}</span>
      </div>
      <div class="quiz-progress"><div class="quiz-progress-fill" style="width:${progress}%"></div></div>

      <h2 class="quiz-prompt">${esc(item.prompt)}</h2>
      ${
        item.original
          ? `<div class="surface-subtle mb-16" style="font-style:italic;color:var(--ink-secondary)">"${esc(item.original)}"</div>`
          : ''
      }

      <div class="quiz-options">
        ${item.options
          .map((opt, idx) => {
            let cls = 'quiz-opt';
            if (qz.answered !== null) {
              if (idx === item.correctIndex) cls += ' correct';
              else if (idx === qz.answered) cls += ' wrong';
            }
            return `<button type="button" class="${cls}" data-opt="${idx}" ${qz.answered !== null ? 'disabled' : ''}>${esc(opt)}</button>`;
          })
          .join('')}
      </div>

      ${
        qz.answered !== null
          ? `
          <div class="quiz-feedback ${qz.answered === item.correctIndex ? 'correct' : 'wrong'}">
            <strong>${qz.answered === item.correctIndex ? 'Correct!' : 'Not quite.'}</strong>
            ${esc(item.explanation || '')}
          </div>
          <div class="flex-gap mt-16" style="justify-content:flex-end">
            <button class="btn btn-primary" id="btnNextQ">${qz.index + 1 < qz.queue.length ? 'Next Question' : 'See Results'}</button>
          </div>`
          : ''
      }
    </div>
  `;

  container.querySelectorAll('[data-opt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const choice = Number(btn.dataset.opt);
      qz.answered = choice;
      const isCorrect = choice === item.correctIndex;
      if (isCorrect) qz.score++;
      if (item.vocabId) {
        const v = state.vocab.find((x) => x.id === item.vocabId);
        if (v) {
          v.correctCount = (v.correctCount || 0) + (isCorrect ? 1 : 0);
          v.nextReviewAt = Date.now() + (isCorrect ? 4 : 1) * 86400000;
          await db.saveVocab(v);
        }
      }
      renderQuizView();
    });
  });

  container.querySelector('#btnNextQ')?.addEventListener('click', async () => {
    if (qz.index + 1 < qz.queue.length) {
      qz.index++;
      qz.answered = null;
    } else {
      qz.finished = true;
      if (!isStarter) {
        const log = {
          id: uid('qz'),
          createdAt: new Date().toISOString(),
          score: qz.score,
          total: qz.queue.length,
          sourceSummary: 'Spaced-repetition quiz'
        };
        await db.saveQuizLog(log);
        state.quizLogs.unshift(log);
      }
    }
    renderQuizView();
  });
}

/* ---------- VIEW 3: REPORTS & PDF DOWNLOAD ---------- */
function renderReportsView() {
  const container = document.getElementById('view-reports');

  if (!state.sessions.length) {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Session Reports</h1>
          <p class="page-desc">Every speaking call generates a structured PDF report with corrections, C1 upgrades, and recurring error patterns.</p>
        </div>
      </div>
      <div class="surface empty-state">
        <h3>No reports yet</h3>
        <p>Complete your first Diagnostic Assessment session in the Studio to unlock your CEFR baseline, mistake breakdown, and downloadable PDF report.</p>
        <button class="btn btn-primary" id="btnEmptyGoStudio">Start Diagnostic Session 1</button>
      </div>
    `;
    container.querySelector('#btnEmptyGoStudio')?.addEventListener('click', () => switchView('studio'));
    return;
  }

  // Detail view if a report is selected
  if (state.activeReportId) {
    const sess = state.sessions.find((s) => s.id === state.activeReportId);
    if (sess) {
      renderReportDetail(container, sess);
      return;
    }
  }

  const filtered = state.sessions.filter((s) => {
    if (state.reportFilter === 'all') return true;
    if (state.reportFilter === 'diagnostic') return Boolean(s.diagnosticStepNumber);
    return s.mode === state.reportFilter;
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Session Reports</h1>
        <p class="page-desc">${state.sessions.length} evaluated speaking sessions. Open any report to review C1 upgrades or download its PDF.</p>
      </div>
      <div class="header-actions">
        <select class="select" id="reportFilterSel" style="min-width:170px">
          <option value="all" ${state.reportFilter === 'all' ? 'selected' : ''}>All Sessions</option>
          <option value="diagnostic" ${state.reportFilter === 'diagnostic' ? 'selected' : ''}>Diagnostic (1–5)</option>
          <option value="debate" ${state.reportFilter === 'debate' ? 'selected' : ''}>Debate Mode</option>
          <option value="interview" ${state.reportFilter === 'interview' ? 'selected' : ''}>Job Interview</option>
          <option value="roleplay" ${state.reportFilter === 'roleplay' ? 'selected' : ''}>Roleplay</option>
        </select>
      </div>
    </div>

    <div class="list-stack">
      ${filtered
        .map(
          (s) => `
          <div class="report-row">
            <div class="report-row-main">
              <div class="report-row-title">#${s.sessionNumber || 1} · ${esc(s.topicLabel)}</div>
              <div class="report-row-meta">
                <span class="tag ${s.diagnosticStepNumber ? 'tag-amber' : 'tag-accent'}">${esc(s.diagnosticLabel || s.modeLabel)}</span>
                <span>${fmtDate(s.createdAt)}</span>
                <span>·</span>
                <span>${Math.max(1, Math.round((s.durationSec || 0) / 60))} min</span>
                <span>·</span>
                <span>${(s.report?.mistakes || []).length} corrections</span>
              </div>
            </div>
            <div class="flex-gap">
              <span class="score-pill">${esc(s.report?.cefrLevel || 'B2')} · ${s.report?.overallScore || 0}</span>
              <button class="btn btn-secondary btn-sm" data-pdf="${s.id}">Download PDF</button>
              <button class="btn btn-primary btn-sm" data-open="${s.id}">View Report</button>
            </div>
          </div>`
        )
        .join('')}
    </div>
  `;

  container.querySelector('#reportFilterSel')?.addEventListener('change', (e) => {
    state.reportFilter = e.target.value;
    renderReportsView();
  });
  container.querySelectorAll('[data-open]').forEach((b) =>
    b.addEventListener('click', () => {
      state.activeReportId = b.dataset.open;
      renderReportsView();
    })
  );
  container.querySelectorAll('[data-pdf]').forEach((b) =>
    b.addEventListener('click', () => {
      const s = state.sessions.find((x) => x.id === b.dataset.pdf);
      if (s) {
        const ok = downloadReportPDF(s);
        if (ok) toast('PDF downloaded!');
      }
    })
  );
}

function renderReportDetail(container, s) {
  const rep = s.report || {};
  const sc = rep.scores || {};
  const skillEntries = [
    ['Grammar & Structure', sc.grammar || 0],
    ['Fluency & Rhythm', sc.fluency || 0],
    ['Vocabulary & C1 Range', sc.vocabulary || 0],
    ['Pronunciation & Intonation', sc.pronunciation || 0],
    ['Coherence & Reasoning', sc.coherence || 0]
  ];

  container.innerHTML = `
    <div class="page-header no-print">
      <button class="btn btn-ghost btn-sm" id="btnBackReports">← All Reports</button>
      <div class="flex-gap">
        <button class="btn btn-secondary btn-sm" id="btnPrintSheet">Print / Save PDF</button>
        <button class="btn btn-primary btn-sm" id="btnDownloadPdf">Download PDF</button>
      </div>
    </div>

    <article class="report-sheet">
      <div class="report-header">
        <div>
          <div class="section-label" style="margin-bottom:6px">Cadence Report · Session #${s.sessionNumber || 1}</div>
          <h1 style="font-family:var(--font-serif);font-size:30px;font-weight:500;line-height:1.18">${esc(s.topicLabel)}</h1>
          <div class="flex-gap mt-12">
            <span class="tag tag-accent">${esc(s.diagnosticLabel || s.modeLabel)}</span>
            <span class="tag">${esc(s.personaLabel || s.persona)}</span>
            <span class="tag">${Math.max(1, Math.round((s.durationSec || 0) / 60))} min</span>
            <span class="tag">${fmtDate(s.createdAt)}</span>
          </div>
        </div>
        <div class="report-cefr-badge">
          <span class="lbl">Estimated</span>
          <span class="lvl">${esc(rep.cefrLevel || 'B2')}</span>
          <span class="sc">${rep.overallScore || 0} / 100</span>
        </div>
      </div>

      <div class="mb-20">
        <div class="section-label">Executive Summary</div>
        <p style="font-size:15px;line-height:1.65;color:var(--ink)">${esc(rep.executiveSummary)}</p>
        ${
          rep.strengths?.length
            ? `<div class="flex-gap mt-12">${rep.strengths.map((st) => `<span class="tag tag-success">✓ ${esc(st)}</span>`).join('')}</div>`
            : ''
        }
      </div>

      <div class="section-label">Skill Breakdown</div>
      <div class="skill-bars">
        ${skillEntries
          .map(
            ([label, val]) => `
            <div class="skill-item">
              <div class="skill-item-top"><span>${label}</span><span class="num">${val}</span></div>
              <div class="bar-track"><div class="bar-fill" style="width:${val}%"></div></div>
            </div>`
          )
          .join('')}
      </div>

      <div class="section-label">Spoken Delivery &amp; Pronunciation Observations</div>
      <div class="pattern-grid mb-20">
        <div class="pattern-card"><div class="p-head"><span class="p-name">Pronunciation</span></div><div class="p-desc">${esc(rep.deliveryNotes?.pronunciation)}</div></div>
        <div class="pattern-card"><div class="p-head"><span class="p-name">Pacing &amp; Pauses</span></div><div class="p-desc">${esc(rep.deliveryNotes?.pacing)}</div></div>
        <div class="pattern-card"><div class="p-head"><span class="p-name">Fillers / Hesitation</span></div><div class="p-desc">${esc(rep.deliveryNotes?.fillers)}</div></div>
        <div class="pattern-card"><div class="p-head"><span class="p-name">Intonation &amp; Stress</span></div><div class="p-desc">${esc(rep.deliveryNotes?.intonation)}</div></div>
      </div>

      ${
        rep.errorPatterns?.length
          ? `
          <div class="section-label">Recurring Error Patterns</div>
          <div class="pattern-grid mb-20">
            ${rep.errorPatterns
              .map(
                (p) => `
                <div class="pattern-card">
                  <div class="p-head">
                    <span class="p-name">${esc(p.name)}</span>
                    <span class="tag ${p.severity === 'high' ? 'tag-danger' : 'tag-amber'}">${p.occurrences || 1}x</span>
                  </div>
                  <div class="p-desc">${esc(p.advice)}</div>
                </div>`
              )
              .join('')}
          </div>`
          : ''
      }

      <div class="section-label">Every Mistake, Correction &amp; C1 Upgrade (${(rep.mistakes || []).length})</div>
      ${
        (rep.mistakes || []).length
          ? rep.mistakes
              .map(
                (m) => `
                <div class="mistake-card">
                  <div class="mistake-row"><span class="m-lbl orig">You said</span><span>"${esc(m.original)}"</span></div>
                  <div class="mistake-row"><span class="m-lbl fix">Corrected</span><span>${esc(m.corrected)}</span></div>
                  <div class="mistake-row"><span class="m-lbl c1">C1 Upgrade</span><span class="m-c1-text">${esc(m.c1Upgrade)}</span></div>
                  ${m.explanation ? `<div class="mistake-row"><span class="m-lbl">Why</span><span class="m-why">${esc(m.explanation)}</span></div>` : ''}
                </div>`
              )
              .join('')
          : `<p class="text-secondary mb-20">Clean session — no major grammatical errors detected.</p>`
      }

      ${
        rep.newVocab?.length
          ? `
          <div class="section-label mt-24">New C1 Expressions (Added to Recall Quiz)</div>
          <div class="vocab-list mb-20">
            ${rep.newVocab
              .map(
                (v) => `
                <div class="vocab-card">
                  <div class="vocab-term">${esc(v.term)}</div>
                  <div class="vocab-def">${esc(v.definition)}</div>
                  <div class="vocab-ex">"${esc(v.example)}"</div>
                </div>`
              )
              .join('')}
          </div>`
          : ''
      }

      <div class="surface-subtle mt-20">
        <div class="section-label" style="margin-bottom:4px">Focus for Your Next Session</div>
        <p style="font-size:14.5px;color:var(--ink)">${esc(rep.nextSessionFocus)}</p>
      </div>
    </article>
  `;

  container.querySelector('#btnBackReports').addEventListener('click', () => {
    state.activeReportId = null;
    renderReportsView();
  });
  container.querySelector('#btnPrintSheet').addEventListener('click', () => window.print());
  container.querySelector('#btnDownloadPdf').addEventListener('click', () => {
    const ok = downloadReportPDF(s);
    if (ok) toast('PDF downloaded!');
  });
}

/* ---------- VIEW 4: PROGRESS, PATTERNS, VOCAB & VOICE ARCHIVE ---------- */
function renderProgressView() {
  const container = document.getElementById('view-progress');
  const streak = computeStreak(state.sessions);
  const totalMin = Math.round(
    state.sessions.reduce((acc, s) => acc + (s.durationSec || 0), 0) / 60
  );
  const latest = state.sessions[0]?.report;
  const diagDone = getCompletedDiagnosticSteps().size;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Progress &amp; Archive</h1>
        <p class="page-desc">Track your daily streak, CEFR trajectory, recurring error patterns, C1 vocabulary, and voice samples over time.</p>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Daily Streak</div>
        <div class="kpi-value amber">${streak}d</div>
        <div class="kpi-sub">${streak > 0 ? 'Keep the chain alive!' : 'Start session #1 today'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Estimated Level</div>
        <div class="kpi-value accent">${esc(latest?.cefrLevel || '—')}</div>
        <div class="kpi-sub">${latest ? `Latest score: ${latest.overallScore}/100` : `Diagnostic: ${diagDone}/5`}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Speaking Time</div>
        <div class="kpi-value">${totalMin}m</div>
        <div class="kpi-sub">${state.sessions.length} total sessions</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Voice Samples</div>
        <div class="kpi-value">${state.samples.length}</div>
        <div class="kpi-sub">Saved privately on device</div>
      </div>
    </div>

    <div class="subtabs" role="tablist">
      <button class="subtab ${state.progressTab === 'overview' ? 'active' : ''}" data-ptab="overview">Charts &amp; Trends</button>
      <button class="subtab ${state.progressTab === 'patterns' ? 'active' : ''}" data-ptab="patterns">Error Patterns (${state.patterns.length})</button>
      <button class="subtab ${state.progressTab === 'vocab' ? 'active' : ''}" data-ptab="vocab">Vocabulary Bank (${state.vocab.length})</button>
      <button class="subtab ${state.progressTab === 'samples' ? 'active' : ''}" data-ptab="samples">Voice Archive (${state.samples.length})</button>
    </div>

    <div id="progressTabBody"></div>
  `;

  container.querySelectorAll('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.progressTab = btn.dataset.ptab;
      renderProgressView();
    });
  });

  const body = container.querySelector('#progressTabBody');

  if (state.progressTab === 'overview') {
    body.innerHTML = `
      <div class="charts-grid">
        <div class="surface">
          <div class="section-label">Overall Score Progression (Target: C1 · 85)</div>
          <div class="chart-box">${renderTrendChartSVG(state.sessions)}</div>
        </div>
        <div class="surface">
          <div class="section-label">Average Skill Profile</div>
          <div class="chart-box">${renderSkillsRadarBarSVG(state.sessions)}</div>
        </div>
      </div>
    `;
  } else if (state.progressTab === 'patterns') {
    body.innerHTML = state.patterns.length
      ? `<div class="pattern-grid">
          ${state.patterns
            .map(
              (p) => `
              <div class="surface">
                <div class="flex-gap" style="justify-content:space-between;margin-bottom:8px">
                  <strong style="font-size:15px">${esc(p.name)}</strong>
                  <span class="tag ${p.severity === 'high' ? 'tag-danger' : 'tag-amber'}">${p.count || 1}x total</span>
                </div>
                <span class="tag mb-12">${esc(p.category)}</span>
                <p class="text-secondary" style="font-size:13.5px">${esc(p.advice)}</p>
              </div>`
            )
            .join('')}
        </div>`
      : `<div class="surface empty-state"><h3>No recurring patterns logged yet</h3><p>After your sessions, Cadence automatically tracks habits you repeat across calls so you can eliminate them systematically.</p></div>`;
  } else if (state.progressTab === 'vocab') {
    body.innerHTML = state.vocab.length
      ? `<div class="vocab-list">
          ${state.vocab
            .map(
              (v) => `
              <div class="surface">
                <div class="flex-gap" style="justify-content:space-between">
                  <span class="vocab-term">${esc(v.term)}</span>
                  <span class="tag tag-mono">#${v.sessionNumber || 1}</span>
                </div>
                <div class="vocab-def">${esc(v.definition)}</div>
                <div class="vocab-ex">"${esc(v.example)}"</div>
              </div>`
            )
            .join('')}
        </div>`
      : `<div class="surface empty-state"><h3>Your C1 vocabulary bank is empty</h3><p>High-value expressions from every session report are saved here and cycled into your spaced-repetition Recall Quiz.</p></div>`;
  } else if (state.progressTab === 'samples') {
    // Release old object URLs cleanly
    state.live.sampleUrls.forEach((url) => URL.revokeObjectURL(url));
    state.live.sampleUrls.clear();

    body.innerHTML = state.samples.length
      ? `<div class="audio-grid">
          ${state.samples
            .map((sm) => {
              const url = URL.createObjectURL(sm.blob);
              state.live.sampleUrls.set(sm.id, url);
              return `
                <div class="surface audio-card">
                  <div class="flex-gap" style="justify-content:space-between">
                    <strong style="font-size:14px">Session #${sm.sessionNumber || 1}</strong>
                    <span class="tag tag-mono">${sm.durationSec}s</span>
                  </div>
                  <div class="text-muted">${esc(sm.topicLabel)} · ${fmtDate(sm.createdAt)}</div>
                  <audio controls src="${url}" preload="metadata"></audio>
                  <div class="flex-gap" style="justify-content:flex-end">
                    <button class="btn btn-ghost btn-sm" data-delsample="${sm.id}" style="color:var(--danger)">Delete</button>
                  </div>
                </div>`;
            })
            .join('')}
        </div>`
      : `<div class="surface empty-state"><h3>No voice samples saved yet</h3><p>During any live session, tap <strong>Save Voice Sample</strong> to capture a 30–60s clip. Compare Month 1 to Month 3 directly inside this archive.</p></div>`;

    body.querySelectorAll('[data-delsample]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delsample;
        await db.deleteSample(id);
        state.samples = state.samples.filter((x) => x.id !== id);
        renderProgressView();
        toast('Voice sample deleted.');
      });
    });
  }
}

/* ---------- VIEW 5: SETTINGS & GOOGLE SHEETS SYNC ---------- */
function renderSettingsView() {
  const container = document.getElementById('view-settings');
  const s = state.settings;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Settings</h1>
        <p class="page-desc">Configure Gemini Live free tier, American voice &amp; pace, Google Sheets sync, and appearance.</p>
      </div>
    </div>

    <div class="settings-grid">
      <!-- Gemini Live & AI -->
      <div class="surface">
        <div class="section-label">Gemini Live API (Free Tier)</div>
        <div class="field">
          <label for="setApiKey">Google AI Studio API Key</label>
          <input class="input input-mono" type="password" id="setApiKey" placeholder="AIzaSy..." value="${esc(s.apiKey)}" autocomplete="off" />
          <span class="hint">Stored locally in IndexedDB on this device only. Free tier works without a credit card from <a href="https://aistudio.google.com/docs/api-key" target="_blank" rel="noopener">Google AI Studio</a>.</span>
        </div>

        <div class="field">
          <label for="setLiveModel">Live Voice Model</label>
          <select class="select" id="setLiveModel">
            <option value="gemini-live-1" ${s.liveModel === 'gemini-live-1' ? 'selected' : ''}>gemini-live-1 (Stable · Free Tier)</option>
            <option value="gemini-4-live" ${s.liveModel === 'gemini-4-live' ? 'selected' : ''}>gemini-4-live (Free Tier)</option>
          </select>
        </div>

        <div class="field">
          <label for="setReportModel">Report Analysis Model</label>
          <select class="select" id="setReportModel">
            <option value="gemini-3.8-flash" ${s.reportModel === 'gemini-3.8-flash' ? 'selected' : ''}>gemini-3.8-flash (Recommended)</option>
            <option value="gemini-3.5-flash-lite" ${s.reportModel === 'gemini-3.5-flash-lite' ? 'selected' : ''}>gemini-3.5-flash-lite (Fastest)</option>
          </select>
        </div>

        <div class="field">
          <label for="setProfileNote">Your Background Context (helps personalize topics)</label>
          <textarea class="textarea" id="setProfileNote">${esc(s.userProfileNote)}</textarea>
        </div>
      </div>

      <!-- Voice & Preferences -->
      <div class="surface">
        <div class="section-label">Voice, Accent &amp; Studio Defaults</div>
        <div class="field">
          <label for="setVoice">Prebuilt Voice (General American accent enforced)</label>
          <select class="select" id="setVoice">
            ${PREBUILT_VOICES.map((v) => `<option value="${v.id}" ${s.voiceName === v.id ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
          </select>
        </div>

        <div class="field">
          <label for="setSpeed">Speaking Pace: <span id="speedVal" style="font-family:var(--font-mono);color:var(--accent)">${s.speakingSpeed}%</span></label>
          <input type="range" id="setSpeed" min="65" max="105" step="5" value="${s.speakingSpeed}" />
          <span class="hint">Default is 80% — calm, measured, clear enunciation without sounding robotic.</span>
        </div>

        <div class="toggle-row">
          <div>
            <div class="t-main">Show transcript during calls</div>
            <div class="t-sub">Off by default so you train listening and natural thinking first.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="setShowTx" ${s.showTranscript ? 'checked' : ''} />
            <span class="switch-track"></span>
          </label>
        </div>

        <div class="toggle-row">
          <div>
            <div class="t-main">Dark Studio Theme</div>
            <div class="t-sub">Easier on the eyes during quiet evening sessions at home.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="setDarkTheme" ${s.theme === 'dark' ? 'checked' : ''} />
            <span class="switch-track"></span>
          </label>
        </div>

        <div class="mt-16">
          <button class="btn btn-primary" id="btnSaveSettings" style="width:100%">Save Preferences</button>
        </div>
      </div>

      <!-- Google Sheets Cloud Sync -->
      <div class="surface">
        <div class="section-label">Google Sheets Sync (Tablet ↔ Laptop)</div>
        <div class="field">
          <label for="setSheetsUrl">Google Apps Script Web App URL</label>
          <input class="input input-mono" type="url" id="setSheetsUrl" placeholder="https://script.google.com/macros/s/.../exec" value="${esc(s.sheetsSyncUrl)}" />
          <span class="hint">Syncs sessions, CEFR scores, error patterns, and vocabulary bank to your Google Sheet. Voice clips stay local on each device.</span>
        </div>

        <div class="toggle-row">
          <div>
            <div class="t-main">Auto-sync after every session</div>
            <div class="t-sub">Pushes each finished report straight to your Sheet.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="setAutoSync" ${s.autoSync ? 'checked' : ''} />
            <span class="switch-track"></span>
          </label>
        </div>

        <div class="flex-gap mt-16">
          <button class="btn btn-primary btn-sm" id="btnPushAll">Push All to Sheet</button>
          <button class="btn btn-secondary btn-sm" id="btnPullAll">Pull from Sheet</button>
          <button class="btn btn-ghost btn-sm" id="btnShowGasHelp">Setup Apps Script</button>
        </div>
      </div>

      <!-- Backup & Reset -->
      <div class="surface">
        <div class="section-label">Local Backup &amp; Storage</div>
        <p class="text-secondary" style="font-size:13.5px;margin-bottom:14px">
          Export all reports, error patterns, and vocabulary as a portable JSON file (your API key is excluded for safety).
        </p>
        <div class="flex-gap">
          <button class="btn btn-secondary btn-sm" id="btnExportJson">Export Backup JSON</button>
          <label class="btn btn-secondary btn-sm" style="cursor:pointer">
            Import JSON
            <input type="file" id="importJsonInput" accept="application/json" class="hidden" />
          </label>
        </div>
        <div style="border-top:1px solid var(--border);margin-top:20px;padding-top:16px">
          <button class="btn btn-ghost btn-sm" id="btnClearData" style="color:var(--danger)">Clear All Local Sessions &amp; Samples</button>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#setSpeed').addEventListener('input', (e) => {
    container.querySelector('#speedVal').textContent = `${e.target.value}%`;
  });

  container.querySelector('#setDarkTheme').addEventListener('change', async (e) => {
    state.settings.theme = e.target.checked ? 'dark' : 'light';
    applyTheme();
    await db.saveSettings(state.settings);
  });

  container.querySelector('#btnSaveSettings').addEventListener('click', async () => {
    state.settings = {
      ...state.settings,
      apiKey: container.querySelector('#setApiKey').value.trim(),
      liveModel: container.querySelector('#setLiveModel').value,
      reportModel: container.querySelector('#setReportModel').value,
      voiceName: container.querySelector('#setVoice').value,
      speakingSpeed: Number(container.querySelector('#setSpeed').value) || 80,
      showTranscript: container.querySelector('#setShowTx').checked,
      sheetsSyncUrl: container.querySelector('#setSheetsUrl').value.trim(),
      autoSync: container.querySelector('#setAutoSync').checked,
      userProfileNote: container.querySelector('#setProfileNote').value.trim()
    };
    await db.saveSettings(state.settings);
    updateRailStats();
    toast('Settings saved locally.');
  });

  container.querySelector('#btnPushAll').addEventListener('click', async () => {
    const url = container.querySelector('#setSheetsUrl').value.trim();
    if (!url) return toast('Enter your Apps Script Web App URL first.');
    state.settings.sheetsSyncUrl = url;
    await db.saveSettings(state.settings);
    setSyncIndicator('syncing', 'Syncing...');
    try {
      await syncAllRecords(url, {
        sessions: state.sessions,
        patterns: state.patterns,
        vocab: state.vocab,
        quizLogs: state.quizLogs
      });
      setSyncIndicator('online', 'Synced to Sheets');
      toast('All records pushed to Google Sheets!');
    } catch (err) {
      setSyncIndicator('error', 'Sync error');
      toast(`Sync failed: ${err.message}`);
    }
  });

  container.querySelector('#btnPullAll').addEventListener('click', async () => {
    const url = container.querySelector('#setSheetsUrl').value.trim();
    if (!url) return toast('Enter your Apps Script Web App URL first.');
    setSyncIndicator('syncing', 'Pulling...');
    try {
      const data = await pullFromSheets(url);
      for (const s of data.sessions || []) await db.saveSession(s);
      for (const p of data.patterns || []) await db.savePattern(p);
      for (const v of data.vocab || []) await db.saveVocab(v);
      for (const q of data.quizLogs || []) await db.saveQuizLog(q);
      await loadAllFromDB();
      setSyncIndicator('online', 'Synced from Sheets');
      toast(`Pulled ${(data.sessions || []).length} sessions from Google Sheets.`);
      renderSettingsView();
    } catch (err) {
      setSyncIndicator('error', 'Pull failed');
      toast(`Pull failed: ${err.message}`);
    }
  });

  container.querySelector('#btnShowGasHelp').addEventListener('click', openGasSetupModal);

  container.querySelector('#btnExportJson').addEventListener('click', async () => {
    const data = await db.exportAllJSON();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadence-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Backup JSON exported.');
  });

  container.querySelector('#importJsonInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      await db.importAllJSON(parsed, state.settings);
      await loadAllFromDB();
      toast('Backup imported successfully.');
      renderSettingsView();
    } catch (err) {
      toast(`Import failed: ${err.message}`);
    }
  });

  container.querySelector('#btnClearData').addEventListener('click', async () => {
    if (!confirm('Delete all local sessions, patterns, vocabulary, and voice samples? Your API key and settings will stay.')) return;
    await db.clearAllData();
    await loadAllFromDB();
    toast('Local history cleared.');
    renderSettingsView();
  });
}

function openGasSetupModal() {
  const modal = document.getElementById('modalContent');
  modal.innerHTML = `
    <h3 class="modal-title">Google Sheets Sync Setup</h3>
    <ol style="padding-left:20px;font-size:14px;line-height:1.65;color:var(--ink-secondary)">
      <li>Create a new Google Sheet named <strong>Cadence C1 Data</strong>.</li>
      <li>Open <strong>Extensions → Apps Script</strong>.</li>
      <li>Paste the contents of <code>apps-script/Code.gs</code> from your project folder.</li>
      <li>Click <strong>Deploy → New deployment → Web app</strong> (Execute as: <em>Me</em>, Access: <em>Anyone</em>).</li>
      <li>Copy the generated <code>https://script.google.com/macros/s/.../exec</code> URL and paste it in Settings.</li>
    </ol>
    <p class="text-muted mt-12">Four formatted tabs (<code>Sessions</code>, <code>ErrorPatterns</code>, <code>Vocabulary</code>, <code>QuizLogs</code>) are created automatically on the first sync.</p>
    <div class="modal-actions">
      <button class="btn btn-secondary" id="btnCopyGasCode">Copy Code.gs</button>
      <button class="btn btn-primary" id="btnCloseModal">Got it</button>
    </div>
  `;
  document.getElementById('modalBackdrop').classList.add('open');
  modal.querySelector('#btnCopyGasCode').addEventListener('click', async () => {
    try {
      const res = await fetch('./apps-script/Code.gs');
      const code = await res.text();
      await navigator.clipboard.writeText(code);
      toast('Code.gs copied! Paste it into Apps Script.');
    } catch {
      toast('Could not copy automatically — open apps-script/Code.gs manually.');
    }
  });
  modal.querySelector('#btnCloseModal').addEventListener('click', () => {
    document.getElementById('modalBackdrop').classList.remove('open');
  });
}

/* ---------- Live Overlay Control Bindings ---------- */
function bindLiveControls() {
  const pttBtn = document.getElementById('pttButton');

  // Pointer-based Push-to-Talk supporting both Tap Mode and Hold Mode cleanly on Android tablets
  pttBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const eng = state.live.engine;
    if (!eng) return;

    if (eng.interactionMode === 'handsfree') {
      // Interrupt AI speech when tapping the orb
      if (eng.isSpeaking) {
        eng._stopAllPlayback();
        setLiveStateLabel('Listening (Hands-Free)...', '');
      }
      return;
    }

    if (state.settings.pttStyle === 'hold') {
      eng.startPTT();
      updateLiveButtonsUI();
    } else {
      // Tap toggle
      if (eng.pttActive) eng.stopPTT();
      else eng.startPTT();
      updateLiveButtonsUI();
    }
  });

  const endHold = () => {
    const eng = state.live.engine;
    if (eng && eng.interactionMode === 'ptt' && state.settings.pttStyle === 'hold' && eng.pttActive) {
      eng.stopPTT();
      updateLiveButtonsUI();
    }
  };
  pttBtn.addEventListener('pointerup', endHold);
  pttBtn.addEventListener('pointercancel', endHold);
  pttBtn.addEventListener('pointerleave', endHold);

  document.getElementById('btnToggleLiveMode').addEventListener('click', async () => {
    const eng = state.live.engine;
    if (!eng) return;
    const next = eng.interactionMode === 'ptt' ? 'handsfree' : 'ptt';
    state.setup.interactionMode = next;
    await eng.switchInteractionMode(next);
    updateLiveButtonsUI();
  });

  document.getElementById('btnTogglePttStyle').addEventListener('click', async () => {
    state.settings.pttStyle = state.settings.pttStyle === 'hold' ? 'tap' : 'hold';
    await db.saveSettings(state.settings);
    updateLiveButtonsUI();
  });

  document.getElementById('btnToggleTranscript').addEventListener('click', () => {
    state.live.transcriptShown = !state.live.transcriptShown;
    document.getElementById('liveTranscript').classList.toggle('hidden', !state.live.transcriptShown);
    document.getElementById('btnToggleTranscript').textContent = state.live.transcriptShown ? 'Hide Transcript' : 'Show Transcript';
  });

  document.getElementById('btnRecordSample').addEventListener('click', async () => {
    const eng = state.live.engine;
    if (!eng) return;
    if (!eng.isRecordingSample) {
      const ok = eng.startSampleRecording();
      if (ok) {
        document.getElementById('sampleRecDot').classList.remove('hidden');
        document.getElementById('sampleRecLabel').textContent = 'Stop & Save Sample';
        toast('Recording voice sample — tap again anytime to save.');
      } else {
        toast('Audio sample recording is not supported in this browser.');
      }
    } else {
      const sample = await eng.stopSampleRecording();
      document.getElementById('sampleRecDot').classList.add('hidden');
      document.getElementById('sampleRecLabel').textContent = 'Save Voice Sample';
      if (sample && sample.blob && sample.blob.size > 0) {
        const rec = {
          id: uid('sample'),
          createdAt: new Date().toISOString(),
          sessionNumber: state.sessions.length + 1,
          topicLabel: state.live.meta?.topicLabel || 'Speaking Session',
          durationSec: sample.durationSec,
          mimeType: sample.mimeType,
          blob: sample.blob
        };
        await db.saveSample(rec);
        state.samples.unshift(rec);
        toast(`Voice sample saved (${sample.durationSec}s) to Progress → Voice Archive.`);
      }
    }
  });

  document.getElementById('btnEndSession').addEventListener('click', endLiveSession);
}

/* ---------- Bootstrap ---------- */
async function loadAllFromDB() {
  state.settings = await db.getSettings(DEFAULT_SETTINGS);
  const [sessions, patterns, vocab, samples, quizLogs] = await Promise.all([
    db.getSessions(),
    db.getPatterns(),
    db.getVocab(),
    db.getSamples(),
    db.getQuizLogs()
  ]);
  state.sessions = sessions;
  state.patterns = patterns;
  state.vocab = vocab;
  state.samples = samples;
  state.quizLogs = quizLogs;
  state.setup.interactionMode = state.settings.interactionMode || 'ptt';
  const nextD = getNextDiagnosticStep();
  if (nextD) {
    state.setup.useDiagnostic = true;
    state.setup.diagnosticStep = nextD;
  } else {
    state.setup.useDiagnostic = false;
  }
}

async function init() {
  await loadAllFromDB();
  applyTheme();

  // Bind navigation
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Close modal on backdrop click
  document.getElementById('modalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') e.currentTarget.classList.remove('open');
  });

  bindLiveControls();
  renderCurrentView();

  // Register Service Worker for offline PWA install on Android tablets
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
