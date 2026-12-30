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
const LAYER_ORDER: readonly Layer[] = [1, 2, 3, 4, 5, 6, "7a", "7b", "7c", "7d"];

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
  /**
   * Facultatif : l'objet `id` est-il touché ? Seulement pour un effet dont `affects(w)` vaut exactement les objets de `w`
   * pour lesquels `affectsOne(w, id)` est vrai, et dont la réponse ne lit que `w.get(id)`. La dépendance (613.8a) ne
   * réexamine alors que les objets changés par l'autre effet au lieu de tout le monde (des centaines de jetons : #670).
   */
  affectsOne?(world: World<S>, id: string): boolean;
  /**
   * Facultatif : ce que l'effet change (un mot-clé ou un texte donné) n'est lu par aucun effet de la liste pour savoir s'il
   * existe, ce qu'il touche ou ce qu'il fait. Aucun autre effet ne peut donc dépendre de lui (613.8a) : rien à essayer.
   */
  discret?: boolean;
}

const key = (v: unknown): string => JSON.stringify(v) ?? "";

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return false;
  return true;
}

/** Appliquer l'effet a-t-il changé un objet du monde ? Sinon, rien de ce qui en dépend ne peut changer (613.8a). */
function changedIds<S>(world: World<S>, after: Map<string, S>): string[] {
  const out: string[] = [];
  for (const [id, st] of after) if (world.get(id) !== st) out.push(id);
  return out;
}

function changedSome<S>(world: World<S>, after: Map<string, S>): boolean {
  if (after === world) return false;
  for (const [id, st] of after) if (world.get(id) !== st) return true;
  return false;
}

/** Applique un seul effet au monde (copié s'il touche un objet, rendu tel quel sinon). `locked` : ensembles déjà fixés par groupe (613.6). */
function applyOne<S>(world: Map<string, S>, e: LayerEffect<S>, locked: Map<string, string[]>): Map<string, S> {
  const lockedSet = e.group ? locked.get(e.group) : undefined;
  if (!lockedSet && e.exists && !e.exists(world)) return world;
  const ids = lockedSet ?? e.affects(world);
  if (e.group && !lockedSet) locked.set(e.group, ids);
  // Rien de touché : le monde lui-même, sans copie (le cas courant : condition fausse, filtre sans objet).
  if (ids.length === 0) return world;
  const next = new Map(world);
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
function dependsOn<S>(world: Map<string, S>, a: LayerEffect<S>, b: LayerEffect<S>, locked: Map<string, string[]> = new Map(), memo?: DependencyMemo<S>): boolean {
  if (a === b || a.layer !== b.layer || !!a.cda !== !!b.cda) return false;
  if (b.discret) return false;
  // Une partie d'effet dont l'ensemble est déjà fixé (613.6) ne dépend plus de rien.
  if (a.group && locked.has(a.group)) return false;
  const after = memo ? cached(memo.after, b, () => applyOne(world, b, new Map(locked))) : applyOne(world, b, new Map(locked));
  // Les effets sont des fonctions pures du monde : si `b` ne change aucun objet, l'existence de `a`, ce qu'il touche et
  // ce qu'il fait restent les mêmes.
  if (!(memo ? cached(memo.changed, b, () => changedSome(world, after)) : changedSome(world, after))) return false;
  const existed = memo ? cached(memo.existed, a, () => !a.exists || a.exists(world)) : !a.exists || a.exists(world);
  const exists = !a.exists || a.exists(after);
  if (existed !== exists) return true;
  if (!exists) return false;
  const before = memo ? cached(memo.before, a, () => a.affects(world)) : a.affects(world);
  if (memo && a.affectsOne) {
    // Seuls les objets que `b` a changés peuvent entrer dans l'ensemble de `a` ou en sortir : même résultat que la
    // comparaison des deux ensembles entiers, sans relire tout le monde pour chaque paire d'effets.
    const touched = cached(memo.beforeSet, a, () => new Set(before));
    for (const id of cached(memo.diff, b, () => changedIds(world, after))) if (touched.has(id) !== a.affectsOne(after, id)) return true;
  } else if (!sameSet(before, a.affects(after))) return true;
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

/**
 * Ce qui ne dépend que du monde de départ, pas de la paire d'effets comparée : le monde après chaque effet seul, et
 * l'existence et les objets visés de chaque effet avant. Calculé une fois par choix du prochain effet au lieu d'une
 * fois par paire (les effets sont des fonctions pures du monde), sans changer le résultat.
 */
interface DependencyMemo<S> {
  after: Map<LayerEffect<S>, Map<string, S>>;
  existed: Map<LayerEffect<S>, boolean>;
  before: Map<LayerEffect<S>, string[]>;
  changed: Map<LayerEffect<S>, boolean>;
  /** Les objets dont l'état change quand l'effet s'applique seul. */
  diff: Map<LayerEffect<S>, string[]>;
  /** `before` en ensemble. */
  beforeSet: Map<LayerEffect<S>, Set<string>>;
}

const newMemo = <S>(): DependencyMemo<S> => ({ after: new Map(), existed: new Map(), before: new Map(), changed: new Map(), diff: new Map(), beforeSet: new Map() });

/** Les effets de ce groupe viennent d'être fixés (613.6) : ce qu'on savait d'eux est à relire. */
function forgetGroup<S>(memo: DependencyMemo<S>, group: string | undefined, effects: LayerEffect<S>[]): void {
  if (!group) return;
  for (const e of effects) if (e.group === group) for (const m of Object.values(memo) as Map<LayerEffect<S>, unknown>[]) m.delete(e);
}

function cached<K, V>(m: Map<K, V>, k: K, make: () => V): V {
  if (m.has(k)) return m.get(k)!;
  const v = make();
  m.set(k, v);
  return v;
}

/** Ordre de départ d'une couche : CDA d'abord (613.3), puis horodatage (613.7). */
function byTimestamp<S>(effects: LayerEffect<S>[]): LayerEffect<S>[] {
  return effects.map((e, i) => [e, i] as const).sort(([a, i], [b, j]) => Number(!!b.cda) - Number(!!a.cda) || a.timestamp - b.timestamp || i - j).map(([e]) => e);
}

/**
 * Le prochain effet à appliquer parmi ceux qui restent : le premier par horodatage, sauf s'il dépend d'un autre qui
 * reste (il attend alors). Dans une boucle de dépendances (613.8b), on prend le plus ancien de la boucle.
 */
function nextEffect<S>(world: Map<string, S>, remaining: LayerEffect<S>[], locked: Map<string, string[]>, memo: DependencyMemo<S> = newMemo()): LayerEffect<S> {
  // Un seul effet dans la couche : rien à attendre.
  if (remaining.length === 1) return remaining[0]!;
  const sorted = byTimestamp(remaining);
  const chain: LayerEffect<S>[] = [];
  let current = sorted[0]!;
  for (;;) {
    chain.push(current);
    const waitingFor = sorted.find((b) => b !== current && dependsOn(world, current, b, locked, memo));
    if (!waitingFor) return current;
    const loopAt = chain.indexOf(waitingFor);
    if (loopAt >= 0) return byTimestamp(chain.slice(loopAt))[0]!;
    current = waitingFor;
  }
}

/**
 * Seul l'objet `id` compte pour l'appelant : les autres objets du monde rendu ne sont pas à jour après la couche 6.
 * `ptOnly()` dit, après coup, si les effets de la couche 7 ne lisent pas la force ni l'endurance pour savoir ce qu'ils
 * touchent, s'ils existent ou ce qu'ils font, ni (dans `apply`) celles d'un autre objet que celui qu'ils modifient (vrai le
 * plus souvent : « legendary creatures you control get … »).
 */
interface LayerFocus {
  id: string;
  ptOnly: () => boolean;
}

/**
 * Les effets de la couche 7 qui ne touchent pas l'objet suivi. Ils ne changent que la force et l'endurance (613.4) :
 * si aucun effet de la couche 7 ne lit la force ou l'endurance, ce qu'ils touchent est fixé au début de la couche, un
 * effet qui ne touche pas l'objet suivi ne change ni son résultat ni l'ordre des autres (aucune dépendance possible,
 * 613.8a), et on peut l'ignorer. Sans cela, un effet qui compte des permanents (Jodah) se calcule pour évaluer un
 * simple Trésor, à chaque fois.
 */
function untouched<S>(world: World<S>, effects: LayerEffect<S>[], locked: Map<string, string[]>, focus: LayerFocus): Set<LayerEffect<S>> {
  const out = new Set<LayerEffect<S>>();
  for (const e of effects) {
    if (typeof e.layer === "number") continue;
    const set = e.group ? locked.get(e.group) : undefined;
    if (set) {
      if (!set.includes(focus.id)) out.add(e);
    } else if ((e.exists && !e.exists(world)) || !(e.affectsOne ? e.affectsOne(world, focus.id) : e.affects(world).includes(focus.id))) out.add(e);
  }
  return focus.ptOnly() ? out : new Set();
}

/** Applique les effets des couches `layers`, dans l'ordre, au monde `current` (déjà copié) ; `locked` est complété. */
function runLayers<S>(current: Map<string, S>, effects: LayerEffect<S>[], locked: Map<string, string[]>, layers: readonly Layer[], focus?: LayerFocus, avantCouche6?: (world: ReadonlyMap<string, S>) => void): Map<string, S> {
  let skipped: Set<LayerEffect<S>> | undefined;
  // Couche 7 sans effet qui lise la force ou l'endurance : aucune dépendance possible (voir `untouched`), l'ordre est
  // celui de l'horodatage (613.7) et `nextEffect` n'a pas à essayer chaque paire d'effets (des dizaines de seigneurs
  // « Other … creatures you control get +1/+1 » à évaluer pour chacun de cent jetons : #848).
  let timestampOnly = false;
  for (const layer of layers) {
    if (layer === 6) avantCouche6?.(current);
    if (focus && !skipped && typeof layer !== "number") {
      skipped = untouched(current, effects, locked, focus);
      // Lu après `untouched`, qui a demandé à chaque effet de la couche 7 ce qu'il touche (de quoi savoir s'il lit la force).
      timestampOnly = focus.ptOnly();
    }
    const remaining = effects.filter((e) => e.layer === layer && !skipped?.has(e));
    if (timestampOnly && typeof layer !== "number") {
      // Les effets gardés touchent tous l'objet suivi, et ce qu'ils touchent ne change plus : seul cet objet est calculé.
      const id = focus!.id;
      for (const e of byTimestamp(remaining)) {
        const obj = current.get(id);
        if (obj !== undefined) current.set(id, e.apply(obj, current, id));
      }
      continue;
    }
    let memo: DependencyMemo<S> | undefined;
    while (remaining.length > 0) {
      const e = nextEffect(current, remaining, locked, (memo ??= newMemo()));
      remaining.splice(remaining.indexOf(e), 1);
      const next = applyOne(current, e, locked);
      // Le monde n'a pas changé : ce qu'on sait des autres effets vaut toujours pour choisir le suivant (613.8a).
      if (next === current) forgetGroup(memo, e.group, remaining);
      else memo = undefined;
      current = next;
    }
  }
  return current;
}

/** Calcule le monde après tous les effets, couche par couche. `avantCouche6` reçoit le monde après les couches 1 à 5. */
export function evaluateLayers<S>(world: World<S>, effects: LayerEffect<S>[], focus?: LayerFocus, avantCouche6?: (world: World<S>) => void): Map<string, S> {
  return runLayers(new Map(world), effects, new Map(), LAYER_ORDER, focus, avantCouche6);
}

/** Le monde après les couches 1 à 6, et les ensembles fixés (613.6) : de quoi finir plus tard par la couche 7 (`finishLayers`). */
export interface LayerProgress<S> {
  readonly world: ReadonlyMap<string, S>;
  readonly locked: ReadonlyMap<string, string[]>;
}

const NUMBERED_LAYERS = LAYER_ORDER.filter((l) => typeof l === "number");
const PT_LAYERS = LAYER_ORDER.filter((l) => typeof l !== "number");

/**
 * Les couches 1 à 6 seules. Le monde rendu est celui qu'aurait `evaluateLayers` avec les seuls effets de ces couches, et
 * `finishLayers` avec les mêmes effets donne ensuite exactement le résultat de `evaluateLayers` avec tous les effets :
 * les couches 1 à 6 se déroulent de la même façon (mêmes effets dans le même ordre par couche, rien d'autre n'est lu).
 */
export function evaluateLayersUpTo6<S>(world: World<S>, effects: LayerEffect<S>[], avantCouche6?: (world: World<S>) => void): LayerProgress<S> {
  const locked = new Map<string, string[]>();
  return { world: runLayers(new Map(world), effects, locked, NUMBERED_LAYERS, undefined, avantCouche6), locked };
}

/** Finit une évaluation commencée par `evaluateLayersUpTo6` (couches 7a à 7d), sans modifier `progress`. */
export function finishLayers<S>(progress: LayerProgress<S>, effects: LayerEffect<S>[], focus?: LayerFocus): Map<string, S> {
  return runLayers(new Map(progress.world), effects, new Map(progress.locked), PT_LAYERS, focus);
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
