import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CardData } from "@magic-trims/core";
import { ZOOM_DELAY_MS } from "../ui-store";
import { ThumbZoom, type Rect } from "./CommanderThumbs";

/** Zoom au survol d'une carte hors partie (même rendu qu'en partie), après le délai habituel. */
export function useHoverZoom(card: CardData | undefined): {
  handlers: { onMouseEnter: (e: MouseEvent<HTMLElement>) => void; onMouseLeave: () => void; onMouseDown: () => void };
  portal: ReactNode;
} {
  const [rect, setRect] = useState<Rect | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setRect(null);
  };
  useEffect(() => cancel, []);
  // La liste défile sous la souris : la carte agrandie ne suivrait plus.
  useEffect(() => {
    if (!rect) return;
    window.addEventListener("scroll", cancel, true);
    return () => window.removeEventListener("scroll", cancel, true);
  }, [rect]);
  return {
    handlers: {
      onMouseEnter: (e) => {
        if (!card) return;
        const el = e.currentTarget;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = null;
          if (!el.isConnected) return;
          const r = el.getBoundingClientRect();
          setRect({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
        }, ZOOM_DELAY_MS);
      },
      onMouseLeave: cancel,
      onMouseDown: cancel,
    },
    portal: rect && card ? createPortal(<ThumbZoom card={card} rect={rect} />, document.body) : null,
  };
}
