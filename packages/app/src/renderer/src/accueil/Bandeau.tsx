import type { ReactNode } from "react";
import type { Espace, Page } from "../espaces";

export interface LienBandeau {
  page: Page;
  titre: string;
  testid: string;
}

/** Bandeau du haut (noir dans les deux modes) : interrupteur Partie libre / Campagne, menus du mode, amis et réglages. */
export function Bandeau(props: {
  espace: Espace;
  onEspace(e: Espace): void;
  page: Page;
  onPage(p: Page): void;
  liens: readonly LienBandeau[];
  /** Elo et pièces (Campagne). */
  solde?: ReactNode;
  /** Menu des amis en ligne et bouton des réglages. */
  outils: ReactNode;
}) {
  const modes: { id: Espace; titre: string }[] = [
    { id: "libre", titre: "Partie libre" },
    { id: "campagne", titre: "Campagne" },
  ];
  return (
    <header className="hp-bandeau">
      <span className="hp-marque">Magic Trims</span>
      <div className="hp-modes" role="tablist" aria-label="Mode de jeu">
        {modes.map((m) => (
          <button key={m.id} role="tab" data-testid={`espace-${m.id}`} aria-selected={props.espace === m.id} onClick={() => props.onEspace(m.id)}>
            {m.titre}
          </button>
        ))}
      </div>
      <nav aria-label="Menu principal" className="hp-nav" role="tablist">
        {props.liens.map((l) => (
          <button key={l.page} role="tab" data-testid={l.testid} aria-selected={props.page === l.page} onClick={() => props.onPage(l.page)}>
            {l.titre}
          </button>
        ))}
      </nav>
      {props.solde}
      <div className="hp-outils">{props.outils}</div>
    </header>
  );
}
