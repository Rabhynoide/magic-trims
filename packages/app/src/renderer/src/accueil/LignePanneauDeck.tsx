import type { SavedDeck } from "../storage";
import { illustrationDeck } from "./illustration";

/** Rappel du deck choisi, en bas du panneau « Jouer ». */
export function LignePanneauDeck(props: { deck: SavedDeck | undefined; onChanger(): void }) {
  const image = illustrationDeck(props.deck);
  return (
    <div className="hp-panneau-deck">
      {image && <img src={image} alt="" />}
      <span>
        <strong>{props.deck?.name ?? "Aucun deck"}</strong>
        <button className="link" onClick={props.onChanger}>
          {props.deck ? "Changer de deck" : "Voir les decks"}
        </button>
      </span>
    </div>
  );
}
