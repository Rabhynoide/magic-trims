/**
 * Ce que des joueurs « ne peuvent pas » faire (101.2) : lancer des sorts, jouer des terrains, activer des capacités, gagner des points de vie.
 *
 * Une interdiction a trois parties, lues à part : qui (`QuiInterdit` pour un permanent, `Who` pour un effet), quoi (`Interdit`, plusieurs dans une même
 * phrase : « can't play lands or cast spells from your hand ») et quand (`pendant`, condition, ou durée de l'effet). Les permanents la portent par
 * `StaticAbility` « interdit » (`statics-interdits.ts`), les sorts et capacités par l'effet « interdire » (`GameState.interdictions`).
 */
import { type SpellClass, parseFlashClasses } from "./statics-filtres.js";
import { NUMBER_WORDS } from "./text.js";
import type { PlayerId } from "./types.js";

/** Les sorts interdits ; tous les critères présents doivent être remplis. */
export interface SortInterdit {
  /** « creature or planeswalker spells », « blue creature spells » : l'une de ces catégories (vide : tous les sorts). */
  classes: SpellClass[];
  mvMax?: number;
  mvMin?: number;
  /** Void Winnower : « with even mana values » (0 est pair, X compte). */
  parite?: "paire" | "impaire";
  /** Lavinia, Azorius Renegade : « with mana value greater than the number of lands that player controls ». */
  mvAuDelaDesTerrains?: true;
  /** Inventive Iteration : « with the same mana value as that spell » (celui de l'événement, fixé à la résolution : `mv`). */
  memeMv?: true;
  mv?: number;
  /** « with the same name as the exiled card / as a card exiled with ~ » (607.2a), « … as that creature » (la dernière cible) ; `noms` : fixés à la résolution. */
  nom?: "exilees" | "cible" | "choisi" | /** Cornered Market : « … as a nontoken permanent ». */ "permanent";
  noms?: string[];
  /** Archon of Valor's Reach : « spells of the chosen type » (`chosenType` de la source). */
  typeChoisi?: true;
  /** « from graveyards », « from your hand » : seulement depuis ces zones ; `saufMain` : « from anywhere other than their hands ». */
  zones?: string[];
  saufMain?: true;
  /** Mana Maze : « that share a color with the spell most recently cast this turn ». */
  couleurDuDernier?: true;
}

export type Interdit =
  /** `parTour` : « can't cast more than one … spell each turn » (les sorts lancés avant l'arrivée de la source comptent). */
  | { quoi: "lancer"; sort: SortInterdit; parTour?: number }
  | { quoi: "terrain"; /** « can't play … from your hand » : un terrain joué d'une autre zone reste permis. */ deLaMain?: true; /** Conjurer's Ban : « lands with the chosen name » ; `noms` : fixés à la résolution. */ nom?: "choisi" | "permanent"; /** « nonbasic lands ». */ nonBase?: true; noms?: string[] }
  /** `saufMana` : « that aren't mana abilities » ; `loyaute` : « planeswalkers' loyalty abilities » ; `cimetiere` : « of cards in graveyards ». */
  | { quoi: "activer"; saufMana?: true; loyaute?: true; cimetiere?: true }
  | { quoi: "gagnerPv" };

/** Une interdiction en cours, créée par un sort ou une capacité. */
export interface InterdictionEnCours {
  playerId: PlayerId;
  quoi: Interdit[];
  source: string;
  /** « this turn » : ce tour ; « during that player's next turn » : pendant le prochain tour de ce joueur ; sinon jusqu'au début (`avant`) ou à la fin (`fin`) du prochain tour de `de`. */
  duree: { type: "tour"; tour: number } | { type: "sonProchainTour" } | { type: "avant" | "fin"; de: PlayerId } | { type: "partie" };
}

export type DureeInterdiction = "turn" | "untilYourNextTurn" | "endOfYourNextTurn" | "theirNextTurn" | "game";

export const DUREES_INTERDICTION: [RegExp, DureeInterdiction][] = [
  [/ this turn$/i, "turn"],
  [/ until end of turn$/i, "turn"],
  [/ until your next turn$/i, "untilYourNextTurn"],
  [/ until the end of your next turn$/i, "endOfYourNextTurn"],
  [/ during (?:that player's|their) next turn$/i, "theirNextTurn"],
  [/ for the rest of the game$/i, "game"],
];

/** « noncreature spells », « spells with mana value 3 or less », « blue creature spells », « spells from your hand » : les sorts, ou `null`. */
function lireSortInterdit(texte: string): SortInterdit | null {
  let t = texte.trim();
  const out: SortInterdit = { classes: [] };
  let m: RegExpExecArray | null;
  if ((m = / from (graveyards|(?:your|their) hands?|exile)$/i.exec(t))) {
    out.zones = [/grave/i.test(m[1]!) ? "graveyard" : /exile/i.test(m[1]!) ? "exile" : "hand"];
    t = t.slice(0, m.index);
  } else if ((m = / from anywhere other than their hands?$/i.exec(t))) {
    out.saufMain = true;
    t = t.slice(0, m.index);
  }
  if ((m = / with mana value (\d+) or (less|greater)$/i.exec(t))) {
    out[m[2]!.toLowerCase() === "less" ? "mvMax" : "mvMin"] = parseInt(m[1]!, 10);
    t = t.slice(0, m.index);
  } else if ((m = / with (even|odd) mana values?$/i.exec(t))) {
    out.parite = m[1]!.toLowerCase() === "even" ? "paire" : "impaire";
    t = t.slice(0, m.index);
  } else if ((m = / with mana value greater than the number of lands that player controls$/i.exec(t))) {
    out.mvAuDelaDesTerrains = true;
    t = t.slice(0, m.index);
  } else if ((m = / with the same mana value as that spell$/i.exec(t))) {
    out.memeMv = true;
    t = t.slice(0, m.index);
  } else if ((m = / with the same name as (the exiled card|a card exiled with ~|that (?:creature|card|permanent|spell))$/i.exec(t))) {
    out.nom = /exiled/i.test(m[1]!) ? "exilees" : "cible";
    t = t.slice(0, m.index);
  } else if ((m = / with the same name as a nontoken permanent$/i.exec(t))) {
    out.nom = "permanent";
    t = t.slice(0, m.index);
  } else if ((m = / with (?:the chosen|that) name$/i.exec(t))) {
    out.nom = "choisi";
    t = t.slice(0, m.index);
  } else if ((m = / that share a color with the spell most recently cast this turn$/i.exec(t))) {
    out.couleurDuDernier = true;
    t = t.slice(0, m.index);
  }
  if (!/\bspells?$/i.test(t)) return null;
  const classes = parseFlashClasses(t.replace(/^[a-z]/, (c) => c.toUpperCase()));
  if (!classes) return null;
  out.classes = classes;
  return out;
}

/** « play lands or cast spells from your hand », « cast spells or activate abilities », « gain life » : ce qui suit « can't », ou `null` si un morceau n'est pas lu. */
export function lireInterdits(texte: string): Interdit[] | null {
  const t = texte.trim();
  const out: Interdit[] = [];
  // « from your hand » vaut pour les terrains comme pour les sorts (Experimental Frenzy).
  const deLaMain = /^play lands or cast .* from your hand$/i.test(t);
  let m: RegExpExecArray | null;
  for (const morceau of t.split(/,? (?:or|and) (?:can't )?(?=(?:activate|cast|play|gain) )/i)) {
    if (/^gain life$/i.test(morceau)) out.push({ quoi: "gagnerPv" });
    else if (/^play lands$/i.test(morceau)) out.push({ quoi: "terrain", ...(deLaMain ? { deLaMain: true as const } : {}) });
    else if (/^play lands with the chosen name$/i.test(morceau)) out.push({ quoi: "terrain", nom: "choisi" });
    else if (/^play nonbasic lands with the same name as a nontoken permanent$/i.test(morceau)) out.push({ quoi: "terrain", nom: "permanent", nonBase: true });
    else if (/^activate abilities$/i.test(morceau)) out.push({ quoi: "activer" });
    else if (/^activate abilities that aren't mana abilities$/i.test(morceau)) out.push({ quoi: "activer", saufMana: true });
    else if (/^activate (?:planeswalkers' )?loyalty abilities(?: of planeswalkers)?$/i.test(morceau)) out.push({ quoi: "activer", loyaute: true });
    else if (/^activate abilities of cards in graveyards$/i.test(morceau)) out.push({ quoi: "activer", cimetiere: true });
    else if ((m = /^cast more than (\w+) (.*spells?) each turn$/i.exec(morceau)) && NUMBER_WORDS[m[1]!.toLowerCase()]) {
      const sort = lireSortInterdit(m[2]!);
      if (!sort) return null;
      out.push({ quoi: "lancer", sort, parTour: NUMBER_WORDS[m[1]!.toLowerCase()]! });
    } else if ((m = /^cast (.+)$/i.exec(morceau))) {
      const sort = lireSortInterdit(m[1]!);
      if (!sort) return null;
      out.push({ quoi: "lancer", sort });
    } else return null;
  }
  return out;
}

const TYPES_FR: Record<string, string> = { creature: "de créature", artifact: "d'artefact", enchantment: "d'enchantement", instant: "d'éphémère", sorcery: "de rituel", planeswalker: "de planeswalker", battle: "de bataille" };

/** « lancer de sort de créature », « jouer de terrain » : ce qui est interdit, en français (journal). */
export function interditFr(i: Interdit): string {
  if (i.quoi === "terrain") return `jouer de terrain${i.noms ? ` nommé « ${i.noms.join(" », « ")} »` : ""}`;
  if (i.quoi === "gagnerPv") return "gagner de points de vie";
  if (i.quoi === "activer") return i.loyaute ? "activer de capacité de loyauté" : i.cimetiere ? "activer de capacité de carte de cimetière" : `activer de capacité${i.saufMana ? " autre que de mana" : ""}`;
  const c = i.sort.classes.flatMap((x) => [...x.types.map((t) => TYPES_FR[t] ?? t), ...x.notTypes.map((t) => `non ${TYPES_FR[t] ?? t}`)]);
  const suite = i.sort.noms ? ` nommé « ${i.sort.noms.join(" », « ")} »` : i.sort.mv !== undefined ? ` de valeur de mana ${i.sort.mv}` : i.sort.parite ? ` de valeur de mana ${i.sort.parite}` : i.sort.mvMax !== undefined ? ` de valeur de mana ${i.sort.mvMax} ou moins` : "";
  const nom = `sort${c.length > 0 ? ` ${c.join(" ou ")}` : ""}${suite}`;
  return i.parTour ? `lancer plus de ${i.parTour} ${nom} par tour` : `lancer de ${nom}`;
}
