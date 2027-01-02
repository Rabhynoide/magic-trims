import { auMoinsPermanents, basePT, characteristics, characteristicsBeforePT, compterPermanents, parseTypeLine, offBattlefieldTypeLine, printedState, stateTypeLine, type CardState } from "./layers.js";
import { areTeammates } from "./modes.js";
import { creatureStats } from "./combat.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";
import { type CountSpec, type PermFilter, filterHooks } from "./statics-types.js";
import { hasCreatureType, isCreatureSubtype } from "./statics-couts.js";
import { battlefield, devotionBonus } from "./statics-acces.js";
import { isSuspended } from "./statics-mots-cles.js";
import { colorsAmongPermanents, goadersOf, partySize } from "./statics-divers.js";
import { porteLeNom, valeurDecompte } from "./statics-decomptes.js";
import { estTransforme } from "./statics-conditions-en-plus.js";
import { filtreParNom, nomsExilesPar } from "./statics-noms.js";
import { CARD_TYPES, belowHalfStartingLife, isRingBearer, startingLifeOf, thisTurn } from "./statics-conditions.js";

/** La ligne de type actuelle : la carte, puis les effets des couches 3 à 4 (613.1d). */
export function cardTypeLine(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  const printed = data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
  if (card.zone !== "battlefield" || card.faceDown) return (!card.faceDown && offBattlefieldTypeLine(g, card)) || printed;
  // Les types : couches 1 à 4 ; la couche 7 ne les change pas (613.4).
  const st = characteristicsBeforePT(g, card);
  const now = stateTypeLine(st);
  const base = parseTypeLine(printed);
  return sameStrings(base.types, st.types) && sameStrings(base.subtypes, st.subtypes) && sameStrings(base.supertypes, st.supertypes) ? printed : now;
}


function sameStrings(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}


/** Les caractéristiques d'un permanent ou d'une carte : celles des couches sur le champ de bataille, imprimées ailleurs. */
export function stateOf(g: GameState, card: CardInstance): CardState {
  return card.zone === "battlefield" ? characteristics(g, card) : printedState(g, card);
}


/** Permanent modifié (700.9) : un marqueur, un Équipement attaché, ou une Aura attachée que son contrôleur contrôle. */
export function isModified(g: GameState, card: CardInstance): boolean {
  if (Object.values(card.counters).some((n) => n > 0)) return true;
  return Object.values(g.cards).some((c) => {
    if (c.zone !== "battlefield" || c.attachedTo !== card.instanceId) return false;
    const tl = g.cardData[c.cardId]?.typeLine ?? "";
    return /\bEquipment\b/.test(tl) || (/\bAura\b/.test(tl) && c.controllerId === card.controllerId);
  });
}


/**
 * Âme liée (702.95b) : la source ou sa créature appariée, tant que les deux sont appariées sur le champ de bataille sous le même contrôleur.
 * Sans test « créature » ici (appelé pendant les couches) : l'appariement prend fin ailleurs quand l'une cesse d'être une créature (702.95e).
 */
function pairedWithSource(g: GameState, card: CardInstance, source: { instanceId: string; controllerId: PlayerId }): boolean {
  const src = g.cards[source.instanceId];
  const other = src?.pairedWith ? g.cards[src.pairedWith] : undefined;
  if (!src || !other || src.zone !== "battlefield" || other.zone !== "battlefield" || other.pairedWith !== src.instanceId || other.controllerId !== src.controllerId) return false;
  return card.instanceId === src.instanceId || card.instanceId === other.instanceId;
}


/** Le permanent correspond-il au filtre ? `source` : le permanent qui porte l'effet. */
export function matchesFilter(g: GameState, card: CardInstance, filter: PermFilter, source: { instanceId: string; controllerId: PlayerId; chosenType?: string }): boolean {
  // Les tests qui ne regardent pas les caractéristiques d'abord : calculer les couches d'un permanent écarté d'avance
  // (« you control » face à un permanent adverse) coûte cher quand un effet compte des permanents (Jodah).
  if (filter.others && card.instanceId === source.instanceId) return false;
  if (filter.self && card.instanceId !== source.instanceId) return false;
  if (filter.paired && !pairedWithSource(g, card, source)) return false;
  if (filter.whose === "you" && card.controllerId !== source.controllerId) return false;
  if (filter.whose === "enchante" && g.cards[source.instanceId]?.attachedPlayer !== card.controllerId) return false;
  if (filter.whose === "equipe" && card.controllerId !== source.controllerId && !areTeammates(g, card.controllerId, source.controllerId)) return false;
  if (filter.whose === "opponents" && (card.controllerId === source.controllerId || areTeammates(g, card.controllerId, source.controllerId))) return false;
  if (filter.monarchControls && card.controllerId !== g.monarch) return false;
  // Sans condition de force ou d'endurance, les couches 1 à 6 suffisent (613.4 : la couche 7 ne change rien d'autre).
  const st = filter.stat || filter.exactPT || filter.forceSousLaSource || card.zone !== "battlefield" ? stateOf(g, card) : characteristicsBeforePT(g, card);
  return matchesFilterState(g, card, st, filter, source);
}


/** Une Aura (303.4) ou un Équipement (301.5) est attaché à ce permanent. */
function aUnAttache(g: GameState, card: CardInstance, sorte: string): boolean {
  return Object.values(g.cards).some((c) => c.attachedTo === card.instanceId && c.zone === "battlefield" && wordRe(sorte).test(g.cardData[c.cardId]?.typeLine ?? ""));
}


/** Le numéro du dernier tour terminé de ce joueur. */
function dernierTourDe(g: GameState, playerId: string): number | undefined {
  return g.players[playerId]?.lastTurnEnded;
}


const wordRes = new Map<string, RegExp>();

/** `\\bmot\\b`, insensible à la casse, compilé une seule fois (appelé pour chaque permanent compté). */
function wordRe(t: string): RegExp {
  let re = wordRes.get(t);
  if (!re) wordRes.set(t, (re = new RegExp(`\\b${t}\\b`, "i")));
  return re;
}


/**
 * La même règle sur des caractéristiques déjà calculées (`st`) : le moteur de couches l'appelle en cours de route,
 * avec l'état du permanent à ce stade des couches (613.5).
 */
export function matchesFilterState(g: GameState, card: CardInstance, st: CardState, filter: PermFilter, source: { instanceId: string; controllerId: PlayerId; chosenType?: string }): boolean {
  if (filter.others && card.instanceId === source.instanceId) return false;
  if (filter.attaqueAuDernierTour && (card.attackedTurn === undefined || card.attackedTurn !== dernierTourDe(g, card.controllerId))) return false;
  if (filter.self) return card.instanceId === source.instanceId;
  if (filter.suspecte && !card.suspected) return false;
  if (filter.paired && !pairedWithSource(g, card, source)) return false;
  if (filter.whose === "you" && card.controllerId !== source.controllerId) return false;
  if (filter.whose === "enchante" && g.cards[source.instanceId]?.attachedPlayer !== card.controllerId) return false;
  if (filter.whose === "equipe" && card.controllerId !== source.controllerId && !areTeammates(g, card.controllerId, source.controllerId)) return false;
  if (filter.whose === "opponents" && (card.controllerId === source.controllerId || areTeammates(g, card.controllerId, source.controllerId))) return false;
  if (filter.monarchControls && card.controllerId !== g.monarch) return false;
  if (filter.joueurAChoisi && g.cards[source.instanceId]?.choixDesJoueurs?.[card.controllerId] !== filter.joueurAChoisi) return false;
  const typeLine = stateTypeLine(st);
  const has = (t: string) => wordRe(t).test(typeLine);
  if (!filter.types.every(has) && !(filter.orSubtype && stateHasCreatureType(st, filter.orSubtype))) return false;
  if (filter.notTypes?.some(has)) return false;
  if (filter.ringBearer && !isRingBearer(g, card)) return false;
  if (filter.nonbasic && st.supertypes.includes("Basic")) return false;
  if (filter.basic && !st.supertypes.includes("Basic")) return false;
  if (filter.snow && !st.supertypes.includes("Snow")) return false;
  if (filter.nonsnow && st.supertypes.includes("Snow")) return false;
  if (filter.notSubtype && stateHasCreatureType(st, filter.notSubtype)) return false;
  if (filter.legendary && !has("legendary")) return false;
  if (filter.nonlegendary && has("legendary")) return false;
  if (filter.historic && !has("artifact") && !has("legendary") && !stateHasCreatureType(st, "Saga") && !st.subtypes.includes("Saga")) return false;
  if (filter.anyOf && !filter.anyOf.some((f) => matchesFilterState(g, card, st, f, source))) return false;
  if (filter.named && !porteLeNom(g, card, filter.named, source.instanceId, st.name)) return false;
  if (filter.memeNomQueLaSource) {
    const nomDe = (c: CardInstance) => g.cardData[c.cardId]?.faces?.[c.faceIndex]?.name ?? g.cardData[c.cardId]?.name;
    const src = g.cards[source.instanceId];
    if (!src || src.faceDown || card.faceDown || (st.name ?? nomDe(card)) !== (characteristicsBeforePT(g, src).name ?? nomDe(src))) return false;
  }
  if (filter.nomExile && (card.faceDown || !nomsExilesPar(g, source.instanceId).includes(st.name ?? g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name ?? ""))) return false;
  if (filter.nomChoisi && !(!card.faceDown && filtreParNom(filter, st.name ?? g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name, g.cards[source.instanceId] ?? source))) return false;
  if (filter.basePTIs !== undefined) {
    const b = basePT(g, card);
    if (b.power !== filter.basePTIs && b.toughness !== filter.basePTIs) return false;
  }
  if (filter.base) {
    const b = basePT(g, card);
    if (b.power !== filter.base.power || (filter.base.toughness !== undefined && b.toughness !== filter.base.toughness)) return false;
  }
  // Hors du champ de bataille, la source compte telle qu'elle est (`forceSousLaSource` : seulement des permanents).
  if (filter.forceSousLaSource) {
    const src = g.cards[source.instanceId];
    if (!src || st.power >= stateOf(g, src).power) return false;
  }
  if (filter.attachedToCreature) {
    const host = card.attachedTo ? g.cards[card.attachedTo] : undefined;
    if (!host || host.zone !== "battlefield" || !stateTypeLine(characteristicsBeforePT(g, host)).includes("Creature")) return false;
  }
  if (filter.aussiSousType && !stateHasCreatureType(st, filter.aussiSousType)) return false;
  if (filter.anySubtype && !filter.anySubtype.some((t) => stateHasCreatureType(st, t))) return false;
  if (filter.enchantedByYou && (!source || !Object.values(g.cards).some((c) => c.attachedTo === card.instanceId && c.zone === "battlefield" && c.controllerId === source.controllerId && wordRe("Aura").test(cardTypeLine(g, c))))) return false;
  if (filter.porte && !aUnAttache(g, card, filter.porte)) return false;
  if ((filter.enchanted || filter.equipped) && !aUnAttache(g, card, filter.enchanted ? "Aura" : "Equipment")) return false;
  if (filter.token && !card.isToken) return false;
  if (filter.nontoken && card.isToken) return false;
  if (filter.commander && !card.isCommander) return false;
  if (filter.commander === false && card.isCommander) return false;
  if (filter.owned && card.ownerId !== source.controllerId) return false;
  if (filter.notOwned && card.ownerId === source.controllerId) return false;
  if (filter.attacking && !g.combat?.attackers[card.instanceId]) return false;
  if (filter.attackingOpponents) {
    const attacked = g.combat?.attackers[card.instanceId];
    if (!attacked || g.combat?.attackTargets?.[card.instanceId] || attacked === source.controllerId || areTeammates(g, attacked, source.controllerId)) return false;
  }
  if (filter.blocking && !g.combat?.blockers[card.instanceId]) return false;
  if (filter.unblocked && !(g.combat?.attackers[card.instanceId] && g.combat.blocksDeclared.includes(g.combat.attackers[card.instanceId]!) && !g.combat.blocked.includes(card.instanceId))) return false;
  if (filter.attackedThisTurn && card.attackedTurn !== g.turn.number) return false;
  if (filter.enteredThisTurn && card.enteredTurn !== g.turn.number) return false;
  if (filter.enteredUnder && card.enteredUnder !== undefined && card.enteredUnder !== card.controllerId) return false;
  if (filter.tapped && !card.tapped) return false;
  if (filter.untapped && card.tapped) return false;
  // Butch DeLoria : « Rogue and/or Snake » : l'un ou l'autre sous-type.
  if (filter.subtype && !stateHasCreatureType(st, filter.subtype) && !(filter.orSubtype && stateHasCreatureType(st, filter.orSubtype))) return false;
  if (filter.chosenType && (!source.chosenType || !stateHasCreatureType(st, source.chosenType))) return false;
  if (filter.chosenColor && (!source.chosenType || !st.colors.includes(source.chosenType))) return false;
  if (filter.colors && !filter.colors.some((c) => st.colors.includes(c))) return false;
  if (filter.notColors?.some((c) => st.colors.includes(c))) return false;
  if (filter.withCounter && (card.counters[filter.withCounter] ?? 0) <= 0) return false;
  if (filter.sansMarqueur && (card.counters[filter.sansMarqueur] ?? 0) > 0) return false;
  if (filter.withNonManaActivated && !(filterHooks.nonManaActivated?.(g, card) ?? false)) return false;
  if (filter.counters && Object.values(card.counters).some((n) => n > 0) !== (filter.counters === "any")) return false;
  if (filter.modified && !isModified(g, card)) return false;
  if (filter.multicolored && st.colors.length < 2) return false;
  if (filter.monocolored && st.colors.length !== 1) return false;
  if (filter.goaded && goadersOf(g, card).length === 0) return false;
  if (filter.colorless && st.colors.length > 0) return false;
  if (filter.faceDown !== undefined && !!card.faceDown !== filter.faceDown) return false;
  if (filter.exactPT && (st.power !== filter.exactPT.power || st.toughness !== filter.exactPT.toughness)) return false;
  if (filter.stat) {
    const v = st[filter.stat.stat];
    if (filter.stat.cmp === "ge" ? v < filter.stat.n : v > filter.stat.n) return false;
  }
  if (filter.valeurMin !== undefined && valeurDe(g, card) < filter.valeurMin) return false;
  if (filter.valeurPaire && valeurDe(g, card) % 2 !== 0) return false;
  if (filter.valeur && (filter.valeur.cmp === "ge" ? valeurDe(g, card) < filter.valeur.n : valeurDe(g, card) > filter.valeur.n)) return false;
  if (filter.plusGrandeValeur && battlefield(g).some((c) => c.instanceId !== card.instanceId && valeurDe(g, c) > valeurDe(g, card) && characteristicsBeforePT(g, c).types.includes("Creature"))) return false;
  if (filter.attaque) {
    const vise = g.combat?.attackers[card.instanceId];
    if (!vise || g.combat?.attackTargets?.[card.instanceId]) return false;
    if (filter.attaque === "enchante" ? vise !== g.cards[source.instanceId]?.attachedPlayer : filter.attaque === "source" ? vise !== source.controllerId : !g.cards[source.instanceId]?.chosenPlayers?.includes(vise)) return false;
  }
  if (filter.transforme && !estTransforme(g, card)) return false;
  if (filter.sansCapacite && !sansAucuneCapacite(g, card, st)) return false;
  if (filter.withKeyword) {
    const has = filter.withKeyword.keywords.some((k) => stateHasKeyword(g, card, st, k));
    if (has === !!filter.withKeyword.without) return false;
  }
  return true;
}


/** La valeur de mana d'un permanent (202.3) : nulle face cachée (708.2a). */
const valeurDe = (g: GameState, card: CardInstance): number => (card.faceDown ? 0 : (g.cardData[card.cardId]?.manaValue ?? 0));

/** « with no abilities » : rien d'imprimé (ou tout est perdu) et rien de reçu ; un texte de rappel n'est pas une capacité. */
function sansAucuneCapacite(g: GameState, card: CardInstance, st: CardState): boolean {
  if (st.keywords.length > 0 || st.abilities.length > 0) return false;
  if (st.noPrinted || card.faceDown) return true;
  const data = g.cardData[card.cardId];
  return !(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "").replace(/\([^)]*\)/g, "").trim();
}


/**
 * Ces caractéristiques ont-elles ce mot-clé (en minuscules) ? Les mots-clés gagnés (couche 6) et les imprimés : sans passer par
 * `grantedTo`, que la lecture d'un filtre ne doit pas rappeler (boucle) ; l'ordre des couches n'est donc pas celui de 613.8 pour
 * un mot-clé donné par un autre seigneur (approximation connue).
 */
export function stateHasKeyword(g: GameState, card: CardInstance, st: CardState, keyword: string): boolean {
  // Toxique (702.164) : « creatures with toxic » = n'importe quel toxique N, imprimé ou donné.
  const matches = (k: string) => k === keyword || (keyword === "toxic" && /^toxic \d+$/.test(k));
  if (st.keywords.some(matches)) return true;
  if (st.noPrinted || st.lost?.includes(keyword) || card.faceDown) return false;
  const data = g.cardData[card.cardId];
  const text = (data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "").split("\n");
  return text.some((line) => {
    const clean = line.replace(/\([^)]*\)/g, "").trim();
    return !clean.includes(".") && clean.split(/[,;]\s*/).some((part) => matches(part.toLowerCase()));
  });
}


/** Ces caractéristiques comptent-elles ce type de créature (Changelin compris) ? */
export function stateHasCreatureType(st: CardState, subtype: string): boolean {
  if (st.subtypes.some((t) => t.toLowerCase() === subtype.toLowerCase())) return true;
  const changeling = (st.changeling && !st.noPrinted) || st.keywords.includes("changeling") || !!st.allCreatureTypes;
  return changeling && isCreatureSubtype(subtype) && st.types.some((t) => t === "Creature" || t === "Kindred" || t === "Tribal");
}


/** Les types de créature de ces caractéristiques (205.3m) ; `["*"]` : tous (Changelin). */
export function typesDeCreatureDe(st: CardState): string[] {
  if (!st.types.some((t) => t === "Creature" || t === "Kindred" || t === "Tribal")) return [];
  if ((st.changeling && !st.noPrinted) || st.keywords.includes("changeling") || st.allCreatureTypes) return ["*"];
  return st.subtypes.filter(isCreatureSubtype);
}

/** Les types de créature d'un permanent. */
export function typesDeCreature(g: GameState, card: CardInstance): string[] {
  return card.faceDown ? [] : typesDeCreatureDe(stateOf(g, card));
}

/** Ces deux listes de types de créature en ont-elles un en commun (« * » : tous les types) ? */
export function partagentUnType(a: string[], b: string[]): boolean {
  if (a.includes("*")) return b.length > 0;
  if (b.includes("*")) return a.length > 0;
  return a.some((t) => b.includes(t));
}

/** Le nombre de types de créature du jeu (205.3m, Time Lord compris) : un Changelin les a tous. */
export const NOMBRE_DE_TYPES_DE_CREATURE = 324;

/** Le plus grand nombre de ces listes de types qui ont un type en commun. */
export function plusGrandGroupeDuMemeType(listes: string[][]): number {
  const tous = listes.filter((l) => l.includes("*")).length;
  const compte = new Map<string, number>();
  for (const l of listes) if (!l.includes("*")) for (const t of new Set(l)) compte.set(t, (compte.get(t) ?? 0) + 1);
  return tous + Math.max(0, ...compte.values());
}

/** Les permanents qui correspondent au filtre, vus depuis la source. */
function permanentsMatching(g: GameState, filter: PermFilter, source: CardInstance): CardInstance[] {
  return battlefield(g).filter((c) => matchesFilter(g, c, filter, source));
}


/** Le décompte atteint-il `min` ? Les permanents sont parcourus dans le même ordre que `countValue`, jusqu'à `min`. */
export function countAtLeast(g: GameState, spec: CountSpec, source: CardInstance, min: number): boolean {
  if (spec.kind !== "permanents" || !g.players[source.controllerId]) return countValue(g, spec, source) >= min;
  if (min <= 0) return true;
  const known = auMoinsPermanents(g, spec.filter, source, min, () => battlefield(g));
  if (known !== undefined) return known;
  let n = 0;
  for (const c of battlefield(g)) if (matchesFilter(g, c, spec.filter, source) && ++n >= min) return true;
  return false;
}


/** La valeur d'un nombre lu dans le texte (« for each … ») pour ce permanent. */
export function countValue(g: GameState, spec: CountSpec, source: CardInstance): number {
  const me = g.players[source.controllerId];
  if (!me) return 0;
  switch (spec.kind) {
    case "greatestExileMv":
      return Object.values(g.cards).reduce((n, c) => (c.zone === "exile" ? Math.max(n, g.cardData[c.cardId]?.manaValue ?? 0) : n), 0);
    case "commanderCasts":
      return Object.values(me.commanderCasts ?? {}).reduce((n, c) => n + c, 0);
    case "hand":
      return me.zones.hand.length;
    case "graveyard": {
      const choisis = g.cards[source.instanceId]?.chosenPlayers ?? [];
      const players = spec.whose === "you" ? [me] : spec.whose === "chosen" ? choisis.map((id) => g.players[id]!).filter((p) => !p.hasConceded) : g.turnOrder.map((id) => g.players[id]!);
      const nombre = (ids: string[]) => ids
        .filter((id) => {
          const tl = g.cardData[g.cards[id]!.cardId]?.typeLine ?? "";
          const has = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(tl);
          return (spec.anyOf ? spec.types.some(has) : spec.types.every(has)) && !(spec.notTypes ?? []).some(has);
        })
        .filter((id) => !spec.subtype || hasCreatureType(g, g.cards[id]!, spec.subtype))
        .filter((id) => !spec.other || id !== source.instanceId).length;
      // Swimmer in Nightmares : « in a single graveyard » : le cimetière le plus rempli.
      return spec.whose === "single" ? Math.max(0, ...players.map((p) => nombre(p.zones.graveyard))) : nombre(players.flatMap((p) => p.zones.graveyard));
    }
    case "exiledWith":
      return Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === source.instanceId && (!spec.type || new RegExp(`\\b${spec.type}\\b`).test(cardTypeLine(g, c)))).length;
    case "desGardesPareils": {
      const des = source.desGardes?.moves === (source.moves ?? 0) ? source.desGardes.des : [];
      return Math.max(0, ...des.map((d) => des.filter((x) => x.valeur === d.valeur).length));
    }
    case "selfCounters":
      return spec.counter === "*" ? Object.values(source.counters).reduce((n, v) => n + (v ?? 0), 0) : (source.counters[spec.counter] ?? 0);
    case "selfCounterKinds":
      return Object.values(source.counters).filter((v) => (v ?? 0) > 0).length;
    case "ownCounters":
    case "ownColors":
      return 0; // lu permanent par permanent par la couche 7c (layers.ts)
    case "suspended":
      return (g.players[source.controllerId]?.zones.exile ?? []).filter((id) => isSuspended(g, g.cards[id]!)).length;
    case "countersEverywhere":
      return (
        Object.values(g.players).reduce((n, p) => n + (p.hasConceded ? 0 : Object.values(p.counters).reduce((m, v) => m + (v ?? 0), 0) + (p.poison ?? 0)), 0) +
        Object.values(g.cards).reduce((n, c) => n + (c.zone === "battlefield" ? Object.values(c.counters).reduce((m, v) => m + (v ?? 0), 0) : 0), 0)
      );
    case "countersAmong":
      return permanentsMatching(g, spec.filter, source).reduce((n, c) => n + (spec.counter === "*" ? Object.values(c.counters).reduce((a, v) => a + (v ?? 0), 0) : (c.counters[spec.counter] ?? 0)), 0);
    case "fixed":
      return spec.n;
    case "sum":
      return spec.parts.reduce((n, p) => n + countValue(g, p, source), 0);
    case "manaFlottant":
      return Object.values(g.players[source.controllerId]?.manaPool ?? {}).reduce((n: number, v) => n + (typeof v === "number" ? v : 0), 0);
    case "permanents":
      return compterPermanents(g, spec.filter, source, () => battlefield(g)) ?? permanentsMatching(g, spec.filter, source).length;
    case "colors":
      return colorsAmongPermanents(g, source.controllerId, spec.filter, source).length;
    case "power": {
      const powers = permanentsMatching(g, spec.filter, source).map((c) => (spec.toughness ? creatureStats(g, c).toughness : creatureStats(g, c).power));
      return spec.total ? powers.reduce((a, b) => a + Math.max(0, b), 0) : Math.max(0, ...powers);
    }
    case "greatestManaValue": {
      // 202.3 : la valeur de mana d'un permanent (jeton copie compris) est celle de ses valeurs copiables ; un jeton sans coût vaut 0.
      const mv = (c: CardInstance) => g.cardData[c.cardId]?.manaValue ?? 0;
      const fromBattlefield = permanentsMatching(g, spec.permanents, source).map(mv);
      const fromGraveyard = (spec.graveyardNotTypes ? me.zones.graveyard : [])
        .map((id) => g.cards[id]!)
        .filter((c) => !spec.graveyardNotTypes!.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "")))
        .map(mv);
      return Math.max(0, ...fromBattlefield, ...fromGraveyard);
    }
    case "presagees":
      return me.zones.exile.filter((id) => g.cards[id]!.castPermission?.foretell !== undefined).length;
    case "graveyardManaValues":
      return new Set(
        me.zones.graveyard
          .filter((id) => !spec.types || spec.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")))
          .map((id) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0),
      ).size;
    case "attackingYou":
      return Object.entries(g.combat?.attackers ?? {}).filter(([a, p]) => p === me.id && !g.combat?.attackTargets?.[a]).length;
    case "opponentMostPermanents":
      return Math.max(
        0,
        ...g.turnOrder
          .filter((id) => id !== me.id && !g.players[id]!.hasConceded && !areTeammates(g, id, me.id))
          .map((id) => g.players[id]!.zones.battlefield.filter((c) => matchesFilter(g, g.cards[c]!, spec.filter, { instanceId: source.instanceId, controllerId: id })).length),
      );
    case "domain": {
      const basics = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
      return basics.filter((t) => battlefield(g).some((c) => c.controllerId === source.controllerId && stateTypeLine(stateOf(g, c)).includes("Land") && stateOf(g, c).subtypes.includes(t))).length;
    }
    case "opponents":
      return g.turnOrder.filter((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && (!spec.poisonAtLeast || g.players[id]!.poison >= spec.poisonAtLeast) && (!spec.belowHalfStarting || belowHalfStartingLife(g, id)) && (!spec.attacked || (g.players[source.controllerId]!.attackedPlayersTurn?.turn === g.turn.number && g.players[source.controllerId]!.attackedPlayersTurn!.ids.includes(id))) && (!spec.attackedThisCombat || Object.entries(g.combat?.attackers ?? {}).some(([a, p]) => p === id && !g.combat?.attackTargets?.[a] && g.cards[a]?.controllerId === source.controllerId)) && thisTurn(g, g.players[id]!.drawsThisTurn) >= (spec.drewAtLeast ?? 0) && thisTurn(g, g.players[id]!.landsEnteredThisTurn) >= (spec.landsAtLeast ?? 0)).length;
    case "joueurs":
      return g.turnOrder.filter((id) => !g.players[id]!.hasConceded).length;
    case "party":
      return partySize(g, source.controllerId);
    case "playersLost":
      return g.turnOrder.filter((id) => g.players[id]!.hasConceded).length;
    case "playerCounters": {
      const players = spec.whose === "you" ? [me] : g.turnOrder.filter((id) => id !== me.id && !areTeammates(g, id, me.id)).map((id) => g.players[id]!);
      return players.reduce((n, p) => n + (spec.counter === "poison" ? p.poison : (p.counters?.[spec.counter] ?? 0)), 0);
    }
    case "lifeGainedThisTurn":
      return me.lifeGainedThisTurn?.turn === g.turn.number ? me.lifeGainedThisTurn.amount : 0;
    case "lifeLostThisTurn":
      return me.lifeLost?.turn === g.turn.number ? me.lifeLost.amount : 0;
    case "energySpentThisTurn":
      return me.energySpent?.turn === g.turn.number ? me.energySpent.amount : 0;
    case "manaVertEnReserve":
      return me.manaPool.G ?? 0;
    case "manaEnReserve":
      return Object.values(me.manaPool).reduce((n, v) => n + v, 0) + (me.restrictedMana?.length ?? 0);
    case "vieSousDepart":
      return Math.max(0, startingLifeOf(g, me.id) - me.life);
    case "lifeTotal":
      return me.life;
    case "commanderManaValue": {
      const values = Object.values(g.cards).filter((c) => c.isCommander && c.ownerId === me.id && (!spec.visible || c.zone === "battlefield" || c.zone === "command")).map((c) => g.cardData[c.cardId]?.manaValue ?? 0);
      return values.length === 0 ? 0 : Math.max(...values);
    }
    case "opponentLife": {
      const lives = g.turnOrder.filter((id) => id !== me.id && !g.players[id]!.hasConceded && !areTeammates(g, id, me.id)).map((id) => g.players[id]!.life);
      return lives.length === 0 ? 0 : spec.which === "lowest" ? Math.min(...lives) : Math.max(...lives);
    }
    case "devotion":
      // 700.5 : chaque symbole de mana qui contient l'une des couleurs compte une fois (hybrides compris).
      return battlefield(g)
        .filter((c) => c.controllerId === me.id && !c.faceDown)
        .reduce((n, c) => {
          const data = g.cardData[c.cardId];
          const cost = data?.faces?.[c.faceIndex]?.manaCost || data?.manaCost || "";
          return n + [...cost.matchAll(/\{([^}]+)\}/g)].filter((m) => m[1]!.toUpperCase().split("/").some((s) => spec.colors.includes(s))).length;
        }, devotionBonus(g, me.id));
    case "namedPermanents":
      return new Set(permanentsMatching(g, spec.filter, source).map((c) => stateOf(g, c).name ?? g.cardData[c.cardId]?.faces?.[c.faceIndex]?.name ?? g.cardData[c.cardId]?.name ?? c.instanceId)).size;
    case "plusGrandesBlessures":
      return g.blessuresParPaire?.turn === g.turn.number ? Math.max(0, ...Object.values(g.blessuresParPaire.montants)) : 0;
    case "namedLands":
      return new Set(battlefield(g).filter((c) => c.controllerId === me.id && stateTypeLine(stateOf(g, c)).includes("Land")).map((c) => stateOf(g, c).name ?? g.cardData[c.cardId]?.faces?.[c.faceIndex]?.name ?? g.cardData[c.cardId]?.name ?? c.instanceId)).size;
    case "drawnThisTurn":
      return me.drawsThisTurn?.turn === g.turn.number ? me.drawsThisTurn.count : 0;
    case "attached": {
      const host = source.attachedTo && g.cards[source.attachedTo]?.zone === "battlefield" ? source.attachedTo : source.instanceId;
      return battlefield(g).filter((c) => c.attachedTo === host && spec.subtypes.some((s) => stateOf(g, c).subtypes.includes(s))).length;
    }
    case "opponentsHurt":
      return g.turnOrder
        .filter((id) => id !== me.id && !areTeammates(g, id, me.id))
        .map((id) => g.players[id]!)
        .filter((p) => (spec.how === "lostLife" ? p.lifeEvents?.turn === g.turn.number && p.lifeEvents.losses > 0 : p.damagedTurn === g.turn.number)).length;
    case "diedThisTurn":
    {
      const died = (g.deathsThisTurn?.turn === g.turn.number ? g.deathsThisTurn.list : []).filter(
        (d) =>
          (!spec.whose || (spec.whose === "you" ? d.controllerId === me.id : d.controllerId !== me.id && !areTeammates(g, d.controllerId, me.id))) &&
          (!spec.owned || (d.ownerId ?? d.controllerId) === me.id) &&
          (!spec.nontoken || !d.token) &&
          (!spec.subtype || d.subtypes.includes(spec.subtype)),
      );
      return spec.totalPower ? died.reduce((n, d) => n + Math.max(0, d.power ?? 0), 0) : died.length;
    }
    case "spellsCastThisTurn":
      if (spec.notFromHand) return me.castHistory?.turn === g.turn.number ? me.castHistory.spells.filter((r) => !r.fromHand).length : 0;
      return me.spellsCast?.turn === g.turn.number ? me.spellsCast.count : 0;
    case "distinctPowers":
      return new Set(permanentsMatching(g, spec.filter, source).map((c) => creatureStats(g, c).power)).size;
    case "playersHurt":
      return g.turnOrder
        .filter((id) => !g.players[id]!.hasConceded && (!spec.opponents || (id !== me.id && !areTeammates(g, id, me.id))))
        .map((id) => g.players[id]!)
        .filter((p) => (spec.how === "lostLife" ? p.lifeEvents?.turn === g.turn.number && p.lifeEvents.losses > 0 : p.combatDamagedBy?.turn === g.turn.number && p.combatDamagedBy.sources.length > 0)).length;
    case "opponentsGraveyards":
      return g.turnOrder
        .filter((id) => id !== me.id && !areTeammates(g, id, me.id))
        .flatMap((id) => g.players[id]!.zones.graveyard)
        .filter((id) => spec.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""))).length;
    case "opponentsHandAtLeast":
      return g.turnOrder.filter((id) => id !== me.id && !g.players[id]!.hasConceded && !areTeammates(g, id, me.id) && g.players[id]!.zones.hand.length >= spec.min).length;
    case "notedExileMv":
      return source.zone === "battlefield" && source.notedMv?.turn === g.turn.number ? source.notedMv.max : 0;
    case "graveyardTypes": {
      const types = new Set<string>();
      const whose = spec.all ? g.turnOrder : spec.opponents ? g.turnOrder.filter((pid) => pid !== me.id && !areTeammates(g, pid, me.id)) : [me.id];
      for (const id of whose.flatMap((pid) => g.players[pid]!.zones.graveyard)) {
        const tl = g.cardData[g.cards[id]!.cardId]?.faces?.[g.cards[id]!.faceIndex]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "";
        for (const t of CARD_TYPES) if (new RegExp(`\\b${t}\\b`).test(tl)) types.add(t);
      }
      return types.size;
    }
    case "foisAttaque":
      return source.attackedPlayers?.turn === g.turn.number ? source.attackedPlayers.ids.length : 0;
    case "manaValue":
      // Un jeton (sans coût de mana) vaut 0, comme une carte double se compte par sa face visible.
      return permanentsMatching(g, spec.filter, source).reduce((sum, c) => sum + (c.isToken ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0)), 0);
    default:
      return valeurDecompte(g, spec, source);
  }
}
