import { useEffect, useRef, useSyncExternalStore } from "react";
import { audio } from "../sfx";
import { LecteurMusique, PISTES_INTEGREES, type Piste } from "../music";

/** Joue la musique d'ambiance pendant la partie, d'après les réglages ; ne rend rien. */
export function MusicPlayer() {
  const p = useSyncExternalStore(audio.subscribe, audio.getPrefs);
  const lecteur = useRef<LecteurMusique | null>(null);
  lecteur.current ??= new LecteurMusique();

  useEffect(() => {
    const l = lecteur.current!;
    if (!p.music || p.musicVolume <= 0) {
      l.arreter();
      return;
    }
    if (p.musicSource === "integree") {
      l.demarrer(PISTES_INTEGREES, p.musicVolume);
      return;
    }
    let annule = false;
    void (window.magic?.musique.dossier() ?? Promise.resolve(null)).then((d) => {
      if (annule) return;
      const pistes: Piste[] = (d?.fichiers ?? []).map((f) => ({ nom: f, fichier: f }));
      if (pistes.length > 0) l.demarrer(pistes, p.musicVolume);
      else l.arreter();
    });
    return () => {
      annule = true;
    };
  }, [p.music, p.musicSource, p.musicVolume > 0]);

  useEffect(() => lecteur.current?.volume(p.musicVolume), [p.musicVolume]);
  useEffect(() => () => lecteur.current?.arreter(), []);
  return null;
}
