import type { CaisseOperation, Equipe, EquipementIncident, Materiel, ResolutionIncident, TypeIncident, Vehicle } from '@/types';

export const INCIDENT_LABELS: Record<TypeIncident, string> = {
  reparation: 'À réparer',
  hors_service: 'Hors service',
  disparu: 'Disparu / perdu',
};
export const INCIDENT_STYLES: Record<TypeIncident, string> = {
  reparation: 'bg-amber-100 text-amber-700',
  hors_service: 'bg-red-100 text-red-700',
  disparu: 'bg-purple-100 text-purple-700',
};
export const RESOLUTION_LABELS: Record<ResolutionIncident, string> = {
  repare: 'Réparé — retourné à l’équipe',
  retrouve: 'Retrouvé — retourné à l’équipe',
  remplace: 'Remplacé — nouveau acheté',
  abandonne: 'Perdu définitivement / mis au rebut',
};

/** Statut véhicule / état matériel pendant l'incident */
export const STATUT_VEHICULE_INCIDENT = { reparation: 'maintenance', hors_service: 'hors_service', disparu: 'disparu' } as const;
export const ETAT_MATERIEL_INCIDENT = { reparation: 'a_reparer', hors_service: 'hors_service', disparu: 'disparu' } as const;

export const todayISO = () => new Date().toISOString().slice(0, 10);

/** Nombre de jours d'indisponibilité (jusqu'à aujourd'hui si l'incident est ouvert) */
export function dureeJours(i: Pick<EquipementIncident, 'dateDebut' | 'dateFin'>): number {
  const fin = i.dateFin ? new Date(i.dateFin) : new Date(todayISO());
  return Math.max(0, Math.round((fin.getTime() - new Date(i.dateDebut).getTime()) / 86400000));
}

export const frDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');

/** Dépense qui compte dans les totaux : dépense validée */
export const depenseComptee = (o: CaisseOperation) => o.type === 'depense' && o.statut === 'validee';

export const teamIdDe = (equipes: Equipe[], nom?: string | null) => (nom ? (equipes.find((e) => e.name === nom)?.id ?? null) : null);

/** Équipe à qui imputer une dépense : celle enregistrée sur la dépense, sinon l'équipe actuelle de l'équipement */
export function equipeDeDepense(o: CaisseOperation, vehicles: Vehicle[], materiels: Materiel[], equipes: Equipe[]): string | null {
  if (o.teamId) return o.teamId;
  if (o.vehiculeId) return teamIdDe(equipes, vehicles.find((v) => v.id === o.vehiculeId)?.equipeNom);
  if (o.materielId) return teamIdDe(equipes, materiels.find((m) => m.id === o.materielId)?.equipeNom);
  return null;
}

/** Total des dépenses de caisse validées + coûts hors caisse des incidents, par id d'équipement */
export function totauxParEquipement(ops: CaisseOperation[], incidents: EquipementIncident[]) {
  const caisse = new Map<string, number>();
  const horsCaisse = new Map<string, number>();
  const add = (m: Map<string, number>, k: string | null, n: number) => {
    if (k) m.set(k, (m.get(k) ?? 0) + n);
  };
  for (const o of ops) {
    if (!depenseComptee(o)) continue;
    add(caisse, o.vehiculeId, o.montant);
    add(caisse, o.materielId, o.montant);
  }
  for (const i of incidents) add(horsCaisse, i.vehiculeId ?? i.materielId, i.cout);
  const total = (id: string) => (caisse.get(id) ?? 0) + (horsCaisse.get(id) ?? 0);
  return { caisse, horsCaisse, total };
}

/** Incident encore ouvert d'un équipement (le plus récent) */
export const incidentsOuverts = (incidents: EquipementIncident[], id: string) =>
  incidents.filter((i) => !i.dateFin && (i.vehiculeId === id || i.materielId === id));

/** Quantité indisponible (incidents ouverts) d'une ligne de matériel */
export const qteIndisponible = (incidents: EquipementIncident[], materielId: string) =>
  incidentsOuverts(incidents, materielId).reduce((s, i) => s + i.quantite, 0);
