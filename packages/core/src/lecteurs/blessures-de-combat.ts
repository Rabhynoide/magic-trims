/**
 * Les blessures de combat (510) et ce qui en découle : ce que les autres lecteurs ne lisent pas, en dernier recours
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `reecrireLigneCombat` (la ligne entière d'un déclencheur) : ce que l'événement nomme et que l'effet reprend (« they », « its controller ») ;
 *   - `corpsCombat` (corps d'un déclencheur) et `relireCombat` (texte d'un sort ou d'une capacité activée) : la même chose dite autrement (`REECRITURES`) ;
 *   - `lireCombat` (une phrase) : effets propres à cette famille, exécutés par `spell-exec/blessures-de-combat.ts`.
 */
import { permanentLabel, parsePermanentFilter } from "../effects-filters.js";
import type { Effect, SpellEffects } from "../effects-types.js";
import { ASSIGNS_TOUGHNESS_IF_GREATER, NUMBER_WORDS } from "../text.js";
import { quantityOf } from "../effects-variable.js";
import type { Lecture } from "./contexte.js";

type Corps = { effects: SpellEffects; optional: boolean };
type LireCorps = (texte: string) => (Corps & Record<string, unknown>) | null;
type Reecriture = [RegExp, string | ((...a: string[]) => string)];

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);

/** La ligne du déclencheur, condition comprise. */
const LIGNES: Reecriture[] = [
  // Mindblade Render : l'événement est « des Guerriers blessent un ou plusieurs de tes adversaires ».
  [/^Whenever your opponents are dealt combat damage, if any of that damage was dealt by an? ([A-Z][a-z]+), /, "Whenever one or more $1s deal combat damage to one or more of your opponents, "],
  // Raphael : la première fois du tour.
  [/^(Whenever ~ deals combat damage to a player) for the first time each turn, (.+?)\.?$/i, "$1, $2. This ability triggers only once each turn."],
  // Souls of the Faultless : une créature n'est blessée au combat que pendant le tour du joueur attaquant (506.2).
  [/^(Whenever ~ is dealt combat damage, you gain that much life) and attacking player loses that much life\b/i, "$1. The attacking player loses that much life"],
  // Brood Sliver : « its controller » est celui de la créature, pas le joueur blessé.
  [/^(Whenever an? [^,"]+ deals combat damage to a player), its controller may (create [^."]+)/i, "$1, that creature's controller may $2"],
  // Heroes in a Half Shell, Vaan : la virgule de l'énumération ne finit pas l'événement.
  [/^(Whenever one or more [A-Z][a-z]+s), ([A-Z][a-z]+s),? and\/or ([A-Z][a-z]+s) you control\b/, "$1 and/or $2 and/or $3 you control"],
  [/^(Whenever an? [A-Z][a-z]+), ([A-Z][a-z]+), ([A-Z][a-z]+), or ([A-Z][a-z]+) you control\b/, "$1 or $2 or $3 or $4 you control"],
  // Ezio : la condition au milieu de l'effet est une condition d'intervention de la capacité entière, revérifiée à la résolution.
  [/, you may pay ((?:\{[^}]+\})+) if (that player has \d+ or less life)\. When you do, /i, ", if $2, you may pay $1. When you do, "],
];

export const reecrireLigneCombat = (ligne: string): string => LIGNES.reduce((x, [re, par]) => x.replace(re, par as string), ligne);

/** Le corps, dit comme les lecteurs l'attendent. */
const REECRITURES: Reecriture[] = [
  // --- Plusieurs phrases d'un même effet : dites par une phrase convenue, que seul `lireCombat` connaît ---
  // Jeskai Infiltrator, Scalpelexis, Neyam Shai Murad, Willie Lumpkin, Mindleech Mass, Master of Predicaments, Breath of Fury.
  [/^exile (?:it|~) and the top card of your library in a face-down pile, shuffle that pile, then manifest those cards\b/i, "Pile de manifestation"],
  [/^that player exiles the top (two|three|four|five) cards of their library\. If two or more of those cards have the same name, repeat this process\b/i, (_, n) => `Exil par ${NUMBER_WORDS[n!.toLowerCase()]} tant que doublon`],
  [/\bIf you do, that player chooses a permanent card in your graveyard, then you put it onto the battlefield under your control\b/i, "Permanent choisi par ce joueur"],
  [/^you draw a card and that player may draw a card\. If they do, that player can't attack you or permanents you control during their next turn\b/i, "You draw a card. Pioche contre une treve"],
  [/^you may look at that player's hand\. If you do, you may cast a spell from among those cards without paying its mana cost\b/i, "Sort de la main de ce joueur"],
  [/^choose a card in your hand\. That player guesses whether the card's mana value is greater than (\d+)\. If the player guessed wrong, you may cast the card without paying its mana cost\b/i, "Valeur devinee $1"],
  [/^sacrifice it and attach ~ to a creature you control\./i, "Souffle de fureur."],
  // --- Quantités ---
  // Whispering Specter.
  [/^you may sacrifice it\. If you do, that player discards a card for each poison counter they have\b/i, "you may sacrifice ~. If you do, that player discards X cards, where X is the number of poison counters that player has"],
  // Nael, Sphinx of Clear Skies.
  [/\bThen if there are five basic land types among lands you control, /i, "Then if there are five or more basic land types among lands you control, "],
  // Sphinx of Clear Skies.
  [/^reveal the top X cards of your library, where X is ([^.]+)\. An opponent separates those cards into two piles\. Put one pile into your hand and the other into your graveyard\b/i, "Deux tas selon $1"],
  // Witch-king of Angmar.
  [/\bsacrifices a creature of their choice that dealt\b/i, "sacrifices a creature that dealt"],
  // Curie, Emergent Intelligence.
  [/^draw cards equal to its base power\b/i, "Pioche selon la force de base"],
  // Outland Colossus.
  [/^put six \+1\/\+1 counters on (?:it|~) and it becomes renowned\b/i, "put six +1/+1 counters on ~. It becomes renowned"],
  // Nashi.
  [/\bIf you put no cards into your hand this way\b/i, "If you didn't put a card into your hand this way"],
  // Azra Oddsmaker : la créature se choisit à la résolution (608.2d).
  [/^(you may discard a card\. If you do), choose a creature\. (Whenever that creature deals combat damage to a player this turn, [^.]+)\.?$/i, "$1, choose a creature. $2."],
  // Memory Vampire : le joueur défenseur est le joueur blessé.
  [/\b(cast target [a-z ]*card from )defending player's graveyard\b/i, "$1that player's graveyard"],
  // Kaust.
  [/\bturn target face-down attacking creature you control face up\b/i, "turn target attacking face-down creature you control face up"],
  // --- Bibliothèque et main du joueur blessé ---
  // Anowon.
  [/^that player mills a card for each 1 damage dealt to them\. If the player mills at least one creature card this way\b/i, "that player mills that many cards. If one or more creature cards were milled this way"],
  // Balshan Beguiler.
  [/^that player reveals (the top (?:two|three|four|five) cards of )their library\. You choose one of those cards and put it into their graveyard\b/i, "reveal $1that player's library. Put one of them into their graveyard"],
  // Biting-Palm Ninja.
  [/\bthat player reveals their hand and you choose (an? [a-z ]*card) from it\. Exile that card\b/i, "that player reveals their hand. You choose $1 from it. Exile that card"],
  [/\bYou choose (an? [a-z ]*card) from it\. That player exiles that card\b/i, "You choose $1 from it. Exile that card"],
  [/\bremove (an? [a-z+/0-9]+ counter) from it\. When you do\b/i, "remove $1 from ~. When you do"],
  // Doomsday Specter.
  [/^look at that player's hand and choose a card from it\. The player discards that card\b/i, "look at that player's hand. You choose a card from it. That player discards that card"],
  // Jagged Poppet.
  [/\bdiscards cards equal to the damage\b/i, "discards that many cards"],
  // Barrowgoyf, Rampant Frogantua, Nashi : les cartes meulées, puis celles qu'on reprend.
  [/^you may mill that many cards\. (?:If you do, )?(\w)/i, (_, c) => `you may have yourself mill that many cards. ${c!.toUpperCase()}`],
  [/^they mill that many cards\b/i, "that player mills that many cards"],
  // --- Marqueurs ---
  // Ayara's Oathsworn, Strixhaven Stadium.
  [/\bif it has (fewer than|exactly) (\w+) /gi, "if ~ has $1 $2 "],
  [/\. Then if it has (\w+ or more) ([a-z+/0-9]+) counters on it, remove them all and\b/i, ". Then if ~ has $1 $2 counters on it, remove all $2 counters from ~ and"],
  [/\btarget creature you control that doesn't have a (\S+) counter on it\b/i, "target creature you control without a $1 counter on it"],
  // Necrogen Rotpriest, Etali.
  [/^that player gets an additional poison counter\b/i, "that player gets a poison counter"],
  [/^they get that many poison counters\b/i, "that player gets that many poison counters"],
  // Vulture, Heroes in a Half Shell.
  [/^(put an? \S+ counter on each of) those creatures and draw a card\b/i, "$1 them. Draw a card"],
  // --- Sacrifice, départ ---
  // Ashling, the Extinguisher.
  [/^choose (target creature that player controls)\. The player sacrifices that creature\b/i, "that player sacrifices $1"],
  [/^sacrifice all other permanents you control and discard your hand\b/i, "sacrifice all other permanents you control. Discard your hand"],
  [/'s owner shuffles (?:him|her) into their library\b/i, "'s owner shuffles ~ into their library"],
  // --- Joueur blessé ---
  // Hoard Hauler.
  [/\bfor each (artifact|creature|land|enchantment) they control\b/i, "for each $1 that player controls"],
  [/^tap all lands that player controls and untap all lands you control\b/i, "tap all lands that player controls. Untap all lands you control"],
  [/\bfrom their graveyard\. (?=Put an? \S+ counter on ~ for each )/i, "from that player's graveyard. "],
  // Damocles Base.
  [/^(that player faces a villainous choice — )They (.+?), or they /i, "$1That player $2, or that player "],
  // --- La créature qui a blessé ---
  [/^put a \+1\/\+1 counter on (~) and (?=draw )/i, "put a +1/+1 counter on $1 and "],
  // --- Cartes de la main ou du cimetière, selon les blessures ---
  [/\bwith mana value less than or equal to that damage\b/i, "with mana value less than or equal to that amount"],
  // Venerable Warsinger.
  [/\bwith mana value X or less (from your graveyard to the battlefield), where X is the amount of damage ~ dealt to that player\b/i, "with mana value less than or equal to that amount $1"],
  // Michelangelo.
  [/^(you may put a creature card) and\/or a land card (from your hand onto the battlefield)\b/i, "$1 $2. You may put a land card $2"],
  // Stronghold Arena.
  [/^you may reveal the top card of your library and put it into your hand\. If you do, you lose life\b/i, "you may reveal the top card of your library. If you do, put it into your hand and you lose life"],
  // Graceful Antelope.
  [/\b(target land becomes? an? [A-Z][a-z]+) until ~ leaves the battlefield\b/i, "$1 for as long as ~ remains on the battlefield"],
  [/^you may have target land become an? ([A-Z][a-z]+) (for as long as ~ remains on the battlefield)\b/i, "you may have it so. Target land becomes a $1 $2"],
];

export function corpsCombat(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  return profond(() => {
    const lire = (t: string) => {
      const lu = parse(t);
      return lu && complet(lu.effects) ? lu : null;
    };
    const t = REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), texte);
    // « you may have … » : accepter, puis tout le reste a lieu.
    const accepte = /^you may have (?:it so\. |yourself |(?=that player return target ))(.+)$/is.exec(t);
    if (accepte) {
      const lu = lire(cap(accepte[1]!).replace(/^Mill /, "You mill ").replace(/^(That player return) (target permanent card) from their graveyard/, "Return $2 from that player's graveyard").replace(/^(Return target permanent card from that player's graveyard to) their hand/, "$1 its owner's hand"));
      return lu && !lu.optional ? { ...lu, optional: true } : null;
    }
    return (t !== texte ? lire(t) : null) ?? lireFaireBlesser(t, lire) ?? lireDeLaMain(t, lire) ?? lireTransformerAttacher(t, lire) ?? lireAutreCree(t, lire);
  });
}

/** Skirk Commando, Spark Mage : « you may have it deal N damage to target creature that player controls ». */
function lireFaireBlesser(texte: string, lire: LireCorps): ReturnType<LireCorps> {
  const m = /^you may have (?:it|~|this creature) deal (\d+ damage to target creature that player controls\.?)$/i.exec(texte);
  const lu = m && lire(`~ deals ${m[1]!}`);
  return lu ? { ...lu, optional: true } : null;
}

/** Broodcaller Scourge, Covert Technician : une carte de la main « with mana value less than or equal to that damage » (la quantité de l'événement). */
function lireDeLaMain(texte: string, lire: LireCorps): ReturnType<LireCorps> {
  const m = /^((?:you may )?put an? [^.,]+? card) with mana value less than or equal to that (?:damage|amount) (from your hand onto the battlefield\b.*)$/i.exec(texte);
  const lu = m && lire(`${m[1]!} ${m[2]!}`);
  if (!lu || lu.effects.effects.filter((e) => e.type === "putFromHand").length !== 1) return null;
  return { ...lu, effects: { ...lu.effects, effects: lu.effects.effects.map((e): Effect => (e.type === "putFromHand" ? { ...e, maxMvEvent: true } : e)) } };
}

/** Brood Sliver : « that creature's controller may create … » : ce joueur décide, et crée le jeton. */
function lireAutreCree(texte: string, lire: LireCorps): ReturnType<LireCorps> {
  const m = /^that creature's controller may (create an? [^.]+? token)\.?$/i.exec(texte);
  const lu = m && lire(cap(m[1]!));
  if (!lu || lu.optional || lu.effects.targets.length > 0) return null;
  return { ...lu, effects: { ...lu.effects, effects: [{ type: "commeJoueur", who: "event", facultatif: "créer ce jeton ?", effets: lu.effects.effects }] } };
}

/** Soul Seizer : « you may transform it. If you do, attach it to target creature that player controls ». */
function lireTransformerAttacher(texte: string, lire: LireCorps): ReturnType<LireCorps> {
  const m = /^you may transform (?:it|~)\. If you do, attach (?:it|~) to (target creature that player controls)\.?$/i.exec(texte);
  // La cible se lit comme celle de n'importe quel effet sur une créature de ce joueur.
  const lu = m && lire(`${cap(m[1]!)} gains haste until end of turn`);
  if (!lu || lu.effects.targets.length !== 1) return null;
  return { ...lu, optional: true, effects: { ...lu.effects, effects: [{ type: "transformerEtAttacher", target: 0 }] } };
}

/** Les relectures en cours : un corps réécrit une fois ne l'est plus par ses propres relectures. */
let profondeur = 0;
function profond<T>(f: () => T | null): T | null {
  if (profondeur >= 2) return null;
  profondeur++;
  try {
    return f();
  } finally {
    profondeur--;
  }
}

/** Le texte entier d'un sort ou d'une capacité activée, redit. */
export function relireCombat(texte: string, relire: (t: string) => SpellEffects): SpellEffects | null {
  const t = REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), texte);
  if (t === texte) return null;
  const lu = relire(t);
  return complet(lu) ? lu : null;
}

/** Phrases que rien d'autre ne lit (dernier recours de `parseSpellEffects`). */
export function lireCombat(c: Lecture, phrase: string): boolean {
  const { result } = c;
  const pousser = (...e: Effect[]): true => {
    result.effects.push(...e);
    return true;
  };
  let m: RegExpExecArray | null;
  // « that player » est ici celui de l'événement : dans un texte qui cible un joueur, ce serait la cible.
  if (/\bthat player\b|\bce joueur\b/i.test(phrase) && result.targets.some((t) => t.player)) return false;
  if (/^look at that player's hand$/i.test(phrase)) return pousser({ type: "revealHand", who: "event", look: true });
  if (/^that player gets that many poison counters$/i.test(phrase)) return pousser({ type: "poison", who: "event", count: "event" });
  if (/^cloak the top card of that player's library$/i.test(phrase)) return pousser({ type: "manifest", who: "you", libraryOf: "event", cloak: true });
  if ((m = /^that player sacrifices target (.+?) that player controls$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[1]!);
    if (!permanent) return false;
    return pousser({ type: "sacrificeTarget", target: c.target({ label: permanentLabel(permanent), permanent, eventPlayer: true }) });
  }
  if ((m = /^(?:~|it) deals (\d+) damage to target (creature|planeswalker|creature or planeswalker) that player controls$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[2]!);
    if (!permanent) return false;
    return pousser({ type: "damage", target: c.target({ label: permanentLabel(permanent), permanent, eventPlayer: true }), amount: parseInt(m[1]!, 10) });
  }
  const suivante = (c.sentences[c.index + 1] ?? "").trim().replace(/\.$/, "");
  /** La suite « If you do, … » lue seule, sans cible ; `[]` s'il n'y en a pas, `null` si elle n'est pas lue. */
  const suiteLue = (tete: RegExp): Effect[] | null => {
    const corps = tete.exec(suivante)?.[1];
    if (!corps) return [];
    const lu = c.readAlone(cap(corps));
    if (!lu || lu.targets.length > 0 || lu.effects.length === 0) return null;
    c.followUps.push(tete);
    return lu.effects;
  };
  // Hellcarver Demon.
  if (/^sacrifice all other permanents you control$/i.test(phrase)) return pousser({ type: "sacrifierLesAutres" });
  // Etrata, the Silencer.
  if ((m = /^that player loses the game if they own (three|four|five) or more exiled cards with (\w+) counters on them$/i.exec(phrase))) {
    return pousser({ type: "perdSiExilees", who: "event", marqueur: m[2]!.toLowerCase(), nombre: { three: 3, four: 4, five: 5 }[m[1]!.toLowerCase()]! });
  }
  // Nature's Will.
  if ((m = /^tap all (.+?)s that player controls$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    return !!filtre && pousser({ type: "engagerLesSiens", who: "event", filtre });
  }
  // Isperia the Inscrutable.
  if (/^choose a card name$/i.test(phrase) && /^that player reveals their hand$/i.test(suivante)) {
    const si = /^if a card with the chosen name is revealed this way, (.+)$/i;
    const corps = si.exec((c.sentences[c.index + 2] ?? "").trim().replace(/\.$/, ""))?.[1];
    const lu = corps ? c.readAlone(cap(corps)) : null;
    if (!lu || lu.targets.length > 0 || lu.effects.length === 0) return false;
    c.followUps.push(/^that player reveals their hand$/i, si);
    return pousser({ type: "nommerPuisReveler", who: "event", puis: lu.effects });
  }
  // Kaito, Dancing Shadow ; Zurgo and Ojutai.
  if (/^(?:you may )?return one of (?:them|those [A-Z][a-z]+s) to its owner's hand$/i.test(phrase)) {
    const puis = suiteLue(/^if you do, (.+)$/i);
    return !!puis && pousser({ type: "rendreUneDuLot", puis });
  }
  if (/^you may activate loyalty abilities of ~ twice this turn rather than only once$/i.test(phrase)) return pousser({ type: "extraLoyaltySelf", count: 1 });
  // Kediss, Super State (« it » : la créature qui a blessé, pas la source de la capacité), Saskia.
  if (/^(?:it|that creature) deals that much damage to each other opponent$/i.test(phrase)) return pousser({ type: "creatureInflige", a: "autresAdversaires" });
  if (/^(?:it|that creature) deals that much damage to the chosen player$/i.test(phrase)) return pousser({ type: "creatureInflige", a: "joueurChoisi" });
  // Jeskai Infiltrator.
  if (/^pile de manifestation$/i.test(phrase)) return pousser({ type: "pileManifestee" });
  // Gurzigost, Predatory Focus.
  if ((m = /^you may have (~|creatures you control) assign (?:its|their) combat damage this turn as though (?:it|they) weren't blocked$/i.exec(phrase))) return pousser({ type: "commeNonBloquees", de: m[1] === "~" ? "source" : "tiennes" });
  // Experimental Lab.
  if (/^turn that creature face up or put a \+1\/\+1 counter on it$/i.test(phrase)) return pousser({ type: "retournerOuMarqueur" });
  // Scalpelexis.
  if ((m = /^exil par (\d+) tant que doublon$/i.exec(phrase))) return pousser({ type: "exilerTantQueDoublon", who: "event", nombre: parseInt(m[1]!, 10) });
  // Nettling Nuisance.
  if (/^the token is goaded for the rest of the game$/i.test(phrase) && result.effects.at(-1)?.type === "token") return pousser({ type: "provoquePourToujours" });
  // Neyam Shai Murad.
  if (/^permanent choisi par ce joueur$/i.test(phrase)) return pousser({ type: "autreChoisitDansTonCimetiere", who: "event" });
  // Blim, Comedic Genius.
  if (/^(?:then )?each player loses life and discards cards equal to the number of permanents they control but don't own$/i.test(phrase)) return pousser({ type: "paientLesEmprunts" });
  // Kheru Mind-Eater.
  if (/^that player exiles a card from their hand face down$/i.test(phrase)) return pousser({ type: "exilerDeSaMainCachee", who: "event" });
  // Yidris.
  if (/^as you cast spells from your hand this turn, they gain cascade$/i.test(phrase)) return pousser({ type: "cascadeDepuisLaMain" });
  // Willie Lumpkin.
  if (/^pioche contre une treve$/i.test(phrase)) return pousser({ type: "piocheContreTreve", who: "event" });
  // The Weaver King.
  if ((m = /^(?:then )?for each opponent, put an? (.+?) card from that player's graveyard that was put there from their library this turn onto the battlefield under your control$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    return !!filtre && pousser({ type: "reanimerMeuleesDeChacun", filtre });
  }
  // Skyship Plunderer.
  if (/^for each kind of counter on target permanent or player, give that permanent or player another counter of that kind$/i.test(phrase)) {
    const cible = c.target({ label: "permanent ou joueur", player: true, permanent: { types: [], notTypes: [] } });
    return pousser({ type: "retirerMarqueurs", de: { cible }, nombre: 1, ouMettre: true, chaqueSorte: true, sansRetirer: true });
  }
  // Ziatora's Envoy : jouer un terrain, ou lancer un sort de valeur bornée, du dessus de la bibliothèque ; sinon la carte va en main.
  if (/^look at the top card of your library$/i.test(phrase) && /^you may play a land from the top of your library or cast a spell with mana value less than or equal to the damage dealt from the top of your library without paying its mana cost$/i.test(suivante)) {
    if (!/^if you don't, put that card into your hand\.?$/i.test((c.sentences[c.index + 2] ?? "").trim())) return false;
    c.followUps.push(/^you may play a land from the top of your library or cast a spell/i, /^if you don't, put that card into your hand$/i);
    return pousser({ type: "castFree", from: "libraryTop", count: 1, filter: { mv: { cmp: "le", amount: "event" } }, play: true, rest: "hand" });
  }
  // Mindleech Mass.
  if (/^sort de la main de ce joueur$/i.test(phrase)) return pousser({ type: "revealHand", who: "event", look: true }, { type: "castFree", from: "eventHand", filter: {} });
  // Master of Predicaments.
  if ((m = /^valeur devinee (\d+)$/i.exec(phrase))) return pousser({ type: "devinerValeur", who: "event", valeur: parseInt(m[1]!, 10) });
  // Azra Oddsmaker : choisie à la résolution, sans être ciblée (608.2d).
  if (/^choose a creature$/i.test(phrase) && /\bthat creature\b/i.test(suivante)) {
    c.target({ label: "créature", permanent: { types: ["creature"], notTypes: [] }, choice: true, upTo: true });
    return true;
  }
  // Sphinx of Clear Skies : la quantité est lue quand l'effet s'applique.
  if ((m = /^deux tas selon (.+)$/i.exec(phrase))) {
    const count = quantityOf(m[1]!, -1);
    return count !== null && pousser({ type: "twoPiles", count, separator: "opponent", rest: "graveyard" });
  }
  // Whispering Specter.
  if (/^that player discards a card for each poison counter they have$/i.test(phrase)) return pousser({ type: "discardPlayers", who: "event", count: 0, countAmount: { q: { poisonDeLEvenement: true } } });
  // Curie, Emergent Intelligence (208.4b).
  if (/^pioche selon la force de base$/i.test(phrase)) return pousser({ type: "draw", who: "you", count: { q: { forceDeBase: true } } });
  // Archmage's Newt : « instead » : la même carte, à un autre coût si la source est sellée.
  if ((m = /^that card gains flashback ((?:\{[^}]+\})+) until end of turn instead if ~ is saddled$/i.exec(phrase))) {
    const avant = result.effects.at(-1);
    if (avant?.type !== "grantFlashback") return false;
    avant.coutSiSellee = m[1]!;
    return true;
  }
  // Storm, Force of Nature.
  if (/^the next instant or sorcery spell you cast this turn has storm$/i.test(phrase)) return pousser({ type: "nextSpellGrant", grant: "Storm", types: ["instant", "sorcery"] });
  // S.S. Botany Bay.
  if (/^return each creature card you own exiled with (?:~|it) to the battlefield$/i.test(phrase)) return pousser({ type: "returnAllExiledWith", mesCreatures: true });
  // Souls of the Faultless : le joueur de l'attaque en cours.
  if (/^the attacking player loses that much life$/i.test(phrase)) return pousser({ type: "life", who: "attacking", amount: "-event" });
  // Outland Colossus (702.112b).
  if (/^it becomes renowned$/i.test(phrase)) return pousser({ type: "becomeRenowned" });
  // Breath of Fury.
  if (/^souffle de fureur$/i.test(phrase)) {
    const puis = suiteLue(/^if you do, (.+)$/i);
    return !!puis && puis.length > 0 && pousser({ type: "souffleDeFureur", puis });
  }
  // Jagged Poppet.
  if (/^(?:you )?discard that many cards$/i.test(phrase)) return pousser({ type: "discardChoose", count: 1, countEvent: true });
  // Kingpin of Crime.
  if (/^(?:until end of turn, )?creatures you control with toughness greater than their power assign combat damage equal to their toughness rather than their power(?: until end of turn)?$/i.test(phrase)) {
    return pousser({ type: "grantAll", filter: { types: ["creature"], notTypes: [], controller: "you" }, keywords: [ASSIGNS_TOUGHNESS_IF_GREATER] });
  }
  // Memory Vampire.
  if (/^any number of target players each mill that many cards$/i.test(phrase)) {
    const premiere = c.target({ label: "joueur", player: true, anyNumber: true, distinct: true });
    return pousser({ type: "mill", who: { targetsFrom: premiere }, count: "event" });
  }
  return false;
}
