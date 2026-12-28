import { useEffect, useState } from "react";
import type { GameView, PlayerId, VisibleCardView } from "@magic-trims/core";
import { useSession } from "../../session";

/** Un joueur est annoncé après ce temps : les décisions rapides ne font rien clignoter. */
const ATTENTE_MS = 2_000;

/**
 * Sans chrono de réflexion : joueurs que la table attend depuis un moment. Vide quand ce joueur est lui-même
 * attendu (sa barre d'actions le dit déjà) ; avec le chrono, la pastille `TurnClock` joue ce rôle.
 */
export function useAttendus(view: GameView): string[] {
  const { clock, waiting } = useSession();
  const [annonces, setAnnonces] = useState<string[]>([]);
  useEffect(() => {
    setAnnonces([]);
    if (waiting.length === 0) return;
    const timer = setTimeout(() => setAnnonces(waiting), ATTENTE_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  return clock || view.outcome.winners || annonces.includes(view.viewerId) ? [] : annonces;
}

/**
 * Joueur dont un choix bloque la pile (cibles, modes, cartes, regard, Oui / Non) : l'arbitre refuse tout passage de
 * priorité tant qu'il n'a pas répondu (`passPriority`).
 */
export function choixBloquant(view: Pick<GameView, "stack">): PlayerId | null {
  for (const objet of view.stack) {
    if (objet.hidden) continue;
    const c = objet as VisibleCardView;
    if (c.cardChoice) return c.cardChoice.playerId ?? c.controllerId;
    if ((c.modes && !c.modes.chosen) || (c.scry && !c.scry.done)) return c.controllerId;
    if (c.ability?.awaitingDecision) return c.ability.decider ?? c.controllerId;
    if (c.newTargets) return c.retargetBy ?? c.controllerId;
    if (c.ability?.needsTargets) return c.ability.targetChooser ?? c.controllerId;
  }
  return null;
}
