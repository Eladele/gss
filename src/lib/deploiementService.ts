// Déploiement : design de la zone, câbles (chemin, longueurs, pose) et journal d'avancement.
// Tables : chantiers.design, chantier_cables, chantier_avancement (supabase_deploiement_design.sql).
import { supabase } from './supabase';
import type { Chantier } from '@/types';
import {
  poteauxAPoser,
  totauxCables,
  totauxJournal,
  type CableSegment,
  type DesignZone,
  type JourAvancement,
} from '@/utils/designZone';

const erreur = (e: { message?: string; code?: string } | null, defaut: string) => {
  if (e?.code === '42P01' || /does not exist|schema cache/i.test(e?.message ?? ''))
    return new Error('Tables du déploiement absentes : exécutez supabase_deploiement_design.sql dans Supabase.');
  return new Error(e?.message || defaut);
};
const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const nOuNull = (v: unknown) => (v == null || v === '' ? null : Number(v));

// ─── Design ──────────────────────────────────────────────────────────────────
export async function fetchDesign(chantierId: string): Promise<DesignZone | null> {
  const { data, error } = await supabase.from('chantiers').select('design').eq('id', chantierId).maybeSingle();
  if (error) throw erreur(error, 'Lecture du design impossible');
  const d = data?.design;
  return d && typeof d === 'object' ? (d as DesignZone) : null;
}

/**
 * Enregistre le design et remplace les câbles du chantier ; les « prévus » du chantier
 * (poteaux sans D1, boîtiers, mètres de câble) sont mis à jour. Renvoie les champs changés.
 */
export async function enregistrerDesign(chantierId: string, design: DesignZone, cables: CableSegment[]): Promise<Partial<Chantier>> {
  const t = totauxCables(cables);
  const w = design.workload;
  const prevus: Partial<Chantier> = {
    poteauxPrevus: poteauxAPoser(w),
    xBoxPrevus: w.xBox,
    hubBoxPrevus: w.hubBox,
    subBoxPrevus: w.subBox,
    endBoxPrevus: w.endBox,
    cableMpoPrevuM: t.mpoPrevuM,
    cableDistributionPrevuM: t.distributionPrevueM,
  };
  const { error } = await supabase
    .from('chantiers')
    .update({
      design,
      poteaux_prevus: prevus.poteauxPrevus,
      x_box_prevus: prevus.xBoxPrevus,
      hub_box_prevus: prevus.hubBoxPrevus,
      sub_box_prevus: prevus.subBoxPrevus,
      end_box_prevus: prevus.endBoxPrevus,
      cable_mpo_prevu_m: prevus.cableMpoPrevuM,
      cable_distribution_prevu_m: prevus.cableDistributionPrevuM,
      updated_at: new Date().toISOString(),
    })
    .eq('id', chantierId);
  if (error) throw erreur(error, 'Enregistrement du design impossible');

  // câbles : remplacés en entier (l'état « posé » des câbles du même chemin est gardé)
  const anciens = await fetchCables(chantierId);
  const poses = new Map(anciens.filter((c) => c.pose).map((c) => [`${c.nature}|${c.depuis}|${c.vers}|${c.ordre}`, c.poseLe]));
  const del = await supabase.from('chantier_cables').delete().eq('chantier_id', chantierId);
  if (del.error) throw erreur(del.error, 'Remplacement des câbles impossible');
  const lignes = cables.map((c) => {
    const k = `${c.nature}|${c.depuis}|${c.vers}|${c.ordre}`;
    return {
      chantier_id: chantierId,
      nature: c.nature,
      hub: c.hub,
      splitter: c.splitter,
      port: c.port,
      ordre: c.ordre,
      depuis: c.depuis,
      vers: c.vers,
      mesure_m: c.mesureM,
      cable_m: c.cableM,
      pose: c.pose || poses.has(k),
      pose_le: c.poseLe ?? poses.get(k) ?? null,
      note: c.note || null,
    };
  });
  for (let i = 0; i < lignes.length; i += 500) {
    const { error: e } = await supabase.from('chantier_cables').insert(lignes.slice(i, i + 500));
    if (e) throw erreur(e, 'Enregistrement des câbles impossible');
  }
  return prevus;
}

// ─── Câbles ──────────────────────────────────────────────────────────────────
export async function fetchCables(chantierId: string): Promise<CableSegment[]> {
  const { data, error } = await supabase
    .from('chantier_cables')
    .select('id, nature, hub, splitter, port, ordre, depuis, vers, mesure_m, cable_m, pose, pose_le, note')
    .eq('chantier_id', chantierId)
    .order('nature', { ascending: false }) // mpo puis distribution
    .order('hub')
    .order('splitter')
    .order('port')
    .order('ordre');
  if (error) throw erreur(error, 'Lecture des câbles impossible');
  return (data ?? []).map((r) => ({
    id: r.id,
    nature: r.nature === 'mpo' ? 'mpo' : 'distribution',
    hub: r.hub,
    splitter: r.splitter,
    port: r.port,
    ordre: r.ordre,
    depuis: r.depuis,
    vers: r.vers,
    mesureM: nOuNull(r.mesure_m),
    cableM: nOuNull(r.cable_m),
    pose: !!r.pose,
    poseLe: r.pose_le ?? null,
    note: r.note ?? '',
  }));
}

/** Marque des câbles posés (avec la date) ou non posés */
export async function marquerCablesPoses(ids: string[], pose: boolean, jour: string | null): Promise<void> {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase
      .from('chantier_cables')
      .update({ pose, pose_le: pose ? jour : null, updated_at: new Date().toISOString() })
      .in('id', ids.slice(i, i + 200));
    if (error) throw erreur(error, 'Mise à jour des câbles impossible');
  }
}

export async function modifierCable(id: string, c: Pick<CableSegment, 'mesureM' | 'cableM' | 'note'>): Promise<void> {
  const { error } = await supabase
    .from('chantier_cables')
    .update({ mesure_m: c.mesureM, cable_m: c.cableM, note: c.note || null, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw erreur(error, 'Modification du câble impossible');
}

// ─── Journal d'avancement ────────────────────────────────────────────────────
const versJour = (r: Record<string, unknown>): JourAvancement => ({
  id: r.id as string,
  jour: String(r.jour).slice(0, 10),
  poteaux: n(r.poteaux),
  xBox: n(r.x_box),
  hubBox: n(r.hub_box),
  subBox: n(r.sub_box),
  endBox: n(r.end_box),
  cableMpoM: n(r.cable_mpo_m),
  cableDistributionM: n(r.cable_distribution_m),
  scan: n(r.scan),
  note: (r.note as string) ?? '',
});
const versBase = (chantierId: string, j: JourAvancement, par?: string) => ({
  chantier_id: chantierId,
  jour: j.jour,
  poteaux: n(j.poteaux),
  x_box: n(j.xBox),
  hub_box: n(j.hubBox),
  sub_box: n(j.subBox),
  end_box: n(j.endBox),
  cable_mpo_m: n(j.cableMpoM),
  cable_distribution_m: n(j.cableDistributionM),
  scan: n(j.scan),
  note: j.note || null,
  saisi_par: par ?? null,
  updated_at: new Date().toISOString(),
});

export async function fetchJournal(chantierId: string): Promise<JourAvancement[]> {
  const { data, error } = await supabase
    .from('chantier_avancement')
    .select('id, jour, poteaux, x_box, hub_box, sub_box, end_box, cable_mpo_m, cable_distribution_m, scan, note')
    .eq('chantier_id', chantierId)
    .order('jour');
  if (error) throw erreur(error, 'Lecture du journal impossible');
  return (data ?? []).map(versJour);
}

/** Enregistre des jours (un jour déjà saisi est remplacé) puis recalcule les totaux posés */
export async function enregistrerJours(chantierId: string, jours: JourAvancement[], par?: string): Promise<Partial<Chantier>> {
  if (jours.length) {
    const { error } = await supabase
      .from('chantier_avancement')
      .upsert(jours.map((j) => versBase(chantierId, j, par)), { onConflict: 'chantier_id,jour' });
    if (error) throw erreur(error, 'Enregistrement du journal impossible');
  }
  return recalculerPoses(chantierId);
}

export async function supprimerJour(chantierId: string, id: string): Promise<Partial<Chantier>> {
  const { error } = await supabase.from('chantier_avancement').delete().eq('id', id);
  if (error) throw erreur(error, 'Suppression impossible');
  return recalculerPoses(chantierId);
}

/** Totaux « posés » du chantier = somme du journal */
export async function recalculerPoses(chantierId: string): Promise<Partial<Chantier>> {
  const t = totauxJournal(await fetchJournal(chantierId));
  const poses: Partial<Chantier> = {
    poteauxPoses: t.poteaux,
    xBoxPoses: t.xBox,
    hubBoxPoses: t.hubBox,
    subBoxPoses: t.subBox,
    endBoxPoses: t.endBox,
    cableMpoPoseM: t.cableMpoM,
    cableDistributionPoseM: t.cableDistributionM,
  };
  const { error } = await supabase
    .from('chantiers')
    .update({
      poteaux_poses: t.poteaux,
      x_box_poses: t.xBox,
      hub_box_poses: t.hubBox,
      sub_box_poses: t.subBox,
      end_box_poses: t.endBox,
      cable_mpo_pose_m: t.cableMpoM,
      cable_distribution_pose_m: t.cableDistributionM,
      updated_at: new Date().toISOString(),
    })
    .eq('id', chantierId);
  if (error) throw erreur(error, 'Mise à jour des totaux impossible');
  return poses;
}
