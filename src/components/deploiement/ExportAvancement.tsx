// Fenêtre d'export de l'Excel d'avancement : période (date de début et date de fin, une ligne
// par jour même sans travaux), titre et prévus du Taux d'avancement, modifiables avant l'export.
// Les réglages changés sont gardés sur cet appareil pour le prochain export du chantier.
import { useEffect, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { Button, Input, Modal, useToast } from '@/components/ui';
import { fetchCables, fetchDesign, fetchJournal } from '@/lib/deploiementService';
import {
  MAX_JOURS_EXPORT,
  exporterAvancementZone,
  optionsParDefaut,
  type OptionsExport,
} from '@/utils/exportAvancement';
import { COLONNES_JOURNAL, completerJournal, type CableSegment, type DesignZone, type JourAvancement } from '@/utils/designZone';
import { errMsg } from '@/utils';
import type { Chantier } from '@/types';

interface Donnees {
  design: DesignZone | null;
  jours: JourAvancement[];
  cables: CableSegment[];
}

const cleStockage = (id: string) => `gss.exportAvancement.${id}`;

function lireReglages(id: string): Partial<OptionsExport> | null {
  try {
    const v = localStorage.getItem(cleStockage(id));
    return v ? (JSON.parse(v) as Partial<OptionsExport>) : null;
  } catch {
    return null;
  }
}

function garderReglages(id: string, o: OptionsExport) {
  try {
    localStorage.setItem(cleStockage(id), JSON.stringify(o));
  } catch {
    /* stockage indisponible : réglages non gardés */
  }
}

function oublierReglages(id: string) {
  try {
    localStorage.removeItem(cleStockage(id));
  } catch {
    /* rien */
  }
}

const nbJours = (a: string, b: string) =>
  a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1 : 0;

export function ExportAvancement({ chantier, donnees, onClose }: { chantier: Chantier; donnees?: Donnees; onClose: () => void }) {
  const { showToast } = useToast();
  const [d, setD] = useState<Donnees | null>(donnees ?? null);
  const [o, setO] = useState<OptionsExport | null>(null);
  const [defaut, setDefaut] = useState<OptionsExport | null>(null);
  const [ajoutes, setAjoutes] = useState({ mpo: 0, distribution: 0 });
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    let actif = true;
    const charger = donnees
      ? Promise.resolve(donnees)
      : Promise.all([fetchDesign(chantier.id), fetchJournal(chantier.id), fetchCables(chantier.id)]).then(([design, jours, cables]) => ({
          design,
          jours,
          cables,
        }));
    charger
      .then((x) => {
        if (!actif) return;
        // câbles posés absents du journal (cochés sans l'ajouter, ou saisis dans la fiche du chantier)
        const complet = completerJournal(x.jours, x.cables, { mpoM: chantier.cableMpoPoseM, distributionM: chantier.cableDistributionPoseM });
        const base = optionsParDefaut(chantier, x.design, complet.jours);
        const g = lireReglages(chantier.id);
        setD({ ...x, jours: complet.jours });
        setAjoutes({ mpo: complet.mpoAjouteM, distribution: complet.distributionAjouteM });
        setDefaut(base);
        setO(g ? { ...base, ...g, prevus: { ...base.prevus, ...(g.prevus ?? {}) } } : base);
      })
      .catch((e) => actif && setErreur(errMsg(e)));
    return () => {
      actif = false;
    };
  }, [chantier, donnees]);

  const nb = o ? nbJours(o.debut, o.fin) : 0;
  const horsPeriode = o && d ? d.jours.filter((j) => j.jour < o.debut || j.jour > o.fin).length : 0;
  const invalide = !o || !o.debut || !o.fin || nb < 1 || nb > MAX_JOURS_EXPORT;

  const exporter = async () => {
    if (!o || !d || invalide) return;
    setBusy(true);
    try {
      await exporterAvancementZone(chantier, d.design, d.jours, d.cables, o);
      garderReglages(chantier.id, o);
      onClose();
    } catch (e) {
      showToast(errMsg(e, 'Export impossible'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Exporter l’avancement (Excel)" size="lg">
      {erreur && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{erreur}</p>}
      {!o && !erreur && <p className="text-sm text-slate-500">Chargement…</p>}
      {o && (
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Le fichier garde toujours la même forme : une ligne par jour de la date de début à la date de fin, même les jours
            sans travaux, puis Totale et Taux d’avancement.
          </p>
          {(ajoutes.mpo > 0 || ajoutes.distribution > 0) && (
            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Câbles posés absents du journal, ajoutés au fichier :{' '}
              {[ajoutes.mpo > 0 && `MPO ${ajoutes.mpo} m`, ajoutes.distribution > 0 && `distribution ${ajoutes.distribution} m`].filter(Boolean).join(' · ')}. Ils
              sont mis à leur date de pose, ou au dernier jour connu si la date manque.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-slate-600">
              Date de début
              <Input type="date" value={o.debut} onChange={(e) => setO({ ...o, debut: e.target.value })} />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Date de fin
              <Input type="date" value={o.fin} min={o.debut} onChange={(e) => setO({ ...o, fin: e.target.value })} />
            </label>
          </div>
          <p className={`text-xs ${invalide ? 'text-red-700' : 'text-slate-500'}`}>
            {nb < 1
              ? 'La date de fin doit être après la date de début.'
              : nb > MAX_JOURS_EXPORT
                ? `Période trop longue (${nb} jours, maximum ${MAX_JOURS_EXPORT}).`
                : `${nb} ligne(s) de dates.`}
            {!invalide && horsPeriode > 0 && ` ${horsPeriode} jour(s) saisi(s) hors de cette période : la période sera élargie pour les garder.`}
          </p>
          <label className="block text-xs font-semibold text-slate-600">
            Titre
            <Input value={o.titre} onChange={(e) => setO({ ...o, titre: e.target.value })} />
          </label>
          <div>
            <p className="text-xs font-semibold text-slate-600 mb-1">Prévus (Taux d’avancement = Totale ÷ prévu ; 0 = case vide)</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {COLONNES_JOURNAL.map((c) => (
                <label key={c.cle} className="text-[11px] text-slate-500">
                  {c.label}
                  <Input
                    type="number"
                    min={0}
                    value={o.prevus[c.cle] || ''}
                    onChange={(e) => setO({ ...o, prevus: { ...o.prevus, [c.cle]: Math.max(0, Number(e.target.value) || 0) } })}
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {defaut && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  oublierReglages(chantier.id);
                  setO(defaut);
                }}
              >
                Valeurs du chantier
              </Button>
            )}
            <Button className="ml-auto" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button icon={<FileSpreadsheet className="w-4 h-4" />} onClick={exporter} disabled={busy || invalide}>
              {busy ? 'Export…' : 'Exporter'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
