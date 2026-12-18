// Motif et commentaire de clôture, tels que l'équipe les a écrits, sur deux lignes :
// « Motif : Fausse etude » / « Commentaire : CST TZ3Z04 1411/1 ». Utilisé par le Programme, la
// Distribution, la Surveillance équipe et les Situations.

export function MotifCommentaire({ motif, commentaire, className = '' }: { motif?: string | null; commentaire?: string | null; className?: string }) {
  const m = (motif ?? '').trim();
  const c = (commentaire ?? '').trim();
  // anciennes clôtures : le commentaire sert de motif, pas besoin de l'afficher deux fois
  const com = c && c !== m ? c : '';
  if (!m && !com) return null;
  return (
    <div className={`text-xs space-y-0.5 ${className}`}>
      {m && (
        <p>
          <span className="opacity-70">Motif : </span>
          <b>{m}</b>
        </p>
      )}
      {com && (
        <p className="whitespace-pre-line">
          <span className="opacity-70">Commentaire : </span>
          <b>{com}</b>
        </p>
      )}
    </div>
  );
}
