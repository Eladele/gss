// Tableau de bord (Dashboard et Statistiques réunis) :
//   • « Vue d'ensemble »   : chiffres clés et graphiques de la période (ancienne page Statistiques)
//   • « Rapports »         : relevés détaillés par ville et type, backlog, NON OK
//   • « Progression équipes » : avancement de chaque équipe (ancien Dashboard)
// Seul l'onglet ouvert est calculé et dessiné, et les filtres sont communs.
// Exports : Excel, et deux PDF des délais (par ville / par équipe) pour la période et les filtres choisis.
import { useMemo, useState } from 'react';
import { ClipboardCheck, FileDown, FileSpreadsheet, Upload } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import {
  statsByEquipe,
  statsByVille,
  statsByType,
  repeatDerangementByClient,
  exportStatsToExcel,
  MERGED_TYPES,
  statsDelaiDetailleParVilleEtType,
  statsBacklogParAnciennete,
  statsNonOk,
  rapportTlid,
  exportRapportTlidExcel,
  type PeriodFilter,
} from '@/utils/stats';
import { Card, Button, Select, useToast } from '@/components/ui';
import { errMsg } from '@/utils';
import VueEnsemble from '@/components/dashboard/VueEnsemble';
import RapportsDetailles from '@/components/dashboard/RapportsDetailles';
import ProgressionEquipes from '@/components/dashboard/ProgressionEquipes';
import ReponseSuivi from '@/components/dashboard/ReponseSuivi';
import { enteteTlid, exporterRapportTlid, exporterStatsDelais, fr } from '@/utils/rapportPdf';
import { fetchPenalites } from '@/lib/programmeService';
import {
  ANNEES_SELECT,
  MOIS_FR,
  dansPeriodeClassement,
  estDuProgramme,
  firstOfMonthStr,
  matchesNature,
  presetToRange,
  todayStr,
  villesDesEquipes,
  type NatureFilter,
  type PeriodPreset,
} from '@/components/dashboard/commun';

type Onglet = 'apercu' | 'rapports' | 'equipes';
const ONGLETS: { id: Onglet; label: string; court: string }[] = [
  { id: 'apercu', label: "Vue d'ensemble", court: 'Aperçu' },
  { id: 'rapports', label: 'Rapports', court: 'Rapports' },
  { id: 'equipes', label: 'Progression équipes', court: 'Équipes' },
];
const CLE_ONGLET = 'gss.dashboard.onglet';

function ongletMemorise(): Onglet {
  try {
    const v = localStorage.getItem(CLE_ONGLET);
    return v === 'rapports' || v === 'equipes' ? v : 'apercu';
  } catch {
    return 'apercu';
  }
}

export default function Dashboard({ onNavigate }: { onNavigate?: (p: 'import-excel') => void }) {
  const situations = useAppStore((s) => s.situations);
  const equipes = useAppStore((s) => s.equipes);
  const loading = useAppStore((s) => s.loading);
  const loadAll = useAppStore((s) => s.loadAll);
  const user = useAppStore((s) => s.user)!;
  const { showToast } = useToast();

  const [onglet, setOngletState] = useState<Onglet>(ongletMemorise);
  const [suiviOuvert, setSuiviOuvert] = useState(false);
  const setOnglet = (o: Onglet) => {
    setOngletState(o);
    try {
      localStorage.setItem(CLE_ONGLET, o);
    } catch {
      /* stockage indisponible : sans importance */
    }
  };
  const [nature, setNature] = useState<NatureFilter>('installation');
  const [preset, setPreset] = useState<PeriodPreset>('mois');
  const [customFrom, setCustomFrom] = useState(firstOfMonthStr());
  const [customTo, setCustomTo] = useState(todayStr());
  // « Choisir une date » : statistiques d'un seul jour
  const [jourChoisi, setJourChoisi] = useState(todayStr());
  // « Du … au … » : plage de dates libre
  const [plageDu, setPlageDu] = useState(firstOfMonthStr());
  const [plageAu, setPlageAu] = useState(todayStr());
  const [fEquipe, setFEquipe] = useState('');
  // ville verrouillée pour un superviseur régional (villeScope)
  // superviseur régional : sa ville d'abord, le tableau de bord général reste consultable
  const [fVille, setFVille] = useState(user.villeScope ?? '');
  const [villeVue, setVilleVue] = useState(user.villeScope);
  if (villeVue !== user.villeScope) {
    // ville attribuée après l'ouverture (paramètres chargés) : on la présélectionne
    setVilleVue(user.villeScope);
    setFVille(user.villeScope ?? '');
  }
  const [pdfEnCours, setPdfEnCours] = useState<'villes' | 'equipes' | 'tlid' | 'tlidExcel' | null>(null);

  const period: PeriodFilter = useMemo(
    () =>
      preset === 'custom'
        ? { from: customFrom, to: customTo }
        : preset === 'date'
          ? { from: jourChoisi, to: jourChoisi }
          : preset === 'plage'
            ? { from: plageDu, to: plageAu }
            : presetToRange(preset),
    [preset, customFrom, customTo, jourChoisi, plageDu, plageAu],
  );
  const villeDe = useMemo(() => villesDesEquipes(equipes), [equipes]);
  const equipesFiltrees = useMemo(
    () => equipes.filter((e) => (!fVille || (e.ville ?? 'Nouakchott') === fVille) && (!fEquipe || e.name.toLowerCase() === fEquipe.toLowerCase())),
    [equipes, fVille, fEquipe],
  );
  const villes = useMemo(() => [...new Set(equipes.map((e) => e.ville ?? 'Nouakchott'))].sort(), [equipes]);

  // équipe + ville (toutes dates) → + période → + nature
  const scopedSansPeriode = useMemo(
    () =>
      situations.filter((s) => {
        if (fEquipe && s.equipe?.toLowerCase() !== fEquipe.toLowerCase()) return false;
        if (fVille && villeDe(s.equipe) !== fVille) return false;
        return true;
      }),
    [situations, fEquipe, fVille, villeDe],
  );
  // « Choisir une date » : seulement le programme de ce jour (fiches distribuées pour cette date).
  // Sinon, comme la surveillance : faite au jour de sa clôture, non faite au jour où elle l'a été,
  // encore ouverte (à faire, en cours, urgente) dans toute période qui contient aujourd'hui
  const scopedAll = useMemo(
    () => scopedSansPeriode.filter((s) => (preset === 'date' ? estDuProgramme(s, jourChoisi) : dansPeriodeClassement(s, period))),
    [scopedSansPeriode, period, preset, jourChoisi],
  );
  const scoped = useMemo(() => scopedAll.filter((s) => matchesNature(s, nature)), [scopedAll, nature]);

  const libellePeriode =
    preset === 'tout'
      ? 'toute la période'
      : preset === 'jour'
        ? "aujourd'hui"
        : preset === 'date'
          ? `le ${fr(jourChoisi)}`
          : preset === 'plage'
          ? `du ${fr(plageDu)} au ${fr(plageAu)}`
          : preset === 'semaine'
          ? 'cette semaine'
          : preset === 'mois'
            ? 'ce mois'
            : `${MOIS_FR[Number(customFrom.slice(5, 7)) - 1]} ${customFrom.slice(0, 4)}`;
  // titre du PDF : « Novembre 2026 », « semaine du 09/11/2026 »…
  const periodePdf =
    preset === 'tout'
      ? 'toute la période'
      : preset === 'jour'
        ? fr(todayStr())
        : preset === 'date'
          ? fr(jourChoisi)
          : preset === 'plage'
          ? `du ${fr(plageDu)} au ${fr(plageAu)}`
          : preset === 'semaine'
          ? `semaine du ${fr(period.from ?? todayStr())}`
          : `${MOIS_FR[Number((period.from ?? todayStr()).slice(5, 7)) - 1]} ${(period.from ?? todayStr()).slice(0, 4)}`;
  const filtresTexte = [fEquipe && `équipe ${fEquipe}`, fVille && `ville ${fVille}`].filter(Boolean).join(' - ');

  const exporterExcel = async () => {
    try {
      const installTypes = MERGED_TYPES.filter((t) => !['CST', 'RLR', 'ANS'].includes(t));
      await exportStatsToExcel({
        fileName: `stats_${nature}_${period.from ?? 'all'}_${period.to ?? 'all'}.xlsx`,
        byEquipe: statsByEquipe(scoped, equipes),
        byVille: statsByVille(scoped, equipes),
        byType: statsByType(scoped),
        repeats: repeatDerangementByClient(scopedAll),
        situations: scoped,
        installDetail: statsDelaiDetailleParVilleEtType(scopedAll, equipes, installTypes),
        cstDetail: statsDelaiDetailleParVilleEtType(scopedAll, equipes, ['CST']),
        drgVilleDetail: statsByVille(scopedAll.filter((s) => s.type === 'DRG'), equipes),
        nonOkDetail: statsNonOk(scopedAll, equipes),
        backlogRows: statsBacklogParAnciennete(scopedSansPeriode),
      });
    } catch (e) {
      showToast('Export impossible : ' + errMsg(e), 'error');
    }
  };

  const exporterPdf = async (mode: 'villes' | 'equipes') => {
    setPdfEnCours(mode);
    try {
      // classement des équipes : pénalités de la période retirées des points (comme la page Points)
      const penalites = mode === 'equipes' ? await fetchPenalites(period.from || '2000-01-01', period.to || '2100-12-31') : [];
      await exporterStatsDelais(
        {
          penalites,
          // classement des équipes : une fiche ouverte compte tant que la période contient aujourd'hui,
          // une fiche close compte au jour de sa clôture (voir dansPeriodeClassement)
          situations: mode === 'equipes' && preset !== 'date' ? scopedSansPeriode.filter((s) => dansPeriodeClassement(s, period)) : scopedAll,
          periode: periodePdf, du: period.from, au: period.to, equipes: equipesFiltrees, villeDe, filtres: mode === 'villes' ? (fVille ? `ville ${fVille}` : '') : filtresTexte, auteur: user.name },
        mode,
      );
    } catch (e) {
      showToast('Export PDF impossible : ' + errMsg(e), 'error');
    } finally {
      setPdfEnCours(null);
    }
  };

  // délais par ville (% TLID / % TDRD), en PDF A4 ou en Excel, même en-tête que la surveillance
  const exporterTlid = async (format: 'pdf' | 'excel') => {
    setPdfEnCours(format === 'pdf' ? 'tlid' : 'tlidExcel');
    try {
      const o = { situations: scopedAll, periode: periodePdf, du: period.from, au: period.to, equipes, villeDe, filtres: filtresTexte, auteur: user.name };
      if (format === 'pdf') await exporterRapportTlid(o);
      else await exportRapportTlidExcel(rapportTlid(o.situations, o.equipes), enteteTlid(o));
    } catch (e) {
      showToast('Export impossible : ' + errMsg(e), 'error');
    } finally {
      setPdfEnCours(null);
    }
  };

  const setMois = (annee: string, mois: string) => {
    const lastDay = new Date(Number(annee), Number(mois), 0).getDate();
    setCustomFrom(`${annee}-${mois}-01`);
    setCustomTo(`${annee}-${mois}-${String(lastDay).padStart(2, '0')}`);
  };
  const today = new Date().toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <div className="space-y-4 sm:space-y-6 animate-fade-in">
      {/* En-tête */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-2xl font-black text-slate-900">Tableau de bord</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            <span className="capitalize">{today}</span>
            {loading && <span className="ml-2 text-blue-600 animate-pulse">· chargement…</span>}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full sm:w-auto">
          <Button variant="outline" size="sm" onClick={() => exporterPdf('villes')} disabled={scopedAll.length === 0 || !!pdfEnCours} title={`Dans / hors délai par catégorie et par ville, poteaux — ${periodePdf}`}>
            <FileDown className="w-4 h-4 mr-1 inline" /> {pdfEnCours === 'villes' ? 'PDF…' : 'PDF délais villes'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => exporterPdf('equipes')} disabled={scopedAll.length === 0 || !!pdfEnCours} title={`Toutes les équipes : faites, non faites, en cours, en retard, hors délai chef et officiel — ${periodePdf}`}>
            <FileDown className="w-4 h-4 mr-1 inline" /> {pdfEnCours === 'equipes' ? 'PDF…' : 'PDF classement équipes'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => exporterTlid('pdf')} disabled={scopedAll.length === 0 || !!pdfEnCours} title={`% TLID installations et CST, % TDRD relèves DRG, par ville (A4) — ${periodePdf}`}>
            <FileDown className="w-4 h-4 mr-1 inline" /> {pdfEnCours === 'tlid' ? 'PDF…' : 'PDF TLID villes'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => exporterTlid('excel')} disabled={scopedAll.length === 0 || !!pdfEnCours} title={`% TLID installations et CST, % TDRD relèves DRG, par ville — ${periodePdf}`}>
            <FileSpreadsheet className="w-4 h-4 mr-1 inline" /> {pdfEnCours === 'tlidExcel' ? 'Excel…' : 'Excel TLID villes'}
          </Button>
          <Button variant="outline" size="sm" onClick={exporterExcel} disabled={scoped.length === 0}>
            <FileSpreadsheet className="w-4 h-4 mr-1 inline" /> Excel
          </Button>
          {(user.role === 'admin' || user.role === 'superviseur' || user.role === 'directeur') && (
            <Button variant="outline" size="sm" onClick={() => setSuiviOuvert(true)} title="Remplir le fichier « Suivi quotidien » reçu avec l’état des fiches dans GSS">
              <ClipboardCheck className="w-4 h-4 mr-1 inline" /> Suivi quotidien
            </Button>
          )}
          {onNavigate && (user.role === 'admin' || user.role === 'superviseur') && (
            <Button size="sm" onClick={() => onNavigate('import-excel')}>
              <Upload className="w-4 h-4 mr-1 inline" /> Importer
            </Button>
          )}
        </div>
      </div>

      {suiviOuvert && <ReponseSuivi onClose={() => setSuiviOuvert(false)} />}

      {/* Filtres communs aux trois onglets */}
      <Card className="p-3 sm:p-4 space-y-3">
        <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl sm:w-fit">
          {(['all', 'installation', 'derangement'] as NatureFilter[]).map((n) => (
            <button
              key={n}
              onClick={() => setNature(n)}
              className={`whitespace-nowrap px-2 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all ${nature === n ? 'bg-white shadow text-blue-700' : 'text-slate-500 hover:text-slate-700'}`}
            >
              {n === 'all' ? 'Tout' : n === 'installation' ? 'Installation' : 'Dérangement'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 md:flex md:flex-wrap gap-2">
          <Select value={preset} onChange={(e) => setPreset(e.target.value as PeriodPreset)} className="w-full md:w-auto min-w-0">
            <option value="tout">Toute la période</option>
            <option value="jour">Aujourd'hui</option>
            <option value="date">Choisir une date</option>
            <option value="semaine">Cette semaine</option>
            <option value="mois">Ce mois</option>
            <option value="custom">Choisir un mois</option>
            <option value="plage">Du … au …</option>
          </Select>
          {preset === 'plage' && (
            <>
              <label className="flex items-center gap-1 text-xs text-slate-500 min-w-0">
                Du
                <input
                  type="date"
                  aria-label="Date de début"
                  value={plageDu}
                  max={plageAu}
                  onChange={(e) => e.target.value && setPlageDu(e.target.value)}
                  className="w-full md:w-auto min-w-0 border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-800"
                />
              </label>
              <label className="flex items-center gap-1 text-xs text-slate-500 min-w-0">
                au
                <input
                  type="date"
                  aria-label="Date de fin"
                  value={plageAu}
                  min={plageDu}
                  max={todayStr()}
                  onChange={(e) => e.target.value && setPlageAu(e.target.value)}
                  className="w-full md:w-auto min-w-0 border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-800"
                />
              </label>
            </>
          )}
          {preset === 'date' && (
            <input
              type="date"
              aria-label="Date choisie"
              value={jourChoisi}
              max={todayStr()}
              onChange={(e) => e.target.value && setJourChoisi(e.target.value)}
              className="w-full md:w-auto min-w-0 border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
            />
          )}
          {preset === 'custom' && (
            <>
              <Select value={String(Number(customFrom.slice(5, 7)))} onChange={(e) => setMois(customFrom.slice(0, 4), e.target.value.padStart(2, '0'))} className="w-full md:w-auto min-w-0">
                {MOIS_FR.map((label, i) => (
                  <option key={i} value={i + 1}>
                    {label}
                  </option>
                ))}
              </Select>
              <Select value={customFrom.slice(0, 4)} onChange={(e) => setMois(e.target.value, customFrom.slice(5, 7))} className="w-full md:w-auto min-w-0">
                {ANNEES_SELECT.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </>
          )}
          <Select value={fEquipe} onChange={(e) => setFEquipe(e.target.value)} className="w-full md:w-auto min-w-0">
            <option value="">Toutes équipes</option>
            {equipes
              .filter((e) => !fVille || (e.ville ?? 'Nouakchott') === fVille)
              .map((e) => (
                <option key={e.id} value={e.name}>
                  {e.name}
                </option>
              ))}
          </Select>
          <Select
            value={fVille}
            onChange={(e) => setFVille(e.target.value)}
            className="w-full md:w-auto min-w-0"
            title={user.villeScope ? `Votre ville : ${user.villeScope} — « Toutes villes » pour le tableau de bord général` : undefined}
          >
            <option value="">{user.villeScope ? 'Toutes villes (général)' : 'Toutes villes'}</option>
            {villes.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {/* Onglets */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 -mx-1 px-1">
        {ONGLETS.map((o) => (
          <button
            key={o.id}
            onClick={() => setOnglet(o.id)}
            className={`shrink-0 px-3 sm:px-4 py-2.5 text-sm font-bold border-b-2 -mb-px transition-colors ${onglet === o.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
          >
            <span className="sm:hidden">{o.court}</span>
            <span className="hidden sm:inline">{o.label}</span>
          </button>
        ))}
        <span className="ml-auto self-center text-xs text-slate-400 whitespace-nowrap pl-3 hidden sm:inline">
          {scoped.length} fiche{scoped.length > 1 ? 's' : ''} · {libellePeriode}
        </span>
      </div>

      {onglet === 'apercu' && (
        <VueEnsemble
          scoped={scoped}
          scopedAll={scopedAll}
          scopedSansPeriode={scopedSansPeriode}
          nature={nature}
          period={period}
          jourProgramme={preset === 'date' ? jourChoisi : null}
          equipes={equipes}
          villeDe={villeDe}
          nbVilles={villes.length}
        />
      )}
      {onglet === 'rapports' && <RapportsDetailles scoped={scoped} scopedAll={scopedAll} scopedSansPeriode={scopedSansPeriode} nature={nature} period={period} equipes={equipes} villeDe={villeDe} />}
      {onglet === 'equipes' && (
        <ProgressionEquipes
          scoped={scoped}
          equipes={equipesFiltrees}
          onActualiser={loadAll}
          chargement={loading}
        />
      )}

    </div>
  );
}
