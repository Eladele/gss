import ExcelJS from 'exceljs';
import type { Situation, Equipe, SituationNature } from '@/types';
import { logoExport } from '@/lib/marque';

export const INSTALL_DERANG_TYPES = ['CLS', 'CPL', 'RLR', 'CMI', 'TRL', 'CST'] as const;

// Seuils de délai réels (jours ouvrés), utilisés quand une situation n'a pas de
// "conformite" explicite (ex: créée manuellement) : DRG = 24h (1j), Installation = 48h (2j).
export const DELAI_THRESHOLD_DRG = 1;
export const DELAI_THRESHOLD_INSTALLATION = 2;
// Conservé pour compatibilité (ancien code qui référence encore ce nom)
export const DEFAULT_DELAI_THRESHOLD = DELAI_THRESHOLD_INSTALLATION;

// Dérangement causé par un câble de distribution ou de transport coupé : 48 h (2 j) au lieu de 24 h.
export const DELAI_THRESHOLD_DRG_CABLE = 2;
const sansAccent = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Motif « Câble distribution coupé » ou « Câble transport coupé » (choisi par l'équipe) */
export const estMotifCableCoupe = (motif?: string | null) => !!motif && /cable\s+(de\s+)?(distribution|transport)\s+coupe/.test(sansAccent(motif));

/** Délai officiel en jours ouvrés : DRG 24 h (48 h si câble distribution / transport coupé), installation 48 h */
export function delaiThresholdFor(s: Pick<Situation, 'type' | 'motifCloture'>): number {
  if (s.type !== 'DRG') return DELAI_THRESHOLD_INSTALLATION;
  return estMotifCableCoupe(s.motifCloture) ? DELAI_THRESHOLD_DRG_CABLE : DELAI_THRESHOLD_DRG;
}

// ─── Jours fériés / fêtes (Mauritanie) ─────────────────────────────────────────
// Liste à tenir à jour chaque année (dates fixes + fêtes musulmanes, mobiles).
// Format "YYYY-MM-DD". Ajuste/complète ces dates selon le calendrier officiel.
export const PUBLIC_HOLIDAYS: string[] = [
  // 2026 — dates fixes
  '2026-01-01', // Nouvel An
  '2026-05-01', // Fête du Travail
  '2026-05-25', // Journée de l'Afrique
  '2026-11-28', // Fête de l'Indépendance
  // 2026 — fêtes musulmanes (mobiles, à confirmer/ajuster selon l'observation de la lune)
  '2026-03-20', // Aid al-Fitr (approx.)
  '2026-03-21', // Aid al-Fitr (2e jour)
  '2026-05-27', // Aid al-Adha (approx.)
  '2026-05-28', // Aid al-Adha (2e jour)
  '2026-06-16', // Nouvel An musulman (approx.)
  '2026-08-25', // Mawlid (approx.)

  // 2027 — dates fixes
  '2027-01-01',
  '2027-05-01',
  '2027-05-25',
  '2027-11-28',
  // 2027 — fêtes musulmanes (sources concordantes, encore approx. — observation de la lune)
  '2027-03-10', // Aid al-Fitr
  '2027-03-11', // Aid al-Fitr (2e jour)
  '2027-05-17', // Aid al-Adha
  '2027-05-18', // Aid al-Adha (2e jour)
  '2027-06-06', // Nouvel An musulman
  '2027-08-15', // Mawlid

  // 2028 — dates fixes
  '2028-01-01',
  '2028-05-01',
  '2028-05-25',
  '2028-11-28',
  // 2028 — fêtes musulmanes (approx.)
  '2028-02-27', // Aid al-Fitr
  '2028-02-28', // Aid al-Fitr (2e jour)
  '2028-05-05', // Aid al-Adha
  '2028-05-06', // Aid al-Adha (2e jour)
  '2028-05-25', // Nouvel An musulman (tombe le même jour que la Journée de l'Afrique en 2028)
  '2028-08-03', // Mawlid

  // 2029 — dates fixes
  '2029-01-01',
  '2029-05-01',
  '2029-05-25',
  '2029-11-28',
  // 2029 — fêtes musulmanes (approx., extrapolées — écart d'environ 11j/an à confirmer)
  '2029-02-15', // Aid al-Fitr
  '2029-02-16', // Aid al-Fitr (2e jour)
  '2029-04-24', // Aid al-Adha
  '2029-04-25', // Aid al-Adha (2e jour)
  '2029-05-14', // Nouvel An musulman (approx.)
  '2029-07-23', // Mawlid (approx.)

  // 2030 — dates fixes
  '2030-01-01',
  '2030-05-01',
  '2030-05-25',
  '2030-11-28',
  // 2030 — fêtes musulmanes : PUREMENT EXTRAPOLÉES (aucune source officielle publiée
  // aussi loin) — à vérifier/corriger dès que le calendrier officiel 2030 sort.
  '2030-02-04', // Aid al-Fitr (approx.)
  '2030-02-05', // Aid al-Fitr (2e jour)
  '2030-04-13', // Aid al-Adha (approx.)
  '2030-04-14', // Aid al-Adha (2e jour)
  '2030-05-03', // Nouvel An musulman (approx.)
  '2030-07-12', // Mawlid (approx.)
];
/** Jours fériés en vigueur : la liste ci-dessus + ceux ajoutés dans Paramètres (appliquerJoursFeries) */
export const HOLIDAY_SET = new Set(PUBLIC_HOLIDAYS);
let feriesAjoutes: string[] = [];
export function appliquerJoursFeries(jours: string[]) {
  feriesAjoutes.forEach((j) => !PUBLIC_HOLIDAYS.includes(j) && HOLIDAY_SET.delete(j));
  feriesAjoutes = [...jours];
  feriesAjoutes.forEach((j) => HOLIDAY_SET.add(j));
}

function isNonOuvre(dateMs: number): boolean {
  const d = new Date(dateMs);
  if (d.getDay() === 0) return true; // dimanche
  const iso = d.toISOString().slice(0, 10);
  return HOLIDAY_SET.has(iso);
}

// Compte les jours ouvrés (hors dimanche et jours fériés) entre deux instants.
function workingDaysBetween(startMs: number, endMs: number): number {
  if (endMs <= startMs) return 0;
  let count = 0;
  let cursor = startMs + 86400000; // on compte à partir du lendemain du départ
  while (cursor <= endMs) {
    if (!isNonOuvre(cursor)) count++;
    cursor += 86400000;
  }
  return count;
}

// Calcule le délai réel d'une situation (en jours ouvrés, hors dimanche/fériés) :
// dateDepo (ou dateMessage à défaut) → fin, où la fin est déterminée dans cet ordre
// de priorité :
//   1. dateClt ("Date Mise en Service") si elle est renseignée — c'est la vraie
//      date terrain, la plus fidèle à la réalité, indépendamment du moment où
//      quelqu'un a cliqué "OK" dans l'app.
//   2. sinon, updatedAt si la situation est traitée (OK / NON OK) — date de
//      clôture dans l'app, utilisée seulement quand aucune date terrain n'existe.
//   3. sinon, maintenant (délai toujours "en cours").
/** Un passage de la fiche chez une équipe : de la réception (ou du renvoi) au « non fait » ou à la fin */
export interface PassageDelai {
  equipe: string;
  debut: string; // YYYY-MM-DD
  fin: string | null; // instant ISO ; null = en cours
  jours: number; // jours ouvrés
  seuil: number;
  hors: boolean;
  motif: string; // motif « non fait » qui a clos le passage ('' pour le dernier)
}

/** Au-delà de cet écart entre la date du message et l'envoi à l'équipe, le message est jugé ancien */
const MESSAGE_ANCIEN_JOURS = 30;

/**
 * Date de départ du délai officiel (YYYY-MM-DD) : la date du message (calcul Huawei), sauf message
 * ancien — plus de 30 jours avant l'envoi à l'équipe (ex. OT d'avril 2024 distribué en décembre
 * 2026) : on part alors du jour de l'envoi à l'équipe.
 */
export function dateMessageEffective(s: Pick<Situation, 'dateMessage' | 'dateDepo' | 'envoyeLe'>): string {
  const msg = (s.dateMessage || s.dateDepo || '').slice(0, 10);
  const envoi = (s.envoyeLe || '').slice(0, 10);
  if (!envoi || Number.isNaN(Date.parse(envoi))) return msg;
  if (!msg || Number.isNaN(Date.parse(msg))) return envoi;
  return (Date.parse(envoi) - Date.parse(msg)) / 86400000 > MESSAGE_ANCIEN_JOURS ? envoi : msg;
}

/** Motif « non fait » lié à un poteau (« Besoin poteau », « Besoin 2 poteaux », « Poteau cassé ») */
const motifPoteau = (motif?: string | null) => !!motif && /poteau/i.test(motif);
const jourMs = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/**
 * Délai officiel passage par passage, pour une fiche « non faite » puis renvoyée. Le temps entre le
 * « non fait » (avec motif) et le renvoi n'est pas compté : la fiche n'était pas chez nous. Chaque
 * passage est jugé avec son propre seuil (installation 2 j, dérangement 1 j ; +1 j quand le passage
 * s'arrête sur un motif poteau : installation « Besoin poteau » 3 j, dérangement « Poteau cassé » 2 j).
 * Ex. installation reçue le 16, non faite le 19 (Besoin poteau), renvoyée le 22, faite le 23 :
 * 3 j (≤ 3) + 1 j (≤ 2) → 4 j, dans le délai.
 * Sans renvoi : null (calcul habituel).
 */
export function passagesDelai(s: Situation): PassageDelai[] | null {
  const renvois = (s.renvois ?? []).filter((r) => r.motif.trim());
  if (!renvois.length) return null;
  // départ officiel : la première réception (date_depo n'est pas changée au renvoi, date_message peut l'être)
  const origine = [s.dateDepo, s.dateMessage, s.dateRecu ?? undefined]
    .filter((d): d is string => !!d && !Number.isNaN(jourMs(d)))
    .sort()[0];
  if (!origine) return null;
  const base = (motif?: string) => delaiThresholdFor({ type: s.type, motifCloture: motif });
  const out: PassageDelai[] = [];
  let debut = origine.slice(0, 10);
  for (const r of renvois) {
    const finMs = Date.parse(r.traiteLe);
    const jours = workingDaysBetween(jourMs(debut), finMs);
    const seuil = base(r.motif) + (motifPoteau(r.motif) ? 1 : 0);
    out.push({ equipe: r.equipe, debut, fin: r.traiteLe, jours, seuil, hors: jours > seuil, motif: r.motif });
    debut = r.renvoyeLe.slice(0, 10);
  }
  // dernier passage : jusqu'à la clôture (ou maintenant)
  const finMs = finDelai(s);
  const jours = workingDaysBetween(jourMs(debut), finMs);
  const seuil = base(s.motifCloture);
  const resolu = s.status === 'ok' || s.status === 'non_ok';
  out.push({ equipe: s.equipe, debut, fin: resolu ? new Date(finMs).toISOString() : null, jours, seuil, hors: s.status !== 'non_ok' && jours > seuil, motif: '' });
  return out;
}

/** Fin du délai : clôture du chef, sinon mise en service, sinon dernière mise à jour d'une fiche close, sinon maintenant */
function finDelai(s: Situation): number {
  const resolved = s.status === 'ok' || s.status === 'non_ok';
  const chefMs = resolved && s.traiteLe ? new Date(s.traiteLe).getTime() : NaN;
  const cltMs = s.dateClt ? new Date(s.dateClt).getTime() : NaN;
  return !Number.isNaN(chefMs) ? chefMs : !Number.isNaN(cltMs) ? cltMs : resolved && s.updatedAt ? new Date(s.updatedAt).getTime() : Date.now();
}

export function calcDelai(s: Situation): number {
  // fiche renvoyée : somme des passages chez nous (attente entre « non fait » et renvoi exclue)
  const passages = passagesDelai(s);
  if (passages) return passages.reduce((a, p) => a + p.jours, 0);
  // Point de départ : dateMessage en priorité — vérifié contre le champ "delait"
  // fourni par Huawei dans les fichiers sources (93% de correspondance exacte
  // en partant de dateMessage, contre 69% en partant de dateDepo) : c'est
  // dateMessage que Huawei utilise pour calculer son propre délai officiel.
  // dateDepo ne sert de repli que si dateMessage est vraiment absent.
  // Message ancien (plus de 30 j avant l'envoi à l'équipe) : départ au jour de l'envoi.
  const startRaw = dateMessageEffective(s);
  if (!startRaw) return s.delai ?? 0;
  const start = new Date(startRaw).getTime();
  if (Number.isNaN(start)) return s.delai ?? 0;
  const resolved = s.status === 'ok' || s.status === 'non_ok';
  // Fiche clôturée par le chef (programme) : c'est SA date de clôture qui décide du délai
  const chefMs = resolved && s.traiteLe ? new Date(s.traiteLe).getTime() : NaN;
  const cltMs = s.dateClt ? new Date(s.dateClt).getTime() : NaN;
  const end = !Number.isNaN(chefMs)
    ? chefMs
    : !Number.isNaN(cltMs)
    ? cltMs
    : resolved && s.updatedAt
      ? new Date(s.updatedAt).getTime()
      : Date.now();
  return workingDaysBetween(start, end);
}

// Extrait le nombre de poteaux posés depuis le texte libre du motif (ex: "+1poteau",
// "+2POTEAU et+350m", "demande 1poteau"). Additionne toutes les occurrences trouvées ;
// si le mot "poteau" apparaît sans nombre explicite, compte 1 par défaut.
export function countPoteaux(motif?: string): number {
  if (!motif) return 0;
  const text = motif.toLowerCase();
  const regex = /(\d+)\s*poteaux?/g;
  let total = 0;
  let found = false;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    total += parseInt(match[1], 10);
    found = true;
  }
  if (!found && /poteaux?/.test(text)) total = 1;
  return total;
}

export function isHorsDelai(s: Situation): boolean {
  // Basé sur le calcul en direct (jours ouvrés, dimanche/fériés exclus) — identique à ce
  // qu'affiche la page Situations — plutôt que sur la valeur brute importée du fichier.
  // S'applique automatiquement à toutes les données, y compris déjà importées, puisque
  // c'est un calcul en direct à partir des dates, pas une valeur figée.
  // NON OK = issue documentée (motif/comment), pas un "retard" — jamais compté comme
  // hors délai (ni comme dans délai — voir les fonctions statsByX qui l'excluent
  // aussi du total ; ici on ne fait qu'éviter de le compter comme non-conforme).
  if (s.status === 'non_ok') return false;
  // fiche renvoyée : hors délai seulement si un passage a dépassé son propre seuil
  const passages = passagesDelai(s);
  if (passages) return passages.some((p) => p.hors);
  return calcDelai(s) > delaiThresholdFor(s);
}

// ─── Classification fine à 3 tranches (Moins24H / Dans délai / Hors délai) ─────
// Utilisée pour les rapports "% dans les délais" par ville/type (façon Huawei/
// Mauritel) pour les installations (seuil 48 h = 2 jours ouvrés) :
//   Moins 24 h = 0 ou 1 jour ouvré (même jour ou jour ouvré suivant : 24 h = 1 jour, comme le
//                seuil DRG et le barème des points « installation en 24 h »)
//   Dans délai = 2 jours ouvrés · Hors délai = plus de 2 jours ouvrés.
// Dimanches et jours fériés (liste + Paramètres) ne comptent pas. Pour DRG (seuil déjà à 24 h),
// pas de tranche « Moins 24 h » distincte : le rapport DRG reste binaire.
export type DelaiBucket = 'moins24h' | 'dans' | 'hors';

export function delaiBucket(s: Situation): DelaiBucket {
  const d = calcDelai(s);
  if (passagesDelai(s) ? isHorsDelai(s) : d > delaiThresholdFor(s)) return 'hors';
  if (s.type !== 'DRG' && d <= 1) return 'moins24h';
  return 'dans';
}

export interface VilleTypeDelaiRow {
  ville: string;
  type: string; // 'TOTAL' ou code de type (CLS, RLR, TRL, CMI, CST...)
  total: number;
  moins24h: number;
  dansDelai: number;
  horsDelai: number;
  pctDansDelai: number; // (moins24h + dansDelai) / total * 100 — "% TLID"
}

// Détail par ville, avec une ligne TOTAL et — si plusieurs types sont présents
// dans cette ville — une ligne par type (CLS, RLR, TRL, CMI...). Pour un rapport
// mono-type (ex: CST seul), il n'y a que la ligne TOTAL par ville, comme sur le
// modèle de référence.
export function statsDelaiDetailleParVilleEtType(situations: Situation[], equipes: Equipe[], typesInclus: string[]): VilleTypeDelaiRow[] {
  // Uniquement les situations résolues avec succès (OK) — exclut aussi bien les
  // NON OK (issue documentée, pas un retard) que les en attente/en cours (pas
  // encore résolues) : cette table mesure la performance sur du déjà traité,
  // pas le backlog en cours.
  const filtered = situations.filter((s) => typesInclus.includes(s.type) && s.status === 'ok');
  const byVille: Record<string, Situation[]> = {};
  filtered.forEach((s) => {
    const v = villeForEquipe(s.equipe, equipes);
    (byVille[v] ??= []).push(s);
  });

  const buildRow = (ville: string, type: string, items: Situation[]): VilleTypeDelaiRow => {
    let moins24h = 0,
      dans = 0,
      hors = 0;
    items.forEach((s) => {
      const b = delaiBucket(s);
      if (b === 'moins24h') moins24h++;
      else if (b === 'dans') dans++;
      else hors++;
    });
    const total = items.length;
    return {
      ville,
      type,
      total,
      moins24h,
      dansDelai: dans,
      horsDelai: hors,
      pctDansDelai: total ? Math.round(((moins24h + dans) / total) * 1000) / 10 : 0,
    };
  };

  const rows: VilleTypeDelaiRow[] = [];
  Object.entries(byVille).forEach(([ville, list]) => {
    rows.push(buildRow(ville, 'TOTAL', list));
    const byType: Record<string, Situation[]> = {};
    list.forEach((s) => (byType[s.type] ??= []).push(s));
    if (Object.keys(byType).length > 1) {
      Object.entries(byType)
        .sort(([a], [b]) => a.localeCompare(b))
        .forEach(([type, items]) => rows.push(buildRow(ville, type, items)));
    }
  });
  return rows.sort((a, b) => a.ville.localeCompare(b.ville) || (a.type === 'TOTAL' ? -1 : b.type === 'TOTAL' ? 1 : a.type.localeCompare(b.type)));
}

// ─── Rapport des délais par ville (modèle Mauritel : % TLID / % TDRD) ─────────
// Trois tableaux, une ligne par ville (Nouakchott d'abord) :
//   • Installations (CPL/TRL/CMI/CLS/RLR), avec une ligne par type sous la ville ;
//   • Relèves DRG : dans / hors délai, % TDRD ;
//   • CST : Moins 24H / dans / hors délai, % TLID.
// % TLID = (Moins 24H + Dans délai) / total. Seulement les fiches OK (voir statsDelaiDetailleParVilleEtType).
export const TYPES_INSTALLATION_TLID = ['CPL', 'TRL', 'CMI', 'CLS', 'RLR'];
export const VILLE_PRINCIPALE = 'Nouakchott';

export interface RapportTlid {
  installation: VilleTypeDelaiRow[];
  drg: VilleTypeDelaiRow[];
  cst: VilleTypeDelaiRow[];
}

const ordreVille = (a: VilleTypeDelaiRow, b: VilleTypeDelaiRow) =>
  Number(b.ville === VILLE_PRINCIPALE) - Number(a.ville === VILLE_PRINCIPALE) || a.ville.localeCompare(b.ville);

/** Ligne « Total » (toutes villes) d'un tableau du rapport : somme des lignes TOTAL des villes */
export function totalTlid(rows: VilleTypeDelaiRow[]): VilleTypeDelaiRow {
  const villes = rows.filter((r) => r.type === 'TOTAL');
  const s = villes.reduce((a, r) => ({ total: a.total + r.total, moins24h: a.moins24h + r.moins24h, dans: a.dans + r.dansDelai, hors: a.hors + r.horsDelai }), { total: 0, moins24h: 0, dans: 0, hors: 0 });
  return {
    ville: 'Total',
    type: 'TOTAL',
    total: s.total,
    moins24h: s.moins24h,
    dansDelai: s.dans,
    horsDelai: s.hors,
    pctDansDelai: s.total ? Math.round(((s.moins24h + s.dans) / s.total) * 1000) / 10 : 0,
  };
}

export function rapportTlid(situations: Situation[], equipes: Equipe[]): RapportTlid {
  // tri stable : l'ordre ville → TOTAL → types de statsDelaiDetailleParVilleEtType est gardé
  const trier = (rows: VilleTypeDelaiRow[]) => [...rows].sort(ordreVille);
  return {
    installation: trier(statsDelaiDetailleParVilleEtType(situations, equipes, TYPES_INSTALLATION_TLID)),
    drg: trier(statsDelaiDetailleParVilleEtType(situations, equipes, ['DRG'])),
    cst: trier(statsDelaiDetailleParVilleEtType(situations, equipes, ['CST'])),
  };
}

// ─── Backlog du jour, par ancienneté (façon "MES du J" / "DRG Relevés du J") ───
// Interprétation retenue (à ajuster si besoin) :
//  - "Résolu aujourd'hui"  = situations déjà traitées (OK/NON OK) dont la date de
//     traitement (updatedAt) tombe le jour de référence.
//  - "Moins2J / Moins7J / Plus7J" = situations ENCORE en attente (pending/in_progress),
//     réparties par ancienneté réelle (calcDelai) : <2j / 2 à 7j / >7j.
//  - "Somme instance" = total encore en attente (somme des 3 tranches ci-dessus).
//  - "Somme totale" ("Somme MI" / "Somme DR" sur le modèle) = Résolu aujourd'hui + Somme instance.
//  - "% réalisation" = Résolu aujourd'hui / Somme totale.
export interface BacklogRow {
  nature: 'installation' | 'DRG';
  resoluAujourdhui: number;
  moins2j: number;
  moins7j: number;
  plus7j: number;
  sommeInstance: number;
  sommeTotal: number;
  pctRealisation: number;
}

export function statsBacklogParAnciennete(situations: Situation[], dateRef?: string): BacklogRow[] {
  const ref = dateRef ?? new Date().toISOString().slice(0, 10);

  const buildRow = (nature: 'installation' | 'DRG', list: Situation[]): BacklogRow => {
    const resoluAujourdhui = list.filter((s) => {
      const resolved = s.status === 'ok' || s.status === 'non_ok';
      return resolved && (s.updatedAt || '').slice(0, 10) === ref;
    }).length;

    const pending = list.filter((s) => s.status === 'pending' || s.status === 'in_progress');
    let moins2j = 0,
      moins7j = 0,
      plus7j = 0;
    pending.forEach((s) => {
      const d = calcDelai(s);
      if (d < 2) moins2j++;
      else if (d <= 7) moins7j++;
      else plus7j++;
    });
    const sommeInstance = moins2j + moins7j + plus7j;
    const sommeTotal = resoluAujourdhui + sommeInstance;
    return {
      nature,
      resoluAujourdhui,
      moins2j,
      moins7j,
      plus7j,
      sommeInstance,
      sommeTotal,
      pctRealisation: sommeTotal ? Math.round((resoluAujourdhui / sommeTotal) * 1000) / 10 : 0,
    };
  };

  const installList = situations.filter((s) => MERGED_TYPES.includes(s.type));
  const drgList = situations.filter((s) => s.type === 'DRG');
  return [buildRow('installation', installList), buildRow('DRG', drgList)];
}

export function villeForEquipe(equipeName: string, equipes: Equipe[]): string {
  const eq = equipes.find((e) => e.name.toLowerCase() === equipeName?.toLowerCase());
  return eq?.ville ?? 'Nouakchott';
}

export interface PeriodFilter {
  from?: string; // yyyy-mm-dd
  to?: string; // yyyy-mm-dd
}

export function inPeriod(dateStr: string, period: PeriodFilter): boolean {
  if (!dateStr) return false;
  if (period.from && dateStr < period.from) return false;
  if (period.to && dateStr > period.to) return false;
  return true;
}

export interface EquipeStat {
  equipe: string;
  ville: string;
  total: number;
  dansDelai: number;
  horsDelai: number;
  pctConformite: number;
}

// ─── NON OK : motivé (avec commentaire de justification) vs sans motif ──────
// Les NON OK sont exclus des stats de délai (statsByVille/statsByType/statsBy
// Equipe/statsDelaiDetailleParVilleEtType, voir plus haut) car ce n'est pas un
// "retard" mais une issue documentée. On les compte ici séparément, pour
// distinguer ceux qui ont bien un commentaire de justification ("motivé") de
// ceux qui n'en ont pas ("sans motif" — à relancer/compléter).
export interface NonOkRow {
  ville: string;
  total: number;
  motive: number;
  sansMotif: number;
  pctMotive: number;
}

export function statsNonOk(situations: Situation[], equipes: Equipe[], nature?: SituationNature): NonOkRow[] {
  const byVille: Record<string, Situation[]> = {};
  situations
    .filter((s) => !nature || (s.nature ?? 'installation') === nature)
    .filter((s) => s.status === 'non_ok')
    .forEach((s) => {
      const v = villeForEquipe(s.equipe, equipes);
      (byVille[v] ??= []).push(s);
    });

  return Object.entries(byVille)
    .map(([ville, list]) => {
      const motive = list.filter((s) => !!s.comment?.trim()).length;
      const total = list.length;
      return {
        ville,
        total,
        motive,
        sansMotif: total - motive,
        pctMotive: total ? Math.round((motive / total) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.total - a.total);
}

export function statsByEquipe(situations: Situation[], equipes: Equipe[], nature?: SituationNature): EquipeStat[] {
  const byEquipe: Record<string, Situation[]> = {};
  situations
    .filter((s) => !nature || (s.nature ?? 'installation') === nature)
    // NON OK = issue documentée (motif/comment), pas un cas de "retard" — exclu du
    // calcul de conformité délai (ni compliant ni non-compliant, catégorie à part,
    // voir statsNonOk).
    .filter((s) => s.status !== 'non_ok')
    .forEach((s) => {
      const key = s.equipe || ' Non affectée';
      (byEquipe[key] ??= []).push(s);
    });
  return Object.entries(byEquipe)
    .map(([equipe, list]) => {
      const horsDelai = list.filter(isHorsDelai).length;
      const total = list.length;
      return {
        equipe,
        ville: villeForEquipe(equipe, equipes),
        total,
        dansDelai: total - horsDelai,
        horsDelai,
        pctConformite: total ? Math.round(((total - horsDelai) / total) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.total - a.total);
}

export interface VilleStat {
  ville: string;
  total: number;
  dansDelai: number;
  horsDelai: number;
  pctConformite: number;
}

export function statsByVille(situations: Situation[], equipes: Equipe[], nature?: SituationNature): VilleStat[] {
  const byVille: Record<string, Situation[]> = {};
  situations
    .filter((s) => !nature || (s.nature ?? 'installation') === nature)
    .filter((s) => s.status !== 'non_ok') // voir commentaire dans statsByEquipe
    .forEach((s) => {
      const v = villeForEquipe(s.equipe, equipes);
      (byVille[v] ??= []).push(s);
    });
  return Object.entries(byVille)
    .map(([ville, list]) => {
      const horsDelai = list.filter(isHorsDelai).length;
      const total = list.length;
      return {
        ville,
        total,
        dansDelai: total - horsDelai,
        horsDelai,
        pctConformite: total ? Math.round(((total - horsDelai) / total) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.total - a.total);
}

export interface TypeStat {
  type: string;
  total: number;
  dansDelai: number;
  horsDelai: number;
  pctConformite: number;
}

// Ces types sont fonctionnellement équivalents pour les statistiques (toutes des
// clôtures d'installation) — on les regroupe en une seule ligne. DRG (et les
// autres types) restent séparés.
export const MERGED_TYPES = ['CPL', 'TRL', 'CMI', 'CLS', 'RLR', 'CST', 'ANS'];
export const MERGED_TYPE_LABEL = 'CPL/TRL/CMI/CLS/RLR/CST/ANS';

export function statsByType(situations: Situation[], nature?: SituationNature): TypeStat[] {
  const byType: Record<string, Situation[]> = {};
  situations
    .filter((s) => !nature || (s.nature ?? 'installation') === nature)
    .filter((s) => s.status !== 'non_ok') // voir commentaire dans statsByEquipe
    .forEach((s) => {
      const key = MERGED_TYPES.includes(s.type) ? MERGED_TYPE_LABEL : s.type;
      (byType[key] ??= []).push(s);
    });
  return Object.entries(byType)
    .map(([type, list]) => {
      const horsDelai = list.filter(isHorsDelai).length;
      const total = list.length;
      return {
        type,
        total,
        dansDelai: total - horsDelai,
        horsDelai,
        pctConformite: total ? Math.round(((total - horsDelai) / total) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.total - a.total);
}

// Répétition de dérangement par client (FGP) sur la période — clients ayant eu
// plus d'une intervention "dérangement" (panne récurrente à surveiller).
export interface ClientRepeat {
  fgp: string;
  count: number;
  zone: string;
  equipe: string;
  motifs: string[];
}

export function repeatDerangementByClient(situations: Situation[]): ClientRepeat[] {
  const byFgp: Record<string, Situation[]> = {};
  situations
    .filter((s) => s.type === 'DRG')
    .forEach((s) => {
      (byFgp[s.fgp] ??= []).push(s);
    });
  return Object.entries(byFgp)
    .filter(([, list]) => list.length > 1)
    .map(([fgp, list]) => ({
      fgp,
      count: list.length,
      zone: list[0].zone,
      equipe: list[0].equipe,
      motifs: [...new Set(list.map((l) => l.motif).filter(Boolean))],
    }))
    .sort((a, b) => b.count - a.count);
}

// Ajoute une feuille à partir d'un tableau d'objets (équivalent de
// XLSX.utils.json_to_sheet) — les clés du 1er objet deviennent l'en-tête.
export function addSheetFromObjects(workbook: ExcelJS.Workbook, name: string, rows: Record<string, unknown>[]) {
  const ws = workbook.addWorksheet(name.slice(0, 31));
  if (rows.length === 0) return ws;
  const headers = Object.keys(rows[0]);
  ws.addRow(headers).font = { bold: true };
  rows.forEach((r) => ws.addRow(headers.map((h) => r[h] ?? '')));
  ws.columns.forEach((col) => {
    col.width = 18;
  });
  return ws;
}

export function downloadWorkbookBuffer(buffer: ArrayBuffer, fileName: string) {
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportStatsToExcel(opts: {
  fileName: string;
  byEquipe: EquipeStat[];
  byVille: VilleStat[];
  byType: TypeStat[];
  repeats: ClientRepeat[];
  situations?: Situation[];
  // Nouvelles feuilles — mêmes données que ce qu'affiche la page Statistiques
  // (voir StatistiquesPage.tsx), pour que l'export ne se désynchronise plus.
  installDetail?: VilleTypeDelaiRow[];
  cstDetail?: VilleTypeDelaiRow[];
  drgVilleDetail?: VilleStat[];
  nonOkDetail?: NonOkRow[];
  backlogRows?: BacklogRow[];
}) {
  const workbook = new ExcelJS.Workbook();

  addSheetFromObjects(
    workbook,
    'Par équipe',
    opts.byEquipe.map((r) => ({
      Équipe: r.equipe,
      Ville: r.ville,
      Total: r.total,
      'Dans délai': r.dansDelai,
      'Hors délai': r.horsDelai,
      '% Conformité': r.pctConformite,
    })),
  );

  addSheetFromObjects(
    workbook,
    'Par ville',
    opts.byVille.map((r) => ({
      Ville: r.ville,
      Total: r.total,
      'Dans délai': r.dansDelai,
      'Hors délai': r.horsDelai,
      '% Conformité': r.pctConformite,
    })),
  );

  addSheetFromObjects(
    workbook,
    'Par type',
    opts.byType.map((r) => ({
      Type: r.type,
      Total: r.total,
      'Dans délai': r.dansDelai,
      'Hors délai': r.horsDelai,
      '% Conformité': r.pctConformite,
    })),
  );

  // Détail Installation par ville et type (CLS/RLR/TRL/CMI), avec la tranche
  // Moins24H — même contenu que le tableau de la page.
  if (opts.installDetail) {
    addSheetFromObjects(
      workbook,
      'Installation détail',
      opts.installDetail.map((r) => ({
        Ville: r.type === 'TOTAL' ? r.ville : '',
        Type: r.type,
        Total: r.total,
        Moins24H: r.moins24h,
        'Dans délai': r.dansDelai,
        'Hors délai': r.horsDelai,
        '% TLID': r.pctDansDelai,
      })),
    );
  }

  // Détail CST par ville, avec la tranche Moins24H
  if (opts.cstDetail) {
    addSheetFromObjects(
      workbook,
      'CST détail',
      opts.cstDetail.map((r) => ({
        Ville: r.ville,
        Total: r.total,
        Moins24H: r.moins24h,
        'Dans délai': r.dansDelai,
        'Hors délai': r.horsDelai,
        '% TLID': r.pctDansDelai,
      })),
    );
  }

  // Relevés DRG par ville (binaire — DRG n'a pas de tranche Moins24H, son seuil
  // est déjà 24h, voir stats.ts)
  if (opts.drgVilleDetail) {
    addSheetFromObjects(
      workbook,
      'DRG par ville',
      opts.drgVilleDetail.map((r) => ({
        Ville: r.ville,
        Total: r.total,
        'Dans délai': r.dansDelai,
        'Hors délai': r.horsDelai,
        '% TLID': r.pctConformite,
      })),
    );
  }

  // NON OK — motivé (commentaire renseigné) vs sans motif, par ville
  if (opts.nonOkDetail) {
    addSheetFromObjects(
      workbook,
      'NON OK',
      opts.nonOkDetail.map((r) => ({
        Ville: r.ville,
        'Total NON OK': r.total,
        Motivé: r.motive,
        'Sans motif': r.sansMotif,
        '% motivé': r.pctMotive,
      })),
    );
  }

  // Backlog du jour — installations et DRG en attente, par ancienneté
  if (opts.backlogRows) {
    addSheetFromObjects(
      workbook,
      'Backlog',
      opts.backlogRows.map((r) => ({
        Nature: r.nature === 'installation' ? 'Installation' : 'DRG',
        "Résolu aujourd'hui": r.resoluAujourdhui,
        'Moins de 2J': r.moins2j,
        'Moins de 7J': r.moins7j,
        'Plus de 7J': r.plus7j,
        'Somme instance': r.sommeInstance,
        'Somme totale': r.sommeTotal,
        '% réalisation': r.pctRealisation,
      })),
    );
  }

  // Liste détaillée des FGP — séparée en 2 feuilles (Installation / DRG), mêmes
  // colonnes que le fichier d'import original. NbreJourDélaisInst et
  // ConformitéDélais sont calculés EN DIRECT (calcDelai/isHorsDelai) plutôt que
  // de relire les champs bruts s.delai/s.conformite — ces derniers ne sont
  // presque jamais renseignés à l'import, ce qui faisait afficher 0/vide sur
  // toutes les lignes. Un NON OK affiche "--" (pas applicable), cohérent avec
  // le badge de la page Situations.
  if (opts.situations) {
    // motif choisi par l'équipe à la clôture + son commentaire (jamais le texte de l'OT) ;
    // anciennes clôtures sans motif choisi : le commentaire du NON OK
    const motifEquipe = (s: Situation) => {
      const m = (s.motifCloture || (s.status === 'non_ok' ? s.comment : '') || '').trim();
      const c = (s.comment || '').trim();
      return [m, c && c !== m ? c : ''].filter(Boolean).join(' — ');
    };
    const toRow = (s: Situation) => ({
      'DETE MESSAGE': dateMessageEffective(s),
      TYPE: s.type,
      FGP: s.fgp,
      'Service Destination': s.serviceDestination || '',
      ZONE: s.zone,
      'DETE DEPOT': s.dateDepo || '',
      'DATE MISE EN SERVICE': s.dateClt || '',
      Actions: s.status === 'ok' ? 'ok' : s.status === 'non_ok' ? 'no ok' : s.status,
      status: s.status === 'ok' ? 'ok' : s.status === 'non_ok' ? 'no ok' : s.status,
      motif: motifEquipe(s) || 'sans motif',
      équipe: s.equipe,
      poteau: s.poteau && s.poteau > 0 ? s.poteau : countPoteaux(s.motif),
      NbreJourDélaisInst: s.dateDepo || s.dateMessage ? calcDelai(s) : '',
      ConformitéDélais: s.status === 'non_ok' ? '--' : s.dateDepo || s.dateMessage ? (isHorsDelai(s) ? 'HorsDélais' : 'TLID') : '',
    });

    const installationRows = opts.situations.filter((s) => s.type !== 'DRG').map(toRow);
    const drgRows = opts.situations.filter((s) => s.type === 'DRG').map(toRow);

    if (installationRows.length > 0) addSheetFromObjects(workbook, 'Détail Installation', installationRows);
    if (drgRows.length > 0) addSheetFromObjects(workbook, 'Détail DRG', drgRows);
  }

  addSheetFromObjects(
    workbook,
    'Dérangements répétés',
    opts.repeats.map((r) => ({
      FGP: r.fgp,
      'Nb interventions': r.count,
      Zone: r.zone,
      Équipe: r.equipe,
      Motifs: r.motifs.join(' | '),
    })),
  );

  const buffer = await workbook.xlsx.writeBuffer();
  downloadWorkbookBuffer(buffer as ArrayBuffer, opts.fileName);
}
// ─── Rapport des délais par ville : export Excel (A4 portrait) ───────────────
// En-tête comme les exports PDF (logo à gauche, titre et sous-titres, filet bleu), puis les
// trois tableaux de rapportTlid, prêts à imprimer sur une page A4.
export async function exportRapportTlidExcel(r: RapportTlid, entete: { titre: string; lignes: string[]; fichier: string }) {
  const BLEU = 'FF1565C0';
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Délais par ville', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } },
  });
  ws.columns = [{ width: 26 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 11 }, { width: 11 }];
  const bord = { style: 'thin' as const, color: { argb: 'FFCBD5E1' } };
  const cadre = { top: bord, left: bord, bottom: bord, right: bord };

  // en-tête : logo (colonne A), titre et sous-titres (B à F), filet bleu
  try {
    const l = logoExport();
    const h = 62;
    const logoId = workbook.addImage({ base64: l.base64, extension: l.extension });
    ws.addImage(logoId, { tl: { col: 0.1, row: 0.2 }, ext: { width: Math.min(Math.round(h * l.ratio), 180), height: h } });
  } catch {
    /* logo illisible : le rapport reste utilisable */
  }
  const titre = ws.getCell('B1');
  titre.value = entete.titre;
  titre.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
  entete.lignes.forEach((txt, i) => {
    const c = ws.getCell(`B${i + 2}`);
    c.value = txt;
    c.font = { size: 9, color: { argb: 'FF5A6473' } };
  });
  for (let i = 1; i <= Math.max(4, entete.lignes.length + 1); i++) ws.mergeCells(`B${i}:F${i}`);
  const filet = Math.max(5, entete.lignes.length + 2);
  for (let c = 1; c <= 6; c++) ws.getRow(filet).getCell(c).border = { bottom: { style: 'medium', color: { argb: BLEU } } };
  ws.addRow([]);

  const pct = (x: VilleTypeDelaiRow) => (x.total ? x.pctDansDelai / 100 : null);
  const tableau = (titreTableau: string, pctLib: string, rows: VilleTypeDelaiRow[], avec24h: boolean) => {
    const t = ws.addRow([titreTableau]);
    t.font = { bold: true, size: 11, color: { argb: BLEU } };
    const cols = ['Ville', ...(avec24h ? ['Moins 24H'] : []), 'Dans délai', 'Hors délai', 'Total', pctLib];
    const head = ws.addRow(cols);
    head.eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLEU } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      c.border = cadre;
    });
    const ligne = (x: VilleTypeDelaiRow, pied = false) => {
      const row = ws.addRow([x.type === 'TOTAL' ? x.ville : x.type, ...(avec24h ? [x.moins24h] : []), x.dansDelai, x.horsDelai, x.total, pct(x)]);
      const ville = x.type === 'TOTAL';
      row.eachCell({ includeEmpty: true }, (c, n) => {
        if (n > cols.length) return;
        c.border = cadre;
        c.alignment = n === 1 ? { horizontal: 'left', indent: ville ? 0 : 2 } : { horizontal: 'center' };
        c.font = { bold: ville || n === cols.length, color: n === 1 && !ville ? { argb: 'FF475569' } : undefined };
        if (pied) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        else if (ville) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      });
      const p = row.getCell(cols.length);
      p.numFmt = '0%';
      if (x.total) p.font = { bold: true, color: { argb: x.pctDansDelai >= 90 ? 'FF2E7D32' : x.pctDansDelai >= 70 ? 'FFB45309' : 'FFC62828' } };
      if (x.horsDelai > 0) row.getCell(avec24h ? 4 : 3).font = { bold: ville, color: { argb: 'FFC62828' } };
    };
    if (!rows.length) ws.addRow(['Aucune fiche OK sur la période']).font = { italic: true, color: { argb: 'FF8C96A0' } };
    rows.forEach((x) => ligne(x));
    if (rows.filter((x) => x.type === 'TOTAL').length > 1) ligne(totalTlid(rows), true);
    ws.addRow([]);
  };

  tableau('Installations dans les délais (CPL/TRL/CMI/CLS/RLR)', '% TLID', r.installation, true);
  tableau('Relèves DRG dans les délais', '% TDRD', r.drg, false);
  tableau('CST dans les délais', '% TLID', r.cst, true);

  const buffer = await workbook.xlsx.writeBuffer();
  downloadWorkbookBuffer(buffer as ArrayBuffer, `${entete.fichier}.xlsx`);
}
