/**
 * Couches (règle 613) : la force et l'endurance d'une créature se calculent sous-couche par sous-couche,
 * 7a à 7e, et à l'intérieur d'une sous-couche dans l'ordre des horodatages (613.7).
 *
 *  - 7a : effets caractéristiques (CDA : « sa force est égale au nombre de … »), 613.4a ;
 *  - 7b : effets qui fixent la force et l'endurance de base (« devient 4/4 », aura qui l'impose), 613.4b ;
 *  - 7c : effets qui modifient (+N/+M, « pour chaque »), 613.4c ;
 *  - 7d : marqueurs +1/+1 et −1/−1, 613.4d ;
 *  - 7e : échange de la force et de l'endurance, 613.4e.
 *
 * Fonctions pures.
 */
import { grantedTo, selfStats, staticsOf } from "./statics.js";
import { evaluateLayers, type Layer, type LayerEffect } from "./layer-engine.js";
import type { CardInstance, ContinuousEffect, GameState } from "./types.js";

/** Attribue un nouvel horodatage (613.7). */
export function nextTimestamp(g: GameState): number {
  g.timestampCounter = (g.timestampCounter ?? 0) + 1;
  return g.timestampCounter;
}

export type PtLayer = Extract<Layer, "7a" | "7b" | "7c" | "7d" | "7e">;

/** Un effet sur la force et l'endurance, avec sa sous-couche et son horodatage. */
export interface PtEffect {
  layer: PtLayer;
  timestamp: number;
  /** 7a et 7b : fixe la valeur de base. 7c et 7d : s'ajoute. 7e : échange. */
  kind: "set" | "add" | "switch";
  power?: number;
  toughness?: number;
  /** D'où vient l'effet (pour le débogage). */
  source: string;
}

/**
 * L'horodatage de l'aura qui impose ses caractéristiques (Darksteel Mutation : « loses all abilities », types et couleurs
 * remplacés), s'il y en a une. Ses effets des couches 4, 5, 6 et 7b ne retirent que ce qui est plus ancien (613.7) : un effet
 * plus récent (équipement attaché après, mot-clé donné après, créature animée après) s'applique par-dessus.
 */
export function becomesAuraTimestamp(g: GameState, card: CardInstance): number | undefined {
  if (!card.originalCardId) return undefined;
  let best: number | undefined;
  for (const other of Object.values(g.cards)) {
    if (other.zone !== "battlefield" || other.attachedTo !== card.instanceId) continue;
    if (!staticsOf(g, other).some((s) => s.kind === "becomes")) continue;
    best = Math.max(best ?? 0, other.timestamp ?? 0);
  }
  return best;
}

/**
 * Tous les effets qui jouent sur la force et l'endurance de la carte. Les valeurs imprimées (ou 2/2 face
 * cachée, 708.2) sont la valeur de base avant toute couche, voir `computePT`.
 */
export function ptEffects(g: GameState, card: CardInstance): PtEffect[] {
  const out: PtEffect[] = [];
  const self = selfStats(g, card);
  const stamp = card.timestamp ?? 0;
  // Face cachée : 2/2 sans capacités (708.2), donc pas de caractéristique.
  if (self.base !== undefined && !card.faceDown) out.push({ layer: "7a", timestamp: stamp, kind: "set", power: self.base, toughness: self.base, source: "caractéristique" });
  const animated = card.animated;
  if (animated && animated.power !== undefined && animated.toughness !== undefined) {
    // Une aura posée après l'effet « devient X/Y » fixe la valeur : l'effet de l'aura est plus récent.
    const aura = becomesAuraTimestamp(g, card);
    if (aura === undefined || (animated.timestamp ?? 0) > aura) out.push({ layer: "7b", timestamp: animated.timestamp ?? 0, kind: "set", power: animated.power, toughness: animated.toughness, source: "devient" });
  }
  const granted = grantedTo(g, card);
  const boost = card.ptBoost;
  if (boost) out.push({ layer: "7c", timestamp: stamp, kind: "add", power: boost.power, toughness: boost.toughness, source: "bonus jusqu'à la fin du tour" });
  if (granted.power !== 0 || granted.toughness !== 0) out.push({ layer: "7c", timestamp: stamp, kind: "add", power: granted.power, toughness: granted.toughness, source: "statique" });
  if (self.power !== 0 || self.toughness !== 0) out.push({ layer: "7c", timestamp: stamp, kind: "add", power: self.power, toughness: self.toughness, source: "pour chaque" });
  const plus = card.counters["+1/+1"] ?? 0;
  const minus = card.counters["-1/-1"] ?? 0;
  if (plus || minus) out.push({ layer: "7d", timestamp: stamp, kind: "add", power: plus - minus, toughness: plus - minus, source: "marqueurs" });
  for (let i = 0; i < (card.ptSwitches ?? 0); i++) out.push({ layer: "7e", timestamp: stamp, kind: "switch", source: "échange" });
  return out;
}

/** Force et endurance : on part des valeurs imprimées, puis le moteur de couches applique les effets (7a à 7e, 613.4). */
export function computePT(g: GameState, card: CardInstance, printed: { power: number; toughness: number }): { power: number; toughness: number } {
  type Pt = { power: number; toughness: number };
  const effects: LayerEffect<Pt>[] = ptEffects(g, card).map((e, i) => ({
    id: `${e.source}#${i}`,
    layer: e.layer,
    timestamp: e.timestamp,
    cda: e.layer === "7a",
    affects: () => [card.instanceId],
    apply: (o: Pt): Pt => (e.kind === "set" ? { power: e.power!, toughness: e.toughness! } : e.kind === "add" ? { power: o.power + e.power!, toughness: o.toughness + e.toughness! } : { power: o.toughness, toughness: o.power }),
  }));
  return evaluateLayers(new Map([[card.instanceId, printed]]), effects).get(card.instanceId)!;
}

// ---------------------------------------------------------------------------------------------------------------
// Couche 2 : changement de contrôle (613.1b)
// ---------------------------------------------------------------------------------------------------------------

/** Ajoute un effet continu stocké (611.2) ; renvoie l'effet. */
export function addContinuousEffect(g: GameState, effect: Omit<ContinuousEffect, "id" | "timestamp"> & { timestamp?: number }): ContinuousEffect {
  const timestamp = effect.timestamp ?? nextTimestamp(g);
  const stored: ContinuousEffect = { ...effect, id: `effet:${timestamp}:${(g.continuousEffects ?? []).length}`, timestamp };
  (g.continuousEffects ??= []).push(stored);
  return stored;
}

/** Retire les effets continus devenus sans objet : durée « source » dont la source est partie ou détachée, objets partis. */
export function pruneContinuousEffects(g: GameState): void {
  if (!g.continuousEffects) return;
  g.continuousEffects = g.continuousEffects
    .map((e) => ({ ...e, affected: e.affected.filter((id) => g.cards[id]?.zone === "battlefield") }))
    .filter((e) => {
      if (e.affected.length === 0) return false;
      if (e.duration.type === "source") {
        const src = e.sourceId ? g.cards[e.sourceId] : undefined;
        return !!src && src.zone === "battlefield" && !!src.attachedTo && e.affected.includes(src.attachedTo);
      }
      return true;
    });
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Fin des effets « jusqu'à la fin du tour » (514.2). */
export function endTurnEffects(g: GameState): void {
  if (!g.continuousEffects) return;
  g.continuousEffects = g.continuousEffects.filter((e) => e.duration.type !== "endOfTurn");
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Plus aucun effet ne touche ce permanent (il quitte le champ de bataille : c'est un nouvel objet, 400.7). */
export function forgetEffectsOn(g: GameState, cardId: string): void {
  if (!g.continuousEffects) return;
  g.continuousEffects = g.continuousEffects
    .filter((e) => e.sourceId !== cardId || e.duration.type !== "source")
    .map((e) => (e.affected.includes(cardId) ? { ...e, affected: e.affected.filter((id) => id !== cardId) } : e))
    .filter((e) => e.affected.length > 0);
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Les effets de couche 2 : stockés (sorts et capacités résolus) et statiques (« You control enchanted creature »). */
export function controlLayerEffects(g: GameState): LayerEffect<string>[] {
  const out: LayerEffect<string>[] = [];
  for (const e of g.continuousEffects ?? []) {
    if (e.mod.kind !== "control") continue;
    const playerId = e.mod.playerId;
    out.push({ id: e.id, layer: 2, timestamp: e.timestamp, affects: () => e.affected, apply: () => playerId });
  }
  for (const aura of Object.values(g.cards)) {
    if (aura.zone !== "battlefield" || !aura.attachedTo || aura.faceDown) continue;
    if (!staticsOf(g, aura).some((s) => s.kind === "controlAttached")) continue;
    const host = aura.attachedTo;
    out.push({ id: `statique:${aura.instanceId}`, layer: 2, timestamp: aura.timestamp ?? 0, affects: () => [host], apply: () => aura.controllerId });
  }
  return out;
}

/** Le contrôleur de chaque permanent : celui de son arrivée (110.2), puis les effets de la couche 2 dans l'ordre du moteur. */
export function effectiveControllers(g: GameState): Map<string, string> {
  const world = new Map<string, string>();
  for (const card of Object.values(g.cards)) if (card.zone === "battlefield") world.set(card.instanceId, card.baseControllerId ?? card.controllerId);
  const effects = controlLayerEffects(g);
  return effects.length === 0 ? world : evaluateLayers(world, effects);
}
