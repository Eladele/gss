// PDF « OT faits sans décharge » (surveillance des équipes), A4 paysage, même en-tête que
// l'export de la surveillance : un récapitulatif par équipe, puis chaque fiche faite dont la
// décharge n'est pas reçue, avec le nom du client, le FGP, le compte client et le motif.
import type { ProgrammeOT } from '@/types';
import { ligneLabel } from '@/utils/programme';
import { entete, finY, outilsPdf, piedDePage, sousTitre, STYLE, ROUGE, t } from '@/utils/rapportPdf';

const typeFiche = (o: ProgrammeOT) => (o.nature === 'derangement' ? 'DRG' : (o.typeOt || 'INST').toUpperCase());
const dateHeure = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';

/**
 * @param fiches  fiches faites sans décharge (utils/surveillance.ts → faitsSansDecharge)
 * @param titre   titre du document ; lignes : sous-titres (période, filtres, « Édité le … par … »)
 */
export async function exporterFaitsSansDecharge(fiches: ProgrammeOT[], o: { titre: string; lignes: string[]; fichier: string }) {
  const { jsPDF, autoTable } = await outilsPdf();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  let y = entete(doc, o.titre, o.lignes);

  // 1. Récapitulatif par équipe : installations et dérangements sans décharge
  const parEquipe = new Map<string, { ins: number; drg: number }>();
  for (const f of fiches) {
    const r = parEquipe.get(f.equipe) ?? { ins: 0, drg: 0 };
    if (f.nature === 'derangement') r.drg++;
    else r.ins++;
    parEquipe.set(f.equipe, r);
  }
  const recap = [...parEquipe.entries()].sort(([a, x], [b, z]) => z.ins + z.drg - (x.ins + x.drg) || a.localeCompare(b));
  const totIns = recap.reduce((n, [, r]) => n + r.ins, 0);
  const totDrg = recap.reduce((n, [, r]) => n + r.drg, 0);
  y = sousTitre(doc, y, `Par équipe (${fiches.length} fiche${fiches.length > 1 ? 's' : ''} sans décharge)`);
  autoTable(doc, {
    ...STYLE,
    startY: y,
    tableWidth: 150,
    head: [['Équipe', 'Installations', 'Dérangements', 'Total'].map(t)],
    body: recap.map(([eq, r]) => [eq, r.ins, r.drg, r.ins + r.drg].map(t)),
    foot: [['Total', totIns, totDrg, totIns + totDrg].map(t)],
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold' }, 3: { fontStyle: 'bold' } },
  });
  y = finY(doc) + 9;

  // 2. Détail : une ligne par fiche faite sans décharge
  y = sousTitre(doc, y, 'Fiches faites sans décharge');
  autoTable(doc, {
    ...STYLE,
    startY: y,
    pageBreak: 'auto',
    styles: { ...STYLE.styles, fontSize: 8, cellPadding: 1.4 },
    headStyles: { ...STYLE.headStyles, fontSize: 8 },
    head: [['N°', 'Équipe', 'Nom du client', 'FGP', 'Compte client', 'N° OT', 'Type', 'Motif', 'Fait le'].map(t)],
    body: fiches.map((f, i) =>
      [i + 1, f.equipe, f.clientNom || '-', ligneLabel(f), f.clientCode || '-', f.numeroOt || '-', typeFiche(f), f.motif || '-', dateHeure(f.traiteLe)].map(t),
    ),
    columnStyles: {
      0: { halign: 'center', cellWidth: 9, fontStyle: 'normal' },
      1: { halign: 'left', fontStyle: 'bold', cellWidth: 30 },
      2: { halign: 'left', cellWidth: 48 },
      3: { halign: 'left', fontStyle: 'bold', cellWidth: 32 },
      4: { cellWidth: 26 },
      5: { cellWidth: 26 },
      6: { cellWidth: 14 },
      7: { halign: 'left' },
      8: { cellWidth: 28 },
    },
    didParseCell: (d) => {
      if (d.section === 'body' && d.column.index === 6 && d.cell.raw === 'DRG') d.cell.styles.textColor = ROUGE;
    },
  });
  if (!fiches.length) {
    doc.setFontSize(10);
    doc.setTextColor(90, 100, 115);
    doc.text(t('Aucune fiche faite sans décharge pour cette période.'), 12, finY(doc) + 8);
  }

  piedDePage(doc);
  doc.save(`${o.fichier}.pdf`);
}
