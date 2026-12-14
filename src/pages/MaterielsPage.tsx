import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { Card, CardHeader, Button, Modal, Select, Input, Textarea, EmptyState, StatCard, useToast, BtnEdit, BtnDelete, BtnAction } from '@/components/ui';
import { MATERIEL_CATALOGUE, ETAT_MATERIEL_LABELS as ETAT_LABELS, ETAT_MATERIEL_STYLES as ETAT_STYLES } from '@/data';
import type { Materiel, EtatMateriel, EquipementIncident, TypeIncident } from '@/types';
import { useCaisseStore } from '@/store/useCaisseStore';
import { useEquipementStore } from '@/store/useEquipementStore';
import { DepensesParEquipe, HistoriqueModal, IncidentModal, RetourModal, type Cible } from '@/components/equipements/Tracabilite';
import { INCIDENT_LABELS, INCIDENT_STYLES, dureeJours, frDate, incidentsOuverts, totauxParEquipement } from '@/utils/tracabilite';
import { mru } from '@/utils/caisse';
import { ClipboardList, Columns3, History, Package, Receipt, TriangleAlert, Undo2 } from 'lucide-react';

// Colonnes de la liste : chacun choisit celles à afficher (mémorisé sur l'appareil)
type Colonne = 'code' | 'quantite' | 'etat' | 'equipe' | 'depenses' | 'notes' | 'actions';
const COLONNES: { id: Colonne; label: string }[] = [
  { id: 'code', label: 'Code' },
  { id: 'quantite', label: 'Quantité' },
  { id: 'etat', label: 'État' },
  { id: 'equipe', label: 'Équipe' },
  { id: 'depenses', label: 'Dépenses' },
  { id: 'notes', label: 'Notes' },
  { id: 'actions', label: 'Actions' },
];
const CLE_COLONNES = 'gss.materiels.colonnes';
function colonnesInitiales(): Colonne[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE_COLONNES) ?? 'null');
    if (Array.isArray(v)) return v.filter((c) => COLONNES.some((x) => x.id === c));
  } catch {
    // valeur illisible : colonnes par défaut
  }
  // téléphone : l'essentiel ; grand écran : tout
  return typeof window !== 'undefined' && window.innerWidth < 640
    ? ['quantite', 'etat', 'equipe', 'actions']
    : COLONNES.map((c) => c.id);
}

type Onglet = 'liste' | 'inventaire' | 'incidents' | 'depenses';
const ETAT_INCIDENT: Partial<Record<EtatMateriel, TypeIncident>> = { a_reparer: 'reparation', hors_service: 'hors_service', disparu: 'disparu' };

/** Pièces indisponibles d'une ligne, par type : incidents ouverts, sinon l'état de la ligne (fiches saisies avant le suivi) */
function indispoLigne(m: Materiel, incidents: EquipementIncident[]): Record<TypeIncident, number> {
  const r: Record<TypeIncident, number> = { reparation: 0, hors_service: 0, disparu: 0 };
  const ouverts = incidentsOuverts(incidents, m.id);
  if (ouverts.length) ouverts.forEach((i) => (r[i.type] += i.quantite));
  else if (ETAT_INCIDENT[m.etat]) r[ETAT_INCIDENT[m.etat]!] = m.quantite;
  return r;
}
const cleNom = (n: string) => n.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export default function MaterielsPage() {
  const materiels = useAppStore((s) => s.materiels);
  const equipes = useAppStore((s) => s.equipes);
  const loadMateriels = useAppStore((s) => s.loadMateriels);
  const addMateriel = useAppStore((s) => s.addMateriel);
  const editMateriel = useAppStore((s) => s.editMateriel);
  const removeMateriel = useAppStore((s) => s.removeMateriel);
  const { showToast } = useToast();
  const operations = useCaisseStore((s) => s.operations);
  const incidents = useEquipementStore((s) => s.incidents);
  const loadIncidents = useEquipementStore((s) => s.load);

  useEffect(() => {
    loadMateriels();
    loadIncidents();
  }, []);

  const [onglet, setOnglet] = useState<Onglet>('liste');
  const [signaler, setSignaler] = useState<Cible | null>(null);
  const [retour, setRetour] = useState<EquipementIncident | null>(null);
  const [historique, setHistorique] = useState<Cible | null>(null);
  const [fIncident, setFIncident] = useState<'ouverts' | 'tous'>('ouverts');
  const [colonnes, setColonnes] = useState<Colonne[]>(colonnesInitiales);
  const [choixColonnes, setChoixColonnes] = useState(false);
  const voir = (c: Colonne) => colonnes.includes(c);
  const basculerColonne = (c: Colonne) =>
    setColonnes((prev) => {
      const next = prev.includes(c) ? prev.filter((x) => x !== c) : COLONNES.map((x) => x.id).filter((x) => x === c || prev.includes(x));
      localStorage.setItem(CLE_COLONNES, JSON.stringify(next));
      return next;
    });
  const totaux = useMemo(() => totauxParEquipement(operations, incidents), [operations, incidents]);

  // Inventaire : total de chaque matériel, réparti entre stock central (sans équipe) et équipes
  const inventaire = useMemo(() => {
    const groupes = new Map<
      string,
      { nom: string; total: number; stock: number; equipes: number; nbEquipes: Set<string>; reparation: number; hors_service: number; disparu: number; depenses: number }
    >();
    for (const m of materiels) {
      const k = cleNom(m.nom);
      if (!groupes.has(k))
        groupes.set(k, { nom: m.nom.trim(), total: 0, stock: 0, equipes: 0, nbEquipes: new Set(), reparation: 0, hors_service: 0, disparu: 0, depenses: 0 });
      const g = groupes.get(k)!;
      g.total += m.quantite;
      if (m.equipeNom) {
        g.equipes += m.quantite;
        g.nbEquipes.add(m.equipeNom);
      } else g.stock += m.quantite;
      const ind = indispoLigne(m, incidents);
      g.reparation += ind.reparation;
      g.hors_service += ind.hors_service;
      g.disparu += ind.disparu;
      g.depenses += totaux.total(m.id);
    }
    return [...groupes.values()]
      .map((g) => ({ ...g, disponible: Math.max(0, g.total - g.reparation - g.hors_service - g.disparu) }))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  }, [materiels, incidents, totaux]);

  const listeIncidents = useMemo(
    () => incidents.filter((i) => i.materielId && (fIncident === 'tous' || !i.dateFin)),
    [incidents, fIncident],
  );

  const [search, setSearch] = useState('');
  const [fEquipe, setFEquipe] = useState('');
  const [fEtat, setFEtat] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Materiel | null>(null);
  const [form, setForm] = useState<Partial<Materiel>>({ etat: 'bon', quantite: 1 });

  const filtered = useMemo(
    () =>
      materiels.filter((m) => {
        if (fEquipe && (m.equipeNom ?? '') !== fEquipe) return false;
        if (fEtat && m.etat !== fEtat) return false;
        if (
          search &&
          !m.nom.toLowerCase().includes(search.toLowerCase()) &&
          !(m.equipeNom ?? '').toLowerCase().includes(search.toLowerCase()) &&
          !(m.code ?? '').toLowerCase().includes(search.toLowerCase())
        )
          return false;
        return true;
      }),
    [materiels, search, fEquipe, fEtat],
  );

  const counts = useMemo(
    () => ({
      total: inventaire.reduce((s, g) => s + g.total, 0),
      stock: inventaire.reduce((s, g) => s + g.stock, 0),
      equipes: inventaire.reduce((s, g) => s + g.equipes, 0),
      aReparer: inventaire.reduce((s, g) => s + g.reparation, 0),
      horsService: inventaire.reduce((s, g) => s + g.hors_service + g.disparu, 0),
      depenses: inventaire.reduce((s, g) => s + g.depenses, 0),
    }),
    [inventaire],
  );

  const openNew = () => {
    setEditing(null);
    setForm({ etat: 'bon', quantite: 1 });
    setModalOpen(true);
  };
  const openEdit = (m: Materiel) => {
    setEditing(m);
    setForm(m);
    setModalOpen(true);
  };

  const save = async () => {
    if (!form.nom?.trim()) {
      showToast('Le nom du matériel est obligatoire', 'error');
      return;
    }
    if (editing) await editMateriel(editing.id, form);
    else await addMateriel(form);
    setModalOpen(false);
    showToast(editing ? 'Matériel mis à jour' : 'Matériel ajouté', 'success');
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Matériel & Outillage des Équipes</h1>
          <p className="text-slate-400 text-sm">
            Suivi du matériel (marteau, pince, cliveuse, source laser, grimpette, power mètre, tournevis...) et de son état
          </p>
        </div>
        <Button onClick={openNew}>Nouveau Matériel</Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard value={counts.total} label="Quantité totale" icon="" accent="#1565C0" />
        <StatCard value={counts.stock} label="Stock central (sans équipe)" icon="" accent="#37474F" />
        <StatCard value={counts.equipes} label="Dans les équipes" icon="" accent="#2E7D32" />
        <StatCard value={counts.aReparer} label="À réparer" icon="" accent="#E9A93B" />
        <StatCard value={counts.horsService} label="Hors service / disparus" icon="" accent="#C62828" />
        <StatCard value={mru(counts.depenses)} label="Dépenses (MRU)" icon="" accent="#6A1B9A" />
      </div>

      <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
        {(
          [
            ['liste', 'Liste par équipe', ClipboardList, 0],
            ['inventaire', 'Total par matériel', Package, 0],
            ['incidents', 'Incidents', TriangleAlert, incidents.filter((i) => i.materielId && !i.dateFin).length],
            ['depenses', 'Dépenses par équipe', Receipt, 0],
          ] as [Onglet, string, typeof Package, number][]
        ).map(([id, lib, Icon, badge]) => (
          <button
            key={id}
            type="button"
            onClick={() => setOnglet(id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${onglet === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            <Icon className="w-3.5 h-3.5" />
            {lib}
            {badge > 0 && <span className="min-w-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] leading-[18px] text-center">{badge}</span>}
          </button>
        ))}
      </div>

      {onglet === 'inventaire' && (
        <Card>
          <CardHeader>
            <div>
              <h3 className="font-bold text-slate-800">Total de chaque matériel</h3>
              <p className="text-xs text-slate-400">Stock central = matériel sans équipe · Disponible = total − à réparer − hors service − disparu</p>
            </div>
          </CardHeader>
          {inventaire.length === 0 ? (
            <EmptyState icon="" text="Aucun matériel enregistré" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Matériel</th>
                    <th className="px-3 py-2 text-right">Total</th>
                    <th className="px-3 py-2 text-right">Stock central</th>
                    <th className="px-3 py-2 text-right">En équipes</th>
                    <th className="px-3 py-2 text-right">Disponible</th>
                    <th className="px-3 py-2 text-right">À réparer</th>
                    <th className="px-3 py-2 text-right">Hors service</th>
                    <th className="px-3 py-2 text-right">Disparu</th>
                    <th className="px-3 py-2 text-right">Dépenses MRU</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventaire.map((g) => (
                    <tr key={g.nom} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-semibold text-slate-800">{g.nom}</td>
                      <td className="px-3 py-2 text-right font-black tabular-nums">{g.total}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{g.stock}</td>
                      <td className="px-3 py-2 text-right tabular-nums" title={[...g.nbEquipes].join(', ')}>
                        {g.equipes}
                        {g.nbEquipes.size > 0 && <span className="text-[11px] text-slate-400"> ({g.nbEquipes.size} éq.)</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-green-700 font-bold">{g.disponible}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-amber-700">{g.reparation || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-red-700">{g.hors_service || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-purple-700">{g.disparu || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{g.depenses ? mru(g.depenses) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {onglet === 'incidents' && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2 flex-wrap w-full">
              <h3 className="font-bold text-slate-800">Matériel à réparer, hors service ou disparu</h3>
              <Select className="ml-auto" style={{ width: 'auto' }} value={fIncident} onChange={(e) => setFIncident(e.target.value as 'ouverts' | 'tous')}>
                <option value="ouverts">En cours</option>
                <option value="tous">Tout l’historique</option>
              </Select>
            </div>
          </CardHeader>
          {listeIncidents.length === 0 ? (
            <EmptyState icon="" text="Aucun incident" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Matériel</th>
                    <th className="px-3 py-2 text-left">Problème</th>
                    <th className="px-3 py-2 text-left">Équipe</th>
                    <th className="px-3 py-2 text-left">Depuis</th>
                    <th className="px-3 py-2 text-left">Retour / achat</th>
                    <th className="px-3 py-2 text-right">Jours</th>
                    <th className="px-3 py-2 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listeIncidents.map((i) => {
                    const m = materiels.find((x) => x.id === i.materielId);
                    return (
                      <tr key={i.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-semibold text-slate-800">
                          {m?.nom ?? '—'}
                          {m?.code && <span className="ml-1 font-mono text-xs text-slate-400">{m.code}</span>}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${INCIDENT_STYLES[i.type]}`}>{INCIDENT_LABELS[i.type]}</span>
                          {i.quantite > 1 && <span className="ml-1 text-xs text-slate-500">×{i.quantite}</span>}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{equipes.find((e) => e.id === i.teamId)?.name ?? 'Stock central'}</td>
                        <td className="px-3 py-2">{frDate(i.dateDebut)}</td>
                        <td className="px-3 py-2">{i.dateFin ? frDate(i.dateFin) : <span className="text-red-700 font-semibold">En cours</span>}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{dureeJours(i)}</td>
                        <td className="px-3 py-2 text-right">
                          {!i.dateFin && (
                            <BtnAction size="xs" ton="emerald" icon={Undo2} onClick={() => setRetour(i)}>
                              Retour
                            </BtnAction>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {onglet === 'depenses' && <DepensesParEquipe />}

      {onglet === 'liste' && (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 flex-wrap w-full">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 max-w-sm flex-1">
              <input
                className="bg-transparent text-sm focus:outline-none flex-1"
                placeholder="Code, matériel, équipe..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={fEquipe} onChange={(e) => setFEquipe(e.target.value)} style={{ width: 'auto' }}>
              <option value="">Toutes équipes</option>
              {equipes.map((eq) => (
                <option key={eq.id} value={eq.name}>
                  {eq.name}
                </option>
              ))}
            </Select>
            <Select value={fEtat} onChange={(e) => setFEtat(e.target.value)} style={{ width: 'auto' }}>
              <option value="">Tous états</option>
              <option value="neuf">Neuf</option>
              <option value="bon">Bon état</option>
              <option value="a_reparer">À réparer</option>
              <option value="hors_service">Hors service</option>
              <option value="disparu">Disparu</option>
            </Select>
            <span className="text-xs text-slate-400 ml-auto">{filtered.length} matériel(s)</span>
            <BtnAction size="sm" ton={choixColonnes ? 'indigo' : 'slate'} icon={Columns3} onClick={() => setChoixColonnes((o) => !o)} aria-expanded={choixColonnes}>
              Colonnes
            </BtnAction>
          </div>
          {choixColonnes && (
            <div className="w-full mt-3 pt-3 border-t border-slate-100">
              <p className="text-[11px] text-slate-400 mb-2">Champs affichés (le nom du matériel est toujours visible) :</p>
              <div className="flex flex-wrap gap-1.5">
                {COLONNES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={voir(c.id)}
                    onClick={() => basculerColonne(c.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all active:scale-95 ${voir(c.id) ? 'bg-indigo-50 border-indigo-300 text-indigo-700' : 'bg-white border-slate-200 text-slate-400'}`}
                  >
                    <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] ${voir(c.id) ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300'}`}>
                      {voir(c.id) ? '✓' : ''}
                    </span>
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </CardHeader>

        {filtered.length === 0 ? (
          <EmptyState icon="" text="Aucun matériel enregistré" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                <tr>
                  {voir('code') && <th className="px-3 py-2 text-left">Code</th>}
                  <th className="px-3 py-2 text-left">Matériel</th>
                  {voir('quantite') && <th className="px-3 py-2 text-center">Qté</th>}
                  {voir('etat') && <th className="px-3 py-2 text-left">État</th>}
                  {voir('equipe') && <th className="px-3 py-2 text-left">Équipe</th>}
                  {voir('depenses') && <th className="px-3 py-2 text-right">Dépenses</th>}
                  {voir('notes') && <th className="px-3 py-2 text-left">Notes</th>}
                  {voir('actions') && <th className="px-3 py-2 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((m) => {
                  const ouverts = incidentsOuverts(incidents, m.id);
                  const indispo = ouverts.reduce((s, i) => s + i.quantite, 0);
                  return (
                  <tr key={m.id} className="hover:bg-slate-50">
                    {voir('code') && <td className="px-3 py-2 font-mono text-xs text-slate-500">{m.code || '—'}</td>}
                    <td className="px-3 py-2 font-semibold text-slate-800">
                      {m.nom}
                      {!voir('code') && m.code && <span className="block font-mono text-[10px] font-normal text-slate-400">{m.code}</span>}
                    </td>
                    {voir('quantite') && <td className="px-3 py-2 text-center">
                      {m.quantite}
                      {indispo > 0 && indispo < m.quantite && <p className="text-[10px] text-red-600">{indispo} indispo.</p>}
                    </td>}
                    {voir('etat') && <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${ETAT_STYLES[m.etat]}`}>
                        {ETAT_LABELS[m.etat]}
                      </span>
                      {ouverts.map((i) => (
                        <button
                          key={i.id}
                          type="button"
                          onClick={() => setRetour(i)}
                          title="Enregistrer le retour"
                          className={`mt-1 flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border border-transparent hover:border-current transition-colors ${INCIDENT_STYLES[i.type]}`}
                        >
                          <Undo2 className="w-3 h-3" />
                          {INCIDENT_LABELS[i.type]}
                          {i.quantite > 1 ? ` ×${i.quantite}` : ''} · {dureeJours(i)} j
                        </button>
                      ))}
                    </td>}
                    {voir('equipe') && <td className="px-3 py-2 text-slate-600">{m.equipeNom || '— Stock central —'}</td>}
                    {voir('depenses') && <td className="px-3 py-2 text-right tabular-nums text-xs">{totaux.total(m.id) ? mru(totaux.total(m.id)) : '—'}</td>}
                    {voir('notes') && (
                      <td className="px-3 py-2 text-xs text-slate-400 italic max-w-xs truncate" title={m.notes}>
                        {m.notes || '—'}
                      </td>
                    )}
                    {voir('actions') && <td className="px-3 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        <BtnAction size="xs" ton="slate" icon={History} title="Historique" onClick={() => setHistorique({ kind: 'materiel', item: m })} />
                        {indispo < m.quantite && (
                          <BtnAction size="xs" ton="amber" icon={TriangleAlert} title="Signaler (réparation, hors service, disparu)" onClick={() => setSignaler({ kind: 'materiel', item: m })} />
                        )}
                        <BtnEdit size="xs" iconOnly title="Modifier" onClick={() => openEdit(m)} />
                        <BtnDelete
                          size="xs"
                          iconOnly
                          title="Supprimer"
                          onClick={() => {
                            if (confirm(`Supprimer ${m.nom} ?`)) removeMateriel(m.id);
                          }}
                        />
                      </div>
                    </td>}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      )}

      {signaler && <IncidentModal key={signaler.item.id} cible={signaler} onClose={() => setSignaler(null)} />}
      {retour && <RetourModal key={retour.id} incident={retour} onClose={() => setRetour(null)} />}
      {historique && (
        <HistoriqueModal
          cible={{ kind: 'materiel', item: materiels.find((x) => x.id === historique.item.id) ?? (historique.item as Materiel) }}
          onClose={() => setHistorique(null)}
          onRetour={(i) => {
            setHistorique(null);
            setRetour(i);
          }}
        />
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Modifier ${editing.nom}` : 'Nouveau Matériel'}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">Code (inventaire)</label>
              <Input
                value={form.code ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                placeholder="Ex: MAT-001"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-1.5">Quantité</label>
              <Input
                type="number"
                min={0}
                value={form.quantite ?? 1}
                onChange={(e) => setForm((f) => ({ ...f, quantite: parseInt(e.target.value) || 0 }))}
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Nom du matériel *</label>
            <Input
              list="materiel-catalogue"
              value={form.nom ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, nom: e.target.value }))}
              placeholder="Marteau, Pince, Cliveuse fibre optique..."
            />
            <datalist id="materiel-catalogue">
              {MATERIEL_CATALOGUE.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">État</label>
            <Select
              className="w-full"
              value={form.etat ?? 'bon'}
              onChange={(e) => setForm((f) => ({ ...f, etat: e.target.value as EtatMateriel }))}
            >
              <option value="neuf">Neuf</option>
              <option value="bon">Bon état</option>
              <option value="a_reparer">À réparer</option>
              <option value="hors_service">Hors service</option>
              <option value="disparu">Disparu</option>
            </Select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Équipe assignée</label>
            <Select
              className="w-full"
              value={form.equipeNom ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, equipeNom: e.target.value || undefined }))}
            >
              <option value="">— Stock central —</option>
              {equipes.map((eq) => (
                <option key={eq.id} value={eq.name}>
                  {eq.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Notes</label>
            <Textarea
              rows={2}
              value={form.notes ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Ex: 2 bon, 1 neuf..."
            />
          </div>
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button onClick={save}>Enregistrer</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
