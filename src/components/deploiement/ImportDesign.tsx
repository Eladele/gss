// Import du design d'une zone (plan Huawei « FTTH Design ») : page de garde du PDF, tableau
// Workload, câbles feeder MPO et Hub Box. Quand le PDF est trop flou, des captures d'écran du schéma
// (câbles MPO) et de chaque Hub Box donnent les longueurs (lues automatiquement, à vérifier).
import { useMemo, useState } from 'react';
import { AlertTriangle, FileText, Image as ImageIcon, Plus, RotateCcw, Scissors, Trash2, Wand2 } from 'lucide-react';
import { Button, Input, Modal, Select, useToast } from '@/components/ui';
import { useAppStore } from '@/store/useAppStore';
import { enregistrerDesign } from '@/lib/deploiementService';
import { lireCapturesHub } from '@/utils/ocrHubBox';
import { lireCapturesMpo } from '@/utils/ocrMpo';
import { lireDesignPdf } from '@/utils/pdfVecteur';
import {
  DESIGN_VIDE,
  aValeur,
  couperParJonction,
  douteSegment,
  fusionnerFeeder,
  grilleFeeder,
  grilleHub,
  poteauxAPoser,
  remarqueXBox,
  totauxCables,
  verifierFeeder,
  verifierWorkload,
  type CableSegment,
  type DesignZone,
  type Workload,
} from '@/utils/designZone';
import { errMsg } from '@/utils';
import type { Chantier } from '@/types';

const CHAMPS_WORKLOAD: { cle: keyof Workload; label: string; aide?: string }[] = [
  { cle: 'hp', label: 'HP (foyers)' },
  { cle: 'ports', label: 'Ports' },
  { cle: 'odf', label: 'ODF' },
  { cle: 'hubBox', label: 'Hub Box' },
  { cle: 'xBox', label: 'X-Box' },
  { cle: 'subBox', label: 'Sub Box' },
  { cle: 'endBox', label: 'End Box' },
  { cle: 'poteauxB2', label: 'Poteaux B2' },
  { cle: 'poteauxC1', label: 'Poteaux C1' },
  { cle: 'poteauxC2', label: 'Poteaux C2 (existants)' },
  { cle: 'poteauxD1', label: 'Poteaux D1 (drop)', aide: 'Gardés, mais pas comptés dans les poteaux à poser' },
  { cle: 'totalPoteauxIndique', label: 'Total poteaux indiqué' },
];

interface Capture {
  fichier: File;
  url: string;
  hub: number; // 0 : Hub Box lue sur l'image (captures des câbles MPO)
}

const nombre = (v: string): number | null => {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export function ImportDesign({ open, onClose, chantiers, chantierInitial }: { open: boolean; onClose: () => void; chantiers: Chantier[]; chantierInitial?: Chantier | null }) {
  const { showToast } = useToast();
  const addChantier = useAppStore((s) => s.addChantier);
  const user = useAppStore((s) => s.user);
  const [cible, setCible] = useState<string>(chantierInitial?.id ?? '__new__');
  const [design, setDesign] = useState<DesignZone>({ ...DESIGN_VIDE, zone: chantierInitial?.zone ?? '', ville: chantierInitial?.ville ?? '' });
  // zone type Huawei : 4 Hub Box et 2 X-Box (X-BOX1 → Hub 1 et 2, X-BOX2 → Hub 3 et 4) ; recréé selon le Workload
  const [feeder, setFeeder] = useState<CableSegment[]>(grilleFeeder(4, 2));
  const [pagesPdf, setPagesPdf] = useState<string[]>([]);
  /** ce qui a été lu automatiquement dans le PDF */
  const [lecture, setLecture] = useState<string[] | null>(null);
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [capturesMpo, setCapturesMpo] = useState<Capture[]>([]);
  const [avertMpo, setAvertMpo] = useState<string[]>([]);
  const [hubs, setHubs] = useState<Record<number, CableSegment[]>>({});
  const [hubOuvert, setHubOuvert] = useState<number | null>(null);
  const [busy, setBusy] = useState('');
  const [image, setImage] = useState<string | null>(null);

  const w = design.workload;
  const setW = (cle: keyof Workload, v: string) => {
    const workload = { ...design.workload, [cle]: nombre(v) ?? 0 };
    setDesign((d) => ({ ...d, workload }));
    // feeder pas encore saisi : sa structure suit le nombre de Hub Box et d'X-Box
    if ((cle === 'hubBox' || cle === 'xBox') && !feeder.some((f) => f.mesureM != null || f.cableM != null))
      setFeeder(grilleFeeder(workload.hubBox || 4, workload.xBox || 1));
  };
  const distribution = useMemo(() => Object.keys(hubs).map(Number).sort((a, b) => a - b).flatMap((h) => hubs[h]), [hubs]);
  const tousCables = useMemo(() => [...feeder.filter((f) => f.mesureM != null || f.cableM != null), ...distribution], [feeder, distribution]);
  const totaux = totauxCables(tousCables);
  const alertes = verifierWorkload(w, distribution);
  const remarqueX = remarqueXBox(pagesPdf, w);
  const feederSaisi = feeder.some((f) => f.mesureM != null || f.cableM != null);
  const alertesFeeder = feederSaisi ? verifierFeeder(feeder, w) : [];
  const recreerFeeder = () => setFeeder(grilleFeeder(w.hubBox || 4, w.xBox || 1));
  const doutes = distribution.filter((s) => douteSegment(s)).length;

  const lirePdf = async (f: File) => {
    setBusy('Lecture du plan…');
    try {
      const lu = await lireDesignPdf(f, setBusy);
      setPagesPdf(lu.pages);
      const info = lu.garde;
      setDesign((d) => ({
        ...d,
        ...Object.fromEntries(Object.entries(info).filter(([, v]) => v)),
        fichier: f.name,
        workload: lu.workload ?? d.workload,
      }));
      if (lu.feeder.length) setFeeder(lu.feeder);
      const nbHubs = Object.keys(lu.hubs).length;
      if (nbHubs) {
        setHubs(lu.hubs);
        setHubOuvert(Number(Object.keys(lu.hubs)[0]));
      }
      const dist = Object.values(lu.hubs).flat();
      const doutesLus = dist.filter((s) => douteSegment(s)).length;
      setLecture(
        [
          lu.workload ? 'tableau Workload' : null,
          lu.feeder.length ? `${lu.feeder.length} câbles MPO` : null,
          nbHubs ? `${nbHubs} Hub Box (${dist.length} câbles de distribution)` : null,
        ].filter(Boolean) as string[],
      );
      if (doutesLus) showToast(`${doutesLus} longueur(s) à vérifier (en orange)`, 'info');
      // chantier existant de ce code site / zone
      const code = (info.site || '').toUpperCase();
      const ex = code ? chantiers.find((c) => (c.zone ?? '').toUpperCase().replace(/\s+/g, '') === code) : undefined;
      if (ex && cible === '__new__') setCible(ex.id);
      showToast(info.site ? `Plan lu : ${info.site}${info.ville ? ` · ${info.ville}` : ''}` : 'Plan lu : complétez les informations', 'success');
    } catch (e) {
      showToast(`PDF illisible : ${errMsg(e)}`, 'error');
    } finally {
      setBusy('');
    }
  };

  const ajouterCaptures = (fs: FileList) => {
    const nouvelles = [...fs].filter((f) => f.type.startsWith('image/'));
    setCaptures((c) => [...c, ...nouvelles.map((f, i) => ({ fichier: f, url: URL.createObjectURL(f), hub: Math.min(c.length + i + 1, 16) }))]);
  };

  const lireCaptures = async () => {
    if (!captures.length) return;
    setBusy('Préparation…');
    try {
      const lectures = await lireCapturesHub(
        captures.map((c) => c.fichier),
        captures.map((c) => c.hub),
        setBusy,
      );
      const n: Record<number, CableSegment[]> = { ...hubs };
      lectures.forEach((l, i) => (n[captures[i].hub] = l.segments));
      setHubs(n);
      setHubOuvert(captures[0].hub);
      const nb = lectures.reduce((s, l) => s + Object.keys(l.doutes).length, 0);
      showToast(nb ? `${lectures.length} Hub Box lues : ${nb} valeur(s) à vérifier (en orange)` : `${lectures.length} Hub Box lues`, nb ? 'info' : 'success');
    } catch (e) {
      showToast(errMsg(e, 'Lecture des captures impossible'), 'error');
    } finally {
      setBusy('');
    }
  };

  const ajouterCapturesMpo = (fs: FileList) => {
    const nouvelles = [...fs].filter((f) => f.type.startsWith('image/'));
    setCapturesMpo((c) => [...c, ...nouvelles.map((f) => ({ fichier: f, url: URL.createObjectURL(f), hub: 0 }))]);
  };

  const lireMpo = async () => {
    if (!capturesMpo.length) return;
    setBusy('Préparation…');
    setAvertMpo([]);
    try {
      // l'X-Box d'une Hub Box dépend du nombre de Hub Box et d'X-Box de la zone
      const nbXBox = w.xBox || new Set(feeder.filter((f) => f.depuis === 'PON').map((f) => f.vers)).size || 1;
      const nbHubs = w.hubBox || new Set(feeder.filter((f) => f.hub != null).map((f) => f.hub)).size || 4;
      const lectures = await lireCapturesMpo(
        capturesMpo.map((c) => c.fichier),
        capturesMpo.map((c) => c.hub || null),
        { nbHubs, nbXBox },
        setBusy,
      );
      const nb = lectures.reduce((s, l) => s + l.segments.length, 0);
      const nbDoutes = lectures.reduce((s, l) => s + Object.keys(l.doutes).length, 0);
      setAvertMpo(lectures.flatMap((l, i) => l.avertissements.map((a) => `Capture ${i + 1} : ${a}`)));
      if (!nb) {
        showToast('Aucun câble MPO lu sur ces captures', 'error');
        return;
      }
      setFeeder((f) => fusionnerFeeder(f, lectures.map((l) => l.segments)));
      showToast(nbDoutes ? `${nb} câble(s) MPO lus : ${nbDoutes} valeur(s) à vérifier (en orange)` : `${nb} câble(s) MPO lus`, nbDoutes ? 'info' : 'success');
    } catch (e) {
      showToast(errMsg(e, 'Lecture des captures impossible'), 'error');
    } finally {
      setBusy('');
    }
  };

  const grilleVide = (hub: number) => {
    setHubs((h) => ({ ...h, [hub]: h[hub] ?? grilleHub(hub) }));
    setHubOuvert(hub);
  };

  const majSegment = (hub: number, i: number, champ: 'mesureM' | 'cableM', v: string) =>
    setHubs((h) => ({ ...h, [hub]: h[hub].map((s, k) => (k === i ? { ...s, [champ]: nombre(v) } : s)) }));

  const majFeeder = (i: number, patch: Partial<CableSegment>) => setFeeder((f) => f.map((s, k) => (k === i ? { ...s, ...patch } : s)));

  const enregistrer = async () => {
    if (!design.site && !design.zone && cible === '__new__') {
      showToast('Indiquez au moins le code site ou la zone', 'error');
      return;
    }
    setBusy('Enregistrement…');
    try {
      let id = cible;
      if (cible === '__new__') {
        const c = await addChantier({ nom: `Zone ${design.site || design.zone}`, zone: design.site || design.zone, ville: design.ville, typeDeploiement: 'aerien', statut: 'en_cours' });
        if (!c) throw new Error('Création du chantier impossible');
        id = c.id;
      }
      const remarques = [...new Set([...(design.remarques ?? []), ...(remarqueX ? [remarqueX] : [])])];
      const d: DesignZone = { ...design, remarques, importeLe: new Date().toISOString(), importePar: user?.name };
      const feederUtile = feeder.filter((f) => f.mesureM != null || f.cableM != null).map((f, k) => ({ ...f, ordre: k + 1 }));
      const prevus = await enregistrerDesign(id, d, [...feederUtile, ...distribution]);
      useAppStore.setState((s) => ({ chantiers: s.chantiers.map((x) => (x.id === id ? { ...x, ...prevus } : x)) }));
      showToast(`Design enregistré : ${feederUtile.length + distribution.length} câbles, ${poteauxAPoser(w)} poteaux à poser`, 'success');
      onClose();
    } catch (e) {
      showToast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const etape = (n: number, titre: string, aide?: string) => (
    <div className="flex items-baseline gap-2 mt-2">
      <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">{n}</span>
      <div>
        <p className="font-bold text-slate-800">{titre}</p>
        {aide && <p className="text-xs text-slate-500">{aide}</p>}
      </div>
    </div>
  );

  return (
    <Modal open={open} onClose={onClose} title="Importer le design d'une zone (plan Huawei)" size="xl">
      <div className="space-y-4">
        {busy && <p className="text-sm text-blue-800 bg-blue-50 rounded-lg px-3 py-2 sticky top-0 z-10">{busy}</p>}

        {/* 1. PDF et chantier */}
        {etape(
          1,
          'Plan PDF et chantier',
          'Le PDF du design Huawei suffit : la page de garde, le tableau Workload, les câbles MPO et les longueurs de chaque Hub Box sont lus automatiquement. Vérifiez ensuite chaque étape.',
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="flex items-center gap-2 border-2 border-dashed border-slate-300 rounded-xl px-3 py-3 cursor-pointer hover:bg-slate-50 text-sm">
            <FileText className="w-5 h-5 text-red-600" />
            <span className="font-semibold text-slate-700 truncate">{design.fichier || 'Choisir le PDF du design'}</span>
            <input
              type="file"
              accept=".pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) lirePdf(f);
              }}
            />
          </label>
          <Select value={cible} onChange={(e) => setCible(e.target.value)} className="w-full">
            <option value="__new__">➕ Nouveau chantier</option>
            {chantiers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nom} {c.zone ? `(${c.zone})` : ''}
              </option>
            ))}
          </Select>
        </div>
        {lecture && (
          <p className={`text-xs rounded-lg px-3 py-2 border ${lecture.length ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
            {lecture.length
              ? `Lu dans le PDF : ${lecture.join(', ')}.`
              : 'Les chiffres de ce PDF n’ont pas pu être lus : saisissez le tableau Workload et les câbles MPO, et ajoutez des captures d’écran du schéma (étape 3) et des Hub Box (étape 4).'}
          </p>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              ['site', 'Code site'],
              ['zone', 'Zone'],
              ['ville', 'Ville'],
              ['projet', 'Projet'],
              ['datePlan', 'Date du plan'],
              ['oltGps', 'GPS OLT'],
            ] as [keyof DesignZone, string][]
          ).map(([k, l]) => (
            <label key={k} className="text-xs text-slate-500">
              {l}
              <Input value={String(design[k] ?? '')} onChange={(e) => setDesign((d) => ({ ...d, [k]: e.target.value }))} />
            </label>
          ))}
        </div>

        {/* 2. Workload */}
        {etape(2, 'Tableau « Workload » du plan', 'Rempli depuis le PDF quand il est lisible ; sinon recopiez les chiffres du tableau (identique sur toutes les pages).')}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          {CHAMPS_WORKLOAD.map((c) => (
            <label key={c.cle} className="text-xs text-slate-500" title={c.aide}>
              {c.label}
              <Input type="number" min={0} value={w[c.cle] || ''} onChange={(e) => setW(c.cle, e.target.value)} />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
            Poteaux à poser : {w.poteauxB2} + {w.poteauxC1} + {w.poteauxC2} = {poteauxAPoser(w)} (D1 : {w.poteauxD1}, non compté)
          </span>
        </div>
        {alertes.map((a) => (
          <p key={a} className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {a} À vérifier avec Huawei.
          </p>
        ))}

        {/* 3. Feeder MPO */}
        {etape(
          3,
          'Câbles feeder MPO (schéma de splicing)',
          'Pour chaque câble : la longueur mesurée (ex. « 383M ») et le câble MPO 12FO utilisé (ex. « 400m »). Rempli depuis le PDF quand il est lisible ; sinon ajoutez des captures du schéma ci-dessous. Les X-Box sont nommées selon les Hub Box qu’elles desservent, pas selon le plan. Les ciseaux coupent un câble en deux pour une jonction.',
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500">
                <th className="text-left p-1">Depuis</th>
                <th className="text-left p-1">Vers</th>
                <th className="p-1">Mesuré (m)</th>
                <th className="p-1">Câble (m)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {feeder.map((f, i) => (
                <tr key={i} className={aValeur(f) && douteSegment(f) ? 'bg-orange-50' : ''}>
                  <td className="p-1">
                    <Input value={f.depuis} onChange={(e) => majFeeder(i, { depuis: e.target.value })} />
                  </td>
                  <td className="p-1">
                    <Input value={f.vers} onChange={(e) => majFeeder(i, { vers: e.target.value })} />
                  </td>
                  <td className="p-1 w-28">
                    <Input type="number" value={f.mesureM ?? ''} onChange={(e) => majFeeder(i, { mesureM: nombre(e.target.value) })} />
                  </td>
                  <td className="p-1 w-28">
                    <Input type="number" value={f.cableM ?? ''} onChange={(e) => majFeeder(i, { cableM: nombre(e.target.value) })} />
                  </td>
                  <td className="p-1 w-16 whitespace-nowrap">
                    <button
                      type="button"
                      aria-label="Couper par une jonction"
                      title="Câble en deux parties avec une jonction (ex. 485 m + 437 m)"
                      onClick={() => setFeeder((x) => couperParJonction(x, i))}
                      className="p-1 text-slate-400 hover:text-blue-700"
                    >
                      <Scissors className="w-4 h-4" />
                    </button>
                    <button type="button" aria-label="Supprimer" onClick={() => setFeeder((x) => x.filter((_, k) => k !== i))} className="p-1 text-slate-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-3 mt-1">
            <button
              type="button"
              onClick={() => setFeeder((f) => [...f, { ...grilleFeeder(1, 1)[0], depuis: 'X-BOX1', vers: '', ordre: f.length + 1 }])}
              className="text-xs font-semibold text-blue-700 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Ajouter un câble MPO
            </button>
            <button type="button" onClick={recreerFeeder} className="text-xs font-semibold text-slate-600 flex items-center gap-1">
              <RotateCcw className="w-3.5 h-3.5" /> Recréer selon le Workload ({w.hubBox || 4} Hub Box, {w.xBox || 1} X-Box)
            </button>
          </div>
        </div>
        {remarqueX && (
          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 flex gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {remarqueX}
          </p>
        )}
        {[...alertesFeeder, ...feeder.map((f) => (f.mesureM != null || f.cableM != null ? douteSegment(f) : null)).filter(Boolean)].map((a) => (
          <p key={a} className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {a}
          </p>
        ))}

        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
          <p className="text-sm font-bold text-slate-800">Plan flou ? Ajoutez des captures du schéma des câbles MPO</p>
          <p className="text-xs text-slate-500">
            Une capture d’écran du schéma de splicing, avec Airpon (PON) → X-BOX → les Hub Box qu’elle dessert (ex. X-BOX1 avec HUB BOX1 et HUB BOX2), « 337m » et « 400m MPO Cable-12FO » : tous les câbles de la
            capture sont remplis d’un coup. Zoomez sur le schéma avant de capturer : des chiffres nets se lisent mieux. Les Hub Box sont reconnues sur l’image ; sinon choisissez la 1re Hub Box de la capture dans sa liste.
          </p>
          <ZoneCaptures
            captures={capturesMpo}
            auto
            onHub={(i, hub) => setCapturesMpo((x) => x.map((y, k) => (k === i ? { ...y, hub } : y)))}
            onRetirer={(i) => setCapturesMpo((x) => x.filter((_, k) => k !== i))}
            onAjouter={ajouterCapturesMpo}
            onAgrandir={setImage}
          />
          <Button size="sm" icon={<Wand2 className="w-3.5 h-3.5" />} onClick={lireMpo} disabled={!capturesMpo.length || !!busy}>
            Lire les câbles MPO des captures
          </Button>
          {avertMpo.map((a) => (
            <p key={a} className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 flex gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {a}
            </p>
          ))}
        </div>

        {/* 4. Hub Box */}
        {etape(
          4,
          'Câbles de distribution de chaque Hub Box',
          'Remplis depuis le PDF. Si le PDF n’est pas lisible : ajoutez une capture d’écran par Hub Box, les longueurs sont lues sur l’image. Vérifiez les cases orange.',
        )}
        <ZoneCaptures
          captures={captures}
          onHub={(i, hub) => setCaptures((x) => x.map((y, k) => (k === i ? { ...y, hub } : y)))}
          onRetirer={(i) => setCaptures((x) => x.filter((_, k) => k !== i))}
          onAjouter={ajouterCaptures}
          onAgrandir={setImage}
        />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={<Wand2 className="w-3.5 h-3.5" />} onClick={lireCaptures} disabled={!captures.length || !!busy}>
            Lire les longueurs des captures
          </Button>
          <Select value="" onChange={(e) => e.target.value && grilleVide(Number(e.target.value))} className="text-xs">
            <option value="">Saisir une Hub Box à la main…</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((h) => (
              <option key={h} value={h}>
                Hub Box {h}
              </option>
            ))}
          </Select>
        </div>

        {Object.keys(hubs).length > 0 && (
          <div className="border border-slate-200 rounded-xl">
            <div className="flex flex-wrap gap-1 p-2 border-b border-slate-100">
              {Object.keys(hubs)
                .map(Number)
                .sort((a, b) => a - b)
                .map((h) => {
                  const nb = hubs[h].filter((s) => douteSegment(s)).length;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setHubOuvert(h)}
                      className={`text-xs font-semibold px-3 py-1.5 rounded-full border ${hubOuvert === h ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-slate-700 border-slate-200'}`}
                    >
                      HUB BOX{h} · {totauxCables(hubs[h]).distributionPrevueM} m{nb ? ` · ${nb} à vérifier` : ''}
                    </button>
                  );
                })}
            </div>
            {hubOuvert != null && hubs[hubOuvert] && (
              <div className="grid lg:grid-cols-[1fr_320px] gap-3 p-2">
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="text-slate-500">
                        <th className="text-left p-1">Sortie</th>
                        {[1, 2, 3, 4].map((k) => (
                          <th key={k} className="p-1">
                            Tronçon {k}
                            <br />
                            <span className="font-normal">mesuré / câble</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: hubs[hubOuvert].length / 4 }, (_, b) => {
                        const seg = hubs[hubOuvert].slice(b * 4, b * 4 + 4);
                        return (
                          <tr key={b} className="border-t border-slate-100">
                            <td className="p-1 font-bold text-slate-700 whitespace-nowrap">
                              SP{seg[0].splitter} · {seg[0].port}
                            </td>
                            {seg.map((s, k) => {
                              const i = b * 4 + k;
                              const d = douteSegment(s);
                              return (
                                <td key={k} className={`p-1 align-top ${d ? 'bg-orange-50' : ''}`} title={d ?? undefined}>
                                  <p className="text-[10px] text-slate-500 whitespace-nowrap">→ {s.vers}</p>
                                  <div className="flex gap-1">
                                    <input
                                      aria-label={`Mesuré ${s.vers}`}
                                      type="number"
                                      value={s.mesureM ?? ''}
                                      onChange={(e) => majSegment(hubOuvert, i, 'mesureM', e.target.value)}
                                      className={`w-14 border rounded px-1 py-0.5 ${d ? 'border-orange-400' : 'border-slate-200'}`}
                                    />
                                    <input
                                      aria-label={`Câble ${s.vers}`}
                                      type="number"
                                      value={s.cableM ?? ''}
                                      onChange={(e) => majSegment(hubOuvert, i, 'cableM', e.target.value)}
                                      className={`w-14 border rounded px-1 py-0.5 font-semibold ${d ? 'border-orange-400' : 'border-slate-200'}`}
                                    />
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {captures.find((c) => c.hub === hubOuvert) && (
                  <button type="button" onClick={() => setImage(captures.find((c) => c.hub === hubOuvert)!.url)} className="self-start">
                    <img src={captures.find((c) => c.hub === hubOuvert)!.url} alt={`Capture Hub ${hubOuvert}`} className="w-full border border-slate-200 rounded-lg bg-white" />
                    <span className="text-[11px] text-slate-500">Cliquer pour agrandir et comparer</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 5. Résumé */}
        {etape(5, 'Vérifier et enregistrer')}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
          <div className="rounded-xl border border-slate-200 p-2">
            <p className="text-xs text-slate-500">Câble distribution prévu</p>
            <p className="font-black text-lg">{totaux.distributionPrevueM} m</p>
            <p className="text-[11px] text-slate-500">mesuré : {totaux.distributionMesureeM} m</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-2">
            <p className="text-xs text-slate-500">Câble MPO prévu</p>
            <p className="font-black text-lg">{totaux.mpoPrevuM} m</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-2">
            <p className="text-xs text-slate-500">Câbles enregistrés</p>
            <p className="font-black text-lg">{tousCables.length}</p>
          </div>
          <div className={`rounded-xl border p-2 ${doutes ? 'border-orange-300 bg-orange-50' : 'border-slate-200'}`}>
            <p className="text-xs text-slate-500">Valeurs à vérifier</p>
            <p className="font-black text-lg">{doutes}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button onClick={enregistrer} disabled={!!busy}>
            Enregistrer le design
          </Button>
        </div>
      </div>

      {image && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4" onClick={() => setImage(null)}>
          <img src={image} alt="Capture agrandie" className="max-w-full max-h-full bg-white rounded-lg" />
        </div>
      )}
    </Modal>
  );
}

/** Vignettes des captures, une par Hub Box ou par schéma MPO, et bouton d'ajout. `auto` : « Hub auto » (lu sur l'image) */
function ZoneCaptures({
  captures,
  auto = false,
  onHub,
  onRetirer,
  onAjouter,
  onAgrandir,
}: {
  captures: Capture[];
  auto?: boolean;
  onHub: (i: number, hub: number) => void;
  onRetirer: (i: number) => void;
  onAjouter: (fs: FileList) => void;
  onAgrandir: (url: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 items-start">
      {captures.map((c, i) => (
        <div key={c.url} className="border border-slate-200 rounded-lg p-1.5 w-36 text-xs">
          <button type="button" onClick={() => onAgrandir(c.url)} className="block w-full">
            <img src={c.url} alt={`Capture ${i + 1}`} className="w-full h-20 object-contain bg-white" />
          </button>
          <div className="flex items-center gap-1 mt-1">
            <Select value={c.hub} onChange={(e) => onHub(i, Number(e.target.value))} className="!px-1 !py-0.5 text-xs flex-1">
              {auto && <option value={0}>Hub auto</option>}
              {Array.from({ length: 16 }, (_, k) => k + 1).map((h) => (
                <option key={h} value={h}>
                  Hub {h}
                </option>
              ))}
            </Select>
            <button type="button" aria-label="Retirer" onClick={() => onRetirer(i)} className="text-slate-400 hover:text-red-600">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ))}
      <label className="w-36 h-[118px] border-2 border-dashed border-slate-300 rounded-lg flex flex-col items-center justify-center gap-1 text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
        <ImageIcon className="w-5 h-5" /> Ajouter des captures
        <input
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) onAjouter(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
    </div>
  );
}
