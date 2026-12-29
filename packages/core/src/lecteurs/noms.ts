/**
 * Noms de cartes (201.2 à 201.4), lus en dernier recours : « choose a card name … cards with that name », « … with the same name as that card »
 *
 * `relireNoms` (texte entier, appelé par `parseSpellEffects` après `relireTirages`) ne change jamais une lecture existante :
 *   - `groupe` : « Destroy target X and all other Ys with the same name as that X » : la cible, puis le groupe lu seul (« Destroy all Ys »), `PermanentFilter.memeNom` ;
 *   - `nommes` : le nom choisi ou pris à un objet devient « named Nomchoisi » (`NOM_A_VENIR`), le reste est relu par les lecteurs habituels
 *     (recherche, dessus de la bibliothèque, cimetière) ; `spell-exec/noms.ts` remplace ce nom à l'exécution ;
 *   - `REECRITURES` : la même phrase dite autrement, gardée seulement si elle est alors lue entière.
 * `lireNoms` : phrase par phrase (`dernierRecours` d'`effects.ts`).
 */
import { parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import type { FiltreCarte, RefNom } from "../effects-types-effets-9.js";
import { graveyardLabel, parseGraveyardTarget } from "../effects-types-filtres.js";
import type { Effect, PermanentFilter, SpellEffects, TargetSpec, Who } from "../effects-types.js";
import { RE_ACTIVEE_D_UN_SORT } from "../motifs-phrases.js";
import { NOM_A_VENIR, genreDeNom } from "../statics-noms.js";
import { parseStaticCondition } from "../statics.js";
import { selfToTilde } from "../text.js";
import type { Lecteur, Lecture } from "./contexte.js";

type Lire = (texte: string) => SpellEffects;

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const point = (t: string): string => `${cap(t.trim()).replace(/[.\s]+$/, "")}.`;
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && lu.effects.length > 0 && !lu.modes;
const N = NOM_A_VENIR;
const LE_NOM: FiltreCarte = [{ noms: [N] }];

/** Les mêmes effets, « that player » (le joueur de l'événement, à défaut de cible) devenant `qui`. */
function relier(effects: Effect[], qui: Who): Effect[] {
  const lire = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(lire) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, (k === "who" || k === "chez" || k === "from") && w === "event" ? qui : lire(w)])) : v;
  return effects.map((e) => lire(e) as Effect);
}

/** « all other nonland permanents that player controls » : le filtre du groupe, et s'il ne vaut que pour le contrôleur de la cible. */
function sansControleur(texte: string): { quoi: string; memeControleur?: true } {
  const m = /^(.+?) (?:that player|its controller) controls$/i.exec(texte);
  return m ? { quoi: m[1]!, memeControleur: true } : { quoi: texte };
}

/** « Destroy target X and all other Ys with the same name as that X. Suite » : la cible et son groupe dans un seul effet (608.2c : en même temps). */
function groupe(t: string, lire: Lire): SpellEffects | null {
  let m: RegExpExecArray | null;
  let cible: string;
  let autres: string;
  let phrase: (quoi: string) => string;
  let suite: string;
  if ((m = /^(you may )?(destroy|exile|tap|untap|return) (target [^.]+?) and (?:all|each) (?:other )?([^.]+?) with the same name as that (?:permanent|creature|land|artifact|enchantment|token)( until ~ leaves the battlefield| to their owners' hands)?\.? ?(.*)$/is.exec(t))) {
    const [, may, verbe, quoi, ys, fin] = m;
    cible = quoi!;
    autres = ys!;
    phrase = (q) => `${may ?? ""}${verbe!} all ${q}${fin ?? ""}`;
    suite = m[6]!;
  } else if ((m = /^(~ deals (?:\w+) damage to )(target [^.]+?) and each other ([^.]+?) with the same name as that (?:permanent|creature)\.? ?(.*)$/is.exec(t))) {
    cible = m[2]!;
    autres = m[3]!;
    phrase = (q) => `${m![1]!}each ${q.replace(/^creatures\b/, "creature")}`;
    suite = m[4]!;
  } else if ((m = /^(target [^.]+?) and all other ([^.]+?) with the same name as that (?:permanent|creature) (gets? [^.]+)\.? ?(.*)$/is.exec(t))) {
    cible = m[1]!;
    autres = m[2]!;
    phrase = (q) => `${q} ${m![3]!.replace(/^gets /, "get ")}`;
    suite = m[4]!;
  } else if ((m = /^~ and each other ([^.]+?) with the same name as it (gets? [^.]+)\.$/i.exec(t))) {
    // Cylian Sunsinger : la source et les autres de son nom.
    const lu = lire(point(`${m[1]!}s ${m[2]!.replace(/^gets /, "get ")}`));
    const e = lu.effects[0];
    return complet(lu) && lu.effects.length === 1 && e?.type === "grantAll" ? { targets: [], effects: [{ ...e, filter: { ...e.filter, memeNom: { cible: "source" } } }], unknown: [] } : null;
  } else return null;
  const spec = lire(point(`Exile ${cible}`));
  if (!complet(spec) || spec.targets.length !== 1 || spec.effects.length !== 1) return null;
  const { quoi, memeControleur } = sansControleur(autres);
  const facultatif = /^you may /i.exec(phrase(quoi));
  // « until ~ leaves the battlefield » : même exil lié que pour une seule carte (610.3).
  const jusqua = / until ~ leaves the battlefield$/i.test(phrase(quoi));
  const lu = lire(point(phrase(quoi).replace(/^you may /i, "").replace(/ until ~ leaves the battlefield$/i, "")));
  if (facultatif || !complet(lu) || lu.targets.length > 0 || lu.effects.length !== 1) return null;
  const memeNom = { cible: 0, ...(memeControleur ? { memeControleur } : {}) };
  const poser = (f: PermanentFilter): PermanentFilter => ({ ...f, memeNom });
  const e = lu.effects[0]!;
  let effet: Effect;
  if (e.type === "destroyAll" || e.type === "bounceAll" || e.type === "tapAll" || e.type === "untapAll" || e.type === "grantAll") effet = { ...e, filter: poser(e.filter) } as Effect;
  else if (e.type === "exileAll") effet = { ...e, filter: poser(e.filter), ...(jusqua ? { untilLeaves: true as const } : {}) };
  else if (e.type === "damageGroup" && e.permanents.length === 1) effet = { ...e, permanents: [poser(e.permanents[0]!)] };
  else return null;
  if (!suite.trim()) return { targets: spec.targets, effects: [effet], unknown: [] };
  // La suite : « that name » est celui de la cible, « that player » son contrôleur.
  const nommee = nommerDansLaSuite(suite);
  const apres = lire(point(nommee));
  if (!complet(apres) || apres.targets.length > 0) return null;
  const effets = relier(apres.effects, { controllerOf: 0 });
  return { targets: spec.targets, effects: [...(nommee.includes(N) ? [{ type: "prendreNom" as const, de: { target: 0 } }] : []), effet, ...effets], unknown: [] };
}

/** « Return target creature card and all other cards with the same name as that card from your graveyard … », « Exile target nonland card …, all other cards from graveyards …, and all permanents with that name ». */
function groupeDeCimetiere(t: string): SpellEffects | null {
  let m = /^Return (target (?:\w+ )?card) and all other cards with the same name as that card from your graveyard to (your hand|the battlefield)( tapped)?\.$/i.exec(t);
  const spec = (texte: string): TargetSpec | null => {
    const graveyard = parseGraveyardTarget(texte);
    return graveyard && { label: graveyardLabel(graveyard), graveyard };
  };
  if (m) {
    const cible = spec(`${m[1]!} from your graveyard`);
    return cible && { targets: [cible], effects: [{ type: "graveyardAll", filter: { types: [], whose: "you", memeNom: { cible: 0 } }, to: /hand/i.test(m[2]!) ? "hand" : "battlefield", ...(m[3] ? { tapped: true } : {}) }], unknown: [] };
  }
  m = /^Exile (target (?:\w+ )?card from a graveyard), all other cards from graveyards with the same name as that card, and all permanents with that name\.$/i.exec(t);
  const cible = m && spec(m[1]!);
  return cible ? { targets: [cible], effects: [{ type: "graveyardAll", filter: { types: [], whose: "any", memeNom: { cible: 0 } }, to: "exile", permanentsAussi: true }], unknown: [] } : null;
}

/** « that name », « the chosen name » deviennent « named Nomchoisi ». */
function nommerDansLaSuite(t: string): string {
  return t
    .replace(/\ball of them with that name\b/gi, `all cards named ${N} from among them`)
    .replace(/\b(cards?|permanents?|spells?|creatures?)( from among them)? with (?:that|the chosen|the same) name( from among them)?/gi, (_, quoi: string, a?: string, b?: string) => `${quoi} named ${N}${a ?? b ?? ""}`)
    .replace(/\bif (?:that card|it) has (?:the chosen|that) name\b/gi, `if it's a card named ${N}`)
    .replace(/\bIf it doesn't, (?:the|that) player puts\b/g, "Otherwise, that player puts")
    .replace(/\bOtherwise, they put\b/g, "Otherwise, that player puts")
    .replace(/(deals \d+ damage to) them\b/g, "$1 that player")
    // Spoils of the Vault.
    .replace(/\bExile all other cards revealed this way, and you lose 1 life for each of the exiled cards\b/g, "Exile the rest. You lose 1 life for each card exiled this way");
}

/** Le texte où un nom est choisi ou pris : la tête (`nommer`, `prendreNom`), puis le reste relu avec le nom à venir. */
function nommes(t: string, lire: Lire): SpellEffects | null {
  let m: RegExpExecArray | null;
  const relu = (suite: string): SpellEffects | null => {
    const texte = nommerDansLaSuite(suite);
    if (!texte.includes(N)) return null;
    const lu = lire(point(texte));
    return complet(lu) ? lu : null;
  };
  // « Choose a nonland card name[ and a number greater than 0]. … », « Choose a card name, then target player mills … ».
  if ((m = /^choose (an? .*?card name(?: other than a basic land card name)?)(?:\.|, then)(?: (.+))?$/is.exec(t))) {
    const genre = genreDeNom(`choose ${m[1]!}`);
    if (!genre) return null;
    // Petrified Hamlet : le nom sert aux autres capacités du permanent (607.2d).
    if (!m[2]) return { targets: [], effects: [{ type: "nommer", genre, qui: "you", garder: true }], unknown: [] };
    const lu = relu(m[2]);
    return lu && { ...lu, effects: [{ type: "nommer", genre, qui: "you" }, ...lu.effects] };
  }
  if ((m = /^target player chooses a card name, then (reveals .+)$/is.exec(t))) {
    const lu = relu(`Target player ${m[1]!}`);
    return lu && lu.targets[0]?.player ? { ...lu, effects: [{ type: "nommer", genre: "tous", qui: { target: 0 } }, ...lu.effects] } : null;
  }
  // Mindblaze : le nombre est choisi avec le nom, avant la révélation.
  if ((m = /^choose a nonland card name and a number greater than 0\. Target player reveals their library\. If that library contains exactly the chosen number of cards with the chosen name, ~ deals (\d+) damage to that player\. Then that player shuffles\.$/i.exec(t))) {
    return { targets: [playerTarget("target player")], effects: [{ type: "nommer", genre: "nonland", qui: "you" }, { type: "compterDansBibliotheque", target: 0, filtre: LE_NOM, blessures: parseInt(m[1]!, 10) }, { type: "shuffle", who: { target: 0 } }], unknown: [] };
  }
  // Extirpate, Surgical Extraction, Kotose : la carte ciblée d'un cimetière donne le nom, son propriétaire est fouillé.
  if ((m = /^(?:(exile)|choose) (target card(?: other than a basic land card)?) (?:from|in) (a|an opponent's) graveyard( other than a basic land card)?\. Search (?:its owner's|that player's) (graveyard, hand, and library for (?:all|any number of) cards) with the same name as that card (and exile them)\. (Then that player shuffles)\.$/i.exec(t))) {
    const graveyard = parseGraveyardTarget(`${m[2]!}${m[4] ?? ""} from ${m[3]!} graveyard`);
    const lu = lire(`Search that player's ${m[5]!} named ${N} ${m[6]!}. ${m[7]!}.`);
    if (!graveyard || !complet(lu)) return null;
    const de: Effect = { type: "prendreNom", de: { target: 0 } };
    return { targets: [{ label: graveyardLabel(graveyard), graveyard }], effects: [de, ...(m[1] ? [{ type: "exileGraveyardCard" as const, target: 0 }] : []), ...relier(lu.effects, { controllerOf: 0 })], unknown: [] };
  }
  // Lobotomy, Shimian Specter, Pick the Brain : une carte de la main révélée donne le nom.
  if ((m = /^(target player|target opponent|that player) reveals their hand(?:\.|, then) you choose an? ((?:\w+ )?card)( other than a basic land card)? from it( and exile that card)?\. (.+)$/is.exec(t))) {
    const cible = /^target/i.test(m[1]!) ? playerTarget(m[1]!) : null;
    const qui: Who = cible ? { target: 0 } : "event";
    const suite = m[5]!.replace(/with the same name as (?:the chosen card|that card|the exiled card)/i, `named ${N}`).replace(/, exile those cards, then (that player shuffles)/i, " and exile them. Then $1").replace(/^Delirium — If (there are four or more card types among cards in your graveyard), search /i, "If $1, search ");
    const mot = /^(\w+) card$/i.exec(m[2]!)?.[1]?.toLowerCase();
    const filtre: FiltreCarte | null = !mot ? [{}] : /^non(land|creature)$/.test(mot) ? [{ sauf: [mot.slice(3)] }] : /^(?:creature|artifact)$/.test(mot) ? [{ mots: [mot] }] : null;
    if (!filtre || !suite.includes(N)) return null;
    // « Delirium » : la condition porte sur la recherche et le mélange qui la suit.
    const cond = /^If ([^,]+), (search .+)$/is.exec(suite);
    const lu = lire(point(cond ? cond[2]! : suite));
    if (!complet(lu) || lu.targets.length > 0) return null;
    let effets = relier(lu.effects, qui);
    if (cond) {
      const seule = lire(`If ${cond[1]!}, draw a card.`);
      const e = seule.effects[0];
      if (!complet(seule) || seule.effects.length !== 1 || !e || e.type !== "draw") return null;
      const { type: _t, who: _w, count: _c, ...reste } = e;
      effets = effets.map((x) => Object.assign({}, x, reste) as Effect);
    }
    return { targets: cible ? [cible] : [], effects: [{ type: "revealHand", who: qui }, { type: "prendreNom", de: { main: qui, ...(mot ? { filtre } : {}), ...(m[3] ? { saufTerrainDeBase: true as const } : {}), ...(m[4] ? { exiler: true as const } : {}) } }, ...effets], unknown: [] };
  }
  // Mimeofacture : « Choose target permanent an opponent controls. Search that player's library for a card with the same name and put it onto the battlefield under your control. »
  if ((m = /^choose (target [^.]+?)\. (search that player's library for a card) with the same name (and put .+)$/is.exec(t))) {
    const filtre = parsePermanentFilter(m[1]!.replace(/^target /i, ""));
    const lu = lire(point(`${m[2]!} named ${N} ${m[3]!}`));
    if (!filtre || !complet(lu) || lu.targets.length > 0) return null;
    return { targets: [{ label: permanentLabel(filtre), permanent: filtre }], effects: [{ type: "prendreNom", de: { target: 0 } }, ...relier(lu.effects, { controllerOf: 0 })], unknown: [] };
  }
  // Grim Reminder : la carte révélée donne le nom.
  if ((m = /^(search your library for a nonland card and reveal it)\. each opponent who cast a spell this turn with the same name as that card loses (\d+) life\. (then shuffle)\.$/i.exec(t))) {
    const lu = lire(`${point(m[1]!)} ${point(m[3]!)}`);
    return complet(lu) ? { ...lu, effects: [lu.effects[0]!, { type: "prendreNom", de: "dessus" }, { type: "perteSiLance", nom: N, perte: parseInt(m[2]!, 10) }, ...lu.effects.slice(1)] } : null;
  }
  // Declaration in Stone, Counterbore : « … with the same name as that spell » après une cible déjà lue.
  return null;
}

/** « For each X, [you may] search … for a card with the same name as that X. Put those cards onto the battlefield …, then shuffle » ; « For each card exiled this way, … ». */
function pourChacun(t: string, lire: Lire): SpellEffects | null {
  let m: RegExpExecArray | null;
  const fin = (texte: string) => ({ ...(/ tapped\b/i.test(texte) ? { tapped: true as const } : {}), ...(/under your control/i.test(texte) ? { yours: true as const } : {}) });
  // Doubling Chant, Clarion Ultimatum (« Choose five permanents you control. For each of those permanents, … »).
  if ((m = /^(?:Choose five ((?:\w+ )?permanents you control)\. For each of those permanents|For each ([^,]+ you control)), you may search your library for a (?:(\w+) )?card with the same name as that (?:creature|permanent)\. Put those cards (onto the battlefield(?: tapped)?), then shuffle\.$/i.exec(t))) {
    const pour = parsePermanentFilter(m[1] ?? m[2]!);
    return pour && { targets: [], effects: [{ type: "chercherMemesNoms", pour, ...(m[1] ? { choisis: 5 } : {}), chez: "you", zones: ["library"], ...(m[3] ? { filtre: [{ mots: [m[3].toLowerCase()] }] } : {}), to: "battlefield", yours: true, ...fin(m[4]!) }], unknown: [] };
  }
  if ((m = /^For each ([^,]+?) target opponent controls, search that player's library for a card with the same name as that permanent\. Put those cards (onto the battlefield under your control), then that player shuffles\.$/i.exec(t))) {
    const pour = parsePermanentFilter(m[1]!);
    return pour && { targets: [playerTarget("target opponent")], effects: [{ type: "chercherMemesNoms", pour, duJoueur: 0, chez: { target: 0 }, zones: ["library"], to: "battlefield", ...fin(m[2]!) }], unknown: [] };
  }
  // Haunting Echoes, Reap Intellect.
  if ((m = /^(.+?\.) For each card exiled this way, search that player's (library|graveyard, hand, and library) for (?:all|any number of) cards with the same name as that card and exile them\. Then that player shuffles\.$/is.exec(t))) {
    const tete = lire(m[1]!);
    if (!complet(tete) || !tete.targets[0]?.player) return null;
    return { ...tete, effects: [...tete.effects, { type: "chercherMemesNoms", pour: "exilees", chez: { target: 0 }, zones: /^library/i.test(m[2]!) ? ["library"] : ["graveyard", "hand", "library"], to: "exile" }] };
  }
  return null;
}

/** Le texte entier → la même chose dite autrement. */
const REECRITURES: [RegExp, string][] = [
  // Retraced Image, Mitotic Manipulation, Winnow.
  [/^Reveal a card in your hand, then put that card onto the battlefield if it has the same name as a permanent\.$/i, "Reveal a card in your hand. If it has the same name as a permanent, put that card onto the battlefield."],
  [/\bYou may put one of those cards onto the battlefield if it has the same name as a permanent\./i, "You may put a card with the same name as a permanent from among them onto the battlefield."],
  // Stomping Slabs : les cartes sont remises dessous avant la question, sans en changer la réponse.
  [/^Reveal the top seven cards of your library, then put those cards on the bottom of your library in any order\. (If a card named .+? was revealed this way, .+)$/i, "Reveal the top seven cards of your library. $1 Put the rest on the bottom of your library in any order."],
  // Infernal Tutor, Assembly Hall.
  [/^Reveal a (\w+ )?card (?:from|in) your hand\. Search your library for a card with the same name as that card, reveal it, put it into your hand, then shuffle\./i, "Reveal a $1card in your hand. Search your library for a card with the same name as that card, reveal it, put it into your hand, then shuffle."],
  // Hint of Insanity, Cabal Therapy : la main est révélée, puis la défausse.
  [/\b(target player|target opponent|that player) reveals their hand and discards all cards /gi, "$1 reveals their hand. That player discards all cards "],
  [/, then (that player) reveals their hand/gi, ". $1 reveals their hand"],
  // Verdant Succession.
  [/^that creature's controller may /i, "Its controller may "],
  // Uncage the Menagerie, Elemental Teachings, Burning-Rune Demon.
  [/ and reveal them\. An opponent chooses /i, ", reveal them. An opponent chooses "],
  [/^you may search your library for exactly two cards not named (.+?) that have different names\. If you do, reveal those cards\. /i, "Search your library for up to two cards not named $1 with different names, reveal them. "],
  // Nazahn : la carte trouvée, puis selon son nom.
  [/\bIf you reveal (a card named .+?) this way, (put it .+?\.) Otherwise, put that card into your hand\. Then shuffle\./i, "If it's $1, $2 Otherwise, put that card into your hand. Then shuffle."],
];

function reecrit(t: string, lire: Lire): SpellEffects | null {
  let neuf = t;
  for (const [re, par] of REECRITURES) neuf = neuf.replace(re, (...a: unknown[]) => par.replace(/\$(\d)/g, (_, i: string) => (a[Number(i)] as string | undefined) ?? ""));
  if (neuf === t) return null;
  const lu = lire(neuf.replace(/(^|\. )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()));
  return complet(lu) ? lu : null;
}

const MOT_CLE_DE_SORT = /^(?:Split second|Replicate|Suspend|Flashback|Convoke|Cycling|Overload|Buyback|Epic|Hellbent)\b(?!.* —)[^.]*$/i;

const avec = (e: Effect, plus: Pick<Effect, "ifCond" | "condNote" | "condNon">): Effect => Object.assign({}, e, plus);

/** « A. B instead if C » : A si la condition est fausse, B si elle est vraie, avec la même cible. */
function aLaPlace(t: string, lire: Lire): SpellEffects | null {
  let m = /^([^.]+)\. (That creature|It|Gain control of that creature)(.*?) instead if ([^.]+)\.$/i.exec(t);
  let second: string;
  if (!m) return null;
  const a = m[1]!;
  const cible = /\btarget [a-z -]+?(?= gets\b|$)/i.exec(a)?.[0];
  if (/^gain/i.test(m[2]!)) {
    if (!cible) return null;
    second = `Gain control of ${cible}`;
  } else if (/^it$/i.test(m[2]!)) second = a.replace(/ deals \d+ damage /i, `${m[3]!.replace(/ damage$/i, "")} damage `);
  else second = `${cap(cible ?? "")}${m[3]!}${/ until end of turn$/i.test(a) ? " until end of turn" : ""}`;
  const cond = parseStaticCondition(m[4]!);
  const lus = [lire(point(a)), lire(point(second))];
  if (!cond || second === a || !lus.every(complet) || JSON.stringify(lus[0]!.targets) !== JSON.stringify(lus[1]!.targets)) return null;
  const note = `noms:${m[4]!}`;
  return { targets: lus[0]!.targets, effects: [...lus[0]!.effects.map((e) => avec(e, { ifCond: cond, condNote: note, condNon: true })), ...lus[1]!.effects.map((e) => avec(e, { ifCond: cond, condNote: note }))], unknown: [] };
}

/** Les formes d'une seule carte ou presque, lues d'un bloc. */
function formes(t: string, lire: Lire): SpellEffects | null {
  let m: RegExpExecArray | null;
  // Winnow : la condition est vérifiée à la résolution (608.2c).
  if ((m = /^destroy (target [^.]+?) if another permanent with the same name is on the battlefield\. ?(.*)$/i.exec(t))) {
    const lu = lire(`${point(`Destroy ${m[1]!}`)} ${m[2]!}`.trim());
    return complet(lu) && lu.effects[0]!.type === "destroy" ? { ...lu, effects: [{ ...lu.effects[0]!, ifTargetIs: { target: 0, nomPartage: true } }, ...lu.effects.slice(1)] } : null;
  }
  // Bloodbond March, Cabal Shrine : le nom du sort de l'événement.
  if ((m = /^(.+?) with the same name as that spell(.*)\.$/i.exec(t)) && !/\btarget\b/i.test(t)) {
    const phrase = `${m[1]!.replace(/(cards) in all graveyards$/i, `$1 named ${N} in all graveyards`)}${/graveyards$/i.test(m[1]!) ? "" : ` named ${N}`}${m[2]!}`;
    const lu = lire(point(phrase));
    return complet(lu) && lu.targets.length === 0 ? { ...lu, effects: [{ type: "prendreNom", de: "event" }, ...lu.effects] } : null;
  }
  if (/^counter it if a card with the same name is in a graveyard or a nontoken permanent with the same name is on the battlefield\.$/i.test(t)) return { targets: [], effects: [{ type: "contrerSiNomVu" }], unknown: [] };
  if ((m = /^each player who controls (an? [^.]+?) draws a card\.$/i.exec(t))) {
    const filtre = parsePermanentFilter(m[1]!.replace(/^an? /i, ""));
    return filtre && { targets: [], effects: [{ type: "piocherSiControle", filtre: { ...filtre, controller: "you" }, nombre: 1 }], unknown: [] };
  }
  // Tunnel Vision.
  if (/^choose a card name\. target player reveals cards from the top of their library until a card with that name is revealed\. if it is, that player puts the rest of the revealed cards into their graveyard and puts the card with the chosen name on top of their library\. otherwise, the player shuffles\.$/i.test(t)) {
    return { targets: [playerTarget("target player")], effects: [{ type: "nommer", genre: "tous", qui: "you" }, { type: "chercherLeNomDessus", target: 0, filtre: LE_NOM }], unknown: [] };
  }
  // Hour of Glory : le nom de la créature avant qu'elle parte.
  if ((m = /^(exile target creature\.) if that creature was an? ([A-Z][a-z]+), its controller reveals their hand and exiles all cards from it with the same name as that creature\.$/i.exec(t))) {
    const lu = lire(m[1]!);
    return complet(lu) ? { ...lu, effects: [{ type: "prendreNom", de: { target: 0 } }, ...lu.effects, { type: "exilerNommees", who: { controllerOf: 0 }, filtre: LE_NOM, mainSeule: true, ifTargetIs: { target: 0, subtype: m[2]! } }] } : null;
  }
  // Growth Cycle : « It gets an additional +2/+2 … for each card named ~ in your graveyard. » : la même cible.
  if ((m = /^(target creature)( gets [^.]+ until end of turn)\. it (gets an additional [^.]+)\.$/i.exec(t))) {
    const lu = lire(`${m[1]!}${m[2]!}. ${m[1]!} ${m[3]!}.`);
    if (!complet(lu) || lu.targets.length !== 2 || lu.effects.length !== 2 || !lu.effects.every((e) => e.type === "pumpTarget")) return null;
    return { targets: [lu.targets[0]!], effects: [lu.effects[0]!, { ...lu.effects[1]!, target: 0 } as Effect], unknown: [] };
  }
  // Reap Intellect, Haunting Echoes : la tête.
  if ((m = /^(target opponent) reveals their hand\. you choose up to X nonland cards from it and exile them\.$/i.exec(t))) return { targets: [playerTarget("target opponent")], effects: [{ type: "revealHand", who: { target: 0 } }, { type: "exilerDeLaMain", who: { target: 0 }, filtre: [{ sauf: ["land"] }] }], unknown: [] };
  if (/^exile all cards from target player's graveyard other than basic land cards\.$/i.test(t)) return { targets: [playerTarget("target player")], effects: [{ type: "graveyardAll", filter: { types: [], whose: "any", saufTerrainDeBase: true }, to: "exile", player: 0 }], unknown: [] };
  return null;
}

/** Dernier recours de `parseSpellEffects`, texte entier. */
export function relireNoms(texte: string, cardName: string, lire: Lire): SpellEffects | null {
  if (!/\bnamed?\b|\binstead if\b|\bother than basic land cards\b|\bchoose up to X nonland\b/i.test(texte) || /[•"]/.test(texte)) return null;
  // Les lignes de mots-clés (« Split second », « Replicate {3}{U} ») sont lues ailleurs.
  const lignes = selfToTilde(texte, cardName).replace(/ ?\([^)]*\)/g, "").split("\n").map((l) => l.trim()).filter((l) => l && !MOT_CLE_DE_SORT.test(l) && !RE_ACTIVEE_D_UN_SORT.test(l));
  const t = lignes.join(" ");
  if (!t) return null;
  return formes(t, lire) ?? groupe(t, lire) ?? groupeDeCimetiere(t) ?? nommes(t, lire) ?? pourChacun(t, lire) ?? aLaPlace(t, lire) ?? reecrit(t, lire);
}

/** Le joueur d'une phrase : la cible déjà choisie, sinon celui de l'événement. */
function joueurDe(c: Lecture, mot: string): Who | null {
  if (/^target /i.test(mot)) return { target: c.target(playerTarget(mot.toLowerCase())) };
  const i = c.result.targets.findIndex((t) => t.player);
  if (i >= 0) return { target: i };
  return "event";
}

const nomDe = (texte: string): FiltreCarte => [{ noms: [texte] }];

/** Phrase par phrase. */
export const lireNoms: Lecteur = (c) => {
  const { result } = c;
  const s = c.s.replace(/^then /i, "");
  if (/["•]/.test(s)) return false;
  const pousser = (...e: Effect[]): true => {
    result.effects.push(...e);
    return true;
  };
  let m: RegExpExecArray | null;
  if ((m = /^(target player|target opponent|that player) discards (all|a) cards? named ([^,]+?)( revealed this way)?$/i.exec(s))) {
    const who = joueurDe(c, m[1]!);
    return !!who && pousser({ type: "defausserNommees", who, filtre: nomDe(m[3]!), ...(/^a$/i.test(m[2]!) ? { une: true as const } : {}), ...(m[4] ? { revelees: true as const } : {}) });
  }
  // Dementia Sliver : « If it's a card named X, that player discards it » (la carte révélée au hasard).
  if ((m = /^if it's a card named ([^,]+), that player discards it$/i.exec(s)) && result.effects.some((e) => e.type === "topLook" && e.mainAuHasard)) {
    return pousser({ type: "defausserNommees", who: joueurDe(c, "that player")!, filtre: nomDe(m[1]!), une: true, revelees: true });
  }
  // Brain Pry.
  if (/^if they can't, you draw a card$/i.test(s) && result.effects.at(-1)?.type === "defausserNommees") return pousser({ type: "draw", who: "you", count: 1, siImpossible: true });
  if (/^that player discards all nonland cards with the same name as another card in their hand$/i.test(s)) return pousser({ type: "defausserDoublons", who: joueurDe(c, "that player")! });
  if ((m = /^that player reveals their hand and exiles all cards named (.+?) from their hand and graveyard$/i.exec(s))) return pousser({ type: "exilerNommees", who: joueurDe(c, "that player")!, filtre: nomDe(m[1]!) });
  if ((m = /^(target opponent|target player) reveals X cards at random from their hand$/i.exec(s))) return pousser({ type: "revelerAuHasard", who: joueurDe(c, m[1]!)! });
  if ((m = /^reveal a ((?:\w+ )?)card (?:in|from) your hand$/i.exec(s))) {
    const mot = m[1]!.trim().toLowerCase();
    if (mot && !/^(?:creature|artifact|enchantment|land|instant|sorcery)$/.test(mot)) return false;
    return pousser({ type: "revelerDeLaMain", ...(mot ? { filtre: [{ mots: [mot] }] } : {}) });
  }
  if ((m = /^~ deals (\d+) damage to that player for each card named (.+?) revealed this way$/i.exec(s)) && result.effects.at(-1)?.type === "revealHand") {
    const who = joueurDe(c, "that player");
    return typeof who === "object" && who !== null && "target" in who && pousser({ type: "degatsParCarteEnMain", target: who.target, filtre: nomDe(m[2]!), blessures: parseInt(m[1]!, 10) });
  }
  if (/^each player chooses a card name$/i.test(s)) {
    const suite = c.sentences.slice(c.index + 1).map((p) => p.trim().replace(/\.$/, ""));
    const attendu = [/^then each player reveals the top card of their library$/i, /^if the card a player revealed has the name they chose, that player puts it into their hand$/i, /^if it doesn't, that player puts it on the bottom of their library$/i];
    if (!attendu.every((re, i) => re.test(suite[i] ?? ""))) return false;
    for (const re of attendu) c.followUps.push(re);
    return pousser({ type: "chacunNomme" });
  }
  // Liar's Pendulum.
  if ((m = /^target opponent guesses whether a card named (.+?) is in your hand$/i.exec(s))) {
    const suite = c.sentences.slice(c.index + 1).map((p) => p.trim().replace(/\.$/, ""));
    const attendu = [/^you may reveal your hand$/i, /^if you do and your opponent guessed wrong, draw a card$/i];
    if (!attendu.every((re, i) => re.test(suite[i] ?? ""))) return false;
    for (const re of attendu) c.followUps.push(re);
    return pousser({ type: "devinerMain", target: c.target(playerTarget("target opponent")), filtre: nomDe(m[1]!) });
  }
  // Echoing Boon, Clever Conjurer : « untap target permanent not named ~ » est lu par le filtre ; ici, « counter target spell with the chosen name ».
  if (/^counter target spell with the same name as a card exiled with ~$/i.test(s)) return pousser({ type: "counter", target: c.target({ label: "sort du nom d'une carte exilée", spell: { types: [], notTypes: [], nomExile: true } }) });
  if (/^counter target spell with the chosen name$/i.test(s)) return pousser({ type: "counter", target: c.target({ label: "sort du nom choisi", spell: { types: [], notTypes: [], nomChoisi: true } }) });
  return false;
};

export type { RefNom };
