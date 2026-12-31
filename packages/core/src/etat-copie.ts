/**
 * Copie de l'état de la partie avant une action (le réducteur travaille sur une copie, l'état reçu ne change pas).
 *
 * Tout est copié en profondeur, sauf deux parties qui ne sont jamais modifiées en place et qu'on partage entre les
 * états : les données des cartes (`cardData`, de loin le plus gros morceau : une donnée qui change est remplacée par
 * un nouvel objet) et les lignes du journal (on n'en ajoute qu'à la fin). Partager les données des cartes garde aussi
 * valables d'une action à l'autre les caches indexés sur elles (statiques lus, faces).
 */
import type { CardData, CardInstance, CardInstanceId, GameState } from "./types.js";

/**
 * Copie à l'écriture des cartes (#469). Activée, `cloneState` ne copie plus les cartes : la copie partage celles de
 * l'état d'origine, gelées (`freezeDeep`), et le réducteur obtient une carte modifiable par `editCard`, qui ne la copie
 * qu'à la première écriture de l'action. Une écriture oubliée (directement dans `g.cards[id]`) lève une erreur sur la
 * carte gelée au lieu de modifier les autres états : `applyAction` rejoue alors l'action avec une copie complète
 * (`cardSharing.fallbacks` les compte), sauf en mode `strict` (tests).
 */
export const cardSharing = {
  /** Cartes partagées entre les états, copiées à la première écriture. */
  enabled: true,
  /**
   * Vérification (tests) : pas de repli sur une copie complète, et chaque carte partagée est vue à travers un `Proxy`
   * qui refuse les écritures et signale une lecture périmée (une référence lue avant `editCard`, qui ne voit pas les
   * écritures faites ensuite dans la copie, alors qu'elle les aurait vues avec la copie complète). L'état rendu par
   * `applyAction` est dégelé (les tests le modifient pour monter une situation).
   */
  strict: false,
  /**
   * Mode `strict` : l'état rendu est-il dégelé (copie de toutes les cartes) ? À couper quand personne ne modifie l'état
   * entre deux actions (tests de fumée, #469) : il garde alors les cartes gelées, comme en jeu, et les actions restent vérifiées.
   */
  thaw: true,
  /** Actions rejouées avec une copie complète après une écriture oubliée sur une carte partagée (hors mode strict). */
  fallbacks: 0,
};

/** Une erreur levée par une écriture sur un objet gelé (mode strict des modules ES) ? */
export function isFrozenWrite(err: unknown): boolean {
  return err instanceof TypeError && /read[- ]only|not extensible|Cannot delete|Cannot add property|Cannot assign|Cannot define/.test(err.message);
}

/** Mode `strict` : une carte partagée vue par une copie (`raw`, gelée), et sa copie modifiable une fois `editCard` passé. */
interface Watch {
  raw: CardInstance;
  copy: CardInstance | null;
}
const watches = new WeakMap<object, Watch>();

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}

function refused(id: string, what: string): never {
  throw new TypeError(`Cannot assign to read only property ${what} de la carte partagée ${id} : passer par editCard`);
}

function watch(raw: CardInstance): CardInstance {
  const w: Watch = { raw, copy: null };
  const proxy = new Proxy(raw, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (w.copy && key !== "instanceId" && typeof key === "string" && !sameValue(value, (w.copy as unknown as Record<string, unknown>)[key])) {
        throw new Error(`Lecture périmée de « ${key} » sur la carte ${raw.instanceId} : référence lue avant editCard (la copie a changé depuis)`);
      }
      return value;
    },
    set: (_t, key) => refused(raw.instanceId, String(key)),
    deleteProperty: (_t, key) => refused(raw.instanceId, String(key)),
    defineProperty: (_t, key) => refused(raw.instanceId, String(key)),
  });
  watches.set(proxy, w);
  return proxy;
}

/** La carte elle-même (sans le `Proxy` du mode `strict`). */
function rawCard(card: CardInstance): CardInstance {
  return watches.get(card)?.raw ?? card;
}

/**
 * La carte `id` de `g`, modifiable : copiée d'abord si elle est partagée avec d'autres états (gelée). À appeler avant
 * toute écriture dans une carte, au plus près de l'endroit où on la lit dans `g.cards` (une référence lue avant la
 * copie ne voit pas les écritures suivantes). Rend `undefined` (sans rien faire) si la carte n'existe pas.
 */
export function editCard(g: GameState, id: CardInstanceId): CardInstance {
  const card = g.cards[id];
  if (card === undefined || !Object.isFrozen(card)) return card!;
  const w = watches.get(card);
  const copy = structuredClone(w ? w.raw : card);
  g.cards[id] = copy;
  if (w) w.copy = copy;
  let made = copiesMade.get(g);
  if (!made) copiesMade.set(g, (made = new Map()));
  made.set(card, copy);
  return copy;
}

/**
 * Les copies faites par `editCard` dans chaque état, par carte partagée d'origine : `liveCard` retrouve la version
 * actuelle d'une référence lue avant la copie (même si la carte a quitté la partie depuis, jeton parti).
 */
const copiesMade = new WeakMap<GameState, Map<CardInstance, CardInstance>>();

/**
 * Comme `editCard`, à partir d'une référence : la carte de `g` modifiable si `card` est (ou était, avant sa copie) la
 * carte de `g` ; un autre objet (dernière information connue, copie faite à part) est rendu tel quel, écrit sur place.
 */
export function editCardOf(g: GameState, card: CardInstance): CardInstance {
  if (g.cards[card.instanceId] === card) return editCard(g, card.instanceId);
  // Une référence lue avant la copie : la copie (encore dans la partie ou retirée depuis, où l'écriture ne compte plus).
  if (Object.isFrozen(card)) return copiesMade.get(g)?.get(card) ?? structuredClone(rawCard(card));
  // Un autre objet (dernière information connue, carte retirée de la partie) : écrit sur place, comme avant.
  return card;
}

/**
 * La version actuelle d'une carte dont on tient une référence lue avant qu'une fonction appelée ne la copie
 * (`editCard`) : celle de `g` si `card` est une version partagée (gelée) dépassée, sinon `card` elle-même.
 */
export function liveCard(g: GameState, card: CardInstance): CardInstance {
  return Object.isFrozen(card) ? (copiesMade.get(g)?.get(card) ?? card) : card;
}

/** Partage les cartes d'un état avec sa copie : elles sont gelées (une fois pour toutes), la table est copiée. */
function shareCards(cards: GameState["cards"]): GameState["cards"] {
  if (cardSharing.strict) {
    const out: GameState["cards"] = {};
    for (const id in cards) out[id] = watch(freezeDeep(rawCard(cards[id]!)));
    return out;
  }
  // `Object.values` plutôt qu'un accès par clé : la table (~400 cartes) est en mode dictionnaire, chaque accès coûte (#469).
  for (const card of Object.values(cards)) if (!Object.isFrozen(card)) freezeDeep(card);
  return { ...cards };
}

/** Les cartes d'un essai au milieu d'une action : celles que l'action a déjà copiées restent modifiables (copiées pour l'essai, pas gelées). */
function cartesPourEssai(cards: GameState["cards"]): GameState["cards"] {
  const out: GameState["cards"] = {};
  for (const [id, card] of Object.entries(cards)) out[id] = !Object.isFrozen(card) ? structuredClone(card) : cardSharing.strict ? watch(rawCard(card)) : card;
  return out;
}

/** Mode `strict` (tests) : remplace les cartes partagées de l'état par des copies modifiables, comme la copie complète. */
export function thawCards(g: GameState): void {
  if (Object.isFrozen(g.cards)) return;
  if (!cardSharing.thaw) {
    for (const id in g.cards) g.cards[id] = rawCard(g.cards[id]!);
    return;
  }
  for (const id in g.cards) if (Object.isFrozen(g.cards[id]!)) g.cards[id] = structuredClone(rawCard(g.cards[id]!));
}

/** Les données de carte déjà gelées : une écriture en place lève une erreur au lieu de modifier les autres états. */
function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const v of Object.values(value as object)) freezeDeep(v);
  return value;
}

/**
 * Copie profonde d'un arbre d'objets et de tableaux simples. Plus rapide que `structuredClone` pour les joueurs, la
 * pile, le combat… Les cartes, elles, restent copiées par `structuredClone` : copiées à la main, elles ralentissent tout
 * le reste du moteur (essai mesuré pour #469). Un objet partagé entre deux branches devient deux copies : seul partage vu
 * dans la suite de tests, les couleurs d'un sort (historique des sorts lancés et événement), jamais modifiées en place.
 */
function copyTree<T>(value: T): T {
  if (Array.isArray(value)) {
    const n = value.length;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const v = value[i];
      out[i] = v !== null && typeof v === "object" ? copyTree(v) : v;
    }
    return out as T;
  }
  const out: Record<string, unknown> = {};
  for (const k in value as Record<string, unknown>) {
    const v = (value as Record<string, unknown>)[k];
    out[k] = v !== null && typeof v === "object" ? copyTree(v) : v;
  }
  return out as T;
}

/** `essai` : copie prise pendant une action (essai d'un paiement) ; les références que l'action tient sur ses cartes restent modifiables. */
export function cloneState(state: GameState, essai = false): GameState {
  const { cardData, log } = state;
  // Même ordre de clés qu'avant (celles de l'état, puis `cardData` et `log`) : les sauvegardes et empreintes n'en changent pas.
  const out: Record<string, unknown> = {};
  for (const k in state) {
    if (k === "cardData" || k === "log") continue;
    const v = (state as unknown as Record<string, unknown>)[k];
    out[k] = v === null || typeof v !== "object" ? v : k === "cards" ? (cardSharing.enabled ? (essai ? cartesPourEssai : shareCards)(v as GameState["cards"]) : structuredClone(v)) : copyTree(v);
  }
  const copy = out as unknown as GameState;
  for (const data of Object.values(cardData)) if (!Object.isFrozen(data)) freezeDeep<CardData>(data);
  copy.cardData = { ...cardData };
  copy.log = log.slice();
  return copy;
}

/** La valeur ne contient-elle que des objets et des tableaux simples (pas de Map, Set, Date…, que le gel ne protège pas) ? */
function plainOnly(value: object): boolean {
  // Un objet déjà gelé l'a été par `freezeDeep` (données des cartes, lignes du journal), tout entier.
  if (Object.isFrozen(value)) return true;
  if (Array.isArray(value)) {
    for (const v of value) if (v !== null && typeof v === "object" && !plainOnly(v)) return false;
    return true;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const k in value) {
    const v = (value as Record<string, unknown>)[k];
    if (v !== null && typeof v === "object" && !plainOnly(v)) return false;
  }
  return true;
}

/** Gèle un arbre d'objets et de tableaux simples (vérifié par `plainOnly`). */
function freezeTree(value: object): void {
  if (Object.isFrozen(value)) return;
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (const v of value) if (v !== null && typeof v === "object") freezeTree(v);
    return;
  }
  for (const k in value) {
    const v = (value as Record<string, unknown>)[k];
    if (v !== null && typeof v === "object") freezeTree(v);
  }
}

/**
 * Gèle l'état en profondeur, une fois pour toutes (rien n'a le droit de le modifier en place : chaque action en
 * produit un nouveau). Sur un état gelé, `refusalWithoutCopy` essaie une action sans copier la partie : la première
 * écriture du réducteur lève une erreur (`TypeError`, les modules ES sont en mode strict), donc un refus levé avant
 * est exactement celui de l'essai complet. Les données des cartes et les lignes du journal, partagées entre les
 * états et jamais modifiées en place, sont gelées avec. Rend `false` (sans rien geler) si l'état contient un objet
 * que le gel ne protège pas.
 */
export function freezeState(state: GameState): boolean {
  if (Object.isFrozen(state)) return true;
  if (!plainOnly(state)) return false;
  freezeTree(state);
  return true;
}


const memosGeles = new WeakMap<GameState, Map<unknown, unknown>>();

/**
 * Calcule `calc` une seule fois par état gelé et par clé (`cle` : un objet ou une chaîne). Un état gelé ne change plus
 * (`freezeState`) : une lecture qui n'en dépend que donne toujours le même résultat, que le bot ou le moteur la
 * redemande pour chaque coup candidat. Sur un état non gelé (en cours d'écriture), `calc` est rejoué à chaque fois.
 * Le résultat est partagé : à ne pas modifier.
 */
export function memoEtatGele<T>(state: GameState, cle: unknown, calc: () => T): T {
  if (!Object.isFrozen(state)) return calc();
  let memo = memosGeles.get(state);
  if (!memo) memosGeles.set(state, (memo = new Map()));
  if (memo.has(cle)) return memo.get(cle) as T;
  const v = calc();
  memo.set(cle, v);
  return v;
}
