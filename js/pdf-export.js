/* ============================================================================
   Cadence Vector PDF Exporter (jsPDF with clean multi-page editorial layout)
   Falls back seamlessly to native browser Print-to-PDF if jsPDF CDN is offline.
   ============================================================================ */

export function downloadReportPDF(session) {
  const jspdfLib = window.jspdf;
  if (!jspdfLib || !jspdfLib.jsPDF) {
    // Offline fallback: open native Save-as-PDF print layout
    window.print();
    return false;
  }

  const { jsPDF } = jspdfLib;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 44;
  const contentW = pageW - margin * 2;

  const colors = {
    emerald: [15, 92, 77],
    amber: [194, 109, 45],
    ink: [26, 29, 33],
    muted: [100, 108, 118],
    line: [222, 218, 208],
    bgSoft: [246, 244, 239],
    danger: [180, 62, 59],
    success: [31, 122, 83]
  };

  let y = margin;

  function ensureSpace(needed) {
    if (y + needed > pageH - margin - 24) {
      doc.addPage();
      y = margin;
    }
  }

  function addSectionTitle(title) {
    ensureSpace(34);
    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...colors.emerald);
    doc.text(title.toUpperCase(), margin, y);
    y += 6;
    doc.setDrawColor(...colors.line);
    doc.setLineWidth(0.8);
    doc.line(margin, y, pageW - margin, y);
    y += 14;
  }

  const rep = session.report || {};
  const dateStr = new Date(session.createdAt).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric'
  });
  const mins = Math.max(1, Math.round((session.durationSec || 0) / 60));

  // Header Banner
  doc.setFillColor(...colors.emerald);
  doc.roundedRect(margin, y, contentW, 84, 10, 10, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('CADENCE  |  C1 SPEAKING STUDIO REPORT', margin + 20, y + 24);

  doc.setFontSize(17);
  const titleLines = doc.splitTextToSize(session.topicLabel || 'Speaking Session', contentW - 150);
  doc.text(titleLines[0], margin + 20, y + 48);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const metaLine = `Session #${session.sessionNumber || 1}  ·  ${session.diagnosticLabel || session.modeLabel}  ·  ${mins} min  ·  ${dateStr}`;
  doc.text(metaLine, margin + 20, y + 67);

  // CEFR Pill inside header
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(pageW - margin - 102, y + 14, 84, 56, 8, 8, 'F');
  doc.setTextColor(...colors.emerald);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('EST. LEVEL', pageW - margin - 60, y + 30, { align: 'center' });
  doc.setFontSize(22);
  doc.text(String(rep.cefrLevel || 'B2'), pageW - margin - 60, y + 52, { align: 'center' });
  doc.setFontSize(9);
  doc.text(`${rep.overallScore || 0} / 100`, pageW - margin - 60, y + 64, { align: 'center' });

  y += 102;

  // Executive Summary
  addSectionTitle('Executive Summary');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(...colors.ink);
  const sumLines = doc.splitTextToSize(rep.executiveSummary || '', contentW);
  doc.text(sumLines, margin, y);
  y += sumLines.length * 14.5 + 8;

  // 5 Skill Score Bars
  addSectionTitle('Skill Breakdown');
  const skills = [
    ['Grammar & Structure', rep.scores?.grammar ?? 0],
    ['Fluency & Rhythm', rep.scores?.fluency ?? 0],
    ['Vocabulary & C1 Range', rep.scores?.vocabulary ?? 0],
    ['Pronunciation & Intonation', rep.scores?.pronunciation ?? 0],
    ['Coherence & Reasoning', rep.scores?.coherence ?? 0]
  ];
  const barW = contentW - 190;
  skills.forEach(([label, score]) => {
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...colors.ink);
    doc.text(label, margin, y + 4);
    doc.setFillColor(...colors.bgSoft);
    doc.roundedRect(margin + 150, y - 4, barW, 8, 4, 4, 'F');
    doc.setFillColor(...colors.emerald);
    doc.roundedRect(margin + 150, y - 4, Math.max(6, (score / 100) * barW), 8, 4, 4, 'F');
    doc.setTextColor(...colors.emerald);
    doc.text(`${score}`, pageW - margin, y + 4, { align: 'right' });
    y += 20;
  });

  // Delivery Notes (Audio-grounded)
  if (rep.deliveryNotes) {
    addSectionTitle('Spoken Delivery & Pronunciation Notes');
    const dn = [
      ['Pronunciation', rep.deliveryNotes.pronunciation],
      ['Pacing', rep.deliveryNotes.pacing],
      ['Fillers / Hesitation', rep.deliveryNotes.fillers],
      ['Intonation & Stress', rep.deliveryNotes.intonation]
    ];
    dn.forEach(([k, v]) => {
      if (!v) return;
      const lines = doc.splitTextToSize(`${k}: ${v}`, contentW - 18);
      ensureSpace(lines.length * 13 + 8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...colors.ink);
      doc.text(`${k}:`, margin, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...colors.muted);
      const valLines = doc.splitTextToSize(String(v), contentW - 110);
      doc.text(valLines, margin + 106, y);
      y += valLines.length * 13 + 4;
    });
  }

  // Recurring Error Patterns
  if (Array.isArray(rep.errorPatterns) && rep.errorPatterns.length) {
    addSectionTitle('Recurring Error Patterns to Fix');
    rep.errorPatterns.forEach((p) => {
      const adviceLines = doc.splitTextToSize(p.advice || '', contentW - 24);
      const cardH = 34 + adviceLines.length * 12.5;
      ensureSpace(cardH + 8);
      doc.setFillColor(...colors.bgSoft);
      doc.roundedRect(margin, y, contentW, cardH, 6, 6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...colors.ink);
      doc.text(String(p.name || 'Pattern'), margin + 12, y + 17);
      doc.setFontSize(8.5);
      doc.setTextColor(...colors.amber);
      doc.text(`${(p.severity || 'medium').toUpperCase()}  ·  ${p.occurrences || 1}x  ·  ${p.category || ''}`, pageW - margin - 12, y + 17, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...colors.muted);
      doc.text(adviceLines, margin + 12, y + 32);
      y += cardH + 8;
    });
  }

  // Sentence-by-Sentence Corrections & C1 Upgrades
  if (Array.isArray(rep.mistakes) && rep.mistakes.length) {
    addSectionTitle(`Mistakes, Corrections & C1 Upgrades (${rep.mistakes.length})`);
    rep.mistakes.forEach((m, idx) => {
      const origLines = doc.splitTextToSize(`"${m.original || ''}"`, contentW - 86);
      const fixLines = doc.splitTextToSize(String(m.corrected || ''), contentW - 86);
      const c1Lines = doc.splitTextToSize(String(m.c1Upgrade || ''), contentW - 86);
      const whyLines = doc.splitTextToSize(String(m.explanation || ''), contentW - 86);
      const blockH = (origLines.length + fixLines.length + c1Lines.length + whyLines.length) * 12.5 + 34;
      ensureSpace(blockH + 10);

      doc.setDrawColor(...colors.line);
      doc.setLineWidth(2);
      doc.line(margin, y, margin, y + blockH - 6);

      let ly = y + 10;
      const labelX = margin + 12;
      const textX = margin + 84;

      const drawRow = (lbl, lines, color, style = 'normal') => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...color);
        doc.text(lbl, labelX, ly);
        doc.setFont('helvetica', style);
        doc.setFontSize(9.5);
        doc.setTextColor(...colors.ink);
        doc.text(lines, textX, ly);
        ly += lines.length * 12.5 + 4;
      };

      drawRow(`#${idx + 1} SAID`, origLines, colors.danger);
      drawRow('FIXED', fixLines, colors.success);
      drawRow('C1 UPGRADE', c1Lines, colors.emerald, 'bold');
      if (m.explanation) drawRow('WHY', whyLines, colors.muted);

      y += blockH + 8;
    });
  }

  // New C1 Vocabulary
  if (Array.isArray(rep.newVocab) && rep.newVocab.length) {
    addSectionTitle('New C1 Vocabulary & Collocations');
    rep.newVocab.forEach((v) => {
      const defLines = doc.splitTextToSize(`${v.definition || ''} — "${v.example || ''}"`, contentW - 14);
      ensureSpace(defLines.length * 12.5 + 22);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...colors.emerald);
      doc.text(String(v.term || ''), margin, y);
      y += 13;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.2);
      doc.setTextColor(...colors.ink);
      doc.text(defLines, margin + 8, y);
      y += defLines.length * 12.5 + 8;
    });
  }

  // Next Session Focus
  if (rep.nextSessionFocus) {
    addSectionTitle('Focus for Your Next Session');
    ensureSpace(44);
    const nfLines = doc.splitTextToSize(rep.nextSessionFocus, contentW - 24);
    const h = nfLines.length * 13.5 + 22;
    doc.setFillColor(...colors.bgSoft);
    doc.roundedRect(margin, y, contentW, h, 6, 6, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...colors.ink);
    doc.text(nfLines, margin + 12, y + 18);
    y += h + 10;
  }

  // Footer on every page
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...colors.muted);
    doc.text(
      `Cadence C1 Speaking Studio · Generated ${dateStr}`,
      margin,
      pageH - 22
    );
    doc.text(`Page ${i} of ${totalPages}`, pageW - margin, pageH - 22, { align: 'right' });
  }

  const safeDate = new Date(session.createdAt).toISOString().slice(0, 10);
  doc.save(`Cadence-Session-${session.sessionNumber || 1}-${safeDate}.pdf`);
  return true;
}
