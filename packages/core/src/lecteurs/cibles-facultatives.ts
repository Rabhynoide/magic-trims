/**
 * Cibles facultatives (« up to one target … », 115.1, 601.2c), lues en dernier recours sur le texte entier
 *
 * `relireFacultatives` (appelé par `parseSpellEffects` après `relireNoms`) ne change jamais une lecture existante :
 *   - `REECRITURES` : la même phrase dite autrement (« put A on target X and B on up to one target Y » = deux phrases) ;
 *   - `auSingulierFacultatif` : « up to one target X » relu « target X » par tous les lecteurs habituels, puis l'emplacement de ce mot « target »
 *     devient facultatif (`TargetSpec.upTo`) ; laissé vide, les effets qui le visent ne font rien et les autres ont lieu (608.2b).
 *   - `lireFacultatives` (dernier recours d'une phrase) : conditions sur la cible (« If it was a token, … », « Otherwise, … »), transformation, morsures, exigence
 *     de blocage, dessus ou dessous de la bibliothèque, « put a counter on either of them », retour des cartes exilées.
 * « up to three target … », « up to that many target … » : `cibles-en-nombre.ts`.
 */
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { counterKind, parseToken } from "../effects-helpers.js";
import { knownKeyword } from "../effects-support.js";
import { graveyardLabel, parseGraveyardTarget, type Effect, type SpellEffects, type TargetSpec } from "../effects-types.js";
import { isCreatureSubtype } from "../statics-couts.js";
import { keywordList, NUMBER_WORDS, selfToTilde } from "../text.js";
import type { Lecture } from "./contexte.js";

type Lire = (texte: string) => SpellEffects;

const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && lu.effects.length > 0 && !lu.modes;
const RE_UN = /\bup to one (other |another )?target\b/gi;
/** Le texte sans ce qui est entre guillemets (capacités données) : leurs cibles ne sont pas celles du sort. */
const sansGuillemets = (t: string): string => t.replace(/"[^"]*"/g, '""');

/** La spécification peut-elle venir de ce groupe nominal (« Equipment you control », « creature card from your graveyard ») ? Garde-fou sur l'ordre des cibles. */
function convient(spec: TargetSpec, nom: string): boolean {
  if (/^(?:player|opponent)\b/i.test(nom)) return !!spec.player;
  if (/^[^.,]*?\bcards?\b/i.test(nom)) return !!spec.graveyard || /exile/i.test(nom);
  if (/^[^.,]*?\bspell\b/i.test(nom)) return !!spec.spell;
  const mot = /\b(creature|artifact|enchantment|land|planeswalker|battle|permanent|Equipment|Aura|Vehicle|token)\b/i.exec(nom)?.[1]?.toLowerCase();
  return !!spec.permanent && (!mot || mot === "permanent" || JSON.stringify(spec).toLowerCase().includes(mot));
}

/** « up to one target X » relu « target X », puis rendu facultatif. */
function auSingulierFacultatif(t: string, lire: Lire): SpellEffects | null {
  if (/•/.test(t)) return null;
  const nu = sansGuillemets(t);
  const mots = [...nu.matchAll(/\b(up to one (?:other |another )?)?targets?\b ?([^.]*)/gi)];
  // Tous les mots « target », même plusieurs dans la même phrase.
  const tous = [...nu.matchAll(/\b(up to one (?:other |another )?)?target\b ?/gi)].map((m) => ({ facultatif: !!m[1], nom: nu.slice(m.index + m[0].length).split(/[.]/)[0]! }));
  if (mots.length === 0 || !tous.some((m) => m.facultatif)) return null;
  const lu = lire(t.replace(RE_UN, (_, autre?: string) => `${autre ? "another " : ""}target`));
  if (!complet(lu) || lu.targets.length !== tous.length || !lu.targets.every((s, i) => convient(s, tous[i]!.nom))) return null;
  if (lu.targets.some((s, i) => tous[i]!.facultatif && (s.anyNumber || s.perOpponent || s.perPlayer || s.choice))) return null;
  return { ...lu, targets: lu.targets.map((s, i) => (tous[i]!.facultatif ? { ...s, upTo: true } : s)) };
}

type Reecriture = [RegExp, string | ((...a: string[]) => string)];

/** Les couleurs d'un « For each color, … » (105.1). */
const CINQ = ["white", "blue", "black", "red", "green"];
const RE_MARQUEURS = "(?:an?|one|two|three|four|X) \\S+ counters? on";

/** Une même action sur plusieurs groupes de cibles, redite une phrase par groupe ; tout a lieu en même temps (608.2c : l'ordre ne se voit pas, `suite` est ôté). */
const SEPARATIONS: Reecriture[] = [
  // Relic Crush, Kiora, Nissa, Genesis Mage.
  [/^(untap|destroy|exile|tap) ((?:up to (?:one|two) )?target [^.,]+?) and (up to (?:one|two) (?:other )?target [^.,]+)\.(?= |\n|$)/i, "$1 $2. $1 $3."],
  // River Heralds' Boon, Drillworks Mole, Jean-Luc Picard.
  [new RegExp(`^put (${RE_MARQUEURS} [^.,]+?) and (${RE_MARQUEURS} up to one (?:other )?target [^.,]+)\\.(?= |\\n|$)`, "i"), "Put $1. Put $2."],
  // Rise from the Wreck.
  [/^return ((?:up to one target [^.,]+, )+)and up to one target ([^.,]+?) from your graveyard to your hand\.(?= |\n|$)/i, (_, liste, dernier) => [...liste.split(", ").filter(Boolean), `up to one target ${dernier}`].map((x) => `Return ${x} from your graveyard to your hand.`).join(" ")],
  // Rogues' Gallery, All Suns' Dawn.
  [/^for each color, return up to one target (creature )?card of that color from your graveyard to your hand\./i, (_, creature?) => CINQ.map((k) => `Return up to one target ${k} ${creature ?? ""}card from your graveyard to your hand.`).join(" ")],
  // Volatile Arsonist.
  [/^(~|it) deals (\d+) damage to each of up to one target creature, up to one target player, and\/or up to one target planeswalker\.(?= |\n|$)/i, "~ deals $2 damage to up to one target creature. ~ deals $2 damage to up to one target player. ~ deals $2 damage to up to one target planeswalker."],
  // Invasion of Regatha, Dragonspark Reactor.
  [/^(?:~|it) deals (\d+) damage to ([^.,]+?) and (\d+) damage to up to one target creature\.(?= |\n|$)/i, "~ deals $1 damage to $2. ~ deals $3 damage to up to one target creature."],
  [/^(?:~|it) deals damage equal to ([^.,]+?) to (target [^.,]+?) and that much damage to up to one target creature\.(?= |\n|$)/i, "~ deals damage equal to $1 to $2. ~ deals damage equal to $1 to up to one target creature."],
  // Arm the Cathars.
  [/^until end of turn, (target creature gets [^,]+), (up to one other target creature gets [^,]+), and (up to one other target creature gets [^,.]+)\.(?= |\n|$)/i, "$1 until end of turn. $2 until end of turn. $3 until end of turn."],
  // Razorgrass Invoker.
  [/^(?:~|this creature) and (up to one other target creature) each get (\+\d+\/\+\d+) until end of turn\.(?= |\n|$)/i, "~ gets $2 until end of turn. $1 gets $2 until end of turn."],
  // Dragon Turtle (« they » : la source et la cible).
  [/^tap (?:it|~) and (up to one target [^.,]+)\. they don't untap during their controllers' next untap steps\.(?= |\n|$)/i, "Tap ~. ~ doesn't untap during your next untap step. Tap $1. That creature doesn't untap during its controller's next untap step."],
];

/** La même phrase dite sous la forme que les lecteurs connaissent. */
const REECRITURES: Reecriture[] = [
  [/\b(?:he|she) fights\b/gi, "~ fights"],
  // Aurelia, Exemplar of Justice.
  [/\bchoose (up to one target [^.]+)\. until end of turn, that creature gets ([^,]+), gains (\w+) if it's (\w+), and gains (\w+) if it's (\w+)\./i, "$1 gets $2 until end of turn. If it's $4, it gains $3 until end of turn. If it's $6, it gains $5 until end of turn."],
  // Heroic Feast, Clay Champion.
  [/\bchoose (up to (?:one|two|three|that many) (?:other )?target [^.]+)\. ([^.]*?\bon each of )them\./i, "$2$1."],
  // Samwise the Stouthearted.
  [/\bchoose (up to one target [^.]+? card) in your graveyard( that was put there from the battlefield this turn)?\. return it to your hand\./i, "Return $1 in your graveyard$2 to your hand."],
  // Chandra, Spark Hunter.
  [/\bchoose (up to one target [^.]+)\. until end of turn, it becomes ([^.]+)\./i, "$1 becomes $2 until end of turn."],
  // Tolarian Contempt.
  [/\bfor each opponent, choose (up to one target [^.]+?) they control( with [^.]+)?\. that creature's owner puts it on\b/i, "For each opponent, the owner of $1 that player controls$2 puts it on"],
  // Mega Flare.
  [/\bfor each opponent, choose (up to one target creature that player controls)\. (~ deals [^.]+? to )each of the chosen creatures\./i, "For each opponent, $2$1."],
  // Winterthorn Blessing.
  [/(\btarget [^.,]+), and that creature (doesn't untap)\b/i, "$1. That creature $2"],
  // Corpse Appraiser : la seule carte que l'effet peut exiler est sa cible.
  [/\bif a card is put into exile this way, /i, "If you do, "],
  // Lizard, Connors's Curse.
  [/\bloses all abilities and becomes (an? \w+ [A-Z]\w+) creature with (base power and toughness \d+\/\d+)/, "becomes $1 with $2 and loses all abilities"],
  // Kenku Artificer : les marqueurs et la nouvelle nature arrivent dans la même résolution.
  [/\bput (\w+ \+1\/\+1 counters) on (up to one target [^.]+)\. that artifact becomes (an? [^.]+)\./i, "$2 becomes $3. Put $1 on it."],
  // Betor, Ancestor's Voice.
  [/\bput a number of (\S+) counters on (up to one (?:other )?target [^.]+?) equal to ([^.]+)\./i, "Put a number of $1 counters equal to $3 on $2."],
  // Absolving Lammasu.
  [/^(you gain \d+ life) and (suspect up to one target )/i, "$1. $2"],
  // Subtlety.
  [/\bchoose (up to one target )creature spell or planeswalker spell\. its owner puts it on\b/i, "The owner of $1creature or planeswalker spell puts it on"],
  // Quarantine Field.
  [/\bfor each (\w+ counter) on it, exile up to one target ([^.]+?permanent)( [^.]+?)? until ~ leaves the battlefield/i, (_, k, nom, suite = "") => `Exile up to X target ${nom}s${suite} until ~ leaves the battlefield, where X is the number of ${k}s on ~`],
  // Shark Shredder.
  [/\bonto the battlefield under your control\. it enters tapped and attacking that player\./i, "onto the battlefield tapped and attacking under your control."],
];

const appliquer = (t: string, table: Reecriture[]): string => table.reduce((x, [re, par]) => x.replace(re, par as string), t);

export function relireFacultatives(texte: string, cardName: string, lire: Lire): SpellEffects | null {
  const t = selfToTilde(texte, cardName).trim();
  if (!/\bup to (?:one|two|three|four|five|six|seven|eight|nine|ten|x|that many) (?:other |another )?target/i.test(sansGuillemets(t))) return null;
  const separe = appliquer(t, SEPARATIONS);
  if (separe !== t) {
    const lu = lire(separe);
    if (complet(lu)) {
      for (const e of lu.effects) delete (e as { suite?: boolean }).suite;
      return lu;
    }
  }
  // Lizard, Connors's Curse : le type de créature donné porte le nom de la carte.
  const reecrit = appliquer(t.replace(/\bbecomes (an? \w+) ~ creature\b/, (_, d: string) => `becomes ${d} ${cardName.split(",")[0]!} creature`), REECRITURES);
  if (reecrit !== t) {
    const lu = lire(reecrit);
    if (complet(lu)) return lu;
  }
  return auSingulierFacultatif(reecrit, lire);
}

/** Le corps d'un déclencheur dont le paiement est réflexe (603.12), redit sous la forme lue par `triggers-corps.ts` ; `null` : rien à redire. */
export function redireCorps(corps: string): string | null {
  const dit = corps
    // Loamcrafter Faun : zéro carte défaussée, pas de capacité réflexe.
    .replace(/^you may discard one or more (\w+ )?cards\. when you do, /i, (_, k: string = "") => `you may discard any number of ${k}cards. When you do, `)
    // Swashbuckler Extraordinaire, Campsite Cuisine.
    .replace(/^you may sacrifice one or more (\w+)\. when you do, /i, "sacrifice any number of $1. When you sacrifice one or more $1 this way, ")
    .replace(/^you may sacrifice X (\w+)\. when you do, up to X target /i, "sacrifice any number of $1. When you sacrifice one or more $1 this way, up to that many target ");
  return dit === corps ? null : dit;
}

type Lu = { targets: TargetSpec[]; effects: Effect[] };
type Condition = NonNullable<Effect["ifTargetIs"]>;
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** « it was a Soldier », « you controlled that creature » : une condition sur la cible n° `target`, telle qu'elle est ou était (608.2c, 608.2h). */
function conditionSurCible(texte: string, target: number): Condition | null {
  let m: RegExpExecArray | null;
  const LA = "(?:it|that (?:creature|permanent))";
  if (new RegExp(`^(?:you controlled ${LA})$`, "i").test(texte)) return { target, controlee: true };
  if ((m = new RegExp(`^(you control|an opponent controls) ${LA}$`, "i").exec(texte))) return { target, filtre: { types: [], notTypes: [], controller: /^you/i.test(m[1]!) ? "you" : "opponent" } };
  if (new RegExp(`^${LA} was a token$`, "i").test(texte)) return { target, jeton: true };
  if (new RegExp(`^${LA} wasn't dealt damage this turn$`, "i").test(texte)) return { target, intacte: true };
  if (new RegExp(`^(?:it's|${LA} is) suspected$`, "i").test(texte)) return { target, filtre: { types: [], notTypes: [], status: "suspected" } };
  if ((m = new RegExp(`^${LA} was an? ([A-Z][a-z]+)$`).exec(cap(texte).replace(/^It/, "it").replace(/^That/, "that"))) && isCreatureSubtype(m[1]!)) return { target, subtype: m[1]! };
  return null;
}

/** Phrases que rien d'autre ne lit, sur la ou les cibles déjà choisies (dernier recours de `parseSpellEffects`, après `lireNoms`). */
export function lireFacultatives(c: Lecture, phrase: string, lire: (texte: string) => Lu | null): boolean {
  const { result, target } = c;
  if (/["•]/.test(phrase)) return false;
  let m: RegExpExecArray | null;
  const viser = (nom: string, plus: Partial<TargetSpec> = {}): number | null => {
    const permanent = parsePermanentFilter(nom);
    return permanent ? target({ label: permanentLabel(permanent), permanent, ...plus }) : null;
  };
  const facultatif = (un?: string, autre?: string): Partial<TargetSpec> => ({ ...(un ? { upTo: true } : {}), ...(autre ? { another: true } : {}) });
  const rang = result.targets.length - 1;
  const derniere = result.targets[rang];
  const avant = result.effects.at(-1);
  const UN = "(up to one )?(other |another )?target";

  // « If you controlled it, investigate. », « If it was a token, draw a card. », « If you do, … » après un renvoi facultatif, « Otherwise, suspect it. »
  if (rang >= 0 && derniere!.permanent && !derniere!.anyNumber && !derniere!.perOpponent) {
    let cond: Condition | null = null;
    let suite = "";
    if ((m = /^(?:then )?if (.+?), (.+)$/i.exec(phrase))) {
      cond = /^you do$/i.test(m[1]!) ? (avant && (avant.type === "bounce" || avant.type === "exile") && avant.target === rang ? { target: rang, partie: true } : null) : conditionSurCible(m[1]!, rang);
      suite = m[2]!;
    } else if ((m = /^otherwise, (.+)$/i.exec(phrase)) && avant?.ifTargetIs && !avant.ifTargetIs.not && avant.ifTargetIs.target === rang) {
      cond = { ...avant.ifTargetIs, not: true };
      suite = m[1]!;
    }
    // « exile it » : la cible, jamais l'objet de l'événement d'un déclencheur (« Whenever Agrus Kos enters or attacks »).
    const verbe = /^(exile|destroy|tap|untap) (?:it|that (?:creature|permanent))$/i.exec(suite)?.[1]?.toLowerCase() as "exile" | "destroy" | "tap" | "untap" | undefined;
    const lu: Lu | null = !cond ? null : verbe ? { targets: result.targets.slice(), effects: [{ type: verbe === "untap" ? ("untapTarget" as const) : verbe, target: rang }] } : lire(cap(suite));
    if (lu && !/event/i.test(JSON.stringify(lu.effects)) && lu.effects.every((e) => !e.ifTargetIs)) {
      result.targets.push(...lu.targets.slice(result.targets.length));
      const effets = lu.effects.map((e) => ({ ...e, ifTargetIs: cond! }));
      result.effects.push(...effets);
      return true;
    }
  }
  // Demonic Junker.
  if ((m = /^if an? (creature|permanent) you controlled was destroyed this way, (.+)$/i.exec(phrase)) && avant?.type === "exileTargets" && avant.destroy) {
    const lu = lire(cap(m[2]!));
    if (!lu) return false;
    result.targets.push(...lu.targets.slice(result.targets.length));
    result.effects.push(...lu.effects.map((e) => ({ ...e, ifThisWay: { from: "battlefield" as const, destroyed: true, controlled: true, ...(/^creature$/i.test(m![1]!) ? { types: ["creature"] } : {}) } })));
    return true;
  }
  // Soul of Emancipation : « For each of those permanents, its controller creates … ».
  if ((m = /^for each of those (?:permanents|creatures), its controller creates an? (.+)$/i.exec(phrase)) && derniere?.anyNumber && avant?.type === "destroy" && avant.fromIndex && avant.target === rang) {
    const jeton = parseToken(m[1]!);
    if (!jeton) return false;
    result.effects.splice(-1, 1, { type: "exileTargets", first: rang, draw: false, destroy: true, tokenForController: jeton, jetonToujours: true });
    return true;
  }
  // Protector of the Wastes.
  if ((m = /^(.+ up to (?:two|three|four) target .+?) controlled by different players$/i.exec(phrase))) {
    const lu = lire(cap(m[1]!));
    const nouvelles = lu?.targets.slice(result.targets.length) ?? [];
    if (!lu || nouvelles.length === 0 || !nouvelles.every((t) => t.permanent)) return false;
    result.targets.push(...nouvelles.map((t) => ({ ...t, differentControllers: true })));
    result.effects.push(...lu.effects);
    return true;
  }
  // Absolving Lammasu.
  if (/^all suspected creatures are no longer suspected$/i.test(phrase)) {
    result.effects.push({ type: "plusSuspectees" });
    return true;
  }
  // Invert.
  if ((m = /^switch the power and toughness of (?:each of up to (two|three) target creatures|target creature) until end of turn$/i.exec(phrase))) {
    for (let i = 0; i < (m[1] ? NUMBER_WORDS[m[1].toLowerCase()]! : 1); i++) result.effects.push({ type: "switchPT", target: viser("creature", m[1] ? { upTo: true, distinct: true } : {})! });
    return true;
  }
  // Samwise the Stouthearted.
  if ((m = /^return (up to one )?(target .+? card in your graveyard that was put there from the battlefield this turn) to your hand$/i.exec(phrase))) {
    const graveyard = parseGraveyardTarget(m[2]!);
    if (!graveyard) return false;
    result.effects.push({ type: "fromGraveyard", target: target({ label: graveyardLabel(graveyard), graveyard, ...facultatif(m[1]) }), to: "hand" });
    return true;
  }
  // Push // Pull.
  if ((m = /^put up to (two|three|four) target (.+?) cards from a single graveyard onto the battlefield under your control$/i.exec(phrase))) {
    const graveyard = parseGraveyardTarget(`target ${m[2]!} card from a graveyard`);
    if (!graveyard) return false;
    result.effects.push({ type: "graveyardCards", first: target({ label: graveyardLabel(graveyard), graveyard, anyNumber: true, max: NUMBER_WORDS[m[1]!.toLowerCase()]!, singleGraveyard: true }), to: "battlefield" });
    return true;
  }
  // Abigale : « Put a flying counter, a first strike counter, and a lifelink counter on that creature. »
  if ((m = /^put ((?:an? [a-z ]+ counter, )+)and (an? [a-z ]+ counter) on (that creature|it|target creature)$/i.exec(phrase)) && (rang >= 0 || /^target/i.test(m[3]!))) {
    const sortes = [...m[1]!.split(", ").filter(Boolean), m[2]!].map((x) => counterKind(x.replace(/^an? | counter$/gi, "")));
    const t = /^target/i.test(m[3]!) ? viser("creature")! : rang;
    if (!result.targets[t]?.permanent) return false;
    result.effects.push(...sortes.map((kind) => ({ type: "counterTarget" as const, target: t, kind, count: 1 })));
    return true;
  }
  // Blow Your House Down : « Up to three target creatures can't block this turn. Destroy any of them that are Walls. »
  if ((m = /^destroy any of them that are ([A-Z][a-z]+?)s$/.exec(cap(phrase).replace(/^Destroy/, "destroy"))) && isCreatureSubtype(m[1]!)) {
    const premier = premierDuGroupe(result.effects, result.targets);
    if (premier === null || derniere?.anyNumber) return false;
    for (let i = premier; i <= rang; i++) result.effects.push({ type: "destroy", target: i, ifTargetIs: { target: i, subtype: m[1]! } });
    return true;
  }
  // Waxing Moon, Attentive Skywarden.
  if ((m = new RegExp(`^transform ${UN} (.+)$`, "i").exec(phrase))) {
    const t = viser(m[3]!, facultatif(m[1], m[2]));
    if (t === null) return false;
    result.effects.push({ type: "transformerCible", target: t });
    return true;
  }
  // Call of the Death-Dweller, Aerith Rescue Mission, Wicked Slumber.
  if ((m = /^(?:then )?put an? (\S+) counter on (?:one|either) of them$/i.exec(phrase)) && (rang > 0 || derniere?.anyNumber)) {
    const premiere = avant && "target" in avant && typeof avant.target === "number" ? premierDuGroupe(result.effects, result.targets) : avant?.type === "graveyardCards" ? avant.first : avant?.type === "marqueurSurUneDesCibles" ? avant.from : null;
    if (premiere === null) return false;
    result.effects.push({ type: "marqueurSurUneDesCibles", from: premiere, kind: counterKind(m[1]!), count: 1 });
    return true;
  }
  // Friendly Rivalry : une morsure par créature (701.14 ne s'applique pas : ce n'est pas un combat).
  if ((m = /^target (.+?) and (up to one )?other target (.+?) each deal damage equal to their power to target (.+)$/i.exec(phrase))) {
    const [a, b, v] = [m[1]!, m[3]!, m[4]!].map((x) => parsePermanentFilter(x));
    if (!a || !b || !v) return false;
    const rangs = [viser(m[1]!)!, viser(m[3]!, { another: true, ...(m[2] ? { upTo: true } : {}) })!];
    const victime = viser(m[4]!)!;
    result.effects.push(...rangs.map((x) => ({ type: "bite" as const, a: x, b: victime })));
    return true;
  }
  // Impetuous Devils (la source attaque) ; Monstrous Step (la cible d'avant) : exigence de blocage (509.1c).
  if ((m = new RegExp(`^${UN} (.+?) blocks (it|~) this (turn|combat) if able$`, "i").exec(phrase))) {
    const attaquant = m[4] === "it" && rang >= 0 ? rang : undefined;
    const t = viser(m[3]!, facultatif(m[1], m[2]));
    if (t === null) return false;
    result.effects.push({ type: "forceBlock", target: t, ...(attaquant !== undefined ? { attaquant } : {}), ...(/^combat$/i.test(m[5]!) ? { ceCombat: true as const } : {}) });
    return true;
  }
  // Plan for All Outcomes ; Subtlety (un sort) ; Tolarian Contempt (une cible par adversaire).
  if ((m = new RegExp(`^(for each opponent, )?the owner of ${UN} (.+?) puts it on their choice of the top or bottom of their library$`, "i").exec(phrase))) {
    const nom = m[4]!;
    if (m[1]) {
      const t = /\bthat player controls\b/i.test(nom) ? viser(nom.replace(/\bthat player controls\b/i, "an opponent controls"), { upTo: true, perOpponent: true }) : null;
      if (t === null || !m[2]) return false;
      result.effects.push({ type: "groupToLibraryChoice", target: t, each: true });
      return true;
    }
    const sort = /\bspell$/i.test(nom) ? lire(`Counter target ${nom}`) : null;
    const t = sort?.targets.at(-1)?.spell ? target({ ...sort.targets.at(-1)!, ...facultatif(m[2], m[3]) }) : viser(nom, facultatif(m[2], m[3]));
    if (t === null) return false;
    result.effects.push({ type: "groupToLibraryChoice", target: t });
    return true;
  }
  // Getaway Car.
  if ((m = new RegExp(`^return ${UN} creature that crewed it this turn to its owner's hand$`, "i").exec(phrase))) {
    result.effects.push({ type: "bounce", target: viser("creature", { ...facultatif(m[1], m[2]), crewedIt: true })! });
    return true;
  }
  // Abigale, Eloquent First-Year : sans durée, jusqu'à ce que l'objet quitte le champ de bataille (611.2a).
  if ((m = new RegExp(`^${UN} creature loses all abilities$`, "i").exec(phrase))) {
    result.effects.push({ type: "animate", target: viser("creature", facultatif(m[1], m[2]))!, keywords: [], loseAbilities: true, duration: "forever" });
    return true;
  }
  // Don & Leo, Gandalf : les cartes exilées par la phrase d'avant reviennent ensemble (400.7).
  if ((m = /^(?:then )?return (?:them|those cards) to the battlefield( tapped)? under their owners?'s? control$/i.exec(phrase))) {
    let i = result.effects.length;
    while (i > 0 && result.effects[i - 1]!.type === "exile" && Object.keys(result.effects[i - 1]!).length === 2) i--;
    const exils = result.effects.slice(i) as Extract<Effect, { type: "exile" }>[];
    const revenir = { thenReturn: true, ...(m[1] ? { tapped: true as const } : {}) };
    if (avant?.type === "exileTargets" && !avant.draw && !avant.untilLeaves && !avant.destroy && !avant.tokenForController) {
      Object.assign(avant, revenir);
      return true;
    }
    if (exils.length > 1 && exils.at(-1)!.target === rang && exils.length === rang - exils[0]!.target + 1) {
      result.effects.splice(i, exils.length, { type: "exileTargets", first: exils[0]!.target, draw: false, ...revenir });
      return true;
    }
    return false;
  }
  if ((m = /^exile (up to one target [^.,]+?) and (up to one target [^.,]+)$/i.exec(phrase))) {
    const lu = lire(`Exile ${m[1]!}. Exile ${m[2]!}`);
    if (!lu) return false;
    result.targets.push(...lu.targets.slice(result.targets.length));
    result.effects.push(...lu.effects);
    return true;
  }
  // Ajani, Sleeper Agent ; Vivien, Arkbow Ranger ; Smile at Death ; Push // Pull : « they » = toutes les cibles de la phrase d'avant.
  const groupe = avant?.type === "countersDivided" ? avant.from : avant?.type === "graveyardCards" && avant.to === "battlefield" ? avant.first : avant?.type === "fromGraveyard" && avant.to === "battlefield" ? premierDuGroupe(result.effects, result.targets)
    : /* Arm the Cathars */ avant?.type === "pumpTarget" && !derniere?.anyNumber ? premierDuGroupe(result.effects, result.targets) : null;
  if (groupe !== null && groupe !== undefined) {
    if ((m = /^(?:they|those creatures) (?:each )?gain (.+?) until end of turn$/i.exec(phrase))) {
      const keywords = keywordList(m[1]!);
      if (keywords.length === 0 || !keywords.every(knownKeyword)) return false;
      // Push // Pull : les cartes revenues sont les objets de l'effet d'avant (« Sacrifice them at the beginning of the next end step » les suit aussi).
      result.effects.push(avant?.type === "graveyardCards" ? { type: "gainPrecedents", avant: [1], keywords } : { type: "pumpTarget", target: groupe, power: 0, toughness: 0, keywords, each: true });
      return true;
    }
    if ((m = /^put an? (\S+) counter on each of (?:them|those creatures)$/i.exec(phrase))) {
      result.effects.push({ type: "counterTarget", target: groupe, kind: counterKind(m[1]!), count: 1, each: true });
      return true;
    }
  }
  return false;
}

/** La première cible de la suite d'effets identiques qui finit le texte (« Return up to two target … » : un effet par emplacement). */
function premierDuGroupe(effets: Effect[], cibles: TargetSpec[]): number | null {
  const dernier = effets.at(-1) as (Effect & { target?: unknown; each?: boolean }) | undefined;
  if (!dernier || typeof dernier.target !== "number") return null;
  if (cibles[dernier.target]?.anyNumber) return dernier.target;
  let premier = dernier.target;
  for (let i = effets.length - 2; i >= 0; i--) {
    const e = effets[i] as Effect & { target?: unknown };
    if (e.type !== dernier.type || e.target !== premier - 1) break;
    premier--;
  }
  return premier < dernier.target && dernier.target === cibles.length - 1 ? premier : dernier.each ? premier : null;
}
