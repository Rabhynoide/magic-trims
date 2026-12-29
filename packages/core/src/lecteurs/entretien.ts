/**
 * Le début d'entretien (503.1) : ce que les autres lecteurs ne lisent pas, en dernier recours
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `reecrireLigneEntretien` (la ligne entière d'un déclencheur) : ce que la condition nomme et que l'effet reprend (« remove all of them ») ;
 *   - `corpsEntretien` (corps d'un déclencheur) : la même chose dite autrement (`REECRITURES`), ce que fait « that player » (`commeJoueur`, `choixDuJoueur`),
 *     « you may X. If you do, Y. If you don't, Z » payé pendant la résolution, « X unless Y. If … this way, Z » ;
 *   - `lireEntretien` (une phrase) : effets propres à cette famille ;
 *   - `coutParAge` : l'entretien cumulatif dont le coût n'est pas que du mana ou des points de vie (702.24).
 */
import { corpsPeutPayer } from "./peut-payer.js";
import { lireCouts } from "./a-moins-que.js";
import { parseSpellEffects } from "../effects.js";
import { parsePermanentFilter } from "../effects-filters.js";
import type { CoutParAge, OptionJoueur } from "../effects-types-effets-19.js";
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { NUMBER_WORDS } from "../text.js";
import { parseStaticCondition, type StaticCondition } from "../statics.js";
import type { Lecture } from "./contexte.js";

type Lu = { targets: TargetSpec[]; effects: Effect[] };
type Corps = { effects: SpellEffects; optional: boolean };
type LireCorps = (texte: string) => (Corps & Record<string, unknown>) | null;

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
/** L'effet, avec ces champs communs (`EffectModifiers`). */
const avec = (e: Effect, champs: object): Effect => ({ ...(e as object), ...champs }) as Effect;
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);
const lire = (t: string): SpellEffects => parseSpellEffects(cap(t.trim().replace(/\.?$/, ".")), "~");
const N = "(?:an?|one|two|three|four|five|six|seven|\\d+)";
const nombre = (mot: string): number | undefined => (/^an?$/i.test(mot) ? 1 : (NUMBER_WORDS[mot.toLowerCase()] ?? (/^\d+$/.test(mot) ? parseInt(mot, 10) : undefined)));

type Reecriture = [RegExp, string | ((...a: string[]) => string)];

/** La ligne du déclencheur, condition comprise. */
const LIGNES: Reecriture[] = [
  // Lightning Coils, Sarulf : « if ~ has five or more charge counters on it, remove all of them from it and create that many … ».
  [/(\bif ~ has \w+ or more (\S+) counters on it, )(you may )?remove all of them(?: from it)?( and create|\. If you do, exile)/gi, (_, si, genre, peut = "", suite) => `${si!}${peut}remove all ${genre!} counters from ~${/create$/.test(suite!) ? ". Create" : suite!}`],
  // Ichorid : la carte exilée n'est jamais la source (qui reste au cimetière jusqu'à la fin).
  [/\bif ~ is in your graveyard, you may exile (an? [^,.]+? card) other than ~ from your graveyard\. If you do, return ~ to the battlefield\b/gi, "you may exile $1 from your graveyard. If you do, return ~ from your graveyard to the battlefield"],
  // Erosion : « that land » est le terrain enchanté.
  [/^(At the beginning of the upkeep of enchanted land's controller, destroy) that land\b/i, "$1 enchanted land"],
  // Mask of Intolerance.
  [/\bif there are (\w+) or more basic land types among lands that player controls, /i, "if that player controls $1 or more basic land types among lands, "],
  // Nether Shadow.
  [/(\bif ~ is in your graveyard with \w+ or more creature cards above it, you may) put ~ onto the battlefield\b/gi, "$1 return ~ from your graveyard to the battlefield"],
];

export const reecrireLigneEntretien = (ligne: string): string => LIGNES.reduce((x, [re, par]) => x.replace(re, par as string), ligne);

/** Le corps, dit comme les lecteurs l'attendent. */
const REECRITURES: Reecriture[] = [
  // Davriel, Prickle Faeries, Roiling Vortex, Rivalry : « them » = le joueur dont c'est l'entretien.
  [/^(~ deals (?:\d+|X) damage) to them\b/i, "$1 to that player"],
  [/^the player (creates)\b/i, "that player $1"],
  // Deux ordres d'une même phrase, l'un après l'autre (608.2c).
  [/^return ~ to its owner's hand and create /i, "Return ~ to its owner's hand. Create "],
  [/^sacrifice ~ and take an extra turn after this one\b/i, "Sacrifice ~. Take an extra turn after this one"],
  [/^sacrifice ~, search your library for ([^,]+), put those cards onto the battlefield, then shuffle\b/i, "Sacrifice ~. Search your library for $1, put them onto the battlefield, then shuffle"],
  [/^(~ deals \d+ damage to target creature[^.]*?) and that creature deals damage equal to its power to you\b/i, "$1. That creature deals damage equal to its power to you"],
  [/^(~ deals \d+ damage to you) and attacks this turn if able\b/i, "$1. ~ attacks this turn if able"],
  [new RegExp(`^(put ${N} \\S+ counters? on target [^.]+?) and (${N} \\S+ counters? on target )`, "i"), "$1. Put $2"],
  [/^(put a \S+ counter on ~, )then (each player exiles)\b/i, "$1$2"],
  // Serendib Djinn.
  [/\bIf you sacrifice an? (Island|Plains|Swamp|Mountain|Forest) this way\b/g, (t, type) => `If ${type === "Island" ? "an" : "a"} ${type!} was sacrificed this way`],
  // Paroxysm : « that creature » est la créature enchantée, « that card » la carte révélée.
  [/^(that player reveals the top card of their library)\. If that card is a land card, destroy that creature\. Otherwise, it gets\b/i, "$1. If it's a land card, destroy enchanted creature. Otherwise, enchanted creature gets"],
  // Runo Stromkirk : seulement si la carte est révélée.
  [/\bIf an? (\w+ card with mana value \d+ or (?:greater|less)) is revealed this way\b/gi, "If it's a $1"],
  // Gabriel Angelfire.
  [/^choose ([^.]+, or [^.]+)\. (~) gains that ability (until [^.]+)\b/i, "$2 gains your choice of $1 $3"],
  // Hansk, Slayer Zealot : un jeton défini par les règles (111.10, « Walker »).
  [new RegExp(`\\b(creates? ${N}) Walker tokens?\\b`, "gi"), "$1 2/2 black Zombie creature tokens named Walker"],
  // Chlorophant.
  [/\bput another (\S+ counter on ~)/gi, "put a $1"],
  // Edgar Markov's Coffin.
  [/\b(put an? (\S+) counter on ~[^]*?)\bremove those counters and transform it\b/gi, (_, a, genre) => `${a!}remove all ${genre!} counters from it and transform it`],
  // Safe Haven.
  [/\breturn each card exiled with ~ to the battlefield under its owner's control\b/gi, "return all cards exiled with ~ to the battlefield under their owners' control"],
  // Wiitigo, Shape of the Wiitigo, Mindstorm Crown : la condition après l'effet.
  [/^(put a \S+ counter on (~|enchanted creature)) if it ((?:has blocked|attacked)[^.]+)\. Otherwise, (remove a \S+ counter from) it\b/i, "If $2 $3, $1. Otherwise, $4 $2"],
  [/^(draw a card) if you had no cards in hand at the beginning of this turn\. If you had a card in hand, /i, "If you had no cards in hand at the beginning of this turn, $1. Otherwise, "],
  // Infernal Darkness, Yawgmoth Demon, Pillar Tombs of Aku.
  [/\b(tap ~) and it deals\b/gi, "$1. ~ deals"],
  [/\bIf that player doesn't, they (lose \d+ life) and you sacrifice ~/gi, (_, perte) => `If that player doesn't, they ${perte!}. Sacrifice ~`],
  // Rohgahh, Stillness in Motion, Goliath Hatchery : voir `lireEntretien`.
  [/^mill (\w+) cards\. Then if your library has no cards in it, exile ~ and put (\w+) cards from your graveyard on top of your library in any order\b/i, "Mill $1 cards. If your library has no cards in it, exile ~. If your library has no cards in it, put $2 cards from your graveyard on top of your library in any order"],
  // Triskaidekaphobia.
  [/\b(Each player with exactly \d+ life loses the game), then (each player (?:gains|loses) \d+ life)\b/gi, (_, a, b) => `${a!}. ${cap(b!)}`],
  // Kumena's Awakening.
  [/\binstead only you draw a card\b/gi, "you draw a card instead"],
];

export const reecrireEntretien = (texte: string): string => REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), texte);

/** « that player … their hand » → « … your hand » : lu pour ce joueur, avant d'être exécuté à sa place. */
const enTu = (t: string): string =>
  t
    .replace(/\bthey control\b/gi, "you control")
    .replace(/\bthey own\b/gi, "you own")
    .replace(/\btheir\b/gi, "your")
    .replace(/\bof your choice\b/gi, "")
    .replace(/ {2,}/g, " ")
    .replace(/ ([.,])/g, "$1");
const VERBES = /^(untap|tap|sacrifice|exile|return|put|search|reveal|discard|draw|choose|add|remove|create|scry|mill)s\b/i;

/** Ce que « that player » fait, lu avec « you » ; jamais une phrase qui parle d'un autre joueur, d'une cible ou de toi. */
function effetsDuJoueur(texte: string): Effect[] | null {
  if (/\btarget\b|\bopponent|\banother player\b|\byou\b|"/i.test(texte)) return null;
  const lu = lire(enTu(texte).replace(VERBES, "$1").replace(/, then (untap|shuffle|put)s\b/gi, ", then $1"));
  return complet(lu) && !lu.modes && lu.targets.length === 0 ? lu.effects : null;
}

const QUESTIONS: [RegExp, string][] = [
  [/^put .+ card from their hand onto the battlefield/i, "mettre une carte de ta main sur le champ de bataille ?"],
  [/^return .+ card from their graveyard to their hand/i, "reprendre en main une carte de ton cimetière ?"],
  [/^search their library/i, "chercher dans ta bibliothèque ?"],
  [/^discard their hand/i, "défausser ta main ?"],
  [/^reveal cards from the top/i, "révéler des cartes du dessus de ta bibliothèque ?"],
];

const corps = (effects: Effect[], targets: TargetSpec[] = []): Corps => ({ effects: { targets, effects, unknown: [] }, optional: false });

const SERMENTS: Record<string, string> = { "more life than they do": "vie", "more cards in hand than they do": "main" };

/** Corps écrits d'un bloc, et leur lecture directe. */
const ENTIERS: [RegExp, (m: RegExpExecArray, parse: LireCorps) => Corps | null][] = [
  [/^each player reveals the top card of their library, loses life equal to that card's mana value, then puts it into their hand\.?$/i, () => corps([{ type: "revelerChacun", who: "all", puis: "perdPuisMain" }])],
  [/^that player chooses a permanent for each card in their graveyard, then untaps those permanents\.?$/i, () => {
    const nombreDe = quantityOf("the number of cards in your graveyard", -1);
    return nombreDe === null ? null : corps([{ type: "commeJoueur", who: "event", effets: [{ type: "degagerAuChoix", sens: "untap", filtre: { types: [], notTypes: [] }, nombre: nombreDe }] }]);
  }],
  [/^count (the number of permanents you control)\. Your life total becomes that number\.?$/i, (m) => {
    const value = quantityOf(m[1]!, -1);
    return value === null ? null : corps([{ type: "setLife", who: "you", value }]);
  }],
  [/^~ deals X damage to that player, where X is the number of untapped lands they controlled at the beginning of this turn\.?$/i, () => corps([{ type: "blesserParTerrainsDegages", who: "event" }])],
  [/^choose a creature you control, then draw cards equal to its total toxic value\.?$/i, () => corps([{ type: "piocheSelonToxique" }])],
  [/^put all creature cards exiled with ~ onto the battlefield under your control\. They gain (decayed)\.?$/i, (m) => corps([{ type: "exileesSousTonControle", motCle: m[1]!.toLowerCase() }])],
  // Tempting Contract.
  [/^each opponent may (create a Treasure token)\. For each opponent who does, you create a Treasure token\.?$/i, (m) => {
    const lu = lire(m[1]!);
    return complet(lu) && lu.effects.length === 1 ? corps([{ type: "jetonsPartages", effet: lu.effects[0]!, question: "créer un jeton Trésor ?" }]) : null;
  }],
  // Fatespinner.
  [/^that player chooses draw step, main phase, or combat phase\. The player skips each instance of the chosen step or phase this turn\.?$/i, () =>
    corps([{ type: "choixDuJoueur", who: "event", options: ([["draw", "Sauter l'étape de pioche"], ["main", "Sauter les phases principales"], ["combat", "Sauter les phases de combat"]] as const).map(([quoi, label]) => ({ label, effets: [{ type: "sautePhase" as const, who: "you" as const, quoi, quand: "ceTour" as const, toutes: true as const }] })) }])],
  // Elfhame Sanctuary : accepter, c'est chercher puis renoncer à la pioche de ce tour, que la carte soit trouvée ou non (701.23b).
  [/^you may (search your library for a basic land card, reveal that card, put it into your hand, then shuffle)\. If you do, you skip your draw step this turn\.?$/i, (m) => {
    const lu = lire(m[1]!);
    return complet(lu) ? { ...corps([...lu.effects, { type: "sautePhase", who: "you", quoi: "draw", quand: "ceTour" }]), optional: true } : null;
  }],
  // Faithbound Judge (Sinner's Judgment).
  [/^(put an? (\S+) counter on ~)\. Then if there are (\w+) or more \2 counters on it, enchanted player loses the game\.?$/i, (m) => {
    const a = lire(m[1]!);
    const b = lire(`If ~ has ${m[3]!} or more ${m[2]!} counters on it, you lose the game`);
    const e = b.effects[0];
    return complet(a) && complet(b) && e?.type === "loseGame" ? corps([...a.effects, { ...e, who: "enchanted" }]) : null;
  }],
  // Descendant of Masumaro.
  [/^(put a \+1\/\+1 counter on ~ for each card in your hand), then remove a \+1\/\+1 counter from ~ for each card in target opponent's hand\.?$/i, (m) => {
    const a = lire(m[1]!);
    return complet(a) ? corps([...a.effects, { type: "retirerDeSoi", kind: "+1/+1", nombre: { q: { handOf: 0 } } }], [{ label: "adversaire", player: true, opponent: true }]) : null;
  }],
  // Oath of Druids, Ghouls, Lieges, Mages, Scholars : ce joueur choisit la cible (601.2c) ; la comparaison est revérifiée à la résolution (608.2b).
  [/^that player chooses target player (?:who has (more life than they do|more cards in hand than they do)|who controls more (creatures|lands) than they do|whose graveyard has (fewer) creature cards in it than their graveyard does) and is their opponent\. The first player may ([^]+)$/i, (m) => {
    const serment = m[1] ? (SERMENTS[m[1].toLowerCase()] as "vie" | "main") : m[2] ? parsePermanentFilter(m[2]) : "moinsDeCreaturesAuCimetiere";
    if (!serment) return null;
    const cible: TargetSpec = { label: "adversaire de ce joueur, qui en a plus que lui", player: true, chosenByEvent: true, serment };
    const suite = m[4]!.replace(/\.$/, "");
    if (/^have ~ deal 1 damage to the second player$/i.test(suite)) return corps([{ type: "peut", who: "event", question: "infliger 1 blessure à ce joueur ?" }, { type: "damage", target: 0, amount: 1, ifPaid: true }], [cible]);
    // Oath of Druids : « If the first player does, that player puts that card … ».
    const effets = effetsDuJoueur(suite.replace(/\. If the first player does, that player puts\b/i, ". Put"));
    const question = QUESTIONS.find(([re]) => re.test(suite))?.[1];
    return effets && question ? corps([{ type: "commeJoueur", who: "event", effets, facultatif: question }], [cible]) : null;
  }],
  // Necra Sanctuary, Ana Sanctuary : après la condition d'intervention (« a green or white permanent »), une cible et deux forces de l'effet.
  [/^(target [^.]+?) (loses \d+ life|gets \S+ until end of turn)\. If you control a (\w+) permanent and a (\w+) permanent, that (?:player|creature) (loses \d+ life|gets \S+ until end of turn) instead\.?$/i, (m) => {
    const [a, b] = [lire(`${m[1]!} ${m[2]!}`), lire(`${m[1]!} ${m[5]!}`)];
    const [x, y] = [parseStaticCondition(`you control a ${m[3]!} permanent`), parseStaticCondition(`you control a ${m[4]!} permanent`)];
    if (!complet(a) || !complet(b) || !x || !y || JSON.stringify(a.targets) !== JSON.stringify(b.targets) || a.effects.length !== 1 || b.effects.length !== 1) return null;
    const deux: StaticCondition = { kind: "all", conds: [x, y] };
    return corps([avec(a.effects[0]!, { ifCond: { kind: "not", cond: deux } }), avec(b.effects[0]!, { ifCond: deux })], a.targets);
  }],
  // Persistent Constrictor.
  [/^they lose (\d+) life and you (put a -1\/-1 counter on up to one target creature) they control\.?$/i, (m, parse) => {
    const [a, b] = [parse(`That player loses ${m[1]!} life.`), parse(`${cap(m[2]!)} that player controls.`)];
    return a && b && complet(a.effects) && complet(b.effects) && a.effects.targets.length === 0 ? corps([...a.effects.effects, ...b.effects.effects], b.effects.targets) : null;
  }],
  // Gravestorm : la pioche est facultative elle aussi.
  [/^(target opponent may exile a card from their graveyard\. If that player doesn't, )you may (draw a card)\.?$/i, (m) => {
    const lu = corpsPeutPayer(`${m[1]!}${m[2]!}.`);
    const e = lu?.effects.at(-1);
    if (!lu || !complet(lu) || e?.type !== "draw") return null;
    const { ifPaid: _, ...pioche } = e;
    return { effects: { ...lu, effects: [...lu.effects.slice(0, -1), { type: "commeJoueur", who: "you", effets: [pioche as Effect], facultatif: "piocher une carte ?", ifPaid: false }] }, optional: false };
  }],
  // Curse of Thirst.
  [/^~ deals damage to that player equal to the number of Curses attached to (?:them|that player)\.?$/i, () => corps([{ type: "blesserParMaledictions", who: "event" }])],
  // Protection Racket, Sin Prodder : la carte du dessus est révélée, un adversaire décide de son sort.
  [/^repeat the following process for each opponent in turn order\. Reveal the top card of your library\. That player may pay life equal to that card's mana value\. If they do, exile that card\. Otherwise, put it into your hand\.?$/i, () => corps([{ type: "dessusSelonAdversaires", chacun: true, prix: "vie", vers: "exile" }])],
  [/^reveal the top card of your library\. Any opponent may have you put that card into your graveyard\. If a player does, ~ deals damage to that player equal to that card's mana value\. Otherwise, put that card into your hand\.?$/i, () => corps([{ type: "dessusSelonAdversaires", prix: "blessures", vers: "graveyard" }])],
  // Doom Foretold : ce que ce joueur ne peut pas sacrifier se paie autrement.
  [/^that player sacrifices an? ([^.]+?) of their choice\. If that player can't, ([^.]+)\.?$/i, (m) => {
    const filter = parsePermanentFilter(m[1]!);
    const parts = m[2]!.split(/, (?:then )?/).map((p) => lire(p.replace(/^they (\w+)/i, (_, v: string) => `that player ${v}s`).replace(/^you sacrifice/i, "sacrifice")));
    return filter && parts.every((p) => complet(p) && p.targets.length === 0 && !p.modes) ? corps([{ type: "sacrifierOuSinon", who: "event", filtre: filter, sinon: parts.flatMap((p) => p.effects) }]) : null;
  }],
  // Culling Scales : une des plus petites valeurs de mana, revérifiée à la résolution (608.2b).
  [/^destroy target (nonland permanent) with the lowest mana value\.?$/i, (m) => {
    const permanent = parsePermanentFilter(m[1]!);
    return permanent && corps([{ type: "destroy", target: 0 }], [{ label: "permanent non-terrain à la plus petite valeur de mana", permanent, plusPetiteValeur: true }]);
  }],
  // Court of Ardenvale, Court of Cunning.
  [/^return (target permanent card with mana value 3 or less from your graveyard) to your hand\. If you're the monarch, return that permanent card to the battlefield instead\.?$/i, (m) => monarque(`Return ${m[1]!} to your hand`, `Return ${m[1]!} to the battlefield`)],
  [/^any number of target players each mill (\w+) cards\. If you're the monarch, each of those players mills (\w+) cards instead\.?$/i, (m) => monarque(`Any number of target players each mill ${m[1]!} cards`, `Any number of target players each mill ${m[2]!} cards`)],
  // Cyclone.
  [/^(put a (\S+) counter on ~), then (sacrifice ~ unless you pay \{\w\} for each \2 counter on it)\. If you pay, (~ deals damage equal to the number of \2 counters on it to each creature and each player)\.?$/i, (m) => {
    const [a, b, d] = [lire(m[1]!), lire(m[3]!), lire(m[4]!)];
    return [a, b, d].every(complet) && b.effects[0]?.type === "mayPayCost" ? corps([...a.effects, ...b.effects, ...d.effects.map((e) => avec(e, { ifPaid: true }))]) : null;
  }],
  // Aether Rift : la carte défaussée revient, sauf si un joueur paie.
  [/^discard a card at random\. If (?:you discard a creature card|a creature card is discarded|a creature card was discarded) this way, return it from your graveyard to the battlefield unless any player pays (\d+) life\.?$/i, (m) => {
    const a = lire("Discard a card at random");
    const pv = parseInt(m[1]!, 10);
    if (!complet(a)) return null;
    const si = { ifThisWay: { from: "hand" as const, to: "graveyard" as const, types: ["Creature"] } };
    return corps([...a.effects, { type: "mayPayCost", who: "all", sauf: "quiconque", cost: { text: `payer ${pv} PV`, life: pv }, ...si }, { type: "deplacerDefaussees", vers: "battlefield", filtre: { types: ["creature"], notTypes: [] }, ifPaid: false, ...si }]);
  }],
];

/** « A. If you're the monarch, B instead » sur les mêmes cibles. */
function monarque(a: string, b: string): Corps | null {
  const [x, y] = [lire(a), lire(b)];
  if (!complet(x) || !complet(y) || JSON.stringify(x.targets) !== JSON.stringify(y.targets) || x.effects.length !== 1 || y.effects.length !== 1) return null;
  return corps([avec(x.effects[0]!, { ifDesignation: { which: "monarch", not: true } }), avec(y.effects[0]!, { ifDesignation: { which: "monarch" } })], x.targets);
}

/** Les corps lus en entier. */
const CORPS: ((t: string, parse: LireCorps) => Corps | null)[] = [
  // « That player (may) … » : lui, avec ses cartes.
  (t) => {
    const m = /^(?:that player|the first player) (may )?([^.]+(?:\. (?!If|Otherwise|Then)[^.]+)*)\.?$/i.exec(t);
    if (!m) return null;
    const effets = effetsDuJoueur(m[2]!);
    const question = QUESTIONS.find(([re]) => re.test(m[2]!))?.[1];
    if (!effets || (m[1] && !question)) return null;
    return corps([{ type: "commeJoueur", who: "event", effets, ...(m[1] ? { facultatif: question! } : {}) }]);
  },
  // Teferi's Realm, Fatespinner, Lavabrink Floodgates.
  (t) => {
    if (/^that player chooses artifact, creature, land, or non-Aura enchantment\. All nontoken permanents of that type phase out\.?$/i.test(t)) {
      const options = [["artifacts", "les artefacts"], ["creatures", "les créatures"], ["lands", "les terrains"], ["non-Aura enchantments", "les enchantements qui ne sont pas des Auras"]].map(([mot, label]) => {
        const f = parsePermanentFilter(mot!.replace(/^non-Aura /, ""));
        return f && { label: label!, effets: [{ type: "phaseOutAll" as const, filter: { ...f, nontoken: true as const, ...(/^non-Aura/.test(mot!) ? { notSubtype: "Aura" } : {}) } }] };
      });
      return options.every((o) => o) ? corps([{ type: "choixDuJoueur", who: "event", options: options as OptionJoueur[] }]) : null;
    }
    const m = /^that player may put (an? (\S+) counter) on ~ or remove \1 from it\. ([^]+)$/i.exec(t);
    if (!m) return null;
    const suite = lire(m[3]!);
    if (!complet(suite) || suite.targets.length > 0 || suite.modes) return null;
    const option = (count: number, label: string): OptionJoueur => ({ label, effets: [{ type: "counterSelf", kind: m[2]!.toLowerCase(), count }] });
    return corps([{ type: "choixDuJoueur", who: "event", options: [option(1, "Mettre un marqueur"), option(-1, "Retirer un marqueur")], passer: true }, ...suite.effects]);
  },
  // Axis of Mortality : « you may have two target players exchange life totals ».
  (t, parse) => {
    const m = /^you may have (two target players exchange life totals)\.?$/i.exec(t);
    const lu = m && parse(cap(m[1]!));
    return lu && complet(lu.effects) ? { ...lu, optional: true } : null;
  },
  // Soldevi Golem, Aven Mimeomancer : l'action optionnelle vise une cible ; la suite parle d'elle. Accepter, c'est faire les deux (608.2d).
  (t, parse) => {
    const m = /^you may ((?:untap target|tap target|put an? \S+ counter on target) [^.]+)\. If you do, ([^.]+)\.?$/i.exec(t);
    const lu = m && parse(`${cap(m[1]!)}. ${cap(m[2]!)}.`);
    return lu && complet(lu.effects) && !lu.optional ? { ...lu, optional: true } : null;
  },
  // Cosmic Horror, Mishra's War Machine, Minion of Leshrac : « X unless you Y. If … this way, Z » : Z suit ce qui a vraiment eu lieu.
  (t) => {
    const m = /^([^.]+ unless you [^.]+)\. If (?:it|~) (deals damage to you|is destroyed) this way, ([^.]+)\.?$/i.exec(t);
    if (!m) return null;
    const a = lire(m[1]!);
    const b = lire(m[3]!.replace(/^tap it$/i, "tap ~").replace(/^it deals/i, "~ deals"));
    if (!complet(a) || !complet(b) || b.targets.length > 0 || a.effects.at(-1)?.ifPaid !== false) return null;
    const suite = b.effects.map((e): Effect => avec(e, { ifPaid: false, ...(/^deals/i.test(m[2]!) ? { siBlesse: true as const } : { ifThisWay: { from: "battlefield" as const, to: "graveyard" as const } }) }));
    return corps([...a.effects, ...suite], a.targets);
  },
  // Charnel Troll, Mistbreath Elder : « exile … . If you do, A. Otherwise, B » : pas de choix, sauf quoi exiler.
  (t) => {
    const m = /^((?:exile an? [^.]+ card from your graveyard|return another creature you control to its owner's hand)\. If you do, [^.]+)\. Otherwise, (you may )?([^.]+)\.?$/i.exec(t);
    const lu = m && corpsPeutPayer(`you may ${m[1]!}.`);
    const sinon = m && lire(m[3]!.replace(/^sacrifice it$/i, "sacrifice ~"));
    const e = lu?.effects[0];
    if (!lu || !complet(lu) || !sinon || !complet(sinon) || sinon.targets.length > 0 || e?.type !== "mayPayCost") return null;
    e.obligatoire = true;
    const suite: Effect[] = m![2] ? [{ type: "commeJoueur", who: "you", effets: sinon.effects, facultatif: "reprendre la source dans ta main ?", ifPaid: false }] : sinon.effects.map((x) => ({ ...x, ifPaid: false }));
    return { effects: { ...lu, effects: [...lu.effects, ...suite] }, optional: false };
  },
  // Un coût proposé pendant la résolution (608.2d, 118.12).
  (t) => {
    if (!/\bmay (?:sacrifice|exile|reveal|discard)\b/i.test(t)) return null;
    const lu = corpsPeutPayer(t);
    return lu && complet(lu) ? { effects: lu, optional: false } : null;
  },
  // Ley Line : « that player may put a +1/+1 counter on target creature of their choice » : sa cible, son choix (601.2c).
  (t, parse) => {
    const m = /^that player may (put a \+1\/\+1 counter on target creature) of their choice\.?$/i.exec(t);
    const lu = m && parse(cap(m[1]!));
    if (!lu || !complet(lu.effects)) return null;
    for (const c of lu.effects.targets) c.chosenByEvent = true;
    return { effects: { ...lu.effects, effects: [{ type: "peut", who: "event", question: "mettre un marqueur +1/+1 sur cette créature ?" }, ...lu.effects.effects.map((e) => ({ ...e, ifPaid: true }))] }, optional: false };
  },
];

/** Le corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas. */
export function corpsEntretien(texte: string, parse: LireCorps): Corps | null {
  if (/["•]/.test(texte)) return null;
  const t = reecrireEntretien(texte.trim());
  if (t !== texte.trim()) {
    const lu = parse(t);
    if (lu && complet(lu.effects)) return lu;
  }
  for (const [re, faire] of ENTIERS) {
    const m = re.exec(t);
    const lu = m && faire(m, parse);
    if (lu) return lu;
  }
  for (const regle of CORPS) {
    const lu = regle(t, parse);
    if (lu) return lu;
  }
  return null;
}

/** Une phrase que rien d'autre ne lit (dernier recours de `parseSpellEffects`). */
export function lireEntretien(c: Lecture, phrase: string, lirePhrase: (texte: string) => Lu | null): boolean {
  const { result } = c;
  if (/["•]/.test(phrase)) return false;
  let m: RegExpExecArray | null;
  const ajouter = (...effets: Effect[]): true => { result.effects.push(...effets); return true; };
  // Hokori, Tangle Wire, Mist of Stagnation : au choix, sans ciblage (608.2d).
  if ((m = /^(untap|tap) an? (?:untapped )?([^.]+? you control)(?: for each (.+))?$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[2]!);
    const q = m[3] ? quantityOf(`the number of ${m[3].replace(/^(\S+ counter|card)\b/, "$1s")}`, -1) : 1;
    if (!filtre || q === null) return false;
    return ajouter({ type: "degagerAuChoix", sens: m[1]!.toLowerCase() as "untap" | "tap", filtre, nombre: q });
  }
  if (/^choose a permanent for each card in your graveyard, then untap those permanents$/i.test(phrase)) {
    const q = quantityOf("the number of cards in your graveyard", -1);
    return q !== null && ajouter({ type: "degagerAuChoix", sens: "untap", filtre: { types: [], notTypes: [] }, nombre: q });
  }
  // Smokestack.
  if ((m = /^sacrifice an? (.+?) for each (\S+ counter on ~)$/i.exec(phrase))) {
    const filter = parsePermanentFilter(m[1]!);
    const count = quantityOf(`the number of ${m[2]!.replace(/counter/, "counters")}`, -1);
    return !!filter && count !== null && ajouter({ type: "sacrificeNombre", who: "you", filter, count });
  }
  if (/^return enchanted creature and all Auras attached to (?:that creature|it) to their owners' hands$/i.test(phrase)) return ajouter({ type: "renvoyerHoteEtAuras" });
  if ((m = /^enchanted creature deals (\d+) damage to its owner$/i.exec(phrase))) return ajouter({ type: "hoteBlesseProprietaire", montant: parseInt(m[1]!, 10) });
  if (/^return to its owner's hand each creature that player controls with power greater than the number of cards in their hand$/i.test(phrase)) return ajouter({ type: "renvoyerPlusFortes", who: "event" });
  if ((m = /^put a number of (\S+) counters on each other creature you control equal to that creature's toughness$/i.exec(phrase))) return ajouter({ type: "marqueursSelonEndurance", kind: m[1]! });
  if ((m = /^~ deals (\d+) damage to the creature with the least toughness$/i.exec(phrase))) {
    c.followUps.push(/^if two or more creatures are tied for least toughness, you choose one of them$/i);
    return ajouter({ type: "blesserLaMoinsEndurante", montant: parseInt(m[1]!, 10) });
  }
  if (/^choose a card at random in your graveyard$/i.test(phrase)) {
    const suites = c.sentences.slice(c.sentences.indexOf(c.sentence) + 1).map((p) => p.trim().replace(/\.$/, ""));
    if (suites.length !== 2 || !/^if it's a creature card, put it onto the battlefield$/i.test(suites[0]!) || !/^otherwise, put it into your hand$/i.test(suites[1]!)) return false;
    c.followUps.push(/^if it's a creature card, put it onto the battlefield$/i, /^otherwise, put it into your hand$/i);
    return ajouter({ type: "hasardDuCimetiere" });
  }
  if ((m = /^(?:then )?transform any number of (?:(Human) )?([^.]+ you control)$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[2]!);
    return !!filtre && ajouter({ type: "transformerAuChoix", filtre, ...(m[1] ? { aussi: m[1] } : {}) });
  }
  if (/^each player reveals the top card of their library, loses life equal to that card's mana value, then puts it into their hand$/i.test(phrase)) return ajouter({ type: "revelerChacun", who: "all", puis: "perdPuisMain" });
  if (/^each player reveals the top card of their library$/i.test(phrase) && /^if all cards revealed this way are creature cards, put those cards onto the battlefield under their owners' control\.?$/i.test(c.sentences[c.sentences.indexOf(c.sentence) + 1]?.trim() ?? "")) {
    c.followUps.push(/^if all cards revealed this way are creature cards, put those cards onto the battlefield under their owners' control$/i);
    return ajouter({ type: "revelerChacun", who: "all", puis: "creaturesEnJeu" });
  }
  if (/^you and target opponent each reveal the top card of your library$/i.test(phrase)) {
    const target = c.target({ label: "adversaire", player: true, opponent: true });
    c.followUps.push(/^you each lose life equal to the mana value of the card revealed by the other player$/i, /^you each put the card you revealed into your hand$/i);
    return ajouter({ type: "revelerChacun", who: { target }, puis: "echangePuisMain", avecToi: true });
  }
  if ((m = /^~ deals (\d+) damage to that player or a planeswalker that player controls$/i.exec(phrase))) return ajouter({ type: "blesserJoueurOuPlaneswalker", who: "event", montant: parseInt(m[1]!, 10) });
  if ((m = /^each player with exactly (\d+) life loses the game$/i.exec(phrase))) return ajouter({ type: "perdentAvecPv", pv: parseInt(m[1]!, 10) });
  if ((m = /^(you may )?(?:put a card you own exiled with ~ into your hand|(return)s? (?:a card you own exiled with ~|one of the exiled cards you own) to the battlefield)$/i.exec(phrase))) return ajouter({ type: "reprendreExilee", vers: m[2] ? "battlefield" : "hand", ...(m[1] ? { facultatif: true as const } : {}) });
  if ((m = new RegExp(`^put (${N}) cards from your graveyard on top of your library in any order$`, "i").exec(phrase))) return ajouter({ type: "cimetiereSurBibliotheque", nombre: nombre(m[1]!)! });
  // Arcbound Fiend, Scrounging Bandar.
  if ((m = /^move an? (\S+) counter from target creature onto ~$/i.exec(phrase))) return ajouter({ type: "deplacerMarqueurs", kind: m[1]!, target: c.target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }), vers: "source" });
  if ((m = /^(?:you may )?move any number of (\S+) counters from ~ onto another target creature$/i.exec(phrase))) return ajouter({ type: "deplacerMarqueurs", kind: m[1]!, target: c.target({ label: "autre créature", permanent: { types: ["creature"], notTypes: [] }, another: true }), vers: "cible" });
  // Wall of Tombstones : la valeur est fixée à la résolution (608.2h), sans durée.
  if ((m = /^~'s base (power|toughness) becomes equal to (?:(\d+) plus )?(the number of .+)$/i.exec(phrase))) {
    const q = quantityOf(m[3]!, -1);
    if (q === null || (m[2] && (typeof q !== "object" || !("q" in q)))) return false;
    const valeur = m[2] ? { ...(q as object), plus: ((q as { plus?: number }).plus ?? 0) + parseInt(m[2], 10) } as typeof q : q;
    return ajouter({ type: "baseDevient", ...(/^power$/i.test(m[1]!) ? { force: valeur } : { endurance: valeur }) });
  }
  // Capricious Efreet.
  if (/^choose target nonland permanent you control and up to two target nonland permanents you don't control$/i.test(phrase) && /^destroy one of them at random\.?$/i.test(c.sentences[c.sentences.indexOf(c.sentence) + 1]?.trim() ?? "")) {
    const [a, b] = [parsePermanentFilter("nonland permanent you control"), parsePermanentFilter("nonland permanent you don't control")];
    if (!a || !b) return false;
    const cibles = [c.target({ label: "permanent non-terrain que tu contrôles", permanent: a }), c.target({ label: "permanent non-terrain d'un adversaire", permanent: b, upTo: true }), c.target({ label: "permanent non-terrain d'un adversaire", permanent: b, upTo: true, distinct: true })];
    c.followUps.push(/^destroy one of them at random$/i);
    return ajouter({ type: "detruireUneAuHasard", cibles });
  }
  if ((m = /^look at a card at random in (target player|that player)'s hand$/i.exec(phrase))) return ajouter({ type: "regarderAuHasard", who: /^target/i.test(m[1]!) ? { target: c.target({ label: "joueur", player: true }) } : "event" });
  if (/^return all Auras attached to target permanent you own to their owners' hands$/i.test(phrase)) return ajouter({ type: "renvoyerAurasDe", target: c.target({ label: "permanent dont tu es propriétaire", permanent: { types: [], notTypes: [], owner: "you" } }) });
  // Sapphire Charm : la cible est choisie en lançant le sort ; elle pioche plus tard (603.7).
  if ((m = /^(target player|that player) (draws an? card) at the beginning of the next turn's upkeep$/i.exec(phrase))) {
    const rang = /^target/i.test(m[1]!) ? c.target({ label: "joueur", player: true }) : result.targets.findIndex((t) => !!t.player);
    return rang >= 0 && ajouter({ type: "delayedNextUpkeep", who: { target: rang }, body: `that player ${m[2]!}` });
  }
  if (/^you get that many additional upkeep steps after this phase$/i.test(phrase)) return ajouter({ type: "entretiensEnPlus", nombre: "event" });
  // Descent into Madness.
  if ((m = /^(?:put a (\S+) counter on ~, )?each player exiles X permanents they control and\/or cards from their hand, where X is (.+)$/i.exec(phrase))) {
    const q = quantityOf(m[2]!, -1);
    if (q === null) return false;
    if (m[1]) ajouter({ type: "counterSelf", kind: m[1], count: 1 });
    return ajouter({ type: "exilerPermanentsOuMain", who: "all", nombre: q });
  }
  // Sarulf : les marqueurs retirés par l'effet d'avant.
  if ((m = /^exile each other (nonland permanent) with mana value less than or equal to the number of counters removed this way$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    return !!filtre && ajouter({ type: "exilerSelonMarqueurs", filtre });
  }
  // Mister Hyde : un marqueur de n'importe quelle sorte (608.2d) ; « If you do » suit.
  if (/^remove a counter from a creature you control$/i.test(phrase)) {
    const filter = parsePermanentFilter("creature");
    return !!filter && ajouter({ type: "mayPayCost", obligatoire: true, cost: { text: "retirer un marqueur d'une créature que l'on contrôle", removeCounterFrom: { filter } } });
  }
  return false;
}

/** Entretien cumulatif au coût autre que du mana seul ou des points de vie (702.24a) ; `null` si le coût n'est pas compris. */
export function coutParAge(texte: string): CoutParAge | null {
  const t = texte.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if ((m = /^put a (\S+) counter on (?:~|this creature)$/i.exec(t))) return { genre: "marqueurSoi", kind: m[1]! };
  if (/^draw a card$/i.test(t)) return { genre: "pioche" };
  if ((m = /^add (\{[WUBRGC]\})$/i.exec(t))) return { genre: "mana", mana: m[1]! };
  if ((m = /^put a (\S+) counter on a creature an opponent controls$/i.exec(t))) return { genre: "marqueurAdverse", kind: m[1]! };
  if (/^put two cards from a single graveyard on the bottom of their owner's library$/i.test(t)) return { genre: "deuxCartesDUnCimetiere" };
  if ((m = /^(?:have an opponent (create .+)|an opponent (gains \d+ life))$/i.exec(t))) {
    const lu = lire(m[1] ?? `you ${m[2]!.replace(/^gains/i, "gain")}`);
    return complet(lu) && lu.targets.length === 0 ? { genre: "adversaire", effets: lu.effects, texte: m[1] ? "un adversaire crée un jeton" : `un adversaire gagne ${parseInt(/\d+/.exec(m[2]!)![0], 10)} PV` } : null;
  }
  if ((m = /^pay ((?:\{[^}]+\})+) and (\d+) life$/i.exec(t))) return { genre: "cout", cout: { text: `payer ${m[1]!} et ${m[2]!} PV`, mana: m[1]!, life: parseInt(m[2]!, 10) } };
  if (!/^(?:sacrifice|discard) an? /i.test(t)) return null;
  const couts = lireCouts(t, undefined, -1);
  return couts?.length === 1 ? { genre: "cout", cout: couts[0]! } : null;
}
