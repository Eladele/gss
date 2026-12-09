// Décharges importées depuis le fichier Excel des interventions FTTH (surveillance des équipes).
import { supabase } from './supabase';
import { fetchFichesParIds } from './programmeService';
import { cleFgp, type AliasTechniciens } from '@/utils/dechargesImport';
import type { ProgrammeOT } from '@/types';

const VUE = 'situations_detail';
const TABLE = 'situations';
const CLE_ALIAS = 'decharges_techniciens';
const CLE_DERNIER = 'decharges_dernier_import';

/** Écritures possibles d'un FGP dans la base (« 52531 » est enregistré « 052531 ») */
function variantes(fgp: string): string[] {
  const c = fgp.replace(/\D/g, '');
  const s = c.replace(/^0+/, '');
  return [...new Set([c, s, s.padStart(6, '0'), `FGP ${c}`])].filter(Boolean);
}

/** Fiches OT (tous statuts) de ces FGP, indexées par cleFgp */
export async function fichesParFgp(fgps: string[]): Promise<Map<string, ProgrammeOT[]>> {
  const toutes = [...new Set(fgps.flatMap(variantes))];
  const ids = new Set<string>();
  for (let i = 0; i < toutes.length; i += 250) {
    const { data, error } = await supabase.from(VUE).select('id').not('numero_ot', 'is', null).in('fgp', toutes.slice(i, i + 250));
    if (error) throw new Error(error.message || 'Recherche des fiches impossible');
    (data ?? []).forEach((r) => ids.add(r.id as string));
  }
  const fiches = ids.size ? await fetchFichesParIds([...ids]) : [];
  const out = new Map<string, ProgrammeOT[]>();
  for (const o of fiches) {
    const k = cleFgp(o.fgp);
    out.set(k, [...(out.get(k) ?? []), o]);
  }
  return out;
}

/** Marque ces fiches faites « Déchargé » (par paquets) ; renvoie le nombre mis à jour */
export async function marquerDecharges(ids: string[]): Promise<number> {
  let n = 0;
  const le = new Date().toISOString();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from(TABLE)
      .update({ decharge: true, updated_at: le })
      .in('id', ids.slice(i, i + 200))
      .eq('status', 'ok')
      .select('id');
    if (error) throw new Error(error.message || 'Mise à jour des décharges impossible');
    n += data?.length ?? 0;
  }
  return n;
}

const lire = (v: unknown): Record<string, unknown> => {
  if (!v) return {};
  if (typeof v === 'object') return v as Record<string, unknown>;
  try {
    const o = JSON.parse(String(v));
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
};

/** Techniciens déjà reliés à une équipe (nom nettoyé → équipe) */
export async function fetchAliasTechniciens(): Promise<AliasTechniciens> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', CLE_ALIAS).maybeSingle();
  const o = lire(data?.value);
  const out: AliasTechniciens = {};
  for (const [k, v] of Object.entries(o)) if (typeof v === 'string' && v) out[k] = v;
  return out;
}

export async function enregistrerAliasTechniciens(alias: AliasTechniciens): Promise<void> {
  const { error } = await supabase.from('app_settings').upsert({ key: CLE_ALIAS, value: JSON.stringify(alias) }, { onConflict: 'key' });
  if (error) throw new Error(error.message || 'Enregistrement des techniciens impossible');
}

export interface DernierImportDecharges {
  le: string;
  parNom: string;
  fichier: string;
  dechargees: number;
  du: string;
  au: string;
}

export async function fetchDernierImportDecharges(): Promise<DernierImportDecharges | null> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', CLE_DERNIER).maybeSingle();
  const o = lire(data?.value);
  return typeof o.le === 'string' ? (o as unknown as DernierImportDecharges) : null;
}

export async function enregistrerDernierImport(d: DernierImportDecharges): Promise<void> {
  await supabase.from('app_settings').upsert({ key: CLE_DERNIER, value: JSON.stringify(d) }, { onConflict: 'key' });
}
