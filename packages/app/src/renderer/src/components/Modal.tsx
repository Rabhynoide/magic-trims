import { useEffect, useState, type ReactNode } from "react";

/**
 * Fenêtre modale. `peek` : le joueur peut la masquer pour regarder la table (champ de bataille,
 * cimetières, pile) avant de répondre ; une pastille « Revenir au choix » la rouvre.
 */
export function Modal(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; peek?: boolean }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);
  if (hidden) {
    return (
      <button className="peek-return primary" onClick={() => setHidden(false)}>
        Revenir au choix : {props.title}
      </button>
    );
  }
  return (
    <div className="modal-backdrop" onMouseDown={props.onClose}>
      <div className={`modal ${props.wide ? "modal-wide" : ""}`} onMouseDown={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <h2>{props.title}</h2>
          {props.peek && (
            <button className="link small" onClick={() => setHidden(true)} title="Masquer la fenêtre pour regarder la table">
              Voir la table
            </button>
          )}
          <button className="icon-button" onClick={props.onClose} aria-label="Fermer">
            ×
          </button>
        </header>
        <div className="modal-body">{props.children}</div>
      </div>
    </div>
  );
}
