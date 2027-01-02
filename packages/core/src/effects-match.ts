import type { EtatDeCible } from "./effects-types-condition.js";
import { parseGraveyardTarget } from "./effects-types-filtres.js";
import { lireFormeEnPlus } from "./forme-en-plus.js";
import { symbolesDepenses } from "./mana.js";
import { RE_CHANGELIN, TOUS_LES_TYPES } from "./motifs-phrases.js";
/** Filtres de sorts et de permanents, cibles légales, modes et valeur des quantités. */
import { basePT, ligneHorsChamp, withReadOnlyLayers } from "./layers.js";
import { cibleMalgreTalisman, nearestOpponent, type CombatKeyword, colorsOf, creatureStats, isCreature, hasKeyword, objectInfo, playerProtectedFrom, protectedFromObject, protegeParTalisman } from "./combat.js";
import { CARD_TYPES, COLORS, parsePermanentFilter } from "./effects-filters.js";
import { parseAdditionalCost, parseCopyExcept } from "./effects-helpers.js";
import { type Amount, type FilterThreshold, type GraveyardFilter, type PermanentFilter, type PlayerCount, type Quantity, type SpellEffects, type SpellFilter, type Target, type TargetSpec, cibleAuRang, rangCible, rangsFiables, specAt } from "./effects-types.js";
import { parseSpellEffects } from "./effects.js";
import { attaquantsDe, joueurDefenseur } from "./defenseur.js";
import { objetsLies } from "./face-a-face.js";
import { areTeammates, isActivePlayer } from "./modes.js";
import { crochetMana } from "./crochet-mana.js";
import { battlefield } from "./statics-acces.js";
import { abilitiesOfCard } from "./triggers-acces.js";
import { isRingBearer, staticsOfKind } from "./statics.js";
import { memeNomQue, nomsDeCarte, nomsExilesPar } from "./statics-noms.js";
import { type FiltreSource, lireInterditObjet, objetInterdit } from "./interdits-objet.js";
import { cardTypeLine, goadersOf, grantedTo, installFilterHooks, isCreatureSubtype, isSuspended, isModified, graveyardsUntargetable, playerHasHexproof, playerHasShroud, stateOf, typesDeCreatureImprimes, typeLineHasCreatureType } from "./statics.js";
import { OPPONENT_UNTARGETABLE } from "./text.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { countValue, partagentUnType, typesDeCreature } from "./statics-comptage.js";
import type { CardData, CardInstance, GameState, PlayerId } from "./types.js";
import { lireCouts } from "./lecteurs/a-moins-que.js";
import { RE_EPHEMERE_RITUEL, RE_CREATURE_KINDRED, RE_ARTEFACT_LEGENDAIRE_SAGA } from "./motifs-types.js";

export function parseSpellFilter(text: string): SpellFilter | null {
  const filter: SpellFilter = { types: [], notTypes: [] };
  // Hisoka's Defiance, Nullify, Faerie Trickery.
  const sousTypes = /^(?:(creature|artifact|enchantment|instant|sorcery) or )?((?:Aura|Equipment|Vehicle|Spirit|Arcane|Lesson|Saga)(?: or (?:Aura|Equipment|Vehicle|Spirit|Arcane|Lesson|Saga))*)$/.exec(text);
  if (sousTypes) return { ...filter, types: sousTypes[1] ? [sousTypes[1]] : [], sousTypes: sousTypes[2]!.split(" or ") };
  const sans = /^non-([A-Z][a-z]+)$/.exec(text);
  if (sans) return { ...filter, sansSousType: sans[1]! };
  const mots = text.toLowerCase().replace(/,? or /g, ",").split(/,\s*/).filter(Boolean);
  // Red Elemental Blast : « blue », « red or green » (des couleurs seules) ; Guttural Response : « blue instant », « red instant or sorcery » (la couleur vaut pour toute la liste).
  if (mots.length > 0 && mots.every((w) => COLORS[w])) return { ...filter, colors: mots.map((w) => COLORS[w]!) };
  const couleur = /^(non)?(white|blue|black|red|green)\b ?/.exec(mots[0] ?? "");
  if (couleur) {
    filter[couleur[1] ? "notColors" : "colors"] = [COLORS[couleur[2]!]!];
    mots[0] = mots[0]!.slice(couleur[0].length);
    if (!mots[0]) return mots.length === 1 ? filter : null;
  }
  for (const w of mots) {
    if (w === "legendary") filter.legendary = true;
    else if (w === "colorless") filter.colorless = true;
    else if (w === "multicolored") filter.multicolored = true;
    else if (w === "monocolored") filter.monocolored = true;
    // « permanent spell » (Lithoform Engine) : ni éphémère ni rituel (110.4b).
    else if (w === "permanent") filter.notTypes.push("instant", "sorcery");
    else if (w.startsWith("legendary ") && [...CARD_TYPES, "instant", "sorcery"].includes(w.slice(10))) {
      filter.legendary = true;
      filter.types.push(w.slice(10));
    } else if (w.startsWith("non") && [...CARD_TYPES, "instant", "sorcery"].includes(w.slice(3))) filter.notTypes.push(w.slice(3));
    else if ([...CARD_TYPES, "instant", "sorcery"].includes(w)) filter.types.push(w);
    else return null;
  }
  return filter;
}

export function spellLabel(f: SpellFilter): string {
  const labels: Record<string, string> = {
    artifact: "d'artefact",
    creature: "de créature",
    enchantment: "d'enchantement",
    instant: "d'éphémère",
    sorcery: "de rituel",
    planeswalker: "de planeswalker",
    land: "de terrain",
    battle: "de bataille",
  };
  const teintes: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };
  const couleurs = `${f.colors ? ` ${f.colors.map((x) => teintes[x]).join(" ou ")}` : ""}${f.notColors ? ` non-${f.notColors.map((x) => teintes[x]).join(", non-")}` : ""}`;
  let label = "sort";
  if (f.types.length === 0 && f.notTypes.length === 2 && f.notTypes.includes("instant") && f.notTypes.includes("sorcery")) return `sort de permanent${couleurs}`;
  if (f.types.length > 0) label += ` ${f.types.map((t) => labels[t]).join(" ou ")}`;
  if (f.sousTypes) label += `${f.types.length > 0 ? " ou" : ""} ${f.sousTypes.join(" ou ")}`;
  if (f.sansSousType) label += ` non-${f.sansSousType}`;
  if (f.notTypes.length > 0) label += ` non-${f.notTypes.map((t) => t).join(", non-")}`;
  return label + couleurs;
}

/** Cet objet ne peut pas être la cible de ce sort ou de cette capacité (115.4) : l'interdiction du permanent, lue dans ses mots-clés (`interdits-objet.ts`). */
function cibleInterdite(g: GameState, card: CardInstance, casterId: PlayerId, src: CardInstance | undefined): boolean {
  const keywords = grantedTo(g, card).keywords;
  if (!src) return false;
  // Une capacité (sur la pile, ou en train d'être activée depuis un permanent), sinon un sort.
  const capacite = !!src.ability || src.zone === "battlefield";
  const objet = src.ability ? (g.cards[src.ability.sourceId] ?? src) : src;
  const types = objet.zone === "battlefield" ? cardTypeLine(g, objet) : faceData(g, objet).typeLine;
  const convient = (f: FiltreSource | false): boolean => {
    if (!f) return false;
    const couleurs = f.colors || f.notColors ? (colorsOf(g, objet) as string[]) : [];
    if (f.colors && !f.colors.some((c) => couleurs.includes(c))) return false;
    if (f.notColors?.some((c) => couleurs.includes(c))) return false;
    return !f.types || f.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(types));
  };
  // Une Aura ne peut pas viser ce qu'elle ne pourrait pas enchanter (303.4a).
  if (!capacite && /\bAura\b/.test(types) && objetInterdit(keywords, "enchanter")) return true;
  return keywords.some((k) => {
    const i = lireInterditObjet(k);
    if (i?.kind !== "cible") return false;
    const protege = i.adversairesDe || card.controllerId;
    if (i.adversairesDe !== undefined && (casterId === protege || areTeammates(g, casterId, protege))) return false;
    return capacite ? convient(i.capacites) && (!i.activees || !src.ability || !!src.ability.activated) : convient(i.sorts);
  });
}

function faceData(g: GameState, card: CardInstance): { typeLine: string; data: CardData | undefined } {
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[card.faceIndex];
  return { typeLine: face?.typeLine ?? data?.typeLine ?? "", data };
}

function hasTypes(typeLine: string, types: string[], notTypes: string[]): boolean {
  const t = typeLine.toLowerCase();
  const has = (type: string) => new RegExp(`\\b${type}\\b`).test(t);
  return (types.length === 0 || types.some(has)) && !notTypes.some(has);
}

/** Ce qu'il faut savoir d'un permanent pour le comparer à un filtre (aussi utilisé par l'interface). */
export interface PermanentFacts {
  typeLine: string;
  controllerId: PlayerId;
  /** Le contrôleur est un coéquipier du joueur qui regarde : pas un adversaire (102.3). */
  controllerAlly?: boolean;
  /** Le propriétaire (filtre « you own »). */
  ownerId?: PlayerId;
  /** Le propriétaire est un coéquipier du joueur qui regarde. */
  ownerAlly?: boolean;
  tapped: boolean;
  attacking: boolean;
  /** Attaquant non bloqué (les bloqueurs de son défenseur sont déclarés, 509.1h). */
  unblocked?: boolean;
  /** Créature attaquante devenue bloquée (509.1h), même si ses bloqueurs ont quitté le combat. */
  blocked?: boolean;
  blocking: boolean;
  /** Force et endurance actuelles (pour « total power and toughness »). */
  power?: number;
  colors?: string[];
  toughness?: number;
  /** Changelin : a tous les types de créature (« target Elemental », « for each Elemental you control »). */
  changeling?: boolean;
  manaValue?: number;
  isToken?: boolean;
  /** Dernière information connue d'un objet parti du champ de bataille : ses marqueurs (Xenos Cunning : « a creature you control with a counter on it dies »). */
  counters?: Record<string, number>;
}

/** L'état d'une créature dans le combat (attaquante, non bloquée, bloquée : 509.1h, bloqueuse), lu de même par le moteur et par le choix des cibles à l'écran. */
export function etatDeCombat(combat: GameState["combat"], id: string): Pick<PermanentFacts, "attacking" | "unblocked" | "blocked" | "blocking"> {
  const attaque = combat?.attackers[id];
  return {
    attacking: !!attaque,
    unblocked: !!attaque && combat!.blocksDeclared.includes(attaque) && !combat!.blocked.includes(id),
    blocked: !!attaque && combat!.blocked.includes(id),
    blocking: !!combat?.blockers[id],
  };
}

export function permanentMatches(facts: PermanentFacts, filter: PermanentFilter, casterId: PlayerId): boolean {
  if (filter.anyOf) {
    const { anyOf, types: _t, ...rest } = filter;
    return anyOf.some((f) => permanentMatches(facts, { ...rest, ...f, controller: f.controller ?? rest.controller }, casterId));
  }
  if (filter.orVehicle && /\bVehicle\b/.test(facts.typeLine) && permanentMatches(facts, { ...filter, orVehicle: false, types: [], alsoTypes: undefined }, casterId)) return true;
  if (!hasTypes(facts.typeLine, filter.types, filter.notTypes)) return false;
  if (filter.alsoTypes?.some((t) => !hasTypes(facts.typeLine, [t], []))) return false;
  if (filter.controller === "you" && facts.controllerId !== casterId) return false;
  if ((filter.controller === "notYou" || filter.controller === "opponent") && facts.controllerId === casterId) return false;
  if (filter.controller === "opponent" && facts.controllerAlly) return false;
  if (filter.owner === "you" && facts.ownerId !== casterId) return false;
  if ((filter.owner === "notYou" || filter.owner === "opponent") && facts.ownerId === casterId) return false;
  if (filter.owner === "opponent" && facts.ownerAlly) return false;
  if (filter.state === "tapped" && !facts.tapped) return false;
  if ((filter.state === "untapped" || filter.degage) && facts.tapped) return false;
  if (filter.state === "attacking" && !facts.attacking) return false;
  if (filter.state === "notAttacking" && facts.attacking) return false;
  if (filter.state === "unblocked" && !facts.unblocked) return false;
  if (filter.state === "blocked" && !facts.blocked) return false;
  if (filter.state === "blocking" && !facts.blocking) return false;
  if (filter.state === "attackingOrBlocking" && !facts.attacking && !facts.blocking) return false;
  if (filter.maxTotalPT !== undefined && (facts.power ?? 0) + (facts.toughness ?? 0) > filter.maxTotalPT) return false;
  if (filter.notColors?.some((c) => facts.colors?.includes(c))) return false;
  if (filter.colors && !filter.colors.some((c) => facts.colors?.includes(c))) return false;
  if (facts.counters) {
    const total = Object.values(facts.counters).reduce((a, n) => a + Math.max(0, n), 0);
    if (filter.counters === "none" && total > 0) return false;
    if (filter.counters === "any" && total === 0) return false;
    if (filter.withoutCounter && (facts.counters[filter.withoutCounter] ?? 0) > 0) return false;
    if (filter.withCounter && (facts.counters[filter.withCounter] ?? 0) <= 0) return false;
  }
  if (filter.minPower !== undefined && (facts.power ?? 0) < filter.minPower) return false;
  if (filter.maxPower !== undefined && (facts.power ?? 0) > filter.maxPower) return false;
  if (filter.minToughness !== undefined && (facts.toughness ?? 0) < filter.minToughness) return false;
  if (filter.maxToughness !== undefined && (facts.toughness ?? 0) > filter.maxToughness) return false;
  if (filter.rapportForce === "egale" && facts.power !== facts.toughness) return false;
  if (filter.rapportForce === "inegale" && facts.power === facts.toughness) return false;
  if (filter.rapportForce === "enduranceSup" && !((facts.toughness ?? 0) > (facts.power ?? 0))) return false;
  if (filter.minManaValue !== undefined && (facts.manaValue ?? 0) < filter.minManaValue) return false;
  if (filter.maxManaValue !== undefined && (facts.manaValue ?? 0) > filter.maxManaValue) return false;
  const subtypeOk = (s: string) => new RegExp(`\\b${s}\\b`).test(facts.typeLine.split("—")[1] ?? "") || (!!facts.changeling && isCreatureSubtype(s) && RE_CREATURE_KINDRED.test(facts.typeLine));
  if (filter.subtype && !subtypeOk(filter.subtype)) return false;
  // « of the chosen type », « that shares a creature type with … » : résolus par `resoudreTypes` ; sinon rien ne convient.
  if ((filter.chosenType || filter.partage) && !filter.typesResolus) return false;
  if (filter.typesResolus) {
    const { parmi, sauf } = filter.typesResolus;
    const siens = parmi || sauf ? (facts.changeling && RE_CREATURE_KINDRED.test(facts.typeLine) ? ["*"] : typesDeCreatureImprimes(facts.typeLine, "")) : [];
    if ((parmi && !partagentUnType(parmi, siens)) || (sauf && partagentUnType(sauf, siens))) return false;
  }
  if (filter.anySubtype && !filter.anySubtype.some(subtypeOk)) return false;
  if (filter.notSubtype && subtypeOk(filter.notSubtype)) return false;
  if (filter.legendary && !/\bLegendary\b/.test(facts.typeLine)) return false;
  if (filter.notSubtypes?.some(subtypeOk)) return false;
  if (filter.multicolored && (facts.colors?.length ?? 0) < 2) return false;
  if (filter.monocolored && facts.colors?.length !== 1) return false;
  if (filter.colorless && (facts.colors?.length ?? 0) > 0) return false;
  if (filter.colored && (facts.colors?.length ?? 0) === 0) return false;
  if (filter.historic && !RE_ARTEFACT_LEGENDAIRE_SAGA.test(facts.typeLine)) return false;
  if (filter.notHistoric && RE_ARTEFACT_LEGENDAIRE_SAGA.test(facts.typeLine)) return false;
  if (filter.basic && !/\bBasic\b/.test(facts.typeLine)) return false;
  if (filter.snow && !/\bSnow\b/.test(facts.typeLine)) return false;
  if (filter.nontoken && facts.isToken) return false;
  if (filter.token && facts.isToken === false) return false;
  return true;
}

export function spellMatches(typeLine: string, filter: SpellFilter): boolean {
  if (filter.sousTypes) {
    // « Creature or Aura spell » : un des types ou un des sous-types.
    if (filter.sousTypes.some((t) => new RegExp(`\\b${t}\\b`).test(typeLine))) return true;
    if (filter.types.length === 0) return false;
  }
  return hasTypes(typeLine, filter.types, filter.notTypes) && (!filter.legendary || /\bLegendary\b/.test(typeLine));
}

/** « ~ and that creature », « both creatures » vus de la source : elle-même, ou la créature à laquelle elle est attachée (Dead-Iron Sledge ; 608.2h si elle est partie). */
function laCreature(g: GameState, source: CardInstance | undefined): string | undefined {
  if (!source) return undefined;
  const hote = source.zone === "battlefield" ? source.attachedTo : source.lastKnown?.attachedTo;
  return hote && !/\bCreature\b/.test(faceData(g, source).typeLine) ? hote : source.instanceId;
}

/** Le nom actuel d'un permanent (couches comprises) ; celui d'une carte ailleurs ; aucun face cachée (708.2). */
export function nomActuel(g: GameState, card: CardInstance): string | undefined {
  if (card.faceDown) return undefined;
  return (card.zone === "battlefield" ? stateOf(g, card).name : undefined) ?? g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name;
}

const porteurDe = (g: GameState, source: CardInstance | undefined): CardInstance | undefined => (source?.ability ? g.cards[source.ability.sourceId] : source);

/** Le permanent auquel la source (ou celle de la capacité) est attachée, ou l'était en partant (608.2h). */
function hoteDe(g: GameState, source: CardInstance | undefined): string | undefined {
  const p = source?.ability ? g.cards[source.ability.sourceId] : source;
  return p?.zone === "battlefield" ? p.attachedTo : p?.lastKnown?.attachedTo;
}

/**
 * « of the chosen type », « that shares a creature type with … » : les types comparés, fixés d'après `source` (le permanent, le sort ou la
 * capacité sur la pile). L'objet de comparaison parti du champ de bataille est lu sur sa dernière information connue (608.2h).
 */
export function resoudreTypes(g: GameState, filter: PermanentFilter, source: CardInstance | undefined, targets?: Target[]): PermanentFilter {
  if (filter.face) {
    const { face, ...autres } = filter;
    filter = { ...autres, ids: objetsLies(g, face, source, targets) };
  }
  if (filter.objets) {
    const { objets, ...autres } = filter;
    filter = { ...autres, ids: objets.flatMap((o) => (o === "hote" ? hoteDe(g, source) : o === "choisis" || o === "blesses" ? undefined : o === "event" ? source?.ability?.eventCardId : o === "lot" ? source?.ability?.batch : o === "selleurs" || o === "equipage" ? porteurDe(g, source)?.[o === "selleurs" ? "saddledBy" : "crewedBy"] : laCreature(g, source?.ability ? g.cards[source.ability.sourceId] : source)) ?? []) };
  }
  // « each creature defending player controls » (508.5) : ce joueur seul, pas tous les adversaires.
  if (filter.defendingPlayer) {
    const { defendingPlayer: _d, ...autres } = filter;
    const joueur = joueurDefenseur(g, source);
    filter = { ...autres, ids: joueur ? g.players[joueur]!.zones.battlefield.filter((id) => !autres.ids || autres.ids.includes(id)) : [] };
  }
  if (filter.attaque) {
    const { attaque, ...autres } = filter;
    const moi = source?.controllerId ?? "";
    filter = { ...autres, ids: attaquantsDe(g, attaque, source, (id) => id !== moi && !areTeammates(g, id, moi)) };
  }
  // Tombstone Stairwell : les jetons que la source de la capacité a créés (la source peut avoir quitté le champ de bataille : son identifiant reste).
  if (filter.createdWithSource) {
    const { createdWithSource: _c, ...autres } = filter;
    const origine = source?.ability ? source.ability.sourceId : source?.instanceId;
    filter = { ...autres, ids: origine ? Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.isToken && c.createdBy === origine).map((c) => c.instanceId) : [] };
  }
  if (filter.attacheA) {
    const { attacheA, ...autres } = filter;
    const hote = attacheA === "source" ? (source?.ability?.sourceId ?? source?.instanceId) : source?.ability?.eventCardId;
    filter = { ...autres, ids: hote ? Object.values(g.cards).filter((c) => c.attachedTo === hote && c.zone === "battlefield").map((c) => c.instanceId) : [] };
  }
  if (filter.saufHote) {
    const { saufHote: _s, ...autres } = filter;
    const hote = hoteDe(g, source);
    filter = hote ? { ...autres, saufIds: [hote] } : autres;
  }
  if (filter.named === "~") {
    const porteur = source?.ability ? g.cards[source.ability.sourceId] : source;
    const nom = (porteur?.zone === "battlefield" ? stateOf(g, porteur).name : undefined) ?? source?.ability?.sourceName ?? nomsDeCarte(g, porteur)[0];
    if (nom) filter = { ...filter, named: nom };
  }
  if (filter.sansNom === "~") {
    const porteur = source?.ability ? g.cards[source.ability.sourceId] : source;
    const sansNom = porteur?.zone === "battlefield" ? stateOf(g, porteur).name : undefined;
    filter = { ...filter, sansNom: sansNom ?? source?.ability?.sourceName ?? nomsDeCarte(g, porteur)[0] ?? "~" };
  }
  if (filter.couleurChoisie) {
    const { couleurChoisie: _c, ...autres } = filter;
    const porteur = source?.ability ? g.cards[source.ability.sourceId] : source;
    const couleur = source?.chosenType ?? porteur?.chosenType;
    filter = couleur ? { ...autres, colors: [couleur] } : { ...autres, ids: [] };
  }
  if (filter.couleurPartagee !== undefined) {
    const { couleurPartagee, ...autres } = filter;
    const t = targets?.[couleurPartagee];
    const cible = t?.kind === "card" ? g.cards[t.id] : undefined;
    // 608.2h : la cible peut être partie pendant la résolution : ses couleurs telles qu'elles étaient.
    const couleurs = !cible ? [] : cible.zone === "battlefield" ? colorsOf(g, cible) : (cible.lastKnown?.colors ?? []);
    filter = { ...autres, ...(cible ? { anyOf: [{ types: autres.types, notTypes: [], ids: [cible.instanceId] }, ...(couleurs.length > 0 ? [{ types: autres.types, notTypes: [], colors: couleurs }] : [])] } : { ids: [] }) };
  }
  if (filter.memeNom) {
    const { memeNom, ...autres } = filter;
    const t = memeNom.cible === "source" ? undefined : targets?.[memeNom.cible];
    const id = memeNom.cible === "source" ? (source?.ability?.sourceId ?? source?.instanceId) : t?.kind === "card" ? t.id : undefined;
    const modele = id ? g.cards[id] : undefined;
    const nom = modele && nomActuel(g, modele);
    const maitre = modele?.zone === "battlefield" ? modele.controllerId : (modele?.lastKnown?.controllerId ?? modele?.controllerId);
    const casterId = source?.controllerId ?? "";
    const autre = (c: CardInstance) => !!nom && nomActuel(g, c) === nom && (!memeNom.memeControleur || c.controllerId === maitre) && matchesPermanent(g, c, autres, casterId);
    filter = { types: [], notTypes: [], ids: g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).filter((x) => x === id || autre(g.cards[x]!)) };
  }
  if (filter.anyOf?.some((f) => f.chosenType || f.partage || f.face)) filter = { ...filter, anyOf: filter.anyOf.map((f) => resoudreTypes(g, f, source, targets)) };
  if (filter.typesResolus || (!filter.chosenType && !filter.partage)) return filter;
  const { chosenType, partage, ...reste } = filter;
  const ability = source?.ability;
  const permanent = ability ? g.cards[ability.sourceId] : source;
  if (chosenType) {
    // Harsh Mercy : « of a type chosen this way » : les types choisis par tous les joueurs.
    const choisi = source?.chosenType ?? permanent?.chosenType;
    const choisis = source?.chosenTypes ?? (choisi ? [choisi] : []);
    return { ...reste, typesResolus: chosenType === "is" ? { parmi: choisis } : choisis.length > 0 ? { sauf: choisis } : {} };
  }
  const typesDe = (c: CardInstance | undefined): string[] | undefined => (!c ? undefined : c.zone === "battlefield" ? typesDeCreature(g, c) : c.lastKnown?.typesCreature);
  let id: string | undefined;
  let connus: string[] | undefined;
  if (typeof partage!.avec === "number") {
    const t = targets?.[partage!.avec];
    if (t?.kind === "card") id = t.id;
  } else if (partage!.avec === "source") id = permanent?.instanceId;
  else if (partage!.avec === "hote") id = permanent?.zone === "battlefield" ? permanent.attachedTo : permanent?.lastKnown?.attachedTo;
  else if (partage!.avec === "event") {
    id = ability?.eventCardId;
    connus = ability?.eventStats?.typesCreature;
  } else connus = (ability?.sacrificedStats ?? source?.sacrificedStats)?.typesCreature;
  const parmi = connus ?? typesDe(id ? g.cards[id] : undefined) ?? [];
  return { ...reste, typesResolus: { parmi, ...(partage!.compris && id ? { ouId: id } : {}) } };
}

/** « each opponent sacrifices a creature … that dealt combat damage to you » (Witch-king of Angmar) : « you » reste celui qui contrôle l'effet, pas le joueur qui sacrifie. */
export const filtreVuDe = (filter: PermanentFilter, joueur: string): PermanentFilter => (filter.blesseAuCombat === "toi" ? { ...filter, blesseAuCombat: { joueur } } : filter);

/** Le permanent correspond-il au filtre, du point de vue du lanceur ? */
/** Une Aura est attachée à ce permanent, autre que `sauf`. */
export function porteUneAura(g: GameState, card: CardInstance, sauf?: string): boolean {
  return battlefield(g).some((a) => a.instanceId !== sauf && a.attachedTo === card.instanceId && stateOf(g, a).subtypes.includes("Aura"));
}
export function matchesPermanent(...args: Parameters<typeof matchesPermanentIn>): ReturnType<typeof matchesPermanentIn> {
  return withReadOnlyLayers(args[0], () => matchesPermanentIn(...args));
}
function matchesPermanentIn(g: GameState, card: CardInstance, filter: PermanentFilter, casterId: PlayerId): boolean {
  if (card.zone !== "battlefield") return false;
  if (filter.equipe && card.controllerId !== casterId && !areTeammates(g, card.controllerId, casterId)) return false;
  if (filter.face || filter.couleurChoisie || filter.couleurPartagee !== undefined || filter.objets || filter.attacheA || filter.saufHote || filter.saufIds?.includes(card.instanceId) || (filter.ids && !filter.ids.includes(card.instanceId))) return false;
  if (filter.anyOf) {
    const { anyOf, types: _t, ...rest } = filter;
    return anyOf.some((f) => matchesPermanent(g, card, { ...rest, ...f, controller: f.controller ?? rest.controller }, casterId));
  }
  if (filter.withKeyword && !hasKeyword(g, card, (filter.withKeyword.charAt(0).toUpperCase() + filter.withKeyword.slice(1)) as CombatKeyword)) return false;
  const kwOf = (k: string) => (k.charAt(0).toUpperCase() + k.slice(1)) as CombatKeyword;
  if (filter.withAnyKeyword && !filter.withAnyKeyword.some((k) => hasKeyword(g, card, kwOf(k)))) return false;
  if (filter.withAllKeywords && !filter.withAllKeywords.every((k) => hasKeyword(g, card, kwOf(k)))) return false;
  if (filter.withoutAnyKeyword?.some((k) => hasKeyword(g, card, (k.charAt(0).toUpperCase() + k.slice(1)) as CombatKeyword))) return false;
  if (filter.sansCapaciteDeMana && aUneCapaciteDeMana(g, card)) return false;
  if (filter.withoutKeyword && hasKeyword(g, card, (filter.withoutKeyword.charAt(0).toUpperCase() + filter.withoutKeyword.slice(1)) as CombatKeyword)) return false;
  // « enchanted creature and other creatures that share a creature type with it » : l'objet lui-même, même sans type de créature.
  if (filter.typesResolus?.ouId === card.instanceId) filter = { ...filter, typesResolus: {} };
  const st = stateOf(g, card);
  // Le nom imprimé, sauf si un effet en donne un autre ; un permanent face cachée n'a pas de nom (708.2).
  const nom = (k: CardInstance, s: { name?: string }) => (k.faceDown ? undefined : (s.name ?? g.cardData[k.cardId]?.faces?.[k.faceIndex]?.name ?? g.cardData[k.cardId]?.name));
  if (filter.avecAura && !porteUneAura(g, card)) return false;
  if (filter.named && nom(card, st) !== filter.named) return false;
  if (filter.sansNom && nom(card, st) === filter.sansNom) return false;
  if (filter.chezAdversaireDeGauche && card.controllerId !== nearestOpponent(g, casterId, "left")) return false;
  if (filter.nomUniqueChezToi && nom(card, st) && g.players[casterId]?.zones.battlefield.some((id) => id !== card.instanceId && nom(g.cards[id]!, stateOf(g, g.cards[id]!)) === nom(card, st))) return false;
  if (filter.nomPartage && !(nom(card, st) && g.turnOrder.some((p) => g.players[p]!.zones.battlefield.some((id) => id !== card.instanceId && nom(g.cards[id]!, stateOf(g, g.cards[id]!)) === nom(card, st))))) return false;
  const total = Object.values(card.counters).reduce((a, n) => a + Math.max(0, n), 0);
  if (filter.counters === "none" && total > 0) return false;
  if (filter.counters === "any" && total === 0) return false;
  if (filter.withoutCounter && (card.counters[filter.withoutCounter] ?? 0) > 0) return false;
  if (filter.withCounter && (card.counters[filter.withCounter] ?? 0) <= 0) return false;
  if (filter.modified && !isModified(g, card)) return false;
  if (filter.ringBearer && !isRingBearer(g, card)) return false;
  if (filter.plusForte) {
    const force = creatureStats(g, card).power;
    if (g.players[card.controllerId]!.zones.battlefield.some((id) => stateOf(g, g.cards[id]!).types.includes("Creature") && creatureStats(g, g.cards[id]!).power > force)) return false;
  }
  if (filter.nomSansJeton && g.players[casterId]!.zones.battlefield.some((id) => g.cards[id]!.isToken && nom(card, st) !== undefined && nom(g.cards[id]!, stateOf(g, g.cards[id]!)) === nom(card, st))) return false;
  if (filter.faceDown !== undefined && !!card.faceDown !== filter.faceDown) return false;
  if (filter.damagedThisTurn && card.lastDamagedTurn !== g.turn.number) return false;
  if (filter.pasCeTour && card.enteredTurn === g.turn.number) return false;
  if (filter.activeCeTour && !(card.activeeCeTour?.turn === g.turn.number && card.activeeCeTour.moves === (card.moves ?? 0))) return false;
  if (filter.toutesCouleurs !== undefined && (new Set(colorsOf(g, card)).size === 5) !== filter.toutesCouleurs) return false;
  if (filter.parite) {
    const { quoi, impair } = filter.parite;
    if (quoi === "power" && !isCreature(g, card)) return false;
    const v = quoi === "power" ? creatureStats(g, card).power : objectInfo(g, card).manaValue;
    if ((Math.abs(v) % 2 === 1) !== impair) return false;
  }
  if (filter.extreme) {
    const { quoi, sens } = filter.extreme;
    if (!isCreature(g, card)) return false;
    const valeurs = Object.values(g.cards).filter((o) => o.zone === "battlefield" && isCreature(g, o)).map((o) => creatureStats(g, o)[quoi]);
    if (creatureStats(g, card)[quoi] !== (sens === "max" ? Math.max(...valeurs) : Math.min(...valeurs))) return false;
  }
  if (filter.aBlesseCeTour && !(card.damageDealtTurn?.turn === g.turn.number && card.damageDealtTurn.moves === (card.moves ?? 0) && card.damageDealtTurn.amount > 0)) return false;
  if (filter.controllerCombatDamagedBy) {
    const hurt = g.players[card.controllerId]?.combatDamagedBy;
    const want = filter.controllerCombatDamagedBy;
    const n = hurt?.turn === g.turn.number ? hurt.sources.filter((s) => s.subtypes.includes(want.subtype) || s.subtypes.includes("*")).length : 0;
    if (n < want.min) return false;
  }
  if (filter.commander && !card.isCommander) return false;
  if (filter.protegeeParAdversaire && !(card.protectorId && card.protectorId !== casterId && !areTeammates(g, card.protectorId, casterId))) return false;
  if (filter.commander === false && card.isCommander) return false;
  if (filter.enteredThisTurn && card.enteredTurn !== g.turn.number) return false;
  if (filter.enteredUnder && card.enteredUnder !== undefined && card.enteredUnder !== card.controllerId) return false;
  if (filter.attackedThisTurn && card.attackedTurn !== g.turn.number) return false;
  if (filter.mue && (card.faceDown || !/^(?:mega)?morph\b/im.test(g.cardData[card.cardId]?.faces?.[card.faceIndex]?.oracleText ?? g.cardData[card.cardId]?.oracleText ?? ""))) return false;
  if (filter.pasAttaqueCeTour && card.attackedTurn === g.turn.number) return false;
  if (filter.quietThisTurn && (card.enteredTurn === g.turn.number || card.attackedTurn === g.turn.number)) return false;
  if (filter.blesseAuCombat && !(card.damagedPlayers?.turn === g.turn.number && (filter.blesseAuCombat !== "joueur" ? card.damagedPlayers.combat.includes(filter.blesseAuCombat === "toi" ? casterId : filter.blesseAuCombat.joueur) : card.damagedPlayers.combat.length > 0))) return false;
  if (filter.renommee && !card.renowned) return false;
  if (filter.retourneeCeTour && !(card.retourneFaceVisible?.turn === g.turn.number && card.retourneFaceVisible.moves === (card.moves ?? 0))) return false;
  if (filter.equipementLegendaire && !Object.values(g.cards).some((a) => a.attachedTo === card.instanceId && a.zone === "battlefield" && /\bLegendary\b.*\bEquipment\b/.test(cardTypeLine(g, a)))) return false;
  if (filter.dealtDamageToYou && !(card.damagedPlayers?.turn === g.turn.number && card.damagedPlayers.players.includes(casterId))) return false;
  if (filter.equipped !== undefined && Object.values(g.cards).some((a) => a.attachedTo === card.instanceId && a.zone === "battlefield" && /\bEquipment\b/.test(cardTypeLine(g, a))) !== filter.equipped) return false;
  if (filter.enchanted !== undefined && Object.values(g.cards).some((a) => a.attachedTo === card.instanceId && a.zone === "battlefield" && /\bAura\b/.test(cardTypeLine(g, a))) !== filter.enchanted) return false;
  if (filter.attacheAUn) {
    const hote = card.attachedTo ? g.cards[card.attachedTo] : undefined;
    if (hote?.zone !== "battlefield" || !matchesPermanent(g, hote, filter.attacheAUn, casterId)) return false;
  }
  if (filter.enchantedByYou && !Object.values(g.cards).some((a) => a.attachedTo === card.instanceId && a.zone === "battlefield" && a.controllerId === casterId && /\bAura\b/.test(cardTypeLine(g, a)))) return false;
  if (filter.attackingYou) {
    const target = g.combat?.attackTargets?.[card.instanceId];
    const attacked = g.combat?.attackers[card.instanceId];
    if (filter.attackingYou === "opponent") {
      if (!attacked || target || attacked === casterId || areTeammates(g, attacked, casterId)) return false;
    } else if (attacked !== casterId) return false;
    if (filter.attackingYou !== "opponent" && target && (filter.attackingYou === "you" || g.cards[target]?.controllerId !== casterId)) return false;
  }
  if (filter.status) {
    const goaded = goadersOf(g, card).length > 0;
    const suspected = !!card.suspected;
    if (filter.status === "goaded" ? !goaded : filter.status === "suspected" ? !suspected : !goaded && !suspected) return false;
  }
  const stats = filter.maxTotalPT !== undefined || filter.minPower !== undefined || filter.maxPower !== undefined || filter.minToughness !== undefined || filter.maxToughness !== undefined || filter.rapportForce ? creatureStats(g, card) : undefined;
  if (filter.rapportForce === "plusQueBase" && stats!.power <= basePT(g, card).power) return false;
  if (filter.basePower !== undefined && basePT(g, card).power !== filter.basePower) return false;
  if (filter.baseToughness !== undefined && basePT(g, card).toughness !== filter.baseToughness) return false;
  return permanentMatches(
    {
      ...(stats ?? {}),
      typeLine: card.faceDown ? "Creature" : cardTypeLine(g, card),
      changeling: (!card.faceDown && ((st.changeling && !st.noPrinted) || st.keywords.includes("changeling"))) || !!st.allCreatureTypes,
      colors: card.faceDown ? [] : st.colors,
      manaValue: card.faceDown ? 0 : (g.cardData[card.cardId]?.manaValue ?? 0),
      isToken: card.isToken,
      controllerId: card.controllerId,
      controllerAlly: areTeammates(g, card.controllerId, casterId),
      ownerId: card.ownerId,
      ownerAlly: areTeammates(g, card.ownerId, casterId),
      tapped: card.tapped,
      ...etatDeCombat(g.combat, card.instanceId),
    },
    filter,
    casterId,
  );
}

/** Osgir : « Exile an artifact card with mana value X from your graveyard » : le filtre du coût, une fois X choisi (107.3a). */
export function filtreCimetiereX(filter: GraveyardFilter, x: number): GraveyardFilter {
  if (filter.manaValueX) return { ...filter, manaValueX: undefined, threshold: { stat: "manaValue", cmp: "eq", amount: x } };
  return filter.threshold?.amount === "X" ? { ...filter, threshold: { ...filter.threshold, amount: x } } : filter;
}

/**
 * Valeur d'un seuil variable (`PermanentFilter.threshold`) pour la source `sourceId` (sort, capacité sur la pile ou permanent) :
 * les quantités acceptées à la lecture (`thresholdAmountSupported`) se calculent sans l'état de la résolution.
 */
export function thresholdValue(g: GameState, amount: Amount, casterId: PlayerId, sourceId?: string, /** Le X choisi en activant une capacité. */ xValue?: number, /** La quantité de l'événement déclencheur. */ eventAmount = 0): number {
  if (typeof amount === "number") return amount;
  const caster = g.players[casterId];
  // Killing Glare : « with power X or less » : le X du sort ou de la capacité (107.3).
  if (amount === "X") return xValue ?? (sourceId ? g.cards[sourceId]?.xValue : undefined) ?? 0;
  if (amount === "event") return eventAmount;
  if (amount === "hand") return caster?.zones.hand.length ?? 0;
  // Beguiler of Wills : « the number of creatures you control » (`all` : sur tout le champ de bataille).
  const permanents = (filter: PermanentFilter, all?: boolean) =>
    g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).map((id) => g.cards[id]!).filter((c) => (all || filter.controller || c.controllerId === casterId) && matchesPermanent(g, c, filter, casterId));
  if (typeof amount === "object" && "perPermanent" in amount) return permanents(amount.perPermanent, amount.all).length * (amount.times ?? 1);
  if (typeof amount !== "object" || !("q" in amount)) return 0;
  const src = sourceId ? g.cards[sourceId] : undefined;
  const porteur = src?.ability ? g.cards[src.ability.sourceId] : src;
  const q = amount.q;
  let v = 0;
  if ("eventAmount" in q) v = eventAmount;
  else if ("objet" in q) {
    // Grishnákh : la force actuelle de l'Armée amassée, ou celle qu'elle avait en quittant le champ de bataille (608.2h).
    const reprise = q.objet.ref === "army" ? src?.ability?.reprise : undefined;
    const armee = reprise?.amassed ? g.cards[reprise.amassed] : undefined;
    const infos = reprise?.armee ?? (armee?.zone === "battlefield" ? objectInfo(g, armee) : undefined);
    v = infos && (q.objet.value === "power" || q.objet.value === "toughness") ? infos[q.objet.value] : 0;
  }
  // Avacyn's Judgment : pendant le lancer (601.2c, 601.2d), la permission de folie ; sur la pile, le coût payé.
  else if ("selonFolie" in q) v = porteur?.castAlt === "madness" || (porteur?.zone !== "stack" && porteur?.castPermission?.reason === "folie") ? (xValue ?? porteur?.xValue ?? 0) : q.selonFolie.sinon;
  else if ("kicks" in q) v = porteur?.kickCount ?? (porteur?.kicked ? 1 : 0);
  else if ("timesMutated" in q) v = porteur?.timesMutated ?? 0;
  else if ("opponentsCount" in q) v = g.turnOrder.filter((id) => id !== casterId && !g.players[id]!.hasConceded && !areTeammates(g, id, casterId)).length;
  else if ("colorsSpent" in q) v = porteur?.colorsSpent ?? 0;
  // Astelli Reclaimer, Blood on the Snow : le mana dépensé pour lancer la source (107.4), lu sur la carte.
  else if ("manaSpentOnSource" in q) v = porteur?.manaSpentCast?.length ?? 0;
  else if ("snowSpent" in q) v = porteur?.snowSpentCast?.length ?? 0;
  else if ("symbolsSpent" in q) v = symbolesDepenses(porteur?.manaSpentCast, q.symbolsSpent);
  else if ("originSpent" in q) v = porteur?.originSpentCast?.[q.originSpent] ?? 0;
  // Legacy's Allure : les marqueurs de la source, tels qu'ils étaient si elle a été sacrifiée pour le coût (608.2h).
  else if ("counters" in q) v = (porteur?.zone !== "battlefield" && src?.ability?.sourceCounters ? src.ability.sourceCounters : porteur?.counters)?.[q.counters] ?? 0;
  else if ("stat" in q && q.of === "event") {
    // Colfenor : la créature de l'événement, telle qu'elle est ou telle qu'elle était en partant (608.2h).
    const lui = src?.ability?.eventCardId ? g.cards[src.ability.eventCardId] : undefined;
    v = Math.max(0, src?.ability?.eventStats?.[q.stat] ?? (lui?.zone === "battlefield" ? creatureStats(g, lui)[q.stat] : lui?.lastKnown?.stats?.[q.stat]) ?? src?.ability?.statsAuDeclenchement?.[q.stat] ?? 0);
  } else if ("stat" in q) v = porteur?.zone === "battlefield" ? Math.max(0, creatureStats(g, porteur)[q.stat]) : Math.max(0, src?.ability?.sourceStats?.[q.stat] ?? 0);
  else if ("greatest" in q) v = Math.max(0, ...permanents(q.filter, true).map((c) => (q.greatest === "manaValue" ? (c.faceDown ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0)) : stateOf(g, c).types.includes("Creature") ? creatureStats(g, c)[q.greatest] : 0)));
  // Undergrowth : les cartes du cimetière du lanceur d'un type (« creature cards in your graveyard »).
  else if ("graveyard" in q) {
    v = (caster?.zones.graveyard ?? []).filter((id) => {
      const typeLine = g.cardData[g.cards[id]!.cardId]?.typeLine ?? "";
      const has = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(typeLine);
      return (q.graveyard.types.length === 0 || q.graveyard.types.some(has)) && !q.graveyard.notTypes.some(has);
    }).length;
  }
  else if ("count" in q) {
    const perm = src?.ability ? (g.cards[src.ability.sourceId] ?? src) : src;
    v = perm ? countValue(g, q.count, { ...perm, controllerId: casterId }) : 0;
  } else if ("eventSpell" in q) {
    const id = src?.ability?.eventCardId;
    v = (id ? caster?.castHistory?.spells.find((r) => r.cardId === id)?.manaValue : undefined) ?? 0;
  }
  return v * (amount.times ?? 1) + (amount.plus ?? 0);
}

/** « less than or equal to » et les autres comparaisons d'un seuil. */
function respecteSeuil(valeur: number, cmp: FilterThreshold["cmp"], seuil: number): boolean {
  return cmp === "le" ? valeur <= seuil : cmp === "lt" ? valeur < seuil : cmp === "ge" ? valeur >= seuil : cmp === "gt" ? valeur > seuil : valeur === seuil;
}

/** Le filtre avec son seuil variable ramené aux bornes fixes (`min…` / `max…`) pour la valeur `value`. */
export function withThresholdBounds(filter: PermanentFilter, value: number): PermanentFilter {
  const th: FilterThreshold | undefined = filter.threshold;
  if (!th) return filter;
  const { threshold: _t, ...rest } = filter;
  const key = th.stat === "manaValue" ? "ManaValue" : th.stat === "power" ? "Power" : "Toughness";
  const out: PermanentFilter = { ...rest };
  const bounds = out as unknown as Record<string, number | undefined>;
  const setMin = (n: number) => (bounds[`min${key}`] = Math.max(n, bounds[`min${key}`] ?? -Infinity));
  const setMax = (n: number) => (bounds[`max${key}`] = Math.min(n, bounds[`max${key}`] ?? Infinity));
  if (th.cmp === "le" || th.cmp === "eq") setMax(value);
  if (th.cmp === "lt") setMax(value - 1);
  if (th.cmp === "ge" || th.cmp === "eq") setMin(value);
  if (th.cmp === "gt") setMin(value + 1);
  return out;
}

/** Une carte hors du champ de bataille (main…) correspond-elle au filtre (type, sous-type, valeur de mana, couleur) ? Elvish Pioneer : « a basic land card from your hand ». */
export function matchesCardInHand(g: GameState, card: CardInstance, filter: PermanentFilter, casterId: PlayerId, /** Aether Vial : la source, pour un seuil variable (« equal to the number of charge counters on ~ »). */ sourceId?: string): boolean {
  if (filter.threshold) return sourceId !== undefined && matchesCardInHand(g, card, withThresholdBounds(filter, thresholdValue(g, filter.threshold.amount, casterId, sourceId)), casterId);
  const d = g.cardData[card.cardId];
  if (!d) return false;
  const face = d.faces?.[card.faceIndex] ?? d.faces?.[0];
  const typeLine = card.zone === "battlefield" || card.faceIndex > 0 ? (face?.typeLine ?? d.typeLine) : ligneHorsChamp(g, card);
  if (filter.maxManaValueLands) {
    const lands = g.players[casterId]!.zones.battlefield.filter((id) => /\bLand\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[g.cards[id]!.faceIndex]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
    if (d.manaValue > lands) return false;
  }
  // Steamcore Scholar : « a creature card with flying » : le texte imprimé, sans le rappel.
  if (filter.withKeyword && !new RegExp(`(?:^|\\n|, )${filter.withKeyword}\\b`, "i").test((face?.oracleText ?? d.oracleText ?? "").replace(/\([^)]*\)/g, ""))) return false;
  return permanentMatches(
    {
      typeLine,
      changeling: typeLine.includes(TOUS_LES_TYPES) || RE_CHANGELIN.test(face?.oracleText ?? d.oracleText),
      colors: d.colors,
      manaValue: d.manaValue,
      isToken: card.isToken,
      controllerId: casterId,
      ownerId: card.ownerId,
      ownerAlly: areTeammates(g, card.ownerId, casterId),
      tapped: false,
      attacking: false,
      blocking: false,
      power: parseInt(face?.power ?? d.power ?? "0", 10) || 0,
      toughness: parseInt(face?.toughness ?? d.toughness ?? "0", 10) || 0,
    },
    filter,
    casterId,
  );
}

/**
 * La cible est-elle valable ? Une carte doit correspondre au filtre et ne
 * pas avoir la défense talismanique (ou la défense d'un adversaire).
 */
/** Un même objet ne peut pas être choisi deux fois pour un même « target » (115.3) : le message d'erreur, ou `null`. */
export function duplicateTargetError(specs: TargetSpec[], targets: Target[]): string | null {
  const seen = new Set<string>();
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    // « Target creature gets +1/+0. Another target creature gets -1/-0. » : « another » renvoie aux cibles choisies avant (115.3).
    const spec = specAt(specs, rangCible(targets, i));
    if ((spec?.another || spec?.otherThanPrevious) && targets.slice(0, i).some((u, j) => specAt(specs, rangCible(targets, j)) !== spec && !(spec.repeatable && specAt(specs, rangCible(targets, j))?.repeatable) && u.kind === t.kind && u.id === t.id)) {
      return "« Another target » : choisis un autre objet que les cibles précédentes.";
    }
    if (!spec?.distinct && !(spec?.anyNumber && !spec.repeatable)) continue;
    // 601.2c : le même objet peut être choisi une fois pour chaque mot « target » (Filigree Vector : une créature-artefact deux fois).
    const key = `${t.kind}:${t.id}${rangsFiables(specs) ? "" : `:${rangCible(targets, i)}`}`;
    if (seen.has(key)) return "Un même objet ne peut pas être choisi deux fois pour ces cibles.";
    seen.add(key);
  }
  return null;
}

/**
 * 608.2b : la légalité de chaque cible (dans l'ordre de `choisies`) quand le sort ou la capacité commence à se résoudre. Deux cibles encore légales
 * « controlled by different players » passées sous le contrôle d'un même joueur deviennent toutes les deux illégales.
 */
export function legaliteDesCibles(g: GameState, specs: TargetSpec[], choisies: Target[], casterId: PlayerId, sourceId: string): boolean[] {
  const legal = choisies.map((t, i) => isLegalTarget(g, specAt(specs, rangCible(choisies, i))!, t, casterId, sourceId));
  const controleur = (i: number) => (legal[i] && specAt(specs, rangCible(choisies, i))?.differentControllers ? g.cards[choisies[i]!.id]?.controllerId : undefined);
  const de = choisies.map((_, i) => controleur(i));
  return legal.map((ok, i) => ok && (de[i] === undefined || de.every((p, j) => j === i || p !== de[i])));
}

/** Les cibles d'un même sort ou capacité forment-elles un ensemble valable ? Pas de doublon (115.3), et les cartes de cimetière dans le même cimetière si la cible l'exige (« from a single graveyard », « from their graveyard »). `null` si tout va bien. */
export function targetSetError(g: GameState, specs: TargetSpec[], targets: Target[], x?: number): string | null {
  const dup = duplicateTargetError(specs, targets);
  if (dup) return dup;
  const specOf = (i: number) => specAt(specs, rangCible(targets, i));
  // « one, two, or three targets » : au plus N cibles différentes, pour un sort comme pour une capacité.
  const trop = specs.find((s) => s.maxDistinct !== undefined && new Set(targets.flatMap((t, i) => (specOf(i) === s ? [`${t.kind}:${t.id}`] : []))).size > s.maxDistinct);
  if (trop) return `Au plus ${trop.maxDistinct} cibles différentes.`;
  // V.A.T.S. : « any number of target creatures with equal toughness ».
  const same = targets.flatMap((t, i) => (specOf(i)?.sameToughness && t.kind === "card" && g.cards[t.id] ? [creatureStats(g, g.cards[t.id]!).toughness] : []));
  if (same.some((v) => v !== same[0])) return "Les créatures visées doivent avoir la même endurance.";
  // Rampaging Yao Guai : la valeur de mana totale des cibles ne dépasse pas X.
  if (x !== undefined && specs.some((s) => s.totalMvAtMostX)) {
    const total = targets.reduce((n, t, i) => n + (specOf(i)?.totalMvAtMostX && t.kind === "card" && g.cards[t.id] ? (g.cardData[g.cards[t.id]!.cardId]?.manaValue ?? 0) : 0), 0);
    if (total > x) return `La valeur de mana totale des cibles (${total}) dépasse X (${x}).`;
  }
  // Reunion of the House : la force totale des cartes visées ne dépasse pas N (force imprimée de la carte hors du champ de bataille).
  const capPower = specs.find((s) => s.maxTotalPower !== undefined)?.maxTotalPower;
  if (capPower !== undefined) {
    const total = targets.reduce((n, t, i) => n + (specOf(i)?.maxTotalPower !== undefined && t.kind === "card" && g.cards[t.id] ? Math.max(0, parseInt(g.cardData[g.cards[t.id]!.cardId]?.power ?? "0", 10) || 0) : 0), 0);
    if (total > capPower) return `La force totale des cibles (${total}) dépasse ${capPower}.`;
  }
  const cartes = (garde: (s: TargetSpec) => unknown) => targets.flatMap((t, i) => (t.kind === "card" && g.cards[t.id] && specOf(i) && garde(specOf(i)!) ? [g.cardData[g.cards[t.id]!.cardId]!] : []));
  // Patch Up : la valeur de mana totale des cartes visées ne dépasse pas N.
  const capMv = specs.find((s) => s.maxTotalManaValue !== undefined)?.maxTotalManaValue;
  if (capMv !== undefined) {
    const total = cartes((s) => s.maxTotalManaValue !== undefined).reduce((n, d) => n + (d.manaValue ?? 0), 0);
    if (total > capMv) return `La valeur de mana totale des cibles (${total}) dépasse ${capMv}.`;
  }
  const valeurs = cartes((s) => s.differentManaValues).map((d) => d.manaValue ?? 0);
  if (new Set(valeurs).size < valeurs.length) return "Les cartes visées doivent avoir des valeurs de mana différentes.";
  const noms = cartes((s) => s.differentNames).map((d) => d.name);
  if (new Set(noms).size < noms.length) return "Les cartes visées doivent avoir des noms différents.";
  const controleurs = targets.flatMap((t, i) => (specOf(i)?.differentControllers && t.kind === "card" && g.cards[t.id] ? [g.cards[t.id]!.controllerId] : []));
  if (new Set(controleurs).size < controleurs.length) return "Les cibles doivent être contrôlées par des joueurs différents.";
  const uns = targets.flatMap((t, i) => (specOf(i)?.memeControleurs ? (t.kind === "player" ? [t.id] : t.kind === "card" && g.cards[t.id] ? [g.cards[t.id]!.controllerId] : []) : []));
  if (new Set(uns).size > 1) return "Les cibles doivent être contrôlées par le même joueur.";
  const joueurs = targets.flatMap((t, i) => (specOf(i)?.differentPlayers && t.kind === "player" ? [t.id] : []));
  if (new Set(joueurs).size < joueurs.length) return "Chaque mode doit viser un joueur différent.";
  // Un même type commun à toutes les cibles (un permanent : ses types actuels ; une carte : ses types imprimés).
  const listes = targets
    .filter((t, i) => t.kind === "card" && specOf(i)?.shareCreatureType)
    .map((t) => {
      const c = g.cards[t.id];
      if (c?.zone === "battlefield") return typesDeCreature(g, c);
      const d = c ? g.cardData[c.cardId] : undefined;
      return d ? typesDeCreatureImprimes(d.faces?.[0]?.typeLine ?? d.typeLine, d.faces?.[0]?.oracleText ?? d.oracleText) : [];
    });
  if (listes.length > 1) {
    const precises = listes.filter((l) => !l.includes("*"));
    if (precises.length > 0 && !precises[0]!.some((t) => precises.every((l) => l.includes(t)))) return "Les cibles doivent partager un type de créature.";
  }
  let single: string | undefined;
  for (let i = 0; i < targets.length; i++) {
    const spec = specOf(i);
    const t = targets[i]!;
    if (!spec || t.kind !== "card" || !spec.graveyard) continue;
    const owner = g.cards[t.id]?.ownerId;
    if (spec.singleGraveyard) {
      if (single !== undefined && owner !== single) return "Toutes les cartes doivent être dans un même cimetière.";
      single = owner;
    }
    if (spec.ofPlayer !== undefined) {
      const p = cibleAuRang(targets, spec.ofPlayer);
      if (p?.kind !== "player" || p.id !== owner) return "Les cartes doivent être dans le cimetière du joueur visé.";
    }
  }
  return null;
}

/** Green Slime : la ligne de types de la source d'une capacité sur la pile (sa face au moment de la mise sur la pile). */
function stackSourceTypeLine(g: GameState, ability: { sourceId: string; faceIndex: number }): string {
  const src = g.cards[ability.sourceId];
  const data = src ? g.cardData[src.cardId] : undefined;
  return data?.faces?.[ability.faceIndex]?.typeLine ?? data?.typeLine ?? "";
}

/** The Peregrine Dynamo : « another legendary source that's not a commander » (légendaire, pas un commandant, pas la source de la capacité qui cible). */
function sourceLegendaireAutre(g: GameState, viseeId: string, typeLine: string, sourceId: string | undefined): boolean {
  const lui = sourceId ? (g.cards[sourceId]?.ability?.sourceId ?? sourceId) : undefined;
  return /\bLegendary\b/.test(typeLine) && !g.cards[viseeId]?.isCommander && viseeId !== lui;
}

/** Oath of Druids : « target player who controls more creatures than they do and is their opponent » ; `joueur` : celui dont c'est l'entretien. */
function sermentTient(g: GameState, serment: NonNullable<TargetSpec["serment"]>, cible: PlayerId, joueur: PlayerId | undefined, ecart = 1): boolean {
  if (!joueur || cible === joueur || areTeammates(g, cible, joueur)) return false;
  const n = (id: PlayerId): number => {
    const p = g.players[id]!;
    if (serment === "vie") return p.life;
    if (serment === "main") return p.zones.hand.length;
    if (serment === "moinsDeCreaturesAuCimetiere") return -p.zones.graveyard.filter((x) => matchesCardInHand(g, g.cards[x]!, { types: ["creature"], notTypes: [] }, id)).length;
    return p.zones.battlefield.filter((x) => matchesPermanent(g, g.cards[x]!, serment, id)).length;
  };
  return n(cible) >= n(joueur) + ecart;
}

export function isLegalTarget(...args: Parameters<typeof isLegalTargetIn>): ReturnType<typeof isLegalTargetIn> {
  return withReadOnlyLayers(args[0], () => isLegalTargetIn(...args));
}
function isLegalTargetIn(g: GameState, spec: TargetSpec, target: Target, casterId: PlayerId, sourceId?: string, /** Le X choisi en activant une capacité (la source est encore le permanent, pas l'objet sur la pile). */ xValue?: number): boolean {
  if (target.kind === "player") {
    const p = g.players[target.id];
    if (!spec.player || !p || p.hasConceded) return false;
    if (spec.serment && spec.sermentDeToi !== undefined) {
      // Keeper of the Beasts : « as you activate this ability » : la comparaison ne se refait pas à la résolution.
      if (!(sourceId && g.cards[sourceId]?.ability) && !sermentTient(g, spec.serment, p.id, casterId, spec.sermentDeToi)) return false;
    } else if (spec.serment && !sermentTient(g, spec.serment, p.id, sourceId ? g.cards[sourceId]?.ability?.eventPlayerId : undefined)) return false;
    if (!spec.choice && playerHasShroud(g, p.id)) return false;
    // Protection contre tout (Teferi's Protection) : ni ses propres sorts ni ceux des autres ne le ciblent.
    const protSrc = sourceId ? g.cards[sourceId] : undefined;
    if (!spec.choice && playerProtectedFrom(g, p.id, casterId, protSrc?.ability ? g.cards[protSrc.ability.sourceId] : protSrc)) return false;
    if (!spec.choice && playerHasHexproof(g, p.id) && p.id !== casterId && !areTeammates(g, p.id, casterId) && !cibleMalgreTalisman(g, casterId, p.id, true)) return false;
    // Veil of Summer : « hexproof from blue and from black » : pas ciblé par les sorts et capacités adverses de ces couleurs.
    if (!spec.choice && p.hexproofFrom?.turn === g.turn.number && p.id !== casterId && !areTeammates(g, p.id, casterId)) {
      const from = sourceId ? g.cards[sourceId] : undefined;
      const fromPerm = from?.ability ? g.cards[from.ability.sourceId] : from;
      if (fromPerm && colorsOf(g, fromPerm).some((c) => p.hexproofFrom!.colors.includes(c))) return false;
    }
    if (spec.saufEvenement && sourceId && g.cards[sourceId]?.ability?.eventPlayerId === p.id) return false;
    if (spec.notOwner && sourceId) {
      const src = g.cards[sourceId];
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      if (perm && perm.ownerId === p.id) return false;
    }
    if (spec.blesseParSource) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const lui = src?.ability?.sourceId ?? sourceId;
      if (p.combatDamagedBy?.turn !== g.turn.number || !p.combatDamagedBy.sources.some((s) => s.id === lui)) return false;
    }
    if (spec.joueurSi === "aPerduDesPv" && !(p.lifeLost?.turn === g.turn.number && p.lifeLost.amount > 0)) return false;
    if (spec.joueurSi === "sonTour" && !isActivePlayer(g, p.id)) return false;
    if (spec.joueurSi === "blesseParSource") {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const lui = src?.ability ? g.cards[src.ability.sourceId] : src;
      if (!(lui?.damagedPlayers?.turn === g.turn.number && lui.damagedPlayers.players.includes(p.id))) return false;
    }
    if (spec.autreQueToi && p.id === casterId) return false;
    return !spec.opponent || (p.id !== casterId && !areTeammates(g, p.id, casterId));
  }
  const card = g.cards[target.id];
  // 115.5 : un sort ou une capacité ne se cible pas lui-même, mais une capacité activée peut cibler le permanent qui la porte (Shapesharer, Mother of Runes).
  if (!card || (card.instanceId === sourceId && card.zone !== "battlefield")) return false;
  if (spec.another && sourceId) {
    const src = g.cards[sourceId];
    if ((src?.ability ? src.ability.sourceId : sourceId) === card.instanceId) return false;
  }
  if (card.zone === "graveyard" && !spec.choice && graveyardsUntargetable(g)) return false;
  if (card.zone === "battlefield") {
    if (spec.permanent && (spec.permanent.chosenType || spec.permanent.couleurChoisie || spec.permanent.partage || spec.permanent.face || spec.permanent.saufHote || spec.permanent.sansNom === "~" || spec.permanent.named === "~" || spec.permanent.memeNom?.cible === "source" || spec.permanent.objets?.some((o) => o !== "event" && o !== "source" && o !== "choisis" && o !== "blesses") || spec.permanent.attaque || spec.permanent.anyOf?.some((f) => f.face))) spec = { ...spec, permanent: resoudreTypes(g, spec.permanent, sourceId ? g.cards[sourceId] : undefined) };
    if (!spec.permanent || !matchesPermanent(g, card, spec.permanent.threshold ? withThresholdBounds(spec.permanent, thresholdValue(g, spec.permanent.threshold.amount, casterId, sourceId, xValue)) : spec.permanent, casterId)) return false;
    if (spec.crewedIt) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      if (!perm?.crewedBy?.includes(card.instanceId)) return false;
    }
    if (spec.plusPetiteValeur && spec.permanent && Object.values(g.cards).some((k) => k.zone === "battlefield" && objectInfo(g, k).manaValue < objectInfo(g, card).manaValue && matchesPermanent(g, k, spec.permanent!, casterId))) return false;
    if (spec.mvAuPlusCimetiere && objectInfo(g, card).manaValue > (g.players[card.controllerId]?.zones.graveyard.length ?? 0)) return false;
    if (spec.duJoueurActif && !isActivePlayer(g, card.controllerId)) return false;
    if (spec.eventPlayer && card.controllerId !== (sourceId ? g.cards[sourceId]?.ability?.eventPlayerId : undefined)) return false;
    if (spec.permanent.defendingPlayer && joueurDefenseur(g, sourceId ? g.cards[sourceId] : undefined) !== card.controllerId) return false;
    if (spec.permanent.powerAtMostSource) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      if (!perm || perm.zone !== "battlefield" || creatureStats(g, card).power > creatureStats(g, perm).power) return false;
    }
    if (spec.permanent.manaValueX) {
      const x = xValue ?? (sourceId ? g.cards[sourceId]?.xValue : undefined) ?? 0;
      const mv = card.faceDown ? 0 : (g.cardData[card.cardId]?.manaValue ?? 0);
      if (spec.permanent.manaValueX === "max" ? mv > x : mv !== x) return false;
    }
    if (spec.permanent.lesserPowerThanSource) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      if (!perm || creatureStats(g, card).power >= creatureStats(g, perm).power) return false;
    }
    if (hasKeyword(g, card, "Shroud")) return false;
    // 702.11b, d : « hexproof » arrête tout ce que contrôlent les adversaires, « hexproof from black » seulement ce qui est noir.
    if (card.controllerId !== casterId && !areTeammates(g, card.controllerId, casterId) && protegeParTalisman(g, card, sourceId ? g.cards[sourceId] : undefined) && !(isCreature(g, card) && cibleMalgreTalisman(g, casterId, card.controllerId))) return false;
    // Vines of Vastwood : pas la cible des sorts et capacités des adversaires du joueur nommé.
    for (const k of grantedTo(g, card).keywords) {
      if (!k.startsWith(OPPONENT_UNTARGETABLE)) continue;
      const protectedFor = k.slice(OPPONENT_UNTARGETABLE.length);
      if (casterId !== protectedFor && !areTeammates(g, casterId, protectedFor)) return false;
    }
    // « can't be the target of black spells or abilities from black sources », « … of spells or abilities your opponents control » (`interdits-objet.ts`).
    if (cibleInterdite(g, card, casterId, sourceId ? g.cards[sourceId] : undefined)) return false;
    // Protection contre une couleur : pas ciblé par les sorts et capacités de cette couleur.
    const src = sourceId ? g.cards[sourceId] : undefined;
    const srcPerm = src?.ability ? g.cards[src.ability.sourceId] : src;
    if (srcPerm && protectedFromObject(g, card, srcPerm, casterId)) return false;
    // Thrun : pas ciblé par un sort ou une capacité d'un adversaire qui n'est pas de la couleur permise (un objet incolore n'est pas de cette couleur).
    if (srcPerm && card.controllerId !== casterId && !areTeammates(g, card.controllerId, casterId) && staticsOfKind(g, card, "targetOnlyByColor").some((s) => !colorsOf(g, srcPerm).includes(s.color as never))) return false;
    return true;
  }
  if (card.zone === "stack") {
    // Mister Fantastic : une capacité déclenchée (pas activée) que l'on contrôle.
    if (spec.triggeredAbility) return !!card.ability && !card.ability.activated && card.controllerId === casterId;
    // Wyll's Reversal : « with one or more targets » ; Radiant Performer : « that targets only a single permanent or player ».
    if (spec.withTargets && !(card.targets?.length)) return false;
    if (spec.targetsYours && !(card.targets ?? []).some((t) => (t.kind === "player" && t.id === casterId) || (t.kind === "card" && g.cards[t.id]?.zone === "battlefield" && g.cards[t.id]!.controllerId === casterId && /\bCreature\b/.test(faceData(g, g.cards[t.id]!).typeLine)))) return false;
    if (spec.targetsYouPlayer && !(card.targets ?? []).some((t) => t.kind === "player" && t.id === casterId)) return false;
    if (spec.targetsYourPermanent && !(card.targets ?? []).some((t) => t.kind === "card" && g.cards[t.id]?.zone === "battlefield" && g.cards[t.id]!.controllerId === casterId)) return false;
    if (spec.viseParmi || spec.viseJoueur) {
      const vise = spec.viseParmi;
      const src = sourceId ? g.cards[sourceId] : undefined;
      const lui = src?.ability?.sourceId ?? sourceId;
      const joueurVise = (t: Target): boolean => t.kind === "player" && (spec.viseJoueur === "tous" || (spec.viseJoueur === "toi" && t.id === casterId));
      if (!(card.targets ?? []).some((t) => joueurVise(t) || (vise && t.kind === "card" && g.cards[t.id]?.zone === "battlefield" && (vise === "source" ? t.id === lui : matchesPermanent(g, g.cards[t.id]!, vise, casterId))))) return false;
    }
    if (spec.onlyPermanentOrPlayer) {
      // 707.10d : plusieurs cibles, si toutes sont le même permanent ou joueur.
      const only = card.targets?.every((t) => t.kind === card.targets![0]!.kind && t.id === card.targets![0]!.id) ? card.targets[0] : undefined;
      if (!only || (only.kind === "card" && g.cards[only.id]?.zone !== "battlefield")) return false;
    }
    // Stifle, Disallow : une capacité activée ou déclenchée sur la pile.
    if (card.ability && spec.stackAbility?.sourceIncolore && colorsOf(g, g.cards[card.ability.sourceId] ?? card).length > 0) return false;
    if (card.ability && spec.stackAbility?.sourceLegendaire && !sourceLegendaireAutre(g, card.ability.sourceId, stackSourceTypeLine(g, card.ability), sourceId)) return false;
    if (card.ability) return !!spec.stackAbility && (card.ability.activated ? !!spec.stackAbility.activated : !!spec.stackAbility.triggered) && !(spec.singleTarget && (card.targets?.length ?? 0) !== 1) && !(spec.stackAbility.loyalty && !card.ability.loyalty) && !(spec.stackAbility.youControl && card.controllerId !== casterId) && !(spec.stackAbility.pasLaTienne && card.controllerId === casterId) && (!spec.stackAbility.sourceTypes || spec.stackAbility.sourceTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(stackSourceTypeLine(g, card.ability!))));
    if (!spec.spell) return false;
    if (spec.spell.youControl && card.controllerId !== casterId) return false;
    if (spec.spell.avecX) {
      const d = g.cardData[card.cardId];
      if (!/\{X\}/i.test(d?.faces?.[card.faceIndex]?.manaCost ?? d?.manaCost ?? "")) return false;
    }
    if (spec.spell.opponentControls && card.controllerId === casterId) return false;
    if (spec.spell.pasLance && !card.spellCopy) return false;
    if (spec.spell.sansSousType && typeLineHasCreatureType(faceData(g, card).typeLine, faceData(g, card).data?.oracleText ?? "", spec.spell.sansSousType)) return false;
    if (spec.spell.kicke && !card.kicked) return false;
    if (spec.spell.fromGraveyard && !card.castFromGraveyard) return false;
    if (spec.spell.pasDeLaMain && card.castFromHand) return false;
    if (spec.spell.nomExile) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const nom = nomActuel(g, card);
      if (!nom || !nomsExilesPar(g, src?.ability?.sourceId ?? sourceId ?? "").includes(nom)) return false;
    }
    if (spec.spell.nomChoisi || spec.spell.named) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const voulu = spec.spell.named ?? (src?.ability ? g.cards[src.ability.sourceId] : src)?.chosenType;
      if (!memeNomQue(nomActuel(g, card), voulu)) return false;
    }
    if (spec.singleTarget && (card.targets?.length ?? 0) !== 1) return false;
    if (spec.spell.colorless && colorsOf(g, card).length > 0) return false;
    if (spec.spell.multicolored && colorsOf(g, card).length < 2) return false;
    if (spec.spell.monocolored && colorsOf(g, card).length !== 1) return false;
    if (spec.spell.colors && !colorsOf(g, card).some((x) => spec.spell!.colors!.includes(x))) return false;
    if (spec.spell.notColors && colorsOf(g, card).some((x) => spec.spell!.notColors!.includes(x))) return false;
    if (spec.mvAuPlusCimetiere) {
      // 202.3e : sur la pile, X vaut ce qui a été choisi.
      const xs = (faceData(g, card).data?.manaCost?.match(/\{X\}/g) ?? []).length;
      if ((g.cardData[card.cardId]?.manaValue ?? 0) + xs * (card.xValue ?? 0) > (g.players[card.controllerId]?.zones.graveyard.length ?? 0)) return false;
    }
    if (spec.spell.maxManaValue !== undefined) {
      const face = faceData(g, card);
      const xs = (face.data?.manaCost?.match(/\{X\}/g) ?? []).length;
      if ((g.cardData[card.cardId]?.manaValue ?? 0) + xs * (card.xValue ?? 0) > spec.spell.maxManaValue) return false;
    }
    // Spell Blast, Spellstutter Sprite : valeur de mana du sort sur la pile (202.3e) comparée au X ou à une quantité.
    if (spec.spell.threshold) {
      const xs = (faceData(g, card).data?.manaCost?.match(/\{X\}/g) ?? []).length;
      const mv = (g.cardData[card.cardId]?.manaValue ?? 0) + xs * (card.xValue ?? 0);
      if (!respecteSeuil(mv, spec.spell.threshold.cmp, thresholdValue(g, spec.spell.threshold.amount, casterId, sourceId, xValue))) return false;
    }
    return spellMatches(faceData(g, card).typeLine, spec.spell);
  }
  // Clockspinning : une carte suspendue en exil (702.62b).
  if (card.zone === "exile") {
    // 800.4a : les cartes d'un joueur parti ont quitté la partie (le moteur les range en exil) : aucune n'est une cible (Time Reaper, #1238).
    if (g.players[card.ownerId]?.hasConceded) return false;
    if (spec.suspended && isSuspended(g, card)) return true;
    // Bronzebeak Foragers : une carte exilée avec la source (607.2a), de valeur de mana X si demandé.
    if (spec.exiledWithSource) {
      const holder = sourceId ? (g.cards[sourceId]?.ability?.sourceId ?? sourceId) : undefined;
      if (!holder || card.exiledWith !== holder || (card.faceDown && !spec.exiledWithSource.faceCachee)) return false;
      if (spec.exiledWithSource.types && !spec.exiledWithSource.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[card.cardId]?.faces?.[0]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? ""))) return false;
      if (spec.exiledWithSource.manaValueX) {
        const sx = xValue ?? (sourceId ? g.cards[sourceId]?.xValue : undefined) ?? 0;
        if ((g.cardData[card.cardId]?.manaValue ?? 0) !== sx) return false;
      }
      return true;
    }
    if (spec.exileesAinsi && spec.exileesAinsi[card.instanceId] !== (card.moves ?? 0)) return false;
    if (spec.exileeMarquee && (!card.counters?.[spec.exileeMarquee.marqueur] || !new RegExp(`\\b${spec.exileeMarquee.type}\\b`).test(g.cardData[card.cardId]?.faces?.[0]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? ""))) return false;
    if (spec.exiledFaceUp) return !card.faceDown && (!spec.exiledFlashbackOwned || (card.ownerId === casterId && /^Flashback\b/m.test(g.cardData[card.cardId]?.oracleText ?? "")));
    if (spec.exiledOfOpponent) return !card.faceDown && !areTeammates(g, card.ownerId, casterId);
    // Time Reaper : une carte face visible en exil du joueur de l'événement (« they own »).
    const src = sourceId ? g.cards[sourceId] : undefined;
    return !!spec.exiledOfEvent && !card.faceDown && !!src?.ability?.eventPlayerId && card.ownerId === src.ability.eventPlayerId;
  }
  if (card.zone === "graveyard") {
    const f = spec.graveyard;
    if (!f) return false;
    if (f.whose === "you" && card.ownerId !== casterId) return false;
    if (f.whose === "opponent" && areTeammates(g, card.ownerId, casterId)) return false;
    // Rakshasa Debaser : le cimetière du joueur que la source attaque (506.2 ; un planeswalker attaqué compte pour son contrôleur).
    if (f.whose === "defending") {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      const attacked = perm ? g.combat?.attackers[perm.instanceId] : undefined;
      const defender = attacked && g.players[attacked] ? attacked : attacked ? g.cards[attacked]?.controllerId : undefined;
      if (!defender || card.ownerId !== defender) return false;
    }
    // Skullsnatcher, Ink-Eyes : « from that player's graveyard » (filtre `event`) : le cimetière du joueur de l'événement.
    if (f.whose === "event" && card.ownerId !== (sourceId ? g.cards[sourceId]?.ability?.eventPlayerId : undefined)) return false;
    // Wrexial, Deluxe Dragster : « target … card from that player's graveyard » : le cimetière du joueur de l'événement (le joueur blessé).
    if (spec.eventPlayer && card.ownerId !== (sourceId ? g.cards[sourceId]?.ability?.eventPlayerId : undefined)) return false;
    if (f.saufTerrainDeBase && /\bBasic\b.*\bLand\b/.test(g.cardData[card.cardId]?.typeLine ?? "")) return false;
    if (f.sansNom || f.nomEvenement) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const noms = nomsDeCarte(g, card);
      if (f.sansNom && noms.includes(f.sansNom === "~" ? (src?.ability?.sourceName ?? "") : f.sansNom)) return false;
      const evenement = src?.ability?.eventCardId ? g.cards[src.ability.eventCardId] : undefined;
      if (f.nomEvenement && !(evenement && nomActuel(g, evenement) && noms.includes(nomActuel(g, evenement)!))) return false;
    }
    if (f.named) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const voulus = f.named !== "~" ? [f.named] : src?.ability ? [src.ability.sourceName] : nomsDeCarte(g, src);
      if (!nomsDeCarte(g, card).some((n) => voulus.includes(n))) return false;
    }
    // « another » : pas la carte dont vient la capacité.
    if (f.another && sourceId && g.cards[sourceId]?.ability?.sourceId === card.instanceId) return false;
    const data = g.cardData[card.cardId];
    const typeLine = ligneHorsChamp(g, card).toLowerCase();
    if (f.types.length > 0 && !f.types.some((t) => new RegExp(`\\b${t}\\b`).test(typeLine))) return false;
    if (f.alsoTypes?.some((t) => !new RegExp(`\\b${t}\\b`).test(typeLine))) return false;
    // « Dragon creature card or Ugin planeswalker card », « Plant, Treefolk, or land card » : l'une des descriptions.
    if (f.anyOf && !f.anyOf.some((a) => graveyardKindOk(a, data, ligneHorsChamp(g, card)))) return false;
    if (f.notTypes?.some((t) => new RegExp(`\\b${t}\\b`).test(typeLine))) return false;
    const aLeSousType = (t: string): boolean => new RegExp(`\\b${t.toLowerCase()}\\b`).test(typeLine) || (typeLine.includes(TOUS_LES_TYPES) && isCreatureSubtype(t));
    if (f.subtypes && !f.subtypes.some(aLeSousType)) return false;
    // Elena, Turk Recruit : « historic » (700.6 : artefact, légendaire ou Saga), « non-Assassin » (sous-type absent).
    if (f.historic && !RE_ARTEFACT_LEGENDAIRE_SAGA.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) return false;
    if (f.notSubtypes?.some(aLeSousType)) return false;
    if (f.maxManaValue !== undefined && (data?.manaValue ?? 0) > f.maxManaValue) return false;
    if (f.minManaValue !== undefined && (data?.manaValue ?? 0) < f.minManaValue) return false;
    if (f.typeOrMaxMv && !new RegExp(`\\b${f.typeOrMaxMv.type}\\b`).test(typeLine) && (data?.manaValue ?? 0) > f.typeOrMaxMv.maxManaValue) return false;
    if (f.discardedOrMilledThisTurn && card.graveyardCause?.turn !== g.turn.number) return false;
    if (f.ownerPoison !== undefined && (g.players[card.ownerId]?.poison ?? 0) < f.ownerPoison) return false;
    if (f.forceSousLaSource) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      const force = perm?.zone === "battlefield" ? creatureStats(g, perm).power : (perm?.lastKnown?.stats?.power ?? -Infinity);
      const imprimee = data?.faces?.[0]?.power ?? data?.power ?? "0";
      if ((/^-?\d+$/.test(imprimee) ? parseInt(imprimee, 10) : 0) >= force) return false;
    }
    if (f.fromBattlefieldThisTurn && (card.graveyardCause?.kind !== "battlefield" || card.graveyardCause.turn !== g.turn.number)) return false;
    if (f.putThisTurn && card.graveyardTurn !== g.turn.number) return false;
    if (f.milledThisTurn && (card.graveyardCause?.kind !== "mill" || card.graveyardCause.turn !== g.turn.number)) return false;
    if (f.maxManaValueEventCounters) {
      const id = sourceId ? g.cards[sourceId]?.ability?.eventCardId : undefined;
      const mort = id ? g.cards[id] : undefined;
      const n = Object.values(mort?.lastKnown?.counters ?? {}).reduce((a, b) => a + b, 0);
      if (id === card.instanceId || (data?.manaValue ?? 0) > n) return false;
    }
    if (f.threshold) {
      // Stir the Grave, Dune Drifter : valeur de mana, force ou endurance imprimée de la carte (« * » vaut ce que dit sa capacité : pas calculé, refusé).
      const face = data?.faces?.[0];
      const lu = f.threshold.stat === "manaValue" ? (data?.manaValue ?? 0) : /^-?\d+$/.test((face?.[f.threshold.stat] ?? data?.[f.threshold.stat]) ?? "") ? parseInt((face?.[f.threshold.stat] ?? data?.[f.threshold.stat])!, 10) : undefined;
      if (lu === undefined || !respecteSeuil(lu, f.threshold.cmp, thresholdValue(g, f.threshold.amount, casterId, sourceId, xValue, (sourceId ? g.cards[sourceId]?.ability?.eventAmount : 0) ?? 0))) return false;
    }
    if (f.manaValueX && (data?.manaValue ?? 0) !== (xValue ?? (sourceId ? g.cards[sourceId]?.xValue : undefined) ?? 0)) return false;
    if (f.memeNomQueLeSort || f.autreTypeQueLeSort) {
      const id = sourceId ? g.cards[sourceId]?.ability?.eventCardId : undefined;
      const sort = id ? g.cards[id] : undefined;
      const sien = sort && g.cardData[sort.cardId];
      if (!sort || !sien) return false;
      const face = sien.faces?.[sort.faceIndex];
      if (f.memeNomQueLeSort && !nomsDeCarte(g, card).some((n) => memeNomQue(n, face?.name ?? sien.name))) return false;
      if (f.autreTypeQueLeSort) {
        const ligne = data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
        const lance = face?.typeLine ?? sien.typeLine;
        if (!((/\bInstant\b/.test(lance) && /\bSorcery\b/.test(ligne)) || (/\bSorcery\b/.test(lance) && /\bInstant\b/.test(ligne)))) return false;
      }
    }
    if (f.lesserThanEvent) {
      // Scrap Trawler : l'objet de l'événement (l'artefact parti au cimetière ; un jeton a cessé d'exister, sa valeur reste connue par ses données).
      // 603.10a / 608.2h : ses données au moment où il est parti (`eventDataId`), copie ou jeton compris.
      const ab = sourceId ? g.cards[sourceId]?.ability : undefined;
      const parti = ab?.eventDataId ?? (ab?.eventCardId ? g.cards[ab.eventCardId]?.cardId : undefined);
      if (!parti || (data?.manaValue ?? 0) >= (g.cardData[parti]?.manaValue ?? 0)) return false;
    }
    if (f.maxManaValueSelfPower) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      if (!perm || perm.zone !== "battlefield" || (data?.manaValue ?? 0) > creatureStats(g, perm).power) return false;
    }
    if (f.ofChosenType) {
      // From the Rubble : le type de créature choisi par la source (ou par le permanent dont vient la capacité) en arrivant.
      const src = sourceId ? g.cards[sourceId] : undefined;
      const chosen = (src?.ability ? g.cards[src.ability.sourceId] : src)?.chosenType;
      if (!chosen || !typeLineHasCreatureType(ligneHorsChamp(g, card), data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "", chosen)) return false;
    }
    if (f.legendary && !/\bLegendary\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) return false;
    if (f.notLegendary && /\bLegendary\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) return false;
    if (f.snow && !/\bSnow\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) return false;
    if (f.basic && !/\bBasic\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) return false;
    if (f.colors && !f.colors.some((c) => (data?.colors ?? []).includes(c))) return false;
    if (f.adventure && !data?.faces?.some((face) => /\bAdventure\b/.test(face.typeLine))) return false;
    if (f.withKeyword || f.noAbilities) {
      // Texte de règles imprimé, sans le texte de rappel (113.1 : une carte sans capacité n'a aucun texte de règles).
      const rules = (data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "").replace(/\([^)]*\)/g, "").trim();
      if (f.noAbilities && rules !== "") return false;
      if (f.withKeyword && !new RegExp(`(?:^|\\n|, )(?:[\\w -]*${f.withKeyword}|${f.withKeyword})\\b`, "i").test(rules)) return false;
    }
    const colorCount = (data?.colors ?? []).length;
    if (f.multicolored && colorCount < 2) return false;
    if (f.monocolored && colorCount !== 1) return false;
    if (f.colorless && colorCount > 0) return false;
    const printed = (v: string | undefined) => (v === undefined || !/^-?\d+$/.test(v) ? undefined : parseInt(v, 10));
    const pw = printed(data?.faces?.[0]?.power ?? data?.power);
    const th = printed(data?.faces?.[0]?.toughness ?? data?.toughness);
    if (f.minPower !== undefined && (pw === undefined || pw < f.minPower)) return false;
    if (f.maxPower !== undefined && (pw === undefined || pw > f.maxPower)) return false;
    if (f.minToughness !== undefined && (th === undefined || th < f.minToughness)) return false;
    if (f.maxToughness !== undefined && (th === undefined || th > f.maxToughness)) return false;
    if (f.subtype && !typeLineHasCreatureType(ligneHorsChamp(g, card), data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "", f.subtype)) return false;
    return true;
  }
  return false;
}

/** Une description de carte d'un cimetière (types, sous-type, légendaire, exclusions) : un des choix de `GraveyardFilter.anyOf`. */
function graveyardKindOk(a: GraveyardFilter, data: CardData | undefined, full: string): boolean {
  const typeLine = full.toLowerCase();
  const has = (t: string) => new RegExp(`\\b${t.toLowerCase()}\\b`).test(typeLine) || (typeLine.includes(TOUS_LES_TYPES) && isCreatureSubtype(t));
  if (a.types.length > 0 && !a.types.some(has)) return false;
  if (a.alsoTypes?.some((t) => !has(t))) return false;
  if (a.notSubtypes?.some(has)) return false;
  if (a.legendary && !/\bLegendary\b/.test(full)) return false;
  if (a.notLegendary && /\bLegendary\b/.test(full)) return false;
  if (a.subtype && !typeLineHasCreatureType(full, data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "", a.subtype)) return false;
  return true;
}

/** Les modes ont-ils des cibles (et se choisissent donc en lançant le sort ou en mettant la capacité sur la pile) ? */
/** « If this spell was cast using teamwork, choose both instead » : le coût facultatif payé impose tous les modes (601.2b). */
export function modesSelonCout(modes: NonNullable<SpellEffects["modes"]>, extraPaid: boolean): NonNullable<SpellEffects["modes"]> {
  return modes.allIfExtra && extraPaid ? { ...modes, min: modes.list.length, max: modes.list.length } : modes;
}

/** « If you control a Wizard as you cast this spell, you may choose two instead » (601.2b) : la condition est vérifiée pour ce lanceur, en lançant le sort. */
export function modesDuLanceur(g: GameState, modes: NonNullable<SpellEffects["modes"]>, sort: CardInstance, lanceur: PlayerId): NonNullable<SpellEffects["modes"]> {
  if (!modes.maxSi) return modes;
  const { maxSi, ...autres } = modes;
  return staticConditionHolds(g, maxSi.cond, { ...sort, controllerId: lanceur }) ? { ...autres, max: maxSi.max } : autres;
}

/** Le nombre maximal de modes, selon que le lanceur contrôle un commandant. */
export function modesMax(modes: NonNullable<SpellEffects["modes"]>, controlsCommander: boolean, kicked = false): number {
  // Sans la partie (l'interface), le plus grand nombre possible : le moteur vérifie la condition (`modesDuLanceur`).
  if (modes.maxSi) return modes.maxSi.max;
  if (modes.entwine || (kicked && modes.maxIfKicked)) return modes.list.length;
  return controlsCommander && modes.maxWithCommander ? modes.maxWithCommander : modes.max;
}

export function modesTargeted(effects: SpellEffects | null | undefined): boolean {
  return !!effects?.modes?.list.some((m) => (m.targets?.length ?? 0) > 0);
}

/**
 * Les modes d'un sort se choisissent-ils en le lançant ? Oui s'ils ont des cibles,
 * un coût (Spree), ou dépendent d'un commandant contrôlé « as you cast » (Akroma's Will).
 */
export function modesAtCast(effects: SpellEffects | null | undefined): boolean {
  const modes = effects?.modes;
  return !!modes && (modesTargeted(effects) || modes.maxWithCommander !== undefined || !!modes.maxSi || modes.list.some((m) => m.cost) || !!effects?.escalate || !!modes.entwine);
}

/** Le coût supplémentaire des modes choisis (Spree), « {2}{1} ». */
export function modesCost(effects: SpellEffects | null | undefined, chosen: number[] | undefined): string {
  const escalate = effects?.escalate?.mana ? effects.escalate.mana.repeat(Math.max(0, (chosen?.length ?? 0) - 1)) : "";
  // Intrication (702.42a) : choisir tous les modes coûte le coût d'intrication en plus.
  const entwine = effects?.modes?.entwine && (chosen?.length ?? 0) > effects.modes.max ? effects.modes.entwine : "";
  return (chosen ?? []).map((i) => effects?.modes?.list[i]?.cost ?? "").join("") + escalate + entwine;
}

/** Les clés qui portent un numéro de cible, quantités comprises (Balor : « the number of cards in their hand » d'un second mode vise bien le joueur de ce mode). */
const TARGET_KEYS = ["target", "player", "permanent", "a", "b", "controllerOf", "first", "from", "to", "targetsFrom", "onlyTargetsFrom", "creature", "source", "ownerOf", "handOf", "libraryOf", "exileOf", "manaValueOf", "chosenTypeOf", "countersAmongOf", "couleursDe", "of", "ofTarget", "parmi", "proprietaireDe", "cible", "depuis"];

/** Change les numéros de cible d'un effet par `f`. */
export function mapTargets<T>(value: T, f: (i: number) => number): T {
  if (!value || typeof value !== "object") return value;
  const copy: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const [k, v] of Object.entries(copy)) {
    // Un numéro négatif désigne la source, pas une cible (`moveAllCounters.from`).
    if (TARGET_KEYS.includes(k) && typeof v === "number") copy[k] = v < 0 ? v : f(v);
    else if ((k === "targets" || k === "controllersOf" || k === "cibles") && Array.isArray(v) && v.every((i) => typeof i === "number")) copy[k] = v.map(f);
    // « … if it has the same name as that card » : la suite emploie les mêmes cibles.
    else if (k === "effets" && copy.type === "siCible") copy[k] = (v as unknown[]).map((e) => mapTargets(e, f));
    else if (v && typeof v === "object" && !Array.isArray(v) && k !== "filter" && k !== "token") copy[k] = mapTargets(v, f);
  }
  return copy as T;
}

/** Décale les numéros de cible d'un effet (les cibles d'un mode passent après celles du sort). */
export function offsetTargets<T>(value: T, offset: number): T {
  return offset === 0 ? value : mapTargets(value, (i) => i + offset);
}

/** Les numéros de cible qu'emploie un effet. */
function targetsUsed(value: unknown, into = new Set<number>()): Set<number> {
  mapTargets(value, (i) => (into.add(i), i));
  return into;
}

/** Retire les effets qui n'auront pas lieu, ainsi que les cibles qu'eux seuls emploient (les numéros des autres cibles sont recalés). */
function dropEffects(effects: SpellEffects, keepIt: (e: SpellEffects["effects"][number]) => boolean): SpellEffects {
  const keep = effects.effects.filter(keepIt);
  if (keep.length === effects.effects.length) return effects;
  const used = new Set<number>();
  for (const e of keep) targetsUsed(e, used);
  const dropped = new Set<number>();
  for (const e of effects.effects) if (!keep.includes(e)) for (const i of targetsUsed(e)) if (!used.has(i)) dropped.add(i);
  if (dropped.size === 0) return { ...effects, effects: keep };
  const index = (i: number) => i - [...dropped].filter((d) => d < i).length;
  const targets = effects.targets.flatMap((t, i) => (dropped.has(i) ? [] : [t.ofPlayer !== undefined ? { ...t, ofPlayer: index(t.ofPlayer) } : t]));
  return { ...effects, targets, effects: keep.map((e) => mapTargets(e, index)) };
}

/**
 * Cadeau (702.174k, m) : les effets du sort selon que le cadeau a été promis ou non. Les effets qui n'auront pas lieu sont retirés,
 * ainsi que les cibles qu'eux seuls emploient : on ne choisit les cibles de « If the gift was promised, … » que si le cadeau est promis,
 * et celles de la phrase remplacée par « … instead » que s'il ne l'est pas (Into the Flood Maw).
 */
export function giftEffects(effects: SpellEffects, promised: boolean): SpellEffects {
  if (!effects.gift) return effects;
  return dropEffects(effects, (e) => !(promised ? e.ifGift === false : e.ifGift === true));
}

/** Le kicker payé d'un sort (702.33d) : s'il l'a été, combien de fois, et avec quels coûts (702.33b). */
export type KickState = Pick<CardInstance, "kicked" | "kickCount" | "kickedWith" | "extraPaid">;

/**
 * Kicker (702.33g, 601.2c) : les effets du sort selon le kicker payé. Les cibles d'une partie qui n'a d'effet que si le sort a été kické
 * ne se choisissent que s'il l'a été (Rushing River : « If ~ was kicked, return another target … ») ; celles de la phrase remplacée
 * par « If ~ was kicked, … instead » que s'il ne l'a pas été (Tear Asunder). Les effets et les cibles qui n'auront pas lieu sont retirés.
 */
export function kickerEffects(effects: SpellEffects, kick: KickState): SpellEffects {
  if (!effects.effects.some((e) => e.ifKicked !== undefined || e.ifKickedWith || e.ifExtra !== undefined)) return effects;
  const holds = (e: SpellEffects["effects"][number]) => {
    if (e.ifExtra !== undefined && !!kick.extraPaid !== e.ifExtra) return false;
    if (e.ifKicked === false && kick.kicked) return false;
    if (!e.ifKicked && !e.ifKickedWith) return true;
    if (!kick.kicked) return false;
    if (e.ifKickedWith && !(kick.kickedWith ?? []).some((k) => k.toUpperCase() === e.ifKickedWith!.toUpperCase())) return false;
    return !e.ifKickedTimes || (kick.kickCount ?? 1) >= e.ifKickedTimes;
  };
  return dropEffects(effects, holds);
}

/** Les effets et les cibles du sort avec ceux des modes choisis, dans l'ordre imprimé. */
export function flattenModes(effects: SpellEffects, chosen: number[] | undefined): SpellEffects {
  if (!effects.modes || !chosen) return effects;
  const targets = [...effects.targets];
  const list = [...effects.effects];
  for (const i of [...chosen].sort((a, b) => a - b)) {
    const mode = effects.modes.list[i];
    if (!mode) continue;
    const offset = targets.length;
    targets.push(...(mode.targets ?? []).map((t) => (t.ofPlayer !== undefined ? { ...t, ofPlayer: t.ofPlayer + offset } : t)));
    // Les modes se suivent dans l'ordre imprimé (700.2) : leurs blessures ou leurs marqueurs sont des événements distincts.
    list.push(...mode.effects.map((e, k) => ({ ...offsetTargets(e, offset), ...(k === 0 && list.length > 0 ? { suite: true as const } : {}) })));
  }
  return { ...effects, targets, effects: list };
}

/** Effets d'une carte sur sa face visible, s'il s'agit d'un éphémère ou d'un rituel. */
/**
 * Sephara, Sky's Blade : la ligne « You may pay {W} and tap four untapped creatures you control with flying rather than pay this
 * spell's mana cost » d'une carte de permanent (coût alternatif imprimé, 118.9), ou `null`. Seule cette ligne est lue comme un sort.
 */
export function printedAlternativeLine(oracleText: string): string | null {
  return oracleText.split("\n").find((l) => /^if [^.]+, rather than pay (?:this spell's|~'s) mana cost, you may have each other player gain \d+ life\.?$/i.test(l) || /^(?:if [^.]+?, )?you may .+ rather than pay (?:this spell's|~'s|[A-Z][^,.]*'s) mana cost\.?$/i.test(l) || /^if [^.]+, you may cast (?:~|this (?:spell|creature|permanent)|[A-Z][^,.]*) without paying its mana cost\.?$/i.test(l)) ?? null;
}

export function spellEffectsOf(g: GameState, card: CardInstance, faceIndex = card.faceIndex, alternative = card.alternative ?? false, gift = !!card.giftTo, kick: KickState = card): SpellEffects | null {
  const data = g.cardData[card.cardId];
  if (!data) return null;
  const face = data.faces?.[faceIndex];
  const typeLine = face?.typeLine ?? data.typeLine;
  if (!RE_EPHEMERE_RITUEL.test(typeLine)) {
    const line = printedAlternativeLine(face?.oracleText ?? data.oracleText);
    return line ? parseSpellEffects(line, face?.name ?? data.name, { alternative }) : null;
  }
  return giftEffects(kickerEffects(flattenModes(parseSpellEffects(face?.oracleText ?? data.oracleText, face?.name ?? data.name, { alternative }), card.modes?.chosen), kick), gift);
}

/** Valeur d'un nombre d'effet, avec la valeur de X choisie au lancement. */
export function resolveAmount(
  a: Amount,
  x: number,
  eventAmount = 0,
  context: {
    dealt?: number;
    hand?: number;
    drew?: number;
    given?: number;
    devotion?: number;
    lost?: number;
    lostThisTurn?: number;
    count?: (filter: PermanentFilter, all: boolean, ofPlayer?: number | "event") => number;
    quantity?: (q: Quantity) => number;
    /** Quantité propre à un joueur (« for each creature they control ») : évaluée pour le joueur touché. */
    perPlayer?: (c: PlayerCount) => number;
  } = {},
): number {
  if (typeof a === "object") {
    const v =
      "q" in a
        ? halve((context.quantity?.(a.q) ?? 0) * (a.times ?? 1) + (a.plus ?? 0), a.half)
        : "perPlayer" in a
          ? (context.perPlayer?.(a.perPlayer) ?? 0) * (a.times ?? 1)
          : halve((context.count?.(a.perPermanent, !!a.all, a.ofPlayer) ?? 0) * (a.times ?? 1), a.half);
    return a.negative ? -v : v;
  }
  if (a === "dealt") return context.dealt ?? 0;
  if (a === "given") return context.given ?? 0;
  if (a === "devotion") return context.devotion ?? 0;
  if (a === "-devotion") return -(context.devotion ?? 0);
  if (a === "lost") return context.lost ?? 0;
  if (a === "-lostThisTurn") return -(context.lostThisTurn ?? 0);
  if (a === "drew") return context.drew ?? 0;
  if (a === "hand") return context.hand ?? 0;
  if (a === "-hand") return -(context.hand ?? 0);
  if (a === "X") return x;
  if (a === "-X") return -x;
  if (a === "event") return eventAmount;
  if (a === "-event") return -eventAmount;
  return a;
}

installFilterHooks({ decrireCible: descriptionDeCible, cibleRepond, lireCouts: (text) => lireCouts(text, undefined, -1), parseSpell: (text) => parseSpellEffects(text, "~"), parse: parsePermanentFilter, match: matchesPermanent, parseExcept: parseCopyExcept, parseExtraCost: parseAdditionalCost, formeEnPlus: lireFormeEnPlus, nonManaActivated: (g, card) => abilitiesOfCard(g, card).activated.some((a) => !a.mana && a.zone === "battlefield") });

/** 107.1a : la moitié d'un nombre, arrondie comme le texte le dit (sans arrondi demandé : le nombre lui-même). */
export function halve(n: number, half: "down" | "up" | undefined): number {
  return half === "down" ? Math.floor(n / 2) : half === "up" ? Math.ceil(n / 2) : n;
}

/** La cible répond-elle à cette description en ce moment ? (Déjà légale : les protections contre le ciblage ne comptent plus.) */
export function cibleRepond(g: GameState, etat: EtatDeCible, t: Target, casterId: string, sourceId: string): boolean {
  const la = t.kind === "card" ? g.cards[t.id] : undefined;
  if (!la) return false;
  return (etat.ou ?? [etat]).some((d) => (la.zone === "battlefield" ? !!d.permanent && matchesPermanent(g, la, d.permanent.manaValueX ? { ...d.permanent, manaValueX: undefined, [d.permanent.manaValueX === "max" ? "maxManaValue" : "minManaValue"]: g.cards[sourceId]?.xValue ?? 0 } : d.permanent, casterId) : isLegalTarget(g, { label: "", choice: true, ...d }, t, casterId, sourceId)));
}

/** Ce que « it targets a … » décrit, quand ce n'est pas un simple permanent : un sort, une carte de cimetière, ou un permanent dans un de deux états. */
function descriptionDeCible(texte: string): EtatDeCible | null {
  let m: RegExpExecArray | null;
  if ((m = /^(?:(.+) )?spell$/i.exec(texte))) {
    const spell = m[1] ? parseSpellFilter(m[1]) : { types: [], notTypes: [] };
    return spell && { spell };
  }
  if (/ card(?: with .+)?$/i.test(texte)) {
    const graveyard = parseGraveyardTarget(`target ${texte} from a graveyard`);
    return graveyard && { graveyard };
  }
  if ((m = /^(attacking|blocking|tapped|untapped) or (attacking|blocking|tapped|untapped) (.+)$/i.exec(texte))) {
    const ou = [m[1]!, m[2]!].map((etat) => parsePermanentFilter(`${etat} ${m![3]!}`));
    return ou.every((f) => !!f) ? { ou: ou.map((permanent) => ({ permanent: permanent! })) } : null;
  }
  return null;
}

/** 605.1 : le permanent a-t-il une capacité de mana, activée (605.1a) ou déclenchée (605.1b : « Whenever you tap a land for mana, add … ») ? */
function aUneCapaciteDeMana(g: GameState, card: CardInstance): boolean {
  if (crochetMana.produitDuMana(g, card)) return true;
  const { activated, triggers } = abilitiesOfCard(g, card);
  return activated.some((a) => a.mana) || triggers.some((t) => /\btaps? .+ for mana\b|\bis tapped for mana\b/i.test(t.text) && /\badds?\b/i.test(t.text));
}
