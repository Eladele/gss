// Logo et signature de l'entreprise dans Storage (bucket « marque » de SA base).
//
// La base ne garde que l'adresse du fichier (marque.logoUrl, director_signature). À la lecture,
// l'image est téléchargée une fois et rendue en data URL : l'affichage et les exports PDF / Excel
// continuent de travailler avec une data URL, comme avant.
//
// L'envoi passe par l'Edge Function « fichiers-marque » de la base visée, qui vérifie le mot de
// passe d'un administrateur (la clé anon ne peut pas écrire dans le bucket). Le mot de passe est
// demandé une fois par base et gardé en mémoire jusqu'au rechargement de la page.
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { demanderIdentifiants } from './demandeIdentifiants';

export type FichierMarque = 'logo' | 'signature';

/** adresse du fichier → data URL (téléchargé une fois par session) */
const images = new Map<string, string>();
/** adresse de la base → identifiants d'administrateur acceptés */
const identifiants = new Map<string, { nom: string; mdp: string }>();

const adresseDe = (c: SupabaseClient) => (c as unknown as { supabaseUrl?: string }).supabaseUrl ?? 'base';

export const estAdresse = (v: unknown): v is string => typeof v === 'string' && /^https:\/\/\S+$/.test(v);

/** Image déjà connue pour cette adresse (envoyée ou téléchargée pendant la session) */
export const imageConnue = (url: string) => images.get(url);

/** Télécharge l'image et la rend en data URL */
export async function dataUrlDepuis(url: string): Promise<string> {
  const connue = images.get(url);
  if (connue) return connue;
  const rep = await fetch(url);
  if (!rep.ok) throw new Error(`Image introuvable (${rep.status})`);
  const blob = await rep.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Image illisible'));
    r.readAsDataURL(blob);
  });
  images.set(url, dataUrl);
  return dataUrl;
}

async function messageErreur(error: { message: string; context?: unknown }): Promise<{ message: string; statut?: number }> {
  const ctx = error.context as { status?: number; json?: () => Promise<{ error?: string }> } | undefined;
  try {
    const corps = ctx?.json ? await ctx.json() : undefined;
    if (corps?.error) return { message: corps.error, statut: ctx?.status };
  } catch {
    // corps illisible
  }
  if (/Failed to send|not found|404/i.test(error.message)) {
    return { message: 'Fonction « fichiers-marque » non déployée sur cette base (supabase functions deploy fichiers-marque --no-verify-jwt).' };
  }
  return { message: error.message, statut: ctx?.status };
}

/**
 * Envoie l'image (data URL) dans le bucket de la base `client` et renvoie son adresse publique.
 * `pour` : nom de l'entreprise, affiché dans la demande de mot de passe.
 */
export async function envoyerFichierMarque(fichier: FichierMarque, dataUrl: string, client: SupabaseClient = supabase, pour = ''): Promise<string> {
  const base = adresseDe(client);
  for (let essai = 0; essai < 3; essai++) {
    let auth = identifiants.get(base);
    if (!auth) {
      const saisis = await demanderIdentifiants(
        fichier === 'logo' ? `Envoyer le logo${pour ? ` de ${pour}` : ''}` : 'Enregistrer la signature',
        'Mot de passe d’un administrateur de cette entreprise.',
      );
      if (!saisis) throw new Error('Envoi annulé');
      auth = saisis;
    }
    const { data, error } = await client.functions.invoke('fichiers-marque', { body: { auth, fichier, contenu: dataUrl } });
    if (!error && typeof data?.url === 'string') {
      identifiants.set(base, auth);
      images.set(data.url, dataUrl);
      return data.url;
    }
    const e = await messageErreur(error ?? { message: 'Réponse inattendue' });
    if (e.statut === 401 || e.statut === 403) {
      identifiants.delete(base);
      // mauvais mot de passe : redemandé (3 essais)
      if (essai < 2) continue;
    }
    throw new Error(e.message);
  }
  throw new Error('Envoi impossible');
}
