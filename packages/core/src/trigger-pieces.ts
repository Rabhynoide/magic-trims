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
import type { CardInstanceId, GameState, PlayerId, Zone } from "./types.js";
import { cardTypeLine, hasCreatureType, typeLineHasCreatureType } from "./statics.js";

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
  /** Species Specialist : « a creature of the chosen type dies » (type choisi par la source). */
  typeChoisi?: boolean;
  /** Curse of Clinging Webs : « a nontoken creature enchanted player controls dies » ; Curse of Vengeance : « enchanted player casts a spell » (le joueur ensorcelé par la source). */
  joueurEnchante?: boolean;
  /** Sewer Nemesis : « the chosen player casts … » : le joueur choisi par la source en arrivant. */
  joueurChoisi?: boolean;
  /** Decorated Champion : « another Warrior your team controls enters » : vous ou un coéquipier. */
  equipe?: boolean;
  /** Aerial Extortionist : « another player casts a spell » : le joueur de l'événement n'est pas le contrôleur de la source. */
  autreJoueur?: boolean;
  /** Scythe of the Wretched : « a creature dealt damage by equipped creature this turn dies ». */
  blesseePar?: "self" | "attached";
  /** One with the Kami : « enchanted creature or another modified creature » : pas la créature à laquelle la source est attachée. */
  saufAttachee?: true;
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
  /** Précisions que le filtre ne sait pas dire (type choisi, joueur ensorcelé, équipe, blessée par la source). */
  plus?: Pick<ConditionPieces, "typeChoisi" | "joueurEnchante" | "equipe" | "blesseePar">;
}

const PRECISIONS_SUJET: [RegExp, string, NonNullable<Subject["plus"]>][] = [
  [/ of the chosen type(?= |$)/i, "", { typeChoisi: true }],
  [/ enchanted (?:player|opponent) controls(?= |$)/i, "", { joueurEnchante: true }],
  [/ your team controls(?= |$)/i, "", { equipe: true }],
  [/ dealt damage by ~ this turn$/i, "", { blesseePar: "self" }],
  [/ dealt damage by (?:equipped|enchanted) creature this turn$/i, "", { blesseePar: "attached" }],
];

export function parseSubject(text: string): Subject | null {
  for (const [re, par, plus] of PRECISIONS_SUJET) {
    if (!re.test(text)) continue;
    const inner = parseSubject(text.replace(re, par));
    return inner && !inner.kind ? { ...inner, plus: { ...inner.plus, ...plus } } : null;
  }
  // Last Laugh, Yomiji : « a permanent other than ~ » = « another permanent ».
  const autre = /^an? (.+?) other than ~$/i.exec(text.trim());
  if (autre) return parseSubject(`another ${autre[1]!}`);
  return parseSubjectBase(text);
}

function parseSubjectBase(text: string): Subject | null {
  const none = { another: false, orSelf: false, batched: false };
  if (/^~$/.test(text.trim())) return { filter: { types: [], notTypes: [] }, kind: "self", ...none };
  const att = /^(equipped creature|enchanted (creature|permanent|land|artifact|enchantment|planeswalker))$/i.exec(text.trim());
  if (att) return { filter: { types: att[2] && att[2] !== "permanent" ? [att[2].toLowerCase()] : [], notTypes: [] }, kind: "attached", ...none };
  // L'emblème de l'Anneau (701.54c) : « your Ring-bearer ».
  if (/^your ring-bearer$/i.test(text.trim())) return { filter: { types: [], notTypes: [], controller: "you", ringBearer: true }, ...none };
  // Calix : « ~ or an enchanted creature you control » : la source compte même sans Aura.
  const soiOuEnchantee = /^~ or (an enchanted creature you control)$/i.exec(text.trim());
  if (soiOuEnchantee) {
    const inner = parseSubjectBase(soiOuEnchantee[1]!);
    return inner && { ...inner, orSelf: true };
  }
  const m = /^(~ or another|another|one or more other|one or more|an?) (.+)$/i.exec(text.trim());
  if (!m) return null;
  // Hateful Eidolon : « an enchanted creature » (un sujet qui porte une Aura : pas l'objet enchanté par la source).
  const ench = / or enchantment creature\b/i.test(m[2]!) ? null : /^enchanted (creatures?\b.*)$/i.exec(m[2]!);
  if (ench && /^an?$/i.test(m[1]!)) {
    const inner = parseSubject(`${m[1]} ${ench[1]}`);
    return inner && !inner.enchanted ? { ...inner, enchanted: true } : null;
  }
  const head = m[1]!.toLowerCase();
  const rest = m[2]!;
  // « creature cards », « spell », « player » : pas des permanents.
  if (/^(players?|opponents?|sources?)\b|\b(cards?|spells?)\b/i.test(rest)) return null;
  const filter = parsePermanentFilter(rest) ?? jetonNomme(rest);
  if (!filter) return null;
  return { filter, another: head.includes("another") || head.includes("other"), orSelf: head.startsWith("~"), batched: head.startsWith("one or more") };
}

/** « Blood token », « Clue tokens you control » : un jeton désigné par son sous-type d'artefact. */
export function jetonNomme(text: string): PermanentFilter | null {
  const m = /^(Treasure|Food|Clue|Blood|Gold|Map|Powerstone|Junk|Incubator|Lander|Mutagen|Shard) tokens?( you control)?$/.exec(text.trim());
  return m ? { types: [], notTypes: [], subtype: m[1]!, token: true, ...(m[2] ? { controller: "you" as const } : {}) } : null;
}

/** Ces précisions ne se lisent que sur le champ de bataille : refusées pour un objet qui l'a quitté (mourir, quitter). */
/** `parti` : l'événement porte en plus ce que l'objet était en partant (marqueurs, mots-clés, modifiée, et pour une mort attaquante ou bloqueuse). */
export function needsBattlefield(f: PermanentFilter, lastKnownCounters = false, mort = false): boolean {
  if (f.anyOf?.some((x) => needsBattlefield(x, lastKnownCounters, mort))) return true;
  if (f.damagedThisTurn || f.ringBearer || f.status || (!mort && (f.equipped !== undefined || f.enchanted !== undefined)) || f.enteredThisTurn || f.renommee || f.retourneeCeTour || f.equipementLegendaire || f.blesseAuCombat || f.attackedThisTurn || f.quietThisTurn || f.attackingYou || f.named || f.faceDown !== undefined || f.rapportForce === "plusQueBase" || f.basePower !== undefined) return true;
  return !!((!lastKnownCounters && (f.withKeyword || f.withoutKeyword || f.withoutAnyKeyword || f.withAnyKeyword || f.withAllKeywords || f.modified)) || (f.state && !(mort && (f.state === "attacking" || f.state === "blocking"))) || (!lastKnownCounters && (f.counters || f.withoutCounter)) || f.chosenType || f.lesserPowerThanSource || f.defendingPlayer || f.maxTotalPT !== undefined);
}

const PLAYER = /^(a player|an opponent|one of your opponents|you)$/i;
function playerWhose(text: string): "any" | "opponent" | "you" {
  const t = text.toLowerCase();
  return t === "a player" ? "any" : t === "you" ? "you" : "opponent";
}

const commun = (s: Subject) => ({ ...s.plus, filter: s.filter, ...(s.kind ? { subject: s.kind } : {}), ...(s.another ? { another: true } : {}), ...(s.orSelf ? { orSelf: true } : {}) });

/** Verbes d'un sujet qui demandent une précision de plus que « attacks », « dies »… */
function verbeEtendu(t: string): TriggerCondition | null {
  let m: RegExpExecArray | null;
  // Akki Ronin : « a Samurai or Warrior you control attacks alone » (506.5).
  if ((m = /^(.+?) attacks alone$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    return s && !s.batched && !s.enchanted ? { on: "combat", attacks: true, blocks: false, anyCreature: true, alone: true, ...commun(s) } : null;
  }
  // Soulblade Corrupter : « attacks one of your opponents » (un joueur) ; Gahiji : « … or a planeswalker an opponent controls » ; Curse of Predation : « attacks enchanted player » ; « attacks a battle ».
  if ((m = /^(.+?) attacks (one of your opponents|one of your opponents or a planeswalker (?:an opponent controls|they control)|enchanted player|a battle)$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    if (!s || s.batched) return null;
    if (s.enchanted) s.filter = { ...s.filter, enchanted: true };
    const qui = m[2]!.toLowerCase();
    return { on: "combat", attacks: true, blocks: false, anyCreature: true, attaque: qui === "a battle" ? "bataille" : qui.startsWith("enchanted") ? "enchante" : qui.includes("planeswalker") ? "adversaireOuPlaneswalker" : "adversaire", ...commun(s) };
  }
  // Dour Port-Mage : « leave the battlefield without dying » (vers toute autre zone que le cimetière, 700.4) ; Soulherder : « is exiled from the battlefield » ;
  // Warped Devotion, Stormfront Riders : « is returned to a player's hand » (la main de son propriétaire, 400.3).
  if ((m = /^(.+?) (leaves? the battlefield without dying|(?:is|are) exiled from the battlefield|(?:is|are) returned to (?:your|a player's|(?:its|their) owners?'s?) hands?(?: from the battlefield)?)$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    if (!s || s.enchanted || s.kind || needsBattlefield(s.filter, true)) return null;
    if (s.batched === /^(?:leaves|is)\b/i.test(m[2]!)) return null;
    const verbe = m[2]!.toLowerCase();
    const to: Zone[] = verbe.includes("dying") ? ["exile", "hand", "library", "command"] : verbe.includes("exiled") ? ["exile"] : ["hand"];
    const c = commun(s);
    if (/ your hand/.test(verbe)) c.filter = { ...c.filter, owner: "you" };
    return { on: "leaves", to, ...(s.batched ? { batched: true } : {}), ...c };
  }
  // Sumala Sentry : « a face-down permanent you control is turned face up » ; Aven Farseer ; Fatal Mutation : « enchanted creature is turned face up ».
  if ((m = /^(.+?) is turned face up$/i.exec(t))) {
    const s = parseSubject(m[1]!.replace(/^(an? )face-down /i, "$1"));
    return s && !s.batched && !s.enchanted ? { on: "turnedFaceUp", whose: "any", ...commun(s) } : null;
  }
  // Wake Thrasher, Mesmeric Orb : « a permanent (you control) becomes untapped ».
  if ((m = /^(.+?) becomes untapped$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    return s && !s.batched && !s.enchanted ? { on: "untapped", ...commun(s) } : null;
  }
  // Deeproot Pilgrimage : « one or more nontoken Merfolk you control become tapped » (une fois pour tout ce qui est engagé ensemble, 603.2c).
  if ((m = /^(one or more .+?) become tapped$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    return s ? { on: "tapped", whose: "any", types: [], batched: true, ...commun(s) } : null;
  }
  // Valeron Wardens, Essence Symbiote, Cult of the Waxing Moon.
  if ((m = /^(.+?) (becomes renowned|mutates|transforms(?: into an? (.+))?)$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    if (!s || s.batched || s.enchanted) return null;
    if (/^becomes/i.test(m[2]!)) return { on: "renowned", ...commun(s) };
    if (/^mutates/i.test(m[2]!)) return { on: "mutated", ...commun(s) };
    const vers = m[3] ? parsePermanentFilter(m[3]) : undefined;
    if (vers === null || (vers && s.filter.controller === undefined)) return null;
    // « transforms into a non-Human creature » : ce qu'il est après s'être transformé.
    return { on: "transformed", ...commun(s), ...(vers ? { filter: { ...vers, ...(s.filter.controller ? { controller: s.filter.controller } : {}) } } : {}) };
  }
  // Wild Defiance : « a creature you control becomes the target of an instant or sorcery spell » ; Fugitive Druid : « … of an Aura spell ».
  if ((m = /^(.+?) becomes the target of an? ([A-Z][a-z]+|instant or sorcery|instant|sorcery) spell$/.exec(t))) {
    const s = parseSubject(m[1]!);
    return s && !s.batched && !s.enchanted ? { on: "targeted", by: "any", spellOnly: true, sortDe: m[2]!.split(" or "), ...commun(s) } : null;
  }
  // Angelic Cub : « ~ becomes the target of a spell or ability for the first time each turn » (de n'importe quel joueur).
  if ((m = /^(.+?) becomes the target of a spell or ability for the first time each turn$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    return s && !s.batched && !s.enchanted ? { on: "targeted", by: "any", premiereDuTour: true, ...commun(s) } : null;
  }
  // Death Pits of Rath, Termination Facilitator : « a creature is dealt damage ».
  if ((m = /^(an? .+?) is dealt damage$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    return s && !s.plus && !s.another && !s.kind && !s.enchanted ? { on: "damaged", permanent: s.filter } : null;
  }
  return null;
}

/** Les précisions du sujet que le filtre ne dit pas. `objet` : qui contrôle l'objet, et ses types s'il n'est plus sur le champ de bataille. */
export function precisionsTiennent(g: GameState, c: ConditionPieces, objet: { cardId: CardInstanceId; controllerId: PlayerId; damagedBy?: CardInstanceId[] }, source: { instanceId: CardInstanceId; controllerId: PlayerId }): boolean {
  if (c.equipe && objet.controllerId !== source.controllerId && !areTeammates(g, objet.controllerId, source.controllerId)) return false;
  if (c.joueurEnchante && (g.cards[source.instanceId]?.attachedPlayer === undefined || g.cards[source.instanceId]!.attachedPlayer !== objet.controllerId)) return false;
  if (c.blesseePar) {
    const qui = c.blesseePar === "self" ? source.instanceId : g.cards[source.instanceId]?.attachedTo;
    if (!qui || !objet.damagedBy?.includes(qui)) return false;
  }
  if (c.typeChoisi) {
    const type = g.cards[source.instanceId]?.chosenType;
    const card = g.cards[objet.cardId];
    if (!type || !card) return false;
    if (card.zone === "battlefield") return new RegExp(`\\b${type}\\b`).test(cardTypeLine(g, card)) || (/\bCreature\b/.test(cardTypeLine(g, card)) && hasCreatureType(g, card, type));
    const data = g.cardData[card.cardId];
    return typeLineHasCreatureType(card.lastKnown?.typeLine ?? data?.typeLine ?? "", data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "", type);
  }
  return true;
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
  // « you attack a player with one or more creatures with power 4 or greater » (une fois par joueur attaqué, 508.3e).
  if ((m = /^you attack a player with one or more (.+)$/i.exec(t))) {
    const f = parsePermanentFilter(m[1]!);
    return f ? { on: "attackPlayer", whose: "you", attackersWith: f } : null;
  }
  if ((m = /^(one|two|three) or more (.+?) you control attack (?:a player|an opponent)$/i.exec(t))) {
    const f = parsePermanentFilter(`${m[2]!} you control`);
    const min = NUMBER[m[1]!.toLowerCase()]!;
    return f ? { on: "attackPlayer", whose: "you", attackersWith: f, ...(min > 1 ? { min } : {}) } : null;
  }
  // Sujet × verbes propres aux événements suivants (`verbeEtendu`).
  const etendu = verbeEtendu(t);
  if (etendu) return etendu;
  // Sujet × verbe.
  if ((m = /^(.+?) (enters?(?: the battlefield)?|dies?|(?:is|are) put into (?:a|your|an opponent's) graveyard from the battlefield|leaves? the battlefield|attacks?|blocks?|attacks? or blocks?|attacks? (?:an opponent|a player)|attacks? (?:a player )?and (?:isn't|aren't) blocked|becomes? tapped|becomes? blocked|becomes? the target of a spell or ability(?: an opponent controls| you control(?: for the first time each turn)?)?|becomes? the target of a spell(?: an opponent controls| you control)?|deals? combat damage to (?:a player|an opponent|one of your opponents|you))$/i.exec(t))) {
    const s = parseSubject(m[1]!);
    if (!s) return null;
    const verb = m[2]!.toLowerCase();
    const plural = s.batched;
    // Accord du verbe : « one or more creatures … attack », « a creature … attacks ».
    if (plural !== /^(enter|die|are|leave|attack|block|become|deal)\b/.test(verb)) return null;
    // En mourant, l'Aura est portée par l'événement ; tant que la créature est au combat, elle se lit sur le champ de bataille (Ellivere, Calix).
    const surPlace = s.enchanted && /^(?:attack|block|deal|become)/.test(verb);
    if (s.enchanted && !surPlace && !/^die/.test(verb)) return null;
    const common = { ...s.plus, filter: surPlace ? { ...s.filter, enchanted: true } : s.filter, ...(s.enchanted && !surPlace ? { enchanted: true } : {}), ...(s.kind ? { subject: s.kind } : {}), ...(s.another ? { another: true } : {}), ...(s.orSelf ? { orSelf: true } : {}) };
    if (/^enter/.test(verb)) return { on: "enters", self: false, another: s.another, creature: false, whose: "any", ...(plural ? { batched: true } : {}), ...common };
    const gone = /^(die|is put|are put)/.test(verb);
    if (gone || /^leave/.test(verb)) {
      // Les marqueurs se lisent dans la dernière information connue (l'événement les porte).
      if (needsBattlefield(s.filter, true, gone)) return null;
      // « your graveyard » : seulement vos cartes ; « an opponent's » : celles d'un adversaire (le propriétaire).
      if (/your graveyard/.test(verb) || /an opponent's graveyard/.test(verb)) {
        // Mazzy : « an Aura you control is put into your graveyard » : à toi, et sous ton contrôle.
        if (s.filter.owner || (s.filter.controller && !(s.filter.controller === "you" && /your graveyard/.test(verb)))) return null;
        common.filter = { ...s.filter, ...(/your/.test(verb) ? { owner: "you" as const } : {}) };
        if (/an opponent's/.test(verb)) common.filter = { ...s.filter, owner: "opponent" as const };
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
  info: { cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number; isToken?: boolean; stats?: { power: number; toughness: number }; counters?: Record<string, number>; keywords?: string[]; modified?: boolean; attacking?: boolean; blocking?: boolean; attachedIds?: CardInstanceId[]; auraControllers?: PlayerId[] },
  filter: PermanentFilter,
  controllerId: PlayerId,
): boolean {
  const data = g.cardData[info.dataId];
  const face = data?.faces?.[info.faceIndex];
  const card = g.cards[info.cardId];
  // 603.10a : tel qu'il était en quittant le champ de bataille (types et couleurs changés par un effet compris), sinon la carte imprimée.
  const connu = card?.lastKnown && (card.moves ?? 0) === card.lastKnown.moves + 1 ? card.lastKnown : undefined;
  if (filter.anyOf) {
    const { anyOf, types: _t, ...reste } = filter;
    return anyOf.some((f) => lastKnownMatches(g, info, { ...reste, ...f, ...((f.controller ?? reste.controller) ? { controller: f.controller ?? reste.controller } : {}) }, controllerId));
  }
  const mots = info.keywords ?? [];
  if (filter.withKeyword && !mots.includes(filter.withKeyword)) return false;
  if (filter.withoutKeyword && mots.includes(filter.withoutKeyword)) return false;
  if (filter.withoutAnyKeyword?.some((k) => mots.includes(k))) return false;
  if (filter.withAnyKeyword && !filter.withAnyKeyword.some((k) => mots.includes(k))) return false;
  if (filter.withAllKeywords && !filter.withAllKeywords.every((k) => mots.includes(k))) return false;
  if (filter.modified && !info.modified) return false;
  // Stone Haven Outfitter : « an equipped creature you control dies » : ce qui lui était attaché en mourant.
  if (filter.enchanted !== undefined && (info.auraControllers ?? []).length > 0 !== filter.enchanted) return false;
  if (filter.equipped !== undefined && (info.attachedIds ?? []).some((id) => /\bEquipment\b/.test(g.cards[id] ? cardTypeLine(g, g.cards[id]!) : "")) !== filter.equipped) return false;
  if (filter.commander !== undefined && !!card?.isCommander !== filter.commander) return false;
  return factsMatch(
    {
      typeLine: connu?.typeLine ?? face?.typeLine ?? data?.typeLine ?? "",
      controllerId: info.controllerId,
      controllerAlly: areTeammates(g, info.controllerId, controllerId),
      ownerId: card?.ownerId,
      ownerAlly: !!card && areTeammates(g, card.ownerId, controllerId),
      tapped: false,
      attacking: !!info.attacking,
      blocking: !!info.blocking,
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
  // Le contrôleur de l'objet : celui de l'événement (603.10a), sinon le contrôleur actuel.
  const subjectOk = (cardId: CardInstanceId): boolean => {
    if (!precisionsTiennent(g, c, { cardId, controllerId: "controllerId" in event ? event.controllerId : (g.cards[cardId]?.controllerId ?? ""), ...(event.type === "dies" && event.damagedBy ? { damagedBy: event.damagedBy } : {}) }, source)) return false;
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
      if (event.type === "dies" && c.saufAttachee && event.attachedIds?.includes(source.instanceId)) return false;
      if (event.type === "dies") return subjectOk(event.cardId) && (!c.enchanted || !!event.auraControllers?.length) && lastKnownMatches(g, event, f, me);
      if (c.enchanted) return false;
      if (event.type === "leaves" && event.to === "graveyard" && !event.creature) return subjectOk(event.cardId) && lastKnownMatches(g, event, f, me);
      return false;
    }
    case "leaves":
      if (c.subject === "attached") return event.type === "leaves" && (!c.to || c.to.includes(event.to)) && !!event.auras?.some((a) => a.cardId === source.instanceId) && lastKnownMatches(g, event, f, me);
      return event.type === "leaves" && (!c.to || c.to.includes(event.to)) && subjectOk(event.cardId) && lastKnownMatches(g, { ...event, ...(event.stats ? { stats: event.stats } : {}) }, f, me);
    case "combat":
      if (event.type !== "attacks" && event.type !== "blocks") return false;
      if (!(event.type === "attacks" ? c.attacks : c.blocks)) return false;
      // 509.3a : une seule fois par créature, même si elle bloque plusieurs attaquants.
      if (event.type === "blocks" && event.suite) return false;
      // MacCready, Lamplight Mayor : « a creature with power 4 or greater attacks you » : le joueur attaqué est le contrôleur de la source.
      if (c.defender === "you" && (event.type !== "attacks" || g.combat?.attackers[event.cardId] !== me)) return false;
      if (c.playerOnly && g.combat?.attackTargets?.[event.cardId]) return false;
      if (c.alone && Object.keys(g.combat?.attackers ?? {}).length !== 1) return false;
      if (c.attaque && (event.type !== "attacks" || !attaqueOk(g, c.attaque, event.cardId, source))) return false;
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
      if (c.capaciteSeule) {
        const cap = g.cards[event.spellId];
        if (!cap?.ability || !cap.targets?.length || !cap.targets.every((x) => x.kind === "card" && x.id === event.cardId)) return false;
      }
      if (c.first && event.nth !== 1) return false;
      if (c.premiereDuTour && event.nthAll !== 1) return false;
      if (c.sortDe) {
        const sort = g.cards[event.spellId];
        const data = sort && g.cardData[sort.cardId];
        const type = data?.faces?.[sort!.faceIndex]?.typeLine ?? data?.typeLine ?? "";
        if (!c.sortDe.some((x) => new RegExp(`\\b${x}\\b`, "i").test(type))) return false;
      }
      return whoseOk(g, c.by ?? "any", me, event.playerId);
    }
    case "combatDamage": {
      if (event.type !== "combatDamage") return false;
      if (!subjectOk(event.cardId) || !whoseOk(g, c.player, me, event.playerId)) return false;
      const dealer = g.cards[event.cardId];
      if (c.orSelf && event.cardId === source.instanceId) return true;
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
    case "turnedFaceUp":
      return event.type === "turnedFaceUp" && subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    case "untapped":
      return event.type === "untapped" && subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    case "renowned":
      return event.type === "renowned" && subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    case "mutated":
      return event.type === "mutated" && subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    case "transformed":
      return event.type === "transformed" && subjectOk(event.cardId) && onBattlefield(g, event.cardId, f, me);
    default:
      return false;
  }
}

function attaqueOk(g: GameState, quoi: "adversaire" | "adversaireOuPlaneswalker" | "enchante" | "bataille", id: CardInstanceId, source: { instanceId: CardInstanceId; controllerId: PlayerId }): boolean {
  const defenseur = g.combat?.attackers[id];
  const permanent = g.combat?.attackTargets?.[id];
  const estBataille = !!permanent && !!g.cards[permanent] && /\bBattle\b/.test(cardTypeLine(g, g.cards[permanent]!));
  if (quoi === "bataille") return estBataille;
  if (quoi === "enchante") return !permanent && !!defenseur && g.cards[source.instanceId]?.attachedPlayer === defenseur;
  if (!defenseur || estBataille || (quoi === "adversaire" && permanent)) return false;
  return whoseOk(g, "opponent", source.controllerId, defenseur);
}
