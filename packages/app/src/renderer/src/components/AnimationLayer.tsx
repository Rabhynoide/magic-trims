import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { GameView } from "@magic-trims/core";
import { animationPrefs, type AnimationLevel } from "../animations";
import { sleeveCss } from "../sleeves";
import { audio } from "../sfx";
import { sfxBatch } from "../sfx-map";
import { diffSnapshots, snapshot, type AnimEvent, type AnimSnapshot } from "../animations-diff";

interface Seen {
  rect: DOMRect;
  img: string | null;
  tapped: boolean;
  vignette?: boolean;
}

const CARD_SELECTOR = ".board .battlefield [data-testid=carte][data-instance-id], .center-stack [data-testid=carte][data-instance-id]";
const EASE = "cubic-bezier(0.2, 0.7, 0.3, 1)";

function cardEl(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.board .battlefield [data-instance-id="${CSS.escape(id)}"]`);
}

function rectOf(sel: string): DOMRect | null {
  return document.querySelector(sel)?.getBoundingClientRect() ?? null;
}

function centerOf(r: DOMRect) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Joue les animations de la table d'après les changements de la vue ; ne fait rien d'autre (aucun clic, aucune attente). */
export function AnimationLayer(props: { view: GameView }) {
  const level = useSyncExternalStore(animationPrefs.subscribe, animationPrefs.getLevel);
  const layer = useRef<HTMLDivElement>(null);
  const prev = useRef<AnimSnapshot | null>(null);
  const seen = useRef<Map<string, Seen>>(new Map());
  const view = props.view;

  useLayoutEffect(() => {
    const snap = snapshot(view);
    const events = document.hidden ? [] : diffSnapshots(prev.current, snap);
    prev.current = snap;
    const host = layer.current;
    // Sons : mêmes événements que les animations, indépendants de leur niveau.
    for (const s of sfxBatch(events)) audio.play(s);
    if (host && level !== "off" && events.length) for (const e of events) play(host, e, level, seen.current, view.viewerId, (id) => view.players[id]?.sleeve);
    // Positions après ce rendu : base des animations de départ de la prochaine vue.
    const next = new Map<string, Seen>();
    let tapped = false;
    for (const el of document.querySelectorAll<HTMLElement>(CARD_SELECTOR)) {
      const id = el.dataset.instanceId;
      if (!id) continue;
      const before = seen.current.get(id);
      if (before && !before.tapped && el.classList.contains("tapped")) tapped = true;
      next.set(id, { rect: el.getBoundingClientRect(), img: el.querySelector("img")?.getAttribute("src") ?? null, tapped: el.classList.contains("tapped"), vignette: el.classList.contains("vignette") });
    }
    seen.current = next;
    if (tapped && !document.hidden) audio.play("tap");
  }, [view, level]);

  return <div ref={layer} className="anim-layer" aria-hidden="true" />;
}

function ghost(host: HTMLElement, s: Seen): HTMLElement {
  const g = document.createElement("div");
  g.className = s.img ? "anim-ghost" : "anim-ghost card-back";
  // Une carte engagée est mesurée tournée : on rend ses dimensions à la carte.
  // Une vignette engagée n'est que penchée.
  const tournee = s.tapped && !s.vignette;
  const w = tournee ? s.rect.height : s.rect.width;
  const h = tournee ? s.rect.width : s.rect.height;
  const c = centerOf(s.rect);
  g.style.cssText = `left:${c.x - w / 2}px;top:${c.y - h / 2}px;width:${w}px;height:${h}px;`;
  if (s.img) g.style.backgroundImage = `url("${s.img.replace(/"/g, "%22")}")`;
  if (s.tapped) g.style.rotate = s.vignette ? "6deg" : "90deg";
  host.appendChild(g);
  return g;
}

function run(el: HTMLElement, frames: Keyframe[], ms: number, remove = true): void {
  const a = el.animate(frames, { duration: ms, easing: EASE, fill: "forwards" });
  if (remove) a.onfinish = () => el.remove();
  a.oncancel = () => remove && el.remove();
}

function play(host: HTMLElement, e: AnimEvent, level: AnimationLevel, seen: Map<string, Seen>, viewerId: string, sleeveOf: (id: string) => string | undefined): void {
  const full = level === "full";
  switch (e.kind) {
    case "draw": {
      if (!full) return;
      const from = rectOf(`[data-zone=library][data-owner="${e.playerId}"]`);
      const dest = e.playerId === viewerId ? rectOf(".hand[data-zone=hand]") : rectOf(`[data-player-id="${e.playerId}"]`);
      if (!from || !dest) return;
      const end = centerOf(dest);
      const start = centerOf(from);
      for (let i = 0; i < e.count; i++) {
        const g = document.createElement("div");
        g.className = "anim-ghost card-back";
        const sl = sleeveCss(sleeveOf(e.playerId));
        if (sl) g.style.setProperty("--sleeve", sl);
        g.style.cssText = `left:${start.x - 30}px;top:${start.y - 42}px;width:60px;height:84px;`;
        host.appendChild(g);
        g.animate([{ transform: "scale(1)", opacity: 1 }, { transform: `translate(${end.x - start.x}px, ${end.y - start.y}px) scale(0.8)`, opacity: 0.2 }], {
          duration: 380,
          delay: i * 110,
          easing: EASE,
          fill: "both",
        }).onfinish = () => g.remove();
      }
      return;
    }
    case "enter": {
      const el = cardEl(e.cardId);
      const target = el?.querySelector("img") ?? el;
      if (!target) return;
      target.animate(
        full
          ? [{ transform: "scale(1.4)", opacity: 0, filter: "brightness(2)" }, { transform: "scale(1)", opacity: 1, filter: "brightness(1)" }]
          : [{ opacity: 0 }, { opacity: 1 }],
        { duration: full ? 380 : 180, easing: EASE },
      );
      return;
    }
    case "leave": {
      const s = seen.get(e.cardId);
      if (!s) return;
      const g = ghost(host, s);
      if (e.to === "exile") {
        run(g, [{ opacity: 1, filter: "brightness(1) blur(0)" }, { opacity: 0.8, filter: "brightness(2.2) blur(1px)", offset: 0.4 }, { opacity: 0, filter: "brightness(3) blur(6px)", transform: "scale(1.15)" }], full ? 700 : 250);
      } else if (e.to === "graveyard" && full) {
        const dest = rectOf(`[data-zone=graveyard][data-owner="${e.owner}"]`);
        const c = centerOf(s.rect);
        const d = dest ? centerOf(dest) : { x: c.x, y: c.y + 40 };
        run(g, [{ opacity: 1, filter: "grayscale(0)" }, { opacity: 0.9, filter: "grayscale(1)", offset: 0.35 }, { opacity: 0, filter: "grayscale(1)", transform: `translate(${d.x - c.x}px, ${d.y - c.y}px) scale(0.5)` }], 600);
      } else {
        run(g, [{ opacity: 1 }, { opacity: 0 }], full ? 350 : 200);
      }
      return;
    }
    case "resolve": {
      // Sort qui arrive sur la table : l'animation d'entrée du permanent suffit.
      if (e.to === "battlefield") return;
      const s = seen.get(e.cardId);
      if (!s) return;
      const g = ghost(host, s);
      run(g, [{ opacity: 1, transform: "scale(1)", filter: "brightness(1)" }, { opacity: 0, transform: full ? "scale(1.25)" : "scale(1)", filter: "brightness(1.8)" }], full ? 450 : 200);
      return;
    }
    case "damage": {
      const r = "player" in e.target ? rectOf(`[data-player-id="${e.target.player}"]`) : (cardEl(e.target.card)?.getBoundingClientRect() ?? seen.get(e.target.card)?.rect ?? null);
      if (!r) return;
      const c = centerOf(r);
      const n = document.createElement("div");
      n.className = `anim-number ${e.heal ? "heal" : "hurt"} ${e.big ? "big" : ""}`;
      n.textContent = `${e.heal ? "+" : "−"}${e.amount}`;
      n.style.left = `${c.x}px`;
      n.style.top = `${c.y}px`;
      host.appendChild(n);
      run(n, [{ opacity: 0, transform: "translate(-50%, 0) scale(0.6)" }, { opacity: 1, transform: "translate(-50%, -18px) scale(1.2)", offset: 0.25 }, { opacity: 0, transform: "translate(-50%, -52px) scale(1)" }], full ? 1000 : 700);
      if (full && e.big && !e.heal) document.querySelector(".board")?.animate([{ translate: "0 0" }, { translate: "-5px 2px" }, { translate: "5px -2px" }, { translate: "-3px 1px" }, { translate: "0 0" }], { duration: 280 });
      return;
    }
    case "end":
      return;
  }
}
