// Demande du nom et du mot de passe d'un administrateur, hors de l'arbre React (appelée depuis
// les services : envoi du logo, de la signature). Résout null si l'on annule.
import { createRoot } from 'react-dom/client';
import { FenetreMotDePasse, type Identifiants } from '@/components/DemandeMotDePasse';
import { useAppStore } from '@/store/useAppStore';

export function demanderIdentifiants(titre: string, aide: string): Promise<Identifiants | null> {
  return new Promise((resolve) => {
    const hote = document.createElement('div');
    document.body.appendChild(hote);
    const racine = createRoot(hote);
    const fin = (r: Identifiants | null) => {
      racine.unmount();
      hote.remove();
      resolve(r);
    };
    racine.render(<FenetreMotDePasse titre={titre} aide={aide} nomInitial={useAppStore.getState().user?.name ?? ''} fin={fin} />);
  });
}
