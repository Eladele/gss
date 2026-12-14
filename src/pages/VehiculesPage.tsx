import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { Card, CardHeader, Button, Modal, Select, Input, Textarea, EmptyState, StatCard, useToast, BtnEdit, BtnDelete, BtnAction } from '@/components/ui';
import type { EquipementIncident, Vehicle, VehicleStatut } from '@/types';
import { useCaisseStore } from '@/store/useCaisseStore';
import { useEquipementStore } from '@/store/useEquipementStore';
import { DepensesParEquipe, HistoriqueModal, IncidentModal, RetourModal, type Cible } from '@/components/equipements/Tracabilite';
import { INCIDENT_LABELS, dureeJours, frDate, incidentsOuverts, totauxParEquipement } from '@/utils/tracabilite';
import { mru } from '@/utils/caisse';
import { History, TriangleAlert, Undo2 } from 'lucide-react';

const STATUT_LABELS: Record<VehicleStatut, string> = {
  active: 'Active',
  reserve: 'Réserve',
  maintenance: 'Maintenance',
  hors_service: 'Hors service',
  disparu: 'Disparu',
};
const STATUT_STYLES: Record<VehicleStatut, string> = {
  active: 'bg-green-100 text-green-700',
  reserve: 'bg-amber-100 text-amber-700',
  maintenance: 'bg-red-100 text-red-700',
  hors_service: 'bg-slate-200 text-slate-700',
  disparu: 'bg-purple-100 text-purple-700',
};
const TYPE_ICONS: Record<string, string> = {
  L200: '',
  GANGO: '',
  EXPRESS: '',
  NISSAN: '',
};

function joursDepuis(iso?: string): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
}

export default function VehiculesPage() {
  const vehicles = useAppStore((s) => s.vehicles);
  const employees = useAppStore((s) => s.employees);
  const equipes = useAppStore((s) => s.equipes);
  const loadVehicles = useAppStore((s) => s.loadVehicles);
  const addVehicle = useAppStore((s) => s.addVehicle);
  const editVehicle = useAppStore((s) => s.editVehicle);
  const removeVehicle = useAppStore((s) => s.removeVehicle);
  const { showToast } = useToast();
  const operations = useCaisseStore((s) => s.operations);
  const incidents = useEquipementStore((s) => s.incidents);
  const loadIncidents = useEquipementStore((s) => s.load);

  useEffect(() => {
    loadVehicles();
    loadIncidents();
  }, []);

  const [signaler, setSignaler] = useState<Cible | null>(null);
  const [retour, setRetour] = useState<EquipementIncident | null>(null);
  const [historique, setHistorique] = useState<Cible | null>(null);
  const totaux = useMemo(() => totauxParEquipement(operations, incidents), [operations, incidents]);

  const [search, setSearch] = useState('');
  const [fStatut, setFStatut] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [form, setForm] = useState<Partial<Vehicle>>({ statut: 'active' });

  const filtered = useMemo(
    () =>
      vehicles.filter((v) => {
        if (fStatut && v.statut !== fStatut) return false;
        if (
          search &&
          !v.immatriculation.toLowerCase().includes(search.toLowerCase()) &&
          !v.type.toLowerCase().includes(search.toLowerCase()) &&
          !(v.equipeNom ?? '').toLowerCase().includes(search.toLowerCase())
        )
          return false;
        return true;
      }),
    [vehicles, search, fStatut],
  );

  const counts = useMemo(
    () => ({
      total: vehicles.length,
      active: vehicles.filter((v) => v.statut === 'active').length,
      reserve: vehicles.filter((v) => v.statut === 'reserve').length,
      maintenance: vehicles.filter((v) => v.statut === 'maintenance').length,
      horsService: vehicles.filter((v) => v.statut === 'hors_service' || v.statut === 'disparu').length,
      depenses: vehicles.reduce((s, v) => s + totaux.total(v.id), 0),
    }),
    [vehicles, totaux],
  );

  const openNew = () => {
    setEditing(null);
    setForm({ statut: 'active' });
    setModalOpen(true);
  };
  const openEdit = (v: Vehicle) => {
    setEditing(v);
    setForm(v);
    setModalOpen(true);
  };

  // Panne / hors service / disparu → incident daté ; retour à « active » avec incident ouvert → retour daté
  const changeStatut = (v: Vehicle, statut: VehicleStatut) => {
    if (statut === v.statut) return;
    const ouvert = incidentsOuverts(incidents, v.id)[0];
    if (statut === 'maintenance' || statut === 'hors_service' || statut === 'disparu') {
      setSignaler({ kind: 'vehicule', item: v });
      return;
    }
    if (ouvert) {
      setRetour(ouvert);
      return;
    }
    // fiche complète : updateVehicle réécrit aussi équipe et chauffeur
    editVehicle(v.id, { ...v, statut, statutDepuis: new Date().toISOString() });
  };

  const save = async () => {
    if (!form.type?.trim() || !form.immatriculation?.trim()) {
      showToast('Type et immatriculation sont obligatoires', 'error');
      return;
    }
    if (editing) {
      const statutChanged = form.statut !== editing.statut;
      await editVehicle(editing.id, statutChanged ? { ...form, statutDepuis: new Date().toISOString() } : form);
    } else {
      await addVehicle(form);
    }
    setModalOpen(false);
    showToast(editing ? 'Véhicule mis à jour ' : 'Véhicule ajouté ', 'success');
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Gestion du Parc Véhicules</h1>
          <p className="text-slate-400 text-sm">Affectation par équipe, statut, chauffeur — réservé à l'administration</p>
        </div>
        <Button icon="" onClick={openNew}>
          Nouveau Véhicule
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard value={counts.total} label="Total véhicules" icon="" accent="#1565C0" />
        <StatCard value={counts.active} label="Actifs" icon="" accent="#2E7D32" />
        <StatCard value={counts.reserve} label="En réserve" icon="" accent="#E9A93B" />
        <StatCard value={counts.maintenance} label="Maintenance" icon="" accent="#C62828" />
        <StatCard value={counts.horsService} label="Hors service / disparus" icon="" accent="#6A1B9A" />
        <StatCard value={mru(counts.depenses)} label="Dépenses (MRU)" icon="" accent="#A1442A" />
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 flex-wrap w-full">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 max-w-sm flex-1">
              <span className="text-slate-400"></span>
              <input
                className="bg-transparent text-sm focus:outline-none flex-1"
                placeholder="Type, immatriculation, équipe..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={fStatut} onChange={(e) => setFStatut(e.target.value)} style={{ width: 'auto' }}>
              <option value="">Tous statuts</option>
              <option value="active">Active</option>
              <option value="reserve">Réserve</option>
              <option value="maintenance">Maintenance</option>
              <option value="hors_service">Hors service</option>
              <option value="disparu">Disparu</option>
            </Select>
          </div>
        </CardHeader>

        {filtered.length === 0 ? (
          <EmptyState icon="" text="Aucun véhicule enregistré" />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 p-5">
            {filtered.map((v) => {
              const driver = employees.find((e) => e.id === v.chauffeurId);
              const ouvert = incidentsOuverts(incidents, v.id)[0];
              return (
                <div key={v.id} className="rounded-xl border border-slate-200 overflow-hidden hover:shadow-md transition-shadow bg-white">
                  <div className="p-4">
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-2.5">
                        <span className="text-2xl">{TYPE_ICONS[v.type] ?? ''}</span>
                        <div>
                          <p className="font-bold text-slate-800">{v.type}</p>
                          <p className="text-xs text-slate-400 font-mono">{v.immatriculation}</p>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${STATUT_STYLES[v.statut]}`}>
                        {STATUT_LABELS[v.statut]}
                      </span>
                    </div>
                    {ouvert ? (
                      <div className="mb-3 flex items-center justify-between gap-2 bg-red-50 border border-red-100 rounded-lg px-2.5 py-1.5 text-xs font-bold text-red-700">
                        <span>
                          {INCIDENT_LABELS[ouvert.type]} depuis le {frDate(ouvert.dateDebut)} · {dureeJours(ouvert)} j
                        </span>
                        <BtnAction size="xs" ton="emerald" icon={Undo2} className="shrink-0" onClick={() => setRetour(ouvert)}>
                          Retour
                        </BtnAction>
                      </div>
                    ) : (
                      v.statut === 'maintenance' && (
                        <div className="mb-3 flex items-center gap-1.5 bg-red-50 border border-red-100 rounded-lg px-2.5 py-1.5 text-xs font-bold text-red-700">
                          {joursDepuis(v.statutDepuis)} jour{joursDepuis(v.statutDepuis) > 1 ? 's' : ''} au garage
                        </div>
                      )
                    )}
                    <div className="mb-3">
                      <label className="text-[10px] font-semibold text-slate-400 block mb-1">Changer le statut</label>
                      <Select className="w-full" value={v.statut} onChange={(e) => changeStatut(v, e.target.value as VehicleStatut)}>
                        <option value="active">Active</option>
                        <option value="reserve">Réserve</option>
                        <option value="maintenance">Maintenance</option>
                        <option value="hors_service">Hors service</option>
                        <option value="disparu">Disparu</option>
                      </Select>
                    </div>
                    <div className="text-xs text-slate-500 space-y-1 mb-3">
                      <p>
                        <span className="text-slate-400">Équipe :</span> {v.equipeNom || '—'}
                      </p>
                      <p>
                        <span className="text-slate-400">Chauffeur :</span> {driver?.name || '—'}
                      </p>
                      <p>
                        <span className="text-slate-400">Dépenses :</span> <b className="tabular-nums">{mru(totaux.total(v.id))} MRU</b>
                      </p>
                      {v.notes && <p className="text-slate-400 italic">{v.notes}</p>}
                    </div>
                    <div className="flex gap-2 mb-2">
                      <BtnAction ton="slate" icon={History} className="flex-1 py-2" onClick={() => setHistorique({ kind: 'vehicule', item: v })}>
                        Historique
                      </BtnAction>
                      {ouvert ? (
                        <BtnAction ton="emerald" icon={Undo2} className="flex-1 py-2" onClick={() => setRetour(ouvert)}>
                          Retour
                        </BtnAction>
                      ) : (
                        <BtnAction ton="amber" icon={TriangleAlert} className="flex-1 py-2" onClick={() => setSignaler({ kind: 'vehicule', item: v })}>
                          Signaler
                        </BtnAction>
                      )}
                    </div>
                    <div className="flex gap-2 pt-2 border-t border-slate-100">
                      <BtnEdit
                        onClick={() => openEdit(v)}
                        className="flex-1 justify-center py-2"
                      />
                      <BtnDelete
                        onClick={() => {
                          if (confirm(`Supprimer le véhicule ${v.immatriculation} ?`)) removeVehicle(v.id);
                        }}
                        className="flex-1 justify-center py-2"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <DepensesParEquipe />

      {signaler && <IncidentModal key={signaler.item.id} cible={signaler} onClose={() => setSignaler(null)} />}
      {retour && <RetourModal key={retour.id} incident={retour} onClose={() => setRetour(null)} />}
      {historique && (
        <HistoriqueModal
          cible={{ ...historique, item: vehicles.find((x) => x.id === historique.item.id) ?? historique.item } as Cible}
          onClose={() => setHistorique(null)}
          onRetour={(i) => {
            setHistorique(null);
            setRetour(i);
          }}
        />
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? ` Modifier ${editing.immatriculation}` : ' Nouveau Véhicule'}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">Type / modèle *</label>
              <Input
                value={form.type ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
                placeholder="L200, GANGO, EXPRESS..."
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">Immatriculation *</label>
              <Input
                value={form.immatriculation ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, immatriculation: e.target.value }))}
                placeholder="0000AA00"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">Statut</label>
              <Select
                className="w-full"
                value={form.statut ?? 'active'}
                onChange={(e) => setForm((f) => ({ ...f, statut: e.target.value as VehicleStatut }))}
              >
                <option value="active">Active</option>
                <option value="reserve">Réserve</option>
                <option value="maintenance">Maintenance</option>
                <option value="hors_service">Hors service</option>
                <option value="disparu">Disparu</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">Équipe assignée</label>
              <Select
                className="w-full"
                value={form.equipeNom ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, equipeNom: e.target.value }))}
              >
                <option value="">— Aucune —</option>
                {equipes.map((eq) => (
                  <option key={eq.id} value={eq.name}>
                    {eq.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Chauffeur</label>
            <Select
              className="w-full"
              value={form.chauffeurId ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, chauffeurId: e.target.value || undefined }))}
            >
              <option value="">— Aucun —</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Notes</label>
            <Textarea rows={2} value={form.notes ?? ''} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button onClick={save}> Enregistrer</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
