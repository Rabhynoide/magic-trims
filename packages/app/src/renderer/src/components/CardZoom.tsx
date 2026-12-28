import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { counterLabel, faceTexts, KEYWORD_HELP, otherFaceIndex, rappelsMotsCles, type GameView, type VisibleCardView } from "@magic-trims/core";
import { cardData, cardImage, cardName } from "../cards";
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

/** Marqueurs et états présents sur la carte (marqueurs, blessures, engagement, attachement). */
function cardMarkers(card: VisibleCardView): string[] {
  const out = Object.entries(card.counters ?? {})
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${counterLabel(k)}`);
  if (card.damage) out.push(`${card.damage} blessure${card.damage > 1 ? "s" : ""}`);
  if (card.tapped) out.push("engagée");
  if (card.summoningSick) out.push("mal d'invocation");
  if (card.regenerationShield) out.push("bouclier de régénération");
  return out;
}

/**
 * La carte survolée, agrandie à côté d'elle. Pendant le survol : F = voir l'autre
 * face (cartes double face), T = texte traduit et Oracle anglais côte à côte.
 */
export function CardZoom(props: { view: GameView }) {
  const { zoom } = useUi();
  const [flipped, setFlipped] = useState(false);
  const [texts, setTexts] = useState(false);
  const zoomed = zoom && !zoom.card.hidden ? zoom.card : null;
  const key = zoomed?.instanceId ?? null;

  // Une autre carte survolée : retour à l'affichage normal.
  useEffect(() => {
    setFlipped(false);
    setTexts(false);
  }, [key]);

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      const k = e.key.toLowerCase();
      if (k === "f") setFlipped((f) => !f);
      else if (k === "t") setTexts((t) => !t);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomed]);

  // Textes longs, rappels de mots-clés : la colonne remonte pour tenir dans la fenêtre au lieu de dépasser en bas.
  const colonne = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = colonne.current;
    if (!el) return;
    el.style.transform = "";
    const depasse = el.getBoundingClientRect().bottom - (window.innerHeight - 8);
    const place = el.offsetTop - 8;
    if (depasse > 0 && place > 0) el.style.transform = `translateY(${-Math.min(depasse, place)}px)`;
  });

  if (!zoom || !zoomed) return null;
  const { rect } = zoom;
  const card = zoomed as VisibleCardView;
  const data = cardData(props.view, card);
  // Une carte face cachée ne montre jamais son autre face (ni sa vraie identité).
  const other = data && !card.faceDown ? otherFaceIndex(data, card.faceIndex) : null;
  const showOther = flipped && other !== null;
  const shown: VisibleCardView = showOther ? { ...card, faceIndex: other, effects: [] } : card;
  const img = cardImage(props.view, shown, "normal");
  if (!img && !data) return null;

  const { left, top, panelLeft } = zoomLayout(rect);
  const { width, height } = zoomSize();
  const ft = data ? faceTexts(data, shown.faceIndex) : null;
  const markers = showOther ? [] : cardMarkers(card);
  const rappels = data && !card.faceDown ? rappelsMotsCles(data, shown.faceIndex) : [];
  const hints = [other !== null ? `F : ${showOther ? "face d'origine" : "autre face"}` : "", data ? `T : ${texts ? "image" : "textes"}` : ""].filter(Boolean).join(" · ");

  return (
    <>
      <AbilityPanel view={props.view} card={shown} className="zoom-abilities" style={{ left: panelLeft, top, width: ZOOM_PANEL }} />
      <div className="zoom-colonne" ref={colonne} style={{ left, top, width }}>
        <div className="card-zoom" style={{ height: img && !texts ? height : "auto", minHeight: texts ? height : undefined }}>
          {texts && ft ? (
            <div className="zoom-texts">
              <div className="zoom-text-col">
                <h4>{ft.translated ? "Traduction" : "Traduction indisponible"}</h4>
                {ft.translated ? <FaceBlock text={ft.translated} cost={data?.faces?.[shown.faceIndex]?.manaCost ?? data?.manaCost} /> : <p className="muted">Cette impression n'a pas de texte traduit : texte anglais ci-contre.</p>}
              </div>
              <div className="zoom-text-col">
                <h4>Oracle (anglais)</h4>
                <FaceBlock text={ft.english} cost={data?.faces?.[shown.faceIndex]?.manaCost ?? data?.manaCost} />
              </div>
            </div>
          ) : img ? (
            <img src={img} alt={cardName(props.view, shown)} />
          ) : (
            ft && (
              <div className="preview-text">
                <FaceBlock text={ft.translated ?? ft.english} cost={data?.faces?.[shown.faceIndex]?.manaCost ?? data?.manaCost} />
              </div>
            )
          )}
        </div>
        {(markers.length > 0 || hints || rappels.length > 0) && (
          <div className="zoom-markers">
            {markers.length > 0 && <div data-testid="zoom-markers">Marqueurs : {markers.join(" · ")}</div>}
            {rappels.length > 0 && (
              <ul className="zoom-keywords" data-testid="zoom-keywords">
                {rappels.map((r) => (
                  <li key={r.motCle}>
                    <strong>{(ft?.translated && KEYWORD_HELP[r.motCle.toLowerCase()]?.name) || r.motCle}</strong> : {r.definition}
                  </li>
                ))}
              </ul>
            )}
            {hints && <div className="zoom-hints">{hints}</div>}
          </div>
        )}
      </div>
    </>
  );
}

function FaceBlock(props: { text: { name: string; typeLine: string; oracleText: string }; cost: string | undefined }) {
  return (
    <>
      <strong>{props.text.name}</strong> {props.cost}
      <div>{props.text.typeLine}</div>
      <p>{props.text.oracleText}</p>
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
