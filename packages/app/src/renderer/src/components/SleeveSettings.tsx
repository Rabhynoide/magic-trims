import { useRef, useSyncExternalStore } from "react";
import { SLEEVE_PRESETS } from "@magic-trims/core";
import { imageToSleeve, SLEEVE_LABELS, sleeveStore } from "../sleeves";

/** Dos de carte (sleeve) : vu par les autres joueurs sur ta bibliothèque et ta main. Appliqué à la prochaine partie. */
export function SleeveSettings() {
  const value = useSyncExternalStore(sleeveStore.subscribe, sleeveStore.get);
  const file = useRef<HTMLInputElement>(null);
  const isPreset =
    value && (SLEEVE_PRESETS as readonly string[]).includes(value);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    const image = await imageToSleeve(f).catch(() => null);
    if (image) sleeveStore.set(image);
  };
  return (
    <>
      <label
        className="gear-row"
        title="Dos de tes cartes, vu par les autres joueurs. Pris en compte à la prochaine partie."
      >
        <span className="gear-label">Dos des cartes (sleeve)</span>
        <span className="gear-control">
          <select
            data-testid="reglage-sleeve"
            value={value ? (isPreset ? value : "perso") : "brun"}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "perso") file.current?.click();
              else sleeveStore.set(v === "brun" ? null : v);
            }}
          >
            {SLEEVE_PRESETS.map((id) => (
              <option key={id} value={id}>
                {SLEEVE_LABELS[id]}
              </option>
            ))}
            <option value="perso">Mon image…</option>
          </select>
        </span>
      </label>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </>
  );
}
