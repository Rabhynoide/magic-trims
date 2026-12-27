import { useState } from "react";

/** Nombre entier gardé entre `min` et `max` ; `null` si le texte n'est pas un nombre. */
export function lireNombre(texte: string, min: number, max: number): number | null {
  const n = Number(texte);
  return texte.trim() === "" || !Number.isFinite(n) ? null : Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * Nombre dont la valeur vit sur le serveur : le texte tapé reste au joueur jusqu'à ce qu'il valide (Entrée ou sortie du
 * champ). Envoyé à chaque frappe, il serait remplacé par la réponse du serveur au milieu de la saisie.
 */
export function ChampNombre(props: { valeur: number; min: number; max: number; disabled?: boolean; testid?: string; onValider(valeur: number): void }) {
  const [texte, setTexte] = useState<string | null>(null);
  const valider = () => {
    const n = texte === null ? null : lireNombre(texte, props.min, props.max);
    if (n !== null && n !== props.valeur) props.onValider(n);
    setTexte(null);
  };
  return (
    <input
      type="number"
      min={props.min}
      max={props.max}
      value={texte ?? props.valeur}
      disabled={props.disabled}
      data-testid={props.testid}
      onChange={(e) => setTexte(e.target.value)}
      onBlur={valider}
      onKeyDown={(e) => {
        if (e.key === "Enter") valider();
      }}
    />
  );
}
