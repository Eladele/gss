// technicien : programme de son équipe en lecture seule (compte créé par l'administrateur, page Utilisateurs)
export type Role = 'admin' | 'superviseur' | 'chef' | 'technicien' | 'rh' | 'consultation' | 'directeur';
export type SituationStatus = 'pending' | 'in_progress' | 'ok' | 'non_ok' | 'urgent';
export type SituationType = 'CPL' | 'DRG' | 'TRL' | 'CST' | 'ANS' | 'CLS' | 'CMI' | 'RLR';
// Nature d'une situation : installation (mise en service) ou dérangement (SAV / panne)
export type SituationNature = 'installation' | 'derangement';
// Conformité délai calculée à l'import (comme la colonne "ConformitéDélais" du fichier GSS)
export type ConformiteDelai = 'TLID' | 'HorsDelais';
// Ville de rattachement d'une équipe (utilisée pour les rapports par ville)
export type Ville = 'Nouakchott' | 'Kaédi' | 'Rosso' | 'Nouadhibou';

export interface User {
  id: string;
  name: string;
  role: Role;
  teamId: string | null;
  teamName: string | null;
  avatar: string;
  color: string;
  // Restreint STRICTEMENT cet utilisateur à une seule ville (ex: superviseur
  // régional) — non défini = pas de restriction géographique.
  villeScope?: Ville;
  // Super-administrateur (profiles.est_superadmin, supabase_superadmin.sql) : compte administrateur
  // qui gère en plus la personnalisation de l'application et les entreprises clientes.
  superadmin?: boolean;
}

export interface Equipe {
  id: string;
  name: string;
  leader: string; // chef d'équipe (employé teams.chef_id, à défaut le compte chef de l'équipe)
  chefId?: string | null;
  zones: string[];
  color: string;
  elements?: string[]; // noms des employés de l'équipe (employees.team_id)
  ville?: Ville;
}

/** Compte de connexion rattaché à une équipe ou à un employé (fonction comptes_equipes) */
export interface CompteEquipe {
  id: string;
  name: string;
  role: Role;
  teamId: string | null;
  employeeId: string | null;
}

export interface Situation {
  id: string;
  fgp: string;
  type: SituationType;
  zone: string;
  clientNom?: string; // nom du client de la ligne (vue situations_detail)
  equipe: string;
  motif: string;
  dateDepo: string;
  dateClt: string;
  dateMessage?: string; // date du message initial (fichiers "installation" : DETE MESSAGE)
  serviceDestination?: string; // ex: GSS — colonne "Service Destination" du fichier
  delai: number;
  status: SituationStatus;
  comment: string;
  updatedAt?: string;
  isUrgent?: boolean;
  nature?: SituationNature;
  conformite?: ConformiteDelai;
  importId?: string; // relie la situation à sa ligne d'historique d'import (suppression en cascade)
  poteau?: number; // nombre de poteaux posés pour cette intervention (colonne POTEAU du fichier)
  // Rx, ranging et statut réseau ne sont pas stockés sur la situation : ils viennent
  // uniquement du fichier de scan (scan_results), via le FGP.
  closedBy?: string; // nom de la personne ayant clôturé la situation (profiles)
  motifCloture?: string; // motif choisi par l'équipe à la clôture (Fait / Non fait), ≠ motif de l'OT
  // Fiche du programme (distribuée par OT) : de quoi calculer le délai de l'équipe (échéance 22 h)
  numeroOt?: string;
  assigneLe?: string | null; // remise à l'équipe
  envoyeLe?: string | null; // remise réelle à l'équipe (assigne_le seul, sans repli sur created_at)
  dateProgramme?: string | null;
  dateRecu?: string | null; // « OT reçu le »
  traiteLe?: string | null; // clôture par l'équipe
  echeanceEquipe?: string | null;
  prioritaire?: boolean;
  /** « non faite » passées puis renvoyées (historique_clotures), la plus ancienne d'abord :
   *  le délai officiel est jugé passage par passage (voir passagesDelai) */
  renvois?: RenvoiFiche[];
}

/** Une clôture « non faite » archivée au renvoi de la fiche */
export interface RenvoiFiche {
  equipe: string;
  motif: string;
  traiteLe: string; // jour où l'équipe l'a dite « non faite »
  renvoyeLe: string; // jour où elle a été renvoyée (nouveau passage)
}

export interface Notification {
  id: number;
  title: string;
  message: string;
  time: string;
  read: boolean;
  type: 'nok' | 'ok' | 'urgent' | 'import' | 'assign';
}

export interface ImportRecord {
  id: string;
  fileName: string;
  date: string;
  count: number;
  by: string;
}

// ─── HISTORIQUE DES SALAIRES (supabase_historique_salaire.sql) ───────────────
export type TypeChangementSalaire = 'initial' | 'augmentation' | 'diminution';

export interface ChangementSalaire {
  id: string;
  employeeId: string;
  ancienMontant?: number;
  nouveauMontant?: number;
  type: TypeChangementSalaire;
  motif: string;
  dateEffet: string; // AAAA-MM-JJ
  modifiePar: string;
  createdAt: string;
}

// ─── EMPLOYÉS (module admin, indépendant des équipes techniques) ─────────────
export type LeaveType = 'annuel' | 'maladie' | 'sans_solde' | 'exceptionnel' | 'maternite' | 'autre';

export interface Employee {
  id: string;
  mle: string; // matricule
  name: string;
  poste?: string; // fonction : technicien, chef d'équipe, superviseur, coordinateur...
  banque?: string;
  rib?: string;
  montant?: number; // salaire net (MRU)
  telephone?: string;
  nni?: string; // Numéro National d'Identification
  ville?: string; // NKTT, NDB, KEADI, ROSSO...
  equipeNom?: string; // équipe RH d'appartenance (ex: ARAFAT, CENTRE VILLE, TVZ, Déploiement...)
  teamId?: string | null; // employees.team_id : la relation réelle avec l'équipe (equipeNom en est le nom)
  dateEmbauche?: string;
  actif: boolean;
  /** salaire suspendu (admin / directeur) : exclu des ordres de virement et de la caisse */
  salaireSuspendu?: boolean;
  motifSuspension?: string;
  suspenduLe?: string;
  createdAt?: string;
}

export interface Loan {
  id: string;
  employeeId: string;
  montantTotal: number;
  mensualite: number;
  dateDebut: string;
  /** durée réelle en mois (calculée : échéances + mois non prélevés) */
  dureeMois?: number;
  reste: number;
  banqueCaisse?: string;
  statut: 'actif' | 'solde';
  /** 'YYYY-MM' : 1er mois prélevé (par défaut le mois du prêt) */
  moisPremierPrelevement?: string;
  /** 'YYYY-MM' : dernier mois de prélèvement prévu (calculé par la base) */
  moisFinPrevue?: string;
  /** remboursé avant l'application (reprise des données) */
  dejaRembourse?: number;
  /** soldé sans prélèvement (cas exceptionnel) */
  motifSolde?: string;
  soldeHorsSalaireLe?: string;
  createdAt?: string;
}

/** Prélèvement d'une mensualité sur le salaire d'un mois */
export interface LoanPayment {
  id: string;
  loanId: string;
  month: string; // 'YYYY-MM'
  montant: number;
  source?: 'manuel' | 'distribution';
}

/** Mois de paie : la date de distribution des salaires est choisie chaque mois */
export interface SalaryMonth {
  mois: string; // 'YYYY-MM'
  dateDistribution: string; // 'YYYY-MM-DD'
  statut: 'prevu' | 'distribue';
  distribueLe?: string;
  distribuePar?: string;
  totalNet?: number;
}

export interface Chantier {
  id: string;
  nom: string;
  zone?: string; // code zone ex: CA3Z05, CI1Z01
  ville?: string;
  equipeNom?: string;
  typeDeploiement: 'aerien' | 'souterrain';
  statut: 'en_cours' | 'termine' | 'suspendu';
  dateDebut?: string;
  dateFinPrevue?: string;

  // ── Aérien uniquement ──
  poteauxPrevus: number;
  poteauxPoses: number;

  // ── Souterrain uniquement ──
  tranchéePrevueM: number;
  tranchéePoseeM: number;
  blocagePrevu: number;
  blocageFait: number;
  ouverturePrevue: number;
  ouvertureFaite: number;
  closerMpoPrevu: number;
  closerMpoFait: number;
  closerDisPrevu: number;
  closerDisFait: number;

  // ── Commun aux deux modes ──
  xBoxPrevus: number;
  xBoxPoses: number;
  hubBoxPrevus: number;
  hubBoxPoses: number;
  subBoxPrevus: number;
  subBoxPoses: number;
  endBoxPrevus: number;
  endBoxPoses: number;
  cableMpoPrevuM: number;
  cableMpoPoseM: number;
  cableDistributionPrevuM: number;
  cableDistributionPoseM: number;

  notes?: string;
  createdAt?: string;
}

export interface LeaveRecord {
  id: string;
  employeeId: string;
  type: LeaveType;
  dateDebut: string;
  dateFin: string;
  jours: number;
  motif?: string;
  createdBy?: string;
  createdAt?: string;
}

// ─── VÉHICULES (module admin) ─────────────────────────────────────────────────
export type VehicleStatut = 'active' | 'reserve' | 'maintenance' | 'hors_service' | 'disparu';

export interface Vehicle {
  id: string;
  type: string; // modèle : L200, GANGO, EXPRESS, NISSAN...
  immatriculation: string;
  statut: VehicleStatut;
  statutDepuis?: string; // date ISO depuis laquelle le statut actuel est actif (calcul des jours au garage)
  equipeNom?: string; // équipe RH assignée
  chauffeurId?: string; // employee id
  notes?: string;
  createdAt?: string;
}

// ─── MATÉRIEL / OUTILLAGE DES ÉQUIPES (module admin) ──────────────────────────
export type EtatMateriel = 'neuf' | 'bon' | 'a_reparer' | 'hors_service' | 'disparu';

export interface Materiel {
  id: string;
  code?: string; // code interne (inventaire) — permet de partager/affecter précisément à une équipe
  nom: string; // ex: Marteau, Pince, Cliveuse fibre optique, Source Laser, Grimpette, Power Meter, Tournevis...
  equipeNom?: string; // équipe RH assignée (vide = stock central)
  quantite: number;
  etat: EtatMateriel;
  notes?: string;
  createdAt?: string;
}

// ─── TRAÇABILITÉ : incidents véhicule / matériel (panne, hors service, disparition) ──
export type TypeIncident = 'reparation' | 'hors_service' | 'disparu';
export type ResolutionIncident = 'repare' | 'retrouve' | 'remplace' | 'abandonne';

export interface EquipementIncident {
  id: string;
  vehiculeId: string | null;
  materielId: string | null;
  /** équipe qui avait l'équipement au moment de l'incident */
  teamId: string | null;
  type: TypeIncident;
  quantite: number;
  dateDebut: string; // YYYY-MM-DD
  /** null tant que l'équipement n'est pas revenu / remplacé */
  dateFin: string | null;
  resolution: ResolutionIncident | null;
  /** coût payé hors caisse (MRU) */
  cout: number;
  notes: string;
  creePar: string;
  createdAt?: string;
}

// ─── SCANS RÉSEAU (ONU/OLT — contrôle des équipements fibre, module admin) ────
export type ScanResult = 'SCANNE' | 'NON SCANE';

export interface ScanRecord {
  id: string;
  zone: string;
  stt?: string;
  result: ScanResult;
  scanTime?: string; // date ISO du dernier scan (vide si jamais scanné)
  portId?: number;
  onuId?: number;
  onuName?: string;
  softwareVersion?: string;
  snMac?: string;
  timeAddedToNms?: string; // date d'ajout au NMS
  rxPower?: number | null; // Rx Optical Power (dBm) — signal reçu
  ranging?: number | null; // distance (m)
  remarque?: string; // Suspendu, Résilié...
  changeType?: 'new' | 'existing'; // par rapport à l'import précédent (calculé et persisté à l'import)
  importedAt?: string;
  importId?: string; // rattache cette ligne à son import (scan_import_history.id)
}

export type TypeNoeudReseau = 'olt' | 'closure_mpo' | 'x_box' | 'closure_dis' | 'hub_box' | 'sp' | 'sub_box' | 'end_box';

export interface NoeudReseau {
  id: string;
  zone: string;
  type: TypeNoeudReseau;
  nom: string;
  sn?: string;
  parentId?: string | null;
  parentPort?: number; // port du parent auquel ce nœud est raccordé (pour le tableau "Port Connection Details")
  cableSn?: string;
  cableLongueurM?: number; // longueur de câble posé (bobine, arrondie)
  cableDistanceReelleM?: number; // distance réelle mesurée (avant arrondi à la bobine)
  nbPorts: number;
  portsOccupes: number;
  coordonnees?: string;
  puissanceOptiqueDbm?: number;
  notes?: string;
  createdAt?: string;
}
// ─── CAISSES (dépenses terrain, alimentations Bankily, validation comptable) ──
export type CaisseOpType = 'depense' | 'alimentation';
export type CaisseOpStatut = 'en_attente' | 'validee' | 'rejetee' | 'annulee';
export type CaisseCategorie =
  | 'carburant'
  | 'main_oeuvre'
  | 'materiel'
  | 'transport'
  | 'vehicule'
  | 'location'
  | 'communication'
  | 'projet'
  | 'autre'
  | 'alimentation';

export interface Caisse {
  id: string;
  nom: string;
  titulaireId: string | null;
  telephone: string;
  seuilAlerte: number;
  actif: boolean;
}

export interface CaisseOperation {
  id: string;
  caisseId: string;
  type: CaisseOpType;
  montant: number; // MRU
  date: string; // YYYY-MM-DD
  libelle: string;
  categorie: CaisseCategorie;
  chantier: string;
  trsId: string | null;
  statut: CaisseOpStatut;
  demandeParId: string | null;
  demandeParNom: string | null;
  traiteParNom: string | null;
  traiteLe: string | null;
  motifRejet: string | null;
  note: string;
  source: string;
  /** auteur du message WhatsApp d'où vient l'opération (« ElAdel ») ; '' sinon */
  emetteur: string;
  /** traçabilité : véhicule / matériel concerné et équipe qui l'avait (supabase_tracabilite_equipements.sql) */
  vehiculeId: string | null;
  materielId: string | null;
  teamId: string | null;
  createdAt: string;
}

export interface CaisseChargeFixe {
  id: string;
  caisseId: string;
  libelle: string;
  montant: number; // MRU
  categorie: CaisseCategorie;
  chantier?: string;
  frequence: 'hebdo' | 'mensuel';
  jourSemaine?: number | null; // 1 = Lundi, 4 = Jeudi
  jourMois?: number | null; // 1 = 1er du mois
  actif: boolean;
  dernierDeclenchement?: string | null; // YYYY-MM-DD
  createdAt?: string;
}

// Notification persistée en base (une ligne par destinataire), reçue en temps réel
export interface AppNotification {
  id: string;
  titre: string;
  message: string;
  type: 'demande_depense' | 'demande_alimentation' | 'validee' | 'rejetee' | 'alimentation' | 'programme' | 'programme_urgent' | 'programme_non_fait' | 'programme_penalite' | 'info';
  module: string;
  refId: string | null;
  lu: boolean;
  createdAt: string;
}

// ─── PROGRAMME PAR FICHES OT (PDF Mauritel dérangements / installations) ─────
export type OtStatut = 'a_faire' | 'fait' | 'non_fait';

export interface ProgrammeOT {
  id: string;
  numeroOt: string;
  nature: 'derangement' | 'installation';
  sousType: string;
  typeOt: string; // CPL, CLS, TRL, RLR, CST, ANS, DRG
  typeLigne: 'FGP' | 'TPH';
  dateRecu: string | null;
  dateProgramme: string; // YYYY-MM-DD
  fgp: string;
  clientCode: string;
  clientNom: string;
  clientInfo: string;
  telephones: string[];
  adresse: string;
  zone: string;
  pco: string;
  port: string;
  dis: string;
  ancienDis: string;
  ontSerials: string[];
  defaut: string;
  abonnement: string;
  cableFibreM: number | null; // installation : câble fibre prévu (m)
  miseEnService: string;
  equipe: string;
  statut: OtStatut;
  motif: string; // motif choisi à la clôture (liste « fait » ou « non fait »)
  commentaire: string;
  decharge: boolean | null; // décharge signée (fait)
  scanne: boolean | null; // déclaration du chef « scanné » (la preuve est dans le fichier de scan)
  cstChange: boolean; // fait avec changement de constitution
  nouveauDis: string;
  nouvelOnt: string;
  poteaux: number; // poteaux comptés dans les statistiques
  assigneLe: string | null; // YYYY-MM-DD / date d'affectation à l'équipe
  traiteParNom: string | null;
  traiteLe: string | null;
  distribueParNom: string | null;
  sourceFichier: string;
  nbPenalites: number; // pénalités de l'équipe actuelle sur cette fiche (non traitée à 22 h, retardée)
  echeanceEquipe: string | null; // YYYY-MM-DD : à faire avant 22 h ce jour-là (calculée par la base)
  prioritaire: boolean; // délai officiel déjà dépassé quand l'équipe a reçu la fiche
  isUrgent?: boolean; // cas urgent (dérangement ou installation urgent)
  createdAt: string;
}

// Pénalité d'une équipe sur une fiche OT (table penalites)
export interface Penalite {
  id: string;
  situationId: string;
  equipe: string;
  jour: string; // YYYY-MM-DD
  motif: 'non_traitee' | 'reaffectee' | 'retardee' | 'faux_ok';
  points: number; // négatif
  note: string | null; // précision d'un faux OK (« Autre »), ou ancien motif libre
  motifFauxOk: string | null; // code du motif d'un faux OK (MOTIFS_FAUX_OK)
  creeParNom: string | null; // vide = contrôle automatique de 22 h
  fgp: string;
  typeLigne: string;
  clientNom: string;
  nature: 'derangement' | 'installation';
  numeroOt: string;
}

// Fiche marquée « Fait » qui semble inexacte (vue clotures_a_verifier)
export interface ClotureAVerifier {
  id: string;
  numeroOt: string;
  nature: 'derangement' | 'installation';
  equipe: string;
  fgp: string;
  typeLigne: string;
  clientNom: string;
  traiteLe: string | null;
  traiteParNom: string | null;
  cause: 'scan' | 'rechute';
  raison: string;
}
