import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { User, Situation, Notification, ImportRecord, Equipe, Employee, LeaveRecord, Vehicle, Materiel, ScanRecord, Loan, LoanPayment, SalaryMonth, Chantier, NoeudReseau } from '@/types';
import type { ScanImportSnapshot } from '@/lib/supabaseService';
import { SAMPLE_NOTIFICATIONS, ZONE_EQUIPE_MAP } from '@/data';
import { errMsg } from '@/utils';
import {
  fetchSituations,
  updateSituationStatus,
  insertSituationsBulk,
  deleteSituation,
  insertImportRecord,
  deleteImportRecord,
  reassignSituationEquipe,
  fetchEquipes,
  fetchImportHistory,
  createEquipe,
    fetchDirectorSignature,
  saveDirectorSignature,
  compteActif,
  fetchEmployees,
  createEmployee,
  updateEmployee,
  suspendreSalaire as suspendreSalaireService,
  modifierSalaire as modifierSalaireService,
  modifierSalairesGroupe as modifierSalairesGroupeService,
  deleteEmployee,
  fetchLeaves,
  createLeave,
  updateLeave,
  deleteLeave,
  updateEquipe,
  deleteEquipe,
  affecterEmployesEquipe,
  fetchVehicles,
  createVehicle,
  updateVehicle,
  deleteVehicle,
  fetchMateriels,
  createMateriel,
  updateMateriel,
  deleteMateriel,
  fetchScans,
  fetchScansByImportId,
  bulkInsertScans,
  clearScans,
  deleteScan,
  fetchScanImportHistory,
  insertScanImportSnapshot,
  deleteScanImportSnapshot,
  fetchLoans,
  createLoan,
  updateLoan,
  deleteLoan,
  recordLoanPayment as recordLoanPaymentService,
  fetchLoanPayments,
  fetchSalaryMonths,
  saveDateDistribution,
  validerDistribution as validerDistributionService,
  annulerDistribution as annulerDistributionService,
  solderPretExceptionnel,
  fetchChantiers,
  createChantier,
  updateChantier,
  deleteChantier,
  fetchReseauNoeuds,
  createReseauNoeud,
  deleteReseauNoeud,
  remplacerReseauZone,
  estSuperadmin,
} from '@/lib/supabaseService';

interface AppState {
  currentUser: unknown;
  user: User | null;
  situations: Situation[];
  notifications: Notification[];
  importHistory: ImportRecord[];
  equipes: Equipe[];
  employees: Employee[];
  directorSignature: string | null; // ← nouveau
  leaves: LeaveRecord[];
  loans: Loan[];
  loanPayments: LoanPayment[];
  salaryMonths: SalaryMonth[];
  chantiers: Chantier[];
  reseauNoeuds: NoeudReseau[];
  vehicles: Vehicle[];
  materiels: Materiel[];
  scans: ScanRecord[];
  scanHistory: ScanImportSnapshot[];
  loading: boolean;
  // Auth
  login: (user: User) => void;
  logout: () => void;
  // Data loading
  loadAll: () => Promise<void>;
  // Situations
  markOK: (
    id: string,
    details?: {
      poteau?: number;
      equipe?: string;
      motif?: string;
      dateClt?: string;
      motifCloture?: string;
      dateMessage?: string;
    },
  ) => Promise<void>;
  markNonOK: (id: string, comment: string, extra?: { motifCloture?: string; dateMessage?: string }) => Promise<void>;
  editSituation: (
    id: string,
    details?: {
      poteau?: number;
      equipe?: string;
      motif?: string;
      dateClt?: string;
      dateMessage?: string;
      motifCloture?: string;
    },
  ) => Promise<void>;
  removeSituation: (id: string) => Promise<void>;
  addSituationManual: (
    fgp: string,
    type: string,
    zone: string,
    motif: string,
    equipe?: string,
    extra?: {
      dateMessage?: string;
      serviceDestination?: string;
      dateDepo?: string;
      dateClt?: string;
      poteau?: number;
    },
  ) => Promise<void>;
  importSituations: (rows: Situation[], fileName: string) => Promise<void>;
  removeImportRecord: (id: string) => Promise<void>;
  reassign: (id: string, equipe: string) => void;
  // Notifications
  addNotification: (title: string, message: string, type: Notification['type']) => void;
  markNotifRead: (id: number) => void;
  markAllRead: () => void;
  // Equipes
  addEquipe: (equipe: Partial<Equipe>, opts?: { creerCompte?: boolean }) => Promise<void>;
  editEquipe: (id: string, equipe: Partial<Equipe>) => Promise<void>;
  removeEquipe: (id: string) => Promise<void>;
  /** ajoute des employés à une équipe (teamId) ou les en retire (null) */
  affecterEmployes: (employeeIds: string[], teamId: string | null) => Promise<void>;
  // Employés & congés (admin uniquement)
  loadEmployees: () => Promise<void>;
  loadDirectorSignature: () => Promise<void>;
  setDirectorSignature: (base64: string | null) => Promise<void>;
  addEmployee: (emp: Partial<Employee>) => Promise<void>;
  editEmployee: (id: string, emp: Partial<Employee>) => Promise<void>;
  suspendreSalaire: (id: string, suspendu: boolean, motif?: string) => Promise<void>;
  /** augmente (ou corrige) le salaire net ; l'ancien montant est gardé dans l'historique */
  modifierSalaire: (id: string, montant: number, motif: string, dateEffet: string) => Promise<void>;
  /** augmentation groupée (% et/ou + MRU) ; renvoie le nombre de salaires modifiés */
  modifierSalairesGroupe: (ids: string[], pourcent: number, hausse: number, motif: string, dateEffet: string) => Promise<number>;
  removeEmployee: (id: string) => Promise<void>;
  addLeave: (leave: Partial<LeaveRecord>) => Promise<void>;
  editLeave: (id: string, leave: Partial<LeaveRecord>) => Promise<void>;
  removeLeave: (id: string) => Promise<void>;
  addLoan: (loan: {
    employeeId: string;
    montantTotal: number;
    mensualite: number;
    dateDebut: string;
    dureeMois?: number;
    banqueCaisse?: string;
    moisPremierPrelevement?: string;
  }) => Promise<void>;
  editLoan: (
    id: string,
    loan: Partial<{
      montantTotal: number;
      mensualite: number;
      dateDebut: string;
      dureeMois?: number;
      banqueCaisse?: string;
      moisPremierPrelevement: string;
    }>,
  ) => Promise<void>;
  removeLoan: (id: string) => Promise<void>;
  recordLoanPayment: (loanId: string, month: string) => Promise<void>;
  /** recharge prêts + prélèvements + mois de paie (après une distribution) */
  loadPaie: () => Promise<void>;
  setDateDistribution: (mois: string, date: string) => Promise<void>;
  validerDistribution: (params: {
    mois: string;
    date: string;
    totalNet: number;
    prelevements: { loanId: string; montant: number }[];
  }) => Promise<void>;
  annulerDistribution: (mois: string) => Promise<void>;
  /** cas exceptionnel : le prêt se termine sans prélèvement sur le salaire */
  solderPret: (loanId: string, motif: string) => Promise<void>;
  loadChantiers: () => Promise<void>;
  addChantier: (c: Partial<Chantier>) => Promise<Chantier | null>;
  editChantier: (id: string, c: Partial<Chantier>) => Promise<void>;
  removeChantier: (id: string) => Promise<void>;
  loadReseauNoeuds: (zone?: string) => Promise<void>;
  addReseauNoeud: (n: Partial<NoeudReseau>) => Promise<void>;
  removeReseauNoeud: (id: string) => Promise<void>;
  replaceReseauZone: (zone: string, noeuds: Omit<NoeudReseau, 'createdAt'>[]) => Promise<number>;
  // Véhicules (admin uniquement)
  loadVehicles: () => Promise<void>;
  addVehicle: (v: Partial<Vehicle>) => Promise<void>;
  editVehicle: (id: string, v: Partial<Vehicle>) => Promise<void>;
  removeVehicle: (id: string) => Promise<void>;
  // Matériel des équipes (admin uniquement)
  loadMateriels: () => Promise<void>;
  addMateriel: (m: Partial<Materiel>) => Promise<void>;
  editMateriel: (id: string, m: Partial<Materiel>) => Promise<void>;
  removeMateriel: (id: string) => Promise<void>;
  // Scans réseau (admin uniquement)
  loadScans: () => Promise<void>; // charge l'état ACTUEL (dernier import) uniquement
  loadScansForImport: (importId: string) => Promise<ScanRecord[]>; // charge un import passé précis (lecture seule, ne remplace pas `scans`)
  importScans: (rows: Partial<ScanRecord>[], importId: string) => Promise<number>;
  removeScan: (id: string) => Promise<void>;
  loadScanHistory: () => Promise<void>;
  removeScanSnapshot: (id: string) => Promise<void>; // supprime aussi les scans rattachés à cet import (cascade)
  clearAllScans: () => Promise<void>;
  // Crée l'entrée d'historique d'un import de scan (les compteurs sont recalculés par la base)
  recordScanSnapshot: (infos?: { fileName?: string }) => Promise<string | null>; // renvoie l'id du nouvel import créé
}

/** Le compte est-il super-administrateur ? Lu après la connexion (et à chaque ouverture) */
function verifierSuperadmin(userId: string) {
  // compte désactivé par l'administrateur pendant que la session était gardée : déconnexion
  compteActif(userId).then(
    (actif) => {
      const u = useAppStore.getState().user;
      if (actif === false && u?.id === userId) {
        useAppStore.getState().logout();
        window.alert('Votre compte a été désactivé. Contactez votre administrateur.');
      }
    },
    () => {},
  );
  estSuperadmin(userId).then(
    (oui) => {
      const u = useAppStore.getState().user;
      if (u && u.id === userId && !!u.superadmin !== oui) useAppStore.setState({ user: { ...u, superadmin: oui } });
    },
    () => {},
  );
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      currentUser: null,
      user: null,
      situations: [],
      notifications: [...SAMPLE_NOTIFICATIONS],
      importHistory: [],
      equipes: [],
      employees: [],
      leaves: [],
      directorSignature: null, 
      loans: [],
      loanPayments: [],
      salaryMonths: [],
      chantiers: [],
      reseauNoeuds: [],
      vehicles: [],
      materiels: [],
      scans: [],
      scanHistory: [],
      loading: false,

      login: (user) => {
        set({ user, notifications: [...SAMPLE_NOTIFICATIONS] });
        verifierSuperadmin(user.id);
        // Load real data from Supabase on login
        get().loadAll();
       if (user.role === 'admin') get().loadDirectorSignature(); // ← nouveau, si applicable

      },
      logout: () =>
        set({
          user: null,
          situations: [],
          importHistory: [],
          equipes: [],
          employees: [],
          leaves: [],
          loans: [],
          loanPayments: [],
          salaryMonths: [],
          chantiers: [],
          reseauNoeuds: [],
          vehicles: [],
          materiels: [],
          scans: [],
          scanHistory: [],
        }),

      loadAll: async () => {
        set({ loading: true });
        try {
          // chaque chargement est indépendant : une erreur sur les situations ne bloque pas les
          // équipes, et les données déjà affichées sont gardées plutôt qu'une liste incomplète
          const [situations, equipes, importHistory] = await Promise.allSettled([fetchSituations(), fetchEquipes(), fetchImportHistory()]);
          if (situations.status === 'fulfilled') set({ situations: situations.value });
          else console.error('loadAll situations:', situations.reason);
          if (equipes.status === 'fulfilled') set({ equipes: equipes.value });
          else console.error('loadAll equipes:', equipes.reason);
          if (importHistory.status === 'fulfilled') set({ importHistory: importHistory.value });
          else console.error('loadAll importHistory:', importHistory.reason);
        } catch (err) {
          console.error('loadAll error:', err);
        } finally {
          set({ loading: false });
        }
      },

      markOK: async (id, details) => {
        const today = new Date().toISOString().slice(0, 10);
        const previous = get().situations.find((s) => s.id === id);
        if (!previous) return;
        const newDateClt = details?.dateClt || previous.dateClt || today;
        const closedByName = get().user?.name;
        const closedById = get().user?.id;
        // Optimistic update — la "DATE MISE EN SERVICE" est posée automatiquement
        // à la date système dès qu'une situation (installation ou dérangement) passe OK,
        // sauf si une date a été saisie dans le formulaire de clôture.
        // Ciblée par id (et non fgp) : un même FGP peut avoir plusieurs situations actives
        // en parallèle (types/motifs différents), il ne faut affecter QUE celle cliquée.
        set((s) => ({
          situations: s.situations.map((sit) =>
            sit.id === id
              ? {
                  ...sit,
                  status: 'ok',
                  updatedAt: new Date().toISOString(),
                  dateClt: newDateClt,
                  poteau: details?.poteau ?? sit.poteau,
                  equipe: details?.equipe ?? sit.equipe,
                  motif: details?.motif ?? sit.motif,
                  motifCloture: details?.motifCloture ?? sit.motifCloture,
                  ...(details?.dateMessage ? { dateMessage: details.dateMessage, dateRecu: details.dateMessage } : {}),
                  closedBy: closedByName ?? sit.closedBy,
                }
              : sit,
          ),
        }));
        try {
          await updateSituationStatus(id, 'ok', '', newDateClt, {
            poteau: details?.poteau,
            equipe: details?.equipe,
            motif: details?.motif,
            motifCloture: details?.motifCloture,
            dateMessage: details?.dateMessage,
            closedById: closedById ?? null,
          });
        } catch (err: unknown) {
          // Échec réel en base — on annule la mise à jour visuelle pour ne pas laisser
          // croire à un succès (ex: contrainte d'unicité violée, RLS...).
          set((s) => ({ situations: s.situations.map((sit) => (sit.id === id ? previous : sit)) }));
          get().addNotification('Échec', errMsg(err) || "Le statut n'a pas pu être enregistré", 'nok');
          throw err;
        }
      },

      // Comme markOK, mais préserve le statut actuel au lieu de forcer 'ok' —
      // pour corriger les détails (motif, poteau, équipe, Rx, Ranging, statut
      // réseau) d'une situation déjà clôturée (OK ou NON OK), sans rouvrir le
      // dossier. Admin/superviseur uniquement (contrôlé côté page).
      editSituation: async (id, details) => {
        const previous = get().situations.find((s) => s.id === id);
        if (!previous) return;
        const newDateClt = details?.dateClt ?? previous.dateClt;
        set((s) => ({
          situations: s.situations.map((sit) =>
            sit.id === id
              ? {
                  ...sit,
                  dateClt: newDateClt,
                  poteau: details?.poteau ?? sit.poteau,
                  equipe: details?.equipe ?? sit.equipe,
                  motif: details?.motif ?? sit.motif,
                  motifCloture: details?.motifCloture ?? sit.motifCloture,
                  ...(details?.dateMessage ? { dateMessage: details.dateMessage, dateRecu: details.dateMessage } : {}),
                }
              : sit,
          ),
        }));
        try {
          await updateSituationStatus(id, previous.status, previous.comment ?? '', newDateClt, {
            poteau: details?.poteau,
            equipe: details?.equipe,
            motif: details?.motif,
            motifCloture: details?.motifCloture,
            dateMessage: details?.dateMessage,
          });
        } catch (err: unknown) {
          set((s) => ({ situations: s.situations.map((sit) => (sit.id === id ? previous : sit)) }));
          get().addNotification('Échec', errMsg(err, "Les modifications n'ont pas pu être enregistrées"), 'nok');
          throw err;
        }
      },

      removeSituation: async (id) => {
        const previous = get().situations.find((s) => s.id === id);
        set((s) => ({ situations: s.situations.filter((sit) => sit.id !== id) }));
        try {
          await deleteSituation(id);
        } catch (err: unknown) {
          if (previous) set((s) => ({ situations: [...s.situations, previous] }));
          get().addNotification('Échec', errMsg(err, "La situation n'a pas pu être supprimée"), 'nok');
          throw err;
        }
      },

      markNonOK: async (id, comment, extra) => {
        const previous = get().situations.find((s) => s.id === id);
        if (!previous) return;
        // Optimistic update
        set((s) => ({
          situations: s.situations.map((sit) =>
            sit.id === id
              ? {
                  ...sit,
                  status: 'non_ok',
                  comment,
                  motifCloture: extra?.motifCloture ?? sit.motifCloture,
                  ...(extra?.dateMessage ? { dateMessage: extra.dateMessage, dateRecu: extra.dateMessage } : {}),
                  updatedAt: new Date().toISOString(),
                }
              : sit,
          ),
        }));
        try {
          await updateSituationStatus(id, 'non_ok', comment, undefined, {
            closedById: get().user?.id ?? null,
            motifCloture: extra?.motifCloture,
            dateMessage: extra?.dateMessage,
          });
          get().addNotification('NON OK détecté', `FGP ${previous.fgp} — ${previous.zone} — ${[extra?.motifCloture, comment].filter(Boolean).join(' · ')}`, 'nok');
        } catch (err: unknown) {
          set((s) => ({ situations: s.situations.map((sit) => (sit.id === id ? previous : sit)) }));
          get().addNotification('Échec', errMsg(err) || "Le statut n'a pas pu être enregistré", 'nok');
          throw err;
        }
      },

      addSituationManual: async (fgp, type, zone, motif, equipeOverride, extra) => {
        // Résolution équipe : override fourni sinon déduit de la zone (comme à l'import)
        const zoneMap: Record<string, string> = {};
        get().equipes.forEach((e) =>
          (e.zones ?? []).forEach((z) => {
            if (!zoneMap[z]) zoneMap[z] = e.name;
          }),
        );
        const equipe = equipeOverride || ZONE_EQUIPE_MAP[zone] || zoneMap[zone] || '';
        const today = new Date().toISOString().slice(0, 10);
        // Si une Date de Mise en Service est saisie à la création, la situation est déjà
        // résolue → statut OK d'emblée (même logique que l'import Excel), sinon "pending".
        const dateClt = extra?.dateClt || '';
        const newSit: Situation = {
          id: 'fgp-' + Date.now(),
          fgp,
          type: type as Situation['type'],
          zone,
          equipe,
          motif,
          dateMessage: extra?.dateMessage || undefined,
          serviceDestination: extra?.serviceDestination || undefined,
          dateDepo: extra?.dateDepo || today,
          dateClt,
          poteau: extra?.poteau ?? 0,
          delai: 0,
          status: dateClt ? 'ok' : 'pending',
          comment: '',
        };
        set((s) => ({ situations: [newSit, ...s.situations] }));
        get().addNotification('Nouveau FGP créé', `FGP ${fgp} — ${zone} — ${equipe || '?'}`, 'assign');
        await insertSituationsBulk([newSit]);
      },

      importSituations: async (rows, fileName) => {
        const importRecord = {
          fileName,
          date: new Date().toLocaleString('fr-FR'),
          count: rows.length,
          by: get().user?.name || 'Inconnu',
          byId: get().user?.id ?? null,
        };
        try {
          // Persist to Supabase D'ABORD — si ça échoue, on ne met pas à jour l'UI ni
          // l'historique, pour ne jamais afficher un faux "succès".
          const savedRecord = await insertImportRecord(importRecord);
          const importId = savedRecord?.id;

          // On upsert TOUTES les lignes (pas de pré-filtrage côté client par FGP seul —
          // un même FGP peut légitimement avoir plusieurs situations dans le temps,
          // ex: dérangements répétés). La déduplication réelle se fait en base via
          // ON CONFLICT sur (fgp, type, motif, date_mise_en_service).
          const rowsWithImportId = rows.map((r) => ({ ...r, importId }));
          if (rowsWithImportId.length > 0) {
            await insertSituationsBulk(rowsWithImportId);
          }

          // Recharge l'état réel depuis la base plutôt que de fusionner localement :
          // avec un upsert, certaines lignes mettent à jour des situations existantes
          // au lieu d'en créer de nouvelles — impossible à déterminer fiablement côté client.
          // import déjà enregistré : si le rechargement échoue, on garde la liste actuelle
          const situations = await fetchSituations().catch((e) => {
            console.error('importSituations reload:', e);
            return get().situations;
          });

          set((s) => ({
            situations,
            importHistory: [savedRecord ?? { id: Date.now().toString(), ...importRecord }, ...s.importHistory],
          }));
          get().addNotification('Import réussi', `${rowsWithImportId.length} situations traitées (${fileName})`, 'import');
        } catch (err: unknown) {
          console.error('importSituations failed:', err);
          get().addNotification("Échec de l'import", errMsg(err, "Les situations n'ont pas pu être enregistrées"), 'nok');
          throw err;
        }
      },

      removeImportRecord: async (id) => {
        try {
          await deleteImportRecord(id);
          set((s) => ({
            importHistory: s.importHistory.filter((h) => h.id !== id),
            situations: s.situations.filter((sit) => sit.importId !== id),
          }));
        } catch (err: unknown) {
          console.error('removeImportRecord failed:', err);
          get().addNotification('Suppression impossible', errMsg(err) || "La ligne n'a pas pu être supprimée en base", 'nok');
          throw err;
        }
      },

      reassign: (id, equipe) => {
        set((s) => ({
          situations: s.situations.map((sit) => (sit.id === id ? { ...sit, equipe } : sit)),
        }));
        reassignSituationEquipe(id, equipe);
      },

      addNotification: (title, message, type) =>
        set((s) => ({
          notifications: [
            {
              id: Date.now(),
              title,
              message,
              type,
              time: "À l'instant",
              read: false,
            },
            ...s.notifications,
          ],
        })),

      markNotifRead: (id) =>
        set((s) => ({
          notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        })),

      markAllRead: () =>
        set((s) => ({
          notifications: s.notifications.map((n) => ({ ...n, read: true })),
        })),

      addEquipe: async (equipe, opts) => {
        const newEquipe = await createEquipe(equipe, opts);
        if (newEquipe) {
          set((s) => ({
            // le chef quitte son ancienne équipe (et n'y est plus chef)
            equipes: [...s.equipes.map((q) => (newEquipe.chefId && q.chefId === newEquipe.chefId ? { ...q, chefId: null } : q)), newEquipe],
            employees: s.employees.map((e) => (e.id === newEquipe.chefId ? { ...e, teamId: newEquipe.id, equipeNom: newEquipe.name } : e)),
          }));
          get().addNotification('Équipe créée', `L'équipe ${newEquipe.name} a été créée.`, 'ok');
        }
      },

      editEquipe: async (id, equipe) => {
        try {
          await updateEquipe(id, equipe);
        } catch (err) {
          get().addNotification('Équipe non modifiée', err instanceof Error ? err.message : 'Échec de la modification', 'nok');
          throw err;
        }
        set((s) => {
          const ancien = s.equipes.find((e) => e.id === id)?.name;
          const nouveau = equipe.name;
          const nomEquipe = nouveau ?? ancien ?? '';
          const chefEntre = !!equipe.chefId && s.employees.some((e) => e.id === equipe.chefId && e.teamId !== id);
          const equipes = s.equipes.map((e) =>
            e.id === id ? { ...e, ...equipe } : chefEntre && e.chefId === equipe.chefId ? { ...e, chefId: null } : e,
          );
          const employeesChef = chefEntre
            ? s.employees.map((e) => (e.id === equipe.chefId ? { ...e, teamId: id, equipeNom: nomEquipe } : e))
            : s.employees;
          if (!ancien || !nouveau || ancien === nouveau) return { equipes, employees: employeesChef };
          // renommage : la base relie tout par team_id ; on met à jour les noms déjà chargés
          const meme = (n?: string | null) => (n ?? '').trim().toLowerCase() === ancien.trim().toLowerCase();
          const renomme = <T extends { equipeNom?: string }>(l: T[]) => l.map((o) => (meme(o.equipeNom) ? { ...o, equipeNom: nouveau } : o));
          return {
            equipes,
            situations: s.situations.map((x) => (meme(x.equipe) ? { ...x, equipe: nouveau } : x)),
            employees: employeesChef.map((e) => (e.teamId === id || meme(e.equipeNom) ? { ...e, equipeNom: nouveau } : e)),
            vehicles: renomme(s.vehicles),
            materiels: renomme(s.materiels),
            chantiers: renomme(s.chantiers),
            user: s.user && (s.user.teamId === id || meme(s.user.teamName)) ? { ...s.user, teamName: nouveau } : s.user,
          };
        });
        get().addNotification('Équipe modifiée', `Les informations de l'équipe ont été mises à jour.`, 'ok');
      },

      removeEquipe: async (id) => {
        await deleteEquipe(id);
        set((s) => ({
          equipes: s.equipes.filter((e) => e.id !== id),
          // employees.team_id ON DELETE SET NULL
          employees: s.employees.map((e) => (e.teamId === id ? { ...e, teamId: null, equipeNom: '' } : e)),
        }));
      },

      affecterEmployes: async (employeeIds, teamId) => {
        await affecterEmployesEquipe(employeeIds, teamId);
        const ids = new Set(employeeIds);
        set((s) => {
          const nom = teamId ? (s.equipes.find((q) => q.id === teamId)?.name ?? '') : '';
          const employees = s.employees.map((e) => (ids.has(e.id) ? { ...e, teamId, equipeNom: nom } : e));
          // la base retire le titre de chef à celui qui quitte son équipe (trigger employees_equipe_sync)
          const equipes = s.equipes.map((q) => {
            const membres = employees.filter((e) => e.teamId === q.id);
            const chefParti = !!q.chefId && ids.has(q.chefId) && q.id !== teamId;
            return { ...q, chefId: chefParti ? null : q.chefId, elements: membres.map((e) => e.name) };
          });
          return { employees, equipes };
        });
      },

      // ─── Employés, congés & prêts ─────────────────────────────────────────
      loadEmployees: async () => {
        const [employees, leaves, loans, loanPayments, salaryMonths] = await Promise.all([
          fetchEmployees(),
          fetchLeaves(),
          fetchLoans(),
          fetchLoanPayments(),
          fetchSalaryMonths(),
        ]);
        set({ employees, leaves, loans, loanPayments, salaryMonths });
      },
// ← nouveau
loadDirectorSignature: async () => {
  const directorSignature = await fetchDirectorSignature();
  set({ directorSignature });
},

setDirectorSignature: async (base64) => {
  const previous = get().directorSignature;
  set({ directorSignature: base64 }); // optimiste
  try {
    await saveDirectorSignature(base64);
    get().addNotification(base64 ? 'Signature enregistrée' : 'Signature supprimée', '', 'ok');
  } catch (err: unknown) {
    set({ directorSignature: previous }); // rollback si échec
    get().addNotification('Échec', errMsg(err) || "La signature n'a pas pu être enregistrée", 'nok');
    throw err;
  }
},
      addEmployee: async (emp) => {
        const newEmp = await createEmployee(emp);
        if (newEmp) {
          set((s) => ({ employees: [...s.employees, newEmp] }));
          get().addNotification('Employé ajouté', `${newEmp.name} a été ajouté.`, 'ok');
        }
      },

      editEmployee: async (id, emp) => {
        await updateEmployee(id, emp);
        set((s) => {
          // l'équipe se saisit par son nom : on garde teamId en accord
          const patch: Partial<Employee> = { ...emp };
          if (emp.equipeNom !== undefined) {
            const n = (emp.equipeNom ?? '').trim().toLowerCase();
            patch.teamId = n ? (s.equipes.find((q) => q.name.trim().toLowerCase() === n)?.id ?? null) : null;
          }
          return { employees: s.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
        });
      },

      suspendreSalaire: async (id, suspendu, motif = '') => {
        await suspendreSalaireService(id, suspendu, motif);
        const patch = { salaireSuspendu: suspendu, motifSuspension: suspendu ? motif.trim() : '', suspenduLe: suspendu ? new Date().toISOString() : undefined };
        set((s) => ({ employees: s.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
      },

      modifierSalaire: async (id, montant, motif, dateEffet) => {
        await modifierSalaireService(id, montant, motif, dateEffet, get().user?.name ?? '');
        set((s) => ({ employees: s.employees.map((e) => (e.id === id ? { ...e, montant } : e)) }));
      },

      modifierSalairesGroupe: async (ids, pourcent, hausse, motif, dateEffet) => {
        const nb = await modifierSalairesGroupeService(ids, pourcent, hausse, motif, dateEffet, get().user?.name ?? '');
        set({ employees: await fetchEmployees() }); // montants arrondis par la base
        return nb;
      },

      removeEmployee: async (id) => {
        await deleteEmployee(id);
        set((s) => ({
          employees: s.employees.filter((e) => e.id !== id),
          leaves: s.leaves.filter((l) => l.employeeId !== id),
        }));
      },

      addLeave: async (leave) => {
        const withAuthor = { ...leave, createdBy: get().user?.name || 'Inconnu', createdById: get().user?.id ?? null };
        const newLeave = await createLeave(withAuthor);
        if (newLeave) {
          set((s) => ({ leaves: [newLeave, ...s.leaves] }));
          get().addNotification('Congé enregistré', `Congé ${newLeave.type} ajouté.`, 'ok');
        }
      },

      editLeave: async (id, leave) => {
        await updateLeave(id, leave);
        set((s) => ({ leaves: s.leaves.map((l) => (l.id === id ? { ...l, ...leave } : l)) }));
      },

      removeLeave: async (id) => {
        await deleteLeave(id);
        set((s) => ({ leaves: s.leaves.filter((l) => l.id !== id) }));
      },

      addLoan: async (loan) => {
        const newLoan = await createLoan(loan);
        if (newLoan) {
          set((s) => ({ loans: [newLoan, ...s.loans] }));
          get().addNotification('Prêt enregistré', `Prêt ajouté pour un montant de ${newLoan.montantTotal} MRU.`, 'ok');
        }
      },

      editLoan: async (id, loan) => {
        const previous = get().loans.find((l) => l.id === id);
        if (!previous) return;
        set((s) => ({ loans: s.loans.map((l) => (l.id === id ? { ...l, ...loan } : l)) }));
        try {
          // la base recalcule reste / statut / durée / fin prévue
          const maj = await updateLoan(id, loan);
          if (maj) set((s) => ({ loans: s.loans.map((l) => (l.id === id ? maj : l)) }));
        } catch (err: unknown) {
          set((s) => ({ loans: s.loans.map((l) => (l.id === id ? previous : l)) }));
          throw err;
        }
      },

      removeLoan: async (id) => {
        const previous = get().loans;
        set((s) => ({ loans: s.loans.filter((l) => l.id !== id) }));
        try {
          await deleteLoan(id);
        } catch (err: unknown) {
          set({ loans: previous });
          throw err;
        }
      },

      recordLoanPayment: async (loanId, month) => {
        const loan = get().loans.find((l) => l.id === loanId);
        if (!loan) return;
        const montant = Math.min(loan.mensualite, loan.reste);
        try {
          const maj = await recordLoanPaymentService(loanId, month, montant);
          const loanPayments = await fetchLoanPayments();
          set((s) => ({ loanPayments, loans: maj ? s.loans.map((l) => (l.id === loanId ? maj : l)) : s.loans }));
          get().addNotification('Mensualité prélevée', `${montant} MRU déduits — reste ${maj?.reste ?? loan.reste - montant} MRU.`, 'ok');
        } catch (err: unknown) {
          get().addNotification('Échec', errMsg(err) || 'Mensualité déjà enregistrée pour ce mois ?', 'nok');
          throw err;
        }
      },

      loadPaie: async () => {
        const [loans, loanPayments, salaryMonths] = await Promise.all([fetchLoans(), fetchLoanPayments(), fetchSalaryMonths()]);
        set({ loans, loanPayments, salaryMonths });
      },

      setDateDistribution: async (mois, date) => {
        const sm = await saveDateDistribution(mois, date);
        set((s) => ({ salaryMonths: [sm, ...s.salaryMonths.filter((x) => x.mois !== mois)] }));
      },

      validerDistribution: async ({ mois, date, totalNet, prelevements }) => {
        await validerDistributionService({ mois, date, totalNet, prelevements, par: get().user?.name || 'Inconnu' });
        await get().loadPaie();
        const total = prelevements.reduce((a, p) => a + p.montant, 0);
        get().addNotification(
          'Salaires distribués',
          `Distribution de ${mois} validée — ${prelevements.length} mensualité(s) prélevée(s) (${total.toLocaleString('fr-FR')} MRU).`,
          'ok',
        );
      },

      annulerDistribution: async (mois) => {
        await annulerDistributionService(mois);
        await get().loadPaie();
      },

      solderPret: async (loanId, motif) => {
        await solderPretExceptionnel(loanId, motif);
        await get().loadPaie();
        get().addNotification('Prêt soldé', 'Prêt soldé sans prélèvement (cas exceptionnel).', 'ok');
      },

      // ─── Chantiers de déploiement ──────────────────────────────────────────
      loadChantiers: async () => {
        const chantiers = await fetchChantiers();
        set({ chantiers });
      },

      addChantier: async (c) => {
        const newChantier = await createChantier(c);
        if (newChantier) {
          set((s) => ({ chantiers: [newChantier, ...s.chantiers] }));
          get().addNotification('Chantier créé', `${newChantier.nom} ajouté.`, 'ok');
        }
        return newChantier;
      },

      editChantier: async (id, c) => {
        await updateChantier(id, c);
        set((s) => ({ chantiers: s.chantiers.map((x) => (x.id === id ? { ...x, ...c } : x)) }));
      },

      removeChantier: async (id) => {
        await deleteChantier(id);
        set((s) => ({ chantiers: s.chantiers.filter((x) => x.id !== id) }));
      },

      // ─── Arborescence réseau ────────────────────────────────────────────────
      loadReseauNoeuds: async (zone) => {
        const reseauNoeuds = await fetchReseauNoeuds(zone);
        set((s) => (zone ? { reseauNoeuds: [...s.reseauNoeuds.filter((n) => n.zone !== zone), ...reseauNoeuds] } : { reseauNoeuds }));
      },

      addReseauNoeud: async (n) => {
        const newNoeud = await createReseauNoeud(n);
        if (newNoeud) {
          set((s) => ({ reseauNoeuds: [...s.reseauNoeuds, newNoeud] }));
        }
      },

      removeReseauNoeud: async (id) => {
        await deleteReseauNoeud(id);
        set((s) => ({ reseauNoeuds: s.reseauNoeuds.filter((n) => n.id !== id && n.parentId !== id) }));
      },

      replaceReseauZone: async (zone, noeuds) => {
        const crees = await remplacerReseauZone(zone, noeuds);
        set((s) => ({ reseauNoeuds: [...s.reseauNoeuds.filter((n) => n.zone !== zone), ...crees] }));
        return crees.length;
      },

      // ─── Véhicules ────────────────────────────────────────────────────────────
      loadVehicles: async () => {
        const vehicles = await fetchVehicles();
        set({ vehicles });
      },

      addVehicle: async (v) => {
        const newVehicle = await createVehicle(v);
        if (newVehicle) {
          set((s) => ({ vehicles: [...s.vehicles, newVehicle] }));
          get().addNotification('Véhicule ajouté', `${newVehicle.type} (${newVehicle.immatriculation}) ajouté.`, 'ok');
        }
      },

      editVehicle: async (id, v) => {
        await updateVehicle(id, v);
        set((s) => ({ vehicles: s.vehicles.map((x) => (x.id === id ? { ...x, ...v } : x)) }));
      },

      removeVehicle: async (id) => {
        await deleteVehicle(id);
        set((s) => ({ vehicles: s.vehicles.filter((x) => x.id !== id) }));
      },

      // ─── Matériel des équipes ──────────────────────────────────────────────────
      loadMateriels: async () => {
        const materiels = await fetchMateriels();
        set({ materiels });
      },

      addMateriel: async (m) => {
        const newM = await createMateriel(m);
        if (newM) {
          set((s) => ({ materiels: [...s.materiels, newM] }));
          get().addNotification('Matériel ajouté', `${newM.nom} (${newM.equipeNom || 'stock'}) ajouté.`, 'ok');
        }
      },

      editMateriel: async (id, m) => {
        await updateMateriel(id, m);
        set((s) => ({ materiels: s.materiels.map((x) => (x.id === id ? { ...x, ...m } : x)) }));
      },

      removeMateriel: async (id) => {
        await deleteMateriel(id);
        set((s) => ({ materiels: s.materiels.filter((x) => x.id !== id) }));
      },

      // ─── Scans réseau (ONU/OLT) ─────────────────────────────────────────────────
      loadScans: async () => {
        const scans = await fetchScans(); // état actuel = dernier import uniquement
        set({ scans });
      },

      // Charge un import passé précis, SANS toucher à `scans` (l'état "actuel" affiché
      // partout ailleurs dans l'app reste inchangé) — pour la vue "historique" de la page Scans.
      loadScansForImport: async (importId) => {
        return fetchScansByImportId(importId);
      },

      importScans: async (rows, importId) => {
        // Ne vide plus la table : chaque import s'ajoute aux précédents, tagué avec
        // son propre importId, pour conserver l'historique complet.
        const inserted = await bulkInsertScans(rows, importId);
        // compteurs et comparaison de l'import : recalculés par la base après l'insertion
        await Promise.all([get().loadScans(), get().loadScanHistory()]);
        get().addNotification('Scan réseau importé', `${inserted} lignes importées.`, 'import');
        return inserted;
      },

      removeScan: async (id) => {
        await deleteScan(id);
        set((s) => ({ scans: s.scans.filter((x) => x.id !== id) }));
      },

      loadScanHistory: async () => {
        const scanHistory = await fetchScanImportHistory();
        set({ scanHistory });
      },

      removeScanSnapshot: async (id) => {
        // Supprime aussi les scans de cet import (cascade, voir supabaseService) — si
        // c'était l'import actuel, `scans` doit être rechargé (il pointera désormais
        // sur le nouvel import le plus récent, ou restera vide s'il n'y en a plus).
        const wasCurrent = get().scans.some((s) => s.importId === id);
        await deleteScanImportSnapshot(id);
        set((s) => ({ scanHistory: s.scanHistory.filter((h) => h.id !== id) }));
        if (wasCurrent) await get().loadScans();
      },

      clearAllScans: async () => {
        await clearScans();
        set({ scans: [] });
      },

      recordScanSnapshot: async (infos) => {
        const newId = await insertScanImportSnapshot({ fileName: infos?.fileName, byId: get().user?.id ?? null });
        await get().loadScanHistory();
        return newId;
      },
    }),
    {
      name: 'gss-app-storage', // clé localStorage — conserve uniquement la session
      storage: createJSONStorage(() => localStorage),
      // On ne persiste QUE l'utilisateur connecté. Les listes (situations,
      // employés, véhicules...) étaient réécrites en entier dans localStorage
      // à chaque action, ce qui dépasse le quota de stockage du navigateur sur
      // certains téléphones ("The quota has been exceeded") — et c'était de
      // toute façon inutile : onRehydrateStorage recharge tout depuis Supabase
      // au démarrage, avec ou sans cache local.
      partialize: (state) => ({
        user: state.user,
      }),
      // Après un refresh : on garde la session (pas de retour forcé au login),
      // puis on resynchronise avec Supabase en tâche de fond.
      onRehydrateStorage: () => (state) => {
        if (state?.user) {
          verifierSuperadmin(state.user.id);
          state.loadAll();
          if (state.user.role === 'admin') {
            state.loadEmployees();
            state.loadVehicles();
            state.loadMateriels();
            state.loadDirectorSignature(); // ← nouveau

          }
        }
      },
    },
  ),
);