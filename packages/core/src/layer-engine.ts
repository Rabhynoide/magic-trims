/**
 * Moteur de couches générique (règle 613). Fonctions pures, sans dépendance au reste du moteur : il manipule un
 * « monde » (objets identifiés par une chaîne, d'un état `S` quelconque) et une liste d'effets continus.
 *
 * Ce que le moteur garantit :
 *  - 613.1 : les couches 1 à 6 puis 7a à 7d, dans l'ordre ;
 *  - 613.3 : dans une couche, les capacités qui définissent des caractéristiques (CDA) d'abord ;
 *  - 613.7 : ensuite par horodatage (le plus ancien d'abord, départage par l'ordre de la liste) ;
 *  - 613.6 : un effet qui agit dans plusieurs couches garde le même ensemble d'objets (même `group`), même si sa source
 *    perd la capacité entre-temps ;
 *  - 613.8a : un effet qui dépend d'un autre attend qu'il soit appliqué ; il en dépend si, en appliquant l'autre, le
 *    texte ou l'existence du premier, ce à quoi il s'applique ou ce qu'il y fait change (et que les deux sont des CDA
 *    ou aucun) ;
 *  - 613.8b : dépendances circulaires : on revient à l'horodatage pour les effets de la boucle.
 */

export type Layer = 1 | 2 | 3 | 4 | 5 | 6 | "7a" | "7b" | "7c" | "7d";

/** Les couches dans l'ordre d'application (613.1 et 613.4). */
export const LAYER_ORDER: readonly Layer[] = [1, 2, 3, 4, 5, 6, "7a", "7b", "7c", "7d"];

/** Le monde : l'état de chaque objet, par identifiant. */
export type World<S> = ReadonlyMap<string, S>;

export interface LayerEffect<S> {
  /** Identifiant unique dans la liste (sert aux dépendances et au départage). */
  id: string;
  layer: Layer;
  /** Horodatage (613.7). */
  timestamp: number;
  /** Effet d'une capacité qui définit une caractéristique (604.3, 613.3) : appliqué avant les autres de sa couche. */
  cda?: boolean;
  /**
   * Les parties d'un même effet qui agissent dans des couches différentes portent le même `group` : l'ensemble
   * d'objets est fixé à la première couche où l'effet s'applique, puis réutilisé (613.6).
   */
  group?: string;
  /** Les objets touchés, vus dans le monde tel qu'il est quand vient le tour de l'effet. */
  affects(world: World<S>): string[];
  /** Nouvel état de l'objet touché (sans modifier l'ancien). */
  apply(obj: S, world: World<S>, id: string): S;
  /** L'effet existe-t-il encore (sa source a-t-elle toujours la capacité) ? Absent : oui. */
  exists?(world: World<S>): boolean;
  /**
   * Ce que l'effet fait à un objet (pour la dépendance 613.8a : « ce qu'il y fait »). Deux valeurs différentes selon le
   * monde = l'effet fait autre chose. Absent : le « quoi » ne change jamais.
   */
  what?(obj: S, world: World<S>): unknown;
}

const key = (v: unknown): string => JSON.stringify(v) ?? "";

function sameSet(a: string[], b: string[]): boolean {
  return key([...a].sort()) === key([...b].sort());
}

/** Applique un seul effet au monde. `locked` : ensembles déjà fixés par groupe (613.6). */
function applyOne<S>(world: World<S>, e: LayerEffect<S>, locked: Map<string, string[]>): Map<string, S> {
  const next = new Map(world);
  const lockedSet = e.group ? locked.get(e.group) : undefined;
  if (!lockedSet && e.exists && !e.exists(world)) return next;
  const ids = lockedSet ?? e.affects(world);
  if (e.group && !lockedSet) locked.set(e.group, ids);
  for (const id of ids) {
    const obj = next.get(id);
    if (obj !== undefined) next.set(id, e.apply(obj, next, id));
  }
  return next;
}

/**
 * 613.8a : `a` dépend-il de `b` ? Oui si les deux sont dans la même couche, que `a` et `b` sont tous deux des CDA ou
 * aucun, et qu'appliquer `b` change l'existence de `a`, ce à quoi il s'applique ou ce qu'il y fait.
 */
export function dependsOn<S>(world: World<S>, a: LayerEffect<S>, b: LayerEffect<S>, locked: Map<string, string[]> = new Map()): boolean {
  if (a === b || a.layer !== b.layer || !!a.cda !== !!b.cda) return false;
  // Une partie d'effet dont l'ensemble est déjà fixé (613.6) ne dépend plus de rien.
  if (a.group && locked.has(a.group)) return false;
  const after = applyOne(world, b, new Map(locked));
  const existed = !a.exists || a.exists(world);
  const exists = !a.exists || a.exists(after);
  if (existed !== exists) return true;
  if (!exists) return false;
  const before = a.affects(world);
  const now = a.affects(after);
  if (!sameSet(before, now)) return true;
  if (a.what) {
    for (const id of before) {
      const o1 = world.get(id);
      const o2 = after.get(id);
      if (o1 === undefined || o2 === undefined) continue;
      if (key(a.what(o1, world)) !== key(a.what(o2, after))) return true;
    }
  }
  return false;
}

/** Ordre de départ d'une couche : CDA d'abord (613.3), puis horodatage (613.7). */
function byTimestamp<S>(effects: LayerEffect<S>[]): LayerEffect<S>[] {
  return effects.map((e, i) => [e, i] as const).sort(([a, i], [b, j]) => Number(!!b.cda) - Number(!!a.cda) || a.timestamp - b.timestamp || i - j).map(([e]) => e);
}

/**
 * Le prochain effet à appliquer parmi ceux qui restent : le premier par horodatage, sauf s'il dépend d'un autre qui
 * reste (il attend alors). Dans une boucle de dépendances (613.8b), on prend le plus ancien de la boucle.
 */
function nextEffect<S>(world: World<S>, remaining: LayerEffect<S>[], locked: Map<string, string[]>): LayerEffect<S> {
  const sorted = byTimestamp(remaining);
  const chain: LayerEffect<S>[] = [];
  let current = sorted[0]!;
  for (;;) {
    chain.push(current);
    const waitingFor = sorted.find((b) => b !== current && dependsOn(world, current, b, locked));
    if (!waitingFor) return current;
    const loopAt = chain.indexOf(waitingFor);
    if (loopAt >= 0) return byTimestamp(chain.slice(loopAt))[0]!;
    current = waitingFor;
  }
}

/** Calcule le monde après tous les effets, couche par couche. */
export function evaluateLayers<S>(world: World<S>, effects: LayerEffect<S>[]): Map<string, S> {
  let current = new Map(world);
  const locked = new Map<string, string[]>();
  for (const layer of LAYER_ORDER) {
    const remaining = effects.filter((e) => e.layer === layer);
    while (remaining.length > 0) {
      const e = nextEffect(current, remaining, locked);
      remaining.splice(remaining.indexOf(e), 1);
      current = applyOne(current, e, locked);
    }
  }
  return current;
}

/** L'ordre dans lequel les effets d'une couche s'appliquent à ce monde (pour les tests et le débogage). */
export function layerOrder<S>(world: World<S>, effects: LayerEffect<S>[]): string[] {
  const out: string[] = [];
  let current = new Map(world);
  const locked = new Map<string, string[]>();
  for (const layer of LAYER_ORDER) {
    const remaining = effects.filter((e) => e.layer === layer);
    while (remaining.length > 0) {
      const e = nextEffect(current, remaining, locked);
      remaining.splice(remaining.indexOf(e), 1);
      out.push(e.id);
      current = applyOne(current, e, locked);
    }
  }
  return out;
}
