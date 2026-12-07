import { useMemo, useState } from 'react';
import { TrendingUp, TrendingDown, History, Wallet, Percent } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { Button, Input, Modal, useToast } from '@/components/ui';
import { fetchHistoriqueSalaire } from '@/lib/supabaseService';
import type { ChangementSalaire, Employee } from '@/types';

/** Seuls l'admin, le directeur et le super-administrateur peuvent changer un salaire et voir l'historique */
const peutGererSalaire = (role?: string | null, superadmin?: boolean) => !!superadmin || role === 'admin' || role === 'directeur';

const mru = (n?: number) => (n != null ? `${n.toLocaleString('fr-FR')} MRU` : '—');
const dateFr = (d?: string) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('fr-FR') : '—');
const aujourdhui = () => new Date().toISOString().slice(0, 10);

type Mode = 'montant' | 'hausse' | 'pourcent';

/** Bouton « Salaire » : augmenter le salaire et consulter l'historique (admin, directeur) */
export function BoutonSalaire({ e }: { e: Employee }) {
  const role = useAppStore((s) => s.user?.role);
  const superadmin = useAppStore((s) => s.user?.superadmin);
  const modifierSalaire = useAppStore((s) => s.modifierSalaire);
  const { showToast } = useToast();

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('hausse');
  const [valeur, setValeur] = useState('');
  const [motif, setMotif] = useState('');
  const [dateEffet, setDateEffet] = useState(aujourdhui());
  const [busy, setBusy] = useState(false);
  const [historique, setHistorique] = useState<ChangementSalaire[]>([]);
  const [chargement, setChargement] = useState(false);
  const [erreurHisto, setErreurHisto] = useState('');

  const actuel = e.montant ?? 0;
  const nouveau = useMemo(() => {
    const v = parseFloat(valeur.replace(',', '.'));
    if (!Number.isFinite(v)) return null;
    if (mode === 'montant') return Math.round(v);
    if (mode === 'hausse') return Math.round(actuel + v);
    return Math.round(actuel * (1 + v / 100));
  }, [valeur, mode, actuel]);
  const ecart = nouveau != null ? nouveau - actuel : 0;

  const charger = async () => {
    setChargement(true);
    setErreurHisto('');
    try {
      setHistorique(await fetchHistoriqueSalaire(e.id));
    } catch (err) {
      setErreurHisto(err instanceof Error ? err.message : String(err));
    } finally {
      setChargement(false);
    }
  };

  if (!peutGererSalaire(role, superadmin)) return null;

  const ouvrir = () => {
    setMode('hausse');
    setValeur('');
    setMotif('');
    setDateEffet(aujourdhui());
    setHistorique([]);
    setOpen(true);
    void charger();
  };

  const valider = async () => {
    if (nouveau == null || nouveau <= 0) {
      showToast('Saisir un nouveau salaire valide', 'error');
      return;
    }
    if (nouveau === actuel) {
      showToast('Le nouveau salaire est identique au salaire actuel', 'error');
      return;
    }
    if (nouveau < actuel && !confirm(`Le nouveau salaire (${mru(nouveau)}) est inférieur au salaire actuel (${mru(actuel)}). Continuer ?`)) return;
    setBusy(true);
    try {
      await modifierSalaire(e.id, nouveau, motif, dateEffet);
      showToast(`Salaire de ${e.name} : ${mru(actuel)} → ${mru(nouveau)}`, 'success');
      setValeur('');
      setMotif('');
      await charger();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const modes: { id: Mode; label: string; placeholder: string }[] = [
    { id: 'hausse', label: '+ MRU', placeholder: 'ex. 5000' },
    { id: 'pourcent', label: '+ %', placeholder: 'ex. 10' },
    { id: 'montant', label: 'Nouveau montant', placeholder: 'ex. 40000' },
  ];

  return (
    <>
      <button
        type="button"
        onClick={ouvrir}
        title="Augmenter le salaire / historique"
        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap text-blue-700 border-blue-200 hover:bg-blue-50"
      >
        <Wallet className="w-3.5 h-3.5" />
        Salaire
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Salaire : ${e.name}`} size="lg">
        <div className="space-y-5">
          {/* ── Augmentation ── */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-sm text-slate-600">
                Salaire actuel : <b className="text-slate-900">{mru(e.montant)}</b>
              </p>
              <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-xs font-semibold">
                {modes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`px-3 py-1.5 ${mode === m.id ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="salaire-valeur" className="text-xs font-semibold text-slate-500 block mb-1">
                  {mode === 'montant' ? 'Nouveau salaire net (MRU)' : mode === 'hausse' ? 'Augmentation (MRU)' : 'Augmentation (%)'}
                </label>
                <Input
                  id="salaire-valeur"
                  type="number"
                  inputMode="decimal"
                  placeholder={modes.find((m) => m.id === mode)?.placeholder}
                  value={valeur}
                  onChange={(ev) => setValeur(ev.target.value)}
                />
              </div>
              <div>
                <label htmlFor="salaire-effet" className="text-xs font-semibold text-slate-500 block mb-1">
                  Date d’effet
                </label>
                <Input id="salaire-effet" type="date" value={dateEffet} onChange={(ev) => setDateEffet(ev.target.value)} />
              </div>
            </div>

            <div>
              <label htmlFor="salaire-motif" className="text-xs font-semibold text-slate-500 block mb-1">
                Motif (facultatif)
              </label>
              <Input id="salaire-motif" placeholder="ex. promotion chef d’équipe, ancienneté…" value={motif} onChange={(ev) => setMotif(ev.target.value)} />
            </div>

            {nouveau != null && nouveau > 0 && nouveau !== actuel && (
              <p className={`text-sm font-semibold ${ecart > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                {mru(actuel)} → {mru(nouveau)} ({ecart > 0 ? '+' : ''}
                {ecart.toLocaleString('fr-FR')} MRU
                {actuel > 0 ? `, ${ecart > 0 ? '+' : ''}${((ecart / actuel) * 100).toFixed(1)} %` : ''})
              </p>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Fermer
              </Button>
              <Button onClick={valider} disabled={busy || nouveau == null}>
                {busy ? 'Enregistrement…' : 'Enregistrer le nouveau salaire'}
              </Button>
            </div>
          </div>

          {/* ── Historique ── */}
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800 mb-2">
              <History className="w-4 h-4" /> Historique des salaires
            </h3>
            {chargement ? (
              <p className="text-sm text-slate-400">Chargement…</p>
            ) : erreurHisto ? (
              <p className="text-sm text-red-600">{erreurHisto}</p>
            ) : historique.length === 0 ? (
              <p className="text-sm text-slate-400">Aucun changement enregistré.</p>
            ) : (
              <div className="overflow-x-auto border border-slate-100 rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                    <tr>
                      <th className="px-3 py-2 text-left">Date d’effet</th>
                      <th className="px-3 py-2 text-right">Ancien</th>
                      <th className="px-3 py-2 text-right">Nouveau</th>
                      <th className="px-3 py-2 text-right">Écart</th>
                      <th className="px-3 py-2 text-left">Motif</th>
                      <th className="px-3 py-2 text-left">Par</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historique.map((h) => {
                      const diff = h.ancienMontant != null && h.nouveauMontant != null ? h.nouveauMontant - h.ancienMontant : null;
                      return (
                        <tr key={h.id}>
                          <td className="px-3 py-2 whitespace-nowrap" title={`Saisi le ${dateFr(h.createdAt)}`}>
                            {dateFr(h.dateEffet)}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-500 whitespace-nowrap">{mru(h.ancienMontant)}</td>
                          <td className="px-3 py-2 text-right font-semibold text-slate-800 whitespace-nowrap">{mru(h.nouveauMontant)}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {h.type === 'initial' || diff == null ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">Initial</span>
                            ) : (
                              <span className={`inline-flex items-center gap-1 text-xs font-bold ${diff >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                                {diff >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                                {diff >= 0 ? '+' : ''}
                                {diff.toLocaleString('fr-FR')}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-600">{h.motif || '—'}</td>
                          <td className="px-3 py-2 text-xs text-slate-500 whitespace-nowrap">{h.modifiePar || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Augmentation groupée : % ou + MRU pour les employés sélectionnés, ou tous les employés actifs */
export function AugmentationGroupee({
  open,
  onClose,
  selection,
  tous,
  onFait,
}: {
  open: boolean;
  onClose: () => void;
  /** employés cochés dans la liste */
  selection: Employee[];
  /** tous les employés (seuls les actifs avec un salaire sont augmentés) */
  tous: Employee[];
  onFait?: () => void;
}) {
  const modifierSalairesGroupe = useAppStore((s) => s.modifierSalairesGroupe);
  const { showToast } = useToast();
  const [cibleChoisie, setCible] = useState<'selection' | 'tous'>('selection');
  const cible = selection.length ? cibleChoisie : 'tous';
  const [mode, setMode] = useState<'pourcent' | 'hausse'>('pourcent');
  const [valeur, setValeur] = useState('');
  const [motif, setMotif] = useState('');
  const [dateEffet, setDateEffet] = useState(aujourdhui());
  const [busy, setBusy] = useState(false);

  const actifs = useMemo(() => tous.filter((e) => e.actif), [tous]);
  const base = cible === 'selection' ? selection : actifs;
  const concernes = useMemo(() => base.filter((e) => (e.montant ?? 0) > 0), [base]);
  const sansSalaire = base.length - concernes.length;

  const v = parseFloat(valeur.replace(',', '.'));
  const valide = Number.isFinite(v) && v !== 0;
  const apercu = valide
    ? concernes.map((e) => {
        const m = e.montant ?? 0;
        return { e, actuel: m, nouveau: Math.round(mode === 'pourcent' ? m * (1 + v / 100) : m + v) };
      })
    : [];
  const avant = concernes.reduce((a, e) => a + (e.montant ?? 0), 0);
  const apres = apercu.reduce((a, x) => a + x.nouveau, 0);
  const libelle = mode === 'pourcent' ? `${v > 0 ? '+' : ''}${v} %` : `${v > 0 ? '+' : ''}${v.toLocaleString('fr-FR')} MRU`;

  const valider = async () => {
    if (!valide) {
      showToast(mode === 'pourcent' ? 'Saisir un pourcentage' : 'Saisir un montant', 'error');
      return;
    }
    if (!concernes.length) {
      showToast('Aucun employé avec un salaire à augmenter', 'error');
      return;
    }
    if (apercu.some((x) => x.nouveau <= 0)) {
      showToast('Un des nouveaux salaires serait inférieur ou égal à 0', 'error');
      return;
    }
    if (!confirm(`Appliquer ${libelle} au salaire de ${concernes.length} employé(s) ?\nMasse salariale : ${mru(avant)} → ${mru(apres)}`)) return;
    setBusy(true);
    try {
      const nb = await modifierSalairesGroupe(
        concernes.map((e) => e.id),
        mode === 'pourcent' ? v : 0,
        mode === 'hausse' ? v : 0,
        motif.trim() || `Augmentation groupée ${libelle}`,
        dateEffet,
      );
      showToast(`${nb} salaire(s) modifié(s) (${libelle})`, 'success');
      setValeur('');
      setMotif('');
      onFait?.();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const choix = 'px-3 py-1.5 text-xs font-semibold';
  const etat = (on: boolean) => (on ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50');

  return (
    <Modal open={open} onClose={onClose} title="Augmentation groupée des salaires" size="lg">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
            <button
              type="button"
              disabled={!selection.length}
              onClick={() => setCible('selection')}
              className={`${choix} ${etat(cible === 'selection')} disabled:opacity-40`}
            >
              Sélectionnés ({selection.length})
            </button>
            <button type="button" onClick={() => setCible('tous')} className={`${choix} ${etat(cible === 'tous')}`}>
              Tous les actifs ({actifs.length})
            </button>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
            <button type="button" onClick={() => setMode('pourcent')} className={`${choix} ${etat(mode === 'pourcent')}`}>
              + %
            </button>
            <button type="button" onClick={() => setMode('hausse')} className={`${choix} ${etat(mode === 'hausse')}`}>
              + MRU
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="groupe-valeur" className="text-xs font-semibold text-slate-500 block mb-1">
              {mode === 'pourcent' ? 'Augmentation (%)' : 'Augmentation (MRU)'}
            </label>
            <Input
              id="groupe-valeur"
              type="number"
              inputMode="decimal"
              placeholder={mode === 'pourcent' ? 'ex. 10' : 'ex. 5000'}
              value={valeur}
              onChange={(ev) => setValeur(ev.target.value)}
            />
          </div>
          <div>
            <label htmlFor="groupe-effet" className="text-xs font-semibold text-slate-500 block mb-1">
              Date d’effet
            </label>
            <Input id="groupe-effet" type="date" value={dateEffet} onChange={(ev) => setDateEffet(ev.target.value)} />
          </div>
          <div>
            <label htmlFor="groupe-motif" className="text-xs font-semibold text-slate-500 block mb-1">
              Motif (facultatif)
            </label>
            <Input id="groupe-motif" placeholder="ex. augmentation annuelle" value={motif} onChange={(ev) => setMotif(ev.target.value)} />
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-sm text-slate-600">
          <b>{concernes.length}</b> employé(s) concerné(s)
          {sansSalaire > 0 && <span className="text-slate-400"> · {sansSalaire} sans salaire ignoré(s)</span>}
          {valide && (
            <span className="block font-semibold text-slate-800 mt-0.5">
              Masse salariale : {mru(avant)} → {mru(apres)} ({apres - avant >= 0 ? '+' : ''}
              {(apres - avant).toLocaleString('fr-FR')} MRU)
            </span>
          )}
        </div>

        {apercu.length > 0 && (
          <div className="max-h-64 overflow-auto border border-slate-100 rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-left">Employé</th>
                  <th className="px-3 py-2 text-right">Actuel</th>
                  <th className="px-3 py-2 text-right">Nouveau</th>
                  <th className="px-3 py-2 text-right">Écart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {apercu.map(({ e, actuel, nouveau }) => (
                  <tr key={e.id}>
                    <td className="px-3 py-1.5">{e.name}</td>
                    <td className="px-3 py-1.5 text-right text-slate-500 whitespace-nowrap">{mru(actuel)}</td>
                    <td className="px-3 py-1.5 text-right font-semibold whitespace-nowrap">{mru(nouveau)}</td>
                    <td className={`px-3 py-1.5 text-right text-xs font-bold whitespace-nowrap ${nouveau >= actuel ? 'text-emerald-700' : 'text-red-700'}`}>
                      {nouveau >= actuel ? '+' : ''}
                      {(nouveau - actuel).toLocaleString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Annuler
          </Button>
          <Button onClick={valider} disabled={busy || !valide || !concernes.length}>
            <Percent className="w-4 h-4" /> {busy ? 'Enregistrement…' : 'Appliquer l’augmentation'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
