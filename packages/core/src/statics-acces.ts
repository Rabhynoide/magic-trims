import { RE_TEXTE_A_PALIERS } from "./text.js";
import { characteristicsBeforePT, memoInScope, textBoxOf, textChanged } from "./layers.js";
import type { CardData, CardInstance, ContinuousEffect, GameState, PlayerId } from "./types.js";
import { type StaticAbility } from "./statics-types.js";
import { parseStatics } from "./statics-lecture.js";

const dataStatics = new WeakMap<CardData, StaticAbility[][]>();


export function staticsOfData(data: CardData | undefined, faceIndex = 0): StaticAbility[] {
  if (!data) return [];
  let perFace = dataStatics.get(data);
  if (!perFace) dataStatics.set(data, (perFace = []));
  return (perFace[faceIndex] ??= (() => {
    const face = data.faces?.[faceIndex];
    return parseStatics(face?.oracleText ?? data.oracleText, face?.name ?? data.name);
  })());
}


const graveyardStaticsCache = new WeakMap<StaticAbility[], StaticAbility[]>();

/**
 * Par donnée de carte et par face : les statiques qui fonctionnent sur le champ de bataille (sans ceux du cimetière) et
 * si la face a une station (sa zone de texte dépend alors des marqueurs). Une seule recherche par appel de
 * `rawStaticsOf`, appelé pour chaque permanent à chaque construction du monde des couches (#469).
 */
const battlefieldStaticsCache = new WeakMap<CardData, { statics: StaticAbility[]; station: boolean }[]>();
const NO_STATICS: { statics: StaticAbility[]; station: boolean } = { statics: [], station: false };

function battlefieldStatics(data: CardData | undefined, faceIndex: number): { statics: StaticAbility[]; station: boolean } {
  if (!data) return NO_STATICS;
  let perFace = battlefieldStaticsCache.get(data);
  if (!perFace) battlefieldStaticsCache.set(data, (perFace = []));
  return (perFace[faceIndex] ??= (() => {
    const all = staticsOfData(data, faceIndex);
    const face = data.faces?.[faceIndex];
    return {
      statics: all.some((s) => s.kind === "anthem" && s.fromGraveyard) ? all.filter((s) => !(s.kind === "anthem" && s.fromGraveyard)) : all,
      station: RE_TEXTE_A_PALIERS.test(face?.oracleText ?? data.oracleText ?? ""),
    };
  })());
}

/** Wonder : les statiques qui ne fonctionnent que depuis le cimetière (liste partagée, calculée une fois). */
export function graveyardStaticsOf(g: GameState, card: CardInstance): StaticAbility[] {
  if (card.zone !== "graveyard") return [];
  const all = staticsOfData(g.cardData[card.cardId], 0);
  let v = graveyardStaticsCache.get(all);
  if (!v) graveyardStaticsCache.set(all, (v = all.filter((s) => s.kind === "anthem" && s.fromGraveyard)));
  return v;
}


/** Les statiques imprimés de la face visible d'un permanent, avant les couches (le moteur de couches les lit ici). */
export function rawStaticsOf(g: GameState, card: CardInstance): StaticAbility[] {
  if (card.zone === "graveyard") return graveyardStaticsOf(g, card);
  if (card.zone === "command") return emblemLayerStatics(g, card);
  if (card.faceDown || card.zone !== "battlefield") return [];
  const printed = battlefieldStatics(g.cardData[card.cardId], card.faceIndex);
  // Un effet de texte (Exchange of Words, New Blood) a changé sa zone de texte, ou une station la fait dépendre des
  // marqueurs : ce sont les statiques de cette zone de texte qui comptent (612).
  if (printed.station || textChanged(g).has(card.instanceId)) {
    const box = textBoxOf(g, card);
    if (box) return parseStatics(box.join("\n"), g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name ?? "");
  }
  return printed.statics;
}


/** Une Aura retire-t-elle les capacités de ce permanent (couche 6) ? Test rapide avant de calculer les couches. */
function maybeStripped(g: GameState, card: CardInstance): boolean {
  // Hunted by The Family : « … and loses all abilities » par un effet ponctuel (champ `animated`).
  if (card.animated?.loseAbilities) return true;
  // Warkite Marauder : un effet stocké « loses all abilities » (couche 6) ; Sea Snidd : un terrain qui devient d'un type de terrain de base (305.7).
  if (g.continuousEffects?.some((e) => (e.mod.kind === "loseAllAbilities" || (e.mod.kind === "typesTerrain" && !e.mod.enPlus)) && e.affected.includes(card.instanceId))) return true;
  const s = memoInScope(g, "strippers", () => strippers(g));
  return s.any || s.becomesOn.has(card.instanceId);
}


/** Les permanents qui pourraient retirer des capacités : un effet « layered » qui les retire (ou fixe les sous-types) touche n'importe qui ; une Aura « becomes » touche son hôte. */
function strippers(g: GameState): { any: boolean; becomesOn: Set<string> } {
  const becomesOn = new Set<string>();
  let any = false;
  for (const player of Object.values(g.players)) for (const id of player.zones.battlefield) {
    const other = g.cards[id];
    if (!other || other.zone !== "battlefield") continue;
    const statics = rawStaticsOf(g, other);
    if (statics.length === 0) continue;
    const flags = stripFlags(statics);
    if (other.attachedTo !== undefined && flags.becomes) becomesOn.add(other.attachedTo);
    if (flags.strip) any = true;
  }
  return { any, becomesOn };
}


/** Les listes de statiques lues sont partagées (cache de `parseStatics`) : leurs drapeaux se calculent une fois. */
const stripFlagsCache = new WeakMap<StaticAbility[], { becomes: boolean; strip: boolean }>();

function stripFlags(statics: StaticAbility[]): { becomes: boolean; strip: boolean } {
  let f = stripFlagsCache.get(statics);
  if (!f) {
    f = { becomes: statics.some((s) => s.kind === "becomes" || (s.kind === "attached" && !!(s.loseAll || s.terrains))), strip: statics.some((s) => s.kind === "layered" && !!(s.loseAbilities || s.setSubtypes)) };
    stripFlagsCache.set(statics, f);
  }
  return f;
}


/** Les capacités imprimées du permanent sont-elles perdues (613.1f, « loses all abilities ») ? */
export function lostPrintedAbilities(g: GameState, card: CardInstance): boolean {
  return card.zone === "battlefield" && !card.faceDown && maybeStripped(g, card) && characteristicsBeforePT(g, card).noPrinted;
}


/** Effets statiques de la face visible d'un permanent : rien s'il a perdu ses capacités. */
/** Altar of the Pantheon : ce qui s'ajoute à la dévotion de ce joueur, à toute couleur ou combinaison de couleurs (700.5). */
export function devotionBonus(g: GameState, playerId: PlayerId): number {
  return battlefield(g)
    .filter((c) => c.controllerId === playerId && !c.faceDown)
    .reduce((n, c) => n + staticsOf(g, c).reduce((k, s) => k + (s.kind === "devotionBonus" ? s.amount : 0), 0), 0);
}


export function staticsOf(g: GameState, card: CardInstance): StaticAbility[] {
  if (card.faceDown || card.zone !== "battlefield") return [];
  const raw = rawStaticsOf(g, card);
  const donnes = statiquesDonnes(g, card);
  // Sans statique imprimé, rien à perdre : pas besoin de chercher qui retire des capacités (coûteux hors d'une portée).
  if (raw.length === 0 || lostPrintedAbilities(g, card)) return donnes;
  return donnes.length > 0 ? [...raw, ...donnes] : raw;
}

/**
 * Les statiques donnés entre guillemets par un effet (613.1f) : « creatures you control gain "This creature can't be blocked by more than one
 * creature" until end of turn » (Full Steam Ahead, Garruk). Un effet « loses all abilities » plus récent les retire aussi (613.7).
 */
function statiquesDonnes(g: GameState, card: CardInstance): StaticAbility[] {
  let out = AUCUN;
  for (const e of effetsDeCapacite(g)) {
    if (e.mod.kind !== "ability" || !e.affected.includes(card.instanceId)) continue;
    const lus = parseStatics(e.mod.text, "~");
    if (lus.length === 0 || g.continuousEffects!.some((x) => x.mod.kind === "loseAllAbilities" && x.timestamp > e.timestamp && x.affected.includes(card.instanceId))) continue;
    out = [...out, ...lus];
  }
  return out;
}
const AUCUN: StaticAbility[] = [];

/**
 * Les capacités de seigneur (« Creatures you control have … ») données à ce permanent entre guillemets par un effet : elles jouent dans les couches comme
 * une capacité imprimée, avec l'horodatage de l'effet qui les donne (613.7 ; Roar of the Fifth People).
 */
export function seigneursDonnes(g: GameState, card: CardInstance): { statique: StaticAbility; timestamp: number }[] {
  const effets = effetsDeCapacite(g);
  if (effets.length === 0) return AUCUN_SEIGNEUR;
  let out = AUCUN_SEIGNEUR;
  for (const e of effets) {
    if (e.mod.kind !== "ability" || !e.affected.includes(card.instanceId)) continue;
    const lus = parseStatics(e.mod.text, "~").filter((s) => s.kind === "anthem");
    if (lus.length === 0 || g.continuousEffects!.some((x) => x.mod.kind === "loseAllAbilities" && x.timestamp > e.timestamp && x.affected.includes(card.instanceId))) continue;
    out = [...out, ...lus.map((statique) => ({ statique, timestamp: e.timestamp }))];
  }
  return out;
}
const AUCUN_SEIGNEUR: { statique: StaticAbility; timestamp: number }[] = [];

/**
 * Les effets en cours qui donnent une capacité, triés une fois par liste d'effets et non une fois par permanent (#848). La liste d'effets
 * n'est modifiée en place que par ajout (`addContinuousEffect`) : même liste et même longueur, mêmes effets.
 */
const effetsDeCapaciteCache = new WeakMap<ContinuousEffect[], { n: number; effets: ContinuousEffect[] }>();
const AUCUN_EFFET: ContinuousEffect[] = [];
function effetsDeCapacite(g: GameState): ContinuousEffect[] {
  const tous = g.continuousEffects;
  if (!tous || tous.length === 0) return AUCUN_EFFET;
  let v = effetsDeCapaciteCache.get(tous);
  if (!v || v.n !== tous.length) effetsDeCapaciteCache.set(tous, (v = { n: tous.length, effets: tous.filter((e) => e.mod.kind === "ability") }));
  return v.effets;
}


/**
 * Les statiques d'une sorte (`staticsOf` filtré) : la perte des capacités (coûteuse à vérifier hors d'une portée) n'est
 * cherchée que si le permanent a un statique imprimé de cette sorte.
 */
export function staticsOfKind<K extends StaticAbility["kind"]>(g: GameState, card: CardInstance, kind: K): Extract<StaticAbility, { kind: K }>[] {
  if (card.faceDown || card.zone !== "battlefield") return [];
  if (!aStatiqueImprime(g, card, kind)) return [];
  return staticsOf(g, card).filter((s): s is Extract<StaticAbility, { kind: K }> => s.kind === kind);
}


/**
 * Ce permanent a-t-il un statique (imprimé, ou donné par un effet) de l'une de ces sortes ? Tri rapide avant `staticsOf` dans une boucle sur le champ de
 * bataille : hors d'une portée, `staticsOf` relit tout le champ de bataille pour chaque permanent (mille jetons : #848).
 */
export function aStatiqueImprime(g: GameState, card: CardInstance, ...kinds: StaticAbility["kind"][]): boolean {
  return rawStaticsOf(g, card).some((s) => kinds.includes(s.kind)) || statiquesDonnes(g, card).some((s) => kinds.includes(s.kind));
}


export function battlefield(g: GameState): CardInstance[] {
  return g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).map((id) => g.cards[id]!);
}


/**
 * Objet de la zone de commandement dont les capacités fonctionnent depuis cette zone : un emblème (114.4), ou une machination face
 * visible (Archenemy, 314.4, 904.8 : la pioche de machinations est une zone à part, `schemes`).
 */
export function isCommandObject(typeLine: string | undefined): boolean {
  return typeLine === "Emblem" || (!!typeLine && /\bScheme\b/.test(typeLine));
}


/** Les emblèmes et machinations face visible de ce joueur (zone de commandement, 114.4, 904.8). */
export function commandObjectsOf(g: GameState, playerId: PlayerId): CardInstance[] {
  return g.players[playerId]!.zones.command.map((id) => g.cards[id]!).filter((c) => !!c && isCommandObject(g.cardData[c.cardId]?.typeLine));
}


/** Les emblèmes (zone de commandement) : Arlinn, « jusqu'à ton prochain tour » (statiques lus comme ceux d'un permanent) ; les machinations face visible aussi (904.8). */
export function emblems(g: GameState): CardInstance[] {
  return g.turnOrder.flatMap((id) => g.players[id]!.zones.command).map((id) => g.cards[id]!).filter((c) => !!c && isCommandObject(g.cardData[c.cardId]?.typeLine));
}


/**
 * Song of Freyalise : « Until your next turn, creatures you control gain "{T}: Add one mana of any color." » : le seigneur d'un emblème
 * (temporaire ou non) joue dans les couches comme celui d'un permanent (611.2a, 613) ; les autres statiques d'un emblème passent par `staticsOfOrEmblem`.
 */
const emblemAnthems = new WeakMap<StaticAbility[], StaticAbility[]>();
function emblemLayerStatics(g: GameState, card: CardInstance): StaticAbility[] {
  const data = g.cardData[card.cardId];
  if (!isCommandObject(data?.typeLine)) return [];
  const all = staticsOfData(data);
  let v = emblemAnthems.get(all);
  if (!v) emblemAnthems.set(all, (v = all.filter((s) => s.kind === "anthem")));
  return v;
}


/** Les statiques d'un permanent, ou ceux d'un emblème (zone de commandement). */
export function staticsOfOrEmblem(g: GameState, card: CardInstance): StaticAbility[] {
  return card.zone === "command" ? staticsOfData(g.cardData[card.cardId]) : staticsOf(g, card);
}
