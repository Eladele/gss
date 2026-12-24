// Design d'une zone FTTH (plan Huawei « FTTH Design ») : chiffres du tableau Workload,
// câbles feeder MPO et câbles de distribution de chaque Hub Box, avec leur chemin
// (« HUB BOX2 → 2511/1 : 303 m mesurés, câble 350 m »). Logique pure, sans base ni navigateur.

// ─── Types ───────────────────────────────────────────────────────────────────
export interface Workload {
  hp: number; // foyers desservis
  ports: number;
  odf: number;
  hubBox: number;
  xBox: number;
  subBox: number;
  endBox: number;
  poteauxB1?: number; // nouveaux (changement de direction) : sur certains plans seulement
  poteauxB2: number;
  poteauxC1: number;
  poteauxC2: number; // existants
  poteauxD1: number; // poteaux du câble drop : gardés, mais hors total à poser
  poteauxD2?: number; // poteaux existants du câble drop : sur certains plans seulement, hors total à poser
  totalPoteauxIndique: number; // « TOTAL POLE » du plan
}

export interface DesignZone {
  projet: string;
  zone: string;
  ville: string;
  site: string; // code site, ex. RS1Z03
  datePlan: string; // date du plan (texte du PDF)
  fichier: string;
  oltGps: string;
  workload: Workload;
  /** remarques sur le plan (erreurs de dessin, écarts à signaler à Huawei) */
  remarques?: string[];
  importeLe?: string;
  importePar?: string;
}

export type NatureCable = 'mpo' | 'distribution';

export interface CableSegment {
  id?: string;
  nature: NatureCable;
  hub: number | null; // 1..4 pour la distribution
  splitter: number | null; // SP1..SP16
  port: number | null; // 1 ou 2 (sortie du splitter 1:2)
  ordre: number; // 1 = depuis la Hub Box, 4 = jusqu'à l'End Box
  depuis: string; // « HUB BOX2 », « 2511/1 », « PON », « X-BOX1 »
  vers: string;
  mesureM: number | null; // longueur mesurée sur le plan (ligne du haut)
  cableM: number | null; // longueur de câble prévue (ligne du bas)
  pose: boolean;
  poseLe: string | null; // YYYY-MM-DD
  note: string;
}

export const WORKLOAD_VIDE: Workload = {
  hp: 0,
  ports: 0,
  odf: 0,
  hubBox: 0,
  xBox: 0,
  subBox: 0,
  endBox: 0,
  poteauxB2: 0,
  poteauxC1: 0,
  poteauxC2: 0,
  poteauxD1: 0,
  totalPoteauxIndique: 0,
};

export const DESIGN_VIDE: DesignZone = { projet: '', zone: '', ville: '', site: '', datePlan: '', fichier: '', oltGps: '', workload: WORKLOAD_VIDE };

/** Poteaux à poser pour le déploiement : B1 + B2 + C1 + C2, sans les poteaux D1 / D2 (câble drop) */
export const poteauxAPoser = (w: Workload) => (w.poteauxB1 ?? 0) + w.poteauxB2 + w.poteauxC1 + w.poteauxC2;

/** Tous les poteaux du tableau (B1 … D2), à comparer au « TOTAL POLE » */
export const sommePoteaux = (w: Workload) => (w.poteauxB1 ?? 0) + w.poteauxB2 + w.poteauxC1 + w.poteauxC2 + w.poteauxD1 + (w.poteauxD2 ?? 0);

/** Incohérences du tableau Workload (à vérifier avec Huawei) */
export function verifierWorkload(w: Workload, segments: CableSegment[] = []): string[] {
  const out: string[] = [];
  const somme = sommePoteaux(w);
  const termes = [w.poteauxB1, w.poteauxB2, w.poteauxC1, w.poteauxC2, w.poteauxD1, w.poteauxD2].filter((v): v is number => v != null);
  if (w.totalPoteauxIndique && somme !== w.totalPoteauxIndique)
    out.push(
      `Total poteaux : ${termes.join(' + ')} = ${somme}, mais le plan indique ${w.totalPoteauxIndique} (écart de ${Math.abs(somme - w.totalPoteauxIndique)}).`,
    );
  if (w.endBox && w.subBox && w.subBox !== 3 * w.endBox) out.push(`Sub Box (${w.subBox}) ≠ 3 × End Box (${3 * w.endBox}) : vérifier le nombre de boîtiers.`);
  const dist = segments.filter((s) => s.nature === 'distribution');
  if (dist.length) {
    const hubs = new Set(dist.map((s) => s.hub)).size;
    const ends = dist.filter((s) => s.ordre === 4).length;
    if (w.hubBox && hubs !== w.hubBox) out.push(`Hub Box : ${w.hubBox} dans le tableau, ${hubs} dans les câbles importés.`);
    if (w.endBox && ends !== w.endBox) out.push(`End Box : ${w.endBox} dans le tableau, ${ends} branches dans les câbles importés.`);
  }
  return out;
}

// ─── Codes des boîtiers et grille d'une Hub Box ──────────────────────────────
/**
 * Codes de la branche d'un splitter : Hub 2, SP5, sortie 1 → 2511/1, 2511/2, 2512/1, 2512/2 (END).
 * (hub + n° du splitter + sortie + n° de la paire) / (1 ou 2)
 */
export function codesBranche(hub: number, sp: number, port: number): string[] {
  const p = `${hub}${sp}${port}`;
  return [`${p}1/1`, `${p}1/2`, `${p}2/1`, `${p}2/2`];
}

/** Splitters d'une Hub Box (4 par Hub Box : Hub 1 = SP1…SP4, Hub 2 = SP5…SP8…) */
export const splittersHub = (hub: number, nb = 4) => Array.from({ length: nb }, (_, i) => (hub - 1) * nb + i + 1);

/** Grille vide d'une Hub Box : 4 splitters × 2 sorties × 4 tronçons (32 câbles) */
export function grilleHub(hub: number, premierSp = (hub - 1) * 4 + 1, nbSp = 4): CableSegment[] {
  const out: CableSegment[] = [];
  for (let s = 0; s < nbSp; s++) {
    const sp = premierSp + s;
    for (const port of [1, 2]) {
      const codes = codesBranche(hub, sp, port);
      codes.forEach((vers, i) =>
        out.push({
          nature: 'distribution',
          hub,
          splitter: sp,
          port,
          ordre: i + 1,
          depuis: i === 0 ? `HUB BOX${hub}` : codes[i - 1],
          vers,
          mesureM: null,
          cableM: null,
          pose: false,
          poseLe: null,
          note: '',
        }),
      );
    }
  }
  return out;
}

/** X-Box qui dessert une Hub Box : les Hub Box sont réparties dans l'ordre (2 X-Box et 4 Hub Box :
 *  X-BOX1 → HUB BOX1 et 2, X-BOX2 → HUB BOX3 et 4) */
export const xBoxDuHub = (hub: number, nbHubs: number, nbXBox: number) => Math.min(nbXBox, Math.ceil(hub / Math.ceil(nbHubs / Math.max(1, nbXBox))));

/**
 * Câbles feeder MPO : un câble PON → chaque X-Box, puis X-Box → chaque Hub Box qu'elle dessert.
 * Le nom de l'X-Box vient de cette répartition, pas du plan : sur certains plans, la 2e X-Box est
 * aussi nommée « X-BOX1 » (erreur de dessin).
 */
export function grilleFeeder(nbHubs = 4, nbXBox = 1): CableSegment[] {
  const nx = Math.max(1, nbXBox);
  const s = (ordre: number, depuis: string, vers: string, hub: number | null): CableSegment => ({
    nature: 'mpo',
    hub,
    splitter: null,
    port: null,
    ordre,
    depuis,
    vers,
    mesureM: null,
    cableM: null,
    pose: false,
    poseLe: null,
    note: '',
  });
  const pon = Array.from({ length: nx }, (_, k) => s(k + 1, 'PON', `X-BOX${k + 1}`, null));
  const hubs = Array.from({ length: nbHubs }, (_, i) => s(nx + i + 1, `X-BOX${xBoxDuHub(i + 1, nbHubs, nx)}`, `HUB BOX${i + 1}`, i + 1));
  return [...pon, ...hubs];
}

/** Coupe un câble feeder en deux par une jonction (« X-BOX2 → J-HUB BOX4 », « J-HUB BOX4 → HUB BOX4 ») */
export function couperParJonction(feeder: CableSegment[], i: number): CableSegment[] {
  const c = feeder[i];
  const j = `JONCTION ${c.vers}`;
  const a = { ...c, vers: j, id: undefined };
  const b = { ...c, depuis: j, mesureM: null, cableM: null, id: undefined };
  return [...feeder.slice(0, i), a, b, ...feeder.slice(i + 1)].map((x, k) => ({ ...x, ordre: k + 1 }));
}

/**
 * Erreurs de nommage des X-Box sur le schéma de splicing : le plan RS1Z03 nomme ses deux X-Box
 * « X-BOX1 ». Renvoie la remarque à garder (la 2e X-Box est enregistrée X-BOX2), sinon null.
 */
export function remarqueXBox(pages: string[], w: Pick<Workload, 'hubBox' | 'xBox'>): string | null {
  for (let p = 0; p < pages.length; p++) {
    const t = pages[p].replace(/\u00ad/g, '-');
    if (!/HUB\s*BOX/i.test(t)) continue;
    const noms = [...t.matchAll(/X\W?BOX\s*(\d)/gi)].map((m) => Number(m[1]));
    const distincts = new Set(noms);
    if (noms.length >= 2 && distincts.size < noms.length && w.xBox >= 2) {
      const nb = Math.max(w.hubBox, 1);
      const hubs2 = Array.from({ length: nb }, (_, i) => i + 1).filter((h) => xBoxDuHub(h, nb, w.xBox) >= 2);
      return `Sur le schéma de splicing (page ${p + 1}), ${noms.length} X-Box sont nommées « X-BOX${[...distincts].join(' / X-BOX')} » alors que le plan compte ${w.xBox} X-Box : la 2e est enregistrée X-BOX2${hubs2.length ? ` (elle dessert ${hubs2.map((h) => `HUB BOX${h}`).join(' et ')})` : ''}. Erreur de nommage à signaler à Huawei.`;
    }
  }
  return null;
}

/** Écarts du feeder : une Hub Box sans câble, une X-Box sans câble depuis le PON */
export function verifierFeeder(feeder: CableSegment[], w: Pick<Workload, 'hubBox' | 'xBox'>): string[] {
  const out: string[] = [];
  const vers = new Set(feeder.map((f) => f.vers.toUpperCase()));
  for (let h = 1; h <= w.hubBox; h++) if (!vers.has(`HUB BOX${h}`)) out.push(`Aucun câble MPO n’arrive à HUB BOX${h}.`);
  for (let x = 1; x <= w.xBox; x++) if (!vers.has(`X-BOX${x}`)) out.push(`Aucun câble MPO du PON vers X-BOX${x}.`);
  return out;
}

// ─── Lecture des captures (OCR) ──────────────────────────────────────────────
export interface MotLu {
  text: string;
  x: number; // centre
  y: number; // centre
  h?: number; // hauteur du mot
}

/** Longueurs de câble usuelles (m) : une autre valeur est probablement mal lue */
export const LONGUEURS_CABLE = [50, 80, 100, 120, 150, 180, 200, 250, 300, 350, 400, 450, 500, 550, 600, 700, 800, 1000];

/** Lit un mot « 389m », « 120m » (fautes courantes de lecture corrigées : O→0, B→8, l→1) */
export function lireMetres(t: string): number | null {
  const s = t.trim().replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/B(?=\d|m)/g, '8');
  const m = s.match(/^(\d{1,4})\s*[mM]$/);
  return m ? Number(m[1]) : null;
}

/** Hub et splitters lus sur la capture (« HUB BOX2 », « SP5 ») */
export function lireEnteteHub(mots: MotLu[]): { hub: number | null; premierSp: number | null } {
  const texte = mots.map((m) => m.text).join(' ').toUpperCase();
  const h = texte.match(/BOX\s*([1-9])\b/) ?? texte.match(/H([1-9])\b/);
  const sps = [...texte.matchAll(/SP\s*(\d{1,2})\b/g)].map((m) => Number(m[1])).filter((n) => n > 0 && n < 65);
  // le n° de Hub Box décide des splitters (Hub 2 = SP5…SP8) ; un « SP » mal lu ne doit pas décaler les codes
  const hub = h ? Number(h[1]) : sps.length ? Math.ceil(Math.min(...sps) / 4) : null;
  return { hub, premierSp: hub ? (hub - 1) * 4 + 1 : null };
}

export interface LectureHub {
  segments: CableSegment[];
  /** valeurs à regarder : index du segment → raison */
  doutes: Record<number, string>;
  lignesLues: number;
}

/**
 * Range les longueurs lues dans la grille d'une Hub Box : les mots « Nm » sont groupés en lignes
 * (même hauteur), chaque branche a une ligne « mesuré » puis une ligne « câble », et chaque valeur
 * va dans la colonne (tronçon 1 à 4) la plus proche.
 */
export function rangerLecture(mots: MotLu[], hub: number, premierSp?: number): LectureHub {
  const grille = grilleHub(hub, premierSp ?? (hub - 1) * 4 + 1);
  const valeurs = mots
    .map((m) => ({ ...m, v: lireMetres(m.text) }))
    .filter((m): m is MotLu & { v: number } => m.v != null)
    .sort((a, b) => a.y - b.y);
  if (!valeurs.length) return { segments: grille, doutes: {}, lignesLues: 0 };

  // lignes : valeurs à la même hauteur (à 60 % de la hauteur des chiffres près)
  const hs = valeurs.map((v) => v.h ?? 0).filter((h) => h > 0).sort((a, b) => a - b);
  const tol = Math.max(4, (hs.length ? hs[Math.floor(hs.length / 2)] : 12) * 0.6);
  const lignes: (MotLu & { v: number })[][] = [];
  for (const v of valeurs) {
    const der = lignes[lignes.length - 1];
    if (der && Math.abs(der[0].y - v.y) <= tol) der.push(v);
    else lignes.push([v]);
  }
  // en-tête lu par erreur (une valeur isolée au-dessus de tout) : seules les lignes d'au moins 2 valeurs comptent
  const utiles = lignes.filter((l) => l.length >= 2).slice(0, 16);

  // colonnes : 4 centres, depuis les lignes complètes
  const completes = utiles.filter((l) => l.length === 4);
  const base = (completes.length ? completes : utiles).map((l) => [...l].sort((a, b) => a.x - b.x));
  const centres = [0, 1, 2, 3].map((k) => {
    const xs = base.filter((l) => l.length === 4).map((l) => l[k].x);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
  });
  const colonne = (x: number, rang: number) => {
    let best = -1;
    let d = Infinity;
    centres.forEach((c, k) => {
      if (!Number.isNaN(c) && Math.abs(c - x) < d) {
        d = Math.abs(c - x);
        best = k;
      }
    });
    return best >= 0 ? best : Math.min(rang, 3); // aucune ligne complète : dans l'ordre
  };

  const doutes: Record<number, string> = {};
  for (let b = 0; b < 8; b++) {
    const mesures = utiles[2 * b] ?? [];
    const cables = utiles[2 * b + 1] ?? [];
    [...mesures].sort((a, c) => a.x - c.x).forEach((m, k) => (grille[b * 4 + colonne(m.x, k)].mesureM = m.v));
    [...cables].sort((a, c) => a.x - c.x).forEach((c, k) => (grille[b * 4 + colonne(c.x, k)].cableM = c.v));
  }
  grille.forEach((s, i) => {
    const d = douteSegment(s);
    if (d) doutes[i] = d;
  });
  return { segments: grille, doutes, lignesLues: utiles.length };
}

/** Câble avec au moins une longueur (les cases vides d'une grille ne sont pas des câbles) */
export const aValeur = (s: CableSegment) => s.mesureM != null || s.cableM != null;

/**
 * Raisons de vérifier les câbles d'une Hub Box (par sortie de 4 tronçons) : une sortie vide ou les
 * tronçons vides en fin de sortie ne sont pas prévus sur le plan, ils ne sont pas à vérifier.
 */
export function doutesHub(segments: CableSegment[]): (string | null)[] {
  return segments.map((s, i) => {
    const debut = i - (i % 4);
    const branche = segments.slice(debut, debut + 4);
    let dernier = -1;
    branche.forEach((b, k) => aValeur(b) && (dernier = k));
    return i - debut <= dernier ? douteSegment(s) : null;
  });
}

/** Raison de vérifier un câble (valeur manquante ou incohérente), sinon null */
export function douteSegment(s: CableSegment): string | null {
  if (s.mesureM == null && s.cableM == null) return 'Valeurs non lues';
  if (s.mesureM == null) return 'Longueur mesurée non lue';
  if (s.cableM == null) return 'Longueur de câble non lue';
  if (s.mesureM > s.cableM) return `Mesuré (${s.mesureM} m) plus long que le câble (${s.cableM} m)`;
  if (s.nature === 'distribution' && !LONGUEURS_CABLE.includes(s.cableM)) return `Longueur de câble inhabituelle (${s.cableM} m)`;
  if (s.cableM - s.mesureM > 250) return `Écart important entre mesuré (${s.mesureM} m) et câble (${s.cableM} m)`;
  return null;
}

// ─── Page de garde du PDF ────────────────────────────────────────────────────
/** Projet, zone, ville, code site et date lus dans le texte de la page de garde */
export function lirePageGarde(texte: string): Partial<DesignZone> {
  const t = texte.replace(/\s+/g, ' ');
  const champ = (re: RegExp) => t.match(re)?.[1]?.trim() ?? '';
  return {
    projet: champ(/Project\s*Name\s*:\s*(.+?)(?=\s+Zone\s*Name|\s+\d{1,2}\s*(?:st|nd|rd|th)?\s+[A-Z]{3}|$)/i),
    zone: champ(/Zone\s*Name\s*:\s*([A-Z0-9_-]+)/i),
    ville: champ(/City\s*:\s*([A-Za-zÀ-ÿ' -]+?)(?=\s+Site\s*Code|\s+Area|$)/i) || champ(/Area\s*Name\s*:\s*([A-Za-zÀ-ÿ' -]+?)(?=\s+City|$)/i),
    site: champ(/Site\s*Code\s*:\s*([A-Z0-9]+)/i),
    datePlan: champ(/(\d{1,2}\s*(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4})/),
  };
}

// ─── Totaux ──────────────────────────────────────────────────────────────────
export interface TotauxCables {
  distributionPrevueM: number; // somme des longueurs de câble
  distributionMesureeM: number;
  distributionPoseeM: number;
  mpoPrevuM: number;
  mpoPoseM: number;
  segmentsPoses: number;
  segments: number;
}

export function totauxCables(segments: CableSegment[]): TotauxCables {
  const t: TotauxCables = { distributionPrevueM: 0, distributionMesureeM: 0, distributionPoseeM: 0, mpoPrevuM: 0, mpoPoseM: 0, segmentsPoses: 0, segments: segments.length };
  for (const s of segments) {
    const c = s.cableM ?? 0;
    if (s.nature === 'distribution') {
      t.distributionPrevueM += c;
      t.distributionMesureeM += s.mesureM ?? 0;
      if (s.pose) t.distributionPoseeM += c;
    } else {
      t.mpoPrevuM += c;
      if (s.pose) t.mpoPoseM += c;
    }
    if (s.pose) t.segmentsPoses++;
  }
  return t;
}

/** Libellé du chemin d'un câble : « HUB BOX2 → 2511/1 » */
export const chemin = (s: CableSegment) => `${s.depuis} → ${s.vers}`;

// ─── Journal d'avancement (une ligne par jour) ───────────────────────────────
export interface JourAvancement {
  id?: string;
  jour: string; // YYYY-MM-DD
  poteaux: number;
  xBox: number;
  hubBox: number;
  subBox: number;
  endBox: number;
  cableMpoM: number;
  cableDistributionM: number;
  scan: number;
  note: string;
}

export const COLONNES_JOURNAL: { cle: keyof Omit<JourAvancement, 'id' | 'jour' | 'note'>; label: string; excel: string }[] = [
  { cle: 'poteaux', label: 'Poteaux', excel: ' Poteau' },
  { cle: 'xBox', label: 'X-Box', excel: 'X-BOX' },
  { cle: 'hubBox', label: 'Hub Box', excel: 'HUB-BOX' },
  { cle: 'subBox', label: 'Sub Box', excel: 'SUB-BOX' },
  { cle: 'endBox', label: 'End Box', excel: 'END-BOX' },
  { cle: 'cableMpoM', label: 'Câble MPO (m)', excel: 'Câble transport MPO(m)' },
  { cle: 'cableDistributionM', label: 'Câble distribution (m)', excel: 'Câble distibition(m)' },
  { cle: 'scan', label: 'Scan', excel: 'Scan' },
];

export const jourVide = (jour: string): JourAvancement => ({
  jour,
  poteaux: 0,
  xBox: 0,
  hubBox: 0,
  subBox: 0,
  endBox: 0,
  cableMpoM: 0,
  cableDistributionM: 0,
  scan: 0,
  note: '',
});

export function totauxJournal(jours: JourAvancement[]): Omit<JourAvancement, 'id' | 'jour' | 'note'> {
  const t = { poteaux: 0, xBox: 0, hubBox: 0, subBox: 0, endBox: 0, cableMpoM: 0, cableDistributionM: 0, scan: 0 };
  for (const j of jours) for (const c of COLONNES_JOURNAL) t[c.cle] += Number(j[c.cle]) || 0;
  return t;
}

/**
 * Journal complété avec les câbles posés qui n'y sont pas : cochés « posé » sans être ajoutés au
 * journal, ou saisis dans la fiche du chantier (totaux). Seuls les mètres qui manquent au total
 * sont ajoutés (jamais comptés deux fois) : à la date de pose des câbles, sinon au dernier jour connu.
 */
export function completerJournal(
  jours: JourAvancement[],
  cables: CableSegment[],
  totaux: { mpoM: number; distributionM: number },
  aujourdhui = new Date().toISOString().slice(0, 10),
): { jours: JourAvancement[]; mpoAjouteM: number; distributionAjouteM: number } {
  const parJour = new Map(jours.map((j) => [j.jour, { ...j }]));
  const dates = [...parJour.keys(), ...cables.flatMap((c) => (c.pose && c.poseLe ? [c.poseLe.slice(0, 10)] : []))].sort();
  const dernier = dates[dates.length - 1] ?? aujourdhui;
  const completer = (nature: NatureCable, cle: 'cableMpoM' | 'cableDistributionM', totalChantier: number) => {
    const ajouter = (jour: string, m: number) => {
      const j = parJour.get(jour) ?? jourVide(jour);
      j[cle] += m;
      parJour.set(jour, j);
    };
    const poses = new Map<string, number>();
    let totalPoses = 0;
    for (const c of cables) {
      if (c.nature !== nature || !c.pose) continue;
      const jour = c.poseLe?.slice(0, 10) ?? dernier;
      poses.set(jour, (poses.get(jour) ?? 0) + (c.cableM ?? 0));
      totalPoses += c.cableM ?? 0;
    }
    const totalJournal = jours.reduce((s, j) => s + (Number(j[cle]) || 0), 0);
    const ajoute = Math.max(0, Math.max(totalPoses, totalChantier || 0) - totalJournal);
    let manqueCables = Math.max(0, totalPoses - totalJournal);
    let reste = ajoute;
    for (const [jour, m] of [...poses].sort(([a], [b]) => a.localeCompare(b))) {
      const x = Math.min(manqueCables, Math.max(0, m - (parJour.get(jour)?.[cle] ?? 0)));
      if (x <= 0) continue;
      ajouter(jour, x);
      manqueCables -= x;
      reste -= x;
    }
    if (reste > 0) ajouter(dernier, reste);
    return ajoute;
  };
  const mpoAjouteM = completer('mpo', 'cableMpoM', totaux.mpoM);
  const distributionAjouteM = completer('distribution', 'cableDistributionM', totaux.distributionM);
  return { jours: [...parJour.values()].sort((a, b) => a.jour.localeCompare(b.jour)), mpoAjouteM, distributionAjouteM };
}

// ─── Nombre de câbles par longueur ───────────────────────────────────────────
export interface LigneLongueur {
  longueurM: number | null; // null : longueur de câble non lue
  nombre: number;
  totalM: number;
  poses: number;
}

/** Câbles d'une nature regroupés par longueur de câble : « distribution 120 m : 21 câbles » */
export function compterParLongueur(segments: CableSegment[], nature: NatureCable): LigneLongueur[] {
  const m = new Map<number | null, LigneLongueur>();
  for (const s of segments) {
    if (s.nature !== nature) continue;
    const l = s.cableM ?? null;
    const x = m.get(l) ?? { longueurM: l, nombre: 0, totalM: 0, poses: 0 };
    x.nombre++;
    x.totalM += l ?? 0;
    if (s.pose) x.poses++;
    m.set(l, x);
  }
  return [...m.values()].sort((a, b) => (a.longueurM ?? Infinity) - (b.longueurM ?? Infinity));
}
