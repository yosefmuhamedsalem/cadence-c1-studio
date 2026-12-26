/* ============================================================================
   Cadence Configuration — Diagnostic Plan, Modes, Personas, Topics & Prompts
   100% English-Only Immersion · American Accent · 80% Speaking Pace Default
   ============================================================================ */

export const DEFAULT_SETTINGS = {
  apiKey: '',
  liveModel: 'gemini-live-1',
  reportModel: 'gemini-3.8-flash',
  fallbackReportModel: 'gemini-3.5-flash-lite',
  voiceName: 'Puck',           // Natural American-English friendly prebuilt voice
  speakingSpeed: 80,           // User requested ~80% of normal speed
  interactionMode: 'ptt',      // 'ptt' | 'handsfree'
  pttStyle: 'tap',             // 'tap' | 'hold'
  showTranscript: false,       // Hidden by default to train listening & thinking
  sheetsSyncUrl: '',           // Deployed Google Apps Script Web App URL
  autoSync: true,
  theme: 'light',              // 'light' | 'dark'
  userProfileNote: 'Mechanical engineer (10 years experience in production, OEE, Kaizen, OPL, quality & operations) transitioning toward senior opportunities and exploring practical business/trade.'
};

export const PREBUILT_VOICES = [
  { id: 'Puck', label: 'Puck — Warm, clear American conversational' },
  { id: 'Charon', label: 'Charon — Calm, deep executive tone' },
  { id: 'Kore', label: 'Kore — Crisp, articulate studio voice' },
  { id: 'Fenrir', label: 'Fenrir — Energetic, confident debater' },
  { id: 'Aoede', label: 'Aoede — Smooth, measured coaching voice' },
  { id: 'Zephyr', label: 'Zephyr — Bright, natural everyday pace' }
];

export const DIAGNOSTIC_SESSIONS = [
  {
    step: 1,
    title: 'Everyday Fluency',
    focus: 'Daily routines, comfort, past experiences, natural turn-taking',
    topicId: 'daily-life',
    mode: 'normal',
    persona: 'partner',
    prompt: 'Diagnostic Session 1 of 5 (Everyday Fluency). Start with a warm hello, then guide the learner through natural questions about their daily routine, a memorable recent week, and something they recently changed or learned. Keep questions open-ended so they speak for 30–60 seconds per turn.'
  },
  {
    step: 2,
    title: 'Storytelling & Sequence',
    focus: 'Narrative flow, past/present tense accuracy, transitions & detail',
    topicId: 'decisions',
    mode: 'normal',
    persona: 'coach',
    prompt: 'Diagnostic Session 2 of 5 (Storytelling & Sequence). Ask the learner to walk you through two real stories: a challenging decision they made and a problem they solved unexpectedly. Probe gently for context, sequence, cause-and-effect, and lessons learned.'
  },
  {
    step: 3,
    title: 'Opinion & Reasoning',
    focus: 'Defending viewpoints, nuance, hedging, C1 connectors & debate poise',
    topicId: 'psychology',
    mode: 'debate',
    persona: 'debater',
    prompt: 'Diagnostic Session 3 of 5 (Opinion & Reasoning). Discuss thought-provoking ideas about habits, emotional control, or modern technology. Respectfully play devil’s advocate on one point so the learner practices structuring arguments and counterarguments.'
  },
  {
    step: 4,
    title: 'Engineering & Leadership',
    focus: 'Technical clarity, metrics (OEE, Scrap, Kaizen), stakeholder communication',
    topicId: 'engineering',
    mode: 'normal',
    persona: 'interviewer',
    prompt: 'Diagnostic Session 4 of 5 (Engineering & Leadership). Have a realistic professional conversation about improving production efficiency, handling downtime or scrap, running a Kaizen or OPL initiative, and aligning a team under pressure.'
  },
  {
    step: 5,
    title: 'Spontaneous Roleplay',
    focus: 'Real-world agility, persuasion, negotiation & composure under pressure',
    topicId: 'business-trade',
    mode: 'roleplay',
    persona: 'interviewer',
    prompt: 'Diagnostic Session 5 of 5 (Spontaneous Roleplay). Run a realistic negotiation or proposal roleplay: either pitching an operational improvement budget to a skeptical plant director, or negotiating pricing and risk terms with a new supplier. Push back realistically once or twice.'
  }
];

export const SESSION_MODES = [
  {
    id: 'normal',
    label: 'Natural Conversation',
    desc: 'Open, flowing dialogue on any chosen topic.'
  },
  {
    id: 'debate',
    label: 'Debate Mode',
    desc: 'AI respectfully challenges your viewpoint so you build C1 arguments.'
  },
  {
    id: 'interview',
    label: 'Job Interview',
    desc: 'Realistic behavioral & technical interview practice.'
  },
  {
    id: 'roleplay',
    label: 'Roleplay',
    desc: 'Act out meetings, negotiations, leadership & trade scenarios.'
  }
];

export const PERSONAS = [
  {
    id: 'coach',
    label: 'Calm Coach',
    desc: 'Patient, structured, draws out fuller answers with thoughtful follow-ups.',
    instruction: 'Act as a calm, encouraging executive speaking coach. Ask clear open-ended questions that gently stretch the learner into richer explanations and C1 reasoning. Never correct mistakes during the live conversation.'
  },
  {
    id: 'partner',
    label: 'Friendly Colleague',
    desc: 'Relaxed, natural everyday chat to build confidence and rhythm.',
    instruction: 'Act as a warm, sharp American colleague and conversation partner. Keep the exchange natural, relatable, and conversational—react genuinely to what they say before asking the next natural follow-up.'
  },
  {
    id: 'interviewer',
    label: 'Strict Interviewer',
    desc: 'Professional, analytical, probes for data, clarity, and structure.',
    instruction: 'Act as a sharp, fair American hiring manager or plant director. Probe for concrete examples, measurable outcomes, trade-offs, and concise structured answers. Stay courteous but maintain high executive standards.'
  },
  {
    id: 'debater',
    label: 'Sharp Debater',
    desc: 'Respectful devil’s advocate who pushes you to defend every claim.',
    instruction: 'Act as an articulate, respectful debate partner. Steelman the opposite side of whatever argument the learner makes, ask incisive questions about assumptions and evidence, and push them to nuance their position.'
  }
];

export const TOPICS = [
  { id: 'smart', label: 'Smart Pick (Weak Spots)', desc: 'Automatically targets your recurring error patterns and overdue vocabulary.' },
  { id: 'daily-life', label: 'Daily Life & Habits', desc: 'Routines, family, travel, city life, health, and everyday stories.' },
  { id: 'culture', label: 'General Culture & Ideas', desc: 'Books, history, societies, leadership philosophies, and big questions.' },
  { id: 'tech', label: 'Technology & AI', desc: 'Automation, AI tools, future of work, digital habits, and innovation.' },
  { id: 'psychology', label: 'Psychology & Mindset', desc: 'Emotional control, focus, stress management, overthinking, and self-mastery.' },
  { id: 'decisions', label: 'Decision-Making & Strategy', desc: 'Weighing trade-offs, risk, priorities, career pivots, and clarity.' },
  { id: 'engineering', label: 'Mechanical Engineering & Ops', desc: 'Production lines, OEE, scrap reduction, Kaizen, OPL, labor utilization, teams.' },
  { id: 'job-interview', label: 'Job Interviews (10+ Yrs)', desc: 'Senior engineering, operations leadership, STAR stories, salary talks.' },
  { id: 'business-trade', label: 'Business, Trade & Negotiation', desc: 'Buying & selling, margins, supplier terms, testing demand, cash flow.' },
  { id: 'surprise', label: 'Surprise Me', desc: 'Unexpected topic to build spontaneous real-time agility.' }
];

export const TOPIC_STARTERS = {
  'smart': 'Review the learner’s recurring patterns and recently learned phrases naturally by steering the conversation where they can apply them without announcing a test.',
  'daily-life': 'Everyday life, personal routines, small frustrations, weekend plans, and meaningful daily experiences.',
  'culture': 'Culture, social norms, education, history, global perspectives, and timeless ideas.',
  'tech': 'Technology, practical AI adoption, workplace automation, information overload, and future skills.',
  'psychology': 'Emotional regulation, self-awareness, breaking overthinking cycles, discipline, and staying calm under pressure.',
  'decisions': 'High-stakes personal and career decisions, trade-offs, uncertainty, long-term thinking, and opportunity cost.',
  'engineering': 'Mechanical engineering leadership, manufacturing operations, OEE improvement, scrap/downtime analysis, Kaizen, OPL standards, labor utilization, and cross-functional communication.',
  'job-interview': 'Senior mechanical/operations engineering interviews: leadership impact, KPI-driven results, conflict resolution, and explaining complex technical decisions clearly.',
  'business-trade': 'Practical entrepreneurship and trading: evaluating product demand, pricing margins, negotiating with suppliers, managing risk with limited capital, and cash flow discipline.',
  'surprise': 'Pick an intriguing, fresh, slightly unexpected real-world topic suitable for an ambitious adult professional aiming for C1 fluency.'
};

export function buildLiveSystemInstruction({
  settings,
  mode,
  persona,
  topicId,
  customTopic,
  diagnosticStep,
  weakPatterns = [],
  targetVocab = []
}) {
  const personaObj = PERSONAS.find((p) => p.id === persona) || PERSONAS[0];
  const speedPct = settings.speakingSpeed || 80;
  const topicDesc = customTopic?.trim()
    ? `Custom topic chosen by the learner: "${customTopic.trim()}".`
    : TOPIC_STARTERS[topicId] || TOPIC_STARTERS['daily-life'];

  const modeRule =
    mode === 'debate'
      ? 'MODE — DEBATE: After the learner states a view, take a respectful opposing stance and invite them to rebut or qualify their claim.'
      : mode === 'interview'
      ? 'MODE — JOB INTERVIEW: Conduct a realistic professional interview. Ask one focused question at a time, follow up on vague points, and press for measurable impact.'
      : mode === 'roleplay'
      ? 'MODE — ROLEPLAY: Stay fully in character inside a realistic scenario related to the topic. Introduce a gentle objection or constraint to test agility.'
      : 'MODE — NATURAL CONVERSATION: Hold a rich, authentic back-and-forth conversation that invites detailed answers.';

  const diagRule = diagnosticStep
    ? `\nDIAGNOSTIC ASSESSMENT CONTEXT:\n${diagnosticStep.prompt}\nListen carefully to gather rich evidence of grammar range, sentence structure, vocabulary depth, fluency, coherence, and pronunciation clarity.`
    : '';

  const weakBlock = weakPatterns.length
    ? `\nKNOWN RECURRING PATTERNS TO NATURALLY TEST (do NOT mention them directly; just create opportunities to speak sentences that exercise them): ${weakPatterns.slice(0, 4).map((p) => p.name).join('; ')}.`
    : '';

  const vocabBlock = targetVocab.length
    ? `\nOPTIONAL TARGET EXPRESSIONS (weave 1–2 naturally into your own American phrasing when appropriate): ${targetVocab.slice(0, 4).map((v) => v.term).join(', ')}.`
    : '';

  return [
    'You are Cadence, a real-time English-only speaking partner and coach.',
    'STRICT LANGUAGE RULE: Speak ONLY in English at all times. Never translate into Arabic or any other language, and never switch languages even briefly.',
    `ACCENT & VOICE: Always speak in a natural, neutral General American accent (US English vocabulary, phrasing, and pronunciation).`,
    `SPEAKING PACE: Speak at approximately ${speedPct}% of normal conversational speed—calm, unhurried, and crystal-clear enunciation, with natural pauses between clauses. Do not sound robotic or overly stretched.`,
    'NO LIVE CORRECTIONS RULE: Do NOT correct grammar, vocabulary, or pronunciation mistakes during the live conversation. Keep the conversation flowing smoothly so fluency and confidence stay high. Save all corrections for the written end-of-session PDF report.',
    'NO REPEAT DRILLS RULE: Never ask the user to repeat sentences after you or do shadowing drills.',
    'TURN DISCIPLINE: Keep your turns concise (2 to 4 natural sentences, ending with one clear question or prompt) so the learner speaks 70%+ of the time.',
    `PERSONA: ${personaObj.instruction}`,
    modeRule,
    `TOPIC FOCUS: ${topicDesc}`,
    `LEARNER CONTEXT: ${settings.userProfileNote || 'Adult professional aiming for practical C1 speaking fluency.'}`,
    diagRule,
    weakBlock,
    vocabBlock,
    'When the user sends a hidden message beginning with [SYSTEM_END_DELIVERY_AUDIT], stop playing your persona immediately and return ONLY concise plain-text observations of the learner’s spoken delivery across the call (clarity, pacing, hesitation/fillers, intonation, and any noticeably mispronounced words you actually heard). No greeting, no closing fluff.'
  ].filter(Boolean).join('\n\n');
}

/* Sample starter data shown clearly as labeled starter content before Session 1 */
export const STARTER_QUIZ_ITEMS = [
  {
    id: 'starter-1',
    type: 'upgrade',
    source: 'Starter Pack',
    sessionNumber: 0,
    prompt: 'Upgrade this everyday sentence to a sharper C1 executive phrasing:',
    original: 'The machine stops a lot because we don’t have a good plan to fix it early.',
    options: [
      'The line experiences recurring downtime due to the lack of a preventive maintenance framework.',
      'The machine stops many times because our fixing plan is very bad.',
      'We have a big problem with stopping machines every day because no early fixing.',
      'The machine is stopping very frequently since we don’t make good plans.'
    ],
    correctIndex: 0,
    explanation: '"Recurring downtime" and "preventive maintenance framework" replace vague words ("stops a lot", "good plan") with precise C1 professional collocations.'
  },
  {
    id: 'starter-2',
    type: 'vocab',
    source: 'Starter Pack',
    sessionNumber: 0,
    prompt: 'Which C1 phrase best means "balancing competing priorities carefully"?',
    options: [
      'Navigating trade-offs',
      'Making big things happen',
      'Going forward quickly',
      'Looking into the issue'
    ],
    correctIndex: 0,
    explanation: '"Navigating trade-offs" is a high-value C1 collocation for engineering, leadership, and business decisions.'
  },
  {
    id: 'starter-3',
    type: 'error',
    source: 'Starter Pack',
    sessionNumber: 0,
    prompt: 'Choose the grammatically accurate sentence:',
    options: [
      'Despite facing tight margins, we managed to test demand without overcommitting capital.',
      'Despite of facing tight margins, we managed to test demand.',
      'Although facing tight margins, but we managed to test demand.',
      'In spite we faced tight margins, we tested demand safely.'
    ],
    correctIndex: 0,
    explanation: 'Use "despite + noun/-ing" without "of", and never pair "although" with "but" in the same sentence.'
  },
  {
    id: 'starter-4',
    type: 'upgrade',
    source: 'Starter Pack',
    sessionNumber: 0,
    prompt: 'Which response sounds most poised in a C1 Debate?',
    options: [
      'While I see the merit in that approach, it overlooks the downstream cost of excess inventory.',
      'Maybe you are right, but I think your idea is bad for storage.',
      'No, I don’t agree with you because inventory is too much money.',
      'I think this is a problem you didn’t think about before.'
    ],
    correctIndex: 0,
    explanation: '"While I see the merit in..., it overlooks..." uses C1 concession framing to disagree with authority and tact.'
  }
];
