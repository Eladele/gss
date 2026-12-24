// Fiches marquées « Fait » qui semblent inexactes (ONT non scanné, nouveau dérangement) : l'admin
// ou le superviseur les signale en « faux OK ». Affiché dans la surveillance des équipes.
import { SearchCheck } from 'lucide-react';
import { Card } from '@/components/ui';
import { FauxOkButton } from '@/components/programme/FauxOk';
import { NATURE_CLASS, NATURE_LABEL, ligneLabel, type MotifFauxOk } from '@/utils/programme';
import { POINTS, fmtPts } from '@/utils/points';
import type { ClotureAVerifier } from '@/types';

export function CloturesAVerifier({
  clotures,
  onFauxOk,
}: {
  clotures: ClotureAVerifier[];
  onFauxOk: (c: ClotureAVerifier, motif: MotifFauxOk, note: string) => Promise<void>;
}) {
  if (!clotures.length) return null;
  return (
    <Card className="border-amber-200 overflow-hidden">
      <details>
        <summary className="px-4 py-3 bg-amber-50/60 cursor-pointer text-amber-900">
          <span className="font-bold">
            <SearchCheck className="inline w-4 h-4 text-amber-700 mr-1.5 align-text-bottom" />
            {clotures.length} clôture{clotures.length > 1 ? 's' : ''} à vérifier
          </span>
          <span className="block text-xs text-amber-800/80 mt-0.5">
            Fiches marquées « Fait » ces 30 derniers jours qui semblent inexactes. Si c’est un faux OK : la fiche perd ses points, l’équipe prend{' '}
            {fmtPts(POINTS.penalites.faux_ok)} et la fiche est rouverte chez elle.
          </span>
        </summary>
        <div className="max-h-96 overflow-y-auto border-t border-amber-100">
          {clotures.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-slate-100 last:border-0 text-sm">
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${NATURE_CLASS[c.nature]}`}>{NATURE_LABEL[c.nature]}</span>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-slate-800 truncate">
                  {ligneLabel(c)} · {c.clientNom} · <span className="font-normal text-slate-500">{c.equipe}</span>
                </p>
                <p className="text-[11px]">
                  <b className="text-amber-800">{c.raison}</b>
                  <span className="text-slate-500">
                    {' '}
                    · marquée Fait{c.traiteParNom ? ` par ${c.traiteParNom}` : ''}
                    {c.traiteLe ? ` le ${new Date(c.traiteLe).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}` : ''}
                  </span>
                </p>
              </div>
              <FauxOkButton compact onConfirm={(motif, note) => onFauxOk(c, motif, note)} />
            </div>
          ))}
        </div>
      </details>
    </Card>
  );
}
