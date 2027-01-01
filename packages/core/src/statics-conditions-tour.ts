/**
 * Conditions sur ce qui s'est passé pendant le tour (« if a permanent you controlled left the battlefield this turn »,
 * « if two or more nonland permanents entered the battlefield under your control this turn ») et autres conditions d'état
 * que `parseStaticCondition` ne lisait pas : comparaisons entre joueurs, négations, « A or B ».
 *
 * Les faits du tour sont notés dans `GameState.journalTour` (`noteFait`, appelé par `emit` et `moveCardTo`), un par objet ;
 * une condition compte ceux qui correspondent (qui, quoi, d'où, vers où). Seulement des faits publics.
 */
import { areTeammates } from "./modes.js";
import { NUMBER_WORDS } from "./text.js";
import { creatureStats, isCreature } from "./combat.js";
import { isCreatureSubtype } from "./statics-couts.js";
import type { CardInstance, CardInstanceId, CastRecord, FaitDuTour, GameState, PlayerId } from "./types.js";
import type { PermanentFilter } from "./effects-types.js";
import { filterHooks, type ConditionTour, type StaticCondition } from "./statics-types.js";

type Lire = (text: string) => StaticCondition | null;
type Journal = Extract<StaticCondition, { kind: "journal" }>;

const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const nombre = (w: string): number | undefined => (/^\d+$/.test(w) ? parseInt(w, 10) : /^(?:an?|another)$/i.test(w) ? 1 : ({ ...NUMBER_WORDS, twenty: 20, thirty: 30 } as Record<string, number>)[w.toLowerCase()]);
const non = (cond: StaticCondition | null): StaticCondition | null => (cond ? { kind: "not", cond } : null);

/** Précisions d'un filtre que le journal garde (ligne de type, jeton, face cachée) ; les autres demanderaient l'état d'alors. */
const PRECISIONS = new Set(["types", "notTypes", "alsoTypes", "subtype", "anySubtype", "notSubtype", "notSubtypes", "legendary", "nontoken", "token", "historic", "basic", "snow", "anyOf", "faceDown", "colors"]);
export function filtreDuJournal(text: string): PermanentFilter | null {
  if (/^permanents?$/i.test(text.trim())) return { types: [], notTypes: [] };
  const f = filterHooks.parse?.(text.trim()) ?? null;
  const ok = (x: PermanentFilter): boolean => Object.keys(x).every((k) => PRECISIONS.has(k)) && (x.anyOf ?? []).every(ok);
  return f && ok(f) ? f : null;
}

/** « a », « another », « two or more », « no » : le nombre demandé de faits. */
function quantite(q: string): { min?: number; max?: number; autre?: true } | null {
  const w = q.trim().toLowerCase();
  if (w === "no") return { max: 0 };
  if (w === "another") return { min: 1, autre: true };
  const n = nombre(w.replace(/ or more$/, ""));
  return n === undefined ? null : { min: n };
}
const Q = "(an?|another|no|\\w+ or more)";
const re = (s: string): RegExp => new RegExp(`^${s}$`, "i");

export function parseConditionTour(t: string, lire: Lire): StaticCondition | null {
  let m: RegExpExecArray | null;
  const journal = (fait: Journal["fait"], q: string, quoi: string | undefined, plus: Partial<Journal> = {}): StaticCondition | null => {
    const n = quantite(q);
    const filtre = quoi === undefined ? undefined : filtreDuJournal(quoi);
    return !n || filtre === null ? null : { kind: "journal", fait, ...n, ...(filtre ? { filtre } : {}), ...plus };
  };

  // --- Arrivées, départs, sacrifices, cimetière, exil ---
  // Raging Battle Mouse, Wary Farmer : « two or more nonland permanents / another creature entered the battlefield under your control this turn ».
  if ((m = re(`${Q} (.+?) entered(?: the battlefield)? under your control this turn`).exec(t))) return journal("arrive", m[1]!, m[2]!, { qui: "you" });
  if ((m = re(`you had ${Q} (.+?) enter(?: the battlefield)? under your control this turn`).exec(t))) return journal("arrive", m[1]!, m[2]!, { qui: "you" });
  // Void (Hylderblade) : « a nonland permanent left the battlefield this turn or a spell was warped this turn » (« or » : plus bas).
  if (/^a spell was warped this turn$/i.test(t)) return { kind: "journal", fait: "distorsion", min: 1 };
  if ((m = re(`${Q} (.+?) you controlled left the battlefield(?: under your control)? this turn`).exec(t))) return journal("part", m[1]!, m[2]!, { qui: "you" });
  if ((m = re(`${Q} (.+?) left the battlefield this turn`).exec(t))) return journal("part", m[1]!, m[2]!);
  // Barrin, Tolarian Archmage : la main est celle du propriétaire (400.3) ; un jeton renvoyé en main y est allé aussi (111.7).
  if ((m = re(`${Q} (.+?) (?:was|were) (?:put into|returned to) your hand from the battlefield this turn`).exec(t))) return journal("part", m[1]!, m[2]!, { proprietaire: "you", vers: "hand" });
  if ((m = re(`${Q} (.+?) (?:was|were) put into (a|your) graveyard from the battlefield this turn`).exec(t))) return journal("part", m[1]!, m[2]!, { vers: "graveyard", ...(/your/i.test(m[3]!) ? { proprietaire: "you" as const } : {}) });
  // Cult Conscript : « a non-Skeleton creature died under your control this turn ».
  if ((m = re(`${Q} (.+?) died under your control this turn`).exec(t))) return journal("part", m[1]!, m[2]!, { qui: "you", vers: "graveyard" });
  if ((m = re(`${Q} creatures? died this turn`).exec(t))) return journal("part", m[1]!, "creature", { vers: "graveyard" });
  if ((m = re(`${Q} cards? left your graveyard this turn`).exec(t))) return journal("cimetiere", m[1]!, undefined, { qui: "you" });
  if ((m = re(`${Q} cards? (?:was|were) put into exile this turn`).exec(t))) return journal("exil", m[1]!, undefined);
  if ((m = re(`you(?:'ve| have)? sacrificed ${Q} (.+?) this turn`).exec(t))) return journal("sacrifie", m[1]!, m[2]!, { qui: "you" });
  if ((m = re("(you|a player|an opponent)(?:'ve| have)? discarded a card this turn").exec(t))) return { kind: "journal", fait: "defausse", min: 1, ...qui(m[1]!) };
  if (/^you(?:'ve| have)? put a counter on a creature this turn$/i.test(t)) return { kind: "journal", fait: "marqueur", min: 1, qui: "you", filtre: { types: ["creature"], notTypes: [] } };
  if (/^you(?:'ve| have)? committed a crime this turn$/i.test(t)) return { kind: "journal", fait: "crime", min: 1, qui: "you" };
  if (/^you (?:didn't play|haven't played) a land this turn$/i.test(t)) return { kind: "journal", fait: "terrain", max: 0, qui: "you" };

  // --- Sorts lancés ce tour ---
  // Arclight Phoenix, Rhino, Sandstalker Moloch.
  if (/^you (?:didn't|haven't) cast a spell(?: this turn)?$/i.test(t) && / this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "castThisTurn", max: 0 };
  if (/^you haven't cast a spell from your hand this turn$/i.test(t)) return { kind: "sortsLances", qui: "you", deLaMain: true, max: 0 };
  if (/^you didn't cast a creature spell this turn$/i.test(t)) return { kind: "sortsLances", qui: "you", types: ["creature"], max: 0 };
  if ((m = /^you(?:'ve| have) cast (an?|\w+ or more) instant (?:or|and|and\/or) sorcery spells? this turn$/i.exec(t)) && nombre(m[1]!.replace(/ or more$/i, "")) !== undefined) return { kind: "sortsLances", qui: "you", types: ["instant", "sorcery"], min: nombre(m[1]!.replace(/ or more$/i, ""))! };
  // Relic Runner : « you've cast a historic spell this turn » (700.6 : artefact, légendaire ou saga).
  if (/^you(?:'ve| have) cast a historic spell this turn$/i.test(t)) return { kind: "sortsLances", qui: "you", types: ["artifact", "legendary", "saga"], min: 1 };
  // Mage Duel : « you've cast another instant or sorcery spell this turn » (le sort lancé n'est pas encore dans l'historique : tout autre sort compte).
  if ((m = /^you(?:'ve| have) cast another (instant (?:or|and|and\/or) sorcery|creature|noncreature|artifact|enchantment|instant|sorcery) spell this turn$/i.exec(t))) return { kind: "sortsLances", qui: "you", types: /instant/i.test(m[1]!) && /sorcery/i.test(m[1]!) ? ["instant", "sorcery"] : /^noncreature$/i.test(m[1]!) ? ["artifact", "enchantment", "instant", "sorcery", "planeswalker", "battle", "land"] : [m[1]!.toLowerCase()], min: 1, autre: true };
  // Ertai's Scorn : « an opponent cast two or more spells this turn » (un même adversaire).
  if ((m = /^an opponent (?:has )?cast (\w+) or more spells this turn$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "sortsLances", qui: "opponent", min: nombre(m[1]!)!, parJoueur: true };
  if ((m = /^you(?:'ve| have) cast a spell with mana value (\d+) or greater this turn$/i.exec(t))) return { kind: "sortsLances", qui: "you", minMv: parseInt(m[1]!, 10), min: 1 };
  if ((m = /^an opponent (?:has )?cast an? (white|blue|black|red|green)(?: (?:and\/or|or) (white|blue|black|red|green))? spell this turn$/i.exec(t))) return { kind: "sortsLances", qui: "opponent", couleurs: [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => COULEURS[c.toLowerCase()]!), min: 1 };

  // Refraction Trap : « an opponent cast a red instant or sorcery spell this turn » (couleur et types ensemble).
  if ((m = /^an opponent (?:has )?cast an? (white|blue|black|red|green) (instant (?:or|and\/or) sorcery|creature|artifact|enchantment|instant|sorcery) spell this turn$/i.exec(t))) return { kind: "sortsLances", qui: "opponent", couleurs: [COULEURS[m[1]!.toLowerCase()]!], types: /instant/i.test(m[2]!) && /sorcery/i.test(m[2]!) ? ["instant", "sorcery"] : [m[2]!.toLowerCase()], min: 1 };
  // Pièges (Baloth Cage Trap, Whiplash Trap, Lavaball Trap, Permafrost Trap) : « an opponent had an artifact / two or more creatures / a green creature enter the battlefield under their control this turn ».
  if ((m = re(`an opponent had ${Q} (.+?) enter(?: the battlefield)? under their control this turn`).exec(t))) return journal("arrive", m[1]!, m[2]!, { qui: "opponent" });
  // Runeflare Trap, Needlebite Trap, Ravenous Trap : ce que les adversaires ont fait ce tour.
  if ((m = /^an opponent (?:drew|has drawn) (\w+) or more cards this turn$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "player", whose: "opponent", stat: "drawnThisTurn", min: nombre(m[1]!)! };
  if (/^an opponent gained life this turn$/i.test(t)) return { kind: "player", whose: "opponent", stat: "lifeGainedThisTurn", min: 1 };
  if ((m = /^an opponent had (\w+) or more cards put into their graveyard from anywhere this turn$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "player", whose: "opponent", stat: "cardsToGraveyardThisTurn", min: nombre(m[1]!)! };
  // Archive Trap : « an opponent searched their library this turn ».
  if (/^an opponent searched their library this turn$/i.test(t)) return { kind: "journal", fait: "cherche", min: 1, qui: "opponent" };
  // Inferno Trap : « you've been dealt damage by two or more creatures this turn » (créatures distinctes).
  if ((m = /^you(?:'ve| have) been dealt damage by (\w+) or more creatures this turn$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "journal", fait: "degats", min: nombre(m[1]!)!, qui: "you" };
  // Summoning Trap : « a creature spell you cast this turn was countered by a spell or ability an opponent controlled ».
  if ((m = /^an? (creature) spell you cast this turn was countered by a spell or ability an opponent controlled$/i.exec(t))) return journal("contre", "a", m[1]!, { qui: "you", par: "opponent" });
  // Cobra Trap : « a noncreature permanent under your control was destroyed this turn by a spell or ability an opponent controlled ».
  if ((m = /^an? (noncreature permanent) under your control was destroyed this turn by a spell or ability an opponent controlled$/i.exec(t))) return journal("detruit", "a", m[1]!, { qui: "you", par: "opponent" });
  // Arrow Volley Trap, Lethargy Trap, Pitfall Trap, Nemesis Trap, Slingbow Trap : les créatures qui attaquent en ce moment, tous les joueurs ensemble.
  if ((m = /^(?:(exactly|at least) )?(\w+) or more creatures are attacking$/i.exec(t)) && nombre(m[2]!) !== undefined) return { kind: "count", count: { kind: "permanents", filter: { types: ["creature"], whose: "all", attacking: true } }, min: nombre(m[2]!)! };
  if ((m = /^exactly (\w+) creatures? (?:is|are) attacking$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "count", count: { kind: "permanents", filter: { types: ["creature"], whose: "all", attacking: true } }, min: nombre(m[1]!)!, max: nombre(m[1]!)! };
  if ((m = /^an? (white|blue|black|red|green) creature(?: with (flying))? is attacking$/i.exec(t))) return { kind: "count", count: { kind: "permanents", filter: { types: ["creature"], whose: "all", attacking: true, colors: [COULEURS[m[1]!.toLowerCase()]!], ...(m[2] ? { withKeyword: { keywords: ["flying"] } } : {}) } }, min: 1 };
  // Land Grant : « you have no land cards in hand ».
  if ((m = /^you have no (\w+) cards in (?:your )?hand$/i.exec(t))) return { kind: "not", cond: { kind: "handHas", cardType: m[1]!.toLowerCase() } };

  // --- Combat ---
  // Meute (Battle Cry Goblin) : la force totale au moment de la déclaration (508.1), même si elle change ensuite.
  if ((m = /^you attacked with creatures with total power (\d+) or greater this combat$/i.exec(t))) return { kind: "forceAttaque", min: parseInt(m[1]!, 10) };
  if (/^you didn't attack with a creature this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "attackedThisTurn", max: 0 };
  if (/^no creatures attacked this turn$/i.test(t)) return { kind: "player", whose: "everyone", stat: "attackedThisTurn", max: 0 };

  // --- Points de vie, main, bibliothèque ---
  if (/^you didn't lose life this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "lifeLostThisTurn", max: 0 };
  if (/^you gained and lost life this turn$/i.test(t)) return { kind: "all", conds: [{ kind: "player", whose: "you", stat: "lifeGainedThisTurn", min: 1 }, { kind: "player", whose: "you", stat: "lifeLostThisTurn", min: 1 }] };
  if ((m = /^a player lost (\w+) or more life this turn$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "player", whose: "someone", stat: "lifeLostThisTurn", min: nombre(m[1]!)! };
  if (/^you(?:'ve| have) drawn more than one card this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "drawnThisTurn", min: 2 };
  if (/^you(?:'ve| have) activated a loyalty ability this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "loyaltyActivatedThisTurn", min: 1 };
  // The End : « costs {2} less to cast if your life total is 5 or less ».
  if ((m = /^your life total is (\d+) or (less|fewer|more|greater)$/i.exec(t))) return { kind: "player", whose: "you", stat: "life", ...(/^(?:less|fewer)$/i.test(m[2]!) ? { max: parseInt(m[1]!, 10) } : { min: parseInt(m[1]!, 10) }) };
  // Skullcage : « … unless they have exactly three or exactly four cards in hand ».
  if ((m = /^you have exactly (\w+)(?: or exactly (\w+))? cards in hand$/i.exec(t))) {
    const ns = [m[1]!, m[2]].filter((w): w is string => !!w).map(nombre);
    if (ns.every((n) => n !== undefined)) {
      const conds = ns.map((n): StaticCondition => ({ kind: "player", whose: "you", stat: "hand", min: n!, max: n! }));
      return conds.length === 1 ? conds[0]! : { kind: "any", conds };
    }
  }
  if ((m = /^you have exactly (\w+) life$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "life", min: nombre(m[1]!)!, max: nombre(m[1]!)! };
  // Bhaal, Bane, Myrkul : « your life total is less than or equal to half your starting life total » ; Path of Bravery : « … greater than or equal to your starting life total ».
  if (/^your life total is less than or equal to half your starting life total$/i.test(t)) return { kind: "player", whose: "you", stat: "atMostHalfStartingLife", min: 1 };
  // Sigarda's Splendor : « your life total is greater than or equal to the last noted life total for this enchantment ».
  if ((m = /^your life total is (greater than or equal to|greater than|less than) the last noted life total for (?:~|this \w+)$/i.exec(t))) {
    const w = m[1]!.toLowerCase();
    return { kind: "player", whose: "you", stat: "lifeAboveNoted", ...(w === "less than" ? { max: -1 } : w === "greater than" ? { min: 1 } : { min: 0 }) };
  }
  if (/^your life total is (?:greater than or equal to|at least) your starting life total$/i.test(t)) return { kind: "player", whose: "you", stat: "lifeAboveStart", min: 0 };
  if (/^your life total is less than your starting life total$/i.test(t)) return { kind: "player", whose: "you", stat: "lifeAboveStart", max: -1 };
  if (/^your life total is greater than your starting life total$/i.test(t)) return { kind: "player", whose: "you", stat: "lifeAboveStart", min: 1 };
  if ((m = /^you have at least (\d+) life more than your starting life total$/i.exec(t))) return { kind: "player", whose: "you", stat: "lifeAboveStart", min: parseInt(m[1]!, 10) };
  if ((m = /^you have (\w+) or more cards in your library$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "library", min: nombre(m[1]!)! };
  if ((m = /^(a|each) player has (\w+) or (fewer|less|more) (life|cards? in hand)$/i.exec(t)) && nombre(m[2]!) !== undefined) {
    const n = nombre(m[2]!)!;
    return { kind: "player", whose: /^a$/i.test(m[1]!) ? "someone" : "everyone", stat: /life/i.test(m[4]!) ? "life" : "hand", ...(/^more$/i.test(m[3]!) ? { min: n } : { max: n }) };
  }
  // Howltooth Hollow : « each player has no cards in hand » ; Shelldock Isle : « a library has twenty or fewer cards in it » ; Cecily : « you have eleven or more cards in your hand ».
  if (/^each player has no cards in hand$/i.test(t)) return { kind: "player", whose: "everyone", stat: "hand", max: 0 };
  if ((m = /^a library has (\w+) or fewer cards in it$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "player", whose: "someone", stat: "library", max: nombre(m[1]!)! };
  if ((m = /^you have (\w+) or more cards in your hand$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "hand", min: nombre(m[1]!)! };
  if ((m = /^you have more (life|cards in hand) than (an|each) opponent$/i.exec(t))) return { kind: "plusQue", stat: /life/i.test(m[1]!) ? "life" : "hand", que: /^an$/i.test(m[2]!) ? "opponent" : "eachOpponent" };
  if (/^you have the most life or (?:are )?tied for (?:the )?most life$/i.test(t)) return { kind: "plusQue", stat: "life", que: "tied" };

  // Wild Dogs, Sokenzan Renegade, Wild Mammoth : un joueur seul en tête.
  if ((m = /^a player (?:has more (life|cards in hand)|controls more (.+)) than each other player$/i.exec(t))) {
    const de = m[2] ? filterHooks.parse?.(m[2]) : /life/i.test(m[1]!) ? "vie" : "main";
    return de ? { kind: "enTete", de } : null;
  }
  if (/^you control each creature on the battlefield with the greatest power$/i.test(t)) return { kind: "plusFortes" };

  // --- Permanents ---
  if ((m = /^you don't control an? (.+)$/i.exec(t))) return non(lire(`you control a ${m[1]!}`));
  if ((m = /^you don't control another (.+)$/i.exec(t))) return non(lire(`you control another ${m[1]!}`));
  if ((m = /^you control an? ([a-z]+) and an? ([a-z]+)$/i.exec(t))) {
    const a = lire(`you control a ${m[1]!}`);
    const b = lire(`you control a ${m[2]!}`);
    return a && b ? { kind: "all", conds: [a, b] } : null;
  }
  if ((m = /^you control no (.+?) other than ~$/i.exec(t))) return non(lire(`you control another ${singulier(m[1]!)}`));
  if ((m = /^you control exactly (\w+) (.+)$/i.exec(t)) && nombre(m[1]!) !== undefined) {
    const n = nombre(m[1]!)!;
    const c = lire(`you control ${n} or more ${/s$/i.test(m[2]!) ? m[2]! : `${m[2]!}s`}`);
    return c?.kind === "count" && c.min === n ? { ...c, max: n } : null;
  }
  if ((m = /^you(?:r opponents)? control no (.+)$/i.exec(t)) && /^your opponents/i.test(t)) return lire(`no opponent controls a ${singulier(m[1]!)}`);
  if ((m = /^(?:there are no (.+) on the battlefield|no (.+) are on the battlefield)$/i.exec(t))) return non(lire(`any player controls a ${singulier((m[1] ?? m[2])!)}`));

  // --- Cimetière ---
  if ((m = /^(\w+ or more (?:\w+ )?cards) are in your graveyard$/i.exec(t))) return lire(`there are ${m[1]!} in your graveyard`);
  if ((m = /^there are fewer than (\w+) (.*cards) in your graveyard$/i.exec(t))) return non(lire(`there are ${m[1]!} or more ${m[2]!} in your graveyard`));

  // Nether Spirit, Ashen Ghoul : la place de la source dans le cimetière (404.2 : l'ordre ne change pas).
  if (/^~ is the only creature card in your graveyard$/i.test(t)) return { kind: "cimetiereSource", seule: true };
  if ((m = /^(\w+) or more creature cards are above ~$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "cimetiereSource", auDessus: nombre(m[1]!)! };

  // --- La source, ou le permanent auquel elle est attachée ---
  if (/^~ didn't attack this turn$/i.test(t)) return { kind: "not", cond: { kind: "self", state: "attackedThisTurn" } };
  if (/^~ attacked this turn$/i.test(t)) return { kind: "self", state: "attackedThisTurn" };
  // Clockwork Steed, Kjeldoran Home Guard : « At end of combat, if ~ attacked or blocked this combat, … » (le combat en cours).
  if (/^~ attacked or blocked this combat$/i.test(t)) return { kind: "self", state: "attackedOrBlockedThisCombat" };
  if (/^(?:~|it) attacked or blocked this turn$/i.test(t)) return { kind: "any", conds: [{ kind: "self", state: "attackedThisTurn" }, { kind: "self", state: "didBlockThisTurn" }] };
  if (/^~ is blocked$/i.test(t)) return { kind: "self", state: "blocked" };
  if (/^~ is attacking or blocking$/i.test(t)) return { kind: "any", conds: [{ kind: "self", state: "attacking" }, { kind: "self", state: "blocking" }] };
  if (/^(?:~|it) (?:was|wasn't) blocking$/i.test(t)) return /wasn't/i.test(t) ? { kind: "not", cond: { kind: "self", state: "blocking" } } : { kind: "self", state: "blocking" };
  if (/^(?:~|it) was blocked this turn$/i.test(t)) return { kind: "self", state: "blockedThisTurn" };
  if (/^~ attacked this combat$/i.test(t)) return { kind: "self", state: "attackedThisCombat" };
  // Moon-Circuit Hacker : « unless this creature entered this turn ».
  if (/^~ entered(?: the battlefield)? this turn$/i.test(t)) return { kind: "self", state: "enteredThisTurn" };
  // Erg Raiders : « unless it came under your control this turn » (302.6 : le contrôle continu depuis le début du tour).
  if (/^it came under your control this turn$/i.test(t)) return { kind: "self", state: "controleCeTour" };
  if (/^~ didn't enter(?: the battlefield)? this turn$/i.test(t)) return { kind: "not", cond: { kind: "self", state: "enteredThisTurn" } };
  if ((m = /^~ is(n't| not)? (renowned|suspected|monstrous)$/i.exec(t))) {
    const c: StaticCondition = { kind: "etatSource", etat: m[2]!.toLowerCase() as "renowned" | "suspected" | "monstrous" };
    return m[1] ? { kind: "not", cond: c } : c;
  }
  if (/^~ dealt damage to an opponent this turn$/i.test(t)) return { kind: "etatSource", etat: "blesseAdversaire" };
  if (/^~ isn't a token$/i.test(t)) return { kind: "not", cond: { kind: "etatSource", etat: "token" } };
  if (/^~ is an enchantment$/i.test(t)) return { kind: "etatSource", etat: "enchantment" };
  if (/^~ is a creature$/i.test(t)) return { kind: "etatSource", etat: "creature" };
  if ((m = /^~ isn't an? (creature)$/i.exec(t))) return { kind: "not", cond: { kind: "etatSource", etat: "creature" } };
  if (/^~ is enchanted or equipped$/i.test(t)) return { kind: "any", conds: [{ kind: "self", state: "enchanted" }, { kind: "self", state: "equipped" }] };
  if ((m = /^~ doesn't have an? ([^ ]+) counter on it$/i.exec(t))) return { kind: "selfCounters", counter: m[1]!.toLowerCase(), max: 0 };
  if ((m = /^~ has fewer than (\w+) ([^ ]+) counters on it$/i.exec(t)) && nombre(m[1]!) !== undefined) return { kind: "selfCounters", counter: m[2]!.toLowerCase(), max: nombre(m[1]!)! - 1 };
  if ((m = /^(?:enchanted|equipped) (?:creature|permanent|land|artifact)(?: is (tapped|untapped|an? .+)|'s (power|toughness) is (\d+) or (greater|less))$/i.exec(t))) {
    const quoi = m[2] ? `creature with ${m[2]} ${m[3]} or ${m[4]}` : /tapped$/i.test(m[1]!) ? `${m[1]!} permanent` : m[1]!.replace(/^an? /i, "");
    const filtre = filterHooks.parse?.(quoi) ?? null;
    return filtre ? { kind: "hote", filtre } : null;
  }

  // --- « A or B », « A and B » : chaque moitié est une condition complète ---
  // Gilded Cerodon : « you control a Desert or there is a Desert card in your graveyard ».
  for (const [mot, kind] of [[" or ", "any"], [" and ", "all"]] as const) {
    for (let i = t.indexOf(mot); i >= 0; i = t.indexOf(mot, i + 1)) {
      const b = t.slice(i + mot.length);
      if (!/^(?:you|there|an?|~|your|no|that) /i.test(b)) continue;
      const conds = [lire(t.slice(0, i)), lire(b)];
      if (conds[0] && conds[1]) return { kind, conds: conds as StaticCondition[] };
    }
  }
  return null;
}

const singulier = (np: string): string => np.replace(/(\S+)$/, (w) => (/ies$/.test(w) ? w.replace(/ies$/, "y") : w.replace(/s$/, "")));
const qui = (sujet: string): Pick<Journal, "qui"> => (/^you$/i.test(sujet) ? { qui: "you" } : /^an opp/i.test(sujet) ? { qui: "opponent" } : {});

// ---------------------------------------------------------------------------------------------
// Le journal du tour

/** Note un fait public du tour. Des jetons identiques arrivés ou partis à la suite partagent une entrée (`n`). */
export function noteFait(g: GameState, fait: FaitDuTour): void {
  if (g.journalTour?.turn !== g.turn.number) g.journalTour = { turn: g.turn.number, faits: [] };
  const faits = g.journalTour.faits;
  const dernier = faits[faits.length - 1];
  if (dernier && !fait.id && !dernier.id && dernier.k === fait.k && dernier.p === fait.p && dernier.prop === fait.prop && dernier.types === fait.types && dernier.vers === fait.vers && dernier.jeton === fait.jeton && dernier.genre === fait.genre && (dernier.marqueurs ?? []).join() === (fait.marqueurs ?? []).join() && dernier.toutType === fait.toutType && (dernier.couleurs ?? []).join() === (fait.couleurs ?? []).join() && dernier.par === fait.par && dernier.chez === fait.chez && dernier.modifie === fait.modifie && dernier.genre === fait.genre) {
    dernier.n = (dernier.n ?? 1) + 1;
    return;
  }
  faits.push(fait);
}

/** « another spell » : sans le sort de la source, déjà dans l'historique quand il est sur la pile ou devenu un permanent (au moment du coût, il n'y est pas encore). */
export function sansLeSortDeLaSource(sorts: CastRecord[], source: CardInstance): CastRecord[] {
  if (source.zone !== "stack" && source.zone !== "battlefield") return sorts;
  const i = sorts.map((r) => r.cardId).lastIndexOf(source.instanceId);
  return i < 0 ? sorts : sorts.filter((_, k) => k !== i);
}

/** Combien de faits du tour correspondent, du point de vue du contrôleur de `source`. */
export function comptJournal(g: GameState, c: Journal, source: CardInstance): number {
  if (g.journalTour?.turn !== g.turn.number) return 0;
  const moi = source.controllerId;
  const adversaire = (id: PlayerId | undefined) => !!id && id !== moi && !areTeammates(g, id, moi);
  let total = 0;
  for (const f of g.journalTour.faits) {
    if (f.k !== c.fait) continue;
    if (c.qui && !(c.qui === "you" ? f.p === moi : adversaire(f.p))) continue;
    if (c.proprietaire && f.prop !== moi) continue;
    if (c.vers && f.vers !== c.vers) continue;
    if (c.filtre && !faitCorrespond(f, c.filtre)) continue;
    if (c.par && !adversaire(f.par)) continue;
    if (c.genre && f.genre !== c.genre) continue;
    if (c.chez && f.chez !== moi) continue;
    if (c.modifie && !f.modifie) continue;
    if (c.source && f.id !== source.instanceId) continue;
    if (c.avecMarqueur && !f.marqueurs?.includes(c.avecMarqueur)) continue;
    if (c.autre && f.id && f.id === source.instanceId) continue;
    total += f.n ?? 1;
  }
  // « another » : une source qui est un jeton arrivé ce tour est comptée dans une entrée sans identifiant.
  if (c.autre && c.fait === "arrive" && source.isToken && source.enteredTurn === g.turn.number && total > 0) total--;
  return total;
}

export function faitCorrespond(f: FaitDuTour, filtre: PermanentFilter): boolean {
  if (filtre.anyOf) {
    const { anyOf, types: _t, ...reste } = filtre;
    return anyOf.some((x) => faitCorrespond(f, { ...reste, ...x }));
  }
  const ligne = f.types ?? "";
  const a = (type: string) => new RegExp(`\\b${type}\\b`, "i").test(ligne);
  const sous = (s: string) => new RegExp(`\\b${s}\\b`).test(ligne.split("—")[1] ?? "") || (!!f.toutType && isCreatureSubtype(s));
  if (filtre.types.length > 0 && !filtre.types.some(a)) return false;
  if (filtre.notTypes.some(a) || (filtre.alsoTypes ?? []).some((x) => !a(x))) return false;
  if (filtre.subtype && !sous(filtre.subtype)) return false;
  if (filtre.anySubtype && !filtre.anySubtype.some(sous)) return false;
  if (filtre.notSubtype && sous(filtre.notSubtype)) return false;
  if (filtre.notSubtypes?.some(sous)) return false;
  if (filtre.legendary && !a("Legendary")) return false;
  if (filtre.basic && !a("Basic")) return false;
  if (filtre.snow && !a("Snow")) return false;
  if (filtre.historic && !(a("Legendary") || a("Artifact") || a("Saga"))) return false;
  if (filtre.nontoken && f.jeton) return false;
  if (filtre.token && !f.jeton) return false;
  if (filtre.faceDown !== undefined && !!f.cache !== filtre.faceDown) return false;
  if (filtre.colors && !filtre.colors.some((c) => f.couleurs?.includes(c))) return false;
  return true;
}

/** Les joueurs qui ont le plus (`min` : le moins) de points de vie, de cartes en main ou de permanents de ce filtre. */
export function joueursEnTete(g: GameState, de: "vie" | "main" | PermanentFilter, min = false): PlayerId[] {
  const joueurs = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
  const n = (id: PlayerId) => (de === "vie" ? g.players[id]!.life : de === "main" ? g.players[id]!.zones.hand.length : g.players[id]!.zones.battlefield.filter((x) => filterHooks.match?.(g, g.cards[x]!, de, id)).length);
  const valeurs = joueurs.map(n);
  const extreme = min ? Math.min(...valeurs) : Math.max(...valeurs);
  return joueurs.filter((_, i) => valeurs[i] === extreme);
}

/** Les conditions propres à ce module (voir `parseConditionTour`). */
export function conditionTourHolds(g: GameState, cond: ConditionTour, source: CardInstance): boolean {
  const moi = source.controllerId;
  const adversaires = g.turnOrder.filter((id) => id !== moi && !g.players[id]!.hasConceded && !areTeammates(g, id, moi));
  const borne = (n: number, c: { min?: number; max?: number }) => (c.min === undefined || n >= c.min) && (c.max === undefined || n <= c.max);
  switch (cond.kind) {
    case "journal":
      return borne(comptJournal(g, cond, source), cond);
    case "handHas":
      return g.players[moi]!.zones.hand.some((id) => new RegExp(`\\b${cond.cardType}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
    case "sortsLances": {
      const joueurs = cond.qui === "you" ? [moi] : adversaires;
      const sortsDe = (ids: PlayerId[]) => ids.flatMap((id) => (g.players[id]!.castHistory?.turn === g.turn.number ? g.players[id]!.castHistory!.spells : []));
      const sorts = cond.autre ? sansLeSortDeLaSource(sortsDe(joueurs), source) : sortsDe(joueurs);
      const compte = (liste: typeof sorts) =>
        liste.filter(
        (r) =>
          (!cond.deLaMain || r.fromHand) &&
          (!cond.types || cond.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(r.typeLine))) &&
          (cond.minMv === undefined || r.manaValue >= cond.minMv) &&
          (!cond.couleurs || cond.couleurs.some((c) => r.colors.includes(c))),
      ).length;
      const n = cond.parJoueur ? Math.max(0, ...joueurs.map((id) => compte(sortsDe([id])))) : compte(sorts);
      return borne(n, cond);
    }
    case "forceAttaque":
      return (g.combat?.declaredPower?.[moi] ?? 0) >= cond.min;
    case "cimetiereSource": {
      // Le dessus du cimetière est à la fin de la liste.
      const pile = g.players[source.ownerId]!.zones.graveyard;
      const i = pile.indexOf(source.instanceId);
      if (i < 0) return false;
      const creatures = (ids: CardInstanceId[]) => ids.filter((id) => /\bCreature\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine.split("//")[0] ?? ""));
      return cond.seule ? creatures(pile).join() === source.instanceId : creatures(pile.slice(i + 1)).length >= cond.auDessus!;
    }
    case "enTete":
      return joueursEnTete(g, cond.de).length === 1;
    case "plusFortes": {
      const creatures = Object.values(g.cards).filter((c) => c.zone === "battlefield" && isCreature(g, c));
      const forces = creatures.map((c) => creatureStats(g, c).power);
      const max = Math.max(...forces);
      return creatures.length > 0 && creatures.every((c, i) => forces[i]! < max || c.controllerId === moi);
    }
    case "plusQue": {
      const de = (id: PlayerId) => (cond.stat === "life" ? g.players[id]!.life : g.players[id]!.zones.hand.length);
      if (cond.que === "tied") return g.turnOrder.every((id) => g.players[id]!.hasConceded || de(id) <= de(moi));
      return cond.que === "opponent" ? adversaires.some((id) => de(moi) > de(id)) : adversaires.every((id) => de(moi) > de(id));
    }
    case "etatSource":
      if (cond.etat === "blesseAdversaire") return source.damagedPlayers?.turn === g.turn.number && source.damagedPlayers.players.some((id) => id !== moi && !areTeammates(g, id, moi));
      if (cond.etat === "token") return !!source.isToken;
      if (cond.etat === "creature") return source.zone === "battlefield" && isCreature(g, source);
      if (cond.etat === "enchantment") return source.zone === "battlefield" && (filterHooks.match?.(g, source, { types: ["enchantment"], notTypes: [] }, moi) ?? false);
      if (cond.etat === "echappee") return source.zone === "battlefield" && !!source.escaped;
      return !!source[cond.etat as Exclude<typeof cond.etat, "enchantment">];
    case "hote": {
      const hote = source.attachedTo ? g.cards[source.attachedTo] : undefined;
      return !!hote && (filterHooks.match?.(g, hote, cond.filtre, moi) ?? false);
    }
  }
}
