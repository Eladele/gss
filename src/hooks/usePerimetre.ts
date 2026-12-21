import { useMemo } from 'react';
import { useAppStore } from '@/store/useAppStore';
import type { Equipe, User, Ville } from '@/types';

/** Noms courts d'une ville dans les fichiers (NDB, NKTT…) */
const NOMS_VILLE: Record<string, string[]> = {
  Nouakchott: ['nouakchott', 'nktt', 'nkc'],
  Nouadhibou: ['nouadhibou', 'ndb'],
  Kaédi: ['kaedi', 'keadi'],
  Rosso: ['rosso'],
};
const sansAccent = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
/** « NDB », « Nouadhibou », « nouadhibou » → même ville */
export const memeVille = (texte: string | null | undefined, ville: string) =>
  !!texte && (NOMS_VILLE[ville] ?? [sansAccent(ville)]).includes(sansAccent(texte));

/** Équipe de supervision (« SUPERVISION NDB ») : un compte, pas une équipe de terrain */
export const estEquipeSupervision = (nom?: string | null) => /^\s*supervision\b/i.test(nom ?? '');

/** Ville citée dans un nom (« SUPERVISION NDB » → Nouadhibou), sinon undefined */
export function villeDuNom(nom?: string | null): Ville | undefined {
  const mots = sansAccent(nom ?? '').split(/[^a-z0-9]+/).filter(Boolean);
  const trouve = Object.entries(NOMS_VILLE).find(([, alias]) => mots.some((m) => alias.includes(m)));
  return trouve?.[0] as Ville | undefined;
}

/**
 * Ville d'une équipe (Nouakchott si non renseignée). Une équipe de supervision restée sur la
 * ville par défaut appartient à la ville de son nom : « SUPERVISION NDB » est une équipe de
 * Nouadhibou. Une autre ville choisie dans Paramètres reste prioritaire.
 */
export function villeEquipe(e: Pick<Equipe, 'ville'> & { name?: string }): Ville {
  const parDefaut = !e.ville || e.ville === 'Nouakchott';
  return (parDefaut && estEquipeSupervision(e.name) ? villeDuNom(e.name) : undefined) ?? e.ville ?? 'Nouakchott';
}

/**
 * Ville d'un superviseur régional, d'après l'équipe de son compte : « SUPERVISION NDB » (ville NDB)
 * → Nouadhibou. Une supervision de Nouakchott garde toutes les villes.
 */
export function villeDeSupervision(user: Pick<User, 'teamId' | 'teamName'>, equipes: Equipe[]): Ville | undefined {
  const eq = equipes.find(
    (e) => (!!user.teamId && e.id === user.teamId) || (!!user.teamName && e.name.trim().toLowerCase() === user.teamName.trim().toLowerCase()),
  );
  if (!eq || !estEquipeSupervision(eq.name)) return undefined;
  const ville = villeEquipe(eq);
  return ville === 'Nouakchott' ? undefined : ville;
}

/**
 * Périmètre de l'utilisateur connecté. Un superviseur régional (ville attribuée dans
 * Paramètres, ex. Nouadhibou) ne voit et ne gère que les équipes de sa ville et leurs zones,
 * dont l'équipe de supervision de sa ville (« SUPERVISION NDB ») ; sans ville : tout.
 */
export function usePerimetre() {
  const ville = useAppStore((s) => s.user?.villeScope);
  const toutes = useAppStore((s) => s.equipes);
  return useMemo(() => {
    // superviseur régional : les équipes de terrain de sa ville (listes d'affectation, programme…)
    const equipes = ville ? toutes.filter((e) => villeEquipe(e) === ville && !estEquipeSupervision(e.name)) : toutes;
    // … et l'équipe de supervision de sa ville, qu'il voit aussi (page Équipes, fiches de l'équipe)
    const supervisions = ville ? toutes.filter((e) => estEquipeSupervision(e.name) && villeEquipe(e) === ville) : [];
    const visibles = [...equipes, ...supervisions].sort((a, b) => a.name.localeCompare(b.name));
    const noms = new Set(visibles.map((e) => e.name.trim().toLowerCase()));
    const zones = new Set(equipes.flatMap((e) => e.zones ?? []).map((z) => z.trim().toUpperCase()));
    const equipeOk = (nom?: string | null) => !ville || noms.has((nom ?? '').trim().toLowerCase());
    const zoneOk = (zone?: string | null) => !ville || zones.has((zone ?? '').trim().toUpperCase());
    return {
      /** ville du superviseur régional, sinon undefined */
      ville,
      /** équipes de terrain gérées (toutes sans restriction) */
      equipes,
      /** équipes visibles : celles de terrain + la supervision de sa ville (toutes sans restriction) */
      visibles: ville ? visibles : toutes,
      /** toutes les équipes (vue générale du tableau de bord) */
      toutes,
      equipeOk,
      zoneOk,
      /** fiche ou situation du périmètre : son équipe, à défaut sa zone */
      ficheOk: (o: { equipe?: string | null; zone?: string | null }) => !ville || (o.equipe ? equipeOk(o.equipe) : zoneOk(o.zone)),
      /** chantier du périmètre : sa ville, sa zone ou son équipe */
      chantierOk: (c: { ville?: string | null; zone?: string | null; equipeNom?: string | null }) =>
        !ville || memeVille(c.ville, ville) || (!!c.zone && zoneOk(c.zone)) || (!!c.equipeNom && equipeOk(c.equipeNom)),
    };
  }, [ville, toutes]);
}
