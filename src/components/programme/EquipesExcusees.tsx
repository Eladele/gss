// Équipes excusées un jour (voiture en panne, chef malade, manque de matériel, ou sans motif) :
// aucune pénalité ce jour-là ; pour un jour passé, celles déjà données sont retirées.
import { useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import type { EquipeExcusee, MotifExcuse } from '@/lib/programmeService';
import { MOTIFS_EXCUSE } from '@/utils/programme';
import { jourCourt } from '@/utils/points';

export function EquipesExcusees({
  jour,
  excuses,
  equipeNames,
  peutModifier,
  onExcuser,
  onAnnuler,
}: {
  jour: string;
  excuses: EquipeExcusee[];
  equipeNames: string[];
  peutModifier: boolean;
  onExcuser: (equipe: string, motif: MotifExcuse | '') => Promise<void>;
  onAnnuler: (e: EquipeExcusee) => Promise<void>;
}) {
  const [equipe, setEquipe] = useState('');
  const [motif, setMotif] = useState<MotifExcuse | ''>('');
  const [busy, setBusy] = useState(false);
  if (!peutModifier && !excuses.length) return null;

  const agir = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
      setEquipe('');
      setMotif('');
    } catch {
      /* erreur affichée par la page */
    } finally {
      setBusy(false);
    }
  };
  const champ = 'border border-slate-200 rounded-lg px-2 py-1.5 text-xs sm:text-sm bg-white min-w-0';

  return (
    <Card className="p-3 sm:p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-bold text-slate-800 flex items-center gap-1.5 mr-auto">
          <ShieldCheck className="w-4 h-4 text-teal-700" /> Équipes excusées le {jourCourt(jour)} (sans pénalité)
        </p>
        {peutModifier && (
          <>
            <select aria-label="Équipe à excuser" value={equipe} onChange={(e) => setEquipe(e.target.value)} className={champ}>
              <option value="">— Équipe —</option>
              {equipeNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <select aria-label="Motif (facultatif)" value={motif} onChange={(e) => setMotif(e.target.value as MotifExcuse | '')} className={champ}>
              <option value="">Sans motif</option>
              {Object.entries(MOTIFS_EXCUSE).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
            <Button size="sm" disabled={!equipe || busy} onClick={() => agir(() => onExcuser(equipe, motif))}>
              Marquer
            </Button>
          </>
        )}
      </div>
      {excuses.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {excuses.map((e) => (
            <span key={e.id} className="inline-flex items-center gap-1.5 text-xs rounded-full border border-teal-200 bg-teal-50 text-teal-900 px-2.5 py-1">
              <b>{e.equipe}</b> · {e.motif ? MOTIFS_EXCUSE[e.motif] : 'Sans motif'}
              {e.nbRetirees > 0 && ` · ${e.nbRetirees} pénalité${e.nbRetirees > 1 ? 's' : ''} retirée${e.nbRetirees > 1 ? 's' : ''}`}
              {peutModifier && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Annuler l’excuse de ${e.equipe}`}
                  title="Annuler : les pénalités retirées sont remises"
                  onClick={() => agir(() => onAnnuler(e))}
                  className="p-0.5 rounded-full hover:bg-teal-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {peutModifier && (
        <p className="text-[11px] text-slate-500">
          Voiture en panne, chef malade, manque de matériel : aucune pénalité pour l’équipe ce jour-là. Pour un jour passé, choisissez la date en haut : les
          pénalités déjà données ce jour-là sont retirées (le faux OK reste).
        </p>
      )}
    </Card>
  );
}
