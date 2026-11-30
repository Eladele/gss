// Demande du nom et du mot de passe d'un administrateur, hors de l'arbre React (appelée depuis
// les services : envoi du logo, de la signature). Résout null si l'on annule.
import { useState } from 'react';
import { Lock } from 'lucide-react';

export type Identifiants = { nom: string; mdp: string };

export function FenetreMotDePasse({ titre, aide, nomInitial, fin }: { titre: string; aide: string; nomInitial: string; fin: (r: Identifiants | null) => void }) {
  const [nom, setNom] = useState(nomInitial);
  const [mdp, setMdp] = useState('');
  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4" onClick={(e) => e.target === e.currentTarget && fin(null)}>
      <form
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (nom.trim() && mdp) fin({ nom: nom.trim(), mdp });
        }}
        onKeyDown={(e) => e.key === 'Escape' && fin(null)}
      >
        <div className="flex items-center gap-2">
          <Lock className="w-5 h-5 text-blue-600" />
          <h2 className="font-bold text-slate-900">{titre}</h2>
        </div>
        <p className="text-xs text-slate-500">{aide}</p>
        <input
          className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
          placeholder="Nom d’utilisateur"
          autoComplete="username"
          value={nom}
          onChange={(e) => setNom(e.target.value)}
        />
        <input
          className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
          type="password"
          placeholder="Mot de passe"
          autoComplete="current-password"
          autoFocus
          value={mdp}
          onChange={(e) => setMdp(e.target.value)}
        />
        <div className="flex gap-2 pt-1">
          <button type="button" className="flex-1 rounded-lg border border-slate-200 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={() => fin(null)}>
            Annuler
          </button>
          <button type="submit" disabled={!nom.trim() || !mdp} className="flex-1 rounded-lg bg-blue-700 hover:bg-blue-800 py-2 text-sm font-semibold text-white disabled:opacity-50">
            Valider
          </button>
        </div>
      </form>
    </div>
  );
}
