import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, Trophy, Undo2 } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePerimetre } from '@/hooks/usePerimetre';
import { Button, Card, Select, useToast } from '@/components/ui';
import {
  annulerPenalite,
  fetchPenalites,
  fetchPourPoints,
  rattraperControles,
  subscribeProgramme,
} from '@/lib/programmeService';
import { BAREME_OT, ETAT_DELAI, POINTS, classement, delaiOT, doublonsCable, fmtPts, fmtPtsSigne, jourCourt, motPoint } from '@/utils/points';
import { MOTIF_PENALITE, NATURE_CLASS, NATURE_LABEL, libelleFauxOk, ligneLabel } from '@/utils/programme';
import { downloadWorkbookBuffer } from '@/utils/stats';
import type { Penalite, ProgrammeOT } from '@/types';
import { errMsg } from '@/utils';

type Preset = 'jour' | 'semaine' | 'mois' | 'mois_dernier' | 'custom';
const PRESETS: [Preset, string][] = [
  ['jour', 'Jour'],
  ['semaine', 'Cette semaine'],
  ['mois', 'Ce mois'],
  ['mois_dernier', 'Mois dernier'],
  ['custom', 'Dates'],
];
const iso = (d: Date) => d.toISOString().slice(0, 10);
function range(p: Preset, from: string, to: string): { from: string; to: string } {
  const now = new Date();
  if (p === 'semaine') {
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    return { from: iso(monday), to: iso(now) };
  }
  if (p === 'mois') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1, 12)), to: iso(now) };
  if (p === 'mois_dernier')
    return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1, 12)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0, 12)) };
  return { from, to };
}
const jourPlus = (jour: string, n: number) => iso(new Date(Date.parse(`${jour}T12:00:00Z`) + n * 86400000));
const dateFr = (jour: string) => jour.split('-').reverse().join('/');
const MEDAL = ['bg-amber-400 text-amber-950', 'bg-slate-300 text-slate-800', 'bg-orange-300 text-orange-950'];

export default function PointsPage() {
  // superviseur régional : seulement les équipes et fiches de sa ville
  const { equipes, ficheOk, equipeOk } = usePerimetre();
  const user = useAppStore((s) => s.user);
  const isAdmin = user?.role === 'admin';
  const { showToast } = useToast();
  const [penalites, setPenalites] = useState<Penalite[]>([]);
  const [preset, setPreset] = useState<Preset>('semaine');
  const [jour, setJour] = useState(() => iso(new Date()));
  const [cFrom, setCFrom] = useState(() => iso(new Date(Date.now() - 6 * 86400000)));
  const [cTo, setCTo] = useState(() => iso(new Date()));
  const [nature, setNature] = useState<'all' | ProgrammeOT['nature']>('all');
  const [fEquipe, setFEquipe] = useState('');
  const [fMotif, setFMotif] = useState<Penalite['motif'] | ''>('');
  const [onglet, setOnglet] = useState<'classement' | 'penalites'>('classement');
  const [ots, setOts] = useState<ProgrammeOT[]>([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const { from, to } = preset === 'jour' ? { from: jour, to: jour } : range(preset, cFrom, cTo);
  const aujourdhui = iso(new Date());
  const periodeTexte = from === to ? `le ${dateFr(from)}` : `du ${dateFr(from)} au ${dateFr(to)}`;

  useEffect(() => {
    let alive = true;
    const load = () =>
      Promise.all([fetchPourPoints(from, to), fetchPenalites(from, to)])
        .then(
          ([rows, pens]) =>
            alive && (setOts(rows.filter(ficheOk)), setPenalites(pens.filter((p) => equipeOk(p.equipe))), setError('')),
          (e) => alive && setError(errMsg(e)),
        )
        .finally(() => alive && setLoaded(true));
    // un contrôle de 22 h manqué est rattrapé avant le calcul
    rattraperControles().finally(load);
    const unsub = subscribeProgramme('points', load);
    return () => {
      alive = false;
      unsub();
    };
  }, [from, to, ficheOk, equipeOk]);

  const deNature = useMemo(() => ots.filter((o) => nature === 'all' || o.nature === nature), [ots, nature]);
  const pensNature = useMemo(() => penalites.filter((p) => nature === 'all' || p.nature === nature), [penalites, nature]);
  // le classement est calculé sur toutes les équipes : une équipe filtrée garde son vrai rang
  const toutes = useMemo(() => classement(deNature, pensNature), [deNature, pensNature]);
  const doublons = useMemo(() => doublonsCable(deNature), [deNature]);
  const rows = fEquipe ? toutes.filter((r) => r.equipe === fEquipe) : toutes;
  const scoped = fEquipe ? deNature.filter((o) => (o.equipe || 'Sans équipe') === fEquipe) : deNature;
  const pensScoped = fEquipe ? pensNature.filter((p) => p.equipe === fEquipe) : pensNature;
  const pensListe = pensScoped
    .filter((p) => !fMotif || p.motif === fMotif)
    .sort((a, b) => b.jour.localeCompare(a.jour) || a.equipe.localeCompare(b.equipe));
  const nomsEquipes = [...new Set([...equipes.map((e) => e.name), ...toutes.map((r) => r.equipe), ...(fEquipe ? [fEquipe] : [])])].sort((a, b) => a.localeCompare(b));
  const maxPts = Math.max(1, ...toutes.map((r) => r.points));
  const annuler = async (p: Penalite) => {
    try {
      await annulerPenalite(p.id);
      setPenalites((cur) => cur.filter((x) => x.id !== p.id));
      showToast(`Pénalité annulée (${p.equipe}, ${ligneLabel(p)})`, 'success');
    } catch (e) {
      showToast(errMsg(e), 'error');
    }
  };
  const colorOf = (n: string) => equipes.find((e) => e.name.toLowerCase() === n.toLowerCase())?.color ?? '#94A3B8';
  const tot = rows.reduce(
    (a, r) => ({ faits: a.faits + r.faits, dans: a.dans + r.dans, retard: a.retard + r.retard, points: a.points + r.points, penalites: a.penalites + r.penalites }),
    { faits: 0, dans: 0, retard: 0, points: 0, penalites: 0 },
  );

  const exportXlsx = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Classement');
      ws.addRow([`Points des équipes — ${periodeTexte}${fEquipe ? ` — ${fEquipe}` : ''}`]).font = { bold: true, size: 13 };
      ws.addRow(['Échéance de l’équipe à 22 h : dérangement le jour de la remise, installation le jour ouvré suivant, fiche prioritaire (délai officiel dépassé) le jour de la remise · dimanches et jours fériés non comptés']);
      ws.addRow([]);
      ws.addRow(['Rang', 'Équipe', 'Points', 'Points installation', 'Points dérangement', 'Pénalités (points)', 'Nombre de pénalités', 'Faux OK', 'Fiches reçues', 'Faites', 'Dans le délai', 'Hors délai', '% dans le délai', 'En retard (à faire)', 'Non faites', 'Prioritaires (remises hors délai)']).font = { bold: true };
      rows.forEach((r) => ws.addRow([r.rang, r.equipe, r.points, r.pointsInst, r.pointsDer, r.pointsPenalites, r.penalites, r.fauxOk, r.total, r.faits, r.dans, r.hors, r.pctDansDelai / 100, r.retard, r.nonFaits, r.confiesEnRetard]));
      ws.getColumn(13).numFmt = '0%';
      ws.columns.forEach((c, i) => (c.width = i === 1 ? 20 : 14));
      const wd = wb.addWorksheet('Détail');
      wd.addRow(['Équipe', 'Type', 'Ligne', 'Client', 'OT reçu le', 'Échéance officielle', 'Confié à l’équipe le', 'Échéance équipe', 'Prioritaire', 'Statut', 'Fait le', 'Jours ouvrés (équipe)', 'Délai équipe', 'Points', 'Motif']).font = { bold: true };
      scoped.forEach((o) => {
        const d = delaiOT({ ...o, doublonCable: doublons.has(o.id) });
        wd.addRow([
          o.equipe,
          o.typeOt || NATURE_LABEL[o.nature],
          ligneLabel(o),
          o.clientNom,
          d.recuLe,
          d.echeanceOfficielle,
          d.confieLe ?? '',
          d.echeance,
          d.prioritaire ? 'Oui' : '',
          o.statut,
          o.traiteLe ? new Date(o.traiteLe).toLocaleString('fr-FR') : '',
          d.jours,
          ETAT_DELAI[d.etat].label,
          d.points,
          o.motif,
        ]);
      });
      wd.columns.forEach((c) => (c.width = 16));
      wd.views = [{ state: 'frozen', ySplit: 1 }];
      const wp = wb.addWorksheet('Pénalités');
      wp.addRow(['Jour', 'Équipe', 'Motif', 'Détail', 'Points', 'Ligne', 'Client', 'N° OT', 'Par']).font = { bold: true };
      pensScoped.forEach((p) =>
        wp.addRow([p.jour, p.equipe, MOTIF_PENALITE[p.motif], p.motif === 'faux_ok' ? libelleFauxOk(p.motifFauxOk, p.note) : (p.note ?? ''), p.points, ligneLabel(p), p.clientNom, p.numeroOt, p.creeParNom ?? 'Contrôle de 22 h']),
      );
      wp.columns.forEach((c) => (c.width = 18));
      downloadWorkbookBuffer((await wb.xlsx.writeBuffer()) as ArrayBuffer, `points-equipes-${fEquipe ? `${fEquipe.replace(/[^\w-]+/g, '_')}-` : ''}${from}-${to}.xlsx`);
    } catch (e) {
      showToast('Export impossible — ' + errMsg(e), 'error');
    }
  };

  const lignePenalite = (p: Penalite, avecEquipe = false) => (
    <div key={p.id} className="flex items-center gap-3 px-4 py-2 border-b border-slate-100 last:border-0 text-sm bg-red-50/40">
      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full border bg-red-50 text-red-700 border-red-200">Pénalité</span>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-slate-800 truncate">
          {avecEquipe && <span className="text-slate-500">{p.equipe} · </span>}
          {ligneLabel(p)} · {p.clientNom}
        </p>
        <p className="text-[11px] text-slate-500">
          {MOTIF_PENALITE[p.motif]}
          {p.motif === 'faux_ok' ? (libelleFauxOk(p.motifFauxOk, p.note) ? ` : ${libelleFauxOk(p.motifFauxOk, p.note)}` : '') : p.note ? ` (${p.note})` : ''} ·{' '}
          {jourCourt(p.jour)}
          {p.creeParNom ? ` · par ${p.creeParNom}` : ' · contrôle automatique'}
        </p>
      </div>
      {isAdmin && (
        <button
          onClick={() => annuler(p)}
          title="Annuler cette pénalité"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-blue-700"
        >
          <Undo2 className="w-3.5 h-3.5" /> Annuler
        </button>
      )}
      <span className="w-10 text-right font-bold tabular-nums text-red-700">{fmtPts(p.points)}</span>
    </div>
  );

  return (
    <div className="space-y-5 animate-fade-in pb-20 md:pb-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Programme · respect des délais</p>
          <h1 className="text-2xl font-black text-slate-900">Points des équipes</h1>
        </div>
        <Button variant="outline" size="sm" icon={<Download className="w-4 h-4" />} onClick={exportXlsx} disabled={!rows.length}>
          Exporter Excel
        </Button>
      </div>

      <Card className="p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          {PRESETS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPreset(id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${preset === id ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-600'}`}
            >
              {label}
            </button>
          ))}
          {preset === 'jour' && (
            <span className="inline-flex items-center gap-1 text-xs">
              <button type="button" aria-label="Jour précédent" onClick={() => setJour(jourPlus(jour, -1))} className="p-1.5 rounded-lg hover:bg-slate-100">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                aria-label="Jour choisi"
                value={jour}
                max={aujourdhui}
                onChange={(e) => e.target.value && setJour(e.target.value)}
                className="border border-slate-200 rounded-lg px-2 py-1.5 font-semibold"
              />
              <button
                type="button"
                aria-label="Jour suivant"
                disabled={jour >= aujourdhui}
                onClick={() => setJour(jourPlus(jour, 1))}
                className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {jour !== aujourdhui && (
                <button type="button" onClick={() => setJour(aujourdhui)} className="font-semibold text-blue-700 px-2 py-1.5 rounded-lg hover:bg-blue-50">
                  Aujourd’hui
                </button>
              )}
            </span>
          )}
          {preset === 'custom' && (
            <span className="inline-flex items-center gap-1.5 text-xs">
              <input aria-label="Du" type="date" value={cFrom} onChange={(e) => e.target.value && setCFrom(e.target.value)} className="border border-slate-200 rounded-lg px-2 py-1.5" />
              au
              <input aria-label="Au" type="date" value={cTo} onChange={(e) => e.target.value && setCTo(e.target.value)} className="border border-slate-200 rounded-lg px-2 py-1.5" />
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Select aria-label="Filtrer par équipe" value={fEquipe} onChange={(e) => setFEquipe(e.target.value)}>
            <option value="">Équipe : toutes</option>
            {nomsEquipes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
          <Select aria-label="Filtrer par type de fiche" value={nature} onChange={(e) => setNature(e.target.value as typeof nature)}>
            <option value="all">Fiches : toutes</option>
            <option value="installation">Installations</option>
            <option value="derangement">Dérangements</option>
          </Select>
          <Select
            aria-label="Filtrer par type de pénalité"
            value={fMotif}
            onChange={(e) => {
              setFMotif(e.target.value as typeof fMotif);
              setOnglet('penalites');
            }}
          >
            <option value="">Pénalités : toutes</option>
            {Object.entries(MOTIF_PENALITE).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <p className="text-xs text-slate-500">Fiches reçues (« OT reçu le ») et pénalités données {periodeTexte}.</p>
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer font-semibold text-blue-700">Voir le barème des points</summary>
          <div className="mt-2 space-y-2">
            <p className="text-xs text-slate-500">
              Barème depuis « OT reçu le » (jours ouvrés, dimanches et jours fériés non comptés) : installation faite en 24 h <b>{fmtPtsSigne(BAREME_OT.inst24h)}</b>, en 48 h{' '}
              <b>{fmtPtsSigne(BAREME_OT.inst48h)}</b>, en 48 h avec poteau <b>{fmtPtsSigne(BAREME_OT.inst48hPoteau)}</b>, plantation de poteau <b>{fmtPtsSigne(BAREME_OT.plantationPoteau)}</b> ;
              installation en retard <b className="text-red-700">{fmtPts(BAREME_OT.instRetard)}</b> puis <b className="text-red-700">{fmtPts(BAREME_OT.retardParJour)}</b> par jour en plus ·
              dérangement <b>{fmtPtsSigne(BAREME_OT.drg)}</b>, <b className="text-red-700">{fmtPts(BAREME_OT.retardParJour)}</b> par jour de retard · câble distribution{' '}
              <b>{fmtPtsSigne(BAREME_OT.cableDistribution)}</b>, câble MPO <b>{fmtPtsSigne(BAREME_OT.cableMpo)}</b> (une seule fiche par panne) · « non fait » <b>{fmtPts(POINTS.nonFait)}</b>.
            </p>
            <p className="text-xs text-slate-500">
              Autre panne réseau (câble transport, HUB-BOX, SUB-BOX) : points <b>× {fmtPts(POINTS.coefReseau)}</b> · modem défectueux, problème électricité : au plus{' '}
              <b>{fmtPts(POINTS.sansIntervention)}</b> + <b>{fmtPts(POINTS.bonusDecharge)}</b> si décharge + <b>{fmtPts(POINTS.bonusScan)}</b> si scanné · installé par quelqu’un,
              confirmé par client, erreur de signalisation : <b>{fmtPts(POINTS.faitSansPoint)}</b>.{' '}
              <b className="text-red-700">{fmtPts(POINTS.penalites.non_traitee)} {motPoint(POINTS.penalites.non_traitee)}</b> par fiche ni faite ni « non faite » au contrôle de 22 h une fois son
              échéance arrivée (et à chaque contrôle suivant), <b className="text-red-700">{fmtPts(POINTS.penalites.retardee)}</b> quand une fiche ouverte est
              retardée. Réaffecter une fiche avant son échéance ne pénalise pas. Une fiche reçue déjà hors délai ne compte que les jours de retard de l’équipe
              qui l’a reçue. Une équipe excusée (Surveillance, vue Jour) n’a pas de pénalité ce jour-là.{' '}
              <b className="text-red-700">Faux OK</b> (fiche marquée « Fait » à tort, signalée par l’admin ou le superviseur dans la surveillance des équipes) : la fiche perd ses points et
              l’équipe prend <b className="text-red-700">{fmtPts(POINTS.penalites.faux_ok)}</b>, la fiche est rouverte.
            </p>
          </div>
        </details>
      </Card>

      {error && <Card className="p-4 text-sm text-red-700">{error}</Card>}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Card className="p-3 sm:p-4">
          <p className="text-xs text-slate-500">Points</p>
          <p className={`text-2xl font-black tabular-nums ${tot.points < 0 ? 'text-red-700' : 'text-slate-900'}`}>{fmtPts(tot.points)}</p>
        </Card>
        <Card className="p-3 sm:p-4">
          <p className="text-xs text-slate-500">Fiches faites</p>
          <p className={`text-2xl font-black tabular-nums ${'text-slate-900'}`}>{tot.faits}</p>
        </Card>
        <Card className="p-3 sm:p-4">
          <p className="text-xs text-slate-500">Dans le délai</p>
          <p className={`text-2xl font-black tabular-nums ${'text-emerald-700'}`}>{tot.faits ? Math.round((tot.dans / tot.faits) * 100) : 0} %</p>
        </Card>
        <Card className="p-3 sm:p-4">
          <p className="text-xs text-slate-500">En retard (à faire)</p>
          <p className={`text-2xl font-black tabular-nums ${tot.retard ? 'text-red-700' : 'text-slate-400'}`}>{tot.retard}</p>
        </Card>
        <Card className="p-3 sm:p-4">
          <p className="text-xs text-slate-500">Pénalités</p>
          <p className={`text-2xl font-black tabular-nums ${tot.penalites ? 'text-red-700' : 'text-slate-400'}`}>{tot.penalites}</p>
        </Card>
      </div>

      <div className="inline-flex rounded-full bg-slate-100 p-1">
        {(
          [
            ['classement', 'Classement'],
            ['penalites', `Pénalités (${pensListe.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setOnglet(id)}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold ${onglet === id ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {!loaded && <p className="py-10 text-center text-sm text-slate-400">Chargement…</p>}

      {loaded && !error && onglet === 'penalites' && (
        <Card className="overflow-hidden">
          {pensListe.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400">Aucune pénalité pour ces filtres.</p>
          ) : (
            pensListe.map((p, i) => (
              <Fragment key={p.id}>
                {p.jour !== pensListe[i - 1]?.jour && <p className="px-4 py-1.5 bg-slate-100/80 text-xs font-bold text-slate-700">{jourCourt(p.jour)}</p>}
                {lignePenalite(p, true)}
              </Fragment>
            ))
          )}
        </Card>
      )}

      {loaded && !error && onglet === 'classement' && rows.length === 0 && (
        <Card className="py-12 text-center text-sm text-slate-400">Aucune fiche ni pénalité pour ces filtres.</Card>
      )}

      {onglet === 'classement' && rows.length > 0 && (
        <>
          <Card>
            {rows.map((r) => {
              const isOpen = open === r.equipe;
              const detail = isOpen
                ? scoped
                    .filter((o) => (o.equipe || 'Sans équipe') === r.equipe)
                    .map((o) => ({ o, d: delaiOT({ ...o, doublonCable: doublons.has(o.id) }) }))
                    .sort((a, b) => a.d.echeance.localeCompare(b.d.echeance))
                : [];
              return (
                <div key={r.equipe} className="border-b border-slate-100 last:border-0">
                  <button onClick={() => setOpen(isOpen ? null : r.equipe)} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50">
                    <span className={`w-8 h-8 flex-shrink-0 rounded-full flex items-center justify-center text-sm font-black ${MEDAL[r.rang - 1] ?? 'bg-slate-100 text-slate-500'}`}>
                      {r.rang === 1 ? <Trophy className="w-4 h-4" /> : r.rang}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: colorOf(r.equipe) }} />
                        <span className="font-bold text-slate-800 truncate">{r.equipe}</span>
                      </div>
                      <div className="mt-1.5 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${(Math.max(0, r.points) / maxPts) * 100}%`, background: colorOf(r.equipe) }} />
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {r.dans}/{r.faits} faites dans le délai ({r.pctDansDelai} %) · inst. {fmtPts(r.pointsInst)} pt · dér. {fmtPts(r.pointsDer)} pt
                        {r.penalites ? (
                          <b className="text-red-700">
                            {' '}
                            · {r.penalites} pénalité{r.penalites > 1 ? 's' : ''} ({fmtPts(r.pointsPenalites)} pt)
                            {r.fauxOk ? ` dont ${r.fauxOk} faux OK` : ''}
                          </b>
                        ) : (
                          ''
                        )}
                        {r.hors ? ` · ${r.hors} hors délai` : ''}
                        {r.nonFaits ? ` · ${r.nonFaits} non faites` : ''}
                        {r.retard ? <b className="text-red-700"> · {r.retard} en retard</b> : ''}
                        {r.confiesEnRetard ? <span className="text-amber-700"> · {r.confiesEnRetard} prioritaire{r.confiesEnRetard > 1 ? 's' : ''}</span> : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={`text-2xl font-black tabular-nums ${r.points < 0 ? 'text-red-700' : 'text-slate-900'}`}>{fmtPts(r.points)}</p>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">points</p>
                    </div>
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen && (
                    <div className="bg-slate-50/70 border-t border-slate-100">
                      {detail.map(({ o, d }) => (
                        <div key={o.id} className="flex items-center gap-3 px-4 py-2 border-b border-slate-100 last:border-0 text-sm">
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${NATURE_CLASS[o.nature]}`}>{o.typeOt || NATURE_LABEL[o.nature]}</span>
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold text-slate-800 truncate">
                              {ligneLabel(o)} · {o.clientNom}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              OT reçu {jourCourt(d.recuLe)}
                              {d.decale && d.confieLe ? ` · confié ${jourCourt(d.confieLe)}` : ''} · échéance équipe {jourCourt(d.echeance)}
                              {d.prioritaire ? ' (prioritaire)' : ''}
                              {o.traiteLe ? ` · fait le ${new Date(o.traiteLe).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}
                              {o.statut === 'fait' ? ` · ${d.jours} j ouvré${d.jours > 1 ? 's' : ''}` : ''}
                            </p>
                          </div>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${ETAT_DELAI[d.etat].cls}`}>{ETAT_DELAI[d.etat].label}</span>
                          <span className="w-10 text-right font-bold tabular-nums" title={d.reseau ? 'Panne réseau : points × coefficient réseau' : d.leger ? 'Sans intervention : base + bonus décharge + bonus scanné' : undefined}>
                            {fmtPtsSigne(d.points)}
                          </span>
                        </div>
                      ))}
                      {pensScoped
                        .filter((p) => p.equipe === r.equipe)
                        .map((p) => lignePenalite(p))}
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        </>
      )}
    </div>
  );
}
