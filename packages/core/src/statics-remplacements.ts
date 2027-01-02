/**
 * Remplacements « If … would …, … instead » (614) que les formes particulières de `parseStaticLineRaw` ne lisent pas : dernier recours de `parseStaticLine`.
 *
 * Chaque famille est lue en trois parties : l'événement remplacé (marqueurs, jetons, pioche, regard, meule, gain de PV, blessures, mort, arrivée, défaite), son sujet (le
 * filtre commun `parsePermanentFilter`) et ce qui arrive à la place (une opération, ou des effets lus par `suiteImmediate`). Application : `remplacements-actifs.ts` et les
 * fonctions qui font l'événement (`counterCount`, `tokenCount`, `drawReplacement`, `modifyDamage`, `moveCardTo`…), dans la file 616.1.
 */
import { parseDamageModify } from "./damage-modify.js";
import type { Effect } from "./effects-types.js";
import type { PermanentFilter } from "./effects-types-filtres.js";
import type { ReplaceWho } from "./life-draw-replace.js";
import { RE_TANT_QUE_SI } from "./motifs-phrases.js";
import { parseStaticCondition } from "./statics-conditions.js";
import { COLOR_WORDS, parseCount } from "./statics-filtres.js";
import { filterHooks, parsePermanentFilter, type CountSpec, type StaticAbility, type StaticCondition } from "./statics-types.js";
import { counterKey } from "./counters.js";
import { lireRegleMana, type RegleMana } from "./mana-regle.js";
import { NUMBER_WORDS } from "./text.js";

/** Les statiques de cette famille (réunis à `StaticAbility`). */
export type StatiqueRemplacement =
  /**
   * Marqueurs (614.1a) : ceux mis sur un permanent de `sur` (ou `soi`, ou `equipe` : « a permanent your team controls »), d'une `sorte` ou de toutes ; `acteur` : « if YOU would
   * put … » (seulement ceux que met ce joueur) ; `joueur` : « or on yourself » (Lae'zel). `plus` : autant plus N (négatif : moins, Vizier of Remedies) ; `fois` : deux fois plus.
   */
  | { kind: "marqueursRemplaces"; sur?: PermanentFilter; soi?: true; equipe?: true; joueur?: true; acteur?: true; sorte?: string; plus?: number; fois?: number }
  /** Alms Collector (« two or more cards » : une carte chacun), Quantum Riddler (« one or more » : une de plus) : toute la pioche demandée par une instruction (121.2). */
  | { kind: "lotDePioches"; qui: ReplaceWho; min: number; op: "uneDePlus" | "uneChacun"; when?: StaticCondition }
  /** Bruvac (« twice that many »), The Water Crystal (« plus four ») : les cartes qu'un joueur meule (701.17). */
  | { kind: "meuleRemplacee"; qui: ReplaceWho; plus?: number; fois?: number }
  /** Kenessos (« plus one »), Eligeth (« draw that many cards instead ») : le regard de ce joueur (701.22). */
  | { kind: "regardRemplace"; plus?: number; pioche?: true }
  /** Topography Tracker : « If a creature you control would explore, instead it explores, then it explores again » ; Leader : « …would connive, instead you draw a card, then that creature connives ». */
  | { kind: "actionRemplacee"; action: "explore" | "connive"; filter: PermanentFilter; op: "deuxFois" | "piocherAvant" | /** Twists and Turns : « instead you scry 1, then that creature explores ». */ "regarderAvant" }
  /** Ali from Cairo, Worship, Elderscale Wurm : « damage that would reduce your life total to less than N reduces it to N instead » (120.3a). */
  | { kind: "plancherPv"; pv: number; when?: StaticCondition }
  /** Enduring Angel : « If your life total would be reduced to 0 or less, instead transform this creature and your life total becomes 3. Then if this creature didn't transform this way, you lose the game. » */
  | { kind: "pvSousZero"; pv: number }
  /** Exquisite Archangel, Lich's Mirror : « If you would lose the game, instead … » (104.3, 614.1a). */
  | { kind: "defaiteRemplacee"; effets: Effect[] }
  /** Horizon Stone, Kruphix : « If you would lose unspent mana, that mana becomes colorless instead » (106.4, 500.4). */
  | { kind: "manaDevientIncolore"; /** Ozai (rouge), Omnath (noir) : cette couleur au lieu de l'incolore. */ couleur?: "W" | "U" | "B" | "R" | "G" }
  /** Chromatic Orrery, Oath of Nissa, Vizier of the Menagerie, Sunglasses of Urza : « You may spend [white] mana as though it were mana of any color [to cast planeswalker spells] » (609.4b). */
  | { kind: "depenseLibre"; /** Mycosynth Lattice : « Players may spend … ». */ tous?: true; /** Seul ce mana a ce pouvoir ; absent : tout mana. */ de?: string; /** Il paie seulement cette couleur ; absent : toute couleur. */ pour?: string; /** « mana of any type » : paie aussi {C}. */ type?: true; /** Seulement pour ces sorts. */ regle?: RegleMana }
  /** Yurlok of Scorch Thrash : « A player losing unspent mana causes that player to lose that much life. » (106.4, 119.3). */
  | { kind: "manaPerduBlesse" }
  /** Containment Priest, Hallowed Moonlight : « If a [nontoken] creature would enter and it wasn't cast, exile it instead » ; `soi` : Primeval Spawn (« or no mana was spent to cast it »). */
  | { kind: "arriveeExilee"; jetons?: true; soi?: true }
  /** Dr. McCoy : « If another creature you control with a +1/+1 counter on it would be destroyed, instead remove all +1/+1 counters from it and all damage already dealt to it is healed. » */
  | { kind: "destructionRemplacee"; filter: PermanentFilter; autres?: true; retire: string };

const maj = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const nombre = (t: string): number | undefined => (/^\d+$/.test(t) ? parseInt(t, 10) : NUMBER_WORDS[t.toLowerCase()]);
const QUI: Record<string, ReplaceWho> = { you: "you", "an opponent": "opponent", "a player": "player" };

/** Les effets qui s'exécutent tout de suite, au milieu d'un autre événement (leurs choix passent par `askReplacementChoice`). */
const IMMEDIATS = new Set<Effect["type"]>(["topLook", "topTake", "topRest", "topReveal", "exileTop", "playExiledThisTurn", "life", "token", "namedToken", "draw", "mill", "setLife", "extraTurn", "counterSelf", "counterEvent", "transformSelf", "surLeChamp", "piocheRevelee", "exilerLaSource", "toutMelanger", "pvDeDepart", "loseGame"]);

/**
 * « Look at the top three cards … Put one of those cards into your hand and the rest on the bottom … » (Tomorrow), « Reveal the top three cards … Put all creature cards
 * … » (Sages of the Anima) : lus ailleurs comme un choix d'avant la résolution, ici par la brique « dessus de la bibliothèque », qui pose ses questions sur-le-champ.
 */
function dessusImmediat(e: Effect): Effect[] {
  if (e.type === "digTop" && typeof e.take === "number" && e.rest === "bottom" && Object.keys(e).every((k) => ["type", "count", "take", "reveal", "rest"].includes(k))) {
    return [{ type: "topLook", who: "you", count: e.count, how: "look" }, { type: "topTake", max: e.take, to: "hand" }, { type: "topRest", to: "bottom" }];
  }
  if (e.type === "digPicks" && e.reveal && e.rest === "bottom" && e.picks.length === 1 && Object.keys(e).every((k) => ["type", "count", "picks", "reveal", "rest"].includes(k))) {
    const p = e.picks[0]!;
    if (p.all && p.to === "hand" && p.types?.length === 1 && Object.keys(p).every((k) => ["types", "to", "all"].includes(k))) {
      return [{ type: "topLook", who: "you", count: e.count, how: "reveal" }, { type: "topTake", filtre: [{ mots: p.types }], max: "all", to: "hand" }, { type: "topRest", to: "bottom" }];
    }
  }
  return [e];
}

/** « that player discards a card », « they draw a card » → la même phrase dite à celui qui joue l'effet. */
const enPremierePersonne = (t: string): string =>
  t
    .replace(/\b(?:that player|the player|they) (?:discards?|draws?|mills?|exiles?|reveals?|returns?|loses?|sacrifices?)\b/gi, (x) => `you ${x.split(" ").at(-1)!.replace(/s$/, "")}`)
    .replace(/\btheir (library|graveyard|hand)\b/gi, "your $1")
    .replace(/\bthey may play\b/gi, "you may play");

/** Une action faite sur-le-champ (`surLeChamp`) : phrase à l'impératif ou « each player / each opponent … ». */
function actionSurLeChamp(phrase: string): Extract<Effect, { type: "surLeChamp" }> | null {
  const m = /^(?:(each player|each opponent|you) )?(discard|sacrifice|return|exile)s? (.+)$/i.exec(phrase);
  if (!m) return null;
  const who = !m[1] || /^you$/i.test(m[1]) ? "you" : /opponent/i.test(m[1]) ? "opponents" : "all";
  const verbe = m[2]!.toLowerCase();
  const quoi = m[3]!;
  let k: RegExpExecArray | null;
  if (verbe === "discard") return /^a card$/i.test(quoi) ? { type: "surLeChamp", who, action: "defausser", count: 1 } : null;
  if (verbe === "sacrifice" && /^that many permanents$/i.test(quoi)) return { type: "surLeChamp", who, action: "sacrifier", count: "event", filter: { types: [], notTypes: [] } };
  if (verbe === "exile" && /^that many cards from your graveyard$/i.test(quoi)) return { type: "surLeChamp", who, action: "exilerDuCimetiere", count: "event" };
  if (verbe === "return" && (k = /^an? (permanent|creature|artifact|enchantment|land) (?:they|you) control to its owner's hand$/i.exec(quoi))) {
    return { type: "surLeChamp", who, action: "renvoyer", count: 1, filter: { types: /^permanent$/i.test(k[1]!) ? [] : [k[1]!.toLowerCase()], notTypes: [] } };
  }
  if (verbe === "return" && who === "you" && (k = /^an? (?:(creature|artifact|enchantment|land) )?card from your graveyard to (your hand|the battlefield)$/i.exec(quoi))) {
    return { type: "surLeChamp", who, action: /hand/i.test(k[2]!) ? "reprendre" : "reanimer", count: 1, ...(k[1] ? { types: [k[1].toLowerCase()] } : {}) };
  }
  return null;
}

/**
 * Ce qui arrive à la place d'un événement : des effets sans cible qui s'exécutent sur-le-champ, `null` si une phrase n'est pas lue ainsi.
 * `autre` : le texte parle de celui qui joue l'effet à la troisième personne (« that player discards a card » : une pioche adverse). « that many » vaut le nombre remplacé et « that creature » l'objet de l'événement.
 */
export function suiteImmediate(texte: string, autre = false): Effect[] | null {
  const out: Effect[] = [];
  let reste = texte.trim().replace(/\.$/, "");
  if (autre) reste = enPremierePersonne(reste);
  let m: RegExpExecArray | null;
  if ((m = /^you draw a card and reveal it\. if it's an? (\w+) card, you discard it unless (?:you|they) pay (\d+) life$/i.exec(reste))) return [{ type: "piocheRevelee", types: [m[1]!.toLowerCase()], pv: parseInt(m[2]!, 10) }];
  // « shuffle …, then draw seven cards and your life total becomes 20 » : une phrase par action.
  reste = reste.replace(/ and (?=your life total becomes )/gi, ". ").replace(/^(shuffle your hand, your graveyard, and all permanents you own into your library), then /i, "$1. ");
  const lire = (t: string): boolean => {
    const lu = filterHooks.parseSpell?.(`${maj(t)}.`);
    if (!lu || lu.unknown.length > 0 || lu.targets.length > 0 || lu.effects.length === 0) return false;
    const effets = (lu.effects as Effect[]).flatMap(dessusImmediat);
    if (!effets.every((e) => IMMEDIATS.has(e.type))) return false;
    out.push(...effets);
    return true;
  };
  const phrases = reste.split(/\. +(?=\S)/);
  for (let i = 0; i < phrases.length; i++) {
    const p = phrases[i]!.trim();
    const der = out.at(-1);
    if (/^exile ~$/i.test(p)) out.push({ type: "exilerLaSource" });
    else if (/^your life total becomes equal to your starting life total$/i.test(p)) out.push({ type: "pvDeDepart" });
    else if (/^shuffle your hand, your graveyard, and all permanents you own into your library$/i.test(p)) out.push({ type: "toutMelanger" });
    else if (der?.type === "surLeChamp" && (m = /^if you (can't|discard a card this way|(?:don't|doesn't) discard a card this way), (.+)$/i.exec(p.replace(/^if (?:the|that) player (?:doesn't|don't) /i, "if you don't ")))) {
      const suite = /^you lose the game$/i.test(m[2]!) ? ([{ type: "loseGame", who: "you" }] as Effect[]) : suiteImmediate(m[2]!, autre);
      if (!suite) return null;
      if (/^discard/i.test(m[1]!)) der.siFait = suite;
      else der.sinon = suite;
    } else {
      const action = actionSurLeChamp(p);
      if (action) out.push(action);
      // Les phrases restantes se lisent ensemble (« Look at the top three cards of your library. Put one of those cards into your hand and … »).
      else if (lire(phrases.slice(i).join(". "))) break;
      else if (!lire(p)) return null;
    }
  }
  return out.length > 0 ? out : null;
}

/** « ~ », « a creature you control », « a permanent your team controls », « a creature or planeswalker you control or on yourself ». */
function sujetDesMarqueurs(t: string): Pick<Extract<StatiqueRemplacement, { kind: "marqueursRemplaces" }>, "sur" | "soi" | "equipe" | "joueur"> | null {
  if (/^~$/.test(t)) return { soi: true };
  if (/^a permanent your team controls$/i.test(t)) return { equipe: true };
  const joueur = / or on yourself$/i.test(t);
  const m = /^an? (.+ you control)$/i.exec(t.replace(/ or on yourself$/i, ""));
  const sur = m ? parsePermanentFilter(m[1]!) : null;
  return sur ? { sur, ...(joueur ? { joueur: true as const } : {}) } : null;
}

const SORTE = String.raw`[+-]\d\/[+-]\d|[a-z]+`;

function lireMarqueurs(l: string): StaticAbility | null {
  const passif = new RegExp(`^if one or more (?:(${SORTE}) )?counters would be put on (.+?), (that many plus one|twice that many|that many (?:${SORTE}) counters minus one)(?: of each of those kinds of counters| (${SORTE}) counters)? are put on (?:it|~|that [a-z]+) instead$`, "i").exec(l);
  const actif = passif ? null : new RegExp(`^if you would put one or more (?:(${SORTE}) )?counters on (.+?), put (that many plus one|twice that many)(?: of each of those kinds of counters| (${SORTE}) counters) on (?:it|that [a-z]+(?: or player)?) instead$`, "i").exec(l);
  const m = passif ?? actif;
  if (!m) return null;
  const sujet = sujetDesMarqueurs(m[2]!);
  // La sorte rappelée doit être la même (« one or more charge counters … that many plus one charge counters »).
  if (!sujet || (m[4] ?? m[1]) !== m[1] || (sujet.joueur && !actif)) return null;
  const op = /minus one$/i.test(m[3]!) ? { plus: -1 } : /^twice/i.test(m[3]!) ? { fois: 2 } : { plus: 1 };
  return { kind: "marqueursRemplaces", ...sujet, ...(m[1] ? { sorte: counterKey(m[1]) } : {}), ...(actif ? { acteur: true } : {}), ...op };
}

const JETONS_CONNUS = /^(?:Treasure|Food|Clue|Blood|Vibranium|Gold|Powerstone|Map|Junk|Lander|Mutagen|Shard|Heartwood)$/;
const jetonLisible = (t: string): boolean => /^\d+\/\d+ .+ creature tokens?(?: with .+)?$/i.test(t) && !!filterHooks.parseSpell && filterHooks.parseSpell(`Create a ${t.replace(/\btokens\b/, "token")}.`).unknown.length === 0;

function lireJetons(l: string): StaticAbility | null {
  let m: RegExpExecArray | null;
  const GENRE = "(?:(creature|artifact|[A-Z][a-z]+) )?";
  const minuscule = l.charAt(0).toLowerCase() + l.slice(1);
  // « …, those tokens plus a / an additional <jeton> are created instead » ; « …, instead create those tokens plus an additional <jeton> ».
  if ((m = new RegExp(`^if (?:one or more ${GENRE}tokens would be created under your control, those tokens plus an? (?:additional )?(.+?) are created instead|you would create one or more ${GENRE}tokens, instead create those tokens plus an? (?:additional )?(.+?))$`).exec(minuscule))) {
    const of = m[1] ?? m[3] ?? "any";
    const jeton = (m[2] ?? m[4])!;
    const connu = /^([A-Z][a-z]+) token$/.exec(jeton)?.[1];
    if (/^[A-Z]/.test(of) && !JETONS_CONNUS.test(of)) return null;
    if (connu ? JETONS_CONNUS.test(connu) : jetonLisible(jeton)) return { kind: "tokenExtra", of, token: connu ?? jeton, ...(connu ? { named: true } : {}) };
    return null;
  }
  // Bilbo, Fellow Conspirator : « If you would create a Food token, instead create a Food token and a Treasure token. » : un de plus par jeton de ce nom.
  if ((m = /^if you would create an? ([A-Z][a-z]+) token, instead create an? \1 token and an? ([A-Z][a-z]+) token$/.exec(minuscule)) && JETONS_CONNUS.test(m[1]!) && JETONS_CONNUS.test(m[2]!)) {
    return { kind: "tokenExtra", of: m[1]!, token: m[2]!, named: true, perToken: true };
  }
  // Academy Manufactor : « If you would create a Clue, Food, or Treasure token, instead create one of each. »
  if ((m = /^if you would create an? ((?:[A-Z][a-z]+, )+or [A-Z][a-z]+) token, instead create one of each$/.exec(minuscule))) {
    const noms = m[1]!.split(/, (?:or )?/);
    return noms.every((n) => JETONS_CONNUS.test(n)) ? { kind: "tokenUnDeChaque", noms } : null;
  }
  // Holo-Engineer, Draconic Visitor : « If one or more [artifact] tokens would be created under your control, that many <jetons> are created instead. »
  if ((m = /^if one or more (artifact )?tokens would be created under your control, that many (.+? creature tokens(?: with .+)?) are created instead$/i.exec(l)) && jetonLisible(m[2]!)) {
    return { kind: "tokenReplace", token: m[2]!, of: m[1] ? "artifact" : "any" };
  }
  // Ojer Taq, Deepest Foundation : « … three times that many of those tokens are created instead ».
  if ((m = /^if one or more (creature )?tokens would be created under your control, (twice|three times) that many of those tokens are created instead$/i.exec(l))) {
    return { kind: "tokenDouble", ...(m[1] ? { of: "creature" as const } : {}), ...(/^three/i.test(m[2]!) ? { fois: 3 } : {}) };
  }
  // Flitwing, Lyev Detective : « If you would create one or more tokens, you may create that many Clue tokens instead. »
  if ((m = /^if you would create one or more tokens, you may create that many ([A-Z][a-z]+) tokens instead$/.exec(minuscule)) && JETONS_CONNUS.test(m[1]!)) return { kind: "tokenSubstitute", tokens: [], nomme: m[1]! };
  // Moonlit Meditation, Mirrormind Crown, Esix : « The first time you would create one or more tokens each turn, you may instead create that many tokens that are copies of … ».
  if ((m = /^(?:as long as ~ is attached to a creature, )?the first time you would create one or more tokens (each turn|during each of your turns), you may instead (choose a creature other than ~ and )?create that many tokens that are copies of (enchanted permanent|equipped creature|that creature)$/i.exec(l)) && !!m[2] === /^that/i.test(m[3]!)) {
    return { kind: "tokenSubstitute", tokens: [], copie: m[2] ? "autreCreature" : "hote", premiere: /^each turn$/i.test(m[1]!) ? "tour" : "tonTour" };
  }
  return null;
}

function lirePioches(l: string, when: StaticCondition | undefined): StaticAbility | null {
  let m: RegExpExecArray | null;
  const cond = when ? { when } : {};
  if ((m = /^if (you|an opponent|a player) would draw two or more cards, instead you and that player each draw a card$/i.exec(l)) && !/^you$/i.test(m[1]!)) return { kind: "lotDePioches", qui: QUI[m[1]!.toLowerCase()]!, min: 2, op: "uneChacun", ...cond };
  if (/^if you would draw one or more cards, you draw that many cards plus one instead$/i.test(l)) return { kind: "lotDePioches", qui: "you", min: 1, op: "uneDePlus", ...cond };
  // « If you would draw a card[ while your library has no cards in it], <suite> instead » ; « instead » en tête, ou à la fin de la première phrase.
  if ((m = /^if (you|an opponent|a player) would draw a card( while your library has no cards in it)?( except the first one they draw in each of their draw steps)?, (.+)$/i.exec(l))) {
    const suite = m[4]!;
    const texte = /^instead /i.test(suite) ? suite.slice(8) : / instead(?=\.|$)/i.test(suite.split(/\. /)[0]!) ? suite.replace(/ instead(?=\.|$)/i, "") : null;
    // Hullbreacher : « instead YOU create … » quand un adversaire piocherait ; les deux joueurs dans la même suite : pas lu.
    const parControleur = !/^you$/i.test(m[1]!) && /\byou\b/i.test(texte ?? "");
    if (parControleur && /\b(?:that player|the player|they|their)\b/i.test(texte!)) return null;
    const effets = texte ? suiteImmediate(texte, !/^you$/i.test(m[1]!) && !parControleur) : null;
    if (effets) return { kind: "drawReplace", rep: { who: QUI[m[1]!.toLowerCase()]!, ...(m[2] ? { libraryEmpty: true } : {}), ...(m[3] ? { exceptFirst: true } : {}), effets, ...(parControleur ? { parControleur: true } : {}) }, ...cond };
  }
  return null;
}

function lireBlessures(l0: string, when: StaticCondition | undefined): StaticAbility | null {
  let l = l0;
  let cond = when;
  let m: RegExpExecArray | null;
  // The Rollercrusher Ride : « … to a permanent or player while there are four or more card types among cards in your graveyard, it deals … ».
  if ((m = /^(if .+? would deal .+?) while (.+?), (it deals .+ instead)$/i.exec(l))) {
    const lue = cond ? null : parseStaticCondition(m[2]!);
    if (!lue) return null;
    cond = lue;
    l = `${m[1]!}, ${m[3]!}`;
  }
  // Soul-Scar Mage : « …, put that many -1/-1 counters on that creature instead » ; Szadek : « …, instead put that many +1/+1 counters on ~ and that player mills that many cards ».
  if ((m = /^(if .+? would deal (?:combat |noncombat )?damage to (.+?), )(?:instead (.+)|(.+) instead)$/i.exec(l)) && !/^it deals/i.test((m[3] ?? m[4])!)) {
    const lu = parseDamageModify(`${m[1]!}it deals double that damage instead`);
    const suite = (m[3] ?? m[4])!;
    let k: RegExpExecArray | null;
    const then: Effect[] | null = (k = new RegExp(`^put that many (${SORTE}) counters on that creature$`, "i").exec(suite)) ? [{ type: "counterTarget", target: 0, kind: counterKey(k[1]!), count: 1, x: "event" } as Effect] : suiteImmediate(suite);
    if (lu && !lu.turn && then) return { kind: "damagePrevent", spec: { who: { source: lu.mod.source, ...(lu.mod.combat ? { combat: true } : {}), ...(lu.mod.noncombat ? { noncombat: true } : {}), ...(lu.mod.to ? { to: lu.mod.to } : {}) }, replace: true }, then, ...(cond ? { when: cond } : {}) };
    return null;
  }
  // Dralnu, Nefarious Lich : « If damage would be dealt to ~ / you, <suite> instead[. If you can't, you lose the game]. »
  if ((m = /^if damage would be dealt to (~|you), (.+?) instead(\. if you can't, you lose the game)?$/i.exec(l))) {
    const then = suiteImmediate(`${m[2]!}${m[3] ?? ""}`);
    return then ? { kind: "damagePrevent", spec: { who: { source: {}, to: m[1] === "~" ? { card: { self: true } } : { player: "you" } }, replace: true }, then, ...(cond ? { when: cond } : {}) } : null;
  }
  // Hawkeye : « instead it deals that much damage plus X, where X is ~'s power » ; Fated Firepower : « plus an amount of damage equal to the number of fire counters on ~ ».
  l = l.replace(/, instead (it deals .+)$/i, ", $1 instead").replace(/ plus X, where X is (.+) instead$/i, " plus an amount of damage equal to $1 instead");
  let compte: CountSpec | "force" | undefined;
  if ((m = /^(.+ that much damage plus) an amount of damage equal to (.+) instead$/i.exec(l))) {
    const lue = /^~'s power$/i.test(m[2]!) ? "force" : parseCount(m[2]!.replace(/^the number of /i, ""));
    if (!lue) return null;
    compte = lue;
    l = `${m[1]!} 1 instead`;
  }
  // Neriv : « If a creature you control that entered this turn would deal damage … » : la source se lit par le filtre commun.
  let filtre: PermanentFilter | null = null;
  if ((m = /^if an? (.+? you control that .+?) (would deal .+)$/i.exec(l))) {
    if (!(filtre = parsePermanentFilter(m[1]!))) return null;
    l = `If a creature ${m[2]!}`;
  }
  const dm = parseDamageModify(l);
  if (!dm || dm.turn) return null;
  if (filtre) dm.mod.source = { filter: filtre };
  return { kind: "damageModify", mod: { ...dm.mod, ...(compte ? { op: { kind: "plusCompte" as const, compte } } : {}) }, ...(cond ? { when: cond } : {}) };
}

/** Mana dépensé ou perdu : « You may spend mana as though it were mana of any color … », « A player losing unspent mana … ». */
function lireManaDepense(l: string): StaticAbility | null {
  const m = /^you (?:may|can) spend (white |blue |black |red |green )?mana as though it were (?:mana of any (color|type)|(white|blue|black|red|green) mana)( to cast .+ spells)?$/i.exec(l) ?? /^you (?:may|can) spend ()mana of any (type|color)()( to cast .+ spells)$/i.exec(l);
  if (m) {
    const regle = m[4] ? lireRegleMana(`Spend this mana only${m[4]}`) : undefined;
    if (regle === null) return null;
    const lettre = (w: string | undefined) => (w?.trim() ? COLOR_WORDS[w.trim().toLowerCase()] : undefined);
    const de = lettre(m[1]);
    const pour = lettre(m[3]);
    return { kind: "depenseLibre", ...(de ? { de } : {}), ...(pour ? { pour } : {}), ...(/^type$/i.test(m[2] ?? "") ? { type: true as const } : {}), ...(regle ? { regle } : {}) };
  }
  if (/^a player losing unspent mana causes that player to lose that much life$/i.test(l)) return { kind: "manaPerduBlesse" };
  return null;
}

/** Lit une ligne « If … would …, … instead » (et « Damage that would reduce your life total … ») ; `null` si elle n'est pas de cette famille. */
export function lireRemplacement(ligne: string): StaticAbility | null {
  // « Delirium — », « Arcane Life-support — » : un mot de capacité ou une saveur (207.2c), sans effet.
  let l = ligne.trim().replace(/\.$/, "").replace(/^[A-Z][A-Za-z'!-]*(?: [A-Za-z'!-]+)* — (?=(?:if|as long as|damage) )/i, "").replace(/\bthis (?:creature|enchantment|artifact|equipment|aura|permanent|vehicle)\b/gi, "~");
  if (!/\bwould\b/i.test(l)) return /\bmana\b/i.test(l) ? lireManaDepense(l) : null;
  let when: StaticCondition | undefined;
  const tq = RE_TANT_QUE_SI.exec(l) ?? /^as long as ([^,]+), (damage that would .+)$/i.exec(l) ?? /^if (you control [^,]+), (damage that would .+)$/i.exec(l);
  if (tq && !/^~ is attached to a creature$/i.test(tq[1]!)) {
    const lue = parseStaticCondition(tq[1]!);
    if (!lue) return null;
    when = lue;
    l = tq[2]!;
  }
  let m: RegExpExecArray | null;
  if ((m = /^damage that would reduce your life total to less than (\d+) reduces it to \1 instead$/i.exec(l))) return { kind: "plancherPv", pv: parseInt(m[1]!, 10), ...(when ? { when } : {}) };
  const blessures = lireBlessures(l, when);
  if (blessures) return blessures;
  const pioche = lirePioches(l, when);
  if (pioche) return pioche;
  // Les familles suivantes n'ont pas de condition « as long as ».
  if (when) return null;
  const lu = lireMarqueurs(l) ?? lireJetons(l);
  if (lu) return lu;
  if ((m = /^if (you|an opponent|a player) would mill one or more cards, (?:you|they|that player) mills? (?:(twice) that many cards|that many cards plus (\w+)) instead$/i.exec(l))) {
    const plus = m[3] ? nombre(m[3]) : undefined;
    return m[3] && plus === undefined ? null : { kind: "meuleRemplacee", qui: QUI[m[1]!.toLowerCase()]!, ...(m[2] ? { fois: 2 } : { plus: plus! }) };
  }
  if (/^if you would scry a number of cards, scry that many cards plus one instead$/i.test(l)) return { kind: "regardRemplace", plus: 1 };
  if (/^if you would scry a number of cards, draw that many cards instead$/i.test(l)) return { kind: "regardRemplace", pioche: true };
  if ((m = /^if an? (.+? you control) would explore, instead it explores, then it explores again$/i.exec(l))) {
    const filter = parsePermanentFilter(m[1]!);
    return filter ? { kind: "actionRemplacee", action: "explore", filter, op: "deuxFois" } : null;
  }
  if ((m = /^if an? (.+? you control) would explore, instead you scry 1, then that creature explores$/i.exec(l))) {
    const filter = parsePermanentFilter(m[1]!);
    return filter ? { kind: "actionRemplacee", action: "explore", filter, op: "regarderAvant" } : null;
  }
  if ((m = /^if an? (.+? you control) would connive, instead you draw a card, then that creature connives$/i.exec(l))) {
    const filter = parsePermanentFilter(m[1]!);
    return filter ? { kind: "actionRemplacee", action: "connive", filter, op: "piocherAvant" } : null;
  }
  if (/^if a spell or ability would cause its controller to gain life, that player loses that much life instead$/i.test(l)) return { kind: "lifeGainReplace", rep: { who: "player", op: { kind: "lose" }, parSonEffet: true } };
  if (/^if you would lose unspent mana, that mana becomes colorless instead$/i.test(l)) return { kind: "manaDevientIncolore" };
  if ((m = /^if you would lose unspent mana, that mana becomes (white|blue|black|red|green) instead$/i.exec(l))) return { kind: "manaDevientIncolore", couleur: COLOR_WORDS[m[1]!.toLowerCase()] as "R" };
  if ((m = /^if your life total would be reduced to 0 or less, instead transform ~ and your life total becomes (\d+)\. then if ~ didn't transform this way, you lose the game$/i.exec(l))) return { kind: "pvSousZero", pv: parseInt(m[1]!, 10) };
  if ((m = /^if you would lose the game, instead (.+)$/i.exec(l))) {
    const effets = suiteImmediate(m[1]!);
    return effets ? { kind: "defaiteRemplacee", effets } : null;
  }
  if ((m = /^if a (nontoken )?creature would enter and it wasn't cast, exile it instead$/i.exec(l))) return { kind: "arriveeExilee", ...(m[1] ? {} : { jetons: true as const }) };
  if (/^if ~ would enter and it wasn't cast or no mana was spent to cast it, exile it instead$/i.test(l)) return { kind: "arriveeExilee", soi: true };
  if ((m = /^if (another|an?) (.+?) would be destroyed, instead remove all (\+1\/\+1|[a-z]+) counters from it and all damage already dealt to it is healed$/i.exec(l))) {
    const filter = parsePermanentFilter(m[2]!.replace(/^(.+?) you control (with .+)$/i, "$1 $2"));
    return filter ? { kind: "destructionRemplacee", filter: { ...filter, ...(/ you control /i.test(m[2]!) ? { controller: "you" as const } : {}) }, ...(/^another$/i.test(m[1]!) ? { autres: true as const } : {}), retire: counterKey(m[3]!) } : null;
  }
  return null;
}
