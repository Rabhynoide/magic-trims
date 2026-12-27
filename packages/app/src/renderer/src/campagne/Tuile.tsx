import type { CardData } from "@magic-trims/core";
import { useHoverZoom } from "../components/useHoverZoom";
import { localizer } from "../localization";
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
  /** Prix à l'unité d'une carte manquante. */
  prix?: number;
  onClick?: () => void;
  testid?: string;
  /** Survol : la carte s'affiche en grand (ouverture d'un booster). */
  zoomable?: boolean;
}) {
  const image = imageCarte(props.data);
  const nom = nomAffiche(props.data, props.nom);
  const zoom = useHoverZoom(props.zoomable && props.data ? localizer.card(props.data) : undefined);
  const Balise = props.onClick ? "button" : "div";
  return (
    <Balise
      type={props.onClick ? "button" : undefined}
      className={`camp-tuile ${props.grisee ? "grisee" : ""} ${props.delai !== undefined ? "revele" : ""} rarete-${props.rarete ?? "c"}`}
      style={props.delai !== undefined ? { animationDelay: `${props.delai}ms` } : undefined}
      onClick={props.onClick}
      title={props.zoomable && props.data ? undefined : nom}
      aria-label={props.prix !== undefined ? `${nom}, manquante, ${props.prix} pièces` : undefined}
      {...zoom.handlers}
      data-testid={props.testid ?? "tuile"}
      data-card-name={props.nom}
    >
      {zoom.portal}
      {image ? <img src={image} alt={nom} loading="lazy" draggable={false} /> : <span className="camp-tuile-nom">{nom}</span>}
      {props.prix !== undefined && <span className="camp-marque prix">{props.prix} 🪙</span>}
      {props.nouveau && <span className="camp-marque nouveau">Nouveau</span>}
      {props.pieces !== undefined && props.pieces > 0 && <span className="camp-marque doublon">Doublon +{props.pieces} 🪙</span>}
    </Balise>
  );
}
