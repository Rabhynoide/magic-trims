/**
 * Types de créature et de terrain
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste avant les cibles en nombre) : le type choisi à la
 * résolution (« creatures of the creature type of your choice get … », « choose a creature type other than Wall »), les changements de types
 * (« becomes the creature type of your choice », « gains all creature types », « becomes the basic land type of your choice ») et les groupes
 * qui partagent un type (« enchanted creature and other creatures that share a creature type with it … »).
 * Les autres lecteurs lisent le reste de la phrase, réécrite (`autres`).
 * Effets produits : `choixType`, `changerTypes`, `changerTerrain`, plus ceux de la phrase réécrite.
 */
import { parsePermanentFilter } from "../effects-filters.js";
import type { Effect, PermanentFilter } from "../effects-types.js";
import type { Lecteur, Lecture } from "./contexte.js";

type ChangerTypes = Extract<Effect, { type: "changerTypes" }>;
export type Objet = Pick<ChangerTypes, "target" | "each" | "sur" | "filter" | "player">;

const RE_SOURCE = /^(?:~|this (?:creature|permanent|land|vehicle|artifact|enchantment)|it)$/i;

/** Relit la phrase en cours réécrite par tous les autres lecteurs, dans le même contexte ; rétablit la phrase si aucun ne la lit. */
function relire(c: Lecture, phrase: string, autres: () => readonly Lecteur[]): boolean {
  const { s } = c;
  const inconnus = c.result.unknown.length;
  c.s = phrase;
  if (autres().some((lire) => lire(c)) && c.result.unknown.length === inconnus) return true;
  c.s = s;
  c.result.unknown.length = inconnus;
  return false;
}

/** L'objet dont les types changent : la source, le permanent enchanté, une cible (ajoutée aux cibles) ou un groupe. */
export function objetDe(c: Lecture, texte: string, autres: () => readonly Lecteur[]): Objet | null {
  if (RE_SOURCE.test(texte)) return /^it$/i.test(texte) && (c.result.targets.length > 0 || c.index > 0) ? null : { sur: "source" };
  if (/^(?:enchanted|equipped) creature$/i.test(texte)) return { sur: "hote" };
  if (/\btarget\b/i.test(texte)) {
    const avant = c.result.effects.length;
    const cibles = c.result.targets.length;
    if (/\btarget player\b/i.test(texte) || !relire(c, `untap ${texte}`, autres)) return null;
    const [lu, ...reste] = c.result.effects.splice(avant);
    if (lu?.type !== "untapTarget" || reste.length > 0 || c.result.targets.length !== cibles + 1) return null;
    return { target: lu.target, ...(lu.each ? { each: true } : {}) };
  }
  const filter = parsePermanentFilter(texte.replace(/^(?:each|all) /i, ""));
  return filter ? { filter } : null;
}

/** L'objet touché par l'effet déjà lu (« gets +2/+0 and gains all creature types »). */
function objetDeLEffet(e: Effect): Objet | null {
  switch (e.type) {
    case "pumpTarget":
      return { target: e.target, ...(e.each ? { each: true } : {}) };
    case "pumpSelf":
      return { sur: "source" };
    case "grantAll":
      return e.others || e.powerEquals !== undefined || e.sameDefender ? null : { filter: e.filter, ...(e.ofTarget !== undefined ? { player: e.ofTarget } : {}) };
    case "setBasePT":
      return e.target !== undefined ? { target: e.target } : e.filter && !e.exceptSelf ? { filter: e.filter, ...(e.ofTarget !== undefined ? { player: e.ofTarget } : {}) } : null;
    case "animate":
      return e.self ? { sur: "source" } : e.target !== undefined ? { target: e.target, ...(e.each ? { each: true } : {}) } : e.filter ? { filter: e.filter } : null;
    default:
      return null;
  }
}

/** L'effet nuit-il aux créatures du type choisi (conseil par défaut du choix) ? */
const nuit = (s: string) => /\b(?:destroy|exile|gets? -|attack this turn|to (?:its|their) owners?'s? hands?|lose)\b/i.test(s) && !/\baren't of\b/i.test(s);

function lireToutesLesSortes(c: Lecture, autres: () => readonly Lecteur[]): boolean {
  const { result } = c;
  const m = /,?(?: and)? (?:and )?(gain|lose)s? all creature types\b/i.exec(c.s);
  const avec = m ? null : /\bwith (?:(.+?) and )?all creature types\b/i.exec(c.s);
  if (!m && !avec) return false;
  const mode = m && /lose/i.test(m[1]!) ? ("aucun" as const) : ("tous" as const);
  const duration = /\buntil end of turn\b/i.test(c.s) ? {} : { duration: /\buntil your next turn\b/i.test(c.s) ? ("untilYourNextTurn" as const) : ("forever" as const) };
  // Une phrase dont c'est tout l'effet : « Target creature gains all creature types until end of turn ».
  const seul = /^(?:until end of turn, )?(.+?) (?:gain|lose)s? all creature types(?: until (?:end of turn|your next turn))?$/i.exec(c.s);
  if (seul && !/\b(?:gets?|has|have|gains?|loses?)\b/i.test(seul[1]!)) {
    const objet = objetDe(c, seul[1]!, autres);
    if (!objet) return false;
    result.effects.push({ type: "changerTypes", mode, ...objet, ...duration });
    return true;
  }
  const phrase = m
    ? `${c.s.slice(0, m.index)}${c.s.slice(m.index + m[0].length).replace(/^,? and (gains?|loses?)\b/i, " and $1")}`
    : c.s.replace(avec![0], avec![1] ? `with ${avec![1]}` : "").replace(/ {2,}/g, " ");
  const avant = result.effects.length;
  // Soulstone Sanctuary : « becomes a 3/3 creature with vigilance and all creature types » sans durée (611.2a : pour toujours).
  const sansFin = !!avec && duration.duration === "forever";
  if (!relire(c, sansFin ? `${phrase} until end of turn` : phrase, autres)) return false;
  if (sansFin) {
    const anime = result.effects.slice(avant);
    if (anime.length !== 1 || anime[0]!.type !== "animate" || anime[0]!.duration) {
      result.unknown.push(c.sentence);
      return true;
    }
    anime[0]!.duration = "forever";
  }
  const objets = result.effects.slice(avant).map(objetDeLEffet).filter((o): o is Objet => !!o);
  if (objets.length === 0) {
    result.unknown.push(c.sentence);
    return true;
  }
  // Blades of Velis Vel : une fois pour chaque cible ; « animate » puis « pumpTarget » du même objet : une seule fois.
  const vus = new Set<string>();
  for (const objet of objets) {
    const cle = JSON.stringify(objet);
    if (!vus.has(cle)) result.effects.push({ type: "changerTypes", mode, ...objet, ...duration });
    vus.add(cle);
  }
  return true;
}

/** « choose a creature type other than Wall », « choose a basic land type » : le choix, puis « … becomes that type » ou « … of that type ». */
function lireChoix(c: Lecture): boolean {
  // Grave Sifter : chaque joueur reprend les cartes d'un type de créature qu'il choisit.
  if (/^each player chooses a creature type and returns any number of cards of that type from their graveyard to their hand$/i.test(c.s)) {
    c.result.effects.push({ type: "eachChooseTypeReturn" });
    return true;
  }
  // Patriarch's Bidding, Harsh Mercy : « each player chooses a creature type », puis « … of a type chosen this way ».
  if (/^each player chooses a creature type$/i.test(c.s) && / of a type chosen this way\b/i.test(c.sentences[c.index + 1] ?? "")) {
    c.result.effects.push({ type: "choixType", chacun: true });
    return true;
  }
  const type = /^choose a (creature|basic land) type(?: other than ([A-Z][a-z]+))?$/i.exec(c.s);
  if (!type) return false;
  c.result.effects.push({ type: "choixType", ...(/land/i.test(type[1]!) ? { terrain: true } : {}), ...(type[2] ? { sauf: type[2] } : {}), ...(c.sentences.slice(c.index + 1).some(nuit) ? { contre: true } : {}) });
  return true;
}

function lireDevient(c: Lecture, autres: () => readonly Lecteur[]): boolean {
  const { result } = c;
  const debut = /^until end of turn, (.+)$/i.exec(c.s);
  const s = debut ? `${debut[1]!} until end of turn` : c.s;
  const m = /^(.+?) becomes? (?:the (creature|basic land) type of your choice|(that type))( in addition to (?:its|their) other (?:creature |land )?types)?( until end of turn)?$/i.exec(s);
  if (!m) return false;
  const choisi = m[3] ? [...result.effects].reverse().find((e) => e.type === "choixType") : undefined;
  if (m[3] && !choisi) return false;
  const terrain = choisi?.type === "choixType" ? !!choisi.terrain : /land/i.test(m[2]!);
  const objet = objetDe(c, m[1]!, autres);
  if (!objet || (terrain && objet.sur)) return false;
  if (!choisi) result.effects.push({ type: "choixType", ...(terrain ? { terrain: true } : {}) });
  const commun = { ...(m[4] ? { enPlus: true as const } : {}), ...(m[5] ? {} : { duration: "forever" as const }) };
  if (terrain) {
    const { target, each, filter } = objet;
    result.effects.push({ type: "changerTerrain", ...(target !== undefined ? { target } : {}), ...(each ? { each } : {}), ...(filter ? { filter } : {}), ...commun });
  } else result.effects.push({ type: "changerTypes", mode: "choisi", ...objet, ...commun });
  return true;
}

/** Les groupes « of the creature type of your choice », « of that type », « that share a creature type ». */
function lireGroupe(c: Lecture, autres: () => readonly Lecteur[]): boolean {
  const { result } = c;
  // Belbe's Portal : « put a creature card of the chosen type from your hand onto the battlefield » (607.2d : le type choisi par la source).
  if (/\bput a creature card of the chosen type from your hand onto the battlefield$/i.test(c.s)) {
    if (!relire(c, c.s.replace(/ of the chosen type\b/i, ""), autres)) return false;
    const pose = result.effects.at(-1);
    if (pose?.type === "putFromHand" && !pose.filter) pose.filter = { types: ["creature"], notTypes: [], chosenType: "is" };
    else result.unknown.push(c.sentence);
    return true;
  }
  if (/ of a type chosen this way\b/i.test(c.s) && result.effects.some((e) => e.type === "choixType" && e.chacun)) {
    const avant = result.effects.length;
    // Les cartes d'un cimetière : la phrase sans le type, filtrée par les types choisis ; les permanents : « of the chosen type ».
    const cimetiere = /\bcards\b.*\bgraveyards?\b/i.test(c.s);
    if (!relire(c, c.s.replace(/ of a type chosen this way\b/i, cimetiere ? "" : " of the chosen type"), autres)) return false;
    const lus = result.effects.slice(avant);
    if (cimetiere) {
      if (lus.length === 1 && lus[0]!.type === "graveyardAll") lus[0]!.typesChoisis = true;
      else result.unknown.push(c.sentence);
    }
    return true;
  }
  const auChoix = / of the creature type of your choice\b/i.test(c.s);
  const communs = / that share a creature type(?! with)\b/i.test(c.s);
  // 601.2c : des cibles « of the creature type of your choice » ont toutes un même type.
  if ((auChoix || communs) && /\btargets?\b/i.test(c.s)) {
    const cibles = result.targets.length;
    if (!relire(c, c.s.replace(/ (?:of the creature type of your choice|that share a creature type)\b/i, ""), autres)) return false;
    for (const t of result.targets.slice(cibles)) t.shareCreatureType = true;
    return true;
  }
  if (auChoix) {
    const avant = result.effects.length;
    result.effects.push({ type: "choixType", ...(nuit(c.s) ? { contre: true } : {}) });
    if (relire(c, c.s.replace(/ of the creature type of your choice\b/i, " of the chosen type"), autres)) return true;
    result.effects.splice(avant);
    return false;
  }
  if (/ of that type\b/i.test(c.s) && c.sentences.slice(0, c.index).some((t) => /^choose a creature type\b/i.test(t.trim()))) {
    return relire(c, c.s.replace(/ of that type\b/gi, " of the chosen type").replace(/^all (creatures of the chosen type) (get|gain|have|attack)\b/i, "$1 $2"), autres);
  }
  // Crown of Fury : « enchanted creature and other creatures that share a creature type with it get … » ; Holy Frazzle-Cannon : « on that creature and each other creature you control that … ».
  const lui = /\b(enchanted creature|that creature|it) and (each )?other (creatures?(?: you control)?) that shares? a creature type with it\b/i.exec(c.s);
  if (lui) {
    const avant = result.effects.length;
    const autre = /^it$/i.test(lui[1]!) ? "~" : lui[1]!.toLowerCase();
    const phrase = `${c.s.slice(0, lui.index)}${lui[2] ?? ""}${lui[3]!} that ${lui[2] ? "shares" : "share"} a creature type with ${autre}${c.s.slice(lui.index + lui[0].length).replace(/^ each /i, " ")}`;
    if (!relire(c, phrase, autres)) return false;
    for (const e of result.effects.slice(avant)) {
      const filter = (e as { filter?: PermanentFilter }).filter;
      if (filter?.partage) filter.partage = { ...filter.partage, compris: true };
    }
    return true;
  }
  return false;
}

/** « of the creature type of your choice », « of a type chosen this way » : aucun autre lecteur ne connaît ces mots, mais certains retiennent la phrase sans la lire (« Destroy all … »). */
export function lireTypeAuChoix(autres: () => readonly Lecteur[]): Lecteur {
  return (c) => / of (?:the creature type of your choice|a type chosen this way)\b/i.test(c.s) && !/["•]/.test(c.s) && lireGroupe(c, autres);
}

export function lireTypesCreature(autres: () => readonly Lecteur[]): Lecteur {
  return (c) => {
    if (!/\btypes?\b/i.test(c.s) || /["•]/.test(c.s)) return false;
    return lireChoix(c) || lireDevient(c, autres) || lireToutesLesSortes(c, autres) || lireGroupe(c, autres);
  };
}
