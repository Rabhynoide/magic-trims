import { useEffect, useState, useSyncExternalStore } from "react";
import type { GameView } from "@magic-trims/core";
import { animationPrefs } from "../animations";

/** Écran de fin de partie : victoire, défaite ou égalité ; un clic le ferme. */
export function EndScreen(props: { view: GameView }) {
  const { view } = props;
  const winners = view.outcome.winners;
  const level = useSyncExternalStore(animationPrefs.subscribe, animationPrefs.getLevel);
  const [closed, setClosed] = useState(false);
  useEffect(() => setClosed(false), [view.id, winners === null]);
  if (!winners || closed) return null;
  const mine = winners.includes(view.viewerId);
  // Spectateur : ni victoire ni défaite, seulement le résultat de la partie.
  const result = winners.length === 0 ? "draw" : mine ? "victory" : "defeat";
  const title = result === "draw" ? "Égalité" : view.spectator ? "Fin de la partie" : result === "victory" ? "Victoire !" : "Défaite";
  const names = winners.map((id) => view.players[id]!.name).join(" et ");
  const detail = winners.length === 0 ? "Tous les joueurs sont éliminés." : result === "victory" ? "Bien joué !" : `Victoire de ${names}.`;
  return (
    <div className={`end-screen ${result} anim-${level}`} data-testid="fin-de-partie" role="status" onClick={() => setClosed(true)}>
      <div className="end-card">
        <h2>{title}</h2>
        <p>{detail}</p>
        {result === "victory" && winners.length > 1 && <p>Avec {names}.</p>}
        <button className="primary" onClick={() => setClosed(true)}>
          Fermer
        </button>
      </div>
    </div>
  );
}
