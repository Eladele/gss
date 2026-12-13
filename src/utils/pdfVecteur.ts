// Lecture d'un plan Huawei « FTTH Design » (PDF AutoCAD). Selon les plans, les longueurs sont du
// texte ou des traits dessinés, et le schéma peut être tourné d'un quart de tour. On lit le texte
// (pdf.js) et les traits de la page ; les traits sont regroupés en caractères puis en mots, et chaque
// caractère est reconnu par comparaison de forme avec des modèles de chiffres (pdfModeles.ts).
// Tout est ramené dans le sens de lecture du schéma, puis on lit : tableau Workload, câbles feeder
// MPO (PON → X-Box → Hub Box, avec jonctions) et câbles de chaque Hub Box. Aucun service extérieur.
import { MODELES_PDF } from './pdfModeles';
import {
  grilleFeeder,
  grilleHub,
  lirePageGarde,
  remarqueXBox,
  xBoxDuHub,
  type CableSegment,
  type DesignZone,
  type Workload,
  WORKLOAD_VIDE,
} from './designZone';

type Pt = [number, number];
interface Trait {
  pts: Pt[];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
interface Glyphe {
  st: Trait[];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export interface MotDessine {
  g: Glyphe[];
  x0: number;
  x1: number;
  base: number; // bas des caractères (y vers le bas)
  h: number; // hauteur des chiffres
}

// ─── Traits d'une page ───────────────────────────────────────────────────────
type Matrice = [number, number, number, number, number, number];
const mul = (m: Matrice, n: number[]): Matrice => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

interface PagePdf {
  view: number[];
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  getTextContent(): Promise<{ items: unknown[] }>;
}

async function traitsPage(page: PagePdf, OPS: Record<string, number>, N: (x: number, y: number) => Pt = (x, y) => [x, y]): Promise<Trait[]> {
  const ol = await page.getOperatorList();
  const H = page.view[3];
  let ctm: Matrice = [1, 0, 0, 1, 0, 0];
  const pile: Matrice[] = [];
  const out: Trait[] = [];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const f = ol.fnArray[i];
    const a = ol.argsArray[i];
    if (f === OPS.save || f === OPS.paintFormXObjectBegin) {
      pile.push(ctm);
      if (f === OPS.paintFormXObjectBegin && Array.isArray(a?.[0])) ctm = mul(ctm, a[0] as number[]);
    } else if (f === OPS.restore || f === OPS.paintFormXObjectEnd) ctm = pile.pop() ?? ctm;
    else if (f === OPS.transform) ctm = mul(ctm, a as number[]);
    else if (f === OPS.constructPath) {
      // pdf.js 5 : [type, [données du chemin], bornes] ; données : 0 moveTo, 1 lineTo, 2 courbe, 3 quadratique, 4 fermer
      const d = (a?.[1] as ArrayLike<number>[] | undefined)?.[0];
      if (!d || typeof d.length !== 'number') continue;
      const morceaux: Pt[][] = [];
      let cur: Pt[] = [];
      const point = (x: number, y: number): Pt => N(ctm[0] * x + ctm[2] * y + ctm[4], H - (ctm[1] * x + ctm[3] * y + ctm[5]));
      for (let k = 0; k < d.length; ) {
        const op = d[k++];
        if (op === 0) {
          if (cur.length) morceaux.push(cur);
          cur = [point(d[k++], d[k++])];
        } else if (op === 1) cur.push(point(d[k++], d[k++]));
        else if (op === 2) {
          k += 4;
          cur.push(point(d[k++], d[k++]));
        } else if (op === 3) {
          k += 2;
          cur.push(point(d[k++], d[k++]));
        } else if (op === 4) {
          if (cur.length) cur.push(cur[0]);
        } else break; // format inconnu
      }
      if (cur.length) morceaux.push(cur);
      for (const p of morceaux) {
        let x0 = Infinity,
          x1 = -Infinity,
          y0 = Infinity,
          y1 = -Infinity;
        for (const [x, y] of p) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
        out.push({ pts: p, x0, x1, y0, y1 });
      }
    }
  }
  return out;
}

// ─── Caractères et mots ─────────────────────────────────────────────────────
/**
 * Caractères : traits qui se touchent (composantes connexes). Les traits trop grands (lignes du
 * schéma, cadres) sont écartés. Indépendant de l'ordre de dessin du PDF.
 */
function glyphes(traits: Trait[], maxH = 30): Glyphe[] {
  const st = traits.filter((s) => s.y1 - s.y0 <= maxH && s.x1 - s.x0 <= maxH);
  const parent = st.map((_, i) => i);
  const racine = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const marge = 0.15;
  const C = 4; // grille de recherche
  const grille = new Map<string, number[]>();
  st.forEach((s, i) => {
    for (let gx = Math.floor((s.x0 - marge) / C); gx <= Math.floor((s.x1 + marge) / C); gx++)
      for (let gy = Math.floor((s.y0 - marge) / C); gy <= Math.floor((s.y1 + marge) / C); gy++) {
        const k = `${gx},${gy}`;
        const l = grille.get(k);
        if (l) {
          for (const j of l) {
            const o = st[j];
            if (s.x0 - marge <= o.x1 && o.x0 - marge <= s.x1 && s.y0 - marge <= o.y1 && o.y0 - marge <= s.y1 && touche(s, o, marge)) {
              const a = racine(i);
              const b = racine(j);
              if (a !== b) parent[a] = b;
            }
          }
          l.push(i);
        } else grille.set(k, [i]);
      }
  });
  const groupes = new Map<number, Glyphe>();
  st.forEach((s, i) => {
    const r = racine(i);
    const g = groupes.get(r);
    if (!g) groupes.set(r, { st: [s], x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 });
    else {
      g.st.push(s);
      g.x0 = Math.min(g.x0, s.x0);
      g.x1 = Math.max(g.x1, s.x1);
      g.y0 = Math.min(g.y0, s.y0);
      g.y1 = Math.max(g.y1, s.y1);
    }
  });
  return [...groupes.values()];
}

/** Deux traits se touchent : un point de l'un est près d'un segment de l'autre */
function touche(a: Trait, b: Trait, e: number): boolean {
  const pres = (p: Pt, t: Trait) => {
    for (let i = 0; i < t.pts.length; i++) {
      const q = t.pts[i];
      const r = t.pts[i + 1] ?? q;
      const dx = r[0] - q[0];
      const dy = r[1] - q[1];
      const l2 = dx * dx + dy * dy;
      const k = l2 ? Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / l2)) : 0;
      if (Math.hypot(p[0] - q[0] - k * dx, p[1] - q[1] - k * dy) <= e) return true;
    }
    return false;
  };
  return a.pts.some((p) => pres(p, b)) || b.pts.some((p) => pres(p, a));
}

/** Caractères sur une même ligne de base, peu espacés = un mot (de gauche à droite) */
function mots(g: Glyphe[]): MotDessine[] {
  const tries = g.filter((c) => c.y1 - c.y0 > 0.3).sort((a, b) => a.x0 - b.x0);
  const ouverts = new Map<number, (MotDessine & { der: number })[]>();
  const ws: MotDessine[] = [];
  for (const c of tries) {
    const h = c.y1 - c.y0;
    const k = Math.round(c.y1 / 2);
    let pris: (MotDessine & { der: number }) | null = null;
    for (const kk of [k - 1, k, k + 1])
      for (const w of ouverts.get(kk) ?? []) {
        if (pris) break;
        const ecart = c.x0 - w.x1;
        if (Math.abs(c.y1 - w.base) < w.h * 0.25 + 0.3 && ecart > -w.h * 0.25 && ecart < w.h * 0.8 && c.x0 > w.der && h < w.h * 1.6 && h > w.h * 0.3 && c.y0 > w.base - w.h * 1.4)
          pris = w;
      }
    if (pris) {
      pris.g.push(c);
      pris.x1 = Math.max(pris.x1, c.x1);
      pris.h = Math.max(pris.h, h);
      pris.der = c.x0;
    } else {
      const w = { g: [c], x0: c.x0, x1: c.x1, base: c.y1, h, der: c.x0 };
      ws.push(w);
      const l = ouverts.get(k);
      if (l) l.push(w);
      else ouverts.set(k, [w]);
    }
  }
  return ws;
}

// ─── Reconnaissance des caractères ───────────────────────────────────────────
/** Garde au plus `n` points répartis (comparaison plus rapide) */
const alleger = (p: Pt[], n = 28): Pt[] => (p.length <= n ? p : Array.from({ length: n }, (_, i) => p[Math.floor((i * p.length) / n)]));

function forme(c: Glyphe, h: number, base: number): Pt[] {
  const pts: Pt[] = [];
  for (const s of c.st) {
    for (let i = 0; i < s.pts.length; i++) {
      const X = (s.pts[i][0] - c.x0) / h;
      const Y = (s.pts[i][1] - (base - h)) / h;
      if (i === 0) {
        pts.push([X, Y]);
        continue;
      }
      const PX = (s.pts[i - 1][0] - c.x0) / h;
      const PY = (s.pts[i - 1][1] - (base - h)) / h;
      const n = Math.max(1, Math.ceil(Math.hypot(X - PX, Y - PY) / 0.04));
      for (let k = 1; k <= n; k++) pts.push([PX + ((X - PX) * k) / n, PY + ((Y - PY) * k) / n]);
    }
  }
  return alleger(pts);
}

function chamfer(a: Pt[], b: Pt[]): number {
  const d = (p: Pt[], q: Pt[]) => {
    let s = 0;
    for (const u of p) {
      let m = Infinity;
      for (const v of q) {
        const e = (u[0] - v[0]) ** 2 + (u[1] - v[1]) ** 2;
        if (e < m) m = e;
      }
      s += Math.sqrt(m);
    }
    return s / p.length;
  };
  return d(a, b) + d(b, a);
}

const MODELES = MODELES_PDF.map(([k, p]) => {
  const pts: Pt[] = [];
  for (let i = 0; i < p.length; i += 2) pts.push([p[i] / 1000, p[i + 1] / 1000]);
  return { c: k[0], pts: alleger(pts) };
});
const SEUIL = 0.1; // au-delà : pas un chiffre (lettre, symbole)
const SEUIL_CODE = 0.13; // codes de boîtier et sommes : police un peu différente selon les plans

function classer(c: Glyphe, h: number, base: number, jeu: string): { c: string; e: number } {
  const p = forme(c, h, base);
  let best = { c: '?', e: Infinity };
  for (const t of MODELES) {
    if (!jeu.includes(t.c)) continue;
    const e = chamfer(p, t.pts);
    if (e < best.e) best = { c: t.c, e };
  }
  return best;
}

const fusion = (gs: Glyphe[]): Glyphe => ({
  st: gs.flatMap((c) => c.st),
  x0: Math.min(...gs.map((c) => c.x0)),
  x1: Math.max(...gs.map((c) => c.x1)),
  y0: Math.min(...gs.map((c) => c.y0)),
  y1: Math.max(...gs.map((c) => c.y1)),
});

/** Nombre d'un mot dessiné : chiffres, puis « m » / « M » (longueur) ou rien (tableau). */
export function lireNombre(w: MotDessine, suffixe: boolean): { v: number; suf: string } | null {
  const n = w.g.length;
  if (n > 8) return null;
  // le premier caractère doit être un chiffre (rejet rapide des mots en lettres)
  if (classer(w.g[0], w.h, w.base, '0123456789').e > SEUIL) return null;
  for (let k = n - (suffixe ? 1 : 0); k >= 1; k--) {
    const ds = w.g.slice(0, k).map((c) => classer(c, w.h, w.base, '0123456789'));
    if (ds.some((x) => x.e > SEUIL)) continue;
    let suf = '';
    if (k < n) {
      if (!suffixe) continue;
      const s = classer(fusion(w.g.slice(k)), w.h, w.base, 'mM');
      if (s.e > SEUIL) continue;
      suf = s.c;
    } else if (suffixe) continue;
    return { v: Number(ds.map((x) => x.c).join('')), suf };
  }
  return null;
}

// ─── Mots placés (texte du PDF ou chiffres dessinés), dans le sens de lecture du schéma ─────────
export interface Jeton {
  s: string; // texte (« 236m », « HUB », « 1024 »), « ? » pour un mot dessiné non reconnu
  x0: number;
  x1: number;
  y: number; // ligne de base (y vers le bas)
  h: number; // hauteur des chiffres
  trait: boolean; // dessiné (true) ou texte (false)
}

interface ItemTexte {
  str: string;
  transform: number[];
  width: number;
}

type Repere = (x: number, y: number) => Pt;

/** Sens de lecture dominant du schéma (texte tourné de 90° sur certains plans) */
function sensLecture(items: ItemTexte[]): Pt {
  const votes = new Map<string, number>();
  for (const it of items) {
    if (!/\d+\s*m\b|MPO|HUB|SP\s*\d|BOX|Cable/i.test(it.str)) continue;
    const [a, b] = it.transform;
    const n = Math.hypot(a, b);
    if (!n) continue;
    const k = `${Math.round(a / n)},${Math.round(-b / n)}`; // y de l'écran vers le bas
    votes.set(k, (votes.get(k) ?? 0) + it.str.length);
  }
  let best = '1,0';
  let max = -1;
  for (const [k, v] of votes) if (v > max) [best, max] = [k, v];
  const [ux, uy] = best.split(',').map(Number);
  return [ux, uy];
}

/** Jetons d'un texte du PDF : un par mot, positions réparties sur la largeur */
function jetonsTexte(items: ItemTexte[], H: number, u: Pt, N: Repere): Jeton[] {
  const out: Jeton[] = [];
  for (const it of items) {
    const str = it.str.replace(/­/g, '-');
    if (!str.trim()) continue;
    const [a, b] = it.transform;
    const taille = Math.hypot(a, b);
    if (!taille) continue;
    const d: Pt = [a / taille, -b / taille];
    if (d[0] * u[0] + d[1] * u[1] < 0.95) continue; // autre sens : ignoré
    const [ox, oy] = N(it.transform[4], H - it.transform[5]);
    const larg = it.width > 0 ? it.width : taille * 0.6 * str.length;
    const cw = larg / str.length;
    for (const m of str.matchAll(/\S+/g)) {
      const i = m.index ?? 0;
      out.push({ s: m[0], x0: ox + i * cw, x1: ox + (i + m[0].length) * cw, y: oy, h: taille * 0.72, trait: false });
    }
  }
  return out;
}

/**
 * Mot dessiné qui n'est pas un simple nombre : code de boîtier (« 41321/1 » → « 41321/ ») ou
 * somme de deux longueurs (« 562+523 », « 600+600m » : le signe n'a pas de modèle, il est déduit).
 */
function lireMotMixte(w: MotDessine): string | null {
  const n = w.g.length;
  if (n < 3 || n > 12) return null;
  const chiffre = (c: Glyphe) => {
    const r = classer(c, w.h, w.base, '0123456789');
    return r.e <= SEUIL_CODE ? r.c : null;
  };
  let i = 0;
  let a = '';
  for (; i < n; i++) {
    const d = chiffre(w.g[i]);
    if (d == null) break;
    a += d;
  }
  if (a.length >= 4 && a.length <= 5) return `${a}/`; // code de boîtier (« 41321/1 », la barre ne compte pas)
  if (!a || i >= n) return null;
  if (a.length < 2 || a.length > 4) return null;
  // somme : chiffres, un signe « + » (moins haut qu'un chiffre, au milieu de la ligne), chiffres, « m » éventuel
  const signe = w.g[i];
  const hs = signe.y1 - signe.y0;
  const milieu = (signe.y0 + signe.y1) / 2;
  if (hs > w.h * 0.9 || Math.abs(milieu - (w.base - w.h / 2)) > w.h * 0.2) return null;
  if (i === n - 1) return `${a}+`; // la suite est un autre mot (« 562+ » « 523 »)
  let b = '';
  let k = i + 1;
  for (; k < n; k++) {
    const d = chiffre(w.g[k]);
    if (d == null) break;
    b += d;
  }
  if (b.length < 2 || b.length > 4) return null;
  if (k === n) return `${a}+${b}`;
  const m = classer(fusion(w.g.slice(k)), w.h, w.base, 'mM');
  return m.e <= SEUIL_CODE ? `${a}+${b}m` : null;
}

/** Jetons dessinés : nombres reconnus (« 236m », « 1024 »), codes, sommes, « ? » pour le reste */
function jetonsTraits(ws: MotDessine[]): Jeton[] {
  return ws.map((w) => {
    const r = lireNombre(w, true) ?? lireNombre(w, false);
    const s = r ? `${r.v}${r.suf}` : lireMotMixte(w);
    return { s: s ?? '?', x0: w.x0, x1: w.x1, y: w.base, h: w.h, trait: true };
  });
}

/** Regroupe les mots voisins d'une même ligne (« HUB B » + « OX1 », « SP1 » + « 0 ») */
function lignes(js: Jeton[]): Jeton[] {
  const tries = js.filter((j) => j.s !== '?').sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const out: Jeton[] = [];
  const pris = new Set<Jeton>();
  for (const j of tries) {
    if (pris.has(j)) continue;
    const l = { ...j };
    pris.add(j);
    let encore = true;
    while (encore) {
      encore = false;
      for (const k of tries) {
        if (pris.has(k) || Math.abs(k.y - l.y) > l.h * 0.4 || Math.abs(k.h - l.h) > l.h * 0.3) continue;
        const ecart = k.x0 - l.x1;
        if (ecart < -l.h * 0.3 || ecart > l.h * 0.9) continue;
        l.s += ecart > l.h * 0.25 ? ` ${k.s}` : k.s;
        l.x1 = Math.max(l.x1, k.x1);
        pris.add(k);
        encore = true;
      }
    }
    out.push(l);
  }
  return out;
}

const compact = (s: string) => s.toUpperCase().replace(/[\s­_-]/g, '');

/** Valeur d'un jeton longueur (« 236m », « 236 m » regroupé) */
const metres = (s: string): number | null => {
  const m = s.replace(/\s+/g, '').match(/^(\d{1,4})[mM]$/);
  return m ? Number(m[1]) : null;
};
const entier = (s: string): number | null => (/^\d{1,5}$/.test(s) ? Number(s) : null);

export interface SchemaLu {
  jetons: Jeton[];
  lignes: Jeton[];
  largeur: number;
  hauteur: number;
}

/** Mots du schéma de splicing (texte et chiffres dessinés) dans le sens de lecture */
export async function lireSchema(page: PagePdf, OPS: Record<string, number>): Promise<SchemaLu> {
  const [, , W, H] = page.view;
  const tc = await page.getTextContent();
  const items = tc.items.filter((it): it is ItemTexte => !!it && typeof it === 'object' && 'str' in it);
  const u = sensLecture(items);
  const N: Repere = (x, y) => [x * u[0] + y * u[1], -x * u[1] + y * u[0]];
  // ramène le schéma en coordonnées positives
  const coins = [N(0, 0), N(W, 0), N(0, H), N(W, H)];
  const dx = -Math.min(...coins.map((c) => c[0]));
  const dy = -Math.min(...coins.map((c) => c[1]));
  const R: Repere = (x, y) => {
    const [a, b] = N(x, y);
    return [a + dx, b + dy];
  };
  const texte = jetonsTexte(items, H, u, R);
  const dessines = jetonsTraits(mots(glyphes(await traitsPage(page, OPS, R))));
  const jetons = [...texte, ...dessines];
  return { jetons, lignes: lignes(jetons), largeur: Math.max(...coins.map((c) => c[0])) + dx, hauteur: Math.max(...coins.map((c) => c[1])) + dy };
}

// ─── Tableau Workload ────────────────────────────────────────────────────────
type CleW = keyof Workload;
const ORDRES_WORKLOAD: Record<number, CleW[][]> = {
  10: [['odf', 'hubBox', 'xBox', 'subBox', 'endBox', 'poteauxB2', 'poteauxC1', 'poteauxC2', 'poteauxD1', 'totalPoteauxIndique']],
  11: [
    ['odf', 'hubBox', 'xBox', 'subBox', 'endBox', 'poteauxB1', 'poteauxB2', 'poteauxC1', 'poteauxC2', 'poteauxD1', 'totalPoteauxIndique'],
    ['odf', 'hubBox', 'xBox', 'subBox', 'endBox', 'poteauxB2', 'poteauxC1', 'poteauxC2', 'poteauxD1', 'poteauxD2', 'totalPoteauxIndique'],
  ],
  12: [['odf', 'hubBox', 'xBox', 'subBox', 'endBox', 'poteauxB1', 'poteauxB2', 'poteauxC1', 'poteauxC2', 'poteauxD1', 'poteauxD2', 'totalPoteauxIndique']],
};
const POTEAUX: CleW[] = ['poteauxB1', 'poteauxB2', 'poteauxC1', 'poteauxC2', 'poteauxD1', 'poteauxD2'];

/**
 * Tableau Workload (dans le cartouche, à droite) : une colonne de 10 à 12 nombres régulièrement
 * espacés (ODF … TOTAL POLE), HP et Ports sur la ligne au-dessus.
 */
export function lireWorkload(js: Jeton[], largeur: number): Workload | null {
  const nombres = js
    .filter((j) => j.x0 > largeur * 0.7)
    .map((j) => ({ j, v: entier(j.s) }))
    .filter((n): n is { j: Jeton; v: number } => n.v != null)
    .sort((a, b) => a.j.y - b.j.y);
  type N = (typeof nombres)[number];
  const aligne = (a: Jeton, b: Jeton) => Math.min(Math.abs(a.x0 - b.x0), Math.abs(a.x1 - b.x1)) < a.h * 1.5;
  const chaines: N[][] = [];
  for (const depart of nombres) {
    const chaine: N[] = [depart];
    let pas = 0;
    for (const n of nombres) {
      const der = chaine[chaine.length - 1];
      if (n.j.y <= der.j.y || !aligne(depart.j, n.j) || Math.abs(n.j.h - depart.j.h) > depart.j.h * 0.15) continue;
      const ecart = n.j.y - der.j.y;
      if (ecart < depart.j.h * 1.4 || ecart > depart.j.h * 4) continue;
      if (pas && Math.abs(ecart - pas) > pas * 0.3) continue;
      if (!pas) pas = ecart;
      chaine.push(n);
      if (chaine.length === 12) break;
    }
    if (chaine.length >= 10) chaines.push(chaine);
  }
  const juste = (w: Workload) => POTEAUX.reduce((s, k) => s + (w[k] ?? 0), 0) === w.totalPoteauxIndique;
  const remplir = (c: N[], ordre: CleW[]) => {
    const w: Workload = { ...WORKLOAD_VIDE };
    ordre.forEach((k, i) => (w[k] = c[i].v));
    return w;
  };
  // meilleure colonne : total des poteaux juste, puis nombres variés (pas une colonne de « 1 »), puis la plus à droite
  let best: { c: N[]; w: Workload; note: number } | null = null;
  for (const c of chaines) {
    for (const ordre of ORDRES_WORKLOAD[c.length]) {
      const w = remplir(c, ordre);
      const note =
        (juste(w) ? 100 : 0) +
        (new Set(c.map((n) => n.v)).size >= 4 ? 50 : 0) +
        (w.hubBox >= 1 && w.hubBox <= 8 ? 10 : 0) +
        (w.totalPoteauxIndique > 0 ? 10 : 0) +
        c.length +
        c[0].j.x0 / largeur;
      if (!best || note > best.note) best = { c, w, note };
    }
  }
  if (!best || best.note < 50) return null;
  const c = best.c;
  const w = best.w;
  const pas = (c[c.length - 1].j.y - c[0].j.y) / (c.length - 1);
  const haut = nombres
    .filter((n) => n.j.y < c[0].j.y - pas * 0.5 && n.j.y > c[0].j.y - pas * 1.6 && Math.abs(n.j.h - c[0].j.h) < c[0].j.h * 0.2)
    .sort((a, b) => a.j.x0 - b.j.x0);
  if (haut.length >= 2) {
    w.hp = haut[0].v;
    w.ports = haut[haut.length - 1].v;
  }
  return w;
}

// ─── Repères du schéma ───────────────────────────────────────────────────────
interface Etiquette {
  n: number;
  x: number; // centre
  x0: number;
  y: number;
  h: number;
}

function etiquettes(ls: Jeton[], largeur: number) {
  const hubs: Etiquette[] = [];
  const xbox: Etiquette[] = [];
  const sps: Etiquette[] = [];
  const codesHub: Etiquette[] = [];
  const codesX: Etiquette[] = [];
  let pon: Etiquette | null = null;
  for (const l of ls) {
    if (l.x0 > largeur * 0.85) continue; // cartouche et légende
    const c = compact(l.s);
    const e = (n: number): Etiquette => ({ n, x: (l.x0 + l.x1) / 2, x0: l.x0, y: l.y, h: l.h });
    let m: RegExpMatchArray | null;
    if ((m = c.match(/HUBBOX(\d{1,2})$/))) hubs.push(e(Number(m[1])));
    else if ((m = c.match(/^XBOX(\d)$/))) xbox.push(e(Number(m[1])));
    else if ((m = c.match(/^SP(\d{1,2})$/))) sps.push(e(Number(m[1])));
    else if ((m = c.match(/^[A-Z]{1,3}\d[A-Z]\d{2}H(\d)$/))) codesHub.push(e(Number(m[1])));
    else if ((m = c.match(/^[A-Z]{1,3}\d[A-Z]\d{2}X(\d)$/))) codesX.push(e(Number(m[1])));
    else if (/^PONBOARD$/.test(c)) pon = e(0);
  }
  return { hubs: hubs.length ? hubs : codesHub, xbox: xbox.length ? xbox : codesX, sps, pon };
}

// ─── Longueurs ───────────────────────────────────────────────────────────────
interface Longueur {
  v: number;
  x0: number;
  x1: number;
  y: number;
  h: number;
  m: boolean; // écrit avec « m »
  expr?: string; // « 562+523 » : somme de deux longueurs
}

function longueursDe(js: Jeton[]): Longueur[] {
  const out: Longueur[] = [];
  const ms = js.filter((j) => /^[mM]$/.test(j.s));
  // « 562+ » puis « 523 » : la deuxième moitié de la somme est le mot juste à droite
  const suites = new Map<Jeton, Jeton>();
  for (const j of js)
    if (/^\d{1,4}\+$/.test(j.s)) {
      const k = js.find((k) => k !== j && Math.abs(k.y - j.y) < j.h * 0.3 && k.x0 - j.x1 > -j.h * 0.2 && k.x0 - j.x1 < j.h * 1.2 && /^\d{1,4}[mM]?$/.test(k.s));
      if (k) suites.set(j, k);
    }
  const pris = new Set(suites.values());
  for (const j of js) {
    if (pris.has(j)) continue;
    const base = { x0: j.x0, x1: j.x1, y: j.y, h: j.h };
    const v = metres(j.s);
    if (v != null) {
      out.push({ ...base, v, m: true });
      continue;
    }
    let txt = j.s.replace(/\s+/g, '');
    const suite = suites.get(j);
    if (suite) {
      txt += suite.s;
      base.x1 = suite.x1;
    }
    const sm = txt.match(/^(\d{1,4})\+(\d{1,4})([mM]?)$/);
    if (sm) {
      out.push({ ...base, v: Number(sm[1]) + Number(sm[2]), m: true, expr: `${sm[1]}+${sm[2]}` });
      continue;
    }
    const n = entier(j.s);
    if (n == null || n > 2000) continue;
    // « 431 m » : nombre suivi d'un « m » séparé
    const s = ms.find((k) => Math.abs(k.y - j.y) < j.h * 0.3 && k.x0 - j.x1 > -j.h * 0.1 && k.x0 - j.x1 < j.h * 0.8);
    if (s) out.push({ ...base, x1: s.x1, v: n, m: true });
    else if (n >= 10 && n <= 999) out.push({ ...base, v: n, m: false }); // « 121 » : « m » oublié sur le plan
  }
  return out;
}

const centre = (l: { x0: number; x1: number }) => (l.x0 + l.x1) / 2;
const mediane = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** Paires « mesuré » (au-dessus) / « câble » (juste en dessous, même colonne) */
function paires(ls: Longueur[]) {
  const tries = [...ls].sort((a, b) => a.y - b.y);
  const pris = new Set<Longueur>();
  const out: { mesure: Longueur; cable: Longueur }[] = [];
  for (const a of tries) {
    if (pris.has(a)) continue;
    let best: Longueur | null = null;
    for (const b of tries) {
      if (b === a || pris.has(b)) continue;
      const dy = b.y - a.y;
      if (dy < a.h * 1.1 || dy > a.h * 2.8 || Math.abs(centre(b) - centre(a)) > a.h * 1.2 || Math.abs(b.h - a.h) > a.h * 0.3) continue;
      if (!a.m && !b.m) continue; // au moins une des deux écrite « …m »
      if (!best || dy < best.y - a.y) best = b;
    }
    if (best) {
      pris.add(a);
      pris.add(best);
      out.push({ mesure: a, cable: best });
    }
  }
  return out;
}

// ─── Câbles de distribution (tableau de chaque Hub Box) ─────────────────────
interface Branche {
  y: number;
  h: number;
  segs: { x: number; mesure: number; cable: number; note: string }[];
  hub?: number;
  sp?: number;
  port?: number;
}

/** Code d'un boîtier (« 1111 », « 31021 ») : Hub, splitter, sortie */
function lireCode(s: string): { hub: number; sp: number; port: number } | null {
  const m = s.match(/^(\d)(\d{1,2})([12])([12])$/);
  if (!m) return null;
  const hub = Number(m[1]);
  const sp = Number(m[2]);
  if (sp < (hub - 1) * 4 + 1 || sp > hub * 4) return null;
  return { hub, sp, port: Number(m[3]) };
}

export function lireHubs(js: Jeton[], dist: Longueur[], rep: ReturnType<typeof etiquettes>): { hubs: Record<number, CableSegment[]>; remarques: string[] } {
  const remarques: string[] = [];
  // branches : paires sur une même ligne
  const prs = paires(dist).sort((a, b) => a.mesure.y - b.mesure.y);
  const lignesY: (typeof prs)[] = [];
  for (const p of prs) {
    const der = lignesY[lignesY.length - 1];
    if (der && p.mesure.y - der[0].mesure.y < p.mesure.h * 0.5) der.push(p);
    else lignesY.push([p]);
  }
  const branches: Branche[] = [];
  for (const l of lignesY) {
    l.sort((a, b) => a.mesure.x0 - b.mesure.x0);
    let cur: Branche | null = null;
    for (const p of l) {
      const note = p.mesure.expr || p.cable.expr ? `Sur le plan : ${p.mesure.expr ?? p.mesure.v} m / câble ${p.cable.expr ?? p.cable.v} m (additionnés)` : '';
      const seg = { x: centre(p.mesure), mesure: p.mesure.v, cable: p.cable.v, note };
      if (cur && seg.x - cur.segs[cur.segs.length - 1].x < p.mesure.h * 25) cur.segs.push(seg);
      else branches.push((cur = { y: p.mesure.y, h: p.mesure.h, segs: [seg] }));
    }
  }
  if (!branches.length) return { hubs: {}, remarques };

  // 1) codes des boîtiers écrits au-dessus de la branche (« 1111/1 »)
  const codes = js
    .map((j) => ({ j, c: lireCode(j.s.split('/')[0]) }))
    .filter((x): x is { j: Jeton; c: { hub: number; sp: number; port: number } } => !!x.c);
  for (const b of branches) {
    const x0 = b.segs[0].x - b.h * 4;
    const x1 = b.segs[b.segs.length - 1].x + b.h * 6;
    const votes = new Map<string, number>();
    for (const { j, c } of codes) {
      const dy = b.y - j.y;
      if (dy < b.h * 0.6 || dy > b.h * 2.6 || j.x0 < x0 || j.x0 > x1) continue;
      const k = `${c.hub},${c.sp},${c.port}`;
      votes.set(k, (votes.get(k) ?? 0) + 1);
    }
    const best = [...votes].sort((a, c) => c[1] - a[1])[0];
    if (best) [b.hub, b.sp, b.port] = best[0].split(',').map(Number);
  }
  // 2) étiquettes « SP5 » : la sortie 1 juste au-dessus, la sortie 2 juste en dessous
  if (rep.sps.length) {
    const pasSp = mediane(
      rep.sps
        .slice()
        .sort((a, b) => a.y - b.y)
        .map((s, i, t) => (i ? s.y - t[i - 1].y : Infinity))
        .filter((d) => Number.isFinite(d) && d > 1),
    ) || 60;
    for (const s of rep.sps) {
      const proches = branches.filter((b) => b.sp == null && b.segs[0].x > s.x && Math.abs(b.y - s.y) < pasSp * 0.45);
      const dessus = proches.filter((b) => b.y < s.y).sort((a, b) => b.y - a.y)[0];
      const dessous = proches.filter((b) => b.y >= s.y).sort((a, b) => a.y - b.y)[0];
      const hub = Math.ceil(s.n / 4);
      if (dessus) Object.assign(dessus, { hub, sp: s.n, port: 1 });
      if (dessous) Object.assign(dessous, { hub, sp: s.n, port: 2 });
    }
  }
  // 3) sinon : dans l'ordre, sous l'étiquette de chaque Hub Box
  const restantes = branches.filter((b) => b.sp == null);
  if (restantes.length) {
    const labels = [...rep.hubs].sort((a, b) => a.y - b.y);
    const groupes = new Map<number, Branche[]>();
    if (labels.length) {
      for (const b of restantes) {
        const l = labels.filter((e) => e.y <= b.y + b.h && e.x0 < b.segs[0].x).pop();
        if (!l) continue;
        groupes.set(l.n, [...(groupes.get(l.n) ?? []), b]);
      }
    } else {
      // aucun repère : groupes séparés par les grands écarts
      const t = [...restantes].sort((a, b) => a.y - b.y);
      const ecarts = t.slice(1).map((b, i) => b.y - t[i].y);
      const seuil = mediane(ecarts) * 2.5;
      let n = 1;
      t.forEach((b, i) => {
        if (i && ecarts[i - 1] > seuil) n++;
        groupes.set(n, [...(groupes.get(n) ?? []), b]);
      });
    }
    for (const [hub, bs] of groupes) {
      const pris = new Set(branches.filter((b) => b.hub === hub && b.sp != null).map((b) => `${b.sp},${b.port}`));
      let i = 0;
      for (const b of bs.sort((a, c) => a.y - c.y)) {
        while (pris.has(`${(hub - 1) * 4 + Math.floor(i / 2) + 1},${(i % 2) + 1}`)) i++;
        Object.assign(b, { hub, sp: (hub - 1) * 4 + Math.floor(i / 2) + 1, port: (i % 2) + 1 });
        i++;
      }
      const total = branches.filter((b) => b.hub === hub).length;
      if (total < 8) remarques.push(`HUB BOX${hub} : ${bs.length} sortie(s) placée(s) dans l'ordre du plan, sans repère de splitter lisible : vérifier les splitters.`);
    }
  }

  // tronçons : colonnes (4 au plus) d'après la position des longueurs dans chaque Hub Box
  const hubs: Record<number, CableSegment[]> = {};
  const parHub = new Map<number, Branche[]>();
  for (const b of branches) if (b.hub && b.sp && b.port) parHub.set(b.hub, [...(parHub.get(b.hub) ?? []), b]);
  for (const [hub, bs] of parHub) {
    const xs = bs.flatMap((b) => b.segs.map((s) => s.x)).sort((a, b) => a - b);
    const h = mediane(bs.map((b) => b.h));
    const cols: number[][] = [];
    for (const x of xs) {
      const der = cols[cols.length - 1];
      if (der && x - der[der.length - 1] < h * 2) der.push(x);
      else cols.push([x]);
    }
    const centres = cols.map((c) => c.reduce((a, b) => a + b, 0) / c.length);
    const grille = grilleHub(hub);
    for (const b of bs) {
      const base = ((b.sp! - ((hub - 1) * 4 + 1)) * 2 + (b.port! - 1)) * 4;
      if (base < 0 || base >= grille.length) continue;
      b.segs.forEach((s, rang) => {
        let k = rang;
        if (centres.length) {
          let d = Infinity;
          centres.forEach((c, i) => {
            if (Math.abs(c - s.x) < d) {
              d = Math.abs(c - s.x);
              k = i;
            }
          });
        }
        if (k > 3) return;
        grille[base + k].mesureM = s.mesure;
        grille[base + k].cableM = s.cable;
        grille[base + k].note = s.note;
      });
    }
    hubs[hub] = grille;
  }
  return { hubs, remarques };
}

// ─── Câbles feeder MPO ───────────────────────────────────────────────────────
interface Troncon {
  x: number;
  y: number;
  mesure: number | null;
  cable: number | null;
}

const segMpo = (depuis: string, vers: string, hub: number | null, mesureM: number | null, cableM: number | null): CableSegment => ({
  ...grilleFeeder(1, 1)[0],
  depuis,
  vers,
  hub,
  mesureM,
  cableM,
});

/** Tronçons MPO : longueur mesurée + longueur de câble (celle qui a « MPO Cable-12FO » écrit dessous) */
function tronconsMpo(js: Jeton[], tout: Longueur[]): Troncon[] {
  const mpo = tout.filter((l) => l.m);
  const sousTexte = (l: Longueur) =>
    js.some((o) => o.y > l.y + l.h * 0.4 && o.y < l.y + l.h * 2.4 && o.x1 > l.x0 - l.h && o.x0 < l.x1 + l.h && !/^\d/.test(o.s));
  const cables = mpo.filter(sousTexte);
  const mesures = mpo.filter((m) => !cables.includes(m));
  const pris = new Set<Longueur>();
  const out: Troncon[] = [];
  for (const m of mesures) {
    const c = cables
      .filter((c) => !pris.has(c) && c.y - m.y > -m.h * 3 && c.y - m.y < m.h * 12 && Math.abs(centre(c) - centre(m)) < m.h * 8)
      .sort((a, b) => Math.hypot(centre(a) - centre(m), a.y - m.y) - Math.hypot(centre(b) - centre(m), b.y - m.y))[0];
    if (c) pris.add(c);
    out.push({ x: centre(m), y: c ? (m.y + c.y) / 2 : m.y, mesure: m.v, cable: c?.v ?? null });
  }
  for (const c of cables) if (!pris.has(c)) out.push({ x: centre(c), y: c.y, mesure: null, cable: c.v });
  return out;
}

export function lireFeeder(js: Jeton[], mpo: Longueur[], rep: ReturnType<typeof etiquettes>, w: Workload | null): { feeder: CableSegment[]; remarques: string[] } {
  const remarques: string[] = [];
  const tr = tronconsMpo(js, mpo);
  if (!tr.length) return { feeder: [], remarques };
  const nbHubs = Math.max(w?.hubBox ?? 0, ...rep.hubs.map((e) => e.n), 0);
  const nbX = Math.max(w?.xBox ?? 0, ...rep.xbox.map((e) => e.n), 1);
  const nom = (e: Etiquette, type: 'x' | 'h') => (type === 'x' ? `X-BOX${e.n}` : `HUB BOX${e.n}`);
  const feeder: CableSegment[] = [];

  if (rep.xbox.length && rep.hubs.length) {
    // X-Box en double sur le plan (même nom deux fois) : leurs noms ne servent pas, on suit le tableau Workload
    const noms = rep.xbox.map((e) => e.n);
    const doublons = new Set(noms).size < noms.length;
    const xCol = Math.min(...rep.xbox.map((e) => e.x0));
    const hubsY = rep.hubs.map((e) => e.y).sort((a, b) => a - b);
    const bande = hubsY.length > 1 ? Math.min(...hubsY.slice(1).map((y, i) => y - hubsY[i]).filter((d) => d > 1)) * 0.7 : Infinity;
    const cibles = [...rep.xbox.map((e) => ({ e, t: 'x' as const })), ...rep.hubs.map((e) => ({ e, t: 'h' as const }))];
    const chemins = new Map<string, { depuis: string; vers: string; hub: number | null; y: number; tr: Troncon[] }>();
    const ajouter = (depuis: string, vers: string, hub: number | null, t: Troncon) => {
      const k = `${depuis}>${vers}`;
      const c = chemins.get(k) ?? { depuis, vers, hub, y: t.y, tr: [] };
      c.tr.push(t);
      chemins.set(k, c);
    };
    const pon = tr.filter((t) => t.x < xCol);
    if (doublons) {
      // PON → X-Box : une ligne par X-Box, de haut en bas (plusieurs tronçons sur une ligne = jonctions)
      const lignesPon: Troncon[][] = [];
      for (const t of [...pon].sort((a, b) => a.y - b.y)) {
        const der = lignesPon[lignesPon.length - 1];
        if (der && t.y - der[0].y < mediane(mpo.map((m) => m.h)) * 6) der.push(t);
        else lignesPon.push([t]);
      }
      lignesPon.forEach((l, k) => l.forEach((t) => ajouter('PON', `X-BOX${k + 1}`, null, t)));
    } else {
      // PON → X-Box : l'étiquette X-Box la plus proche à droite
      for (const t of pon) {
        const x = rep.xbox.filter((e) => e.x > t.x).sort((a, b) => a.x - t.x + 2 * Math.abs(a.y - t.y) - (b.x - t.x + 2 * Math.abs(b.y - t.y)))[0];
        if (x) ajouter('PON', nom(x, 'x'), null, t);
      }
    }
    for (const t of tr.filter((t) => t.x >= xCol)) {
      // vers : la boîte à droite dont l'étiquette est juste au-dessus du câble ; depuis : la X-Box à gauche
      const droite = cibles
        .filter(({ e }) => e.x > t.x && e.y <= t.y + e.h * 1.5 && t.y - e.y < bande)
        .sort((a, b) => a.e.x - b.e.x || b.e.y - a.e.y)[0];
      if (!droite) continue;
      const hub = droite.t === 'h' ? droite.e.n : null;
      let depuis: string;
      if (doublons) {
        if (hub == null) continue;
        depuis = `X-BOX${xBoxDuHub(hub, nbHubs, nbX)}`;
      } else {
        const gauche = rep.xbox.filter((e) => e.x < t.x && e.y <= t.y + e.h * 1.5).sort((a, b) => b.y - a.y || b.x - a.x)[0];
        depuis = gauche ? nom(gauche, 'x') : 'PON';
      }
      ajouter(depuis, nom(droite.e, droite.t), hub, t);
    }
    const ordre = (s: string) => (s === 'PON' ? 0 : s.startsWith('X') ? 1 : 2);
    for (const c of [...chemins.values()].sort((a, b) => ordre(a.depuis) - ordre(b.depuis) || a.vers.localeCompare(b.vers))) {
      const ts = c.tr.sort((a, b) => a.x - b.x);
      ts.forEach((t, k) => {
        const depuis = k === 0 ? c.depuis : `JONCTION ${k} ${c.vers}`;
        const vers = k === ts.length - 1 ? c.vers : `JONCTION ${k + 1} ${c.vers}`;
        feeder.push(segMpo(depuis, vers, c.hub, t.mesure, t.cable));
      });
    }
  } else {
    // pas de noms lisibles : colonnes (PON → X-Box, puis X-Box → Hub Box), de haut en bas
    const h = mediane(mpo.map((m) => m.h));
    const cols: Troncon[][] = [];
    for (const t of [...tr].sort((a, b) => a.x - b.x)) {
      const der = cols[cols.length - 1];
      if (der && t.x - der[der.length - 1].x < h * 8) der.push(t);
      else cols.push([t]);
    }
    if (cols.length === 2 && cols[0].length === nbX && cols[1].length === Math.max(nbHubs, 1)) {
      cols[0].sort((a, b) => a.y - b.y).forEach((t, k) => feeder.push(segMpo('PON', `X-BOX${k + 1}`, null, t.mesure, t.cable)));
      cols[1].sort((a, b) => a.y - b.y).forEach((t, k) => feeder.push(segMpo(`X-BOX${xBoxDuHub(k + 1, nbHubs, nbX)}`, `HUB BOX${k + 1}`, k + 1, t.mesure, t.cable)));
    } else {
      [...tr].sort((a, b) => a.x - b.x || a.y - b.y).forEach((t) => feeder.push(segMpo('?', '?', null, t.mesure, t.cable)));
      remarques.push('Câbles MPO lus sans les noms des boîtiers : compléter « depuis » et « vers ».');
    }
  }
  feeder.forEach((f, k) => (f.ordre = k + 1));
  return { feeder, remarques };
}

/** Analyse du schéma de splicing : Workload, feeder MPO, câbles de chaque Hub Box */
export function analyserSchema(s: SchemaLu) {
  const rep = etiquettes(s.lignes, s.largeur);
  const workload = lireWorkload(s.jetons, s.largeur);
  const ls = longueursDe(s.jetons).filter((l) => l.x0 < s.largeur * 0.85);
  const hD = mediane(ls.map((l) => l.h));
  const dist = ls.filter((l) => l.h <= hD * 1.4);
  const mpo = ls.filter((l) => l.h > hD * 1.4);
  const h = lireHubs(s.jetons, dist, rep);
  const f = lireFeeder(s.jetons, mpo, rep, workload);
  return { workload, hubs: h.hubs, feeder: f.feeder, remarques: [...f.remarques, ...h.remarques], rep };
}

// ─── Lecture du plan ─────────────────────────────────────────────────────────
export interface DesignLuPdf {
  garde: Partial<DesignZone>;
  /** chiffres du tableau Workload (null : tableau non trouvé) */
  workload: Workload | null;
  feeder: CableSegment[];
  hubs: Record<number, CableSegment[]>;
  remarques: string[];
  pageSchema: number | null;
  /** texte de chaque page (noms des boîtiers) */
  pages: string[];
}

interface DocPdf {
  numPages: number;
  getPage(n: number): Promise<PagePdf>;
}

/** Zone, code site et date tirés du nom du fichier et du schéma quand la page de garde est dessinée */
function completerGarde(garde: Partial<DesignZone>, nomFichier: string, pagesTexte: string[], lignesSchema: Jeton[], largeur: number): Partial<DesignZone> {
  const g = { ...garde };
  if (!g.site) {
    // code du site : « CA3Z16 » (seul, ou dans « CA3Z16H1 », « CA3Z16X2 »), hors légende
    const codes = new Map<string, number>();
    for (const l of lignesSchema) {
      if (l.x0 > largeur * 0.85) continue;
      const m = compact(l.s).match(/^([A-Z]{1,3}\d[A-Z]\d{2})([HX]\d)?$/);
      if (m) codes.set(m[1], (codes.get(m[1]) ?? 0) + (m[2] ? 2 : 1));
    }
    const best = [...codes].sort((a, b) => b[1] - a[1])[0];
    if (best) g.site = best[0];
  }
  if (!g.site) {
    // noms des boîtiers écrits ailleurs dans le plan (« CA3Z05X1 »)
    const m = pagesTexte.join(' ').match(/\b([A-Z]{1,3}\d[A-Z]\d{2})[HX]\d\b/);
    if (m) g.site = m[1];
  }
  if (!g.zone) {
    const z = nomFichier.match(/Zone[\s_-]*(\d{1,3})/i);
    if (z) g.zone = `ZONE${Number(z[1])}`;
  }
  if (!g.datePlan) {
    const d = nomFichier.match(/(?:^|[^\d])(20\d{2})(\d{2})(\d{2})(?:[^\d]|$)/);
    if (d && Number(d[2]) >= 1 && Number(d[2]) <= 12 && Number(d[3]) >= 1 && Number(d[3]) <= 31) g.datePlan = `${d[3]}/${d[2]}/${d[1]}`;
  }
  return g;
}

/** Note d'une page pour trouver le schéma de splicing (mots du schéma écrits en texte) */
const noteSchema = (t: string) =>
  (t.match(/MPO/gi)?.length ?? 0) * 3 + (t.match(/Pon\s*board/gi)?.length ?? 0) * 5 + (t.match(/HUB\s*-?\s*B\s*OX/gi)?.length ?? 0) * 3 + (t.match(/\bSP\s?\d{1,2}\b/g)?.length ?? 0);

/** Lit un plan déjà ouvert avec pdf.js (utilisé par lireDesignPdf, et par les essais hors navigateur) */
export async function lireDesignDoc(doc: DocPdf, OPS: Record<string, number>, nomFichier: string, progres?: (t: string) => void): Promise<DesignLuPdf> {
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push(
      tc.items
        .map((it) => (it && typeof it === 'object' && 'str' in it ? String((it as ItemTexte).str).replace(/­/g, '-') : ''))
        .filter(Boolean)
        .join(' '),
    );
  }
  const res: DesignLuPdf = { garde: lirePageGarde(pages[0] ?? ''), workload: null, feeder: [], hubs: {}, remarques: [], pageSchema: null, pages };

  // schéma de splicing : la page qui nomme les câbles MPO, la Pon board, les Hub Box et les splitters
  const notes = pages.map(noteSchema);
  let candidates = notes
    .map((n, i) => ({ n, i }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.i);
  if (!candidates.length) candidates = pages.map((_, i) => i).reverse(); // tout est dessiné : on essaie chaque page
  // la meilleure des pages candidates (le tableau Workload est sur toutes les pages : il ne suffit pas)
  let meilleur: { i: number; schema: SchemaLu; a: ReturnType<typeof analyserSchema>; note: number } | null = null;
  for (const i of candidates.slice(0, 3)) {
    progres?.(`Lecture du schéma (page ${i + 1})…`);
    const schema = await lireSchema(await doc.getPage(i + 1), OPS);
    const a = analyserSchema(schema);
    const nbDist = Object.values(a.hubs)
      .flat()
      .filter((s) => s.mesureM != null || s.cableM != null).length;
    const note = nbDist + a.feeder.length * 4 + (a.workload ? 10 : 0);
    if (!meilleur || note > meilleur.note) meilleur = { i, schema, a, note };
    if (nbDist >= 8 && a.feeder.length) break;
  }
  if (meilleur && meilleur.note > 0) {
    const { i, schema, a } = meilleur;
    res.pageSchema = i + 1;
    res.workload = a.workload;
    res.hubs = a.hubs;
    res.feeder = a.feeder;
    res.remarques.push(...a.remarques);
    res.garde = completerGarde(res.garde, nomFichier, pages, schema.lignes, schema.largeur);
    if (res.workload) {
      const r = remarqueXBox(pages, res.workload);
      if (r) res.remarques.push(r);
      const lus = Object.values(a.hubs)
        .flat()
        .filter((s) => s.mesureM != null || s.cableM != null).length;
      const attendus = res.workload.subBox + res.workload.endBox;
      if (lus && attendus && lus !== attendus)
        res.remarques.push(
          `Le schéma montre ${lus} câbles de distribution, mais le tableau Workload compte ${attendus} boîtiers (${res.workload.subBox} Sub Box + ${res.workload.endBox} End Box) : à vérifier avec Huawei.`,
        );
    }
  } else res.garde = completerGarde(res.garde, nomFichier, pages, [], 1);
  return res;
}

/**
 * Lit le plan : page de garde, tableau Workload, câbles feeder MPO et câbles de chaque Hub Box
 * (texte du PDF ou chiffres dessinés). `progres` reçoit un texte d'avancement.
 */
export async function lireDesignPdf(fichier: File, progres?: (t: string) => void): Promise<DesignLuPdf> {
  progres?.('Ouverture du PDF…');
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await fichier.arrayBuffer()) }).promise;
  try {
    return await lireDesignDoc(doc as unknown as DocPdf, pdfjs.OPS as unknown as Record<string, number>, fichier.name, progres);
  } finally {
    await doc.destroy();
  }
}
