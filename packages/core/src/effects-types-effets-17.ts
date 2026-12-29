/** Cibles facultatives : lecture `lecteurs/cibles-facultatives.ts`, exécution `spell-exec/cibles-facultatives.ts`. */
export type EffectPart17 =
  /** Waxing Moon, Attentive Skywarden : « transform up to one target Werewolf you control » (701.27). */
  | { type: "transformerCible"; target: number }
  /** Absolving Lammasu : « all suspected creatures are no longer suspected » (701.60). */
  | { type: "plusSuspectees" }
  /** Call of the Death-Dweller, Wicked Slumber : « Put a stun counter on one / either of them » : l'une des cibles (à partir de `from`), au choix à la résolution. */
  | { type: "marqueurSurUneDesCibles"; from: number; kind: string; count: number };
