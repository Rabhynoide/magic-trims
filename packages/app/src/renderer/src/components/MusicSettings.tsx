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
    <span className="inline sound-settings" title="Musique d'ambiance discrète, entendue par toi seul">
      <label className="inline">
        <input type="checkbox" data-testid="reglage-musique" checked={p.music} onChange={(e) => audio.setPrefs({ music: e.target.checked })} />
        Musique
      </label>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={p.musicVolume}
        disabled={!p.music}
        aria-label="Volume de la musique"
        onChange={(e) => audio.setPrefs({ musicVolume: Number(e.target.value) })}
      />
      <select
        data-testid="reglage-musique-source"
        value={p.musicSource}
        aria-label="Source de la musique"
        onChange={(e) => {
          const source = e.target.value === "dossier" ? "dossier" : "integree";
          audio.setPrefs({ musicSource: source });
          if (source === "dossier" && !dossier) void choisir();
        }}
      >
        <option value="integree">Morceaux intégrés</option>
        <option value="dossier">Mon dossier</option>
      </select>
      {p.musicSource === "dossier" && (
        <button type="button" onClick={() => void choisir()} title={dossier ? dossier.chemin : "Aucun dossier choisi"}>
          {dossier ? `Dossier (${dossier.fichiers.length} fichier${dossier.fichiers.length > 1 ? "s" : ""})…` : "Choisir le dossier…"}
        </button>
      )}
    </span>
  );
}
