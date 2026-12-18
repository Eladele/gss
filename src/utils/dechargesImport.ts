// Import du fichier Excel des interventions FTTH (décharges soumises par les techniciens) :
// chaque ligne donne un FGP et un technicien. On retrouve la fiche faite de ce FGP dans GSS,
// on vérifie que le technicien est bien dans l'équipe de la fiche, et la fiche passe « Déchargé »
// sans clic à la main. Logique pure (pas de base) : testable et utilisée par la fenêtre d'import.
import type { Equipe, ProgrammeOT } from '@/types';

// ─── Lignes du fichier ───────────────────────────────────────────────────────
export interface LigneIntervention {
  ligne: number; // n° de ligne dans le fichier (2 = première ligne de données)
  numero: string; // colonne « # »
  date: string; // YYYY-MM-DD
  heure: string; // HH:MM
  client: string;
  fgpBrut: string;
  fgps: string[]; // FGP lus (une cellule peut en contenir plusieurs : « 330704 et 330712 »)
  nature: 'installation' | 'derangement' | null;
  typeBrut: string;
  statut: string; // VALIDEE, SOUMISE, BROUILLON, REJETEE
  technicienBrut: string;
  technicien: string; // nom nettoyé (sans « GSS »)
}

/** Statuts de l'intervention qui valent décharge */
export const STATUTS_DECHARGE = ['VALIDEE', 'SOUMISE'];

const sansAccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
export const normTexte = (s: string) => sansAccent(String(s ?? '')).toLowerCase().replace(/\s+/g, ' ').trim();

/** FGP lus dans une cellule : groupes de 5 à 8 chiffres (« FGP 093324 », « 330704 et 330712 ») */
export function lireFgps(v: unknown): string[] {
  const t = String(v ?? '');
  const out: string[] = [];
  for (const m of t.matchAll(/\d[\d\s.,#]*\d|\d/g)) {
    const chiffres = m[0].replace(/\D/g, '');
    if (chiffres.length >= 5 && chiffres.length <= 8) out.push(chiffres);
    else if (chiffres.length > 8 && chiffres.length % 6 === 0) for (let i = 0; i < chiffres.length; i += 6) out.push(chiffres.slice(i, i + 6));
  }
  return [...new Set(out)];
}

/** Clé de comparaison d'un FGP : chiffres sans les zéros de tête (« 052531 » = « 52531 ») */
export const cleFgp = (f: string) => String(f ?? '').replace(/\D/g, '').replace(/^0+/, '');

/** Nom du technicien sans « GSS » (« GSS GSS Djiby DIEYE » → « Djiby DIEYE », « GSSzayed » → « zayed ») */
export function nettoyerTechnicien(v: unknown): string {
  return String(v ?? '')
    .replace(/gss/gi, ' ')
    .replace(/[^\p{L}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lireNature(v: unknown): LigneIntervention['nature'] {
  const t = normTexte(String(v ?? ''));
  if (!t) return null;
  if (t.includes('derangement')) return 'derangement';
  return 'installation'; // installation, intégration du service voix…
}

/** Date de l'intervention : « 08/12/2026 17:29 » ou une date Excel */
function lireDate(v: unknown): { date: string; heure: string } | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const iso = v.toISOString();
    return { date: iso.slice(0, 10), heure: iso.slice(11, 16) };
  }
  const m = String(v ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D+(\d{1,2}):(\d{2}))?/);
  if (!m) {
    const iso = String(v ?? '').match(/(\d{4})-(\d{2})-(\d{2})(?:\D+(\d{2}):(\d{2}))?/);
    return iso ? { date: `${iso[1]}-${iso[2]}-${iso[3]}`, heure: iso[4] ? `${iso[4]}:${iso[5]}` : '' } : null;
  }
  const p = (n: string) => n.padStart(2, '0');
  return { date: `${m[3]}-${p(m[2])}-${p(m[1])}`, heure: m[4] ? `${p(m[4])}:${m[5]}` : '' };
}

/** Texte d'une cellule exceljs (texte riche, formule, lien…) */
export function texteCellule(v: unknown): unknown {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as { richText?: { text: string }[]; result?: unknown; text?: unknown };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join('');
    if ('result' in o) return o.result;
    if ('text' in o) return o.text;
  }
  return v;
}

/** Lignes du fichier à partir des valeurs brutes (1re ligne = en-têtes). Colonnes trouvées par leur titre. */
export function lireInterventions(lignes: unknown[][]): { lignes: LigneIntervention[]; erreur?: string } {
  const iEntete = lignes.findIndex((l) => l.some((c) => normTexte(String(texteCellule(c) ?? '')) === 'fgp'));
  if (iEntete < 0) return { lignes: [], erreur: 'Colonne « FGP » introuvable : est-ce bien le fichier des interventions FTTH ?' };
  const titres = lignes[iEntete].map((c) => normTexte(String(texteCellule(c) ?? '')));
  const col = (...noms: string[]) => titres.findIndex((t) => noms.includes(t));
  const c = {
    numero: col('#', 'n°', 'numero', 'id'),
    date: col('date'),
    client: col('client'),
    fgp: col('fgp'),
    type: col('type'),
    statut: col('statut', 'status'),
    technicien: col('technicien', 'technicien(s)'),
  };
  if (c.technicien < 0) return { lignes: [], erreur: 'Colonne « Technicien » introuvable.' };
  const out: LigneIntervention[] = [];
  lignes.slice(iEntete + 1).forEach((l, i) => {
    const v = (k: number) => (k >= 0 ? texteCellule(l[k]) : '');
    if (l.every((x) => texteCellule(x) == null || String(texteCellule(x)).trim() === '')) return;
    const d = lireDate(v(c.date));
    const tech = String(v(c.technicien) ?? '').trim();
    out.push({
      ligne: iEntete + i + 2,
      numero: String(v(c.numero) ?? ''),
      date: d?.date ?? '',
      heure: d?.heure ?? '',
      client: String(v(c.client) ?? '').trim(),
      fgpBrut: String(v(c.fgp) ?? '').trim(),
      fgps: lireFgps(v(c.fgp)),
      nature: lireNature(v(c.type)),
      typeBrut: String(v(c.type) ?? '').trim(),
      statut: normTexte(String(v(c.statut) ?? '')).toUpperCase(),
      technicienBrut: tech,
      technicien: nettoyerTechnicien(tech),
    });
  });
  return { lignes: out };
}

// ─── Technicien → équipe ─────────────────────────────────────────────────────
/** Noms courts usuels (« Med Ahmed » = « Mohamed Ahmed ») */
const ABREVIATIONS: Record<string, string> = { med: 'mohamed', mohamed: 'mohamed', mohammed: 'mohamed', md: 'mohamed', mhd: 'mohamed', sid: 'sidi' };
const MOTS_VIDES = new Set(['et', 'and', 'de', 'el', 'ould', 'o', 'ben', 'technicien', 'equipe']);

const mots = (s: string) =>
  normTexte(s)
    .replace(/[^a-z\s]/g, ' ')
    .split(' ')
    .filter((m) => m.length >= 2 && !MOTS_VIDES.has(m))
    .map((m) => ABREVIATIONS[m] ?? m);

/** Distance d'édition (fautes de frappe : zayed / zayied / zaiyed) */
function distance(a: string, b: string): number {
  if (a === b) return 0;
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prec = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prec + (a[i - 1] === b[j - 1] ? 0 : 1));
      prec = t;
    }
  }
  return d[b.length];
}
/** Même mot à une faute près (deux pour un mot long) : « zayed » = « zayied », mais « ahmedou » ≠ « hamedou » */
const motProche = (a: string, b: string) => {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  return n >= 4 && distance(a, b) <= (n >= 8 ? 2 : 1);
};

/** Personnes d'une cellule « Hamedou et saïdou », « Djiby DIEYE et Med Ahmed » */
export const personnes = (technicien: string) =>
  technicien
    .split(/\s+(?:et|&|\+|,|\/)\s+|\s*[,/&+]\s*/i)
    .map((p) => p.trim())
    .filter((p) => mots(p).length > 0);

export interface MembreEquipe {
  nom: string;
  equipe: string;
  chef: boolean;
}

/** Membres connus de chaque équipe : chef et éléments (employés rattachés à l'équipe) */
export function membresEquipes(equipes: Pick<Equipe, 'name' | 'leader' | 'elements'>[]): MembreEquipe[] {
  const out: MembreEquipe[] = [];
  for (const e of equipes) {
    if (e.leader) out.push({ nom: e.leader, equipe: e.name, chef: true });
    for (const n of e.elements ?? []) if (n && normTexte(n) !== normTexte(e.leader ?? '')) out.push({ nom: n, equipe: e.name, chef: false });
  }
  return out;
}

/** Équipes possibles d'une personne : tous ses mots se retrouvent dans le nom d'un membre */
function equipesPersonne(personne: string, membres: MembreEquipe[]): string[] {
  const m = mots(personne);
  if (!m.length) return [];
  const trouves = membres.filter((x) => {
    const n = mots(x.nom);
    return m.every((a) => n.some((b) => motProche(a, b)));
  });
  return [...new Set(trouves.map((x) => x.equipe))];
}

/** Correspondances enregistrées : nom nettoyé (normalisé) → équipe */
export type AliasTechniciens = Record<string, string>;
export const cleAlias = (technicien: string) => normTexte(technicien);

export interface Resolution {
  /** équipes du technicien (vide : inconnu ou non indiqué) */
  equipes: string[];
  etat: 'alias' | 'reconnu' | 'ambigu' | 'inconnu' | 'non_indique';
}

export function resoudreTechnicien(technicien: string, membres: MembreEquipe[], alias: AliasTechniciens): Resolution {
  if (!mots(technicien).length) return { equipes: [], etat: 'non_indique' };
  const a = alias[cleAlias(technicien)];
  if (a) return { equipes: [a], etat: 'alias' };
  const parPersonne = personnes(technicien).map((p) => alias[cleAlias(p)] ? [alias[cleAlias(p)]] : equipesPersonne(p, membres));
  if (parPersonne.some((l) => l.length === 0)) {
    const connues = [...new Set(parPersonne.flat())];
    return connues.length ? { equipes: connues, etat: 'reconnu' } : { equipes: [], etat: 'inconnu' };
  }
  if (parPersonne.some((l) => l.length > 1)) return { equipes: [...new Set(parPersonne.flat())], etat: 'ambigu' };
  return { equipes: [...new Set(parPersonne.flat())], etat: 'reconnu' };
}

// ─── Rapprochement avec les fiches de GSS ────────────────────────────────────
export type EtatRapprochement =
  | 'a_decharger' // fiche faite sans décharge : passe « Déchargé »
  | 'deja' // déjà déchargée
  | 'equipe_differente' // fiche faite, mais le technicien n'est pas de cette équipe
  | 'pas_faite' // fiche trouvée, mais pas encore « faite » dans GSS
  | 'type_different' // fiche du FGP trouvée, mais d'un autre type (DRG dans GSS, installation dans le fichier)
  | 'introuvable' // aucune fiche de ce FGP à cette date
  | 'sans_fgp' // FGP illisible
  | 'ignoree'; // brouillon ou rejetée

export interface Rapprochement {
  ligne: LigneIntervention;
  fgp: string;
  ot: ProgrammeOT | null;
  etat: EtatRapprochement;
  resolution: Resolution;
  /** au moins un problème à regarder (voir `problemes`) */
  aVerifier: boolean;
  /** problèmes en clair : technicien non indiqué, autre équipe, type différent… */
  problemes: string[];
}

const jourMs = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const JOUR = 86400000;
/** Une décharge peut arriver un peu avant la clôture du chef ou plusieurs jours après */
export const FENETRE = { avant: 3, apres: 10 };

function dateFiche(o: ProgrammeOT): { debut: number; fin: number } {
  const debut = jourMs(o.assigneLe ?? o.dateProgramme ?? o.dateRecu ?? o.createdAt);
  const fin = o.traiteLe ? jourMs(o.traiteLe) : Date.now();
  return { debut: Math.min(debut, fin), fin };
}

/** Fiche de ce FGP la plus proche de la date de l'intervention, dans la fenêtre
 *  (du même type ; avec `toutType`, de n'importe quel type) */
function ficheDuFgp(fiches: ProgrammeOT[], l: LigneIntervention, toutType = false): ProgrammeOT | null {
  const t = l.date ? jourMs(l.date) : NaN;
  let meilleure: { o: ProgrammeOT; ecart: number } | null = null;
  for (const o of fiches) {
    if (!toutType && l.nature && o.nature !== l.nature) continue;
    const { debut, fin } = dateFiche(o);
    if (Number.isNaN(t)) continue;
    if (t < debut - FENETRE.avant * JOUR || t > fin + FENETRE.apres * JOUR) continue;
    const ecart = Math.abs(t - fin);
    if (!meilleure || ecart < meilleure.ecart || (ecart === meilleure.ecart && o.statut === 'fait')) meilleure = { o, ecart };
  }
  return meilleure?.o ?? null;
}

// ─── Nom du client ───────────────────────────────────────────────────────────
/**
 * Même client (« Hawa BA » = « hawa ba / 32680759 », « Med Ahmed Salem » = « Mohamed Ahmed Salem ») :
 * tous les mots du nom le plus court se retrouvent dans l'autre (à une faute près), au moins 2 mots
 * (un seul mot : noms identiques et assez longs, ex. « CS FISH-SUARL »).
 */
export function memeClient(a?: string | null, b?: string | null): boolean {
  const wa = mots(a ?? '');
  const wb = mots(b ?? '');
  if (!wa.length || !wb.length) return false;
  const [court, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (court.length < 2 && !(wa.length === wb.length && court[0].length >= 5)) return false;
  return court.every((m) => long.some((x) => motProche(m, x)));
}
/** Mots d'un nom de client qui servent à présélectionner les fiches (3 lettres et plus) */
export const motsClient = (nom: string) => mots(nom).filter((m) => m.length >= 3);

/** Fiche de ce client (n'importe quel FGP, n'importe quel type) la plus proche de la date de
 *  l'intervention ; null si aucune, ou si deux fiches différentes sont aussi proches (doute) */
function ficheDuClient(candidates: ProgrammeOT[], l: LigneIntervention): ProgrammeOT | null {
  if (!l.client) return null;
  const memes = candidates.filter((o) => memeClient(l.client, o.clientNom));
  if (!memes.length) return null;
  const t = l.date ? jourMs(l.date) : NaN;
  if (Number.isNaN(t)) return null;
  const dansFenetre = memes
    .map((o) => ({ o, ...dateFiche(o) }))
    .filter((x) => t >= x.debut - FENETRE.avant * JOUR && t <= x.fin + FENETRE.apres * JOUR)
    .map((x) => ({ o: x.o, ecart: Math.abs(t - x.fin) }))
    .sort((a, b) => a.ecart - b.ecart || (a.o.statut === 'fait' ? -1 : 0) - (b.o.statut === 'fait' ? -1 : 0));
  if (!dansFenetre.length) return null;
  // deux lignes différentes du même nom à la même distance : on ne choisit pas au hasard
  const [p, s] = dansFenetre;
  if (s && s.ecart === p.ecart && cleFgp(s.o.fgp) !== cleFgp(p.o.fgp)) return null;
  return p.o;
}

const natureLib = (n: LigneIntervention['nature']) => (n === 'derangement' ? 'dérangement' : 'installation');
/** Type de la fiche dans GSS : « DRG (dérangement) », « CPL (installation) » */
const typeGss = (o: ProgrammeOT) => {
  const t = (o.typeOt || (o.nature === 'derangement' ? 'DRG' : '')).trim().toUpperCase();
  return `« ${t ? `${t} (${natureLib(o.nature)})` : natureLib(o.nature)} »${o.numeroOt ? ` (OT ${o.numeroOt})` : ''}`;
};
const jjCourt = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '?');
/** Qui a fait la fiche dans GSS : « fait par Harouna, équipe SEBKHA » */
const faitePar = (o: ProgrammeOT) =>
  [o.traiteParNom ? `${o.statut === 'fait' ? 'faite' : 'clôturée'} par ${o.traiteParNom}` : '', o.equipe ? `équipe ${o.equipe}` : 'sans équipe'].filter(Boolean).join(', ');

/** Problèmes sur le technicien : non indiqué (« GSS GSS »), inconnu, dans plusieurs équipes, ou d'une autre équipe */
function problemesTechnicien(l: LigneIntervention, r: Resolution, o: ProgrammeOT): string[] {
  if (r.etat === 'non_indique')
    return [`Technicien non indiqué dans le fichier (« ${l.technicienBrut || 'vide'} ») — dans GSS : ${faitePar(o)}`];
  if (r.etat === 'inconnu') return [`Technicien « ${l.technicien} » inconnu (à relier à une équipe) — dans GSS : ${faitePar(o)}`];
  const eq = o.equipe.toLowerCase();
  if (r.equipes.length && !r.equipes.some((e) => e.toLowerCase() === eq))
    return [
      `Technicien « ${l.technicien} » de l’équipe ${r.equipes.join(' / ')}, mais la fiche est de ${o.equipe ? `l’équipe ${o.equipe}` : 'aucune équipe'}${o.traiteParNom ? ` (faite par ${o.traiteParNom})` : ''}`,
    ];
  if (r.etat === 'ambigu') return [`« ${l.technicien} » existe dans plusieurs équipes (${r.equipes.join(', ')}) — dans GSS : ${faitePar(o)}`];
  return [];
}

export interface Analyse {
  rapprochements: Rapprochement[];
  /** fiches qui passeront « Déchargé » (une seule fois chacune) */
  aDecharger: Rapprochement[];
  /** techniciens à relier à une équipe (inconnus ou ambigus), avec leur nombre de lignes */
  techniciensARelier: { technicien: string; lignes: number; equipesPossibles: string[] }[];
  periode: { du: string; au: string } | null;
  compte: Record<EtatRapprochement, number>;
}

/**
 * Rapproche chaque intervention (FGP + technicien) d'une fiche de GSS.
 * `fichesParFgp` : fiches OT de ces FGP (tous statuts), indexées par cleFgp.
 */
export function analyser(
  lignes: LigneIntervention[],
  fichesParFgp: Map<string, ProgrammeOT[]>,
  membres: MembreEquipe[],
  alias: AliasTechniciens,
  opts: {
    inclureEquipeDifferente?: boolean;
    /** fiches de la période, pour retrouver une fiche par le nom du client (type différent, FGP introuvable ou illisible) */
    fichesClients?: ProgrammeOT[];
  } = {},
): Analyse {
  const clients = opts.fichesClients ?? [];
  /** État d'une fiche trouvée : à décharger, déjà déchargée, pas faite, autre équipe */
  const etatFiche = (ot: ProgrammeOT, resolution: Resolution, problemes: string[]): EtatRapprochement => {
    if (ot.statut !== 'fait') {
      problemes.push(`Fiche ${ot.statut === 'non_fait' ? '« non faite »' : 'encore « à faire »'} dans GSS${ot.equipe ? ` (équipe ${ot.equipe})` : ''} alors que la décharge existe`);
      return 'pas_faite';
    }
    if (ot.decharge) return 'deja';
    const connues = resolution.equipes.map((e) => e.toLowerCase());
    const bonneEquipe = !connues.length || connues.includes(ot.equipe.toLowerCase());
    return bonneEquipe || opts.inclureEquipeDifferente ? 'a_decharger' : 'equipe_differente';
  };
  const parNom = (o: ProgrammeOT, l: LigneIntervention) => `Retrouvée par le nom du client « ${o.clientNom || l.client} » (FGP ${o.fgp} ${typeGss(o)} dans GSS)`;
  const rapprochements: Rapprochement[] = [];
  const techs = new Map<string, { technicien: string; lignes: number; equipesPossibles: Set<string> }>();
  for (const l of lignes) {
    const resolution = resoudreTechnicien(l.technicien, membres, alias);
    if (STATUTS_DECHARGE.includes(l.statut) && (resolution.etat === 'inconnu' || resolution.etat === 'ambigu')) {
      const k = cleAlias(l.technicien);
      const t = techs.get(k) ?? { technicien: l.technicien, lignes: 0, equipesPossibles: new Set<string>() };
      t.lignes++;
      resolution.equipes.forEach((e) => t.equipesPossibles.add(e));
      techs.set(k, t);
    }
    const base = { ligne: l, resolution, aVerifier: false, problemes: [] as string[] };
    if (l.statut && !STATUTS_DECHARGE.includes(l.statut)) {
      rapprochements.push({ ...base, fgp: l.fgps[0] ?? '', ot: null, etat: 'ignoree' });
      continue;
    }
    if (!l.fgps.length) {
      // FGP illisible : la fiche est cherchée par le nom du client
      const o = ficheDuClient(clients, l);
      if (!o) {
        rapprochements.push({ ...base, fgp: '', ot: null, etat: 'sans_fgp', problemes: [`FGP illisible : « ${l.fgpBrut || 'vide'} »`], aVerifier: true });
        continue;
      }
      const problemes = [`FGP illisible (« ${l.fgpBrut || 'vide'} ») — ${parNom(o, l)}`];
      const etat = etatFiche(o, resolution, problemes);
      problemes.push(...problemesTechnicien(l, resolution, o));
      rapprochements.push({ ...base, fgp: o.fgp, ot: o, etat, problemes, aVerifier: true });
      continue;
    }
    for (const fgp of l.fgps) {
      const fiches = fichesParFgp.get(cleFgp(fgp)) ?? [];
      let ot = ficheDuFgp(fiches, l);
      let etat: EtatRapprochement | null = null;
      const problemes: string[] = [];
      if (!ot) {
        // pas de fiche du même type : une fiche d'un autre type à cette date ? (DRG dans GSS, installation dans le fichier)
        const autreType = l.nature ? ficheDuFgp(fiches, l, true) : null;
        const typeDiff = autreType ? `Type différent : « ${l.typeBrut || natureLib(l.nature)} » dans le fichier, ${typeGss(autreType)} dans GSS` : '';
        if (autreType && memeClient(l.client, autreType.clientNom)) {
          // même FGP, même client : c'est bien la fiche, le type seul diffère → déchargée
          ot = autreType;
          problemes.push(`${typeDiff} — même client « ${autreType.clientNom} »`);
        } else {
          // FGP introuvable (ou autre client) : la fiche est cherchée par le nom du client
          const o = ficheDuClient(clients, l);
          if (o) {
            ot = o;
            problemes.push(`${autreType ? typeDiff : fiches.length ? 'Pas de fiche de ce FGP à cette date' : 'FGP introuvable dans GSS'} — ${parNom(o, l)}`);
          } else if (autreType) {
            ot = autreType;
            etat = 'type_different';
            problemes.push(`${typeDiff}${l.client ? ` (client « ${l.client} » dans le fichier, « ${autreType.clientNom || '?'} » dans GSS)` : ''}`);
          } else {
            etat = 'introuvable';
            problemes.push(
              fiches.length
                ? `FGP connu dans GSS, mais pas de fiche à cette date (fiches du ${fiches.map((o) => jjCourt(o.dateProgramme)).join(', ')})`
                : `Aucune fiche de ce FGP dans GSS${l.client ? `, ni du client « ${l.client} »` : ''}`,
            );
          }
        }
      }
      if (ot && !etat) etat = etatFiche(ot, resolution, problemes);
      if (ot && etat !== 'introuvable') problemes.push(...problemesTechnicien(l, resolution, ot));
      rapprochements.push({ ...base, fgp, ot, etat: etat ?? 'introuvable', problemes, aVerifier: problemes.length > 0 });
    }
  }
  // une fiche n'est déchargée qu'une fois (plusieurs interventions possibles pour le même FGP)
  const vues = new Set<string>();
  const aDecharger = rapprochements.filter((r) => r.etat === 'a_decharger' && r.ot && !vues.has(r.ot.id) && vues.add(r.ot.id));
  const compte = { a_decharger: 0, deja: 0, equipe_differente: 0, pas_faite: 0, type_different: 0, introuvable: 0, sans_fgp: 0, ignoree: 0 } as Record<EtatRapprochement, number>;
  rapprochements.forEach((r) => compte[r.etat]++);
  compte.a_decharger = aDecharger.length;
  const dates = lignes.map((l) => l.date).filter(Boolean).sort();
  return {
    rapprochements,
    aDecharger,
    techniciensARelier: [...techs.values()]
      .map((t) => ({ technicien: t.technicien, lignes: t.lignes, equipesPossibles: [...t.equipesPossibles].sort() }))
      .sort((a, b) => b.lignes - a.lignes),
    periode: dates.length ? { du: dates[0], au: dates[dates.length - 1] } : null,
    compte,
  };
}

/** Lignes à n'analyser que sur une période (date de l'intervention, bornes comprises) */
export const dansPeriode = (l: LigneIntervention, du: string, au: string) => !!l.date && l.date >= du && l.date <= au;
