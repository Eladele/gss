// Entreprises clientes (console du super-administrateur).
//
// Chaque entreprise a SON projet Supabase (données séparées). La liste des entreprises (l'annuaire)
// est rangée dans la base du fournisseur (table « entreprises », annuaire/annuaire.sql) avec le CODE
// que les employés tapent dans l'application mobile, l'adresse et la clé publique (anon) de leur base,
// et la version minimale de l'application. La console s'y connecte pour lire leurs chiffres, modifier
// leur personnalisation et suspendre / rétablir leur accès.
//
// La table n'est plus lisible avec la clé anon : tout passe par l'Edge Function « console » de la base
// GSS, qui vérifie le mot de passe du super-administrateur (redemandé à l'ouverture de la page, gardé
// en mémoire seulement).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { ABONNEMENT_DEFAUT, enregistrerAbonnement, lireMarque, MARQUE_DEFAUT, type Abonnement, type Marque } from './marque';

export type StatutEntreprise = 'essai' | 'actif' | 'suspendu';

export interface Entreprise {
  id: string;
  nom: string;
  slug: string;
  /** code tapé dans l'application mobile (MAJUSCULES, chiffres, tirets) — topic FCM « entreprise_<code> » */
  code: string;
  siteUrl: string;
  supabaseUrl: string;
  supabaseCle: string; // clé publique « anon » du projet Supabase de l'entreprise
  /** version minimale de l'application mobile ('' = aucune) */
  versionMin: string;
  /** page de téléchargement de la nouvelle version, affichée par le mobile trop ancien */
  lienMaj: string;
  logoUrl: string;
  contactNom: string;
  contactTelephone: string;
  contactEmail: string;
  statut: StatutEntreprise;
  debut: string | null;
  fin: string | null;
  notes: string;
  createdAt: string;
}

export const ENTREPRISE_VIDE: Omit<Entreprise, 'id' | 'createdAt'> = {
  nom: '',
  slug: '',
  code: '',
  siteUrl: '',
  supabaseUrl: '',
  supabaseCle: '',
  versionMin: '',
  lienMaj: '',
  logoUrl: '',
  contactNom: '',
  contactTelephone: '',
  contactEmail: '',
  statut: 'essai',
  debut: new Date().toISOString().slice(0, 10),
  fin: null,
  notes: '',
};

export type NiveauAnnonce = 'info' | 'important' | 'urgent';

/** Message du fournisseur : à une entreprise (entrepriseId) ou à toutes (null) */
export interface Annonce {
  id: string;
  entrepriseId: string | null;
  titre: string;
  message: string;
  niveau: NiveauAnnonce;
  debut: string;
  fin: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const versEntreprise = (r: any): Entreprise => ({
  id: r.id,
  nom: r.nom ?? '',
  slug: r.slug ?? '',
  code: r.code ?? '',
  siteUrl: r.site_url ?? '',
  supabaseUrl: r.supabase_url ?? '',
  supabaseCle: r.supabase_cle ?? '',
  versionMin: r.version_min ?? '',
  lienMaj: r.lien_maj ?? '',
  logoUrl: r.logo_url ?? '',
  contactNom: r.contact_nom ?? '',
  contactTelephone: r.contact_telephone ?? '',
  contactEmail: r.contact_email ?? '',
  statut: r.statut === 'actif' || r.statut === 'suspendu' ? r.statut : 'essai',
  debut: r.debut ?? null,
  fin: r.fin ?? null,
  notes: r.notes ?? '',
  createdAt: r.created_at,
});
const versAnnonce = (r: any): Annonce => ({
  id: r.id,
  entrepriseId: r.entreprise_id ?? null,
  titre: r.titre ?? '',
  message: r.message ?? '',
  niveau: r.niveau === 'important' || r.niveau === 'urgent' ? r.niveau : 'info',
  debut: r.debut,
  fin: r.fin ?? null,
});
/* eslint-enable @typescript-eslint/no-explicit-any */

export const slugDe = (nom: string) =>
  nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

/** Code entreprise proposé à partir du nom (même règle que la base) : « Télécom Oran » → « TELECOM-ORAN » */
export const codeDe = (texte: string) => slugDe(texte).toUpperCase().slice(0, 30);
export const CODE_VALIDE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;

// ─── Console (Edge Function « console » de la base GSS) ──────────────────────

let identifiants: { nom: string; mdp: string } | null = null;

/** La page a déjà été ouverte avec le mot de passe (gardé en mémoire jusqu'au rechargement) */
export const consoleOuverte = () => identifiants != null;

async function appelConsole<T>(action: string, extra: Record<string, unknown> = {}, auth = identifiants): Promise<T> {
  if (!auth) throw new Error('Confirmez votre mot de passe pour ouvrir la console.');
  const { data, error } = await supabase.functions.invoke('console', { body: { auth, action, ...extra } });
  if (error) {
    const message = await messageFonction(error, 'Console indisponible');
    if (/Fonction « installation »/.test(message)) throw new Error('Fonction « console » non déployée sur la base GSS (supabase functions deploy console --no-verify-jwt).');
    throw new Error(message);
  }
  return data as T;
}

/** Vérifie le mot de passe du super-administrateur et le garde en mémoire */
export async function ouvrirConsole(nom: string, mdp: string): Promise<void> {
  await appelConsole('verifier', {}, { nom, mdp });
  identifiants = { nom, mdp };
}

export function fermerConsole() {
  identifiants = null;
}

export async function fetchConsole(): Promise<{ entreprises: Entreprise[]; annonces: Annonce[] }> {
  const r = await appelConsole<{ entreprises: unknown[]; annonces: unknown[] }>('lister');
  return { entreprises: (r.entreprises ?? []).map(versEntreprise), annonces: (r.annonces ?? []).map(versAnnonce) };
}

export async function fetchEntreprises(): Promise<Entreprise[]> {
  return (await fetchConsole()).entreprises;
}

export async function enregistrerEntreprise(e: Omit<Entreprise, 'id' | 'createdAt'> & { id?: string }): Promise<Entreprise> {
  const r = await appelConsole<{ entreprise: unknown }>('enregistrer', {
    entreprise: {
      id: e.id,
      nom: e.nom.trim(),
      slug: (e.slug || slugDe(e.nom)).trim(),
      code: (e.code || codeDe(e.nom)).trim().toUpperCase(),
      site_url: e.siteUrl.trim(),
      supabase_url: e.supabaseUrl.trim().replace(/\/+$/, ''),
      supabase_cle: e.supabaseCle.trim(),
      version_min: e.versionMin.trim(),
      lien_maj: e.lienMaj.trim(),
      logo_url: e.logoUrl.trim(),
      contact_nom: e.contactNom.trim(),
      contact_telephone: e.contactTelephone.trim(),
      contact_email: e.contactEmail.trim(),
      statut: e.statut,
      debut: e.debut || null,
      fin: e.fin || null,
      notes: e.notes,
    },
  });
  return versEntreprise(r.entreprise);
}

export async function supprimerEntreprise(id: string): Promise<void> {
  await appelConsole('supprimer', { id });
}

/** Enregistre l'annonce ; `pousser` : l'envoie aussi en notification (topic FCM). Renvoie le compte rendu du push. */
export async function enregistrerAnnonce(
  a: Omit<Annonce, 'id' | 'debut'> & { id?: string; debut?: string },
  pousser: boolean,
): Promise<{ annonce: Annonce; push?: string }> {
  const r = await appelConsole<{ annonce: unknown; push?: string }>('annonce_enregistrer', {
    pousser,
    annonce: { id: a.id, entreprise_id: a.entrepriseId, titre: a.titre.trim(), message: a.message.trim(), niveau: a.niveau, debut: a.debut, fin: a.fin },
  });
  return { annonce: versAnnonce(r.annonce), push: r.push };
}

export async function supprimerAnnonce(id: string): Promise<void> {
  await appelConsole('annonce_supprimer', { id });
}

// ─── Connexion à la base d'une entreprise ────────────────────────────────────

const clients = new Map<string, SupabaseClient>();
/** Client Supabase vers la base de l'entreprise (sans session : lecture / réglages seulement) */
export function clientDe(e: Pick<Entreprise, 'supabaseUrl' | 'supabaseCle'>): SupabaseClient | null {
  if (!/^https:\/\/.+/.test(e.supabaseUrl) || e.supabaseCle.length < 20) return null;
  const cle = `${e.supabaseUrl}|${e.supabaseCle}`;
  let c = clients.get(cle);
  if (!c) {
    c = createClient(e.supabaseUrl, e.supabaseCle, { auth: { persistSession: false, autoRefreshToken: false, storageKey: `ent-${cle.length}-${e.supabaseUrl}` } });
    clients.set(cle, c);
  }
  return c;
}

export interface ChiffresEntreprise {
  joignable: boolean;
  erreur?: string;
  marque: Marque;
  abonnement: Abonnement;
  utilisateurs: number | null;
  equipes: number | null;
  situations: number | null;
  ouvertes: number | null;
  ceMois: number | null;
  derniereActivite: string | null;
}

const compter = async (c: SupabaseClient, table: string, filtre?: (q: any) => any): Promise<number | null> => { // eslint-disable-line @typescript-eslint/no-explicit-any
  let q = c.from(table).select('id', { count: 'exact', head: true });
  if (filtre) q = filtre(q);
  const { count, error } = await q;
  return error ? null : (count ?? 0);
};

/** Chiffres d'une entreprise, lus dans sa base (null si la base ne répond pas) */
export async function chiffresEntreprise(e: Entreprise): Promise<ChiffresEntreprise> {
  const vide: ChiffresEntreprise = { joignable: false, marque: MARQUE_DEFAUT, abonnement: ABONNEMENT_DEFAUT, utilisateurs: null, equipes: null, situations: null, ouvertes: null, ceMois: null, derniereActivite: null };
  const c = clientDe(e);
  if (!c) return { ...vide, erreur: 'Adresse ou clé Supabase manquante' };
  const debutMois = new Date();
  debutMois.setDate(1);
  const mois = debutMois.toISOString().slice(0, 10);
  try {
    const [m, utilisateurs, equipes, situations, ouvertes, ceMois, derniere] = await Promise.all([
      lireMarque(c).catch(() => null),
      compter(c, 'profiles'),
      compter(c, 'teams'),
      compter(c, 'situations'),
      compter(c, 'situations', (q) => q.in('status', ['pending', 'in_progress', 'urgent'])),
      compter(c, 'situations', (q) => q.gte('created_at', mois)),
      c.from('situations').select('updated_at').order('updated_at', { ascending: false }).limit(1),
    ]);
    const joignable = utilisateurs != null || situations != null;
    return {
      joignable,
      erreur: joignable ? undefined : 'Base injoignable (adresse, clé ou tables manquantes)',
      marque: m?.marque ?? MARQUE_DEFAUT,
      abonnement: m?.abonnement ?? ABONNEMENT_DEFAUT,
      utilisateurs,
      equipes,
      situations,
      ouvertes,
      ceMois,
      derniereActivite: (derniere.data?.[0] as { updated_at?: string } | undefined)?.updated_at ?? null,
    };
  } catch (err) {
    return { ...vide, erreur: err instanceof Error ? err.message : String(err) };
  }
}

/** Statut du registre → abonnement dans la base de l'entreprise (l'écran « Accès suspendu ») */
export async function pousserAbonnement(e: Entreprise, message = ''): Promise<void> {
  const c = clientDe(e);
  if (!c) throw new Error('Adresse ou clé Supabase manquante');
  await enregistrerAbonnement({ statut: e.statut, fin: e.fin, message }, c);
}

// ─── Installation d'une nouvelle base (Edge Function « installation ») ───────

export interface EtatInstallation {
  /** fonction « installation » déployée et joignable */
  disponible: boolean;
  /** au moins un administrateur existe déjà */
  installe: boolean;
  /** la fonction demande un code d'installation (secret INSTALL_TOKEN) */
  jetonRequis: boolean;
  /** un super-administrateur existe déjà (sinon : inscription possible depuis la connexion) */
  superadmin: boolean;
  erreur?: string;
}

export interface CompteInstallation {
  name: string;
  password?: string;
}

export interface CompteCree {
  name: string;
  password: string;
  superadmin: boolean;
}

/** message précis d'une Edge Function en erreur (corps JSON de la réponse) */
async function messageFonction(error: { message: string; context?: unknown }, defaut: string): Promise<string> {
  try {
    const ctx = error.context as { json?: () => Promise<{ error?: string }> } | undefined;
    const corps = ctx?.json ? await ctx.json() : undefined;
    if (corps?.error) return corps.error;
  } catch {
    // corps illisible
  }
  if (/Failed to send|not found|404/i.test(error.message)) return 'Fonction « installation » non déployée sur ce projet';
  return defaut;
}

/** La base est-elle vide (aucun administrateur) ? — base de l'application, ou celle d'une entreprise */
export async function etatInstallation(client: SupabaseClient = supabase): Promise<EtatInstallation> {
  const { data, error } = await client.functions.invoke('installation', { body: { action: 'etat' } });
  if (error) return { disponible: false, installe: true, jetonRequis: false, superadmin: true, erreur: await messageFonction(error, 'Installation indisponible') };
  // ancienne version de la fonction (sans « superadmin ») : on ne propose pas l'inscription
  return { disponible: true, installe: data?.installe !== false, jetonRequis: data?.jetonRequis === true, superadmin: data?.superadmin !== false };
}

/** Base déjà installée sans super-administrateur : inscription avec les identifiants d'un administrateur */
export async function inscrireSuperadmin(params: {
  superadmin: CompteInstallation;
  admin_name?: string;
  admin_password?: string;
  token?: string;
}): Promise<CompteCree> {
  const { data, error } = await supabase.functions.invoke('installation', { body: { action: 'inscrire_superadmin', ...params } });
  if (error) throw new Error(await messageFonction(error, 'Inscription impossible'));
  const c = (data?.comptes ?? [])[0] as CompteCree | undefined;
  if (!c) throw new Error('Réponse inattendue de la fonction installation');
  return c;
}

/** Crée le super-administrateur (facultatif), le nom de l'entreprise et ses administrateurs */
export async function installerBase(
  params: { entreprise: { nom: string; nomComplet?: string }; superadmin?: CompteInstallation | null; admins: CompteInstallation[]; token?: string },
  client: SupabaseClient = supabase,
): Promise<{ comptes: CompteCree[]; avertissement?: string }> {
  const { data, error } = await client.functions.invoke('installation', { body: { action: 'installer', ...params } });
  if (error) throw new Error(await messageFonction(error, 'Installation impossible'));
  return { comptes: (data?.comptes ?? []) as CompteCree[], avertissement: data?.avertissement };
}
