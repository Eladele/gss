// Import du fichier Excel des interventions FTTH : les fiches faites dont le FGP et le technicien
// se retrouvent dans le fichier passent « Déchargé » (au lieu du clic fiche par fiche).
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, FileSpreadsheet, Upload, Users } from 'lucide-react';
import { Button, Modal, useToast } from '@/components/ui';
import {
  enregistrerAliasTechniciens,
  enregistrerDernierImport,
  fetchAliasTechniciens,
  fetchDernierImportDecharges,
  fichesParClients,
  fichesParFgp,
  enregistrerDechargesImportees,
  marquerDecharges,
  type DernierImportDecharges,
} from '@/lib/dechargesService';
import {
  analyser,
  cleAlias,
  dansPeriode,
  lireInterventions,
  membresEquipes,
  type AliasTechniciens,
  type EtatRapprochement,
  type LigneIntervention,
  type Rapprochement,
} from '@/utils/dechargesImport';
import { downloadWorkbookBuffer } from '@/utils/stats';
import { errMsg } from '@/utils';
import type { Equipe, ProgrammeOT } from '@/types';

type Onglet = EtatRapprochement | 'a_verifier';
const ETATS: { id: Onglet; label: string; cls: string; aide: string }[] = [
  { id: 'a_verifier', label: 'À vérifier', cls: 'bg-amber-50 text-amber-900 border-amber-400', aide: 'Toutes les lignes avec un problème, expliqué ligne par ligne' },
  { id: 'a_decharger', label: 'À décharger', cls: 'bg-violet-50 text-violet-800 border-violet-200', aide: 'Fiche faite sans décharge : passera « Déchargé »' },
  { id: 'deja', label: 'Déjà déchargées', cls: 'bg-slate-50 text-slate-700 border-slate-200', aide: 'Rien à faire' },
  { id: 'equipe_differente', label: 'Autre équipe', cls: 'bg-amber-50 text-amber-800 border-amber-300', aide: 'Le technicien n’est pas de l’équipe de la fiche' },
  { id: 'type_different', label: 'Type différent', cls: 'bg-rose-50 text-rose-800 border-rose-200', aide: 'Le FGP est dans GSS avec un autre type et un autre nom de client : non déchargée (même client : déchargée)' },
  { id: 'pas_faite', label: 'Pas faites dans GSS', cls: 'bg-red-50 text-red-800 border-red-200', aide: 'Décharge reçue mais la fiche n’est pas clôturée « fait »' },
  { id: 'introuvable', label: 'FGP introuvables', cls: 'bg-orange-50 text-orange-800 border-orange-200', aide: 'Aucune fiche de ce FGP à cette date, ni de ce nom de client' },
  { id: 'sans_fgp', label: 'Sans FGP', cls: 'bg-slate-50 text-slate-600 border-slate-200', aide: 'FGP illisible dans le fichier' },
  { id: 'ignoree', label: 'Brouillon / rejetée', cls: 'bg-slate-50 text-slate-500 border-slate-200', aide: 'Intervention non soumise : ignorée' },
];

type Portee = 'recent' | 'tout';
const JOURS_RECENTS = 15;

const derniereDate = (ls: LigneIntervention[]) => ls.map((l) => l.date).filter(Boolean).sort().pop() ?? '';
/** Lignes analysées : les derniers jours du fichier (import du soir) ou tout le fichier */
function retenir(ls: LigneIntervention[], p: Portee): LigneIntervention[] {
  const fin = derniereDate(ls);
  if (p === 'tout' || !fin) return ls;
  return ls.filter((l) => dansPeriode(l, ajouterJours(fin, -(JOURS_RECENTS - 1)), fin));
}

const jj = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const ajouterJours = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function ImportDecharges({
  open,
  onClose,
  equipes,
  ficheOk,
  user,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  equipes: Equipe[];
  /** périmètre de l'utilisateur (superviseur régional : sa ville) */
  ficheOk: (o: ProgrammeOT) => boolean;
  user: { name: string };
  onDone: () => void;
}) {
  const { showToast } = useToast();
  const [fichier, setFichier] = useState('');
  const [lignes, setLignes] = useState<LigneIntervention[]>([]);
  const [portee, setPortee] = useState<Portee>('recent');
  const [fiches, setFiches] = useState<Map<string, ProgrammeOT[]> | null>(null);
  // fiches de la période retrouvables par le nom du client (FGP introuvable, illisible ou d'un autre type)
  const [fichesClients, setFichesClients] = useState<ProgrammeOT[]>([]);
  const [alias, setAlias] = useState<AliasTechniciens>({});
  const [choix, setChoix] = useState<AliasTechniciens>({});
  const [autreEquipe, setAutreEquipe] = useState(false);
  const [onglet, setOnglet] = useState<Onglet>('a_decharger');
  const [busy, setBusy] = useState('');
  const [erreur, setErreur] = useState('');
  const [dernier, setDernier] = useState<DernierImportDecharges | null>(null);

  useEffect(() => {
    if (!open) return;
    fetchAliasTechniciens().then(setAlias, () => undefined);
    fetchDernierImportDecharges().then(setDernier, () => undefined);
  }, [open]);

  const demande = useRef(0);
  const reset = () => {
    demande.current++; // une recherche en cours ne remplit plus la fenêtre
    setFichier('');
    setLignes([]);
    setFiches(null);
    setFichesClients([]);
    setChoix({});
    setErreur('');
    setOnglet('a_decharger');
  };
  const fermer = () => {
    reset();
    onClose();
  };

  const membres = useMemo(() => membresEquipes(equipes), [equipes]);
  const fin = useMemo(() => derniereDate(lignes), [lignes]);
  const retenues = useMemo(() => retenir(lignes, portee), [lignes, portee]);

  // fiches de GSS des FGP retenus (recherchées après la lecture du fichier et à chaque changement de portée)
  const chercher = async (ls: LigneIntervention[], p: Portee) => {
    const n = ++demande.current;
    const r = retenir(ls, p);
    setFiches(null);
    setFichesClients([]);
    if (!r.length) return;
    setBusy('Recherche des fiches dans GSS…');
    try {
      const m = await fichesParFgp(r.flatMap((l) => l.fgps));
      if (n !== demande.current) return;
      setBusy('Recherche par nom du client…');
      const dates = r.map((l) => l.date).filter(Boolean).sort();
      const parClient = await fichesParClients(
        r.map((l) => l.client),
        dates[0] ?? '',
        dates[dates.length - 1] ?? '',
      );
      if (n !== demande.current) return;
      const filtre = new Map<string, ProgrammeOT[]>();
      m.forEach((l, k) => filtre.set(k, l.filter(ficheOk)));
      setFichesClients(parClient.filter(ficheOk));
      setFiches(filtre);
    } catch (e) {
      if (n === demande.current) setErreur(errMsg(e));
    } finally {
      if (n === demande.current) setBusy('');
    }
  };

  const analyse = useMemo(
    () => (fiches ? analyser(retenues, fiches, membres, { ...alias, ...choix }, { inclureEquipeDifferente: autreEquipe, fichesClients }) : null),
    [fiches, fichesClients, retenues, membres, alias, choix, autreEquipe],
  );

  const lire = async (f: File) => {
    reset();
    setBusy('Lecture du fichier…');
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await f.arrayBuffer());
      const ws = wb.worksheets[0];
      const brut: unknown[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => brut.push((row.values as unknown[]).slice(1)));
      const r = lireInterventions(brut);
      if (r.erreur) throw new Error(r.erreur);
      if (!r.lignes.length) throw new Error('Le fichier ne contient aucune intervention.');
      setFichier(f.name);
      setLignes(r.lignes);
      setBusy('');
      await chercher(r.lignes, portee);
    } catch (e) {
      setErreur(errMsg(e, 'Lecture du fichier impossible'));
      setBusy('');
    }
  };

  const enregistrerChoix = async () => {
    const nouveaux = Object.fromEntries(Object.entries(choix).filter(([, v]) => v));
    if (!Object.keys(nouveaux).length) return;
    setBusy('Enregistrement des techniciens…');
    try {
      const tout = { ...alias, ...nouveaux };
      await enregistrerAliasTechniciens(tout);
      setAlias(tout);
      setChoix({});
      showToast(`${Object.keys(nouveaux).length} technicien(s) relié(s) à leur équipe`, 'success');
    } catch (e) {
      showToast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  // fiches retrouvées dans le fichier (à décharger ou déjà cochées) : seules elles comptent comme décharge
  const confirmees = analyse ? analyse.rapprochements.filter((r) => r.ot && (r.etat === 'a_decharger' || r.etat === 'deja')) : [];

  const appliquer = async () => {
    if (!analyse || !confirmees.length) return;
    setBusy('Mise à jour des décharges…');
    try {
      if (Object.values(choix).some(Boolean)) await enregistrerAliasTechniciens({ ...alias, ...Object.fromEntries(Object.entries(choix).filter(([, v]) => v)) });
      const n = analyse.aDecharger.length ? await marquerDecharges(analyse.aDecharger.map((r) => r.ot!.id)) : 0;
      try {
        await enregistrerDechargesImportees(
          confirmees.map((r) => ({ id: r.ot!.id, date: r.ligne.date || null })),
          fichier,
        );
      } catch (e) {
        showToast(errMsg(e), 'info');
      }
      await enregistrerDernierImport({
        le: new Date().toISOString(),
        parNom: user.name,
        fichier,
        dechargees: n,
        du: analyse.periode?.du ?? '',
        au: analyse.periode?.au ?? '',
      }).catch(() => undefined);
      showToast(
        n
          ? `${n} fiche${n > 1 ? 's' : ''} marquée${n > 1 ? 's' : ''} « Déchargé »`
          : `${confirmees.length} décharge${confirmees.length > 1 ? 's' : ''} du fichier enregistrée${confirmees.length > 1 ? 's' : ''}`,
        'success',
      );
      onDone();
      fermer();
    } catch (e) {
      showToast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const exporter = async () => {
    if (!analyse) return;
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Rapprochement');
    ws.columns = [
      { header: 'Résultat', key: 'etat', width: 22 },
      { header: 'Date intervention', key: 'date', width: 18 },
      { header: 'FGP', key: 'fgp', width: 12 },
      { header: 'Client', key: 'client', width: 28 },
      { header: 'Type', key: 'type', width: 22 },
      { header: 'Technicien (fichier)', key: 'tech', width: 26 },
      { header: 'Équipe du technicien', key: 'eqTech', width: 20 },
      { header: 'Équipe de la fiche', key: 'eqFiche', width: 18 },
      { header: 'N° OT', key: 'ot', width: 16 },
      { header: 'Statut GSS', key: 'statut', width: 12 },
      { header: 'Clôturée le', key: 'traite', width: 14 },
      { header: 'Faite par (GSS)', key: 'par', width: 20 },
      { header: 'À vérifier', key: 'pb', width: 70 },
    ];
    ws.getRow(1).font = { bold: true };
    const lib = Object.fromEntries(ETATS.map((e) => [e.id, e.label]));
    for (const r of analyse.rapprochements) {
      ws.addRow({
        etat: lib[r.etat],
        date: `${jj(r.ligne.date)} ${r.ligne.heure}`.trim(),
        fgp: r.fgp || r.ligne.fgpBrut,
        client: r.ligne.client,
        type: r.ligne.typeBrut,
        tech: r.ligne.technicienBrut,
        eqTech: r.resolution.equipes.join(', '),
        eqFiche: r.ot?.equipe ?? '',
        ot: r.ot?.numeroOt ?? '',
        statut: r.ot ? (r.ot.statut === 'fait' ? 'Fait' : r.ot.statut === 'non_fait' ? 'Non fait' : 'À faire') : '',
        traite: r.ot?.traiteLe ? jj(r.ot.traiteLe.slice(0, 10)) : '',
        par: r.ot?.traiteParNom ?? '',
        pb: r.problemes.join(' · '),
      });
    }
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    downloadWorkbookBuffer((await wb.xlsx.writeBuffer()) as ArrayBuffer, `rapprochement_decharges_${fin || 'fichier'}.xlsx`);
  };

  // « à vérifier » : lignes avec un problème (hors brouillons et fiches déjà déchargées)
  const aVerifier = analyse ? analyse.rapprochements.filter((r) => r.aVerifier && r.etat !== 'ignoree' && r.etat !== 'deja') : [];
  const nombre = (id: Onglet) => (!analyse ? 0 : id === 'a_verifier' ? aVerifier.length : analyse.compte[id]);
  const liste: Rapprochement[] = analyse
    ? onglet === 'a_verifier'
      ? aVerifier
      : onglet === 'a_decharger'
        ? analyse.aDecharger
        : analyse.rapprochements.filter((r) => r.etat === onglet)
    : [];
  const nomsEquipes = equipes.map((e) => e.name).sort((a, b) => a.localeCompare(b));

  return (
    <Modal open={open} onClose={fermer} title="Importer les décharges (Excel)" size="lg">
      <div className="space-y-4">
        {!lignes.length && (
          <>
            <p className="text-sm text-slate-600">
              Choisissez le fichier « interventions FTTH » exporté de l’application décharge. Pour chaque ligne, GSS lit le <b>FGP</b> et le{' '}
              <b>technicien</b> (sans « GSS »), retrouve la fiche faite et vérifie que le technicien est dans l’équipe de la fiche. Les fiches
              trouvées passent « Déchargé ».
            </p>
            {dernier && (
              <p className="text-xs text-slate-500">
                Dernier import : {new Date(dernier.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} par {dernier.parNom} —{' '}
                {dernier.dechargees} fiche(s) déchargée(s) ({dernier.fichier}).
              </p>
            )}
            <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 rounded-xl p-6 cursor-pointer hover:bg-slate-50">
              <Upload className="w-6 h-6 text-slate-500" />
              <span className="text-sm font-semibold text-slate-700">Choisir le fichier Excel (.xlsx)</span>
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) lire(f);
                }}
              />
            </label>
          </>
        )}

        {erreur && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{erreur}</p>}
        {busy && <p className="text-sm text-blue-800 bg-blue-50 rounded-lg px-3 py-2">{busy}</p>}

        {lignes.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              <span className="font-semibold text-slate-800 break-all">{fichier}</span>
              <span className="text-slate-500">· {lignes.length} interventions</span>
              <button type="button" onClick={reset} className="ml-auto text-xs font-semibold text-blue-700 hover:underline">
                Changer de fichier
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['recent', `${JOURS_RECENTS} derniers jours du fichier`],
                  ['tout', 'Tout le fichier'],
                ] as [Portee, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (id === portee) return;
                    setPortee(id);
                    chercher(lignes, id);
                  }}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-full border ${portee === id ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-slate-600 border-slate-200'}`}
                >
                  {label}
                </button>
              ))}
              {analyse?.periode && (
                <span className="text-xs text-slate-500 self-center">
                  du {jj(analyse.periode.du)} au {jj(analyse.periode.au)} · {retenues.length} lignes
                </span>
              )}
            </div>
          </>
        )}

        {analyse && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ETATS.filter((e) => e.id === 'a_decharger' || nombre(e.id) > 0).map((e) => (
                <button
                  key={e.id}
                  type="button"
                  title={e.aide}
                  onClick={() => setOnglet(e.id)}
                  className={`text-left rounded-xl border px-3 py-2 ${e.cls} ${onglet === e.id ? 'ring-2 ring-blue-500' : ''}`}
                >
                  <p className="text-[11px] font-semibold truncate">{e.label}</p>
                  <p className="text-xl font-black tabular-nums">{nombre(e.id)}</p>
                </button>
              ))}
            </div>

            {analyse.techniciensARelier.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                <p className="text-sm font-semibold text-amber-900 flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> Techniciens à relier à une équipe ({analyse.techniciensARelier.length})
                </p>
                <p className="text-xs text-amber-800">
                  Nom introuvable parmi les chefs et les éléments des équipes, ou présent dans plusieurs équipes. Le choix est retenu pour les
                  prochains imports. Sans choix, le FGP seul est utilisé.
                </p>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {analyse.techniciensARelier.map((t) => {
                    const k = cleAlias(t.technicien);
                    return (
                      <div key={k} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-800 min-w-[9rem]">{t.technicien}</span>
                        <span className="text-xs text-slate-500">{t.lignes} ligne(s)</span>
                        <select
                          aria-label={`Équipe de ${t.technicien}`}
                          value={choix[k] ?? ''}
                          onChange={(e) => setChoix((c) => ({ ...c, [k]: e.target.value }))}
                          className="ml-auto border border-slate-200 rounded-lg px-2 py-1 text-xs bg-white"
                        >
                          <option value="">— Équipe —</option>
                          {t.equipesPossibles.length > 0 && (
                            <optgroup label="Possibles">
                              {t.equipesPossibles.map((n) => (
                                <option key={`p-${n}`} value={n}>
                                  {n}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label="Toutes les équipes">
                            {nomsEquipes.map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </div>
                    );
                  })}
                </div>
                <Button size="sm" variant="outline" onClick={enregistrerChoix} disabled={!!busy || !Object.values(choix).some(Boolean)}>
                  Enregistrer ces équipes
                </Button>
              </div>
            )}

            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-1" checked={autreEquipe} onChange={(e) => setAutreEquipe(e.target.checked)} />
              <span>
                Décharger aussi les fiches dont le technicien est d’une autre équipe ({analyse.compte.equipe_differente}
                {autreEquipe ? ' incluses' : ''}) — par exemple un renfort.
              </span>
            </label>

            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">
                {ETATS.find((e) => e.id === onglet)?.label} — {ETATS.find((e) => e.id === onglet)?.aide}
              </p>
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {liste.length === 0 && <p className="text-sm text-slate-500 px-3 py-4 text-center">Aucune ligne.</p>}
                {liste.slice(0, 300).map((r, i) => (
                  <div key={`${r.ligne.ligne}-${r.fgp}-${i}`} className={`px-3 py-2 text-xs flex flex-wrap gap-x-3 gap-y-0.5 ${r.aVerifier ? 'bg-amber-50/40' : ''}`}>
                    <span className="font-bold text-slate-800">FGP {r.fgp || r.ligne.fgpBrut || '—'}</span>
                    <span className="text-slate-500">
                      {jj(r.ligne.date)} {r.ligne.heure}
                    </span>
                    <span className="text-slate-600">{r.ligne.technicienBrut || 'technicien non indiqué'}</span>
                    {r.resolution.equipes.length > 0 && <span className="text-slate-500">→ {r.resolution.equipes.join(', ')}</span>}
                    {r.ot && (
                      <span className="text-slate-700">
                        · fiche {r.ot.equipe || 'sans équipe'} {r.ot.numeroOt ? `(OT ${r.ot.numeroOt})` : ''}
                        {r.ot.statut !== 'fait' ? ` — ${r.ot.statut === 'non_fait' ? 'non faite' : 'à faire'}` : ''}
                      </span>
                    )}
                    {onglet === 'a_verifier' && (
                      <span className="text-[10px] font-semibold px-1.5 rounded border bg-white text-slate-600 border-slate-200">
                        {ETATS.find((e) => e.id === r.etat)?.label}
                      </span>
                    )}
                    {r.problemes.map((p) => (
                      <span key={p} className="basis-full flex items-start gap-1 text-amber-800 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                        {p}
                      </span>
                    ))}
                  </div>
                ))}
                {liste.length > 300 && <p className="text-xs text-slate-500 px-3 py-2">… et {liste.length - 300} autres (voir le rapport Excel)</p>}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 justify-end">
              <Button variant="outline" size="sm" icon={<FileSpreadsheet className="w-3.5 h-3.5" />} onClick={exporter}>
                Rapport Excel
              </Button>
              <Button size="sm" onClick={appliquer} disabled={!!busy || !confirmees.length}>
                {analyse.aDecharger.length
                  ? `Marquer ${analyse.aDecharger.length} fiche${analyse.aDecharger.length > 1 ? 's' : ''} « Déchargé »`
                  : `Enregistrer ${confirmees.length} décharge${confirmees.length > 1 ? 's' : ''} du fichier`}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
