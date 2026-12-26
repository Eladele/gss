// Détail d'un chantier de déploiement : journal d'avancement jour par jour, câbles avec leur
// chemin (posés / non posés), design de la zone, et export Excel d'avancement.
// Modification : administrateur et superviseur. Directeur : consultation et export.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, FileSpreadsheet, ListOrdered, Pencil, Trash2 } from 'lucide-react';
import { Button, Input, Modal, useToast } from '@/components/ui';
import { useAppStore } from '@/store/useAppStore';
import { enregistrerJours, fetchCables, fetchDesign, fetchJournal, marquerCablesPoses, supprimerJour } from '@/lib/deploiementService';
import { ExportAvancement } from './ExportAvancement';
import { NombreCables } from './NombreCables';
import {
  COLONNES_JOURNAL,
  chemin,
  douteSegment,
  jourVide,
  poteauxAPoser,
  totauxCables,
  totauxJournal,
  verifierWorkload,
  type CableSegment,
  type DesignZone,
  type JourAvancement,
} from '@/utils/designZone';
import { errMsg } from '@/utils';
import type { Chantier } from '@/types';

type Onglet = 'journal' | 'cables' | 'design';
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const jj = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function ChantierDetail({
  chantier,
  peutModifier,
  onClose,
  onReimporter,
}: {
  chantier: Chantier;
  peutModifier: boolean;
  onClose: () => void;
  onReimporter: () => void;
}) {
  const { showToast } = useToast();
  const user = useAppStore((s) => s.user);
  const [onglet, setOnglet] = useState<Onglet>('journal');
  const [design, setDesign] = useState<DesignZone | null>(null);
  const [cables, setCables] = useState<CableSegment[]>([]);
  const [jours, setJours] = useState<JourAvancement[]>([]);
  const [charge, setCharge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState('');

  const lire = useCallback(() => Promise.all([fetchDesign(chantier.id), fetchCables(chantier.id), fetchJournal(chantier.id)]), [chantier.id]);
  const appliquer = ([d, c, j]: Awaited<ReturnType<typeof lire>>) => {
    setDesign(d);
    setCables(c);
    setJours(j);
    setErreur('');
  };
  const charger = async () => {
    try {
      appliquer(await lire());
    } catch (e) {
      setErreur(errMsg(e));
    }
  };
  useEffect(() => {
    let vivant = true;
    lire()
      .then((r) => vivant && appliquer(r))
      .catch((e) => vivant && setErreur(errMsg(e)))
      .finally(() => vivant && setCharge(true));
    return () => {
      vivant = false;
    };
  }, [lire]);

  const majPoses = (poses: Partial<Chantier>) =>
    useAppStore.setState((s) => ({ chantiers: s.chantiers.map((x) => (x.id === chantier.id ? { ...x, ...poses } : x)) }));

  // ─── Journal ───────────────────────────────────────────────────────────────
  const [saisie, setSaisie] = useState<JourAvancement>(jourVide(aujourdhui()));
  const enregistrerSaisie = async () => {
    setBusy(true);
    try {
      majPoses(await enregistrerJours(chantier.id, [saisie], user?.name));
      setJours(await fetchJournal(chantier.id));
      showToast(`Journal du ${jj(saisie.jour)} enregistré`, 'success');
      setSaisie(jourVide(aujourdhui()));
    } catch (e) {
      showToast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const supprimer = async (j: JourAvancement) => {
    if (!j.id || !confirm(`Supprimer la journée du ${jj(j.jour)} ?`)) return;
    try {
      majPoses(await supprimerJour(chantier.id, j.id));
      setJours((x) => x.filter((y) => y.id !== j.id));
    } catch (e) {
      showToast(errMsg(e), 'error');
    }
  };
  const total = totauxJournal(jours);
  const prevu: Record<string, number> = {
    poteaux: design ? poteauxAPoser(design.workload) : chantier.poteauxPrevus,
    xBox: chantier.xBoxPrevus,
    hubBox: chantier.hubBoxPrevus,
    subBox: chantier.subBoxPrevus,
    endBox: chantier.endBoxPrevus,
    cableMpoM: chantier.cableMpoPrevuM,
    cableDistributionM: chantier.cableDistributionPrevuM,
    scan: 135,
  };

  // ─── Câbles ────────────────────────────────────────────────────────────────
  const [filtreHub, setFiltreHub] = useState<string>('tous');
  const [filtrePose, setFiltrePose] = useState<'tous' | 'poses' | 'restants'>('restants');
  const [recherche, setRecherche] = useState('');
  const [choisis, setChoisis] = useState<Set<string>>(new Set());
  const [datePose, setDatePose] = useState(aujourdhui());
  const [versJournal, setVersJournal] = useState(true);
  const hubsDispo = useMemo(() => [...new Set(cables.filter((c) => c.nature === 'distribution').map((c) => c.hub))].filter(Boolean).sort((a, b) => a! - b!) as number[], [cables]);
  const visibles = cables.filter(
    (c) =>
      (filtreHub === 'tous' || (filtreHub === 'mpo' ? c.nature === 'mpo' : c.nature === 'distribution' && String(c.hub) === filtreHub)) &&
      (filtrePose === 'tous' || (filtrePose === 'poses' ? c.pose : !c.pose)) &&
      (!recherche.trim() || chemin(c).toLowerCase().includes(recherche.trim().toLowerCase())),
  );
  const tc = totauxCables(cables);

  const marquer = async (pose: boolean) => {
    const ids = [...choisis];
    if (!ids.length) return;
    const sel = cables.filter((c) => c.id && choisis.has(c.id) && c.pose !== pose);
    setBusy(true);
    try {
      await marquerCablesPoses(ids, pose, pose ? datePose : null);
      if (pose && versJournal && sel.length) {
        // les mètres posés s'ajoutent au journal du jour choisi
        const j = jours.find((x) => x.jour === datePose) ?? jourVide(datePose);
        const dist = sel.filter((c) => c.nature === 'distribution').reduce((s, c) => s + (c.cableM ?? 0), 0);
        const mpo = sel.filter((c) => c.nature === 'mpo').reduce((s, c) => s + (c.cableM ?? 0), 0);
        majPoses(await enregistrerJours(chantier.id, [{ ...j, cableDistributionM: j.cableDistributionM + dist, cableMpoM: j.cableMpoM + mpo }], user?.name));
      }
      await charger();
      setChoisis(new Set());
      showToast(pose ? `${ids.length} câble(s) marqué(s) posé(s) le ${jj(datePose)}` : `${ids.length} câble(s) remis à poser`, 'success');
      if (!pose) showToast('Pensez à corriger le journal si ces mètres y étaient comptés', 'info');
    } catch (e) {
      showToast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const [exportOuvert, setExportOuvert] = useState(false);
  const [nombreOuvert, setNombreOuvert] = useState(false);
  const donneesExport = useMemo(() => ({ design, jours, cables }), [design, jours, cables]);

  const ongletBtn = (id: Onglet, label: string) => (
    <button
      type="button"
      onClick={() => setOnglet(id)}
      className={`px-3 py-1.5 text-sm font-semibold rounded-lg ${onglet === id ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
    >
      {label}
    </button>
  );

  return (
    <Modal open onClose={onClose} title={`${chantier.nom}${chantier.zone ? ` · ${chantier.zone}` : ''}`} size="xl">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1">
          {ongletBtn('journal', 'Journal d’avancement')}
          {ongletBtn('cables', `Câbles (${cables.length})`)}
          {ongletBtn('design', 'Design')}
          <Button size="sm" variant="outline" className="ml-auto" icon={<ListOrdered className="w-3.5 h-3.5" />} onClick={() => setNombreOuvert(true)} disabled={!cables.length}>
            Câbles par longueur
          </Button>
          <Button size="sm" variant="outline" icon={<FileSpreadsheet className="w-3.5 h-3.5" />} onClick={() => setExportOuvert(true)} disabled={!charge}>
            Exporter l’avancement (Excel)
          </Button>
        </div>
        {erreur && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{erreur}</p>}
        {!charge && <p className="text-sm text-slate-500">Chargement…</p>}
        {nombreOuvert && <NombreCables segments={cables} titre={chantier.zone || chantier.nom} avecPose onClose={() => setNombreOuvert(false)} />}
        {exportOuvert && <ExportAvancement chantier={chantier} donnees={donneesExport} onClose={() => setExportOuvert(false)} />}

        {charge && onglet === 'journal' && (
          <>
            {peutModifier && (
              <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                <p className="text-sm font-bold text-slate-800">Saisir une journée</p>
                <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-10 gap-2">
                  <label className="text-xs text-slate-500 col-span-2">
                    Date
                    <Input type="date" value={saisie.jour} onChange={(e) => setSaisie({ ...(jours.find((j) => j.jour === e.target.value) ?? jourVide(e.target.value)) })} />
                  </label>
                  {COLONNES_JOURNAL.map((c) => (
                    <label key={c.cle} className="text-xs text-slate-500">
                      {c.label}
                      <Input type="number" min={0} value={saisie[c.cle] || ''} onChange={(e) => setSaisie((s) => ({ ...s, [c.cle]: Number(e.target.value) || 0 }))} />
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input placeholder="Remarque (facultatif)" value={saisie.note} onChange={(e) => setSaisie((s) => ({ ...s, note: e.target.value }))} className="flex-1 min-w-48" />
                  <Button size="sm" onClick={enregistrerSaisie} disabled={busy}>
                    Enregistrer la journée
                  </Button>
                </div>
                <p className="text-[11px] text-slate-500">Une date déjà saisie est remplacée. Les totaux « posés » du chantier sont recalculés depuis le journal.</p>
              </div>
            )}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-sky-50 text-slate-700">
                  <tr>
                    <th className="p-2 text-left">Date</th>
                    {COLONNES_JOURNAL.map((c) => (
                      <th key={c.cle} className="p-2">
                        {c.label}
                      </th>
                    ))}
                    {peutModifier && <th />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jours.length === 0 && (
                    <tr>
                      <td colSpan={10} className="p-4 text-center text-slate-500">
                        Aucune journée saisie. Importez le fichier d’avancement Excel ou saisissez une journée.
                      </td>
                    </tr>
                  )}
                  {jours.map((j) => (
                    <tr key={j.jour}>
                      <td className="p-2 bg-slate-50 font-semibold whitespace-nowrap" title={j.note || undefined}>
                        {jj(j.jour)}
                      </td>
                      {COLONNES_JOURNAL.map((c) => (
                        <td key={c.cle} className="p-2 text-center tabular-nums">
                          {j[c.cle] || ''}
                        </td>
                      ))}
                      {peutModifier && (
                        <td className="p-1 whitespace-nowrap">
                          <button type="button" aria-label="Modifier" onClick={() => setSaisie({ ...j })} className="p-1 text-slate-400 hover:text-blue-700">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" aria-label="Supprimer" onClick={() => supprimer(j)} className="p-1 text-slate-400 hover:text-red-600">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="font-bold">
                  <tr className="bg-amber-50">
                    <td className="p-2">Totale</td>
                    {COLONNES_JOURNAL.map((c) => (
                      <td key={c.cle} className="p-2 text-center tabular-nums">
                        {total[c.cle]}
                      </td>
                    ))}
                    {peutModifier && <td />}
                  </tr>
                  <tr className="bg-amber-50">
                    <td className="p-2">Taux d’avancement</td>
                    {COLONNES_JOURNAL.map((c) => (
                      <td key={c.cle} className="p-2 text-center tabular-nums">
                        {prevu[c.cle] ? `${Math.round((total[c.cle] / prevu[c.cle]) * 100)} %` : '—'}
                      </td>
                    ))}
                    {peutModifier && <td />}
                  </tr>
                  <tr className="text-slate-500 font-normal">
                    <td className="p-2">Prévu</td>
                    {COLONNES_JOURNAL.map((c) => (
                      <td key={c.cle} className="p-2 text-center tabular-nums">
                        {prevu[c.cle] || '—'}
                      </td>
                    ))}
                    {peutModifier && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}

        {charge && onglet === 'cables' && (
          <>
            {cables.length === 0 ? (
              <p className="text-sm text-slate-500 border border-dashed border-slate-300 rounded-xl p-4 text-center">
                Aucun câble : importez le design de la zone (PDF, captures des câbles MPO et des Hub Box).
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                  <div className="rounded-xl border border-slate-200 p-2">
                    <p className="text-xs text-slate-500">Distribution posée</p>
                    <p className="font-black">
                      {tc.distributionPoseeM} / {tc.distributionPrevueM} m
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-2">
                    <p className="text-xs text-slate-500">MPO posé</p>
                    <p className="font-black">
                      {tc.mpoPoseM} / {tc.mpoPrevuM} m
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-2">
                    <p className="text-xs text-slate-500">Câbles posés</p>
                    <p className="font-black">
                      {tc.segmentsPoses} / {tc.segments}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-2">
                    <p className="text-xs text-slate-500">Longueur mesurée (plan)</p>
                    <p className="font-black">{tc.distributionMesureeM} m</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1 items-center">
                  {['tous', 'mpo', ...hubsDispo.map(String)].map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setFiltreHub(h)}
                      className={`text-xs font-semibold px-3 py-1 rounded-full border ${filtreHub === h ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-slate-600 border-slate-200'}`}
                    >
                      {h === 'tous' ? 'Tous' : h === 'mpo' ? 'MPO' : `HUB BOX${h}`}
                    </button>
                  ))}
                  <span className="mx-1 text-slate-300">|</span>
                  {(
                    [
                      ['restants', 'À poser'],
                      ['poses', 'Posés'],
                      ['tous', 'Tous'],
                    ] as const
                  ).map(([id, l]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFiltrePose(id)}
                      className={`text-xs font-semibold px-3 py-1 rounded-full border ${filtrePose === id ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'}`}
                    >
                      {l}
                    </button>
                  ))}
                  <Input placeholder="Chercher un code (ex. 2511)" value={recherche} onChange={(e) => setRecherche(e.target.value)} className="!w-48 ml-auto" />
                </div>

                {peutModifier && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2 text-sm">
                    <span className="font-semibold">{choisis.size} sélectionné(s)</span>
                    <Input type="date" value={datePose} onChange={(e) => setDatePose(e.target.value)} className="!w-40" />
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={versJournal} onChange={(e) => setVersJournal(e.target.checked)} />
                      ajouter les mètres au journal de ce jour
                    </label>
                    <Button size="sm" icon={<Check className="w-3.5 h-3.5" />} onClick={() => marquer(true)} disabled={!choisis.size || busy}>
                      Marquer posés
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => marquer(false)} disabled={!choisis.size || busy}>
                      Remettre à poser
                    </Button>
                  </div>
                )}

                <div className="border border-slate-200 rounded-xl max-h-[50vh] overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-sky-50 sticky top-0">
                      <tr>
                        {peutModifier && (
                          <th className="p-2 w-8">
                            <input
                              type="checkbox"
                              aria-label="Tout sélectionner"
                              checked={visibles.length > 0 && visibles.every((c) => c.id && choisis.has(c.id))}
                              onChange={(e) => setChoisis(e.target.checked ? new Set(visibles.map((c) => c.id!).filter(Boolean)) : new Set())}
                            />
                          </th>
                        )}
                        <th className="p-2 text-left">Chemin</th>
                        <th className="p-2">Splitter</th>
                        <th className="p-2">Mesuré</th>
                        <th className="p-2">Câble</th>
                        <th className="p-2">Posé</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibles.map((c) => {
                        const d = douteSegment(c);
                        return (
                          <tr key={c.id} className={c.pose ? 'bg-emerald-50/60' : ''}>
                            {peutModifier && (
                              <td className="p-2">
                                <input
                                  type="checkbox"
                                  aria-label={chemin(c)}
                                  checked={!!c.id && choisis.has(c.id)}
                                  onChange={(e) =>
                                    setChoisis((s) => {
                                      const n = new Set(s);
                                      if (e.target.checked) n.add(c.id!);
                                      else n.delete(c.id!);
                                      return n;
                                    })
                                  }
                                />
                              </td>
                            )}
                            <td className="p-2 font-semibold text-slate-800 whitespace-nowrap">
                              {chemin(c)}
                              {d && (
                                <span title={d} className="inline-flex ml-1 text-orange-600 align-middle">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </td>
                            <td className="p-2 text-center text-slate-500">{c.splitter ? `SP${c.splitter}·${c.port}` : c.nature === 'mpo' ? 'MPO' : ''}</td>
                            <td className="p-2 text-center tabular-nums">{c.mesureM ?? '—'} m</td>
                            <td className="p-2 text-center tabular-nums font-semibold">{c.cableM ?? '—'} m</td>
                            <td className="p-2 text-center">{c.pose ? `✓ ${c.poseLe ? jj(c.poseLe) : ''}` : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {visibles.length === 0 && <p className="text-center text-sm text-slate-500 p-4">Aucun câble pour ce filtre.</p>}
                </div>
              </>
            )}
          </>
        )}

        {charge && onglet === 'design' && (
          <>
            {!design ? (
              <p className="text-sm text-slate-500 border border-dashed border-slate-300 rounded-xl p-4 text-center">Aucun design importé pour ce chantier.</p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl border border-slate-200 p-3 space-y-1">
                  {(
                    [
                      ['Projet', design.projet],
                      ['Zone', design.zone],
                      ['Ville', design.ville],
                      ['Code site', design.site],
                      ['GPS OLT', design.oltGps],
                      ['Date du plan', design.datePlan],
                      ['Fichier', design.fichier],
                      ['Importé', design.importeLe ? `${new Date(design.importeLe).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}${design.importePar ? ` par ${design.importePar}` : ''}` : ''],
                    ] as [string, string][]
                  ).map(([k, v]) => (
                    <p key={k}>
                      <span className="text-slate-500">{k} : </span>
                      <span className="font-semibold">{v || '—'}</span>
                    </p>
                  ))}
                </div>
                <div className="rounded-xl border border-slate-200 p-3 grid grid-cols-2 gap-x-3 gap-y-1">
                  {(
                    [
                      ['HP', design.workload.hp],
                      ['Ports', design.workload.ports],
                      ['ODF', design.workload.odf],
                      ['Hub Box', design.workload.hubBox],
                      ['X-Box', design.workload.xBox],
                      ['Sub Box', design.workload.subBox],
                      ['End Box', design.workload.endBox],
                      ['Poteaux B1', design.workload.poteauxB1],
                      ['Poteaux B2', design.workload.poteauxB2],
                      ['Poteaux C1', design.workload.poteauxC1],
                      ['Poteaux C2', design.workload.poteauxC2],
                      ['Poteaux D1 (drop)', design.workload.poteauxD1],
                      ['Poteaux D2 (drop existants)', design.workload.poteauxD2],
                      ['Total indiqué', design.workload.totalPoteauxIndique],
                    ] as [string, number | undefined][]
                  )
                    .filter((x): x is [string, number] => x[1] != null)
                    .map(([k, v]) => (
                    <p key={k}>
                      <span className="text-slate-500">{k} : </span>
                      <span className="font-semibold tabular-nums">{v}</span>
                    </p>
                  ))}
                  <p className="col-span-2 mt-1 px-2 py-1 rounded bg-amber-50 text-amber-900 font-semibold">Poteaux à poser (sans D1 ni D2) : {poteauxAPoser(design.workload)}</p>
                </div>
                {[...(design.remarques ?? []), ...verifierWorkload(design.workload, cables.filter((c) => c.nature === 'distribution'))].map((a) => (
                  <p key={a} className="sm:col-span-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> {a}
                  </p>
                ))}
              </div>
            )}
            {peutModifier && (
              <Button size="sm" variant="outline" onClick={onReimporter}>
                {design ? 'Réimporter / corriger le design' : 'Importer le design'}
              </Button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
