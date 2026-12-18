// Nombre de câbles de chaque longueur (distribution et MPO) : « Câble distribution 120 m : 21 câbles ».
// Sert à préparer la commande et la sortie de stock des tourets.
import { useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import { Button, Modal, useToast } from '@/components/ui';
import { compterParLongueur, type CableSegment, type LigneLongueur, type NatureCable } from '@/utils/designZone';

const TITRES: Record<NatureCable, string> = { distribution: 'Câble distribution', mpo: 'Câble MPO' };

function Tableau({ nature, lignes, avecPose }: { nature: NatureCable; lignes: LigneLongueur[]; avecPose: boolean }) {
  const nb = lignes.reduce((s, l) => s + l.nombre, 0);
  const total = lignes.reduce((s, l) => s + l.totalM, 0);
  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <div className="flex items-baseline justify-between px-3 py-2 bg-slate-50 border-b border-slate-200">
        <p className="font-bold text-slate-800">{TITRES[nature]}</p>
        <p className="text-xs text-slate-500">
          {nb} câble{nb > 1 ? 's' : ''} · {total} m
        </p>
      </div>
      {lignes.length === 0 ? (
        <p className="text-sm text-slate-500 px-3 py-3">Aucun câble.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-slate-500">
              <th className="text-left px-3 py-1.5">Longueur</th>
              <th className="text-right px-3 py-1.5">Nombre</th>
              <th className="text-right px-3 py-1.5">Total</th>
              {avecPose && <th className="text-right px-3 py-1.5">Posés</th>}
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={String(l.longueurM)} className="border-t border-slate-100">
                <td className={`px-3 py-1.5 font-semibold ${l.longueurM == null ? 'text-amber-700' : 'text-slate-800'}`}>
                  {l.longueurM == null ? 'Longueur non lue' : `${l.longueurM} m`}
                </td>
                <td className="px-3 py-1.5 text-right font-black text-slate-900">{l.nombre}</td>
                <td className="px-3 py-1.5 text-right text-slate-600">{l.longueurM == null ? '—' : `${l.totalM} m`}</td>
                {avecPose && (
                  <td className="px-3 py-1.5 text-right text-slate-600">
                    {l.poses} / {l.nombre}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function NombreCables({ segments, titre, avecPose = false, onClose }: { segments: CableSegment[]; titre?: string; avecPose?: boolean; onClose: () => void }) {
  const { showToast } = useToast();
  const hubs = useMemo(() => [...new Set(segments.filter((s) => s.nature === 'distribution' && s.hub != null).map((s) => s.hub as number))].sort((a, b) => a - b), [segments]);
  const [hub, setHub] = useState<number | 'tous'>('tous');
  const dist = useMemo(() => compterParLongueur(hub === 'tous' ? segments : segments.filter((s) => s.hub === hub), 'distribution'), [segments, hub]);
  const mpo = useMemo(() => compterParLongueur(segments, 'mpo'), [segments]);

  const copier = async () => {
    const bloc = (nature: NatureCable, lignes: LigneLongueur[]) =>
      lignes.map((l) => `${TITRES[nature]} ${l.longueurM == null ? '(longueur non lue)' : `${l.longueurM} m`} : ${l.nombre} câble${l.nombre > 1 ? 's' : ''}`);
    const texte = [titre, hub === 'tous' ? null : `HUB BOX${hub}`, ...bloc('distribution', dist), ...(hub === 'tous' ? bloc('mpo', mpo) : [])].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(texte);
      showToast('Liste copiée', 'success');
    } catch {
      showToast('Copie impossible', 'error');
    }
  };

  return (
    <Modal open onClose={onClose} title={`Nombre de câbles par longueur${titre ? ` · ${titre}` : ''}`} size="lg">
      <div className="space-y-3">
        {hubs.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {(['tous', ...hubs] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHub(h)}
                className={`text-xs font-semibold px-3 py-1 rounded-full border ${hub === h ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-slate-600 border-slate-200'}`}
              >
                {h === 'tous' ? 'Toute la zone' : `HUB BOX${h}`}
              </button>
            ))}
          </div>
        )}
        <Tableau nature="distribution" lignes={dist} avecPose={avecPose} />
        {hub === 'tous' && <Tableau nature="mpo" lignes={mpo} avecPose={avecPose} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" icon={<Copy className="w-3.5 h-3.5" />} onClick={copier} disabled={!segments.length}>
            Copier la liste
          </Button>
          <Button size="sm" onClick={onClose}>
            Fermer
          </Button>
        </div>
      </div>
    </Modal>
  );
}
