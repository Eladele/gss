import { useMemo, useState } from 'react';
import { BtnAction, BtnDelete, Button, Card, CardHeader, EmptyState, Input, Modal, Select, Textarea, useToast } from '@/components/ui';
import { CircleOff, SearchX, Undo2, Wrench } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useCaisseStore } from '@/store/useCaisseStore';
import { useEquipementStore } from '@/store/useEquipementStore';
import { catOf, mru } from '@/utils/caisse';
import { errMsg } from '@/utils';
import {
  INCIDENT_LABELS,
  INCIDENT_STYLES,
  RESOLUTION_LABELS,
  depenseComptee,
  dureeJours,
  equipeDeDepense,
  frDate,
  qteIndisponible,
  teamIdDe,
  todayISO,
} from '@/utils/tracabilite';
import type { EquipementIncident, Materiel, ResolutionIncident, TypeIncident, Vehicle } from '@/types';

export type Cible = { kind: 'vehicule'; item: Vehicle } | { kind: 'materiel'; item: Materiel };

const label = 'text-xs font-semibold text-slate-500 block mb-1.5';
const ICONES_INCIDENT = { reparation: Wrench, hors_service: CircleOff, disparu: SearchX };
const CHOIX_ACTIF = {
  reparation: 'border-amber-400 bg-amber-50 text-amber-800 ring-2 ring-amber-100',
  hors_service: 'border-red-400 bg-red-50 text-red-700 ring-2 ring-red-100',
  disparu: 'border-purple-400 bg-purple-50 text-purple-700 ring-2 ring-purple-100',
};
const nomCible = (c: Cible) =>
  c.kind === 'vehicule' ? `${c.item.type} ${c.item.immatriculation}` : `${c.item.nom}${c.item.code ? ` (${c.item.code})` : ''}`;

// ─── Signaler : panne / hors service / disparu ──────────────────────────────
export function IncidentModal({ cible, onClose }: { cible: Cible | null; onClose: () => void }) {
  const user = useAppStore((s) => s.user);
  const equipes = useAppStore((s) => s.equipes);
  const declarer = useEquipementStore((s) => s.declarer);
  const incidents = useEquipementStore((s) => s.incidents);
  const { showToast } = useToast();
  const [type, setType] = useState<TypeIncident>('reparation');
  const [date, setDate] = useState(todayISO());
  const [quantite, setQuantite] = useState(1);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  if (!cible) return null;

  const dispo = cible.kind === 'materiel' ? cible.item.quantite - qteIndisponible(incidents, cible.item.id) : 1;
  const submit = async () => {
    if (cible.kind === 'materiel' && (quantite < 1 || quantite > dispo)) {
      showToast(`Quantité entre 1 et ${dispo}`, 'error');
      return;
    }
    setSaving(true);
    try {
      await declarer({
        vehiculeId: cible.kind === 'vehicule' ? cible.item.id : null,
        materielId: cible.kind === 'materiel' ? cible.item.id : null,
        teamId: teamIdDe(equipes, cible.item.equipeNom),
        type,
        quantite: cible.kind === 'materiel' ? quantite : 1,
        dateDebut: date,
        notes: notes.trim(),
        creePar: user?.name ?? '',
      });
      showToast('Incident enregistré', 'success');
      onClose();
    } catch (e) {
      showToast(errMsg(e, 'Enregistrement impossible'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Signaler — ${nomCible(cible)}`}>
      <div className="space-y-3">
        <p className="text-xs text-slate-500 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
          Équipe concernée : <b>{cible.item.equipeNom || 'Stock central (sans équipe)'}</b>
        </p>
        <div>
          <span className={label}>Problème</span>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(INCIDENT_LABELS) as TypeIncident[]).map((t) => {
              const Icon = ICONES_INCIDENT[t];
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  aria-pressed={type === t}
                  className={`flex flex-col items-center gap-1.5 px-2 py-3 rounded-xl border text-xs font-semibold transition-all active:scale-95 ${type === t ? CHOIX_ACTIF[t] : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}
                >
                  <Icon className="w-5 h-5" />
                  {INCIDENT_LABELS[t]}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={label}>Date</label>
            <Input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </div>
          {cible.kind === 'materiel' && (
            <div>
              <label className={label}>Quantité (sur {dispo} disponible{dispo > 1 ? 's' : ''})</label>
              <Input type="number" min={1} max={dispo} value={quantite} onChange={(e) => setQuantite(parseInt(e.target.value) || 0)} />
            </div>
          )}
        </div>
        <div>
          <label className={label}>Détails</label>
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex : embrayage, écran cassé, oublié sur chantier…" />
        </div>
        <div className="flex gap-3 justify-end pt-2">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="warning" onClick={submit} disabled={saving || dispo < 1}>
            {saving ? 'Envoi…' : 'Enregistrer'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Retour : réparé, retrouvé, remplacé, perdu ─────────────────────────────
export function RetourModal({ incident, onClose }: { incident: EquipementIncident | null; onClose: () => void }) {
  const cloturer = useEquipementStore((s) => s.cloturer);
  const { showToast } = useToast();
  const [resolution, setResolution] = useState<ResolutionIncident>(incident?.type === 'disparu' ? 'retrouve' : 'repare');
  const [date, setDate] = useState(todayISO());
  const [cout, setCout] = useState('');
  const [notes, setNotes] = useState(incident?.notes ?? '');
  const [saving, setSaving] = useState(false);
  if (!incident) return null;

  const submit = async () => {
    if (date < incident.dateDebut) {
      showToast('La date de retour est avant la date de l’incident', 'error');
      return;
    }
    setSaving(true);
    try {
      await cloturer(incident, { dateFin: date, resolution, cout: parseInt(cout.replace(/\D/g, ''), 10) || 0, notes: notes.trim() });
      showToast('Retour enregistré', 'success');
      onClose();
    } catch (e) {
      showToast(errMsg(e, 'Enregistrement impossible'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Retour / remplacement">
      <div className="space-y-3">
        <p className="text-xs text-slate-500 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
          {INCIDENT_LABELS[incident.type]} depuis le <b>{frDate(incident.dateDebut)}</b> ({dureeJours(incident)} j)
          {incident.quantite > 1 && ` · ${incident.quantite} pièces`}
        </p>
        <div>
          <label className={label}>Résultat</label>
          <Select className="w-full" value={resolution} onChange={(e) => setResolution(e.target.value as ResolutionIncident)}>
            {(Object.keys(RESOLUTION_LABELS) as ResolutionIncident[]).map((r) => (
              <option key={r} value={r}>
                {RESOLUTION_LABELS[r]}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={label}>{resolution === 'remplace' ? 'Date d’achat' : resolution === 'abandonne' ? 'Date' : 'Date de retour'}</label>
            <Input type="date" value={date} min={incident.dateDebut} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={label}>Coût hors caisse (MRU)</label>
            <Input inputMode="numeric" value={cout} onChange={(e) => setCout(e.target.value)} placeholder="0" />
          </div>
        </div>
        <p className="text-[11px] text-slate-400">
          Payé par une caisse ? Laissez 0 et liez la dépense au {incident.vehiculeId ? 'véhicule' : 'matériel'} dans Caisses : elle est comptée automatiquement.
        </p>
        <div>
          <label className={label}>Notes</label>
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex gap-3 justify-end pt-2">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="success" onClick={submit} disabled={saving}>
            {saving ? 'Envoi…' : 'Enregistrer'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Historique d'un équipement : incidents + dépenses ──────────────────────
export function HistoriqueModal({ cible, onClose, onRetour }: { cible: Cible | null; onClose: () => void; onRetour: (i: EquipementIncident) => void }) {
  const incidents = useEquipementStore((s) => s.incidents);
  const supprimer = useEquipementStore((s) => s.supprimer);
  const operations = useCaisseStore((s) => s.operations);
  const equipes = useAppStore((s) => s.equipes);
  const { showToast } = useToast();
  if (!cible) return null;
  const id = cible.item.id;
  const mesIncidents = incidents.filter((i) => i.vehiculeId === id || i.materielId === id);
  const depenses = operations.filter((o) => depenseComptee(o) && (o.vehiculeId === id || o.materielId === id));
  const totalCaisse = depenses.reduce((s, o) => s + o.montant, 0);
  const totalHors = mesIncidents.reduce((s, i) => s + i.cout, 0);
  const nomEquipe = (tid: string | null) => equipes.find((e) => e.id === tid)?.name ?? 'Sans équipe';

  return (
    <Modal open onClose={onClose} title={`Historique — ${nomCible(cible)}`} size="lg">
      <div className="space-y-5">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-slate-50 p-2">
            <p className="text-lg font-black tabular-nums">{mru(totalCaisse + totalHors)}</p>
            <p className="text-[11px] text-slate-500">Total dépenses (MRU)</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2">
            <p className="text-lg font-black tabular-nums">{mesIncidents.length}</p>
            <p className="text-[11px] text-slate-500">Incidents</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2">
            <p className="text-lg font-black tabular-nums">{mesIncidents.reduce((s, i) => s + dureeJours(i), 0)}</p>
            <p className="text-[11px] text-slate-500">Jours indisponible</p>
          </div>
        </div>

        <section>
          <h3 className="text-sm font-bold text-slate-700 mb-2">Incidents</h3>
          {mesIncidents.length === 0 ? (
            <p className="text-xs text-slate-400">Aucun incident enregistré.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-400 uppercase">
                  <tr>
                    <th className="text-left py-1">Problème</th>
                    <th className="text-left py-1">Équipe</th>
                    <th className="text-left py-1">Du</th>
                    <th className="text-left py-1">Retour</th>
                    <th className="text-right py-1">Jours</th>
                    <th className="text-right py-1">Hors caisse</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {mesIncidents.map((i) => (
                    <tr key={i.id}>
                      <td className="py-1.5">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${INCIDENT_STYLES[i.type]}`}>{INCIDENT_LABELS[i.type]}</span>
                        {i.quantite > 1 && <span className="ml-1 text-slate-500">×{i.quantite}</span>}
                        {i.notes && <p className="text-slate-400 italic mt-0.5">{i.notes}</p>}
                      </td>
                      <td className="py-1.5">{nomEquipe(i.teamId)}</td>
                      <td className="py-1.5">{frDate(i.dateDebut)}</td>
                      <td className="py-1.5">
                        {i.dateFin ? (
                          <>
                            {frDate(i.dateFin)}
                            <p className="text-slate-400">{i.resolution ? RESOLUTION_LABELS[i.resolution] : ''}</p>
                          </>
                        ) : (
                          <BtnAction size="xs" ton="emerald" icon={Undo2} onClick={() => onRetour(i)}>
                            Enregistrer le retour
                          </BtnAction>
                        )}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{dureeJours(i)}</td>
                      <td className="py-1.5 text-right tabular-nums">{i.cout ? mru(i.cout) : '—'}</td>
                      <td className="py-1.5 text-right">
                        <BtnDelete
                          size="xs"
                          iconOnly
                          title="Supprimer cet incident"
                          onClick={async () => {
                            if (!confirm('Supprimer cet incident de l’historique ?')) return;
                            try {
                              await supprimer(i.id);
                            } catch (e) {
                              showToast(errMsg(e, 'Suppression impossible'), 'error');
                            }
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section>
          <h3 className="text-sm font-bold text-slate-700 mb-2">Dépenses de caisse liées (validées)</h3>
          {depenses.length === 0 ? (
            <p className="text-xs text-slate-400">Aucune dépense liée. Dans Caisses, choisissez ce {cible.kind === 'vehicule' ? 'véhicule' : 'matériel'} lors de la saisie d’une dépense.</p>
          ) : (
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-100">
                {depenses.map((o) => (
                  <tr key={o.id}>
                    <td className="py-1.5 whitespace-nowrap">{frDate(o.date)}</td>
                    <td className="py-1.5">
                      {o.libelle}
                      <span className="ml-1.5 text-[10px] font-semibold" style={{ color: catOf(o.categorie).color }}>
                        {catOf(o.categorie).label}
                      </span>
                    </td>
                    <td className="py-1.5 text-slate-500">{nomEquipe(o.teamId)}</td>
                    <td className="py-1.5 text-right font-bold tabular-nums">{mru(o.montant)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </Modal>
  );
}

// ─── Dépenses véhicules + matériel par équipe ───────────────────────────────
export function DepensesParEquipe() {
  const operations = useCaisseStore((s) => s.operations);
  const incidents = useEquipementStore((s) => s.incidents);
  const vehicles = useAppStore((s) => s.vehicles);
  const materiels = useAppStore((s) => s.materiels);
  const equipes = useAppStore((s) => s.equipes);
  const [periode, setPeriode] = useState(''); // '' = tout, 'YYYY' ou 'YYYY-MM'

  const mois = useMemo(() => {
    const set = new Set<string>();
    operations.forEach((o) => o.date && set.add(o.date.slice(0, 7)));
    incidents.forEach((i) => set.add((i.dateFin ?? i.dateDebut).slice(0, 7)));
    return [...set].sort().reverse();
  }, [operations, incidents]);

  const lignes = useMemo(() => {
    const dans = (d: string | null) => !periode || (d ?? '').startsWith(periode);
    type L = { vehicule: number; materiel: number; horsCaisse: number; incidents: number; jours: number };
    const parEquipe = new Map<string, L>();
    const get = (k: string | null) => {
      const key = k ?? '';
      if (!parEquipe.has(key)) parEquipe.set(key, { vehicule: 0, materiel: 0, horsCaisse: 0, incidents: 0, jours: 0 });
      return parEquipe.get(key)!;
    };
    for (const o of operations) {
      if (!depenseComptee(o) || !(o.vehiculeId || o.materielId || o.teamId) || !dans(o.date)) continue;
      const l = get(equipeDeDepense(o, vehicles, materiels, equipes));
      if (o.vehiculeId) l.vehicule += o.montant;
      else l.materiel += o.montant;
    }
    for (const i of incidents) {
      if (dans(i.dateDebut) || (i.dateFin && dans(i.dateFin))) {
        const l = get(i.teamId);
        l.incidents += 1;
        l.jours += dureeJours(i);
      }
      if (i.cout && dans(i.dateFin ?? i.dateDebut)) get(i.teamId).horsCaisse += i.cout;
    }
    return [...parEquipe.entries()]
      .map(([k, l]) => ({ nom: equipes.find((e) => e.id === k)?.name ?? 'Sans équipe / stock central', ...l, total: l.vehicule + l.materiel + l.horsCaisse }))
      .sort((a, b) => b.total - a.total);
  }, [operations, incidents, vehicles, materiels, equipes, periode]);

  const tot = lignes.reduce(
    (s, l) => ({ vehicule: s.vehicule + l.vehicule, materiel: s.materiel + l.materiel, horsCaisse: s.horsCaisse + l.horsCaisse, total: s.total + l.total }),
    { vehicule: 0, materiel: 0, horsCaisse: 0, total: 0 },
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2 flex-wrap w-full">
          <div>
            <h3 className="font-bold text-slate-800">Dépenses véhicules & matériel par équipe</h3>
            <p className="text-xs text-slate-400">Dépenses de caisse validées liées à un véhicule / matériel / équipe + coûts hors caisse des incidents</p>
          </div>
          <Select className="ml-auto" style={{ width: 'auto' }} value={periode} onChange={(e) => setPeriode(e.target.value)}>
            <option value="">Toute la période</option>
            {[...new Set(mois.map((m) => m.slice(0, 4)))].map((a) => (
              <option key={a} value={a}>
                Année {a}
              </option>
            ))}
            {mois.map((m) => (
              <option key={m} value={m}>
                {new Date(`${m}-01`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
              </option>
            ))}
          </Select>
        </div>
      </CardHeader>
      {lignes.length === 0 ? (
        <EmptyState icon="" text="Aucune dépense liée sur la période" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Équipe</th>
                <th className="px-3 py-2 text-right">Véhicules</th>
                <th className="px-3 py-2 text-right">Matériel & autres</th>
                <th className="px-3 py-2 text-right">Hors caisse</th>
                <th className="px-3 py-2 text-right">Total MRU</th>
                <th className="px-3 py-2 text-right">Incidents</th>
                <th className="px-3 py-2 text-right">Jours indispo.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lignes.map((l) => (
                <tr key={l.nom} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-semibold text-slate-800">{l.nom}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{mru(l.vehicule)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{mru(l.materiel)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{mru(l.horsCaisse)}</td>
                  <td className="px-3 py-2 text-right font-black tabular-nums">{mru(l.total)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{l.incidents}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{l.jours}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 font-bold">
              <tr>
                <td className="px-3 py-2">Total</td>
                <td className="px-3 py-2 text-right tabular-nums">{mru(tot.vehicule)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{mru(tot.materiel)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{mru(tot.horsCaisse)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{mru(tot.total)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}
