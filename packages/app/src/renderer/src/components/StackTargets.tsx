import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { blockedBy, type GameView, type VisibleCardView } from "@magic-trims/core";

/**
 * Cibles des sorts et capacités qui sont sur la pile, montrées sur le plateau :
 * contour rouge sur chaque cible et flèche depuis l'objet de la pile. Survoler un objet
 * de la pile ne garde que ses propres cibles.
 */
interface StackTargetsValue {
  cards: ReadonlySet<string>;
  players: ReadonlySet<string>;
  /** Objet de la pile survolé (ses cibles seules sont montrées). */
  hovered: string | null;
  setHovered: (id: string | null) => void;
}

const EMPTY: ReadonlySet<string> = new Set();
const StackTargetsCtx = createContext<StackTargetsValue>({ cards: EMPTY, players: EMPTY, hovered: null, setHovered: () => {} });

export function useStackTargets(): StackTargetsValue {
  return useContext(StackTargetsCtx);
}

/** Les objets de la pile qui ont des cibles, avec leurs cibles. */
function stackItemsWithTargets(view: GameView): { id: string; targets: { kind: "card" | "player"; id: string }[] }[] {
  const items: { id: string; targets: { kind: "card" | "player"; id: string }[] }[] = [];
  for (const c of view.stack) {
    if (c.hidden || !c.instanceId) continue;
    const targets = (c as VisibleCardView).targets ?? [];
    if (targets.length > 0) items.push({ id: c.instanceId, targets });
  }
  return items;
}

export function StackTargetsProvider(props: { view: GameView; children: ReactNode }) {
  const { view } = props;
  const [hovered, setHovered] = useState<string | null>(null);
  const items = stackItemsWithTargets(view);
  const key = JSON.stringify(items) + (hovered ?? "");
  const value = useMemo<StackTargetsValue>(() => {
    const cards = new Set<string>();
    const players = new Set<string>();
    for (const item of items) {
      if (hovered && item.id !== hovered) continue;
      for (const t of item.targets) (t.kind === "card" ? cards : players).add(t.id);
    }
    return { cards, players, hovered, setHovered };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <StackTargetsCtx.Provider value={value}>
      {props.children}
      <StackArrows view={view} hovered={hovered} />
      <CombatArrows view={view} />
    </StackTargetsCtx.Provider>
  );
}

interface Arrow {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function center(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function findTargetEl(t: { kind: "card" | "player"; id: string }): Element | null {
  const sel = t.kind === "card" ? `[data-instance-id="${CSS.escape(t.id)}"]` : `[data-player-id="${CSS.escape(t.id)}"]`;
  return document.querySelector(sel);
}

/** Flèches de chaque objet de la pile vers ses cibles (recalculées à chaque image, la table défile et se redimensionne). */
function StackArrows(props: { view: GameView; hovered: string | null }) {
  const items = stackItemsWithTargets(props.view).filter((i) => !props.hovered || i.id === props.hovered);
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const itemsKey = JSON.stringify(items);
  useEffect(() => {
    if (items.length === 0) {
      setArrows([]);
      return;
    }
    let frame = 0;
    let last = "";
    const tick = () => {
      const next: Arrow[] = [];
      for (const item of items) {
        const from = document.querySelector(`.center-stack-item [data-instance-id="${CSS.escape(item.id)}"]`);
        if (!from) continue;
        const a = center(from);
        item.targets.forEach((t, i) => {
          const el = findTargetEl(t);
          if (!el || el === from || from.contains(el)) return;
          const b = center(el);
          next.push({ key: `${item.id}-${i}`, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        });
      }
      const sig = next.map((n) => `${n.key}:${Math.round(n.x1)},${Math.round(n.y1)},${Math.round(n.x2)},${Math.round(n.y2)}`).join("|");
      if (sig !== last) {
        last = sig;
        setArrows(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey]);
  if (arrows.length === 0) return null;
  return (
    <svg className="stack-arrows" aria-hidden="true">
      <defs>
        <marker id="stack-arrow-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#ff5a4a" />
        </marker>
      </defs>
      {arrows.map((a) => (
        <line key={a.key} x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} markerEnd="url(#stack-arrow-head)" />
      ))}
    </svg>
  );
}

/** Flèches du combat : attaquant → joueur attaqué ; un attaquant bloqué voit sa flèche interceptée par ses bloqueurs. */
function combatArrowSpecs(view: GameView): { key: string; from: string; to: { kind: "card" | "player"; id: string }; blocked: boolean }[] {
  const combat = view.combat;
  if (!combat) return [];
  const specs: { key: string; from: string; to: { kind: "card" | "player"; id: string }; blocked: boolean }[] = [];
  const blockersOf = new Map<string, string[]>();
  for (const blocker of Object.keys(combat.blockers)) {
    for (const attacker of blockedBy(combat, blocker)) blockersOf.set(attacker, [...(blockersOf.get(attacker) ?? []), blocker]);
  }
  for (const [attacker, defender] of Object.entries(combat.attackers)) {
    const blockers = blockersOf.get(attacker);
    if (blockers && blockers.length > 0) {
      for (const b of blockers) specs.push({ key: `${attacker}>${b}`, from: attacker, to: { kind: "card", id: b }, blocked: true });
    } else if (!combat.blocked.includes(attacker)) {
      const permanent = combat.attackTargets?.[attacker];
      specs.push({
        key: `${attacker}>${permanent ?? defender}`,
        from: attacker,
        to: permanent ? { kind: "card", id: permanent } : { kind: "player", id: defender },
        blocked: false,
      });
    }
  }
  return specs;
}

function CombatArrows(props: { view: GameView }) {
  const specs = combatArrowSpecs(props.view);
  const [arrows, setArrows] = useState<(Arrow & { blocked: boolean })[]>([]);
  const specsKey = JSON.stringify(specs);
  useEffect(() => {
    if (specs.length === 0) {
      setArrows([]);
      return;
    }
    let frame = 0;
    let last = "";
    const tick = () => {
      const next: (Arrow & { blocked: boolean })[] = [];
      for (const s of specs) {
        const from = document.querySelector(`[data-instance-id="${CSS.escape(s.from)}"]`);
        const to = findTargetEl(s.to);
        if (!from || !to || from === to || from.contains(to)) continue;
        const a = center(from);
        const b = center(to);
        next.push({ key: s.key, x1: a.x, y1: a.y, x2: b.x, y2: b.y, blocked: s.blocked });
      }
      const sig = next.map((n) => `${n.key}:${Math.round(n.x1)},${Math.round(n.y1)},${Math.round(n.x2)},${Math.round(n.y2)}`).join("|");
      if (sig !== last) {
        last = sig;
        setArrows(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specsKey]);
  if (arrows.length === 0) return null;
  return (
    <svg className="stack-arrows combat-arrows" aria-hidden="true">
      <defs>
        <marker id="combat-arrow-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#ffb02e" />
        </marker>
        <marker id="combat-block-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#4aa8ff" />
        </marker>
      </defs>
      {arrows.map((a) => (
        <line
          key={a.key}
          className={a.blocked ? "combat-blocked" : "combat-attack"}
          x1={a.x1}
          y1={a.y1}
          x2={a.x2}
          y2={a.y2}
          markerEnd={a.blocked ? "url(#combat-block-head)" : "url(#combat-arrow-head)"}
        />
      ))}
    </svg>
  );
}
