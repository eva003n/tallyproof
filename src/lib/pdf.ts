'use client';
// Browser-side PDF export with jsPDF (loaded on demand).
import type { Election, ResultRow } from './election';
import { formatDateTime, formatWindow, groupResults } from './election';
import { groupHash, sha256Hex } from './receipt';
import type { StoredReceipt } from './receipt-store';

const INK: [number, number, number] = [14, 23, 38];
const MUTED: [number, number, number] = [74, 85, 102];
const ACCENT: [number, number, number] = [11, 107, 95];

async function doc() {
  const { jsPDF } = await import('jspdf');
  return new jsPDF({ unit: 'pt', format: 'a4' });
}

function header(pdf: import('jspdf').jsPDF, title: string) {
  pdf.setFillColor(...INK);
  pdf.rect(0, 0, 595, 70, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text('Tallyproof', 40, 43);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);
  pdf.text(title, 555, 43, { align: 'right' });
  pdf.setTextColor(...INK);
}

export async function downloadReceiptPdf(r: StoredReceipt) {
  const pdf = await doc();
  header(pdf, 'Vote verification receipt');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(20);
  pdf.text(r.electionTitle, 40, 120, { maxWidth: 515 });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);
  pdf.setTextColor(...MUTED);
  pdf.text(`Recorded ${formatDateTime(r.recordedAt, r.timezone)} · Ledger position #${r.ledgerPosition} · ${r.positions} positions`, 40, 145);
  pdf.setTextColor(...INK);
  pdf.setFont('helvetica', 'bold');
  pdf.text('SHA-256 receipt hash', 40, 185);
  pdf.setFont('courier', 'normal');
  pdf.setFontSize(13);
  const grouped = groupHash(r.hash);
  pdf.text(pdf.splitTextToSize(grouped, 515), 40, 207);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(...MUTED);
  pdf.text(pdf.splitTextToSize(
    'This receipt proves your ballot is in the election ledger. It does not contain, and cannot reveal, the candidates you chose. ' +
    'Check it at any time on the Tallyproof verification page by pasting the hash above.', 515), 40, 260);
  pdf.text('Hash inputs (for independent verification): SHA-256("<election_id>:<server_salt>:<nonce>:<recorded_at>")', 40, 310, { maxWidth: 515 });
  pdf.setFont('courier', 'normal');
  pdf.setFontSize(8);
  pdf.text(pdf.splitTextToSize(`election_id=${r.electionId}\nserver_salt=${r.serverSalt}\nnonce=${r.nonce}\nrecorded_at=${r.recordedAt}`, 515), 40, 335);
  pdf.save(`tallyproof-receipt-${r.hash.slice(0, 8)}.pdf`);
}

export async function downloadCertifiedResultsPdf(e: Election, rows: ResultRow[], turnout: { ballots: number; eligible: number }) {
  const pdf = await doc();
  header(pdf, 'Certified results');
  let y = 115;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(20);
  const titleLines = pdf.splitTextToSize(e.title, 515);
  pdf.text(titleLines, 40, y);
  y += titleLines.length * 24;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);
  pdf.setTextColor(...MUTED);
  const pct = turnout.eligible ? ((turnout.ballots / turnout.eligible) * 100).toFixed(1) : '0.0';
  pdf.text(`Voting window: ${formatWindow(e)}`, 40, y);
  pdf.text(`Ballots cast: ${turnout.ballots} of ${turnout.eligible} eligible (${pct}% turnout)`, 40, y + 16);
  y += 48;

  for (const g of groupResults(rows)) {
    if (y > 720) { pdf.addPage(); y = 60; }
    pdf.setTextColor(...INK);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(g.title, 40, y);
    y += 8;
    g.rows.forEach((r, i) => {
      y += 22;
      const share = g.total ? r.votes / g.total : 0;
      pdf.setFont('helvetica', i === 0 && r.votes > 0 ? 'bold' : 'normal');
      pdf.setFontSize(11);
      pdf.setTextColor(...INK);
      pdf.text(`${r.candidate_name}${i === 0 && r.votes > 0 ? '  — ELECTED' : ''}`, 40, y);
      pdf.text(`${r.votes}  (${(share * 100).toFixed(1)}%)`, 555, y, { align: 'right' });
      pdf.setFillColor(230, 233, 238);
      pdf.rect(40, y + 5, 515, 5, 'F');
      pdf.setFillColor(...(i === 0 ? ACCENT : MUTED));
      pdf.rect(40, y + 5, 515 * share, 5, 'F');
      y += 8;
    });
    y += 30;
  }

  const issued = new Date().toISOString();
  const fingerprint = await sha256Hex(JSON.stringify({ election: e.id, rows: rows.map((r) => [r.candidate_id, Number(r.votes)]), turnout }));
  pdf.setFontSize(9);
  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...MUTED);
  pdf.text(`Issued ${formatDateTime(issued, e.timezone)} after the voting window closed. Tallies computed by the database.`, 40, 800);
  pdf.setFont('courier', 'normal');
  pdf.text(`Results fingerprint (SHA-256): ${fingerprint}`, 40, 814);
  pdf.save(`tallyproof-certified-results-${e.id.slice(0, 8)}.pdf`);
}
