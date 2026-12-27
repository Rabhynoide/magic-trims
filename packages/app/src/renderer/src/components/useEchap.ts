import { useEffect, useRef } from "react";

/** Fenêtres ouvertes, de la première à la dernière : Échap ne ferme que celle du dessus. */
const fenetres: { fermer(): void }[] = [];

/** Pile des fenêtres, sans React (testée à part). Rend la fonction qui retire la fenêtre. */
export function empilerFenetre(fermer: () => void): () => void {
  const f = { fermer };
  fenetres.push(f);
  return () => {
    const i = fenetres.indexOf(f);
    if (i >= 0) fenetres.splice(i, 1);
  };
}

/** Ferme la fenêtre du dessus ; `false` s'il n'y en a pas. */
export function fermerDessus(): boolean {
  const f = fenetres.at(-1);
  f?.fermer();
  return f !== undefined;
}

let ecoute = false;

/** Échap ferme cette fenêtre tant qu'elle est affichée (`ouverte`) et qu'aucune autre n'est ouverte par-dessus. */
export function useEchap(onFermer: () => void, ouverte = true): void {
  // La fonction change à chaque rendu : la place dans la pile, elle, ne doit pas bouger.
  const courante = useRef(onFermer);
  courante.current = onFermer;
  useEffect(() => {
    if (!ouverte) return;
    if (!ecoute) {
      ecoute = true;
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") fermerDessus();
      });
    }
    return empilerFenetre(() => courante.current());
  }, [ouverte]);
}
