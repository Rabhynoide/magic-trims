import { useRef, useSyncExternalStore } from "react";
import { BACKGROUNDS, imageToDataUrl, tableBackground, type BackgroundId } from "../table-bg";

/** Fond de la table (propre à ce PC) : fonds générés ou image du joueur. */
export function BackgroundSettings() {
  const prefs = useSyncExternalStore(tableBackground.subscribe, tableBackground.getPrefs);
  const file = useRef<HTMLInputElement>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    const image = await imageToDataUrl(f).catch(() => null);
    if (image) tableBackground.set({ id: "perso", image });
  };
  return (
    <span className="inline">
      <label className="inline" title="Fond de la table, visible par toi seul. « Mon image… » prend un fichier de ton PC.">
        Fond de table
        <select
          data-testid="reglage-fond"
          value={prefs.id}
          onChange={(e) => {
            const id = e.target.value as BackgroundId;
            if (id === "perso") file.current?.click();
            else tableBackground.set({ id, image: prefs.image });
          }}
        >
          {BACKGROUNDS.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
      </label>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
    </span>
  );
}
