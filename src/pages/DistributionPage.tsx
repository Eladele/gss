import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, CalendarClock, CalendarDays, ChevronDown, Clock, Copy, FileUp, Flame, MapPin, MessageCircle, MessageSquare, Pin, RotateCcw, Search, Send, Trash2, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { Button, Card, Modal, Select, useToast } from '@/components/ui';
import { ZONE_EQUIPE_MAP } from '@/data';
import { parseOtPdf, programmeWhatsApp, type ParsedOT } from '@/utils/otPdf';
import {
  attribuerZone,
  deleteOts,
  distribuer,
  existingNumeros,
  fetchDernierControle,
  fetchFichesOuvertes,
  fetchProgramme,
  marquerUrgent,
  marquerUrgentsParOt,
  rattraperControles,
  reassign,
  majLignesDepuisOt,
  redistribuer,
  retarder,
  fetchHistoriqueClotures,
  fetchNonFaitesARenvoyer,
  rechercherProgramme,
  ajouterContact,
  fetchMotifsPrecedents,
  modifierZoneDis,
  fetchNotesChef,
  enregistrerNoteChef,
  enregistrerNotesParOt,
  type ClotureArchivee,
  type MotifPrecedent,
  signalerFauxOk,
  situationsOuvertes,
  fichesOuvertesParFgp,
  subscribeProgramme,
} from '@/lib/programmeService';
import { HistoriqueMotifs, MotifsPrecedents } from '@/components/programme/Historique';
import { AffecterUrgentModal } from '@/components/programme/AffecterUrgentModal';
import { NoteChefEditeur } from '@/components/programme/NoteChef';
import {
  NATURE_CLASS,
  NATURE_LABEL,
  STATUT_OT,
  disDuMotifCst,
  fmtTel,
  hubDe,
  hubLabel,
  libelleFauxOk,
  ligneLabel,
  motifSansCst,
  peutAjouterContact,
  peutModifierZoneDis,
  peutSignalerFauxOk,
  zoneDuDis,
  cstRemplaceDerangement,
  repetitionsDuLot,
  type MotifFauxOk,
} from '@/utils/programme';
import { POINTS, REGLAGES_PROGRAMME, delaiOT, estPrioritaire, estSoir, fmtPts, jourCourt, jourOuvreSuivant, jourRemise, motPoint, ptsTexte } from '@/utils/points';
import { usePerimetre } from '@/hooks/usePerimetre';
import { ClotureResume } from '@/components/programme/OtCard';
import { FauxOkButton } from '@/components/programme/FauxOk';
import { AjoutContact } from '@/components/programme/AjoutContact';
import type { ProgrammeOT } from '@/types';
import { errMsg } from '@/utils';

type Item = ParsedOT & {
  key: string;
  equipe: string;
  sourceFichier: string;
  deja?: { equipe: string; date: string; dis: string };
  existante?: { equipe: string; type: string }; // situation Excel ouverte que l'OT va compléter
  /** OT déjà distribué et rendu « non fait » (RV demain…) : renvoyé, son motif passé est gardé */
  renvoi?: { id: string; equipe: string; motif: string; commentaire: string; traiteLe: string | null };
  /** fiches déjà clôturées de la même ligne (dérangements, installation…) : leurs motifs */
  precedents?: MotifPrecedent[];
  /** commentaire du superviseur pour le chef, enregistré avec la distribution */
  note?: string;
  /** coché à l'import : la fiche part en cas urgent (alerte au chef) */
  urgent?: boolean;
  /** le FGP a déjà une fiche ouverte au programme : l'OT n'est pas répété (ignoré) */
  repete?: { numeroOt: string | null; equipe: string; date: string; type: string };
  /** OT CST : dérangements ouverts du même FGP qu'il remplace (retirés du programme à l'envoi) */
  remplace?: { id: string; numeroOt: string | null; equipe: string }[];
  include: boolean;
};
type Row = Pick<
  ParsedOT,
  'nature' | 'fgp' | 'clientCode' | 'clientNom' | 'telephones' | 'zone' | 'pco' | 'port' | 'ontSerials' | 'dis' | 'ancienDis' | 'adresse' | 'sousType' | 'cableFibreM' | 'typeOt' | 'typeLigne'
>;

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const frDate = (iso: string) => iso.split('-').reverse().join('/');
const normDis = (d?: string | null) => (d ?? '').replace(/\s+/g, '').toUpperCase();
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Affectation des fiches lues, zone par zone (ex. CA3Z05 → DÉPLOIEMENT) */
function ParZone({
  items,
  equipeNames,
  zoneEquipe,
  colorOf,
  onChoose,
  onRemember,
}: {
  items: { zone: string; equipe: string; nature: ParsedOT['nature']; include: boolean; deja?: unknown }[];
  equipeNames: string[];
  zoneEquipe: Record<string, string>;
  colorOf: (n: string) => string;
  onChoose: (zone: string, equipe: string) => void;
  onRemember: (zone: string, equipe: string) => Promise<void>;
}) {
  const [saving, setSaving] = useState<string | null>(null);
  const zones = useMemo(() => {
    const m = new Map<string, { zone: string; der: number; inst: number; equipes: Set<string> }>();
    items
      .filter((i) => i.include && !i.deja)
      .forEach((i) => {
        const z = i.zone || '';
        const r = m.get(z) ?? { zone: z, der: 0, inst: 0, equipes: new Set<string>() };
        if (i.nature === 'derangement') r.der++;
        else r.inst++;
        r.equipes.add(i.equipe);
        m.set(z, r);
      });
    // zones sans équipe d'abord, puis par code
    return [...m.values()].sort((a, b) => Number(!a.equipes.has('')) - Number(!b.equipes.has('')) || a.zone.localeCompare(b.zone));
  }, [items]);
  if (!zones.length) return null;
  return (
    <Card>
      <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
        <MapPin className="w-4 h-4 text-blue-700" />
        <span className="font-bold text-slate-800">Par zone</span>
        <span className="text-xs text-slate-500">choisir l’équipe d’une zone l’applique à toutes ses fiches</span>
      </div>
      <div className="grid sm:grid-cols-2 2xl:grid-cols-3">
        {zones.map((z) => {
          const une = z.equipes.size === 1 ? [...z.equipes][0] : null;
          const memorisee = zoneEquipe[z.zone] ?? '';
          const manque = z.equipes.has('');
          return (
            <div key={z.zone || 'sans'} className={`px-4 py-2.5 border-b border-slate-100 flex items-center gap-2 ${manque ? 'bg-amber-50/60' : ''}`}>
              <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: une ? colorOf(une) : '#F59E0B' }} />
              <div className="min-w-0 flex-1">
                <p className="font-mono font-bold text-sm text-slate-800">{z.zone || 'Zone inconnue'}</p>
                <p className="text-[11px] text-slate-500">
                  {z.der ? `${z.der} dér.` : ''}
                  {z.der && z.inst ? ' · ' : ''}
                  {z.inst ? `${z.inst} inst.` : ''}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Select
                  aria-label={`Équipe de la zone ${z.zone}`}
                  className="!py-1 !text-xs"
                  value={une ?? '__plusieurs'}
                  onChange={(e) => onChoose(z.zone, e.target.value)}
                >
                  {!une && <option value="__plusieurs">Plusieurs équipes</option>}
                  <option value="">— Équipe —</option>
                  {equipeNames.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Select>
                {z.zone && une && une !== memorisee && (
                  <button
                    type="button"
                    disabled={saving === z.zone}
                    onClick={async () => {
                      setSaving(z.zone);
                      await onRemember(z.zone, une).finally(() => setSaving(null));
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline disabled:opacity-50"
                    title={memorisee ? `Aujourd’hui : ${memorisee}` : 'Zone attribuée à aucune équipe'}
                  >
                    <Pin className="w-3 h-3" /> {saving === z.zone ? 'Enregistrement…' : 'Retenir pour les prochains programmes'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

async function shareWhatsApp(text: string, showToast: (m: string, t?: 'success' | 'error' | 'info') => void) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Programme copié : collez-le dans le groupe WhatsApp de l’équipe', 'success');
  } catch {
    showToast('Copie impossible sur cet appareil', 'error');
  }
}

/** Une info de la fiche avec son libellé (« Compte client », « Contact », « DIS »…) */
/**
 * Commentaire pour le chef appliqué d'un coup à toutes les fiches lues (ou à celles d'un seul PDF).
 * Les fiches déjà distribuées (ignorées) ne sont pas touchées ; chaque fiche reste modifiable ensuite.
 */
function NoteGroupee({ fichiers, nbFiches, onApply }: { fichiers: string[]; nbFiches: (fichier: string) => number; onApply: (fichier: string, note: string) => void }) {
  const [fichier, setFichier] = useState('');
  const [texte, setTexte] = useState('');
  const n = nbFiches(fichier);
  return (
    <Card className="p-3 space-y-2 border-indigo-200 bg-indigo-50/40">
      <div className="flex flex-wrap items-center gap-2">
        <MessageSquare className="w-4 h-4 text-indigo-600" />
        <span className="text-sm font-bold text-indigo-900">Commentaire pour le chef — toutes les fiches</span>
        {fichiers.length > 1 && (
          <select
            aria-label="PDF concerné"
            value={fichier}
            onChange={(e) => setFichier(e.target.value)}
            className="ml-auto max-w-full text-xs border border-slate-200 rounded-md px-2 py-1 bg-white"
          >
            <option value="">Tous les PDF</option>
            {fichiers.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        )}
      </div>
      <textarea
        aria-label="Commentaire pour toutes les fiches"
        rows={2}
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        placeholder="Ex. : appeler le client avant de passer, matériel à récupérer au magasin…"
        className="w-full border border-slate-200 rounded-md px-2 py-1.5 text-xs bg-white resize-y"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!texte.trim() || !n} onClick={() => onApply(fichier, texte.trim())}>
          Appliquer à {n} fiche{n > 1 ? 's' : ''}
        </Button>
        <Button size="sm" variant="ghost" disabled={!n} onClick={() => onApply(fichier, '')}>
          Retirer les commentaires
        </Button>
        <span className="text-[11px] text-indigo-800">Remplace le commentaire de chaque fiche ; modifiable ensuite fiche par fiche.</span>
      </div>
    </Card>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="text-xs text-slate-800 truncate">{children}</dd>
    </div>
  );
}

/** Fiche OT : FGP, nom, compte client, contact, DIS (avec son hub ; la zone et le PCO sont dans le DIS) */
function RowCells({ o, prioritaire, isUrgent }: { o: Row; prioritaire?: boolean; isUrgent?: boolean }) {
  const hub = hubDe(o);
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 flex-wrap">
        {isUrgent && (
          <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-orange-600 text-white flex items-center gap-1 shadow-sm" title="Cas urgent à traiter en priorité absolue">
            <Flame className="w-3 h-3 text-yellow-300" /> URGENT
          </span>
        )}
        {prioritaire && !isUrgent && (
          <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-red-600 text-white" title="Délai officiel (depuis « OT reçu le ») déjà dépassé : à faire le jour même avant 22 h">
            PRIORITAIRE
          </span>
        )}
        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${NATURE_CLASS[o.nature]}`}>{NATURE_LABEL[o.nature]}</span>
        {o.typeOt && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{o.typeOt}</span>}
        <span className="font-mono text-sm font-black text-slate-900">{ligneLabel(o)}</span>
        <span className="text-sm font-semibold text-slate-700 truncate">{o.clientNom || '—'}</span>
      </div>
      <dl className="mt-1.5 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">
        <Info label="Compte client">
          <span className="font-mono font-semibold">{o.clientCode || '—'}</span>
        </Info>
        <Info label="Contact">
          <span className="tabular-nums">{o.telephones.length ? o.telephones.map(fmtTel).join(' / ') : '—'}</span>
        </Info>
        <Info label="DIS">
          <span className="font-mono">{o.dis || '—'}</span>
          {hub && <span className="ml-1.5 text-[10px] font-black px-1 rounded bg-sky-600 text-white">{hubLabel(hub)}</span>}
          {o.ancienDis && normDis(o.ancienDis) !== normDis(o.dis) && (
            <span className="block text-[10px] text-amber-700" title="DIS d'avant le changement (CST, nouvel OT…)">
              Ancien DIS : <span className="font-mono">{o.ancienDis}</span>
            </span>
          )}
        </Info>
      </dl>
      {(o.ontSerials[0] || (o.nature === 'installation' && o.cableFibreM)) && (
        <p className="mt-1 text-[11px] text-slate-400 flex flex-wrap gap-x-3">
          {o.ontSerials[0] && <span className="font-mono">ONT {o.ontSerials.join(' / ')}</span>}
          {o.nature === 'installation' && o.cableFibreM ? <span className="text-violet-700 font-semibold">Câble {o.cableFibreM} m</span> : null}
        </p>
      )}
    </div>
  );
}

export default function DistributionPage() {
  const user = useAppStore((s) => s.user)!;
  // superviseur régional : seulement les équipes (et fiches) de sa ville
  const { equipes, toutes: toutesEquipes, ville, equipeOk, ficheOk } = usePerimetre();
  const loadAll = useAppStore((s) => s.loadAll);
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const zoneEquipe = useMemo(() => {
    const map: Record<string, string> = { ...ZONE_EQUIPE_MAP };
    toutesEquipes.forEach((eq) => (eq.zones ?? []).forEach((z) => z && (map[z.trim().toUpperCase()] = eq.name)));
    return map;
  }, [toutesEquipes]);
  const equipeNames = useMemo(() => equipes.map((e) => e.name).sort((a, b) => a.localeCompare(b)), [equipes]);
  const colorOf = (name: string) => toutesEquipes.find((e) => e.name.toLowerCase() === name.toLowerCase())?.color ?? '#94A3B8';

  // ─── Import ────────────────────────────────────────────────────────────
  // le soir (à partir de 16 h), on prépare le programme du lendemain (jour ouvré suivant)
  const [dateProgramme, setDateProgramme] = useState(() => (estSoir() ? jourOuvreSuivant(todayISO()) : todayISO()));
  const demain = jourOuvreSuivant(todayISO());
  const soir = estSoir();
  const [items, setItems] = useState<Item[]>([]);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const readFiles = async (files: FileList | File[]) => {
    const pdfs = [...files].filter((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (!pdfs.length) return showToast('Choisissez des fichiers PDF (OT dérangement ou installation)', 'error');
    setReading(true);
    try {
      const parsed: Item[] = [];
      for (const f of pdfs) {
        const ots = await parseOtPdf(f);
        ots.forEach((o, i) =>
          parsed.push({ ...o, key: `${f.name}-${i}-${o.numeroOt}`, sourceFichier: f.name, equipe: zoneEquipe[o.zone] ?? '', include: true }),
        );
      }
      // Même OT présent deux fois (deux PDF qui se recoupent) → une seule fiche
      const seen = new Set(items.map((i) => i.numeroOt));
      // superviseur régional : seulement les fiches des zones de sa ville (ou sans équipe connue)
      const horsVille = parsed.filter((p) => p.equipe && !equipeOk(p.equipe)).length;
      const fresh = parsed.filter((p) => p.numeroOt && (!p.equipe || equipeOk(p.equipe)) && !seen.has(p.numeroOt) && (seen.add(p.numeroOt), true));
      if (horsVille) showToast(`${horsVille} fiche${horsVille > 1 ? 's' : ''} hors de ${ville} ignorée${horsVille > 1 ? 's' : ''}`, 'info');
      const [deja, ouvertes, precedents, ouvertesFgp] = await Promise.all([
        existingNumeros(fresh.map((p) => p.numeroOt)),
        situationsOuvertes(fresh.map((p) => p.fgp)),
        // motifs passés de la ligne : sans bloquer la lecture si la requête échoue
        fetchMotifsPrecedents(fresh.map((p) => p.fgp)).catch(() => new Map<string, MotifPrecedent[]>()),
        fichesOuvertesParFgp(fresh.map((p) => p.fgp)),
      ]);
      fresh.forEach((p) => {
        const prec = precedents.get(p.fgp.trim());
        if (prec?.length) p.precedents = prec;
        const d = deja.get(p.numeroOt);
        // déjà « non faite » (RV demain, local fermé…) : on peut la renvoyer, son motif reste dans l'historique
        if (d && d.status === 'non_ok') Object.assign(p, { renvoi: { id: d.id, equipe: d.equipe, motif: d.motif, commentaire: d.commentaire, traiteLe: d.traiteLe }, equipe: p.equipe || d.equipe, include: true });
        else if (d) Object.assign(p, { deja: { equipe: d.equipe, date: d.date, dis: d.dis }, include: false });
        const ex = ouvertes.get(`${p.fgp}|${p.nature}`);
        if (ex && !d) Object.assign(p, { existante: { equipe: ex.equipe ?? '', type: ex.type }, equipe: p.equipe || ex.equipe || '' });
        if (p.deja) return;
        // un OT n'est pas répété : le FGP a déjà une fiche ouverte (autre que la situation Excel
        // que l'OT complète) → ignoré, sauf un OT CST qui remplace le dérangement ouvert
        const autres = (ouvertesFgp.get(p.fgp.trim()) ?? []).filter((f) => f.id !== ex?.id && f.id !== d?.id);
        if (!autres.length) return;
        if (cstRemplaceDerangement(p, autres)) p.remplace = autres.map((f) => ({ id: f.id, numeroOt: f.numeroOt, equipe: f.equipe }));
        else Object.assign(p, { repete: { numeroOt: autres[0].numeroOt, equipe: autres[0].equipe, date: autres[0].date, type: autres[0].type }, include: false });
      });
      setItems((cur) => [...cur, ...fresh]);
      const nbDeja = fresh.filter((p) => p.deja).length;
      const nbRepete = fresh.filter((p) => p.repete).length;
      const nbCst = fresh.filter((p) => p.remplace).length;
      if (!parsed.length) showToast('Aucune fiche OT reconnue dans ce PDF', 'error');
      else
        showToast(
          `${fresh.length} fiche${fresh.length > 1 ? 's' : ''} lue${fresh.length > 1 ? 's' : ''}${nbDeja ? ` · ${nbDeja} déjà distribuée${nbDeja > 1 ? 's' : ''}` : ''}${nbRepete ? ` · ${nbRepete} FGP déjà au programme (ignoré${nbRepete > 1 ? 's' : ''})` : ''}${nbCst ? ` · ${nbCst} CST remplace${nbCst > 1 ? 'nt' : ''} un dérangement` : ''}`,
          'success',
        );
    } catch (e) {
      showToast('Lecture du PDF impossible — ' + errMsg(e), 'error');
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // fiche déjà distribuée dont la ligne a un autre DIS (ex. CST appliquée au renvoi) : on prend celui de l'OT
  const prendreDisOt = async (i: Item) => {
    try {
      const dis = normDis(i.dis);
      await modifierZoneDis(i.fgp, { dis, zone: zoneDuDis(dis) ?? undefined });
      setItems((cur) => cur.map((x) => (x.fgp === i.fgp && x.deja ? { ...x, deja: { ...x.deja, dis } } : x)));
      showToast(`${i.fgp} : DIS ${dis} enregistré (l’ancien reste dans l’historique)`, 'success');
    } catch (e) {
      showToast(errMsg(e), 'error');
    }
  };

  // un OT n'est pas répété : dans les OT lus, même FGP deux fois → seul le premier part (un CST écarte le dérangement)
  const repeteDansLot = useMemo(() => repetitionsDuLot(items.filter((i) => i.include && !i.deja && !i.repete)), [items]);
  /** OT qui ne part pas : déjà distribué, FGP déjà au programme, ou répété dans les OT lus */
  const bloquee = (i: Item) => !!i.deja || !!i.repete || repeteDansLot.has(i.key);
  const update = (key: string, patch: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  // commentaire commun : toutes les fiches lues ('' = tous les PDF) ou celles d'un PDF, sauf les déjà distribuées
  const dansPdf = (i: Item, fichier: string) => !bloquee(i) && (!fichier || i.sourceFichier === fichier);
  const fichiersLus = useMemo(() => [...new Set(items.map((i) => i.sourceFichier))], [items]);
  const noteGroupee = (fichier: string, note: string) => {
    const n = items.filter((i) => dansPdf(i, fichier)).length;
    setItems((cur) => cur.map((i) => (dansPdf(i, fichier) ? { ...i, note: note || undefined } : i)));
    showToast(note ? `Commentaire ajouté à ${n} fiche${n > 1 ? 's' : ''}` : `Commentaires retirés (${n} fiche${n > 1 ? 's' : ''})`, 'success');
  };
  const choisirZone = (zone: string, equipe: string) => {
    if (equipe === '__plusieurs') return;
    setItems((cur) => cur.map((i) => ((i.zone || '') === zone && !i.deja && !i.repete ? { ...i, equipe } : i)));
  };
  const retenirZone = async (zone: string, equipe: string) => {
    try {
      await attribuerZone(zone, equipe);
      await loadAll();
      showToast(`Zone ${zone} → ${equipe} : retenue pour les prochains programmes`, 'success');
    } catch (e) {
      showToast(errMsg(e), 'error');
    }
  };
  const toSend = items.filter((i) => i.include && !bloquee(i));
  const missingTeam = toSend.filter((i) => !i.equipe);
  const groups = useMemo(() => {
    const m = new Map<string, Item[]>();
    items.forEach((i) => m.set(i.equipe, [...(m.get(i.equipe) ?? []), i]));
    return [...m.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  }, [items]);

  const send = async () => {
    if (missingTeam.length) return showToast(`Choisissez une équipe pour ${missingTeam.length} fiche${missingTeam.length > 1 ? 's' : ''}`, 'error');
    setSending(true);
    try {
      const nouvelles = toSend.filter((i) => !i.renvoi);
      const aRenvoyer = toSend.filter((i) => i.renvoi);
      const { crees, completees, lignesRefusees } = nouvelles.length
        ? await distribuer(nouvelles, dateProgramme, user)
        : { crees: 0, completees: 0, lignesRefusees: [] };
      // CST distribuées : les dérangements ouverts du même FGP sont retirés du programme
      const remplaces = toSend.flatMap((i) => i.remplace?.map((r) => r.id) ?? []);
      if (remplaces.length) await deleteOts(remplaces);
      // fiches déjà « non faites » : renvoyées équipe par équipe, motif passé gardé
      let renvoyees = 0;
      // la ligne prend le DIS, la zone et les contacts du nouvel OT (ex. nouveau DIS après une CST)
      const refusRenvoi = await majLignesDepuisOt(aRenvoyer);
      // la date « OT reçu le » du nouvel OT remplace l'ancienne (sinon le jour du renvoi)
      const datesOt = Object.fromEntries(aRenvoyer.map((i) => [i.renvoi!.id, i.dateRecu]));
      for (const eq of new Set(aRenvoyer.map((i) => i.equipe)))
        renvoyees += await redistribuer(
          aRenvoyer.filter((i) => i.equipe === eq).map((i) => i.renvoi!.id),
          eq,
          dateProgramme,
          user,
          datesOt,
          // DIS lu sur le nouvel OT (déjà mis sur la ligne) : il remplace celui de la CST du motif
          { disOt: aRenvoyer.filter((i) => i.dis?.trim()).map((i) => i.renvoi!.id) },
        );
      const n = crees + completees + renvoyees;
      showToast(
        `${n} fiche${n > 1 ? 's' : ''} distribuée${n > 1 ? 's' : ''}${completees ? ` (dont ${completees} situation${completees > 1 ? 's' : ''} existante${completees > 1 ? 's' : ''} complétée${completees > 1 ? 's' : ''})` : ''}${renvoyees ? ` · ${renvoyees} déjà non faite${renvoyees > 1 ? 's' : ''} renvoyée${renvoyees > 1 ? 's' : ''} (motifs gardés)` : ''} : les chefs d’équipe sont prévenus`,
        'success',
      );
      // lignes que la base a refusé de mettre à jour : OT distribués quand même, on dit lesquelles et pourquoi
      const refus = [...lignesRefusees, ...refusRenvoi.filter((r) => !lignesRefusees.some((x) => x.fgp === r.fgp))];
      if (refus.length)
        showToast(
          `OT distribué${refus.length > 1 ? 's' : ''}, mais ${refus.length > 1 ? `${refus.length} lignes gardent` : 'la ligne garde'} ses anciennes infos (client, DIS…) : ${refus
            .slice(0, 3)
            .map((r) => `${r.fgp} — ${r.raison}`)
            .join(' | ')}${refus.length > 3 ? ' …' : ''}`,
          'warning',
        );
      // cochés « Urgent » à l'import : passés en cas urgent après la distribution (alerte au chef)
      const urgents = toSend.filter((i) => i.urgent);
      if (urgents.length)
        try {
          const nU = await marquerUrgentsParOt(
            urgents.filter((i) => !i.renvoi).map((i) => i.numeroOt),
            urgents.filter((i) => i.renvoi).map((i) => i.renvoi!.id),
          );
          showToast(`${nU} fiche${nU > 1 ? 's' : ''} en cas urgent : les chefs d’équipe sont alertés`, 'warning');
        } catch (e) {
          showToast(errMsg(e), 'error');
        }
      // commentaires pour les chefs : la distribution est déjà faite, une erreur ici ne l'annule pas
      try {
        await enregistrerNotesParOt(Object.fromEntries(nouvelles.filter((i) => i.note).map((i) => [i.numeroOt, i.note!])));
        for (const i of aRenvoyer) if (i.note) await enregistrerNoteChef(i.renvoi!.id, i.note);
      } catch (e) {
        showToast(errMsg(e), 'error');
      }
      setItems([]);
      setHistDate(dateProgramme);
    } catch (e) {
      showToast(errMsg(e), 'error');
    } finally {
      setSending(false);
    }
  };

  // ─── Programme déjà distribué ──────────────────────────────────────────
  // après le contrôle de 22 h : suivi du programme de demain, avec les fiches non traitées reportées
  const [histDate, setHistDate] = useState(() => (new Date().getUTCHours() >= 22 ? jourOuvreSuivant(todayISO()) : todayISO()));
  const [hist, setHist] = useState<ProgrammeOT[]>([]);
  const [histError, setHistError] = useState('');
  // confirmation avant de supprimer ou de réaffecter une fiche à faire
  const [confirmation, setConfirmation] = useState<{ titre: string; texte: string; bouton: string; danger?: boolean; action: () => Promise<void> } | null>(null);
  const [confirmEnCours, setConfirmEnCours] = useState(false);
  const confirmer = async () => {
    if (!confirmation) return;
    setConfirmEnCours(true);
    try {
      await confirmation.action();
    } finally {
      setConfirmEnCours(false);
      setConfirmation(null);
    }
  };
  // toutes les fiches en cours (ouvertes), épinglées en haut du suivi quel que soit le jour choisi
  const [ouvertes, setOuvertes] = useState<ProgrammeOT[]>([]);
  const [penaliser, setPenaliser] = useState(true);
  const [retardId, setRetardId] = useState<string | null>(null);
  const [retardDate, setRetardDate] = useState(() => addDays(todayISO(), 1));
  const [controle, setControle] = useState<{ jour: string; nbFiches: number } | null>(null);
  const [urgentModalOpen, setUrgentModalOpen] = useState(false);
  // motifs passés des fiches renvoyées, et renvoi en cours (une fiche ou toutes les non faites d'une équipe)
  const [historique, setHistorique] = useState<Map<string, ClotureArchivee[]>>(new Map());
  // commentaires pour les chefs (fiche → commentaire)
  const [notes, setNotes] = useState<Map<string, string>>(new Map());
  const ajouterNotes = (ids: string[]) => fetchNotesChef(ids).then((m) => setNotes((cur) => new Map([...cur, ...m])));
  // fiche seule : le superviseur peut aussi corriger sa zone et son DIS
  const [renvoi, setRenvoi] = useState<{
    cle: string;
    ids: string[];
    equipe: string;
    date: string;
    fiche?: ProgrammeOT;
    nouvelleZone?: string;
    nouveauDis?: string;
  } | null>(null);
  const peutRenvoyer = user.role === 'admin' || user.role === 'superviseur' || user.role === 'directeur';
  const peutContact = peutAjouterContact(user.role);
  const peutZoneDis = peutModifierZoneDis(user.role);
  // non faites encore à renvoyer (N derniers jours, Paramètres) : en bas du suivi, sans changer de jour
  const [nonFaites, setNonFaites] = useState<ProgrammeOT[]>([]);
  // filtre du suivi et équipes repliées (mémorisées sur cet appareil)
  const [filtreSuivi, setFiltreSuivi] = useState<'tout' | 'a_faire' | 'fait' | 'non_fait'>('tout');
  // filtre par motif (motif de clôture ; fiche en cours : son défaut)
  const [filtreMotif, setFiltreMotif] = useState('');
  const [fermees, setFermees] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('gss.distribution.fermees') ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const changerFermees = (n: Set<string>) => {
    setFermees(n);
    try {
      localStorage.setItem('gss.distribution.fermees', JSON.stringify([...n]));
    } catch {
      /* stockage indisponible */
    }
  };
  const basculerEquipe = (cle: string) => {
    const n = new Set(fermees);
    if (n.has(cle)) n.delete(cle);
    else n.add(cle);
    changerFermees(n);
  };
  // recherche FGP / compte client / nom dans tout le programme
  const [rq, setRq] = useState('');
  const [resultatsBruts, setResultats] = useState<ProgrammeOT[] | null>(null);
  const resultats = rq.trim().length >= 2 ? resultatsBruts : null;
  const [resOuvert, setResOuvert] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const refreshRef = useRef<() => void>(() => undefined);
  /** Recharge tout de suite (en plus du temps réel) après une action */
  const rafraichir = () => refreshRef.current();
  /** Mise à jour immédiate à l'écran (avant la réponse de la base) ; null retire la fiche */
  const modifierLocal = (ids: string[], f: (o: ProgrammeOT) => ProgrammeOT | null) => {
    const maj = (l: ProgrammeOT[]) => l.flatMap((o) => (ids.includes(o.id) ? (f(o) ?? []) : [o]));
    setHist(maj);
    setOuvertes(maj);
    setNonFaites(maj);
  };

  // Contrôle de 22 h : rattrape un contrôle manqué (tâche automatique arrêtée), puis l'affiche
  useEffect(() => {
    let alive = true;
    rattraperControles()
      .then(() => fetchDernierControle())
      .then((c) => alive && setControle(c));
    return () => {
      alive = false;
    };
  }, []);

  // Temps réel : tout changement (cas urgent, suppression, réaffectation, clôture d'un chef…)
  // recharge le suivi ; on recharge aussi en revenant sur l'onglet et après chaque action ici
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      Promise.all([
        fetchProgramme({ from: histDate, to: histDate }),
        fetchFichesOuvertes(),
        fetchNonFaitesARenvoyer(addDays(todayISO(), -REGLAGES_PROGRAMME.joursNonFaites)),
      ]).then(
        ([rows, ouv, nf]) => {
          if (!alive) return;
          setHist(rows.filter(ficheOk));
          setOuvertes(ouv.filter(ficheOk));
          setNonFaites(nf.filter(ficheOk));
          setHistError('');
          setVersion((v) => v + 1);
          fetchHistoriqueClotures([...rows, ...ouv, ...nf].filter(ficheOk).map((o) => o.id)).then((h) => alive && setHistorique(h));
          fetchNotesChef([...rows, ...ouv, ...nf].map((o) => o.id)).then((m) => alive && setNotes(m));
        },
        (e) => alive && setHistError(errMsg(e)),
      );
    refreshRef.current = refresh;
    refresh();
    const unsub = subscribeProgramme('distribution', refresh);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      unsub();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [histDate, ficheOk]);

  // recherche (300 ms après la frappe), relancée à chaque rechargement pour garder statut / motif à jour
  useEffect(() => {
    const t = rq.trim();
    if (t.length < 2) return;
    let alive = true;
    const id = setTimeout(
      () =>
        rechercherProgramme(t).then(
          (r) => {
            if (!alive) return;
            setResultats(r.filter(ficheOk));
            ajouterNotes(r.map((o) => o.id));
          },
          (e) => alive && showToast(errMsg(e), 'error'),
        ),
      300,
    );
    return () => {
      alive = false;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rq, version]);

  const motifDe = (o: ProgrammeOT) => (motifSansCst(o.motif || '') || (o.statut === 'a_faire' ? o.defaut : '') || '').replace(/\s+/g, ' ').trim();
  const motifsSuivi = useMemo(() => {
    const m = new Map<string, number>();
    [...ouvertes, ...hist, ...nonFaites].forEach((o) => {
      const k = motifDe(o);
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [ouvertes, hist, nonFaites]);
  const parMotif = (l: ProgrammeOT[]) => (filtreMotif ? l.filter((o) => motifDe(o) === filtreMotif) : l);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const histF = useMemo(() => parMotif(hist), [hist, filtreMotif]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const nonFaitesF = useMemo(() => parMotif(nonFaites), [nonFaites, filtreMotif]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ouvertesF = useMemo(() => parMotif(ouvertes), [ouvertes, filtreMotif]);
  const histGroups = useMemo(() => {
    const m = new Map<string, ProgrammeOT[]>();
    histF.forEach((o) => m.set(o.equipe, [...(m.get(o.equipe) ?? []), o]));
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [histF]);
  const nonFaitesGroups = useMemo(() => {
    const m = new Map<string, ProgrammeOT[]>();
    nonFaitesF.forEach((o) => m.set(o.equipe, [...(m.get(o.equipe) ?? []), o]));
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [nonFaitesF]);
  // fiches en cours, épinglées : par équipe, les urgentes et en retard d'abord, puis par échéance
  const ouvertesIds = useMemo(() => new Set(ouvertes.map((o) => o.id)), [ouvertes]);
  const nonFaitesIds = useMemo(() => new Set(nonFaites.map((o) => o.id)), [nonFaites]);
  const nbRetard = useMemo(() => ouvertes.filter((o) => delaiOT(o).etat === 'retard').length, [ouvertes]);
  const ouvertesGroups = useMemo(() => {
    const rang = (o: ProgrammeOT) => {
      const d = delaiOT(o);
      return o.isUrgent ? 0 : d.etat === 'retard' ? 1 : d.prioritaire ? 2 : 3;
    };
    const m = new Map<string, ProgrammeOT[]>();
    ouvertesF.forEach((o) => m.set(o.equipe, [...(m.get(o.equipe) ?? []), o]));
    return [...m.entries()]
      .map(([e, l]) => [e, [...l].sort((a, b) => rang(a) - rang(b) || delaiOT(a).echeance.localeCompare(delaiOT(b).echeance))] as const)
      .sort(([a], [b]) => a.localeCompare(b));
  }, [ouvertesF]);
  // ─── Fiches en cours à réaffecter : cocher / décocher une fiche, ou toute une zone d'un coup ───
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [cibleSel, setCibleSel] = useState('');
  const zoneDe = (o: ProgrammeOT) => o.zone?.trim() || 'Sans zone';
  const choisies = useMemo(() => ouvertesF.filter((o) => sel.has(o.id)), [ouvertesF, sel]);
  const zonesOuvertes = useMemo(() => {
    const m = new Map<string, ProgrammeOT[]>();
    ouvertesF.forEach((o) => m.set(zoneDe(o), [...(m.get(zoneDe(o)) ?? []), o]));
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [ouvertesF]);
  /** Coche toutes les fiches de la liste, ou les décoche si elles le sont déjà toutes */
  const basculerFiches = (liste: ProgrammeOT[]) =>
    setSel((cur) => {
      const n = new Set(cur);
      const toutes = liste.every((o) => n.has(o.id));
      liste.forEach((o) => (toutes ? n.delete(o.id) : n.add(o.id)));
      return n;
    });
  // le jour choisi : seulement ce qui n'est ni épinglé en haut (en cours) ni en bas (non faites à renvoyer)
  const faitesDuJour = useMemo(() => histF.filter((o) => !ouvertesIds.has(o.id) && !nonFaitesIds.has(o.id)), [histF, ouvertesIds, nonFaitesIds]);

  const pen = (n: number, motif: 'retardee' | 'reaffectee' = 'retardee') =>
    n ? ` · ${n} pénalité${n > 1 ? 's' : ''} (${fmtPts(n * POINTS.penalites[motif])} pt)` : '';
  const doReassign = async (o: ProgrammeOT, equipe: string) => {
    try {
      modifierLocal([o.id], (x) => ({ ...x, equipe }));
      const n = await reassign([o.id], equipe, { par: user });
      showToast(`${ligneLabel(o)} envoyé à ${equipe}${pen(n, 'reaffectee')}`, 'success');
      rafraichir();
    } catch (err) {
      rafraichir();
      showToast(errMsg(err), 'error');
    }
  };
  // toutes les fiches en retard d'une équipe d'un coup
  const toutReaffecter = async (list: ProgrammeOT[], equipe: string) => {
    try {
      modifierLocal(
        list.map((o) => o.id),
        (x) => ({ ...x, equipe }),
      );
      const n = await reassign(list.map((o) => o.id), equipe, { par: user });
      rafraichir();
      showToast(`${list.length} fiche${list.length > 1 ? 's' : ''} envoyée${list.length > 1 ? 's' : ''} à ${equipe}${pen(n, 'reaffectee')}`, 'success');
    } catch (err) {
      showToast(errMsg(err), 'error');
    }
  };
  const toutRetarder = async (list: ProgrammeOT[]) => {
    try {
      const n = await retarder(list.map((o) => o.id), retardDate, { par: user, penaliser });
      setRetardId(null);
      rafraichir();
      showToast(`${list.length} fiche${list.length > 1 ? 's' : ''} reportée${list.length > 1 ? 's' : ''} au ${frDate(retardDate)}${pen(n)}`, 'success');
    } catch (err) {
      showToast(errMsg(err), 'error');
    }
  };
  const peutSignaler = peutSignalerFauxOk(user.role);
  const doFauxOk = async (o: ProgrammeOT, motif: MotifFauxOk, note: string) => {
    try {
      await signalerFauxOk(o.id, user, motif, note);
      rafraichir();
      showToast(`${ligneLabel(o)} : faux OK (${libelleFauxOk(motif, note)}) — ${fmtPts(POINTS.penalites.faux_ok)} pt pour ${o.equipe}, fiche rouverte`, 'warning');
    } catch (err) {
      showToast(errMsg(err), 'error');
    }
  };
  const doRetarder = async (o: ProgrammeOT) => {
    try {
      const n = await retarder([o.id], retardDate, { par: user, penaliser });
      setRetardId(null);
      rafraichir();
      showToast(`${ligneLabel(o)} reporté au ${frDate(retardDate)}${pen(n)}`, 'success');
    } catch (err) {
      showToast(errMsg(err), 'error');
    }
  };

  /** Contact ajouté après la distribution : sur la ligne, donc sur toutes ses fiches */
  const doAjouterContact = async (o: ProgrammeOT, tel: string) => {
    try {
      const telephones = await ajouterContact(o.fgp, tel);
      const maj = (l: ProgrammeOT[]) => l.map((x) => (x.fgp === o.fgp ? { ...x, telephones } : x));
      setHist(maj);
      setOuvertes(maj);
      setNonFaites(maj);
      showToast(`${ligneLabel(o)} : contact ${tel} ajouté — le chef le voit sur sa fiche`, 'success');
    } catch (err) {
      showToast(errMsg(err), 'error');
      throw err;
    }
  };

  /** Commentaire pour le chef sur une fiche déjà distribuée */
  const doNoteChef = async (o: ProgrammeOT, note: string) => {
    try {
      await enregistrerNoteChef(o.id, note);
      setNotes((cur) => {
        const m = new Map(cur);
        if (note) m.set(o.id, note);
        else m.delete(o.id);
        return m;
      });
      showToast(note ? `${ligneLabel(o)} : commentaire envoyé à ${o.equipe || 'l’équipe'}` : `${ligneLabel(o)} : commentaire retiré`, 'success');
    } catch (err) {
      showToast(errMsg(err), 'error');
      throw err;
    }
  };

  /** Renvoyer des fiches « non faites » (motif passé gardé) */
  const ouvrirRenvoi = (cle: string, ids: string[], equipe: string, fiche?: ProgrammeOT) => {
    if (renvoi?.cle === cle) return setRenvoi(null);
    // motif avec CST (« … + CST CA1Z042611/1-4 ») : le nouveau DIS, sa zone et l'équipe de la zone sont proposés
    const disCst = fiche ? disDuMotifCst(fiche.motif) : null;
    const zoneCst = zoneDuDis(disCst);
    const eqCst = zoneCst ? zoneEquipe[zoneCst] : undefined;
    setRenvoi({
      cle,
      ids,
      equipe: eqCst && equipeNames.includes(eqCst) ? eqCst : equipe,
      date: estSoir() ? jourOuvreSuivant(todayISO()) : todayISO(),
      fiche,
      nouvelleZone: zoneCst ?? fiche?.zone ?? '',
      nouveauDis: disCst ?? fiche?.dis ?? '',
    });
  };
  /** Zone / DIS changés par le superviseur sur une fiche : enregistrés sur la ligne avant l'envoi */
  const appliquerZoneDis = async (fiche: ProgrammeOT | undefined, zone?: string, dis?: string) => {
    if (!fiche?.fgp || !peutZoneDis) return '';
    const z = (zone ?? '').replace(/\s+/g, '').toUpperCase();
    const d = (dis ?? '').replace(/\s+/g, '').toUpperCase();
    const nz = z && z !== fiche.zone.toUpperCase() ? z : '';
    const nd = d && d !== fiche.dis.toUpperCase() ? d : '';
    if (!nz && !nd) return '';
    await modifierZoneDis(fiche.fgp, { zone: nz, dis: nd });
    return ` · ${[nz && `zone ${nz}`, nd && `DIS ${nd}`].filter(Boolean).join(', ')}`;
  };
  /** Nouveau DIS saisi : la zone suit (6 premiers caractères) et l'équipe de cette zone est proposée */
  const changerDisRenvoi = (dis: string) => {
    if (!renvoi) return;
    const z = zoneDuDis(dis);
    const eq = z ? zoneEquipe[z] : undefined;
    setRenvoi({ ...renvoi, nouveauDis: dis, ...(z ? { nouvelleZone: z } : {}), ...(eq && equipeNames.includes(eq) ? { equipe: eq } : {}) });
  };
  const changerZoneRenvoi = (zone: string) => {
    if (!renvoi) return;
    const eq = zoneEquipe[zone.trim().toUpperCase()];
    setRenvoi({ ...renvoi, nouvelleZone: zone, ...(eq && equipeNames.includes(eq) ? { equipe: eq } : {}) });
  };
  const doRenvoyer = async () => {
    if (!renvoi) return;
    try {
      const zd = await appliquerZoneDis(renvoi.fiche, renvoi.nouvelleZone, renvoi.nouveauDis);
      // fiche seule modifiable : zone / DIS (CST compris) déjà appliqués ci-dessus
      const n = await redistribuer(renvoi.ids, renvoi.equipe, renvoi.date, user, {}, { cst: !(renvoi.fiche && peutZoneDis) });
      showToast(
        `${n} fiche${n > 1 ? 's' : ''} renvoyée${n > 1 ? 's' : ''} à ${renvoi.equipe} pour le ${jourCourt(renvoi.date)}${zd} — motif${n > 1 ? 's' : ''} précédent${n > 1 ? 's' : ''} gardé${n > 1 ? 's' : ''}`,
        'success',
      );
      setRenvoi(null);
      rafraichir();
    } catch (err) {
      showToast(errMsg(err), 'error');
    }
  };
  const panneauRenvoi = (cle: string) =>
    renvoi?.cle === cle && (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 p-2">
        <span className="text-xs font-semibold text-blue-900">Renvoyer {renvoi.ids.length > 1 ? `les ${renvoi.ids.length} fiches` : ''} à</span>
        <Select aria-label="Équipe du renvoi" className="!py-1 !text-xs" value={renvoi.equipe} onChange={(e) => setRenvoi({ ...renvoi, equipe: e.target.value })}>
          {!equipeNames.includes(renvoi.equipe) && <option value={renvoi.equipe}>{renvoi.equipe || '— Équipe —'}</option>}
          {equipeNames.map((nm) => (
            <option key={nm} value={nm}>
              {nm}
            </option>
          ))}
        </Select>
        <span className="text-xs text-blue-900">pour</span>
        {[todayISO(), jourOuvreSuivant(todayISO())].map((d, k) => (
          <button
            key={d}
            type="button"
            onClick={() => setRenvoi({ ...renvoi, date: d })}
            className={`px-2 py-1 rounded-md text-xs font-semibold border ${renvoi.date === d ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600'}`}
          >
            {k === 0 ? 'Aujourd’hui' : `Demain · ${jourCourt(d)}`}
          </button>
        ))}
        <input
          type="date"
          aria-label="Date du renvoi"
          min={todayISO()}
          value={renvoi.date}
          onChange={(e) => e.target.value && setRenvoi({ ...renvoi, date: e.target.value })}
          className="border border-slate-200 rounded-md px-2 py-1 text-xs bg-white"
        />
        {renvoi.fiche && peutZoneDis && (
          <span className="basis-full flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-blue-900">Nouvelle zone</span>
            <input
              aria-label="Nouvelle zone"
              value={renvoi.nouvelleZone ?? ''}
              onChange={(e) => changerZoneRenvoi(e.target.value)}
              placeholder="CA1Z04"
              className="w-24 border border-slate-200 rounded-md px-2 py-1 text-xs bg-white font-mono uppercase"
            />
            <span className="text-xs font-semibold text-blue-900">nouveau DIS</span>
            <input
              aria-label="Nouveau DIS"
              value={renvoi.nouveauDis ?? ''}
              onChange={(e) => changerDisRenvoi(e.target.value)}
              placeholder="CA1Z042611/1-4"
              className="w-40 border border-slate-200 rounded-md px-2 py-1 text-xs bg-white font-mono uppercase"
            />
          </span>
        )}
        <Button size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={doRenvoyer} disabled={!renvoi.equipe}>
          Renvoyer
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setRenvoi(null)}>
          Annuler
        </Button>
        <p className="basis-full text-[11px] text-blue-800">
          La fiche redevient « à faire » avec une nouvelle échéance ; le motif « non fait » reste dans son historique.
          {renvoi.fiche && peutZoneDis && ' Zone et DIS changés : enregistrés sur la ligne (toutes ses fiches).'}
        </p>
      </div>
    );

  /** Une fiche du suivi avec ses actions (réaffecter, retarder, retirer) */
  const ficheSuivi = (o: ProgrammeOT, showDate = false) => {
    const d = delaiOT(o);
    return (
    <div key={o.id} className={`flex items-start gap-3 px-4 py-2.5 border-b border-slate-100 last:border-0 ${sel.has(o.id) ? 'bg-blue-50/70' : o.isUrgent ? 'bg-orange-50/25' : ''}`}>
      {o.statut === 'a_faire' && ouvertesIds.has(o.id) && (
        <input
          type="checkbox"
          className="mt-1.5 shrink-0"
          aria-label={`Choisir ${ligneLabel(o)}`}
          checked={sel.has(o.id)}
          onChange={() => basculerFiches([o])}
        />
      )}
      <div className="min-w-0 flex-1 flex flex-col gap-1">
        <div className="flex">
          <RowCells o={o} prioritaire={o.statut === 'a_faire' && d.prioritaire} isUrgent={o.isUrgent} />
        </div>
        {o.statut === 'a_faire' && o.isUrgent && o.motif && (
          <p className="text-[11px] font-semibold text-orange-800 flex items-center gap-1">
            <Flame className="w-3 h-3 text-orange-600 flex-shrink-0" />
            Urgence : {o.motif}
          </p>
        )}
        {(o.statut === 'a_faire' || o.nbPenalites > 0 || showDate) && (
          <p className="text-[11px] text-slate-500">
            {showDate && <>Prévue le {jourCourt(o.dateProgramme)} · </>}
            {o.statut === 'a_faire' && <>échéance {jourCourt(d.echeance)} 22 h</>}
            {o.statut === 'a_faire' && o.nbPenalites > 0 && ' · '}
            {o.nbPenalites > 0 && (
              <b className="text-red-700">
                non traitée · {o.nbPenalites} pénalité{o.nbPenalites > 1 ? 's' : ''} pour {o.equipe}
              </b>
            )}
          </p>
        )}
        {o.fgp && peutContact && (
          <div className="self-start">
            <AjoutContact compact onAjouter={(tel) => doAjouterContact(o, tel)} />
          </div>
        )}
        {o.statut !== 'a_faire' && <ClotureResume ot={o} />}
        {/* commentaire pour le chef : modifiable tant que la fiche est à faire ou à renvoyer */}
        {o.statut !== 'fait' && !o.id.startsWith('h:') ? (
          <NoteChefEditeur note={notes.get(o.id) ?? ''} onSave={(note) => doNoteChef(o, note)} />
        ) : notes.get(o.id) ? (
          <p className="text-[11px] text-indigo-900">
            <b>Pour le chef :</b> {notes.get(o.id)}
          </p>
        ) : null}
        <HistoriqueMotifs liste={historique.get(o.id)} />
        {o.statut === 'non_fait' && peutRenvoyer && renvoi?.cle !== o.id && (
          <button
            type="button"
            onClick={() => ouvrirRenvoi(o.id, [o.id], o.equipe, o)}
            className="self-start inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 rounded-md px-1.5 py-1"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Renvoyer pour refaire
          </button>
        )}
        {panneauRenvoi(o.id)}
        {o.statut === 'fait' && peutSignaler && <FauxOkButton onConfirm={(motif, note) => doFauxOk(o, motif, note)} />}
        {retardId === o.id && (
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="date"
              aria-label="Nouvelle date"
              min={todayISO()}
              value={retardDate}
              onChange={(e) => setRetardDate(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-1 text-xs bg-white"
            />
            <Button size="sm" onClick={() => doRetarder(o)} disabled={!retardDate}>
              Reporter
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRetardId(null)}>
              Annuler
            </Button>
          </div>
        )}
      </div>
      <div className="flex flex-col items-end gap-1">
        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${o.statut === 'a_faire' && o.nbPenalites > 0 ? 'bg-red-50 text-red-700 border-red-200' : STATUT_OT[o.statut].cls}`}>
          {o.statut === 'a_faire' && o.nbPenalites > 0 ? 'En cours' : STATUT_OT[o.statut].label}
        </span>
        {o.statut === 'a_faire' && (
          <div className="flex items-center gap-1">
            <button
              aria-label={o.isUrgent ? 'Retirer le statut urgent' : 'Passer en cas urgent'}
              title={o.isUrgent ? 'Cas urgent activé : cliquer pour désactiver' : 'Marquer comme cas urgent'}
              onClick={async () => {
                try {
                  modifierLocal([o.id], (x) => ({ ...x, isUrgent: !o.isUrgent }));
                  await marquerUrgent(o.id, !o.isUrgent);
                  rafraichir();
                  showToast(
                    `${ligneLabel(o)} : ${!o.isUrgent ? 'marqué en cas urgent 🔥' : 'statut urgent retiré'}`,
                    !o.isUrgent ? 'warning' : 'info',
                  );
                } catch (err) {
                  rafraichir();
                  showToast(errMsg(err), 'error');
                }
              }}
              className={`p-1.5 rounded-md transition-all ${
                o.isUrgent
                  ? 'bg-orange-600 text-white shadow-sm ring-2 ring-orange-300'
                  : 'text-slate-400 hover:text-orange-600 hover:bg-orange-50'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
            </button>
            <Select aria-label="Réaffecter" className="!py-1 !text-xs" value={o.equipe} onChange={(e) => {
                const equipe = e.target.value;
                if (equipe === o.equipe) return;
                setConfirmation({
                  titre: 'Réaffecter la fiche ?',
                  texte: `${ligneLabel(o)}${o.numeroOt ? ` (OT ${o.numeroOt})` : ''} : de ${o.equipe || '—'} vers ${equipe}.`,
                  bouton: `Réaffecter à ${equipe}`,
                  action: () => doReassign(o, equipe),
                });
              }}>
              {!equipeNames.includes(o.equipe) && <option value={o.equipe}>{o.equipe || '—'}</option>}
              {equipeNames.map((nm) => (
                <option key={nm} value={nm}>
                  {nm}
                </option>
              ))}
            </Select>
            <button
              aria-label="Retarder"
              title="Reporter à un autre jour"
              onClick={() => {
                setRetardDate(addDays(todayISO(), 1));
                setRetardId(retardId === o.id ? null : o.id);
              }}
              className={`p-1.5 rounded-md ${retardId === o.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-blue-700 hover:bg-blue-50'}`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
            </button>
            <button
              aria-label="Retirer du programme"
              title="Retirer du programme"
              onClick={() =>
                setConfirmation({
                  titre: 'Retirer la fiche du programme ?',
                  texte: `${ligneLabel(o)}${o.numeroOt ? ` (OT ${o.numeroOt})` : ''} de ${o.equipe || '—'} sera retirée du programme. Son historique (motif, commentaire « non fait ») est gardé.`,
                  bouton: 'Supprimer',
                  danger: true,
                  action: async () => {
                    try {
                      modifierLocal([o.id], () => null);
                      await deleteOts([o.id]);
                      rafraichir();
                      showToast('Fiche retirée du programme', 'info');
                    } catch (err) {
                      rafraichir();
                      showToast(errMsg(err), 'error');
                    }
                  },
                })
              }
              className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
    );
  };

  return (
    <div className="space-y-6 animate-fade-in pb-24 md:pb-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Raccordement · fiches OT Mauritel</p>
          <h1 className="text-2xl font-black text-slate-900">Distribuer le programme</h1>
          <p className="text-sm text-slate-500 mt-1">
            Importez les PDF « OT Dérangement » et « OT Réseau ». Chaque fiche part à l’équipe de sa zone avec le client, ses numéros, le DIS et l’ONT.
          </p>
        </div>
        <Button
          variant="danger"
          size="md"
          icon={<Flame className="w-4 h-4 text-yellow-300 animate-pulse" />}
          onClick={() => setUrgentModalOpen(true)}
          className="shadow-md shadow-orange-600/20 bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white font-bold"
        >
          Affecter cas urgent
        </Button>
      </div>

      {/* Zone d'import */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="prog-date" className="block text-xs font-semibold text-slate-500 mb-1.5">
              Programme du
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { d: todayISO(), label: 'Aujourd’hui' },
                { d: demain, label: `Demain · ${jourCourt(demain)}` },
              ].map((x) => (
                <button
                  key={x.d}
                  type="button"
                  onClick={() => setDateProgramme(x.d)}
                  className={`px-3 py-2 rounded-lg text-sm font-semibold border ${
                    dateProgramme === x.d ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {x.label}
                </button>
              ))}
              <input
                id="prog-date"
                type="date"
                value={dateProgramme}
                min={todayISO()}
                onChange={(e) => e.target.value && setDateProgramme(e.target.value)}
                className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
          {items.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setItems([])}>
              Tout effacer
            </Button>
          )}
        </div>
        {dateProgramme > todayISO() ? (
          <p className="text-xs rounded-lg px-3 py-2 bg-indigo-50 border border-indigo-200 text-indigo-900 flex items-start gap-2">
            <CalendarClock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <b>Programme du {jourCourt(dateProgramme)}</b> distribué d’avance : les chefs le reçoivent maintenant dans leur programme, avec ses échéances. Rien ne
              compte ce soir (pas de pénalité au contrôle de 22 h) : les échéances partent du {jourCourt(dateProgramme)} (dérangement ce jour-là avant 22 h,
              installation le jour ouvré suivant, prioritaire le jour même).
            </span>
          </p>
        ) : (
          soir &&
          dateProgramme === todayISO() && (
            <p className="text-xs rounded-lg px-3 py-2 bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Distribution du soir <b>pour aujourd’hui</b> : les dérangements et les fiches prioritaires sont à faire avant 22 h ce soir. Pour le programme de
                demain, choisissez « Demain ».
              </span>
            </p>
          )
        )}
        <label
          htmlFor="prog-files"
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            readFiles(e.dataTransfer.files);
          }}
          className={`flex flex-col items-center justify-center gap-2 border-2 border-dashed rounded-xl py-8 px-4 text-center cursor-pointer transition-colors ${
            dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:border-blue-300 hover:bg-slate-50'
          }`}
        >
          <FileUp className="w-8 h-8 text-blue-600" />
          <span className="font-semibold text-slate-800">{reading ? 'Lecture des fiches…' : 'Choisir ou déposer les PDF'}</span>
          <span className="text-xs text-slate-500">Plusieurs fichiers possibles : dérangements et installations ensemble</span>
          <input
            ref={fileRef}
            id="prog-files"
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="hidden"
            disabled={reading}
            onChange={(e) => e.target.files && readFiles(e.target.files)}
          />
        </label>
      </Card>

      {/* Aperçu par équipe */}
      {items.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-full bg-slate-900 text-white font-semibold">{items.length} fiches lues</span>
            <span className="px-2.5 py-1 rounded-full bg-orange-50 text-orange-800 border border-orange-200 font-semibold">
              {items.filter((i) => i.nature === 'derangement').length} dérangements
            </span>
            <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 font-semibold">
              {items.filter((i) => i.nature === 'installation').length} installations
            </span>
            {items.some((i) => i.deja) && (
              <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-semibold">
                {items.filter((i) => i.deja).length} déjà distribuées (ignorées)
              </span>
            )}
          </div>

          <NoteGroupee fichiers={fichiersLus} nbFiches={(f) => items.filter((i) => dansPdf(i, f)).length} onApply={noteGroupee} />

          <ParZone items={items} equipeNames={equipeNames} zoneEquipe={zoneEquipe} colorOf={colorOf} onChoose={choisirZone} onRemember={retenirZone} />

          {groups.map(([equipe, list]) => {
            const active = list.filter((i) => i.include && !bloquee(i));
            return (
              <Card key={equipe || 'none'} className={equipe ? '' : 'border-amber-300'}>
                <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ background: equipe ? colorOf(equipe) : '#F59E0B' }} />
                    <span className="font-bold text-slate-800">{equipe || 'Sans équipe — zone non attribuée'}</span>
                    <span className="text-xs text-slate-500">
                      {active.filter((i) => i.nature === 'derangement').length} dér. · {active.filter((i) => i.nature === 'installation').length} inst.
                    </span>
                  </div>
                  {equipe && active.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<MessageCircle className="w-4 h-4" />}
                      onClick={() => shareWhatsApp(programmeWhatsApp(equipe, dateProgramme, active), showToast)}
                    >
                      Copier pour WhatsApp
                    </Button>
                  )}
                </div>
                {list.map((i) => (
                  <div key={i.key} className={`flex items-center gap-3 px-4 py-2.5 border-b border-slate-100 last:border-0 ${!i.include || bloquee(i) ? 'opacity-50' : ''}`}>
                    <input
                      type="checkbox"
                      aria-label={`Inclure FGP ${i.fgp}`}
                      checked={i.include && !bloquee(i)}
                      disabled={bloquee(i)}
                      onChange={(e) => update(i.key, { include: e.target.checked })}
                    />
                    <div className="min-w-0 flex-1">
                      <RowCells o={i} isUrgent={i.urgent} prioritaire={!!i.dateRecu && estPrioritaire(i.dateRecu, i.nature, jourRemise(null, dateProgramme))} />
                      <MotifsPrecedents liste={i.precedents} />
                      {(() => {
                        // CST dans l'historique (fiche à renvoyer ou déjà renvoyée) : le DIS de l'OT (avec son
                        // port) fait foi, la CST reste dans l'historique ; OT sans DIS : la CST est appliquée
                        // la CST peut être écrite dans le motif ou dans le commentaire du chef
                        const cstDe = (motif?: string, commentaire?: string) => disDuMotifCst(motif) || disDuMotifCst(commentaire);
                        const cst =
                          (i.renvoi && cstDe(i.renvoi.motif, i.renvoi.commentaire)) ||
                          i.precedents?.map((h) => (h.statut === 'non_fait' ? cstDe(h.motif, h.commentaire) : null)).find(Boolean) ||
                          null;
                        // fiche déjà distribuée (ex. renvoyée avant avec la CST) : la ligne a encore un autre DIS
                        if (i.deja && i.dis && i.deja.dis && normDis(i.deja.dis) !== normDis(i.dis))
                          return (
                            <div className="mt-1 text-[11px] text-amber-800 flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span>
                                {cst && <>Historique : non fait avec CST <span className="font-mono">{cst}</span> · </>}
                                DIS actuel de la ligne <span className="font-mono">{i.deja.dis}</span> ≠ DIS de l’OT <b className="font-mono">{i.dis}</b>
                              </span>
                              {peutZoneDis && (
                                <button
                                  type="button"
                                  onClick={() => prendreDisOt(i)}
                                  className="font-semibold text-blue-700 hover:bg-blue-50 rounded px-1.5 py-0.5 border border-blue-200"
                                >
                                  Prendre le DIS de l’OT
                                </button>
                              )}
                            </div>
                          );
                        if (cst && i.dis && cst !== normDis(i.dis))
                          return (
                            <p className="mt-1 text-[11px] text-slate-600">
                              Historique : non fait avec CST <span className="font-mono">{cst}</span> — la fiche part avec le DIS de l’OT{' '}
                              <b className="font-mono">{i.dis}</b>
                            </p>
                          );
                        return i.renvoi && cst && cst !== normDis(i.dis) ? (
                          <p className="mt-1 text-[11px] text-emerald-800">
                            CST : la fiche part avec le DIS <b className="font-mono">{cst}</b>
                            {i.dis && (
                              <>
                                {' '}
                                · ancien DIS <span className="font-mono">{i.dis}</span> (gardé sur la fiche)
                              </>
                            )}
                          </p>
                        ) : null;
                      })()}
                      {!i.deja && (
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <NoteChefEditeur note={i.note ?? ''} onSave={(note) => update(i.key, { note })} />
                          {/* contact ajouté avant l'envoi : enregistré sur la ligne avec la distribution, en premier */}
                          <AjoutContact
                            compact
                            onAjouter={async (tel) => update(i.key, { telephones: [tel, ...i.telephones.filter((t) => t !== tel)] })}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {i.deja ? (
                        <span className="text-[11px] text-slate-500">
                          Déjà envoyé à {i.deja.equipe || '?'} le {frDate(i.deja.date)}
                        </span>
                      ) : (
                        <>
                          <Select aria-label="Équipe" className="!py-1 !text-xs" value={i.equipe} onChange={(e) => update(i.key, { equipe: e.target.value })}>
                            <option value="">— Équipe —</option>
                            {equipeNames.map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </Select>
                          {!bloquee(i) && (
                            <label
                              className={`inline-flex items-center gap-1 text-[11px] font-bold rounded-full border px-2 py-0.5 cursor-pointer select-none ${
                                i.urgent ? 'bg-orange-600 text-white border-orange-600' : 'bg-white text-orange-700 border-orange-300 hover:bg-orange-50'
                              }`}
                              title="La fiche part en cas urgent : le chef d’équipe reçoit une alerte"
                            >
                              <input type="checkbox" className="accent-orange-600" checked={!!i.urgent} onChange={(e) => update(i.key, { urgent: e.target.checked })} />
                              <Flame className="w-3 h-3" /> Urgent
                            </label>
                          )}
                        </>
                      )}
                      {i.renvoi && (
                        <span
                          className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 text-right"
                          title="Fiche déjà rendue « non faite » : elle sera renvoyée, son motif passé reste dans l’historique"
                        >
                          Déjà non fait{i.renvoi.traiteLe ? ` le ${jourCourt(i.renvoi.traiteLe.slice(0, 10))}` : ''}
                          {i.renvoi.equipe ? ` (${i.renvoi.equipe})` : ''}
                          {i.renvoi.motif ? ` : ${i.renvoi.motif}` : ''}
                          {i.renvoi.commentaire ? ` — « ${i.renvoi.commentaire} »` : ''} · renvoyée
                        </span>
                      )}
                      {i.repete && (
                        <span className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 text-right" title="Un OT n’est pas répété : ce FGP a déjà une fiche ouverte au programme">
                          Déjà au programme{i.repete.numeroOt ? ` (OT ${i.repete.numeroOt}` : ' ('}
                          {i.repete.type ? ` · ${i.repete.type}` : ''}
                          {i.repete.equipe ? ` · ${i.repete.equipe}` : ''}
                          {i.repete.date ? ` · ${frDate(i.repete.date)}` : ''}) · ignoré
                        </span>
                      )}
                      {repeteDansLot.has(i.key) && (
                        <span className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 text-right">
                          Ignoré : {repeteDansLot.get(i.key)}
                        </span>
                      )}
                      {i.remplace && !bloquee(i) && (
                        <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 text-right" title="La CST remplace le dérangement ouvert du même FGP : il sera retiré du programme à l’envoi (son historique est gardé)">
                          CST : remplace le dérangement {i.remplace.map((r) => (r.numeroOt ? `OT ${r.numeroOt}` : 'ouvert') + (r.equipe ? ` (${r.equipe})` : '')).join(', ')}
                        </span>
                      )}
                      {i.existante && !i.deja && (
                        <span className="text-[11px] text-blue-700" title="Une situation ouverte de ce FGP existe déjà (import Excel) : l’OT la complète au lieu d’en créer une nouvelle">
                          Complète la situation existante{i.existante.equipe ? ` (${i.existante.equipe})` : ''}
                        </span>
                      )}
                      {i.warnings.length > 0 && !i.deja && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-700" title={i.warnings.join(', ')}>
                          <AlertTriangle className="w-3 h-3" /> {i.warnings[0]}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </Card>
            );
          })}

          <div className="sticky bottom-16 md:bottom-4 z-10 bg-white/95 backdrop-blur border border-slate-200 rounded-xl shadow-lg p-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              {missingTeam.length > 0 ? (
                <span className="text-amber-700 font-semibold">
                  {missingTeam.length} fiche{missingTeam.length > 1 ? 's' : ''} sans équipe : choisissez-la avant d’envoyer.
                </span>
              ) : (
                <>
                  <b>{toSend.length}</b> fiche{toSend.length > 1 ? 's' : ''} pour le <b>{frDate(dateProgramme)}</b> · chaque chef sera notifié
                </>
              )}
            </p>
            <Button icon={<Send className="w-4 h-4" />} disabled={!toSend.length || sending || missingTeam.length > 0} onClick={send}>
              {sending ? 'Envoi…' : `Distribuer ${toSend.length} fiche${toSend.length > 1 ? 's' : ''}`}
            </Button>
          </div>
        </div>
      )}

      {/* Suivi du programme distribué */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-black text-slate-900">Suivi du programme</h2>
            <Button
              variant="outline"
              size="sm"
              icon={<Flame className="w-3.5 h-3.5 text-orange-600 animate-pulse" />}
              onClick={() => setUrgentModalOpen(true)}
              className="text-orange-700 border-orange-300 hover:bg-orange-50 font-bold"
            >
              + Cas urgent
            </Button>
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-slate-600">
            <CalendarDays className="w-4 h-4" />
            <input
              id="hist-date"
              type="date"
              value={histDate}
              onChange={(e) => setHistDate(e.target.value)}
              className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            />
          </label>
        </div>
        {/* Recherche : FGP, compte client ou nom → statut et motif */}
        <Card className="p-3 space-y-2">
          <label className="relative block">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={rq}
              onChange={(e) => setRq(e.target.value)}
              placeholder="Rechercher par FGP, compte client, nom du client ou n° d’OT…"
              aria-label="Rechercher une fiche"
              className="w-full pl-9 pr-9 py-2.5 text-sm rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500"
            />
            {rq && (
              <button
                type="button"
                onClick={() => setRq('')}
                aria-label="Effacer la recherche"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </label>
          {resultats && resultats.length === 0 && <p className="text-xs text-slate-400 px-1">Aucune fiche trouvée.</p>}
          {resultats && resultats.length > 0 && (
            <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {resultats.map((o) => (
                <div key={o.id}>
                <button
                  type="button"
                  onClick={() => setResOuvert((x) => (x === o.id ? null : o.id))}
                  aria-expanded={resOuvert === o.id}
                  className={`w-full text-left px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm hover:bg-slate-50 ${resOuvert === o.id ? 'bg-blue-50/60' : ''}`}
                >
                  <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition ${resOuvert === o.id ? 'rotate-180' : ''}`} />
                  <span className="font-mono font-black text-slate-900">{ligneLabel(o)}</span>
                  <span className="font-mono text-xs text-slate-500">{o.clientCode || '—'}</span>
                  <span className="text-slate-700 truncate max-w-[14rem]">{o.clientNom || '—'}</span>
                  <span className="text-xs text-slate-500">
                    {o.equipe || 'Sans équipe'} · {jourCourt(o.dateProgramme)}
                  </span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${STATUT_OT[o.statut].cls}`}>{STATUT_OT[o.statut].label}</span>
                  <span className="basis-full sm:basis-auto sm:flex-1 text-xs text-slate-700 min-w-0">
                    <span className="text-slate-400">Motif : </span>
                    {o.motif || <span className="text-slate-300">—</span>}
                  </span>
                </button>
                {/* infos de l'OT : n° d'OT, type, contact, DIS, ONT, adresse, commentaire pour le chef */}
                {resOuvert === o.id && (
                  <div className="px-3 pb-3 pt-1 bg-blue-50/30 space-y-1.5">
                    <RowCells o={o} isUrgent={o.isUrgent} />
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">
                      <Info label="N° OT">
                        <span className="font-mono">{o.numeroOt || '—'}</span>
                      </Info>
                      <Info label="OT reçu le">{o.dateRecu ? jourCourt(o.dateRecu) : '—'}</Info>
                      <Info label="Traité le">{o.traiteLe ? new Date(o.traiteLe).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</Info>
                    </dl>
                    {o.adresse && (
                      <p className="text-xs text-slate-700">
                        <span className="text-slate-400">Adresse : </span>
                        {o.adresse}
                      </p>
                    )}
                    {o.defaut && (
                      <p className="text-xs text-slate-700">
                        <span className="text-slate-400">Défaut : </span>
                        {o.defaut}
                      </p>
                    )}
                    {notes.get(o.id) && (
                      <p className="text-xs text-indigo-800">
                        <b>Pour le chef :</b> {notes.get(o.id)}
                      </p>
                    )}
                    {o.dateProgramme !== histDate && (
                      <button type="button" onClick={() => setHistDate(o.dateProgramme)} className="text-[11px] font-semibold text-blue-700 hover:underline">
                        Voir le jour
                      </button>
                    )}
                  </div>
                )}
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Filtre par bloc + replier / déplier les équipes */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-slate-100 p-0.5 overflow-x-auto max-w-full">
            {(
              [
                ['tout', 'Tout', ouvertesF.length + faitesDuJour.length + nonFaitesF.length],
                ['a_faire', 'En cours', ouvertesF.length],
                ['fait', `Faites · ${jourCourt(histDate)}`, faitesDuJour.length],
                ['non_fait', 'Non faites', nonFaitesF.length],
              ] as const
            ).map(([id, label, n]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFiltreSuivi(id)}
                className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${filtreSuivi === id ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}
              >
                {label} <span className="tabular-nums text-slate-400">{n}</span>
              </button>
            ))}
          </div>
          {motifsSuivi.length > 0 && (
            <Select
              aria-label="Filtrer par motif"
              className={`!py-1 !text-xs max-w-[16rem] ${filtreMotif ? '!border-blue-500 !text-blue-800' : ''}`}
              value={filtreMotif}
              onChange={(e) => setFiltreMotif(e.target.value)}
            >
              <option value="">Tous les motifs</option>
              {filtreMotif && !motifsSuivi.some(([m]) => m === filtreMotif) && <option value={filtreMotif}>{filtreMotif} (0)</option>}
              {motifsSuivi.map(([m, n]) => (
                <option key={m} value={m}>
                  {m} ({n})
                </option>
              ))}
            </Select>
          )}
          {(histGroups.length > 0 || ouvertesGroups.length > 0 || nonFaitesGroups.length > 0) && (
            <span className="ml-auto flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  changerFermees(
                    new Set([
                      ...histGroups.map(([e]) => e || 'none'),
                      ...ouvertesGroups.map(([e]) => `ec:${e}`),
                      ...nonFaitesGroups.map(([e]) => `nf:${e}`),
                    ]),
                  )
                }
              >
                Tout cacher
              </Button>
              <Button variant="ghost" size="sm" onClick={() => changerFermees(new Set())}>
                Tout afficher
              </Button>
            </span>
          )}
        </div>

        <Card className="p-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
          <span className="flex items-start gap-1.5">
            <Clock className="w-4 h-4 text-slate-400 flex-shrink-0" />
            <span>
              Échéance à <b>22 h</b> : dérangement le jour de la remise, installation le lendemain, fiche <b>prioritaire</b> (déjà hors délai) le jour même.
              Non traitée à l’échéance : <b>{fmtPts(POINTS.penalites.non_traitee)} {motPoint(POINTS.penalites.non_traitee)}</b> par contrôle de 22 h, elle reste en cours. Réaffecter avant l’échéance ne pénalise pas
              {controle ? ` · dernier contrôle ${jourCourt(controle.jour)} (${controle.nbFiches} fiche${controle.nbFiches > 1 ? 's' : ''})` : ''}.
            </span>
          </span>
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <input type="checkbox" checked={penaliser} onChange={(e) => setPenaliser(e.target.checked)} />
            Retarder une fiche ouverte coûte {ptsTexte(POINTS.penalites.retardee)} à son équipe
          </label>
        </Card>

        {histError && <Card className="p-4 text-sm text-red-700">{histError}</Card>}

        {/* 1. En haut, épinglées : toutes les fiches en cours, quel que soit le jour choisi */}
        {(filtreSuivi === 'tout' || filtreSuivi === 'a_faire') && ouvertesGroups.length > 0 && (
          <Card className="border-sky-300">
            <div className="px-4 py-3 border-b border-sky-100 bg-sky-50/70">
              <p className="font-bold text-sky-900 flex items-center gap-1.5">
                <Pin className="w-4 h-4 text-sky-700" />
                {ouvertes.length} fiche{ouvertes.length > 1 ? 's' : ''} en cours
                {nbRetard > 0 && (
                  <span className="text-red-700">
                    {' '}
                    · {nbRetard} en retard
                  </span>
                )}
              </p>
              <p className="text-xs text-sky-800/80">
                Épinglées ici quel que soit le jour affiché : urgentes et en retard d’abord. Cochez des fiches (ou une zone entière, puis décochez celles à garder)
                pour les réaffecter ensemble, retardez-les ou laissez-les à l’équipe ({fmtPts(POINTS.penalites.non_traitee)} {motPoint(POINTS.penalites.non_traitee)} à
                chaque contrôle de 22 h après l’échéance).
              </p>
            </div>
            {zonesOuvertes.length > 0 && (
              <div className="px-4 py-2 border-b border-sky-100 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-slate-600 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> Choisir une zone :
                </span>
                {zonesOuvertes.map(([zone, l]) => {
                  const nb = l.filter((o) => sel.has(o.id)).length;
                  return (
                    <button
                      key={zone}
                      type="button"
                      onClick={() => basculerFiches(l)}
                      aria-pressed={nb === l.length}
                      title={nb === l.length ? 'Décocher toute la zone' : 'Cocher toutes les fiches en cours de la zone'}
                      className={`font-mono font-bold px-2.5 py-1 rounded-full border ${
                        nb === l.length ? 'bg-blue-700 border-blue-700 text-white' : nb > 0 ? 'bg-blue-50 border-blue-300 text-blue-800' : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      {zone} · {nb > 0 && nb < l.length ? `${nb}/` : ''}
                      {l.length}
                    </button>
                  );
                })}
              </div>
            )}
            {choisies.length > 0 && (
              <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 border-b border-blue-200 bg-blue-50/95 backdrop-blur px-4 py-2 shadow-sm">
                <span className="text-xs font-bold text-blue-900">
                  {choisies.length} fiche{choisies.length > 1 ? 's' : ''} choisie{choisies.length > 1 ? 's' : ''}
                </span>
                <Select aria-label="Équipe de destination" className="!py-1 !text-xs" value={cibleSel} onChange={(e) => setCibleSel(e.target.value)}>
                  <option value="">— Réaffecter à… —</option>
                  {equipeNames.map((nm) => (
                    <option key={nm} value={nm}>
                      {nm}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  icon={<ArrowRightLeft className="w-3.5 h-3.5" />}
                  disabled={!cibleSel || choisies.every((o) => o.equipe === cibleSel)}
                  onClick={() => {
                    const aEnvoyer = choisies.filter((o) => o.equipe !== cibleSel);
                    const de = [...new Set(aEnvoyer.map((o) => o.equipe || '—'))].join(', ');
                    setConfirmation({
                      titre: 'Réaffecter les fiches choisies ?',
                      texte: `${aEnvoyer.length} fiche${aEnvoyer.length > 1 ? 's' : ''} de ${de} vers ${cibleSel}${
                        aEnvoyer.length < choisies.length ? ` (${choisies.length - aEnvoyer.length} déjà chez ${cibleSel}, ignorée${choisies.length - aEnvoyer.length > 1 ? 's' : ''})` : ''
                      }. Pas de pénalité : la nouvelle équipe repart avec sa propre échéance.`,
                      bouton: `Réaffecter à ${cibleSel}`,
                      action: async () => {
                        await toutReaffecter(aEnvoyer, cibleSel);
                        setSel(new Set());
                        setCibleSel('');
                      },
                    });
                  }}
                >
                  Réaffecter
                </Button>
                <button type="button" onClick={() => setSel(new Set())} className="ml-auto p-1 rounded-full text-blue-700 hover:bg-blue-100" aria-label="Vider la sélection">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            {ouvertesGroups.map(([equipe, list]) => {
              const cle = `ec:${equipe}`;
              const ouvert = !fermees.has(cle);
              const retard = list.filter((o) => delaiOT(o).etat === 'retard').length;
              return (
                <div key={cle}>
                  <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      aria-label={`Choisir les fiches en cours de ${equipe || 'Sans équipe'}`}
                      checked={list.every((o) => sel.has(o.id))}
                      onChange={() => basculerFiches(list)}
                    />
                    <button type="button" onClick={() => basculerEquipe(cle)} aria-expanded={ouvert} className="flex items-center gap-2 text-left">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: colorOf(equipe) }} />
                      <b className="text-slate-800">{equipe || 'Sans équipe'}</b>
                      <span className="text-xs text-slate-500">
                        {list.length} en cours
                        {retard > 0 && <b className="text-red-700"> · {retard} en retard</b>}
                      </span>
                      <ChevronDown className={`w-4 h-4 text-slate-400 transition ${ouvert ? 'rotate-180' : ''}`} />
                    </button>
                    {list.length > 1 && (
                      <span className="ml-auto flex flex-wrap items-center gap-1.5">
                        <Select
                          aria-label={`Tout réaffecter (${equipe})`}
                          className="!py-1 !text-xs"
                          value=""
                          onChange={(e) => {
                            const vers = e.target.value;
                            if (!vers) return;
                            setConfirmation({
                              titre: 'Réaffecter toutes les fiches ?',
                              texte: `${list.length} fiche${list.length > 1 ? 's' : ''} de ${equipe} vers ${vers}.`,
                              bouton: `Tout réaffecter à ${vers}`,
                              action: () => toutReaffecter(list, vers),
                            });
                          }}
                        >
                          <option value="">Tout réaffecter à…</option>
                          {equipeNames
                            .filter((nm) => nm !== equipe)
                            .map((nm) => (
                              <option key={nm} value={nm}>
                                {nm}
                              </option>
                            ))}
                        </Select>
                        {retardId === `grp:${equipe}` ? (
                          <>
                            <input
                              type="date"
                              aria-label="Nouvelle date pour toutes"
                              min={todayISO()}
                              value={retardDate}
                              onChange={(e) => setRetardDate(e.target.value)}
                              className="border border-slate-200 rounded-lg px-2 py-1 text-xs bg-white"
                            />
                            <Button size="sm" onClick={() => toutRetarder(list)} disabled={!retardDate}>
                              Tout reporter
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            icon={<CalendarClock className="w-3.5 h-3.5" />}
                            onClick={() => {
                              setRetardDate(addDays(todayISO(), 1));
                              setRetardId(`grp:${equipe}`);
                            }}
                          >
                            Tout retarder
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Copy className="w-4 h-4" />}
                          onClick={() => shareWhatsApp(programmeWhatsApp(equipe, todayISO(), list), showToast)}
                        >
                          WhatsApp
                        </Button>
                      </span>
                    )}
                  </div>
                  {ouvert && list.map((o) => ficheSuivi(o, true))}
                </div>
              );
            })}
          </Card>
        )}

        {/* 2. Le jour choisi : fiches faites (et clôturées) de ce programme */}
        {(filtreSuivi === 'tout' || filtreSuivi === 'fait') && (
          <>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400 pt-1">
              Programme du {jourCourt(histDate)} — fiches traitées
            </p>
            {!histError && hist.length === 0 && (
              <Card className="py-8 text-center text-sm text-slate-400">Aucune fiche distribuée pour le {frDate(histDate)}.</Card>
            )}
            {histGroups.map(([equipe, list]) => {
              const n = (st: ProgrammeOT['statut']) => list.filter((o) => o.statut === st).length;
              const pct = Math.round((n('fait') / list.length) * 100);
              const visibles = list.filter((o) => !ouvertesIds.has(o.id) && !nonFaitesIds.has(o.id));
              const cle = equipe || 'none';
              const ouvert = !fermees.has(cle);
              return (
                <Card key={cle}>
                  <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => basculerEquipe(cle)}
                      aria-expanded={ouvert}
                      className="flex items-center gap-2 flex-wrap text-left min-w-0"
                      title={ouvert ? 'Cacher le programme de l’équipe' : 'Afficher le programme de l’équipe'}
                    >
                      <span className="w-3 h-3 rounded-full" style={{ background: colorOf(equipe) }} />
                      <span className="font-bold text-slate-800">{equipe || 'Sans équipe'}</span>
                      <span className="text-xs text-slate-500">
                        <b className="text-emerald-700">{n('fait')}</b>/{list.length} faites ({pct}%) · <b className="text-red-700">{n('non_fait')}</b> non faites ·{' '}
                        <b className="text-sky-700">{n('a_faire')}</b> en cours
                      </span>
                      <ChevronDown className={`w-4 h-4 text-slate-400 transition ${ouvert ? 'rotate-180' : ''}`} />
                    </button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Copy className="w-4 h-4" />}
                      onClick={() => shareWhatsApp(programmeWhatsApp(equipe, histDate, list.filter((o) => o.statut === 'a_faire')), showToast)}
                    >
                      WhatsApp (à faire)
                    </Button>
                  </div>
                  <div className="h-1 bg-slate-100">
                    <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                  </div>
                  {ouvert && visibles.map((o) => ficheSuivi(o))}
                  {ouvert && visibles.length < list.length && (
                    <p className="px-4 py-2 text-[11px] text-slate-400">
                      {list.length - visibles.length} fiche{list.length - visibles.length > 1 ? 's' : ''} en cours ou non faite
                      {list.length - visibles.length > 1 ? 's' : ''} : épinglée{list.length - visibles.length > 1 ? 's' : ''} en haut / à renvoyer en bas.
                    </p>
                  )}
                </Card>
              );
            })}
          </>
        )}

        {/* 3. En bas : les non faites à renvoyer, sans changer le jour du programme */}
        {(filtreSuivi === 'tout' || filtreSuivi === 'non_fait') && nonFaitesF.length > 0 && (
          <Card className="border-amber-300">
            <div className="px-4 py-3 border-b border-amber-100 bg-amber-50/70">
              <p className="font-bold text-amber-900">
                {nonFaites.length} fiche{nonFaites.length > 1 ? 's' : ''} non faite{nonFaites.length > 1 ? 's' : ''} — à renvoyer
              </p>
              <p className="text-xs text-amber-800/80">
                Toutes les non faites des {REGLAGES_PROGRAMME.joursNonFaites} derniers jours, quel que soit le jour affiché. Renvoyez-les à une équipe (aujourd’hui
                par défaut{soir ? ', demain le soir' : ''}) : elles redeviennent « en cours », le motif passé reste dans l’historique.
              </p>
            </div>
            {nonFaitesGroups.map(([equipe, list]) => {
              const cle = `nf:${equipe}`;
              const ouvert = !fermees.has(cle);
              return (
                <div key={cle}>
                  <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center gap-2 text-sm">
                    <button type="button" onClick={() => basculerEquipe(cle)} aria-expanded={ouvert} className="flex items-center gap-2 text-left">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: colorOf(equipe) }} />
                      <b className="text-slate-800">{equipe || 'Sans équipe'}</b>
                      <span className="text-xs text-slate-500">
                        {list.length} non faite{list.length > 1 ? 's' : ''}
                      </span>
                      <ChevronDown className={`w-4 h-4 text-slate-400 transition ${ouvert ? 'rotate-180' : ''}`} />
                    </button>
                    {peutRenvoyer && renvoi?.cle !== cle && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="ml-auto"
                        icon={<RotateCcw className="w-3.5 h-3.5" />}
                        onClick={() =>
                          ouvrirRenvoi(
                            cle,
                            list.map((o) => o.id),
                            equipe,
                          )
                        }
                      >
                        Renvoyer les {list.length}
                      </Button>
                    )}
                  </div>
                  {renvoi?.cle === cle && <div className="px-4 py-2 border-b border-slate-100">{panneauRenvoi(cle)}</div>}
                  {ouvert && list.map((o) => ficheSuivi(o, true))}
                </div>
              );
            })}
          </Card>
        )}
      </div>

      <Modal open={!!confirmation} onClose={() => !confirmEnCours && setConfirmation(null)} title={confirmation?.titre ?? ''}>
        <p className="text-sm text-slate-600 mb-5">{confirmation?.texte}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmation(null)} disabled={confirmEnCours}>
            Annuler
          </Button>
          <Button
            onClick={confirmer}
            disabled={confirmEnCours}
            variant={confirmation?.danger ? 'danger' : 'primary'}
            icon={confirmation?.danger ? <Trash2 className="w-4 h-4" /> : undefined}
          >
            {confirmEnCours ? '…' : confirmation?.bouton}
          </Button>
        </div>
      </Modal>

      {urgentModalOpen && (
        <AffecterUrgentModal
          open={urgentModalOpen}
          onClose={() => setUrgentModalOpen(false)}
          equipeNames={equipeNames}
          zoneEquipe={zoneEquipe}
          user={user}
          peutModifierZoneDis={peutZoneDis}
          fichesActuelles={[...hist, ...ouvertes]}
          onSuccess={(msg) => {
            showToast(msg, 'success');
            rafraichir();
          }}
        />
      )}
    </div>
  );
}
