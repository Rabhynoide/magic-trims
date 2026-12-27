import { useEffect, useState } from "react";
import type { GameView } from "@magic-trims/core";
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
