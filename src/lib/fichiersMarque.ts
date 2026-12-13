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

// Cache sur l'appareil : le logo et la signature ne sont téléchargés qu'une fois, puis revérifiés
// une fois par jour (requête conditionnelle : si le fichier n'a pas changé, rien n'est retéléchargé).
const CLE_IMAGES = 'gss.images';
const UN_JOUR = 24 * 60 * 60 * 1000;
type ImageGardee = { dataUrl: string; le: number };
function imagesGardees(): Record<string, ImageGardee> {
  try {
    const o = JSON.parse(localStorage.getItem(CLE_IMAGES) ?? '{}');
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}
function garderImage(url: string, dataUrl: string) {
  try {
    const o = imagesGardees();
    o[url] = { dataUrl, le: Date.now() };
    // au plus 6 images (logo, signature, anciennes versions)
    const cles = Object.keys(o).sort((a, b) => o[b].le - o[a].le);
    for (const k of cles.slice(6)) delete o[k];
    localStorage.setItem(CLE_IMAGES, JSON.stringify(o));
  } catch {
    /* stockage plein ou indisponible : l'image sera retéléchargée */
  }
}
/** adresse de la base → identifiants d'administrateur acceptés */
const identifiants = new Map<string, { nom: string; mdp: string }>();

const adresseDe = (c: SupabaseClient) => (c as unknown as { supabaseUrl?: string }).supabaseUrl ?? 'base';

export const estAdresse = (v: unknown): v is string => typeof v === 'string' && /^https:\/\/\S+$/.test(v);

/** Image déjà connue pour cette adresse (envoyée ou téléchargée pendant la session) */
export const imageConnue = (url: string) => images.get(url);

/** Image du Storage en data URL : mémoire, puis cache de l'appareil (moins d'un jour), sinon téléchargement */
export async function dataUrlDepuis(url: string): Promise<string> {
  const connue = images.get(url);
  if (connue) return connue;
  const gardee = imagesGardees()[url];
  if (gardee && Date.now() - gardee.le < UN_JOUR) {
    images.set(url, gardee.dataUrl);
    return gardee.dataUrl;
  }
  // « no-cache » : le navigateur redemande avec son ETag ; fichier inchangé → réponse 304 sans contenu
  let rep: Response;
  try {
    rep = await fetch(url, { cache: 'no-cache' });
  } catch (e) {
    if (gardee) return gardee.dataUrl; // hors ligne : dernière version connue
    throw e;
  }
  if (!rep.ok) {
    if (gardee && rep.status >= 500) return gardee.dataUrl;
    throw new Error(`Image introuvable (${rep.status})`);
  }
  const blob = await rep.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Image illisible'));
    r.readAsDataURL(blob);
  });
  images.set(url, dataUrl);
  garderImage(url, dataUrl);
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
      garderImage(data.url, dataUrl);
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
