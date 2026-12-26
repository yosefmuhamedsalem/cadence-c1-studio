/* ============================================================================
   Lightweight Responsive SVG Charts for Progress Tracking
   Zero external chart dependencies — crisp on Retina tablets & dark mode.
   ============================================================================ */

export function renderTrendChartSVG(sessions) {
  const ordered = [...sessions]
    .filter((s) => s.report && Number.isFinite(s.report.overallScore))
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .slice(-16);

  if (ordered.length === 0) {
    return `<div class="empty-state" style="padding:36px 12px"><p>Complete your first speaking session to plot your C1 progression line.</p></div>`;
  }

  const W = 560;
  const H = 220;
  const padL = 38;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const minY = 30;
  const maxY = 100;
  const xOf = (i) =>
    ordered.length === 1 ? padL + plotW / 2 : padL + (i / (ordered.length - 1)) * plotW;
  const yOf = (val) => padT + plotH - ((Math.max(minY, Math.min(maxY, val)) - minY) / (maxY - minY)) * plotH;

  // Grid & C1 threshold line (85)
  const ticks = [40, 55, 70, 85, 100];
  const grid = ticks
    .map((t) => {
      const y = yOf(t);
      const isC1 = t === 85;
      return `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"
              stroke="${isC1 ? 'var(--amber)' : 'var(--border)'}"
              stroke-width="${isC1 ? 1.4 : 1}"
              stroke-dasharray="${isC1 ? '5 4' : 'none'}" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10.5"
              font-family="JetBrains Mono, monospace"
              fill="${isC1 ? 'var(--amber)' : 'var(--ink-muted)'}">${isC1 ? 'C1 85' : t}</text>
      `;
    })
    .join('');

  const pts = ordered.map((s, i) => [xOf(i), yOf(s.report.overallScore), s]);
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1][0].toFixed(1)} ${padT + plotH} L ${pts[0][0].toFixed(1)} ${padT + plotH} Z`;

  const dots = pts
    .map(([x, y, s]) => {
      const label = `#${s.sessionNumber || ''}`;
      return `
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5">
          <title>Session ${label}: ${s.report.overallScore} (${s.report.cefrLevel})</title>
        </circle>
        <text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10"
              font-family="JetBrains Mono, monospace" fill="var(--ink-muted)">${label}</text>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Overall speaking score progression chart">
      ${grid}
      <path d="${areaPath}" fill="var(--accent)" opacity="0.1" />
      <path d="${linePath}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
      ${dots}
    </svg>
  `;
}

export function renderSkillsRadarBarSVG(sessions) {
  const scored = sessions.filter((s) => s.report?.scores);
  if (!scored.length) {
    return `<div class="empty-state" style="padding:36px 12px"><p>Skill averages appear here after your first evaluated session.</p></div>`;
  }

  const keys = [
    ['grammar', 'Grammar'],
    ['fluency', 'Fluency'],
    ['vocabulary', 'C1 Vocab'],
    ['pronunciation', 'Pronunciation'],
    ['coherence', 'Coherence']
  ];

  const avg = (key) =>
    Math.round(scored.reduce((acc, s) => acc + (Number(s.report.scores[key]) || 0), 0) / scored.length);

  const W = 400;
  const H = 220;
  const rowH = 38;
  const startY = 24;
  const barX = 112;
  const barW = 232;

  const rows = keys
    .map(([key, label], idx) => {
      const val = avg(key);
      const y = startY + idx * rowH;
      const fillW = Math.max(4, (val / 100) * barW);
      const isWeak = val < 72;
      return `
        <text x="6" y="${y + 13}" font-size="12.5" font-weight="600" fill="var(--ink)">${label}</text>
        <rect x="${barX}" y="${y + 2}" width="${barW}" height="14" rx="7" fill="var(--bg-subtle)" />
        <rect x="${barX}" y="${y + 2}" width="${fillW.toFixed(1)}" height="14" rx="7" fill="${isWeak ? 'var(--amber)' : 'var(--accent)'}" />
        <line x1="${barX + barW * 0.85}" y1="${y - 1}" x2="${barX + barW * 0.85}" y2="${y + 19}" stroke="var(--ink-muted)" stroke-width="1" stroke-dasharray="2 2" opacity="0.55" />
        <text x="${W - 8}" y="${y + 13}" text-anchor="end" font-size="12" font-weight="700" font-family="JetBrains Mono, monospace" fill="var(--ink)">${val}</text>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Average skill scores compared to C1 benchmark">
      ${rows}
      <text x="${barX + barW * 0.85}" y="${H - 4}" text-anchor="middle" font-size="10" font-family="JetBrains Mono, monospace" fill="var(--ink-muted)">C1 target (85)</text>
    </svg>
  `;
}
