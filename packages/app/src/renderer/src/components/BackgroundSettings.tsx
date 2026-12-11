import { useSyncExternalStore } from "react";
import { BACKGROUNDS, tableBackground, type BackgroundId } from "../table-bg";

/** Fond de la table (propre à ce PC). */
export function BackgroundSettings() {
  const prefs = useSyncExternalStore(tableBackground.subscribe, tableBackground.getPrefs);
  return (
    <label className="gear-row" title="Fond de la table, visible par toi seul.">
      <span className="gear-label">Fond de table</span>
      <span className="gear-control">
        <select
          data-testid="reglage-fond"
          value={prefs.id}
          onChange={(e) => tableBackground.set({ id: e.target.value as BackgroundId })}
        >
          {BACKGROUNDS.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}
