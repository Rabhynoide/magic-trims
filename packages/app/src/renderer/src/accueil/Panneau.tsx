import type { ReactNode } from "react";

/** Panneau qui glisse sur la droite de l'écran (« Jouer », « Compte et réglages »). */
export function Panneau(props: { titre: string; testid: string; onFermer(): void; children: ReactNode }) {
  return (
    <section className="hp-panneau" aria-label={props.titre} data-testid={props.testid}>
      <div className="hp-panneau-titre">
        <h2>{props.titre}</h2>
        <button className="hp-fermer" aria-label="Fermer" data-testid="fermer-panneau" onClick={props.onFermer}>
          ✕
        </button>
      </div>
      {props.children}
    </section>
  );
}
