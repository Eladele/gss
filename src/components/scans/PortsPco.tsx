// Ports d'un PCO d'après le scan réseau (8 ports par PCO, 64 ONU par série) :
//   • recherche d'un PCO (CA1Z021111/1) → ses 8 ports : occupé, libre (résilié) ou libre (aucun ONU),
//     avec ONU ID, Port ID et Application ID de chacun (règle de utils/programme.ts) ;
//   • liste des ports libérés par une résiliation (remarque « Résilié » du scan), par PCO.
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Card, CardHeader, CardTitle, Input } from '@/components/ui';
import type { ScanRecord } from '@/types';
import { normaliserPco, pcoDepuisPortOnu, portsDuPco, type EtatPort } from '@/utils/programme';

const ETAT: Record<EtatPort, { label: string; cls: string }> = {
  occupe: { label: 'Occupé', cls: 'bg-slate-100 border-slate-200 text-slate-700' },
  resilie: { label: 'Libre (résilié)', cls: 'bg-green-50 border-green-300 text-green-800' },
  libre: { label: 'Libre (aucun ONU)', cls: 'bg-emerald-50 border-emerald-200 text-emerald-700' },
};

interface Props {
  /** toutes les lignes du scan du périmètre (recherche d'un PCO) */
  scans: ScanRecord[];
  /** lignes résiliées des filtres en cours (liste des ports libérés) */
  resilies: ScanRecord[];
  estResilie: (s: ScanRecord) => boolean;
}

export function PortsPco({ scans, resilies, estResilie }: Props) {
  const [saisie, setSaisie] = useState('');
  const pco = normaliserPco(saisie);
  const ports = useMemo(() => (pco ? portsDuPco(pco, scans, estResilie) : []), [pco, scans, estResilie]);
  const libres = ports.filter((p) => p.etat !== 'occupe').length;

  // ports libérés par résiliation, groupés par PCO (un port repris par un ONU actif n'est plus libre)
  const liberes = useMemo(() => {
    const parPco = new Map<string, number[]>();
    for (const s of resilies) {
      const p = pcoDepuisPortOnu(s.zone, s.portId, s.onuId);
      if (!p || parPco.get(p.pco)?.includes(p.port)) continue;
      const reprise = scans.some((x) => x.zone === s.zone && x.portId === s.portId && x.onuId === s.onuId && !estResilie(x));
      if (reprise) continue;
      parPco.set(p.pco, [...(parPco.get(p.pco) ?? []), p.port].sort((a, b) => a - b));
    }
    return [...parPco.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [resilies, scans, estResilie]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ports libres des PCO</CardTitle>
      </CardHeader>
      <div className="p-4 space-y-4">
        <p className="text-xs text-slate-500">
          Chaque PCO a 8 ports, chaque série 64 ONU. Port ID (0 à 15) = série − 1 ; ONU ID = rang du PCO dans la série × 8 + port du PCO
          (ex. CA1Z021111/1-1 → Port ID 0, ONU ID 1 · CA1Z021111/2-1 → Port ID 0, ONU ID 9). Un ONU résilié libère son port.
        </p>

        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input value={saisie} onChange={(e) => setSaisie(e.target.value)} placeholder="PCO, ex. CA1Z021111/1" className="pl-9 font-mono" aria-label="PCO" />
        </div>
        {saisie.trim() && !pco && <p className="text-xs text-red-600">PCO non reconnu : zone (6 caractères) + hub, série, 11/12/21/22 et /1 ou /2.</p>}

        {pco && (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-800">
              <span className="font-mono">{pco}</span> · {libres} port{libres > 1 ? 's' : ''} libre{libres > 1 ? 's' : ''} sur 8
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ports.map((p) => (
                <div key={p.port} className={`rounded-lg border px-3 py-2 text-xs ${ETAT[p.etat].cls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold font-mono">Port {p.port}</span>
                    <span className="font-semibold">{ETAT[p.etat].label}</span>
                  </div>
                  <p className="mt-1 text-[11px] opacity-80">
                    Port ID {p.portOlt} · ONU ID {p.onuId} · {p.applicationId}
                  </p>
                  {p.scan && (
                    <p className="mt-0.5 text-[11px] font-mono truncate" title={p.scan.snMac}>
                      {p.etat === 'resilie' ? 'ancien : ' : ''}
                      {p.scan.onuName || '—'} {p.scan.snMac ? `· ${p.scan.snMac}` : ''}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="text-sm font-semibold text-slate-800 mb-2">Ports libérés par résiliation ({liberes.reduce((n, [, l]) => n + l.length, 0)})</p>
          {liberes.length === 0 ? (
            <p className="text-xs text-slate-400">Aucun port libéré par une résiliation dans les filtres en cours.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {liberes.map(([p, l]) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSaisie(p)}
                  className="px-2.5 py-1.5 rounded-lg border border-green-300 bg-green-50 text-green-800 text-xs font-mono hover:bg-green-100"
                  title="Voir les 8 ports de ce PCO"
                >
                  {p} : port{l.length > 1 ? 's' : ''} {l.join(', ')}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
