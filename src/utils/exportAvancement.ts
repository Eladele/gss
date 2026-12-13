// Export Excel « Avancement de déploiement » d'une zone, au format du fichier habituel :
// titre « Avancement ODN Airpon/Zone … », en-têtes bleus, une ligne grise par date du début à la fin
// (même vide), ligne Totale et Taux d'avancement en jaune (formules Excel), plus une feuille des câbles (chemin, longueurs,
// pose) et une feuille du design (tableau Workload).
import type ExcelJS from 'exceljs';
import type { Chantier } from '@/types';
import { GSS_LOGO_BASE64 } from '@/assets/logoBase64';
import { MARQUE_ACTIVE } from '@/lib/marque';
import { downloadWorkbookBuffer } from './stats';
import {
  COLONNES_JOURNAL,
  chemin,
  douteSegment,
  poteauxAPoser,
  totauxCables,
  totauxJournal,
  verifierWorkload,
  type CableSegment,
  type DesignZone,
  type JourAvancement,
} from './designZone';

// couleurs du fichier modèle (thème Office, teinte 80 %)
const BLEU = 'FFDDEBF7';
const GRIS = 'FFEDEDED';
const JAUNE = 'FFFFF2CC';
const BANDE = 'FFFFD966';
const VERT = 'FFE2EFDA';
const ORANGE = 'FFFCE4D6';

const bord: Partial<ExcelJS.Borders> = {
  top: { style: 'thin' },
  left: { style: 'thin' },
  bottom: { style: 'thin' },
  right: { style: 'thin' },
};
const fond = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const centre: Partial<ExcelJS.Alignment> = { horizontal: 'center', vertical: 'middle', wrapText: true };

const dateJour = (iso: string) => {
  const [a, m, j] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j));
};

type Cle = (typeof COLONNES_JOURNAL)[number]['cle'];

/** Réglages de l'export (modifiables avant l'export) */
export interface OptionsExport {
  /** premier jour du tableau (AAAA-MM-JJ) */
  debut: string;
  /** dernier jour du tableau (AAAA-MM-JJ) */
  fin: string;
  /** titre en haut de la feuille */
  titre: string;
  /** prévus de chaque colonne, pour le Taux d'avancement (0 = case vide) */
  prevus: Record<Cle, number>;
}

const isoJour = (d: Date) => d.toISOString().slice(0, 10);
const ajouterJours = (iso: string, n: number) => {
  const d = dateJour(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoJour(d);
};
const ecartJours = (a: string, b: string) => Math.round((dateJour(b).getTime() - dateJour(a).getTime()) / 86400000);
/** Nombre maximum de lignes de dates dans la feuille */
export const MAX_JOURS_EXPORT = 400;

/** Prévus du chantier pour chaque colonne du journal (Taux d'avancement) */
export function prevusParDefaut(c: Chantier, design: DesignZone | null): Record<Cle, number> {
  return {
    poteaux: design ? poteauxAPoser(design.workload) : c.poteauxPrevus || 0,
    xBox: c.xBoxPrevus || 0,
    hubBox: c.hubBoxPrevus || 0,
    subBox: c.subBoxPrevus || 0,
    endBox: c.endBoxPrevus || 0,
    cableMpoM: c.cableMpoPrevuM || 0,
    cableDistributionM: c.cableDistributionPrevuM || 0,
    scan: 0,
  };
}

/** Titre comme le fichier habituel : « Avancement ODN Airpon/Zone RS1Z03 /ROSSO /ZONE3/(GSS ) » */
export function titreParDefaut(c: Chantier, design: DesignZone | null): string {
  const zone = design?.site || c.zone || c.nom;
  const ville = (design?.ville || c.ville || '').toUpperCase();
  const detail = design?.zone || (c.nom !== zone ? c.nom : '');
  return `Avancement ODN Airpon/Zone ${zone} /${ville} /${detail}/(GSS )`;
}

/** Réglages proposés : du début à la fin prévue du chantier (31 jours si la fin n'est pas connue) */
export function optionsParDefaut(c: Chantier, design: DesignZone | null, jours: JourAvancement[]): OptionsExport {
  const dates = jours.map((j) => j.jour).sort();
  const debut = (c.dateDebut || dates[0] || isoJour(new Date())).slice(0, 10);
  let fin = (c.dateFinPrevue || '').slice(0, 10);
  if (!fin || fin < debut) fin = ajouterJours(debut, 30);
  if (dates.length && dates[dates.length - 1] > fin) fin = dates[dates.length - 1];
  return { debut, fin, titre: titreParDefaut(c, design), prevus: prevusParDefaut(c, design) };
}

function feuilleAvancement(wb: ExcelJS.Workbook, jours: JourAvancement[], o: OptionsExport) {
  const ws = wb.addWorksheet('Avancement', { views: [{ state: 'frozen', ySplit: 5 }] });
  ws.columns = [
    { width: 18.14 },
    { width: 10.86 },
    { width: 10.86 },
    { width: 10.86 },
    { width: 10.86 },
    { width: 10.86 },
    { width: 22.71 },
    { width: 23.57 },
    { width: 23.57 },
  ];
  // titre (B1:I3) et bande jaune (B4:I4), logo dans A1:A4
  ws.mergeCells('A1:A4');
  ws.mergeCells('B1:I3');
  ws.mergeCells('B4:I4');
  ws.getCell('B1').value = o.titre;
  ws.getCell('B1').font = { size: 14 };
  ws.getCell('B1').alignment = centre;
  ws.getCell('B4').fill = fond(BANDE);
  for (const a of ['A1', 'B1', 'B4']) ws.getCell(a).border = bord;
  ws.getRow(3).height = 23.25;
  try {
    const logo = MARQUE_ACTIVE.valeur.logo || GSS_LOGO_BASE64;
    const ext = logo.startsWith('data:image/jpeg') ? 'jpeg' : 'png';
    const id = wb.addImage({ base64: logo, extension: ext });
    ws.addImage(id, { tl: { col: 0.15, row: 0.15 }, ext: { width: 110, height: 68 } });
  } catch {
    /* logo illisible : pas d'image */
  }

  // en-têtes
  const entete = ws.getRow(5);
  entete.values = ['Date', ...COLONNES_JOURNAL.map((k) => k.excel)];
  entete.eachCell((cell, i) => {
    cell.alignment = centre;
    cell.border = bord;
    if (i > 1) cell.fill = fond(BLEU);
  });

  // une ligne par jour, du début à la fin, même les jours sans travaux (cases vides)
  const parJour = new Map(jours.map((j) => [j.jour, j]));
  const dates = [...parJour.keys()].sort();
  let debutJ = o.debut;
  let finJ = o.fin < o.debut ? o.debut : o.fin;
  // un jour saisi hors période n'est jamais perdu : la période est élargie
  if (dates.length && dates[0] < debutJ) debutJ = dates[0];
  if (dates.length && dates[dates.length - 1] > finJ) finJ = dates[dates.length - 1];
  const nb = Math.min(ecartJours(debutJ, finJ) + 1, MAX_JOURS_EXPORT);
  const debut = 6;
  const gardes: JourAvancement[] = [];
  for (let k = 0; k < nb; k++) {
    const iso = ajouterJours(debutJ, k);
    const j = parJour.get(iso);
    if (j) gardes.push(j);
    const r = ws.getRow(debut + k);
    r.getCell(1).value = dateJour(iso);
    r.getCell(1).numFmt = 'dd/mm/yyyy';
    r.getCell(1).fill = fond(GRIS);
    COLONNES_JOURNAL.forEach((col, i) => {
      const v = j ? Number(j[col.cle]) || 0 : 0;
      r.getCell(i + 2).value = v === 0 ? null : v; // comme le fichier : cases vides les jours sans travaux
    });
    for (let i = 1; i <= 9; i++) {
      const cell = r.getCell(i);
      cell.border = bord;
      cell.alignment = { horizontal: 'center' };
    }
  }
  const fin = debut + nb - 1;
  const lTotal = fin + 1;
  const lTaux = fin + 2;
  const t = totauxJournal(gardes);
  const lettres = 'BCDEFGHI';

  const rTotal = ws.getRow(lTotal);
  const rTaux = ws.getRow(lTaux);
  rTotal.getCell(1).value = 'Totale';
  rTaux.getCell(1).value = "Taux d'avancement";
  COLONNES_JOURNAL.forEach((col, i) => {
    const L = lettres[i];
    const total = t[col.cle];
    rTotal.getCell(i + 2).value = { formula: `SUM(${L}${debut}:${L}${fin})`, result: total };
    // comme le fichier : =B37/402 (le prévu est écrit dans la formule)
    const prevu = Number(o.prevus[col.cle]) || 0;
    rTaux.getCell(i + 2).value = prevu ? { formula: `${L}${lTotal}/${prevu}`, result: total / prevu } : null;
    rTaux.getCell(i + 2).numFmt = '0%';
  });
  for (const r of [rTotal, rTaux])
    for (let i = 1; i <= 9; i++) {
      const cell = r.getCell(i);
      cell.border = bord;
      cell.alignment = { horizontal: 'center' };
      if (i > 1) cell.fill = fond(JAUNE);
    }
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
}

function feuilleCables(wb: ExcelJS.Workbook, cables: CableSegment[]) {
  const ws = wb.addWorksheet('Câbles', { views: [{ state: 'frozen', ySplit: 2 }] });
  ws.mergeCells('A1:L1');
  ws.getCell('A1').value = 'Câbles de la zone : chemin, longueur mesurée sur le plan, longueur de câble, pose';
  ws.getCell('A1').font = { bold: true, size: 13 };
  ws.getCell('A1').alignment = centre;
  ws.columns = [
    { width: 6 },
    { width: 13 },
    { width: 10 },
    { width: 10 },
    { width: 8 },
    { width: 9 },
    { width: 26 },
    { width: 14 },
    { width: 14 },
    { width: 9 },
    { width: 12 },
    { width: 36 },
  ];
  const e = ws.getRow(2);
  e.values = ['N°', 'Nature', 'Hub Box', 'Splitter', 'Sortie', 'Tronçon', 'Chemin', 'Mesuré (m)', 'Câble (m)', 'Posé', 'Posé le', 'Remarque'];
  e.eachCell((cell) => {
    cell.fill = fond(BLEU);
    cell.border = bord;
    cell.alignment = centre;
    cell.font = { bold: true };
  });
  const debut = 3;
  cables.forEach((s, k) => {
    const r = ws.getRow(debut + k);
    const doute = douteSegment(s);
    r.values = [
      k + 1,
      s.nature === 'mpo' ? 'MPO (feeder)' : 'Distribution',
      s.hub ? `HUB BOX${s.hub}` : '',
      s.splitter ? `SP${s.splitter}` : '',
      s.port ?? '',
      s.ordre,
      chemin(s),
      s.mesureM ?? null,
      s.cableM ?? null,
      s.pose ? 'Oui' : 'Non',
      s.poseLe ? dateJour(s.poseLe) : null,
      [s.note, doute].filter(Boolean).join(' · '),
    ];
    r.getCell(11).numFmt = 'dd/mm/yyyy';
    r.eachCell({ includeEmpty: true }, (cell, i) => {
      if (i > 12) return;
      cell.border = bord;
      if (i !== 7 && i !== 12) cell.alignment = { horizontal: 'center' };
      if (s.pose) cell.fill = fond(VERT);
      else if (doute) cell.fill = fond(ORANGE);
    });
  });
  const fin = debut + Math.max(cables.length, 1) - 1;
  const t = totauxCables(cables);
  const lignes: [string, string, number, string, number][] = [
    ['Distribution : total prévu (m)', `SUMIF(B${debut}:B${fin},"Distribution",I${debut}:I${fin})`, t.distributionPrevueM, 'Posé (m)', t.distributionPoseeM],
    ['MPO : total prévu (m)', `SUMIF(B${debut}:B${fin},"MPO (feeder)",I${debut}:I${fin})`, t.mpoPrevuM, 'Posé (m)', t.mpoPoseM],
  ];
  lignes.forEach(([lib, f, res, lib2, pose], k) => {
    const r = ws.getRow(fin + 2 + k);
    r.getCell(7).value = lib;
    r.getCell(9).value = { formula: f, result: res };
    r.getCell(10).value = lib2;
    r.getCell(11).value = pose;
    for (const i of [7, 8, 9, 10, 11]) {
      r.getCell(i).fill = fond(JAUNE);
      r.getCell(i).border = bord;
      r.getCell(i).font = { bold: true };
    }
  });
  ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: fin, column: 12 } };
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, printTitlesRow: '2:2' };
}

function feuilleDesign(wb: ExcelJS.Workbook, c: Chantier, design: DesignZone, cables: CableSegment[]) {
  const ws = wb.addWorksheet('Design');
  ws.columns = [{ width: 34 }, { width: 18 }, { width: 60 }];
  const w = design.workload;
  const infos: [string, string | number][] = [
    ['Projet', design.projet],
    ['Zone', design.zone],
    ['Ville', design.ville || c.ville || ''],
    ['Code site', design.site || c.zone || ''],
    ['GPS OLT', design.oltGps],
    ['Date du plan', design.datePlan],
    ['Fichier', design.fichier],
  ];
  const chiffres = (
    [
      ['HP (foyers desservis)', w.hp],
      ['Ports', w.ports],
      ['ODF', w.odf],
      ['Hub Box', w.hubBox],
      ['X-Box', w.xBox],
      ['Sub Box', w.subBox],
      ['End Box', w.endBox],
      ['Poteaux B1 (nouveaux)', w.poteauxB1],
      ['Poteaux B2 (nouveaux)', w.poteauxB2],
      ['Poteaux C1 (nouveaux)', w.poteauxC1],
      ['Poteaux C2 (existants)', w.poteauxC2],
      ['Poteaux D1 (câble drop)', w.poteauxD1, 'Gardés pour information : hors poteaux à poser'],
      ['Poteaux D2 (câble drop, existants)', w.poteauxD2, 'Gardés pour information : hors poteaux à poser'],
      ['Total poteaux indiqué sur le plan', w.totalPoteauxIndique],
      [w.poteauxB1 != null ? 'Poteaux à poser (B1 + B2 + C1 + C2, sans D1 / D2)' : 'Poteaux à poser (B2 + C1 + C2, sans D1)', poteauxAPoser(w)],
    ] as [string, number | undefined, string?][]
  ).filter((x): x is [string, number, string?] => x[1] != null);
  let l = 1;
  ws.getCell(`A${l}`).value = 'Design de la zone (plan Huawei)';
  ws.getCell(`A${l}`).font = { bold: true, size: 13 };
  l += 2;
  for (const [k, v] of infos) {
    ws.getCell(`A${l}`).value = k;
    ws.getCell(`B${l}`).value = v;
    ws.getCell(`A${l}`).fill = fond(GRIS);
    ws.getCell(`A${l}`).border = bord;
    ws.getCell(`B${l}`).border = bord;
    l++;
  }
  l++;
  ws.getCell(`A${l}`).value = 'Workload';
  ws.getCell(`A${l}`).font = { bold: true };
  ws.getCell(`A${l}`).fill = fond(BLEU);
  ws.getCell(`B${l}`).fill = fond(BLEU);
  l++;
  for (const [k, v, n] of chiffres) {
    ws.getCell(`A${l}`).value = k;
    ws.getCell(`B${l}`).value = v;
    if (n) ws.getCell(`C${l}`).value = n;
    for (const col of ['A', 'B']) ws.getCell(`${col}${l}`).border = bord;
    if (k.startsWith('Poteaux à poser')) for (const col of ['A', 'B']) ws.getCell(`${col}${l}`).fill = fond(JAUNE);
    l++;
  }
  const t = totauxCables(cables);
  l++;
  for (const [k, v] of [
    ['Câble MPO prévu (m)', t.mpoPrevuM],
    ['Câble de distribution prévu (m)', t.distributionPrevueM],
    ['Distribution : longueur mesurée sur le plan (m)', t.distributionMesureeM],
  ] as [string, number][]) {
    ws.getCell(`A${l}`).value = k;
    ws.getCell(`B${l}`).value = v;
    for (const col of ['A', 'B']) ws.getCell(`${col}${l}`).border = bord;
    l++;
  }
  const alertes = [...(design.remarques ?? []), ...verifierWorkload(w, cables)];
  if (alertes.length) {
    l++;
    ws.getCell(`A${l}`).value = 'À vérifier avec Huawei';
    ws.getCell(`A${l}`).font = { bold: true, color: { argb: 'FFC00000' } };
    l++;
    for (const a of alertes) {
      ws.mergeCells(`A${l}:C${l}`);
      ws.getCell(`A${l}`).value = a;
      ws.getCell(`A${l}`).fill = fond(ORANGE);
      ws.getCell(`A${l}`).alignment = { wrapText: true };
      l++;
    }
  }
}

/** Construit et télécharge l'Excel d'avancement de la zone */
export async function exporterAvancementZone(
  c: Chantier,
  design: DesignZone | null,
  jours: JourAvancement[],
  cables: CableSegment[],
  options?: OptionsExport,
): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GSS';
  wb.created = new Date();
  feuilleAvancement(wb, jours, options ?? optionsParDefaut(c, design, jours));
  if (cables.length) feuilleCables(wb, cables);
  if (design) feuilleDesign(wb, c, design, cables);
  const nom = (design?.site || c.zone || c.nom).replace(/[^\w-]+/g, '_');
  downloadWorkbookBuffer((await wb.xlsx.writeBuffer()) as ArrayBuffer, `Avancement_de_deploiement_Zone_${nom}.xlsx`);
}
