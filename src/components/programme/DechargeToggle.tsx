// Décharge d'une fiche faite : « Déchargé » / « Sans décharge ».
// Avec onChange : bouton qui bascule (superviseur, administrateur) ; sinon simple étiquette.
import { useState } from 'react';
import { FileCheck2, FileX2 } from 'lucide-react';

export function DechargeToggle({ on, onChange }: { on: boolean; onChange?: (v: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const cls = `inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${
    on ? 'bg-violet-50 text-violet-800 border-violet-200' : 'bg-amber-50 text-amber-800 border-amber-300'
  }`;
  const contenu = (
    <>
      {on ? <FileCheck2 className="w-3.5 h-3.5" /> : <FileX2 className="w-3.5 h-3.5" />}
      {on ? 'Déchargé' : 'Sans décharge'}
    </>
  );
  if (!onChange) return <span className={cls}>{contenu}</span>;
  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={on}
      title={on ? 'Décharge reçue : cliquer pour l’enlever' : 'Pas de décharge : cliquer quand elle est reçue'}
      onClick={async (e) => {
        e.stopPropagation();
        setBusy(true);
        try {
          await onChange(!on);
        } catch {
          /* erreur affichée par la page */
        } finally {
          setBusy(false);
        }
      }}
      className={`${cls} hover:shadow-sm disabled:opacity-50`}
    >
      {contenu}
    </button>
  );
}
