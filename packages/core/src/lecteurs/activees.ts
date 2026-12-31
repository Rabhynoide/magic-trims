/**
 * Capacités activées et de loyauté : les corps de capacité que les autres lecteurs ne lisent pas, en dernier recours.
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `reecrireCout` (le coût d'une capacité activée) : le même coût dit comme `parseActivationCost` l'attend, essayé seulement si le coût n'est pas lu ;
 *   - `relireActivee` (texte d'un corps entier) : la même chose dite autrement (`REECRITURES`), gardée seulement si tout est alors lu ;
 *   - `lireActivee` (une phrase) : effets propres à cette famille, exécutés par `spell-exec/activees.ts`.
 */
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { knownKeyword } from "../effects-support.js";
import { offsetTargets } from "../effects-match.js";
import type { Effect, PermanentFilter, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OptionJoueur } from "../effects-types-effets-19.js";
import { COLORS } from "../effects-filters.js";
import { keywordList, NUMBER_WORDS } from "../text.js";
import { quantityOf } from "../effects-variable.js";
import { parsePermanentAbilities } from "../triggers.js";
import type { CountSpec } from "../statics-types.js";
import { lireCorpsActive } from "./activees-suite.js";
import type { Lecture } from "./contexte.js";

type Reecriture = [RegExp, string | ((...a: string[]) => string)];
type Lire = (texte: string) => { targets: TargetSpec[]; effects: Effect[] } | null;

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);
const appliquer = (texte: string, liste: Reecriture[]): string => liste.reduce((x, [re, par]) => x.replace(re, par as string), texte);

// --- Coûts ---------------------------------------------------------------------------------------

const COUTS: Reecriture[] = [
  // Glass-Cast Heart, Magus of the Order, Sandstone Deadfall : la source et d'autres permanents, dans les deux ordres.
  [/\bsacrifice ~ and (two|three|four|five|six|seven|eight|nine|ten|thirteen) (.+)$/i, "Sacrifice ~, Sacrifice $1 other $2"],
  [/\bsacrifice (two|three|four|five) (.+?) and ~$/i, "Sacrifice ~, Sacrifice $1 other $2"],
  [/\bsacrifice ~ and another /i, "Sacrifice ~ and a "],
  // Jarad : « Sacrifice a Swamp and a Forest » : deux objets (la liste attend une virgule).
  [/\bsacrifice (an? [A-Z][a-z]+) and (an? [A-Z][a-z]+)$/i, "Sacrifice $1, and $2"],
  // The Filigree Sylex : les marqueurs « among permanents » se lisent en fin de coût.
  [/\b(remove \w+ [\w+/-]+ counters from among .+? you control) and sacrifice ~$/i, "Sacrifice ~, $1"],
  // Magosi, the Waterveil.
  [/\b(remove an? [\w+/-]+ counter from ~) and return it to its owner's hand$/i, "$1, Return ~ to its owner's hand"],
  // Radiant : le mot-clé après « you control » ; Impelled Giant ; The Archimandrite.
  [/\btap (another|an?) untapped (.+?) you control with (\w+)$/i, "Tap $1 untapped $2 with $3 you control"],
  [/\btap an? untapped (.+?) you control other than ~$/i, "Tap another untapped $1 you control"],
  [/\btap three untapped ([A-Z]\w+)s, ([A-Z]\w+)s, and\/or ([A-Z]\w+)s you control$/, "Tap three untapped $1 or $2 or $3 you control"],
  [/\bTap three untapped ([A-Z]\w+)s, ([A-Z]\w+)s, and\/or ([A-Z]\w+)s you control$/, "Tap three untapped $1 or $2 or $3 you control"],
  // Soldevi Adnate.
  [/\bsacrifice a (white|blue|black|red|green) or artifact creature$/i, "Sacrifice a $1 creature or artifact creature"],
  // Aetherflux Conduit, Fire Nation Turret.
  [/\bfifty\b/i, "50"],
  // Hatchet Bully, Wandering Mage : le même coût que « blight 1 » (701.68a), sans être un flétrissement.
  [/\bput a -1\/-1 counter on a creature you control\b/i, "Blight 1"],
];

/**
 * Moxite Refinery, Gnostro : « Choose one. [restriction ou « X is … »] • A • B » : ce qui est écrit entre l'annonce et les puces vaut pour chaque mode ;
 * la restriction passe en fin de texte, la valeur de X dans chaque mode qui en parle.
 */
export function remettreModes(corps: string): string {
  const m = /^(choose (?:one|two|one or both|one or more))\.\s+(Activate only [^.]+\.|X is [^.]+\.)\s*(•[\s\S]+)$/i.exec(corps);
  if (!m) return corps;
  if (/^Activate/i.test(m[2]!)) return `${m[1]!} —\n${m[3]!.trim()} ${m[2]!}`;
  const x = m[2]!.replace(/^X is /, "").replace(/\.$/, "");
  return `${m[1]!} —\n${m[3]!.split("•").map((p) => p.trim()).filter(Boolean).map((p) => `• ${/\bX\b/.test(p) ? `${p.replace(/\.$/, "")}, where X is ${x}.` : p}`).join("\n")}`;
}

/** Le coût redit, ou `null` s'il ne change pas. */
export function reecrireCout(cout: string): string | null {
  const t = appliquer(cout, COUTS);
  return t === cout ? null : t;
}

/**
 * Elite Headhunter, Malevolent Noble… : « Sacrifice another creature or an artifact » : deux descriptions, « another » n'exclut la source que de la sienne.
 * Rend le filtre des deux et celui que la source doit remplir pour être sacrifiée.
 */
export function sacrificeAuChoix(partie: string): { filtre: PermanentFilter; soi: PermanentFilter } | null {
  const m = /^sacrifice (another|an?) (.+?) or (another|an?) (.+)$/i.exec(partie);
  if (!m || (/^another$/i.test(m[1]!) === /^another$/i.test(m[3]!))) return null;
  const a = parsePermanentFilter(m[2]!);
  const b = parsePermanentFilter(m[4]!);
  if (!a || !b || a.controller || b.controller) return null;
  return { filtre: { types: [], notTypes: [], anyOf: [a, b], controller: "you" }, soi: /^another$/i.test(m[1]!) ? b : a };
}

// --- Corps ---------------------------------------------------------------------------------------

const ALTERNATIVES = "(?:[+-]\\d+|[+-]X)\\/(?:[+-]\\d+|[+-]X)";
const REECRITURES: Reecriture[] = [
  // « He gains … », « It gains … » : la source, seul objet nommé jusque-là.
  [/^(?:He|She) deals /, "~ deals "],
  [/^((?:[^."]*\b(?:on|to) )~)\. (?:He|She|It) (gains|becomes|deals|has|gets)\b/, "$1. ~ $2"],
  [/^([^".]*\bon ~)\. (~ gains [^".]+?)\. Tap (?:it|him|her|~)\.?$/i, "$1. $2. Tap ~"],
  [/^(~ (?:gains|gets) [^."]+?)\. Tap (?:it|him|her)\.?$/i, "$1. Tap ~"],
  // --- Une phrase, deux effets ---
  // Electric Eel, Firedrinker Satyr, Penregon Strongbull, Marjhan, Ellie.
  [/^(~ (?:gets|gains) .+?) until end of turn and deals (\d+ damage to [^."]+)\.?$/i, "$1 until end of turn. ~ deals $2."],
  [/^(~ deals \d+ damage to target [^."]+?) and (gains|gets) ([^."]+)\.?$/i, "$1. ~ $2 $3."],
  // Reveka ; Homarid Warrior.
  [/^(~ (?:deals|gains) [^."]+?) and doesn't untap during your next untap step\b/i, "$1. ~ doesn't untap during your next untap step"],
  // Rakdos Ickspitter, Burning Palm Efreet.
  [/^(~ deals \d+ damage to target [^."]+?) and that creature('s controller loses| loses| gains) /i, "$1. That creature$2 "],
  // Cuombajj Witches.
  [/^(~ deals \d+ damage to any target) and (\d+ damage to any target of an opponent's choice)\.?$/i, "$1. ~ deals $2."],
  // Banshee.
  [/^(~) deals (half X damage, rounded down, to any target), and (half X damage, rounded up, to you)\.?$/i, "$1 deals $2. $1 deals $3."],
  // Thoughtcutter Agent.
  [/^target player loses (\d+) life and reveals their hand\.?$/i, "Target player loses $1 life. That player reveals their hand."],
  // Alluring Suitor.
  [/^~ and another target creature each get ([^."]+)\.?$/i, "~ gets $1. Another target creature gets $1."],
  // Argivian Avenger, Jodah's Avenger, Urza's Avenger.
  [/^(?:until end of turn, )?~ gets ([+-]\d\/[+-]\d) and gains your choice of ([^."]+?)(?: until end of turn)?\.?$/i, "~ gets $1 until end of turn. ~ gains your choice of $2 until end of turn."],
  // Mangara of Corondor, Hunting Kavu, Carrionette.
  [/^exile ~ and (target [^."]+?)\.?$/i, "Exile ~. Exile $1."],
  // Wall of Vipers.
  [/^destroy ~ and (target [^."]+?)\.?$/i, "Destroy ~. Destroy $1."],
  // Patron of the Orochi, Suicidal Charge, Stronghold Overseer.
  [/^untap all ([^."]+?) and all ([^."]+?)\.?$/i, "Untap all $1. Untap all $2."],
  [/^(Creatures your opponents control get [^."]+?)\. Those creatures attack this turn if able\.?$/i, "$1. Creatures your opponents control attack this turn if able."],
  [/^(Creatures with shadow get [^."]+?) and (creatures without shadow get [^."]+?)\.?$/i, "$1. $2."],
  // Arena, Magus of the Arena.
  [/^tap target creature you control and target creature of an opponent's choice they control\. Those creatures fight each other\.?$/i, "Combat au choix d'un adversaire."],
  // Diaochan.
  [/^destroy target creature of your choice, then destroy target creature of an opponent's choice\.?$/i, "Destroy target creature. Destroy target creature of an opponent's choice."],
  // Void Stalker.
  [/^put ~ and target creature on top of their owners' libraries, then those players shuffle their libraries\.?$/i, "Shuffle ~ and target creature into their owners' libraries."],
  // Oriss.
  [/^(target player can't cast spells this turn), and (creatures that player controls can't attack this turn)\.?$/i, "$1. $2."],
  // Sandstorm Salvager, Gideon, Martial Paragon, Darwin.
  [/^(put a \S+ counter on each creature token you control)\. They (gain [^."]+)/i, "$1. Creature tokens you control $2"],
  [/^(untap all creatures you control)\. Those creatures get /i, "$1. Creatures you control get "],
  // --- Quantités ---
  // Blademane Baku, Vraska, Regal Gorgon.
  [/^for each counter removed, (~ gets [+-]\d\/[+-]\d until end of turn)\.?$/i, "$1 for each counter removed this way."],
  [/^for each creature card in your graveyard, put a \+1\/\+1 counter on each creature you control\.?$/i, "Put X +1/+1 counters on each creature you control, where X is the number of creature cards in your graveyard."],
  // Freyalise Supplicant.
  [/^(~ deals) damage to any target (equal to half [^."]+?, rounded (?:up|down))\.?$/i, "$1 X damage to any target, where X is $2."],
  [/, where X is equal to half /i, ", where X is half "],
  // Papalymo.
  [/^each opponent who lost life this turn (sacrifices a creature with the greatest power among creatures they control)\.?$/i, "Each opponent who lost life this turn $1."],
  // Rowan.
  [/^(~ deals \d+ damage to each opponent\. If you've drawn three or more cards this turn, )(?:he|she|it) deals /i, "$1~ deals "],
  // --- La même chose, en d'autres mots ---
  // Godsire.
  [/^create an? (\d+\/\d+) ([A-Z][a-z]+) creature token that's (red, green, and white)\.?$/i, "Create an $1 $3 $2 creature token."],
  // Cytoplast Root-Kin.
  [/^move a \+1\/\+1 counter from target creature you control onto ~\.?$/i, "Move a +1/+1 counter from target creature you control onto ~."],
  // Goblin Flectomancer.
  [/^you may change the targets of (target instant or sorcery spell)\.?$/i, "You may choose new targets for $1."],
  // Bounty Agent.
  [/^destroy target legendary permanent that's an artifact, creature, or enchantment\.?$/i, "Destroy target legendary artifact, creature, or enchantment."],
  // Merieke, Meldweb : rien. Obelisk of Undoing, Tel-Jilad Stylus.
  [/^return target permanent you both own and control to your hand\.?$/i, "Return target permanent you own and control to its owner's hand."],
  [/^put target permanent you own on the bottom of your library\.?$/i, "Put target permanent you own on the bottom of its owner's library."],
  // Salvager of Ruin, Othelm.
  [/^choose (target (?:permanent|creature) card in your graveyard that was put there from the battlefield this turn)\. Return it to (your hand|the battlefield(?: tapped)?)\.?$/i, "Return $1 to $2."],
  // Koth.
  [/^untap target Mountain\. It becomes a (4\/4 red Elemental) creature until end of turn\. (It's still a land)\.?$/i, "Untap target Mountain. That land becomes a $1 creature until end of turn. $2."],
  // Harsh Deceiver.
  [/^(Reveal the top card of your library)\. If it's a land card, untap ~ and it gets ([^."]+)\.?$/i, "$1. If it's a land card, untap ~. If it's a land card, ~ gets $2."],
  // Heirloom Mirror, Ludevic's Test Subject.
  [/\bThen if (?:it has|~ has|there are) (\w+) or more (\w+) counters on (?:it|~), remove (?:them|all of them) and transform (?:it|~)\.?/i, "Then if ~ has $1 or more $2 counters on it, remove all $2 counters from ~ and transform it."],
  [/^(draw a card), mill a card, then (put a \w+ counter on ~)\. Then/i, "$1. Mill a card. $2. Then"],
  // Elspeth Tirel, Tranquil Grove.
  [/^destroy all other permanents except for lands and tokens\.?$/i, "Destroy all other nontoken nonland permanents."],
  // Vedalken Anatomist.
  [/^(put a -1\/-1 counter on target creature)\. You may tap or untap that creature\.?$/i, "$1. Engage ou degage cette creature."],
  // Wishful Merfolk, Surge Engine.
  [/^~ loses (defender) and becomes an? ([A-Z][a-z]+) until end of turn\.?$/i, "~ loses $1 until end of turn. ~ becomes a $2 until end of turn."],
  [/^~ loses (defender) and gains (".+")\.?$/i, "~ loses $1. ~ gains $2"],
  // Mild-Mannered Librarian, Donald Blake.
  [/^(~ becomes an? [A-Z][a-z]+)\. (Put two \+1\/\+1 counters on )it and you draw a card\.?$/i, "$1. $2~. Draw a card."],
  [/^(put two \+1\/\+1 counters) and (a flying counter on ~)\. /i, "$1 on ~. Put $2. "],
  // Dragonsoul Knight, Paragon of the Amesha, Ursine Champion, Werewolf Pack Leader.
  [/^until end of turn, ~ becomes an? ([A-Z][a-z]+), gets ([+-]\d\/[+-]\d), and gains ([^."]+)\.?$/i, "~ becomes a $1 until end of turn. ~ gets $2 and gains $3 until end of turn."],
  [/^~ gets ([+-]\d\/[+-]\d) and becomes an? ([A-Z][A-Za-z ]+?) until end of turn\.?$/i, "~ becomes a $2 until end of turn. ~ gets $1 until end of turn."],
  [/^until end of turn, ~ has base power and toughness (\d+\/\d+), gains ([^.",]+), and is an? ([A-Z][a-z]+)\.?$/i, "~ becomes a $3 until end of turn. ~ has base power and toughness $1 until end of turn. ~ gains $2 until end of turn."],
  // Walking Bulwark.
  [/^until end of turn, target creature with defender gains haste, can attack as though it didn't have defender, and (assigns combat damage equal to its toughness rather than its power)\.?$/i, "Target creature with defender gains haste until end of turn. It can attack this turn as though it didn't have defender. That creature $1 this turn."],
  // Chariot of the Sun.
  [/^until end of turn, (target creature you control) gains flying and has base toughness 1\.?$/i, "$1 gains flying until end of turn. Until end of turn, that creature has base toughness 1."],
  // Tezzeret's Simulacrum.
  [/^(target opponent loses \d+ life)\. If you control an? ([A-Z][a-z]+) planeswalker, that player loses (\d+) life instead\.?$/i, "$1. If you control a $2 planeswalker, that player loses $3 life instead."],
  // Gandalf.
  [/^~'s owner shuffles (?:him|her|it|~) into their library and draws (\w+) cards\.?$/i, "Le proprietaire melange ~ et pioche $1."],
  // Impromptu Raid.
  [/^(reveal the top card of your library)\. If it isn't a creature card, put it into your graveyard\. Otherwise, put that card onto the battlefield\. (That creature gains haste\. Sacrifice it at the beginning of the next end step)\.?$/i, "$1. If it's a creature card, put it onto the battlefield. If it isn't a creature card, put it into your graveyard. $2."],
  // Daxos, Splintering Wind, Ajani Goldmane, Saproling Burst.
  [/^(create an? [^."]*?)(creature token)\. It has ("[^"~]+")\.?$/i, "$1$2 with $3"],
  // Tatsumasa, Sorin : rien. Tasigur.
  [/^(mill two cards), then (return a nonland card of an opponent's choice from your graveyard to your hand)\.?$/i, "$1. $2."],
  // Patron of the Moon.
  [/^put up to two land cards from your hand onto the battlefield tapped\.?$/i, "You may put a land card from your hand onto the battlefield tapped. You may put a land card from your hand onto the battlefield tapped."],
  // Kogla and Yidaro.
  [/\bShuffle ~ into your library from your graveyard, then draw a card\b/i, "Shuffle ~ from your graveyard into your library. Draw a card"],
  // Graveyard Shovel, Dimensional Infiltrator, Cellar Door, Lion Sash.
  [/^(exile target card from a graveyard)\. If it was a permanent card, /i, "$1. If a permanent card was exiled this way, "],
  // Goblin Ski Patrol.
  [/^~ gets \+2\/\+0 and gains flying\. Its controller sacrifices it at the beginning of the next end step\.?$/i, "~ gets +2/+0 forever. ~ gains flying. Sacrifice ~ at the beginning of the next end step."],
  // Suki : « Attacking Warriors you control » ; Paladin Danse, Pallid Mycoderm.
  [/^each creature you control that's an artifact or ([A-Z][a-z]+) gains /i, "Artifact creatures and $1s you control gain "],
  [/^each creature you control that's an? ([A-Z][a-z]+) or an? ([A-Z][a-z]+) (gains|gets) /i, "Each $1 or $2 creature you control $3 "],
  // Chandra : tous ses permanents.
  [/^(~ deals \d+ damage to target player) and each creature (?:that player controls|(and planeswalker) they control)\.?$/i, (_, t, pw) => `${t!}. ~ deals ${/deals (\d+)/.exec(t!)![1]!} damage to each creature that player controls.${pw ? ` ~ deals ${/deals (\d+)/.exec(t!)![1]!} damage to each planeswalker that player controls.` : ""}`],
  // Chandra, Dressed to Kill.
  [/^(exile the top card of your library)\. If it's (red), you may cast it this turn\.?$/i, "$1. You may cast it this turn if it's $2."],
  // Nivea.
  [/^create an akroma, angel of wrath token\.?$/i, "Create Akroma, Angel of Wrath, a legendary 6/6 white Angel creature token with flying, first strike, vigilance, trample, haste, protection from black, and protection from red."],
];

/**
 * La suite, pour les corps que rien d'autre ne lit : essayée en tout dernier (`relireActiveeSuite`), pour ne jamais passer devant une lecture en place.
 */
const REECRITURES_SUITE: Reecriture[] = [
  // Balthor the Defiled.
  [/\ball (white|blue|black|red|green) and all (white|blue|black|red|green) creature cards\b/i, "all $1 and $2 creature cards"],
  // Graveyard Shovel : la carte exilée juste avant.
  [/^(target player exiles a card from their graveyard)\. If it's a (\w+) card, /i, "$1. If a $2 card is exiled this way, "],
  // Les Genju : « enchanted Forest » est le terrain enchanté.
  [/\benchanted (?:Forest|Mountain|Swamp|Plains|Island) becomes /i, "enchanted land becomes "],
  // Meldweb Strider, Outpace Oblivion : « It » en tête d'un corps, après un coût qui ne nomme que la source.
  [/^It (becomes|deals|gets|gains) /, "~ $1 "],
  // Voyager Glidecar.
  [/^until end of turn, ~ becomes an artifact creature and gains ([a-z, ]+?)\. Put (.+) on it\.?$/i, "~ becomes an artifact creature until end of turn. ~ gains $1 until end of turn. Put $2 on ~."],
  // Spire Mechcycle.
  [/^(~ becomes an artifact creature until end of turn)\. Put a \+1\/\+1 counter on it (for each .+)$/i, "$1. Put a +1/+1 counter on ~ $2"],
  // Thelon of Havenwood.
  [/^(put an? \S+ counter on each [A-Z][a-z]+) on the battlefield\.?$/, "$1."],
  [/^(Put an? \S+ counter on each [A-Z][a-z]+) on the battlefield\.?$/, "$1."],
  // Instrument of the Bards.
  [/, reveal it, and put it into your hand\. If that card is (legendary), (.+?)\. Then shuffle\.?$/i, ", reveal it, put it into your hand. If it's $1, $2. Then shuffle."],
  // Karn, Living Legacy.
  [/^pay any amount of mana\. Look at that many cards from the top of your library, then put one of those cards into your hand and the rest on the bottom of your library in a random order\.?$/i, "You may pay {X}. If you do, look at the top X cards of your library. Put one of those cards into your hand and the rest on the bottom of your library in a random order."],
  // Lost Isle Calling : la source, exilée pour le coût, telle qu'elle était.
  [/\. If it had (\w+) or more (\w+) counters on it, /i, ". If ~ has $1 or more $2 counters on it, "],
  // Willowdusk.
  [/^choose another target creature\. Put a number of (\S+) counters on it equal to ([^.]+)\.?$/i, "Put X $1 counters on another target creature, where X is $2."],
  // Ajani, Strength of the Pride : la même condition, vérifiée une fois.
  [/^(If you have at least \d+ life more than your starting life total), exile ~ and (each [^.]+)\.?$/i, "$1, exile $2. $1, exile ~."],
  // Chandra, Dressed to Kill.
  [/^(exile the top card of your library)\. If it's (white|blue|black|red|green), you may cast it this turn\.?$/i, "$1. If it's a $2 card, you may cast it this turn."],
  // Chandra, Bold Pyromancer.
  [/^(~ deals (\d+) damage to target player) and each creature and planeswalker they control\.?$/i, "$1 et a ses creatures et planeswalkers."],
  // Daxos, Saproling Burst : un jeton sans force ni endurance dites, que sa capacité fixe.
  [/^create an? ((?:white|blue|black|red|green)[^.\d/]*? creature token)\. It has "~('s power and toughness are each equal to [^"]+)"\.?$/i, 'Create a 0/0 $1 with "This token$2"'],
  // Liliana, Untouched by Death ; Chandra, Flame's Catalyst ; Chainer : une permission de ce tour.
  [/^you may cast ([A-Z][a-z]+ spells) from your graveyard this turn\.?$/, "Regle de ce tour : You may cast $1 from your graveyard."],
  [/^You may cast ([A-Z][a-z]+ spells) from your graveyard this turn\.?$/, "Regle de ce tour : You may cast $1 from your graveyard."],
  [/^until end of turn, (you may cast spells from your hand without paying their mana costs)\.?$/i, "Regle de ce tour : $1."],
  // Chandra, Flame's Catalyst : la même, après une autre phrase.
  [/\. Until end of turn, (you may cast spells from your hand without paying their mana costs)\.?$/i, ". Regle de ce tour : $1."],
  // Chandra, Flameshaper.
  [/\. Choose one\. You may play that card this turn\.?$/i, ". Choose one of them. You may play that card this turn."],
  // Elixir : le nombre compté juste avant de mélanger est celui des cartes mélangées.
  [/^(shuffle all nonland cards from your graveyard into your library)\. You gain life equal to the number of cards shuffled into your library this way\.?$/i, "You gain life equal to the number of nonland cards in your graveyard. $1."],
  // Papalymo.
  [/^each opponent who lost life this turn sacrifices a creature with the greatest power among creatures they control\.?$/i, "Each opponent who lost life this turn sacrifices a creature with the greatest power among creatures that player controls."],
];

let profondeur = 0;

/** Le texte entier d'un corps de capacité, redit. */
export function relireActivee(texte: string, relire: (t: string) => SpellEffects): SpellEffects | null {
  return redire(() => {
    const t = appliquer(texte, REECRITURES);
    return t === texte ? null : relire(t);
  });
}

/**
 * En tout dernier, au premier niveau de lecture seulement : un corps lu d'un bloc (`activees-suite.ts`), ou redit (`REECRITURES_SUITE`) puis relu
 * par toutes les relectures (`memeNiveau`, celles des sorts comprises ; `profondeur` borne la récursion).
 */
export function relireActiveeSuite(texte: string, relire: (t: string) => SpellEffects, memeNiveau: (t: string) => SpellEffects): SpellEffects | null {
  return redire(() => {
    const entier = lireCorpsActive(texte, relire);
    if (entier) return entier;
    // D'abord sans les réécritures ordinaires (elles peuvent couper une phrase que la suite prend entière), puis avec.
    for (const base of [texte, appliquer(texte, REECRITURES)]) {
      const t = appliquer(base, REECRITURES_SUITE);
      const lu = t === texte ? null : memeNiveau(t);
      if (lu && complet(lu)) return lu;
    }
    return null;
  });
}

function redire(lire: () => SpellEffects | null): SpellEffects | null {
  if (profondeur >= 2) return null;
  profondeur++;
  try {
    const lu = lire();
    return lu && complet(lu) ? lu : null;
  } finally {
    profondeur--;
  }
}

/** « becomes a 7/7 blue Giant creature with ward {3} » : toutes les formes d'animation de la source ou du terrain enchanté. */
function lireAnimation(phrase: string): Effect[] | null {
  const tete = /^until end of turn, /i.test(phrase);
  let s = phrase.replace(/^until end of turn, /i, "").replace(/^Enchanted /, "enchanted ");
  // Restless Spire, Svogthos : le rappel « It's still a land » est dans la même phrase, après la capacité entre guillemets.
  s = s.replace(/(?<=")\s*It's still a land\.?$/i, "");
  // « … with "…" until end of turn », « … until end of combat ».
  const fin = / until end of (turn|combat)$/i.exec(s);
  if (fin) s = s.slice(0, fin.index);
  const m = /^(~|enchanted land) becomes (?:an? )?(legendary )?(?:(\d+|X)\/(\d+|X) )?((?:(?:white|blue|black|red|green)(?:,? and (?:white|blue|black|red|green)|, (?:white|blue|black|red|green))* )?)((?:[A-Z][a-z]+(?:-[A-Z][a-z]+)? )*)(artifact |enchantment )?creature((?: that's (?:still an? \w+|no longer an? [A-Z][a-z]+))?)(.*)$/.exec(s);
  if (!m) return null;
  let reste = m[9]!;
  const abilities: string[] = [];
  // Chimeric Mass : « with "This creature's power and toughness are each equal to …" » : une base recalculée en continu.
  let compte: CountSpec | undefined;
  reste = reste.replace(/"([^"]+)"/g, (_, q: string) => {
    const cda = /^(?:~|This creature)('s power and toughness are each equal to .+?)\.?$/i.exec(q);
    const lu = cda && parsePermanentAbilities(`~${cda[1]!}.`, "~", "Creature").statics.find((x) => x.kind === "ptEquals");
    if (lu?.kind === "ptEquals" && !lu.only) compte = lu.count;
    else abilities.push(q.replace(/~/g, "this creature"));
    return "";
  });
  // Hall of Storm Giants : la garde est une capacité à coût, pas un simple mot-clé.
  reste = reste.replace(/ with (ward \{[^ ]+\})$/i, (_, w: string) => (abilities.push(cap(w)), ""));
  const perdTout = /^, loses all abilities, and gains /i.test(reste);
  const perd = /^ and loses ([a-z ]+)$/i.exec(reste);
  const mots = perd ? "" : reste.replace(/^, loses all abilities, and gains /i, "").replace(/^ (?:with|and gains?) /i, "").replace(/(?:,? and)?[\s,]*$/i, "");
  const keywords = mots ? keywordList(mots) : [];
  if (mots && (keywords.length === 0 || !keywords.every(knownKeyword))) return null;
  // Sans force ni endurance, sans capacité ni sous-type : « becomes an artifact creature » est lu ailleurs.
  if (m[3] === undefined && abilities.length === 0 && !m[6] && !perd && compte === undefined) return null;
  if (fin && /combat/i.test(fin[1]!) && tete) return null;
  const types = m[7] ? [cap(m[7].trim())] : [];
  // 205.1b : « becomes a 4/4 Phyrexian Horror creature » : il n'est plus que cela, sauf « artifact creature » ou « it's still a land » (phrase suivante).
  const couleurs = (m[5] ?? "").trim().split(/,? and |, /).filter(Boolean).map((k) => COLORS[k]!);
  const effet: Extract<Effect, { type: "animate" }> = {
    type: "animate",
    ...(m[1] === "~" ? { self: true } : { filter: { types: ["land"], notTypes: [], objets: ["hote"] } }),
    ...(m[3] === "X" ? { power: 0, toughness: 0, ptX: true as const } : m[3] !== undefined ? { power: parseInt(m[3], 10), toughness: parseInt(m[4]!, 10) } : {}),
    keywords,
    ...(types.length > 0 ? { types } : {}),
    ...(m[6] ? { subtypes: m[6].trim().split(" ") } : {}),
    ...(couleurs.length > 0 ? { colors: couleurs } : {}),
    ...(m[2] ? { legendary: true } : {}),
    ...(abilities.length > 0 ? { abilities } : {}),
    ...(perdTout ? { loseAbilities: true } : {}),
    ...(fin && /combat/i.test(fin[1]!) ? { duration: "endOfCombat" as const } : tete || fin ? {} : { duration: "forever" as const }),
  };
  if (/no longer an? Equipment/.test(m[8]!)) effet.sansSousTypes = ["Equipment"];
  if (compte !== undefined) return [effet, { type: "devientEnPlus", forme: { base: { compte } }, sur: "source", ...(effet.duration ? { duration: effet.duration as "forever" } : {}) }];
  return perd ? [effet, { type: "pumpSelf", power: 0, toughness: 0, lose: [perd[1]!.trim().toLowerCase()] }] : [effet];
}

/** Phrases que rien d'autre ne lit (dernier recours de `parseSpellEffects`). */
export function lireActivee(c: Lecture, phrase: string, lire: Lire): boolean {
  const { result } = c;
  const pousser = (...e: Effect[]): true => {
    result.effects.push(...e);
    return true;
  };
  const suivante = (n = 1): string => (c.sentences[c.index + n] ?? "").trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  const creature: PermanentFilter = { types: ["creature"], notTypes: [] };
  const derniereCible = (): number => {
    for (let i = result.targets.length - 1; i >= 0; i--) if (result.targets[i]!.permanent) return i;
    return -1;
  };

  // --- Animations (~ becomes a … creature) ---
  const [anime, ...autres] = lireAnimation(phrase) ?? [];
  if (anime?.type === "animate") {
    if (/^(?:it's|~ is) still a land$/i.test(suivante())) c.followUps.push(/^(?:it's|~ is) still a land$/i);
    // 205.1a : ni « artifact creature », ni « still a … » : les autres types disparaissent.
    else if (!anime.types && !/that's still|it's still a land/i.test(phrase)) anime.setTypes = true;
    return pousser(anime, ...autres);
  }
  // Dragonsoul Knight, Ursine Champion, Donald Blake… : seulement un ou des types de créature, qui remplacent les anciens (205.1a).
  if ((m = /^(?:~|it) becomes an? ((?:[A-Z][a-z]+ )*[A-Z][a-z]+)(?: with ([^".]+?))?( until end of turn)?$/.exec(phrase))) {
    // Mild-Mannered Librarian : « Put two counters on it » : « it » est la source (`REECRITURES`).
    if (/^put .+ on it\b/i.test(suivante())) return false;
    const bpt = m[2] ? /^base power and toughness (\d+)\/(\d+)(?: and (.+))?$/i.exec(m[2]) : null;
    const mots = bpt ? (bpt[3] ?? "") : (m[2] ?? "");
    const contreChacun = /^protection from each of your opponents$/i.test(mots);
    const keywords = mots && !contreChacun ? keywordList(mots) : [];
    if (mots && !contreChacun && (keywords.length === 0 || !keywords.every(knownKeyword))) return false;
    return pousser({ type: "animate", self: true, keywords: contreChacun ? ["protection from each of your opponents"] : keywords, subtypes: m[1]!.split(" "), replaceCreatureTypes: true, ...(bpt ? { power: parseInt(bpt[1]!, 10), toughness: parseInt(bpt[2]!, 10) } : {}), ...(m[3] ? {} : { duration: "forever" as const }) });
  }

  // --- Choix à la résolution (608.2d) ---
  /** Les options d'un choix, chacune lue seule ; elles visent toutes la même chose. */
  const auChoix = (textes: string[], libelles: string[]): boolean => {
    const lus = textes.map((t) => c.readAlone(cap(t)));
    if (lus.some((l) => !l || l.effects.length === 0 || JSON.stringify(l.targets) !== JSON.stringify(lus[0]!.targets))) return false;
    const debut = result.targets.length;
    for (const t of lus[0]!.targets) c.target(t);
    const options: OptionJoueur[] = lus.map((l, i) => ({ label: libelles[i]!, effets: l!.effects.map((e) => offsetTargets(e, debut)) }));
    return pousser({ type: "choixDuJoueur", who: "you", options });
  };
  // Brightling, Endling, Shorecrasher Elemental, Pemmin's Aura, Multiform Wonder, Liliana of the Dark Realms.
  if ((m = new RegExp(`^(.+?) gets (${ALTERNATIVES}) or (${ALTERNATIVES}) until end of turn(, where X is .+)?$`, "i").exec(phrase))) {
    const [, sujet, a, b, x] = m;
    return auChoix([a!, b!].map((v) => `${sujet!} gets ${v} until end of turn${x ?? ""}`), [a!, b!]);
  }
  // Vhati il-Dal.
  if ((m = /^until end of turn, (target creature) has (base power \d+) or (base toughness \d+)$/i.exec(phrase))) return auChoix([m[2]!, m[3]!].map((v) => `${m![1]!} has ${v} until end of turn`), [m[2]!.replace(/base power/i, "Force de base"), m[3]!.replace(/base toughness/i, "Endurance de base")]);
  // Walking Sponge, Urborg.
  if ((m = /^(target creature) loses (?:your choice of )?([a-z ]+(?:, [a-z ]+)*,? or [a-z ]+) until end of turn$/i.exec(phrase))) {
    const mots = m[2]!.split(/,? or |, /).map((w) => w.trim());
    return auChoix(mots.map((w) => `${m![1]!} loses ${w} until end of turn`), mots.map((w) => `Perd : ${w}`));
  }
  // Flowstone Sculpture, Nature's Blessing : un marqueur, ou une capacité pour toujours.
  if ((m = /^(put a \+1\/\+1 counter on (~|target creature)) or (?:~|that creature) gains ([a-z ]+(?:, [a-z ]+)*(?:,? or [a-z ]+)?)$/i.exec(phrase))) {
    const mots = m[3]!.split(/,? or |, /).map((w) => w.trim().toLowerCase());
    if (!mots.every(knownKeyword)) return false;
    const target = m[2] === "~" ? undefined : c.target({ label: permanentLabel(creature), permanent: creature });
    return pousser({
      type: "choixDuJoueur",
      who: "you",
      options: [
        { label: "Un marqueur +1/+1", effets: [target === undefined ? { type: "counterSelf", kind: "+1/+1", count: 1 } : { type: "counterTarget", target, kind: "+1/+1", count: 1 }] },
        ...mots.map((w): OptionJoueur => ({ label: `Gagne : ${w}`, effets: [{ type: "devientEnPlus", forme: { keywords: [w] }, ...(target === undefined ? { sur: "source" as const } : { target }), duration: "forever" }] })),
      ],
    });
  }

  // --- Gains sans durée (611.2a : pour toujours) ---
  // Koth, Silvanus's Invoker : la cible de la phrase précédente devient une créature.
  if ((m = /^(?:it|that land) (becomes an? .+)$/i.exec(phrase)) && derniereCible() >= 0) {
    const [forme, ...reste] = lireAnimation(`~ ${m[1]!}`) ?? [];
    if (forme?.type === "animate" && reste.length === 0) {
      const { self: _, ...f } = forme;
      if (/^(?:it's|~ is) still a land$/i.test(suivante())) c.followUps.push(/^(?:it's|~ is) still a land$/i);
      else if (!f.types) f.setTypes = true;
      return pousser({ ...f, target: derniereCible() });
    }
  }
  // Kargan Intimidator : un type de créature à la place des siens (205.1a).
  if ((m = /^target creature becomes an? ([A-Z][a-z]+) until end of turn$/i.exec(phrase))) return pousser({ type: "animate", target: c.target({ label: permanentLabel(creature), permanent: creature }), keywords: [], subtypes: [m[1]!], replaceCreatureTypes: true });
  // Ioreth, Nimbleclaw Adept : deux cibles différentes, ni l'une ni l'autre la source.
  if ((m = /^untap two other target (.+)$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[1]!);
    if (!permanent) return false;
    const deux = [0, 1].map(() => c.target({ label: permanentLabel(permanent), permanent, another: true, distinct: true }));
    return pousser(...deux.map((target): Effect => ({ type: "untapTarget", target })));
  }
  // Mai, Jaded Edge : un marqueur de mot-clé en deux mots.
  if ((m = /^put an? (first strike|double strike) counter on ~$/i.exec(phrase))) return pousser({ type: "counterSelf", kind: m[1]!.toLowerCase(), count: 1 });
  // Alluring Siren.
  if ((m = /^target (.+?) attacks you this turn if able$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[1]!);
    return !!permanent && pousser({ type: "obligerAAttaquerToi", target: c.target({ label: permanentLabel(permanent), permanent }) });
  }
  // Chandra, Bold Pyromancer.
  if ((m = /^~ deals (\d+) damage to target player et a ses creatures et planeswalkers$/i.exec(phrase))) {
    const target = c.target({ label: "joueur", player: true });
    const amount = parseInt(m[1]!, 10);
    return pousser({ type: "damage", target, amount }, { type: "damageCreaturesOf", target, amount, filter: { types: ["creature", "planeswalker"], notTypes: [], anyOf: [creature, { types: ["planeswalker"], notTypes: [] }] } });
  }
  // Torchling ; Shell of the Last Kappa.
  if (/^change the target of target spell that targets only ~$/i.test(phrase)) return pousser({ type: "changeTargets", target: c.target({ label: "sort qui ne cible que cette créature", spell: { types: [], notTypes: [] }, viseParmi: "source", singleTarget: true }), mustChange: true });
  if (/^exile target instant or sorcery spell that targets you$/i.test(phrase)) return pousser({ type: "spellToZone", target: c.target({ label: "sort d'éphémère ou de rituel qui te cible", spell: { types: ["instant", "sorcery"], notTypes: [] }, targetsYouPlayer: true }), to: "exile", linked: true });
  // Cliffside Rescuer.
  if ((m = /^target (.+?) gains protection from each of your opponents until end of turn$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[1]!);
    return !!permanent && pousser({ type: "pumpTarget", target: c.target({ label: permanentLabel(permanent), permanent }), power: 0, toughness: 0, keywords: ["protection from each of your opponents"] });
  }
  // Mist Dragon, Chimeras : « ~ gains flying », « It gains first strike » après une cible.
  if ((m = /^(~|it|that creature) gains ([a-z ,]+)$/i.exec(phrase))) {
    const keywords = keywordList(m[2]!).map((k) => k.toLowerCase());
    if (keywords.length === 0 || !keywords.every(knownKeyword)) return false;
    const cible = m[1] === "~" ? -1 : derniereCible();
    if (m[1] !== "~" && cible < 0) return false;
    return pousser({ type: "devientEnPlus", forme: { keywords }, ...(cible < 0 ? { sur: "source" as const } : { target: cible }), duration: "forever" });
  }
  // Goblin Ski Patrol.
  if ((m = /^~ gets ([+-]\d+)\/([+-]\d+) forever$/i.exec(phrase))) return pousser({ type: "devientEnPlus", sur: "source", forme: { bonus: { power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) } }, duration: "forever" });
  // Goblin Skycutter, Burning Palm Efreet : « That creature loses flying until end of turn ».
  if ((m = /^(?:that creature|it) loses ([a-z ]+) until end of turn$/i.exec(phrase)) && derniereCible() >= 0 && knownKeyword(m[1]!.toLowerCase())) return pousser({ type: "pumpTarget", target: derniereCible(), power: 0, toughness: 0, keywords: [], lose: [m[1]!.toLowerCase()] });
  // Chariot of the Sun.
  if ((m = /^until end of turn, that creature has base toughness (\d+)$/i.exec(phrase)) && derniereCible() >= 0) return pousser({ type: "baseEndurance", target: derniereCible(), toughness: parseInt(m[1]!, 10) });
  // Walking Bulwark.
  if (/^that creature assigns combat damage equal to its toughness rather than its power this turn$/i.test(phrase) && derniereCible() >= 0) return pousser({ type: "pumpTarget", target: derniereCible(), power: 0, toughness: 0, keywords: ["assigns combat damage equal to its toughness"] });
  // Nullhide Ferox.
  if (/^~ loses all abilities until end of turn$/i.test(phrase)) return pousser({ type: "loseAllAbilities", filter: { types: [], notTypes: [], objets: ["source"] } });
  // Merfolk, Hammerheim, Shelkin Brownie, Tolaria.
  if ((m = /^target creature loses all (landwalk|"bands with other") abilities until end of turn$/i.exec(phrase))) {
    const lose = /^land/i.test(m[1]!) ? ["plainswalk", "islandwalk", "swampwalk", "mountainwalk", "forestwalk"] : ["bands with other"];
    return pousser({ type: "pumpTarget", target: c.target({ label: permanentLabel(creature), permanent: creature }), power: 0, toughness: 0, keywords: [], lose });
  }
  // Vedalken Anatomist.
  if (/^engage ou degage cette creature$/i.test(phrase) && derniereCible() >= 0) return pousser({ type: "tapOrUntap", target: derniereCible() });

  // --- « Target <filtre> gets / gains … », « Another target … », « Attacking Spirits get … » : lus sur une créature quelconque, puis le filtre remis ---
  if ((m = /^((?:another |up to one )?target )(.+?) ((?:gets|gains|loses|can't|has|attacks|blocks|assigns) .+)$/i.exec(phrase)) && !/^creature$/i.test(m[2]!)) {
    const permanent = parsePermanentFilter(m[2]!);
    if (permanent) {
      const lu = c.readAlone(`Target creature ${m[3]!}`);
      if (lu && lu.targets.length === 1 && lu.effects.length > 0) {
        const debut = result.targets.length;
        c.target({ ...lu.targets[0]!, label: permanentLabel(permanent), permanent, ...(/^another/i.test(m[1]!) ? { another: true } : {}), ...(/^up to/i.test(m[1]!) ? { upTo: true } : {}) });
        return pousser(...lu.effects.map((e) => offsetTargets(e, debut)));
      }
    }
  }
  if ((m = /^((?:[Aa]ttacking|[Bb]locking|[Tt]apped|[Uu]ntapped) [A-Z][a-z]+s(?: you control)?) (get|gain) (.+)$/.exec(phrase))) {
    const filter = parsePermanentFilter(m[1]!.charAt(0).toLowerCase() + m[1]!.slice(1));
    const lu = filter && c.readAlone(`Creatures you control ${m[2]!} ${m[3]!}`);
    if (lu && lu.targets.length === 0 && lu.effects.length === 1 && lu.effects[0]!.type === "grantAll") return pousser({ ...lu.effects[0]!, filter: filter! });
  }
  // Knight of Valor : « each creature without flanking blocking ~ gets -1/-1 until end of turn ».
  if ((m = /^each (creature.*?) blocking ~ gets ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(phrase))) {
    const filter = parsePermanentFilter(`${m[1]!} blocking ~`);
    if (filter) return pousser({ type: "grantAll", filter, keywords: [], power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) });
  }
  // Devoted Caretaker, Tower of the Magistrate, Cliffside Rescuer.
  if ((m = /^(target .+?) gains protection from (artifacts|creatures|instant spells and from sorcery spells) until end of turn$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[1]!.replace(/^target /i, ""));
    if (permanent) return pousser({ type: "pumpTarget", target: c.target({ label: permanentLabel(permanent), permanent }), power: 0, toughness: 0, keywords: /^(?:art|creat)/i.test(m[2]!) ? [`protection from ${m[2]!.toLowerCase()}`] : ["protection from instants", "protection from sorceries"] });
  }
  // Pippin.
  if ((m = /^(another )?target (.+?) gains protection from the card type of your choice until end of turn$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[2]!);
    if (permanent) return pousser({ type: "protectionTypeAuChoix", target: c.target({ label: permanentLabel(permanent), permanent, ...(m[1] ? { another: true } : {}) }) });
  }

  // --- Contresorts selon ce que le sort vise ---
  // Diplomatic Escort, Fugitive Droid, Hydromorph Guardian, Vigilant Martyr, Mistfolk, Ring of Immortals.
  if ((m = /^counter target (spell or ability|spell|instant or Aura spell) that targets (~|an? .+)$/i.exec(phrase))) {
    const vise = m[2] === "~" ? "source" as const : parsePermanentFilter(m[2]!.replace(/^an? /i, ""));
    if (!vise) return false;
    const spell = /Aura/.test(m[1]!) ? { types: ["instant", "Aura"], notTypes: [] } : { types: [], notTypes: [] };
    return pousser({ type: "counter", target: c.target({ label: `${/ability/i.test(m[1]!) ? "sort ou capacité" : "sort"} qui cible ${vise === "source" ? "cette créature" : permanentLabel(vise)}`, spell, ...(/ability/i.test(m[1]!) ? { stackAbility: { activated: true, triggered: true } } : {}), viseParmi: vise }) });
  }

  // --- Cartes exilées avec la source (607.2a) ---
  if ((m = /^return (?:all|each)( creature)? cards? exiled with ~ to (their owner's hand|the battlefield under (?:your|its owner's|their owner's|their owners') control)( and you lose that much life)?$/i.exec(phrase)) && (m[1] || !/under (?!your)/i.test(m[2]!))) {
    return pousser({ type: "exileesReviennent", vers: /hand$/i.test(m[2]!) ? "hand" : "battlefield", ...(/under your/i.test(m[2]!) ? { tien: true as const } : {}), ...(m[1] ? { filtre: creature } : {}), ...(m[3] ? { perte: true as const } : {}) });
  }
  // Gelatinous Cube.
  if (/^put target creature card with mana value X exiled with ~ into its owner's graveyard$/i.test(phrase)) return pousser({ type: "exiledToGraveyard", target: c.target({ label: "carte de créature de valeur de mana X exilée avec cette source", exiledWithSource: { types: ["creature"], manaValueX: true } }) });

  // --- Équipements et Auras ---
  if (/^attach all Equipment you control to ~$/i.test(phrase)) return pousser({ type: "attacherMesEquipements" });
  if (/^attach target Aura attached to a creature to another creature$/i.test(phrase)) {
    const permanent = parsePermanentFilter("Aura attached to a creature");
    return !!permanent && pousser({ type: "auraVersHote", aura: c.target({ label: "Aura attachée à une créature", permanent }) });
  }
  if (/^put target Aura card from a graveyard onto the battlefield under your control attached to a creature you control$/i.test(phrase)) return pousser({ type: "auraVersHote", aura: c.target({ label: "carte d'Aura d'un cimetière", graveyard: { types: [], subtype: "Aura", whose: "any" } }) });

  // --- Joueurs ---
  if (/^target player shuffles their library$/i.test(phrase)) return pousser({ type: "shuffle", who: { target: c.target({ label: "joueur", player: true }) } });
  if (/^target player loses the game$/i.test(phrase)) return pousser({ type: "loseGame", who: { target: c.target({ label: "joueur", player: true }) } });
  if ((m = /^each opponent with no cards in hand loses (\d+) life$/i.exec(phrase))) return pousser({ type: "perteMainVide", pv: parseInt(m[1]!, 10) });
  if ((m = /^target player (who lost life|dealt damage by ~) this turn loses (\d+) life$/i.exec(phrase))) {
    const target = c.target({ label: /^who/i.test(m[1]!) ? "joueur qui a perdu des points de vie ce tour" : "joueur blessé par cette source ce tour", player: true, joueurSi: /^who/i.test(m[1]!) ? "aPerduDesPv" : "blesseParSource" });
    return pousser({ type: "life", who: { target }, amount: -parseInt(m[2]!, 10) });
  }
  // Keeper of the Beasts, of the Flame, of the Light, of the Mind, of the Dead : la comparaison n'est faite qu'en activant.
  if ((m = /^choose target opponent who (has more life|controls more creatures|has at least two more cards in hand|has at least two fewer creature cards in their graveyard) than you do as you activate this ability$/i.exec(phrase))) {
    // Keeper of the Dead : « target … that player controls » : une cible liée à l'autre, non lue.
    if (/that player controls/i.test(suivante())) return false;
    const quoi = m[1]!.toLowerCase();
    const serment = /life/.test(quoi) ? "vie" as const : /creatures$/.test(quoi) ? creature : /hand/.test(quoi) ? "main" as const : "moinsDeCreaturesAuCimetiere" as const;
    c.target({ label: `adversaire qui ${/life/.test(quoi) ? "a plus de points de vie que toi" : /creatures$/.test(quoi) ? "contrôle plus de créatures que toi" : /hand/.test(quoi) ? "a au moins deux cartes en main de plus que toi" : "a au moins deux cartes de créature de moins que toi au cimetière"}`, player: true, opponent: true, serment, sermentDeToi: /two/.test(quoi) ? 2 : 1 });
    return true;
  }
  // Evra, Tree of Redemption, Tree of Perdition.
  if ((m = /^exchange (your|target opponent's) life total with ~'s (power|toughness)$/i.exec(phrase))) return pousser({ type: "echangerPv", qui: /^your/i.test(m[1]!) ? "you" : c.target({ label: "adversaire", player: true, opponent: true }), stat: m[2]!.toLowerCase() as "power" | "toughness" });

  // --- Bibliothèques ---
  if ((m = /^put ~ from your graveyard into your library (second|third|fourth) from the top$/i.exec(phrase))) return pousser({ type: "duCimetiereVersBibliotheque", rang: { second: 1, third: 2, fourth: 3 }[m[1]!.toLowerCase() as "second"]! });
  if (/^put ~ and each creature (?:it's blocking|blocking or blocked by (?:it|~)) on top of their owners' libraries, then those players shuffle$/i.test(phrase) || (/^put ~ and each creature (?:it's blocking|blocking or blocked by (?:it|~)) on top of their owners' libraries$/i.test(phrase) && /^those players shuffle$/i.test(suivante()))) {
    if (!/shuffle$/i.test(phrase)) c.followUps.push(/^those players shuffle$/i);
    return pousser({ type: "melangerAvecSource", bloc: /blocked by/i.test(phrase) ? "lesDeux" : "bloquees" });
  }
  if ((m = /^shuffle ~ and target (creature.*?) into their owners' libraries$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[1]!);
    if (permanent) return pousser({ type: "melangerAvecSource", cible: c.target({ label: permanentLabel(permanent), permanent }) });
  }
  // Tasigur.
  if (/^return a nonland card of an opponent's choice from your graveyard to your hand$/i.test(phrase)) return pousser({ type: "carteAuChoixDUnAdversaire", filtre: { types: [], notTypes: ["land"] } });
  // Grenzo ; Cellar Door.
  if ((m = /^(?:put the bottom card of your library into your graveyard|(target player) puts the bottom card of their library into their graveyard)$/i.exec(phrase))) {
    const joueur = m[1] ? { joueur: c.target({ label: "joueur", player: true }) } : {};
    if (!m[1] && /^if it's a creature card with power less than or equal to ~'s power, put it onto the battlefield$/i.test(suivante())) {
      c.followUps.push(/^if it's a creature card with power less than or equal to ~'s power, put it onto the battlefield$/i);
      return pousser({ type: "carteDuDessous", puis: [], reanimer: true });
    }
    const si = /^if it's a creature card, (?:you )?(create .+)$/i;
    const corps = si.exec(suivante())?.[1];
    const lu = corps ? c.readAlone(cap(corps)) : null;
    if (!lu || lu.targets.length > 0) return false;
    c.followUps.push(si);
    return pousser({ type: "carteDuDessous", ...joueur, puis: lu.effects });
  }
  if (/^look at target face-down creature$/i.test(phrase)) return pousser({ type: "regarderFaceCachee", target: c.target({ label: "créature face cachée", permanent: { ...creature, faceDown: true } }) });

  // --- Dégâts ---
  if ((m = /^~ deals (\d+|X) damage to target (creature token, player, or planeswalker|(?:player|opponent) or battle|opponent, creature an opponent controls, or planeswalker an opponent controls)(?: and you gain X life)?$/i.exec(phrase))) {
    const quoi = m[2]!.toLowerCase();
    const permanent: PermanentFilter = /^creature token/.test(quoi) ? { types: ["creature", "planeswalker"], notTypes: [], anyOf: [{ ...creature, token: true }, { types: ["planeswalker"], notTypes: [] }] }
      : /battle/.test(quoi) ? { types: ["battle"], notTypes: [] } : { types: ["creature", "planeswalker"], notTypes: [], controller: "opponent" };
    const target = c.target({ label: /^creature token/.test(quoi) ? "jeton de créature, joueur ou planeswalker" : /battle/.test(quoi) ? `${/^opp/.test(quoi) ? "adversaire" : "joueur"} ou bataille` : "adversaire, sa créature ou son planeswalker", player: true, ...(/^opponent/.test(quoi) ? { opponent: true } : {}), permanent });
    const gain: Effect[] = / and you gain X life$/i.test(phrase) ? [{ type: "life", who: "you", amount: "X" }] : [];
    return pousser({ type: "damage", target, amount: /^x$/i.test(m[1]!) ? "X" : parseInt(m[1]!, 10) }, ...gain);
  }
  // Goblin Test Pilot ; Cuombajj Witches ; Diaochan (601.2c : l'adversaire désigné choisit).
  if ((m = /^~ deals (\d+) damage to any target chosen at random$/i.exec(phrase))) return pousser({ type: "damage", amount: parseInt(m[1]!, 10), target: c.target({ label: "n'importe quelle cible, au hasard", player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [] }, random: true }) });
  if (/^destroy target creature of an opponent's choice$/i.test(phrase)) return pousser({ type: "destroy", target: c.target({ label: "créature (au choix d'un adversaire)", permanent: creature, parAdversaire: true }) });
  if (/^combat au choix d'un adversaire$/i.test(phrase)) {
    const a = c.target({ label: "créature que tu contrôles", permanent: { ...creature, controller: "you" } });
    const b = c.target({ label: "créature d'un adversaire, à son choix", permanent: { ...creature, controller: "opponent" }, parAdversaire: true });
    return pousser({ type: "tap", target: a }, { type: "tap", target: b }, { type: "fight", a, b });
  }

  // --- Marqueurs et bonus ---
  if (/^monstrosity X$/i.test(phrase)) return pousser({ type: "monstrosity", count: 0, x: "X" });
  if (/^~ endures X$/i.test(phrase)) return pousser({ type: "endure", count: "X", on: "self" });
  // Erebos's Emissary, Everflame Eidolon : la grâce attachée donne son bonus à la créature enchantée.
  if ((m = /^if (?:this permanent|~|it)(?: is|'s) an Aura, enchanted creature gets ([+-]\d+)\/([+-]\d+) until end of turn instead$/i.exec(phrase)) && result.effects.at(-1)?.type === "pumpSelf") {
    const siAura = { kind: "selfSubtype" as const, subtype: "Aura" };
    result.effects.at(-1)!.ifCond = { kind: "not", cond: siAura };
    return pousser({ type: "pumpAttached", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), ifCond: siAura });
  }
  // Witch's Oven.
  if ((m = /^if the sacrificed creature's toughness was (\d+) or greater, create two Food tokens instead$/i.exec(phrase))) {
    const avant = result.effects.at(-1);
    if (avant?.type !== "namedToken") return false;
    avant.siSacrifiee = { endurance: parseInt(m[1]!, 10), nombre: 2 };
    return true;
  }
  // Planeswalker's Favor, Planeswalker's Scorn.
  if (/^target opponent reveals a card at random from their hand$/i.test(phrase) && (m = /^target creature gets ([+-])X\/\1X until end of turn, where X is the revealed card's mana value$/i.exec(suivante()))) {
    c.followUps.push(/^target creature gets [+-]X\/[+-]X until end of turn, where X is the revealed card's mana value$/i);
    return pousser({ type: "revelerHasardPuisBonus", joueur: c.target({ label: "adversaire", player: true, opponent: true }), creature: c.target({ label: permanentLabel(creature), permanent: creature }), signe: m[1] === "+" ? 1 : -1 });
  }
  // PuPu UFO, Riptide Mangler, Arni Brokenbrow.
  if ((m = /^(?:until end of turn, )?~'s base power becomes equal to (target creature's power|.+)$/i.exec(phrase))) {
    const timed = /^until end/i.test(phrase);
    const cible = /^target creature's power$/i.test(m[1]!) ? c.target({ label: permanentLabel(creature), permanent: creature }) : undefined;
    const valeur = cible !== undefined ? { q: { stat: "power" as const, of: cible } } : quantityOf(m[1]!, -1);
    return valeur !== null && pousser({ type: "forceDeBaseDevient", valeur, ...(timed ? {} : { duration: "forever" as const }) });
  }
  // Sanguine Praetor.
  if (/^destroy each creature with the same mana value as the sacrificed creature$/i.test(phrase)) return pousser({ type: "destroyAll", filter: { ...creature, threshold: { stat: "manaValue", cmp: "eq", amount: { q: { sacrificed: "manaValue" } } } } });
  // Elspeth Tirel, Tranquil Grove.
  // Fortunate Few, Deadly Vanity : « other » que ceux choisis juste avant : non lu.
  if ((m = /^destroy all other (.+)$/i.exec(phrase)) && !c.sentences.some((s) => /\bchoose/i.test(s))) {
    const filter = parsePermanentFilter(m[1]!.replace(/s$/, ""));
    if (filter) return pousser({ type: "destroyAll", filter, exceptSelf: true });
  }
  // Gandalf.
  if ((m = /^le proprietaire melange ~ et pioche (\w+)$/i.exec(phrase))) return pousser({ type: "melangerAvecSource", pioche: NUMBER_WORDS[m[1]!.toLowerCase()]! });
  // Kogla and Yidaro : la carte est au cimetière, défaussée pour le coût.
  if (/^shuffle ~ from your graveyard into your library$/i.test(phrase)) return pousser({ type: "duCimetiereVersBibliotheque", rang: 0, melange: true });

  // --- Le prochain sort ---
  if ((m = /^the next (?:(non)?(creature|instant|sorcery|artifact|enchantment) )?spell you cast this turn has (cascade|convoke)$/i.exec(phrase))) {
    return pousser({ type: "nextSpellGrant", grant: cap(m[3]!.toLowerCase()) as "Cascade" | "Convoke", types: m[1] || !m[2] ? [] : [m[2]!.toLowerCase()], ...(m[1] ? { notTypes: [m[2]!.toLowerCase()] } : {}) });
  }

  // --- Règles de ce tour (611.2c : elles valent aussi pour les permanents qui arrivent ensuite) ---
  if ((m = /^regle de ce tour : (.+)$/i.exec(phrase)) || (m = /^this turn, (each creature you control enters with an additional \+1\/\+1 counter on it|creatures can't (?:attack|block) unless their controller pays \{X\} for each (?:attacking|blocking) creature they control)$/i.exec(phrase))) {
    const texte = `${cap(m[1]!)}.`;
    const lu = parsePermanentAbilities(texte.replace(/\{X\}/g, "{1}"), "~", "Emblem");
    return lu.unknown.length === 0 && lu.statics.length > 0 && lu.triggers.length === 0 && lu.activated.length === 0 && pousser({ type: "regleDeCeTour", texte });
  }
  void lire;
  return false;
}
