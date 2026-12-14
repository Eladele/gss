import type { EquipementIncident, ResolutionIncident, TypeIncident } from '@/types';
import { supabase } from './supabase';

// Historique des incidents véhicule / matériel (table equipement_incidents,
// bd/supabase/supabase_tracabilite_equipements.sql).

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
function mapIncident(r: any): EquipementIncident {
  return {
    id: r.id,
    vehiculeId: r.vehicule_id ?? null,
    materielId: r.materiel_id ?? null,
    teamId: r.team_id ?? null,
    type: r.type,
    quantite: Number(r.quantite) || 1,
    dateDebut: r.date_debut,
    dateFin: r.date_fin ?? null,
    resolution: r.resolution ?? null,
    cout: Number(r.cout) || 0,
    notes: r.notes ?? '',
    creePar: r.cree_par ?? '',
    createdAt: r.created_at,
  };
}

function dbError(error: { code?: string; message?: string } | null, fallback: string): Error {
  if (error?.code === '42P01' || error?.code === 'PGRST205')
    return new Error('Le suivi des incidents n’est pas encore installé (exécuter supabase_tracabilite_equipements.sql).');
  return new Error(error?.message || fallback);
}

/** Tous les incidents ; [] si la table n'existe pas encore (l'appli continue sans historique) */
export async function fetchIncidents(): Promise<EquipementIncident[]> {
  const { data, error } = await supabase.from('equipement_incidents').select('*').order('date_debut', { ascending: false });
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return [];
    throw dbError(error, 'Chargement des incidents impossible');
  }
  return (data ?? []).map(mapIncident);
}

export interface NewIncident {
  vehiculeId?: string | null;
  materielId?: string | null;
  teamId: string | null;
  type: TypeIncident;
  quantite: number;
  dateDebut: string;
  notes: string;
  creePar: string;
}

export async function createIncident(i: NewIncident): Promise<EquipementIncident> {
  const { data, error } = await supabase
    .from('equipement_incidents')
    .insert({
      vehicule_id: i.vehiculeId || null,
      materiel_id: i.materielId || null,
      team_id: i.teamId || null,
      type: i.type,
      quantite: Math.max(1, Math.round(i.quantite)),
      date_debut: i.dateDebut,
      notes: i.notes,
      cree_par: i.creePar,
    })
    .select()
    .single();
  if (error) throw dbError(error, 'Enregistrement de l’incident impossible');
  return mapIncident(data);
}

/** Clôture : date de retour (ou d'achat du remplaçant), résolution et coût hors caisse */
export async function cloturerIncident(
  id: string,
  c: { dateFin: string; resolution: ResolutionIncident; cout: number; notes: string },
): Promise<void> {
  const { error } = await supabase
    .from('equipement_incidents')
    .update({ date_fin: c.dateFin, resolution: c.resolution, cout: Math.round(c.cout) || 0, notes: c.notes })
    .eq('id', id);
  if (error) throw dbError(error, 'Clôture de l’incident impossible');
}

export async function deleteIncident(id: string): Promise<void> {
  const { error } = await supabase.from('equipement_incidents').delete().eq('id', id);
  if (error) throw dbError(error, 'Suppression impossible');
}
