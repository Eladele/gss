// Lecture (OCR) d'une capture du schéma de splicing Huawei : les câbles feeder MPO
// (PON → X-Box → Hub Box) avec leur longueur mesurée « 337m » et leur câble « 400m MPO Cable-12FO ».
// Même moteur que les captures de Hub Box (ocrHubBox.ts). Le « 400m » est collé au texte
// « MPO Cable-12FO » : le mode de lecture épars le manque, d'où quatre lectures de la même image
// (chiffres en colonnes, chiffres épars, texte libre pour les noms des boîtiers, en épars puis en colonnes). La lecture est
// aussi sensible à la taille des chiffres : une première lecture mesure leur hauteur, puis l'image
// est agrandie du bon facteur.
import { echelleIdeale, rangerFeeder, type LectureFeeder, type MotLu } from './designZone';
import { chargerTesseract, imageVersCanvas, motsDe, type WorkerTesseract } from './ocrHubBox';

export interface Passe {
  texte: string;
  whitelist: string;
  psm: string;
}
const PASSES: Passe[] = [
  { texte: 'longueurs', whitelist: '0123456789m', psm: '4' }, // blocs de texte en colonne : lit les « 400m » collés à « MPO Cable »
  { texte: 'longueurs', whitelist: '0123456789m', psm: '11' }, // texte épars : complète la lecture précédente
  { texte: 'noms des boîtiers', whitelist: '', psm: '11' }, // X-BOX1, HUB BOX1, MPO Cable-12FO, SP9…
  { texte: 'noms des boîtiers', whitelist: '', psm: '4' }, // complète : lit parfois « BOX3 » que la lecture éparse manque
];

/** Ce dont la lecture a besoin : une image agrandie, et les mots qu'on y lit (le navigateur, ou un test) */
export interface MoteurImage<I> {
  rendre(facteur: number): Promise<I>;
  lire(image: I, passe: Passe): Promise<MotLu[]>;
}

/**
 * Lit une capture. `echelles` : facteurs d'agrandissement à essayer pour la première lecture, dans
 * l'ordre ; le premier qui lit des longueurs sûres donne la taille des chiffres, donc le facteur
 * idéal. Aucun ne lit rien : on garde le premier.
 */
export async function lireImageMpo<I>(
  moteur: MoteurImage<I>,
  echelles: number[],
  opt: { hub?: number | null; nbHubs: number; nbXBox: number },
  progres?: (t: string) => void,
): Promise<LectureFeeder> {
  let k = echelles[0];
  let image = await moteur.rendre(k);
  let sondage: MotLu[] | null = null; // la 1re lecture, gardée si l'image n'a pas besoin d'être refaite
  let trouve = false;
  for (const [i, essai] of echelles.entries()) {
    if (i > 0) {
      progres?.(`réglage de la taille de lecture (${i + 1}/${echelles.length})…`);
      k = essai;
      image = await moteur.rendre(k);
    } else progres?.('lecture des longueurs…');
    const lu = await moteur.lire(image, PASSES[0]);
    const ideal = echelleIdeale(lu, k);
    if (ideal == null) continue;
    trouve = true;
    if (Math.abs(ideal / k - 1) > 0.2) {
      k = ideal;
      image = await moteur.rendre(k);
    } else sondage = lu;
    break;
  }
  if (!trouve && echelles.length > 1) image = await moteur.rendre(echelles[0]); // rien de sûr à aucune taille : taille d'origine
  const mots: MotLu[] = sondage ? [...sondage] : [];
  for (const [i, p] of PASSES.entries()) {
    if (i === 0 && sondage) continue;
    progres?.(`lecture des ${p.texte} (${i + 1}/${PASSES.length})…`);
    mots.push(...(await moteur.lire(image, p)));
  }
  return rangerFeeder(mots, opt);
}

/**
 * Lit plusieurs captures du schéma de splicing. `hubs[i]` : Hub Box choisie pour l'image i
 * (null : celle lue sur l'image). `contexte` : nombre de Hub Box et d'X-Box de la zone, qui décide
 * de l'X-Box de chaque Hub Box. `progres` reçoit un texte d'avancement.
 */
export async function lireCapturesMpo(
  fichiers: Blob[],
  hubs: (number | null)[],
  contexte: { nbHubs: number; nbXBox: number },
  progres?: (t: string) => void,
): Promise<LectureFeeder[]> {
  progres?.('Chargement du moteur de lecture…');
  const T = await chargerTesseract();
  const worker = await T.createWorker('eng', 1);
  try {
    const out: LectureFeeder[] = [];
    for (let i = 0; i < fichiers.length; i++) {
      const prefixe = `Capture ${i + 1} sur ${fichiers.length}`;
      progres?.(`${prefixe} : préparation…`);
      const bmp = await createImageBitmap(fichiers[i]);
      const { width, height } = bmp;
      bmp.close();
      const k0 = width > 2000 ? 1 : 3;
      // tailles à essayer, sans dépasser ~30 millions de pixels (mémoire du navigateur)
      const echelles = [k0, 3, 2, 1.5, 4.5].filter((k, j, t) => t.indexOf(k) === j && width * height * k * k <= 3e7);
      out.push(
        await lireImageMpo(
          { rendre: (k) => imageVersCanvas(fichiers[i], true, k), lire: (c, p) => lirePasse(worker, c, p) },
          echelles.length ? echelles : [1],
          { hub: hubs[i], ...contexte },
          (t) => progres?.(`${prefixe} : ${t}`),
        ),
      );
    }
    return out;
  } finally {
    await worker.terminate();
  }
}

async function lirePasse(worker: WorkerTesseract, canvas: HTMLCanvasElement, p: Passe): Promise<MotLu[]> {
  await worker.setParameters({ tessedit_char_whitelist: p.whitelist, tessedit_pageseg_mode: p.psm });
  const { data } = await worker.recognize(canvas);
  return motsDe(data)
    .filter((m) => m.text?.trim())
    .map((m) => ({ text: m.text.trim(), x: (m.bbox.x0 + m.bbox.x1) / 2, y: (m.bbox.y0 + m.bbox.y1) / 2, h: m.bbox.y1 - m.bbox.y0, conf: m.confidence }));
}
