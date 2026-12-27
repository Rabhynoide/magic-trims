/**
 * Étape 2 des bots (docs/etudes/bots.md) : note d'une position.
 *
 * Pour chaque joueur, une « force » (points de vie utiles, plateau, cartes en main, accès au mana, menace qu'il
 * fait peser) ; puis la part de victoire de chacun, en multijoueur : plus un adversaire est fort, plus il pèse sur
 * la part des autres (c'est la menace de chaque adversaire). Les parts des joueurs encore en lice font 1 ;
 * un joueur éliminé vaut 0, un gagnant 1. C'est la récompense qu'utilisera la recherche de l'étape 3.
 *
 * Information : la note ne lit que ce qu'un joueur voit (champ de bataille, points de vie, poison, blessures de
 * commandant, nombre de cartes en main et en bibliothèque, zone de commandement, cimetières). Elle ne regarde
 * jamais le contenu d'une main ou d'une bibliothèque : elle ne triche pas, même calculée sur l'état complet.
 *
 * Les poids sont regroupés dans `EvalWeights` pour être réglés plus tard (étape 4 : variantes jouées entre elles).
 */
import { cantAttack, cantBlock, creatureStats, hasKeyword, isCreature, type CombatKeyword } from "../combat.js";
import { withLayerScope } from "../layers.js";
import { evaluateOutcome } from "../modes.js";
import { cardTypeLine, staticsOf } from "../statics.js";
import { abilitiesOfCard } from "../triggers.js";
import type { CardInstance, GameState, PlayerId } from "../types.js";
import { abilityWorth, manaWorth, sagaFactor, staticWorth } from "./valeur-cartes.js";

export interface EvalWeights {
  /** Points de vie utiles : un terme linéaire (chaque PV compte) et un terme logarithmique (les derniers comptent plus). */
  lifeLinear: number;
  life: number;
  /** Une carte en main. */
  card: number;
  /** Une source de mana : terrain, mana rock, créature à mana (les premières comptent plein, au-delà de `landsFull` un peu moins). */
  land: number;
  landsFull: number;
  extraLand: number;
  /** Une créature : force, endurance. */
  power: number;
  toughness: number;
  /** Un permanent non créature, non terrain : base + valeur de mana. */
  permanentBase: number;
  permanentPerMana: number;
  /** Un planeswalker : base + loyauté. */
  walkerBase: number;
  loyalty: number;
  /** Le commandant sur le champ de bataille (en plus de sa valeur de créature), ou disponible dans la zone de commandement. */
  commanderOut: number;
  commanderHome: number;
  /** Danger : la force adverse qui peut frapper le joueur, rapportée à ses points de vie utiles. */
  danger: number;
  /** Bibliothèque presque vide (moins de `deckOutTurns` pioches). */
  deckOut: number;
  deckOutTurns: number;
  /** « Température » des parts de victoire : plus elle est haute, plus les parts sont proches. */
  temperature: number;
  /** Jugement des capacités (`valeur-cartes.ts`) : poids de ce qu'un permanent rapporte à chaque tour de table (nombre de tours espérés) ; 0 : l'ancien jugement, sans les capacités. */
  abilities: number;
  /** Part d'un terrain que vaut le mana d'une autre source (pierre, créature à mana), lu par `manaWorth` ; 0 : l'ancien jugement, qui ne voyait pas les « {T}: Add … » simples. */
  manaSources: number;
}

/** L'ancien jugement, sans les capacités : gardé pour les comparaisons en duel. */
const CLASSIQUE: EvalWeights = {
  lifeLinear: 0.3,
  life: 4,
  card: 1,
  land: 2,
  landsFull: 7,
  extraLand: 0.4,
  power: 1,
  toughness: 0.5,
  permanentBase: 0.6,
  permanentPerMana: 0.4,
  walkerBase: 2,
  loyalty: 0.5,
  commanderOut: 1.5,
  commanderHome: 1,
  danger: 4,
  deckOut: 5,
  deckOutTurns: 3,
  temperature: 12,
  abilities: 0,
  manaSources: 0,
};

/**
 * Le jugement de tous les bots de l'appli (« complet ») : meilleur que « classique » en duel pour le bot « evalue » (54,7 %, 51,1 à
 * 58,2 %, 182 paires), sans écart mesuré pour le bot « recherche » (50,5 %, 46,9 à 54,1 %, 201 paires).
 */
export const DEFAULT_WEIGHTS: EvalWeights = { ...CLASSIQUE, abilities: 1.8, manaSources: 1 };

/** Les jugements connus, pour les comparer en duel (`scripts/bots/duel.mts --jugement NOM`). */
export const JUGEMENTS: Record<string, EvalWeights> = {
  classique: CLASSIQUE,
  mana: { ...CLASSIQUE, manaSources: 1 },
  capacites: { ...CLASSIQUE, abilities: 1.8 },
  complet: DEFAULT_WEIGHTS,
};

/** Bonus d'un mot-clé, en équivalent de force (proportionnel à la force pour ceux qui multiplient les blessures). */
const KEYWORD_VALUE: Partial<Record<CombatKeyword, (power: number) => number>> = {
  Flying: (p) => 0.5 + 0.3 * p,
  Trample: (p) => 0.15 * p,
  Menace: (p) => 0.2 * p,
  "First strike": (p) => 0.3 + 0.2 * p,
  "Double strike": (p) => 0.9 * p,
  Deathtouch: () => 1.2,
  Lifelink: (p) => 0.4 * p,
  Vigilance: () => 0.3,
  Indestructible: () => 2,
  Hexproof: () => 1,
  Shroud: () => 0.6,
  Infect: (p) => 0.5 * p,
  Reach: () => 0.2,
};

/** Le détail de la force d'un joueur (utile pour régler les poids et pour les tests). */
interface PlayerAssessment {
  playerId: PlayerId;
  alive: boolean;
  /** Points de vie utiles : le plus petit des seuils (vie, poison, blessures de commandant), ramenés à des PV. */
  effectiveLife: number;
  board: number;
  hand: number;
  mana: number;
  /** Force des créatures qui peuvent l'attaquer, partagée entre les adversaires de chaque attaquant. */
  incoming: number;
  /** Force totale de ses propres créatures (sa menace sur la table). */
  offense: number;
  value: number;
}

/**
 * Points de vie utiles : le seuil le plus proche parmi les PV, le poison (10 marqueurs ≈ 40 PV en Commander) et
 * les blessures de commandant (21 ≈ 40 PV), pour qu'un joueur à 40 PV mais 18 blessures d'un commandant soit vu en danger.
 */
export function effectiveLife(g: GameState, playerId: PlayerId): number {
  const p = g.players[playerId]!;
  const scale = Math.max(20, g.settings.startingLife);
  const poisonLeft = ((g.settings.poisonLimit - p.poison) / g.settings.poisonLimit) * scale;
  const cmd = Math.max(0, ...Object.values(p.commanderDamage));
  const cmdLeft = ((g.settings.commanderDamageLimit - cmd) / g.settings.commanderDamageLimit) * scale;
  return Math.max(0, Math.min(p.life, poisonLeft, cmdLeft));
}

/** Le permanent produit-il du mana (terrain, mana rock, créature à mana) ? */
function producesMana(g: GameState, card: CardInstance): boolean {
  if (card.faceDown) return false;
  try {
    return abilitiesOfCard(g, card).activated.some((a) => a.mana);
  } catch {
    return false;
  }
}

function permanentValue(g: GameState, card: CardInstance, w: EvalWeights): { value: number; power: number; land: boolean } {
  const type = cardTypeLine(g, card);
  if (/\bLand\b/.test(type) && !isCreature(g, card)) return { value: 0, power: 0, land: true };
  // Les autres sources de mana comptent dans l'accès au mana, comme un terrain (en plus de leur valeur propre pour une créature).
  const source = producesMana(g, card);
  let value = 0;
  let power = 0;
  if (isCreature(g, card)) {
    const s = creatureStats(g, card);
    power = Math.max(0, s.power);
    const toughness = Math.max(0, s.toughness - (card.damage ?? 0));
    value += w.power * power + w.toughness * toughness;
    if (!card.faceDown) {
      for (const [kw, f] of Object.entries(KEYWORD_VALUE) as [CombatKeyword, (p: number) => number][]) {
        if (hasKeyword(g, card, kw)) value += f(power);
      }
      if (hasKeyword(g, card, "Defender")) value -= 0.6 * power;
    }
    // Une créature engagée ne bloquera pas au prochain tour adverse.
    if (card.tapped) value *= 0.9;
    // Les créatures sans force (0/X) valent au moins leur rôle de bloqueur.
    value = Math.max(value, 0.3);
  } else if (/\bPlaneswalker\b/.test(type)) {
    value += w.walkerBase + w.loyalty * (card.counters.loyalty ?? 0);
  } else if (/\bBattle\b/.test(type)) {
    value += w.permanentBase;
  } else {
    const mv = g.cardData[card.cardId]?.manaValue ?? 0;
    value += w.permanentBase + w.permanentPerMana * Math.min(mv, 8);
  }
  if (card.isCommander && !card.faceDown) value += w.commanderOut;
  // Les jetons valent un peu moins (pas de retour possible en main ou au cimetière).
  if (card.isToken) value *= 0.9;
  return { value, power, land: /\bLand\b/.test(type) || source };
}

/**
 * La part de l'avenir sur laquelle un joueur peut compter : ses capacités ne rapportent que s'il survit. Un joueur qui perd ses
 * points de vie en deux attaques ne garde pas un moteur de pioche à l'abri au lieu de bloquer avec.
 */
function future(life: number, incoming: number): number {
  return Math.min(1, life / (1 + 3 * incoming));
}

/** Une créature qu'une Aura neutralise (« can't attack or block », « doesn't untap ») : la valeur qui lui reste. */
const NEUTRALIZED = 0.25;

/** Les créatures neutralisées par une Aura ou un Équipement. Les restrictions ne se cherchent que là : elles coûtent cher à lire. */
function neutralizedHosts(g: GameState): Set<string> {
  const hosts = new Set<string>();
  for (const owner of g.turnOrder) {
    for (const cid of g.players[owner]!.zones.battlefield) {
      const aura = g.cards[cid]!;
      const host = aura.attachedTo ? g.cards[aura.attachedTo] : undefined;
      if (!host || host.zone !== "battlefield" || hosts.has(host.instanceId) || !isCreature(g, host)) continue;
      const locked = host.tapped && staticsOf(g, aura).some((s) => s.kind === "doesntUntap" && s.attached);
      if (locked || (cantBlock(g, host) && cantAttack(g, host))) hosts.add(host.instanceId);
    }
  }
  return hosts;
}

/** Comme `permanentValue`, avec à part ce que rapporteront ses capacités dans la suite de la partie (`engine`, voir `EvalWeights.abilities`). `mana` : ce que vaut la source, en terrains. */
function judgedValue(g: GameState, card: CardInstance, w: EvalWeights, neutralized: boolean): { value: number; power: number; mana: number; engine: number } {
  const type = cardTypeLine(g, card);
  const land = /\bLand\b/.test(type);
  const abilities = card.faceDown ? null : abilitiesOfCard(g, card);
  const source = w.manaSources > 0;
  const mana = abilities && source ? manaWorth(g.cardData[card.cardId], card.faceIndex, abilities) : 0;
  let engine = 0;
  if (abilities && w.abilities > 0) {
    const worth = abilityWorth(abilities);
    const saga = card.counters.lore ? sagaFactor(abilities, card.counters.lore) : 1;
    engine = (w.abilities * worth.perRound + worth.once) * saga + staticWorth(staticsOf(g, card));
  }
  // Un terrain qui se sacrifie pour en chercher un autre vaut un peu moins qu'un terrain qui produit : le bot doit s'en servir.
  if (land && !isCreature(g, card)) return { value: 0, engine: abilities ? Math.max(0, 0.5 * w.abilities * abilityWorth(abilities).perRound) : 0, power: 0, mana: !source ? 1 : mana > 0 ? Math.max(1, mana) : 0.8 };
  const base = permanentValue(g, card, w);
  let { value, power } = base;
  if (isCreature(g, card)) {
    // Protection : elle vaut ce qu'elle protège.
    if (hasKeyword(g, card, "Indestructible") || hasKeyword(g, card, "Hexproof")) value += 0.15 * Math.max(0, value + engine - 3);
    if (neutralized) {
      value *= NEUTRALIZED;
      power = 0;
    }
  } else if (!/\b(?:Planeswalker|Battle)\b/.test(type)) {
    // Le coût de mana n'est plus qu'un indice, à côté de ce que font ses capacités.
    if (w.abilities > 0) value *= 0.6;
    const data = g.cardData[card.cardId];
    // Un Véhicule au repos : la créature qu'il devient quand on le pilote.
    if (/\bVehicle\b/.test(type)) value += 0.4 * (Number(data?.power) || 0) + 0.2 * (Number(data?.toughness) || 0);
  }
  // Un permanent gênant pour son contrôleur ne vaut pas moins que rien.
  return { value: Math.max(0.1, value), engine: Math.max(0.1 - value, engine), power, mana: land ? Math.max(1, mana) : source ? w.manaSources * mana : base.land ? 1 : 0 };
}

/** La force de chaque joueur, détaillée. */
export function assessPlayers(g: GameState, w: EvalWeights = DEFAULT_WEIGHTS): Record<PlayerId, PlayerAssessment> {
  // La note ne fait que lire la partie : les caractéristiques de chaque permanent ne sont calculées qu'une fois.
  return withLayerScope(g, () => assessPlayersIn(g, w));
}

function assessPlayersIn(g: GameState, w: EvalWeights): Record<PlayerId, PlayerAssessment> {
  const outcome = evaluateOutcome(g);
  const alive = g.turnOrder.filter((id) => !(id in outcome.eliminated));
  const result: Record<PlayerId, PlayerAssessment> = {};
  const offense: Record<PlayerId, number> = {};
  const partial: Record<PlayerId, Omit<PlayerAssessment, "incoming" | "value">> = {};
  // Les permanents de chaque contrôleur, où qu'ils soient rangés (un permanent volé reste dans la liste de son propriétaire).
  const boards: Record<PlayerId, { board: number; engine: number; lands: number; power: number }> = {};
  for (const id of g.turnOrder) boards[id] = { board: 0, engine: 0, lands: 0, power: 0 };
  const judged = w.abilities > 0 || w.manaSources > 0;
  const neutralized = judged ? neutralizedHosts(g) : undefined;
  for (const owner of g.turnOrder) {
    for (const cid of g.players[owner]!.zones.battlefield) {
      const card = g.cards[cid]!;
      const b = boards[card.controllerId];
      if (!b) continue;
      const v = neutralized ? judgedValue(g, card, w, neutralized.has(cid)) : permanentValue(g, card, w);
      b.board += v.value;
      if ("engine" in v) b.engine += v.engine;
      // Une créature engagée ne menace qu'une fois dégagée : elle compte un peu moins.
      b.power += card.tapped ? 0.75 * v.power : v.power;
      b.lands += "mana" in v ? v.mana : v.land ? 1 : 0;
    }
  }
  for (const id of g.turnOrder) {
    const p = g.players[id]!;
    let { board } = boards[id]!;
    const { lands, power } = boards[id]!;
    const mana = w.land * Math.min(lands, w.landsFull) + w.extraLand * Math.max(0, lands - w.landsFull);
    const hand = w.card * p.zones.hand.length;
    // Commandant disponible dans la zone de commandement (taxe déduite).
    const home = p.zones.command.filter((cid) => g.cards[cid]?.isCommander).reduce((n, cid) => n + w.commanderHome / (1 + 0.5 * (p.commanderCasts[cid] ?? 0)), 0);
    board += home;
    offense[id] = power;
    partial[id] = { playerId: id, alive: alive.includes(id), effectiveLife: effectiveLife(g, id), board, hand, mana, offense: power };
  }
  for (const id of g.turnOrder) {
    const me = partial[id]!;
    // Menace reçue : chaque adversaire en lice répartit sa force entre ses propres adversaires.
    const foes = alive.filter((o) => o !== id && !sameTeam(g, o, id));
    const incoming = foes.reduce((n, o) => n + offense[o]! / Math.max(1, alive.filter((x) => x !== o && !sameTeam(g, x, o)).length), 0);
    me.board += boards[id]!.engine * future(me.effectiveLife, incoming);
    let value = 0;
    if (me.alive) {
      value += w.lifeLinear * me.effectiveLife + w.life * Math.log1p(me.effectiveLife);
      value += me.board + me.hand + me.mana;
      // Danger : proche de la mort si la force adverse dépasse ses PV utiles.
      value -= w.danger * Math.min(3, incoming / Math.max(1, me.effectiveLife));
      const library = g.players[id]!.zones.library.length;
      if (library < w.deckOutTurns) value -= w.deckOut * (w.deckOutTurns - library);
    }
    result[id] = { ...me, incoming, value };
  }
  return result;
}

function sameTeam(g: GameState, a: PlayerId, b: PlayerId): boolean {
  return g.teams.some((t) => t.includes(a) && t.includes(b));
}

/**
 * La part de victoire de chaque joueur (somme 1 sur les joueurs en lice ; 0 pour un éliminé ; 1 pour un gagnant).
 * Une équipe partage la part de ses membres (Troll à deux têtes, Empereur) : chacun reçoit la part de l'équipe.
 */
export function winShares(g: GameState, w: EvalWeights = DEFAULT_WEIGHTS): Record<PlayerId, number> {
  const outcome = evaluateOutcome(g);
  const shares: Record<PlayerId, number> = {};
  if (outcome.winners) {
    for (const id of g.turnOrder) shares[id] = outcome.winners.includes(id) ? 1 : 0;
    return shares;
  }
  const assessed = assessPlayers(g, w);
  const teams = g.teams.length > 0 ? g.teams : g.turnOrder.map((id) => [id]);
  const teamValue = teams.map((team) => {
    const alive = team.filter((id) => assessed[id]?.alive);
    if (alive.length === 0) return null;
    return alive.reduce((n, id) => n + assessed[id]!.value, 0) / alive.length;
  });
  const max = Math.max(...teamValue.filter((v): v is number => v !== null));
  const exp = teamValue.map((v) => (v === null ? 0 : Math.exp((v - max) / w.temperature)));
  const total = exp.reduce((a, b) => a + b, 0) || 1;
  teams.forEach((team, i) => {
    for (const id of team) shares[id] = assessed[id]?.alive ? exp[i]! / total : 0;
  });
  for (const id of g.turnOrder) shares[id] ??= 0;
  return shares;
}

/** La note de la position pour un joueur : sa part de victoire, entre 0 et 1. */
export function evaluatePosition(g: GameState, playerId: PlayerId, w: EvalWeights = DEFAULT_WEIGHTS): number {
  const part = winShares(endOfTurnView(g), w)[playerId] ?? 0;
  // Final Fortune : la partie sera perdue à la fin du tour supplémentaire ; il ne vaut que s'il gagne d'ici là.
  return g.delayedTriggers?.some((d) => d.extraTurn && d.controllerId === playerId && /\byou lose the game\b/i.test(d.text)) ? part * 0.1 : part;
}

/**
 * La position telle qu'elle sera au nettoyage (514.2) : sans les effets « jusqu'à la fin du tour » (Véhicule piloté ou
 * animé, bonus de force, effets continus de fin de tour) ni les blessures marquées. Ce qui s'est passé pendant le tour
 * (blessures infligées, créatures mortes, cartes piochées) reste ; seul ce qui va disparaître ne compte plus. Sans cela,
 * un Véhicule animé valait une créature même s'il n'attaquait ni ne bloquait, et le bot dépensait 6 à 8 mana pour animer
 * des Véhicules qui restaient au repos, deux fois le même parfois (partie fd23bfc6). Hors combat seulement : pendant
 * un combat, ces effets décident encore des blessures.
 */
export function endOfTurnView(g: GameState): GameState {
  const step = g.turn.step;
  if (step === "beginCombat" || step === "declareAttackers" || step === "declareBlockers" || (step === "combatDamage" && (g.combat?.damagePasses?.length ?? 0) > 0)) return g;
  const temporary = (c: CardInstance) =>
    c.zone === "battlefield" &&
    (c.damage !== undefined || c.ptBoost !== undefined || c.ptSwitches !== undefined || c.crewed !== undefined || c.saddled !== undefined || (!!c.animated && !c.animated.forever && !c.animated.untilTurnOf));
  const eot = g.continuousEffects?.some((e) => e.duration.type === "endOfTurn") ?? false;
  const touched = Object.values(g.cards).filter(temporary);
  if (!eot && touched.length === 0) return g;
  const cards = { ...g.cards };
  for (const c of touched) {
    const copy: CardInstance = { ...c };
    delete copy.damage;
    delete copy.ptBoost;
    delete copy.ptBoostFrom;
    delete copy.ptSwitches;
    delete copy.crewed;
    delete copy.crewedBy;
    delete copy.saddled;
    delete copy.saddledBy;
    if (copy.animated && !copy.animated.forever && !copy.animated.untilTurnOf) delete copy.animated;
    cards[c.instanceId] = copy;
  }
  const effects = g.continuousEffects?.filter((e) => e.duration.type !== "endOfTurn");
  return { ...g, cards, continuousEffects: effects && effects.length > 0 ? effects : undefined };
}
