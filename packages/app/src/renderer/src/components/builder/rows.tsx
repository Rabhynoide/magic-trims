import type { MouseEvent } from "react";
import { entryKey, type BuilderEntry, type BuilderGroup, type CardSupport } from "@magic-trims/core";
import { dragProps, type Dragged } from "./common";

// Ce qui est commun aux cartes du deck, au centre (images, piles, liste) et dans la colonne de droite (bandeaux).

export interface DeckPaneActions {
  onQuantity: (entry: BuilderEntry, quantity: number) => void;
  onMenu: (entry: BuilderEntry, x: number, y: number) => void;
  onGroupMenu: (group: BuilderGroup, x: number, y: number) => void;
  /** Carte lâchée sur une zone (et une catégorie, en groupement par catégorie). */
  onDrop: (d: Dragged, zone: "commander" | "main" | "maybe", category?: string | null) => void;
}

/** Ouvre un menu au clic sans que la fenêtre ne le referme aussitôt. */
function menuAt(e: MouseEvent, open: (x: number, y: number) => void) {
  e.preventDefault();
  e.stopPropagation();
  open(e.clientX, e.clientY);
}

export interface RowProps {
  entry: BuilderEntry;
  category: string | null;
  problems: string[] | undefined;
  support: CardSupport | undefined;
  missing: boolean;
  actions: DeckPaneActions;
}

export const rowProps = (p: RowProps) => ({
  "data-testid": "carte-deck",
  "data-card-name": p.entry.card.name,
  "data-quantity": p.entry.quantity,
  "data-zone": p.entry.zone,
  "data-possedee": p.missing ? "non" : undefined,
  onContextMenu: (e: MouseEvent) => menuAt(e, (x, y) => p.actions.onMenu(p.entry, x, y)),
  onClick: (e: MouseEvent) => menuAt(e, (x, y) => p.actions.onMenu(p.entry, x, y)),
  ...dragProps(() => ({ from: "deck", key: entryKey(p.entry), category: p.category })),
});

export function QuantityButtons(props: RowProps) {
  const { entry, actions } = props;
  const stop = (n: number) => (e: MouseEvent) => {
    e.stopPropagation();
    actions.onQuantity(entry, n);
  };
  return (
    <>
      <button data-testid="moins" title={entry.quantity > 1 ? "Un exemplaire de moins" : "Retirer"} onClick={stop(entry.quantity - 1)}>
        −
      </button>
      {entry.zone !== "commander" && (
        <button data-testid="plus" title="Un exemplaire de plus" onClick={stop(entry.quantity + 1)}>
          +
        </button>
      )}
    </>
  );
}

export function ProblemMark(props: { problems: string[] | undefined; className?: string }) {
  if (!props.problems) return null;
  return (
    <span className={props.className} title={props.problems.join("\n")} data-testid="probleme-carte">
      ⚠
    </span>
  );
}

export function GroupHeading(props: { group: BuilderGroup; actions: DeckPaneActions }) {
  const g = props.group;
  return (
    <h3>
      {g.label} <span data-testid="groupe-nombre">{g.count}</span>
      <button className="builder-group-menu" title="Actions sur ce groupe" aria-label={`Actions sur le groupe ${g.label}`} onClick={(e) => menuAt(e, (x, y) => props.actions.onGroupMenu(g, x, y))}>
        ⋯
      </button>
    </h3>
  );
}
