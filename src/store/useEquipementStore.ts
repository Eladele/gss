import { create } from 'zustand';
import type { EquipementIncident, Materiel, ResolutionIncident, Vehicle } from '@/types';
import { cloturerIncident, createIncident, deleteIncident, fetchIncidents, type NewIncident } from '@/lib/equipementService';
import { useAppStore } from '@/store/useAppStore';
import { ETAT_MATERIEL_INCIDENT, STATUT_VEHICULE_INCIDENT } from '@/utils/tracabilite';

// Incidents véhicule / matériel : chaque déclaration et chaque retour mettent aussi
// à jour le statut du véhicule ou l'état du matériel.

interface EquipementState {
  incidents: EquipementIncident[];
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  declarer: (i: NewIncident) => Promise<void>;
  cloturer: (incident: EquipementIncident, c: { dateFin: string; resolution: ResolutionIncident; cout: number; notes: string }) => Promise<void>;
  supprimer: (id: string) => Promise<void>;
}

const isoDe = (d: string) => new Date(`${d}T08:00:00`).toISOString();

// updateVehicle / updateMateriel réécrivent équipe et chauffeur : on envoie toujours la fiche complète
async function majVehicule(id: string, patch: Partial<Vehicle>) {
  const app = useAppStore.getState();
  const v = app.vehicles.find((x) => x.id === id);
  if (v) await app.editVehicle(id, { ...v, ...patch });
}
async function majMateriel(id: string, patch: Partial<Materiel>) {
  const app = useAppStore.getState();
  const m = app.materiels.find((x) => x.id === id);
  if (m) await app.editMateriel(id, { ...m, ...patch });
}

export const useEquipementStore = create<EquipementState>()((set, get) => ({
  incidents: [],
  loaded: false,
  error: null,

  load: async () => {
    try {
      set({ incidents: await fetchIncidents(), loaded: true, error: null });
    } catch (e) {
      set({ loaded: true, error: e instanceof Error ? e.message : 'Chargement impossible' });
    }
  },

  declarer: async (i) => {
    const created = await createIncident(i);
    set((s) => ({ incidents: [created, ...s.incidents] }));
    if (i.vehiculeId) {
      await majVehicule(i.vehiculeId, { statut: STATUT_VEHICULE_INCIDENT[i.type], statutDepuis: isoDe(i.dateDebut) });
    } else if (i.materielId) {
      const m = useAppStore.getState().materiels.find((x) => x.id === i.materielId);
      // toute la ligne est touchée (ex. une cliveuse) : l'état suit ; sinon l'inventaire compte les pièces indisponibles
      if (m && i.quantite >= m.quantite) await majMateriel(m.id, { etat: ETAT_MATERIEL_INCIDENT[i.type] });
    }
  },

  cloturer: async (incident, c) => {
    await cloturerIncident(incident.id, c);
    set((s) => ({ incidents: s.incidents.map((x) => (x.id === incident.id ? { ...x, ...c } : x)) }));
    const autresOuverts = get().incidents.some(
      (x) => x.id !== incident.id && !x.dateFin && (x.vehiculeId ?? x.materielId) === (incident.vehiculeId ?? incident.materielId),
    );
    const revient = c.resolution === 'repare' || c.resolution === 'retrouve';

    if (incident.vehiculeId) {
      // réparé / retrouvé → de nouveau actif ; remplacé / perdu → reste hors du parc (statut conservé)
      if (revient && !autresOuverts) await majVehicule(incident.vehiculeId, { statut: 'active', statutDepuis: isoDe(c.dateFin) });
      return;
    }
    const m = useAppStore.getState().materiels.find((x) => x.id === incident.materielId);
    if (!m) return;
    if (c.resolution === 'abandonne') {
      // perdu sans remplacement : la quantité diminue
      const quantite = Math.max(0, m.quantite - incident.quantite);
      await majMateriel(m.id, quantite > 0 && !autresOuverts ? { quantite, etat: 'bon' } : { quantite });
    } else if (!autresOuverts && m.etat !== 'bon' && m.etat !== 'neuf') {
      await majMateriel(m.id, { etat: c.resolution === 'remplace' ? 'neuf' : 'bon' });
    }
  },

  supprimer: async (id) => {
    await deleteIncident(id);
    set((s) => ({ incidents: s.incidents.filter((x) => x.id !== id) }));
  },
}));
