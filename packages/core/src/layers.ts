import { RE_CHANGELIN, RE_TYPES_AUSSI, TOUS_LES_TYPES } from "./motifs-phrases.js";
import { areTeammates, isActivePlayer } from "./modes.js";
import { editCardOf, liveCard } from "./etat-copie.js";
import { inscrireLeDonneur, nommeLeDonneur } from "./donneur.js";
/**
 * Couches (règle 613) : les caractéristiques d'un permanent sont calculées par le moteur de couches générique
 * (`layer-engine.ts`) à partir de ce que dit la carte (613.1), puis de tous les effets continus, couche par couche :
 *
 *  - 1 : copie (voir `reducer.ts`, `copyBaseId`) ; 2 : contrôle ; 3 : texte ;
 *  - 4 : types, sous-types, supertypes ; 5 : couleurs ; 6 : capacités (gagnées, perdues) ;
 *  - 7a : caractéristiques (CDA) ; 7b : fixe la valeur ; 7c : modifie (bonus, marqueurs) ; 7d : échange (613.4).
 *
 * Les effets viennent des capacités statiques des permanents (seigneurs, Auras, Équipements : horodatage du
 * permanent, 613.7a), des effets stockés par les sorts et capacités résolus (`GameState.continuousEffects`), des
 * marqueurs de mot-clé et des champs d'état `animated`, `crewed`, `ptBoost`, `ptSwitches`.
 */
import { evaluateLayers, evaluateLayersUpTo6, finishLayers, type LayerEffect, type LayerProgress } from "./layer-engine.js";
import { interditPour } from "./interdits-objet.js";
import { CANT_ATTACK_ONLY_PLAYER, CANT_ATTACK_PLAYER, CANT_ATTACK_SOURCE_CONTROLLER, CANT_ATTACK_SOURCE_CONTROLLER_ONLY, GOADED, GOADED_BY, oracleLines, PROTECTION_DE_SES_COULEURS, RE_TEXTE_A_PALIERS, renameSelf, selfToTilde, stationText } from "./text.js";
import { countAtLeast, countValue, type CountSpec, isCreatureSubtype, matchesFilter, matchesFilterState, rawStaticsOf, staticsOfData, seigneursDonnes, type PermFilter, staticConditionHolds, type StaticAbility, type StaticCondition, partagentUnType, typesDeCreatureDe } from "./statics.js";
import type { ActiveesPretees, StatiqueEnPlus } from "./statics-types.js";
import type { CardData, CardInstance, CardInstanceId, ContinuousEffect, EffectDuration, GameState, PlayerId } from "./types.js";
import { RE_CREATURE_KINDRED } from "./motifs-types.js";

const nomDe = (g: GameState, card: CardInstance): string => g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name ?? "~";

/** Attribue un nouvel horodatage (613.7). */
export function nextTimestamp(g: GameState): number {
  g.timestampCounter = (g.timestampCounter ?? 0) + 1;
  return g.timestampCounter;
}

/** Les caractéristiques d'un objet au fil des couches. */
export interface CardState {
  supertypes: string[];
  types: string[];
  subtypes: string[];
  colors: string[];
  /** Mots-clés gagnés (minuscules). Les capacités imprimées restent dans le texte de la carte. */
  keywords: string[];
  /** Mots-clés perdus (minuscules), y compris imprimés : « loses flying » (couche 6). Absent = aucun. */
  lost?: string[];
  /** Mots-clés qu'il ne peut pas avoir ni gagner (Archetype of Finality : « can't have or gain deathtouch »). */
  forbid?: string[];
  /** Capacités déclenchées gagnées (texte). */
  abilities: string[];
  /** Les capacités imprimées sont perdues (couche 6, « loses all abilities »). */
  noPrinted: boolean;
  /** Changelin imprimé (capacité qui définit une caractéristique, 604.3) : tous les types de créature. */
  changeling: boolean;
  /** Mirror Entity : un effet de couche 4 lui donne tous les types de créature (205.3m) ; un effet plus récent qui fixe ses types de créature l'efface. */
  allCreatureTypes?: boolean;
  name?: string;
  power: number;
  toughness: number;
  /**
   * La zone de texte après les effets de texte (couche 3, 612) : les lignes de règles, le nom de l'objet écrit « ~ ».
   * Absent : le texte imprimé.
   */
  textBox?: string[];
}

const SUPERTYPES = new Set(["Basic", "Legendary", "Snow", "World", "Ongoing", "Elite", "Host"]);

/** Découpe une ligne de type (205) : supertypes, types de carte et sous-types. */
export function parseTypeLine(typeLine: string): { supertypes: string[]; types: string[]; subtypes: string[] } {
  const [left = "", right = ""] = typeLine.split("—");
  const words = left.split(/\s+/).filter(Boolean);
  // « Time Lord » est un seul type de créature, en deux mots (205.3m).
  const subtypes = right.split(/\s+/).filter(Boolean).reduce<string[]>((acc, w) => (w === "Lord" && acc.at(-1) === "Time" ? [...acc.slice(0, -1), "Time Lord"] : [...acc, w]), []);
  return { supertypes: words.filter((w) => SUPERTYPES.has(w)), types: words.filter((w) => !SUPERTYPES.has(w)), subtypes };
}

/** La ligne de type d'un état (205.1). */
export function stateTypeLine(st: Pick<CardState, "supertypes" | "types" | "subtypes">): string {
  // Un état des couches n'est jamais modifié en place, ses tableaux non plus (chaque effet en crée de nouveaux) : la ligne se
  // garde par le tableau de types, commun aux permanents de même face et aux effets qui ne touchent pas aux types (#848).
  let entry = typeLinesByTypes.get(st.types);
  if (entry === undefined || entry.sub !== st.subtypes || entry.sup !== st.supertypes) {
    const left = [...st.supertypes, ...st.types].join(" ");
    entry = { sub: st.subtypes, sup: st.supertypes, line: st.subtypes.length > 0 ? `${left} — ${st.subtypes.join(" ")}` : left };
    typeLinesByTypes.set(st.types, entry);
  }
  return entry.line;
}
/** Une ligne de type déjà écrite, et les tableaux dont elle vient. */
interface TypeLineEntry { sub: string[]; sup: string[]; line: string }
const typeLinesByTypes = new WeakMap<object, TypeLineEntry>();

interface FaceInfo {
  name: string;
  typeLine: string;
  oracleText: string;
  power: string | undefined;
  toughness: string | undefined;
  colors: string[];
  /** Ce qui ne dépend que du texte imprimé, calculé une fois par face (les données de carte ne changent pas en place). */
  station: boolean;
  changeling: boolean;
  devoid: boolean;
  parsedType: { supertypes: string[]; types: string[]; subtypes: string[] };
  /** Les lignes de sa zone de texte imprimée (`printedTextLines`), lues à la première demande. */
  lines?: string[];
  /** Grist, the Hunger Tide : « As long as ~ isn't on the battlefield, it's a 1/1 Insect creature in addition to its other types » (hors du champ de bataille, 113.6). */
  offField?: { power: string; toughness: string; subtypes: string[] };
}
/** Gelés : une écriture en place dans des tableaux partagés lève une erreur au lieu de toucher toutes les cartes de cette face. */
function gele<T extends { supertypes: string[]; types: string[]; subtypes: string[] }>(t: T): T {
  Object.freeze(t.supertypes);
  Object.freeze(t.types);
  Object.freeze(t.subtypes);
  return t;
}
/** Faces déjà lues, par donnée de carte (objet partagé, jamais modifié en place : un changement crée une nouvelle donnée). */
const faceInfos = new WeakMap<object, FaceInfo[]>();
/** Grist, the Hunger Tide : capacité statique qui agit hors du champ de bataille (113.6) et fait de la carte une créature. */
const RE_HORS_CHAMP_CREATURE = /^As long as ~ isn't on the battlefield, it's an? (\d+)\/(\d+) ((?:[A-Z][a-z]+ )*)creature in addition to its other types\.?$/m;
const NO_DATA_FACE: FaceInfo = Object.freeze({ name: "", typeLine: "", oracleText: "", power: undefined, toughness: undefined, colors: [], station: false, changeling: false, devoid: false, parsedType: { supertypes: [], types: [], subtypes: [] } });

function faceOfCard(g: GameState, card: CardInstance): FaceInfo {
  const data = g.cardData[card.cardId];
  if (!data) return NO_DATA_FACE;
  let perFace = faceInfos.get(data);
  if (!perFace) faceInfos.set(data, (perFace = []));
  const cached = perFace[card.faceIndex];
  if (cached) return cached;
  const face = data.faces?.[card.faceIndex];
  const typeLine = face?.typeLine ?? data.typeLine ?? "";
  const oracleText = face?.oracleText ?? data.oracleText ?? "";
  const info: FaceInfo = {
    name: data.sansNom ? "" : (face?.name ?? data.name ?? ""),
    typeLine,
    oracleText,
    power: face?.power ?? data.power,
    toughness: face?.toughness ?? data.toughness,
    // Carte à double face sans `colors` au niveau de la carte (Jorn // Kaldring) : couleurs de la face, ou à défaut celles de son coût de mana (105.2).
    colors: face?.colors ?? ((data.colors?.length ?? 0) > 0 || !face ? data.colors ?? [] : [...new Set((face.manaCost.match(/\{[^}]*\}/g) ?? []).flatMap((sym) => [...sym.matchAll(/[WUBRG]/g)].map((m) => m[0])))]),
    station: RE_TEXTE_A_PALIERS.test(oracleText),
    changeling: RE_CREATURE_KINDRED.test(typeLine) && RE_CHANGELIN.test(oracleText),
    devoid: /^Devoid\b/m.test(oracleText),
    parsedType: gele(parseTypeLine(typeLine)),
  };
  const aussi = RE_TYPES_AUSSI.exec(oracleText);
  if (aussi) info.parsedType = gele({ ...info.parsedType, subtypes: [...info.parsedType.subtypes, ...aussi[1]!.split(/,? and |, /)] });
  const off = RE_HORS_CHAMP_CREATURE.exec(selfToTilde(oracleText, info.name));
  if (off) info.offField = { power: off[1]!, toughness: off[2]!, subtypes: off[3]!.trim().split(" ").filter(Boolean) };
  perFace[card.faceIndex] = info;
  return info;
}

function toNumber(value: string | undefined): number {
  const n = parseInt(value ?? "0", 10);
  return Number.isFinite(n) ? n : 0;
}

/** Station, carte à niveaux : les capacités « N+ » atteintes, la force et l'endurance de base du palier et le seuil de créature d'un vaisseau sur le champ de bataille, ou `null`. */
function stationOf(g: GameState, card: CardInstance): ReturnType<typeof stationText> {
  if (card.zone !== "battlefield" || card.faceDown) return null;
  const face = faceOfCard(g, card);
  if (!face.station) return null;
  const st = stationText(face.oracleText, card.counters, face.power !== undefined && face.power !== null);
  return st && { ...st, lines: oracleLines(selfToTilde(st.lines.join("\n"), face.name)) };
}

/** La ligne de type d'une carte hors du champ de bataille quand une capacité statique la change (Grist, the Hunger Tide, 113.6 ; Dune Chanter), sinon `undefined`. */
export function offBattlefieldTypeLine(g: GameState, card: CardInstance): string | undefined {
  if (card.zone === "battlefield" || card.faceDown) return undefined;
  if (faceOfCard(g, card).offField) return stateTypeLine(printedState(g, card));
  const plus = typesDonnesHorsChamp(g, card);
  return plus ? ajouterTypes(ligneImprimee(g, card, card.faceIndex), plus, faceOfCard(g, card).changeling) : undefined;
}

const RE_CARTES_AUSSI = /aren't on the battlefield/;
const donneHorsChamp = new WeakMap<CardData, boolean>();
/** Planar Nexus : « This land is every nonbasic land type » définit la carte dans toutes les zones (604.3). */
const RE_TERRAIN_PARTOUT = /^(?:~|This land) is every nonbasic land type/im;

/** Ce que des capacités statiques changent aux types d'une carte hors du champ de bataille (couche 4). */
interface TypesHorsChamp {
  types: string[];
  sousTypes: string[];
  /** Conspiracy : le type choisi remplace les types de créature (205.1a). */
  remplaceTypesCreature: boolean;
  /** Maskwood Nexus : tous les types de créature. */
  tous: boolean;
}

/**
 * « … and land cards you own that aren't on the battlefield are Deserts » (Dune Chanter), « The same is true for creature spells you control and creature cards
 * you own that aren't on the battlefield » (Maskwood Nexus, Conspiracy, Arcane Adaptation, Biotransference), ou la carte elle-même (Planar Nexus). Couche 4 : une
 * source qui perd ses capacités (couche 6) les donne quand même (613.6), d'où la lecture des statiques imprimés. `undefined` : rien ne change.
 */
function typesDonnesHorsChamp(g: GameState, card: CardInstance): TypesHorsChamp | undefined {
  if (card.zone === "battlefield" || card.isToken || card.ability || card.faceDown) return undefined;
  const ligne = ligneImprimee(g, card, card.zone === "stack" ? card.faceIndex : 0);
  const terrain = /\bLand\b/.test(ligne);
  const creature = /\bCreature\b/.test(ligne);
  let out: TypesHorsChamp | undefined;
  const noter = (): TypesHorsChamp => (out ??= { types: [], sousTypes: [], remplaceTypesCreature: false, tous: false });
  if (terrain && RE_TERRAIN_PARTOUT.test(g.cardData[card.cardId]?.oracleText ?? "")) {
    for (const s of staticsOfData(g.cardData[card.cardId], 0)) if (s.kind === "layered" && s.filters.some((f) => f.self) && Array.isArray(s.addSubtypes)) noter().sousTypes.push(...s.addSubtypes);
  }
  const permanent = !/\b(?:Instant|Sorcery)\b/.test(ligne);
  const joueur = card.zone === "stack" ? card.controllerId : card.ownerId;
  for (const id of g.players[joueur]?.zones.battlefield ?? []) {
    const src = g.cards[id];
    const data = src && g.cardData[src.cardId];
    if (!src || !data) continue;
    let donne = donneHorsChamp.get(data);
    if (donne === undefined) donneHorsChamp.set(data, (donne = RE_CARTES_AUSSI.test(data.oracleText ?? "")));
    if (!donne || src.faceDown || src.controllerId !== joueur) continue;
    for (const s of rawStaticsOf(g, src)) {
      if (s.kind === "layered" && s.cartesDeTerrainAussi && terrain && card.zone !== "stack" && Array.isArray(s.addSubtypes)) noter().sousTypes.push(...s.addSubtypes);
      else if (s.kind === "anthem" && s.sortsAussi && !s.when && (creature || (s.sortsAussi === "permanent" && permanent && !terrain))) {
        noter().types.push(...(s.addCardTypes ?? []));
        noter().sousTypes.push(...(s.addTypes ?? []));
      } else if (s.kind === "layered" && s.sortsAussi && creature) {
        if (s.everyCreatureType) noter().tous = true;
        else if (src.chosenType) {
          const n = noter();
          if (s.remplaceTypesCreature) Object.assign(n, { remplaceTypesCreature: true, tous: false, sousTypes: n.sousTypes.filter((t) => !isCreatureSubtype(t)) });
          n.sousTypes.push(src.chosenType);
        }
      }
    }
  }
  return out;
}

const ligneImprimee = (g: GameState, card: CardInstance, face: number): string => {
  const data = g.cardData[card.cardId];
  return data?.faces?.[face]?.typeLine ?? data?.typeLine ?? "";
};

/** Cette ligne de type avec ce que les capacités statiques y changent. */
function ajouterTypes(ligne: string, d: TypesHorsChamp | undefined, changelin: boolean): string {
  if (!d && !changelin) return ligne;
  const [types, sous = ""] = ligne.split(/\s*—\s*/) as [string, string?];
  let mots = sous.split(/\s+/).filter(Boolean);
  if (d?.remplaceTypesCreature) mots = mots.filter((t) => !isCreatureSubtype(t));
  mots.push(...new Set((d?.sousTypes ?? []).filter((t) => !mots.includes(t))));
  if ((changelin && !d?.remplaceTypesCreature) || d?.tous) mots.push(TOUS_LES_TYPES);
  const neufs = [...new Set(d?.types ?? [])].filter((t) => !new RegExp(`\\b${t}\\b`).test(types));
  const sup = /^((?:Legendary|Basic|Snow|World)\s+)*/.exec(types)![0];
  const tete = `${sup}${neufs.map((t) => `${t} `).join("")}${types.slice(sup.length)}`;
  return mots.length > 0 ? `${tete} — ${mots.join(" ")}` : tete;
}

/** La ligne de type d'une carte hors du champ de bataille, lue sur sa face avant (712.8a), avec les types que lui donnent Dune Chanter, Maskwood Nexus… (un Changelin : `TOUS_LES_TYPES`). */
export function ligneHorsChamp(g: GameState, card: CardInstance): string {
  const ligne = ligneImprimee(g, card, 0);
  const data = g.cardData[card.cardId];
  return ajouterTypes(ligne, typesDonnesHorsChamp(g, card), RE_CREATURE_KINDRED.test(ligne) && RE_CHANGELIN.test(data?.faces?.[0]?.oracleText ?? data?.oracleText ?? ""));
}

/** Les lignes de la zone de texte imprimée de la face visible (le nom de la carte devient « ~ »). */
export function printedTextLines(g: GameState, card: CardInstance): string[] {
  const face = faceOfCard(g, card);
  return [...(face.lines ??= oracleLines(selfToTilde(face.oracleText, face.name)))];
}

/** Ce que les couches 3 changent : les sous-types de la ligne de type et la zone de texte (612). */
interface TextState {
  subtypes: string[];
  textBox?: string[];
}

/** « Elf » pris comme mot entier (612.2 : seulement les mots employés comme type de créature, jamais un nom, déjà remplacé par « ~ »). */
function replaceTypeWord(text: string, from: string, to: string): string {
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`\\b${esc}(s?)\\b`, "g"), (_m, plural: string) => to + plural);
}

/** Mind Bend (612.1) : le mot lui-même, « nonblack », « swampwalk », le pluriel ; la casse suit celle du texte. Jamais dans un nom propre à trait d'union ni un symbole de mana. */
export function remplacerMot(text: string, from: string, to: string): string {
  return text.replace(new RegExp(`\\b(non)?${from}(s?|walk)\\b`, "gi"), (tout, non: string | undefined, fin: string) => {
    const mot = tout.slice(non?.length ?? 0);
    const nouveau = /^[A-Z]/.test(mot) ? to.charAt(0).toUpperCase() + to.slice(1) : to.toLowerCase();
    // « Plains » a déjà son « s » ; « plainswalk ».
    const suite = to === "Plains" && fin.toLowerCase() === "s" ? "" : from === "Plains" && fin === "" ? "" : fin;
    return `${non ?? ""}${nouveau}${suite}`;
  });
}

const EFFETS_DE_TEXTE: ReadonlySet<string> = new Set(["exchangeText", "replaceCreatureType", "remplaceMot"]);

/**
 * Les effets de texte (couche 3, 613.1c) sur cet objet : échange de zones de texte (612.5) et remplacement d'un type de
 * créature (612.2), dans l'ordre des horodatages. Le moteur de couches les évalue seul : ils ne dépendent que des effets
 * stockés. Les capacités gagnées par un effet n'en font pas partie et ne sont pas touchées (612.3).
 */
function textEffects(g: GameState, card: CardInstance, subtypes: string[]): TextState {
  const mine = textChanged(g).has(card.instanceId) ? (g.continuousEffects ?? []).filter((e) => EFFETS_DE_TEXTE.has(e.mod.kind) && e.affected.includes(card.instanceId)) : [];
  // Station : seules les lignes « N+ » atteintes sont dans la zone de texte.
  const station = stationOf(g, card);
  if (mine.length === 0) return station ? { subtypes, textBox: station.lines } : { subtypes };
  const self = card.instanceId;
  const effects: LayerEffect<TextState>[] = mine.map((e) => ({
    id: e.id,
    layer: 3,
    timestamp: e.timestamp,
    affects: () => [self],
    apply: (o) => {
      const mod = e.mod;
      if (mod.kind === "exchangeText") {
        if (mod.texts) return { ...o, textBox: [...mod.texts[mod.pair[0] === self ? 0 : 1]] };
        const other = g.cards[mod.pair[0] === self ? mod.pair[1] : mod.pair[0]];
        return other ? { ...o, textBox: printedTextLines(g, other) } : o;
      }
      if (mod.kind !== "replaceCreatureType" && mod.kind !== "remplaceMot") return o;
      const lines = o.textBox ?? printedTextLines(g, card);
      const next = lines.map((l) => (mod.kind === "remplaceMot" ? remplacerMot(l, mod.from, mod.to) : replaceTypeWord(l, mod.from, mod.to)));
      const changed = next.some((l, i) => l !== lines[i]);
      const renamed = o.subtypes.map((t) => (t.toLowerCase() === mod.from.toLowerCase() ? mod.to : t));
      return { subtypes: [...new Set(renamed)], ...(changed || o.textBox ? { textBox: next } : {}) };
    },
  }));
  const start: TextState = station ? { subtypes, textBox: station.lines } : { subtypes };
  return evaluateLayers(new Map([[self, start]]), effects).get(self) ?? start;
}

/**
 * Les objets touchés par un effet de texte (612). La liste des effets continus ne change que par ajout à la fin ou par
 * remplacement de toute la liste (`addContinuousEffect`, `pruneContinuousEffects`…) : la réponse se garde par liste et
 * longueur, au lieu de parcourir la liste pour chaque permanent.
 */
const textAffected = new WeakMap<object, { length: number; ids: Set<string> }>();
const NO_IDS: ReadonlySet<string> = new Set();
export function textChanged(g: GameState): ReadonlySet<string> {
  const list = g.continuousEffects;
  if (!list || list.length === 0) return NO_IDS;
  const known = textAffected.get(list);
  if (known && known.length === list.length) return known.ids;
  const ids = new Set<string>();
  for (const e of list) if (EFFETS_DE_TEXTE.has(e.mod.kind)) for (const id of e.affected) ids.add(id);
  textAffected.set(list, { length: list.length, ids });
  return ids;
}

/** Les effets stockés, par permanent touché ; gardés par liste et longueur, comme `textChanged` (mille jetons, mille effets : #848). */
const storedByCard = new WeakMap<object, { length: number; byCard: Map<string, ContinuousEffect[]> }>();
const NO_EFFECTS: readonly ContinuousEffect[] = [];
function storedEffectsOn(g: GameState, id: string): readonly ContinuousEffect[] {
  const list = g.continuousEffects;
  if (!list || list.length === 0) return NO_EFFECTS;
  let known = storedByCard.get(list);
  if (!known || known.length !== list.length) {
    const byCard = new Map<string, ContinuousEffect[]>();
    for (const e of list)
      for (const affected of new Set(e.affected)) {
        const mine = byCard.get(affected);
        if (mine) mine.push(e);
        else byCard.set(affected, [e]);
      }
    storedByCard.set(list, (known = { length: list.length, byCard }));
  }
  return known.byCard.get(id) ?? NO_EFFECTS;
}

/** La zone de texte actuelle d'un permanent si un effet de texte l'a changée (les couches 6 ne la touchent pas, 612.3). */
export function textBoxOf(g: GameState, card: CardInstance): string[] | undefined {
  if (card.zone !== "battlefield" || card.faceDown) return undefined;
  const changed = textChanged(g).has(card.instanceId);
  if (!changed && !faceOfCard(g, card).station) return undefined;
  return textEffects(g, card, []).textBox;
}

/** Ce que la carte dit (613.1) : ses valeurs imprimées, ou celles d'une carte face cachée (708.2). */
export function printedState(g: GameState, card: CardInstance): CardState {
  if (card.faceDown) {
    const as = card.faceDownAs;
    return { supertypes: [], types: as ? [...as.types, ...(as.notCreature ? [] : ["Creature"])] : ["Creature"], subtypes: as ? [...as.subtypes] : [], colors: [], keywords: [], abilities: [], noPrinted: true, changeling: false, power: as?.power ?? 2, toughness: as?.toughness ?? 2 };
  }
  const face = faceOfCard(g, card);
  const parsed = face.parsedType;
  // Les tableaux de la face, partagés entre tous ses permanents : jamais modifiés en place.
  const subtypes = parsed.subtypes;
  const text = card.zone === "battlefield" ? textEffects(g, card, subtypes) : { subtypes };
  // Grist, the Hunger Tide : hors du champ de bataille, une créature 1/1 Insecte en plus de ses autres types (113.6, 205.1b).
  const off = card.zone !== "battlefield" ? face.offField : undefined;
  if (off) return { supertypes: [...parsed.supertypes], types: [...new Set([...parsed.types, "Creature"])], subtypes: [...new Set([...subtypes, ...off.subtypes])], colors: face.devoid ? [] : [...face.colors], keywords: [], abilities: [], noPrinted: false, changeling: face.changeling, power: toNumber(off.power), toughness: toNumber(off.toughness) };
  // 105.3 : la couleur d'un sort changée sur la pile (« target spell or permanent becomes red ») ; les autres couches ne valent que sur le champ de bataille.
  const teinte = card.zone === "stack" ? storedEffectsOn(g, card.instanceId).filter((e) => e.mod.kind === "setColors").at(-1) : undefined;
  if (teinte?.mod.kind === "setColors") return { supertypes: parsed.supertypes, types: parsed.types, subtypes, colors: [...teinte.mod.colors], keywords: [], abilities: [], noPrinted: false, changeling: face.changeling, power: toNumber(face.power), toughness: toNumber(face.toughness) };
  const donnes = typesDonnesHorsChamp(g, card);
  return { supertypes: parsed.supertypes, types: donnes?.types.length ? [...new Set([...parsed.types, ...donnes.types])] : parsed.types, subtypes: donnes ? [...new Set([...(donnes.remplaceTypesCreature ? text.subtypes.filter((t) => !isCreatureSubtype(t)) : text.subtypes), ...donnes.sousTypes])] : text.subtypes, ...(text.textBox ? { textBox: text.textBox } : {}), colors: face.devoid ? [] : [...face.colors], keywords: [], abilities: [], noPrinted: false, changeling: donnes?.tous || (face.changeling && !donnes?.remplaceTypesCreature), power: toNumber(face.power), toughness: toNumber(face.toughness) };
}

const lower = (keywords: string[]) => keywords.map((k) => k.toLowerCase());

/** Les marqueurs qui donnent leur mot-clé (règle 122.1b). */
export const KEYWORD_COUNTERS = new Set(["flying", "first strike", "double strike", "deathtouch", "haste", "hexproof", "indestructible", "lifelink", "menace", "reach", "trample", "vigilance"]);

/** Ces statiques jouent dans les couches 3 à 7 (une source qui en porte entre dans le monde). */
function isLayerStatic(s: StaticAbility): boolean {
  return s.kind === "anthem" || s.kind === "attached" || s.kind === "layered" || s.kind === "becomes" || s.kind === "monstrousKeywords" || s.kind === "ptEquals" || s.kind === "selfPump" || s.kind === "conditionalSelf" || s.kind === "imprintAbilities" || s.kind === "motsClesDe" || s.kind === "empreinteCreature";
}

const BASIC_LAND_TYPES = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
const isLandSubtype = (t: string) => BASIC_LAND_TYPES.includes(t) || /^(Desert|Gate|Locus|Cave|Planet|Sphere|Town|Lair|Mine|Power-Plant|Tower|Urza's)$/.test(t);

/** 205.1a : un sous-type reste quand les types de carte sont remplacés seulement s'il correspond à l'un des nouveaux types. */
const sousTypeDe = (t: string, types: string[]): boolean =>
  isLandSubtype(t) ? types.includes("Land")
  : isCreatureSubtype(t) ? types.includes("Creature")
  : /^(?:Aura|Background|Cartouche|Case|Class|Curse|Role|Room|Rune|Saga|Shard|Shrine)$/.test(t) ? types.includes("Enchantment")
  : types.includes("Artifact");

const stamp = (c: CardInstance) => c.timestamp ?? 0;
const MAX_STAMP = Number.MAX_SAFE_INTEGER;

/** Évite les boucles : un permanent dont l'évaluation redemande ses propres caractéristiques les voit imprimées. */
const evaluating = new Set<string>();

/** `donne` : l'effet ne fait que donner ces mots-clés (liste vide : du texte de règles). */
type Eff = LayerEffect<CardState> & { donne?: string[] };

/** Serra's Emissary : « protection from the chosen card type » (choisi en arrivant par la source) : « protection from creatures ». */
const PROTECTION_TYPE_CHOISI = "protection from the chosen card type";
/** « is goaded » : le mot-clé devient « goaded by <contrôleur de la source> » (701.15). */
export const COULEURS_EN_TOUTES_LETTRES: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
const sourceKeywords = (keywords: string[], src: CardInstance) => keywords.map((k) => (k === "protection from the chosen color" ? (src.chosenType && COULEURS_EN_TOUTES_LETTRES[src.chosenType] ? `protection from ${COULEURS_EN_TOUTES_LETTRES[src.chosenType]}` : "") : k === PROTECTION_TYPE_CHOISI ? (src.chosenType ? `protection from ${src.chosenType.toLowerCase().replace(/y$/, "ie")}s` : "") : k === "protection from creatures of the chosen type" ? (src.chosenType ? `protection from creatures of type ${src.chosenType.toLowerCase()}` : "") : k === GOADED ? `${GOADED_BY}${src.controllerId}` : k === CANT_ATTACK_SOURCE_CONTROLLER ? `${CANT_ATTACK_PLAYER}${src.controllerId}` : k === CANT_ATTACK_SOURCE_CONTROLLER_ONLY ? `${CANT_ATTACK_ONLY_PLAYER}${src.controllerId}` : interditPour(k, src.controllerId))).filter(Boolean);
const addKeywords = (keywords: string[]) => (o: CardState): CardState => {
  // « can't have or gain » (Archetypes) : un mot-clé interdit ne revient pas, quel que soit l'horodatage.
  const add = lower(keywords).flatMap((k) => (k === PROTECTION_DE_SES_COULEURS ? o.colors.map((c) => `protection from ${COULEURS_EN_TOUTES_LETTRES[c]}`) : [k])).filter((k) => !o.forbid?.includes(k));
  // Un effet plus récent qui redonne un mot-clé perdu l'emporte (613.7).
  return { ...o, keywords: [...o.keywords, ...add], ...(o.lost ? { lost: o.lost.filter((k) => !add.includes(k)) } : {}) };
};
const loseKeywords = (keywords: string[]) => (o: CardState): CardState => {
  const gone = lower(keywords);
  return { ...o, keywords: o.keywords.filter((k) => !gone.includes(k) && !(k.startsWith("hexproof from ") && gone.includes("hexproof"))), lost: [...(o.lost ?? []), ...gone] };
};
const addPt = (power: number, toughness: number) => (o: CardState): CardState => ({ ...o, power: o.power + power, toughness: o.toughness + toughness });
const addCreature = (o: CardState): CardState => (o.types.includes("Creature") ? o : { ...o, types: [...o.types, "Creature"] });

/** Ce filtre lit-il les mots-clés d'un permanent (« creatures with flying ») ? */
const litMotsCles = (f: PermFilter): boolean => !!f.withKeyword || (f.anyOf?.some(litMotsCles) ?? false);

/** Les lignes de capacités qu'une carte prête (`empruntees`), par donnée de carte : le texte imprimé ne change pas en place. */
const lignesPretees = new WeakMap<object, Map<string, string[]>>();

/** Les capacités qu'un permanent reçoit d'autres cartes (Idris, Nicol Bolas) et la valeur de mana totale de ces cartes. */
function empruntees(g: GameState, src: CardInstance, loyaltyOfOthers: boolean): { lines: string[]; mv: number } {
  const own = loyaltyOfOthers ? "~" : (g.cardData[src.cardId]?.name ?? "~");
  const lines: string[] = [];
  let mv = 0;
  for (const c of Object.values(g.cards)) {
    if (c.zone !== (loyaltyOfOthers ? "battlefield" : "exile")) continue;
    const data = g.cardData[c.cardId];
    if (loyaltyOfOthers) {
      if (c.instanceId === src.instanceId || c.faceDown || !/\bPlaneswalker\b/.test(data?.faces?.[c.faceIndex]?.typeLine ?? data?.typeLine ?? "")) continue;
    } else if (c.exiledWith !== src.instanceId) continue;
    if (!data) continue;
    mv += data.manaValue ?? 0;
    let known = lignesPretees.get(data);
    if (!known) lignesPretees.set(data, (known = new Map()));
    const key = loyaltyOfOthers ? `loyauté:${c.faceIndex}` : own;
    let mine = known.get(key);
    if (!mine) known.set(key, (mine = loyaltyOfOthers ? lignesDeLoyaute(data, c.faceIndex) : lignesDonnees(data, own)));
    lines.push(...mine);
  }
  return { lines, mv };
}

/** Le mana des types de terrain de base, dans l'ordre de `BASIC_LAND_TYPES`. */
const MANA_DE_BASE = BASIC_LAND_TYPES.map((t) => ({ Plains: "W", Island: "U", Swamp: "B", Mountain: "R", Forest: "G" })[t]!);

/** Necrotic Ooze, Trazyn, Skill Borrower : les capacités activées (602.1) des cartes d'un cimetière, ou de la carte du dessus de la bibliothèque. */
function capacitesActiveesDe(g: GameState, src: CardInstance, de: ActiveesPretees): string[] {
  const own = g.cardData[src.cardId]?.name ?? "~";
  const moi = g.players[src.controllerId]!;
  const ids = de.zone === "terrains" ? Object.values(g.cards).filter((c) => c.zone === "battlefield" && !c.faceDown && /\bLand\b/.test(g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "")).map((c) => c.instanceId) : de.zone === "exilMarque" ? Object.values(g.cards).filter((c) => c.zone === "exile" && !c.faceDown && (c.counters[de.marqueur!] ?? 0) > 0 && (!de.aToi || c.ownerId === src.controllerId)).map((c) => c.instanceId) : de.zone === "exileAvecElle" ? Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === src.instanceId && !c.faceDown).map((c) => c.instanceId) : de.zone === "creaturesAdverses" ? Object.values(g.cards).filter((c) => c.zone === "battlefield" && !c.faceDown && c.controllerId !== src.controllerId && !areTeammates(g, c.controllerId, src.controllerId) && /\bCreature\b/.test(g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "")).map((c) => c.instanceId) : de.zone === "dessus" ? moi.zones.library.slice(0, 1) : de.zone === "tonCimetiere" ? moi.zones.graveyard : g.turnOrder.flatMap((p) => g.players[p]!.zones.graveyard);
  return ids.flatMap((id) => {
    const data = g.cardData[g.cards[id]!.cardId];
    if (de.zone === "creaturesAdverses") return data ? capacitesActiveesDeCarte(data, own, g.cards[id]!.faceIndex) : [];
    // 305.6 : un terrain de base produit son mana sans que son texte le dise.
    if (de.zone === "terrains") return data ? [...BASIC_LAND_TYPES.flatMap((t, i) => (new RegExp(`\\b${t}\\b`).test(data.faces?.[g.cards[id]!.faceIndex]?.typeLine ?? data.typeLine) ? [`{T}: Add {${MANA_DE_BASE[i]!}}.`] : [])), ...capacitesActiveesDeCarte(data, own, g.cards[id]!.faceIndex)] : [];
    if (!data || (de.type && !new RegExp(`\\b${de.type}\\b`, "i").test(data.faces?.[0]?.typeLine ?? data.typeLine))) return [];
    return capacitesActiveesDeCarte(data, own);
  });
}

/** Les capacités activées de cette carte (« all activated abilities of that card »), à donner au permanent nommé `own`. */
export function capacitesActiveesDeCarte(data: CardData, own: string, faceIndex = 0): string[] {
  // 712.8a : hors du champ de bataille, une carte à deux faces n'a que les caractéristiques de sa face avant.
  const face = data.faces?.[faceIndex];
  // « Equip » et « Reconfigure » ne feraient rien sur une créature (301.5c).
  return lignesDonnees({ ...data, name: face?.name ?? data.name, oracleText: face?.oracleText ?? data.oracleText }, own).filter((l) => !/^(?:[A-Z][A-Za-z' -]+ — )?(?:When|Whenever|At)\b/.test(l) && !/^(?:Equip|Reconfigure)\b/.test(l));
}

/** Les mots-clés imprimés d'une carte hors du champ de bataille (face avant), en minuscules. */
export function motsClesImprimes(data: CardData | undefined): string[] {
  const texte = (data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "").replace(/\([^)]*\)/g, "");
  return texte.split("\n").filter((l) => !/[.:"]/.test(l)).flatMap((l) => l.split(/[,;]\s*/)).map((k) => k.trim().toLowerCase()).filter(Boolean);
}

/** « The same is true for first strike, landwalk, protection… » : ceux de ces mots-clés que porte au moins une des cartes (ou des créatures adverses). */
function motsClesDe(g: GameState, src: CardInstance, de: Extract<StaticAbility, { kind: "motsClesDe" }>["de"], motsCles: string[]): string[] {
  const couleurs = ["white", "blue", "black", "red", "green"].map((c) => `protection from ${c}`);
  const demande = (k: string) => motsCles.includes(k) || (motsCles.includes("landwalk") && /walk$/.test(k)) || (motsCles.includes("protection") && /^protection from /.test(k)) || (motsCles.includes("protection from any color") && couleurs.includes(k));
  if (de.zone === "fouillees") return [...new Set((src.fouilleesCartes ?? []).filter((id) => /\bCreature\b/.test(g.cardData[id]?.faces?.[0]?.typeLine ?? g.cardData[id]?.typeLine ?? "")).flatMap((id) => motsClesImprimes(g.cardData[id])))].filter(demande);
  const portes = Object.values(g.cards).flatMap((c) => {
    if (de.zone === "adversaires") {
      if (c.zone !== "battlefield" || c.controllerId === src.controllerId || c.instanceId === src.instanceId || areTeammates(g, c.controllerId, src.controllerId)) return [];
      if (!c.faceDown && g.cardData[c.cardId]?.name === g.cardData[src.cardId]?.name) return [];
      const st = characteristicsBeforePT(g, c);
      if (!st.types.includes("Creature")) return [];
      return [...st.keywords, ...(st.noPrinted ? [] : motsClesImprimes(g.cardData[c.cardId]).filter((k) => !st.lost?.includes(k)))];
    }
    if (de.zone === "cimetieres" ? c.zone !== "graveyard" : c.zone !== "exile") return [];
    if (c.isToken || c.faceDown) return [];
    if (de.zone === "exileAvecElle" ? c.exiledWith !== src.instanceId : !/\bCreature\b/.test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "")) return [];
    if (de.marqueur && !c.counters[de.marqueur]) return [];
    return motsClesImprimes(g.cardData[c.cardId]);
  });
  return [...new Set(portes)].filter(demande);
}

/** Les mots-clés de cette liste (« landwalk », « protection » : toutes leurs sortes) que porte une carte : sur le champ de bataille, ceux du moment ; ailleurs, ceux imprimés. */
export function motsClesPortes(g: GameState, c: CardInstance, liste: string[]): string[] {
  const demande = (k: string) => liste.includes(k) || (liste.includes("landwalk") && /walk$/.test(k)) || (liste.includes("protection") && /^protection from /.test(k));
  if (c.zone !== "battlefield") return c.isToken || c.faceDown ? [] : [...new Set(motsClesImprimes(g.cardData[c.cardId]))].filter(demande);
  const st = characteristicsBeforePT(g, c);
  const imprimes = st.noPrinted || c.faceDown ? [] : motsClesImprimes(g.cardData[c.cardId]).filter((k) => !st.lost?.includes(k));
  return [...new Set([...st.keywords, ...imprimes])].filter(demande);
}

/** Les capacités de loyauté (606.1) d'un planeswalker, son nom remplacé par « ~ ». */
function lignesDeLoyaute(data: CardData, faceIndex: number): string[] {
  const face = data.faces?.[faceIndex];
  const name = face?.name ?? data.name;
  const names = [name, name?.split(",")[0]].filter((n): n is string => !!n);
  return oracleLines(face?.oracleText ?? data.oracleText ?? "")
    .map((l) => l.replace(/\s*\([^)]*\)/g, "").trim())
    .filter((l) => /^[+−-]?(?:\d+|X)\s*:/.test(l))
    .map((l) => names.reduce((t, n) => t.replaceAll(n, "~"), l));
}

/** Les capacités activées et déclenchées d'une carte exilée avec ce permanent, son nom remplacé par celui du permanent. */
function lignesDonnees(data: CardData, own: string): string[] {
  return oracleLines(data.oracleText ?? "")
    .map((l) => l.replace(/\s*\([^)]*\)/g, "").trim())
    .filter((l) => /^(?:[A-Z][A-Za-z' -]+ — )?(?:When|Whenever|At)\b/.test(l) || /^(?:Equip|Crew|Reconfigure)\b/.test(l) || /^[^."]*?(?:\{[^}]+\}|\bSacrifice\b|\bTap\b|\bPay\b|\bRemove\b|\bExile\b|\bDiscard\b)[^."]*?: /.test(l))
    // 201.5b : la capacité prise à une autre carte la nomme (nom complet ou court) : c'est désormais l'objet qui l'a.
    .map((l) => (data.name ? renameSelf(l, data.name, own) : l));
}

/** Les conditions « as long as … » déjà vérifiées pendant une évaluation, par condition et par source. */
type ConditionMemo = Map<StaticCondition, Map<CardInstance, boolean>>;

/** Tous les effets des couches 3 à 7 qui jouent sur ce permanent. */
function layerEffects(g: GameState, card: CardInstance, sources: CardInstance[], w: LayerWorld, readsPT: { value: boolean } = { value: false }, conditions: ConditionMemo = new Map()): Eff[] {
  const out: Eff[] = [];
  // Un décompte (« for each legendary creature you control ») ne dépend que de la partie, pas de l'état d'essai du
  // monde : il est calculé une fois par monde (évaluation externe ou portée), même si les dépendances (613.8) rejouent
  // l'effet et que chaque permanent compté, évalué à son tour, porte le même effet (Jodah : sinon le coût explose).
  const count = (spec: CountSpec, src: CardInstance): number => {
    let bySrc = w.counts.get(spec);
    if (!bySrc) w.counts.set(spec, (bySrc = new Map()));
    let n = bySrc.get(src.instanceId);
    if (n === undefined) bySrc.set(src.instanceId, (n = countValue(g, spec, src)));
    return n;
  };
  /** Les décomptes propres à la créature touchée : ses types, les autres créatures qui en partagent un avec elle (types après la couche 4). */
  const parObjet = (spec: CountSpec, o: CardState, oid: string, src: CardInstance): number | undefined => {
    if (spec.kind === "foisAttaque") {
      const vu = g.cards[oid]?.attackedPlayers;
      return vu?.turn === g.turn.number ? vu.ids.length : 0;
    }
    if (spec.kind !== "partageurs" && spec.kind !== "typesDeLObjet") return undefined;
    const siens = typesDeCreatureDe(o);
    if (spec.kind === "typesDeLObjet") return siens.includes("*") ? spec.max : Math.min(spec.max, siens.length);
    return Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.instanceId !== oid && matchesFilter(g, c, spec.filter, src) && partagentUnType(siens, c.faceDown ? [] : typesDeCreatureDe(characteristicsBeforePT(g, c)))).length;
  };
  /** « as long as you control N or more … » : le décompte s'arrête dès N atteint (même réponse, moins de permanents évalués). */
  const atLeast = (spec: CountSpec, src: CardInstance, min: number): boolean => {
    let bySrc = w.counts.get(spec);
    if (!bySrc) w.counts.set(spec, (bySrc = new Map()));
    const full = bySrc.get(src.instanceId);
    if (full !== undefined) return full >= min;
    const key = `${src.instanceId}\u0000${min}`;
    let ok = bySrc.get(key);
    if (ok === undefined) bySrc.set(key, (ok = countAtLeast(g, spec, src, min) ? 1 : 0));
    return ok === 1;
  };
  /**
   * « as long as … » (`staticConditionHolds`) : redemandé par chaque effet, pour chaque paire d'effets (613.8) et chaque
   * couche, il se calcule une fois par évaluation. Même réponse à chaque fois : la partie et les permanents « en cours »
   * (`evaluating`) ne changent pas, et les évaluations imbriquées qu'il demande restent dans `nested` (#848).
   */
  const holds = (cond: StaticCondition, src: CardInstance): boolean => {
    let bySrc = conditions.get(cond);
    if (!bySrc) conditions.set(cond, (bySrc = new Map()));
    let ok = bySrc.get(src);
    if (ok === undefined) bySrc.set(src, (ok = staticConditionHolds(g, cond, src)));
    return ok;
  };
  const self = card.instanceId;
  const target = [self];
  const inWorld = new Set([self, ...sources.map((c) => c.instanceId)]);
  /** Les objets du monde qui correspondent à l'un des filtres, dans l'état où les couches précédentes les ont laissés. */
  const matching = (w: ReadonlyMap<string, CardState>, filters: Parameters<typeof matchesFilterState>[3][], src: CardInstance): string[] => {
    if (filters.some((f) => f.stat)) readsPT.value = true;
    const ids: string[] = [];
    for (const [oid, st] of w) {
      const real = g.cards[oid];
      if (real && filters.some((f) => matchesFilterState(g, real, st, f, src))) ids.push(oid);
    }
    return ids;
  };
  /** `matching` pour un seul objet (la dépendance ne réexamine que les objets changés : `affectsOne`). */
  const matchingOne = (w: ReadonlyMap<string, CardState>, id: string, filters: Parameters<typeof matchesFilterState>[3][], src: CardInstance): boolean => {
    if (filters.some((f) => f.stat)) readsPT.value = true;
    const st = w.get(id);
    const real = g.cards[id];
    return !!st && !!real && filters.some((f) => matchesFilterState(g, real, st, f, src));
  };
  let readsKeywords = false;
  /** « as long as it's a Human », « … untapped » (`siSoi`, `ifHost.filtres`) : l'objet, dans l'état laissé par les couches précédentes, correspond à l'un des filtres de chaque groupe. */
  const etatOk = (w: ReadonlyMap<string, CardState>, id: string, groupes: { filtres: PermFilter[]; not?: true }[] | undefined, src: CardInstance): boolean => !groupes || groupes.every((e) => matchingOne(w, id, e.filtres, src) !== !!e.not);
  const litObjet = (groupes: { filtres: PermFilter[] }[] | undefined) => !!groupes?.some((e) => e.filtres.some(litMotsCles));
  const notStripped = (id: string) => (w: ReadonlyMap<string, CardState>) => !(w.get(id)?.noPrinted ?? false);

  /** « … in addition to its other colors and types » : types de carte (couche 4) et couleurs (couche 5) d'un effet statique. */
  const enPlus = (s: StatiqueEnPlus, src: CardInstance, id: string, commun: Omit<Eff, "id" | "layer" | "apply">): void => {
    const { addCardTypes, addColors } = s;
    const setColors = s.couleurChoisie ? (src.chosenType ? [src.chosenType] : undefined) : s.setColors;
    if (addCardTypes?.length || s.legendary || s.tousTerrains || s.addSupertypes) {
      out.push({
        ...commun,
        id: `${id}:cardTypes`,
        layer: 4,
        apply: (o) => ({
          ...o,
          types: [...new Set([...o.types, ...(addCardTypes ?? [])])],
          ...(s.legendary || s.addSupertypes ? { supertypes: [...new Set([...o.supertypes, ...(s.legendary ? ["Legendary"] : []), ...(s.addSupertypes ?? [])])] } : {}),
          ...(s.tousTerrains ? { subtypes: [...new Set([...o.subtypes, ...BASIC_LAND_TYPES])] } : {}),
        }),
      });
    }
    if (s.retireSupertypes) out.push({ ...commun, id: `${id}:supertypesRetires`, layer: 4, apply: (o) => ({ ...o, supertypes: o.supertypes.filter((t) => !s.retireSupertypes!.includes(t)) }) });
    if (addColors) out.push({ ...commun, id: `${id}:couleursEnPlus`, layer: 5, apply: (o) => ({ ...o, colors: [...new Set([...o.colors, ...addColors])] }) });
    if (setColors) out.push({ ...commun, id: `${id}:couleurs`, layer: 5, apply: (o) => ({ ...o, colors: [...setColors] }) });
  };

  for (const src of sources) {
    const imprimee = notStripped(src.instanceId);
    const imprimees = rawStaticsOf(g, src);
    const donnes = src.zone === "battlefield" ? seigneursDonnes(g, src) : [];
    (donnes.length > 0 ? [...imprimees, ...donnes.map((d) => d.statique)] : imprimees).forEach((s, i) => {
      const donne = i < imprimees.length ? undefined : donnes[i - imprimees.length]!;
      const exists = donne ? () => true : imprimee;
      const timestamp = donne ? donne.timestamp : stamp(src);
      const id = `${src.instanceId}:${i}`;
      const group = id;
      if ((s.kind === "anthem" || s.kind === "layered") && s.filters.some(litMotsCles)) readsKeywords = true;
      if ((s.kind === "conditionalSelf" && litObjet(s.siSoi)) || (s.kind === "attached" && litObjet(s.ifHost?.filtres))) readsKeywords = true;
      if (s.kind === "attached") {
        // L'hôte : le permanent évalué ou une autre source du monde (un seigneur enchanté, dont les capacités peuvent disparaître).
        // Rune of Might : l'Aura est attachée à un Équipement, l'effet va à la créature équipée.
        const support = s.viaEquipement && src.attachedTo ? g.cards[src.attachedTo] : undefined;
        if (s.viaEquipement && (!support || /\bAura\b/.test(faceOfCard(g, support).parsedType.subtypes.join(" ")))) return;
        const host = s.viaEquipement ? support!.attachedTo : src.attachedTo;
        if (!host || !inWorld.has(host)) return;
        const hostIds = [host];
        // Combat Research : seulement tant que l'hôte est légendaire (ou du sous-type demandé), dans l'état laissé par les couches précédentes.
        const hostOk = (w: ReadonlyMap<string, CardState>) => {
          const st = w.get(host);
          const c = s.ifHost;
          if (!c || s.viaEquipement) return true;
          const ok =
            !(c.supertype && !st?.supertypes.includes(c.supertype)) &&
            !(c.subtype && !st?.subtypes.includes(c.subtype) && !st?.changeling && !st?.allCreatureTypes) &&
            !(c.color && !st?.colors.includes(c.color)) &&
            !(c.type && !st?.types.some((t) => t.toLowerCase() === c.type)) &&
            !(c.attacking && !g.combat?.attackers[host]) &&
            !(c.cond && !holds(c.cond, src)) &&
            !(c.condHote && !holds(c.condHote, g.cards[host]!)) &&
            etatOk(w, host, c.filtres, src) &&
            !(c.yourTurn && !isActivePlayer(g, src.controllerId));
          return c.not ? !ok : ok;
        };
        const { terrains, remplaceTypes } = s;
        if (terrains || remplaceTypes) {
          const nouveaux = terrains === "choisi" ? (src.chosenType ? [src.chosenType] : undefined) : terrains;
          out.push({
            id: `${id}:remplace`,
            group,
            layer: 4,
            timestamp,
            exists,
            affects: (w) => (hostOk(w) ? hostIds : []),
            // Comme « Nonbasic lands are Mountains » : ce que fait l'effet dépend du type de l'hôte (613.8a).
            what: (o) => [o.types, nouveaux],
            apply: (o) => {
              let etat = o;
              if (remplaceTypes) etat = { ...etat, types: [...remplaceTypes], subtypes: etat.subtypes.filter((t) => sousTypeDe(t, remplaceTypes)), ...(remplaceTypes.includes("Creature") ? {} : { changeling: false, allCreatureTypes: false }) };
              // 305.7 : ses types de terrain sont remplacés et les capacités de son texte disparaissent.
              if (nouveaux && etat.types.includes("Land")) etat = { ...etat, subtypes: [...etat.subtypes.filter((t) => !isLandSubtype(t)), ...nouveaux], noPrinted: true };
              return etat;
            },
          });
        }
        if (s.couleurChoisie && src.chosenType) {
          const couleur = src.chosenType;
          out.push({ id: `${id}:couleurChoisie`, group, layer: 5, timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), apply: (o) => ({ ...o, colors: [couleur] }) });
        }
        enPlus(s, src, id, { group, timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []) });
        if (s.addTypes && s.addTypes.length > 0) {
          const add = s.addTypes;
          out.push({ id: `${id}:types`, group, layer: 4, timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), apply: (o) => (s.remplaceTypesCreature ? { ...o, subtypes: [...o.subtypes.filter((x) => !isCreatureSubtype(x)), ...add], changeling: false, allCreatureTypes: false } : { ...o, subtypes: [...new Set([...o.subtypes, ...add])] }) });
        }
        if (s.everyCreatureType) out.push({ id: `${id}:tousTypes`, group, layer: 4, timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), apply: (o) => ({ ...o, allCreatureTypes: true }) });
        if (s.loseAll) out.push({ id: `${id}:loseAll`, group, layer: 6, timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), apply: (o) => ({ ...o, noPrinted: true, keywords: [], abilities: [] }) });
        if (s.keywords.length > 0) out.push({ id: `${id}:kw`, group, layer: 6, timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), donne: s.keywords, apply: addKeywords(sourceKeywords(s.keywords, src)) });
        if (s.lose && s.lose.length > 0) out.push({ id: `${id}:lose`, group, layer: 6, timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), apply: loseKeywords(s.lose) });
        if (s.grantText) {
          const texts = s.grantText.map((t) => (nommeLeDonneur(t) ? inscrireLeDonneur(t, src.instanceId, nomDe(g, src)) : t));
          out.push({ id: `${id}:text`, group, layer: 6, timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), donne: [], apply: (o) => ({ ...o, abilities: [...o.abilities, ...texts] }) });
        }
        // Psychic Paper : nom (couche 3, comme « becomes ») et type de créature (couche 4) choisis en dernier.
        if (s.chosenNameType && src.chosenNameType) {
          const { name, type } = src.chosenNameType;
          out.push({ id: `${id}:name`, group, layer: 3, timestamp, exists, affects: () => hostIds, apply: (o) => ({ ...o, name }) });
          out.push({ id: `${id}:ctype`, group, layer: 4, timestamp, exists, affects: () => hostIds, apply: (o) => ({ ...o, changeling: false, allCreatureTypes: false, subtypes: [...o.subtypes.filter((t) => !isCreatureSubtype(t)), type] }) });
        }
        if (s.basePT) {
          const { power, toughness } = s.basePT;
          out.push({ id: `${id}:base`, group, layer: "7b", timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), apply: (o) => ({ ...o, power, toughness }) });
        }
        if (s.basePTCompte) {
          const compte = s.basePTCompte;
          out.push({ id: `${id}:base`, group, layer: "7b", timestamp, exists, affects: (w) => (hostOk(w) ? hostIds : []), apply: (o) => { const n = count(compte, src); return { ...o, power: n, toughness: n }; } });
        }
        if (s.power !== 0 || s.toughness !== 0) {
          out.push({
            id: `${id}:pt`,
            group,
            layer: "7c",
            timestamp,
            exists,
            affects: (w) => ((!s.ifCreature || w.get(host)?.types.includes("Creature")) && hostOk(w) ? hostIds : []),
            apply: (o) => {
              const times = s.perCount ? (parObjet(s.perCount, o, host, src) ?? count(s.perCount, src)) : 1;
              return addPt(s.power * times, s.toughness * times)(o);
            },
          });
        }
      } else if (s.kind === "imprintAbilities") {
        // Idris : les capacités activées et déclenchées des cartes exilées avec elle, et +X/+X (valeur de mana).
        // Nicol Bolas, Dragon-God : les capacités de loyauté (606.1) des autres planeswalkers sur le champ de bataille.
        if (s.when && !holds(s.when, src)) return;
        const { activees } = s;
        const { lines, mv: x } = memoPartie(w, `imprint:${src.instanceId}:${i}`, () => (activees ? { lines: capacitesActiveesDe(g, src, activees).map((t) => (s.uneFoisParTour && !/Activate only once each turn/i.test(t) ? `${t} Activate only once each turn.` : t)), mv: 0 } : empruntees(g, src, !!s.loyaltyOfOthers)));
        if (lines.length > 0) out.push({ id: `${id}:text`, group, layer: 6, timestamp, exists, affects: (w) => (s.pour ? matching(w, [s.pour], src) : s.tesCreatures ? sources.filter((c) => c.zone === "battlefield" && c.controllerId === src.controllerId && w.get(c.instanceId)?.types.includes("Creature")).map((c) => c.instanceId) : [src.instanceId]), donne: [], apply: (o) => ({ ...o, abilities: [...o.abilities, ...lines.filter((t) => !o.abilities.includes(t))] }) });
        if (s.ptMv) {
          if (x > 0) out.push({ id: `${id}:pt`, group, layer: "7c", timestamp, exists, affects: () => [src.instanceId], apply: addPt(x, x) });
        }
      } else if (s.kind === "anthem") {
        // Le filtre d'abord, la condition ensuite : « as long as you control … » compte des permanents, inutile si rien n'est touché (#848).
        // Dancer's Chakrams : la capacité appartient à l'hôte, dont le contrôleur est le « you ».
        const vuDe = s.parHote ? (src.attachedTo ? g.cards[src.attachedTo] : undefined) : src;
        if (!vuDe) return;
        const applies = (w: ReadonlyMap<string, CardState>) => {
          const ids = matching(w, s.filters, vuDe);
          if (ids.length === 0) return ids;
          if (s.condition && !atLeast(s.condition.count, src, s.condition.min)) return [];
          if (s.when && !holds(s.when, src)) return [];
          return ids;
        };
        const appliesOne = (w: ReadonlyMap<string, CardState>, oid: string) =>
          matchingOne(w, oid, s.filters, vuDe) && (!s.condition || atLeast(s.condition.count, src, s.condition.min)) && (!s.when || holds(s.when, src));
        // Don Andres, the Renegade : « …, and is a Pirate in addition to its other types » (couche 4 : un type de créature en plus).
        if (s.addTypes && s.addTypes.length > 0) {
          const add = s.addTypes;
          out.push({ id: `${id}:types`, group, layer: 4, timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => ({ ...o, subtypes: [...new Set([...o.subtypes, ...add])] }) });
        }
        enPlus(s, src, id, { group, timestamp, exists, affects: applies, affectsOne: appliesOne });
        if (s.loseAll) out.push({ id: `${id}:loseAll`, group, layer: 6, timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => ({ ...o, noPrinted: true, keywords: [], abilities: [] }) });
        if (s.basePT) {
          const { power, toughness } = s.basePT;
          out.push({ id: `${id}:base`, group, layer: "7b", timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => ({ ...o, power, toughness }) });
        }
        if (s.keywords.length > 0) out.push({ id: `${id}:kw`, group, layer: 6, timestamp, exists, affects: applies, affectsOne: appliesOne, donne: s.keywords, apply: addKeywords(sourceKeywords(s.keywords, src)) });
        if (s.grantText || s.loyautesDeSource) {
          // Kasmina, Enigma Sage : « has the loyalty abilities of ~ » : les lignes de loyauté de la source (606.1).
          const texts = (s.grantText ?? printedTextLines(g, src).filter((l) => /^(?:[+−–-]\d+|0|[+−–-]X):/.test(l))).map((t) => (nommeLeDonneur(t) ? inscrireLeDonneur(t, src.instanceId, nomDe(g, src)) : t));
          out.push({ id: `${id}:text`, group, layer: 6, timestamp, exists, affects: applies, affectsOne: appliesOne, donne: [], apply: (o) => ({ ...o, abilities: [...o.abilities, ...texts.filter((t) => !o.abilities.includes(t))] }) });
        }
        // Gemcutter Buccaneer : un Trésor devenu Équipement qui a reçu « Equipped creature gets +2/+0 » : la créature équipée reçoit le bonus (couche 7c).
        // Le Trésor n'est pas une source de couches : on cherche, parmi les permanents attachés à cette créature, ceux que le filtre de la source touche.
        for (const t of s.grantText ?? []) {
          const eq = /^Equipped creature gets ([+-]\d+)\/([+-]\d+)\.?$/i.exec(t);
          if (!eq) continue;
          const [dp, dt] = [parseInt(eq[1]!, 10), parseInt(eq[2]!, 10)];
          const attached = () => Object.values(g.cards).filter((e) => e.zone === "battlefield" && e.attachedTo === card.instanceId && e.instanceId !== src.instanceId && s.filters.some((f) => matchesFilterState(g, e, printedState(g, e), f, src)));
          out.push({ id: `${id}:equipped:${t}`, layer: "7c", timestamp, exists, affects: () => (attached().length > 0 ? [card.instanceId] : []), apply: addPt(dp, dt) });
        }
        if (s.power !== 0 || s.toughness !== 0) {
          out.push({
            id: `${id}:pt`,
            group,
            layer: "7c",
            timestamp,
            exists,
            affects: applies, affectsOne: appliesOne,
            apply: (o, _w, oid) => {
              const pc = s.perCount;
              const times = pc ? (pc.kind === "ownCounters" ? (g.cards[oid]?.counters[pc.counter] ?? 0) : pc.kind === "ownColors" ? o.colors.length : (parObjet(pc, o, oid, src) ?? count(pc, src))) : 1;
              return addPt(s.power * times, s.toughness * times)(o);
            },
          });
        }
      } else if (s.kind === "layered") {
        // Le filtre d'abord, comme pour « anthem » : Starfield of Nyx (« as long as you control five or more enchantments »).
        const applies = (w: ReadonlyMap<string, CardState>) => {
          const ids = matching(w, s.filters, src);
          return ids.length > 0 && s.when && !holds(s.when, src) ? [] : ids;
        };
        const appliesOne = (w: ReadonlyMap<string, CardState>, oid: string) => matchingOne(w, oid, s.filters, src) && (!s.when || holds(s.when, src));
        const chosen = src.chosenType;
        const addSubtypes = s.addSubtypes === "basicLandTypes" ? BASIC_LAND_TYPES : s.addSubtypes === "chosen" ? (chosen ? [chosen] : []) : (s.addSubtypes ?? []);
        if (s.perdTypesDeCreature) out.push({ id: `${id}:sansTypes`, group, layer: 4, timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => ({ ...o, changeling: false, allCreatureTypes: false, subtypes: o.subtypes.filter((t) => !isCreatureSubtype(t)) }) });
        if (s.addTypes || addSubtypes.length > 0 || s.setSubtypes) {
          out.push({
            id: `${id}:types`,
            group,
            layer: 4,
            timestamp,
            exists,
            affects: applies, affectsOne: appliesOne,
            // Un terrain dont le sous-type devient un type de terrain de base perd ses capacités imprimées (305.7).
            what: (o) => [o.types, s.setSubtypes],
            apply: (o) => {
              let out = o;
              if (s.addTypes) out = { ...out, types: [...new Set([...out.types, ...s.addTypes])] };
              if (s.remplaceTypesCreature && addSubtypes.length > 0) out = { ...out, changeling: false, allCreatureTypes: false, subtypes: out.subtypes.filter((t) => !isCreatureSubtype(t)) };
              if (addSubtypes.length > 0) out = { ...out, subtypes: [...new Set([...out.subtypes, ...addSubtypes])] };
              if (s.setSubtypes) {
                const landTypes = s.setSubtypes.filter((t) => BASIC_LAND_TYPES.includes(t));
                out = { ...out, subtypes: [...out.subtypes.filter((t) => !isLandSubtype(t)), ...s.setSubtypes], noPrinted: out.noPrinted || (landTypes.length > 0 && out.types.includes("Land")) };
              }
              return out;
            },
          });
        }
        if (s.everyCreatureType) out.push({ id: `${id}:changeling`, group, layer: 4, timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => ({ ...o, changeling: true }) });
        if (s.loseKeywords) {
          const gone = s.loseKeywords;
          const forbid = s.forbid;
          out.push({ id: `${id}:perd`, group, layer: 6, timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => loseKeywords(gone)({ ...o, ...(forbid ? { forbid: [...(o.forbid ?? []), ...lower(gone)] } : {}) }) });
        }
        if (s.loseAbilities) out.push({ id: `${id}:lose`, group, layer: 6, timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => ({ ...o, noPrinted: true, keywords: [], abilities: [] }) });
        // Toxicrene : les capacités données après la perte de toutes les autres (même couche, 613.1f).
        if (s.loseAbilities && s.grantText) {
          const texts = s.grantText;
          out.push({ id: `${id}:text`, group, layer: 6, timestamp, exists, affects: applies, affectsOne: appliesOne, donne: [], apply: (o) => ({ ...o, abilities: [...o.abilities, ...texts] }) });
        }
        if (s.basePT === "manaValue") {
          // La valeur de mana de chaque objet touché (202.3), lue en continu.
          const mv = (cid: string) => {
            const c = g.cards[cid];
            return !c || c.faceDown ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0);
          };
          out.push({ id: `${id}:base`, group, layer: "7b", timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o, _w, cid) => ({ ...o, power: mv(cid), toughness: mv(cid) }) });
        } else if (s.basePT) {
          const { power, toughness } = s.basePT;
          out.push({ id: `${id}:base`, group, layer: "7b", timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => ({ ...o, power, toughness }) });
        }
        if (s.basePartielle) {
          const base = s.basePartielle;
          out.push({ id: `${id}:basePartielle`, group, layer: "7b", timestamp, exists, affects: applies, affectsOne: appliesOne, apply: (o) => ({ ...o, ...base }) });
        }
      } else if (s.kind === "becomes") {
        const host = src.attachedTo;
        if (!host || !inWorld.has(host)) return;
        const target = [host];
        const parsed = parseTypeLine(s.typeLine);
        // Lignify : seuls les types de créature sont remplacés ; les autres types de carte restent.
        out.push({ id: `${id}:types`, group, layer: 4, timestamp, exists, affects: () => target, apply: (o) => (s.keepTypes ? { ...o, subtypes: parsed.subtypes } : { ...o, types: parsed.types, subtypes: parsed.subtypes }) });
        if (s.colors) out.push({ id: `${id}:colors`, group, layer: 5, timestamp, exists, affects: () => target, apply: (o) => ({ ...o, colors: s.colors! }) });
        if (s.vehicleCrew) {
          // Swift Reconfiguration : un Véhicule qui garde ses capacités et ses caractéristiques, avec cet équipage.
          out.push({ id: `${id}:crew`, group, layer: 6, timestamp, exists, affects: () => target, donne: [], apply: (o) => ({ ...o, abilities: [...o.abilities, `Crew ${s.vehicleCrew}`] }) });
        } else {
          // « Loses all abilities » : les capacités imprimées et celles gagnées avant (horodatage plus ancien) disparaissent ; ce qui vient après reste (613.7).
          out.push({ id: `${id}:lose`, group, layer: 6, timestamp, exists, affects: () => target, apply: (o) => ({ ...o, noPrinted: true, keywords: [], abilities: [] }) });
          if (s.keywords.length > 0) out.push({ id: `${id}:kw`, group, layer: 6, timestamp, exists, affects: () => target, donne: s.keywords, apply: addKeywords(sourceKeywords(s.keywords, src)) });
          if (s.grantText) {
            const texts = s.grantText;
            out.push({ id: `${id}:text`, group, layer: 6, timestamp, exists, affects: () => target, donne: [], apply: (o) => ({ ...o, abilities: [...o.abilities, ...texts] }) });
          }
          if (s.power !== "") out.push({ id: `${id}:base`, group, layer: "7b", timestamp, exists, affects: () => target, apply: (o) => ({ ...o, power: toNumber(s.power), toughness: toNumber(s.toughness) }) });
        }
        if (s.name) out.push({ id: `${id}:name`, group, layer: 3, timestamp, exists, affects: () => target, apply: (o) => ({ ...o, name: s.name }) });
      } else if (s.kind === "empreinteCreature") {
        // Duplicant (607.2a) : la dernière carte de créature exilée avec lui, face avant.
        const exilee = src.instanceId !== self ? undefined : Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === src.instanceId && !c.faceDown && /\bCreature\b/.test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "")).sort((a, b) => stamp(b) - stamp(a))[0];
        const face = exilee && (g.cardData[exilee.cardId]!.faces?.[0] ?? g.cardData[exilee.cardId]!);
        if (face) {
          const siens = (face.typeLine.split("—")[1] ?? "").trim().split(/\s+/).filter((t) => t && isCreatureSubtype(t));
          out.push({ id: `${id}:types`, group, layer: 4, timestamp, exists, affects: () => target, apply: (o) => ({ ...o, subtypes: [...new Set([...o.subtypes.filter((t) => !isCreatureSubtype(t)), ...siens, s.garde])] }) });
          out.push({ id: `${id}:base`, group, layer: "7b", timestamp, exists, affects: () => target, apply: (o) => ({ ...o, power: toNumber(face.power ?? "0"), toughness: toNumber(face.toughness ?? "0") }) });
        }
      } else if (s.kind === "monstrousKeywords") {
        if (src.instanceId === self && src.monstrous) out.push({ id: `${id}:kw`, group, layer: 6, timestamp, exists, affects: () => target, donne: s.keywords, apply: addKeywords(sourceKeywords(s.keywords, src)) });
      } else if (s.kind === "ptEquals") {
        if (src.instanceId === self) out.push({ id: `${id}:cda`, layer: "7a", timestamp, cda: true, exists, affects: () => target, apply: (o) => ({ ...o, ...(s.only === "toughness" ? {} : { power: count(s.count, src) }), ...(s.only === "power" && s.toughnessPlus === undefined ? {} : { toughness: count(s.count, src) + (s.toughnessPlus ?? 0) }) }) });
      } else if (s.kind === "conditionalSelf") {
        if (src.instanceId === self) {
          const applies = (w: ReadonlyMap<string, CardState>) => (holds(s.condition, src) && etatOk(w, self, s.siSoi, src) ? target : []);
          if (s.notCreature) out.push({ id: `${id}:type`, layer: 4, timestamp, exists, affects: applies, apply: (o) => ({ ...o, types: [...o.types.filter((t) => t !== "Creature"), ...(s.asLand && !o.types.includes("Land") ? ["Land"] : [])], subtypes: o.subtypes.filter((t) => !isCreatureSubtype(t)) }) });
          if (s.setTypes) {
            const { types, subtypes, typesDeCreature } = s.setTypes;
            out.push({ id: `${id}:settypes`, layer: 4, timestamp, exists, affects: applies, apply: (o) => (typesDeCreature ? { ...o, subtypes: [...o.subtypes.filter((t) => !isCreatureSubtype(t)), ...subtypes], changeling: false, allCreatureTypes: false } : { ...o, types: [...types, ...o.types.filter((t) => t === "Instant" || t === "Sorcery")], subtypes: [...subtypes] }) });
          }
          enPlus(s, src, id, { timestamp, exists, affects: applies });
          if (s.addTypes && s.addTypes.length > 0) {
            const add = s.addTypes;
            out.push({ id: `${id}:types`, layer: 4, timestamp, exists, affects: applies, apply: (o) => ({ ...o, subtypes: [...new Set([...o.subtypes, ...add])] }) });
          }
          if (s.everyCreatureType) out.push({ id: `${id}:tousTypes`, layer: 4, timestamp, exists, affects: applies, apply: (o) => ({ ...o, allCreatureTypes: true }) });
          if (s.keywords.length > 0) out.push({ id: `${id}:kw`, layer: 6, timestamp, exists, affects: applies, donne: s.keywords, apply: addKeywords(sourceKeywords(s.keywords, src)) });
          if (s.colors) {
            const couleurs = s.colors;
            out.push({ id: `${id}:colors`, layer: 5, timestamp, exists, affects: applies, apply: (o) => ({ ...o, colors: couleurs }) });
          }
          if (s.grantText) {
            const texts = s.grantText;
            out.push({ id: `${id}:text`, layer: 6, timestamp, exists, affects: applies, donne: [], apply: (o) => ({ ...o, abilities: [...o.abilities, ...texts.filter((x) => !o.abilities.includes(x))] }) });
          }
          if (s.basePT) {
            const { power, toughness } = s.basePT;
            out.push({ id: `${id}:base`, layer: "7b", timestamp, exists, affects: applies, apply: (o) => ({ ...o, power, toughness }) });
          }
          if (s.power !== 0 || s.toughness !== 0) out.push({ id: `${id}:pt`, layer: "7c", timestamp, exists, affects: applies, apply: (o) => {
              const n = s.perCount ? count(s.perCount, src) : 1;
              return addPt(s.power * n, s.toughness * n)(o);
            } });
        }
      } else if (s.kind === "motsClesDe") {
        const host = s.hote ? src.attachedTo : src.instanceId;
        if (!host || !inWorld.has(host)) return;
        const mots = motsClesDe(g, src, s.de, s.motsCles);
        if (mots.length > 0) out.push({ id: `${id}:kw`, group, layer: 6, timestamp, exists, affects: () => [host], donne: mots, apply: addKeywords(mots) });
      } else if (s.kind === "selfPump") {
        if (src.instanceId === self) {
          out.push({
            id: `${id}:pump`,
            layer: "7c",
            timestamp,
            exists,
            affects: () => target,
            apply: (o) => {
              const n = count(s.count, src);
              return addPt(s.power * n, s.toughness * n)(o);
            },
          });
        }
      }
    });
  }

  // Marqueurs de mot-clé (122.1b) : couche 6, horodatés quand ils sont mis (613.7c : Abigale fait perdre les capacités, puis met ses marqueurs).
  for (const [kind, n] of Object.entries(card.counters ?? {})) {
    if (n > 0 && KEYWORD_COUNTERS.has(kind)) out.push({ id: `marqueur:${kind}`, layer: 6, timestamp: card.marqueursPoses?.[kind] ?? stamp(card), affects: () => target, donne: [kind], apply: addKeywords([kind]) });
  }

  // « Devient une créature » (animate) et pilotage d'un Véhicule : couche 4 ; force et endurance de base en 7b.
  const animated = card.animated;
  if (animated) {
    const at = animated.timestamp ?? 0;
    const extraTypes = animated.types ?? [];
    const subs = animated.subtypes ?? [];
    out.push({
      id: "animé:types",
      group: "animé",
      layer: 4,
      timestamp: at,
      affects: () => target,
      apply: (o) => {
        const s0 = addCreature(o);
        const s = animated.legendary ? { ...s0, supertypes: [...new Set([...s0.supertypes, "Legendary"])] } : s0;
        if (animated.setTypes) return { ...s, types: ["Creature"], subtypes: [...subs], changeling: false, allCreatureTypes: false };
        const kept = (animated.replaceCreatureTypes ? s.subtypes.filter((t) => !isCreatureSubtype(t)) : s.subtypes).filter((t) => !animated.sansSousTypes?.includes(t));
        return {
          ...s,
          types: [...new Set([...s.types, ...extraTypes])],
          subtypes: [...new Set([...kept, ...subs])],
          ...(animated.replaceCreatureTypes ? { changeling: false, allCreatureTypes: false } : {}),
        };
      },
    });
    if (animated.name) {
      const name = animated.name;
      out.push({ id: "animé:nom", group: "animé", layer: 3, timestamp: at, affects: () => target, apply: (o) => ({ ...o, name }) });
    }
    if (animated.colors) {
      const colors = animated.colors;
      out.push({ id: "animé:couleurs", group: "animé", layer: 5, timestamp: at, affects: () => target, apply: (o) => ({ ...o, colors: [...colors] }) });
    }
    if (animated.loseAbilities) out.push({ id: "animé:capacités", group: "animé", layer: 6, timestamp: at, affects: () => target, apply: (o) => ({ ...o, noPrinted: true, keywords: [], abilities: [] }) });
    if (animated.power !== undefined && animated.toughness !== undefined) {
      const { power, toughness } = animated;
      out.push({ id: "animé:pt", group: "animé", layer: "7b", timestamp: at, affects: () => target, apply: (o) => ({ ...o, power, toughness }) });
    }
  }
  // L'Anneau (701.54, niveau 1) : le porteur de l'Anneau est légendaire.
  const ring = g.players[card.controllerId]?.ring;
  if (ring?.bearer === card.instanceId) {
    out.push({ id: "porteur", layer: 4, timestamp: MAX_STAMP, affects: () => target, apply: (o) => ({ ...o, supertypes: [...new Set([...o.supertypes, "Legendary"])] }) });
  }
  // Station : un vaisseau avec force et endurance est une créature-artefact à partir de son seuil.
  const station = stationOf(g, card);
  if (station?.creatureAt !== undefined && (card.counters["charge"] ?? 0) >= station.creatureAt) {
    out.push({ id: "station", layer: 4, timestamp: stamp(card), affects: () => target, apply: (o) => ({ ...o, types: [...new Set([...o.types, "Creature"])] }) });
  }
  // Carte à niveaux (711.2a, b) : la force et l'endurance de base du palier (613.4b).
  if (station?.base) {
    const { power, toughness } = station.base;
    out.push({ id: "niveau", layer: "7b", timestamp: stamp(card), affects: () => target, apply: (o) => ({ ...o, power: toNumber(power), toughness: toNumber(toughness) }) });
  }
  // Reconfigurer (702.151b) : attaché à une créature, l'équipement n'est plus une créature.
  if (reconfiguredAttached(g, card)) {
    out.push({ id: "reconfiguré", layer: 4, timestamp: MAX_STAMP, affects: () => target, apply: (o) => ({ ...o, types: o.types.filter((t) => t !== "Creature"), subtypes: o.subtypes.filter((t) => !isCreatureSubtype(t)) }) });
  }
  if (card.crewed) out.push({ id: "pilotage", layer: 4, timestamp: typeof card.crewed === "number" ? card.crewed : MAX_STAMP, affects: () => target, apply: addCreature });

  // Bonus jusqu'à la fin du tour, marqueurs +1/+1 et −1/−1 (7c), échanges (7d).
  const boost = card.ptBoost;
  if (boost) out.push({ id: "bonus", layer: "7c", timestamp: stamp(card), affects: () => target, apply: addPt(boost.power, boost.toughness) });
  // 122.1b : un marqueur « +N/+M » (ou « -N/-M ») donne ces bonus à la créature, autant de fois qu'il y a de marqueurs (+1/+1, +2/+2, +1/+0…).
  let counterPower = 0;
  let counterToughness = 0;
  for (const [kind, n] of Object.entries(card.counters ?? {})) {
    const pt = /^([+-]\d+)\/([+-]\d+)$/.exec(kind);
    if (pt && n > 0) {
      counterPower += n * Number(pt[1]);
      counterToughness += n * Number(pt[2]);
    }
  }
  if (counterPower || counterToughness) out.push({ id: "marqueurs", layer: "7c", timestamp: stamp(card), affects: () => target, apply: addPt(counterPower, counterToughness) });
  for (let i = 0; i < (card.ptSwitches ?? 0); i++) out.push({ id: `échange:${i}`, layer: "7d", timestamp: stamp(card), affects: () => target, apply: (o) => ({ ...o, power: o.toughness, toughness: o.power }) });

  // Effets stockés par les sorts et capacités résolus (611.2) : couche 6.
  for (const e of storedEffectsOn(g, self)) {
    if (e.mod.kind === "keywords") out.push({ id: e.id, layer: 6, timestamp: e.timestamp, affects: () => target, donne: e.mod.keywords, apply: addKeywords(e.mod.keywords) });
    else if (e.mod.kind === "loseKeywords") out.push({ id: e.id, layer: 6, timestamp: e.timestamp, affects: () => target, apply: ((perdus: string[], interdits?: true) => (o: CardState) => loseKeywords(perdus)({ ...o, ...(interdits ? { forbid: [...(o.forbid ?? []), ...lower(perdus)] } : {}) }))(e.mod.keywords, e.mod.interdits) });
    else if (e.mod.kind === "addSubtypes") {
      const add = e.mod.subtypes;
      const replace = !!e.mod.replaceCreatureTypes;
      const all = !!e.mod.allCreatureTypes;
      out.push({ id: e.id, layer: 4, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, subtypes: [...new Set([...(replace ? o.subtypes.filter((t) => !isCreatureSubtype(t)) : o.subtypes), ...add])], ...(replace ? { changeling: false, allCreatureTypes: false } : {}), ...(all ? { allCreatureTypes: true } : {}) }) });
    } else if (e.mod.kind === "typesTerrain") {
      const { types, enPlus } = e.mod;
      // 305.7 : sans « in addition », ses types de terrain sont remplacés et ses capacités imprimées disparaissent.
      out.push({ id: e.id, layer: 4, timestamp: e.timestamp, affects: () => target, apply: (o) => (!o.types.includes("Land") ? o : { ...o, subtypes: [...new Set([...(enPlus ? o.subtypes : o.subtypes.filter((t) => !isLandSubtype(t))), ...types])], ...(enPlus ? {} : { noPrinted: true }) }) });
    } else if (e.mod.kind === "setCardTypes") {
      const types = e.mod.types;
      out.push({ id: e.id, layer: 4, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, types: [...types], subtypes: types.includes("Creature") ? o.subtypes : o.subtypes.filter((t) => !isCreatureSubtype(t)) }) });
    } else if (e.mod.kind === "removeSubtypes") {
      const retires = e.mod.subtypes;
      out.push({ id: e.id, layer: 4, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, subtypes: o.subtypes.filter((t) => !retires.includes(t)) }) });
    } else if (e.mod.kind === "nom") {
      const { nom } = e.mod;
      out.push({ id: e.id, layer: 3, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, name: nom }) });
    } else if (e.mod.kind === "addCardTypes") {
      const { types, supertypes } = e.mod;
      out.push({ id: e.id, layer: 4, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, types: [...new Set([...o.types, ...types])], ...(supertypes ? { supertypes: [...new Set([...o.supertypes, ...supertypes])] } : {}) }) });
    } else if (e.mod.kind === "removeCardTypes") {
      const types = e.mod.types;
      out.push({ id: e.id, layer: 4, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, types: o.types.filter((t) => !types.includes(t)), subtypes: types.includes("Creature") ? o.subtypes.filter((t) => !isCreatureSubtype(t)) : o.subtypes }) });
    } else if (e.mod.kind === "setColors") {
      const colors = e.mod.colors;
      out.push({ id: e.id, layer: 5, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, colors: [...colors] }) });
    } else if (e.mod.kind === "addColors") {
      const colors = e.mod.colors;
      out.push({ id: e.id, layer: 5, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, colors: [...new Set([...o.colors, ...colors])] }) });
    } else if (e.mod.kind === "basePT") {
      const { power, toughness, compte, forceSeule } = e.mod;
      out.push({
        id: e.id,
        layer: "7b",
        timestamp: e.timestamp,
        affects: () => target,
        apply: (o) => {
          const n = compte ? count(compte, card) : undefined;
          return { ...o, power: n ?? power ?? o.power, toughness: (forceSeule ? undefined : n) ?? toughness ?? o.toughness };
        },
      });
    } else if (e.mod.kind === "bonus") {
      out.push({ id: e.id, layer: "7c", timestamp: e.timestamp, affects: () => target, apply: addPt(e.mod.power, e.mod.toughness) });
    } else if (e.mod.kind === "loseAllAbilities") {
      // Une capacité donnée plus tard (horodatage plus récent) s'ajoute après : l'ordre des effets de la couche 6 la garde (613.7).
      out.push({ id: e.id, layer: 6, timestamp: e.timestamp, affects: () => target, apply: (o) => ({ ...o, noPrinted: true, keywords: [], abilities: [] }) });
    } else if (e.mod.kind === "ability") {
      const text = e.mod.text;
      out.push({ id: e.id, layer: 6, timestamp: e.timestamp, affects: () => target, donne: [], apply: (o) => ({ ...o, abilities: [...o.abilities, text] }) });
    }
  }
  // Un mot-clé ou un texte donné ne change ce que les autres effets touchent que si un filtre lit les mots-clés (« creatures
  // with flying »), ou s'il donne tous les types de créature (Changelin) : sinon aucun effet n'en dépend (613.8a).
  if (!readsKeywords) for (const e of out) if (e.layer === 6 && e.donne && !e.donne.some((k) => k.toLowerCase() === "changeling")) e.discret = true;
  return out;
}

/**
 * Ce qui ne dépend que de l'état de la partie, pas du permanent évalué : les sources de couches, le drapeau
 * « quelque chose joue dans les couches », les états imprimés des sources, et (dans une portée) les résultats déjà
 * calculés. Calculé une fois par évaluation, ou une fois pour toute une portée (`withLayerScope`).
 */
interface LayerWorld {
  g: GameState;
  /** Les permanents dont les statiques jouent dans les couches (ils entrent dans le monde avec le permanent évalué). */
  sources: CardInstance[];
  sourceIds: Set<string>;
  /** Au moins une source : tout permanent passe alors par les couches. */
  anySource: boolean;
  /** États imprimés, par objet (pas par identifiant : une copie « regard en arrière » d'une carte partie n'est pas la carte). */
  printed: Map<CardInstance, CardState>;
  /**
   * Résultats des évaluations les plus externes, seulement dans une portée (l'état ne change pas le temps de la portée),
   * par objet puis par force/endurance imprimées imposées.
   */
  results?: Map<CardInstance, Map<string, CardState>>;
  /** Autres calculs qui ne dépendent que de la partie (`memoInScope`). */
  memo?: Map<string, unknown>;
  /** Évaluations externes arrêtées après la couche 6 (`characteristicsBeforePT`), seulement dans une portée : voir `Started`. */
  started?: Map<CardInstance, Started>;
  /**
   * Résultats des évaluations imbriquées (par identifiant, « |6 » pour les couches 1 à 6 seules) : sans eux, un effet
   * qui compte des permanents (« +X/+X, où X est le nombre de créatures légendaires que vous contrôlez », Jodah)
   * réévalue tous les autres permanents à chaque niveau de récursion et le jeu se fige. Ils vivent avec le monde : le
   * temps de l'évaluation la plus externe, ou de toute la portée (`withLayerScope`).
   */
  nested: Map<string, CardState>;
  /** Les décomptes des effets de couches (`countValue`), valables comme `nested`. */
  counts: Map<CountSpec, Map<string, number>>;
  /** Calculs qui ne dépendent que de la partie, partagés entre les mondes d'une même lecture seule (`memoPartie`). */
  partage: Map<string, unknown>;
  /** Décomptes de permanents en cours d'évaluation (`compterPermanents`), oubliés au début de chaque évaluation externe. */
  tallies: Map<PermFilter, Map<string, Tally>>;
  /**
   * L'état après les couches 1 à 5 des permanents dont le type, le nom ou la couleur n'est pas celui imprimé. Un permanent
   * « en cours » (`evaluating`) dont on redemande les caractéristiques est vu ainsi, et non à l'état imprimé : une condition
   * de la couche 6 ou 7 (« as long as you control three or more artifacts ») le compte avec ses types définitifs (613.1, #1207).
   */
  formes: Map<string, CardState>;
}

/** Un calcul qui ne lit que la partie (jamais les couches), gardé le temps du monde. */
function memoPartie<T>(w: LayerWorld, key: string, compute: () => T): T {
  if (w.partage.has(key)) return w.partage.get(key) as T;
  const value = compute();
  w.partage.set(key, value);
  return value;
}

/** Un décompte de permanents : ceux qui restent à examiner, et la réponse des autres quand ils ne sont pas « en cours ». */
interface Tally {
  all: CardInstance[];
  known: Map<string, boolean>;
  pending: CardInstance[];
  yes: number;
}

/** Les critères qui ne lisent que le permanent lui-même et la source : sa réponse ne dépend d'aucun autre permanent. */
const CRITERES_PROPRES: ReadonlySet<string> = new Set<keyof PermFilter>(["types", "notTypes", "whose", "others", "legendary", "nonlegendary", "token", "nontoken", "commander", "tapped", "untapped", "subtype", "orSubtype", "anySubtype", "notSubtype", "chosenType", "chosenColor", "colors", "notColors", "multicolored", "colorless", "basic", "nonbasic", "snow", "nonsnow", "historic", "withCounter", "counters", "attacking", "owned", "notOwned", "faceDown"]);
const criteresPropres = new WeakMap<PermFilter, boolean>();
function seulementPropres(filter: PermFilter): boolean {
  let ok = criteresPropres.get(filter);
  if (ok === undefined) criteresPropres.set(filter, (ok = Object.entries(filter).every(([k, v]) => v === undefined || CRITERES_PROPRES.has(k))));
  return ok;
}

function tallyFor(g: GameState, filter: PermFilter, source: { instanceId: string; controllerId: PlayerId; chosenType?: string }, list: () => CardInstance[]): Tally | undefined {
  if (evaluating.size === 0 || !seulementPropres(filter)) return undefined;
  const w = worldFor(g);
  let bySource = w.tallies.get(filter);
  if (!bySource) w.tallies.set(filter, (bySource = new Map()));
  const key = `${source.instanceId}|${source.controllerId}|${source.chosenType ?? ""}`;
  let t = bySource.get(key);
  if (!t) {
    const all = list();
    bySource.set(key, (t = { all, known: new Map(), pending: all, yes: 0 }));
  }
  return t;
}

/** « N permanents ou plus ? » : comme `compterPermanents`, mais le parcours s'arrête dès `min` atteint (`countAtLeast`). */
export function auMoinsPermanents(g: GameState, filter: PermFilter, source: { instanceId: string; controllerId: PlayerId; chosenType?: string }, min: number, list: () => CardInstance[]): boolean | undefined {
  const t = tallyFor(g, filter, source, list);
  if (!t) return undefined;
  let n = 0;
  for (const c of t.all) {
    const current = evaluating.has(c.instanceId);
    let ok = current ? undefined : t.known.get(c.instanceId);
    if (ok === undefined) {
      ok = matchesFilter(g, c, filter, source);
      if (!current && !t.known.has(c.instanceId)) {
        t.known.set(c.instanceId, ok);
        if (ok) t.yes++;
      }
    }
    if (ok && ++n >= min) return true;
  }
  return false;
}

/**
 * Le nombre de permanents de `list` (le champ de bataille) qui correspondent au filtre, demandé pendant une évaluation des
 * couches ; `undefined` hors d'une évaluation ou si le filtre lit d'autres permanents (le décompte ordinaire se fait alors).
 *
 * « As long as you control five or more enchantments » se vérifie pour évaluer chacun des permanents que cette même
 * condition compte : n évaluations imbriquées de n permanents (#848). Or d'une évaluation à l'autre, seuls changent les
 * permanents « en cours » (`evaluating`, vus à l'état imprimé) : les autres ont leur résultat imbriqué dans `nested`, qui
 * ne change plus. On garde donc leur réponse, et on ne réexamine que ceux en cours : même nombre, et mêmes évaluations
 * imbriquées dans le même ordre.
 */
export function compterPermanents(g: GameState, filter: PermFilter, source: { instanceId: string; controllerId: PlayerId; chosenType?: string }, list: () => CardInstance[]): number | undefined {
  const t = tallyFor(g, filter, source, list);
  if (!t) return undefined;
  let current = 0;
  for (const c of t.pending) {
    if (t.known.has(c.instanceId)) continue; // Examiné entre-temps par une évaluation imbriquée.
    const ok = matchesFilter(g, c, filter, source);
    if (evaluating.has(c.instanceId)) current += ok ? 1 : 0;
    else if (!t.known.has(c.instanceId)) {
      t.known.set(c.instanceId, ok);
      if (ok) t.yes++;
    }
  }
  const { known } = t;
  t.pending = t.pending.filter((c) => !known.has(c.instanceId));
  // Un permanent en cours dont la réponse est connue : il compte ici à l'état imprimé.
  for (const id of evaluating) {
    const before = known.get(id);
    if (before === undefined) continue;
    const now = matchesFilter(g, g.cards[id]!, filter, source);
    if (now !== before) current += now ? 1 : -1;
  }
  return t.yes + current;
}

let scope: LayerWorld | null = null;
/**
 * Le monde de l'évaluation la plus externe en cours : une évaluation imbriquée (un effet qui compte des permanents,
 * un filtre qui lit les types d'un autre permanent) le réutilise, car la partie ne change pas pendant une évaluation.
 */
let active: LayerWorld | null = null;
/**
 * Lecture seule sans portée (`withReadOnlyLayers`) : ce qui ne dépend que de la partie (sources, états imprimés) et les
 * résultats des évaluations les plus externes, gardés tant que la partie ne change pas. Contrairement à une portée,
 * chaque évaluation externe garde ses propres résultats imbriqués : les résultats sont exactement ceux d'un appel isolé.
 */
interface ReadOnlyCache {
  g: GameState;
  base?: LayerWorld;
  results: Map<CardInstance, Map<string, CardState>>;
  started?: Map<CardInstance, Started>;
  /** Calculs qui ne dépendent que de la partie (`memoInScope`). */
  memo?: Map<string, unknown>;
}

/**
 * Une évaluation externe des couches 1 à 6 d'un permanent (sans valeurs imprimées imposées), gardée pour être finie par
 * la couche 7 si l'évaluation complète du même permanent est demandée ensuite dans la même portée ou la même lecture
 * seule (#469) : mêmes effets, même monde après la couche 6, mêmes ensembles fixés, donc même résultat qu'une évaluation
 * complète, sans refaire les couches 1 à 6 (les actions d'état demandent « créature ? » puis l'endurance).
 */
interface Started {
  progress: LayerProgress<CardState>;
  effects: Eff[];
  readsPT: { value: boolean };
  /** À vider avant de reprendre : d'autres évaluations externes ont pu finir entre-temps (`results`). */
  conditions: ConditionMemo;
}
let readOnly: ReadOnlyCache | null = null;
const readOnlyFor = (g: GameState): ReadOnlyCache | null => (readOnly !== null && readOnly.g === g ? readOnly : null);

const worldFor = (g: GameState): LayerWorld => {
  if (scope !== null && scope.g === g) return scope;
  if (evaluating.size > 0 && active !== null && active.g === g) return active;
  const cache = readOnlyFor(g);
  const base = cache ? (cache.base ??= buildWorld(g, false)) : null;
  const w: LayerWorld = base ? { g, sources: base.sources, sourceIds: base.sourceIds, anySource: base.anySource, printed: base.printed, nested: new Map(), counts: new Map(), partage: base.partage, tallies: new Map(), formes: new Map() } : buildWorld(g, false);
  if (evaluating.size === 0) active = w;
  return w;
};

/** Les listes de statiques lues sont partagées (cache de `parseStatics`) : le test se fait une fois par liste. */
const layerStaticLists = new WeakMap<StaticAbility[], boolean>();
function hasLayerStatic(statics: StaticAbility[]): boolean {
  let v = layerStaticLists.get(statics);
  if (v === undefined) layerStaticLists.set(statics, (v = statics.some(isLayerStatic)));
  return v;
}

function buildWorld(g: GameState, keepResults: boolean): LayerWorld {
  const sources: CardInstance[] = [];
  for (const other of Object.values(g.cards)) {
    // Wonder : une carte du cimetière dont un statique fonctionne de là (contrôlé par son propriétaire, 109.4).
    if (other.zone === "graveyard" && rawStaticsOf(g, other).length > 0) {
      sources.push(other.controllerId === other.ownerId ? other : { ...other, controllerId: other.ownerId });
      continue;
    }
    // Un emblème (zone de commandement) dont un seigneur joue dans les couches (`rawStaticsOf`).
    if (other.zone !== "battlefield" && other.zone !== "command" || other.faceDown) continue;
    if (hasLayerStatic(rawStaticsOf(g, other)) || (other.zone === "battlefield" && seigneursDonnes(g, other).length > 0)) sources.push(other);
  }
  return { g, sources, sourceIds: new Set(sources.map((c) => c.instanceId)), anySource: sources.length > 0, printed: new Map(), nested: new Map(), counts: new Map(), partage: new Map(), tallies: new Map(), formes: new Map(), ...(keepResults ? { results: new Map() } : {}) };
}

/**
 * Exécute `fn` en calculant une seule fois les sources de couches et en gardant les résultats : tant que la partie
 * `g` ne change pas pendant `fn` (vues des joueurs, lecture seule), chaque permanent n'est évalué qu'une fois.
 */
/**
 * Exécute `fn`, qui ne modifie pas la partie `g` (un test : mot-clé, cible légale, blocage possible), en gardant les
 * caractéristiques déjà calculées. Les résultats sont ceux d'appels isolés (à la différence de `withLayerScope`, dont
 * les évaluations imbriquées partagent leurs résultats) : le comportement ne change pas, seul le temps de calcul.
 */
export function withReadOnlyLayers<T>(g: GameState, fn: () => T): T {
  if ((scope !== null && scope.g === g) || readOnlyFor(g) !== null) return fn();
  const outer = readOnly;
  readOnly = { g, results: new Map() };
  try {
    return fn();
  } finally {
    readOnly = outer;
  }
}

export function withLayerScope<T>(g: GameState, fn: () => T): T {
  if (scope && scope.g === g) return fn();
  const outer = scope;
  scope = buildWorld(g, true);
  try {
    return fn();
  } finally {
    scope = outer;
  }
}

/**
 * Un calcul qui ne dépend que de la partie `g`, mémorisé le temps d'une portée (`withLayerScope`), d'une lecture seule
 * (`withReadOnlyLayers`) ou de l'évaluation des couches en cours (la partie ne change pas pendant ce temps) ; recalculé à chaque appel ailleurs.
 */
export function memoInScope<T>(g: GameState, key: string, compute: () => T): T {
  // En lecture seule (`withReadOnlyLayers`), la partie ne change pas non plus : le calcul se garde le temps de la lecture.
  const w = scope !== null && scope.g === g ? scope : evaluating.size > 0 && active !== null && active.g === g ? active : readOnlyFor(g);
  if (!w) return compute();
  const memo = (w.memo ??= new Map());
  if (memo.has(key)) return memo.get(key) as T;
  const value = compute();
  memo.set(key, value);
  return value;
}

const printedIn = (w: LayerWorld, c: CardInstance): CardState => {
  let st = w.printed.get(c);
  if (!st) w.printed.set(c, (st = printedState(w.g, c)));
  return st;
};

/** Un équipement à reconfigurer (« Reconfigure {2} ») attaché à un permanent. */
function reconfiguredAttached(g: GameState, card: CardInstance): boolean {
  if (!card.attachedTo || card.faceDown) return false;
  const data = g.cardData[card.cardId];
  return /^Reconfigure\b/m.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
}

/** Rien ne joue dans les couches : l'état est l'état imprimé (chemin rapide). */
function layerActive(w: LayerWorld, card: CardInstance): boolean {
  if (card.animated || card.crewed || card.ptBoost || card.ptSwitches) return true;
  if (w.g.players[card.controllerId]?.ring?.bearer === card.instanceId) return true;
  if (reconfiguredAttached(w.g, card)) return true;
  if (faceOfCard(w.g, card).station) return true;
  if ((w.g.continuousEffects?.length ?? 0) > 0) return true;
  for (const [kind, n] of Object.entries(card.counters ?? {})) if (n > 0 && (/^[+-]\d+\/[+-]\d+$/.test(kind) || KEYWORD_COUNTERS.has(kind))) return true;
  return w.anySource;
}

const memeListe = (a: readonly string[], b: readonly string[]): boolean => a === b || (a.length === b.length && a.every((x) => b.includes(x)));
/** Mêmes types, nom et couleurs (ce que les couches 1 à 5 changent et que les décomptes lisent) ? */
const memeForme = (a: CardState, b: CardState): boolean => a === b || (a.name === b.name && !a.allCreatureTypes === !b.allCreatureTypes && memeListe(a.types, b.types) && memeListe(a.subtypes, b.subtypes) && memeListe(a.supertypes, b.supertypes) && memeListe(a.colors, b.colors));

/**
 * Les caractéristiques d'un permanent après toutes les couches. Hors du champ de bataille, ce sont les valeurs
 * imprimées. Fonction pure.
 */
function evaluateCard(g: GameState, card: CardInstance, printed?: CardState, upToAbilities = false): CardState {
  const inScope = scope !== null && scope.g === g;
  const cache = inScope ? null : readOnlyFor(g);
  // Pendant une évaluation, l'état imprimé se garde avec son monde (redemandé pour chaque permanent « en cours » qu'un décompte lit).
  const base = printed ?? (inScope ? printedIn(scope!, card) : evaluating.size > 0 && active !== null && active.g === g ? printedIn(active, card) : cache && evaluating.size === 0 ? printedIn((cache.base ??= buildWorld(g, false)), card) : printedState(g, card));
  if (card.zone !== "battlefield") return base;
  if (evaluating.has(card.instanceId)) return printed ? base : ((inScope ? scope : active !== null && active.g === g ? active : null)?.formes.get(card.instanceId) ?? base);
  const w = worldFor(g);
  if (!layerActive(w, card)) return base;
  // Lecture seule : le résultat d'une évaluation externe déjà faite, pour les mêmes valeurs imprimées imposées.
  const readKey = cache && evaluating.size === 0 ? `${printed ? `${printed.power},${printed.toughness}` : ""}${upToAbilities ? "|6" : ""}` : undefined;
  let readResults: Map<string, CardState> | undefined;
  if (readKey !== undefined) {
    readResults = cache!.results.get(card);
    if (!readResults) cache!.results.set(card, (readResults = new Map()));
    const hit = readResults.get(readKey);
    if (hit) return hit;
  }
  // Évaluation imbriquée avec les caractéristiques imprimées par défaut : on réutilise un résultat déjà calculé.
  const outermost = evaluating.size === 0;
  const cacheable = printed === undefined && !outermost;
  const nestedKey = upToAbilities ? `${card.instanceId}|6` : card.instanceId;
  if (cacheable) {
    // Dans une portée, le résultat complet d'une évaluation externe déjà faite vaut mieux qu'une évaluation imbriquée
    // (il contient aussi les couches 1 à 6).
    const done = w.results?.get(card);
    const hit = done?.get("") ?? (upToAbilities ? done?.get("|6") : undefined) ?? w.nested.get(nestedKey);
    if (hit) return hit;
  }
  // Dans une portée, une évaluation externe est mémorisée (clé : le permanent, la force/endurance imprimées imposées, « |6 » pour les couches 1 à 6 seules).
  const resultKey = outermost && w.results ? `${printed ? `${printed.power},${printed.toughness}` : ""}${upToAbilities ? "|6" : ""}` : undefined;
  let results: Map<string, CardState> | undefined;
  if (resultKey !== undefined) {
    results = w.results!.get(card);
    if (!results) w.results!.set(card, (results = new Map()));
    // Couches 1 à 6 demandées : un résultat complet déjà calculé sans force/endurance imposées convient (613.4).
    const hit = results.get(resultKey) ?? (resultKey === "|6" ? results.get("") : undefined);
    if (hit) return hit;
  }
  // Évaluation externe sans valeurs imposées, dans une portée ou en lecture seule : les couches 1 à 6 se gardent (`Started`).
  const startedIn: Map<CardInstance, Started> | undefined = outermost && printed === undefined ? (resultKey !== undefined ? (w.started ??= new Map()) : readKey !== undefined ? (cache!.started ??= new Map()) : undefined) : undefined;
  // Dans une portée, une évaluation externe terminée (`results`) l'emporte sur les résultats imbriqués : les décomptes gardés ne valent plus.
  if (outermost) w.tallies.clear();
  evaluating.add(card.instanceId);
  try {
    const started: Started | undefined = upToAbilities ? undefined : startedIn?.get(card);
    let result: CardState;
    if (started) {
      const { readsPT } = started;
      started.conditions.clear();
      result = finishLayers(started.progress, started.effects, { id: card.instanceId, ptOnly: () => !readsPT.value }).get(card.instanceId) ?? base;
    } else {
      const sources = w.sourceIds.has(card.instanceId) ? w.sources : [card, ...w.sources];
      const world = new Map<string, CardState>();
      for (const s of sources) world.set(s.instanceId, printedIn(w, s));
      world.set(card.instanceId, base);
      // Un filtre qui lit la force ou l'endurance (« creatures with power 4 or greater ») interdit d'écarter des effets de la couche 7.
      const readsPT = { value: false };
      const conditions: ConditionMemo = new Map();
      const effects = layerEffects(g, card, sources, w, readsPT, conditions);
      // Couches 1 à 5 finies : si l'objet n'a plus ses types imprimés, ce qui a été compté en le voyant à l'état imprimé est à refaire.
      const avantCouche6 = (monde: ReadonlyMap<string, CardState>): void => {
        const forme = monde.get(card.instanceId);
        if (!forme || w.formes.has(card.instanceId) || memeForme(forme, base)) return;
        w.formes.set(card.instanceId, forme);
        w.nested.clear();
        w.counts.clear();
        w.tallies.clear();
        conditions.clear();
      };
      if (!w.sourceIds.has(card.instanceId) && untouchedByAll(world, effects, card.instanceId)) {
        // Aucun effet ne touche ce permanent dans le monde de départ : aucun ne le touchera ensuite (voir `untouchedByAll`),
        // ses caractéristiques restent les imprimées. Évite de refaire tout le calcul des dépendances entre les effets des
        // sources pour chacun des centaines de jetons qu'un décompte parcourt (Trésors et Jodah : #670).
        result = base;
      } else if (upToAbilities) {
        const progress = evaluateLayersUpTo6(world, effects, avantCouche6);
        result = progress.world.get(card.instanceId) ?? base;
        startedIn?.set(card, { progress, effects, readsPT, conditions });
      } else result = evaluateLayers(world, effects, { id: card.instanceId, ptOnly: () => !readsPT.value }, avantCouche6).get(card.instanceId) ?? base;
    }
    if (cacheable) w.nested.set(nestedKey, result);
    if (resultKey !== undefined) results!.set(resultKey, result);
    if (readKey !== undefined) readResults!.set(readKey, result);
    return result;
  } finally {
    evaluating.delete(card.instanceId);
    if (evaluating.size === 0) active = null;
  }
}

/**
 * Aucun effet ne touche l'objet `id` dans le monde de départ ? Alors aucun ne le touchera après les autres : l'état d'un
 * objet ne change que par un effet qui le touche, et ce qu'un effet touche ne dépend, pour cet objet, que de l'état de
 * l'objet lui-même (filtres, hôte d'un équipement ou d'une Aura), de la partie (conditions, décomptes) ou de listes
 * fixes ; un effet qui cesse d'exister (source privée de ses capacités) ne revient pas. Prudent : un effet qui le touche,
 * même sans exister encore, renvoie au calcul complet.
 */
function untouchedByAll(world: ReadonlyMap<string, CardState>, effects: Eff[], id: string): boolean {
  for (const e of effects) if (e.affectsOne ? e.affectsOne(world, id) : e.affects(world).includes(id)) return false;
  return true;
}

/** Force et endurance de base (208.4, 613.4) : après les couches 7a et 7b, sans les modifications (7c) ni les échanges (7d). Primo, the Unbounded. */
/** « equal to its base power » (208.4b) ; hors du champ de bataille, la force de base imprimée. */
export function forceDeBase(g: GameState, card: CardInstance | undefined): number {
  return card ? Math.max(0, basePT(g, card).power) : 0;
}

export function basePT(g: GameState, card: CardInstance): { power: number; toughness: number } {
  const base = printedState(g, card);
  if (card.zone !== "battlefield" || evaluating.has(card.instanceId)) return { power: base.power, toughness: base.toughness };
  const w = worldFor(g);
  if (evaluating.size === 0) w.tallies.clear();
  evaluating.add(card.instanceId);
  try {
    const sources = w.sourceIds.has(card.instanceId) ? w.sources : [card, ...w.sources];
    const world = new Map<string, CardState>();
    for (const s of sources) world.set(s.instanceId, printedIn(w, s));
    world.set(card.instanceId, base);
    const st = evaluateLayers(world, layerEffects(g, card, sources, w).filter((e) => e.layer !== "7c" && e.layer !== "7d")).get(card.instanceId) ?? base;
    return { power: st.power, toughness: st.toughness };
  } finally {
    evaluating.delete(card.instanceId);
    if (evaluating.size === 0) active = null;
  }
}

/** Les types, couleurs et capacités gagnées d'un permanent (couches 1 à 6). */
export function characteristics(g: GameState, card: CardInstance): CardState {
  return evaluateCard(g, card);
}

/**
 * Les couches 1 à 6 seulement (copie, contrôle, texte, types, couleurs, capacités) : la force et l'endurance restent
 * celles imprimées. Assez pour un filtre qui ne regarde ni la force ni l'endurance (« legendary creatures you
 * control ») : la couche 7 ne change rien d'autre (613.4). Un effet qui compte des permanents (Jodah, Sisay) n'a
 * alors pas à évaluer leur couche 7, qui recompterait à son tour : c'est ce qui figeait le jeu (#411).
 */
export function characteristicsBeforePT(g: GameState, card: CardInstance): CardState {
  return evaluateCard(g, card, undefined, true);
}

/** Force et endurance : on part des valeurs imprimées, puis le moteur de couches applique les effets (7a à 7d, 613.4). */
export function computePT(g: GameState, card: CardInstance, printed: { power: number; toughness: number }): { power: number; toughness: number } {
  const own = scope && scope.g === g ? printedIn(scope, card) : printedState(g, card);
  // Les valeurs imposées sont les imprimées (le cas courant, `creatureStats`) : c'est l'évaluation sans valeurs imposées,
  // dont le résultat se partage alors avec `characteristics` dans une portée ou en lecture seule (#469). Seulement pour une
  // évaluation externe : une évaluation imbriquée lirait les résultats imbriqués gardés, qui peuvent différer (cycles).
  if (evaluating.size === 0 && own.power === printed.power && own.toughness === printed.toughness) {
    const full = evaluateCard(g, card);
    return { power: full.power, toughness: full.toughness };
  }
  const st = evaluateCard(g, card, { ...own, ...printed });
  return { power: st.power, toughness: st.toughness };
}

/** Mots-clés qui sont des capacités déclenchées (702) : donnés par un effet, ils se déclenchent comme imprimés. */
const TRIGGERED_KEYWORD_RE = /^(?:persist|undying|prowess|exalted|flanking|battle cry|melee|mentor|evolve|extort|dethrone|training|myriad|(?:annihilator|afterlife|bushido) \d+)$/;

/**
 * Les lignes qui jouent comme capacités « données » : la zone de texte changée (couche 3), les capacités gagnées (couche 6),
 * puis les mots-clés déclenchés gagnés (« gains persist »). `keywords` ne porte que les mots-clés donnés, jamais les imprimés.
 */
export function layeredAbilityLines(st: Pick<CardState, "noPrinted" | "abilities" | "textBox"> & { keywords?: string[] }): string[] {
  const keywords = (st.keywords ?? []).filter((k) => TRIGGERED_KEYWORD_RE.test(k)).map((k) => k.charAt(0).toUpperCase() + k.slice(1));
  return [...(st.textBox && !st.noPrinted ? st.textBox : []), ...st.abilities, ...keywords];
}

/** Les capacités « données » (texte) : « When this creature dies, … », et la zone de texte changée. */
export function grantedAbilityTexts(g: GameState, card: CardInstance): string[] {
  return card.zone === "battlefield" ? layeredAbilityLines(evaluateCard(g, card)) : [];
}


// ---------------------------------------------------------------------------------------------------------------
// Effets continus stockés et couche 2 : changement de contrôle (613.1b)
// ---------------------------------------------------------------------------------------------------------------

/** Nom de la source dont les effets se résolvent en ce moment (affichage : « Gagne vol, d'après Craterhoof Behemoth »). */
let effectSourceName: string | undefined;

/** Exécute `fn` en notant `name` comme source des effets continus et des bonus créés pendant ce temps. */
export function withEffectSource<T>(name: string | undefined, fn: () => T): T {
  const previous = effectSourceName;
  effectSourceName = name;
  try {
    return fn();
  } finally {
    effectSourceName = previous;
  }
}

/** Durée « for as long as … » (`Effect.tantQue`) ou « until your next … » (`Effect.duration`) imposée à tout ce que crée l'effet en cours. */
let dureeImposee: { duration: EffectDuration; sourceId?: CardInstanceId } | undefined;

/** Applique `fn` : ses effets continus « jusqu'à la fin du tour » ou sans fin ont cette durée ; rien si une condition « for as long as … » est déjà fausse (611.2b). */
export function withDuree(g: GameState, duration: EffectDuration, sourceId: CardInstanceId, fn: () => void): void {
  if (duration.type === "tantQue" && !sourceTient(g, duration, sourceId)) return;
  const previous = dureeImposee;
  dureeImposee = duration.type === "tantQue" ? { duration, sourceId } : { duration };
  try {
    fn();
  } finally {
    dureeImposee = previous;
  }
}

/** Les conditions d'une durée « for as long as … » qui portent sur la source ou sur un joueur. */
function sourceTient(g: GameState, d: Extract<EffectDuration, { type: "tantQue" }>, sourceId: CardInstanceId | undefined): boolean {
  const src = sourceId ? g.cards[sourceId] : undefined;
  return d.conditions.every((c) => {
    if (c === "monarque") return !!d.monarque && g.monarch === d.monarque;
    if (c === "pasLancee") return !!src && src.zone !== "stack";
    if (c !== "control" && c !== "battlefield" && c !== "tapped" && c !== "forceMax") return true;
    return src?.zone === "battlefield" && (c !== "control" || src.controllerId === d.joueur) && (c !== "tapped" || src.tapped);
  });
}

/** Les conditions d'une durée « for as long as … » qui portent sur l'objet touché. */
function objetTient(g: GameState, d: Extract<EffectDuration, { type: "tantQue" }>, sourceId: CardInstanceId | undefined, id: CardInstanceId): boolean {
  const objet = g.cards[id]!;
  return d.conditions.every((c) => {
    if (typeof c === "object") return (objet.counters[c.marqueur] ?? 0) > 0;
    if (c === "engagee") return objet.tapped;
    if (c === "enchantee") return Object.values(g.cards).some((a) => a.zone === "battlefield" && a.attachedTo === id && characteristics(g, a).subtypes.includes("Aura"));
    if (c === "forceMax") {
      const src = sourceId ? g.cards[sourceId] : undefined;
      return !!src && (characteristics(g, objet).power ?? 0) <= (characteristics(g, src).power ?? 0);
    }
    return true;
  });
}

/** Un permanent vient de se dégager : les effets « for as long as it remains tapped » prennent fin, même s'il est réengagé aussitôt (611.2b). */
export function finirDureesDegagee(g: GameState, id: CardInstanceId): void {
  const touche = (e: ContinuousEffect) => e.duration.type === "tantQue" && ((e.sourceId === id && e.duration.conditions.includes("tapped")) || (e.affected.includes(id) && e.duration.conditions.includes("engagee")));
  if (!g.continuousEffects?.some(touche)) return;
  g.continuousEffects = g.continuousEffects
    .map((e) => (!touche(e) ? e : { ...e, affected: e.duration.type === "tantQue" && e.sourceId === id && e.duration.conditions.includes("tapped") ? [] : e.affected.filter((x) => x !== id) }))
    .filter((e) => e.affected.length > 0);
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Ajoute un bonus de force et d'endurance jusqu'à la fin du tour (+3/+3 d'une Croissance gigantesque…), en retenant sa source. */
export function addPtBoost(g: GameState, card: CardInstance, power: number, toughness: number): void {
  card = liveCard(g, card);
  if (dureeImposee) {
    addContinuousEffect(g, { layer: "7c", duration: { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "bonus", power, toughness } });
    return;
  }
  const boost = card.ptBoost ?? { power: 0, toughness: 0 };
  card = editCardOf(g, card);
  card.ptBoost = { power: boost.power + power, toughness: boost.toughness + toughness };
  if (effectSourceName) card.ptBoostFrom = [...(card.ptBoostFrom ?? []), effectSourceName];
}

/** Ajoute un effet continu stocké (611.2) ; renvoie l'effet. */
export function addContinuousEffect(g: GameState, effect: Omit<ContinuousEffect, "id" | "timestamp"> & { timestamp?: number }): ContinuousEffect {
  const timestamp = effect.timestamp ?? nextTimestamp(g);
  if (dureeImposee && (effect.duration.type === "endOfTurn" || effect.duration.type === "forever")) effect = { ...effect, ...dureeImposee };
  const stored: ContinuousEffect = { ...(effectSourceName && !effect.sourceName ? { sourceName: effectSourceName } : {}), ...effect, id: `effet:${timestamp}:${(g.continuousEffects ?? []).length}`, timestamp };
  (g.continuousEffects ??= []).push(stored);
  return stored;
}

/** Retire les effets continus devenus sans objet : durée « source » dont la source est partie ou détachée, objets partis. */
export function pruneContinuousEffects(g: GameState): void {
  if (!g.continuousEffects) return;
  g.continuousEffects = g.continuousEffects
    .map((e) => {
      const marqueur = e.duration.type === "marqueur" ? e.duration.counter : undefined;
      const tantQue = e.duration.type === "tantQue" ? e.duration : undefined;
      const affected = e.affected.filter((id) => /^(?:battlefield|stack)$/.test(g.cards[id]?.zone ?? "") && (!marqueur || (g.cards[id]!.counters[marqueur] ?? 0) > 0) && (!tantQue || objetTient(g, tantQue, e.sourceId, id)));
      // « until this card is cast from exile » : partie autrement (ou devenue un autre objet), elle ne sera jamais lancée : l'effet n'a plus de fin.
      const src = tantQue?.conditions.includes("pasLancee") && e.sourceId ? g.cards[e.sourceId] : undefined;
      return { ...e, affected, ...(src && src.zone !== "exile" && src.zone !== "stack" ? { duration: { type: "forever" as const } } : {}) };
    })
    .filter((e) => {
      if (e.affected.length === 0) return false;
      // Un échange de zones de texte n'a plus lieu si l'un des deux objets est parti.
      // (612.5 : avec les textes gardés, celui qui reste garde le texte reçu tant que l'effet dure.)
      if (e.mod.kind === "exchangeText" && !e.mod.texts && e.affected.length < 2) return false;
      if (e.duration.type === "tantQue") return sourceTient(g, e.duration, e.sourceId);
      if (e.duration.type === "sourceOnBattlefield") return !!e.sourceId && g.cards[e.sourceId]?.zone === "battlefield";
      if (e.duration.type === "sourceControlled") {
        const src = e.sourceId ? g.cards[e.sourceId] : undefined;
        return !!src && src.zone === "battlefield" && src.controllerId === e.duration.playerId;
      }
      if (e.duration.type === "source") {
        const src = e.sourceId ? g.cards[e.sourceId] : undefined;
        return !!src && src.zone === "battlefield" && !!src.attachedTo && e.affected.includes(src.attachedTo);
      }
      return true;
    });
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Fin des effets « jusqu'à la fin du tour » (514.2). */
export function endTurnEffects(g: GameState): void {
  if (!g.continuousEffects) return;
  g.continuousEffects = g.continuousEffects.filter((e) => e.duration.type !== "endOfTurn" && e.duration.type !== "endOfCombat" && !(e.duration.type === "finDuTourDe" && e.duration.playerId === g.turn.activePlayerId && g.turn.number > e.duration.apres));
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Fin des effets « this combat » avec la phase de combat (511.3). */
export function endCombatEffects(g: GameState): void {
  if (!g.continuousEffects?.some((e) => e.duration.type === "endOfCombat")) return;
  g.continuousEffects = g.continuousEffects.filter((e) => e.duration.type !== "endOfCombat");
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Fin des effets « jusqu'à votre prochain tour » quand ce tour commence. */
export function endEffectsUntilTurnOf(g: GameState, playerId: string): void {
  // Wrenn and Realmbreaker : les animations « until your next turn » (champ `animated`) prennent fin aussi.
  for (const card of Object.values(g.cards)) if (card.animated?.untilTurnOf === playerId && !card.animated.forever) delete editCardOf(g, card).animated;
  // Volrath, the Shapestealer : les copies « until your next turn » de ce joueur ; celle posée par-dessus jusqu'à la fin du tour continue.
  for (const c of Object.values(g.cards)) {
    if (c.copyUntilTurnOf?.playerId !== playerId) continue;
    const card = editCardOf(g, c);
    const { revert } = card.copyUntilTurnOf!;
    delete card.copyUntilTurnOf;
    if (card.tempCopyRevert) card.tempCopyRevert = revert;
    else {
      card.cardId = revert;
      if (card.copyBaseId === card.cardId) delete card.copyBaseId;
    }
  }
  // Dovin, Hand of Control : les préventions « until your next turn » de ce joueur.
  if (g.damageModifiers?.some((d) => d.untilTurnOf === playerId)) {
    g.damageModifiers = g.damageModifiers.filter((d) => d.untilTurnOf !== playerId);
    if (g.damageModifiers.length === 0) delete g.damageModifiers;
  }
  if (g.damagePreventions?.some((p) => p.untilTurnOf === playerId)) {
    g.damagePreventions = g.damagePreventions.filter((p) => p.untilTurnOf !== playerId);
    if (g.damagePreventions.length === 0) delete g.damagePreventions;
  }
  if (!g.continuousEffects) return;
  g.continuousEffects = g.continuousEffects.filter((e) => !(e.duration.type === "untilTurnOf" && e.duration.playerId === playerId));
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Fin des effets « until your next upkeep » quand cet entretien commence. */
export function endEffectsUntilUpkeepOf(g: GameState, playerId: string): void {
  if (!g.continuousEffects?.some((e) => e.duration.type === "entretienDe" && e.duration.playerId === playerId)) return;
  g.continuousEffects = g.continuousEffects.filter((e) => !(e.duration.type === "entretienDe" && e.duration.playerId === playerId));
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Plus aucun effet ne touche ce permanent (il quitte le champ de bataille : c'est un nouvel objet, 400.7). */
export function forgetEffectsOn(g: GameState, cardId: string): void {
  // « Only the chosen creatures can attack » : revenue sur le champ de bataille, la carte n'est plus la créature choisie.
  for (const seules of [g.turn.attackOnly, ...Object.values(g.turn.extraCombatOnly ?? {})]) {
    if (seules && !Array.isArray(seules) && seules.ids.includes(cardId)) seules.ids = seules.ids.filter((id) => id !== cardId);
  }
  // « Each of those creatures attacks that combat if able » : même chose, et elle peut de nouveau attaquer n'importe qui.
  for (const o of [g.turn.attaqueObligee, ...Object.values(g.turn.extraCombatObligees ?? {})]) if (o?.ids.includes(cardId)) o.ids = o.ids.filter((id) => id !== cardId);
  if (!g.continuousEffects) return;
  g.continuousEffects = g.continuousEffects
    .filter((e) => e.sourceId !== cardId || (e.duration.type !== "source" && e.duration.type !== "sourceOnBattlefield" && e.duration.type !== "sourceControlled" && !(e.duration.type === "tantQue" && e.duration.conditions.some((c) => c === "control" || c === "battlefield" || c === "tapped" || c === "forceMax"))))
    .map((e) => (e.affected.includes(cardId) ? { ...e, affected: e.affected.filter((id) => id !== cardId) } : e))
    .filter((e) => e.affected.length > 0);
  if (g.continuousEffects.length === 0) delete g.continuousEffects;
}

/** Les effets de couche 2 : stockés (sorts et capacités résolus) et statiques (« You control enchanted creature »). */
function controlLayerEffects(g: GameState): LayerEffect<string>[] {
  const out: LayerEffect<string>[] = [];
  for (const e of g.continuousEffects ?? []) {
    if (e.mod.kind !== "control") continue;
    const playerId = e.mod.playerId;
    // 800.4b : un objet ne passe pas sous le contrôle d'un joueur qui a quitté la partie.
    if (g.players[playerId]?.hasConceded) continue;
    out.push({ id: e.id, layer: 2, timestamp: e.timestamp, affects: () => e.affected, apply: () => playerId });
  }
  for (const aura of Object.values(g.cards)) {
    if (aura.zone !== "battlefield" || !aura.attachedTo || aura.faceDown) continue;
    const st = rawStaticsOf(g, aura).find((s) => s.kind === "controlAttached");
    if (!st || st.kind !== "controlAttached") continue;
    const host = aura.attachedTo;
    // Fealty to the Realm : sans monarque, l'effet ne fait rien.
    const who = st.monarch ? g.monarch : aura.controllerId;
    if (!who || g.players[who]?.hasConceded) continue;
    out.push({ id: `statique:${aura.instanceId}`, layer: 2, timestamp: aura.timestamp ?? 0, affects: () => [host], apply: () => who });
  }
  return out;
}

/** Le contrôleur de chaque permanent : celui de son arrivée (110.2), puis les effets de la couche 2 dans l'ordre du moteur. */
export function effectiveControllers(g: GameState): Map<string, string> {
  const world = new Map<string, string>();
  for (const card of Object.values(g.cards)) if (card.zone === "battlefield") world.set(card.instanceId, card.baseControllerId ?? card.controllerId);
  const effects = controlLayerEffects(g);
  return effects.length === 0 ? world : evaluateLayers(world, effects);
}
