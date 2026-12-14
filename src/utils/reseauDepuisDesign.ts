// Arborescence réseau d'une zone construite depuis le design PDF importé (Déploiement) :
// OLT → X-BOX (câbles MPO depuis le PON) → HUB-BOX (MPO, jonction éventuelle) →
// port de la Hub Box (splitter + sortie) → SUB-BOX → SUB-BOX → SUB-BOX → END-BOX (distribution).
// Mêmes règles que la saisie manuelle : chaque nœud pointe son parent et le port du parent.
// Logique pure, sans base ni navigateur.
import type { NoeudReseau } from '@/types';
import { aValeur, xBoxDuHub, type CableSegment, type DesignZone } from './designZone';

export type NoeudGenere = Omit<NoeudReseau, 'createdAt'>;

const somme = (vals: (number | null)[]) => (vals.some((v) => v != null) ? vals.reduce<number>((a, v) => a + (v ?? 0), 0) : undefined);
const numero = (nom: string, prefixe: RegExp) => Number(nom.toUpperCase().match(prefixe)?.[1] ?? NaN);

/** Port de la Hub Box pour une sortie de splitter : SP1 sortie 1 → 1, SP1 sortie 2 → 2, SP2 sortie 1 → 3… */
export const portHub = (splitter: number, sortie: number) => ((splitter - 1) % 4) * 2 + sortie;

/** Port de l'X-Box où arrive une Hub Box : HUB BOX1 → 5, HUB BOX2 → 6, HUB BOX3 → 7, HUB BOX4 → 8 */
export const portXBox = (hub: number) => hub + 4;

export function reseauDepuisDesign(zone: string, design: DesignZone | null, cables: CableSegment[], nouvelId: () => string): NoeudGenere[] {
  const w = design?.workload;
  const mpo = cables.filter((c) => c.nature === 'mpo').sort((a, b) => a.ordre - b.ordre);
  const dist = cables.filter((c) => c.nature === 'distribution' && c.hub != null && c.splitter != null && c.port != null);

  // X-Box et Hub Box : celles du tableau Workload, des câbles MPO et des câbles de distribution
  const xNums = new Set<number>();
  const hNums = new Set<number>();
  for (let x = 1; x <= (w?.xBox ?? 0); x++) xNums.add(x);
  for (let h = 1; h <= (w?.hubBox ?? 0); h++) hNums.add(h);
  for (const c of mpo)
    for (const nom of [c.depuis, c.vers]) {
      const x = numero(nom, /^X\W?BOX\s*(\d+)/);
      const h = numero(nom, /^HUB\s*BOX\s*(\d+)/);
      if (x) xNums.add(x);
      if (h) hNums.add(h);
    }
  dist.forEach((c) => hNums.add(c.hub!));
  if (!xNums.size && hNums.size) xNums.add(1);

  const out: NoeudGenere[] = [];
  const noeud = (n: Omit<NoeudGenere, 'id' | 'zone'>): NoeudGenere => {
    const r = { id: nouvelId(), zone, ...n };
    out.push(r);
    return r;
  };

  const xs = [...xNums].sort((a, b) => a - b);
  const hs = [...hNums].sort((a, b) => a - b);
  const olt = noeud({
    type: 'olt',
    nom: design?.site ? `OLT ${design.site}` : 'OLT',
    parentId: null,
    nbPorts: xs.length,
    portsOccupes: xs.length,
    coordonnees: design?.oltGps || undefined,
    notes: design?.fichier ? `Généré depuis le design ${design.fichier}` : 'Généré depuis le design de la zone',
  });

  // ─── X-Box : câble PON → X-BOXn
  const hubsDeX = (x: number) => hs.filter((h) => xDuHub(h) === x);
  const xDuHub = (h: number): number => {
    const arrivee = mpo.find((c) => numero(c.vers, /^HUB\s*BOX\s*(\d+)/) === h);
    let depuis = arrivee?.depuis ?? '';
    if (/^JONCTION/i.test(depuis)) depuis = mpo.find((c) => c.vers === depuis)?.depuis ?? '';
    return numero(depuis, /^X\W?BOX\s*(\d+)/) || xBoxDuHub(h, Math.max(hs.length, 1), Math.max(xs.length, 1));
  };
  const xBoxes = new Map<number, NoeudGenere>();
  xs.forEach((x, i) => {
    const c = mpo.find((s) => numero(s.vers, /^X\W?BOX\s*(\d+)/) === x);
    const nb = hubsDeX(x).length;
    xBoxes.set(
      x,
      noeud({
        type: 'x_box',
        nom: `X-BOX${x}`,
        parentId: olt.id,
        parentPort: i, // ports de l'OLT numérotés depuis 0 : X-BOX1 → 0, X-BOX2 → 1
        nbPorts: 8,
        cableSn: c ? `MPO ${c.depuis} → ${c.vers}` : undefined,
        cableDistanceReelleM: c?.mesureM ?? undefined,
        cableLongueurM: c?.cableM ?? undefined,
        portsOccupes: nb,
      }),
    );
  });

  // ─── Hub Box : câble X-BOX → HUB BOXn (bout à bout s'il passe par une jonction)
  for (const h of hs) {
    const x = xDuHub(h);
    const parent = xBoxes.get(x) ?? xBoxes.get(xs[0])!;
    const arrivee = mpo.find((c) => numero(c.vers, /^HUB\s*BOX\s*(\d+)/) === h);
    const troncons = arrivee ? [arrivee, ...(/^JONCTION/i.test(arrivee.depuis) ? mpo.filter((c) => c.vers === arrivee.depuis) : [])] : [];
    const branches = new Set(dist.filter((c) => c.hub === h && aValeur(c)).map((c) => portHub(c.splitter!, c.port!)));
    const hub = noeud({
      type: 'hub_box',
      nom: `HUB BOX${h}`,
      parentId: parent.id,
      parentPort: portXBox(h), // HUB BOX1 → 5, HUB BOX2 → 6 (X-BOX1) ; HUB BOX3 → 7, HUB BOX4 → 8 (X-BOX2)
      cableSn: troncons.length ? `MPO X-BOX${x} → HUB BOX${h}${troncons.length > 1 ? ' (jonction)' : ''}` : undefined,
      cableDistanceReelleM: somme(troncons.map((t) => t.mesureM)),
      cableLongueurM: somme(troncons.map((t) => t.cableM)),
      nbPorts: 8,
      portsOccupes: branches.size,
    });

    // ─── Branches : une par sortie de splitter, jusqu'au dernier tronçon renseigné
    const parSortie = new Map<number, CableSegment[]>();
    for (const c of dist.filter((d) => d.hub === h)) {
      const p = portHub(c.splitter!, c.port!);
      parSortie.set(p, [...(parSortie.get(p) ?? []), c]);
    }
    for (const [port, segs] of [...parSortie.entries()].sort((a, b) => a[0] - b[0])) {
      const tri = segs.sort((a, b) => a.ordre - b.ordre);
      let dernier = -1;
      tri.forEach((s, k) => aValeur(s) && (dernier = k));
      let parentId = hub.id;
      tri.slice(0, dernier + 1).forEach((s, k) => {
        const fin = s.ordre >= 4;
        const n = noeud({
          type: fin ? 'end_box' : 'sub_box',
          nom: s.vers,
          parentId,
          parentPort: k === 0 ? port : 1,
          cableSn: `${s.depuis} → ${s.vers}`,
          cableDistanceReelleM: s.mesureM ?? undefined,
          cableLongueurM: s.cableM ?? undefined,
          nbPorts: fin ? 0 : 1,
          portsOccupes: !fin && k < dernier ? 1 : 0,
          notes: `SP${s.splitter} sortie ${s.port}`,
        });
        parentId = n.id;
      });
    }
  }
  return out;
}
