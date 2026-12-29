/**
 * Ce que valent les capacités d'un permanent, pour la note d'une position (`evaluation.ts`).
 *
 * Les capacités sont celles que le moteur a déjà lues (déclenchées, activées, statiques) : jamais le nom d'une carte. Chaque
 * effet a une valeur dans l'unité de la note (1 = un point de force, ou une carte en main), multipliée par le nombre de fois
 * qu'on s'attend à le revoir : une pioche à chaque entretien vaut plusieurs cartes, un effet d'arrivée déjà résolu ne vaut
 * plus rien. Ce sont des ordres de grandeur, à régler par auto-jeu (étape 4) ; un effet inconnu compte pour peu.
 *
 * La note est calculée très souvent : tout ce qui ne dépend que du texte est gardé en mémoire par objet de capacités.
 */
import type { ActivatedAbility } from "../activated.js";
import type { Effect, SpellEffects } from "../effects-types.js";
import { manaOptionsDetailed } from "../mana.js";
import type { StaticAbility } from "../statics.js";
import type { PermanentAbilities, TriggeredAbility } from "../triggers-lancer.js";
import type { CardData } from "../types.js";

/** Une quantité, connue ou estimée (« pour chaque … », X) : certains champs typés « nombre » valent « X » (Waker of the Wilds). Négative : perte de points de vie, malus. */
function quantity(a: unknown): number {
  if (typeof a === "number") return Math.max(-6, Math.min(6, a));
  if (typeof a === "string") return a.startsWith("-") ? -2 : 2;
  if (a && typeof a === "object") return (a as { negative?: boolean }).negative ? -2 : 2;
  return 1;
}

/**
 * Pour qui est l'effet : 1 son contrôleur, -1 un ou des adversaires, 0 tout le monde. Un joueur ciblé est celui qui l'arrange
 * (`target`) ; le joueur de l'événement (« that player draws ») dépend du déclencheur (`event`).
 */
function side(who: unknown, target: number, event: number): number {
  if (who === undefined || who === "you" || who === "owner") return 1;
  if (who === "all") return 0;
  if (who === "event") return event;
  if (typeof who === "object" && who !== null && ("target" in who || "targetsFrom" in who)) return target;
  return -1;
}
const good = (who: unknown, v: number, event: number) => v * side(who, 1, event);
const bad = (who: unknown, v: number, event: number) => -v * side(who, -1, event);

/** Valeur fixe d'un effet, une fois, pour son contrôleur (ceux qui ont une quantité ou un joueur sont dans `effectValue`). */
const FIXED: Partial<Record<Effect["type"], number>> = {
  // Suppression
  destroy: 3, exile: 3.2, exileTargets: 3.2, destroyAll: 3, exileAll: 3, bounceAll: 2, bounce: 1.5, fight: 2, fightSelf: 2, counter: 2.5, takeControl: 3.5,
  exileUntil: 3, defenderSacrifices: 2, tap: 0.6, tapOrUntap: 0.6, goad: 0.8, destroyEvent: 1.5,
  // Pioche et choix de cartes
  scry: 0.4, topLook: 0.4, topTake: 1.1, digTop: 1.1, digPicks: 1.1, topSearch: 1.2, search: 1.4, revealUntil: 1.2, explore: 0.8, connive: 0.8, discover: 2, cascade: 2,
  investigate: 0.9, playExiledThisTurn: 0.9, playExiledFree: 1.5, permissionExil: 0.9, castFree: 2, putFromHand: 1.5, eventCardToHand: 1, topLandOrHand: 1.2, monarch: 2.5, takeInitiative: 2.5, venture: 0.9,
  // Copies, retours, tours et combats
  copySpell: 1.5, copyStackSpell: 1.5, copyTarget: 2, copySelf: 2, jetonsCopies: 2, copyEventCard: 1.5, returnEventCard: 1.5, returnSelf: 0.5, returnSelfToBattlefield: 1, graveyardAll: 2.5,
  returnAllExiledWith: 1, extraPhases: 3, winIf: 1.5, emblem: 2.5, proliferate: 0.8, populate: 1.5, manifest: 1.2, manifestDread: 1.3, amass: 1.2, ringTempts: 0.7, doubleCounters: 1.5, myriad: 1.5,
  // Mana et dégagement
  mana: 0.8, manaPer: 1.5, manaCombo: 1, untapSelf: 0.5, untapAll: 1, untapTarget: 0.6,
  // Protection
  regenerate: 0.8, preventDamage: 0.7, blinkSelf: 0.6, phaseOut: 0.8, phaseOutSelf: 0.6,
  // Mentions sans valeur propre, ou inconvénients
  shuffle: 0, topShuffle: 0, topRest: 0, crewed: 0, attach: 0, attachEvent: 0.5, exileEventCard: 0, exileGraveyardCard: 0.2, exileGraveyard: 0.3, station: 0, classLevel: 0.8, suspendTick: 0,
  sacrificeSelf: -1.5, sacrifice: -1.2, sacrificeAny: -0.5, discardHand: -1, noUntap: 0.5, delayedAtEnd: -0.5, exileTop: 0.2, bounceOwnChoose: -0.5,
};

/** Jeton nommé : Trésor, Indice, Nourriture, Sang… */
const NAMED_TOKEN: Record<string, number> = { treasure: 1, clue: 0.9, food: 0.5, blood: 0.5, gold: 1, map: 0.7, powerstone: 1, junk: 0.9, shard: 0.6 };

const power = (v: unknown): number => (typeof v === "string" && /^\d+$/.test(v) ? Math.min(8, Number(v)) : 2);

/** La valeur d'un effet qui a lieu une fois. */
function effectValue(e: Effect, ev: number): number {
  switch (e.type) {
    case "draw": return good(e.who, 1.2 * quantity(e.count), ev);
    case "drawUpTo": return good(e.who, 1.2 * e.max, ev);
    case "life": {
      const n = quantity(e.amount);
      return n >= 0 ? good(e.who, 0.25 * n, ev) : bad(e.who, -0.35 * n, ev);
    }
    case "damage": return e.target === "you" ? -0.35 * quantity(e.amount) : 0.6 * quantity(e.amount);
    case "damageDivided": return 0.6 * quantity(e.amount);
    case "damageGroup": return (e.permanents.length > 0 ? 0.6 : 0) * quantity(e.amount) + (e.players !== undefined ? bad(e.players, 0.4 * quantity(e.amount), ev) : 0);
    case "token": {
      const t = e.token;
      return quantity(e.count) * (0.9 * (power(t.power) + 0.5 * power(t.toughness)) + 0.4 * t.keywords.length);
    }
    case "namedToken": return good(e.who, quantity(e.count) * (NAMED_TOKEN[e.name.toLowerCase().replace(/ token$/, "")] ?? 0.8), ev);
    case "counterSelf": return counterValue(e.kind) * quantity(e.count) * (e.times === undefined ? 1 : quantity(e.times));
    case "counterTarget": return Math.abs(counterValue(e.kind)) * quantity(e.count);
    case "counterAll": return 2 * Math.abs(counterValue(e.kind)) * quantity(e.count);
    case "counterEvent":
    case "counterTriggering": return 1.2;
    case "discardPlayers": return bad(e.who, 1.1 * quantity(e.count), ev);
    case "discardChoose": return -0.7 * Math.max(1, quantity(e.count));
    case "sacrificeMany": return bad(e.who, 2 * Math.max(1, quantity(e.count)), ev);
    case "mill": return 0.1;
    case "playerCounters": return e.kind === "energy" ? good(e.who, 0.3 * quantity(e.count), ev) : e.kind === "experience" ? 1 : bad(e.who, 0.8 * quantity(e.count), ev);
    case "fromGraveyard": return e.to === "battlefield" ? 3 : e.to === "hand" ? 1.1 : 0.5;
    case "pumpTarget":
    case "pumpSelf":
    case "pumpEvent":
    case "pumpAttached": return 0.5;
    case "devientEnPlus": return e.filter ? 1 : 0.5;
    case "grantAll": return 1;
    default: return FIXED[e.type] ?? 0.4;
  }
}

function counterValue(kind: string): number {
  if (kind === "+1/+1") return 1.4;
  if (kind === "-1/-1") return -1.4;
  return 0.3;
}

/** Les effets d'une capacité ou d'un sort ; un choix de modes vaut ses meilleurs modes. */
function effectsValue(s: SpellEffects, ev = -1): number {
  let v = 0;
  for (const e of s.effects) v += effectValue(e, ev);
  if (s.modes) {
    const list = s.modes.list.map((m) => m.effects.reduce((n, e) => n + effectValue(e, ev), 0)).sort((a, b) => b - a);
    const n = Math.max(1, Math.min(s.modes.max, list.length, 3));
    for (let i = 0; i < n; i++) v += list[i] ?? 0;
  }
  return Math.max(-3, Math.min(7, v));
}

/** Combien de fois par tour de table une capacité se déclenche, environ. 0 : son effet est passé (arrivée) ou ne sert qu'une fois. */
function frequency(t: TriggeredAbility): number {
  const c = t.condition;
  let f: number;
  switch (c.on) {
    case "step":
      // Écho : payé une seule fois, au tour suivant.
      if (t.ifState?.echoDue) return 0;
      f = c.whose === "you" ? 1 : c.whose === "any" ? 1.8 : 1.5; break;
    case "enters":
      if (c.self) return c.orSelf || c.another ? 0.6 : 0;
      f = c.land || c.landType ? 0.8 : c.whose === "opponent" ? 1 : 0.7;
      if (c.subtype || c.chosenType || c.legendary || c.minPower || c.equipment || c.fromGraveyard || c.commander) f *= 0.6;
      break;
    case "cast": f = c.self ? 0 : c.whose === "you" ? 0.8 : c.whose === "any" ? 1.6 : 1.2; break;
    case "draw": f = c.nth ? 0.4 : c.whose === "you" ? 1.2 : 1.6; break;
    case "combat": f = c.attacks ? 0.5 : 0.25; break;
    case "attack": f = 0.6; break;
    case "combatDamage": f = 0.4; break;
    case "dies": f = c.self ? 0.15 : 0.5; break;
    case "leaves": f = 0.1; break;
    case "landPlayed": f = 0.8; break;
    case "lifeGain":
    case "sacrificed":
    case "discarded":
    case "dealsDamage": f = 0.4; break;
    // Une saga avance d'un chapitre par tour ; ceux déjà passés sont retirés par `sagaFactor`.
    case "chapter": f = 0.35; break;
    case "reflexive":
    case "turnedFaceUp":
    case "transformed":
    case "timeCounter":
    case "madness":
    case "miracle": f = 0; break;
    default: f = 0.25;
  }
  // Une condition de plus, un paiement : moins souvent.
  if (t.ifControls || t.ifState || t.si?.length) f *= 0.7;
  if (t.payMana || t.payLife) f *= 0.6;
  return t.oncePerTurn || t.onceIfDone ? Math.min(f, 1) : f;
}

/** Nombre de symboles de mana d'un coût (« {2}{U} » : 3). */
function manaCost(cost: string): number {
  let n = 0;
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) n += /^\d+$/.test(m[1]!) ? Number(m[1]) : m[1] === "X" ? 2 : 1;
  return n;
}

/** Combien une capacité activée (hors mana) rapporte par tour de table, ou une seule fois (`once` : la source part en la payant). */
function activatedValue(a: ActivatedAbility): { value: number; once: boolean } {
  const c = a.cost;
  let v = effectsValue(a.effects);
  if (v <= 0) return { value: 0, once: false };
  if (c.sacrifice) v -= 1;
  if (c.discardCards || c.discardX) v -= 0.8;
  v -= 0.2 * Math.max(0, c.life ?? 0);
  if (v <= 0) return { value: 0, once: false };
  // Le mana dépensé ici ne sert pas à jouer ses cartes.
  v /= 1 + 0.3 * manaCost(c.mana);
  // La loyauté qu'on retire ne se dépense pas à chaque tour.
  if (c.loyalty !== undefined && c.loyalty < 0) v *= 0.4;
  return { value: v, once: c.sacrificeSelf || !!c.exileSelf || !!c.donneur?.sacrifie || !!c.donneur?.exile || !!a.exhaust || !!a.onlyOnce };
}

/** Ce qu'un permanent rapportera par ses capacités, en « par tour de table » (`perRound`) et en une seule fois (`once`). */
interface AbilityWorth { perRound: number; once: number }
const worthCache = new WeakMap<PermanentAbilities, AbilityWorth>();

export function abilityWorth(abilities: PermanentAbilities): AbilityWorth {
  let w = worthCache.get(abilities);
  if (w) return w;
  let perRound = 0;
  let once = 0;
  for (const t of abilities.triggers) {
    const f = frequency(t);
    if (f === 0) continue;
    const whose = "whose" in t.condition ? t.condition.whose : undefined;
    let v = effectsValue(t.effects, whose === "you" ? 1 : whose === "any" ? 0 : -1);
    if (t.unless) v *= 0.6;
    // « Quand cette créature meurt » : une seule fois, plus tard.
    if (t.condition.on === "dies" && t.condition.self) once += 0.3 * v;
    else perRound += f * v;
  }
  // Plusieurs capacités activées se disputent le même mana et le même engagement : la meilleure compte, les autres peu.
  const active = abilities.activated.filter((a) => !a.mana && !a.equip && a.zone === "battlefield").map(activatedValue);
  const repeated = active.filter((a) => !a.once).map((a) => a.value).sort((a, b) => b - a);
  repeated.forEach((v, i) => (perRound += (i === 0 ? 0.8 : 0.2) * v));
  once += 0.4 * Math.max(0, ...active.filter((a) => a.once).map((a) => a.value));
  w = { perRound: Math.max(-1.5, Math.min(3, perRound)), once };
  worthCache.set(abilities, w);
  return w;
}

/** Valeur d'un effet statique durable (en plus de ce que la note voit déjà : bonus de force, mots-clés donnés). */
const STATIC_VALUE: Partial<Record<StaticAbility["kind"], number>> = {
  anthem: 0.8, costReduction: 1.5, abilityCostMod: 1, triggerDoubler: 2.5, tokenDouble: 3, tokenExtra: 2, tokenReplace: 2, counterModify: 1.5, damageModify: 2, playFromTop: 2.5, lookTop: 0.3,
  playFromGraveyard: 2, landsFromGraveyard: 1.5, graveyardFlashback: 2, extraLandPlays: 1.2, untapEachOtherTurn: 2.5, attackTax: 2, cantAttackYou: 2, flashFor: 0.8, grantSpellKeyword: 1.2,
  castAltGrant: 1.5, lifeGainReplace: 1, auraManaBonus: 1.5, othersEnterWithCounters: 1.5, opponentsCantCastOnYourTurn: 1, preventDamageGroup: 1, gameShield: 2, drawReplace: 1.5,
  doesntUntap: -0.5, skipDraw: -1.5,
};
const staticCache = new WeakMap<StaticAbility[], number>();

export function staticWorth(statics: StaticAbility[]): number {
  if (statics.length === 0) return 0;
  let v = staticCache.get(statics);
  if (v === undefined) {
    v = Math.min(4, statics.reduce((n, s) => n + (STATIC_VALUE[s.kind] ?? 0), 0));
    staticCache.set(statics, v);
  }
  return v;
}

/** Command Tower : les couleurs du commandant ; ici seule la quantité de mana compte. */
const COLORS = ["W", "U", "B", "R", "G"] as const;
const manaCache = new WeakMap<CardData, number[]>();

/**
 * Le mana d'une source, en « terrains » : Sol Ring en vaut presque deux, un Trésor (sacrifié pour son mana) une petite part, un
 * permanent sans capacité de mana zéro. Les capacités « {T}: Add … » simples sont lues à part par le moteur (`mana.ts`), les
 * autres (Cachets, mana « pour chaque … ») font partie des capacités activées.
 */
export function manaWorth(data: CardData | undefined, faceIndex: number, abilities: PermanentAbilities): number {
  if (!data) return 0;
  let perFace = manaCache.get(data);
  if (!perFace) manaCache.set(data, (perFace = []));
  return (perFace[faceIndex] ??= readManaWorth(data, faceIndex, abilities));
}

function readManaWorth(data: CardData, faceIndex: number, abilities: PermanentAbilities): number {
  const face = data.faces?.[faceIndex];
  const text = face?.oracleText ?? data.oracleText ?? "";
  // Un mana de plus que le premier vaut un peu moins (souvent incolore).
  const steady = (net: number) => (net <= 0 ? 0.3 : Math.min(2.5, 1 + 0.7 * (net - 1)));
  let v = 0;
  const simple = Math.max(0, ...manaOptionsDetailed(face?.typeLine ?? data.typeLine, text, COLORS).map((o) => o.mana.length));
  if (simple > 0) v = /^(?!.*(?:Sacrifice|Exile) (?:~|this )[^:]*:).*\bAdd\b/im.test(text) || /\bLand\b/.test(face?.typeLine ?? data.typeLine) ? steady(simple) : 0.35;
  for (const a of abilities.activated) {
    if (!a.mana) continue;
    let made = 0;
    for (const e of a.effects.effects) {
      if (e.type === "mana") made += e.mana.length;
      else if (e.type === "manaPer" || e.type === "manaCombo") made += 2;
    }
    v = Math.max(v, a.cost.sacrificeSelf || a.cost.exileSelf ? 0.35 : steady(Math.max(1, made) - manaCost(a.cost.mana)));
  }
  return v;
}

/** Part des chapitres d'une saga encore à venir (1 pour un autre permanent). */
export function sagaFactor(abilities: PermanentAbilities, lore: number): number {
  const chapters = abilities.triggers.flatMap((t) => (t.condition.on === "chapter" ? t.condition.chapters : []));
  if (chapters.length === 0 || lore === 0) return 1;
  return chapters.filter((n) => n > lore).length / chapters.length;
}
