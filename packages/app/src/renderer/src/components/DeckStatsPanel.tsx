import { useMemo, useState } from "react";
import { deckComposition, drawOpeningHand, keptHandSize, MANA_COLORS, randomSeed, cardTypeGroup, CARD_TYPE_GROUPS, type CardData } from "@magic-trims/core";
import { dataImage } from "../cards";
import { localizer } from "../localization";
import { ManaText } from "./ManaText";
import type { DeckCardEntry } from "./DeckCardsModal";

const COLOR_NAMES: Record<string, string> = { W: "Blanc", U: "Bleu", B: "Noir", R: "Rouge", G: "Vert" };

/** Cartes du deck qui ont leurs données complètes (nécessaires pour compter les coûts). */
function withData(entries: DeckCardEntry[]): { card: CardData; quantity: number }[] {
  return entries.flatMap((e) => (e.data ? [{ card: e.data, quantity: e.quantity }] : []));
}

/** Courbe de mana, symboles de couleur face aux sources de mana. */
export function DeckStatsPanel(props: { commanders: DeckCardEntry[]; cards: DeckCardEntry[] }) {
  const stats = useMemo(() => deckComposition(withData([...props.commanders, ...props.cards])), [props.commanders, props.cards]);
  const maxCurve = Math.max(1, ...stats.curve);
  const pipTotal = MANA_COLORS.reduce((n, c) => n + stats.pips[c], 0);
  const colors = MANA_COLORS.filter((c) => stats.pips[c] > 0 || stats.sources[c] > 0);
  return (
    <div className="deck-stats" data-testid="stats-deck">
      <p className="deck-stats-summary" data-testid="stats-resume">
        {stats.total} cartes · {stats.lands} terrains · {stats.spells} autres cartes · valeur de mana moyenne{" "}
        {stats.averageManaValue.toFixed(2).replace(".", ",")}
      </p>
      <h3>Courbe de mana</h3>
      <div className="deck-curve" data-testid="stats-courbe">
        {stats.curve.map((n, i) => (
          <div key={i} className="deck-curve-col" data-testid={`courbe-${i}`} data-count={n}>
            <span className="deck-curve-n">{n}</span>
            <div className="deck-curve-bar" style={{ height: `${(n / maxCurve) * 100}%` }} />
            <span className="deck-curve-label">{i === 7 ? "7+" : i}</span>
          </div>
        ))}
      </div>
      <h3>Couleurs : symboles des coûts et sources de mana</h3>
      {colors.length === 0 ? (
        <p className="hint">Aucun symbole de couleur ni source colorée.</p>
      ) : (
        <table className="deck-colors-table" data-testid="stats-couleurs">
          <thead>
            <tr>
              <th>Couleur</th>
              <th>Symboles</th>
              <th>Part</th>
              <th title="Terrains, pierres de mana et créatures qui produisent cette couleur">Sources</th>
            </tr>
          </thead>
          <tbody>
            {colors.map((c) => (
              <tr key={c} data-testid={`couleur-${c}`} data-pips={stats.pips[c]} data-sources={stats.sources[c]}>
                <td>
                  <ManaText text={`{${c}}`} /> {COLOR_NAMES[c]}
                </td>
                <td>{stats.pips[c]}</td>
                <td>{pipTotal > 0 ? Math.round((stats.pips[c] / pipTotal) * 100) : 0} %</td>
                <td>{stats.sources[c]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Types</h3>
      <p className="hint">
        {CARD_TYPE_GROUPS.filter((g) => stats.types[g.id]).map((g) => `${g.label} ${stats.types[g.id]}`).join(" · ")}
      </p>
    </div>
  );
}

/** Mains d'essai : 7 cartes de la bibliothèque (hors commandants), mulligan de Commander (le premier est gratuit). */
export function TestHandPanel(props: { cards: DeckCardEntry[] }) {
  const library = useMemo(() => props.cards.flatMap((e) => Array.from({ length: e.quantity }, () => e)), [props.cards]);
  const [state, setState] = useState(() => ({ ...drawOpeningHand(library, randomSeed()), mulligans: 0 }));
  /** Positions (dans la main) des cartes remises sous la bibliothèque. */
  const [bottom, setBottom] = useState<number[]>([]);
  const kept = keptHandSize(state.mulligans);
  const toBottom = 7 - kept;
  const deal = (mulligans: number) => {
    setState({ ...drawOpeningHand(library, state.seed), mulligans });
    setBottom([]);
  };
  const toggle = (i: number) => setBottom((b) => (b.includes(i) ? b.filter((x) => x !== i) : b.length < toBottom ? [...b, i] : b));
  const hand = state.hand.filter((_, i) => !bottom.includes(i));
  const lands = hand.filter((e) => cardTypeGroup(e.support.typeLine) === "land").length;
  if (library.length < 7) return <p className="hint">Il faut au moins 7 cartes dans la bibliothèque.</p>;
  return (
    <div className="deck-hand" data-testid="main-essai">
      <div className="deck-cards-bar">
        <span data-testid="main-resume" data-lands={lands} data-mulligans={state.mulligans}>
          {state.mulligans === 0 ? "Main de 7 cartes" : `Mulligan ${state.mulligans} : garde ${kept} cartes`} · {lands} terrain{lands > 1 ? "s" : ""} sur {hand.length}
        </span>
        <button data-testid="nouvelle-main" onClick={() => deal(0)}>
          Nouvelle main
        </button>
        <button data-testid="mulligan" disabled={state.mulligans >= 6} onClick={() => deal(state.mulligans + 1)}>
          Mulligan
        </button>
      </div>
      {toBottom > 0 && (
        <p className="hint" data-testid="main-dessous">
          Clique sur {toBottom} carte{toBottom > 1 ? "s" : ""} pour {toBottom > 1 ? "les" : "la"} remettre sous la bibliothèque ({bottom.length}/{toBottom}).
        </p>
      )}
      <div className="deck-cards-grid">
        {state.hand.map((e, i) => (
          <HandCard key={`${i}-${e.support.name}`} entry={e} dimmed={bottom.includes(i)} onClick={toBottom > 0 ? () => toggle(i) : undefined} />
        ))}
      </div>
    </div>
  );
}

function HandCard(props: { entry: DeckCardEntry; dimmed: boolean; onClick: (() => void) | undefined }) {
  const data = props.entry.data ? localizer.card(props.entry.data) : undefined;
  const img = data ? dataImage(data, "normal") : null;
  const name = data?.localized?.name ?? props.entry.support.name;
  return (
    <div
      className={`deck-card ${props.dimmed ? "dimmed" : ""} ${props.onClick ? "clickable" : ""}`}
      data-testid="carte-main"
      data-card-name={props.entry.support.name}
      data-dimmed={props.dimmed}
      onClick={props.onClick}
    >
      {img ? (
        <img src={img} alt={name} draggable={false} />
      ) : (
        <div className="deck-card-text">
          <strong>{name}</strong>
          <span>{props.entry.support.typeLine}</span>
        </div>
      )}
    </div>
  );
}
