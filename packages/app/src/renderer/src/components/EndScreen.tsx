import { useEffect, useState, useSyncExternalStore } from "react";
import type { GameRecap, GameView } from "@magic-trims/core";
import { animationPrefs } from "../animations";
import { session, useSession } from "../session";

/** Écran de fin de partie : victoire, défaite ou égalité ; un clic le ferme. */
export function EndScreen(props: { view: GameView }) {
  const { view } = props;
  const winners = view.outcome.winners;
  const level = useSyncExternalStore(animationPrefs.subscribe, animationPrefs.getLevel);
  const [closed, setClosed] = useState(false);
  useEffect(() => setClosed(false), [view.id, winners === null]);
  const { lobby, playerId } = useSession();
  if (!winners) return null;
  // Revanche : même salon, mêmes joueurs, mêmes decks ; la partie repart quand tous les joueurs humains l'ont demandée.
  const asked = lobby?.rematch ?? [];
  const waiting = lobby ? lobby.players.filter((p) => !p.isBot && !asked.includes(p.id)) : [];
  const iAsked = playerId !== null && asked.includes(playerId);
  const rematchLabel = iAsked ? `Revanche demandée (en attente de ${waiting.map((p) => p.name).join(", ")})` : asked.length > 0 ? "Accepter la revanche" : "Revanche";
  const rematchButton = !view.spectator && (
    <button
      className="primary"
      data-testid="revanche"
      data-demandee={iAsked ? "oui" : "non"}
      disabled={iAsked}
      onClick={(e) => {
        e.stopPropagation();
        session.rematch();
      }}
    >
      {rematchLabel}
    </button>
  );
  if (closed) return rematchButton ? <div className="rematch-floating">{rematchButton}</div> : null;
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
        {view.recap && <Recap recap={view.recap} />}
        <div className="end-actions">
          {rematchButton}
          <button className="primary" onClick={() => setClosed(true)}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}

/** Récapitulatif : qui a éliminé qui, blessures par joueur, plus gros tour, carte MVP. */
function Recap({ recap }: { recap: GameRecap }) {
  return (
    <div className="end-recap" data-testid="recap-partie" onClick={(e) => e.stopPropagation()}>
      {recap.eliminations.length > 0 && (
        <section data-testid="recap-eliminations">
          <h3>Éliminations</h3>
          <ul>
            {recap.eliminations.map((e) => (
              <li key={e.player}>
                <strong>{e.player}</strong> {e.by ? `éliminé par ${e.by} (${e.source})` : `éliminé : ${e.reason}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {recap.damage.length > 0 && (
        <section data-testid="recap-degats">
          <h3>Blessures infligées</h3>
          <ul>
            {recap.damage.map((d) => (
              <li key={d.player}>
                <strong>{d.player}</strong> {d.amount}
              </li>
            ))}
          </ul>
        </section>
      )}
      {recap.biggestTurn && (
        <p data-testid="recap-gros-tour">
          Plus gros tour : <strong>{recap.biggestTurn.player}</strong>, {recap.biggestTurn.amount} blessures au tour {recap.biggestTurn.turn}.
        </p>
      )}
      {recap.mvp && (
        <p data-testid="recap-mvp">
          Carte MVP : <strong>{recap.mvp.card}</strong> ({recap.mvp.player}, {recap.mvp.amount} blessures).
        </p>
      )}
    </div>
  );
}
