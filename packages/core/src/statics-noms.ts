/**
 * Noms de cartes dans les effets permanents (201.2) : nom choisi en arrivant (« As ~ enters, choose a card name », gardé dans `chosenType`), permanents « with the same
 * name as … », permanents nommés. Dernier recours de `parseStaticLine` ; les phrases « with the chosen name » sont relues sans ces mots, puis reçoivent `nomChoisi`.
 */
import type { PermFilter, StaticAbility, StaticCondition } from "./statics-types.js";
import { NUMBER_WORDS } from "./text.js";
import type { CardInstance, GameState } from "./types.js";

/** Les noms permis par « choose a … card name ». `mains` : Alhammarret, le nom d'une carte non-terrain révélée d'une main adverse. */
export type GenreDeNom = "tous" | "nonland" | "creature" | "land" | "nonbasicLand" | "artifact" | "noncreatureNonland" | "notBasicLand" | "mains";

/** Le nom à venir, dans une phrase relue (« cards named Nomchoisi ») : remplacé dans les effets quand il est choisi (`substituerNom`). */
export const NOM_A_VENIR = "Nomchoisi";

const GENRES: Record<string, GenreDeNom> = { "": "tous", nonland: "nonland", creature: "creature", land: "land", "nonbasic land": "nonbasicLand", artifact: "artifact", "noncreature, nonland": "noncreatureNonland" };

/** « choose a nonland card name » : le genre de nom, ou `null`. */
export function genreDeNom(texte: string): GenreDeNom | null {
  const m = /^chooses? (?:an?|any) ((?:nonbasic |noncreature, )?(?:nonland|creature|land|artifact))? ?card name( other than a basic land card name)?$/i.exec(texte.trim());
  if (!m) return null;
  return m[2] ? (m[1] ? null : "notBasicLand") : (GENRES[(m[1] ?? "").toLowerCase()] ?? null);
}

const ligneDe = (d: { typeLine: string }): string => d.typeLine;
const NOM_CONVIENT: Record<Exclude<GenreDeNom, "mains">, (ligne: string) => boolean> = {
  tous: () => true,
  nonland: (l) => !/\bLand\b/.test(l),
  creature: (l) => /\bCreature\b/.test(l),
  land: (l) => /\bLand\b/.test(l),
  nonbasicLand: (l) => /\bLand\b/.test(l) && !/\bBasic\b/.test(l),
  artifact: (l) => /\bArtifact\b/.test(l),
  noncreatureNonland: (l) => !/\bLand\b|\bCreature\b/.test(l),
  notBasicLand: (l) => !(/\bBasic\b/.test(l) && /\bLand\b/.test(l)),
};

/** Les noms proposés : ceux des cartes de la partie (nommer une autre carte ne changerait rien), chaque face ayant le sien (201.4). */
export function nomsProposes(g: GameState, genre: GenreDeNom, controllerId?: string): string[] {
  const datas = genre === "mains" ? g.turnOrder.filter((p) => p !== controllerId).flatMap((p) => g.players[p]!.zones.hand.map((id) => g.cardData[g.cards[id]!.cardId]).filter((d) => !!d)) : Object.values(g.cardData).filter((d) => !d.id.startsWith("token:"));
  const ok = NOM_CONVIENT[genre === "mains" ? "nonland" : genre];
  const noms = datas.flatMap((d) => (d.faces?.length ? d.faces.map((f) => ({ name: f.name, typeLine: f.typeLine })) : [{ name: d.name, typeLine: d.typeLine }]));
  return [...new Set(noms.filter((f) => ok(ligneDe(f))).map((f) => f.name))].sort((a, b) => a.localeCompare(b));
}

/** Tous les noms d'une carte ailleurs que sur le champ de bataille et la pile (709.4 : les deux moitiés). */
export function nomsDeCarte(g: GameState, card: CardInstance | undefined): string[] {
  const d = card && !card.faceDown ? g.cardData[card.cardId] : undefined;
  if (!d) return [];
  const faces = d.faces ?? [];
  // 712.8a, 715.4 : une carte à double face ou d'aventure n'a que le nom de sa face principale ; une carte double a les deux.
  return faces.length > 1 && faces.every((f) => /\b(?:Instant|Sorcery)\b/.test(f.typeLine)) ? faces.map((f) => f.name) : [faces[0]?.name ?? d.name];
}

/** Le nom de la face lancée, reconnue à sa ligne de type. */
export function nomDuSort(g: GameState, spell: { id?: string; typeLine: string }): string | undefined {
  const d = spell.id ? g.cardData[g.cards[spell.id]?.cardId ?? ""] : undefined;
  return d && (d.faces?.find((f) => f.typeLine === spell.typeLine)?.name ?? d.faces?.[0]?.name ?? d.name);
}

/** « Everquill » comme « everquill » : un nom tapé à la main ne tient pas compte de la casse. */
export const memeNomQue = (a: string | undefined, b: string | undefined): boolean => !!a && !!b && a.toLowerCase() === b.toLowerCase();

const numeroDe = (mot: string): number | undefined => (/^\d+$/.test(mot) ? parseInt(mot, 10) : /^another$/i.test(mot) ? 1 : NUMBER_WORDS[mot.toLowerCase()]);
/** « Mine Worker and Tower Worker », « A, B, and C » : les noms d'une liste. */
const listeDeNoms = (texte: string): string[] => texte.split(/, and |, (?!the )| and (?!the )/).map((n) => n.trim());

/** Dernier recours de `parseStaticCondition` : « you control creatures named A and B », « a creature named X is on the battlefield », « you've cast a spell named X this turn ». */
export function lireConditionNom(t: string, lire: (t: string) => StaticCondition | null): StaticCondition | null {
  if (!/\bnamed\b/i.test(t)) return null;
  let m: RegExpExecArray | null;
  if ((m = /^you control (creature|artifact|land|enchantment|equipment)s? named ([A-Z][^"]*(?: and |, )[^"]*)$/i.exec(t))) {
    const conds = listeDeNoms(m[2]!).map((n) => lire(`you control an ${m![1]!} named ${n}`));
    return conds.length > 1 && conds.every((c) => !!c) ? { kind: "all", conds: conds as StaticCondition[] } : null;
  }
  if ((m = /^(an?|no|\w+ or more) (creature|artifact|land|enchantment|permanent)s? named (~|[A-Z].*?) (?:is|are) on the battlefield$/i.exec(t))) {
    const filter: PermFilter = { types: /^permanent$/i.test(m[2]!) ? [] : [m[2]!.toLowerCase()], named: m[3]!, whose: "all" };
    const count = { kind: "permanents" as const, filter };
    if (/^no$/i.test(m[1]!)) return { kind: "count", count, max: 0 };
    const min = /^an?$/i.test(m[1]!) ? 1 : numeroDe(m[1]!.split(" ")[0]!);
    return min === undefined ? null : { kind: "count", count, min };
  }
  // Sift Through Sands.
  if ((m = /^you(?:'ve| have) cast a spell named (.+?)(?: and a spell named (.+?))? this turn$/i.exec(t))) return { kind: "lanceNomme", noms: [m[1]!, ...(m[2] ? [m[2]] : [])] };
  return null;
}

type Lire = (ligne: string) => StaticAbility | null;

/** Dernier recours de `parseStaticLine`. */
export function lireStatiqueNom(ligne: string, lire: Lire): StaticAbility | null {
  const l = ligne.trim().replace(/\.$/, "");
  if (!/\bname[ds]?\b/i.test(l)) return null;
  let m: RegExpExecArray | null;
  if ((m = /^as ~ enters, (?:(look at an opponent's hand), then )?(choose .+)$/i.exec(l))) {
    const genre = genreDeNom(m[2]!);
    return genre ? { kind: "chooseType", what: "name", genre, ...(m[1] ? { regarde: true as const } : {}) } : null;
  }
  if (/^as ~ enters, each opponent reveals their hand\. you choose the name of a nonland card revealed this way$/i.test(l)) return { kind: "chooseType", what: "name", genre: "mains" };
  if (/^activated abilities of sources with the chosen name can't be activated unless they're mana abilities$/i.test(l)) return { kind: "cantActivateChosenName", saufMana: true };
  if (/^you have protection from the chosen card name$/i.test(l)) return { kind: "protectionDuNom" };
  if (/^prevent all damage that would be dealt to you and permanents you control by sources with the chosen name$/i.test(l)) {
    return { kind: "damagePrevent", spec: { who: { source: { nomChoisi: true }, to: { player: "you", card: { controller: "you" } } } } };
  }
  // Curse of Silence.
  if ((m = /^spells with the chosen name enchanted player casts cost (\{\d+\}) more to cast$/i.exec(l))) {
    const sans = lire(`Spells cost ${m[1]!} more to cast.`);
    return sans?.kind === "costReduction" ? { ...sans, nomChoisi: true, enchante: true } : null;
  }
  // Shield of Kaldra, Ivory Guardians : « Equipment named A, B, and C have indestructible », « Creatures named ~ get +1/+1 as long as … ».
  if ((m = /^(creatures|artifacts|equipment|lands|permanents)( you control)? named ((?:~|[A-Z]).*?) ((?:gets?|haves?|has) .+)$/i.exec(l))) {
    const sans = lire(`${m[2] ? "" : "All "}${m[1]!}${m[2] ?? ""} ${m[4]!}.`) ?? (m[2] ? null : lire(`${m[1]!} ${m[4]!}.`));
    const noms = listeDeNoms(m[3]!);
    return sans?.kind === "anthem" ? { ...sans, filters: sans.filters.flatMap((f) => noms.map((named) => ({ ...f, named }))) } : null;
  }
  // Locket of Yesterdays.
  if ((m = /^spells you cast cost (\{\d+\}) less to cast for each card with the same name as that spell in your graveyard$/i.exec(l))) {
    const sans = lire(`Spells you cast cost ${m[1]!} less to cast.`);
    return sans?.kind === "costReduction" ? { ...sans, parNomAuCimetiere: true } : null;
  }
  // Diligent Farmhand, Pardic Firecat : lu par les décomptes de cartes « named X » (`carteCorrespond`).
  if ((m = /^if (?:this card|~) is in a graveyard, effects from spells named (.+?) count it as a card named (.+)$/i.exec(l)) && m[1] === m[2]) return { kind: "compteeCommeNommee", named: m[1]! };
  // « Spells with the chosen name you cast cost … », « Activated abilities of sources with the chosen name cost … », « Lands with the chosen name have … ».
  if (/ with the chosen name\b/i.test(l)) {
    const sans = lire(l.replace(/ of sources with the chosen name\b| with the chosen name\b/i, ""));
    if (sans?.kind === "costReduction") return { ...sans, nomChoisi: true };
    if (sans?.kind === "abilityCostMod") return { ...sans, nomChoisi: true };
    if (sans?.kind === "anthem") return { ...sans, filters: sans.filters.map((f) => ({ ...f, nomChoisi: true as const })) };
    return null;
  }
  return null;
}

/** Le permanent porte-t-il le nom que la source demande (`PermFilter.nomChoisi`) ? */
export function filtreParNom(filter: PermFilter, nom: string | undefined, source: { chosenType?: string }): boolean {
  return !filter.nomChoisi || memeNomQue(nom, source.chosenType);
}

/** Strata Scythe, Invader Parasite, Mindreaver : les noms des cartes exilées par cette source, encore en exil (607.2a). */
export function nomsExilesPar(g: GameState, sourceId: string): string[] {
  const empreinte = g.cards[sourceId]?.imprinted;
  return Object.values(g.cards).filter((c) => c.zone === "exile" && (c.exiledWith === sourceId || c.instanceId === empreinte)).flatMap((c) => nomsDeCarte(g, c));
}
