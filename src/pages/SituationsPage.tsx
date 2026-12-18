import { useState, useMemo, useEffect, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Columns3, GripVertical, History, RotateCcw } from 'lucide-react';
import { fetchHistoriqueClotures, type ClotureArchivee } from '@/lib/programmeService';
import { useAppStore } from '@/store/useAppStore';
import { usePerimetre } from '@/hooks/usePerimetre';
import { getEquipeColor } from '@/utils';
import { calcDelai, dateMessageEffective, isHorsDelai, passagesDelai, countPoteaux, MERGED_TYPES, addSheetFromObjects, downloadWorkbookBuffer } from '@/utils/stats';
import ExcelJS from 'exceljs';
import {
  Card,
  CardHeader,
  Button,
  TypeBadge,
  StatusBadge,
  ZoneChip,
  EquipeTag,
  Modal,
  NOKSheet,
  OKSheet,
  Select,
  Textarea,
  EmptyState,
  BtnEdit,
  BtnDelete,
} from '@/components/ui';
import type { NOKExtra, OKSheetValues } from '@/components/ui';
import { MOTIFS_FAIT, motifsNonFaitPour } from '@/utils/programme';
import { useToast } from '@/components/ui';
import { errMsg } from '@/utils';
import { MotifCommentaire } from '@/components/programme/MotifCommentaire';

// Colonnes du tableau (grand écran) : vue « en cours » et vue complète. L'utilisateur choisit
// celles qui s'affichent et leur ordre (mémorisé dans ce navigateur).
const COLS_EN_COURS = ['FGP', 'Type', 'Date Message', 'Zone', 'Historique', 'Statut', 'Actions'];
const COLS_TOUTES = [
  'FGP',
  'Type',
  'Date Message',
  'Service Dest.',
  'Zone',
  'Date Dépôt',
  'Date Mise en Service',
  'Motif équipe',
  'Commentaire',
  'Poteau',
  'Équipe',
  'Délai',
  'Conformité',
  'Réseau',
  'ONU Install Time',
  'Port ID',
  'ONU ID',
  'SN/MAC',
  'Rx (dBm)',
  'Ranging (m)',
  'Remarque',
  'Clôturé par',
  'Historique',
  'Statut',
  'Actions',
];
type Vue = 'encours' | 'toutes';
type ReglageColonnes = { ordre: string[]; masquees: string[] };
const DEFAUT_COLONNES: Record<Vue, ReglageColonnes> = {
  encours: { ordre: COLS_EN_COURS, masquees: [] },
  toutes: { ordre: COLS_TOUTES, masquees: [] },
};
const CLE_COLONNES = 'situations_colonnes';
/** Ordre enregistré, nettoyé : colonnes inconnues retirées, nouvelles colonnes insérées à leur place par défaut */
function normaliser(r: Partial<ReglageColonnes> | undefined, toutes: string[]): ReglageColonnes {
  const ordre = [...new Set((Array.isArray(r?.ordre) ? r.ordre : []).filter((c) => toutes.includes(c)))];
  toutes.forEach((c, i) => {
    if (ordre.includes(c)) return;
    const avant = toutes[i - 1];
    ordre.splice(avant && ordre.includes(avant) ? ordre.indexOf(avant) + 1 : ordre.length, 0, c);
  });
  return {
    ordre,
    masquees: (Array.isArray(r?.masquees) ? r.masquees : []).filter((c) => toutes.includes(c) && c !== 'FGP'),
  };
}
function lireColonnes(): Record<Vue, ReglageColonnes> {
  try {
    const o = JSON.parse(localStorage.getItem(CLE_COLONNES) ?? '{}') as Partial<Record<Vue, ReglageColonnes>>;
    return { encours: normaliser(o.encours, COLS_EN_COURS), toutes: normaliser(o.toutes, COLS_TOUTES) };
  } catch {
    return DEFAUT_COLONNES;
  }
}

export default function SituationsPage() {
  const situations = useAppStore((s) => s.situations);
  const equipes = useAppStore((s) => s.equipes);
  // superviseur régional : seulement les équipes de sa ville dans les listes (filtre et réaffectation)
  const { equipes: equipesPerimetre } = usePerimetre();
  const scans = useAppStore((s) => s.scans);
  const loadScans = useAppStore((s) => s.loadScans);
  const user = useAppStore((s) => s.user)!;
  const markOK = useAppStore((s) => s.markOK);
  const markNonOK = useAppStore((s) => s.markNonOK);
  const addSituationManual = useAppStore((s) => s.addSituationManual);
  const reassign = useAppStore((s) => s.reassign);
  const { showToast } = useToast();

  const isAdmin = user.role === 'admin' || user.role === 'superviseur';
  // Motif affiché : celui que l'équipe a choisi à la clôture (Fait / Non fait), jamais le texte de l'OT.
  // Anciennes clôtures sans motif choisi : le commentaire du NON OK.
  const motifEquipe = (s: { motifCloture?: string; status: string; comment: string }) =>
    s.motifCloture || (s.status === 'non_ok' ? s.comment : '') || '';
  // Commentaire de l'équipe (ex. « CST TZ3Z04 1411/1 ») : vide s'il sert déjà de motif
  const commentaireEquipe = (s: { motifCloture?: string; status: string; comment: string }) =>
    s.comment && s.comment.trim() !== motifEquipe(s).trim() ? s.comment : '';
  // Lecture seule pour le rôle "consultation" (partenaire externe, ex: Moov Mauritel) —
  // aucune action possible (OK, NOK, Modifier, Supprimer, Créer un FGP), même si la
  // page reste visible.
  const canAct = user.role !== 'consultation';

  const [search, setSearch] = useState('');
  const [fType, setFType] = useState('');
  const [fEquipe, setFEquipe] = useState('');
  const [fStatus, setFStatus] = useState('__default__');
  const [fDate, setFDate] = useState('');
  // conformité du délai : TLID (dans le délai), hors délai, ou non applicable (NON OK, sans date)
  const [fConformite, setFConformite] = useState<'' | 'tlid' | 'hors' | 'na'>('');
  const [fgpOpen, setFgpOpen] = useState(false);
  const [nokFgp, setNokFgp] = useState('');
  const [nokId, setNokId] = useState('');
  const [nokInitialComment, setNokInitialComment] = useState('');
  const [nokInitialMotif, setNokInitialMotif] = useState('');
  const [nokDateMessage, setNokDateMessage] = useState('');
  const [nokMotifs, setNokMotifs] = useState<string[]>([]);
  const [nokOpen, setNokOpen] = useState(false);
  // motifs proposés dans OK / NON OK : les mêmes que les équipes dans le Programme (Paramètres)
  const [okMotifs, setOkMotifs] = useState<string[]>([]);

  const [okOpen, setOkOpen] = useState(false);
  const [okId, setOkId] = useState('');
  const [okFgp, setOkFgp] = useState('');
  const [okInitialValues, setOkInitialValues] = useState<OKSheetValues>({
    poteau: 0,
    equipe: '',
    motif: '',
    dateClt: '',
    rxDbm: '',
    rangingM: '',
    scanStatut: 'NON SCANE',
  });

  // Urgence form
  const allZones = useMemo(() => [...new Set(situations.map((s) => s.zone))].sort(), [situations]);

  // ── Correspondance Scans Réseau ↔ Situations : ONU Name == FGP ──
  // On charge les scans une seule fois (silencieux si déjà en mémoire) pour pouvoir
  // afficher l'état réseau (scanné/non scanné, qualité signal) de chaque FGP.
  useEffect(() => {
    if (isAdmin && scans.length === 0) loadScans();
  }, [isAdmin]);
  // Normalisation utilisée des DEUX côtés (clé de la map ET lookup) : trim + majuscules.
  // Sans ça, une différence de casse ou un espace superflu entre s.fgp (Situations) et
  // sc.onuName (Scans) fait échouer silencieusement la correspondance → colonnes réseau
  // vides ("—") alors que le FGP existe bel et bien dans le fichier de scan.
  const normalizeKey = (v: string | null | undefined) => (v ?? '').trim().toUpperCase();
  const scanByFgp = useMemo(() => {
    const map = new Map<string, (typeof scans)[number]>();
    scans.forEach((sc) => {
      if (sc.onuName) map.set(normalizeKey(sc.onuName), sc);
    });
    return map;
  }, [scans]);
  const [fgpValue, setFgpValue] = useState('');
  const [fgpType, setFgpType] = useState('DRG');
  const [fgpZone, setFgpZone] = useState('');
  const [fgpMotif, setFgpMotif] = useState('');
  const [fgpEquipe, setFgpEquipe] = useState('');
  const [fgpDateMessage, setFgpDateMessage] = useState('');
  const [fgpServiceDest, setFgpServiceDest] = useState('');
  const [fgpDateDepot, setFgpDateDepot] = useState('');
  const [fgpDateMES, setFgpDateMES] = useState('');
  const [fgpPoteau, setFgpPoteau] = useState('');

  // ── Sélection multiple (actions groupées) ──
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkEquipe, setBulkEquipe] = useState('');
  const [bulkDateMES, setBulkDateMES] = useState('');
  const [bulkLoading, setBulkLoading] = useState(false);

  const PAGE_SIZE = 25;
  const [page, setPage] = useState(1);

  // Tri cliquable — clic une fois = décroissant, reclic = croissant, 3ᵉ clic = retour
  // à l'ordre naturel (celui du store). sortBy est le libellé exact de l'en-tête.
  const [sortBy, setSortBy] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const toggleSort = (col: string) => {
    if (sortBy !== col) {
      setSortBy(col);
      setSortDir('desc');
    } else if (sortDir === 'desc') {
      setSortDir('asc');
    } else {
      setSortBy(null);
    }
  };

  // Un "getter" de valeur comparable par en-tête — couvre toutes les colonnes du
  // tableau (sauf Actions, non triable). Les colonnes réseau (Réseau, ONU Install
  // Time, Port ID, ONU ID, SN/MAC, Rx, Ranging) lisent le scan correspondant via
  // scanByFgp, comme les cellules elles-mêmes.
  const SORT_GETTERS: Record<string, (s: (typeof situations)[number]) => string | number> = {
    FGP: (s) => s.fgp,
    Type: (s) => s.type,
    'Date Message': (s) => dateMessageEffective(s),
    'Service Dest.': (s) => s.serviceDestination || '',
    Zone: (s) => s.zone || '',
    'Date Dépôt': (s) => s.dateDepo || '',
    'Date Mise en Service': (s) => s.dateClt || '',
    'Motif équipe': (s) => motifEquipe(s),
    Commentaire: (s) => commentaireEquipe(s),
    Poteau: (s) => (s.poteau && s.poteau > 0 ? s.poteau : countPoteaux(s.motif)),
    Équipe: (s) => s.equipe || '',
    Délai: (s) => (s.dateDepo || s.dateMessage ? calcDelai(s) : -1),
    Conformité: (s) =>
      s.status === 'non_ok' ? 0 : s.dateDepo || s.dateMessage ? (isHorsDelai(s) ? 2 : 1) : 0,
    Réseau: (s) => scanByFgp.get(normalizeKey(s.fgp))?.rxPower ?? -999,
    'ONU Install Time': (s) => scanByFgp.get(normalizeKey(s.fgp))?.timeAddedToNms || '',
    'Port ID': (s) => scanByFgp.get(normalizeKey(s.fgp))?.portId ?? -1,
    'ONU ID': (s) => scanByFgp.get(normalizeKey(s.fgp))?.onuId ?? -1,
    'SN/MAC': (s) => scanByFgp.get(normalizeKey(s.fgp))?.snMac || '',
    'Rx (dBm)': (s) => scanByFgp.get(normalizeKey(s.fgp))?.rxPower ?? -999,
    'Ranging (m)': (s) => scanByFgp.get(normalizeKey(s.fgp))?.ranging ?? -999,
    Remarque: (s) => scanByFgp.get(normalizeKey(s.fgp))?.remarque || '',
    'Clôturé par': (s) => s.closedBy || '',
    Statut: (s) => s.status || '',
  };

  // Filtre ville STRICT — si l'utilisateur a un villeScope (ex: superviseur
  // régional cantonné à une seule ville), il ne voit QUE les situations dont
  // l'équipe est rattachée à cette ville, quoi qu'il configure dans les filtres
  // ci-dessous. Appliqué en premier, avant tout filtre UI.
  const villeScope = user.villeScope;
  const equipeVille = (equipeName?: string) => {
    if (!equipeName) return undefined;
    return equipes.find((e) => e.name.toLowerCase() === equipeName.toLowerCase())?.ville;
  };

  const filtered = useMemo(
    () =>
      situations.filter((s) => {
        if (villeScope && equipeVille(s.equipe) !== villeScope) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          if (!s.fgp.toLowerCase().includes(q) && !s.zone.toLowerCase().includes(q)) return false;
        }
        if (fType === '__installation__' && !MERGED_TYPES.includes(s.type)) return false;
        else if (fType === '__derangement__' && s.type !== 'DRG') return false;
        else if (fType && fType !== '__installation__' && fType !== '__derangement__' && s.type !== fType) return false;
        if (fEquipe && s.equipe?.toLowerCase() !== fEquipe.toLowerCase()) return false;
        if (fDate && (s.dateDepo || s.dateMessage) !== fDate) return false;
        // "__default__" = vue par défaut du sélecteur Statut : seulement les situations pas
        // encore décidées (en attente / en cours) — OK et NON OK sont des issues finales.
        // Une recherche active lève cette restriction (on cherche alors dans tout l'historique).
        // un filtre de conformité lève aussi cette restriction (la conformité concerne surtout les OK)
        if (fStatus === '__default__') {
          if (!search.trim() && !fConformite && s.status !== 'pending' && s.status !== 'in_progress') return false;
        } else if (fStatus && s.status !== fStatus) {
          return false;
        }
        if (fConformite) {
          const applicable = s.status !== 'non_ok' && !!(s.dateDepo || s.dateMessage);
          if (fConformite === 'na' ? applicable : !applicable || isHorsDelai(s) !== (fConformite === 'hors')) return false;
        }
        return true;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [situations, search, fType, fEquipe, fStatus, fDate, fConformite, villeScope, equipes],
  );

  // Colonnes réduites tant qu'on est dans la vue "en cours" par défaut (sans filtre
  // statut/date explicite) — vue simplifiée pour aller à l'essentiel au quotidien.
  const isEnCoursView = fStatus === '__default__' && !fDate && !fConformite && !search.trim();

  // Colonnes affichées et leur ordre (par vue), mémorisés dans ce navigateur
  const [colonnes, setColonnes] = useState<Record<Vue, ReglageColonnes>>(lireColonnes);
  const [colonnesOpen, setColonnesOpen] = useState(false);
  const [glisse, setGlisse] = useState<string | null>(null);
  const vue: Vue = isEnCoursView ? 'encours' : 'toutes';
  const reglageVue = colonnes[vue];
  const colonnesVisibles = reglageVue.ordre.filter((c) => !reglageVue.masquees.includes(c));
  const changerColonnes = (r: ReglageColonnes) => {
    const n = { ...colonnes, [vue]: r };
    setColonnes(n);
    try {
      localStorage.setItem(CLE_COLONNES, JSON.stringify(n));
    } catch {
      /* stockage indisponible : le choix vaut pour cette visite */
    }
  };
  const basculerColonne = (c: string) =>
    changerColonnes({
      ...reglageVue,
      masquees: reglageVue.masquees.includes(c) ? reglageVue.masquees.filter((x) => x !== c) : [...reglageVue.masquees, c],
    });
  /** place la colonne `c` à la position de `cible` */
  const deplacerColonne = (c: string, cible: string) => {
    if (c === cible) return;
    const ordre = reglageVue.ordre.filter((x) => x !== c);
    ordre.splice(reglageVue.ordre.indexOf(cible), 0, c);
    changerColonnes({ ...reglageVue, ordre });
  };
  const decalerColonne = (c: string, d: -1 | 1) => {
    const i = reglageVue.ordre.indexOf(c);
    const cible = reglageVue.ordre[i + d];
    if (cible) deplacerColonne(c, cible);
  };

  const sorted = useMemo(() => {
    if (!sortBy || !SORT_GETTERS[sortBy]) return filtered;
    const getter = SORT_GETTERS[sortBy];
    const list = filtered.slice();
    list.sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, sortBy, sortDir, scanByFgp]);

  // Remise à la page 1 quand un filtre change — ajustée PENDANT le rendu (pattern
  // recommandé par React) plutôt que dans un useEffect, qui provoquerait un rendu
  // supplémentaire inutile ("Calling setState synchronously within an effect").
  const filterKey = `${search}|${fType}|${fEquipe}|${fStatus}|${fDate}|${fConformite}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const paginated = useMemo(() => sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [sorted, page]);

  // Clôtures passées (fiches « non faites » puis renvoyées) des fiches affichées : elles sont
  // archivées à chaque renvoi (historique_clotures), la fiche elle-même ne garde que l'état actuel.
  const [historiques, setHistoriques] = useState<Map<string, ClotureArchivee[]>>(new Map());
  const [histoId, setHistoId] = useState<string | null>(null);
  const idsPage = paginated.map((s) => s.id).join(',');
  useEffect(() => {
    if (!idsPage) return;
    let actif = true;
    fetchHistoriqueClotures(idsPage.split(',')).then(
      (m) => actif && setHistoriques((cur) => new Map([...cur, ...m])),
      () => undefined,
    );
    return () => {
      actif = false;
    };
  }, [idsPage]);
  const boutonHistorique = (s: { id: string }) => {
    const n = historiques.get(s.id)?.length ?? 0;
    if (!n) return <span className="text-slate-300">—</span>;
    return (
      <button
        type="button"
        onClick={() => setHistoId(s.id)}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-violet-100 text-violet-700 hover:bg-violet-200 whitespace-nowrap"
        title="Voir les clôtures passées et les renvois"
      >
        <History className="w-3 h-3" />
        {n} renvoi{n > 1 ? 's' : ''}
      </button>
    );
  };

  const [okMode, setOkMode] = useState<'close' | 'edit'>('close');
  const editSituation = useAppStore((s) => s.editSituation);
  const removeSituation = useAppStore((s) => s.removeSituation);

  const natureDe = (s: (typeof situations)[number]) => s.nature ?? (s.type === 'DRG' ? 'derangement' : 'installation');
  /** motifs « fait » des équipes : installation → seulement « Installé par quelqu'un », dérangement → les causes */
  const motifsFaitPour = (s: (typeof situations)[number]) =>
    MOTIFS_FAIT.filter((m) => (natureDe(s) === 'installation') === m.label.includes('quelqu')).map((m) => m.label);
  const motifsNonFait = (s: (typeof situations)[number]) => motifsNonFaitPour(natureDe(s)).map((m) => m.label);
  const dateMessageDe = (s: (typeof situations)[number]) => (s.dateMessage || s.dateRecu || s.dateDepo || '').slice(0, 10);

  const openOkSheet = (s: (typeof situations)[number]) => {
    const sc = scanByFgp.get(normalizeKey(s.fgp));
    const defaultPoteau = s.poteau && s.poteau > 0 ? s.poteau : countPoteaux(s.motif);
    const today = new Date().toISOString().slice(0, 10);
    setOkMode('close');
    setOkId(s.id);
    setOkFgp(s.fgp);
    setOkMotifs(motifsFaitPour(s));
    setOkInitialValues({
      poteau: defaultPoteau || 0,
      equipe: s.equipe || '',
      motif: s.motif || '',
      // ancien motif « non fait » : pas repris pour un OK
      motifCloture: s.status === 'ok' ? (s.motifCloture ?? '') : '',
      dateClt: s.dateClt || today,
      dateMessage: dateMessageDe(s),
      rxDbm: sc?.rxPower ?? '',
      rangingM: sc?.ranging ?? '',
      scanStatut: sc?.result ?? 'NON SCANE',
      scanTrouve: !!sc,
    });
    setOkOpen(true);
  };

  // Modifier une situation SANS changer son statut (OK ou NON OK déjà décidé) —
  // réutilise le même formulaire que la clôture, juste sans le forcer à 'ok'.
  const openEditSheet = (s: (typeof situations)[number]) => {
    const sc = scanByFgp.get(normalizeKey(s.fgp));
    const defaultPoteau = s.poteau && s.poteau > 0 ? s.poteau : countPoteaux(s.motif);
    setOkMode('edit');
    setOkId(s.id);
    setOkFgp(s.fgp);
    // NON OK modifié : ce sont les motifs « non fait » qui sont proposés
    setOkMotifs(s.status === 'non_ok' ? motifsNonFait(s) : motifsFaitPour(s));
    setOkInitialValues({
      poteau: defaultPoteau || 0,
      equipe: s.equipe || '',
      motif: s.motif || '',
      motifCloture: s.motifCloture ?? '',
      dateClt: s.dateClt || '',
      dateMessage: dateMessageDe(s),
      rxDbm: sc?.rxPower ?? '',
      rangingM: sc?.ranging ?? '',
      scanStatut: sc?.result ?? 'NON SCANE',
      scanTrouve: !!sc,
    });
    setOkOpen(true);
  };

  const handleOkConfirm = async (values: OKSheetValues) => {
    // date du message envoyée seulement si elle a été changée
    const dateChangee = values.dateMessage && values.dateMessage !== okInitialValues.dateMessage;
    const payload = {
      poteau: values.poteau,
      equipe: values.equipe,
      motif: values.motif,
      motifCloture: (values.motifCloture ?? '').trim(),
      dateClt: values.dateClt,
      ...(dateChangee ? { dateMessage: values.dateMessage } : {}),
    };
    try {
      if (okMode === 'edit') {
        await editSituation(okId, payload);
        setOkOpen(false);
        showToast(`FGP ${okFgp} modifié `, 'success');
      } else {
        await markOK(okId, payload);
        setOkOpen(false);
        showToast(`FGP ${okFgp} marqué OK `, 'success');
      }
    } catch (err: unknown) {
      showToast("Échec — non enregistré : " + errMsg(err), 'error');
    }
  };

  const handleDeleteSituation = async (id: string, fgp: string) => {
    if (!confirm(`Supprimer définitivement la situation FGP ${fgp} ?\n\nCette action est irréversible.`)) return;
    try {
      await removeSituation(id);
      showToast(`FGP ${fgp} supprimé`, 'success');
    } catch (err: unknown) {
      showToast('Échec — ' + errMsg(err), 'error');
    }
  };
  const handleMarkNOK = (s: (typeof situations)[number]) => {
    setNokId(s.id);
    setNokFgp(s.fgp);
    setNokInitialComment('');
    setNokInitialMotif('');
    setNokDateMessage(dateMessageDe(s));
    setNokMotifs(motifsNonFait(s));
    setNokOpen(true);
  };
  const handleNOKConfirm = async (comment: string, extra: NOKExtra) => {
    try {
      await markNonOK(nokId, comment, extra);
      setNokOpen(false);
      showToast(`FGP ${nokFgp} — NON OK enregistré`, 'warning');
    } catch (err: unknown) {
      showToast("Échec — non enregistré : " + errMsg(err), 'error');
    }
  };

  const submitFgp = async () => {
    if (!fgpValue.trim()) {
      showToast('Le numéro FGP est obligatoire', 'error');
      return;
    }
    if (!fgpType.trim()) {
      showToast('Le type est obligatoire', 'error');
      return;
    }
    const zone = fgpZone || allZones[0];
    await addSituationManual(fgpValue.trim(), fgpType, zone, fgpMotif.trim(), fgpEquipe || undefined, {
      dateMessage: fgpDateMessage || undefined,
      serviceDestination: fgpServiceDest.trim() || undefined,
      dateDepo: fgpDateDepot || undefined,
      dateClt: fgpDateMES || undefined,
      poteau: fgpPoteau ? parseInt(fgpPoteau, 10) || 0 : undefined,
    });
    setFgpOpen(false);
    setFgpValue('');
    setFgpMotif('');
    setFgpEquipe('');
    setFgpDateMessage('');
    setFgpServiceDest('');
    setFgpDateDepot('');
    setFgpDateMES('');
    setFgpPoteau('');
    showToast(`FGP ${fgpValue.trim()} créé → ${fgpEquipe || 'auto-assigné'} `, 'success');
  };

  // ── Avertissement (non bloquant) si le FGP tapé existe déjà — plusieurs situations
  // pour un même FGP sont autorisées (motifs/dates différents), mais on informe
  // l'utilisateur pour éviter une re-création involontaire d'un dossier déjà suivi.
  const existingFgpMatches = useMemo(() => {
    const q = fgpValue.trim().toLowerCase();
    if (!q) return [];
    return situations.filter((s) => s.fgp.trim().toLowerCase() === q);
  }, [fgpValue, situations]);

  // ── Sélection multiple ──
  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const pageIds = paginated.map((s) => s.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  };
  const clearSelection = () => setSelectedIds(new Set());

  const bulkReassign = async () => {
    if (!bulkEquipe || selectedIds.size === 0) return;
    setBulkLoading(true);
    try {
      selectedIds.forEach((id) => reassign(id, bulkEquipe));
      showToast(`${selectedIds.size} situation(s) réaffectée(s) à ${bulkEquipe}`, 'success');
      clearSelection();
      setBulkEquipe('');
    } finally {
      setBulkLoading(false);
    }
  };

  const bulkMarkOK = async () => {
    if (selectedIds.size === 0) return;
    const dateLabel = bulkDateMES || "aujourd'hui";
    if (!confirm(`Marquer OK les ${selectedIds.size} situation(s) sélectionnée(s) (date de mise en service = ${dateLabel}) ?`)) return;
    setBulkLoading(true);
    let ok = 0;
    let fail = 0;
    for (const id of selectedIds) {
      try {
        await markOK(id, bulkDateMES ? { dateClt: bulkDateMES } : {});
        ok++;
      } catch {
        fail++;
      }
    }
    setBulkLoading(false);
    clearSelection();
    setBulkDateMES('');
    showToast(`${ok} situation(s) marquée(s) OK${fail > 0 ? ` · ${fail} échec(s)` : ''}`, fail > 0 ? 'warning' : 'success');
  };

  const bulkMarkNOK = async () => {
    if (selectedIds.size === 0) return;
    const comment = prompt(`Motif NON OK pour les ${selectedIds.size} situation(s) sélectionnée(s) :`, '');
    if (comment === null) return;
    setBulkLoading(true);
    let ok = 0;
    let fail = 0;
    for (const id of selectedIds) {
      try {
        await markNonOK(id, comment);
        ok++;
      } catch {
        fail++;
      }
    }
    setBulkLoading(false);
    clearSelection();
    showToast(`${ok} situation(s) marquée(s) NON OK${fail > 0 ? ` · ${fail} échec(s)` : ''}`, fail > 0 ? 'warning' : 'success');
  };

  const bulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (
      !confirm(
        `Supprimer définitivement les ${selectedIds.size} situation(s) sélectionnée(s) ?\n\nCette action est irréversible.`,
      )
    )
      return;
    setBulkLoading(true);
    let ok = 0;
    let fail = 0;
    for (const id of selectedIds) {
      try {
        await removeSituation(id);
        ok++;
      } catch {
        fail++;
      }
    }
    setBulkLoading(false);
    clearSelection();
    showToast(`${ok} situation(s) supprimée(s)${fail > 0 ? ` · ${fail} échec(s)` : ''}`, fail > 0 ? 'warning' : 'success');
  };

  // ── Export Excel de la vue filtrée (pas seulement la page affichée) ──
  const exportToExcel = async () => {
    const workbook = new ExcelJS.Workbook();
    addSheetFromObjects(
      workbook,
      'Situations',
      sorted.map((s) => {
        const sc = scanByFgp.get(normalizeKey(s.fgp));
        return {
          FGP: s.fgp,
          Type: s.type,
          'Date Message': dateMessageEffective(s),
          'Service Dest.': s.serviceDestination || '',
          Zone: s.zone,
          'Date Dépôt': s.dateDepo || '',
          'Date Mise en Service': s.dateClt || '',
          'Motif équipe': motifEquipe(s),
          Poteau: s.poteau && s.poteau > 0 ? s.poteau : countPoteaux(s.motif),
          Équipe: s.equipe || '',
          'Délai (j)': s.dateDepo || s.dateMessage ? calcDelai(s) : '',
          Conformité: s.status === 'non_ok' ? '' : s.dateDepo || s.dateMessage ? (isHorsDelai(s) ? 'HorsDélais' : 'TLID') : '',
          'Statut Réseau': sc?.result === 'SCANNE' ? 'Scanné' : sc ? 'Non scanné' : '',
          'Rx (dBm)': sc?.rxPower ?? '',
          'Ranging (m)': sc?.ranging ?? '',
          'Clôturé par': s.closedBy || '',
          Statut: s.status,
          Commentaire: s.comment || '',
        };
      }),
    );
    const buffer = await workbook.xlsx.writeBuffer();
    downloadWorkbookBuffer(buffer as ArrayBuffer, `situations_export_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Boutons d'une ligne (tableau et cartes mobiles)
  const actions = (s: (typeof situations)[number], tableau = false) =>
    !canAct ? (
      <span className="text-xs text-slate-300 italic">Lecture seule</span>
    ) : (
      <div className={`flex gap-2 items-center ${tableau ? 'flex-nowrap' : 'flex-wrap'}`}>
        {s.status !== 'ok' && (
          <button
            onClick={() => openOkSheet(s)}
            title="Marquer OK"
            className="px-3 py-2 text-xs font-bold rounded-lg transition-colors active:scale-95 bg-green-100 hover:bg-green-600 hover:text-white text-green-700"
          >
            OK
          </button>
        )}
        {s.status !== 'non_ok' && (
          <button
            onClick={() => handleMarkNOK(s)}
            title="Marquer NON OK"
            className="px-3 py-2 text-xs font-bold rounded-lg transition-colors active:scale-95 bg-red-100 hover:bg-red-600 hover:text-white text-red-700"
          >
            NOK
          </button>
        )}
        {isAdmin && (
          <BtnEdit
            onClick={() => openEditSheet(s)}
            title="Modifier les détails"
          />
        )}
        {isAdmin && (
          <BtnDelete
            onClick={() => handleDeleteSituation(s.id, s.fgp)}
            title="Supprimer"
          />
        )}
      </div>
    );

  // Contenu de chaque colonne du tableau (grand écran), dans l'ordre choisi par l'utilisateur
  type Sit = (typeof situations)[number];
  type Sc = (typeof scans)[number] | undefined;
  const CELLULES: Record<string, { cls?: string; rendu: (s: Sit, sc: Sc) => ReactNode }> = {
    FGP: { cls: 'px-3 py-3 font-bold text-slate-800', rendu: (s) => s.fgp },
    Type: { rendu: (s) => <TypeBadge type={s.type} /> },
    'Date Message': { cls: 'px-3 py-3 text-xs text-slate-400 whitespace-nowrap', rendu: (s) => {
        // message ancien (plus de 30 j avant l'envoi à l'équipe) : date d'envoi, celle du délai
        const eff = dateMessageEffective(s);
        return eff && s.dateMessage && eff !== s.dateMessage ? <span title={`Message du ${s.dateMessage} — envoyé à l'équipe le ${eff}`}>{eff} <span className="text-amber-600">(envoi)</span></span> : s.dateMessage || '—';
      } },
    'Service Dest.': { cls: 'px-3 py-3 text-xs text-slate-400', rendu: (s) => s.serviceDestination || '—' },
    Zone: { rendu: (s) => <ZoneChip zone={s.zone} /> },
    'Date Dépôt': { cls: 'px-3 py-3 text-xs text-slate-400 whitespace-nowrap', rendu: (s) => s.dateDepo || '—' },
    'Date Mise en Service': { cls: 'px-3 py-3 text-xs text-slate-400 whitespace-nowrap', rendu: (s) => s.dateClt || '—' },
    'Motif équipe': {
      cls: 'px-3 py-3 text-xs max-w-52',
      rendu: (s) =>
        motifEquipe(s) ? (
          <span className={`line-clamp-2 ${s.status === 'non_ok' ? 'text-red-600 font-medium' : 'text-slate-600'}`} title={motifEquipe(s)}>
            {motifEquipe(s)}
          </span>
        ) : (
          <span className="text-slate-300">—</span>
        ),
    },
    Commentaire: {
      cls: 'px-3 py-3 text-xs max-w-56',
      rendu: (s) =>
        commentaireEquipe(s) ? (
          <span className="line-clamp-2 text-slate-700 font-medium" title={commentaireEquipe(s)}>
            {commentaireEquipe(s)}
          </span>
        ) : (
          <span className="text-slate-300">—</span>
        ),
    },
    Poteau: {
      cls: 'px-3 py-3 text-xs text-center',
      rendu: (s) => {
        const nb = s.poteau && s.poteau > 0 ? s.poteau : countPoteaux(s.motif);
        return nb > 0 ? <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700">{nb}</span> : '—';
      },
    },
    Équipe: { rendu: (s) => <EquipeTag name={s.equipe || '—'} color={getEquipeColor(s.equipe, equipes)} /> },
    Délai: {
      cls: 'px-3 py-3 text-xs text-center',
      rendu: (s) => (s.status === 'non_ok' && MERGED_TYPES.includes(s.type) ? '—' : s.dateDepo || s.dateMessage ? `${calcDelai(s)}j` : '—'),
    },
    Conformité: {
      cls: 'px-3 py-3 text-xs text-center',
      rendu: (s) =>
        s.status !== 'non_ok' && (s.dateDepo || s.dateMessage) ? (
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${isHorsDelai(s) ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
            {isHorsDelai(s) ? 'HorsDélais' : 'TLID'}
          </span>
        ) : (
          <span className="text-slate-300" title={s.status === 'non_ok' ? 'NON OK — hors délai/dans délai non applicable' : undefined}>
            --
          </span>
        ),
    },
    Réseau: {
      cls: 'px-3 py-3 text-xs text-center',
      rendu: (_s, sc) => {
        if (!sc) return <span className="text-slate-300">—</span>;
        if (sc.result !== 'SCANNE') return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-500">Non scanné</span>;
        const rx = sc.rxPower;
        const quality = rx == null ? null : rx >= -22 ? 'Excellent' : rx >= -25 ? 'Moyen' : 'Dégradé';
        const color = quality === 'Excellent' ? 'bg-green-100 text-green-700' : quality === 'Moyen' ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700';
        return (
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${color}`} title={rx != null ? `${rx} dBm` : ''}>
            {quality ?? 'Scanné'}
          </span>
        );
      },
    },
    'ONU Install Time': { cls: 'px-3 py-3 text-xs text-slate-400 whitespace-nowrap', rendu: (_s, sc) => sc?.timeAddedToNms || '—' },
    'Port ID': { cls: 'px-3 py-3 text-xs text-center', rendu: (_s, sc) => sc?.portId ?? '—' },
    'ONU ID': { cls: 'px-3 py-3 text-xs text-center', rendu: (_s, sc) => sc?.onuId ?? '—' },
    'SN/MAC': { cls: 'px-3 py-3 text-xs text-slate-400', rendu: (_s, sc) => sc?.snMac || '—' },
    'Rx (dBm)': { cls: 'px-3 py-3 text-xs text-center', rendu: (_s, sc) => (sc?.rxPower != null ? sc.rxPower : '—') },
    'Ranging (m)': { cls: 'px-3 py-3 text-xs text-center', rendu: (_s, sc) => (sc?.ranging != null ? sc.ranging : '—') },
    Remarque: { cls: 'px-3 py-3 text-xs text-slate-400 max-w-32 truncate', rendu: (_s, sc) => sc?.remarque || '—' },
    'Clôturé par': { cls: 'px-3 py-3 text-xs text-slate-500', rendu: (s) => s.closedBy || '—' },
    Historique: { cls: 'px-3 py-3 text-xs', rendu: (s) => boutonHistorique(s) },
    Statut: { cls: 'px-3 py-3 whitespace-nowrap', rendu: (s) => <StatusBadge status={s.status} /> },
    Actions: { rendu: (s) => actions(s, true) },
  };

  const conformite = (s: (typeof situations)[number]) =>
    s.status !== 'non_ok' && (s.dateDepo || s.dateMessage) ? (
      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${isHorsDelai(s) ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
        {isHorsDelai(s) ? 'Hors délai' : 'TLID'} · {calcDelai(s)}j
      </span>
    ) : null;

  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Situations</h1>
          <p className="text-slate-400 text-sm">
            {filtered.length} / {situations.length} situations
            {fStatus === '__default__' && !fDate && !search.trim() && <span className="text-blue-600 font-medium"> — en cours seulement</span>}
          </p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">
          <Button variant="outline" onClick={exportToExcel} disabled={filtered.length === 0}>
            Exporter Excel
          </Button>
          {isAdmin && canAct && (
            <Button variant="outline" icon="" onClick={() => setFgpOpen(true)}>
              Créer un FGP
            </Button>
          )}
        </div>
      </div>

      {/* ─── Barre d'actions groupées (visible dès qu'une ligne est sélectionnée) ─── */}
      {canAct && selectedIds.size > 0 && (
        <div className="sticky top-16 z-30 grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-3 sm:flex-wrap bg-blue-50 border border-blue-200 rounded-xl px-3 sm:px-4 py-3 shadow-sm">
          <span className="col-span-2 text-sm font-semibold text-blue-800">{selectedIds.size} sélectionnée(s)</span>
          <Select value={bulkEquipe} onChange={(e) => setBulkEquipe(e.target.value)} className="w-full sm:w-auto min-w-0">
            <option value="">Réaffecter à...</option>
            {equipesPerimetre.map((e) => (
              <option key={e.id} value={e.name}>
                {e.name}
              </option>
            ))}
          </Select>
          <Button variant="outline" size="sm" onClick={bulkReassign} disabled={!bulkEquipe || bulkLoading}>
            Réaffecter
          </Button>
          <input
            type="date"
            value={bulkDateMES}
            onChange={(e) => setBulkDateMES(e.target.value)}
            className="border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white w-full sm:w-auto min-w-0"
            title="Date de mise en service à appliquer (défaut : aujourd'hui si vide)"
          />
          <Button variant="success" size="sm" onClick={bulkMarkOK} disabled={bulkLoading}>
            Marquer OK
          </Button>
          <Button variant="danger" size="sm" onClick={bulkMarkNOK} disabled={bulkLoading}>
            Marquer NON OK
          </Button>
          {isAdmin && (
            <Button variant="danger" size="sm" onClick={bulkDelete} disabled={bulkLoading}>
              Supprimer
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={clearSelection} disabled={bulkLoading}>
            Annuler la sélection
          </Button>
        </div>
      )}

      <Card>
        <CardHeader>
          {/* Filters */}
          <div className="grid grid-cols-2 gap-2 w-full md:flex md:items-center md:flex-wrap">
            <div className="col-span-2 flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:flex-1 md:min-w-48">
              <span className="text-slate-400"></span>
              <input
                className="bg-transparent text-sm focus:outline-none flex-1"
                placeholder="Rechercher FGP, zone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={fType} onChange={(e) => setFType(e.target.value)} className="w-full md:w-auto min-w-0">
              <option value="">Tous types</option>
              {['CPL', 'DRG', 'TRL', 'CST', 'ANS', 'CLS', 'CMI', 'RLR'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
            <Select value={fEquipe} onChange={(e) => setFEquipe(e.target.value)} className="w-full md:w-auto min-w-0">
              <option value="">Toutes équipes</option>
              {equipesPerimetre.map((e) => (
                <option key={e.id} value={e.name}>
                  {e.name}
                </option>
              ))}
            </Select>
            <Select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="w-full md:w-auto min-w-0">
              <option value="__default__">En cours (par défaut)</option>
              <option value="">Tous statuts</option>
              <option value="pending">En attente</option>
              <option value="in_progress">En cours</option>
              <option value="ok">OK</option>
              <option value="non_ok">NON OK</option>
            </Select>
            <Select
              value={fConformite}
              onChange={(e) => setFConformite(e.target.value as typeof fConformite)}
              className={`w-full md:w-auto min-w-0 ${fConformite ? '!border-blue-500 !text-blue-800' : ''}`}
              aria-label="Filtrer par conformité"
            >
              <option value="">Toute conformité</option>
              <option value="tlid">TLID (dans le délai)</option>
              <option value="hors">Hors délai</option>
              <option value="na">Non applicable (NON OK, sans date)</option>
            </Select>
            <input
              type="date"
              value={fDate}
              onChange={(e) => setFDate(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-2 text-sm w-full md:w-auto min-w-0 bg-white"
              title="Filtrer par date de dépôt"
            />
            {/* Tri sur téléphone (sur grand écran : clic sur les en-têtes du tableau) */}
            <Select
              value={sortBy ? `${sortBy}|${sortDir}` : ''}
              onChange={(e) => {
                const [col, dir] = e.target.value.split('|');
                setSortBy(col || null);
                setSortDir(dir === 'asc' ? 'asc' : 'desc');
              }}
              className="col-span-2 w-full md:hidden"
            >
              <option value="">Tri : ordre d'arrivée</option>
              <option value="Date Message|desc">Date message (récentes)</option>
              <option value="Date Message|asc">Date message (anciennes)</option>
              <option value="Délai|desc">Délai (plus long)</option>
              <option value="FGP|asc">FGP</option>
              <option value="Équipe|asc">Équipe</option>
              <option value="Statut|asc">Statut</option>
            </Select>
            <Button
              variant="outline"
              size="sm"
              className="hidden md:inline-flex"
              icon={<Columns3 className="w-4 h-4" />}
              onClick={() => setColonnesOpen(true)}
              title="Choisir et déplacer les colonnes"
            >
              Colonnes ({colonnesVisibles.length}/{reglageVue.ordre.length})
            </Button>
          </div>
        </CardHeader>

        {filtered.length === 0 ? (
          <EmptyState icon="" text="Aucune situation trouvée" />
        ) : (
          <>
          {/* Téléphone : une carte par situation */}
          <div className="md:hidden divide-y divide-slate-100">
            {canAct && (
              <label className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-500 bg-slate-50">
                <input type="checkbox" className="w-4 h-4" checked={allPageSelected} onChange={toggleSelectPage} />
                Tout sélectionner (cette page)
              </label>
            )}
            {paginated.map((s) => {
              const nbPoteaux = s.poteau && s.poteau > 0 ? s.poteau : countPoteaux(s.motif);
              const motif = motifEquipe(s);
              return (
                <div
                  key={s.id}
                  className={`px-4 py-3 ${selectedIds.has(s.id) ? 'bg-blue-50/70' : s.isUrgent ? 'bg-orange-50/40' : ''}`}
                >
                  <div className="flex items-start gap-3">
                    {canAct && (
                      <input
                        type="checkbox"
                        className="mt-1 w-4 h-4 shrink-0"
                        checked={selectedIds.has(s.id)}
                        onChange={() => toggleSelectOne(s.id)}
                        aria-label={`Sélectionner ${s.fgp}`}
                      />
                    )}
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900 tracking-wide">{s.fgp}</span>
                        <TypeBadge type={s.type} />
                        <span className="ml-auto">
                          <StatusBadge status={s.status} />
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500">
                        <ZoneChip zone={s.zone} />
                        {s.equipe && <EquipeTag name={s.equipe} color={getEquipeColor(s.equipe, equipes)} />}
                        {(s.dateMessage || s.dateDepo) && <span>{s.dateMessage || s.dateDepo}</span>}
                        {s.dateClt && <span className="text-green-700">→ {s.dateClt}</span>}
                      </div>
                      {(conformite(s) || nbPoteaux > 0 || s.closedBy) && (
                        <div className="flex items-center gap-1.5 flex-wrap text-xs">
                          {conformite(s)}
                          {nbPoteaux > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700">
                              {nbPoteaux} poteau{nbPoteaux > 1 ? 'x' : ''}
                            </span>
                          )}
                          {s.closedBy && <span className="text-slate-400">par {s.closedBy}</span>}
                        </div>
                      )}
                      {motif && (
                        <MotifCommentaire
                          motif={motif}
                          commentaire={s.comment}
                          className={`rounded-lg px-2.5 py-1.5 ${s.status === 'non_ok' ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-600'}`}
                        />
                      )}
                      {(historiques.get(s.id)?.length ?? 0) > 0 && <div>{boutonHistorique(s)}</div>}
                      <div className="pt-0.5">{actions(s)}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  {canAct && (
                    <th className="px-3 py-3 w-8">
                      <input type="checkbox" checked={allPageSelected} onChange={toggleSelectPage} title="Tout sélectionner (page)" />
                    </th>
                  )}
                  {colonnesVisibles.map((h) => {
                    const sortable = h !== 'Actions';
                    return (
                      <th
                        key={h}
                        draggable
                        onDragStart={(e) => {
                          setGlisse(h);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => glisse && e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (glisse) deplacerColonne(glisse, h);
                          setGlisse(null);
                        }}
                        onDragEnd={() => setGlisse(null)}
                        title="Glisser pour déplacer la colonne"
                        className={`text-left px-3 py-3 text-xs font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap cursor-move ${
                          glisse === h ? 'opacity-40' : ''
                        } ${glisse && glisse !== h ? 'hover:bg-blue-50' : ''}`}
                      >
                        {sortable ? (
                          <button
                            onClick={() => toggleSort(h)}
                            className={`flex items-center gap-1 hover:text-slate-600 ${sortBy === h ? 'text-blue-600' : ''}`}
                            title="Trier"
                          >
                            {h}
                            <span className="text-[10px]">{sortBy === h ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                          </button>
                        ) : (
                          h
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {paginated.map((s) => {
                  const sc = scanByFgp.get(normalizeKey(s.fgp));
                  return (
                    <tr
                      key={s.id}
                      className={`border-b border-slate-50 hover:bg-slate-50/50 transition-colors ${s.isUrgent ? 'bg-orange-50/30' : ''} ${selectedIds.has(s.id) ? 'bg-blue-50/50' : ''}`}
                    >
                      {canAct && (
                        <td className="px-3 py-3">
                          <input type="checkbox" checked={selectedIds.has(s.id)} onChange={() => toggleSelectOne(s.id)} />
                        </td>
                      )}
                      {colonnesVisibles.map((c) => (
                        <td key={c} className={CELLULES[c]?.cls ?? 'px-3 py-3'}>
                          {CELLULES[c]?.rendu(s, sc)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}

        {filtered.length > 0 && (
          <div className="flex items-center justify-between px-3 py-3 border-t border-slate-100 flex-wrap gap-2">
            <p className="text-xs text-slate-400">
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} sur {filtered.length}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Précédent
              </Button>
              <span className="text-xs text-slate-500 font-medium px-1">
                Page {page} / {totalPages}
              </span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                Suivant
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* ─── Historique d'une fiche : clôtures passées et renvois */}
      <Modal open={!!histoId} onClose={() => setHistoId(null)} title="Historique de la fiche" size="lg">
        {(() => {
          const fiche = situations.find((x) => x.id === histoId);
          const liste = (histoId && historiques.get(histoId)) || [];
          const dt = (v?: string | null) =>
            v ? new Date(v).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
          return (
            <div className="space-y-3">
              {fiche && (
                <p className="text-sm text-slate-600">
                  <b className="text-slate-900">{fiche.fgp}</b> · {fiche.type} · reçue (date message) le <b>{fiche.dateMessage || '—'}</b>
                </p>
              )}
              <ol className="relative border-l-2 border-slate-200 ml-2 space-y-3">
                {liste.map((h, i) => (
                  <li key={h.id} className="ml-4">
                    <span className="absolute -left-[7px] mt-1 w-3 h-3 rounded-full bg-red-400 border-2 border-white" />
                    <div className="text-xs text-slate-400">
                      {i + 1}. {dt(h.traiteLe)}
                      {h.traiteParNom ? ` · par ${h.traiteParNom}` : ''}
                    </div>
                    <div className="text-sm">
                      <b className="text-slate-800">{h.equipe || '—'}</b> :{' '}
                      <span className={h.statut === 'non_ok' ? 'text-red-600 font-semibold' : 'text-green-700 font-semibold'}>
                        {h.statut === 'non_ok' ? 'non faite' : 'faite'}
                      </span>
                    </div>
                    <MotifCommentaire motif={h.motif} commentaire={h.commentaire} className="text-slate-700" />
                    <div className="text-xs text-violet-700 mt-0.5">
                      ↻ renvoyée le {dt(h.renvoyeLe)}
                      {h.renvoyeParNom ? ` par ${h.renvoyeParNom}` : ''}
                    </div>
                  </li>
                ))}
                {fiche && (
                  <li className="ml-4">
                    <span className="absolute -left-[7px] mt-1 w-3 h-3 rounded-full bg-blue-500 border-2 border-white" />
                    <div className="text-xs text-slate-400">Actuellement{fiche.dateClt ? ` · mise en service ${fiche.dateClt}` : ''}</div>
                    <div className="text-sm flex items-center gap-2 flex-wrap">
                      <b className="text-slate-800">{fiche.equipe || '—'}</b>
                      <StatusBadge status={fiche.status} />

                      {fiche.closedBy && <span className="text-xs text-slate-400">par {fiche.closedBy}</span>}
                    </div>
                    <MotifCommentaire motif={motifEquipe(fiche)} commentaire={fiche.comment} className="text-slate-700" />
                  </li>
                )}
              </ol>
              {fiche &&
                (() => {
                  const passages = passagesDelai(fiche);
                  if (!passages) return null;
                  const total = passages.reduce((a, p) => a + p.jours, 0);
                  const jj = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : 'en cours');
                  return (
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <p className="px-3 py-2 text-xs font-bold text-slate-600 bg-slate-50">
                        Délai officiel, passage par passage (l’attente entre un « non fait » et le renvoi ne compte pas)
                      </p>
                      <div className="divide-y divide-slate-100 text-xs">
                        {passages.map((p, i) => (
                          <div key={i} className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="font-semibold text-slate-700">{p.equipe || '—'}</span>
                            <span className="text-slate-500 whitespace-nowrap">
                              {jj(p.debut)} → {jj(p.fin)}
                            </span>
                            {p.motif && <span className="text-slate-500 basis-full sm:basis-auto sm:flex-1 min-w-0 break-words">{p.motif}</span>}
                            <span className="ml-auto flex items-center gap-2 whitespace-nowrap">
                              <span className="text-slate-600">
                                {p.jours} j / {p.seuil} j
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${p.hors ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}
                              >
                                {p.hors ? 'Hors délai' : 'Dans délai'}
                              </span>
                            </span>
                          </div>
                        ))}
                        <div className="px-3 py-2 flex items-center gap-3 bg-slate-50 font-bold">
                          <span>Total chez nous</span>
                          <span className="ml-auto">{total} j</span>
                          {fiche.status === 'non_ok' ? (
                            <span className="text-slate-400">—</span>
                          ) : isHorsDelai(fiche) ? (
                            <span className="text-red-700">Hors délai</span>
                          ) : (
                            <span className="text-green-700">Dans délai</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              <div className="flex justify-end">
                <Button size="sm" className="w-full sm:w-auto" onClick={() => setHistoId(null)}>
                  Fermer
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* ─── Choix et ordre des colonnes */}
      <Modal open={colonnesOpen} onClose={() => setColonnesOpen(false)} title={`Colonnes : ${isEnCoursView ? 'vue « en cours »' : 'toutes les situations'}`}>
        <p className="text-xs text-slate-500 mb-3">
          Cochez les colonnes à afficher. Glissez une ligne (ou utilisez les flèches) pour changer l’ordre ; vous pouvez aussi glisser les en-têtes du
          tableau. Le choix est retenu dans ce navigateur.
        </p>
        <div className="border border-slate-100 rounded-lg divide-y divide-slate-100 max-h-[55vh] overflow-y-auto">
          {reglageVue.ordre.map((c, i) => {
            const fixe = c === 'FGP';
            return (
              <div
                key={c}
                draggable
                onDragStart={(e) => {
                  setGlisse(c);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => glisse && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (glisse) deplacerColonne(glisse, c);
                  setGlisse(null);
                }}
                onDragEnd={() => setGlisse(null)}
                className={`flex items-center gap-2 px-3 py-1.5 text-sm bg-white ${glisse === c ? 'opacity-40' : ''} ${glisse && glisse !== c ? 'hover:bg-blue-50' : ''}`}
              >
                <GripVertical className="w-4 h-4 text-slate-300 cursor-move shrink-0" />
                <label className="flex items-center gap-2 flex-1 cursor-pointer">
                  <input type="checkbox" checked={!reglageVue.masquees.includes(c)} disabled={fixe} onChange={() => basculerColonne(c)} />
                  <span className={reglageVue.masquees.includes(c) ? 'text-slate-400' : 'text-slate-800'}>{c}</span>
                  {fixe && <span className="text-[10px] text-slate-400">(toujours affichée)</span>}
                </label>
                <button
                  type="button"
                  aria-label={`Monter ${c}`}
                  disabled={i === 0}
                  onClick={() => decalerColonne(c, -1)}
                  className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Descendre ${c}`}
                  disabled={i === reglageVue.ordre.length - 1}
                  onClick={() => decalerColonne(c, 1)}
                  className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex justify-between gap-2 mt-4">
          <Button variant="ghost" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={() => changerColonnes(DEFAUT_COLONNES[vue])}>
            Par défaut
          </Button>
          <Button size="sm" onClick={() => setColonnesOpen(false)}>
            Fermer
          </Button>
        </div>
      </Modal>

      {/* ─── Créer un FGP Modal */}
      <Modal open={fgpOpen} onClose={() => setFgpOpen(false)} title="Créer un FGP">
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">FGP *</label>
            <input
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              value={fgpValue}
              onChange={(e) => setFgpValue(e.target.value)}
              placeholder="ex: 223344"
            />
            {existingFgpMatches.length > 0 && (
              <div className="mt-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs">
                ⚠ Ce FGP existe déjà — {existingFgpMatches.length} situation(s) trouvée(s) :{' '}
                {existingFgpMatches
                  .slice(0, 3)
                  .map((s) => `${s.type} (${s.status === 'ok' ? 'OK' : s.status === 'non_ok' ? 'NON OK' : 'en cours'})`)
                  .join(', ')}
                {existingFgpMatches.length > 3 ? '…' : ''} — vous pouvez continuer si c'est une nouvelle intervention distincte.
              </div>
            )}
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Type</label>
            <Select className="w-full" value={fgpType} onChange={(e) => setFgpType(e.target.value)}>
              {['DRG', 'CPL', 'TRL', 'CST', 'ANS', 'CLS', 'CMI', 'RLR'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Zone</label>
            <Select className="w-full" value={fgpZone || allZones[0]} onChange={(e) => setFgpZone(e.target.value)}>
              {allZones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">
              Affecter à l'équipe <span className="text-slate-300 font-normal">(optionnel — sinon auto par zone)</span>
            </label>
            <Select className="w-full" value={fgpEquipe} onChange={(e) => setFgpEquipe(e.target.value)}>
              <option value="">Auto (par zone)</option>
              {equipesPerimetre.map((e) => (
                <option key={e.id} value={e.name}>
                  {e.name} — {e.leader}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">
                Date Message <span className="text-slate-300 font-normal">(optionnel)</span>
              </label>
              <input
                type="date"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                value={fgpDateMessage}
                onChange={(e) => setFgpDateMessage(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">
                Date Dépôt <span className="text-slate-300 font-normal">(défaut: aujourd'hui)</span>
              </label>
              <input
                type="date"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                value={fgpDateDepot}
                onChange={(e) => setFgpDateDepot(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">
                Date Mise en Service <span className="text-slate-300 font-normal">(si déjà résolu — passe le FGP en OK)</span>
              </label>
              <input
                type="date"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                value={fgpDateMES}
                onChange={(e) => setFgpDateMES(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">
                Poteau <span className="text-slate-300 font-normal">(optionnel)</span>
              </label>
              <input
                type="number"
                min={0}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                value={fgpPoteau}
                onChange={(e) => setFgpPoteau(e.target.value)}
                placeholder="0"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">
              Service Destination <span className="text-slate-300 font-normal">(optionnel — ex: GSS)</span>
            </label>
            <input
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              value={fgpServiceDest}
              onChange={(e) => setFgpServiceDest(e.target.value)}
              placeholder="ex: GSS"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Motif (Tel client + Problème)</label>
            <Textarea
              rows={4}
              value={fgpMotif}
              onChange={(e) => setFgpMotif(e.target.value)}
              placeholder={'Client: 46464646\nPas de signal fibre'}
            />
          </div>
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="outline" onClick={() => setFgpOpen(false)}>
              Annuler
            </Button>
            <Button onClick={submitFgp}>Créer le FGP</Button>
          </div>
        </div>
      </Modal>

      {/* NOK sheet */}
      <NOKSheet
        open={nokOpen}
        fgp={nokFgp}
        initialComment={nokInitialComment}
        motifs={nokMotifs}
        initialMotif={nokInitialMotif}
        initialDateMessage={nokDateMessage}
        onClose={() => setNokOpen(false)}
        onConfirm={handleNOKConfirm}
      />

      {/* OK sheet — clôture avec détails (poteau, équipe, motif, date, Rx, Ranging) */}
      <OKSheet
        open={okOpen}
        fgp={okFgp}
        initialValues={okInitialValues}
        equipesOptions={equipes}
        motifs={okMotifs}
        mode={okMode}
        onClose={() => setOkOpen(false)}
        onConfirm={handleOkConfirm}
      />
    </div>
  );
}