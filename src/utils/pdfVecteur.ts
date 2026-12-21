// Lecture des chiffres DESSINÉS d'un plan Huawei (PDF AutoCAD) : dans ces plans, les longueurs de
// câble et le tableau Workload ne sont pas du texte mais des traits. On récupère les traits de la
// page (pdf.js), on les regroupe en caractères puis en mots, et chaque caractère est reconnu par
// comparaison de forme avec des modèles de chiffres (pdfModeles.ts). Aucun service extérieur.
import { MODELES_PDF } from './pdfModeles';
import {
  grilleFeeder,
  lirePageGarde,
  rangerLecture,
  remarqueXBox,
  xBoxDuHub,
  type CableSegment,
  type DesignZone,
  type MotLu,
  type Workload,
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
interface TexteLu {
  str: string;
  x: number;
  y: number; // haut du texte (y vers le bas)
  w: number;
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
  getTextContent(): Promise<unknown>;
}

async function traitsPage(page: PagePdf, OPS: Record<string, number>): Promise<Trait[]> {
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
      const point = (x: number, y: number): Pt => [ctm[0] * x + ctm[2] * y + ctm[4], H - (ctm[1] * x + ctm[3] * y + ctm[5])];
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
/** Traits consécutifs qui se recouvrent (ou s'emboîtent) = un caractère */
function glyphes(traits: Trait[], maxH = 12): Glyphe[] {
  const g: Glyphe[] = [];
  let cur: Glyphe | null = null;
  for (const s of traits) {
    const h = s.y1 - s.y0;
    const w = s.x1 - s.x0;
    if (h > maxH || w > maxH) {
      cur = null;
      continue;
    }
    if (cur) {
      const ov = Math.min(cur.x1, s.x1) - Math.max(cur.x0, s.x0);
      const etroit = Math.max(0.3, Math.min(cur.x1 - cur.x0, w));
      const vert = s.y1 >= cur.y0 - 0.5 && s.y0 <= cur.y1 + 0.5;
      const dedans = (s.x0 >= cur.x0 - 0.1 && s.x1 <= cur.x1 + 0.1) || (cur.x0 >= s.x0 - 0.1 && cur.x1 <= s.x1 + 0.1);
      if (vert && (ov > 0.4 * etroit || dedans)) {
        cur.st.push(s);
        cur.x0 = Math.min(cur.x0, s.x0);
        cur.x1 = Math.max(cur.x1, s.x1);
        cur.y0 = Math.min(cur.y0, s.y0);
        cur.y1 = Math.max(cur.y1, s.y1);
        continue;
      }
    }
    cur = { st: [s], x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 };
    g.push(cur);
  }
  return g;
}

/** Caractères consécutifs sur la même ligne, peu espacés = un mot */
function mots(g: Glyphe[]): MotDessine[] {
  const ws: MotDessine[] = [];
  let cur: (MotDessine & { top: number }) | null = null;
  for (const c of g) {
    const h = Math.max(c.y1 - c.y0, 0.5);
    if (cur && Math.abs(c.y1 - cur.base) < cur.h * 0.3 + 0.3 && c.x0 - cur.x1 < cur.h * 0.8 && c.x0 > cur.x0 && c.y0 > cur.base - cur.h * 1.3) {
      cur.g.push(c);
      cur.x1 = Math.max(cur.x1, c.x1);
      cur.h = Math.max(cur.h, h);
      cur.top = Math.min(cur.top, c.y0);
    } else {
      cur = { g: [c], x0: c.x0, x1: c.x1, base: c.y1, top: c.y0, h };
      ws.push(cur);
    }
  }
  return ws;
}

// ─── Reconnaissance des caractères ───────────────────────────────────────────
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
  return pts;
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
  return { c: k[0], pts };
});
const SEUIL = 0.1; // au-delà : pas un chiffre (lettre, symbole)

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

const CHAMPS_COLONNE: (keyof Workload)[] = ['odf', 'hubBox', 'xBox', 'subBox', 'endBox', 'poteauxB2', 'poteauxC1', 'poteauxC2', 'poteauxD1', 'totalPoteauxIndique'];

/** Tableau Workload : la colonne de 10 nombres à droite de la page (ODF … TOTAL POLE), HP et Ports au-dessus */
function lireWorkload(ws: MotDessine[], W: number): Workload | null {
  const nombres = ws
    .filter((w) => w.x0 > W * 0.7 && w.h > 3)
    .map((w) => ({ w, r: lireNombre(w, false) }))
    .filter((x): x is { w: MotDessine; r: { v: number; suf: string } } => !!x.r);
  // colonne : 10 nombres alignés (à 8 unités près), de même taille, régulièrement espacés de haut en bas
  type N = (typeof nombres)[number];
  const tries = [...nombres].sort((a, b) => a.w.base - b.w.base);
  let col: N[] | null = null;
  for (const depart of tries) {
    const chaine: N[] = [depart];
    let pas = 0;
    for (const n of tries) {
      const der = chaine[chaine.length - 1];
      if (n.w.base <= der.w.base || Math.abs(n.w.x0 - depart.w.x0) >= 8 || Math.abs(n.w.h - depart.w.h) >= 0.6) continue;
      const ecart = n.w.base - der.w.base;
      if (ecart < depart.w.h * 1.4 || ecart > depart.w.h * 4) continue;
      if (pas && Math.abs(ecart - pas) > pas * 0.3) continue;
      if (!pas) pas = ecart;
      chaine.push(n);
      if (chaine.length === CHAMPS_COLONNE.length) break;
    }
    if (chaine.length === CHAMPS_COLONNE.length && (!col || chaine[0].w.x0 > col[0].w.x0)) col = chaine;
  }
  if (!col) return null;
  const w: Workload = { hp: 0, ports: 0, odf: 0, hubBox: 0, xBox: 0, subBox: 0, endBox: 0, poteauxB2: 0, poteauxC1: 0, poteauxC2: 0, poteauxD1: 0, totalPoteauxIndique: 0 };
  CHAMPS_COLONNE.forEach((k, i) => (w[k] = col[i].r.v));
  const pas = (col[col.length - 1].w.base - col[0].w.base) / (col.length - 1);
  const haut = nombres
    .filter((n) => n.w.base < col[0].w.base - pas * 0.5 && n.w.base > col[0].w.base - pas * 1.6 && Math.abs(n.w.h - col[0].w.h) < 1)
    .sort((a, b) => a.w.x0 - b.w.x0);
  if (haut.length >= 2) {
    w.hp = haut[0].r.v;
    w.ports = haut[haut.length - 1].r.v;
  }
  return w;
}

const segMpo = (depuis: string, vers: string, hub: number | null, mesureM: number | null, cableM: number | null): CableSegment => ({
  ...grilleFeeder(1, 1)[0],
  depuis,
  vers,
  hub,
  mesureM,
  cableM,
});

/**
 * Lit le plan : page de garde (texte), tableau Workload, câbles feeder MPO et câbles de chaque Hub Box
 * (chiffres dessinés). `progres` reçoit un texte d'avancement.
 */
export async function lireDesignPdf(fichier: File, progres?: (t: string) => void): Promise<DesignLuPdf> {
  progres?.('Ouverture du PDF…');
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await fichier.arrayBuffer()) }).promise;
  try {
    const textes: TexteLu[][] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const H = page.view[3];
      const tc = await page.getTextContent();
      textes.push(
        tc.items.flatMap((it) =>
          'str' in it ? [{ str: it.str.replace(/\u00ad/g, '-'), x: it.transform[4], y: H - it.transform[5] - Math.abs(it.transform[3]), w: it.width }] : [],
        ),
      );
    }
    const pages = textes.map((t) => t.map((x) => x.str).join(' '));
    const res: DesignLuPdf = { garde: lirePageGarde(pages[0] ?? ''), workload: null, feeder: [], hubs: {}, remarques: [], pageSchema: null, pages };

    // schéma de splicing : la page qui nomme les Hub Box
    const iSchema = textes.findIndex((t) => t.some((x) => /HUB\s*BOX\s*\d/i.test(x.str)));
    if (iSchema < 0) return res;
    res.pageSchema = iSchema + 1;
    progres?.(`Lecture des chiffres dessinés (page ${iSchema + 1})…`);
    const page = await doc.getPage(iSchema + 1);
    const W = page.view[2];
    const ws = mots(glyphes(await traitsPage(page as unknown as PagePdf, pdfjs.OPS as unknown as Record<string, number>)));

    res.workload = lireWorkload(ws, W);
    const nbHubs = res.workload?.hubBox || 0;

    // repères en texte : Hub Box et X-Box
    const labelsHub = textes[iSchema]
      .map((t) => ({ t, m: t.str.match(/HUB\s*BOX\s*(\d+)/i) }))
      .filter((x) => x.m)
      .map((x) => ({ hub: Number(x.m![1]), x: x.t.x, y: x.t.y }))
      .sort((a, b) => a.y - b.y);
    const labelsX = textes[iSchema].filter((t) => /X\W?BOX/i.test(t.str));

    // longueurs : chiffres suivis de m / M
    const longueurs = ws
      .filter((w) => w.h > 1 && w.h < 8)
      .map((w) => ({ w, r: lireNombre(w, true) }))
      .filter((x): x is { w: MotDessine; r: { v: number; suf: string } } => !!x.r);

    // Hub Box : longueurs à droite de l'étiquette, jusqu'à l'étiquette suivante
    const xHub = labelsHub.length ? Math.min(...labelsHub.map((l) => l.x)) : Infinity;
    labelsHub.forEach((l, i) => {
      const fin = labelsHub[i + 1]?.y ?? Infinity;
      const dedans = longueurs.filter((x) => x.w.x0 >= l.x - 5 && x.w.base > l.y && x.w.base < fin);
      const motsLus: MotLu[] = dedans.map((x) => ({ text: `${x.r.v}m`, x: (x.w.x0 + x.w.x1) / 2, y: x.w.base - x.w.h / 2, h: x.w.h }));
      if (motsLus.length >= 8) res.hubs[l.hub] = rangerLecture(motsLus, l.hub).segments;
    });

    // feeder MPO : longueurs à gauche des Hub Box ; le câble a « MPO Cable-12FO » écrit juste dessous
    const mpo = longueurs.filter((x) => x.w.x1 < xHub - 5);
    const sousTexte = (w: MotDessine) => ws.some((o) => o !== w && o.base > w.base + 0.5 && o.base < w.base + w.h * 2.2 && o.x1 > w.x0 - w.h && o.x0 < w.x1 + w.h);
    const cables = mpo.filter((x) => sousTexte(x.w));
    const mesures = mpo.filter((x) => !cables.includes(x));
    const pris = new Set<unknown>();
    const paires = mesures
      .map((m) => {
        const c = cables
          .filter((c) => !pris.has(c))
          .sort((a, b) => Math.hypot(a.w.x0 - m.w.x0, (a.w.base - m.w.base) * 0.5) - Math.hypot(b.w.x0 - m.w.x0, (b.w.base - m.w.base) * 0.5))[0];
        if (c) pris.add(c);
        return { x: m.w.x0, y: m.w.base, mesure: m.r.v, cable: c?.r.v ?? null };
      })
      .sort((a, b) => a.y - b.y || a.x - b.x);
    const xX = labelsX.length ? Math.max(...labelsX.map((t) => t.x + t.w)) : NaN;
    const xXg = labelsX.length ? Math.min(...labelsX.map((t) => t.x)) : NaN;
    const pon = paires.filter((p) => !Number.isNaN(xXg) && p.x < xXg);
    const versHub = paires.filter((p) => Number.isNaN(xX) || p.x > xX);
    const nbX = Math.max(pon.length, res.workload?.xBox || 0, 1);
    const nbH = Math.max(nbHubs, labelsHub.length);
    pon.forEach((p, k) => res.feeder.push(segMpo('PON', `X-BOX${k + 1}`, null, p.mesure, p.cable)));
    for (const l of labelsHub) {
      const fin = labelsHub[labelsHub.indexOf(l) + 1]?.y ?? Infinity;
      const morceaux = versHub.filter((p) => p.y > l.y - 5 && p.y < fin - 5).sort((a, b) => a.x - b.x);
      const xb = `X-BOX${xBoxDuHub(l.hub, nbH, nbX)}`;
      morceaux.forEach((p, k) => {
        const depuis = k === 0 ? xb : `JONCTION ${k} HUB BOX${l.hub}`;
        const vers = k === morceaux.length - 1 ? `HUB BOX${l.hub}` : `JONCTION ${k + 1} HUB BOX${l.hub}`;
        res.feeder.push(segMpo(depuis, vers, l.hub, p.mesure, p.cable));
      });
    }
    res.feeder.forEach((f, k) => (f.ordre = k + 1));

    if (res.workload) {
      const r = remarqueXBox(pages, res.workload);
      if (r) res.remarques.push(r);
    }
    return res;
  } finally {
    await doc.destroy();
  }
}
