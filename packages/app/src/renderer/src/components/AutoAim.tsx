import { useEffect, useRef, useState } from "react";
import type { GameView, LogEntry } from "@magic-trims/core";
import { cardName } from "../cards";
import { findCard } from "../screens/table/utils";

/** Durée pendant laquelle la visée reste montrée. */
const SHOW_MS = 2800;

type Aim = NonNullable<LogEntry["aim"]> & { seq: number; sourceName: string; /** Choisie par le moteur (ligne du journal sans joueur), pas par un joueur. */ dOffice: boolean };

/**
 * Cibles d'une capacité déclenchée, choisies d'office par le moteur (une seule cible légale) ou par
 * son contrôleur : la capacité se résout souvent aussitôt, sans jamais rester sur la pile à l'écran. Pour que tous les joueurs voient
 * ce qui est visé, une flèche part de la source vers chaque cible, les cibles pulsent et une
 * bande nomme la source et les cibles pendant quelques instants. Lecture seule du journal
 * (`aim`, cibles publiques) : rien n'est décidé ici.
 */
export function AutoAim(props: { view: GameView }) {
  const { view } = props;
  const last = view.log.length > 0 ? view.log[view.log.length - 1]!.seq : 0;
  const seen = useRef(last);
  const [aims, setAims] = useState<Aim[]>([]);
  useEffect(() => {
    if (last <= seen.current) {
      seen.current = last;
      return;
    }
    const fresh = view.log.filter((e) => e.seq > seen.current && e.aim);
    seen.current = last;
    if (fresh.length === 0) return;
    setAims(
      fresh.slice(-3).map((e) => {
        const source = findCard(view, e.aim!.sourceId);
        const sourceName = source ? cardName(view, source) : (/^Capacité de (.+?) : /.exec(e.message)?.[1] ?? "Capacité");
        return { ...e.aim!, seq: e.seq, sourceName, dOffice: e.actorId === null };
      }),
    );
  }, [last]);
  const key = aims.map((a) => a.seq).join(",");
  useEffect(() => {
    if (aims.length === 0) return;
    const t = setTimeout(() => setAims([]), SHOW_MS);
    return () => clearTimeout(t);
  }, [key]);
  return aims.length > 0 ? <AimOverlay view={view} aims={aims} key={key} /> : null;
}

function targetEl(t: { kind: "card" | "player"; id: string }): Element | null {
  return document.querySelector(t.kind === "card" ? `[data-instance-id="${CSS.escape(t.id)}"]` : `[data-player-id="${CSS.escape(t.id)}"]`);
}

function center(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function AimOverlay(props: { view: GameView; aims: Aim[] }) {
  const { view, aims } = props;
  const [lines, setLines] = useState<{ key: string; x1: number; y1: number; x2: number; y2: number }[]>([]);
  useEffect(() => {
    const marked: Element[] = [];
    let frame = 0;
    let last = "";
    for (const a of aims) {
      for (const t of a.targets) {
        const el = targetEl(t);
        if (el) {
          el.setAttribute("data-auto-vise", "cible");
          marked.push(el);
        }
      }
      const src = document.querySelector(`[data-instance-id="${CSS.escape(a.sourceId)}"]`);
      if (src) {
        src.setAttribute("data-auto-vise", "source");
        marked.push(src);
      }
    }
    const tick = () => {
      const next: typeof lines = [];
      for (const a of aims) {
        const src = document.querySelector(`[data-instance-id="${CSS.escape(a.sourceId)}"]`);
        if (!src) continue;
        const from = center(src);
        a.targets.forEach((t, i) => {
          const el = targetEl(t);
          if (!el || el === src || src.contains(el)) return;
          const to = center(el);
          next.push({ key: `${a.seq}-${i}`, x1: from.x, y1: from.y, x2: to.x, y2: to.y });
        });
      }
      const sig = next.map((n) => `${n.key}:${Math.round(n.x1)},${Math.round(n.y1)},${Math.round(n.x2)},${Math.round(n.y2)}`).join("|");
      if (sig !== last) {
        last = sig;
        setLines(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      for (const el of marked) el.removeAttribute("data-auto-vise");
    };
  }, []);
  const name = (t: { kind: "card" | "player"; id: string }): string => {
    if (t.kind === "player") return view.players[t.id]?.name ?? "joueur";
    const c = findCard(view, t.id);
    return c ? cardName(view, c) : "une carte";
  };
  return (
    <>
      <div className="auto-aim-band" data-testid="cible-auto" role="status">
        {aims.map((a) => (
          <div key={a.seq} className="auto-aim-line" data-source={a.sourceId} data-cibles={a.targets.map((t) => t.id).join(",")}>
            <span className="auto-aim-source">{a.sourceName}</span>
            <span aria-hidden="true"> ➜ </span>
            <span className="auto-aim-targets">{a.targets.map(name).join(", ")}</span>
            {a.dOffice && <span className="auto-aim-note"> (seule cible possible)</span>}
          </div>
        ))}
      </div>
      {lines.length > 0 && (
        <svg className="stack-arrows auto-aim-arrows" aria-hidden="true">
          <defs>
            <marker id="auto-aim-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#ffd34a" />
            </marker>
          </defs>
          {lines.map((l) => (
            <line key={l.key} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} markerEnd="url(#auto-aim-head)" />
          ))}
        </svg>
      )}
    </>
  );
}
