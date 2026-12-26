/* ============================================================================
   Spaced-Repetition Recall Quiz Builder
   Specifically pulls items from 6–10+ sessions ago (long-term recall!)
   plus newly learned expressions and recurring error patterns.
   ============================================================================ */

import { STARTER_QUIZ_ITEMS } from './config.js';

export function buildRecallQuizQueue(sessions, vocab, patterns, maxQuestions = 6) {
  const pool = [];
  const totalSessions = sessions.length;

  // 1. Collect quiz questions embedded in historical reports
  sessions.forEach((s) => {
    const sNum = s.sessionNumber || 1;
    const age = totalSessions - sNum;
    const isLongTermWindow = age >= 5; // ~6 to 10+ sessions ago priority!
    const isVeryRecent = age <= 1;

    (s.report?.quizQuestions || []).forEach((q, idx) => {
      if (!q?.prompt || !Array.isArray(q.options) || q.options.length < 2) return;
      let priority = 10;
      if (isLongTermWindow) priority = 100 + Math.min(age, 15); // prioritize older memories
      else if (isVeryRecent) priority = 75;
      else priority = 40;

      pool.push({
        id: `q-${s.id}-${idx}`,
        type: q.type || 'upgrade',
        source: isLongTermWindow ? `Session #${sNum} (${age} sessions ago)` : `Session #${sNum}`,
        sessionNumber: sNum,
        priority,
        prompt: q.prompt,
        original: q.original || '',
        options: q.options,
        correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : 0,
        explanation: q.explanation || ''
      });
    });
  });

  // 2. Dynamically build extra vocab recall cards if bank has items
  if (vocab.length >= 4) {
    const sortedVocab = [...vocab].sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));
    const candidates = sortedVocab.slice(0, 4);
    candidates.forEach((item) => {
      const distractors = vocab
        .filter((v) => v.id !== item.id && v.definition !== item.definition)
        .sort(() => Math.random() - 0.5)
        .slice(0, 3);
      if (distractors.length < 3) return;
      const options = [item.definition, ...distractors.map((d) => d.definition)];
      const shuffled = options
        .map((text, i) => ({ text, correct: i === 0 }))
        .sort(() => Math.random() - 0.5);
      const sNum = item.sessionNumber || 1;
      const age = Math.max(0, totalSessions - sNum);
      pool.push({
        id: `v-${item.id}`,
        vocabId: item.id,
        type: 'vocab',
        source: age >= 5 ? `Vocab · ${age} sessions ago` : `Vocab · Session #${sNum}`,
        sessionNumber: sNum,
        priority: age >= 5 ? 95 : 55,
        prompt: `What is the best meaning of "${item.term}"?`,
        original: '',
        options: shuffled.map((o) => o.text),
        correctIndex: shuffled.findIndex((o) => o.correct),
        explanation: item.example ? `Example: "${item.example}"` : ''
      });
    });
  }

  // 3. Sort by priority descending with gentle randomness inside same band
  pool.sort((a, b) => (b.priority + Math.random() * 6) - (a.priority + Math.random() * 6));

  // If brand-new user has no real sessions yet, return clearly labeled Starter Pack
  if (pool.length === 0) {
    return STARTER_QUIZ_ITEMS.map((item) => ({ ...item }));
  }

  return pool.slice(0, maxQuestions);
}

export function countDueRecallItems(sessions, vocab) {
  const realCount =
    sessions.reduce((acc, s) => acc + (s.report?.quizQuestions?.length || 0), 0) +
    (vocab.length >= 4 ? Math.min(4, vocab.length) : 0);
  return Math.min(6, realCount);
}
