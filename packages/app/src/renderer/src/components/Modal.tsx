import { type ReactNode } from "react";
import { useEchap } from "./useEchap";

/** Fenêtre modale (consultation, réglages). Les choix d'une partie, eux, sont en bas à droite (`screens/table/dock.tsx`). */
export function Modal(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEchap(props.onClose);
  return (
    <div className="modal-backdrop" onMouseDown={props.onClose}>
      <div className={`modal ${props.wide ? "modal-wide" : ""}`} onMouseDown={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <h2>{props.title}</h2>
          <button className="icon-button" onClick={props.onClose} aria-label="Fermer">
            ×
          </button>
        </header>
        <div className="modal-body">{props.children}</div>
      </div>
    </div>
  );
}
