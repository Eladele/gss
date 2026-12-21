// Réponse au « Suivi quotidien » (fichier Excel reçu chaque jour) : pour chaque FGP de l'onglet
// « Instances à traiter », on remplit les colonnes jaunes (date prévue, réponse, commentaire) d'après
// les fiches de GSS, et on ajoute le détail : état dans GSS (en cours, en attente, faite, non faite),
// nombre de passages « non fait » et leurs motifs. Les noms des équipes n'apparaissent jamais.
// Le fichier rendu garde la mise en forme reçue (ExcelJS), avec un onglet « Motifs » en plus.
import ExcelJS from 'exceljs';
import { cleFgp } from './dechargesImport';

/** Réponses proposées par la liste déroulante du fichier */
export const REPONSES = [
  'Planifiée',
  'Réalisée (à clôturer)',
  'Client injoignable',
  'Client absent ou reporté',
  'Problème réseau (escalade)',
  'Matériel manquant',
  'Adresse ou zone erronée',
  'Autre (préciser)',
] as const;
export type Reponse = (typeof REPONSES)[number];

export type EtatGss = 'en_cours' | 'en_attente' | 'faite' | 'non_faite' | 'absente';
export const LIBELLE_ETAT: Record<EtatGss, string> = {
  en_cours: 'En cours',
  en_attente: 'En attente',
  faite: 'Faite',
  non_faite: 'Non faite',
  absente: 'Pas de fiche dans GSS',
};

/** Fiche GSS d'un FGP (sans l'équipe) */
export interface FicheGss {
  id: string;
  fgp: string;
  numeroOt: string;
  nature: 'installation' | 'derangement' | '';
  status: string; // pending, in_progress, urgent, ok, non_ok
  motif: string;
  dateMessage: string | null; // date du message / de l'OT reçu
  dateProgramme: string | null; // AAAA-MM-JJ
  traiteLe: string | null; // ISO
  miseEnService: string | null; // date de mise en service (fichier GPTO), sinon jour de la clôture « faite »
  decharge: boolean | null; // d'après le fichier des interventions importé seulement (null : inconnu)
  creeLe: string | null; // ISO
}

/** Une fiche GSS de l'instance, avec ses passages « non fait » archivés au renvoi */
export interface FicheDetaillee {
  fiche: FicheGss;
  passages: PassageNonFait[]; // clôtures « non fait » avant renvoi (la plus ancienne d'abord)
}

/** Passage « non fait » (fiche actuelle ou clôture archivée au renvoi) */
export interface PassageNonFait {
  situationId: string;
  motif: string;
  le: string | null; // ISO
}

/** Ligne de l'onglet « Instances à traiter » */
export interface LigneSuivi {
  ligne: number; // numéro de ligne Excel
  type: string; // Installation, DRG
  zone: string;
  fgp: string;
  evenement: string;
  depot: Date | null;
}

export interface ReponseLigne {
  datePrevue: Date | null;
  reponse: Reponse | '';
  commentaire: string;
  etat: EtatGss;
  nbNonFait: number;
  motifs: { motif: string; n: number }[];
  dernier: string; // « 16/12/2026 : Local fermé »
  /** toutes les fiches GSS de ce FGP (même type), la plus ancienne d'abord */
  fiches: FicheDetaillee[];
  /** fiches d'un autre type pour ce FGP (installation ↔ dérangement) */
  autres: number;
}

// ─── Dates ───────────────────────────────────────────────────────────────────
const jj = (iso: string | null | undefined) => {
  if (!iso) return '';
  const [a, m, j] = iso.slice(0, 10).split('-');
  return a && m && j ? `${j}/${m}/${a}` : '';
};
const dateUtc = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
const isoJour = (d: Date) => d.toISOString().slice(0, 10);

/** Valeur de cellule → date (date Excel, « 03/09/2026 », « 2026-09-03 ») */
function enDate(v: unknown): Date | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v;
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000));
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return null;
}

const texte = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'object' && 'richText' in (v as object)) return ((v as { richText: { text: string }[] }).richText ?? []).map((r) => r.text).join('');
  if (typeof v === 'object' && 'result' in (v as object)) return String((v as { result: unknown }).result ?? '');
  if (typeof v === 'object' && 'text' in (v as object)) return String((v as { text: unknown }).text ?? '');
  return String(v);
};

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2019']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

// ─── Lecture du fichier reçu ─────────────────────────────────────────────────
const ONGLET_INSTANCES = /instances/i;
const ONGLET_RDOP = /rdop/i;

/** Colonnes de l'onglet (repérées par leur titre) */
interface Colonnes {
  entete: number;
  type: number;
  zone: number;
  fgp: number;
  evenement: number;
  depot: number;
  date: number;
  reponse: number;
  commentaire: number;
  derniere: number;
}

function colonnesInstances(ws: ExcelJS.Worksheet): Colonnes | null {
  for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
    const titres = new Map<string, number>();
    ws.getRow(r).eachCell((c, col) => titres.set(norm(texte(c.value)), col));
    const trouver = (re: RegExp) => [...titres].find(([t]) => re.test(t))?.[1] ?? 0;
    const fgp = trouver(/^fgp$/);
    const reponse = trouver(/^reponse$/);
    if (!fgp || !reponse) continue;
    let derniere = 0;
    ws.getRow(r).eachCell((_, col) => (derniere = Math.max(derniere, col)));
    return {
      entete: r,
      type: trouver(/^type$/),
      zone: trouver(/^zone$/),
      fgp,
      evenement: trouver(/evenement/),
      depot: trouver(/depot|demande/),
      date: trouver(/date prevue/),
      reponse,
      commentaire: trouver(/^commentaire$/),
      derniere,
    };
  }
  return null;
}

/** Lignes de l'onglet « Instances à traiter » d'un classeur reçu */
export function lignesSuivi(wb: ExcelJS.Workbook): LigneSuivi[] {
  const ws = wb.worksheets.find((w) => ONGLET_INSTANCES.test(w.name));
  if (!ws) throw new Error('Onglet « Instances à traiter » introuvable dans ce fichier');
  const c = colonnesInstances(ws);
  if (!c) throw new Error('Colonnes « FGP » et « Réponse » introuvables dans l’onglet des instances');
  const out: LigneSuivi[] = [];
  for (let r = c.entete + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const fgp = texte(row.getCell(c.fgp).value).trim();
    if (!fgp) continue;
    out.push({
      ligne: r,
      type: c.type ? texte(row.getCell(c.type).value).trim() : '',
      zone: c.zone ? texte(row.getCell(c.zone).value).trim() : '',
      fgp,
      evenement: c.evenement ? texte(row.getCell(c.evenement).value).trim() : '',
      depot: c.depot ? enDate(row.getCell(c.depot).value) : null,
    });
  }
  return out;
}

/** FGP de l'onglet RDOP (pour y écrire l'état GSS) */
export function fgpsRdop(wb: ExcelJS.Workbook): string[] {
  const ws = wb.worksheets.find((w) => ONGLET_RDOP.test(w.name));
  if (!ws) return [];
  const out: string[] = [];
  const t = enteteRdop(ws);
  if (!t) return out;
  for (let r = t.entete + 1; r <= ws.rowCount; r++) {
    const f = texte(ws.getRow(r).getCell(t.fgp).value).trim();
    if (f) out.push(f);
  }
  return out;
}

function enteteRdop(ws: ExcelJS.Worksheet) {
  for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
    const titres = new Map<string, number>();
    ws.getRow(r).eachCell((c, col) => titres.set(norm(texte(c.value)), col));
    const fgp = titres.get('fgp');
    const commentaire = titres.get('commentaire');
    const trouver = (re: RegExp) => [...titres].find(([t]) => re.test(t))?.[1] ?? 0;
    if (fgp && commentaire)
      return {
        entete: r,
        fgp,
        commentaire,
        type: titres.get('type') ?? 0,
        motif: titres.get('motif') ?? 0,
        test: trouver(/test internet/),
        action: trouver(/action attendue/),
        reponse: titres.get('reponse') ?? 0,
        date: trouver(/^date/),
      };
  }
  return null;
}

// ─── Onglet « RDOP à régulariser » ───────────────────────────────────────────
/** Réponses de la liste déroulante de l'onglet RDOP */
export const REPONSES_RDOP = ['Fiche faite ou régularisée', 'Demande annulée', 'Intervention non réalisée', 'Test refait OK', 'Autre (préciser)'] as const;

export interface LigneRdop {
  ligne: number;
  motif: string;
  type: string;
  fgp: string;
  date: string;
  test: string;
  action: string;
}

export interface ReponseRdop {
  reponse: (typeof REPONSES_RDOP)[number];
  commentaire: string;
}

/** Lignes de l'onglet RDOP (avec ou sans FGP) */
export function lignesRdop(wb: ExcelJS.Workbook): LigneRdop[] {
  const ws = wb.worksheets.find((w) => ONGLET_RDOP.test(w.name));
  const t = ws ? enteteRdop(ws) : null;
  if (!ws || !t) return [];
  const out: LigneRdop[] = [];
  for (let r = t.entete + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (c: number) => (c ? texte(row.getCell(c).value).trim() : '');
    const l = { ligne: r, motif: get(t.motif), type: get(t.type), fgp: get(t.fgp), date: get(t.date), test: get(t.test), action: get(t.action) };
    if (l.motif || l.fgp || l.action) out.push(l);
  }
  return out;
}

/**
 * Réponse d'une ligne RDOP. Test internet « NON » : le technicien teste toujours sur place mais oublie
 * souvent de cocher la case ; la réponse est « Test refait OK » avec cette justification, sauf si GSS
 * indique que l'intervention n'est pas faite. Fiche manquante, brouillon, fiche rejetée : réponse
 * d'après l'état de la fiche dans GSS.
 */
export function repondreRdop(l: LigneRdop, fiches: FicheGss[]): ReponseRdop {
  const nature = natureDuType(l.type);
  const memes = fiches.filter((f) => !nature || !f.nature || f.nature === nature);
  const f = [...memes].sort((a, b) => dateFiche(b).localeCompare(dateFiche(a)))[0];
  const gss = f ? `GSS : ${f.numeroOt ? `OT ${f.numeroOt}, ` : ''}${etatFiche(f)}${f.status === 'ok' ? `, décharge (fichier importé) : ${oui(f.decharge)}` : ''}.` : '';
  const quoi = norm(`${l.motif} ${l.action}`);
  if (f && f.status === 'non_ok')
    return { reponse: 'Intervention non réalisée', commentaire: [gss, 'La fiche RDOP sera faite après l’intervention.'].join(' ') };
  if (/test internet|test/.test(quoi) || norm(l.test) === 'non')
    return {
      reponse: 'Test refait OK',
      commentaire: [
        'Test internet fait par le technicien sur place : OK. La case « test internet » a été oubliée sur la fiche RDOP ; elle est corrigée.',
        gss,
      ]
        .filter(Boolean)
        .join(' '),
    };
  if (/brouillon|rejet|manquant|sans fiche|a faire|regularis|soumettre|corriger/.test(quoi))
    return f && f.status === 'ok'
      ? { reponse: 'Fiche faite ou régularisée', commentaire: [gss, 'Fiche RDOP faite / soumise.'].join(' ') }
      : { reponse: 'Autre (préciser)', commentaire: gss || 'Aucune fiche dans GSS pour ce FGP : à vérifier.' };
  return { reponse: 'Autre (préciser)', commentaire: gss || 'À vérifier.' };
}

// ─── Réponse d'une ligne ─────────────────────────────────────────────────────
/** Réponse de la liste déroulante qui correspond à un motif « non fait » de GSS */
export function reponseDuMotif(motif: string): Reponse {
  const m = norm(motif);
  if (!m) return 'Autre (préciser)';
  if (/injoignable|ne repond|sonne|fausse? contact|contact ferme|numero|telephone/.test(m)) return 'Client injoignable';
  if (/hors zone|adresse|mauvaise zone|zone errone/.test(m)) return 'Adresse ou zone erronée';
  if (/cable|poteau|signal|coupe|hub|sub-?box|mpo|reseau|panne|synchronise|port|fibre|transport/.test(m)) return 'Problème réseau (escalade)';
  if (/modem|ont\b|materiel|copie conforme|jarretiere|jarrtiere/.test(m)) return 'Matériel manquant';
  if (/local ferme|absent|rv|rendez|report|demain|voyage|plus tard/.test(m)) return 'Client absent ou reporté';
  return 'Autre (préciser)';
}

const natureDuType = (type: string): FicheGss['nature'] => (/drg|derang/i.test(type) ? 'derangement' : /install/i.test(type) ? 'installation' : '');
const ouverte = (f: FicheGss) => ['pending', 'in_progress', 'urgent'].includes(f.status);
const dateFiche = (f: FicheGss) => f.traiteLe ?? f.creeLe ?? f.dateMessage ?? '';
const oui = (b: boolean | null) => (b == null ? '—' : b ? 'oui' : 'non');

/** État d'une fiche en quelques mots (« faite le 17/12/2026 », « non faite le … : motif ») */
export function etatFiche(f: FicheGss): string {
  if (f.status === 'ok') return `faite le ${jj(f.miseEnService ?? f.traiteLe)}${f.motif ? ` (${f.motif})` : ''}`;
  if (f.status === 'non_ok') return `non faite le ${jj(f.traiteLe)} : ${f.motif || 'motif non indiqué'}`;
  if (f.status === 'in_progress') return 'en cours';
  return `en attente${f.status === 'urgent' ? ' (urgente)' : ''}${f.dateProgramme ? `, programmée le ${jj(f.dateProgramme)}` : ''}`;
}

/** Une ligne par fiche : « 1) OT 123 · message 03/09/2026 · non faite le … · décharge : non » */
export function texteFiches(fs: FicheDetaillee[]): string {
  return fs
    .map(({ fiche: f, passages }, i) => {
      const morceaux = [
        `${i + 1}) ${f.numeroOt ? `OT ${f.numeroOt}` : 'sans OT'}`,
        f.dateMessage ? `message ${jj(f.dateMessage)}` : '',
        passages.length ? `${passages.length} non fait(s) avant renvoi : ${passages.map((p) => `${jj(p.le)} ${p.motif || 'motif non indiqué'}`).join(' ; ')}` : '',
        etatFiche(f),
        f.status === 'ok' ? `décharge (fichier importé) : ${oui(f.decharge)}` : '',
      ];
      return morceaux.filter(Boolean).join(' · ');
    })
    .join('\n');
}

/**
 * Réponse d'une ligne. Toutes les fiches GSS du FGP (même type : installation ou DRG) sont
 * détaillées, chacune à part. La fiche de référence est la fiche encore ouverte, sinon la plus
 * récente. Les passages « non fait » sont ceux des fiches de cette demande (créées au plus 30 jours
 * avant le dépôt, ou encore ouvertes), fiche actuelle et clôtures archivées au renvoi.
 */
export function repondre(l: LigneSuivi, fiches: FicheGss[], passages: PassageNonFait[], aujourdhui: string): ReponseLigne {
  const nature = natureDuType(l.type);
  const memes = fiches.filter((f) => !nature || !f.nature || f.nature === nature);
  const autres = fiches.length - memes.length;
  const parFiche = new Map<string, PassageNonFait[]>();
  for (const p of passages) parFiche.set(p.situationId, [...(parFiche.get(p.situationId) ?? []), p]);
  const detail: FicheDetaillee[] = [...memes]
    .sort((a, b) => dateFiche(a).localeCompare(dateFiche(b)))
    .map((f) => ({
      fiche: f,
      // passages archivés au renvoi (la fiche elle-même, si « non faite », est décrite par son état)
      passages: (parFiche.get(f.id) ?? [])
        .filter((p) => !(f.status === 'non_ok' && p.le === f.traiteLe && p.motif === f.motif))
        .sort((a, b) => (a.le ?? '').localeCompare(b.le ?? '')),
    }));

  const limite = l.depot ? isoJour(new Date(l.depot.getTime() - 30 * 86400000)) : '';
  const deLaDemande = detail.filter(({ fiche: f }) => ouverte(f) || !limite || dateFiche(f).slice(0, 10) >= limite);
  const ref = [...memes].filter(ouverte).sort((a, b) => dateFiche(b).localeCompare(dateFiche(a)))[0] ?? [...memes].sort((a, b) => dateFiche(b).localeCompare(dateFiche(a)))[0];

  const nonFaits: PassageNonFait[] = deLaDemande
    .flatMap(({ fiche: f, passages: ps }) => [...ps, ...(f.status === 'non_ok' ? [{ situationId: f.id, motif: f.motif, le: f.traiteLe }] : [])])
    .sort((a, b) => (a.le ?? '').localeCompare(b.le ?? ''));
  const compte = new Map<string, number>();
  for (const p of nonFaits) {
    const k = p.motif.trim() || 'Motif non indiqué';
    compte.set(k, (compte.get(k) ?? 0) + 1);
  }
  const motifs = [...compte].map(([motif, n]) => ({ motif, n })).sort((a, b) => b.n - a.n || a.motif.localeCompare(b.motif));
  const der = nonFaits[nonFaits.length - 1];
  const dernier = der ? `${jj(der.le)} : ${der.motif || 'motif non indiqué'}` : '';
  const resumeMotifs = motifs.length
    ? `Passages non faits : ${nonFaits.length} (${motifs.map((m) => (m.n > 1 ? `${m.motif} ×${m.n}` : m.motif)).join(', ')})${der ? `, dernier le ${jj(der.le)}` : ''}.`
    : '';
  const plusieurs = memes.length > 1 ? `${memes.length} fiches GSS pour ce FGP (détail à droite).` : '';
  const base = { nbNonFait: nonFaits.length, motifs, dernier, fiches: detail, autres };

  if (!ref)
    return {
      ...base,
      datePrevue: null,
      reponse: '',
      commentaire: autres
        ? `Pas de fiche ${nature === 'derangement' ? 'DRG' : 'installation'} dans GSS pour ce FGP (${autres} fiche(s) d’un autre type).`
        : 'Aucune fiche dans GSS pour ce FGP : OT à recevoir ou à vérifier.',
      etat: 'absente',
    };

  if (ref.status === 'ok') {
    const le = (ref.miseEnService ?? ref.traiteLe ?? '').slice(0, 10);
    const avant = limite && le && le < limite;
    return {
      ...base,
      datePrevue: !avant && le ? dateUtc(le) : null,
      reponse: avant ? '' : 'Réalisée (à clôturer)',
      commentaire: [
        avant
          ? `Pas de nouvelle fiche GSS pour cette demande : la dernière a été faite le ${jj(le)}, avant la demande.`
          : `Faite le ${jj(le)}${ref.motif ? ` (${ref.motif})` : ''}, décharge (fichier importé) : ${oui(ref.decharge)}.`,
        resumeMotifs,
        plusieurs,
      ]
        .filter(Boolean)
        .join(' '),
      etat: avant ? 'absente' : 'faite',
    };
  }
  if (ref.status === 'non_ok') {
    const demain = isoJour(new Date(dateUtc(aujourdhui).getTime() + 86400000));
    const rv = /\brv\b|rendez|demain/i.test(ref.motif);
    return {
      ...base,
      datePrevue: rv ? dateUtc(demain) : null,
      reponse: reponseDuMotif(ref.motif),
      commentaire: [`Non faite le ${jj(ref.traiteLe)} : ${ref.motif || 'motif non indiqué'}.`, resumeMotifs, rv ? 'Rendez-vous demain.' : 'À reprogrammer.', plusieurs]
        .filter(Boolean)
        .join(' '),
      etat: 'non_faite',
    };
  }
  // fiche ouverte : en cours (intervention commencée) ou en attente
  const enCours = ref.status === 'in_progress';
  const prevue = ref.dateProgramme && ref.dateProgramme >= aujourdhui ? ref.dateProgramme : aujourdhui;
  const etatTxt = enCours ? 'En cours' : `En attente${ref.status === 'urgent' ? ' (urgente)' : ''}`;
  const retard = ref.dateProgramme && ref.dateProgramme < aujourdhui ? `, prévue d’abord le ${jj(ref.dateProgramme)}` : '';
  return {
    ...base,
    datePrevue: dateUtc(prevue),
    reponse: 'Planifiée',
    commentaire: [`${etatTxt}, programmée le ${jj(prevue)}${retard}.`, resumeMotifs, plusieurs].filter(Boolean).join(' '),
    etat: enCours ? 'en_cours' : 'en_attente',
  };
}

// ─── Écriture du fichier de réponse ──────────────────────────────────────────
const BLEU = 'FF0B64A0';
const GRIS_CLAIR = 'FFF7F9FB';
const ENTETE_DETAIL = 'FF5B6B7B';
const ROUGE = 'FFC0392B';
const VERT = 'FF2E7D32';
const ORANGE = 'FFD35400';
const bord: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD9DEE5' } },
  left: { style: 'thin', color: { argb: 'FFD9DEE5' } },
  bottom: { style: 'thin', color: { argb: 'FFD9DEE5' } },
  right: { style: 'thin', color: { argb: 'FFD9DEE5' } },
};
const COULEUR_ETAT: Record<EtatGss, string> = { en_cours: 'FF0B64A0', en_attente: ORANGE, faite: VERT, non_faite: ROUGE, absente: 'FF7F6000' };

export interface ResultatSuivi {
  lignes: (LigneSuivi & ReponseLigne)[];
  parEtat: Record<EtatGss, number>;
  parReponse: Map<string, number>;
  motifs: { motif: string; n: number; installation: number; drg: number }[];
}

/** Calcule toutes les réponses */
export function calculerSuivi(lignes: LigneSuivi[], fiches: Map<string, FicheGss[]>, passages: PassageNonFait[], aujourdhui: string): ResultatSuivi {
  const out = lignes.map((l) => ({ ...l, ...repondre(l, fiches.get(cleFgp(l.fgp)) ?? [], passages, aujourdhui) }));
  const parEtat = { en_cours: 0, en_attente: 0, faite: 0, non_faite: 0, absente: 0 } as Record<EtatGss, number>;
  const parReponse = new Map<string, number>();
  const motifs = new Map<string, { motif: string; n: number; installation: number; drg: number }>();
  for (const l of out) {
    parEtat[l.etat]++;
    const r = l.reponse || 'À compléter';
    parReponse.set(r, (parReponse.get(r) ?? 0) + 1);
    for (const m of l.motifs) {
      const e = motifs.get(m.motif) ?? { motif: m.motif, n: 0, installation: 0, drg: 0 };
      e.n += m.n;
      if (natureDuType(l.type) === 'derangement') e.drg += m.n;
      else e.installation += m.n;
      motifs.set(m.motif, e);
    }
  }
  return { lignes: out, parEtat, parReponse, motifs: [...motifs.values()].sort((a, b) => b.n - a.n) };
}

/**
 * Remplit le classeur reçu : colonnes jaunes, colonnes « Détail GSS » à droite (une ligne par fiche
 * GSS), réponses de l'onglet RDOP, onglets « Fiches GSS » et « Motifs GSS ». Les réponses déjà
 * saisies dans le fichier sont gardées.
 */
export function remplirClasseur(wb: ExcelJS.Workbook, res: ResultatSuivi, fichesRdop: Map<string, FicheGss[]>, jour: string): void {
  const ws = wb.worksheets.find((w) => ONGLET_INSTANCES.test(w.name))!;
  const c = colonnesInstances(ws)!;
  const detail = ['État dans GSS', 'Fiches GSS', 'Passages non faits', 'Motifs non faits (nombre)', 'Détail de chaque fiche GSS (message, état, mise en service, décharge)'];
  const largeurs = [16, 9, 10, 38, 90];
  const col0 = c.derniere + 1;
  const entete = ws.getRow(c.entete);
  detail.forEach((t, i) => {
    const cell = entete.getCell(col0 + i);
    cell.value = t;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ENTETE_DETAIL } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = bord;
    ws.getColumn(col0 + i).width = largeurs[i];
  });
  if (c.commentaire) ws.getColumn(c.commentaire).width = Math.max(ws.getColumn(c.commentaire).width ?? 0, 60);
  if (ws.autoFilter && typeof ws.autoFilter === 'string') ws.autoFilter = ws.autoFilter.replace(/:[A-Z]+(\d+)$/, `:${ws.getColumn(col0 + detail.length - 1).letter}$1`);

  for (const l of res.lignes) {
    const row = ws.getRow(l.ligne);
    const fond = row.getCell(c.fgp).fill;
    const vide = (v: unknown) => v == null || texte(v).trim() === '';
    // colonnes jaunes : seulement si encore vides (une réponse saisie à la main est gardée)
    if (c.date && vide(row.getCell(c.date).value) && l.datePrevue) {
      row.getCell(c.date).value = l.datePrevue;
      row.getCell(c.date).numFmt = 'dd/mm/yyyy';
    }
    if (vide(row.getCell(c.reponse).value) && l.reponse) row.getCell(c.reponse).value = l.reponse;
    if (c.commentaire && vide(row.getCell(c.commentaire).value)) {
      row.getCell(c.commentaire).value = l.commentaire;
      row.getCell(c.commentaire).alignment = { wrapText: true, vertical: 'top' };
    }
    const txt = texteFiches(l.fiches);
    const valeurs: (string | number)[] = [LIBELLE_ETAT[l.etat], l.fiches.length, l.nbNonFait, l.motifs.map((m) => `${m.motif} (${m.n})`).join(', '), txt];
    valeurs.forEach((v, i) => {
      const cell = row.getCell(col0 + i);
      cell.value = v === '' ? null : v;
      cell.border = bord;
      cell.alignment = { vertical: 'top', wrapText: i >= 3, horizontal: i === 1 || i === 2 ? 'center' : 'left' };
      if (fond) cell.fill = fond;
      cell.font =
        i === 0
          ? { bold: true, color: { argb: COULEUR_ETAT[l.etat] } }
          : (i === 1 && l.fiches.length > 1) || (i === 2 && l.nbNonFait > 1)
            ? { bold: true, color: { argb: ROUGE } }
            : { color: { argb: 'FF333333' } };
    });
    const nbLignes = Math.max(1, l.fiches.length, Math.ceil(l.commentaire.length / 70));
    if (nbLignes > 1) row.height = Math.min(15 * nbLignes, 300);
  }

  // onglet RDOP : une réponse pour chaque ligne (colonnes encore vides)
  const wr = wb.worksheets.find((w) => ONGLET_RDOP.test(w.name));
  const t = wr ? enteteRdop(wr) : null;
  if (wr && t) {
    wr.getColumn(t.commentaire).width = Math.max(wr.getColumn(t.commentaire).width ?? 0, 70);
    for (const l of lignesRdop(wb)) {
      const row = wr.getRow(l.ligne);
      const r = repondreRdop(l, l.fgp ? (fichesRdop.get(cleFgp(l.fgp)) ?? []) : []);
      if (t.reponse && !texte(row.getCell(t.reponse).value).trim()) row.getCell(t.reponse).value = r.reponse;
      if (!texte(row.getCell(t.commentaire).value).trim()) {
        row.getCell(t.commentaire).value = r.commentaire;
        row.getCell(t.commentaire).alignment = { wrapText: true, vertical: 'top' };
        row.height = Math.min(15 * Math.ceil(r.commentaire.length / 80), 120);
      }
    }
  }

  ajouterOngletFiches(wb, res);
  ajouterOngletMotifs(wb, res, jour);
}

/** Onglet « Fiches GSS » : une ligne par fiche GSS et par passage « non fait » archivé */
function ajouterOngletFiches(wb: ExcelJS.Workbook, res: ResultatSuivi) {
  const ancien = wb.getWorksheet('Fiches GSS');
  if (ancien) wb.removeWorksheet(ancien.id);
  const ws = wb.addWorksheet('Fiches GSS', { views: [{ state: 'frozen', ySplit: 3 }] });
  const titres = ['FGP', 'Type', 'Zone', 'N° d’événement', 'Fiche', 'N° OT', 'Date message', 'Programmée le', 'État', 'Faite / mise en service le', 'Non faite le', 'Motif', 'Décharge (fichier importé)'];
  ws.columns = [10, 12, 9, 16, 8, 12, 13, 13, 18, 14, 13, 40, 10].map((width) => ({ width }));
  ws.getCell('A1').value = 'Fiches GSS de chaque instance (une ligne par fiche et par passage « non fait »)';
  ws.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0B3D66' } };
  const h = ws.getRow(3);
  titres.forEach((t, i) => {
    const cell = h.getCell(i + 1);
    cell.value = t;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLEU } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = bord;
  });
  h.height = 30;
  let r = 4;
  let bande = 0;
  const date = (iso: string | null | undefined) => (iso ? dateUtc(iso) : null);
  for (const l of res.lignes) {
    bande++;
    const ecrire = (v: (string | number | Date | null)[], couleur?: string) => {
      const row = ws.getRow(r++);
      v.forEach((x, i) => {
        const cell = row.getCell(i + 1);
        cell.value = x === '' ? null : x;
        if (x instanceof Date) cell.numFmt = 'dd/mm/yyyy';
        cell.border = bord;
        cell.alignment = { vertical: 'top', wrapText: i === 11 };
        if (bande % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRIS_CLAIR } };
        if (i === 8 && couleur) cell.font = { bold: true, color: { argb: couleur } };
      });
    };
    const tete = [l.fgp, l.type, l.zone, l.evenement];
    if (!l.fiches.length) {
      ecrire([...tete, '—', '', null, null, LIBELLE_ETAT.absente, null, null, '', ''], COULEUR_ETAT.absente);
      continue;
    }
    l.fiches.forEach(({ fiche: f, passages }, k) => {
      const num = `${k + 1}/${l.fiches.length}`;
      for (const p of passages)
        ecrire([...tete, num, f.numeroOt, date(f.dateMessage), null, 'Non faite (renvoyée)', null, date(p.le), p.motif || 'motif non indiqué', ''], ROUGE);
      const etat: EtatGss = f.status === 'ok' ? 'faite' : f.status === 'non_ok' ? 'non_faite' : f.status === 'in_progress' ? 'en_cours' : 'en_attente';
      ecrire(
        [
          ...tete,
          num,
          f.numeroOt,
          date(f.dateMessage),
          date(f.dateProgramme),
          LIBELLE_ETAT[etat] + (f.status === 'urgent' ? ' (urgente)' : ''),
          f.status === 'ok' ? date(f.miseEnService ?? f.traiteLe) : null,
          f.status === 'non_ok' ? date(f.traiteLe) : null,
          f.motif,
          f.status === 'ok' ? oui(f.decharge) : '',
        ],
        COULEUR_ETAT[etat],
      );
    });
  }
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: Math.max(r - 1, 3), column: titres.length } };
}

function ajouterOngletMotifs(wb: ExcelJS.Workbook, res: ResultatSuivi, jour: string) {
  const ancien = wb.getWorksheet('Motifs GSS');
  if (ancien) wb.removeWorksheet(ancien.id);
  const ws = wb.addWorksheet('Motifs GSS');
  ws.columns = [{ width: 52 }, { width: 14 }, { width: 14 }, { width: 14 }];
  ws.getCell('A1').value = `Réponse GSS — détail au ${jj(jour)}`;
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF0B3D66' } };
  let r = 3;
  const titre = (t: string[]) => {
    const row = ws.getRow(r++);
    t.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLEU } };
      cell.alignment = { horizontal: i ? 'center' : 'left', vertical: 'middle', wrapText: true };
      cell.border = bord;
    });
  };
  const ligne = (v: (string | number)[], k: number, couleur?: string) => {
    const row = ws.getRow(r++);
    v.forEach((x, i) => {
      const cell = row.getCell(i + 1);
      cell.value = x;
      cell.border = bord;
      cell.alignment = { horizontal: i ? 'center' : 'left', wrapText: !i };
      if (k % 2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRIS_CLAIR } };
      if (couleur && !i) cell.font = { bold: true, color: { argb: couleur } };
    });
  };

  titre(['État des instances dans GSS', 'Instances']);
  (Object.keys(LIBELLE_ETAT) as EtatGss[]).forEach((e, k) => ligne([LIBELLE_ETAT[e], res.parEtat[e]], k, COULEUR_ETAT[e]));
  ligne(['Total', res.lignes.length], 1);
  r++;
  titre(['Réponse', 'Instances']);
  [...res.parReponse].sort((a, b) => b[1] - a[1]).forEach(([k, n], i) => ligne([k, n], i));
  r++;
  titre(['Motifs « non fait » (tous les passages)', 'Total', 'Installation', 'DRG']);
  if (!res.motifs.length) ligne(['Aucun passage « non fait » pour ces instances', 0, 0, 0], 0);
  res.motifs.forEach((m, i) => ligne([m.motif, m.n, m.installation, m.drg], i));
  if (res.motifs.length) ligne(['Total', res.motifs.reduce((s, m) => s + m.n, 0), res.motifs.reduce((s, m) => s + m.installation, 0), res.motifs.reduce((s, m) => s + m.drg, 0)], 1);
  r++;
  const rep = res.lignes.filter((l) => l.nbNonFait > 1).sort((a, b) => b.nbNonFait - a.nbNonFait);
  titre(['Instances non faites plusieurs fois (FGP · type · zone)', 'Passages', 'État', 'Dernier']);
  if (!rep.length) ligne(['Aucune', '', '', ''], 0);
  rep.forEach((l, i) => ligne([`${l.fgp} · ${l.type} · ${l.zone} — ${l.motifs.map((m) => `${m.motif} (${m.n})`).join(', ')}`, l.nbNonFait, LIBELLE_ETAT[l.etat], l.dernier], i));
  ws.getColumn(4).width = 30;
}

/** Ouvre un fichier Excel reçu */
export async function lireClasseur(buffer: ArrayBuffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}

/** Nom du fichier de réponse (« Suivi_quotidien_GSS_18-12-2026.xlsx » → « …_reponse.xlsx ») */
export const nomReponse = (nom: string) => nom.replace(/\.xlsx$/i, '') + '_reponse_GSS.xlsx';
