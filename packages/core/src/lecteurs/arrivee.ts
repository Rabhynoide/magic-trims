/**
 * Les capacités d'arrivée (603.6a, « when ~ enters ») : ce que les autres lecteurs ne lisent pas, en dernier recours.
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `reecrireLigneArrivee` (la ligne entière d'un déclencheur) : le pronom de la source, l'événement dit autrement ;
 *   - `corpsArrivee` (corps d'un déclencheur) : la même chose dite comme les autres lecteurs l'attendent (`REECRITURES`), puis les corps lus d'un bloc (`lireEntier`) ;
 *   - `lireArrivee` (une phrase) : effets propres à cette famille, exécutés par `spell-exec/arrivee.ts`.
 */
import { parsePermanentFilterText, permanentLabel } from "../effects-filters.js";
import { quantityOf } from "../effects-variable.js";
import type { Effect, PermanentFilter, SpellEffects, TargetSpec, Who } from "../effects-types.js";
import type { ConditionObjet } from "../effects-types-effets-26.js";
import { parseStaticCondition } from "../statics.js";
import { NUMBER_WORDS } from "../text.js";

type Corps = { effects: SpellEffects; optional: boolean };
type LireCorps = (texte: string) => (Corps & Record<string, unknown>) | null;
type Reecriture = [RegExp, string | ((...a: string[]) => string)];

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);

/** La ligne du déclencheur, condition comprise. */
const LIGNES: Reecriture[] = [
  // Une légende est « he » ou « she » dans son propre texte : la source.
  [/^((?:[^"—]+ — )?When(?:ever)? ~ enters(?: or attacks)?, )(?:he|she) /i, "$1~ "],
  [/^((?:[^"—]+ — )?When(?:ever)? ~ enters(?: or attacks)?, [^"]*?\b(?:tap|have|cast|sacrifice)) (?:him|her)\b/i, "$1 ~"],
  [/^((?:[^"—]+ — )?When(?:ever)? ~ enters(?: or attacks)?, [^"]*?~[^"]*?\. (?:When|If) you do, )(?:he|she) /i, "$1~ "],
  [/^(Whenever [^"]*?\benters?, [^"]*?\. )(?:He|She) (deals )/, "$1~ $2"],
  // The Fantastic Four, Ran and Shaw : le nom de la carte est un pluriel.
  [/^When ~ enter, /i, "When ~ enters, "],
  // Tunnel Ignus, Tectonic Instability : la même chose, dite des deux façons.
  [/^(Whenever an? [a-z]+) enters under an opponent's control, /i, "$1 an opponent controls enters, "],
  // Charismatic Conqueror, Tiller Engine : comment il arrive fait partie de l'événement.
  [/^(Whenever an? [^",]*?) enters (untapped|tapped), /i, "$1 enters while it's $2, "],
  [/^(When ~ enters) (during the declare attackers step), /i, "$1 while it's $2, "],
  // Atzocan Archer : « it » est la source, dont la capacité parle.
  [/^((?:[^"—]+ — )?When(?:ever)? ~ enters(?: or attacks)?, you may have) it (?=fight|deal)/i, "$1 ~ "],
  // Ensign Kim, Pelt Collector : la même comparaison, dite des deux façons.
  [/^(Whenever another creature you control enters(?: or dies)?, if )it has greater power than ~(?='s power|, )(?:'s power)?/i, "$1that creature's power is greater than ~'s"],
  // Valley Questcaller : une énumération, dont la virgule ne finit pas l'événement.
  [/^(Whenever one or more other )([A-Z][a-z]+), ([A-Z][a-z]+), ([A-Z][a-z]+), and\/or ([A-Z][a-z]+)(?= you control enter)/, "$1$2 and/or $3 and/or $4 and/or $5"],
];

export const reecrireLigneArrivee = (ligne: string): string => (/\benters?\b/i.test(ligne) ? LIGNES.reduce((x, [re, par]) => x.replace(re, par as string), ligne) : ligne);

const NUM = "one|two|three|four|five|six|seven|eight|nine|ten";
const nombre = (t: string): number => NUMBER_WORDS[t.toLowerCase()] ?? parseInt(t, 10);

/** Le corps, dit comme les lecteurs l'attendent. */
const REECRITURES: Reecriture[] = [
  // --- Deux ordres d'une même phrase, l'un après l'autre (608.2c) ---
  [/^(draw a card) and (you get (?:\{E\})+)/i, (_, a, b) => `${a!}. ${cap(b!)}`],
  [/^(~|it) (deals \d+ damage to each opponent) and (\d+ damage to each creature your opponents control)\b/i, "~ $2. ~ deals $3"],
  [/^(target creature an opponent controls gets \S+ until end of turn) and (target creature you control gets \S+ until end of turn)\b/i, (_, a, b) => `${a!}. ${cap(b!)}`],
  [/^you lose (\d+) life, you (sacrifice \w+ creatures), and (target opponent draws \w+ cards)/i, (_, n, a, b) => `you lose ${n!} life. ${cap(a!)}. ${cap(b!)}`],
  [/\. Then you (scry|surveil) (\d+)\b/i, (_, a, n) => `. ${cap(a!)} ${n!}`],
  [/^(put a \+1\/\+1 counter on target creature you control) and (a plan counter on ~)/i, "$1. Put $2"],
  [/^(create X [^."]+? tokens) and (X (?:Food|Treasure|Clue) tokens)\b/i, "$1. Create $2"],
  // --- La source, redite ---
  [/^it (becomes an artifact creature until end of turn)/i, "~ $1"],
  [/^(you may )tap it(\. If you do, )/i, "$1tap ~$2"],
  [/^(put (?:an?|two|three) \+1\/\+1 counters? on ~\. )(?:He|She) (deals )/i, "$1~ $2"],
  // --- Fourrager (701.61a) ---
  [/^you may forage\b/i, "you may exile three cards from your graveyard or sacrifice a Food"],
  // --- Divers ---
  // Un mode « you may tap or untap » : le choix est déjà celui de l'effet.
  [/(• )You may tap or untap (target [a-z]+)/i, "$1Tap or untap $2"],
  [/\bcreature tokens with protection from (white|blue|black|red|green)(?=\.?$)/i, (_, k) => `creature tokens with "Protection from ${k!}."`],
  [/^(target (?:opponent|player)) discards a card for each time it was kicked\b/i, "$1 discards X cards, where X is the number of times it was kicked"],
  [/^(target (?:opponent|player)) discards a card for each creature it devoured\b/i, "$1 discards X cards, where X is the number of creatures it devoured"],
  [/\b(put a [^."]*?card )onto the battlefield from your hand\b/i, "$1from your hand onto the battlefield"],
  // Tiller Engine : le terrain de l'événement.
  [/(• )Untap that land\b/i, "$1Untap it"],
  // Overlord of the Balemurk.
  [/(\bnon-[A-Z][a-z]+ creature card or )a (planeswalker card from your graveyard)/, "$1$2"],
  // Spirit of the Hunt.
  [/^each other creature you control that's a Wolf or a Werewolf gets\b/i, "other Wolves and Werewolves you control get"],
  // Thundermaw Hellkite : les créatures blessées sont encore là (704.3), ce sont les mêmes.
  [/^(~ deals \d+ damage to each (creature with flying your opponents control)\. )Tap those creatures\b/i, "$1Tap all creatures with flying your opponents control"],
  // Lagonna-Band Storyteller : la cible part toujours au-dessus si elle est encore légale (608.2b).
  [/^(you may put target [^.]+? card from your graveyard on top of your library)\. If you do, (you gain life equal to) its mana value\b/i, "$1, then $2 that card's mana value"],
  // Celestial Regulator.
  [/^choose (target creature you don't control) and tap it\. (If [^.]+, )the chosen creature (?=doesn't untap)/i, "tap $1. $2that creature "],
  // Cacophony Unleashed.
  [/^(until end of turn, ~ becomes a )legendary (\d+\/\d+) ([^."]+?)\. It's still an enchantment\b/i, "$1$2 legendary $3 in addition to its other types"],
  // Vizier of Deferment, Skulking Killer, Reptilian Recruiter : la cible, répétée.
  [/^(target creature an opponent controls gets \S+ until end of turn if )that opponent controls no other creatures\b/i, "$1that player controls no other creatures"],
  // Skullwinder.
  [/, then choose an opponent\. That player (returns a card from their graveyard to their hand)\b/i, ". Choose an opponent. That player $1"],
];

/** Les relectures en cours : un corps réécrit une fois ne l'est plus par ses propres relectures. */
let profondeur = 0;

export function corpsArrivee(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  if (profondeur >= 2) return null;
  profondeur++;
  try {
    const reecrit = REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), texte);
    if (reecrit !== texte) {
      const lu = parse(reecrit);
      if (lu && complet(lu.effects)) return lu;
    }
    return lireEntier(reecrit, parse);
  } finally {
    profondeur--;
  }
}

/** Un sort dont une phrase en remplace une autre (« Landfall — If you had a land enter …, that creature gets +4/+4 instead ») : mêmes lectures d'un bloc. */
export function relireArrivee(texte: string, relire: (texte: string) => SpellEffects): SpellEffects | null {
  if (profondeur >= 2 || !/\binstead\b/i.test(texte)) return null;
  profondeur++;
  try {
    const lire: LireCorps = (t) => ({ effects: relire(t), optional: false });
    return lireSelon(texte.replace(/\n/g, " ").replace(/\. [A-Z][a-z' ]+ — (?=If )/, ". ").replace(/\.$/, ""), completeur(lire))?.effects ?? null;
  } finally {
    profondeur--;
  }
}

const corps = (effects: Effect[], targets: TargetSpec[] = [], optional = false): Corps => ({ effects: { targets, effects, unknown: [] }, optional });
const JOUEUR = (t: string): TargetSpec => (/opponent/i.test(t) ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true });
type Lu = Corps & Record<string, unknown>;
type Completer = (t: string) => Lu | null;
const completeur = (parse: LireCorps): Completer => (t) => {
  const lu = parse(cap(t).replace(/([^."])$/, "$1."));
  return lu && complet(lu.effects) ? (lu as Lu) : null;
};
const avecCond = (effets: Effect[], cond: Partial<Effect>): Effect[] => effets.map((e) => ({ ...(e as object), ...cond }) as unknown as Effect);
const surEffets = (lu: Lu, f: (e: Effect[]) => Effect[]): Lu => ({ ...lu, effects: { ...lu.effects, effects: f(lu.effects.effects) } });

/** « its power is 3 or greater », « it has flying », « it's a Unicorn », « that creature is 1/1 » : le filtre auquel l'objet répond, ou la comparaison de sa force à celle de la source. */
export function conditionSurObjet(texte: string): Pick<ConditionObjet, "filtre" | "force"> | null {
  const t = texte.trim().replace(/^(?:its|that creature's|that permanent's|enchanted creature's)\b/i, "SA").replace(/^(?:it|that creature|that permanent|enchanted (?:creature|permanent))(?='s | is | has )/i, "IL").replace(/^IL's /, "IL is ");
  let m: RegExpExecArray | null;
  const base: PermanentFilter = { types: [], notTypes: [] };
  if ((m = /^SA power is (greater|less) than ~'s(?: power)?$/i.exec(t)) || (m = /^IL has (greater|less) power than ~$/i.exec(t))) return { force: m[1]!.toLowerCase() === "greater" ? "plus" : "moins" };
  if ((m = /^SA (power|toughness) is (\d+) or (greater|less)$/i.exec(t))) return { filtre: { ...base, types: ["creature"], [`${m[3]!.toLowerCase() === "greater" ? "min" : "max"}${cap(m[1]!.toLowerCase())}`]: parseInt(m[2]!, 10) } };
  if ((m = /^IL is (\d+)\/(\d+)$/.exec(t))) return { filtre: { ...base, types: ["creature"], minPower: +m[1]!, maxPower: +m[1]!, minToughness: +m[2]!, maxToughness: +m[2]! } };
  if ((m = /^IL has (flying|toxic|reach|trample|defender|first strike|deathtouch|lifelink|vigilance|menace|haste)$/i.exec(t))) return { filtre: { ...base, withKeyword: m[1]!.toLowerCase() } };
  if ((m = /^IL is (white|blue|black|red|green)$/i.exec(t))) return { filtre: { ...base, colors: [{ white: "W", blue: "U", black: "B", red: "R", green: "G" }[m[1]!.toLowerCase()]!] } };
  if ((m = /^IL is (tapped|untapped)$/i.exec(t))) return { filtre: { ...base, state: m[1]!.toLowerCase() as "tapped" | "untapped" } };
  if ((m = /^IL is an? ([A-Za-z -]+)$/.exec(t)) && !/\b(?:the|that|with)\b/.test(m[1]!)) {
    const filtre = parsePermanentFilterText(m[1]!);
    return filtre ? { filtre } : null;
  }
  return null;
}

/** Le nom de la vérification : le même texte donne toujours le même. */
const note = (t: string): string => `objet:${t}`;

/** « A if C. Otherwise, B », « A. If C, B instead », « A. If C, B » : C porte sur un objet, sur le rang de la résolution, ou sur l'état de la partie. */
function lireSelon(s: string, complete: Completer): Lu | null {
  let m: RegExpExecArray | null;
  // « draw a card if its power is 3 or greater. Otherwise, put two +1/+1 counters on it ».
  if ((m = /^([^."]+) if ([^."]+)\. Otherwise, ([^."]+)$/i.exec(s))) {
    const cond = conditionSurObjet(m[2]!);
    const [a, b] = [complete(m[1]!), complete(m[3]!)];
    if (cond && a && b && a.effects.targets.length === 0 && b.effects.targets.length === 0) return corps([...avecCond(a.effects.effects, { ifObjet: { de: "event", ...cond, note: note(m[2]!) } }), ...avecCond(b.effects.effects, { ifObjet: { de: "event", ...cond, note: note(m[2]!), non: true } })]) as Lu;
  }
  // Rumor Gatherer, Scythecat Cub, Sizzling Soloist, Rose Room Treasurer : le rang de la résolution.
  if ((m = /^([^."]+)\. If this is the (second|third) time this ability has resolved this turn, ([^."]+) instead$/i.exec(s))) {
    const a = complete(m[1]!);
    const cible = /\btarget [a-z ]+?(?: you control| an opponent controls)?(?=$| gets| can't)/i.exec(m[1]!)?.[0];
    const b = complete(cible ? m[3]!.replace(/\bthat creature\b/i, cible) : m[3]!);
    const rangs = [m[2]!.toLowerCase() === "second" ? 2 : 3];
    if (a && b && b.effects.targets.length === a.effects.targets.length) return surEffets(a, (e) => [...avecCond(e, { ifRangResolution: { rangs, non: true } }), ...avecCond(b.effects.effects, { ifRangResolution: { rangs } })]);
  }
  // Emiel, Wakandan Royal Guard : « put a counter on it. If it's a Unicorn, put two +1/+1 counters on it instead ».
  if ((m = /^((?:[^."]+\. )?)([^."]+)\. (?:Then )?If ([^,."]+), ([^."]+?)( instead)?$/i.exec(s))) {
    const cond = conditionSurObjet(m[3]!);
    const a = cond && complete(`${m[1]!}${m[2]!}`);
    if (cond && a) {
      const cible = a.effects.targets.length;
      const phraseB = m[4]!.replace(/^put another /i, "put a ").replace(/~'s$/, "~");
      if (cible === 0) {
        const b = complete(phraseB);
        // Dans « you may pay …. If you do, A », les suites sont payées aussi : elles restent dans le même corps.
        const n = a.effects.effects.length;
        const dernier = complete(m[2]!.replace(/^if you do, /i, ""))?.effects.effects.length ?? n;
        if (b && b.effects.targets.length === 0) return surEffets(a, (e) => [...e.slice(0, n - dernier), ...(m![5] ? avecCond(e.slice(n - dernier), { ifObjet: { de: "event", ...cond, note: note(m![3]!), non: true } }) : e.slice(n - dernier)), ...avecCond(b.effects.effects, { ifObjet: { de: "event", ...cond, note: note(m![3]!) } })]);
      } else if (cible === 1 && cond.filtre && a.effects.targets[0]!.permanent) {
        const vise = /\btarget [a-z -]+?(?= gets| gains|$)/i.exec(m[2]!)?.[0];
        const b = vise && complete(phraseB.replace(/\b(?:it|that creature)\b/i, vise));
        const filtre = cond.filtre;
        if (b && b.effects.targets.length === 1) return surEffets(a, (e) => [...(m![5] ? avecCond(e, { ifTargetIs: { target: 0, filtre, not: true } as NonNullable<Effect["ifTargetIs"]> }) : e), ...avecCond(b.effects.effects, { ifTargetIs: { target: 0, filtre } })]);
      }
    }
  }
  // Tragic Banshee, Groundswell, Rest for the Weary : « target creature gets A. If C, that creature gets B instead ».
  if ((m = /^((?:[^."]*? )?target (?:creature|player)(?: an opponent controls| you control)?) ([^."]+)\. If ([^."]+?), that (?:creature|player) ([^."]+) instead$/i.exec(s))) {
    const ifCond = parseStaticCondition(m[3]!.replace(/^you had a land enter the battlefield under your control this turn$/i, "a land entered the battlefield under your control this turn"));
    const [a, b] = [complete(`${m[1]!} ${m[2]!}`), complete(`${m[1]!} ${m[4]!}`)];
    const condNote = `sinon:${m[3]!}`;
    if (ifCond && a && b && a.effects.targets.length === b.effects.targets.length) return surEffets(a, (e) => [...avecCond(e, { ifCond, condNote, condNon: true }), ...avecCond(b.effects.effects, { ifCond, condNote })]);
  }
  return null;
}

/** Corps lus d'un bloc. */
function lireEntier(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  const s = texte.replace(/\.$/, "");
  const complete = completeur(parse);
  /** Les effets d'une phrase sans cible, ni choix à annoncer. */
  const effetsDe = (t: string): Effect[] | null => {
    const lu = complete(t);
    return lu && !lu.optional && !lu.effects.modes && lu.effects.targets.length === 0 && Object.keys(lu).every((k) => ["effects", "optional"].includes(k)) ? lu.effects.effects : null;
  };
  let m: RegExpExecArray | null;
  const selon = lireSelon(s, complete);
  if (selon) return selon;
  // --- L'Équipement ou l'Aura qui arrive ---
  // Dwarven Mattock, Super Suit : « attach it to target Dwarf you control. Untap that creature ».
  if ((m = /^attach (?:it|~) to target ([A-Za-z -]+?) you control(\. Untap that creature)?$/i.exec(s))) {
    const filtre = parsePermanentFilterText(`${m[1]!.replace(/ creature$/i, "")} creature you control`.replace(/^creature creature/i, "creature"));
    return filtre && corps([{ type: "attach", target: 0 }, ...(m[2] ? [{ type: "untapTarget", target: 0 } as Effect] : [])], [{ label: permanentLabel(filtre), permanent: filtre }]);
  }
  if ((m = /^you may attach (?:it|~) to (target creature you control)\. If you do, (that creature [^."]+)$/i.exec(s))) {
    const suite = complete(m[2]!.replace(/^that creature/i, m[1]!));
    return suite && suite.effects.targets.length === 1 ? { ...suite, optional: true, effects: { ...suite.effects, effects: [{ type: "attach", target: 0 }, ...suite.effects.effects] } } : null;
  }
  if ((m = /^enchanted creature deals damage equal to its power to any other target$/i.exec(s))) {
    const lu = complete("~ deals 1 damage to any target");
    const cible = lu?.effects.targets.find((t) => t.player);
    if (!cible?.permanent) return null;
    return { effects: { targets: [{ ...cible, permanent: { ...cible.permanent, saufHote: true } }], effects: [{ type: "damage", target: 0, amount: { q: { stat: "power", of: "event" } }, fromEvent: true } as Effect], unknown: [], hote: true }, optional: false };
  }
  if (/^unattach enchanted Equipment$/i.test(s)) return corps([{ type: "detacherHote" }]);
  if (/^tap enchanted permanent\. If it's an Equipment, unattach it$/i.test(s)) {
    const lu = effetsDe("tap enchanted permanent");
    return lu && corps([...lu, { type: "detacherHote", ifObjet: { de: "hote", filtre: { types: [], notTypes: [], subtype: "Equipment" }, note: "equipement" } }]);
  }
  if (/^it becomes an Aura with enchant creature\. Manifest the top card of your library and attach ~ to it$/i.test(s)) return corps([{ type: "devientAuraManifeste" }]);
  if ((m = /^you may put an (Aura|Equipment|Aura or Equipment) card from your (hand|graveyard|hand or graveyard) onto the battlefield attached to (?:~|it)$/i.exec(s))) return corps([{ type: "attacherDepuis", zones: m[2]!.toLowerCase().split(" or ") as ("hand" | "graveyard")[], sousTypes: m[1]!.split(" or ").map(cap) as ("Aura" | "Equipment")[] }]);
  if (/^attach all Equipment on the battlefield to (?:it|~)$/i.test(s)) return corps([{ type: "attacherTousLesEquipements" }]);
  if ((m = /^(create an? [^."]+? creature token)\. If that enchantment is an Aura, you may attach it to the token$/i.exec(s))) {
    const lu = effetsDe(m[1]!);
    return lu && corps([...lu, { type: "attacherEvenementAuJeton" }]);
  }
  // --- « until ~ leaves the battlefield » (610.3) sur un groupe ---
  if ((m = /^(exile (?:all|each) [^."]+?) until ~ leaves the battlefield$/i.exec(s))) {
    const lu = effetsDe(m[1]!);
    return lu?.length === 1 && lu[0]!.type === "exileAll" ? corps([{ ...lu[0]!, untilLeaves: true } as Effect]) : null;
  }
  // --- « you may have X » : le joueur décide à la résolution ---
  if ((m = /^you may have ((?:Allies|Ally creatures) you control (?:gain|get) [^."]+? until end of turn), and you may (put a \+1\/\+1 counter on ~)$/i.exec(s))) {
    const [a, b] = [effetsDe(m[1]!), effetsDe(m[2]!)];
    return a && b && corps([{ type: "commeJoueur", who: "you", facultatif: "donner la capacité à tes Alliés ?", effets: a }, { type: "commeJoueur", who: "you", facultatif: "mettre un marqueur +1/+1 ?", effets: b }]);
  }
  if ((m = /^you may have ([A-Z][^."]*? you control (?:gain|get) [^."]+|your life total become [^."]+)$/i.exec(s))) {
    const vie = /^your life total become (.+)$/i.exec(m[1]!);
    if (vie) {
      const value = quantityOf(vie[1]!, -1);
      return value === null ? null : corps([{ type: "setLife", who: "you", value }], [], true);
    }
    const lu = complete(m[1]!);
    return lu && !lu.optional ? { ...lu, optional: true } : null;
  }
  // Turntimber Ranger, Ob Nixilis : le second ordre n'a lieu que si le premier a été accepté ; rien n'empêche de le faire.
  if ((m = /^you may (create [^."]+|have (target player) lose (\d+) life)\. If you do, (put [^."]+ counters? on ~)$/i.exec(s))) {
    const lu = complete(`${m[2] ? `${m[2]} loses ${m[3]!} life` : m[1]!}. ${cap(m[4]!)}`);
    return lu && !lu.optional ? { ...lu, optional: true } : null;
  }
  // --- Ce qu'un autre joueur accepte, refuse ou choisit (608.2d) ---
  if ((m = /^any opponent may have (?:~|it) deal (\d+) damage to them\. If a player does, sacrifice ~$/i.exec(s))) {
    const lu = effetsDe("sacrifice ~");
    return lu && corps([{ type: "peuventSubir", blessures: parseInt(m[1]!, 10) }, ...avecCond(lu, { ifPaid: true })]);
  }
  if ((m = /^target opponent may have you ([^."]+)\. If they don't, ([^."]+)$/i.exec(s))) {
    const a = effetsDe(m[1]!);
    const eux = /^they (lose \d+ life) and you ([^."]+)$/i.exec(m[2]!);
    const b = eux ? complete(`target opponent ${eux[1]!.replace(/^lose/, "loses")}. ${cap(eux[2]!)}`) : complete(m[2]!);
    if (!a || !b || b.effects.targets.length > 1) return null;
    const fr = /^create/i.test(m[1]!) ? "laisser ton adversaire créer ces jetons ?" : "laisser ton adversaire piocher ?";
    return corps([{ type: "commeJoueur", who: { target: 0 }, facultatif: fr, effets: [] }, ...avecCond(a, { ifPaid: true }), ...avecCond(b.effects.effects, { ifPaid: false })], [JOUEUR("opponent")]);
  }
  if ((m = /^each (opponent|other player|player) may (scry \d+|draw up to (\w+) cards)$/i.exec(s.replace(/^Then /i, "")))) {
    const who: Who = /^player$/i.test(m[1]!) ? "all" : "opponents";
    if (m[3]) return corps([{ type: "drawUpTo", who, max: nombre(m[3]) }]);
    const lu = effetsDe(m[2]!);
    return lu && corps([{ type: "commeJoueur", who, facultatif: `regarder ${m[2]!.replace(/\D+/, "")} carte(s) du dessus (regard) ?`, effets: lu }]);
  }
  if ((m = /^(scry \d+)\. Then (each opponent may scry \d+)$/i.exec(s))) {
    const [a, b] = [effetsDe(m[1]!), effetsDe(m[2]!)];
    return a && b && corps([...a, ...b]);
  }
  if ((m = /^each (opponent|other player|player) may put (an?|any number of) ([^."]+?) cards? (?:from their hand onto the battlefield|onto the battlefield from their hand)$/i.exec(s))) {
    const filtre = parsePermanentFilterText(m[3]!.replace(/,? and\/or /, " or ").replace(/, /g, " or "));
    return filtre && corps([{ type: "mettreDeLaMain", who: /^opponent$/i.test(m[1]!) ? "opponents" : "all", ...(/^other/i.test(m[1]!) ? { sansToi: true as const } : {}), filtre, ...(/^any/i.test(m[2]!) ? { tous: true as const } : {}) }]);
  }
  if (/^an opponent chooses a permanent you control other than ~ and exiles it$/i.test(s)) return corps([{ type: "adversaireExileUnDesTiens" }]);
  if (/^target opponent chooses a creature they control\. Destroy that creature$/i.test(s)) return corps([{ type: "chacunChoisitLeSien", who: { target: 0 }, filtre: { types: ["creature"], notTypes: [] }, detruire: true }], [JOUEUR("opponent")]);
  if ((m = /^(target opponent|each player) (?:puts an? ([a-z]+) counter on a creature they control|chooses a nonland permanent and puts an? ([a-z]+) counter on it)$/i.exec(s))) {
    const cible = /^target/i.test(m[1]!);
    return corps([{ type: "chacunChoisitLeSien", who: cible ? { target: 0 } : "all", filtre: m[2] ? { types: ["creature"], notTypes: [] } : { types: [], notTypes: ["land"] }, marqueur: (m[2] ?? m[3])!.toLowerCase(), ...(m[3] ? { parmi: true as const } : {}) }], cible ? [JOUEUR(m[1]!)] : []);
  }
  // Charismatic Conqueror : « they may tap that permanent. If they don't, … » : le contrôleur de l'objet de l'événement.
  if ((m = /^they may tap that permanent\. If they don't, you ([^"]+)$/i.exec(s))) {
    const lu = effetsDe(m[1]!);
    return lu && corps([{ type: "peutEngagerLeSien" }, ...avecCond(lu, { ifPaid: false })]);
  }
  // --- Mains et bibliothèques ---
  if ((m = /^look at (target (?:opponent|player))'s hand\. You may (?:choose a (nonland )?card from it\. If you do, that player (reveals the chosen card, puts it on the bottom of their library, then draws a card|exiles that card, then draws a card|discards that card, then draws a card)|exile a (nonland )?card from it until ~ leaves the battlefield)$/i.exec(s))) {
    const suite = !m[3] ? "tantQue" : /bottom/i.test(m[3]) ? "dessous" : /^exiles/i.test(m[3]) ? "exil" : "defausse";
    return corps([{ type: "examinerMain", target: 0, ...(m[2] || m[4] ? { nonTerrain: true as const } : {}), devenir: suite, ...(m[3] ? { pioche: true as const } : {}) }], [JOUEUR(m[1]!)]);
  }
  if ((m = /^exile all cards from your (hand|library)$/i.exec(s))) return corps([{ type: "exilerZone", who: "you", zone: m[1]!.toLowerCase() as "hand" | "library" }]);
  if (/^exile all cards from target opponent's hand$/i.test(s)) return corps([{ type: "exilerZone", who: { target: 0 }, zone: "hand" }], [JOUEUR("opponent")]);
  if (/^target player exiles all cards from their hand face down, then draws that many cards$/i.test(s)) return corps([{ type: "exilerZone", who: { target: 0 }, zone: "hand", cachee: true, pioche: true }], [JOUEUR("player")]);
  if ((m = new RegExp(`^each player exiles all but the bottom (${NUM}) cards of their library face down$`, "i").exec(s))) return corps([{ type: "exilerZone", who: "all", zone: "library", cachee: true, garder: nombre(m[1]!) }]);
  if (/^exile all other permanents you control$/i.test(s)) return corps([{ type: "exilerZone", who: "you", zone: "battlefield" }]);
  if (/^exile all cards from your library face down, then shuffle all cards from your graveyard into your library$/i.test(s)) {
    const lu = effetsDe("shuffle your graveyard into your library");
    return lu && corps([{ type: "exilerZone", who: "you", zone: "library", cachee: true }, ...lu]);
  }
  if ((m = new RegExp(`^(draw (?:a card|\\w+ cards)), then put (${NUM}|a) cards? from your hand on the bottom of your library$`, "i").exec(s))) {
    const lu = effetsDe(m[1]!);
    return lu && corps([...lu, { type: "mainDansBibliotheque", nombre: /^a$/i.test(m[2]!) ? 1 : nombre(m[2]!), ou: "bottom" }]);
  }
  if ((m = /^(draw a card)\. Then if (you don't control [^,."]+), put a card from your hand on the bottom of your library$/i.exec(s))) {
    const lu = effetsDe(m[1]!);
    const ifCond = parseStaticCondition(m[2]!);
    return lu && ifCond && corps([...lu, { type: "mainDansBibliotheque", nombre: 1, ou: "bottom", ifCond }]);
  }
  if ((m = new RegExp(`^look at the top (${NUM}) cards of target player's library, then put them back in any order$`, "i").exec(s))) return corps([{ type: "rangerDessus", target: 0, nombre: nombre(m[1]!) }], [JOUEUR("player")]);
  if ((m = /^(look at the top \w+ cards of your library, then put them back in any order)\. You may shuffle\. (draw a card)$/i.exec(s))) {
    const [a, b, d] = [effetsDe(m[1]!), effetsDe("shuffle your library"), effetsDe(m[2]!)];
    return a && b && d && corps([...a, { type: "commeJoueur", who: "you", facultatif: "mélanger ta bibliothèque ?", effets: b }, ...d]);
  }
  if ((m = /^((?:each player )?mills? \w+ cards)(?:\. Then|\.) you may put (an? [^."]+? card) from your graveyard on top of your library$/i.exec(s))) {
    const lu = effetsDe(m[1]!);
    const filtre = parsePermanentFilterText(m[2]!.replace(/^an? /i, "").replace(/ card$/i, "").replace(/,? or /, " or ").replace(/, /g, " or "));
    return lu && filtre && corps([...lu, { type: "duCimetiere", filtre, vers: "dessus", facultatif: true }]);
  }
  if (/^return to your hand the creature card in your graveyard with the greatest power\. If two or more cards are tied for greatest power, you choose one of them$/i.test(s)) return corps([{ type: "duCimetiere", filtre: { types: ["creature"], notTypes: [] }, vers: "main", plusForte: true }]);
  if ((m = /^put an? ([a-z]+) you control on top of its owner's library$/i.exec(s))) return corps([{ type: "unDesTiensDessus", filtre: { types: [m[1]!.toLowerCase()], notTypes: [] } }]);
  if (/^you may put a land card from your hand onto the battlefield tapped\. If you do, draw a card and repeat this process$/i.test(s)) return corps([{ type: "terrainsEtPioches" }]);
  if (/^target player reveals a card at random from their hand, then loses life equal to that card's mana value$/i.test(s)) return corps([{ type: "revelerAuHasardEtPerdre", target: 0 }], [JOUEUR("player")]);
  // --- Points de vie (119.5) ---
  if (/^each player's life total becomes the highest life total among all players$/i.test(s)) {
    const value = quantityOf("the highest life total among all players", -1);
    return value === null ? null : corps([{ type: "setLife", who: "all", value }]);
  }
  if (/^it becomes equal to your starting life total$/i.test(s)) return corps([{ type: "pvDeDepart" }]);
  if (/^up to one target player's life total becomes half their starting life total, rounded down$/i.test(s)) return corps([{ type: "vieMoitieDeDepart", target: 0 }], [{ ...JOUEUR("player"), upTo: true }]);
  // --- Combat (508.7) ---
  if (/^you may reselect which player or permanent target attacking creature is attacking$/i.test(s)) return corps([{ type: "reorienterAttaque", debut: 0 }], [{ label: "créature attaquante", permanent: { types: ["creature"], notTypes: [], state: "attacking" } }]);
  if (/^for each attacking creature, you may reselect which player or permanent that creature is attacking$/i.test(s)) return corps([{ type: "reorienterAttaque" }]);
  if ((m = /^choose up to (two|three) target attacking creatures\. For each of them, you may reselect which player or permanent that creature is attacking$/i.exec(s))) return corps([{ type: "reorienterAttaque", debut: 0 }], [{ label: "créature attaquante", permanent: { types: ["creature"], notTypes: [], state: "attacking" }, anyNumber: true, distinct: true, max: nombre(m[1]!) }]);
  if ((m = /^(?:it|~) (fights target creature an opponent controls) chosen at random$/i.exec(s))) {
    const lu = complete(`~ ${m[1]!}`);
    return lu && { ...lu, effects: { ...lu.effects, targets: lu.effects.targets.map((t) => ({ ...t, random: true })) } };
  }
  if ((m = /^that creature fights (target creature an opponent controls)$/i.exec(s))) {
    const lu = complete(`~ fights ${m[1]!}`);
    return lu && surEffets(lu, (e) => e.map((x) => (x.type === "fightSelf" ? { ...x, event: true } : x)));
  }
  // --- Groupes ---
  // Dwarven Lightsmith : toi et tes coéquipiers (102.3).
  if ((m = /^creatures your team controls (get [^."]+)$/i.exec(s))) {
    const lu = effetsDe(`creatures you control ${m[1]!}`);
    const [e] = lu ?? [];
    if (lu?.length !== 1 || e?.type !== "grantAll") return null;
    const { controller: _c, ...filter } = e.filter;
    return corps([{ ...e, filter: { ...filter, equipe: true } }]);
  }
  if ((m = /^detain (each [^."]+)$/i.exec(s))) {
    const filtre = parsePermanentFilterText(m[1]!.replace(/^each /i, ""));
    return filtre && corps([{ type: "detenirTous", filtre }]);
  }
  if ((m = /^put an? ([a-z+/1-]+) counter on each creature that convoked (?:it|~)$/i.exec(s))) return corps([{ type: "marqueursConvoqueurs", kind: m[1]!.toLowerCase() }]);
  if (/^destroy all other creatures that share a color with it\. They can't be regenerated$/i.test(s)) return corps([{ type: "detruireMemeCouleur" }]);
  if ((m = /^tap all ([a-z]+)s its controller controls$/i.exec(s))) return corps([{ type: "engagerChezSonControleur", filtre: { types: [m[1]!.toLowerCase()], notTypes: [] } }]);
  if (/^destroy all other creatures that were dealt damage this turn$/i.test(s)) return corps([{ type: "destroyAll", filter: { types: ["creature"], notTypes: [], damagedThisTurn: true }, exceptSelf: true }]);
  if (/^destroy all other creatures you control\. If (?:it|~) was kicked, destroy all other creatures instead$/i.test(s)) {
    const kicke = parseStaticCondition("~ was kicked");
    if (!kicke) return null;
    return corps([{ type: "destroyAll", filter: { types: ["creature"], notTypes: [], controller: "you" }, exceptSelf: true, ifCond: { kind: "not", cond: kicke } }, { type: "destroyAll", filter: { types: ["creature"], notTypes: [] }, exceptSelf: true, ifCond: kicke }]);
  }
  // --- Marqueurs ---
  if (/^move any number of \+1\/\+1 counters from other permanents you control onto ~$/i.test(s)) return corps([{ type: "rassemblerMarqueurs", filtre: { types: [], notTypes: [], controller: "you" } }]);
  if (/^move all \+1\/\+1 counters from all creatures onto (?:it|~)$/i.test(s)) return corps([{ type: "rassemblerMarqueurs", filtre: { types: ["creature"], notTypes: [] }, tous: true }]);
  if (/^you may remove any number of \+1\/\+1 counters from among creatures you control\. If you do, put twice that many \+1\/\+1 counters on ~$/i.test(s)) return corps([{ type: "rassemblerMarqueurs", filtre: { types: ["creature"], notTypes: [], controller: "you" }, retire: true, fois: 2 }]);
  if (/^for each kind of counter on permanents you control, you may put your choice of a \+1\/\+1 counter or a counter of that kind on ~$/i.test(s)) return corps([{ type: "marqueurParGenre" }]);
  if (/^put the same number of each kind of counter on that creature$/i.test(s)) return corps([{ type: "memesMarqueurs" }]);
  // Teyo : « … Put a +1/+1 counter on it if it's a creature. Put a loyalty counter on it if it's a planeswalker ».
  if ((m = /^(target permanent you control gains [a-z]+ until end of turn)\. Put a \+1\/\+1 counter on it if it's a creature\. Put a loyalty counter on it if it's a planeswalker$/i.exec(s))) {
    const lu = complete(m[1]!);
    const si = (type: string) => ({ ifTargetIs: { target: 0, filtre: { types: [type], notTypes: [] } } });
    return lu && lu.effects.targets.length === 1 ? surEffets(lu, (e) => [...e, { type: "counterTarget", target: 0, kind: "+1/+1", count: 1, ...si("creature") } as Effect, { type: "counterTarget", target: 0, kind: "loyalty", count: 1, ...si("planeswalker") } as Effect]) : null;
  }
  if ((m = /^(put an indestructible counter on another target creature you control)\. (Draw a card) if that creature's power is (\d+) or less$/i.exec(s))) {
    const lu = complete(`${m[1]!}. ${m[2]!}`);
    return lu && lu.effects.targets.length === 1 ? surEffets(lu, (e) => [...e.slice(0, -1), ...avecCond(e.slice(-1), { ifTargetIs: { target: 0, filtre: { types: ["creature"], notTypes: [], maxPower: parseInt(m![3]!, 10) } } })]) : null;
  }
  // Gitaxian Anatomist : l'engager est le prix (608.2c) ; déjà engagé, il ne peut pas l'être.
  if ((m = /^you may tap ~\. If you do, ([^"]+)$/i.exec(s))) {
    const lu = complete(`you may tap ~. When you do, ${m[1]!}`);
    const [prix, suite] = lu?.effects.effects ?? [];
    const effets = effetsDe(m[1]!);
    return prix?.type !== "mayPayCost" || !suite || !effets ? null : corps([prix, ...avecCond(effets, { ifPaid: true })]);
  }
  // Fear of Impostors : le contrôleur du sort contrecarré.
  if (/^counter target spell\. Its controller manifests dread$/i.test(s)) {
    const lu = complete("counter target spell. Its controller draws a card");
    const [a, b] = lu?.effects.effects ?? [];
    return lu && a && b?.type === "draw" && lu.effects.effects.length === 2 ? surEffets(lu, () => [a, { type: "commeJoueur", who: b.who, effets: [{ type: "manifestDread" }] }]) : null;
  }
  // Riftsweeper.
  if (/^choose target face-up exiled card\. Its owner shuffles it into their library$/i.test(s)) return corps([{ type: "exileeDansBibliotheque", target: 0 }], [{ label: "carte exilée face visible", exiledFaceUp: true }]);
  // Warren Pilferers : la carte prise, telle qu'elle est dans la main.
  if ((m = /^(return target creature card from your graveyard to your hand)\. If that card is an? ([A-Z][a-z]+) card, (~ [^."]+)$/i.exec(s))) {
    const [a, b] = [complete(m[1]!), effetsDe(m[3]!)];
    return a && b && surEffets(a, (e) => [...e, ...avecCond(b, { ifTargetIs: { target: 0, subtype: m![2]! } })]);
  }
  // --- Modes ---
  // Bumi : « choose up to X, where X is … » n'est pas lu (le nombre de modes est annoncé, 700.2).
  if ((m = new RegExp(`^choose up to (${NUM}) — (•.+)$`, "is").exec(s))) {
    const lu = complete(`choose one or more — ${m[2]!}`);
    const max = nombre(m[1]!);
    return lu?.effects.modes ? { ...lu, effects: { ...lu.effects, modes: { ...lu.effects.modes, min: 0, max: Math.min(max, lu.effects.modes.list.length), aucun: true } } } : null;
  }
  // Illithid Harvester : face cachée, des créatures 2/2 (708.2a).
  if ((m = /^turn any number of target tapped nontoken creatures face down\. They're 2\/2 ([A-Z][a-z]+) creatures$/i.exec(s))) return corps([{ type: "faceCacheeCibles", sousType: m[1]! }], [{ label: "créature non-jeton engagée", permanent: { types: ["creature"], notTypes: [], nontoken: true, state: "tapped" }, anyNumber: true, distinct: true }]);
  // Portal Manipulator.
  if (/^choose target player and any number of target attacking creatures their opponents control\. Those creatures are now attacking that player$/i.test(s)) return corps([{ type: "attaquentCeJoueur", joueur: 0, debut: 1 }], [JOUEUR("player"), { label: "créature attaquante d'un de ses adversaires", permanent: { types: ["creature"], notTypes: [], state: "attacking" }, anyNumber: true, distinct: true }]);
  return null;
}
