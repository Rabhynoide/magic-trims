import { areTeammates } from "./modes.js";
import { CANT_BE_SACRIFICED, GOADED_BY } from "./text.js";
import { isCreature } from "./combat.js";
import type { CardData, CardInstance, GameState, PlayerId } from "./types.js";
import { controls, grantedTo, playerKeywords } from "./statics-mots-cles.js";
import { battlefield, emblems, staticsOf, staticsOfKind, staticsOfOrEmblem } from "./statics-acces.js";
import { COLOR_WORDS } from "./statics-filtres.js";
import { hasCreatureType, typeLineHasCreatureType, isCreatureSubtype } from "./statics-couts.js";
import { type PermFilter } from "./statics-types.js";
import { matchesFilter } from "./statics-comptage.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { RE_EPHEMERE_RITUEL } from "./motifs-types.js";

/** Le joueur a-t-il le linceul (Solitary Confinement) ? */
export function playerHasShroud(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "playerShroud") || playerKeywords(g, playerId).includes("shroud");
}


/** Tajuru Preserver : un sort ou une capacité d'un adversaire peut-il faire sacrifier un permanent à ce joueur ? */
export function opponentSacrificeBlocked(g: GameState, victimId: PlayerId, actorId: PlayerId): boolean {
  return actorId !== victimId && !areTeammates(g, actorId, victimId) && controls(g, victimId, "noOpponentSacrifice");
}

/** Assault Suit : « can't be sacrificed » : ni par un effet, ni comme coût. */
export const insacrifiable = (g: GameState, card: CardInstance | undefined): boolean => card?.zone === "battlefield" && ((card.sacrificeInterdit?.turn === g.turn.number && card.sacrificeInterdit.par === card.controllerId) || (isCreature(g, card) && grantedTo(g, card).keywords.includes(CANT_BE_SACRIFICED)) || staticsOf(g, card).some((s) => s.kind === "insacrifiable"));

/** Les permanents que ce joueur peut sacrifier à cause d'un sort ou d'une capacité de `actorId` : aucun s'il en est protégé (Tajuru Preserver), même s'il le voudrait. */
export function sacrifiables<T>(g: GameState, actorId: PlayerId, victimId: PlayerId, permanents: T[]): T[] {
  if (permanents.length > 0 && opponentSacrificeBlocked(g, victimId, actorId)) return [];
  // Assault Suit : un permanent qui ne peut pas être sacrifié n'est jamais proposé (701.17a, 101.3).
  return permanents.filter((p) => !insacrifiable(g, typeof p === "string" ? g.cards[p] : (p as CardInstance)));
}


/** Dennick, Pious Apparition : les cartes des cimetières ne peuvent pas être ciblées (115.4). */
export function graveyardsUntargetable(g: GameState): boolean {
  return g.turnOrder.some((id) => controls(g, id, "graveyardUntargetable"));
}


/** Le joueur a-t-il la défense talismanique (Shalai, Leyline of Sanctity…) ? */
export function playerHasHexproof(g: GameState, playerId: PlayerId): boolean {
  return g.players[playerId]?.hexproofTurn === g.turn.number || !!g.players[playerId]?.untilNextTurn?.hexproof || playerKeywords(g, playerId).includes("hexproof");
}


/** Le joueur passe-t-il son étape de pioche ? */
export function skipsDrawStep(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "skipDraw");
}


/** Les créatures de ce joueur ne peuvent pas attaquer (Glacial Chasm). */
export function creaturesCantAttack(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "creaturesCantAttack");
}


/** Au plus une créature attaque (bloque) à chaque combat (Silent Arbiter). */
export function maxOneCreature(g: GameState, attack: boolean): boolean {
  return battlefield(g).some((c) => staticsOfKind(g, c, "maxOne").some((s) => s.kind === "maxOne" && s.attack === attack));
}


/** Ce joueur ne peut-il bloquer qu'avec une seule créature à ce combat (Silent Arbiter pour tous ; Mirri, Weatherlight Duelist pour lui) ? */
export const unSeulBloqueur = (g: GameState, playerId: PlayerId): boolean => maxOneCreature(g, false) || !!g.combat?.unSeulBloqueur?.includes(playerId);

/** 502.3 : le contrôleur peut choisir de ne pas dégager ce permanent (The Pandorica). */
/** Nombre de capacités de loyauté que ce planeswalker peut activer ce tour (606.3 ; Oath of Teferi, The Chain Veil). */
export function loyaltyActivationsAllowed(g: GameState, card: CardInstance): number {
  const twice = battlefield(g).some((o) => o.controllerId === card.controllerId && staticsOfKind(g, o, "loyaltyTwice").some((s) => s.kind === "loyaltyTwice"));
  const ceTour = g.players[card.controllerId]?.loyauteDoubleTour === g.turn.number;
  const extra = card.extraLoyalty?.turn === g.turn.number ? card.extraLoyalty.count : 0;
  return (twice || ceTour ? 2 : 1) + extra;
}


/** Carth the Lion : les marqueurs de loyauté que le joueur met en plus en activant une capacité de loyauté (coût supplémentaire « [+1] », 606.4 et 118.8). */
export function loyaltyExtraCost(g: GameState, playerId: PlayerId): number {
  return battlefield(g)
    .filter((o) => o.controllerId === playerId)
    .reduce((n, o) => n + staticsOfKind(g, o, "loyaltyExtraCost").reduce((k, s) => k + (s.kind === "loyaltyExtraCost" ? s.amount : 0), 0), 0);
}


/** The Wandering Emperor, emblème de Teferi, Temporal Archmage : ce planeswalker peut activer ses capacités de loyauté à la vitesse d'un éphémère (et au tour de n'importe quel joueur pour l'emblème). */
export function loyaltyAtInstantSpeed(g: GameState, card: CardInstance): boolean {
  if (staticsOfKind(g, card, "loyaltyAtInstant").some((s) => s.kind === "loyaltyAtInstant" && s.ifEntered && card.enteredTurn === g.turn.number)) return true;
  if (staticsOfKind(g, card, "loyaltyAtInstant").some((s) => s.kind === "loyaltyAtInstant" && s.self)) return true;
  return [...battlefield(g), ...emblems(g)].some((o) => o.controllerId === card.controllerId && staticsOfKind(g, o, "loyaltyAtInstant").some((s) => s.kind === "loyaltyAtInstant" && s.all));
}


export function mayStayTapped(g: GameState, card: CardInstance): boolean {
  return staticsOfKind(g, card, "mayStayTapped").some((s) => s.kind === "mayStayTapped");
}


/** Nombre maximal de créatures qui peuvent attaquer ce joueur à chaque combat (Judoon Enforcers : une, Crawlspace : deux) ; `Infinity` sans limite. Plusieurs limites : la plus basse (508.1c). */
export function maxAttackersOnPlayer(g: GameState, playerId: PlayerId): number {
  let cap = Infinity;
  for (const id of g.players[playerId]!.zones.battlefield) for (const s of staticsOfKind(g, g.cards[id]!, "maxAttacksYou")) if (s.kind === "maxAttacksYou" && (!s.when || staticConditionHolds(g, s.when, g.cards[id]!))) cap = Math.min(cap, s.count);
  return cap;
}


/** Coût d'évocation : du mana, ou exiler une carte d'une couleur de sa main (Endurance, Fury). */
export interface EvokeCost {
  mana: string;
  exileColor?: string;
}


/** « Evoke {1}{B} », « Evoke—Exile a green card from your hand. » */
export function printedEvoke(oracleText: string): EvokeCost | null {
  for (const raw of oracleText.split("\n")) {
    const line = raw.replace(/\([^)]*\)/g, "").trim();
    let m = /^Evoke(?: |—)((?:\{[^}]+\})+)\.?$/i.exec(line);
    if (m) return { mana: m[1]! };
    m = /^Evoke—Exile an? (white|blue|black|red|green) card from your hand\.?$/i.exec(line);
    if (m) return { mana: "", exileColor: COLOR_WORDS[m[1]!.toLowerCase()]! };
  }
  return null;
}


/**
 * Les évocations possibles pour lancer cette carte : la sienne, et celle que donne un permanent
 * (Ashling : les sorts de permanent Élémentaux lancés depuis la main).
 */
export function evokeOptions(
  g: GameState,
  playerId: PlayerId,
  data: CardData | undefined,
  faceIndex: number,
  fromHand: boolean,
): { printed?: EvokeCost; granted?: EvokeCost } {
  if (!data) return {};
  const face = data.faces?.[faceIndex];
  const typeLine = face?.typeLine ?? data.typeLine;
  if (/\b(Instant|Sorcery|Land)\b/.test(typeLine)) return {};
  const printed = printedEvoke(face?.oracleText ?? data.oracleText);
  let granted: EvokeCost | undefined;
  if (fromHand) {
    for (const c of g.players[playerId]?.zones.battlefield.map((id) => g.cards[id]!) ?? []) {
      const s = staticsOfKind(g, c, "grantEvoke").find((x) => x.kind === "grantEvoke");
      if (s && s.kind === "grantEvoke" && typeLineHasCreatureType(typeLine, face?.oracleText ?? data.oracleText, s.subtype)) granted = { mana: s.mana };
    }
  }
  return { ...(printed ? { printed } : {}), ...(granted ? { granted } : {}) };
}


/** Les couleurs parmi les permanents que contrôle le joueur (seulement ceux du filtre : Sisay, « other legendary permanents »). */
export function colorsAmongPermanents(g: GameState, playerId: PlayerId, filter?: PermFilter, source?: CardInstance): string[] {
  const found = new Set<string>();
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    const c = g.cards[id]!;
    if (c.faceDown) continue;
    if (filter && source && !matchesFilter(g, c, filter, source)) continue;
    for (const color of g.cardData[c.cardId]?.colors ?? []) found.add(color);
  }
  return (["W", "U", "B", "R", "G"] as string[]).filter((c) => found.has(c));
}


/** Groupe (700.8) : un Clerc, un Voleur, un Guerrier, un Magicien au plus, chaque créature ne remplissant qu'un rôle (couplage maximal). */
export function partySize(g: GameState, playerId: PlayerId): number {
  const roles = ["Cleric", "Rogue", "Warrior", "Wizard"];
  const mine = g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c));
  const owner: Record<string, string> = {};
  const place = (c: CardInstance, seen: Set<string>): boolean => {
    for (const r of roles) {
      if (seen.has(r) || !hasCreatureType(g, c, r)) continue;
      seen.add(r);
      const held = owner[r];
      if (!held || place(g.cards[held]!, seen)) {
        owner[r] = c.instanceId;
        return true;
      }
    }
    return false;
  };
  return mine.filter((c) => place(c, new Set())).length;
}


/** Les joueurs qui provoquent cette créature (701.15) : un effet (`goadedBy`) ou une capacité statique (Predatory Impetus, « is goaded »). */
export function goadersOf(g: GameState, card: CardInstance): PlayerId[] {
  const out = [...(card.goadedBy ?? []), ...(card.zone === "battlefield" ? (card.goadedForever ?? []) : [])];
  if (card.goadedWhile && card.zone === "battlefield" && card.controllerId === card.goadedWhile.controller) out.push(card.goadedWhile.by);
  if (card.zone === "battlefield") for (const r of card.goadedWhileSource ?? []) if (g.cards[r.source]?.zone === "battlefield" && (!r.controlled || g.cards[r.source]!.controllerId === r.by)) out.push(r.by);
  for (const b of card.bondedTo ?? []) if (b.goaded && card.zone === "battlefield" && (card.counters[b.counter] ?? 0) > 0) out.push(b.by ?? b.player);
  if (card.zone === "battlefield") for (const k of grantedTo(g, card).keywords) if (k.startsWith(GOADED_BY)) {
      // Les couches passent les mots-clés en minuscules : on retrouve le joueur.
      const who = g.turnOrder.find((id) => id.toLowerCase() === k.slice(GOADED_BY.length));
      if (who) out.push(who);
    }
  // Kardur : un effet de groupe « … and attack a player other than you if able » (permanent ou emblème temporaire) : son contrôleur provoque.
  if (card.zone === "battlefield") {
    for (const p of [...battlefield(g), ...emblems(g)]) {
      for (const s of staticsOfOrEmblem(g, p)) if (s.kind === "groupDuty" && s.goad && matchesFilter(g, card, s.filter, p)) out.push(p.controllerId);
    }
  }
  return [...new Set(out)];
}


/** Inquisitive Glimmer : ce que les coûts de déverrouillage de ce joueur coûtent en moins (générique). */
export function unlockReduction(g: GameState, playerId: PlayerId): number {
  let n = 0;
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "unlockReduction") n += s.amount;
  }
  return n;
}


/** Fear of Sleep Paralysis : ce marqueur ne peut pas être retiré de ce permanent. */
export function counterRemovalLocked(g: GameState, card: CardInstance, counter: string): boolean {
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]?.zones.battlefield ?? []) {
      for (const s of staticsOfKind(g, g.cards[id]!, "countersLocked")) {
        if (s.kind !== "countersLocked" || s.counter !== counter) continue;
        if (s.whose === "all" || (s.whose === "you" ? card.controllerId === pid : card.controllerId !== pid && !areTeammates(g, pid, card.controllerId))) return true;
      }
    }
  }
  return false;
}


/** Secret Arcade : la ligne de type d'un sort de permanent de ce joueur, avec les types que lui donnent ses permanents (sur la pile). */
export function spellTypeLineFor(g: GameState, playerId: PlayerId, typeLine: string): string {
  if (RE_EPHEMERE_RITUEL.test(typeLine)) return typeLine;
  const added: string[] = [];
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "layered" && s.spellsToo) for (const t of s.addTypes ?? []) if (!added.includes(t)) added.push(t);
  }
  const [types, subs] = typeLine.split(/\s+—\s+/) as [string, string | undefined];
  const missing = added.filter((t) => !new RegExp(`\\b${t}\\b`).test(types));
  if (missing.length === 0) return typeLine;
  // Les supertypes restent devant (« Legendary Enchantment Creature »).
  const sup = /^((?:Legendary|Basic|Snow|World)\s+)*/.exec(types)![0];
  return `${sup}${missing.join(" ")} ${types.slice(sup.length)}${subs ? ` — ${subs}` : ""}`;
}


/**
 * Maskwood Nexus : « The same is true for creature spells you control » : les sorts de créature de ce joueur sont de tous les types de créature
 * (comme un Changelin, 702.73). Approximation : les cartes de créature des autres zones que la pile ne sont pas touchées (écart noté dans docs).
 */
export function everyCreatureTypeSpells(g: GameState, playerId: PlayerId): boolean {
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "layered" && s.everyCreatureType && !s.filters.some((f) => f.self)) return true;
  }
  return false;
}


/** Arcane Adaptation, Conspiracy : « The same is true for creature spells you control » : la ligne de type du sort de créature avec le type choisi. */
export function typesDonnesAuxSorts(g: GameState, playerId: PlayerId, typeLine: string): string {
  if (RE_EPHEMERE_RITUEL.test(typeLine)) return typeLine;
  const creature = /\bCreature\b/.test(typeLine);
  let ligne = typeLine;
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    const source = g.cards[id]!;
    for (const s of staticsOf(g, source)) {
      // Biotransference, Roshan : les types et sous-types ajoutés à ces permanents le sont aussi aux sorts de créature.
      if (s.kind === "anthem" && s.sortsAussi) {
        if (!creature && s.sortsAussi === "creature") continue;
        const [types, sous = ""] = ligne.split(/\s*—\s*/) as [string, string?];
        const sousTypes = [...new Set([...sous.split(/\s+/).filter(Boolean), ...(s.addTypes ?? [])])];
        const enTete = (s.addCardTypes ?? []).filter((t) => !new RegExp(`\\b${t}\\b`).test(types));
        const sup = /^((?:Legendary|Basic|Snow|World)\s+)*/.exec(types)![0];
        ligne = `${sup}${enTete.map((t) => `${t} `).join("")}${types.slice(sup.length)}${sousTypes.length > 0 ? ` — ${sousTypes.join(" ")}` : ""}`;
        continue;
      }
      if (s.kind !== "layered" || !s.sortsAussi || !creature || !source.chosenType) continue;
      const [types, sous = ""] = ligne.split(/\s*—\s*/);
      const gardes = sous.split(/\s+/).filter((t) => t && !(s.remplaceTypesCreature && isCreatureSubtype(t)));
      ligne = `${types} — ${[...gardes, source.chosenType].join(" ")}`;
    }
  }
  return ligne;
}


/** Nombre premier (Zimone, All-Questioning). */
export function isPrime(n: number): boolean {
  if (n < 2 || !Number.isInteger(n)) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}

/**
 * Tekuthal, Inquiry Dominus (614.1a) : « If you would proliferate, proliferate twice instead. » Chaque prolifération du joueur est remplacée
 * par deux ; chaque Tekuthal s'applique une fois à chaque prolifération (614.5), d'où deux fois plus de proliférations par Tekuthal.
 */
export function proliferateCount(g: GameState, playerId: PlayerId, base: number): number {
  let n = base;
  for (const c of battlefield(g)) {
    if (c.controllerId !== playerId) continue;
    for (const s of staticsOf(g, c)) if (s.kind === "proliferateTwice") n *= 2;
  }
  return Math.min(n, 99);
}


/** Angelic Arbiter : le nom du permanent qui interdit à ce joueur d'attaquer (`cant: "attack"`) ou de lancer des sorts (`"cast"`) à cause de ce qu'il a déjà fait ce tour, ou `null`. */
export function cantAfterDoing(g: GameState, playerId: PlayerId, cant: "cast" | "attack"): string | null {
  const player = g.players[playerId];
  if (!player) return null;
  const casted = player.castHistory?.turn === g.turn.number && player.castHistory.spells.length > 0;
  const attacked = player.attackedTurn === g.turn.number;
  for (const owner of g.turnOrder) {
    const opponent = owner !== playerId && !areTeammates(g, owner, playerId);
    for (const id of g.players[owner]!.zones.battlefield) {
      const source = g.cards[id]!;
      for (const s of staticsOfKind(g, source, "cantAfterDoing")) {
        if (s.kind !== "cantAfterDoing" || s.cant !== cant || (s.who === "opponents" && !opponent)) continue;
        if (s.did === "cast" ? casted : attacked) return g.cardData[source.cardId]?.name ?? "?";
      }
    }
  }
  return null;
}
