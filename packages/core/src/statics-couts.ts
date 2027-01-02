import { RE_CHANGELIN, RE_TYPES_AUSSI, TOUS_LES_TYPES } from "./motifs-phrases.js";
import { areTeammates, isActivePlayer } from "./modes.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";
import type { Target } from "./effects-types.js";
import { commandObjectsOf, staticsOfKind, staticsOfData, staticsOfOrEmblem } from "./statics-acces.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { matchesPermanent, type PermFilter } from "./statics-types.js";
import { cardTypeLine, countValue, matchesFilter, stateHasCreatureType, stateOf } from "./statics-comptage.js";
import { memeNomQue, nomDuSort, nomsDeCarte } from "./statics-noms.js";
import { RE_CREATURE_KINDRED } from "./motifs-types.js";

/** Réduction du coût générique d'un sort lancé par ce joueur. */
export function costReduction(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; oracleText?: string; hasX?: boolean; /** Valeur de mana du sort, X compris (It That Heralds the End). */ manaValue?: number; /** Force du sort de créature (Goreclaw). */ power?: number; zone?: string; ownerId?: PlayerId; /** Cibles choisies du sort (Kasmina, Enigmatic Mentor). */ targets?: Target[] }): number {
  return costReductions(g, playerId, spell).generic;
}


/** Une réduction d'un mana coloré (Morophon, Edgewalker) ; `toGeneric` : sans « This effect reduces only the amount of colored mana you pay », elle réduit le générique quand le coût n'a pas ce mana (118.7b, 118.7c). */
export type ColoredReduction = { color: string; toGeneric: boolean };

/**
 * Applique les réductions de mana coloré à un coût (118.7, 601.2f) : d'abord les symboles de cette couleur, puis un symbole hybride ou
 * phyrexian qui la contient (le joueur choisit la moitié payée avant le calcul du coût total : ruling de Morophon), enfin le générique
 * si la réduction le permet (118.7b, 118.7c). Les hausses et baisses génériques étant additionnées ensuite, l'ordre « hausses puis
 * baisses » de 601.2f est respecté. Rend le coût restant et le générique à retirer en plus.
 */
export function applyColoredReductions(cost: string, colored: ColoredReduction[]): { cost: string; generic: number } {
  let left = cost;
  const pending: ColoredReduction[] = [];
  for (const r of colored) {
    const exact = `{${r.color}}`;
    if (left.includes(exact)) left = left.replace(exact, "");
    else pending.push(r);
  }
  let generic = 0;
  for (const r of pending) {
    const hybrid = new RegExp(`\\{(?:${r.color}/[^}]+|[^}]+/${r.color})\\}`).exec(left);
    if (hybrid) left = left.slice(0, hybrid.index) + left.slice(hybrid.index + hybrid[0].length);
    else if (r.toGeneric) generic++;
  }
  return { cost: left, generic };
}

/** Réductions de coût : le générique, et le mana coloré retiré (Morophon). */
export function costReductions(g: GameState, playerId: PlayerId, spell: { /** La carte lancée (« other Dragon spells »). */ id?: CardInstance["instanceId"]; typeLine: string; colors: string[]; oracleText?: string; hasX?: boolean; /** Force du sort de créature (Goreclaw). */ power?: number; manaValue?: number; zone?: string; ownerId?: PlayerId; /** Cibles choisies du sort (Kasmina, Enigmatic Mentor). */ targets?: Target[]; /** Dream Chisel : sort de créature lancé face cachée. */ faceDown?: boolean }): { generic: number; colored: ColoredReduction[]; /** Hausse de mana coloré (les Leech) : à ajouter au coût avant les réductions (601.2f). */ extra: string; /** PV à payer en plus (Terror of the Peaks). */ life: number } {
  let generic = 0;
  let extra = "";
  let life = 0;
  const colored: ColoredReduction[] = [];
  const type = spell.typeLine.toLowerCase();
  const has = (t: string) => new RegExp(`\\b${t}\\b`).test(type);
  for (const pid of g.turnOrder) {
    // Because I Have Willed It : une machination face visible réduit aussi les coûts (904.8).
    const eminents = g.players[pid]!.zones.command.map((id) => g.cards[id]!).filter((c) => !!c && staticsOfData(g.cardData[c.cardId]).some((s) => s.kind === "costReduction" && s.eminence));
    for (const source of [...g.players[pid]!.zones.battlefield.map((id) => g.cards[id]!), ...commandObjectsOf(g, pid), ...eminents]) {
      for (const s of source.zone === "command" ? staticsOfOrEmblem(g, source).filter((x) => x.kind === "costReduction" && (!eminents.includes(source) || x.eminence)) : staticsOfKind(g, source, "costReduction")) {
        if (s.kind !== "costReduction") continue;
        if (pid !== playerId && !s.everyone) continue;
        if (s.eminence && spell.id === source.instanceId) continue;
        if (s.nthEachTurn) {
          const history = g.players[playerId]?.castHistory;
          const before = (history?.turn === g.turn.number ? history.spells : []).filter((r) => {
            const t = r.typeLine.toLowerCase();
            return (s.types.length === 0 || s.types.some((x) => new RegExp(`\\b${x}\\b`).test(t))) && !s.notTypes.some((x) => new RegExp(`\\b${x}\\b`).test(t));
          }).length;
          if (before !== s.nthEachTurn - 1) continue;
        }
        if (s.nomChoisi && !memeNomQue(nomDuSort(g, spell), source.chosenType)) continue;
        if (s.enchante && source.attachedPlayer !== playerId) continue;
        if (s.withX && !spell.hasX) continue;
        if (s.when && !staticConditionHolds(g, s.when, { ...source, controllerId: pid })) continue;
        if (s.faceDown && !spell.faceDown) continue;
        if (s.multicolored && spell.colors.length < 2) continue;
        if (s.sharesTypeWithSource && !sharesCreatureType({ typeLine: spell.typeLine, oracleText: spell.oracleText ?? "" }, { typeLine: cardTypeLine(g, source), oracleText: g.cardData[source.cardId]?.oracleText ?? "" })) continue;
        if (s.sharesTypeWithImprint) {
          const exilee = source.imprinted ? g.cards[source.imprinted] : undefined;
          const types = exilee?.zone === "exile" ? ["artifact", "battle", "creature", "enchantment", "instant", "kindred", "land", "planeswalker", "sorcery"].filter((t) => new RegExp(`\\b${t}\\b`, "i").test(cardTypeLine(g, exilee).replace(/—[^/]*/g, ""))) : [];
          if (!types.some(has)) continue;
        }
        if (s.minManaValue !== undefined && (spell.manaValue ?? 0) < s.minManaValue) continue;
        if (s.minPower !== undefined && (spell.power ?? 0) < s.minPower) continue;
        if (s.fromZone) {
          const z = spell.zone ?? "hand";
          if (s.fromZone === "graveyard" ? z !== "graveyard" : s.fromZone === "exile" ? z !== "exile" : s.fromZone === "graveyardOrExile" ? z !== "graveyard" && z !== "exile" : z === "hand") continue;
        }
        if (s.notOwned && spell.ownerId === playerId) continue;
        if (s.turn && (isActivePlayer(g, playerId)) !== (s.turn === "yours")) continue;
        if (s.keyword && !new RegExp(`(?:^|, )${s.keyword}\\b`, "im").test(spell.oracleText ?? "")) continue;
        if (s.firstEachTurn) {
          const history = g.players[playerId]?.castHistory;
          const already = (history?.turn === g.turn.number ? history.spells : []).some((r) => {
            if (s.withX && !r.hasX) return false;
            const t = r.typeLine.toLowerCase();
            return (s.types.length === 0 || s.types.some((x) => new RegExp(`\\b${x}\\b`).test(t))) && !s.notTypes.some((x) => new RegExp(`\\b${x}\\b`).test(t));
          });
          if (already) continue;
        }
        if (s.opponents && (pid === playerId || areTeammates(g, pid, playerId))) continue;
        if (s.targetsYours) {
          const kinds = s.targetsYours;
          const hit = (spell.targets ?? []).some((t) => {
            if (t.kind !== "card") return false;
            const c = g.cards[t.id];
            return !!c && c.zone === "battlefield" && c.controllerId === pid && kinds.some((k) => new RegExp(`\\b${k}\\b`, "i").test(cardTypeLine(g, c).split("—")[0]!));
          });
          if (!hit) continue;
        }
        if (s.targetsFilter) {
          const filtre = s.targetsFilter;
          if (!(spell.targets ?? []).some((t) => t.kind === "card" && !!g.cards[t.id] && g.cards[t.id]!.zone === "battlefield" && matchesPermanent(g, g.cards[t.id]!, filtre, pid))) continue;
        }
        const fois = s.parCible && s.targetsFilter ? new Set((spell.targets ?? []).flatMap((t) => (t.kind === "card" && g.cards[t.id]?.zone === "battlefield" && matchesPermanent(g, g.cards[t.id]!, s.targetsFilter!, pid) ? [t.id] : []))).size : 1;
        if (s.targetsHost && !(spell.targets ?? []).some((t) => t.kind === "card" && t.id === source.attachedTo)) continue;
        if (s.targetsSource && !(spell.targets ?? []).some((t) => t.kind === "card" && t.id === source.instanceId)) continue;
        if (s.colors.length > 0 && !s.colors.some((c) => spell.colors.includes(c))) continue;
        if (s.colorless && spell.colors.length > 0) continue;
        if (s.types.length > 0 && !s.types.some(has)) continue;
        if (s.notTypes.some(has)) continue;
        if (s.tousTypes && !s.tousTypes.every(has)) continue;
        if (s.nonlegendary && has("legendary")) continue;
        if (s.legendary && !has("legendary")) continue;
        if (s.subtypes && !s.subtypes.some((t) => new RegExp(`\\b${t}\\b`).test(spell.typeLine) || typeLineHasCreatureType(spell.typeLine, spell.oracleText ?? "", t))) continue;
        if (s.chosenType) {
          const chosen = source.chosenType;
          if (!chosen) continue;
          const isCardType = ["artifact", "battle", "creature", "enchantment", "instant", "kindred", "land", "planeswalker", "sorcery"].includes(chosen.toLowerCase());
          if (isCardType ? !has(chosen.toLowerCase()) : !typeLineHasCreatureType(spell.typeLine, spell.oracleText ?? "", chosen)) continue;
        }
        if (s.parSortLance) {
          const lances = g.players[playerId]?.castHistory;
          generic += s.amount * (lances?.turn === g.turn.number ? lances.spells.length : 0);
          continue;
        }
        if (s.perOpponentLifeLost) {
          const lost = g.turnOrder
            .filter((id) => id !== pid && !areTeammates(g, id, pid))
            .reduce((n, id) => n + (g.players[id]!.lifeLost?.turn === g.turn.number ? g.players[id]!.lifeLost!.amount : 0), 0);
          generic += s.amount * lost;
          continue;
        }
        generic += s.perCounter ? s.amount * (source.counters[s.perCounter] ?? 0) : s.per ? s.amount * countValue(g, s.per, source) : s.parNomAuCimetiere ? s.amount * (g.players[playerId]?.zones.graveyard ?? []).filter((id) => id !== spell.id && nomsDeCarte(g, g.cards[id]).some((n) => memeNomQue(n, nomDuSort(g, spell)))).length : s.amount * fois;
        if (s.extraColored) extra += s.extraColored;
        if (s.extraLife) life += s.extraLife;
        if (s.colored) colored.push(...[...s.colored.matchAll(/\{([WUBRG])\}/g)].map((x) => ({ color: x[1]!, toGeneric: !!s.coloredToGeneric })));
      }
    }
  }
  // Seal of the Guildpact : par couleur choisie qu'a le sort (105.2), pour les sorts de son contrôleur.
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    const sceau = g.cards[id]!;
    if (!sceau.couleursChoisies?.length) continue;
    for (const s of staticsOfKind(g, sceau, "moinsCherParCouleurChoisie")) if (s.kind === "moinsCherParCouleurChoisie") generic += s.montant * sceau.couleursChoisies.filter((c) => spell.colors.includes(c)).length;
  }
  // The Pieces Are Coming Together : réductions du joueur jusqu'à la fin du tour (effet d'un sort ou d'une capacité résolus).
  const turnOnes = g.players[playerId]?.costReductionsTurn;
  if (turnOnes?.turn === g.turn.number) {
    for (const r of turnOnes.list) {
      if (r.types.length > 0 && !r.types.some(has)) continue;
      if (r.notTypes.some(has)) continue;
      if (r.faceDown && !spell.faceDown) continue;
      if (r.colors.length > 0 && !r.colors.some((c) => spell.colors.includes(c))) continue;
      generic += r.amount;
    }
  }
  return { generic, colored, extra, life };
}


/**
 * « The next spell you cast this turn costs {1} less » : un sort lancé qui correspond consomme la réduction (elle ne vaut que pour lui). Appelé une fois par sort lancé,
 * après le calcul de son coût (`costReductions` les a comptées).
 */
export function consumeNextReductions(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; faceDown?: boolean }): void {
  const p = g.players[playerId];
  const turnOnes = p?.costReductionsTurn;
  if (!p || turnOnes?.turn !== g.turn.number) return;
  const type = spell.typeLine.toLowerCase();
  const has = (t: string) => new RegExp(`\\b${t}\\b`).test(type);
  p.costReductionsTurn = {
    ...turnOnes,
    list: turnOnes.list.filter((r) => !(r.next && (!r.faceDown || spell.faceDown) && (r.types.length === 0 || r.types.some(has)) && !r.notTypes.some(has) && (r.colors.length === 0 || r.colors.some((c) => spell.colors.includes(c))))),
  };
}


/**
 * Defiler of Faith : les coûts supplémentaires facultatifs « you may pay N life » qui retirent un {C} du coût d'un sort de permanent de cette couleur.
 * Une entrée par source (chaque Defiler offre son propre choix) ; le sort doit être un permanent de la couleur.
 */
export function optionalLifeCosts(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[] }): { sourceId: string; color: string; life: number }[] {
  if (/\b(?:Instant|Sorcery)\b/.test(spell.typeLine)) return [];
  const out: { sourceId: string; color: string; life: number }[] = [];
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOfKind(g, g.cards[id]!, "optionalLifeCost")) {
      if (s.kind === "optionalLifeCost" && spell.colors.includes(s.color)) out.push({ sourceId: id, color: s.color, life: s.life });
    }
  }
  return out;
}


/** Complot : la réduction du coût de l'action spéciale (Doc Aurlock : « Plotting cards from your hand costs {2} less »). */
export function plotCostReduction(g: GameState, playerId: PlayerId): number {
  let total = 0;
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOfKind(g, g.cards[id]!, "plotCostReduction")) if (s.kind === "plotCostReduction") total += s.amount;
  }
  return total;
}


/** Types de terrain de base : un changelin n'en a aucun (seulement des types de créature). */
const AUTRES_SUBTYPES = /^(aura|background|book|plan|vibranium|cartouche|case|class|curse|room|rune|saga|shard|shrine|attraction|blood|bobblehead|clue|contraption|equipment|food|fortification|gold|incubator|infinity|junk|lander|map|mutagen|powerstone|spacecraft|stone|treasure|vehicle|adventure|arcane|lesson|omen|trap)$/i;
const LAND_SUBTYPES = /^(plains|island|swamp|mountain|forest|desert|gate|locus|cave|sphere|town|planet|lair|mine|power-plant|tower|urza's)$/i;


/** Ce sous-type peut-il être un type de créature (et donc venir d'un changelin) ? */
export function isCreatureSubtype(subtype: string): boolean {
  return !LAND_SUBTYPES.test(subtype) && !AUTRES_SUBTYPES.test(subtype) && !/^(creature|artifact|enchantment|land|planeswalker|battle|instant|sorcery|legendary|basic|snow|kindred|tribal)$/i.test(subtype);
}


/** Le permanent est-il un changelin (« Changeling » : tous les types de créature) ? */
export function isChangeling(g: GameState, card: CardInstance): boolean {
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[card.faceIndex];
  return RE_CHANGELIN.test(face?.oracleText ?? data?.oracleText ?? "");
}


/**
 * Ce que le sort lui-même change à son coût (The Great Henge, Blasphemous Act) : positif, il coûte moins.
 * `card` : la carte lancée, vue comme si elle était contrôlée par `playerId`.
 */
/** Strive : le mana ajouté au coût pour chaque cible au-delà de la première (« {2}{R}{2}{R} » pour trois cibles). */
export function striveExtraCost(g: GameState, card: CardInstance, faceIndex: number, targetCount: number): string {
  const s = staticsOfData(g.cardData[card.cardId], faceIndex).find((x) => x.kind === "striveCost");
  return s?.kind === "striveCost" ? s.cost.repeat(Math.max(0, targetCount - 1)) : "";
}


export function selfCostReduction(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number, castTargets?: { kind: "card" | "player"; id: string }[], bargained = false): number {
  const source = { ...card, controllerId: playerId };
  let total = 0;
  for (const s of staticsOfData(g.cardData[card.cardId], faceIndex)) {
    if (s.kind !== "selfCost") continue;
    if (s.when && !staticConditionHolds(g, s.when, source, castTargets)) continue;
    if (s.bargained && !bargained) continue;
    if (s.duCimetiere && card.zone !== "graveyard") continue;
    if (s.colored) continue;
    const n = s.amount * (s.per ? countValue(g, s.per, source) : s.x ? countValue(g, s.x, source) : 1);
    total += s.plafond === undefined ? n : Math.min(n, s.plafond);
  }
  return total;
}


/** Ertai's Scorn, Khalni Hydra : les mana colorés que le sort lui-même retire de son coût (« costs {G} less to cast for each green creature you control », 118.7). */
export function selfCostColored(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number, castTargets?: { kind: "card" | "player"; id: string }[], bargained = false): ColoredReduction[] {
  const source = { ...card, controllerId: playerId };
  const out: ColoredReduction[] = [];
  for (const s of staticsOfData(g.cardData[card.cardId], faceIndex)) {
    if (s.kind !== "selfCost" || !s.colored) continue;
    if (s.when && !staticConditionHolds(g, s.when, source, castTargets)) continue;
    if (s.bargained && !bargained) continue;
    const n = s.per ? Math.max(0, countValue(g, s.per, source)) : 1;
    for (let i = 0; i < n; i++) out.push(...[...s.colored.matchAll(/\{([WUBRG])\}/g)].map((x) => ({ color: x[1]!, toGeneric: false })));
  }
  return out;
}


/** La ligne de type a-t-elle ce type de créature ? Changelin : tous les types de créature. */
export function typeLineHasCreatureType(typeLine: string, oracleText: string, subtype: string): boolean {
  // « Time Lord » (un seul type, 205.3m) : ni « Time » ni « Lord ».
  if (new RegExp(/^time lord$/i.test(subtype) ? "\\bTime Lord\\b" : `(?<!Time )\\b${subtype}\\b(?! Lord)`, "i").test(typeLine)) return true;
  if (RE_TYPES_AUSSI.exec(oracleText)?.[1]!.split(/,? and |, /).some((t) => t.toLowerCase() === subtype.toLowerCase())) return true;
  return isCreatureSubtype(subtype) && RE_CREATURE_KINDRED.test(typeLine) && (typeLine.includes(TOUS_LES_TYPES) || RE_CHANGELIN.test(oracleText));
}


/** Les types de créature imprimés d'une carte (« * » : tous, Changelin). */
export function typesDeCreatureImprimes(typeLine: string, oracleText: string): string[] {
  if (!RE_CREATURE_KINDRED.test(typeLine)) return [];
  if (typeLine.includes(TOUS_LES_TYPES) || RE_CHANGELIN.test(oracleText)) return ["*"];
  return `${(typeLine.split("—")[1] ?? "").split("//")[0]!} ${(RE_TYPES_AUSSI.exec(oracleText)?.[1] ?? "").replace(/,| and/g, "")}`.trim().replace(/\bTime Lord\b/g, "Time_Lord").split(/\s+/).map((t) => t.replace("_", " ")).filter((t) => t && isCreatureSubtype(t));
}


/** Deux cartes partagent-elles un type de créature (Changelin compris) ? */
export function sharesCreatureType(a: { typeLine: string; oracleText: string }, b: { typeLine: string; oracleText: string }): boolean {
  const types = (t: string) => (RE_CREATURE_KINDRED.test(t) ? (t.split("—")[1] ?? "").split("//")[0]!.trim().replace(/\bTime Lord\b/g, "Time_Lord").split(/\s+/).filter(Boolean) : []);
  const changeling = (c: { typeLine: string; oracleText: string }) => RE_CREATURE_KINDRED.test(c.typeLine) && (c.typeLine.includes(TOUS_LES_TYPES) || RE_CHANGELIN.test(c.oracleText));
  const ta = types(a.typeLine);
  const tb = types(b.typeLine);
  if (changeling(a) && (changeling(b) || tb.length > 0)) return true;
  if (changeling(b) && ta.length > 0) return true;
  return ta.some((t) => tb.includes(t));
}


/** Le permanent a-t-il ce type de créature (Changelin compris) ? */
export function hasCreatureType(g: GameState, card: CardInstance, subtype: string): boolean {
  return stateHasCreatureType(stateOf(g, card), subtype);
}


/** Le genre d'une capacité activée, pour « Cycling abilities you activate », « Boast abilities », « Loyalty abilities »… */
export function abilityKeywordOf(ability: { text: string; equip?: boolean; boast?: boolean; powerUp?: boolean; exhaust?: boolean; cost: { loyalty?: number; loyaltyX?: boolean } }): string | undefined {
  if (ability.equip) return "equip";
  if (ability.boast) return "boast";
  if (ability.powerUp) return "powerUp";
  if (ability.exhaust) return "exhaust";
  if (ability.cost.loyalty !== undefined || ability.cost.loyaltyX) return "loyalty";
  if (/^(?:basic land|[a-z]+)?cycling\b/i.test(ability.text)) return "cycling";
  if (/^(?:commander )?ninjutsu\b/i.test(ability.text)) return "ninjutsu";
  return undefined;
}


/**
 * Hausses et baisses du coût d'une capacité activée par les statiques des permanents (601.2f) : Heartstone, Zirda, Suppression Field, Fluctuator, Eidolon of Obstruction…
 * Rend le mana générique ajouté, celui retiré, et celui que les baisses « ne peuvent pas ramener sous un mana » (`limited`).
 */
export function abilityCostMods(g: GameState, actorId: PlayerId, card: CardInstance, ability: Parameters<typeof abilityKeywordOf>[0] & { mana: boolean }, targets: Target[] = []): { more: number; less: number; lessMinOne: number } {
  const out = { more: 0, less: 0, lessMinOne: 0 };
  if (ability.mana) return out;
  const keyword = abilityKeywordOf(ability);
  for (const pid of g.turnOrder) {
    for (const source of [...g.players[pid]!.zones.battlefield.map((id) => g.cards[id]!), ...commandObjectsOf(g, pid)]) {
      for (const s of source.zone === "command" ? staticsOfOrEmblem(g, source).filter((x) => x.kind === "abilityCostMod") : staticsOfKind(g, source, "abilityCostMod")) {
        if (s.kind !== "abilityCostMod") continue;
        if (s.keyword && s.keyword !== keyword) continue;
        if (s.activator === "you" && actorId !== pid) continue;
        if (s.activator === "opponents" && (actorId === pid || areTeammates(g, actorId, pid))) continue;
        if (s.turn === "yours" && !(isActivePlayer(g, pid))) continue;
        if (s.premiereSurMaCreature && g.players[actorId]?.activationSurMaCreature === g.turn.number) continue;
        if (s.nomChoisi && !nomsDeCarte(g, card).some((n) => memeNomQue(n, source.chosenType))) continue;
        if (s.enchanted && card.attachedTo !== source.instanceId && source.attachedTo !== card.instanceId) continue;
        if (s.sourceZone === "graveyard" ? card.zone !== "graveyard" : card.zone === "graveyard") continue;
        if (s.source) {
          const f: PermFilter = s.sourceZone === "graveyard" ? { ...s.source, whose: "all" } : s.source;
          if (s.sourceZone === "graveyard" && s.source.whose === "you" && card.ownerId !== pid) continue;
          if (!matchesFilter(g, card, f, { ...source, controllerId: pid })) continue;
        }
        if (s.when && !staticConditionHolds(g, s.when, { ...source, controllerId: pid })) continue;
        if (s.targeting) {
          const cibles = targets.flatMap((t) => (t.kind === "card" && g.cards[t.id] ? [g.cards[t.id]!] : []));
          const t = s.targeting;
          if (!cibles.some((c) => (t.source ? c.instanceId === source.instanceId : t.enchanted ? source.attachedTo === c.instanceId : true) && (!t.filter || matchesPermanent(g, c, t.filter, pid)))) continue;
        }
        const n = s.amount * (s.per ? Math.max(0, countValue(g, s.per, { ...source, controllerId: pid })) : 1);
        if (s.more) out.more += n;
        else if (s.minOne) out.lessMinOne += n;
        else out.less += n;
      }
    }
  }
  return out;
}
