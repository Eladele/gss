// Lecture (OCR) d'une capture d'écran d'une Hub Box du plan Huawei : les longueurs « 303m / 350m »
// de chaque tronçon. Le moteur Tesseract est chargé à la demande depuis un CDN (aucun paquet à
// installer). L'image est agrandie ×3 et passée en noir et blanc avant la lecture : c'est ce qui
// donne la meilleure lecture des chiffres du plan.
import { lireEnteteHub, rangerLecture, type LectureHub, type MotLu } from './designZone';

const CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

export interface MotTesseract {
  text: string;
  confidence?: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}
export interface WorkerTesseract {
  setParameters(p: Record<string, string>): Promise<unknown>;
  recognize(image: HTMLCanvasElement): Promise<{ data: { words?: MotTesseract[]; blocks?: { paragraphs: { lines: { words: MotTesseract[] }[] }[] }[] } }>;
  terminate(): Promise<unknown>;
}
export interface TesseractGlobal {
  createWorker(langs: string, oem?: number, options?: Record<string, unknown>): Promise<WorkerTesseract>;
}

let chargement: Promise<TesseractGlobal> | null = null;
export function chargerTesseract(): Promise<TesseractGlobal> {
  const w = window as unknown as { Tesseract?: TesseractGlobal };
  if (w.Tesseract) return Promise.resolve(w.Tesseract);
  chargement ??= new Promise<TesseractGlobal>((ok, ko) => {
    const s = document.createElement('script');
    s.src = CDN;
    s.async = true;
    s.onload = () => (w.Tesseract ? ok(w.Tesseract) : ko(new Error('Moteur de lecture indisponible')));
    s.onerror = () => {
      chargement = null;
      ko(new Error('Moteur de lecture non chargé : vérifiez la connexion internet'));
    };
    document.head.appendChild(s);
  });
  return chargement;
}

/**
 * Image agrandie puis passée en noir et blanc. `encre` : on ne garde que le noir, le rouge et le
 * bleu du plan (textes) et on efface le cyan des câbles, qui sinon traverse les chiffres.
 */
export async function imageVersCanvas(fichier: Blob, encre = false, facteur?: number): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(fichier);
  const k = facteur ?? (bmp.width > 2000 ? 1 : 3); // une grande capture n'a pas besoin d'être agrandie
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  // noir et blanc : tout ce qui n'est pas clair devient noir (traits du plan, chiffres)
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const noir = encre
      ? d[i + 1] < 160 && !(d[i + 1] - d[i] > 50 && d[i + 2] - d[i] > 50) // peu de vert, et pas cyan
      : 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] <= 170;
    const v = noir ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export const motsDe = (data: Awaited<ReturnType<WorkerTesseract['recognize']>>['data']): MotTesseract[] =>
  data.words ?? (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));

export interface LectureCapture extends LectureHub {
  hubDetecte: number | null;
}

/**
 * Lit plusieurs captures de Hub Box (une par Hub Box). `hubs[i]` : n° de Hub Box choisi pour
 * l'image i (sinon celui lu sur l'image, sinon i + 1). `progres` reçoit un texte d'avancement.
 */
export async function lireCapturesHub(fichiers: Blob[], hubs: (number | null)[], progres?: (t: string) => void): Promise<LectureCapture[]> {
  progres?.('Chargement du moteur de lecture…');
  const T = await chargerTesseract();
  const worker = await T.createWorker('eng', 1);
  try {
    await worker.setParameters({
      tessedit_char_whitelist: '0123456789m/SUBENDHPXO ',
      tessedit_pageseg_mode: '11', // texte épars : les nombres sont dispersés sur le schéma
    });
    const out: LectureCapture[] = [];
    for (let i = 0; i < fichiers.length; i++) {
      progres?.(`Lecture de la capture ${i + 1} sur ${fichiers.length}…`);
      const canvas = await imageVersCanvas(fichiers[i]);
      const { data } = await worker.recognize(canvas);
      const mots: MotLu[] = motsDe(data)
        .filter((m) => m.text?.trim())
        .map((m) => ({ text: m.text.trim(), x: (m.bbox.x0 + m.bbox.x1) / 2, y: (m.bbox.y0 + m.bbox.y1) / 2, h: m.bbox.y1 - m.bbox.y0 }));
      const entete = lireEnteteHub(mots);
      const hub = hubs[i] ?? entete.hub ?? i + 1;
      out.push({ ...rangerLecture(mots, hub), hubDetecte: entete.hub });
    }
    return out;
  } finally {
    await worker.terminate();
  }
}
