import { doiventBloquer } from "./combat-choisi.js";
import { spellClassMatches } from "./statics-filtres.js";
import { areTeammates, isActivePlayer } from "./modes.js";
import { hasCreatureType, typeLineHasCreatureType } from "./statics-couts.js";
import { characteristicsBeforePT, withReadOnlyLayers } from "./layers.js";
import { MAX_HAND_SIZE } from "./turn.js";
import { COND_EXTRA, BLOCKS_EACH_ATTACKER, ALL_MUST_BLOCK, ATTACKS_A_PLAYER, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, MUST_BE_BLOCKED, MUST_BE_BLOCKED_BY_ONE, mustBeBlockedBySubtype, NUMBER_WORDS, selfToTilde } from "./text.js";
import { isCreature } from "./combat.js";
import { RE_TYPE_PERMANENT } from "./motifs-types.js";
import type { CardData, CardInstance, GameState, PlayerId } from "./types.js";
import type { AdditionalCost } from "./effects-types-sorts.js";
import type { ManaSpentCond } from "./effects-types-condition.js";
import { battlefield, emblems, staticsOf, staticsOfData, staticsOfKind, staticsOfOrEmblem } from "./statics-acces.js";
import { countValue, matchesFilter } from "./statics-comptage.js";
import { parseStaticCondition, staticConditionHolds } from "./statics-conditions.js";
import { type CountSpec, type StaticAbility, type StaticCondition, parsePermanentFilter } from "./statics-types.js";

/** Les mots-clés (minuscules) que les effets (couche 6) donnent à ce permanent : seigneurs, Auras, Équipements, sorts, marqueurs. */
export function grantedTo(g: GameState, card: CardInstance): { keywords: string[] } {
  return { keywords: card.zone === "battlefield" ? characteristicsBeforePT(g, card).keywords : [] };
}


/** Les obligations de blocage (509.1c) qui pèsent sur cette créature : imprimées (statique) ou données (aura, équipement, effet). */
export function combatDuties(g: GameState, card: CardInstance): Set<string> {
  const out = new Set<string>();
  for (const s of staticsOf(g, card)) if (s.kind === "combatDuty") out.add(s.duty);
  // Grand Melee, Angler Turtle : « All creatures attack each combat if able. » : donné par un autre permanent.
  if (card.zone === "battlefield") {
    // The Akroan War : « Until your next turn, creatures your opponents control attack each combat if able » (emblème temporaire).
    for (const p of [...battlefield(g), ...emblems(g)]) {
      for (const s of staticsOfOrEmblem(g, p)) if (s.kind === "groupDuty" && matchesFilter(g, card, s.filter, p)) out.add(s.duty);
    }
  }
  // Khârn : « ~ attacks or blocks each combat if able » : les deux obligations (lues ensemble par parsePermanentAbilities).
  for (const s of staticsOfKind(g, card, "attacksOrBlocks")) {
    if (s.kind !== "attacksOrBlocks") continue;
    out.add(ATTACKS_EACH_COMBAT);
    out.add(BLOCKS_EACH_COMBAT);
  }
  for (const k of grantedTo(g, card).keywords) if (k === ALL_MUST_BLOCK || k === MUST_BE_BLOCKED || k === MUST_BE_BLOCKED_BY_ONE || k === BLOCKS_EACH_COMBAT || k === BLOCKS_EACH_ATTACKER || k === ATTACKS_EACH_COMBAT || k === ATTACKS_A_PLAYER || mustBeBlockedBySubtype(k)) out.add(k);
  // Trench Behemoth : cette phase de combat seulement.
  const pris = card.prochainCombat?.pris;
  if (pris?.turn === g.turn.number && pris.combat === g.turn.combats) out.add(ATTACKS_EACH_COMBAT);
  // Illusionist's Gambit : la phase de combat supplémentaire en cours.
  if (g.turn.attaqueObligee?.ids.includes(card.instanceId)) out.add(ATTACKS_EACH_COMBAT);
  // Rowan Kenrith : « During target player's next turn, each creature that player controls attacks if able ».
  if (card.zone === "battlefield" && g.attaquesDuProchainTour?.some((o) => o.en === g.turn.number && o.playerId === card.controllerId)) out.add(ATTACKS_EACH_COMBAT);
  if (card.zone === "battlefield" && doiventBloquer(g, card.controllerId)) out.add(BLOCKS_EACH_COMBAT);
  if (out.has(ATTACKS_A_PLAYER)) out.add(ATTACKS_EACH_COMBAT);
  return out;
}


/**
 * Le coût d'équipage d'un Véhicule : le plus bas entre son « Crew N » imprimé et ceux que lui donnent
 * les autres permanents (Kotori : « Vehicles you control have crew 2 »).
 */
export function crewCost(g: GameState, card: CardInstance, printed: number): number {
  let best = printed;
  for (const other of battlefield(g)) {
    for (const s of staticsOfKind(g, other, "grantCrew")) {
      if (s.kind === "grantCrew" && matchesFilter(g, card, s.filter, other)) best = Math.min(best, s.crew);
    }
  }
  return best;
}


/** Tezzeret : de combien baisse le mana de la capacité de ce permanent (la première de son type que son contrôleur active ce tour). */
export function abilityCostReduction(g: GameState, playerId: PlayerId, typeLine: string): number {
  const player = g.players[playerId];
  if (!player) return 0;
  const done = player.activatedTypes?.turn === g.turn.number ? player.activatedTypes.types : [];
  let total = 0;
  for (const id of player.zones.battlefield) {
    for (const s of staticsOfKind(g, g.cards[id]!, "abilityCostReduction")) {
      if (s.kind !== "abilityCostReduction" || s.each) continue;
      if (!new RegExp(`\\b${s.type}\\b`, "i").test(typeLine) || done.includes(s.type)) continue;
      total += s.amount;
    }
  }
  return total;
}


/** Forensic Gadgeteer : de combien baisse le mana de chaque capacité activée d'un permanent de ce type (jamais sous un mana, la réduction ne s'applique pas à un coût sans mana). */
export function abilityCostReductionEach(g: GameState, playerId: PlayerId, typeLine: string): number {
  let total = 0;
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOfKind(g, g.cards[id]!, "abilityCostReduction")) {
      if (s.kind === "abilityCostReduction" && s.each && new RegExp(`\\b${s.type}\\b`, "i").test(typeLine)) total += s.amount;
    }
  }
  return total;
}


/** Équipement : réduction de coût (Fighter Class), premier équipement gratuit (Bruenor, Forge Anew) et vitesse d'éphémère (Forge Anew) donnés par les permanents du joueur. */
export function equipCostRules(g: GameState, playerId: PlayerId): { reduce: number; firstFree: boolean; firstFreeYourTurnOnly: boolean; instant: boolean; instantAnyTurn: boolean } {
  const out = { reduce: 0, firstFree: false, firstFreeYourTurnOnly: true, instant: false, instantAnyTurn: false };
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOfKind(g, g.cards[id]!, "equipCost")) {
      if (s.kind !== "equipCost" || (s.when && !staticConditionHolds(g, s.when, g.cards[id]!))) continue;
      out.reduce += s.reduce ?? 0;
      if (s.firstFree) {
        out.firstFree = true;
        if (!s.yourTurnOnly) out.firstFreeYourTurnOnly = false;
      }
      if (s.instant) out.instant = true;
      if (s.instant && s.anyTurn) out.instantAnyTurn = true;
    }
  }
  return out;
}


/** Ce qu'une créature ajoute à sa force quand elle pilote (jeton Pilote : « as though its power were 2 greater »). */
export function crewPower(g: GameState, card: CardInstance, power: number, saddle = false): number {
  const bonus = staticsOf(g, card).reduce((n, s) => (s.kind === "crewBonus" && (!saddle || s.saddle) ? n + s.amount : n), 0);
  return Math.max(0, power) + bonus;
}


/** Mots-clés que les permanents du joueur lui donnent (Shalai : défense talismanique). */
export function playerKeywords(g: GameState, playerId: PlayerId): string[] {
  const out: string[] = [];
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "anthem" && s.player) out.push(...s.player);
  }
  return out;
}


/** Un permanent de ce joueur a-t-il cet effet ? */
export function controls(g: GameState, playerId: PlayerId, kind: StaticAbility["kind"]): boolean {
  return withReadOnlyLayers(g, () => {
    const p = g.players[playerId]!;
    // Un emblème, ou la règle d'un sort pour ce tour (Gilded Light), compte comme un permanent de ce joueur.
    return p.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, kind).length > 0) || (p.zones.command.length > 0 && emblems(g).some((c) => c.controllerId === playerId && staticsOfOrEmblem(g, c).some((s) => s.kind === kind)));
  });
}


/** Un sort sur la pile ne peut pas être contré : son propre texte, un permanent de son contrôleur (Benevolent Geist) ou un effet du tour (Veil of Summer). */
export function cantBeCountered(g: GameState, spell: CardInstance, /** Le sort ou la capacité qui le contrecarre (Autumn's Veil : « by blue or black spells »). */ par?: CardInstance): boolean {
  const data = g.cardData[spell.cardId];
  // Seulement « This spell can't be countered » (Toski, Carnage Tyrant), pas un permanent qui protège d'autres sorts (Rhythm of the Wild).
  const name = data?.faces?.[spell.faceIndex]?.name ?? data?.name ?? "";
  if (/(?:^|\. )(?:this spell|~) can't be countered/im.test(selfToTilde(data?.faces?.[spell.faceIndex]?.oracleText ?? data?.oracleText ?? "", name))) return true;
  // Banefire : « If X is 5 or more, this spell can't be countered … » ; Demonfire : « Hellbent — If you have no cards in hand, … ».
  const si = /^(?:[A-Z]\w+(?: \w+)? — )?if ([^,\n]+), (?:this spell|~) can't be countered\b/im.exec(selfToTilde(data?.faces?.[spell.faceIndex]?.oracleText ?? data?.oracleText ?? "", name));
  if (si) {
    // Dragonlord's Prerogative : coût supplémentaire facultatif payé (`extraPaid`).
    if (spell.extraPaid && new RegExp(`^${COND_EXTRA}$`, "i").test(si[1]!)) return true;
    const x = /^X is (\d+) or more$/i.exec(si[1]!);
    const cond = x ? null : parseStaticCondition(si[1]!);
    if (x ? (spell.xValue ?? 0) >= parseInt(x[1]!, 10) : !!cond && staticConditionHolds(g, cond, spell)) return true;
  }
  if (spell.spellGrants?.includes("Can't be countered")) return true;
  const owner = g.players[spell.controllerId];
  if (owner?.uncounterableTurn === g.turn.number) return true;
  const creature = /\bCreature\b/.test(data?.faces?.[spell.faceIndex]?.typeLine ?? data?.typeLine ?? "");
  const face = data?.faces?.[spell.faceIndex];
  const vu = { typeLine: spell.faceDown ? "Creature" : (face?.typeLine ?? data?.typeLine ?? ""), colors: spell.faceDown ? [] : (data?.colors ?? []), oracleText: spell.faceDown ? "" : (face?.oracleText ?? data?.oracleText ?? "") };
  const parCouleur = (cs: string[] | undefined) => !cs || (!!par && !par.ability && (g.cardData[par.cardId]?.colors ?? []).some((c) => cs.includes(c)));
  if (owner?.sortsIncontrables?.some((x) => x.turn === g.turn.number && !x.prochain && parCouleur(x.par) && (x.classes.length === 0 || x.classes.some((c) => spellClassMatches(c, vu))))) return true;
  const protege = (s: Extract<StaticAbility, { kind: "uncounterable" }>): boolean => {
    if (s.classes && !s.classes.some((c) => spellClassMatches(c, vu))) return false;
    if (s.forceMin !== undefined && (parseInt((spell.faceDown ? "2" : (face?.power ?? data?.power)) ?? "0", 10) || 0) < s.forceMin) return false;
    if (s.mvMin !== undefined && (spell.faceDown ? 0 : (data?.manaValue ?? 0) + (spell.xValue ?? 0) * ((face?.manaCost ?? data?.manaCost ?? "").match(/\{X\}/g)?.length ?? 0)) < s.mvMin) return false;
    return !s.flash || /^Flash\b/m.test(vu.oracleText) || !!spell.spellGrants?.includes("Flash");
  };
  for (const id of owner?.zones.battlefield ?? []) {
    for (const s of staticsOfKind(g, g.cards[id]!, "uncounterable")) {
      if (s.kind !== "uncounterable" || (s.noncreature && creature) || (s.creature && !creature) || !protege(s)) continue;
      if (s.color && !(data?.colors ?? []).includes(s.color)) continue;
      if (s.types && !s.types.some((ty) => new RegExp(`\\b${ty}\\b`).test(data?.faces?.[spell.faceIndex]?.typeLine ?? data?.typeLine ?? ""))) continue;
      return true;
    }
  }
  // Lier : « Spells can't be countered » (un permanent de n'importe quel joueur).
  if (battlefield(g).some((c) => staticsOfKind(g, c, "uncounterable").some((s) => s.kind === "uncounterable" && s.all && protege(s)))) return true;
  return false;
}


/** Spider-Punk : « Spells and abilities can't be countered » : une capacité sur la pile ne se contrecarre pas non plus. */
export const capacitesIncontrables = (g: GameState): boolean => battlefield(g).some((c) => staticsOfKind(g, c, "uncounterable").some((s) => s.kind === "uncounterable" && s.capacites));


/**
 * La règle des légendes s'applique-t-elle à ce permanent ? Non si son
 * contrôleur a Sakashima (tous ses permanents) ou Cadric (ses jetons).
 */
export function legendRuleApplies(g: GameState, card: CardInstance): boolean {
  if (g.sansRegleLegendesTour?.includes(card.controllerId)) return false;
  if (battlefield(g).some((c) => staticsOfKind(g, c, "noLegendRule").some((s) => s.kind === "noLegendRule" && s.tous))) return false;
  for (const id of g.players[card.controllerId]!.zones.battlefield) {
    for (const s of staticsOfKind(g, g.cards[id]!, "noLegendRule")) {
      if (s.kind === "noLegendRule" && (!s.tokensOnly || card.isToken) && (!s.creaturesOnly || isCreature(g, card)) && (!s.subtype || hasCreatureType(g, card, s.subtype))) return false;
    }
  }
  return true;
}


/** « You may have ~ enter as a copy of… » de la carte (Clone, Sakashima), ou rien. */
export function enterAsCopyOf(data: CardData | undefined, faceIndex = 0): Extract<StaticAbility, { kind: "enterAsCopy" }> | undefined {
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "enterAsCopy");
  return s && s.kind === "enterAsCopy" ? s : undefined;
}


/** « You have no maximum hand size » : d'un permanent de ce joueur, ou donné à une créature qu'il contrôle (Nerd Rage). */
/** « outlaw » (700.12). */
const HORS_LA_LOI = ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"];
const sansTailleMax = (g: GameState, playerId: PlayerId): boolean =>
  battlefield(g).some((c) => staticsOfKind(g, c, "noMaxHandSize").some((s) => s.kind === "noMaxHandSize" && (s.hote ? (c.attachedTo ? g.cards[c.attachedTo] : undefined) : c)?.controllerId === playerId));

/** Le joueur n'a pas de taille maximale de main. */
export function hasNoMaxHandSize(g: GameState, playerId: PlayerId): boolean {
  const p = g.players[playerId]!;
  return !!p.noMaxHandSizeGame || !!p.noMaxHandSizeWhile?.some((id) => g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === playerId) || !!p.untilNextTurn?.noMaxHandSize || sansTailleMax(g, playerId) || g.turnOrder.some((id) => !g.players[id]!.hasConceded && controls(g, id, "noMaxHandSizeAll"));
}


/**
 * Taille maximale de main du joueur (402.2) : sept, ou la valeur fixée par un effet (« Your maximum hand size is two », le plus petit si plusieurs :
 * approximation, la règle prend le plus récent), puis les augmentations et réductions. Jamais négative.
 */
export function maxHandSizeOf(g: GameState, playerId: PlayerId): number {
  // 613.11 : effets qui modifient une règle du jeu, appliqués dans l'ordre des horodatages (613.7) : une taille fixée
  // remplace ce qui précède, une augmentation ou une diminution s'ajoute à la valeur du moment.
  const effects: { timestamp: number; set?: number; delta?: number }[] = [];
  for (const controllerId of g.turnOrder) {
    if (g.players[controllerId]!.hasConceded) continue;
    for (const id of g.players[controllerId]!.zones.battlefield) {
      const card = g.cards[id]!;
      for (const s of staticsOfKind(g, card, "maxHandSize")) {
        if (s.kind !== "maxHandSize" || (s.who === "you" ? controllerId !== playerId : areTeammates(g, controllerId, playerId))) continue;
        effects.push({ timestamp: card.timestamp ?? 0, ...(s.set !== undefined ? { set: s.set } : {}), ...(s.delta !== undefined ? { delta: s.delta } : {}) });
      }
    }
  }
  let size = MAX_HAND_SIZE;
  for (const e of effects.sort((a, b) => a.timestamp - b.timestamp)) {
    if (e.set !== undefined) size = e.set;
    if (e.delta !== undefined) size += e.delta;
  }
  return Math.max(0, size);
}


/** Le permanent arrive-t-il engagé (« This land enters tapped ») ? Sans `g`, toute condition compte comme non remplie. */
/** Les marqueurs avec lesquels le permanent arrive (« enters with X +1/+1 counters on it »). */
export function entersWithCounters(data: CardData | undefined, faceIndex: number): { counter: string; des?: number; ouPasLance?: true; count: number | "X" | "kicks" | "convoques" | "fouillees" | "colorsSpent" | "returnedMv"; per?: CountSpec; kickedWith?: string; keywords?: string[]; abilities?: string[]; each?: number; condition?: "kicked" | "extraPaid" | "revolt" | "bloodthirst" | "escaped" | "chosen" | "riot" | "castFromHand" | "pasDeLaMain" | "pasEchappe" | "lanceDuCimetiere"; xAuMoins?: number; when?: StaticCondition; manaSpent?: ManaSpentCond; ifCastAlt?: string }[] {
  return staticsOfData(data, faceIndex).flatMap((s) => (s.kind === "entersWithCounters" ? [{ counter: s.counter, count: s.count, ...(s.des ? { des: s.des } : {}), ...(s.xAuMoins ? { xAuMoins: s.xAuMoins } : {}), ...(s.per ? { per: s.per } : {}), ...(s.condition ? { condition: s.condition } : {}), ...(s.kickedWith ? { kickedWith: s.kickedWith } : {}), ...(s.keywords ? { keywords: s.keywords } : {}), ...(s.abilities ? { abilities: s.abilities } : {}), ...(s.each ? { each: s.each } : {}), ...(s.when ? { when: s.when } : {}), ...(s.manaSpent ? { manaSpent: s.manaSpent } : {}), ...(s.ouPasLance ? { ouPasLance: s.ouPasLance } : {}), ...(s.ifCastAlt ? { ifCastAlt: s.ifCastAlt } : {}) }] : []));
}


/** Lux Artillery (« it gains sunburst »), Bloodlord of Vaasgoth (« it gains bloodthirst 3 ») : les mots-clés donnés au sort devenu ce permanent, lus comme s'ils étaient imprimés (400.7a). */
export function marqueursDonnesAuSort(card: CardInstance): ReturnType<typeof entersWithCounters> {
  const mots = (card.spellGrants ?? []).filter((k) => /^(?:Sunburst|Bloodthirst \d+)$/.test(k));
  if (mots.length === 0) return [];
  return mots.flatMap((oracleText) => entersWithCounters({ id: `donne:${oracleText}`, name: "~", typeLine: "Creature", oracleText, manaCost: "", manaValue: 0, colors: [], keywords: [] } as unknown as CardData, 0));
}

/** Dévorer (702.82a) : « Devour 1 » : le nombre de marqueurs +1/+1 par créature sacrifiée, 0 sans cette capacité. */
export function devourCount(data: CardData | undefined, faceIndex: number): number {
  const m = /^Devour (?:(?:[A-Za-z]+ )?(\d+)|X, where X is the number of creatures devoured this way)(?:\s*\(|$)/m.exec(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
  return !m ? 0 : m[1] ? parseInt(m[1], 10) : DEVORE_X;
}

/** 702.82c, « Devour [quality] N » (Feasting Hobbit : « Devour Food 3 ») : ce qui peut être sacrifié ; sans qualité, une créature. */
export function devourQualite(data: CardData | undefined, faceIndex: number): string {
  return /^Devour ([A-Za-z]+) \d+/m.exec(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "")?.[1] ?? "Creature";
}

/** Thromok the Insatiable : « Devour X, where X is the number of creatures devoured this way » : X marqueurs pour chacune. */
const DEVORE_X = -1;
export const marqueursDevores = (devour: number, mangees: number): number => (devour === DEVORE_X ? mangees : devour) * mangees;

/** Amplification N (702.38a) et tribut N (702.104a) : le nombre de marqueurs +1/+1 imprimé, 0 sans cette capacité. */
export function marqueursDArrivee(data: CardData | undefined, faceIndex: number, motCle: "Amplify" | "Tribute"): number {
  const m = new RegExp(`^${motCle} (\\d+)(?:\\s*\\(|$)`, "m").exec(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
  return m ? parseInt(m[1]!, 10) : 0;
}

/** Le coût pour retourner une créature face visible (702.37) : mana, points de vie, défausse ou révélation d'une carte de la main. */
export interface MorphCost {
  /** Texte du coût, tel qu'imprimé (« {4}{G} », « Pay 5 life »). */
  cost: string;
  /** Mégamorphe : un marqueur +1/+1 en plus (702.37b). */
  mega: boolean;
  /** Déguisement (702.168) : comme le morph, et la créature face cachée a la garde {2}. */
  disguise?: boolean;
  mana: string;
  life: number;
  /** « Discard a card » : une carte de la main à défausser. */
  discard: boolean;
  /** « Discard a Zombie card » : le sous-type exigé de la carte à défausser. */
  discardType?: string;
  /** « Return a Bird you control to its owner's hand », « Sacrifice two Mountains » : des permanents à soi. */
  give?: { action: "return" | "sacrifice"; count: number; filter: string; /** Gift of Doom : « sacrifice another creature » (jamais lui-même). */ autre?: true };
  /** « Reveal a green card in your hand » : la couleur de la carte à révéler (W, U, B, R, G). */
  reveal?: string;
}


/** « two Mountains » : le sous-type au singulier. */
const singular = (words: string, count: string) => (/^(?:a|an|another|one)$/i.test(count) ? words : words.replace(/s$/, ""));

/** « Morph {3}{U} », « Megamorph {4}{G} », « Morph—Pay 5 life », « Disguise {1}{U} » : le coût, ou `null` si non lu. */
export function morphInfo(data: CardData | undefined, faceIndex = 0): MorphCost | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^(Mega)?(morph|disguise)\s*(?:[—–-]\s*)?(.+?)\s*(?:\(|$)/im.exec(text);
  if (!m) return null;
  const out: MorphCost = { cost: m[3]!.replace(/\.$/, ""), mega: !!m[1], mana: "", life: 0, discard: false, ...(/^disguise$/i.test(m[2]!) ? { disguise: true } : {}) };
  if (out.mega && out.disguise) return null;
  const colors: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  for (const part of m[3]!.split(/,\s*/)) {
    const p = part.trim().replace(/\.$/, "");
    let x: RegExpExecArray | null;
    if (/^(?:\{[^}]+\})+$/.test(p)) out.mana += p;
    else if ((x = /^pay (\d+) life$/i.exec(p))) out.life += parseInt(x[1]!, 10);
    else if ((x = /^discard (?:a|an|one) (?:([A-Z][a-z]+) )?card$/i.exec(p)) && !out.discard) {
      out.discard = true;
      if (x[1]) out.discardType = x[1];
    } else if ((x = /^(return|sacrifice) (a|an|another|one|two|three) (.+?)(?: you control to (?:its|their) owner's hand)?$/i.exec(p)) && !out.give && (x[1]!.toLowerCase() === "sacrifice") === !/ owner's hand$/i.test(p) && parsePermanentFilter(singular(x[3]!, x[2]!)))
      out.give = { action: x[1]!.toLowerCase() as "return" | "sacrifice", count: /^another$/i.test(x[2]!) ? 1 : NUMBER_WORDS[x[2]!.toLowerCase()]!, filter: singular(x[3]!, x[2]!), ...(/^another$/i.test(x[2]!) ? { autre: true as const } : {}) };
    else if ((x = /^reveal an? (white|blue|black|red|green) card in your hand$/i.exec(p)) && !out.reveal) out.reveal = colors[x[1]!.toLowerCase()];
    else return null;
  }
  // Un seul choix de carte de la main par coût.
  if (out.discard && out.reveal) return null;
  return out;
}


/**
 * Le coût pour retourner face visible une créature face cachée : son coût de morph ou de déguisement, sinon, manifestée ou masquée
 * (701.40a, 701.58a), le coût de mana d'une carte de créature.
 */
export function faceUpCost(data: CardData | undefined, card: { faceIndex?: number; manifested?: "manifest" | "cloak" }): MorphCost | null {
  const morph = morphInfo(data, card.faceIndex ?? 0);
  if (morph) return morph;
  if (!card.manifested || !/\bCreature\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) return null;
  const mana = data?.faces?.[0]?.manaCost ?? data?.manaCost ?? "";
  return { cost: mana || "{0}", mega: false, mana, life: 0, discard: false };
}


/** « Suspend 2—{G} » : le nombre de marqueurs de temps et le coût de suspension, ou `null`. */
export function suspendInfo(data: CardData | undefined, faceIndex = 0): { count: number; cost: string; /** « Suspend X—{X}{3}{U}. X can't be 0. » : X, payé, est le nombre de marqueurs (`count` vaut 1, son minimum). */ x?: true } | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Suspend (\d+|X(?=.*\bX can't be 0\b))\s*[—–-]\s*((?:\{[^}]+\})+)/m.exec(text);
  return m ? (m[1] === "X" ? { count: 1, cost: m[2]!, x: true } : { count: parseInt(m[1]!, 10), cost: m[2]! }) : null;
}


/** La carte a la suspension : imprimée, ou gagnée par un effet (« If it doesn't have suspend, it gains suspend », The Tenth Doctor). */
export function hasSuspend(g: GameState, card: CardInstance): boolean {
  return !!card.gainsSuspend || !!suspendInfo(g.cardData[card.cardId], card.faceIndex);
}


/** 702.62b : une carte « suspendue » est en exil, a la suspension et au moins un marqueur de temps. */
export function isSuspended(g: GameState, card: CardInstance): boolean {
  return card.zone === "exile" && hasSuspend(g, card) && (card.counters["time"] ?? 0) > 0;
}


/**
 * Le kicker d'une carte (702.33) : un coût en mana (« Kicker {2} »), répétable (« Multikicker {B} », 702.33c), ou un coût
 * autre que du mana (« Kicker—Sacrifice a creature », « Kicker—Tap an untapped Vampire you control »).
 */
export interface KickerInfo {
  /** Coût en mana à payer chaque fois. */
  mana?: string;
  /** Multikicker : le coût peut être payé autant de fois que le joueur le veut. */
  multi?: boolean;
  /** Thieving Skydiver : « Kicker {X}. X can't be 0. » (601.2b : X vaut au moins 1 si le kicker est payé). */
  minX?: number;
  /** « Kicker—Sacrifice a creature » : le filtre (texte) du permanent à sacrifier. */
  sacrifice?: string;
  /** « Kicker—Tap an untapped Vampire you control » : le filtre (texte) du permanent à engager. */
  tap?: string;
  /** Rachat (702.27a) : coût supplémentaire facultatif ; payé, le sort revient dans la main de son propriétaire en se résolvant. */
  buyback?: boolean;
  /** Rachat non mana (« Buyback—Discard two cards. ») : des coûts supplémentaires, choisis comme ceux d'un sort. */
  extra?: AdditionalCost[];
  /** Le texte de ce coût, pour le menu. */
  extraText?: string;
  /** Réplique (702.56a) : payée autant de fois que voulu ; une copie du sort par paiement. */
  replicate?: boolean;
  /** Plusieurs kickers distincts (702.33b, « Kicker {1}{U} and/or {B} ») : chaque coût se paie au plus une fois, l'un, l'autre ou les deux. */
  options?: string[];
  /** Escouade (702.157a) : coût supplémentaire payé autant de fois que voulu ; en arrivant, un jeton copie par paiement. */
  squad?: boolean;
  /** Rejeton (702.175a, « Offspring {2} ») : coût supplémentaire facultatif, payé une seule fois ; en arrivant, un jeton copie 1/1. */
  offspring?: boolean;
  /** Thrill-Kill Disciple (« Squad—{1}, Discard a card. ») : cartes de la main défaussées par paiement. */
  discard?: number;
  /** Ruthless Radrat (« Squad—Exile four cards from your graveyard. ») : cartes de son cimetière exilées par paiement. */
  exileGraveyard?: number;
}


/** « The next noncreature spell you cast this turn has … » (`prochainSortGagne`) : ce sort est-il celui-là ? */
export function prochainSortConvient(g: GameState, offert: { turn: number; types: string[]; notTypes?: string[] }, typeLine: string): boolean {
  const est = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(typeLine);
  return offert.turn === g.turn.number && (offert.types.length === 0 || offert.types.some(est)) && !offert.notTypes?.some(est);
}

/**
 * Mots-clés qu'un permanent de `playerId` donne au sort qu'il lance (Ashad : « The first nonlegendary artifact spell you cast each turn
 * has casualty 2 » ; Rassilon : « Each noncreature spell you cast from exile has conspire ») : « Casualty 2 », « Conspire ».
 * `earlier` : les sorts déjà lancés ce tour par ce joueur (avant celui-ci).
 */
export function grantedSpellKeywords(g: GameState, playerId: PlayerId, typeLine: string, fromZone: string, earlier: SortLance[], spellFacts?: FaitsDuSort): string[] {
  return withReadOnlyLayers(g, () => grantedSpellKeywordsIn(g, playerId, typeLine, fromZone, earlier, spellFacts));
}

type SortLance = { typeLine: string; colors?: string[]; manaValue?: number; fromHand?: boolean; zone?: string; origines?: string[] };
/** Ce qu'on sait du sort en le lançant ; `origines` : les sortes de sources qui ont produit le mana dépensé (seulement une fois le coût payé). */
type FaitsDuSort = { colorless: boolean; manaValue: number; colors?: string[]; oracleText?: string; commandant?: boolean; origines?: string[] };
type DonDeMotCle = Extract<StaticAbility, { kind: "grantSpellKeyword" }>;

/** Les mots-clés dont chaque exemplaire se déclenche ou se paie à part (702.85c, 702.40b, 702.60b) ; les autres ne se cumulent pas (702.51d). */
const SE_CUMULE = /^(?:Cascade|Storm|Ripple|Demonstrate)\b/;

/** Le sort lancé est-il de ceux que décrit ce don ? */
function sortDecrit(st: DonDeMotCle, s: SortLance & { oracleText?: string }): boolean {
  const t = s.typeLine;
  const has = (type: string) => new RegExp(`\\b${type}\\b`, "i").test(t);
  if ((st.types.length > 0 && !st.types.some(has)) || st.notTypes.some(has) || (st.nonlegendary && /\bLegendary\b/.test(t)) || (st.historic && !/\b(?:Artifact|Legendary|Saga)\b/.test(t)) || (st.subtype && !new RegExp(`—.*\\b${st.subtype}\\b`).test(t))) return false;
  if (st.classes && !st.classes.some((c) => spellClassMatches(c, { typeLine: t, colors: s.colors ?? [], oracleText: s.oracleText ?? "" }))) return false;
  if (st.tousTypes && !st.tousTypes.every(has)) return false;
  if (st.nombreDeCouleurs !== undefined && (s.colors ?? []).length !== st.nombreDeCouleurs) return false;
  if (st.pasDeLaMain && s.fromHand) return false;
  return !st.origine || !!s.origines?.includes(st.origine);
}

function grantedSpellKeywordsIn(g: GameState, playerId: PlayerId, typeLine: string, fromZone: string, earlier: SortLance[], spellFacts?: FaitsDuSort): string[] {
  // Wand of the Worldsoul : la convocation du prochain sort se propose en le lançant.
  const out: string[] = (g.players[playerId]?.prochainSortGagne ?? []).some((x) => x.grant === "Convoke" && prochainSortConvient(g, x, typeLine)) ? ["Convoke"] : [];
  const sort = { typeLine, colors: spellFacts?.colors, oracleText: spellFacts?.oracleText, fromHand: fromZone === "hand", origines: spellFacts?.origines };
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const st of staticsOf(g, g.cards[id]!)) {
      // Rain of Riches : le mana dépensé ne se connaît qu'une fois le coût payé (deuxième passage, `origines` donné).
      if (st.kind !== "grantSpellKeyword" || !!st.origine !== !!spellFacts?.origines || !sortDecrit(st, sort)) continue;
      if (st.fromExile && fromZone !== "exile") continue;
      if (st.fromHand && fromZone !== "hand") continue;
      if (st.colorless && !spellFacts?.colorless) continue;
      if (st.commandant && !spellFacts?.commandant) continue;
      if (st.tonTour && !isActivePlayer(g, playerId)) continue;
      if (st.minManaValue !== undefined && (spellFacts?.manaValue ?? 0) < st.minManaValue) continue;
      if (st.plafond && (spellFacts?.manaValue ?? 0) > countValue(g, st.plafond, g.cards[id]!)) continue;
      if (st.firstEachTurn && earlier.some((e) => sortDecrit(st, e))) continue;
      if (!out.includes(st.keyword) || SE_CUMULE.test(st.keyword)) out.push(st.keyword);
    }
  }
  return out;
}

/** Samut, Radiant Scrollwielder, Cast Through Time : ce sort sur la pile a-t-il ce mot-clé grâce à un permanent de son contrôleur ? */
export function motCleDeSortControle(g: GameState, sort: CardInstance, motCle: Extract<StaticAbility, { kind: "sortsControlesOnt" }>["motCle"]): boolean {
  if (sort.zone !== "stack" || sort.ability) return false;
  const data = g.cardData[sort.cardId];
  const face = data?.faces?.[sort.faceIndex];
  const vu = { typeLine: sort.faceDown ? "Creature" : (face?.typeLine ?? data?.typeLine ?? ""), colors: sort.faceDown ? [] : (data?.colors ?? []), oracleText: sort.faceDown ? "" : (face?.oracleText ?? data?.oracleText ?? "") };
  return (g.players[sort.controllerId]?.zones.battlefield ?? []).some((id) => staticsOfKind(g, g.cards[id]!, "sortsControlesOnt").some((s) => s.motCle === motCle && s.classes.some((c) => spellClassMatches(c, vu))));
}


/** Lecture anticipée (702.155) : imprimée sur la Saga, ou donnée par Barbara Wright (« Sagas you control have read ahead »). */
export function hasReadAhead(g: GameState, playerId: PlayerId, oracleText: string): boolean {
  if (/\bRead ahead\b/i.test(oracleText)) return true;
  return (g.players[playerId]?.zones.battlefield ?? []).some((id) => staticsOfKind(g, g.cards[id]!, "sagasReadAhead").some((st) => st.kind === "sagasReadAhead"));
}


/** Jo Grant : capacités données à une carte de la main de son propriétaire par ses permanents (« Each historic card in your hand has cycling {2}{W} »). */
export function handGrantedAbilities(g: GameState, card: CardInstance): string[] {
  if (card.zone !== "hand") return [];
  const data = g.cardData[card.cardId];
  const typeLine = data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
  const out: string[] = [];
  for (const id of g.players[card.ownerId]?.zones.battlefield ?? []) {
    for (const st of staticsOf(g, g.cards[id]!)) {
      if (st.kind !== "handGrant") continue;
      if (st.historic && !/\b(?:Artifact|Legendary|Saga)\b/.test(typeLine)) continue;
      if (st.types && !st.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine))) continue;
      if (!out.includes(st.text)) out.push(st.text);
    }
  }
  return out;
}


/** Young Deathclaws : capacités de récupération (702.97) données aux cartes du cimetière de leur propriétaire, au coût de mana de la carte. */
export function graveyardGrantedAbilities(g: GameState, card: CardInstance): string[] {
  if (card.zone !== "graveyard") return [];
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[card.faceIndex] ?? data;
  const typeLine = face?.typeLine ?? "";
  const cost = face?.manaCost ?? "";
  const out: string[] = [];
  // Ghost Ark : exhumation gagnée jusqu'à la fin du tour.
  if (card.unearthGrant?.turn === g.turn.number) out.push(`Unearth ${card.unearthGrant.cost}`);
  if (!cost) return out;
  for (const id of g.players[card.ownerId]?.zones.battlefield ?? []) {
    for (const st of staticsOf(g, g.cards[id]!)) {
      if (st.kind !== "graveyardScavenge" || !st.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine))) continue;
      const text = `Scavenge ${cost}`;
      if (!out.includes(text)) out.push(text);
    }
    for (const st of staticsOf(g, g.cards[id]!)) {
      if (st.kind === "graveyardUnearth" && /\bCreature\b/i.test(typeLine) && st.subtypes.some((t) => typeLineHasCreatureType(typeLine, face?.oracleText ?? "", t))) out.push(`Unearth ${st.cost}`);
      if (st.kind === "graveyardEncore" && st.artefact && /\bArtifact\b/.test(typeLine) && /\bCreature\b/.test(typeLine)) out.push(`Encore ${cost}`);
      if (st.kind !== "graveyardEncore" || !st.subtype || !/\bCreature\b/i.test(typeLine) || !(/^outlaw$/i.test(st.subtype) ? HORS_LA_LOI : [st.subtype]).some((t) => typeLineHasCreatureType(typeLine, face?.oracleText ?? "", t))) continue;
      const mv = [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, [, x]) => n + (/^\d+$/.test(x!) ? parseInt(x!, 10) : /^[XYZ]$/.test(x!) ? 0 : /^2\//.test(x!) ? 2 : 1), 0);
      const text = `Encore {${mv}}`;
      if (!out.includes(text)) out.push(text);
    }
  }
  return out;
}


/** « You may exert this creature as it attacks » (701.43d) : la créature peut être épuisée en attaquant (choix à la déclaration). */
export function mayExert(data: CardData | undefined, faceIndex = 0): boolean {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^(?:If [^.,]+? hasn't been exerted this turn, )?you may exert [^.]+? as (?:it|he|she) attacks\b/im.test(text);
}


/** Combat Celebrant : « If this creature hasn't been exerted this turn, you may exert it as it attacks ». */
export const epuisableUneFois = (data: CardData | undefined, faceIndex = 0): boolean => /^If [^.,]+? hasn't been exerted this turn, you may exert\b/im.test(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");

/** Enrôlement (702.154a) : « Enlist » imprimé sur la créature. */
export function hasEnlist(data: CardData | undefined, faceIndex = 0): boolean {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^Enlist\b/m.test(text);
}


/** Victime (casualty N, 702.153a) : la force minimale de la créature à sacrifier, ou `null`. */
export function casualtyPower(data: CardData | undefined, faceIndex = 0): number | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Casualty (\d+|X)\b/m.exec(text);
  return m ? (m[1] === "X" ? 0 : parseInt(m[1]!, 10)) : null;
}


/** « flying », « first strike », « trample », « "Pay 3 life: Regenerate this creature." » : ce qu'un permanent a en arrivant (Volvers), ou `null`. */
export function enteringWith(text: string): { keywords?: string[]; abilities?: string[] } | null {
  const quoted = /^"(.+)"$/.exec(text.trim());
  if (quoted) return { abilities: [quoted[1]!.replace(/~/g, "this creature")] };
  const kw = text.trim().toLowerCase();
  return /^(?:flying|first strike|trample|haste|vigilance|lifelink|deathtouch|reach|menace|fear)$/.test(kw) ? { keywords: [kw] } : null;
}


/** Rétrospective donnée (702.34a) au coût de mana de la carte : Snapcaster Mage / Past in Flames (`flashbackGrant` du tour), Lier ou Return the Past (statique
 *  d'un permanent de son propriétaire). `null` si la carte n'en a pas. */
export function grantedFlashbackCost(g: GameState, card: CardInstance): string | null {
  if (card.zone !== "graveyard") return null;
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[0] ?? data;
  const cost = face?.manaCost ?? data?.manaCost ?? "";
  if (card.flashbackGrant?.turn === g.turn.number && card.flashbackGrant.cout) return card.flashbackGrant.cout;
  if (!cost) return null;
  if (card.flashbackGrant?.turn === g.turn.number) return cost;
  const typeLine = face?.typeLine ?? "";
  for (const src of battlefield(g)) {
    if (src.controllerId !== card.ownerId) continue;
    for (const st of staticsOf(g, src)) {
      if (st.kind !== "graveyardFlashback" || !st.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine))) continue;
      if (st.yourTurn && !isActivePlayer(g, card.ownerId)) continue;
      return cost;
    }
  }
  return null;
}


/** Retracer donné (702.81) à une carte du cimetière par un permanent de son propriétaire (Six : « During your turn, nonland permanent cards in your graveyard have retrace »). */
export function grantedRetrace(g: GameState, card: CardInstance): boolean {
  if (card.zone !== "graveyard") return false;
  const data = g.cardData[card.cardId];
  const typeLine = data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
  for (const src of battlefield(g)) {
    if (src.controllerId !== card.ownerId) continue;
    for (const st of staticsOf(g, src)) {
      if (st.kind !== "graveyardRetrace") continue;
      if (st.yourTurn && !isActivePlayer(g, card.ownerId)) continue;
      if (st.what === "sousTypes") {
        const texte = data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "";
        if (st.sousTypes?.some((t) => new RegExp(`\\b${t}\\b`).test(typeLine) || /^Changeling\b/m.test(texte))) return true;
        continue;
      }
      const land = /\bLand\b/.test(typeLine);
      const permanent = RE_TYPE_PERMANENT.test(typeLine);
      if (st.what === "permanent" ? permanent : st.what === "nonland" ? !land : permanent && !land) return true;
    }
  }
  return false;
}
