import { useEffect, useState, useSyncExternalStore } from "react";
import type { TableEvent } from "@magic-trims/core";
import { animationPrefs } from "../animations";

/** Durée du roulé selon le réglage d'animations (« Aucune » : le résultat s'affiche tout de suite). */
const ROLL_MS = { full: 1000, reduced: 300, off: 0 } as const;

/** Nombre de côtés du polygone qui représente le dé (0 : rond, pour les dés sans forme usuelle). */
function polygonSides(faces: number): number {
  return { 4: 3, 6: 4, 8: 4, 10: 5, 12: 5, 20: 6 }[faces] ?? 0;
}

function points(n: number, rotate: number): string {
  return Array.from({ length: n }, (_, i) => {
    const a = ((i / n) * 2 - 0.5) * Math.PI + rotate;
    return `${(50 + 46 * Math.cos(a)).toFixed(1)},${(50 + 46 * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
}

function Die(props: { faces: number; shown: number; rolling: boolean }) {
  const n = polygonSides(props.faces);
  // Le d6 est un carré posé à plat, le d8 un losange.
  const rotate = props.faces === 6 ? Math.PI / 4 : 0;
  return (
    <svg className={`die-roll-die ${props.rolling ? "rolling" : ""}`} viewBox="0 0 100 100" aria-hidden="true">
      {n === 0 ? <circle cx="50" cy="50" r="46" /> : <polygon points={points(n, rotate)} strokeLinejoin="round" />}
      <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className={props.rolling ? "" : "die-roll-value"}>
        {props.shown}
      </text>
    </svg>
  );
}

/**
 * Jet de dé visuel au centre de la table : le ou les dés roulent environ une seconde
 * (chiffres qui défilent), puis s'arrêtent sur le résultat que le moteur a tiré et écrit
 * dans le journal. Rien n'est tiré ici : les chiffres qui défilent sont purement décoratifs.
 */
export function DieRoll(props: { event: TableEvent }) {
  const { event } = props;
  const level = useSyncExternalStore(animationPrefs.subscribe, animationPrefs.getLevel);
  const faces = event.sides ?? 6;
  const results = (event.values ?? (event.value !== undefined ? [event.value] : [])).slice(0, 12);
  const duration = ROLL_MS[level];
  const [rolling, setRolling] = useState(duration > 0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (duration === 0) return setRolling(false);
    const stop = setTimeout(() => setRolling(false), duration);
    const spin = setInterval(() => setTick((t) => t + 1), 70);
    return () => {
      clearTimeout(stop);
      clearInterval(spin);
    };
  }, [duration]);
  if (results.length === 0) return null;
  return (
    <div className="die-roll" data-testid="de-visuel" data-etat={rolling ? "roule" : "arrete"} data-faces={faces} data-resultats={results.join(",")} role="img" aria-label={event.text}>
      <div className="die-roll-dice">
        {results.map((r, i) => (
          // Chiffre décoratif pendant le roulé : dérivé du compteur, sans tirage aléatoire.
          <Die key={i} faces={faces} rolling={rolling} shown={rolling ? ((tick * 7 + i * 5) % faces) + 1 : r} />
        ))}
      </div>
      {!rolling && event.total !== undefined && <div className="die-roll-total" data-testid="de-total">= {event.total}</div>}
    </div>
  );
}
