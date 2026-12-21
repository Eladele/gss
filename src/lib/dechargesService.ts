// Décharges importées depuis le fichier Excel des interventions FTTH (surveillance des équipes).
import { supabase } from './supabase';
import { fetchFichesParIds } from './programmeService';
import { FENETRE, cleFgp, motsClient, type AliasTechniciens } from '@/utils/dechargesImport';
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

/**
 * Fiches OT de la période (clôturées ou remises entre du − 3 j et au + 10 j) dont le nom du client
 * partage un mot avec un client du fichier : de quoi retrouver une fiche par le nom du client
 * quand le FGP est introuvable, illisible ou d'un autre type.
 */
export async function fichesParClients(clients: string[], du: string, au: string): Promise<ProgrammeOT[]> {
  const motsFichier = new Set(clients.flatMap(motsClient));
  if (!motsFichier.size || !du || !au) return [];
  const jour = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const d1 = jour(du, -FENETRE.avant - 1);
  const d2 = jour(au, FENETRE.apres + 1);
  const ids: string[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(VUE)
      .select('id, client_nom')
      .not('numero_ot', 'is', null)
      .or(`and(traite_le.gte.${d1},traite_le.lte.${d2}),and(assigne_le.gte.${d1},assigne_le.lte.${d2})`)
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message || 'Recherche des clients impossible');
    for (const r of data ?? []) if (motsClient(String(r.client_nom ?? '')).some((m) => motsFichier.has(m))) ids.push(r.id as string);
    if ((data ?? []).length < PAGE) break;
  }
  return ids.length ? fetchFichesParIds([...new Set(ids)]) : [];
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

/**
 * Garde la trace des fiches retrouvées dans le fichier importé (table decharges_importees) : seule
 * cette trace compte comme décharge dans le suivi quotidien, pas la case cochée par le technicien.
 */
export async function enregistrerDechargesImportees(lignes: { id: string; date: string | null }[], fichier: string): Promise<void> {
  const le = new Date().toISOString();
  const vues = new Set<string>();
  const rows = lignes
    .filter((l) => l.id && !vues.has(l.id) && vues.add(l.id))
    .map((l) => ({ situation_id: l.id, importe_le: le, fichier, date_intervention: l.date ? l.date.slice(0, 10) : null }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from('decharges_importees').upsert(rows.slice(i, i + 200), { onConflict: 'situation_id' });
    if (error)
      throw new Error(
        error.code === '42P01' || /decharges_importees/.test(error.message ?? '')
          ? 'Table des décharges importées absente : exécuter supabase_decharges_importees.sql'
          : error.message || 'Enregistrement des décharges importées impossible',
      );
  }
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
