/* eslint-disable react-refresh/only-export-components */
import React, { useEffect, useState, createContext, useContext, useCallback } from 'react';
import type { SituationStatus, SituationType } from '@/types';
import { statusLabel, statusColors, typeColors } from '@/utils';

// ─── StatusBadge ──────────────────────────────────────────────────────────────
export function StatusBadge({ status }: { status: SituationStatus }) {
  const c = statusColors(status);
  const icons: Record<SituationStatus, string> = {
    pending: '',
    in_progress: '',
    ok: '',
    non_ok: '',
    urgent: '',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${c.bg} ${c.text}`}>
      {icons[status]} {statusLabel(status)}
    </span>
  );
}

// ─── TypeBadge ────────────────────────────────────────────────────────────────
export function TypeBadge({ type }: { type: SituationType }) {
  const c = typeColors(type);
  return <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold ${c.bg} ${c.text}`}>{type}</span>;
}

// ─── ZoneChip ─────────────────────────────────────────────────────────────────
export function ZoneChip({ zone }: { zone: string }) {
  return (
    <span className="inline-block bg-blue-50 text-blue-800 px-2 py-0.5 rounded text-xs font-mono font-bold border border-blue-200">
      {zone}
    </span>
  );
}

// ─── EquipeTag ────────────────────────────────────────────────────────────────
export function EquipeTag({ name, color }: { name: string; color?: string }) {
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold text-white"
      style={{ background: color ?? '#546E7A' }}
    >
      {name}
    </span>
  );
}

// ─── Button ───────────────────────────────────────────────────────────────────
type BtnVariant = 'primary' | 'success' | 'danger' | 'warning' | 'outline' | 'ghost';
interface BtnProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
}

export function Button({ variant = 'primary', size = 'md', icon, children, className = '', ...props }: BtnProps) {
  const base =
    'inline-flex items-center gap-2 font-semibold rounded-lg cursor-pointer transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed';
  const variants: Record<BtnVariant, string> = {
    primary: 'bg-blue-700 hover:bg-blue-800 text-white shadow-sm',
    success: 'bg-green-700 hover:bg-green-800 text-white shadow-sm',
    danger: 'bg-red-700 hover:bg-red-800 text-white shadow-sm',
    warning: 'bg-orange-600 hover:bg-orange-700 text-white shadow-sm',
    outline: 'bg-white border border-slate-200 hover:bg-slate-50 text-slate-700',
    ghost: 'bg-transparent hover:bg-slate-100 text-slate-600',
  };
  const sizes: Record<string, string> = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-5 py-3 text-base',
  };
  return (
    <button className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...props}>
      {icon && <span>{icon}</span>}
      {children}
    </button>
  );
}

// ─── Action Buttons (Edit / Delete) ──────────────────────────────────────────
export function BtnEdit({
  onClick,
  children,
  label = 'Modifier',
  size = 'sm',
  className = '',
  disabled = false,
  title,
  iconOnly = false,
}: {
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children?: React.ReactNode;
  label?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  disabled?: boolean;
  title?: string;
  iconOnly?: boolean;
}) {
  const sizeClasses = {
    xs: 'px-2 py-1 text-[11px] gap-1',
    sm: 'px-3 py-1.5 text-xs gap-1.5',
    md: 'px-4 py-2 text-sm gap-2',
  }[size];

  const content = children ?? (iconOnly ? null : label);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title || (typeof content === 'string' ? content : 'Modifier')}
      className={`inline-flex items-center font-semibold rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 hover:text-indigo-800 border border-indigo-200 hover:border-indigo-300 transition-all hover:shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${sizeClasses} ${className}`}
    >
      <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
      </svg>
      {content && <span>{content}</span>}
    </button>
  );
}

export function BtnDelete({
  onClick,
  children,
  label = 'Supprimer',
  size = 'sm',
  className = '',
  disabled = false,
  title,
  iconOnly = false,
}: {
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children?: React.ReactNode;
  label?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  disabled?: boolean;
  title?: string;
  iconOnly?: boolean;
}) {
  const sizeClasses = {
    xs: 'px-2 py-1 text-[11px] gap-1',
    sm: 'px-3 py-1.5 text-xs gap-1.5',
    md: 'px-4 py-2 text-sm gap-2',
  }[size];

  const content = children ?? (iconOnly ? null : label);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title || (typeof content === 'string' ? content : 'Supprimer')}
      className={`inline-flex items-center font-semibold rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 hover:text-rose-800 border border-rose-200 hover:border-rose-300 transition-all hover:shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${sizeClasses} ${className}`}
    >
      <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
      </svg>
      {content && <span>{content}</span>}
    </button>
  );
}

// ─── Bouton d'action teinté (même famille que BtnEdit / BtnDelete) ────────────
type Ton = 'slate' | 'amber' | 'emerald' | 'indigo' | 'rose';
const TONS: Record<Ton, string> = {
  slate: 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:border-slate-300',
  amber: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 hover:border-amber-300',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100 hover:border-indigo-300',
  rose: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 hover:border-rose-300',
};
export function BtnAction({
  ton = 'slate',
  icon: Icon,
  size = 'sm',
  children,
  className = '',
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  ton?: Ton;
  icon?: React.ComponentType<{ className?: string }>;
  size?: 'xs' | 'sm' | 'md';
  children?: React.ReactNode;
}) {
  const sizeClasses = { xs: 'px-2 py-1 text-[11px] gap-1', sm: 'px-3 py-1.5 text-xs gap-1.5', md: 'px-4 py-2 text-sm gap-2' }[size];
  return (
    <button
      type="button"
      title={typeof children === 'string' ? children : undefined}
      {...props}
      className={`inline-flex items-center justify-center font-semibold rounded-lg border transition-all hover:shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${TONS[ton]} ${sizeClasses} ${className}`}
    >
      {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
      {children && <span>{children}</span>}
    </button>
  );
}

// ─── Card ─────────────────────────────────────────────────────────────────────
export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`bg-white rounded-xl shadow-sm border border-slate-200 ${className}`}>{children}</div>;
}
export function CardHeader({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap ${className}`}>{children}</div>
  );
}
export function CardTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="font-semibold text-slate-800 text-sm">{children}</h3>;
}

// ─── Modal ────────────────────────────────────────────────────────────────────
export function Modal({
  open,
  onClose,
  title,
  children,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  /** largeur sur grand écran : md (formulaires), lg (tableaux, historique), xl (grilles larges) */
  size?: 'md' | 'lg' | 'xl';
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);
  if (!open) return null;
  // Téléphone : feuille en bas de l'écran, pleine largeur ; grand écran : fenêtre centrée
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/50"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`bg-white w-full ${size === 'xl' ? 'sm:max-w-5xl' : size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-md'} rounded-t-2xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col shadow-2xl animate-modal-in`}
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b border-slate-100 shrink-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-800 min-w-0 break-words">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="-mr-1 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto px-4 sm:px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6">{children}</div>
      </div>
    </div>
  );
}

// ─── Choix du motif (mêmes motifs que les équipes dans le Programme) ─────────
const AUTRE_MOTIF = 'Autre';
function ChoixMotif({ motifs, value, onChange, tone }: { motifs: string[]; value: string; onChange: (v: string) => void; tone: 'ok' | 'nok' }) {
  // motif hors liste (ancienne clôture, saisi à la main) : bouton « Autre » avec le texte
  const [autre, setAutre] = useState(() => !!value && !motifs.includes(value));
  const actif = tone === 'ok' ? 'bg-green-700 border-green-700 text-white' : 'bg-red-700 border-red-700 text-white';
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {[...motifs, AUTRE_MOTIF].map((m) => {
          const choisi = m === AUTRE_MOTIF ? autre : !autre && value === m;
          return (
            <button
              key={m}
              type="button"
              onClick={() => {
                if (m === AUTRE_MOTIF) {
                  setAutre(!autre);
                  onChange('');
                } else {
                  setAutre(false);
                  onChange(choisi ? '' : m);
                }
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${choisi ? actif : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}
            >
              {m}
            </button>
          );
        })}
      </div>
      {autre && (
        <input
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Précisez le motif (ex. Fausse étude)"
          className="mt-2 w-full border border-slate-200 rounded-lg p-2.5 text-sm bg-slate-50 focus:outline-none focus:border-blue-500"
        />
      )}
    </div>
  );
}

function ChampDate({ label, aide, value, onChange }: { label: string; aide?: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="text-xs font-semibold text-slate-500 block mb-1">{label}</label>
      <input
        type="date"
        className="w-full border border-slate-200 rounded-lg p-2.5 text-sm bg-slate-50 focus:outline-none focus:border-blue-500"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {aide && <p className="text-[11px] text-slate-400 mt-1">{aide}</p>}
    </div>
  );
}

// ─── NOKSheet (mobile bottom sheet) ──────────────────────────────────────────
export interface NOKExtra {
  motifCloture?: string;
  dateMessage?: string;
}
export function NOKSheet({
  open,
  fgp,
  initialComment = '',
  motifs,
  initialMotif = '',
  initialDateMessage,
  onClose,
  onConfirm,
}: {
  open: boolean;
  fgp: string;
  initialComment?: string;
  /** motifs « non fait » des équipes : proposés en boutons (sinon commentaire seul, comme avant) */
  motifs?: string[];
  initialMotif?: string;
  /** date du message (« OT reçu le ») : champ affiché si fourni */
  initialDateMessage?: string;
  onClose: () => void;
  onConfirm: (comment: string, extra: NOKExtra) => void;
}) {
  const [comment, setComment] = useState(open ? initialComment : '');
  const [motif, setMotif] = useState(open ? initialMotif : '');
  const [dateMessage, setDateMessage] = useState(open ? (initialDateMessage ?? '') : '');
  // à l'ouverture (ou si les valeurs initiales changent) : on repart des valeurs initiales
  const [prec, setPrec] = useState({ open, initialComment, initialMotif, initialDateMessage });
  if (open !== prec.open || initialComment !== prec.initialComment || initialMotif !== prec.initialMotif || initialDateMessage !== prec.initialDateMessage) {
    setPrec({ open, initialComment, initialMotif, initialDateMessage });
    if (open) {
      setComment(initialComment);
      setMotif(initialMotif);
      setDateMessage(initialDateMessage ?? '');
    }
  }
  const avecMotifs = !!motifs?.length;
  // avec la liste : un motif choisi suffit ; sans liste : commentaire obligatoire comme avant
  const valid = avecMotifs ? motif.trim().length >= 2 || comment.trim().length >= 3 : comment.trim().length >= 3;
  if (!open) return null;
  const modif = !!(initialComment || initialMotif);
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50" onClick={onClose} />
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-2xl p-6 shadow-2xl animate-slide-up max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-4" />
        <p className="font-bold text-red-700 text-lg mb-1">{modif ? 'Modifier le NON OK — ' : 'NON OK — '}FGP {fgp}</p>
        <div className="space-y-3">
          {avecMotifs && (
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1.5">Motif</p>
              {/* key : le choix repart des valeurs initiales à chaque ouverture */}
              <ChoixMotif key={`${fgp}-${initialMotif}`} motifs={motifs!} value={motif} onChange={setMotif} tone="nok" />
            </div>
          )}
          <div>
            <p className="text-xs font-semibold text-slate-500 mb-1.5">
              {avecMotifs ? 'Commentaire (ex. CST TZ3Z04 1411/1)' : 'Commentaire obligatoire (motif de non-résolution)'}
            </p>
            <textarea
              className="w-full border border-slate-200 rounded-lg p-3 text-sm resize-none focus:outline-none focus:border-blue-500 bg-slate-50"
              rows={avecMotifs ? 3 : 5}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Ex: Pas de signal fibre, client absent, poteau cassé..."
              autoFocus={!avecMotifs}
            />
          </div>
          {initialDateMessage !== undefined && (
            <ChampDate label="Date du message (OT reçu le)" aide="Le délai (TLID / hors délai) et les points sont recalculés depuis cette date." value={dateMessage} onChange={setDateMessage} />
          )}
        </div>
        <div className="flex gap-3 mt-4">
          <Button variant="outline" size="lg" className="flex-1" onClick={onClose}>
            Annuler
          </Button>
          <Button
            variant="danger"
            size="lg"
            className="flex-1"
            disabled={!valid}
            onClick={() => {
              onConfirm(comment.trim(), {
                ...(avecMotifs ? { motifCloture: motif.trim() } : {}),
                // date du message envoyée seulement si elle a été changée
                ...(dateMessage && dateMessage !== initialDateMessage ? { dateMessage } : {}),
              });
            }}
          >
            {modif ? 'Enregistrer la modification' : 'Confirmer NON OK'}
          </Button>
        </div>
      </div>
    </>
  );
}

// ─── OKSheet (formulaire de clôture — pré-rempli, tout modifiable) ──────────
export interface OKSheetValues {
  poteau: number;
  equipe: string;
  motif: string;
  /** motif choisi à la clôture, parmi les motifs des équipes (motif_cloture) */
  motifCloture?: string;
  dateClt: string;
  /** date du message (« OT reçu le ») */
  dateMessage?: string;
  // Lecture seule : dernier fichier de scan (scan_results), jamais saisi à la main
  rxDbm: number | '';
  rangingM: number | '';
  scanStatut: 'SCANNE' | 'NON SCANE';
  scanTrouve?: boolean;
}

export function OKSheet({
  open,
  fgp,
  initialValues,
  equipesOptions,
  motifs,
  mode = 'close',
  onClose,
  onConfirm,
}: {
  open: boolean;
  fgp: string;
  initialValues: OKSheetValues;
  equipesOptions: { id: string; name: string }[];
  /** motifs « fait » des équipes : proposés en boutons */
  motifs?: string[];
  mode?: 'close' | 'edit';
  onClose: () => void;
  onConfirm: (values: OKSheetValues) => void;
}) {
  const [values, setValues] = useState<OKSheetValues>(initialValues);
  // à l'ouverture : on repart des valeurs initiales
  const [openPrec, setOpenPrec] = useState(open);
  if (open !== openPrec) {
    setOpenPrec(open);
    if (open) setValues(initialValues);
  }
  if (!open) return null;

  const set = <K extends keyof OKSheetValues>(key: K, v: OKSheetValues[K]) => setValues((s) => ({ ...s, [key]: v }));

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50" onClick={onClose} />
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-2xl p-6 shadow-2xl animate-slide-up max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-4" />
        <p className={`font-bold text-lg mb-1 ${mode === 'edit' ? 'text-blue-700' : 'text-green-700'}`}>
          {mode === 'edit' ? 'Modifier' : 'Clôturer OK'} — FGP {fgp}
        </p>
        <p className="text-xs text-slate-500 mb-4">Les champs sont pré-remplis avec ce qui est déjà programmé — modifie si besoin.</p>

        <div className="space-y-3">
          {!!motifs?.length && (
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1.5">Motif (facultatif)</p>
              <ChoixMotif key={`${fgp}-${initialValues.motifCloture ?? ''}`} motifs={motifs} value={values.motifCloture ?? ''} onChange={(v) => set('motifCloture', v)} tone="ok" />
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1">Poteau (nombre utilisé)</label>
            <input
              type="number"
              min={0}
              className="w-full border border-slate-200 rounded-lg p-2.5 text-sm bg-slate-50 focus:outline-none focus:border-blue-500"
              value={values.poteau}
              onChange={(e) => set('poteau', Number(e.target.value) || 0)}
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1">Équipe</label>
            <select
              className="w-full border border-slate-200 rounded-lg p-2.5 text-sm bg-slate-50 focus:outline-none focus:border-blue-500"
              value={values.equipe}
              onChange={(e) => set('equipe', e.target.value)}
            >
              <option value="">-- Sélectionner --</option>
              {equipesOptions.map((eq) => (
                <option key={eq.id} value={eq.name}>
                  {eq.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1">{motifs?.length ? 'Remarque (texte de l’OT)' : 'Motif (si nécessaire)'}</label>
            <textarea
              className="w-full border border-slate-200 rounded-lg p-2.5 text-sm resize-none bg-slate-50 focus:outline-none focus:border-blue-500"
              rows={2}
              value={values.motif}
              onChange={(e) => set('motif', e.target.value)}
            />
          </div>

          {values.dateMessage !== undefined && (
            <ChampDate
              label="Date du message (OT reçu le)"
              aide="Le délai (TLID / hors délai) et les points sont recalculés depuis cette date."
              value={values.dateMessage ?? ''}
              onChange={(v) => set('dateMessage', v)}
            />
          )}

          <ChampDate label="Date de mise en service" value={values.dateClt} onChange={(v) => set('dateClt', v)} />

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-500 mb-1.5">Réseau — dernier fichier de scan</p>
            {values.scanTrouve === false ? (
              <p className="text-sm text-slate-500">FGP absent du dernier fichier de scan.</p>
            ) : (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span className={values.scanStatut === 'SCANNE' ? 'font-semibold text-green-700' : 'font-semibold text-red-700'}>
                  {values.scanStatut === 'SCANNE' ? 'Scanné' : 'Non scanné'}
                </span>
                <span className="text-slate-600">Rx : {values.rxDbm === '' ? '—' : `${values.rxDbm} dBm`}</span>
                <span className="text-slate-600">Ranging : {values.rangingM === '' ? '—' : `${values.rangingM} m`}</span>
              </div>
            )}
            <p className="text-[10px] text-slate-400 mt-1">Mis à jour à chaque import du fichier de scan — non modifiable ici.</p>
          </div>
        </div>

        <div className="flex gap-3 mt-5">
          <Button variant="outline" size="lg" className="flex-1" onClick={onClose}>
            Annuler
          </Button>
          <Button variant={mode === 'edit' ? 'primary' : 'success'} size="lg" className="flex-1" onClick={() => onConfirm(values)}>
            {mode === 'edit' ? 'Enregistrer les modifications' : 'Confirmer OK'}
          </Button>
        </div>
      </div>
    </>
  );
}


interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}
interface ToastCtx {
  showToast: (msg: string, type?: Toast['type']) => void;
}

const ToastContext = createContext<ToastCtx>({ showToast: () => {} });
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const showToast = useCallback((message: string, type: Toast['type'] = 'info') => {
    const id = Date.now();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  const icons = { success: '', error: '', warning: '', info: 'ℹ' };
  const bgs = { success: 'bg-green-700', error: 'bg-red-700', warning: 'bg-orange-600', info: 'bg-slate-800' };
  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[999] flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`${bgs[t.type]} text-white px-4 py-3 rounded-xl shadow-xl text-sm font-medium flex items-center gap-2 min-w-64 animate-fade-in`}
          >
            {icons[t.type]} {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ─── StatCard ─────────────────────────────────────────────────────────────────
/** Ramène une couleur libre à la palette sobre (même famille de sens) : bleu marque, vert, ambre, rouge ou gris */
function couleurSobre(hex?: string): string {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return 'var(--color-blue-600)';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (sat < 0.25) return 'var(--color-slate-400)';
  const h = (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  const hue = (h + 360) % 360;
  if (hue < 15 || hue >= 330) return 'var(--color-red-600)';
  if (hue < 55) return 'var(--color-amber-500)';
  if (hue < 170) return 'var(--color-green-600)';
  if (hue < 260) return 'var(--color-blue-600)';
  return 'var(--color-slate-400)'; // violets / roses décoratifs
}

export function StatCard({
  value,
  label,
  icon,
  accent,
  onClick,
  active,
}: {
  value: number | string;
  label: string;
  icon: string;
  accent?: string;
  onClick?: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`bg-white rounded-xl border shadow-sm p-5 relative overflow-hidden text-left w-full ${
        onClick ? 'cursor-pointer hover:shadow-md transition-shadow' : 'cursor-default'
      } ${active ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200'}`}
    >
      <div className="absolute top-0 left-0 right-0 h-1 rounded-t-xl" style={{ background: couleurSobre(accent) }} />
      <div className="text-3xl font-black text-slate-900">{value}</div>
      <div className="text-xs text-slate-500 mt-1 font-medium">{label}</div>
      <div className="absolute top-4 right-4 text-2xl opacity-10">{icon}</div>
    </button>
  );
}

// ─── Input / Select / Textarea ────────────────────────────────────────────────
export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 bg-white ${props.className ?? ''}`}
    />
  );
}
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 bg-white ${props.className ?? ''}`}
    />
  );
}
export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full border border-slate-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 bg-white resize-none ${props.className ?? ''}`}
    />
  );
}

// ─── EmptyState ───────────────────────────────────────────────────────────────
export function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="text-center py-16 px-4">
      <div className="text-5xl mb-3 opacity-30">{icon}</div>
      <p className="text-slate-400 text-sm">{text}</p>
    </div>
  );
}

// ─── ProgressBar ──────────────────────────────────────────────────────────────
export function ProgressBar({ value, color }: { value: number; color?: string }) {
  return (
    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${value}%`, background: color ?? '#1565C0' }} />
    </div>
  );
}