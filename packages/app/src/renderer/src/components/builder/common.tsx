import { useEffect, useState, useSyncExternalStore, type DragEvent, type HTMLAttributes, type ReactNode } from "react";
import type { CardData, CardSupport } from "@magic-trims/core";
import { dataImage, supportHint, supportOf } from "../../cards";
import { localizer } from "../../localization";
import { useHoverZoom } from "../useHoverZoom";

/** Se rafraîchit quand une traduction arrive. */
export const useLocalized = () => useSyncExternalStore(localizer.subscribe, () => localizer.version);

/** Nom affiché d'une carte (langue du joueur, anglais en repli). */
export const shownName = (card: CardData): string => localizer.card(card).localized?.name ?? card.name;

/** Même nom, sans demander la traduction si elle n'est pas déjà là (toute une collection à la fois). */
export const nomConnu = (card: CardData): string => localizer.connue(card)?.name ?? card.name;

const known = new Map<string, CardSupport>();
/**
 * Ce que le moteur gère de chaque carte. Le calcul prend quelques millisecondes par carte : il se fait par
 * petits paquets pour ne pas figer l'écran (`undefined` : pas encore calculé).
 */
export function useSupports(cards: CardData[]): (card: CardData) => CardSupport | undefined {
  const [, refresh] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      const todo = cards.filter((c) => !known.has(c.oracleId)).slice(0, 12);
      if (todo.length === 0) return;
      for (const c of todo) known.set(c.oracleId, supportOf(c));
      refresh((n) => n + 1);
      timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [cards]);
  return (card) => known.get(card.oracleId);
}

/** Pastille « gérée par le moteur » ; `onlyGaps` : seulement si elle ne l'est pas entièrement (le ✓ cacherait le coût de mana). */
export function SupportBadge(props: { support: CardSupport | undefined; onlyGaps?: boolean }) {
  const s = props.support;
  if (!s || (props.onlyGaps && s.level === "full")) return null;
  const title = s.level === "full" ? "Gérée entièrement par le moteur." : `${supportHint(s)}\nUn deck qui la contient ne peut pas être joué pour l'instant.`;
  return (
    <span className={`deck-card-support ${s.level}`} title={title} data-testid="support-carte" data-level={s.level}>
      {s.level === "full" ? "✓" : s.level === "partial" ? "½" : "✋"}
    </span>
  );
}

/** Une carte en image (texte sans image), agrandie au survol ; `children` : boutons et pastilles posés dessus. */
export function CardImageTile(props: { card: CardData } & HTMLAttributes<HTMLDivElement>) {
  const { card, className, children, ...rest } = props;
  const data = localizer.card(card);
  const zoom = useHoverZoom(data);
  const img = dataImage(data, "normal");
  const name = data.localized?.name ?? card.name;
  return (
    <div className={`deck-card builder-card ${className ?? ""}`} data-card-name={card.name} {...rest} {...zoom.handlers}>
      {zoom.portal}
      {img ? (
        <img src={img} alt={name} loading="lazy" draggable={false} />
      ) : (
        <div className="deck-card-text">
          <strong>{name}</strong>
          <span>{data.localized?.typeLine ?? card.typeLine}</span>
        </div>
      )}
      {children}
    </div>
  );
}

/** Carte ou ligne du deck en train d'être glissée (glisser-déposer interne à l'éditeur). */
export type Dragged = { from: "search"; card: CardData } | { from: "deck"; key: string; category: string | null };
export const drag: { current: Dragged | null } = { current: null };

/** Zone où l'on peut lâcher une carte. */
export function DropZone(props: { onDrop: (d: Dragged) => void; className?: string; children: ReactNode; testId?: string }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`${props.className ?? ""} ${over ? "drop-over" : ""}`}
      data-testid={props.testId}
      onDragOver={(e) => {
        if (!drag.current) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        if (drag.current) props.onDrop(drag.current);
        drag.current = null;
      }}
    >
      {props.children}
    </div>
  );
}

export const dragProps = (d: () => Dragged) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    drag.current = d();
    e.dataTransfer.effectAllowed = "copyMove";
    e.dataTransfer.setData("text/plain", "");
  },
  onDragEnd: () => {
    drag.current = null;
  },
});
