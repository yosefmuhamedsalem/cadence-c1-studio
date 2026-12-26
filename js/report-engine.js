/* ============================================================================
   Post-Session Analysis Engine (Gemini REST generateContent)
   Produces structured JSON report covering:
   - Overall CEFR estimate + numeric score (0-100)
   - 5 skill scores: Grammar, Fluency, Vocabulary/C1, Pronunciation/Intonation, Coherence
   - Every incorrect sentence + correction + C1 Upgrade (NO repeat drills) + explanation
   - Recurring Error Patterns (linked with historical patterns)
   - Spoken Delivery observations (grounded in Gemini Live audio audit)
   - New C1 Vocabulary / Collocations + Recall Quiz questions
   ============================================================================ */

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

function extractJson(rawText) {
  if (!rawText) throw new Error('Empty response from analysis model.');
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Could not locate JSON in model output.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function callGemini(apiKey, model, prompt) {
  const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.25,
        responseMimeType: 'application/json'
      }
    })
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Analysis HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return extractJson(text);
}

export async function generateSessionReport({
  settings,
  sessionMeta,
  transcript,
  deliveryAudit,
  pastPatterns = [],
  sessionNumber = 1
}) {
  const formattedTranscript = transcript
    .map((t) => `${t.role === 'user' ? 'LEARNER' : 'CADENCE'}: ${t.text}`)
    .join('\n');

  const knownPatternsText = pastPatterns.length
    ? pastPatterns
        .slice(0, 10)
        .map((p) => `- ${p.name} (category: ${p.category}, seen ${p.count}x)`)
        .join('\n')
    : 'None recorded yet.';

  const prompt = `
You are an expert C1 English speaking assessor and executive communication coach.
Analyze the following English speaking session STRICTLY in English (zero Arabic, zero other languages).

SESSION METADATA:
- Session #: ${sessionNumber}
- Type: ${sessionMeta.diagnosticStep ? `Diagnostic Assessment ${sessionMeta.diagnosticStep.step} of 5 (${sessionMeta.diagnosticStep.title})` : sessionMeta.mode}
- Persona: ${sessionMeta.persona}
- Topic: ${sessionMeta.topicLabel}
- Duration: ${Math.round((sessionMeta.durationSec || 0) / 60 * 10) / 10} minutes

AUDIO DELIVERY AUDIT (heard live by Gemini Live during the call):
${deliveryAudit || 'No live delivery audit returned; estimate fluency/filler observations from transcript phrasing only and note that audio-level pronunciation notes were unavailable.'}

KNOWN HISTORICAL ERROR PATTERNS:
${knownPatternsText}

FULL TRANSCRIPT:
${formattedTranscript}

INSTRUCTIONS:
1. Identify EVERY meaningful grammar, word-choice, preposition, article, tense, sentence-structure, or phrasing mistake made by the LEARNER.
2. For each mistake, provide:
   - original: exact sentence/phrase the learner said
   - corrected: clean, grammatically accurate natural US English version
   - c1Upgrade: sharper, natural C1 executive phrasing (for reading/reference only; NEVER tell the user to repeat it aloud)
   - category: one of "Grammar", "Tense & Aspect", "Prepositions & Articles", "Word Choice", "Sentence Structure", "Fluency & Fillers", "Pronunciation & Intonation"
   - explanation: crisp 1-sentence reason why
3. Group mistakes into recurring "errorPatterns" (name, category, severity: "high"|"medium"|"low", occurrences: integer, advice: crisp action tip). Reuse exact names from KNOWN HISTORICAL ERROR PATTERNS when the same pattern reappears!
4. Score strictly and honestly on 0–100 scale aligned to CEFR (A2: 30-44, B1: 45-59, B1+: 60-67, B2: 68-77, B2+: 78-84, C1: 85-93, C2: 94-100).
5. Extract 4–6 high-value C1 vocabulary items / collocations tailored to what the learner talked about (term, definition, example).
6. Generate 2–3 multiple-choice quiz questions based on the learner's ACTUAL mistakes and new C1 expressions (each with prompt, original optional string, 4 options, correctIndex 0-3, explanation, type: "error"|"upgrade"|"vocab").

Return ONLY valid JSON matching this exact schema:
{
  "cefrLevel": "B2",
  "overallScore": 72,
  "scores": {
    "grammar": 70,
    "fluency": 74,
    "vocabulary": 68,
    "pronunciation": 73,
    "coherence": 75
  },
  "executiveSummary": "2-3 sentences summarizing strengths and highest-leverage shift toward C1.",
  "strengths": ["bullet 1", "bullet 2", "bullet 3"],
  "deliveryNotes": {
    "pronunciation": "specific note on clarity and any mispronounced words heard",
    "pacing": "note on speed and pausing",
    "fillers": "note on hesitation/filler words noticed",
    "intonation": "note on stress, rhythm, and confidence"
  },
  "mistakes": [
    {
      "original": "...",
      "corrected": "...",
      "c1Upgrade": "...",
      "category": "Grammar",
      "explanation": "..."
    }
  ],
  "errorPatterns": [
    {
      "name": "Short pattern title",
      "category": "Grammar",
      "severity": "high",
      "occurrences": 3,
      "advice": "Concrete habit shift for next session"
    }
  ],
  "newVocab": [
    {
      "term": "navigating trade-offs",
      "definition": "carefully balancing competing priorities or risks",
      "example": "As a production lead, I spend much of my week navigating trade-offs between throughput and quality."
    }
  ],
  "nextSessionFocus": "Specific 1-2 sentence recommendation for the next session.",
  "quizQuestions": [
    {
      "type": "upgrade",
      "prompt": "...",
      "original": "...",
      "options": ["A", "B", "C", "D"],
      "correctIndex": 0,
      "explanation": "..."
    }
  ]
}
`;

  let analysis;
  try {
    analysis = await callGemini(settings.apiKey, settings.reportModel || 'gemini-3.8-flash', prompt);
  } catch (err) {
    // Graceful fallback to lightweight free-tier model if primary is rate-limited
    analysis = await callGemini(
      settings.apiKey,
      settings.fallbackReportModel || 'gemini-3.5-flash-lite',
      prompt
    );
  }

  return normalizeReport(analysis);
}

function clamp(n, fallback = 65) {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function normalizeReport(r) {
  return {
    cefrLevel: r.cefrLevel || 'B2',
    overallScore: clamp(r.overallScore, 68),
    scores: {
      grammar: clamp(r.scores?.grammar, 68),
      fluency: clamp(r.scores?.fluency, 68),
      vocabulary: clamp(r.scores?.vocabulary, 66),
      pronunciation: clamp(r.scores?.pronunciation, 70),
      coherence: clamp(r.scores?.coherence, 70)
    },
    executiveSummary: r.executiveSummary || 'Solid speaking session with clear areas to elevate toward C1 precision.',
    strengths: Array.isArray(r.strengths) ? r.strengths.slice(0, 5) : [],
    deliveryNotes: {
      pronunciation: r.deliveryNotes?.pronunciation || 'Clear overall intelligibility.',
      pacing: r.deliveryNotes?.pacing || 'Measured conversational pace.',
      fillers: r.deliveryNotes?.fillers || 'Monitor pauses and filler words as topics grow more complex.',
      intonation: r.deliveryNotes?.intonation || 'Continue emphasizing key content words for stronger executive rhythm.'
    },
    mistakes: Array.isArray(r.mistakes) ? r.mistakes : [],
    errorPatterns: Array.isArray(r.errorPatterns) ? r.errorPatterns : [],
    newVocab: Array.isArray(r.newVocab) ? r.newVocab : [],
    nextSessionFocus: r.nextSessionFocus || 'Focus on applying your top C1 upgrades naturally in the next conversation.',
    quizQuestions: Array.isArray(r.quizQuestions) ? r.quizQuestions : []
  };
}
