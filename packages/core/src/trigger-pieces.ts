/**
 * Conditions de déclenchement lues en pièces (première brique de la grammaire du parseur).
 *
 * Une condition « Whenever … , » se lit comme un assemblage :
 *   - un **moment** en fin de phrase : « during your turn », « during an opponent's turn » ;
 *   - un **sujet** : l'objet de l'événement (« another nontoken creature you control »,
 *     « one or more Goblins », « ~ or another Elf »), lu par `parsePermanentFilter`,
 *     la brique commune des effets (types, sous-types, couleurs, « with power 2 or less »,
 *     « with a +1/+1 counter on it », « legendary »…) ;
 *   - un **verbe** : enters, dies / is put into a graveyard from the battlefield, leaves the battlefield,
 *     attacks, blocks, attacks and isn't blocked, becomes tapped, becomes blocked,
 *     becomes the target of a spell or ability, deals combat damage to a player… ;
 *   - un **acteur** pour les verbes de joueur : « you sacrifice another artifact », « you attack with two or more creatures ».
 *
 * La lecture n'est essayée qu'après les motifs existants de `parseTriggerCondition` : elle ne change aucune
 * lecture déjà faite, elle comprend seulement les combinaisons que les motifs ne prévoyaient pas.
 * Le résultat réutilise les variantes existantes de `TriggerCondition` (même `on`), avec le filtre de l'objet
 * dans `filter` : `piecesMatch` vérifie alors l'événement, à la place des précisions propres à chaque variante.
 */
import { parsePermanentFilter } from "./effects-filters.js";
import { matchesPermanent, permanentMatches as factsMatch } from "./effects-match.js";
import type { PermanentFilter } from "./effects-types.js";
import { areTeammates, isActivePlayer } from "./modes.js";
import type { TriggerCondition, TriggerEvent } from "./triggers.js";
import type { CardInstanceId, GameState, PlayerId } from "./types.js";

/** Pièces communes à toutes les conditions (en plus des précisions de chaque variante). */
export interface ConditionPieces {
  /** L'objet de l'événement (le permanent qui arrive, meurt, attaque, inflige les blessures…), vu par le contrôleur de la capacité. */
  filter?: PermanentFilter;
  /** « another … » : l'objet n'est pas la source. */
  another?: boolean;
  /** « ~ or another … » : la source compte aussi. */
  orSelf?: boolean;
  /** Le sujet est la source elle-même (`self` : « ~ attacks and isn't blocked ») ou le permanent auquel elle est attachée (`attached` : « enchanted land becomes tapped »). */
  subject?: "self" | "attached";
  /** Hateful Eidolon : « an enchanted creature dies » : la créature avait au moins une Aura attachée en partant (dernière information connue). */
  enchanted?: boolean;
  /** « during your turn » / « during an opponent's turn » : le tour où l'événement a lieu (vérifié au déclenchement). */
  during?: "you" | "opponent";
}

const NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/** « during your turn » en fin de condition : la condition sans ce moment, et le moment. */
export function splitDuring(text: string): { base: string; during: "you" | "opponent" } | null {
  const m = /^(.+) during (your|an opponent's|each opponent's) turn$/i.exec(text.trim());
  if (!m) return null;
  return { base: m[1]!, during: m[2]!.toLowerCase() === "your" ? "you" : "opponent" };
}

/** Le sujet : « another nontoken creature you control », « one or more Elves », « ~ or another Ally ». */
interface Subject {
  filter: PermanentFilter;
  kind?: "self" | "attached";
  another: boolean;
  orSelf: boolean;
  batched: boolean;
  enchanted?: boolean;
}

function parseSubject(text: string): Subject | null {
  const none = { another: false, orSelf: false, batched: false };
  if (/^~$/.test(text.trim())) return { filter: { types: [], notTypes: [] }, kind: "self", ...none };
  const att = /^(equipped creature|enchanted (creature|permanent|land|artifact|enchantment|planeswalker))$/i.exec(text.trim());
  if (att) return { filter: { types: att[2] && att[2] !== "permanent" ? [att[2].toLowerCase()] : [], notTypes: [] }, kind: "attached", ...none };
  const m = /^(~ or another|another|one or more other|one or more|an?) (.+)$/i.exec(text.trim());
  if (!m) return null;
  // Hateful Eidolon : « an enchanted creature » (un sujet qui porte une Aura : pas l'objet enchanté par la source).
  const ench = /^enchanted (creatures?\b.*)$/i.exec(m[2]!);
  if (ench && /^an?$/i.test(m[1]!)) {
    const inner = parseSubject(`${m[1]} ${ench[1]}`);
    return inner && !inner.enchanted ? { ...inner, enchanted: true } : null;
  }
  const head = m[1]!.toLowerCase();
  const rest = m[2]!;
  // « creature cards », « spell », « player » : pas des permanents.
  if (/^(players?|opponents?|sources?)\b|\b(cards?|spells?)\b/i.test(rest)) return null;
  const filter = parsePermanentFilter(rest);
  if (!filter) return null;
  return { filter, another: head.includes("another") || head.includes("other"), orSelf: head.startsWith("~"), batched: head.startsWith("one or more") };
}

/** Ces précisions ne se lisent que sur le champ de bataille : refusées pour un objet qui l'a quitté (mourir, quitter). */
function needsBattlefield(f: PermanentFilter, lastKnownCounters = false): boolean {
  return !!(f.withKeyword || f.withoutKeyword || f.withAnyKeyword || f.withAllKeywords || f.modified || f.state || (!lastKnownCounters && (f.counters || f.withoutCounter)) || f.chosenType || f.lesserPowerThanSource || f.defendingPlayer || f.maxTotalPT !== undefined);
}

const PLAYER = /^(a player|an opponent|one of your opponents|you)$/i;
function playerWhose(text: string): "any" | "opponent" | "you" {
  const t = text.toLowerCase();
  return t === "a player" ? "any" : t === "you" ? "you" : "opponent";
}

/** Lit une condition en pièces ; `null` si une pièce n'est pas connue. */
export function parseConditionPieces(text: string): TriggerCondition | null {
  const t = text.trim();
  let m: RegExpExecArray | null;
  // Acteur joueur : « you sacrifice another permanent », « an opponent sacrifices a creature ».
  if ((m = /^(you|a player|an opponent) sacrifices? (.+)$/i.exec(t))) {
    const s = parseSubject(m[2]!);
    if (!s || s.batched || needsBattlefield(s.filter)) return null;
    return { on: "sacrificed", whose: playerWhose(m[1]!) === "you" ? "you" : playerWhose(m[1]!), nontoken: !!s.filter.nontoken, filter: s.filter, ...(s.another ? { another: true } : {}) };
  }
  // « you attack with two or more creatures », « you attack with one or more Elves ».
  if ((m = /^you attack with (one|two|three|four|five) or more (.+)$/i.exec(t))) {
    const f = parsePermanentFilter(m[2]!);
    if (!f) return null;
    return { on: "attack", whose: "you", min: NUMBER[m[1]!.toLowerCase()]!, filter: f };
  }
  // Sujet × verbe.
  if ((m = /^(.+?) (enters?(?: the battlefield)?|dies?|(?:is|are) put into (?:a|your|an opponent's) graveyard from the battlefield|leaves? the battlefield|attacks?|blocks?|attacks? or blocks?|attacks? (?:an opponent|a player)|attacks? (?:a player )?and (?:isn't|aren't) blocked|becomes? tapped|becomes? blocked|becomes? the target of a spell or ability(?: an opponent controls| you control(?: for the first time each turn)?)?|becomes? the target of a spell(?: an opponent controls| you control)?|deals? combat damage to (?:a player|an opponent|one of your opponents|you))$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    if (!s) return null;
    const verb = m[2]!.toLowerCase();
    const plural = s.batched;
    // Accord du verbe : « one or more creatures … attack », « a creature … attacks ».
    if (plural !== /^(enter|die|are|leave|attack|block|become|deal)\b/.test(verb)) return null;
    // L'Aura n'est connue qu'en mourant (l'événement la porte) : refusée pour les autres verbes.
    if (s.enchanted && !/^die/.test(verb)) return null;
    const common = { filter: s.filter, ...(s.enchanted ? { enchanted: true } : {}), ...(s.kind ? { subject: s.kind } : {}), ...(s.another ? { another: true } : {}), ...(s.orSelf ? { orSelf: true } : {}) };
    if (/^enter/.test(verb)) return { on: "enters", self: false, another: s.another, creature: false, whose: "any", ...(plural ? { batched: true } : {}), ...common };
    const gone = /^(die|is put|are put)/.test(verb);
    if (gone || /^leave/.test(verb)) {
      // Les marqueurs se lisent dans la dernière information connue (l'événement les porte).
      if (needsBattlefield(s.filter, true)) return null;
      // « your graveyard » : seulement vos cartes ; « an opponent's » : celles d'un adversaire (le propriétaire).
      if (/your graveyard/.test(verb) || /an opponent's graveyard/.test(verb)) {
        if (s.filter.owner || s.filter.controller) return null;
        common.filter = { ...s.filter, ...(/your/.test(verb) ? { owner: "you" as const } : {}) };
        if (/an opponent's/.test(verb)) common.filter = { ...s.filter, owner: "notYou" as const };
      }
      if (gone) return { on: "dies", self: s.orSelf, others: true, whose: "any", ...(plural ? { batched: true } : {}), ...common };
      return { on: "leaves", ...(plural ? { batched: true } : {}), ...common };
    }
    if (plural && /^attack$/.test(verb)) return { on: "attack", whose: "any", ...common };
    if (plural && /^deal/.test(verb)) {
      const to = /to (.+)$/.exec(verb)![1]!;
      return { on: "combatDamage", self: false, creature: "any", player: playerWhose(to), batched: true, ...common };
    }
    if (plural) return null;
    if (/^attacks? and/.test(verb)) return { on: "unblocked", whose: "any", ...common };
    if (/^attacks? a player and/.test(verb)) return { on: "unblocked", whose: "any", playerOnly: true, ...common };
    if (/^attacks? (?:an opponent|a player)$/.test(verb)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, playerOnly: true, ...common };
    if (/^attack|^block/.test(verb)) return { on: "combat", attacks: verb.includes("attack"), blocks: verb.includes("block"), anyCreature: true, ...common };
    if (/tapped$/.test(verb)) return { on: "tapped", whose: "any", types: [], ...common };
    if (/blocked$/.test(verb)) return { on: "becomesBlocked", ...common };
    if (/target/.test(verb)) return { on: "targeted", by: / an opponent controls$/.test(verb) ? "opponent" : / you control(?: for the first time each turn)?$/.test(verb) ? "you" : "any", ...(/target of a spell(?! or)/.test(verb) ? { spellOnly: true } : {}), ...(/for the first time each turn$/.test(verb) ? { first: true } : {}), ...common };
    const to = /to (.+)$/.exec(verb)![1]!;
    if (!PLAYER.test(to)) return null;
    return { on: "combatDamage", self: false, creature: "any", player: playerWhose(to), ...common };
  }
  return null;
}

/** Les faits connus d'un objet qui a quitté le champ de bataille (dernière information connue, 603.10a). */
export function lastKnownMatches(
  g: GameState,
  info: { cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number; isToken?: boolean; stats?: { power: number; toughness: number }; counters?: Record<string, number> },
  filter: PermanentFilter,
  controllerId: PlayerId,
): boolean {
  const data = g.cardData[info.dataId];
  const face = data?.faces?.[info.faceIndex];
  const card = g.cards[info.cardId];
  // 603.10a : tel qu'il était en quittant le champ de bataille (types et couleurs changés par un effet compris), sinon la carte imprimée.
  const connu = card?.lastKnown && (card.moves ?? 0) === card.lastKnown.moves + 1 ? card.lastKnown : undefined;
  return factsMatch(
    {
      typeLine: connu?.typeLine ?? face?.typeLine ?? data?.typeLine ?? "",
      controllerId: info.controllerId,
      ownerId: card?.ownerId,
      tapped: false,
      attacking: false,
      blocking: false,
      colors: connu?.colors ?? data?.colors,
      manaValue: data?.manaValue,
      isToken: info.isToken ?? card?.isToken,
      counters: info.counters ?? {},
      ...(info.stats ?? {}),
    },
    filter,
    controllerId,
  );
}

function onBattlefield(g: GameState, cardId: CardInstanceId, filter: PermanentFilter, controllerId: PlayerId): boolean {
  const card = g.cards[cardId];
  return !!card && matchesPermanent(g, card, filter, controllerId);
}

function whoseOk(g: GameState, w: "you" | "opponent" | "any", controllerId: PlayerId, playerId: PlayerId): boolean {
  if (w === "any") return true;
  if (w === "you") return playerId === controllerId;
  return playerId !== controllerId && !areTeammates(g, playerId, controllerId);
}

/** Le moment : « during your turn », « during an opponent's turn ». */
export function duringHolds(g: GameState, during: "you" | "opponent", controllerId: PlayerId): boolean {
  const active = g.turnOrder.find((id) => isActivePlayer(g, id));
  if (!active) return false;
  return during === "you" ? active === controllerId : whoseOk(g, "opponent", controllerId, active);
}

/**
 * L'événement déclenche-t-il une condition lue en pièces (avec `filter`) ? Le sujet est vérifié sur l'objet de l'événement :
 * sur le champ de bataille s'il y est, sinon d'après sa dernière information connue.
 */
export function piecesMatch(g: GameState, c: TriggerCondition, event: TriggerEvent, source: { instanceId: CardInstanceId; controllerId: PlayerId }): boolean {
  const f = c.filter!;
  const me = source.controllerId;
  const subjectOk = (cardId: CardInstanceId): boolean => {
    if (c.subject === "self") return cardId === source.instanceId;
    if (c.subject === "attached") return !!cardId && g.cards[source.instanceId]?.attachedTo === cardId;
    if (cardId === source.instanceId) return !!c.orSelf || !c.another;
    return true;
  };
  switch (c.on) {
    case "enters":
      return event.type === "enters" && subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    case "dies": {
      // Mourir (700.4) : aller du champ de bataille au cimetière, pour tout permanent ; le moteur émet « dies » pour les créatures
      // et « leaves » (vers le cimetière) pour les autres.
      // Le permanent enchanté ou équipé : l'attache est rompue quand il part, « leaves » garde les Auras qu'il portait.
      if (c.subject === "attached") return event.type === "leaves" && event.to === "graveyard" && !!event.auras?.some((a) => a.cardId === source.instanceId) && lastKnownMatches(g, event, f, me);
      if (event.type === "dies") return subjectOk(event.cardId) && (!c.enchanted || !!event.auraControllers?.length) && lastKnownMatches(g, event, f, me);
      if (c.enchanted) return false;
      if (event.type === "leaves" && event.to === "graveyard" && !event.creature) return subjectOk(event.cardId) && lastKnownMatches(g, event, f, me);
      return false;
    }
    case "leaves":
      if (c.subject === "attached") return event.type === "leaves" && !!event.auras?.some((a) => a.cardId === source.instanceId) && lastKnownMatches(g, event, f, me);
      return event.type === "leaves" && subjectOk(event.cardId) && lastKnownMatches(g, { ...event, ...(event.stats ? { stats: event.stats } : {}) }, f, me);
    case "combat":
      if (event.type !== "attacks" && event.type !== "blocks") return false;
      if (!(event.type === "attacks" ? c.attacks : c.blocks)) return false;
      // MacCready, Lamplight Mayor : « a creature with power 4 or greater attacks you » : le joueur attaqué est le contrôleur de la source.
      if (c.defender === "you" && (event.type !== "attacks" || g.combat?.attackers[event.cardId] !== me)) return false;
      if (c.playerOnly && g.combat?.attackTargets?.[event.cardId]) return false;
      return subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    case "unblocked":
      return event.type === "unblocked" && event.cardIds.some((id) => subjectOk(id) && onBattlefield(g, id, f, me) && !(c.playerOnly && g.combat?.attackTargets?.[id]));
    case "tapped":
      return event.type === "tapped" && subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    case "becomesBlocked":
      return event.type === "blocked" && subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    case "targeted": {
      if (event.type !== "targeted") return false;
      // Unsettled Mariner : « you or a permanent you control ».
      if (event.targetPlayerId) return !!c.orYou && event.targetPlayerId === me && whoseOk(g, c.by ?? "any", me, event.playerId) && !(c.spellOnly && g.cards[event.spellId]?.ability);
      if (!subjectOk(event.cardId) || !onBattlefield(g, event.cardId, f, me)) return false;
      if (c.spellOnly && g.cards[event.spellId]?.ability) return false;
      if (c.first && event.nth !== 1) return false;
      return whoseOk(g, c.by ?? "any", me, event.playerId);
    }
    case "combatDamage": {
      if (event.type !== "combatDamage") return false;
      if (!subjectOk(event.cardId) || !whoseOk(g, c.player, me, event.playerId)) return false;
      const dealer = g.cards[event.cardId];
      if (dealer?.zone === "battlefield") return matchesPermanent(g, dealer, f, me);
      return !needsBattlefield(f) && !!dealer && lastKnownMatches(g, { cardId: dealer.instanceId, controllerId: event.controllerId, dataId: dealer.cardId, faceIndex: dealer.faceIndex }, f, me);
    }
    case "sacrificed":
      if (event.type !== "sacrificed" || !whoseOk(g, c.whose, me, event.controllerId) || !subjectOk(event.cardId)) return false;
      return lastKnownMatches(g, event, f, me);
    case "attack": {
      if (event.type !== "attackDeclared" || !whoseOk(g, c.whose, me, event.playerId)) return false;
      const ids = Object.keys(event.attackers).filter((id) => subjectOk(id) && onBattlefield(g, id, f, me));
      return ids.length >= (c.min ?? 1);
    }
    default:
      return false;
  }
}
