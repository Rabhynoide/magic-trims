import { useEffect, useState, useSyncExternalStore } from "react";
import { audio } from "../sfx";
import type { DossierMusique } from "../music";

/** Musique d'ambiance (propre à ce PC) : activation, volume séparé des effets, morceaux intégrés ou dossier perso. */
export function MusicSettings() {
  const p = useSyncExternalStore(audio.subscribe, audio.getPrefs);
  const [dossier, setDossier] = useState<DossierMusique>(null);
  useEffect(() => {
    void window.magic?.musique.dossier().then(setDossier);
  }, []);
  const choisir = async () => {
    const d = await window.magic?.musique.choisirDossier();
    if (d) setDossier(d);
  };
  return (
    <>
      <label
        className="gear-row"
        title="Musique d'ambiance discrète, entendue par toi seul"
      >
        <span className="gear-label">Musique</span>
        <span className="gear-control">
          <input
            type="checkbox"
            data-testid="reglage-musique"
            checked={p.music}
            onChange={(e) => audio.setPrefs({ music: e.target.checked })}
          />
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={p.musicVolume}
            disabled={!p.music}
            aria-label="Volume de la musique"
            onChange={(e) =>
              audio.setPrefs({ musicVolume: Number(e.target.value) })
            }
          />
        </span>
      </label>
      <label className="gear-row">
        <span className="gear-label">Source musicale</span>
        <span className="gear-control">
          <select
            data-testid="reglage-musique-source"
            value={p.musicSource}
            aria-label="Source de la musique"
            onChange={(e) => {
              const source =
                e.target.value === "dossier" ? "dossier" : "integree";
              audio.setPrefs({ musicSource: source });
              if (source === "dossier" && !dossier) void choisir();
            }}
          >
            <option value="integree">Morceaux intégrés</option>
            <option value="dossier">Mon dossier</option>
          </select>
        </span>
      </label>
      {p.musicSource === "dossier" && (
        <div className="gear-row">
          <span className="gear-label">Dossier</span>
          <span className="gear-control">
            <button
              type="button"
              onClick={() => void choisir()}
              title={dossier ? dossier.chemin : "Aucun dossier choisi"}
            >
              {dossier
                ? `${dossier.fichiers.length} fichier${dossier.fichiers.length > 1 ? "s" : ""}…`
                : "Choisir…"}
            </button>
          </span>
        </div>
      )}
    </>
  );
}
