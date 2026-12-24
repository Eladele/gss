// Libellés et couleurs communs aux pages Programme et Distribution
export const NATURE_LABEL = { derangement: 'Dérangement', installation: 'Installation' } as const;
export const NATURE_CLASS = {
  derangement: 'bg-orange-50 text-orange-800 border-orange-200',
  installation: 'bg-sky-50 text-sky-800 border-sky-200',
} as const;
export const STATUT_OT = {
  a_faire: { label: 'À faire', cls: 'bg-slate-100 text-slate-600 border-slate-200', border: 'border-l-slate-300' },
  fait: { label: 'Fait', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', border: 'border-l-emerald-500' },
  non_fait: { label: 'Non fait', cls: 'bg-red-50 text-red-700 border-red-200', border: 'border-l-red-500' },
} as const;

/** 49617103 → « 49 61 71 03 » (plus lisible au téléphone) */
export const fmtTel = (t: string) => t.replace(/(\d{2})(?=\d)/g, '$1 ');

/** Numéro saisi → 8 chiffres (sans 222 / +222 / espaces) */
export const normaliserTel = (t: string) => {
  const d = t.replace(/\D/g, '');
  return /^(?:00)?222\d{8}$/.test(d) ? d.slice(-8) : d;
};
/** Numéro mauritanien valide : 8 chiffres commençant par 2, 3 ou 4 */
export const telValide = (t: string) => /^[234]\d{7}$/.test(normaliserTel(t));

// ─── Types d'OT (mêmes codes que les situations) ─────────────────────────────
export const TYPE_OT_LABEL: Record<string, string> = {
  CPL: 'Création première ligne',
  CLS: 'Ajout nouvelle ligne',
  TRL: 'Transfert local',
  RLR: 'Recréation ligne résiliée',
  CST: 'Changement de constitution',
  ANS: 'Ajout numéro supplémentaire',
  DRG: 'Dérangement',
};

// ─── Motifs de clôture du programme ──────────────────────────────────────────
// `poteaux` : nombre de poteaux comptés dans les statistiques quand ce motif est choisi
export interface MotifDef {
  label: string;
  poteaux?: number;
  /** panne du réseau (câble, boîtier) : la fiche faite ne rapporte que la moitié du point */
  reseau?: boolean;
  /** « non fait » proposé seulement pour une installation */
  installation?: boolean;
  /**
   * fiche faite sans vraie intervention (confirmé par client, modem défectueux, problème
   * d'électricité, erreur de signalisation) : pas le point entier, mais le barème
   * « sans intervention » (0,5) + bonus décharge (0,25) + bonus scanné (0,25)
   */
  leger?: boolean;
  /** fiche faite qui ne rapporte aucun point (installé par quelqu'un, confirmé par client, erreur de signalisation) */
  sansPoint?: boolean;
}

export const MOTIFS_NON_FAIT: MotifDef[] = [
  { label: 'son telephone sonne,ne répond pas' },
  { label: 'Contact fermé / injoignable' },
  { label: 'Fausse contact' },
  { label: 'Local fermé' },
  { label: 'Câble distribution coupé' },
  { label: 'Câble transport coupé' },
  { label: 'RV demain' },
  { label: 'Local fermé RV demain' },
  // poteau à remplacer : compté comme « Besoin poteau » (nécessaire, puis posé quand c'est fait)
  { label: 'Poteau cassé', poteaux: 1 },
  { label: 'Problème signal' },
  { label: 'Coupure courant' },
  // seulement pour les installations
  { label: 'Hors zone', installation: true },
  { label: 'Besoin poteau', poteaux: 1, installation: true },
  { label: 'Besoin 2 poteaux', poteaux: 2, installation: true },
  { label: 'Le modem n’est pas en place', installation: true },
    { label: 'ligne tiré, Le modem n’est pas en place', installation: true },

  { label: 'Ligne tirée, pas d’électricité', installation: true },
  { label: 'Ligne tirée, ne synchronise pas', installation: true },
  { label: 'Le modem n’est pas la copie conforme', installation: true },
];

/** Motifs « non fait » d'une fiche : les motifs « installation » n'apparaissent que pour une installation */
export const motifsNonFaitPour = (nature: string) => MOTIFS_NON_FAIT.filter((m) => !m.installation || nature === 'installation');

export const MOTIFS_FAIT: MotifDef[] = [
  { label: 'Câble distribution coupé', reseau: true },
  { label: 'Câble transport coupé', reseau: true },
  { label: 'Câble MPO coupé', reseau: true },
  { label: 'HUB-BOX défectueux', reseau: true },
  { label: 'SUB-BOX défectueux', reseau: true },
  { label: 'port isolé' },
  { label: 'port desactive testé avec CI ou superviseur' },
  { label: 'FMC' },
  { label: 'Câble drop coupé' },
  { label: 'jarrtiere' },
  { label: 'changement mot de pass' },
  { label: 'deplacement ont' },
  { label: 'configueration ont' },
  { label: 'Zone en panne' },
  { label: 'Modem défectueux', leger: true },
  { label: 'Erreur de signalisation', sansPoint: true },
  { label: 'Probleme electricité', leger: true },
  { label: 'Installé par quelqu’un', sansPoint: true },
  { label: 'Confirmé par client', sansPoint: true },
];

/** Comparaison sans accents, majuscules, apostrophes ni espaces en trop */
const normal = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2019']/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const MOTIFS_LEGERS = new Set<string>();
const MOTIFS_SANS_POINT = new Set<string>();
/** Recalcule les motifs « sans intervention » et « sans point » après un changement de liste */
function indexerMotifs() {
  MOTIFS_LEGERS.clear();
  MOTIFS_SANS_POINT.clear();
  [...MOTIFS_FAIT.filter((m) => m.leger).map((m) => m.label), 'Problème électricité'].forEach((l) => MOTIFS_LEGERS.add(normal(l)));
  [...MOTIFS_FAIT.filter((m) => m.sansPoint).map((m) => m.label), 'Confirmé par le client', "Installé par quelqu'un"].forEach((l) => MOTIFS_SANS_POINT.add(normal(l)));
}
indexerMotifs();

/** Listes livrées avec l'application (bouton « Valeurs par défaut » de la page Paramètres) */
export const MOTIFS_NON_FAIT_DEFAUT: MotifDef[] = MOTIFS_NON_FAIT.map((m) => ({ ...m }));
export const MOTIFS_FAIT_DEFAUT: MotifDef[] = MOTIFS_FAIT.map((m) => ({ ...m }));

/**
 * Motifs modifiés par l'administrateur (page Paramètres, enregistrés dans la base) : remplacent
 * le contenu des listes, lues à chaque affichage de la clôture et dans le calcul des points.
 */
export function appliquerMotifs(nonFait: MotifDef[], fait: MotifDef[]) {
  MOTIFS_NON_FAIT.splice(0, MOTIFS_NON_FAIT.length, ...nonFait.map((m) => ({ ...m })));
  MOTIFS_FAIT.splice(0, MOTIFS_FAIT.length, ...fait.map((m) => ({ ...m })));
  indexerMotifs();
}

// ─── CST (changement de constitution) écrit dans le motif ─────────────────────
// « Modem défectueux + CST CA1Z042611/1-4 », ou « CST CA1Z042611/1-4 » seul
const SEP_CST = ' + ';
/** Motif enregistré : le motif choisi, suivi de « CST » et du nouveau DIS si la constitution a changé */
export const motifAvecCst = (motif: string, cst: boolean, nouveauDis?: string) => {
  if (!cst) return motif;
  const c = `CST${nouveauDis?.trim() ? ` ${nouveauDis.trim().toUpperCase()}` : ''}`;
  return motif ? `${motif}${SEP_CST}${c}` : c;
};
/** Motif sans la partie CST (pour le calcul des points) */
export const motifSansCst = (motif: string) => motif.replace(/(?:^|[\s+,;.-])CST\b.*$/i, '').replace(/[\s,;.+-]+$/, '').trim();
/** Nouveau DIS écrit dans un motif CST (« Besoin poteau + CST CA1Z042611/1-4 » → CA1Z042611/1-4) ; null sinon */
export const disDuMotifCst = (motif?: string | null): string | null => {
  // « CP1Z01 2822/2 » : l'espace entre la zone et le numéro est retiré (motifs écrits à la main)
  const t = (motif ?? '').replace(/\s*\/\s*/g, '/').replace(/\s*-\s*/g, '-').replace(/\b([A-Z]{2}\d[A-Z]\d{2})\s+(\d{3,5}\/)/gi, '$1$2');
  const m = /\bCST\s+([A-Z]{2}\d[A-Z]\d{2}\d{3,5}\/[12](?:-\d{1,2})?)/i.exec(t);
  return m ? m[1].toUpperCase() : null;
};

/** Motif « fait » de panne réseau (câble coupé, HUB-BOX / SUB-BOX défectueux) → demi-point */
export const estMotifReseau = (motif?: string | null) =>
  !!motif && MOTIFS_FAIT.some((m) => m.reseau && normal(m.label) === normal(motifSansCst(motif)));
/** Câble réparé (barème : câble distribution 2 pt, câble MPO 5 pt) ; null pour un autre motif */
export const typeCable = (motif?: string | null): 'mpo' | 'distribution' | null => {
  const t = normal(motifSansCst(motif ?? ''));
  return /\bmpo\b/.test(t) ? 'mpo' : /cable distribution/.test(t) ? 'distribution' : null;
};
/** Motif « fait » sans intervention (modem défectueux, problème électricité) : 0,5 + bonus décharge / scan */
export const estMotifLeger = (motif?: string | null) => !!motif && MOTIFS_LEGERS.has(normal(motifSansCst(motif)));
/** Motif « fait » qui ne rapporte aucun point (installé par quelqu'un, confirmé par client, erreur de signalisation) */
export const estMotifSansPoint = (motif?: string | null) => !!motif && MOTIFS_SANS_POINT.has(normal(motifSansCst(motif)));

/** Libellés des pénalités */
export const MOTIF_PENALITE = {
  non_traitee: 'Non traitée à 22 h',
  reaffectee: 'Réaffectée à une autre équipe',
  retardee: 'Retardée',
  faux_ok: 'Faux OK (fiche marquée Fait à tort)',
} as const;

/** Équipe excusée un jour (mêmes codes que la base, table equipes_excusees) ; le motif est facultatif */
export const MOTIFS_EXCUSE = {
  voiture_en_panne: 'Voiture en panne',
  chef_malade: 'Chef d’équipe malade',
  manque_materiel: 'Manque de matériel',
} as const;

/** Motifs du faux OK — liste fixe (mêmes codes que la base, fonction libelle_faux_ok) */
export const MOTIFS_FAUX_OK = [
  { code: 'client_non_raccorde', label: 'Client non raccordé' },
  { code: 'ne_synchronise_pas', label: 'Ne synchronise pas,Aucune décharge' },
  { code: 'autre', label: 'Autre' },
] as const;
export type MotifFauxOk = (typeof MOTIFS_FAUX_OK)[number]['code'];
/** Faux OK : réservé à l'administrateur et au superviseur (la base le vérifie aussi) */
export const peutSignalerFauxOk = (role?: string) => role === 'admin' || role === 'superviseur';
/** « + Contact » sur une fiche : réservé à l'administrateur et au superviseur (pas au chef d'équipe) */
export const peutAjouterContact = (role?: string) => role === 'admin' || role === 'superviseur';
/** Changer la zone / le DIS d'une fiche (renvoi, cas urgent) : administrateur et superviseur */
export const peutModifierZoneDis = (role?: string) => role === 'admin' || role === 'superviseur';
/** Zone écrite au début du DIS : CA1Z042611/1-4 → CA1Z04 (null si le DIS ne commence pas par une zone) */
export const zoneDuDis = (dis?: string | null) => {
  const m = /^([A-Z]{2}\d[A-Z]\d{2})/.exec((dis ?? '').replace(/\s+/g, '').toUpperCase());
  return m ? m[1] : null;
};
/** « Ne synchronise pas », « Autre : modem absent » ; ancien faux OK sans code : sa note */
export const libelleFauxOk = (code: string | null | undefined, note?: string | null) => {
  const label = MOTIFS_FAUX_OK.find((m) => m.code === code)?.label;
  if (!label) return note ?? '';
  if (code === 'autre') return note ? `Autre : ${note}` : 'Autre';
  return note ? `${label} — ${note}` : label;
};

/** Poteaux à compter pour un motif (« Besoin 2 poteaux 350 m » → 2) */
export const poteauxDuMotif = (motif: string, liste: MotifDef[]) => liste.find((m) => m.label === motif)?.poteaux ?? 0;

/** Poteaux demandés par un motif « non fait » enregistré, même suivi d'une CST
 *  (« Besoin 2 poteaux + CST … » → 2, « Poteau cassé » → 1) */
export const poteauxBesoin = (motif?: string | null) => {
  // tout motif qui contient « besoin … poteau » (« Besoin 2 poteaux », « besoin de poteau … »)
  const b = /besoin\s+(?:de\s+|d'un\s+)?(\d+\s*)?poteaux?/i.exec(motif ?? '');
  if (b) return b[1] ? parseInt(b[1], 10) || 1 : 1;
  return /poteau\s+cass/i.test(motif ?? '') ? 1 : 0;
};

/** « FGP 077490 » ou « TPH 45240200 » */
export const ligneLabel = (o: { typeLigne?: string; fgp: string }) => `${o.typeLigne || 'FGP'} ${o.fgp || '—'}`;

/** Application décharge (ouverte dans un nouvel onglet) */
export const DECHARGE_URL = 'https://41.188.123.36/ftth-intervention/nouvelle';

// ─── Application ID du fixe (OT ANS) ─────────────────────────────────────────
// Calculé depuis le DIS de l'OT, ex. TZ1Z032712/2-8 → A/0/1/6/32 :
//   • zone sur 6 caractères (TZ1Z03), puis le PCO (2712/2), puis le port du PCO (8) ;
//   • PCO = hub (1 à 4) + série (1 à 16 ; hub 1 : 1-4, hub 2 : 5-8, hub 3 : 9-12, hub 4 : 13-16)
//     + 2 chiffres (11, 12, 21, 22) + « /1 » ou « /2 » ;
//   • chaque série = 8 PCO dans l'ordre x11/1, x11/2, x12/1, x12/2, x21/1, x21/2, x22/1, x22/2,
//     de 8 ports chacun = 64 ONU ; port de l'OLT (Port ID 0 à 15) = série − 1 ;
//   • Application ID = A/0/1/(série − 1)/(rang du PCO dans la série × 8 + port du PCO) :
//     « A/0/1 » est fixe (quel que soit le hub), le reste suit la règle.
export const APP_ID_PREFIXE = 'A/0/1';
export interface ApplicationId {
  id: string;
  hub: number;
  serie: number;
  portOlt: number;
  onuId: number;
}
export function applicationIdDepuisDis(dis: string | null | undefined): ApplicationId | null {
  const d = (dis ?? '').replace(/\s+/g, '').toUpperCase();
  if (d.length < 10) return null;
  const m = /^([1-4])(\d{1,2})([12])([12])\/([12])-(\d{1,2})$/.exec(d.slice(6));
  if (!m) return null;
  const hub = Number(m[1]);
  const serie = Number(m[2]);
  const port = Number(m[6]);
  if (serie < (hub - 1) * 4 + 1 || serie > hub * 4 || port < 1 || port > 8) return null;
  const rang = ((Number(m[3]) - 1) * 2 + (Number(m[4]) - 1)) * 2 + (Number(m[5]) - 1); // 0 à 7
  const onuId = rang * 8 + port; // 1 à 64
  return { id: `${APP_ID_PREFIXE}/${serie - 1}/${onuId}`, hub, serie, portOlt: serie - 1, onuId };
}

// ─── Un OT n'est pas répété au programme ─────────────────────────────────────
// Un FGP n'a qu'une fiche ouverte (à faire, en cours, urgente) à la fois : un nouvel OT pour un FGP
// qui en a déjà une est refusé. Seule exception : un OT CST (changement de constitution) remplace
// le ou les dérangements ouverts du même FGP (le dérangement est retiré du programme).
export const estOtCst = (o: { typeOt?: string }) => (o.typeOt ?? '').trim().toUpperCase() === 'CST';

/** L'OT est-il un CST qui remplace les fiches ouvertes de son FGP (toutes des dérangements) ? */
export function cstRemplaceDerangement(ot: { typeOt?: string }, ouvertes: { nature: string }[]): boolean {
  return estOtCst(ot) && ouvertes.length > 0 && ouvertes.every((o) => o.nature === 'derangement');
}

/**
 * Même règle dans les OT lus avant la distribution (plusieurs PDF) : par FGP, un CST écarte les
 * dérangements, puis seul le premier OT restant part. Renvoie la clé de chaque OT écarté et la raison.
 */
export function repetitionsDuLot(lot: { key: string; fgp: string; typeOt?: string; nature: string; numeroOt?: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  const parFgp = new Map<string, typeof lot>();
  for (const o of lot) {
    const f = o.fgp.trim();
    if (f) parFgp.set(f, [...(parFgp.get(f) ?? []), o]);
  }
  for (const groupe of parFgp.values()) {
    if (groupe.length < 2) continue;
    const cst = groupe.find(estOtCst);
    let reste = groupe;
    if (cst) {
      reste = groupe.filter((o) => {
        const remplace = o !== cst && o.nature === 'derangement' && !estOtCst(o);
        if (remplace) out.set(o.key, `remplacé par la CST (OT ${cst.numeroOt || '?'})`);
        return !remplace;
      });
    }
    reste.slice(1).forEach((o) => out.set(o.key, `même FGP que l’OT ${reste[0].numeroOt || '?'} : un OT n’est pas répété`));
  }
  return out;
}

// ─── Règle inverse : Port ID + ONU ID du scan → PCO et port ──────────────────
// Même règle que l'Application ID, lue dans l'autre sens (zone du scan = 6 premiers caractères du DIS) :
//   • série = Port ID + 1 (Port ID 0 à 15) ; hub = Port ID ÷ 4 + 1 (0-3 → hub 1, 4-7 → hub 2…) ;
//   • rang du PCO dans la série = (ONU ID − 1) ÷ 8 (0 à 7) → 11/1, 11/2, 12/1, 12/2, 21/1, 21/2, 22/1, 22/2 ;
//   • port du PCO = (ONU ID − 1) mod 8 + 1 (1 à 8).
//   ex. zone CA1Z02, Port ID 0, ONU ID 1 → CA1Z021111/1-1 · Port ID 0, ONU ID 9 → CA1Z021111/2-1
export const PORTS_PAR_PCO = 8;
export const ONU_PAR_SERIE = 64;
const CODES_RANG = ['11/1', '11/2', '12/1', '12/2', '21/1', '21/2', '22/1', '22/2'];

export interface PortPco {
  pco: string; // CA1Z021111/1
  port: number; // 1 à 8
  dis: string; // CA1Z021111/1-1
}
export function pcoDepuisPortOnu(zone: string | null | undefined, portId: number | null | undefined, onuId: number | null | undefined): PortPco | null {
  const z = (zone ?? '').replace(/\s+/g, '').toUpperCase();
  if (z.length !== 6 || portId == null || onuId == null) return null;
  if (!Number.isInteger(portId) || !Number.isInteger(onuId) || portId < 0 || portId > 15 || onuId < 1 || onuId > ONU_PAR_SERIE) return null;
  const hub = Math.floor(portId / 4) + 1;
  const [ab, c] = CODES_RANG[Math.floor((onuId - 1) / PORTS_PAR_PCO)].split('/');
  const pco = `${z}${hub}${portId + 1}${ab}/${c}`;
  const port = ((onuId - 1) % PORTS_PAR_PCO) + 1;
  return { pco, port, dis: `${pco}-${port}` };
}

/** PCO saisi (« ca1z021111/1 », « CA1Z021111/1-3 ») → « CA1Z021111/1 », ou null s'il ne suit pas la règle */
export function normaliserPco(texte: string): string | null {
  const t = texte.replace(/\s+/g, '').toUpperCase().replace(/-\d{1,2}$/, '');
  return applicationIdDepuisDis(`${t}-1`) ? t : null;
}

export type EtatPort = 'occupe' | 'resilie' | 'libre';
export interface PortDuPco<S> {
  port: number;
  dis: string;
  portOlt: number;
  onuId: number;
  applicationId: string;
  etat: EtatPort;
  /** ligne du scan sur ce port (la ligne active si une ligne résiliée et une active se partagent le port) */
  scan?: S;
}
/**
 * Les 8 ports d'un PCO d'après le scan : occupé (ONU actif), libre car résilié, ou libre (aucun ONU).
 * `resilie` dit si une ligne du scan est résiliée (remarque).
 */
export function portsDuPco<S extends { zone: string; portId?: number; onuId?: number }>(pco: string, scans: S[], resilie: (s: S) => boolean): PortDuPco<S>[] {
  const zone = pco.slice(0, 6);
  const ports: PortDuPco<S>[] = [];
  for (let port = 1; port <= PORTS_PAR_PCO; port++) {
    const a = applicationIdDepuisDis(`${pco}-${port}`);
    if (!a) return [];
    const lignes = scans.filter((s) => (s.zone ?? '').trim().toUpperCase() === zone && s.portId === a.portOlt && s.onuId === a.onuId);
    const active = lignes.find((s) => !resilie(s));
    ports.push({
      port,
      dis: `${pco}-${port}`,
      portOlt: a.portOlt,
      onuId: a.onuId,
      applicationId: a.id,
      etat: active ? 'occupe' : lignes.length ? 'resilie' : 'libre',
      scan: active ?? lignes[0],
    });
  }
  return ports;
}

/**
 * OT ANS (ajout numéro supplémentaire) : par le type, ou à défaut par le sous-type de l'OT
 * (une fiche déjà importée d'Excel peut avoir gardé un autre type), ou par ses adresses IPS / IPM.
 */
export function estOtAns(ot: { typeOt?: string; sousType?: string }, avecIp = false): boolean {
  if ((ot.typeOt ?? '').trim().toUpperCase() === 'ANS') return true;
  const s = (ot.sousType ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /numero\s+suppl|ajout\s+num|supplementaire/.test(s) || avecIp;
}

/**
 * HUB-BOX d'une fiche : le chiffre juste après la zone dans le DIS.
 *   CA1Z041211/1 → hub 1 · SP1Z022511/1 → hub 2 · CI1Z013912/1 → hub 3 · SP1Z0241422/2 → hub 4
 * À défaut de DIS lisible : le premier chiffre du PCO (1211/1 → hub 1). null si inconnu.
 */
export function hubDe(ot: { dis?: string | null; pco?: string | null }): number | null {
  const dis = (ot.dis ?? '').replace(/\s+/g, '').toUpperCase();
  const m = /^[A-Z]{2}\d[A-Z]\d{2}([1-4])\d{3,4}\/[12]/.exec(dis) ?? /^(?:PCO-?)?([1-4])\d{3,4}\/[12]/.exec(dis);
  if (m) return Number(m[1]);
  const p = /^([1-4])\d{3,4}\/[12]/.exec((ot.pco ?? '').replace(/\s+/g, ''));
  return p ? Number(p[1]) : null;
}
export const hubLabel = (h: number | null) => (h ? `HUB ${h}` : 'Hub ?');

/** Application ID d'une fiche : depuis son DIS, sinon depuis son PCO et son port */
export function applicationIdFiche(ot: { dis?: string; pco?: string; port?: string | number | null }): ApplicationId | null {
  return applicationIdDepuisDis(ot.dis) ?? (ot.pco && ot.port ? applicationIdDepuisDis(`ZZZZZZ${ot.pco}-${ot.port}`) : null);
}
