/**
 * Copie de l'état de la partie avant une action (le réducteur travaille sur une copie, l'état reçu ne change pas).
 *
 * Tout est copié en profondeur, sauf deux parties qui ne sont jamais modifiées en place et qu'on partage entre les
 * états : les données des cartes (`cardData`, de loin le plus gros morceau : une donnée qui change est remplacée par
 * un nouvel objet) et les lignes du journal (on n'en ajoute qu'à la fin). Partager les données des cartes garde aussi
 * valables d'une action à l'autre les caches indexés sur elles (statiques lus, faces).
 */
import type { CardData, GameState } from "./types.js";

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

export function cloneState(state: GameState): GameState {
  const { cardData, log } = state;
  // Même ordre de clés qu'avant (celles de l'état, puis `cardData` et `log`) : les sauvegardes et empreintes n'en changent pas.
  const out: Record<string, unknown> = {};
  for (const k in state) {
    if (k === "cardData" || k === "log") continue;
    const v = (state as unknown as Record<string, unknown>)[k];
    out[k] = v === null || typeof v !== "object" ? v : k === "cards" ? structuredClone(v) : copyTree(v);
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
