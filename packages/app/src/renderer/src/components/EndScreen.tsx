import { de } from "../francais";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { GainCampagne, GameRecap, GameView } from "@magic-trims/core";
import { animationPrefs } from "../animations";
import { localizeLogMessage } from "../cards";
import { session, useSession } from "../session";

/** Écran de fin de partie : victoire, défaite ou égalité ; un clic le ferme. */
export function EndScreen(props: { view: GameView }) {
  const { view } = props;
  const winners = view.outcome.winners;
  const level = useSyncExternalStore(animationPrefs.subscribe, animationPrefs.getLevel);
  const [closed, setClosed] = useState(false);
  useEffect(() => setClosed(false), [view.id, winners === null]);
  const { lobby, playerId, campaignGains } = useSession();
  if (!winners) return null;
  if (closed) return null;
  const mine = winners.includes(view.viewerId);
  // Spectateur : ni victoire ni défaite, seulement le résultat de la partie.
  const result = winners.length === 0 ? "draw" : mine ? "victory" : view.spectator ? "neutral" : "defeat";
  const title = result === "draw" ? "Égalité" : view.spectator ? "Fin de la partie" : result === "victory" ? "Victoire !" : "Défaite";
  // Le vainqueur ne lit pas son propre nom parmi ses coéquipiers.
  const names = winners.filter((id) => id !== view.viewerId).map((id) => view.players[id]!.name).join(" et ");
  const detail = winners.length === 0 ? "Tous les joueurs sont éliminés." : result === "victory" ? "Bien joué !" : `Victoire ${de(names)}.`;
  return (
    <div className={`end-screen ${result} anim-${level}`} data-testid="fin-de-partie" role="status" onClick={() => setClosed(true)}>
      <div className="end-card">
        <h2>{title}</h2>
        <p>{detail}</p>
        {result === "victory" && winners.length > 1 && <p>Avec {names}.</p>}
        {lobby?.config.campagne && !view.spectator && <Gains gains={campaignGains?.gameId === view.id ? campaignGains.gains : null} playerId={playerId} />}
        {view.recap && <Recap view={view} recap={view.recap} />}
        <div className="end-actions">
          {!view.spectator && <BoutonRevanche testid="revanche" />}
          <button className={view.spectator ? "primary" : ""} onClick={() => setClosed(true)}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}

/** Partie de Campagne : pièces gagnées (versées par le serveur ; « en cours » tant qu'il n'a pas répondu). */
function Gains(props: { gains: GainCampagne[] | null; playerId: string | null }) {
  const mine = props.gains?.find((g) => g.playerId === props.playerId);
  const elo = mine?.elo;
  const delta = elo ? elo.apres - elo.avant : 0;
  return (
    <>
      <p data-testid="gains-campagne">
        {!props.gains ? "Pièces : versement en cours…" : !mine ? "Aucune pièce pour cette partie." : mine.issue === "abandon" ? "Abandon : aucune pièce." : `+${mine.pieces} pièces`}
      </p>
      {elo && (
        <p data-testid="elo-campagne">
          Elo : {elo.avant} → <strong>{elo.apres}</strong> ({delta >= 0 ? "+" : "−"}
          {Math.abs(delta)}){elo.provisoire ? " · provisoire" : ""}
        </p>
      )}
    </>
  );
}

/** Récapitulatif : qui a éliminé qui, blessures par joueur, plus gros tour, carte MVP. */
export function Recap({ view, recap }: { view: GameView; recap: GameRecap }) {
  return (
    <div className="end-recap" data-testid="recap-partie" onClick={(e) => e.stopPropagation()}>
      {recap.eliminations.length > 0 && (
        <section data-testid="recap-eliminations">
          <h3>Éliminations</h3>
          <ul>
            {recap.eliminations.map((e) => (
              <li key={e.player}>
                <strong>{e.player}</strong> {e.by ? `éliminé par ${e.by} (${localizeLogMessage(view, e.source ?? "")})` : `éliminé : ${e.reason}`}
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
          Carte MVP : <strong>{localizeLogMessage(view, recap.mvp.card)}</strong> ({recap.mvp.player}, {recap.mvp.amount} blessures).
        </p>
      )}
    </div>
  );
}

/** « Revanche » : sur l'écran de fin, puis au-dessus de « Quitter » une fois cet écran fermé (`barre.tsx`). */
export function BoutonRevanche(props: { testid: string }) {
  const { lobby, playerId } = useSession();
  // Revanche : même salon, mêmes joueurs, mêmes decks ; la partie repart quand tous les joueurs humains l'ont demandée.
  const asked = lobby?.rematch ?? [];
  const waiting = lobby ? lobby.players.filter((p) => !p.isBot && !asked.includes(p.id)) : [];
  const iAsked = playerId !== null && asked.includes(playerId);
  const rematchLabel = iAsked ? `Revanche demandée (en attente ${de(waiting.map((p) => p.name).join(", "))})` : asked.length > 0 ? "Accepter la revanche" : "Revanche";
  return (
    <button
      className="primary"
      data-testid={props.testid}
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
}
