// Lecture des fiches GSS pour répondre au « Suivi quotidien » : fiches des FGP du fichier (tous
// statuts, avec ou sans OT) et leurs passages « non fait » (fiche actuelle + clôtures archivées au
// renvoi). L'équipe n'est pas recopiée : elle n'apparaît pas dans la réponse.
import { supabase } from './supabase';
import { cleFgp } from '@/utils/dechargesImport';
import type { FicheGss, PassageNonFait } from '@/utils/suiviQuotidien';

const VUE = 'situations_detail';

/** Écritures possibles d'un FGP dans la base (« 52531 » est enregistré « 052531 ») */
function variantes(fgp: string): string[] {
  const c = fgp.replace(/\D/g, '');
  const s = c.replace(/^0+/, '');
  return [...new Set([fgp.trim(), c, s, s.padStart(6, '0'), `FGP ${c}`])].filter(Boolean);
}

export interface DonneesGss {
  fiches: Map<string, FicheGss[]>; // par cleFgp
  passages: PassageNonFait[];
  /** false : table decharges_importees absente (exécuter supabase_decharges_importees.sql) */
  dechargesLues: boolean;
}

export async function donneesSuivi(fgps: string[]): Promise<DonneesGss> {
  const toutes = [...new Set(fgps.flatMap(variantes))];
  const fiches = new Map<string, FicheGss[]>();
  const vues = new Set<string>();
  for (let i = 0; i < toutes.length; i += 200) {
    const { data, error } = await supabase
      .from(VUE)
      .select('*')
      .in('fgp', toutes.slice(i, i + 200))
      .limit(5000);
    if (error) throw new Error(error.message || 'Lecture des fiches impossible');
    for (const r of data ?? []) {
      if (vues.has(r.id as string)) continue;
      vues.add(r.id as string);
      const status = String(r.status ?? '');
      const traiteLe = (r.traite_le as string) ?? (status === 'ok' || status === 'non_ok' ? ((r.updated_at as string) ?? null) : null);
      const f: FicheGss = {
        id: r.id as string,
        fgp: String(r.fgp ?? ''),
        numeroOt: (r.numero_ot as string) ?? '',
        nature: r.nature === 'derangement' ? 'derangement' : r.nature === 'installation' ? 'installation' : '',
        status,
        motif: (r.motif_cloture as string) ?? '',
        dateMessage: (r.date_message as string) || (r.date_recu as string) || (r.date_depo as string) || null,
        dateProgramme: (r.date_programme as string) ?? null,
        traiteLe,
        // mise en service : date du fichier GPTO si elle existe, sinon le jour où la fiche a été faite
        miseEnService: status === 'ok' ? ((r.date_mise_en_service as string) || traiteLe) : null,
        // décharge : seulement d'après le fichier importé (la case cochée par le technicien ne compte pas)
        decharge: null,
        creeLe: (r.created_at as string) ?? null,
      };
      const k = cleFgp(f.fgp);
      fiches.set(k, [...(fiches.get(k) ?? []), f]);
    }
  }

  // passages « non fait » : la fiche si elle est encore « non faite », et les clôtures archivées au renvoi
  const passages: PassageNonFait[] = [];
  for (const l of fiches.values())
    for (const f of l) if (f.status === 'non_ok') passages.push({ situationId: f.id, motif: f.motif, le: f.traiteLe });
  const ids = [...vues];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from('historique_clotures_detail')
      .select('situation_id, statut, motif_cloture, traite_le, renvoye_le')
      .in('situation_id', ids.slice(i, i + 200));
    if (error) break; // historique pas installé : seulement l'état actuel
    for (const r of data ?? [])
      if (r.statut === 'non_ok')
        passages.push({ situationId: r.situation_id as string, motif: (r.motif_cloture as string) ?? '', le: (r.traite_le as string) ?? (r.renvoye_le as string) ?? null });
  }
  // décharges confirmées par un fichier importé : « oui » ; fiche faite sans trace d'import : « non »
  const importees = new Set<string>();
  let dechargesLues = true;
  for (let i = 0; i < ids.length && dechargesLues; i += 200) {
    const { data, error } = await supabase.from('decharges_importees').select('situation_id').in('situation_id', ids.slice(i, i + 200));
    if (error) dechargesLues = false;
    else (data ?? []).forEach((r) => importees.add(r.situation_id as string));
  }
  if (dechargesLues) for (const l of fiches.values()) for (const f of l) if (f.status === 'ok') f.decharge = importees.has(f.id);
  return { fiches, passages, dechargesLues };
}
