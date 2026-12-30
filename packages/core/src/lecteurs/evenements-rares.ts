/**
 * Déclencheurs aux événements rares (recyclage, engagement, marqueurs, blessures reçues, blocage, face visible…) et étapes du tour
 * (« at the beginning of combat / of your end step … ») : ce que les autres lecteurs ne lisent pas, en dernier recours.
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `reecrireLigneRare` (la ligne d'un déclencheur) : l'événement ou ce que l'effet en reprend, dits autrement (`LIGNES`) ;
 *   - `corpsRare` (corps d'un déclencheur) : la même chose dite autrement (`REECRITURES`), ou un corps lu d'un bloc (`lireEntier`) ;
 *   - `lireRare` (une phrase) : effets propres à cette famille, exécutés par `spell-exec/evenements-rares.ts`.
 * Les événements eux-mêmes sont lus par `triggers-evenements.ts`.
 */
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { knownKeyword } from "../effects-support.js";
import type { Effect, PermanentFilter, SpellEffects } from "../effects-types.js";
import type { ObjetNomme } from "../effects-types-effets-29.js";
import { parseSpellEffects } from "../effects.js";
import { keywordList, NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

type Reecriture = [RegExp, string | ((...a: string[]) => string)];
type Corps = { effects: SpellEffects; optional: boolean };

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const appliquer = (texte: string, liste: Reecriture[]): string => liste.reduce((x, [re, par]) => x.replace(re, par as string), texte);

// --- La ligne du déclencheur -----------------------------------------------------------------------

const LIGNES: Reecriture[] = [
  // Firemane Commando ; Mirkwood Trapper : un fait de la déclaration des attaquants, qui ne change plus.
  [/^(Whenever another player attacks with (?:one|two|three) or more creatures), (.+?) if none of those creatures attacked you\.?$/i, "$1 and none of them attack you, $2."],
  [/^(Whenever a player attacks), if they aren't attacking you, /i, "$1 with one or more creatures and none of them attack you, "],
  // Diabolic Servitude.
  [/^(When )the (creature put onto the battlefield with ~ dies, )/i, "$1a $2"],
  // Kotis, Sibsig Champion.
  [/^(Whenever one or more [^,]+? enter), if one or more of them entered from a graveyard or was cast from a graveyard, /i, "$1 depuis un cimetiere, "],
  // Kitt Kanto : « that creature » est la cible de la capacité réflexive.
  [/\bWhen you do, target creature that player controls (gets \S+ and gains [a-z ]+ until end of turn)\. Goad that creature\.?$/i, "When you do, goad target creature that player controls. It $1."],
  // Venomous Fangs, Mammoth Harness, Venom : l'autre créature est celle de l'événement.
  [/^(Whenever enchanted creature (?:deals damage to|blocks or becomes blocked by) an? [^,]+, .*?)\bthe other creature\b/i, "$1that creature"],
  // Reaper of Sheoldred, Belltower Sphinx, Phyrexian Obliterator, Archfiend of Spite : le contrôleur de la source est le joueur de l'événement.
  [/^(Whenever a source(?: an opponent controls)? deals damage to [^,]+, .*?)\bthat source's controller\b/i, "$1that player"],
  // Druid's Call.
  [/^(Whenever enchanted creature is dealt damage, )its controller creates that many /i, "$1that player creates that many "],
  // Hooded Blightfang.
  [/^(Whenever [^,]+ deals (?:combat )?damage to a planeswalker, destroy that )planeswalker\b/i, "$1creature"],
  // Captain's Hook.
  [/^(Whenever ~ becomes unattached from a permanent, destroy that )permanent\b/i, "$1creature"],
  // Veteran Motorist, Reckless Velocitaur, Canyon Vaulter : le Véhicule piloté ou la Monture montée.
  [/^(Whenever ~ (?:crews|saddles) [^,]+, that )(?:Mount or Vehicle|Vehicle|Mount) /i, "$1creature "],
  // Catacomb Dragon : une énumération, dont la virgule ne finit pas l'événement.
  [/^(Whenever ~ becomes blocked by a nonartifact), (non-[A-Z][a-z]+ creature, )/, "$1 $2"],
  [/^(Whenever one or more noncreature), (nonland permanents you control enter, )/i, "$1 $2"],
  // Phyrexian Totem : « that many » est la quantité de l'événement, pas celle de la condition.
  [/^(Whenever ~ is dealt damage), if (?:it's|~ is) a creature, sacrifice that many permanents\.?$/i, "$1 while ~ is a creature, sacrifice that many permanents."],
  // Riders of the Mark.
  [/^(At the beginning of your end step, if ~ attacked this turn, )return it to its owner's hand\. If you do, create a number of (.+? tokens) equal to its toughness\.?$/i, "$1create a number of $2 equal to ~'s toughness, then return ~ to its owner's hand."],
];

/** Un corps ou une condition déplacés (« if it's the first time … this turn ») : la première fois est un fait de l'événement. */
const PREMIERES: Reecriture[] = [
  // Stalwart Successor, Botanical Brawler, Captain America.
  [/^(Whenever (?:one or more .+? are put on .+?|.+? becomes tapped(?: during your turn)?)), if it's the first time (?:(?:\+1\/\+1 )?counters have been put on that \w+|that creature has become tapped) this turn, /i, (_, evt) => `${/ during your turn$/i.test(evt!) ? evt!.replace(/ during your turn$/i, " for the first time each turn during your turn") : `${evt} for the first time each turn`}, `],
  // Thelon's Chant, Tourach's Chant, Overburden : mettre un permanent sur le champ de bataille, c'est le faire arriver sous son contrôle ; « that player » est alors son contrôleur.
  [/^(Whenever )a player puts (an? [^,]+?) onto the battlefield, (.*?)\bunless the player puts\b/i, "$1$2 enters, $3unless that player puts"],
  [/^(Whenever )a player puts (an? [^,]+?) onto the battlefield, /i, "$1$2 enters, "],
  // Tui and La : un nom au pluriel.
  [/^(Whenever ~ becomes? (?:un)?tapped, .*?)\bon them\b/i, "$1on ~"],
  [/^(Whenever ~) become (untapped|tapped),/i, "$1 becomes $2,"],
  // Price of Glory.
  [/^(Whenever a player taps a land for mana), if it's not that player's turn, destroy that land\.?$/i, "$1, if it's not that player's turn, destroy it."],
];

/** L'événement redit, ou la ligne telle quelle. */
export function reecrireLigneRare(ligne: string): string {
  return appliquer(ligne, [...LIGNES, ...PREMIERES]);
}

// --- Corps -----------------------------------------------------------------------------------------

const REECRITURES: Reecriture[] = [
  // --- Pronoms et ordre des mots ---
  // Invasion of Muraganda.
  [/^((?:another )?target creature gets \S+) and loses all abilities until end of turn\.?$/i, "$1 until end of turn. It loses all abilities until end of turn."],
  // Angelic Skirmisher.
  [/^choose ([a-z ]+(?:, [a-z ]+)*,? or [a-z ]+)\. Creatures you control gain that ability until end of turn\.?$/i, "creatures you control gain your choice of $1 until end of turn."],
  // Well of Ideas, Bandit's Talent, Malignant Growth : à l'étape de pioche, des cartes de plus que celle de la règle (504.1).
  [/\bdraw(s?) (two|three) additional cards\b/i, "draw$1 $2 cards"],
  [/\bdraw(s?) an additional card\b/i, "draw$1 a card"],
  [/^(that player draws a card for each growth counter on ~), then ~ deals damage to the player equal to the number of cards they drew this way\.?$/i, "$1. ~ deals damage to that player equal to the number of cards drawn this way."],
  // Bruce Banner.
  [/^put a \+1\/\+1 counter on (?:him|her|it)\. If (?:he|she|it)'s attacking, untap (?:him|her|it) and there is an additional combat phase after this phase\.?$/i, "Put a +1/+1 counter on ~. If ~ is attacking, untap ~. If ~ is attacking, there is an additional combat phase after this phase."],
  // Cloud Cover.
  [/^you may return that permanent to its owner's hand\.?$/i, "you may return it to its owner's hand."],
  // The Howling Abomination.
  [/^(?:it|~) gets (\S+) until end of turn and deals (\d+ damage to each opponent)\.?$/i, "~ gets $1 until end of turn. ~ deals $2."],
  // Ageless Sentinels.
  [/^it becomes (an? [A-Z][a-z]+ [A-Z][a-z]+), and it loses defender\.?$/i, "~ loses defender. ~ becomes $1."],
  // Meglonoth.
  [/^~ deals damage to that creature's controller equal to ~'s power\.?$/i, "~ deals damage equal to its power to that creature's controller."],
  // Johtull Wurm.
  [/^it gets -(\d)\/-(\d) until end of turn for each creature blocking it beyond the first\.?$/i, "~ gets -$1/-$2 until end of turn for each creature blocking it beyond the first."],
  // Catacomb Dragon.
  [/\bwhere X is half the creature's power, rounded down\b/i, "where X is half that creature's power, rounded down"],
  // Moon Girl and Devil Dinosaur.
  [/^until end of turn, ~'s base power and toughness become (\d+\/\d+) and (?:it|they) gains? ([a-z, ]+)\.?$/i, "~ has base power and toughness $1 and gains $2 until end of turn."],
  // Colfenor's Urn.
  [/^sacrifice (?:~|it)\. If you do, return those cards to the battlefield under their owner's control\.?$/i, "sacrifice ~. If you do, return all cards exiled with ~ to the battlefield under their owners' control."],
  // Workshop Elders : « If you do » : la cible est devenue une créature.
  [/^you may have (target [^.]+? you control) become (an? [^.]+?)\. If you do, (put \w+ \+1\/\+1 counters on it)\.?$/i, "you may have $1 become $2. Then $3."],
  // Lathiel.
  [/^distribute up to that many \+1\/\+1 counters among any number of other target creatures\.?$/i, "distribute X +1/+1 counters among any number of other target creatures, where X is the amount of life you gained this turn."],
  // Archfiend of Spite.
  [/^that player loses that much life unless they sacrifice that many permanents of their choice\.?$/i, "that player loses that much life unless they sacrifice that many permanents."],
  // Fall of Cair Andros, Venerable Warsinger.
  [/\bwhere X is (?:that excess damage|the amount of damage (?:~|this creature) dealt to that player)\b/i, "where X is that much damage"],
  // Abiding Grace.
  [/\btarget creature card with mana value (\d+) from your graveyard\b/i, "target creature card with mana value exactly $1 from your graveyard"],
  // Lich's Tomb.
  [/^sacrifice a permanent for each 1 life you lost\.?$/i, "sacrifice that many permanents."],
  // Mirko.
  [/\bwith power less than ~'s (?=from\b)/i, "with power less than ~'s power "],
  // Monsoon, Angel's Trumpet.
  [/^(tap all untapped .+? that player controls(?: that didn't attack this turn)?)(?: and|\.) ~ deals (?:X )?damage to (?:the|that) player(?: equal to|, where X is) the number of [A-Za-z]+ tapped this way\.?$/i, "$1. ~ deals X damage to that player, where X is the number of permanents tapped this way."],
  // Fandaniel.
  [/^each opponent may sacrifice a nontoken creature of their choice\. Each opponent who doesn't loses (\d+) life for each (.+)\.?$/i, "each opponent loses X life unless they sacrifice a nontoken creature of their choice, where X is $1 times the number of $2."],
  // Promise of Tomorrow.
  [/^sacrifice ~ and return all cards exiled with (?:it|~) to the battlefield under your control\.?$/i, "sacrifice ~. Return all cards exiled with ~ to the battlefield under your control."],
  // Consuming Blob : une force et une endurance définies par une capacité (604.3) remplacent l'imprimée absente.
  [/^create an? ((?:white|blue|black|red|green|colorless) [A-Z][a-z]+ creature token with "This token's power is )/i, "create a 0/0 $1"],
  // Discordant Spirit.
  [/^put a \+1\/\+1 counter on ~ for each 1 damage dealt to you this turn\.?$/i, "put X +1/+1 counters on ~, where X is the damage dealt to you this turn."],
  // Valakut Exploration.
  [/^put them into their owner's graveyard, then ~ deals that much damage to each opponent\.?$/i, "put all cards exiled with ~ into their owner's graveyard. ~ deals that much damage to each opponent."],
  // Concealing Curtains.
  [/\bIf you do, that player discards that card, then draws a card\.?$/i, "If you do, that player discards that card. If you do, that player draws a card."],
  // Halvar, SOLDIER Military Program.
  [/^choose one\. If you control a commander, you may choose both instead\. (?=•)/i, "choose one. If you control a commander as you cast ~, you may choose both instead. "],
  // Cecily, Glorfindel.
  [/\beleven or more cards in your hand\b/i, "eleven or more cards in hand"],
  // Pitchstone Wall : la carte défaussée est celle de l'événement.
  [/^you may sacrifice ~\. If you do, return the discarded card from your graveyard to your hand\.?$/i, "you may sacrifice ~. If you do, Reprendre la defaussee."],
  // Ashcoat of the Shadow Swarm : meuler n'est pas un paiement, la suite vaut dès qu'on accepte.
  [/^you may (mill \w+ cards)\. If you do, (return [^.]+)\.?$/i, "you may $1. Puis $2."],
  // Scavenger's Talent.
  [/^(you may sacrifice \w+) other (nonland permanents\. If you do, return a creature card from your graveyard to the battlefield) with a finality counter on it\.?$/i, "$1 $2 with a finality counter on it."],
  // Ruhan of the Fomori, Raving Dead, Ursine Monstrosity.
  [/\bchoose an opponent at random\. ~ attacks that player this combat if able\b/i, "Attaquer un adversaire au hasard"],
  [/^mill a card and Attaquer un adversaire au hasard\. Until end of turn, ~ gains indestructible and gets (\+1\/\+1 for each .+?)\.?$/i, "Mill a card. Attaquer un adversaire au hasard. ~ gains indestructible until end of turn. ~ gets $1 until end of turn."],
  // Sol'Kanar, Zuko.
  [/\bexile ~, then return (?:it|him|her) to the battlefield under an opponent's control\b/i, "Revenir chez un adversaire"],
  // Omenpath Journey.
  [/^choose a card at random exiled with ~ and put it onto the battlefield tapped\.?$/i, "Poser une exilee au hasard."],
  // Skullspore Nexus, Serene Sleuth, Weaver of Lies.
  [/\bThen each creature you control is no longer goaded\b/i, "Each creature you control is no longer goaded"],
  // Narci, Fable Singer.
  [/\bthat Saga's mana value\b/i, "that permanent's mana value"],
  // Erdwal Illuminator.
  [/^investigate an additional time\.?$/i, "investigate."],
];

/** « Choose one and ~ gets +1/+1 … • A • B » (Glorfindel, Zuko) : la partie commune rejoint chaque mode. */
function partieCommune(texte: string): string {
  const m = /^(choose one(?: that hasn't been chosen)?) and ([^.•—]+?)(?:\.| —) (•.+)$/i.exec(texte);
  return m ? `${m[1]!} — ${m[3]!.split("•").map((x) => x.trim()).filter(Boolean).map((x) => `• ${cap(m[2]!)}. ${x}`).join(" ")}` : texte;
}

const seul = (...effects: Effect[]): Corps => ({ effects: { targets: [], effects, unknown: [] }, optional: false });

/** Corps lus d'un bloc. */
function lireEntier(texte: string, parse: (t: string) => Corps | null): Corps | null {
  const t = texte.replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if (/^you may reveal your hand and put all land cards from it onto the battlefield\. If you do, discard your hand$/i.test(t)) return { ...seul({ type: "poserSesTerrains" }), optional: true };
  if (/^you may cast it from your graveyard$/i.test(t)) return { ...seul({ type: "lancerLaDefaussee" }), optional: true };
  if (/^you may exile one of them from your graveyard\. If you do, you may cast it this turn$/i.test(t)) return seul({ type: "exilerUneDefaussee" });
  if (/^exile them from your graveyard$/i.test(t)) return seul({ type: "exilerLesDefaussees" });
  if (/^you may discard a nonland card\. If you do, search your library for a card with the same mana value as that card, reveal it, put it into your hand, then shuffle$/i.test(t)) return { ...seul({ type: "defausserPourChercher" }), optional: true };
  if ((m = /^you may reveal your hand\. If cards with at least (\w+) different mana values are revealed this way, that player loses the game$/i.exec(t))) return { ...seul({ type: "revelerPourVaincre", valeurs: NUMBER_WORDS[m[1]!.toLowerCase()]! }), optional: true };
  if (/^add mana equal to enchanted permanent's mana cost$/i.test(t)) return seul({ type: "manaDuCoutEnchante" });
  if (/^return to their owners' hands all creatures your opponents control with toughness less than the exploited creature's toughness$/i.test(t)) return seul({ type: "renvoyerMoinsEndurantes" });
  if (/^discover again for the same value$/i.test(t)) return seul({ type: "redecouvrir" });
  if (/^at end of combat, destroy it and all creatures it blocked this turn$/i.test(t)) return seul({ type: "detruireSoiEtBloquees" });
  const enfants = (x: string): Effect[] | null => {
    const lu = parseSpellEffects(`${cap(x)}.`, "~");
    return lu.unknown.length === 0 && lu.targets.length === 0 && lu.effects.length > 0 ? lu.effects : null;
  };
  // Auntie Ool.
  if ((m = /^(.+) if you control that creature\. If you don't control it, its controller (loses|gains|draws|discards) (.+)$/i.exec(t))) {
    const oui = enfants(m[1]!);
    const non = enfants(`you ${m[2]!.replace(/s$/i, "")} ${m[3]!}`);
    return oui && non ? seul({ type: "selonControleur", oui, non }) : null;
  }
  // Steam Vines, Kudzu.
  if ((m = /^destroy it( and ~ deals \d+ damage to that land's controller)?\. That (?:player|land's controller) (may attach|attaches) ~ to a land of their choice$/i.exec(t))) {
    const debut = parse(m[1] ? `destroy it. ${m[1].replace(/^ and /, "")}.` : "destroy it.");
    return debut && debut.effects.unknown.length === 0 && !debut.optional ? { ...debut, effects: { ...debut.effects, effects: [{ type: "deplacerAura", avant: debut.effects.effects, ...(/^may/i.test(m[2]!) ? { facultatif: true as const } : {}) }] } } : null;
  }
  // Crystalline Giant.
  if ((m = /^choose a kind of counter at random that ~ doesn't have on it from among (.+)\. Put a counter of that kind on ~$/i.exec(t))) return seul({ type: "marqueurAuHasard", parmi: m[1]!.split(/,\s*(?:and\s+)?|\s+and\s+/i).map((x) => x.trim().toLowerCase()).filter(Boolean) });
  // Bounty of the Luxa.
  if ((m = /^remove all (\w+) counters from ~\. If no counters were removed this way, (.+?)\. Otherwise, (.+)$/i.exec(t))) {
    const [aucun, sinon] = [enfants(m[2]!), enfants(m[3]!)];
    return aucun && sinon ? seul({ type: "retirerPuis", marqueur: m[1]!.toLowerCase(), aucun, sinon }) : null;
  }
  if (/^you gain life equal to that player's life total as the turn began$/i.test(t)) return seul({ type: "vieDuPerdant" });
  if (/^(?:it|~) deals that much damage to the chosen player$/i.test(t)) return seul({ type: "blesserLeJoueurChoisi" });
  // Aggression, Insubordination : « that creature » est la créature enchantée.
  if ((m = /^(destroy that creature) if it didn't attack this turn$/i.exec(t) ?? /^(~ deals \d+ damage to that player) unless that creature attacked this turn$/i.exec(t))) {
    const suite = parse(`${m[1]!}.`);
    return suite && suite.effects.unknown.length === 0 && suite.effects.targets.length === 0 && !suite.optional ? seul({ type: "siHoteOisif", effets: suite.effects.effects }) : null;
  }
  // Kratos : comptées à la résolution, sans cible.
  if (/^~ deals damage to that player equal to the number of creatures that player controls that didn't attack this turn$/i.test(t)) return seul({ type: "blesserSelonSesRestees" });
  // Bleeding Effect, Concerted Effort.
  if ((m = /^creatures you control gain ([a-z ]+) until end of turn if (a creature card in your graveyard|a creature you control) has \1\. The same is true for (.+)$/i.exec(t))) {
    const motsCles = [m[1]!.toLowerCase(), ...keywordList(m[3]!)];
    return motsCles.every((k) => knownKeyword(k) || /^(?:landwalk|protection)$/.test(k)) ? seul({ type: "motsClesPartages", motsCles, ...(/graveyard/i.test(m[2]!) ? { cimetiere: true } : {}) }) : null;
  }
  if ((m = /^until end of turn, each other creature you control gets \+1\/\+1 if it has flying, \+1\/\+1 if it has first strike, and so on for (.+)$/i.exec(t))) {
    return seul({ type: "bonusParMotCle", motsCles: ["flying", "first strike", ...keywordList(m[1]!)] });
  }
  if ((m = /^(.+?\.) Each player may put a land card from their hand onto the battlefield, then each opponent who didn't draws a card$/i.exec(t))) {
    const debut = parse(m[1]!);
    return debut && debut.effects.unknown.length === 0 && !debut.optional ? { ...debut, effects: { ...debut.effects, effects: [...debut.effects.effects, { type: "terrainOuPioche" }] } } : null;
  }
  // Gluntch : « choose a player. They put …. Choose a second player to …. Then choose a third player to … ».
  if ((m = /^choose a player\. They (.+?)\. Choose a second player to (.+?)\. Then choose a third player to (.+)$/i.exec(t))) {
    const suites = [m[1]!, m[2]!, m[3]!].map((x) => ({ lu: parseSpellEffects(`${cap(x.replace(/\bthey control\b/i, "you control"))}.`, "~") }));
    if (suites.some(({ lu }) => lu.unknown.length > 0 || lu.targets.length > 0 || lu.effects.length === 0)) return null;
    return seul({ type: "joueursTourATour", suites: suites.map(({ lu }) => ({ effets: lu.effects })) });
  }
  return null;
}

/** Le corps d'un déclencheur que rien d'autre ne lit. */
export function corpsRare(texte: string, parse: (t: string) => Corps | null): Corps | null {
  const entier = lireEntier(texte, parse);
  if (entier) return entier;
  const reecrit = partieCommune(appliquer(texte, REECRITURES));
  if (reecrit === texte) return null;
  const lu = parse(reecrit) ?? parse(cap(reecrit));
  return lu && lu.effects.unknown.length === 0 && (lu.effects.effects.length > 0 || !!lu.effects.modes) ? lu : null;
}

// --- Une phrase ------------------------------------------------------------------------------------

/** Phrases que rien d'autre ne lit (dernier recours de `parseSpellEffects`). */
export function lireRare(c: Lecture, brute: string): boolean {
  const { result } = c;
  const phrase = brute.trim().replace(/\.$/, "");
  const pousser = (...e: Effect[]): true => {
    result.effects.push(...e);
    return true;
  };
  let m: RegExpExecArray | null;
  if (/^attaquer un adversaire au hasard$/i.test(phrase)) return pousser({ type: "attaquerAuHasard" });
  if (/^revenir chez un adversaire$/i.test(phrase)) return pousser({ type: "revenirChezUnAdversaire" });
  if (/^poser une exilee au hasard$/i.test(phrase)) return pousser({ type: "exileeAuHasard" });
  if (/^your life total becomes half your starting life total, rounded up$/i.test(phrase)) return pousser({ type: "moitieDesPvDeDepart" });
  // Master of the Veil, Weaver of Lies.
  if ((m = /^turn (?:up to (one|two|three) |(any number of) )?target (creatures?) with (?:a morph ability|morph abilities)( other than ~)? face down$/i.exec(phrase))) {
    const n = m[2] ? 10 : m[1] ? NUMBER_WORDS[m[1].toLowerCase()]! : 1;
    const permanent: PermanentFilter = { types: ["creature"], notTypes: [], mue: true };
    for (let i = 0; i < n; i++) result.effects.push({ type: "turnFaceDown", target: c.target({ label: `${permanentLabel(permanent)} avec la mue`, permanent, ...(m[4] ? { another: true } : {}), ...(m[1] || m[2] ? { upTo: true, distinct: true } : {}) }) });
    return true;
  }
  if ((m = /^each (creature .+?) is no longer goaded$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    return !!filtre && pousser({ type: "plusProvoquees", filtre });
  }
  if ((m = /^tap all untapped (.+?) that player controls( that didn't attack this turn)?$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!.replace(/s$/, ""));
    return !!filtre && pousser({ type: "engagerCeuxDuJoueur", filtre: { ...filtre, ...(m[2] ? { pasAttaqueCeTour: true as const } : {}) } });
  }
  if (result.effects.some((e) => e.type === "engagerCeuxDuJoueur") && /^~ deals x damage to that player, where x is the number of permanents tapped this way$/i.test(phrase)) {
    return pousser({ type: "damage", target: "event", amount: { q: { tappedThisWay: true } } });
  }
  // Shape Stealer, Halfdane, Galion, Exuberant Wolfbear : jusqu'à la fin du tour, sauf durée dite ailleurs.
  if ((m = /^(~|enchanted creature|that creature|target .+?|it)'s base power and toughness become equal to (~|that creature|enchanted creature|target .+?|the power and toughness of target .+?)(?:'s power and toughness)? until end of turn$/i.exec(phrase))) {
    const lire = (t: string): ObjetNomme | null => {
      const x = t.replace(/^the power and toughness of /i, "");
      if (/^~$/.test(x)) return "soi";
      if (/^enchanted creature$/i.test(x)) return "hote";
      if (/^that creature$/i.test(x)) return "event";
      const f = /^target (.+)$/i.exec(x);
      const permanent = f && parsePermanentFilter(f[1]!);
      return permanent ? { target: c.target({ label: permanentLabel(permanent), permanent }) } : null;
    };
    const qui = lire(m[1]!);
    const modele = qui && lire(m[2]!);
    return !!qui && !!modele && pousser({ type: "forceComme", qui, modele });
  }
  // Liliana's Scrounger, SOLDIER Military Program : sans cibler.
  if ((m = /^put (an?|two|three) (\S+) counters? on (?:(an?|another) |each of up to (two|three) )(.+)$/i.exec(phrase)) && !/\btarget\b/i.test(m[5]!) && / you control$/i.test(m[5]!)) {
    const filtre: PermanentFilter | null = parsePermanentFilter(m[4] ? m[5]!.replace(/s( you control)$/i, "$1") : m[5]!);
    if (!filtre || /^another$/i.test(m[3] ?? "")) return false;
    return pousser({ type: "marquerAuChoix", filtre, marqueur: m[2]!.toLowerCase(), nombre: NUMBER_WORDS[m[1]!.toLowerCase()] ?? 1, ...(m[4] ? { jusqua: NUMBER_WORDS[m[4].toLowerCase()]! } : {}) });
  }
  return false;
}
