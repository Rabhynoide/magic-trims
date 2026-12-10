import type { GameView } from "@magic-trims/core";
import { cardData, cardImage, cardName, cardText } from "../cards";
import { useUi } from "../ui-store";
import { AbilityPanel } from "./AbilityPanel";

/** Hauteur de la carte agrandie au survol, en part de la hauteur de la fenêtre (≈ 375 px de large en 1080p, demande du user). */
const ZOOM_SHARE = 0.55;
/** Taille de la carte agrandie, relative à la fenêtre (format Scryfall 488 × 680). */
export function zoomSize(): { width: number; height: number } {
  const height = Math.round(window.innerHeight * ZOOM_SHARE);
  return { width: Math.round((height * 488) / 680), height };
}
const GAP = 12;
export const ZOOM_PANEL = 250;

/** La carte survolée, agrandie à côté d'elle. */
export function CardZoom(props: { view: GameView }) {
  const { zoom } = useUi();
  if (!zoom || zoom.card.hidden) return null;
  const { card, rect } = zoom;
  const img = cardImage(props.view, card, "normal");
  const data = cardData(props.view, card);
  if (!img && !data) return null;

  const { left, top, panelLeft } = zoomLayout(rect);
  const { width, height } = zoomSize();
  const text = data ? cardText(data, card.faceIndex) : null;

  return (
    <>
      <AbilityPanel view={props.view} card={card} className="zoom-abilities" style={{ left: panelLeft, top, width: ZOOM_PANEL }} />
      <div className="card-zoom" style={{ left, top, width, height: img ? height : "auto" }}>
        {img ? (
          <img src={img} alt={cardName(props.view, card)} />
        ) : (
          text && (
            <div className="preview-text">
              <strong>{text.name}</strong> {data?.manaCost}
              <div>{text.typeLine}</div>
              <p>{text.oracleText}</p>
            </div>
          )
        )}
      </div>
    </>
  );
}

/**
 * Place de la carte agrandie et de l'encart des capacités : à droite de la
 * carte survolée s'il y a la place, sinon à gauche ; toujours dans la fenêtre.
 */
export function zoomLayout(rect: { left: number; top: number; right: number; bottom: number }) {
  const { width: WIDTH, height: HEIGHT } = zoomSize();
  const PANEL = ZOOM_PANEL;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = rect.right + GAP;
  const onRight = left + WIDTH + GAP + PANEL <= vw - 8;
  if (!onRight) left = rect.left - GAP - WIDTH;
  left = Math.max(8, Math.min(left, vw - WIDTH - 8));
  // L'encart des capacités, du côté où il y a de la place.
  const panelLeft = left + WIDTH + GAP + PANEL <= vw - 8 ? left + WIDTH + GAP : Math.max(8, left - GAP - PANEL);
  const top = Math.max(8, Math.min((rect.top + rect.bottom) / 2 - HEIGHT / 2, vh - HEIGHT - 8));
  return { left, top, panelLeft };
}
