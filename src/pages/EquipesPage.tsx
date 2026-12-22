import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { memeVille, usePerimetre, villeEquipe } from '@/hooks/usePerimetre';
import { ZoneChip, EmptyState, Modal, Button, Input, BtnEdit, BtnDelete, useToast } from '@/components/ui';
import { ETAT_MATERIEL_LABELS, ETAT_MATERIEL_STYLES } from '@/data';
import { fetchComptesEquipes } from '@/lib/supabaseService';
import type { CompteEquipe, Employee, Equipe } from '@/types';

const VILLES = ['Nouakchott', 'Kaédi', 'Rosso', 'Nouadhibou'];

/** Membres d'une équipe : employees.team_id (à défaut, ancien rapprochement par le nom) */
function membresDe(eq: Equipe, employees: Employee[]): Employee[] {
  const nom = eq.name.trim().toLowerCase();
  return employees.filter((e) => (e.teamId !== undefined ? e.teamId === eq.id : (e.equipeNom ?? '').trim().toLowerCase() === nom));
}

/** Employé dont le poste est « Chef d'équipe » (ou contient « chef ») */
const estChef = (e: Employee) => /chef/i.test(e.poste ?? '');

function EquipeFormModal({
  open,
  onClose,
  editing,
  villeImposee,
  comptes,
}: {
  open: boolean;
  onClose: () => void;
  editing: Equipe | null;
  villeImposee?: string;
  comptes: CompteEquipe[];
}) {
  const addEquipe = useAppStore((s) => s.addEquipe);
  const editEquipe = useAppStore((s) => s.editEquipe);
  const equipes = useAppStore((s) => s.equipes);
  const [name, setName] = useState('');
  const employees = useAppStore((s) => s.employees);
  const [chefId, setChefId] = useState<string>('');
  const [creerCompte, setCreerCompte] = useState(true);
  const [color, setColor] = useState('#1565C0');
  const [ville, setVille] = useState('Nouakchott');
  const [loading, setLoading] = useState(false);

  // ouverture, autre équipe à modifier ou ville imposée changée : on remplit le formulaire
  const [prec, setPrec] = useState<{ editing: Equipe | null; open: boolean; villeImposee?: string } | null>(null);
  if (!prec || prec.editing !== editing || prec.open !== open || prec.villeImposee !== villeImposee) {
    setPrec({ editing, open, villeImposee });
    if (editing) {
      setName(editing.name);
      setChefId(editing.chefId ?? '');
      setColor(editing.color);
      setVille(villeImposee ?? editing.ville ?? 'Nouakchott');
    } else {
      setName('');
      setChefId('');
      setCreerCompte(true);
      setColor('#1565C0');
      setVille(villeImposee ?? 'Nouakchott');
    }
  }

  // chef : employé actif, parmi les membres de l'équipe et les « Chef d'équipe » du module Employés
  const membres = editing ? membresDe(editing, employees) : [];
  const idsMembres = new Set(membres.map((m) => m.id));
  const autresChefs = employees
    .filter((e) => e.actif && estChef(e) && !idsMembres.has(e.id))
    .filter((e) => !villeImposee || !e.ville || memeVille(e.ville, villeImposee))
    .sort((a, b) => a.name.localeCompare(b.name));
  const chef = employees.find((e) => e.id === chefId) ?? null;
  const chefAilleurs = chef && chef.teamId && chef.teamId !== editing?.id ? equipes.find((q) => q.id === chef.teamId) : undefined;
  const chefADejaCompte = !!chef && comptes.some((c) => c.employeeId === chef.id || (c.role === 'chef' && c.name.trim().toLowerCase() === chef.name.trim().toLowerCase()));

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setLoading(true);
    try {
      const champs = { name: name.trim(), chefId: chef?.id ?? null, leader: chef?.name ?? '', color, ville: ville as Equipe['ville'] };
      if (editing) await editEquipe(editing.id, champs);
      else await addEquipe({ ...champs, zones: [] }, { creerCompte: !!chef && creerCompte && !chefADejaCompte });
      onClose();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Échec de l'enregistrement");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? ` Modifier ${editing.name}` : ' Créer une Équipe'}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="text-xs font-semibold text-slate-500 block mb-1.5">Nom de l'équipe</label>
          <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Equipe Alpha" />
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-500 block mb-1.5">Chef d'équipe</label>
          <select
            value={chefId}
            onChange={(e) => setChefId(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
          >
            <option value="">— Aucun chef pour l'instant —</option>
            {membres.length > 0 && (
              <optgroup label="Éléments de l'équipe">
                {membres.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.poste ? ` · ${m.poste}` : ''}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Chefs d'équipe (module Employés)">
              {autresChefs.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.ville ? ` · ${m.ville}` : ''}
                  {m.equipeNom ? ` · ${m.equipeNom}` : ' · sans équipe'}
                </option>
              ))}
            </optgroup>
          </select>
          {autresChefs.length === 0 && membres.length === 0 && (
            <p className="text-[10px] text-amber-600 mt-1">Aucun employé « Chef d'équipe » : renseignez ce poste sur sa fiche dans le module Employés.</p>
          )}
          {chefAilleurs && (
            <p className="text-[10px] text-amber-600 mt-1">
              {chef?.name} quittera l'équipe « {chefAilleurs.name} »{chefAilleurs.chefId === chef?.id ? ' et n’en sera plus le chef' : ''}.
            </p>
          )}
          {!editing && chef && (
            chefADejaCompte ? (
              <p className="text-[10px] text-slate-400 mt-1">{chef.name} a déjà un compte : aucun nouveau compte ne sera créé.</p>
            ) : (
              <label className="flex items-center gap-1.5 text-[11px] text-slate-600 mt-1.5 cursor-pointer">
                <input type="checkbox" checked={creerCompte} onChange={(e) => setCreerCompte(e.target.checked)} />
                Créer un compte de connexion pour {chef.name} (mot de passe temporaire affiché une fois)
              </label>
            )
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Ville</label>
            <select
              value={ville}
              onChange={(e) => setVille(e.target.value)}
              disabled={!!villeImposee}
              title={villeImposee ? `Superviseur régional : équipes de ${villeImposee} seulement` : undefined}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
            >
              {VILLES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1.5">Couleur</label>
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="w-full h-[38px] p-1 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer"
            />
          </div>
        </div>
        <p className="text-[10px] text-slate-400">
          Les éléments s'ajoutent depuis la carte de l'équipe (bouton « Ajouter des éléments ») ou la fiche de chaque employé ; le
          matériel assigné vient du module "Matériel".
        </p>
        <div className="flex gap-3 justify-end pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={loading}>
            {loading ? '...' : editing ? ' Enregistrer' : "Créer l'équipe"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AjouterElementsModal({
  equipe,
  onClose,
  villeImposee,
  comptes,
}: {
  equipe: Equipe | null;
  onClose: () => void;
  villeImposee?: string;
  comptes: CompteEquipe[];
}) {
  const employees = useAppStore((s) => s.employees);
  const equipes = useAppStore((s) => s.equipes);
  const affecterEmployes = useAppStore((s) => s.affecterEmployes);
  const { showToast } = useToast();
  const [recherche, setRecherche] = useState('');
  const [choisis, setChoisis] = useState<Set<string>>(new Set());
  const [sansEquipeSeul, setSansEquipeSeul] = useState(false);
  const [loading, setLoading] = useState(false);

  const [prec, setPrec] = useState<Equipe | null>(null);
  if (prec !== equipe) {
    setPrec(equipe);
    setRecherche('');
    setChoisis(new Set());
    setSansEquipeSeul(false);
  }

  const candidats = useMemo(() => {
    if (!equipe) return [];
    const q = recherche.trim().toLowerCase();
    return employees
      .filter((e) => e.actif && e.teamId !== equipe.id)
      .filter((e) => !villeImposee || !e.ville || memeVille(e.ville, villeImposee))
      .filter((e) => !sansEquipeSeul || !e.teamId)
      .filter((e) => !q || e.name.toLowerCase().includes(q) || (e.mle ?? '').toLowerCase().includes(q) || (e.poste ?? '').toLowerCase().includes(q))
      .sort((a, b) => Number(!!a.teamId) - Number(!!b.teamId) || a.name.localeCompare(b.name));
  }, [employees, equipe, recherche, villeImposee, sansEquipeSeul]);

  if (!equipe) return null;

  const basculer = (id: string) =>
    setChoisis((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const deplaces = candidats.filter((e) => choisis.has(e.id) && e.teamId);
  const chefsDeplaces = deplaces.filter((e) => equipes.some((q) => q.chefId === e.id));

  const valider = async () => {
    if (choisis.size === 0) return;
    if (chefsDeplaces.length > 0 && !confirm(`${chefsDeplaces.map((e) => e.name).join(', ')} ne sera plus chef de son équipe actuelle. Continuer ?`)) return;
    setLoading(true);
    try {
      await affecterEmployes([...choisis], equipe.id);
      showToast(`${choisis.size} élément(s) ajouté(s) à ${equipe.name}`, 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Échec de l'ajout", 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Ajouter des éléments · ${equipe.name}`} size="lg">
      <div className="space-y-3">
        <div className="flex gap-2 items-center flex-wrap">
          <div className="flex-1 min-w-[200px]">
            <Input autoFocus value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Rechercher (nom, matricule, poste)…" />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
            <input type="checkbox" checked={sansEquipeSeul} onChange={(e) => setSansEquipeSeul(e.target.checked)} />
            Sans équipe seulement
          </label>
        </div>
        <div className="max-h-[50vh] overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
          {candidats.length === 0 ? (
            <p className="text-xs text-slate-400 italic p-3">Aucun employé actif à ajouter.</p>
          ) : (
            candidats.map((e) => {
              const aCompte = comptes.some((c) => c.employeeId === e.id);
              return (
                <label key={e.id} className={`flex items-center gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50 ${choisis.has(e.id) ? 'bg-blue-50' : ''}`}>
                  <input type="checkbox" checked={choisis.has(e.id)} onChange={() => basculer(e.id)} />
                  <span className="font-medium text-slate-700">{e.name}</span>
                  <span className="text-slate-400">
                    {e.poste || 'technicien'} · {e.ville || '—'}
                  </span>
                  {aCompte && <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-semibold">compte</span>}
                  <span className={`ml-auto text-[10px] font-semibold ${e.teamId ? 'text-amber-600' : 'text-slate-400'}`}>
                    {e.teamId ? `actuellement : ${e.equipeNom || 'autre équipe'}` : 'sans équipe'}
                  </span>
                </label>
              );
            })
          )}
        </div>
        {deplaces.length > 0 && (
          <p className="text-[11px] text-amber-600">
            {deplaces.length} élément(s) quitteront leur équipe actuelle (un employé n'appartient qu'à une seule équipe).
          </p>
        )}
        <div className="flex gap-3 justify-end pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="button" disabled={loading || choisis.size === 0} onClick={valider}>
            {loading ? '...' : `Ajouter ${choisis.size || ''}`.trim()}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export default function EquipesPage() {
  // superviseur régional : seulement les équipes de sa ville
  const { visibles: equipes, ville: villePerimetre } = usePerimetre();
  const vehicles = useAppStore((s) => s.vehicles);
  const employees = useAppStore((s) => s.employees);
  const materiels = useAppStore((s) => s.materiels);
  const loading = useAppStore((s) => s.loading);
  const user = useAppStore((s) => s.user);
  const removeEquipe = useAppStore((s) => s.removeEquipe);
  const loadVehicles = useAppStore((s) => s.loadVehicles);
  const loadEmployees = useAppStore((s) => s.loadEmployees);
  const loadMateriels = useAppStore((s) => s.loadMateriels);
  const affecterEmployes = useAppStore((s) => s.affecterEmployes);
  const { showToast } = useToast();
  const [comptes, setComptes] = useState<CompteEquipe[]>([]);
  const [ajoutPour, setAjoutPour] = useState<Equipe | null>(null);

  useEffect(() => {
    if (vehicles.length === 0) loadVehicles();
    if (employees.length === 0) loadEmployees();
    if (materiels.length === 0) loadMateriels();
    fetchComptesEquipes().then(setComptes);
  }, []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Equipe | null>(null);

  const canManage = user?.role === 'superviseur' || user?.role === 'admin';
  const canDelete = user?.role === 'admin';
  // superviseur : partie technique seulement, pas les informations RH (matricule)
  const voitRh = user?.role === 'admin';

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };
  const openEdit = (eq: Equipe) => {
    setEditing(eq);
    setModalOpen(true);
  };
  const retirer = async (eq: Equipe, emp: Employee) => {
    if (!confirm(`Retirer ${emp.name} de l'équipe ${eq.name} ?${emp.id === eq.chefId ? "\nIl/elle ne sera plus chef d'équipe." : ''}`)) return;
    try {
      await affecterEmployes([emp.id], null);
      showToast(`${emp.name} retiré(e) de ${eq.name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Échec du retrait', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400">
        <span className="text-3xl animate-spin"></span>
        <span className="ml-3">Chargement des équipes...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex justify-between items-end flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Gestion des Équipes</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            {equipes.length} équipes
          </p>
        </div>
        {canManage && (
          <Button icon="" onClick={openNew}>
            Créer une Équipe
          </Button>
        )}
      </div>

      {equipes.length === 0 ? (
        <EmptyState icon="" text="Aucune équipe trouvée. Vérifiez que les équipes sont bien configurées." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {equipes.map((eq) => {
            const vehicle = vehicles.find((v) => (v.equipeNom ?? '').toLowerCase() === eq.name.toLowerCase());

            // Relation Équipe ↔ Employés : employees.team_id
            const members = membresDe(eq, employees);
            // chef = employé désigné sur l'équipe (teams.chef_id, toujours membre), sinon le poste « Chef d'équipe »
            const chef =
              members.find((e) => e.id === eq.chefId) ??
              members.find((e) => (e.poste ?? '').toLowerCase().includes('chef')) ??
              null;
            const aCompte = (id: string) => comptes.some((c) => c.employeeId === id);
            const techniciens = members.filter((e) => e.id !== chef?.id);

            // Relation réelle Équipe ↔ Matériel, basée sur materiels.equipeNom
            const eqMateriels = materiels.filter((m) => (m.equipeNom ?? '').trim().toLowerCase() === eq.name.trim().toLowerCase());

            return (
              <div
                key={eq.id}
                className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden hover:shadow-md transition-shadow"
              >
                <div className="h-1.5" style={{ background: eq.color }} />
                <div className="p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div
                      className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold text-lg shadow-sm"
                      style={{ background: eq.color }}
                    >
                      {eq.name[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-slate-800 capitalize truncate">{eq.name}</div>
                      <div className="text-xs text-slate-400">
                        {chef ? chef.name : eq.leader} (Chef) · {villeEquipe(eq)}
                        {!chef && <span className="text-amber-500"> · à confirmer (aucun employé "Chef d'équipe" trouvé)</span>}
                      </div>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex gap-2 mb-4">
                      <BtnEdit
                        onClick={() => openEdit(eq)}
                        className="flex-1 justify-center py-2"
                      />
                      {canDelete && (
                        <BtnDelete
                          onClick={() => {
                            if (confirm(`Supprimer l'équipe ${eq.name} ?`)) removeEquipe(eq.id);
                          }}
                          className="flex-1 justify-center py-2"
                        />
                      )}
                    </div>
                  )}

                  {vehicle && (
                    <div className="mb-4 flex items-center gap-2 bg-slate-50 border border-slate-100 rounded-lg p-2 text-xs">
                      <span className="text-lg"></span>
                      <div>
                        <span className="font-semibold text-slate-700">{vehicle.type}</span>
                        <span className="text-slate-400 font-mono ml-1.5">{vehicle.immatriculation}</span>
                      </div>
                      <span
                        className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold ${vehicle.statut === 'active' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}
                      >
                        {vehicle.statut}
                      </span>
                    </div>
                  )}

                  {/* Membres réels (module Employés) */}
                  <div className="mb-4">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Membres ({members.length})</p>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => setAjoutPour(eq)}
                          className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline"
                        >
                          + Ajouter des éléments
                        </button>
                      )}
                    </div>
                    {members.length === 0 ? (
                      <p className="text-xs text-slate-400 italic bg-slate-50 p-2 rounded border border-slate-100">
                        Aucun employé rattaché{canManage ? ' — utilisez « Ajouter des éléments ».' : '.'}
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {chef && (
                          <div className="flex items-center gap-1.5 text-xs bg-blue-50 border border-blue-100 rounded px-2 py-1">
                            <span></span>
                            <span className="font-semibold text-blue-800">{chef.name}</span>
                            <span className="text-blue-400">{voitRh ? `Mle ${chef.mle || '—'} · ` : ''}Chef d'équipe</span>
                            {aCompte(chef.id) && <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-semibold">compte</span>}
                            {canManage && (
                              <button type="button" onClick={() => retirer(eq, chef)} title="Retirer de l'équipe" className="ml-auto text-slate-400 hover:text-red-600 font-bold px-1">
                                ×
                              </button>
                            )}
                          </div>
                        )}
                        {techniciens.map((t) => {
                          const villeMismatch = chef?.ville && t.ville && t.ville.trim().toLowerCase() !== chef.ville.trim().toLowerCase();
                          return (
                            <div
                              key={t.id}
                              className={`flex items-center gap-1.5 text-xs rounded px-2 py-1 border ${villeMismatch ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-100'}`}
                            >
                              <span></span>
                              <span className="font-medium text-slate-700">{t.name}</span>
                              <span className="text-slate-400">
                                {voitRh ? `Mle ${t.mle || '—'} · ` : ''}
                                {t.poste || 'technicien'} · {t.ville || '—'}
                              </span>
                              {aCompte(t.id) && <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-semibold">compte</span>}
                              {villeMismatch && (
                                <span className="ml-auto text-amber-600 font-semibold text-[10px]" title={`Ville différente du chef (${chef?.ville})`}>
                                  autre ville
                                </span>
                              )}
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() => retirer(eq, t)}
                                  title="Retirer de l'équipe"
                                  className={`${villeMismatch ? '' : 'ml-auto'} text-slate-400 hover:text-red-600 font-bold px-1`}
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Matériel réel (module Matériel) */}
                  {eqMateriels.length > 0 && (
                    <div className="mb-4">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                        Matériel assigné ({eqMateriels.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {eqMateriels.map((m) => (
                          <span key={m.id} className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${ETAT_MATERIEL_STYLES[m.etat]}`}>
                            {m.nom} × {m.quantite} <span className="opacity-70 font-normal">({ETAT_MATERIEL_LABELS[m.etat]})</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Zones */}
                  {(eq.zones ?? []).length > 0 && (
                    <div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                        Zones Couvertes ({(eq.zones ?? []).length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(eq.zones ?? []).map((z) => (
                          <ZoneChip key={z} zone={z} />
                        ))}
                      </div>
                    </div>
                  )}

                </div>
              </div>
            );
          })}
        </div>
      )}

      <EquipeFormModal open={modalOpen} onClose={() => setModalOpen(false)} editing={editing} villeImposee={villePerimetre} comptes={comptes} />
      <AjouterElementsModal equipe={ajoutPour} onClose={() => setAjoutPour(null)} villeImposee={villePerimetre} comptes={comptes} />
    </div>
  );
}
