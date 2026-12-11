import { useSyncExternalStore } from "react";
import { animationPrefs, type AnimationLevel } from "../animations";

/** Réglage des animations de la table (propre à ce PC). */
export function AnimationSettings() {
  const level = useSyncExternalStore(
    animationPrefs.subscribe,
    animationPrefs.getLevel,
  );
  return (
    <label
      className="gear-row"
      title="Pioche, cartes jouées, morts, dégâts… « Réduites » garde de brefs fondus ; « Aucune » coupe tout."
    >
      <span className="gear-label">Animations</span>
      <span className="gear-control">
        <select
          data-testid="reglage-animations"
          value={level}
          onChange={(e) =>
            animationPrefs.setLevel(e.target.value as AnimationLevel)
          }
        >
          <option value="full">Complètes</option>
          <option value="reduced">Réduites</option>
          <option value="off">Aucune</option>
        </select>
      </span>
    </label>
  );
}
