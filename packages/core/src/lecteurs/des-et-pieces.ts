/**
 * Dés (706) et pile ou face (705), lus en dernier recours
 *
 * `relireTirages` (texte entier, appelé par `parseSpellEffects` après `relireChapitre`) ne change jamais une lecture existante :
 *   - `ENTIERS` : un texte dont les phrases ne se comprennent qu'ensemble ;
 *   - `REECRITURES` : le texte dit autrement, gardé seulement s'il est alors lu entier ;
 *   - `lireIssues` : la lecture générale « [Choose target …,] roll a dN / flip a coin » suivie des rangs de la table (706.3) ou des issues du tirage
 *     (« If you win the flip », « If it comes up tails », « Otherwise ») : chaque issue est lue seule, avec la cible du début à la place de « it / that card ».
 * `lireTirages` : phrase par phrase (`dernierRecours` d'`effects.ts`).
 * Effets produits : `effects-types-effets-14.ts` ; conditions `ifRoll`, `ifFlip`, `ifTirage`.
 */
import { parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { offsetTargets } from "../effects-match.js";
import type { ConditionTirage } from "../effects-types-condition.js";
import type { Amount, Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { porteUnMay } from "./chapitres.js";
import type { Lecteur, Lecture } from "./contexte.js";

type Lire = (texte: string) => SpellEffects;

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const point = (t: string): string => `${cap(t.trim()).replace(/[.\s]+$/, "")}.`;
const nombre = (mot: string): number | undefined => (/^\d+$/.test(mot) ? parseInt(mot, 10) : /^an?$/i.test(mot) ? 1 : NUMBER_WORDS[mot.toLowerCase()]);
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && lu.effects.length > 0 && !lu.modes;
const bloc = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ targets, effects, unknown: [] });
/** Le même effet, avec ces champs en plus. */
const avec = (e: Effect, plus: object): Effect => Object.assign({}, e, plus);
// Lu à la demande : au chargement du module, `effects-filters.ts` peut ne pas être prêt (imports en cycle).
const creature = () => parsePermanentFilter("creature")!;
const mays = (t: string): number => (t.replace(/"[^"]*"|, and you may spend mana as though it were mana of any color/g, "").match(/\bmay\b/gi) ?? []).length;
const MOTS_DE_DES: Record<string, number> = { four: 4, six: 6, eight: 8, ten: 10, twelve: 12, twenty: 20 };

/** « a four-sided die », « a 20-sided die », « five coins that came up heads » : une seule façon de le dire. */
function normaliser(texte: string): string {
  return texte
    .replace(/\bthen (roll|flip)\b/gi, "then $1")
    .replace(/\ban? (four|eight|ten|twelve|twenty|\d+)-sided die\b/gi, (_, n: string) => `a d${MOTS_DE_DES[n.toLowerCase()] ?? n}`)
    .replace(/(\d+)-(\d+) \|/g, "$1—$2 |");
}

/** Le texte entier → la même chose dite autrement. */
const REECRITURES: [RegExp, string | ((...m: string[]) => string)][] = [
  [/\bcoins? that c(?:o|a)mes? up heads\b/gi, "flip you win"],
  [/\bflips? you (?:won|win) this way\b/gi, "flip you win"],
  // Revivify, Song of Inspiration : « those cards » du rang suivant.
  [/^Return those cards from your graveyard to the battlefield\.$/i, "Return to the battlefield all creature cards in your graveyard that were put there from the battlefield this turn."],
  [/^Return all creature cards in your graveyard that were put there from the battlefield this turn to your hand\.$/i, "Return to your hand all creature cards in your graveyard that were put there from the battlefield this turn."],
  // Ral, Monsoon Mage.
  [/\byou may exile ~\. If you do, return (?:him|her|it) to the battlefield transformed under (?:his|her|its) owner's control\b/i, "you may exile ~, then return it to the battlefield transformed under its owner's control"],
  [/\b(draw a card) if you control an? (\w+ permanent) other than ~\.$/i, "if you control another $2, $1."],
  [/\bonto the battlefield, then sacrifice it\b/i, "onto the battlefield, then sacrifice ~"],
  [/\bfor each even result, put two (\S+) counters on that creature\b/i, "put two $1 counters on that creature for each even result"],
  [/\bfor each odd result, (create [^.]+)/i, "$1 for each odd result"],
  [/\bgains? (first strike|menace|lifelink|double strike) until end of turn\. If the roll was (\d+) or higher, it gains/gi, "gains $1 until end of turn. If the roll was $2 or higher, it gains"],
];

/** Ajoute à `base` les effets de `lu`, ses cibles à la suite ; `cond` est posée sur chacun. */
function ajouter(base: SpellEffects, lu: SpellEffects, cond: Partial<Effect> = {}): void {
  const decalage = base.targets.length;
  base.targets.push(...lu.targets.map((t) => offsetTargets(t, decalage)));
  base.effects.push(...lu.effects.map((e) => avec(offsetTargets(e, decalage), cond)));
}

/** Lit une issue : « You may X » que X lu seul ne dit pas facultatif devient une question (`peut`), puis X. */
function lireUneIssue(texte: string, lire: Lire): SpellEffects | null {
  const t = point(texte);
  const lu = lire(t);
  if (complet(lu) && mays(t) <= lu.effects.filter(porteUnMay).length) return lu;
  const m = /^You may (.+)$/i.exec(t);
  if (!m || /\bmay\b|\bif you do\b/i.test(m[1]!)) return null;
  const sans = lire(cap(m[1]!));
  if (!complet(sans) || sans.effects.some((e) => e.ifPaid !== undefined)) return null;
  return { ...sans, effects: [{ type: "peut" }, ...sans.effects.map((e) => avec(e, { ifPaid: true as const }))] };
}

/** La cible nommée au début (« Choose target creature ») à la place du pronom de l'issue. */
const PRONOM = /\b(?:that (?:card|creature|spell|permanent)|the chosen creature|those cards|it)\b/i;
function lireAvecCible(texte: string, phrase: string, cible: TargetSpec[], lire: Lire): SpellEffects | null {
  const t = point(texte);
  if (!PRONOM.test(t)) {
    const seule = lireUneIssue(t, lire);
    return seule && seule.targets.length === 0 ? seule : null;
  }
  const p = phrase.replace(/ in (your|a|an opponent's) graveyard$/i, " from $1 graveyard");
  let prise = false;
  const relu = lireUneIssue(t.replace(new RegExp(PRONOM.source, "i"), () => ((prise = true), p)).replace(/ from your graveyard from your graveyard/i, " from your graveyard"), lire);
  return prise && relu && JSON.stringify(relu.targets) === JSON.stringify(cible) ? relu : null;
}

interface Issue {
  cond: Partial<Effect>;
  texte: string;
}

const RANG = /(?:^|\s)(\d+)(?:\s?[—–-]\s?(\d+)|(\+)|( or less))? \| /g;
const RANG_TIRET = /(?:^|\n|\s)[•]?\s?(\d+)(?: or (\d+))? — /g;
const ISSUE = /(?:^|\s)(?:If you (win|lose) the flip|If (?:it|the coin) comes up (heads|tails)|(Otherwise)), /g;

/** Coupe le texte : ce qui précède la première issue, puis chaque issue avec sa condition. */
function couper(texte: string): { tete: string; issues: Issue[] } | null {
  const rangs = [...texte.matchAll(RANG)];
  const table = rangs.length > 0 ? rangs : [...texte.matchAll(RANG_TIRET)];
  if (table.length > 0) {
    const issues = table.map((m, i) => ({
      cond: { ifRoll: { min: m[4] ? Number.MIN_SAFE_INTEGER : parseInt(m[1]!, 10), max: m[3] ? Number.MAX_SAFE_INTEGER : parseInt(m[2] ?? m[1]!, 10) } },
      // « 1 | Trapped! — You lose 3 life. » : le mot d'ambiance (207.2c) ne compte pas.
      texte: texte.slice(m.index + m[0].length, table[i + 1]?.index).trim().replace(/^[A-Z][a-z]+! — /, ""),
    }));
    return { tete: texte.slice(0, table[0]!.index).trim(), issues };
  }
  const tirages = [...texte.matchAll(ISSUE)];
  if (tirages.length === 0) return null;
  let avant: "win" | "lose" | undefined;
  const issues: Issue[] = [];
  for (const [i, m] of tirages.entries()) {
    const issue = m[1] ? (m[1].toLowerCase() as "win" | "lose") : m[2] ? (m[2].toLowerCase() === "heads" ? "win" : "lose") : avant === "win" ? "lose" : avant === "lose" ? "win" : undefined;
    if (!issue) return null;
    avant = issue;
    issues.push({ cond: { ifFlip: issue }, texte: texte.slice(m.index + m[0].length, tirages[i + 1]?.index).trim() });
  }
  return { tete: texte.slice(0, tirages[0]!.index).trim(), issues };
}

/** Le jet lui-même : « Roll a d20 and subtract the number of cards in your hand », « Flip a coin ». */
function lireJet(texte: string, lire: Lire): SpellEffects | null {
  const t = texte.replace(/\.$/, "");
  const m = /^Roll a d(\d+) and (add|subtract) (.+)$/i.exec(t);
  if (m) {
    const q = quantiteDuJet(m[3]!);
    return q ? bloc([{ type: "rollDie", sides: parseInt(m[1]!, 10), add: q, ...(/^subtract$/i.test(m[2]!) ? { moins: true as const } : {}) }]) : null;
  }
  const cote = /^Roll a d(\d+) for each player being attacked and ignore all but the highest roll$/i.exec(t);
  if (cote) return bloc([{ type: "rollDie", sides: parseInt(cote[1]!, 10), count: { q: { joueursAttaques: true } }, garder: "max" }]);
  const lu = lire(point(t));
  return complet(lu) && lu.targets.length === 0 ? lu : null;
}

function quantiteDuJet(t: string): Amount | null {
  if (/^the toughness of the creature you sacrificed this way$/i.test(t)) return { q: { enduranceSacrifiee: true } };
  if (/^(?:that spell's|the total) mana value(?: of those cards)?$/i.test(t)) return { q: { mvDesCibles: true } };
  if (/^the number of creature cards in your graveyard that were put there from the battlefield this turn$/i.test(t)) return { q: { creaturesMortesCeTour: true } };
  return quantityOf(t, -1);
}

/** Lecture générale d'un jet suivi de ses issues. */
function lireIssues(texte: string, lire: Lire): SpellEffects | null {
  const coupe = couper(texte);
  if (!coupe) return null;
  const { issues } = coupe;
  let { tete } = coupe;
  // « If the result is 0 or less, discard your hand. » avant la table : une issue de plus.
  const zero = /^(.+?\.) If the result is (\d+) or less, (.+)$/i.exec(tete);
  if (zero) {
    tete = zero[1]!;
    issues.unshift({ cond: { ifRoll: { min: Number.MIN_SAFE_INTEGER, max: parseInt(zero[2]!, 10) } }, texte: zero[3]! });
  }
  const base = bloc([]);
  let phrase: string | undefined;
  const choix = /^Choose ((?:up to \w+ )?target [^.]+?)(?:\. |, then |,? and )((?:roll|flip) .+)$/i.exec(tete);
  if (choix) {
    phrase = choix[1]!;
    tete = cap(choix[2]!);
  } else {
    // « Exile all nontoken creatures you control, then roll a d20. » : ce qui précède le jet, lu seul.
    const avant = /^(.+?)(?:\. |, then )((?:roll|flip) [^.]+\.?)$/i.exec(tete);
    if (avant) {
      const lu = lireUneIssue(avant[1]!, lire);
      if (!lu) return null;
      ajouter(base, lu);
      tete = cap(avant[2]!);
    }
  }
  const jet = lireJet(tete, lire);
  if (!jet) return null;
  if (issues.length > 0 && /comes up/i.test(texte) && !/you win the flip|you lose the flip/i.test(texte)) for (const e of jet.effects) if (e.type === "flipCoin") e.pileOuFace = true;
  ajouter(base, jet);
  if (phrase) {
    // Les cibles du début : celles que lit une issue connue (« exile », « retour en main »…).
    const p = phrase.replace(/ in (your|a|an opponent's) graveyard$/i, " from $1 graveyard");
    const modeles = [`Exile ${p}.`, `Counter ${p}.`, `Return ${p} to your hand.`].map((t) => lire(t)).filter((lu) => complet(lu) && lu.targets.length > 0);
    for (const { targets } of modeles) {
      const lus = issues.map((i) => lireAvecCible(i.texte, phrase!, targets, lire));
      if (!lus.every((lu) => lu)) continue;
      base.targets.push(...targets);
      lus.forEach((lu, i) => base.effects.push(...lu!.effects.map((e) => avec(e, issues[i]!.cond))));
      return base;
    }
    return null;
  }
  for (const { cond, texte: t } of issues) {
    // Odds // Ends : « counter target instant or sorcery spell … copy that spell » : la cible de l'issue d'avant.
    const nommee = issues.map((i) => /\b(target (?:instant or sorcery spell|creature|permanent))\b/i.exec(i.texte)?.[1]).find((x) => x);
    const reprise = base.targets.length === 1 && nommee && !/\btarget\b/i.test(t.replace(/new targets/i, "")) && /\bthat (?:spell|creature|permanent)\b/i.test(t) ? lireAvecCible(t, nommee, base.targets, lire) : null;
    if (reprise) {
      base.effects.push(...reprise.effects.map((e) => avec(e, cond)));
      continue;
    }
    const lu = lireUneIssue(t, lire);
    if (!lu || lu.effects.some((e) => (["ifRoll", "ifFlip"] as const).some((k) => e[k] !== undefined))) return null;
    ajouter(base, lu, cond);
  }
  return base;
}

const ENTIERS: ((t: string, lire: Lire) => SpellEffects | null)[] = [
  // Yusri, Fortune's Flame.
  (t, lire) => {
    const m = /^Choose a number between (\d+) and (\d+)\. Flip that many coins\. (For each flip you win, [^.]+\.) For each flip you lose, ~ deals (\d+) damage to you\. If you won (\w+) flips this way, (you may cast spells from your hand) this turn without paying their mana costs$/i.exec(t);
    const gains = m && lire(m[3]!.replace(/^For each flip you win, (.+)\.$/i, "$1 for each flip you win."));
    const n = m && nombre(m[5]!);
    if (!m || !gains || !complet(gains) || !n) return null;
    return bloc([
      { type: "pieces", nombre: { entre: [parseInt(m[1]!, 10), parseInt(m[2]!, 10)] } },
      ...gains.effects,
      { type: "damage", target: "you", amount: { q: { flipsLost: true }, times: parseInt(m[4]!, 10) } },
      { type: "mainGratuite", ifFlipsWon: n },
    ]);
  },
  // Squee's Revenge.
  (t) => {
    const m = /^Choose a number\. Flip a coin that many times or until you lose a flip, whichever comes first\. If you win all the flips, draw (\w+) cards for each flip$/i.exec(t);
    const n = m && nombre(m[1]!);
    return n ? bloc([{ type: "pieces", nombre: "choix", jusquaPerdre: true }, { type: "draw", who: "you", count: { q: { flipsWon: true }, times: n }, ifTirage: { pieces: "tous" } }]) : null;
  },
  // Two-Headed Giant.
  (t, lire) => {
    const m = /^Flip two coins\. If both coins come up heads, ([^.]+)\. If both coins come up tails, ([^.]+)$/i.exec(t);
    const lus = m ? [m[1]!, m[2]!].map((x) => lire(point(x))) : [];
    if (!m || !lus.every((lu) => complet(lu) && lu.targets.length === 0)) return null;
    return bloc([{ type: "pieces", nombre: 2, pileOuFace: true }, ...lus.flatMap((lu, i) => lu.effects.map((e) => avec(e, { ifTirage: { pieces: i === 0 ? "tous" : "aucun" } as ConditionTirage })))]);
  },
  // Ral Zarek, Ral Zarek, Guest Lecturer.
  (t, lire) => {
    const m = /^Flip (\w+) coins\. (.+)$/i.exec(t);
    const n = m && nombre(m[1]!);
    if (!m || !n) return null;
    const jet: Effect = { type: "pieces", nombre: n, pileOuFace: true };
    const x: Amount = { q: { flipsWon: true } };
    if (/^Take an extra turn after this one for each coin that comes up heads$/i.test(m[2]!)) return bloc([jet, { type: "extraTurn", who: "you", count: x }]);
    if (/^Target opponent skips their next X turns, where X is the number of coins that came up heads$/i.test(m[2]!)) return bloc([jet, { type: "skipNextTurn", who: { target: 0 }, tours: x }], [playerTarget("target opponent")]);
    void lire;
    return null;
  },
  // Crazed Firecat.
  (t, lire) => {
    const m = /^Flip a coin until you lose a flip\. (Put a \S+ counter on ~) for each flip you won$/i.exec(t);
    const lu = m && lire(`${m[1]!}.`);
    const e = lu && complet(lu) && lu.effects.length === 1 ? lu.effects[0]! : undefined;
    return e ? bloc([{ type: "flipUntilLose" }, avec(e, { times: { q: { flipsWon: true } } })]) : null;
  },
  (t) => {
    const m = /^Flip a coin for each opponent you have\. For each flip you win, draw a card\. For each flip you lose, ~ deals (\d+) damage to that player$/i.exec(t);
    return m ? bloc([{ type: "tirageParAdversaire", blessures: parseInt(m[1]!, 10) }]) : null;
  },
  // Crooked Scales : tirage perdu, {3} payés : on recommence ; non payés : sa propre créature est détruite.
  (t, lire) => {
    const m = /^Flip a coin\. If you win the flip, destroy target creature an opponent controls\. If you lose the flip, (destroy target creature you control unless you pay \{\d+\}) and repeat this process$/i.exec(t);
    const adverse = m && lire("Destroy target creature an opponent controls.");
    const sauf = m && lire(point(m[1]!));
    if (!m || !adverse || !sauf || !complet(adverse) || !complet(sauf) || adverse.targets.length !== 1 || sauf.targets.length !== 1) return null;
    const base = bloc([{ type: "flipCoin" }]);
    ajouter(base, adverse, { ifFlip: "win" });
    ajouter(base, sauf, { ifFlip: "lose" });
    base.effects.push({ type: "repeatProcess", from: 0, ifFlip: "lose", ifPaid: true });
    return base;
  },
  // Goblin Lyre.
  (t, lire) => {
    const m = /^Flip a coin\. If you win the flip, (~ deals damage to target opponent or planeswalker equal to the number of creatures you control)\. If you lose the flip, ~ deals damage to you equal to the number of creatures that opponent or that planeswalker's controller controls$/i.exec(t);
    const lu = m && lire(`${m[1]!}.`);
    if (!lu || !complet(lu) || lu.targets.length !== 1) return null;
    return bloc([{ type: "flipCoin" }, ...lu.effects.map((e) => avec(e, { ifFlip: "win" as const })), { type: "blessuresSelonAdversaire", target: 0, ifFlip: "lose" }], [{ ...lu.targets[0]!, opponent: true, label: "adversaire ou planeswalker" }]);
  },
  (t) => {
    const m = /^You and target opponent each flip a coin\. ~ deals (\d+) damage to each player whose coin comes up tails\. Repeat this process until both players' coins come up heads on the same flip$/i.exec(t);
    return m ? bloc([{ type: "duelDePieces", target: 0, blessures: parseInt(m[1]!, 10) }], [playerTarget("target opponent")]) : null;
  },
  (t) => (/^Flip a coin\. If you win the flip, you gain 1 life and target opponent loses 1 life, and you decide whether to flip again\. If you lose the flip, you lose 1 life and that opponent gains 1 life, and that player decides whether to flip again\. Double the life stakes with each flip$/i.test(t) ? bloc([{ type: "jeuDeMise", target: 0 }], [playerTarget("target opponent")]) : null),
  (t) => (/^Each player flips a coin\. Each player whose coin comes up tails sacrifices a creature of their choice$/i.test(t) ? bloc([{ type: "chacunTire", filtre: creature() }]) : null),
  (t) => (/^For each blocking creature, flip a coin\. If you win the flip, prevent all combat damage that would be dealt by that creature this turn$/i.test(t) ? bloc([{ type: "chanceAuCombat" }]) : null),
  (t) => {
    const m = /^Each player rolls a d(\d+)\. If one or more opponents had the highest result, ~ can't attack those players or planeswalkers they control this combat$/i.exec(t);
    return m ? bloc([{ type: "chacunLance", faces: parseInt(m[1]!, 10) }]) : null;
  },
  // Fickle Efreet : le tirage a lieu à la fin du combat (511.2) ; l'adversaire est choisi à ce moment-là.
  (t) => {
    const m = /^(Flip a coin) at end of combat\. (If you lose the flip, an opponent gains control of ~)$/i.exec(t);
    return m ? bloc([{ type: "delayedObject", text: `flip a coin. ${m[2]!}`, step: "endCombat", of: "self" }]) : null;
  },
  // Celebr-8000.
  (t) => {
    const m = /^Roll (\w+) six-sided dice\. For each result of 1, ~ gets \+1\/\+1 until end of turn\. For each other result, it gains the indicated ability until end of turn\. If you rolled doubles, it also gains ([a-z ]+) until end of turn\. (•.+)$/i.exec(t);
    const n = m && nombre(m[1]!);
    if (!m || !n) return null;
    const capacites = Object.fromEntries([...m[3]!.matchAll(/• (\d+) — ([a-z ]+)/g)].map((x) => [parseInt(x[1]!, 10), x[2]!.trim()]));
    return bloc([{ type: "rollDie", sides: 6, count: n }, { type: "desDeCapacites", capacites, doubles: m[2]!.toLowerCase() }]);
  },
  // Strength-Testing Hammer.
  (t, lire) => {
    const m = /^(Roll a six-sided die\. That creature gets \+X\/\+0 until end of turn, where X is the result)\. Then if it has the greatest power or is tied for greatest power among creatures on the battlefield, (.+)$/i.exec(t);
    const lus = m ? [lire(`${m[1]!}.`), lire(point(m[2]!))] : [];
    if (!m || !lus.every((lu) => complet(lu) && lu.targets.length === 0)) return null;
    return bloc([...lus[0]!.effects, ...lus[1]!.effects.map((e) => avec(e, { ifTirage: { plusGrandeForce: true } as ConditionTirage }))]);
  },
  // Priority Boarding : une capacité réflexe quand la carte révélée est sous le résultat (603.12).
  (t) => (/^Reveal the top card of your library\. Whenever you reveal a card with mana value less than the result this way, you may exile it\. If you do, you may play it this turn$/i.test(t) ? bloc([{ type: "revelerSousResultat" }, { type: "reflexive", effects: bloc([{ type: "exilerRevelee" }]), revelee: true }]) : null),
  // Ancient Brass Dragon, Slight Malfunction : X est fixé quand la capacité réflexe se déclenche.
  (t, lire) => {
    const m = /^(Roll a (?:d\d+|six-sided die))\. When you do, (.+), where X is the result$/i.exec(t);
    const jet = m && lire(`${m[1]!}.`);
    if (!m || !jet || !complet(jet)) return null;
    const cartes = /^put any number of target creature cards with total mana value X or less from graveyards onto the battlefield under your control$/i.test(m[2]!);
    if (cartes) return bloc([...jet.effects, { type: "reflexive", effects: bloc([{ type: "graveyardCards", first: 0, to: "battlefield" }], [{ label: "carte de créature d'un cimetière", graveyard: { types: ["creature"], whose: "any" }, anyNumber: true, distinct: true, duResultat: "valeur" }]) }]);
    const k = /^~ deals (\d+) damage to each of up to X target creatures$/i.exec(m[2]!);
    return k ? bloc([...jet.effects, { type: "reflexive", effects: bloc([{ type: "damage", target: 0, amount: parseInt(k[1]!, 10), each: true } as Effect], [{ label: permanentLabel(creature()), permanent: creature(), anyNumber: true, distinct: true, duResultat: "nombre" }]) }]) : null;
  },
  // Breeches, the Blastmaker : « When you win the flip » / « When you lose the flip » sont des capacités réflexes, avec leurs cibles.
  (t, lire) => {
    const m = /^(You may [^.]+)\. If you do, flip a coin\. When you win the flip, (.+?)\. When you lose the flip, (.+)$/i.exec(t);
    const cout = m && lire(`${m[1]!}. If you do, draw a card.`);
    const lus = m ? [m[2]!, m[3]!].map((x) => lire(point(x))) : [];
    if (!m || !cout || !complet(cout) || cout.targets.length > 0 || cout.effects.length !== 2 || cout.effects[0]!.type !== "mayPayCost" || !lus.every(complet)) return null;
    return bloc([cout.effects[0]!, { type: "flipCoin", ifPaid: true }, ...lus.map((lu, i) => ({ type: "reflexive", effects: lu, ifPaid: true, ifFlip: i === 0 ? "win" : "lose" }) as Effect)]);
  },
  // Goblin Kaboomist : la phrase d'après commence derrière les guillemets fermants.
  (t, lire) => {
    const m = /^(Create .+? with "[^"]+\.)" Then (flip a coin\. .+)$/i.exec(t);
    const lus = m ? [lire(`${m[1]!}"`), lire(point(m[2]!))] : [];
    return m && lus.every((lu) => complet(lu) && lu.targets.length === 0) ? bloc(lus.flatMap((lu) => lu.effects)) : null;
  },
  // Frenetic Sliver.
  (t) =>
    /^If ~ is on the battlefield, flip a coin\. If you win the flip, exile ~ and return it to the battlefield under its owner's control at the beginning of the next end step\. If you lose the flip, sacrifice it$/i.test(t)
      ? bloc([{ type: "flipCoin", siEnJeu: true }, { type: "sexiler", ifFlip: "win" }, { type: "delayedAtEnd", action: "returnBattlefield", of: "exiledThisWay", ifFlip: "win" }, { type: "sacrificeSelf", ifFlip: "lose" }])
      : null,
  // Lae'zel's Acrobatics.
  (t) => {
    const m = /^Exile all nontoken creatures you control, then roll a d20\. ?\n?1—(\d+) \| Return those cards to the battlefield under their owner's control at the beginning of the next end step\. ?\n?\d+—(\d+) \| Return those cards to the battlefield under their owner's control, then exile them again\. Return those cards to the battlefield under their owner's control at the beginning of the next end step$/i.exec(t);
    if (!m) return null;
    return bloc([
      { type: "exileAll", filter: { types: ["creature"], notTypes: [], controller: "you", nontoken: true } },
      { type: "rollDie", sides: 20 },
      { type: "allerRetour", ifRoll: { min: parseInt(m[1]!, 10) + 1, max: Number.MAX_SAFE_INTEGER } },
      { type: "delayedAtEnd", action: "returnBattlefield", of: "exiledThisWay" },
    ]);
  },
  // Wand of Wonder.
  (t) => {
    const m = /^Roll a d20\. Each opponent exiles cards from the top of their library until they exile an instant or sorcery card, then shuffles the rest into their library\. You may cast up to X instant and\/or sorcery spells from among cards exiled this way without paying their mana costs\.((?:\s\d+(?:—\d+)? \| X is \w+\.?)+)$/i.exec(`${t}.`);
    if (!m) return null;
    const rangs = [...m[1]!.matchAll(/(\d+)(?:—(\d+))? \| X is (\w+)/g)].map((x) => ({ min: parseInt(x[1]!, 10), max: parseInt(x[2] ?? x[1]!, 10), n: nombre(x[3]!)! }));
    return bloc([{ type: "rollDie", sides: 20 }, { type: "exilerJusquaSort" }, ...rangs.map(({ n, ...ifRoll }) => ({ type: "castFree", from: "thisWay", filter: { types: ["instant", "sorcery"] }, any: true, max: n, ifRoll }) as unknown as Effect)]);
  },
  // Druid of the Emerald Grove : la recherche avant le jet, les cartes placées selon le résultat, puis un seul mélange.
  (t, lire) => {
    const m = /^(Search your library for up to two basic land cards) and reveal them, then roll a d20\. (\d+) or less \| Put those cards into your hand, then shuffle\. (\d+)—(\d+) \| Put one of those cards onto the battlefield tapped and the other into your hand, then shuffle\. (\d+)\+ \| Put those cards onto the battlefield tapped, then shuffle$/i.exec(t.replace(/\n/g, " "));
    const lu = m && lire(`${m[1]!} and reveal them. Put those cards into your hand, then shuffle.`);
    if (!m || !lu || !complet(lu) || lu.effects.map((e) => e.type).join() !== "topSearch,topTake,topShuffle") return null;
    const [chercher, , melanger] = lu.effects as [Effect, Effect, Effect];
    const milieu = { min: parseInt(m[3]!, 10), max: parseInt(m[4]!, 10) };
    return bloc([
      chercher,
      { type: "rollDie", sides: 20 },
      { type: "topTake", hits: true, max: 1, to: "battlefield", tapped: true, ifRoll: milieu },
      { type: "topTake", hits: true, max: "all", to: "battlefield", tapped: true, ifRoll: { min: parseInt(m[5]!, 10), max: Number.MAX_SAFE_INTEGER } },
      { type: "topTake", hits: true, max: "all", to: "hand", ifRoll: { min: Number.MIN_SAFE_INTEGER, max: milieu.max } },
      melanger,
    ]);
  },
  // Maddening Hex, Farideh : une phrase connue, puis la suite.
  (t, lire) => {
    const m = /^(.+)\. Then attach ~ to another one of your opponents chosen at random$/i.exec(t);
    const lu = m && lire(`${m[1]!}.`);
    return lu && complet(lu) ? { ...lu, effects: [...lu.effects, { type: "attacherAuHasard" }] } : null;
  },
  (t, lire) => suiteConditionnelle(t, lire, /^(.+?)\. If any of those results was (\d+) or higher, (.+)$/i, (n) => ({ ifTirage: { desEvenement: n } })),
  (t, lire) => suiteConditionnelle(t, lire, /^(.+)\. If the roll was (\d+) or higher, (.+)$/i, (n) => ({ ifEventAmount: { min: n } })),
  // Sword of Hours.
  (t, lire) => {
    const m = /^(Roll a (?:d\d+|six-sided die))\. If the result is greater than the damage dealt or the result is (\d+), (.+)$/i.exec(t);
    const lus = m ? [lire(`${m[1]!}.`), lire(point(m[3]!))] : [];
    if (!m || !lus.every((lu) => complet(lu) && lu.targets.length === 0)) return null;
    return bloc([...lus[0]!.effects, ...lus[1]!.effects.map((e) => avec(e, { ifTirage: { resultatPlusQue: { q: { eventAmount: true } }, ou: parseInt(m[2]!, 10) } as ConditionTirage }))]);
  },
  // Clowning Around.
  (t, lire) => {
    const m = /^(.+?), then (roll a six-sided die)\. If the result is equal to or less than (the number of [^,]+), (.+)$/i.exec(t);
    const lus = m ? [lire(point(m[1]!)), lire(point(m[2]!)), lire(point(m[4]!))] : [];
    const q = m && quantityOf(m[3]!, -1);
    if (!m || !q || !lus.every((lu) => complet(lu) && lu.targets.length === 0)) return null;
    return bloc([...lus[0]!.effects, ...lus[1]!.effects, ...lus[2]!.effects.map((e) => avec(e, { ifTirage: { resultatAuPlus: q } as ConditionTirage }))]);
  },
  // Attempted Murder.
  (t, lire) => {
    const m = /^Choose (target creature)\. (Roll X six-sided dice)\. (Put two -1\/-1 counters on) that creature (for each even result)\. (Create .+ for each odd result)$/i.exec(t);
    const lu = m && lire(`${m[3]!} ${m[1]!} ${m[4]!}. ${m[5]!}.`);
    return lu && complet(lu) ? { ...lu, effects: [{ type: "rollDie", sides: 6, count: "X" }, ...lu.effects] } : null;
  },
  // Ebony Fly.
  (t) => {
    const m = /^Roll a d(\d+)\. Until end of turn, you may have ~ become an X\/X ([A-Z]\w+) artifact creature with ([a-z ]+), where X is the result$/i.exec(t);
    return m ? bloc([{ type: "rollDie", sides: parseInt(m[1]!, 10) }, { type: "peut" }, { type: "animate", self: true, power: 0, toughness: 0, ptX: true, ptFrom: { q: { dieRoll: true } }, keywords: [m[3]!], types: ["Artifact"], subtypes: [m[2]!], ifPaid: true }]) : null;
  },
];

/** « A. If …, B. » : A lu seul (éventuellement avec d'autres suites), B sous la condition. */
function suiteConditionnelle(t: string, lire: Lire, re: RegExp, cond: (n: number) => Partial<Effect>): SpellEffects | null {
  const m = re.exec(t);
  const lus = m ? [lire(point(m[1]!)), lire(point(m[3]!))] : [];
  if (!m || !lus.every((lu) => complet(lu) && lu.targets.length === 0)) return null;
  return bloc([...lus[0]!.effects, ...lus[1]!.effects.map((e) => avec(e, cond(parseInt(m[2]!, 10))))]);
}

/** Dernier recours de `parseSpellEffects` sur le texte entier. */
export function relireTirages(brut: string, nom: string, lire: Lire): SpellEffects | null {
  const texte = selfToTilde(brut, nom);
  if (!/\b(?:roll(?:s|ed)?|flips?|dice|die|coins?|results?|random|those cards from your graveyard|put there from the battlefield)\b|permanent other than ~/i.test(texte)) return null;
  const n = normaliser(texte.trim());
  let t = n;
  for (const [de, vers] of REECRITURES) t = typeof vers === "string" ? t.replace(de, vers) : t.replace(de, vers as (s: string, ...a: string[]) => string);
  for (const candidat of [...new Set([t, n])]) {
    const plat = candidat.replace(/\s*\n\s*/g, " ").replace(/\.$/, "");
    for (const regle of ENTIERS) {
      const lu = regle(plat, lire);
      if (lu) return lu;
    }
    const issues = lireIssues(candidat.replace(/\s*\n\s*/g, " "), lire);
    if (issues) return issues;
  }
  if (t === texte.trim()) return null;
  const lu = lire(t);
  return complet(lu) ? lu : null;
}

/** La phrase d'après, sans son point. */
const suivante = (c: Lecture): string => (c.sentences[c.index + 1] ?? "").trim().replace(/\.$/, "");
const absorber = (c: Lecture): void => void c.followUps.push(new RegExp(`^${suivante(c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));

/** Chaque règle rend les effets de la phrase, ou `null`. */
const PHRASES: ((s: string, c: Lecture) => Effect[] | null)[] = [
  (s, c) => {
    const m = /^(target creature) has base toughness (\d+) until end of turn$/i.exec(s);
    return m ? [{ type: "baseEndurance", target: c.target({ label: permanentLabel(creature()), permanent: creature() }), toughness: parseInt(m[2]!, 10) }] : null;
  },
  (s) => (/^scry X$/i.test(s) ? [{ type: "scry", count: 0, countOf: "X" }] : null),
  (s, c) => {
    if (!/^remove ~ from combat and it can't block this turn$/i.test(s) || !/^creatures it was blocking that had become blocked by only (?:~|this creature) this combat become unblocked$/i.test(suivante(c))) return null;
    absorber(c);
    return [{ type: "quitteBlocage" }];
  },
  (s) => (/^remove ~ from combat and tap it$/i.test(s) ? [{ type: "removeEventFromCombat", soi: true }, { type: "tapSelf" } as Effect] : null),
  (s, c) => {
    const m = /^~ deals (\d+) damage to each creature not chosen this way$/i.exec(suivante(c));
    if (!/^you may choose a creature$/i.test(s) || !m) return null;
    absorber(c);
    return [{ type: "degatsSaufChoisie", amount: parseInt(m[1]!, 10) }];
  },
  (s) => {
    const m = /^return up to X cards from among cards exiled with ~ to their owners' hands, where X is the result$/i.exec(s);
    return m ? [{ type: "liees", vers: "hand", nombre: { q: { dieRoll: true } }, jusqua: true }] : null;
  },
  (s) => (/^sacrifice ~ and return a card exiled with it at random to its owner's hand$/i.test(s) ? [{ type: "sacrificeSelf" }, { type: "liees", vers: "hand", nombre: 1, hasard: true }] : null),
  (s, c) => {
    const avant = c.result.effects.at(-1);
    const m = /^if it's an? (creature|artifact|land) card, (draw a card|you gain \d+ life)$/i.exec(s);
    const lu = m && avant?.type === "exileGraveyardCard" ? c.readAlone(cap(m[2]!)) : null;
    return m && lu && avant?.type === "exileGraveyardCard" && typeof avant.target === "number" ? lu.effects.map((e) => avec(e, { ifTargetType: { target: avant.target as number, type: cap(m[1]!) } })) : null;
  },
  // Invert Polarity (« gain control of target spell », après remplacement du pronom).
  (s, c) => {
    if (!/^gain control of target spell and (?:you may )?choose new targets for it$/i.test(s)) return null;
    return [{ type: "controlerSort", target: c.target({ label: "sort", spell: { types: [], notTypes: [] } }) }];
  },
  (s) => {
    const m = /^return a card at random from your graveyard to your hand$/i.exec(s);
    return m ? [{ type: "returnRandomFromGraveyard", filter: { types: [], whose: "you" }, to: "hand" }] : null;
  },
  (s, c) => {
    if (!/^put a creature card from any graveyard onto the battlefield under your control$/i.test(s)) return null;
    const m = /^when that creature dies, (its owner loses the game)$/i.exec(suivante(c));
    if (m) absorber(c);
    return [{ type: "poserDunCimetiere", ...(m ? { retarde: `When ~ dies, ${m[1]!}.` } : {}) }];
  },
  (s) => (/^its owner loses the game$/i.test(s) ? [{ type: "proprietairePerd" }] : null),
  (s, c) => {
    const m = /^that player sacrifices an? (.+?) of their choice$/i.exec(suivante(c));
    const filtre = /^choose an opponent$/i.test(s) && m ? parsePermanentFilter(m[1]!) : null;
    if (!filtre) return null;
    absorber(c);
    return [{ type: "adversaireSacrifie", filtre }];
  },
  (s) => (/^you may put a land card from among those cards onto the battlefield$/i.test(s) ? [{ type: "poserExilees", mot: "land", peut: true }] : null),
  (s) => (/^(?:then )?put a \+1\/\+1 counter on it for each creature card among those cards$/i.test(s) ? [{ type: "marqueursParExilee", mot: "creature" }] : null),
  (s) => (/^put all permanent cards exiled with ~ onto the battlefield$/i.test(s) ? [{ type: "poserExilees", mot: "permanent", liees: true }] : null),
  (s) => {
    const m = /^return (a|up to (\w+)) creature cards? put into (?:a graveyard|graveyards) this way to the battlefield under your control$/i.exec(s);
    const n = m && (m[2] ? nombre(m[2]) : 1);
    return m && n ? [{ type: "reprendreSacrifiees", nombre: n, ...(m[2] ? { jusqua: true as const } : {}) }] : null;
  },
  (s, c) => (/^the next time target player would roll one or more dice this turn, instead they roll that many dice plus one and you choose one of those rolls to ignore$/i.test(s) ? [{ type: "deEnPlus", target: c.target(playerTarget("target player")) }] : null),
  (s) => {
    const m = /^roll (\w+) six-sided dice and store those results on (?:it|~)$/i.exec(s);
    const n = m && nombre(m[1]!);
    return n ? [{ type: "garderDes", nombre: n, faces: 6 }] : null;
  },
  (s) => (/^(?:you may )?reroll any number of (?:~|this creature)'s stored results$/i.test(s) ? [{ type: "relancerDesGardes" }] : null),
  // Gale's Redirection : la permission dure tant que la carte reste exilée.
  (s) => {
    const m = /^you may cast (?:the exiled|that) card( without paying its mana cost)? for as long as it remains exiled(, and you may spend mana as though it were mana of any color to cast that spell)?$/i.exec(s);
    return m ? [{ type: "permissionExil", from: "thisWay", castOnly: true, until: "exiled", ...(m[1] ? { free: true } : {}), ...(m[2] ? { anyColor: true } : {}) }] : null;
  },
  (s) => {
    const m = /^~ deals damage equal to its power to (you|defending player)$/i.exec(s);
    const force: Amount = { q: { stat: "power", of: "self" } };
    return m ? [/^you$/i.test(m[1]!) ? { type: "damage", target: "you", amount: force } : { type: "damageGroup", amount: force, permanents: [], players: "defending" }] : null;
  },
  (s) => {
    const m = /^put a number of (\S+) counters on ~ equal to the result$/i.exec(s);
    return m ? [{ type: "counterSelf", kind: m[1]!.toLowerCase(), count: 1, times: { q: { eventAmount: true } } }] : null;
  },
  (s) => (/^you gain life equal to their total mana value$/i.test(s) ? [{ type: "life", who: "you", amount: { q: { mvDesCibles: true } } }] : null),
  (s, c) => {
    const m = /^~ deals (\d+) damage to any target of an opponent's choice$/i.exec(s);
    return m ? [{ type: "damage", amount: parseInt(m[1]!, 10), target: c.target({ label: "n'importe quelle cible (au choix d'un adversaire)", player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [] }, parAdversaire: true }) }] : null;
  },
  (s) => (/^return ~ to your hand$/i.test(s) ? [{ type: "returnSelf" }] : null),
  (s) => (/^turn ~ face down$/i.test(s) ? [{ type: "seRetourne" }] : null),
  (s) => (/^put (?:~|this card)(?: from your graveyard)? on top of your library$/i.test(s) ? [{ type: "seRemettreDessus" }] : null),
  (s) => (/^return (?:~|this card) to the battlefield tapped$/i.test(s) ? [{ type: "returnSelfToBattlefield", faceChoice: false, tapped: true } as Effect] : null),
];

export const lireTirages: Lecteur = (c) => {
  if (/•/.test(c.s)) return false;
  for (const regle of PHRASES) {
    const cibles = c.result.targets.length;
    const effets = regle(c.s, c);
    if (effets) {
      c.result.effects.push(...effets);
      return true;
    }
    c.result.targets.length = cibles;
  }
  return false;
};
