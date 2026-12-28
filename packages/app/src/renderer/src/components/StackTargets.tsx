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

interface Trait {
  key: string;
  d: string;
  /** Point d'arrivée, marqué d'une pastille. */
  x: number;
  y: number;
}

/** Courbe d'un élément à un autre, du bord de l'un au bord de l'autre pour ne pas couvrir leurs cartes. */
function courbe(key: string, depuis: Element, vers: Element): Trait {
  const a = depuis.getBoundingClientRect();
  const b = vers.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  const bx = b.left + b.width / 2;
  const by = b.top + b.height / 2;
  // Éléments l'un au-dessus de l'autre : la courbe part et arrive à la verticale, sinon à l'horizontale.
  if (b.top >= a.bottom || a.top >= b.bottom) {
    const y1 = by > ay ? a.bottom - 4 : a.top + 4;
    const y2 = by > ay ? b.top + 4 : b.bottom - 4;
    const m = (y2 - y1) / 2;
    return { key, x: bx, y: y2, d: `M${ax} ${y1} C${ax} ${y1 + m} ${bx} ${y2 - m} ${bx} ${y2}` };
  }
  const x1 = bx > ax ? a.right - 4 : a.left + 4;
  const x2 = bx > ax ? b.left + 4 : b.right - 4;
  const m = (x2 - x1) / 2;
  return { key, x: x2, y: by, d: `M${x1} ${ay} C${x1 + m} ${ay} ${x2 - m} ${by} ${x2} ${by}` };
}

/** Un trait : liseré sombre (lisible sur n'importe quel fond, sans filtre), couleur, pastille à l'arrivée. */
function Courbe(props: { trait: Trait; genre: string }) {
  const { trait } = props;
  return (
    <g className={`trait ${props.genre}`}>
      <path className="trait-fond" d={trait.d} />
      <path className="trait-ligne" d={trait.d} />
      <circle cx={trait.x} cy={trait.y} r={8} />
    </g>
  );
}

const signature = (traits: Trait[]): string => traits.map((t) => `${t.key}:${t.d.replace(/\.\d+/g, "")}`).join("|");

function findTargetEl(t: { kind: "card" | "player"; id: string }): Element | null {
  const sel = t.kind === "card" ? `[data-instance-id="${CSS.escape(t.id)}"]` : `[data-player-id="${CSS.escape(t.id)}"]`;
  return document.querySelector(sel);
}

/** Flèches de chaque objet de la pile vers ses cibles (recalculées à chaque image, la table défile et se redimensionne). */
function StackArrows(props: { view: GameView; hovered: string | null }) {
  const items = stackItemsWithTargets(props.view).filter((i) => !props.hovered || i.id === props.hovered);
  const [arrows, setArrows] = useState<Trait[]>([]);
  const itemsKey = JSON.stringify(items);
  useEffect(() => {
    if (items.length === 0) {
      setArrows([]);
      return;
    }
    let frame = 0;
    let last = "";
    const tick = () => {
      const next: Trait[] = [];
      for (const item of items) {
        const from = document.querySelector(`.center-stack-item [data-instance-id="${CSS.escape(item.id)}"]`);
        if (!from) continue;
        item.targets.forEach((t, i) => {
          const el = findTargetEl(t);
          if (!el || el === from || from.contains(el)) return;
          next.push(courbe(`${item.id}-${i}`, from, el));
        });
      }
      const sig = signature(next);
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
      {arrows.map((a) => (
        <Courbe key={a.key} trait={a} genre="vise" />
      ))}
    </svg>
  );
}

/** Traits du combat : attaquant → joueur ou permanent attaqué ; un attaquant bloqué perd ce trait, ses bloqueurs viennent à lui. */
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
      for (const b of blockers) specs.push({ key: `${b}>${attacker}`, from: b, to: { kind: "card", id: attacker }, blocked: true });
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
  const [arrows, setArrows] = useState<(Trait & { blocked: boolean })[]>([]);
  const specsKey = JSON.stringify(specs);
  useEffect(() => {
    if (specs.length === 0) {
      setArrows([]);
      return;
    }
    let frame = 0;
    let last = "";
    const tick = () => {
      const next: (Trait & { blocked: boolean })[] = [];
      for (const s of specs) {
        const from = document.querySelector(`[data-instance-id="${CSS.escape(s.from)}"]`);
        const to = findTargetEl(s.to);
        if (!from || !to || from === to || from.contains(to)) continue;
        next.push({ ...courbe(s.key, from, to), blocked: s.blocked });
      }
      const sig = signature(next);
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
      {arrows.map((a) => (
        <Courbe key={a.key} trait={a} genre={a.blocked ? "combat-blocked" : "combat-attack"} />
      ))}
    </svg>
  );
}
