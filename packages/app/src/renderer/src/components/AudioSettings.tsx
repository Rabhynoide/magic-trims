import { useSyncExternalStore } from "react";
import { audio } from "../sfx";

/** Effets sonores de la table et volume de la musique (propres à ce PC ; le son de priorité a son réglage). */
export function AudioSettings() {
  const p = useSyncExternalStore(audio.subscribe, audio.getPrefs);
  return (
    <span className="inline sound-settings" title="Pioche, sorts, engagement, dégâts, morts, gain de PV, fin de partie (entendus par toi seul)">
      <label className="inline">
        <input
          type="checkbox"
          data-testid="reglage-effets"
          checked={p.effects}
          onChange={(e) => {
            audio.setPrefs({ effects: e.target.checked });
            if (e.target.checked) audio.play("cast", true);
          }}
        />
        Effets sonores
      </label>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={p.effectsVolume}
        disabled={!p.effects}
        aria-label="Volume des effets sonores"
        onChange={(e) => audio.setPrefs({ effectsVolume: Number(e.target.value) })}
        onPointerUp={() => audio.play("cast")}
      />
    </span>
  );
}
