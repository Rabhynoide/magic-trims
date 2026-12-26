import type { CardData } from "@magic-trims/core";
import { imageCarte, nomAffiche } from "./cartes-edition";

export const RARETES: Record<string, string> = { c: "Commune", u: "Peu commune", r: "Rare", m: "Mythique", s: "Spéciale", b: "Terrain de base" };

/** Une carte dans une grille : image (ou nom si l'image manque), grisée si elle n'est pas possédée. */
export function Tuile(props: {
  data: CardData | undefined;
  nom: string;
  rarete?: string;
  grisee?: boolean;
  nouveau?: boolean;
  /** Pièces rendues pour un doublon. */
  pieces?: number;
  delai?: number;
  onClick?: () => void;
  testid?: string;
}) {
  const image = imageCarte(props.data);
  const nom = nomAffiche(props.data, props.nom);
  const Balise = props.onClick ? "button" : "div";
  return (
    <Balise
      type={props.onClick ? "button" : undefined}
      className={`camp-tuile ${props.grisee ? "grisee" : ""} ${props.delai !== undefined ? "revele" : ""} rarete-${props.rarete ?? "c"}`}
      style={props.delai !== undefined ? { animationDelay: `${props.delai}ms` } : undefined}
      onClick={props.onClick}
      title={nom}
      data-testid={props.testid ?? "tuile"}
      data-card-name={props.nom}
    >
      {image ? <img src={image} alt={nom} loading="lazy" draggable={false} /> : <span className="camp-tuile-nom">{nom}</span>}
      {props.nouveau && <span className="camp-marque nouveau">Nouveau</span>}
      {props.pieces !== undefined && props.pieces > 0 && <span className="camp-marque doublon">Doublon +{props.pieces} 🪙</span>}
    </Balise>
  );
}
