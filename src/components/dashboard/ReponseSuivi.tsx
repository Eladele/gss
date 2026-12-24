// Réponse au « Suivi quotidien » : on choisit le fichier reçu, l'application lit les fiches GSS de
// chaque FGP et rend le même fichier rempli avec les réponses seulement (date prévue, réponse,
// commentaire) : pas de colonne ni d'onglet en plus, les chiffres déjà dans le fichier ne sont pas
// répétés. Le détail (état dans GSS, motifs) reste visible ici à l'écran. Les équipes n'apparaissent pas.
import { useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';
import type ExcelJS from 'exceljs';
import { Button, Modal, Select, useToast } from '@/components/ui';
import { donneesSuivi } from '@/lib/suiviQuotidienService';
import {
  LIBELLE_ETAT,
  calculerSuivi,
  fgpsRdop,
  lignesRdop,
  lignesSuivi,
  lireClasseur,
  nomReponse,
  remplirClasseur,
  repondreRdop,
  texteFiches,
  type EtatGss,
  type FicheGss,
  type LigneRdop,
  type ReponseRdop,
  type ResultatSuivi,
} from '@/utils/suiviQuotidien';
import { cleFgp } from '@/utils/dechargesImport';
import { downloadWorkbookBuffer } from '@/utils/stats';
import { errMsg } from '@/utils';

const COULEUR: Record<EtatGss, string> = {
  en_cours: 'bg-blue-50 text-blue-800 border-blue-200',
  en_attente: 'bg-orange-50 text-orange-800 border-orange-200',
  faite: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  non_faite: 'bg-red-50 text-red-800 border-red-200',
  absente: 'bg-amber-50 text-amber-900 border-amber-300',
};

const aujourdhui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

type Filtre = 'tout' | EtatGss | 'repetees';

export default function ReponseSuivi({ onClose }: { onClose: () => void }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState('');
  const [nom, setNom] = useState('');
  const [wb, setWb] = useState<ExcelJS.Workbook | null>(null);
  const [res, setRes] = useState<ResultatSuivi | null>(null);
  const [rdop, setRdop] = useState<Map<string, FicheGss[]>>(new Map());
  const [lignesR, setLignesR] = useState<(LigneRdop & ReponseRdop)[]>([]);
  const [filtre, setFiltre] = useState<Filtre>('tout');
  const [dechargesLues, setDechargesLues] = useState(true);

  const lire = async (f: File) => {
    setBusy('Lecture du fichier…');
    setRes(null);
    try {
      const classeur = await lireClasseur(await f.arrayBuffer());
      const lignes = lignesSuivi(classeur);
      const fgpRdop = fgpsRdop(classeur);
      setBusy(`Recherche de ${lignes.length} FGP dans GSS…`);
      const d = await donneesSuivi([...lignes.map((l) => l.fgp), ...fgpRdop]);
      const r = calculerSuivi(lignes, d.fiches, d.passages, aujourdhui());
      const fichesR = new Map<string, FicheGss[]>();
      for (const fgp of fgpRdop) fichesR.set(cleFgp(fgp), d.fiches.get(cleFgp(fgp)) ?? []);
      setWb(classeur);
      setNom(f.name);
      setRes(r);
      setDechargesLues(d.dechargesLues);
      setRdop(fichesR);
      setLignesR(lignesRdop(classeur).map((l) => ({ ...l, ...repondreRdop(l, l.fgp ? (fichesR.get(cleFgp(l.fgp)) ?? []) : [], aujourdhui()) })));
    } catch (e) {
      showToast(errMsg(e, 'Fichier illisible'), 'error');
    } finally {
      setBusy('');
    }
  };

  const telecharger = async () => {
    if (!wb || !res) return;
    setBusy('Préparation du fichier…');
    try {
      // le classeur est relu à chaque téléchargement : un second clic ne double pas les colonnes
      const copie = await lireClasseur(await wb.xlsx.writeBuffer());
      remplirClasseur(copie, res, rdop, aujourdhui());
      downloadWorkbookBuffer((await copie.xlsx.writeBuffer()) as ArrayBuffer, nomReponse(nom));
    } catch (e) {
      showToast(errMsg(e, 'Export impossible'), 'error');
    } finally {
      setBusy('');
    }
  };

  const lignes = res
    ? res.lignes.filter((l) => (filtre === 'tout' ? true : filtre === 'repetees' ? l.nbNonFait > 1 || l.fiches.length > 1 : l.etat === filtre))
    : [];

  return (
    <Modal open onClose={onClose} title="Répondre au suivi quotidien" size="xl">
      <div className="space-y-4">
        <p className="text-xs text-slate-500">
          Choisissez le fichier « Suivi quotidien » reçu. Pour chaque FGP, GSS remplit la date prévue, la réponse et le commentaire ;
          l’onglet RDOP est répondu ligne par ligne. Le fichier rendu contient seulement ces réponses : rien n’est ajouté, les
          chiffres déjà présents ne sont pas répétés, et les équipes n’apparaissent pas. Les réponses déjà écrites sont gardées.
          Un dérangement sans fiche GSS ces 3 derniers jours est signalé « pas dans les fiches GSS » (peut-être un câble distribution
          coupé) : sa fiche ancienne n’est pas reprise. Le détail de chaque fiche reste visible ci-dessous, à l’écran.
        </p>
        <label className="flex items-center gap-2 cursor-pointer">
          <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold hover:bg-slate-50">
            <Upload className="w-4 h-4" /> {nom ? 'Choisir un autre fichier' : 'Choisir le fichier Excel'}
          </span>
          {nom && <span className="text-xs text-slate-500 truncate">{nom}</span>}
          <input
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void lire(f);
              e.target.value = '';
            }}
          />
        </label>
        {busy && <p className="text-sm text-blue-700 animate-pulse">{busy}</p>}

        {res && !dechargesLues && (
          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
            Décharges non indiquées : la table des décharges importées n’existe pas encore (exécuter supabase_decharges_importees.sql).
          </p>
        )}
        {res && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(Object.keys(LIBELLE_ETAT) as EtatGss[]).map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setFiltre(filtre === e ? 'tout' : e)}
                  className={`rounded-xl border px-3 py-2 text-left ${COULEUR[e]} ${filtre === e ? 'ring-2 ring-blue-500' : ''}`}
                >
                  <p className="text-xl font-black">{res.parEtat[e]}</p>
                  <p className="text-[11px] font-semibold">{LIBELLE_ETAT[e]}</p>
                </button>
              ))}
            </div>
            {res.motifs.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-xs font-bold text-slate-700 mb-1">Motifs « non fait » (tous les passages de ces instances)</p>
                <div className="flex flex-wrap gap-1.5">
                  {res.motifs.slice(0, 12).map((m) => (
                    <span key={m.motif} className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {m.motif} <b>{m.n}</b>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Select value={filtre} onChange={(e) => setFiltre(e.target.value as Filtre)} className="text-xs w-auto">
                <option value="tout">Toutes les instances ({res.lignes.length})</option>
                <option value="repetees">Plusieurs fiches ou non faites plusieurs fois ({res.lignes.filter((l) => l.nbNonFait > 1 || l.fiches.length > 1).length})</option>
                {(Object.keys(LIBELLE_ETAT) as EtatGss[]).map((e) => (
                  <option key={e} value={e}>
                    {LIBELLE_ETAT[e]} ({res.parEtat[e]})
                  </option>
                ))}
              </Select>
              <Button className="ml-auto" icon={<FileSpreadsheet className="w-4 h-4" />} onClick={telecharger} disabled={!!busy}>
                Télécharger la réponse (Excel)
              </Button>
            </div>
            <div className="overflow-x-auto max-h-[45vh] border border-slate-200 rounded-xl">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="text-left p-2">FGP</th>
                    <th className="text-left p-2">Type</th>
                    <th className="text-left p-2">Zone</th>
                    <th className="text-left p-2">État GSS</th>
                    <th className="text-left p-2">Réponse</th>
                    <th className="p-2">Non faits</th>
                    <th className="text-left p-2">Commentaire et fiches GSS</th>
                  </tr>
                </thead>
                <tbody>
                  {lignes.map((l) => (
                    <tr key={l.ligne} className="border-t border-slate-100 align-top">
                      <td className="p-2 font-mono">{l.fgp}</td>
                      <td className="p-2">{l.type}</td>
                      <td className="p-2">{l.zone}</td>
                      <td className="p-2">
                        <span className={`px-1.5 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${COULEUR[l.etat]}`}>{LIBELLE_ETAT[l.etat]}</span>
                      </td>
                      <td className="p-2 whitespace-nowrap">{l.reponse || <span className="text-amber-700">À compléter</span>}</td>
                      <td className={`p-2 text-center ${l.nbNonFait > 1 ? 'font-bold text-red-700' : ''}`}>{l.nbNonFait || ''}</td>
                      <td className="p-2 text-slate-600">
                        {l.commentaire}
                        {l.fiches.length > 0 && <p className="mt-1 whitespace-pre-line text-[11px] text-slate-500">{texteFiches(l.fiches)}</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {lignesR.length > 0 && (
              <div className="rounded-xl border border-slate-200">
                <p className="text-xs font-bold text-slate-700 px-3 pt-2">Onglet « RDOP à régulariser » : {lignesR.length} ligne(s) répondue(s)</p>
                <table className="w-full text-xs">
                  <tbody>
                    {lignesR.map((l) => (
                      <tr key={l.ligne} className="border-t border-slate-100 align-top">
                        <td className="p-2 font-mono whitespace-nowrap">{l.fgp || '—'}</td>
                        <td className="p-2">{l.motif}</td>
                        <td className="p-2 font-semibold whitespace-nowrap">{l.reponse}</td>
                        <td className="p-2 text-slate-600">{l.commentaire}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
