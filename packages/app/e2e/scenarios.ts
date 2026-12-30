/**
 * Scénarios des tests d'interface : chaque fonction construit une partie dans
 * un état précis (cartes en jeu, main, mana) avec les outils de test du moteur,
 * et la range dans une sauvegarde que l'appli « reprend » (voir `lancer-appli.ts`).
 * Les textes Oracle sont exacts : l'interface lit les cartes comme en vrai.
 */
import type { HostSnapshot } from "@magic-trims/host";
import type { CardData, GameLogFile, GameState } from "@magic-trims/core";
import { ENGINE_VERSION } from "../../core/src/engine-version.js";
import { applyAction, type GameAction } from "../../core/test/preparation.js";
import { parseSpellEffects } from "../../core/src/effects.js";
import { dealDamage } from "../../core/src/reducer-degats.js";
import { applyAction as applyCoreAction, applySpellEffects } from "../../core/src/reducer.js";
import { endTurn, fakeCard, fakeDeck, keepAllHands, newTestGame, openingTestGame } from "../../core/test/helpers.js";
import { createGame } from "../../core/src/setup.js";

export interface Scenario {
  game: GameState;
  /** Joueurs tenus par l'ordinateur. */
  bots?: string[];
  /** Identifiants d'instance utiles aux tests. */
  ids: Record<string, string>;
}

const oracle = (name: string, typeLine: string, manaCost: string, oracleText: string, extra: Partial<CardData> = {}): CardData =>
  fakeCard(name, { typeLine, manaCost, oracleText, ...extra });

export const CARTES = {
  hellkite: oracle("Blast-Furnace Hellkite", "Creature — Dragon", "{7}{R}{R}", "Artifact offering (You may cast this spell as though it had flash by sacrificing an artifact and paying the difference in mana costs between this and the sacrificed artifact. Mana cost includes color.)\nFlying, double strike\nCreatures attacking your opponents have double strike.", { manaValue: 9, colors: ["R"], power: "5", toughness: "5" }),
  wearDown: oracle("Wear Down", "Sorcery", "{1}{G}", "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nDestroy target artifact or enchantment. If the gift was promised, instead destroy two target artifacts and/or enchantments.", { manaValue: 2, colors: ["G"] }),
  planarOutburst: oracle("Planar Outburst", "Sorcery", "{3}{W}{W}", "Destroy all nonland creatures.\nAwaken 4—{5}{W}{W}{W} (If you cast this spell for {5}{W}{W}{W}, also put four +1/+1 counters on target land you control and it becomes a 0/0 Elemental creature with haste. It's still a land.)", { manaValue: 5, colors: ["W"] }),
  sentinelles: oracle("Scaleguard Sentinels", "Creature — Human Soldier", "{G}{G}", "As an additional cost to cast this spell, you may reveal a Dragon card from your hand.\nThis creature enters with a +1/+1 counter on it if you revealed a Dragon card or controlled a Dragon as you cast this spell.", { manaValue: 2, colors: ["G"], power: "2", toughness: "3" }),
  voltageSurge: oracle("Voltage Surge", "Instant", "{1}{R}", "As an additional cost to cast this spell, you may sacrifice an artifact.\nVoltage Surge deals 2 damage to target creature or planeswalker. If this spell's additional cost was paid, Voltage Surge deals 4 damage instead.", { manaValue: 2, colors: ["R"] }),
  deflectingSwat: oracle("Deflecting Swat", "Instant", "{2}{R}", "If you control a commander, you may cast this spell without paying its mana cost.\nYou may choose new targets for target spell or ability.", { manaValue: 3, colors: ["R"] }),
  vinebender: oracle("Foggy Swamp Vinebender", "Creature — Human Warrior Ally", "{3}{G}", "This creature can't be blocked by creatures with power 2 or less.\nWaterbend {5}: Put a +1/+1 counter on this creature. Activate only during your turn. (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}.)", { manaValue: 4, colors: ["G"], power: "4", toughness: "3" }),
  glutton: oracle("Gristle Glutton", "Creature — Goblin Scout", "{1}{R}", "{T}, Blight 1: Discard a card. If you do, draw a card. (To blight 1, put a -1/-1 counter on a creature you control.)", { manaValue: 2, colors: ["R"], power: "1", toughness: "3" }),
  chercheuse: oracle("Forensic Researcher", "Creature — Merfolk Detective", "{2}{U}", "{T}: Untap another target permanent you control.\n{T}, Collect evidence 3: Tap target creature you don't control. (To collect evidence 3, exile cards with total mana value 3 or greater from your graveyard.)", { manaValue: 3, colors: ["U"], power: "3", toughness: "3" }),
  bolasCitadel: oracle("Bolas's Citadel", "Legendary Artifact", "{3}{B}{B}{B}", "You may look at the top card of your library any time.\nYou may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.\n{T}, Sacrifice ten nonland permanents: Each opponent loses 10 life.", { manaValue: 6, colors: ["B"] }),
  arcane: oracle("Reach Through Mists", "Instant — Arcane", "{U}", "Draw a card.", { manaValue: 1, colors: ["U"] }),
  veil: oracle("Veil of Secrecy", "Instant — Arcane", "{1}{U}", "Target creature gains shroud until end of turn and can't be blocked this turn.\nSplice onto Arcane—Return a blue creature you control to its owner's hand. (As you cast an Arcane spell, you may reveal this card from your hand and pay its splice cost. If you do, add this card's effects to that spell.)", { manaValue: 2, colors: ["U"] }),
  brutalHordechief: oracle("Brutal Hordechief", "Creature — Orc Warrior", "{3}{B}", "Whenever a creature you control attacks, defending player loses 1 life and you gain 1 life.\n{3}{R/W}{R/W}: Creatures your opponents control block this turn if able, and you choose how those creatures block.", { manaValue: 4, colors: ["B"], power: "3", toughness: "3" }),
  oiseau: oracle("Storm Crow", "Creature — Bird", "{1}{U}", "Flying", { manaValue: 2, colors: ["U"], power: "1", toughness: "2" }),
  gush: oracle("Gush", "Instant", "{4}{U}", "You may return two Islands you control to their owner's hand rather than pay this spell's mana cost.\nDraw two cards.", { manaValue: 5, colors: ["U"] }),
  karai: oracle("Karai, Future of the Foot", "Legendary Creature — Human Ninja", "{1}{W}{B}", "Sneak {2}{W}{B} (You may cast this spell for {2}{W}{B} if you also return an unblocked attacker you control to hand during the declare blockers step. She enters tapped and attacking.)\nWhenever Karai deals combat damage to a player, return target creature card from your graveyard to your hand. If her sneak cost was paid this turn, instead return that card to the battlefield.", { power: "3", toughness: "3", manaValue: 3, colors: ["W", "B"] }),
  electroBolt: oracle("Electro's Bolt", "Sorcery", "{2}{R}", "Electro's Bolt deals 4 damage to target creature.\nMayhem {1}{R} (You may cast this card from your graveyard for {1}{R} if you discarded it this turn. Timing rules still apply.)", { manaValue: 3, colors: ["R"] }),
  oscorp: oracle("Oscorp Industries", "Land", "", "This land enters tapped.\nWhen this land enters from a graveyard, you lose 2 life.\n{T}: Add {U}, {B}, or {R}.\nMayhem (You may play this card from your graveyard if you discarded it this turn. Timing rules still apply.)", { manaValue: 0 }),
  benReilly: oracle("Scarlet Spider, Ben Reilly", "Legendary Creature — Spider Human Hero", "{1}{R}{G}", "Web-slinging {R}{G} (You may cast this spell for {R}{G} if you also return a tapped creature you control to its owner's hand.)\nTrample\nSensational Save — If Scarlet Spider was cast using web-slinging, he enters with X +1/+1 counters on him, where X is the mana value of the returned creature.", { power: "4", toughness: "3", manaValue: 3, colors: ["R", "G"] }),
  escapeDetection: oracle("Escape Detection", "Instant", "{1}{U}{U}", "Freerunning—Return a blue creature you control to its owner's hand. (You may cast this spell for its freerunning cost if you dealt combat damage to a player this turn with an Assassin or commander.)\nReturn target creature to its owner's hand.\nDraw a card.", { manaValue: 3, colors: ["U"] }),
  ile: fakeCard("Island", { typeLine: "Basic Land — Island", manaCost: "", manaValue: 0, oracleText: "({T}: Add {U}.)" }),
  cantripNoir: oracle("Sondage", "Instant", "{1}{B}", "Draw a card.", { manaValue: 2, colors: ["B"] }),
  criDeGuerre: oracle("Cri de guerre", "Sorcery", "{1}{R}", "Creatures you control get +2/+2 and gain flying until end of turn.", { manaValue: 2, colors: ["R"] }),
  gallifrey: fakeCard("Gallifrey Falls // No More", {
    typeLine: "Instant // Instant",
    manaCost: "{4}{R}{R} // {2}{W}",
    manaValue: 9,
    colors: ["R", "W"],
    oracleText: "Gallifrey Falls deals 4 damage to each creature. If a creature dealt damage this way would die this turn, exile it instead.\nFuse (You may cast one or both halves of this card from your hand.)\n//\nAny number of target creatures you control phase out.\nFuse (You may cast one or both halves of this card from your hand.)",
    faces: [
      { name: "Gallifrey Falls", typeLine: "Instant", manaCost: "{4}{R}{R}", oracleText: "Gallifrey Falls deals 4 damage to each creature. If a creature dealt damage this way would die this turn, exile it instead.\nFuse (You may cast one or both halves of this card from your hand.)" },
      { name: "No More", typeLine: "Instant", manaCost: "{2}{W}", oracleText: "Any number of target creatures you control phase out.\nFuse (You may cast one or both halves of this card from your hand.)" },
    ],
  }),
  flailingOgre: oracle("Flailing Ogre", "Creature — Ogre", "{2}{R}", "{1}: This creature gets +1/+1 until end of turn. Any player may activate this ability.\n{1}: This creature gets -1/-1 until end of turn. Any player may activate this ability.", { manaValue: 3, colors: ["R"] }),
  pandorica: oracle("The Pandorica", "Legendary Artifact", "{1}{W}", "You may choose not to untap The Pandorica during your untap step.\n{1}{W}, {T}: Untap another target nonland permanent, then it phases out. It can't phase in for as long as The Pandorica remains tapped. When The Pandorica becomes untapped or leaves the battlefield, that permanent phases in. Activate only as a sorcery.", { manaValue: 2, colors: ["W"] }),
  psychicPaper: oracle("Psychic Paper", "Artifact — Equipment", "{2}", "As this Equipment becomes attached to a creature, choose a creature card name and a creature type.\nEquipped creature has ward {1}, it can't be blocked, and its name and creature type are the last chosen name and creature type.\nEquip {2}", { manaValue: 2 }),
  clockworkDroid: oracle("Clockwork Droid", "Artifact Creature — Robot", "{2}", "You may exert this creature as it attacks. When you do, it can't be blocked this turn and you scry 1. (An exerted creature won't untap during your next untap step. To scry 1, look at the top card of your library. You may put that card on the bottom.)", { power: "3", toughness: "1", manaValue: 2 }),
  rassilon: oracle("Rassilon, the War President", "Legendary Creature — Time Lord Noble", "{3}{U}{B}", "At the beginning of your upkeep, you lose 2 life and exile the top card of your library. You may play that card for as long as it remains exiled.\nEach noncreature spell you cast from exile has conspire. (As you cast that spell, you may tap two untapped creatures you control that share a color with it. When you do, copy it and you may choose new targets for the copy.)", { power: "3", toughness: "4", manaValue: 5, colors: ["U", "B"] }),
  exterminate: oracle("Exterminate!", "Sorcery", "{2}{B}", "Replicate—Tap an untapped Dalek you control. (When you cast this spell, copy it for each time you paid its replicate cost. You may choose new targets for the copies.)\nDestroy target creature. Its controller loses 3 life.", { manaValue: 3, colors: ["B"] }),
  beanstalk: fakeCard("Beanstalk Giant // Fertile Footsteps", {
    typeLine: "Creature — Giant // Sorcery — Adventure",
    manaCost: "{6}{G}",
    manaValue: 7,
    colors: ["G"],
    oracleText: "Beanstalk Giant's power and toughness are each equal to the number of lands you control.\n//\nSearch your library for a basic land card, put it onto the battlefield, then shuffle. (Then exile this card. You may cast the creature later from exile.)",
    faces: [
      { name: "Beanstalk Giant", typeLine: "Creature — Giant", manaCost: "{6}{G}", oracleText: "Beanstalk Giant's power and toughness are each equal to the number of lands you control." },
      { name: "Fertile Footsteps", typeLine: "Sorcery — Adventure", manaCost: "{2}{G}", oracleText: "Search your library for a basic land card, put it onto the battlefield, then shuffle. (Then exile this card. You may cast the creature later from exile.)" },
    ],
  }),
  nightMarketGuard: oracle("Night Market Guard", "Artifact Creature — Construct", "{3}", "This creature can block an additional creature each combat.", { manaValue: 3, power: "3", toughness: "1" }),
  oculus: oracle("Oculus du caveau", "Artifact", "{2}", "Exile three cards from your graveyard: Draw a card.", { manaValue: 2 }),
  lanceur: oracle("Pièce du caveau", "Artifact", "{2}", "{T}: Flip a coin. If you win the flip, you gain 1 life.", { manaValue: 2 }),
  rouleur: oracle("Dé du caveau", "Artifact", "{2}", "{T}: Roll a d20.", { manaValue: 2 }),
  sentinelle: oracle("Sentinelle du caveau", "Enchantment", "{1}", "At the beginning of combat on your turn, target opponent loses 1 life.", { manaValue: 1 }),
  autel: oracle("Autel du caveau", "Enchantment", "{1}", "At the beginning of combat on your turn, you may sacrifice a creature. If you do, draw a card.", { manaValue: 1 }),
  ours: fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] }),
} as const;

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Remplace la carte de rang `n` de la main (elle y reste). */
function enMain(g: GameState, joueur: string, carte: CardData, n = 0): string {
  const id = g.players[joueur]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...carte, id: g.cards[id]!.cardId };
  return id;
}

/** Met la carte de rang `n` de la main sur le champ de bataille (sans mal d'invocation). */
function enJeu(g: GameState, joueur: string, carte: CardData, n = 0): { g: GameState; id: string } {
  const id = enMain(g, joueur, carte, n);
  g = act(g, joueur, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return { g, id };
}

function mana(g: GameState, joueur: string, reserve: string): GameState {
  for (const m of reserve.match(/[WUBRGC]/g) ?? []) g = act(g, joueur, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

/** Début de partie à `n` joueurs, tout le monde a gardé sa main, phase principale du joueur 1 (Alice, l'hôte). */
function base(n: number): GameState {
  return act(newTestGame(n), "p1", { type: "nextStep", to: "main1" });
}

/**
 * Partie à deux contre un bot : le bot a une montagne, un ours à détruire chez Alice et un éphémère pour le
 * faire. Alice finit son tour : le sort du bot s'affiche en grand, puis le résumé revient à son tour.
 */
export function toursAdverses(): Scenario {
  let g = base(2);
  const montagne = fakeCard("Mountain", { typeLine: "Basic Land — Mountain", manaCost: "", manaValue: 0, oracleText: "({T}: Add {R}.)" });
  let ours: string;
  ({ g, id: ours } = enJeu(g, "p1", CARTES.ours));
  for (let n = 0; n < 2; n++) ({ g } = enJeu(g, "p2", montagne));
  const sort = enMain(g, "p2", CARTES.voltageSurge);
  return { game: g, ids: { ours, sort }, bots: ["p2"] };
}

/** Wear Down en main, deux artefacts/enchantements adverses : menu « en promettant un cadeau ». */
export function cadeau(): Scenario {
  let g = base(3);
  const sort = enMain(g, "p1", CARTES.wearDown);
  g = mana(g, "p1", "GG");
  let a: string, b: string;
  ({ g, id: a } = enJeu(g, "p2", fakeCard("Bouclier", { typeLine: "Artifact" })));
  ({ g, id: b } = enJeu(g, "p3", fakeCard("Aura", { typeLine: "Enchantment" })));
  return { game: g, ids: { sort: sort, a, b } };
}

/** Voltage Surge en main et un artefact en jeu : menu « en payant le coût supplémentaire facultatif ». */
export function coutFacultatif(): Scenario {
  let g = base(2);
  let artefact: string;
  ({ g, id: artefact } = enJeu(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact" })));
  const sort = enMain(g, "p1", CARTES.voltageSurge);
  g = mana(g, "p1", "RR");
  return { game: g, ids: { sort, artefact } };
}

/** Scaleguard Sentinels en main : le même menu pour un permanent (coût facultatif lu sur le texte imprimé). */
export function coutFacultatifPermanent(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", CARTES.sentinelles);
  g = mana(g, "p1", "GG");
  return { game: g, ids: { sort } };
}

/** Blast-Furnace Hellkite en main, un artefact en jeu : le menu « avec offrande » (702.48). */
export function offrande(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", CARTES.hellkite);
  let artefact: string;
  ({ g, id: artefact } = enJeu(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }), 1));
  g = mana(g, "p1", "RRCCCCCC");
  return { game: g, ids: { sort, artefact } };
}

/** Maîtrise de l'eau, flétrir et preuves en coût d'activation : trois créatures, deux artefacts en jeu, trois manas en réserve. */
export function coutsMotsCles(): Scenario {
  let g = base(2);
  let eau: string, fletrir: string, preuves: string, artefact1: string, artefact2: string;
  ({ g, id: eau } = enJeu(g, "p1", CARTES.vinebender));
  ({ g, id: fletrir } = enJeu(g, "p1", CARTES.glutton));
  ({ g, id: preuves } = enJeu(g, "p1", CARTES.chercheuse));
  ({ g, id: artefact1 } = enJeu(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact" })));
  ({ g, id: artefact2 } = enJeu(g, "p1", fakeCard("Babiole", { typeLine: "Artifact" })));
  g = mana(g, "p1", "GGG");
  return { game: g, ids: { eau, fletrir, preuves, artefact1, artefact2 } };
}

/** Planar Outburst en main : menu « avec éveil ». */
export function eveil(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", CARTES.planarOutburst);
  g = mana(g, "p1", "WWWWW");
  return { game: g, ids: { sort } };
}

/** Une créature à {X}{G} en main et un seul mana vert : elle ne peut être lancée qu'avec X = 0. */
export function creatureEnX(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", fakeCard("Hydre d'essai", { typeLine: "Creature — Hydra", oracleText: "This creature enters with X +1/+1 counters on it.", power: "1", toughness: "1", manaCost: "{X}{G}", manaValue: 1, colors: ["G"] }));
  g = mana(g, "p1", "G");
  return { game: g, ids: { sort } };
}

/** Étape de nettoyage avec 9 cartes en main : deux à défausser. */
export function mainTropPleine(): Scenario {
  const depart = base(2);
  const g = act(depart, "p1", { type: "draw", count: 9 - depart.players.p1!.zones.hand.length });
  g.turn.step = "cleanup";
  return { game: g, ids: {} };
}

/** Deflecting Swat en main et un commandant sur le champ de bataille : « sans payer son coût ». */
export function sansPayer(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", CARTES.deflectingSwat);
  const commandant = g.players.p1!.zones.command[0]!;
  g = act(g, "p1", { type: "moveCard", cardId: commandant, to: "battlefield", force: true });
  return { game: g, ids: { sort, commandant } };
}

/** Gush en main et deux Îles en jeu : menu « en renvoyant 2 × … dans ta main » (coût alternatif composé). */
export function coutAlternatifCompose(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", CARTES.gush);
  ({ g } = enJeu(g, "p1", CARTES.ile, 1));
  ({ g } = enJeu(g, "p1", CARTES.ile, 1));
  return { game: g, ids: { sort } };
}

/** Un sort d'Arcane et Veil of Secrecy en main, une créature bleue et une Île en jeu : raccord payé en renvoyant une créature. */
export function raccordEnCartes(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", CARTES.arcane);
  const veil = enMain(g, "p1", CARTES.veil, 1);
  let oiseau: string;
  let ours: string;
  ({ g, id: oiseau } = enJeu(g, "p1", CARTES.oiseau, 2));
  ({ g, id: ours } = enJeu(g, "p1", CARTES.ours, 2));
  ({ g } = enJeu(g, "p1", CARTES.ile, 2));
  return { game: g, ids: { sort, veil, oiseau, ours } };
}

/** Sneak, web-slinging et freerunning en main, mayhem au cimetière (sort et terrain défaussés ce tour), un Ours engagé en jeu. */
export function motsClesCoutAlternatif(): Scenario {
  let g = base(2);
  let ours: string;
  ({ g, id: ours } = enJeu(g, "p1", CARTES.ours));
  g.cards[ours]!.tapped = true;
  const defausses: string[] = [];
  for (const carte of [CARTES.electroBolt, CARTES.oscorp]) {
    const id = enMain(g, "p1", carte);
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" });
    g.cards[id]!.graveyardCause = { turn: g.turn.number, kind: "discard" };
    defausses.push(id);
  }
  const [karai, spider, detection] = [CARTES.karai, CARTES.benReilly, CARTES.escapeDetection].map((carte, n) => enMain(g, "p1", carte, n));
  g = mana(g, "p1", "RG");
  return { game: g, ids: { ours, bolt: defausses[0]!, oscorp: defausses[1]!, karai: karai!, spider: spider!, detection: detection! } };
}

/** Bolas's Citadel en jeu et un sort au-dessus de la bibliothèque : « en PV ». */
export function citadelle(): Scenario {
  let g = base(2);
  ({ g } = enJeu(g, "p1", CARTES.bolasCitadel));
  const dessus = g.players.p1!.zones.library[0]!;
  g.cardData[g.cards[dessus]!.cardId] = { ...CARTES.cantripNoir, id: g.cards[dessus]!.cardId };
  return { game: g, ids: { dessus } };
}

/** Un ours qui reçoit « +2/+2 et vol jusqu'à la fin du tour » : badges d'effets. */
export function badges(): Scenario {
  let g = base(2);
  let ours: string;
  ({ g, id: ours } = enJeu(g, "p1", CARTES.ours));
  const sort = enMain(g, "p1", CARTES.criDeGuerre);
  const lu = parseSpellEffects(CARTES.criDeGuerre.oracleText!, "Cri de guerre");
  applySpellEffects(g, g.cards[sort]!, lu.effects, [], []);
  return { game: g, ids: { ours, sort } };
}

/** Des créatures aux capacités variées des deux côtés : icônes des vignettes, « +N » et vol gagné. */
export function capacitesCreatures(): Scenario {
  let g = base(2);
  const c = (name: string, oracleText: string, power: string, toughness: string) => oracle(name, "Creature — Test", "{3}", oracleText, { power, toughness, manaValue: 3 });
  const ids: Record<string, string> = {};
  const poser = (joueur: string, cle: string, carte: CardData, n: number) => {
    ({ g, id: ids[cle]! } = enJeu(g, joueur, carte, n));
  };
  poser("p1", "ange", c("Ange gardien", "Flying, vigilance, lifelink", "4", "4"), 0);
  poser("p1", "dragon", c("Dragon ancien", "Flying, first strike, trample, haste, indestructible\nProtection from white", "6", "6"), 1);
  poser("p1", "rat", c("Rat venimeux", "Deathtouch", "1", "1"), 2);
  poser("p1", "ours", CARTES.ours, 3);
  poser("p2", "mur", c("Mur de ronces", "Defender, reach", "0", "5"), 0);
  poser("p2", "brute", c("Brute", "Menace\nHexproof from black", "3", "3"), 1);
  return { game: g, ids };
}

/** Gallifrey Falls // No More en main : menu « fusionnée » (les deux moitiés, coût total). */
export function fusion(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", CARTES.gallifrey);
  g = mana(g, "p1", "CCCCCCRRW");
  return { game: g, ids: { sort } };
}

/** Un Flailing Ogre contrôlé par Bruno : Alice (la joueuse pilotée) peut activer ses capacités « Any player may activate this ability ». */
export function activableParTous(): Scenario {
  let g = base(2);
  let ogre: string;
  ({ g, id: ogre } = enJeu(g, "p2", CARTES.flailingOgre));
  return { game: g, ids: { ogre } };
}

/** Derevi dans la zone de commandement d'Alice, avec {1}{G}{W}{U} : capacité « Put Derevi onto the battlefield from the command zone. » */
export function activerDepuisCommandement(): Scenario {
  let g = structuredClone(base(2));
  const derevi = g.players.p1!.zones.command[0]!;
  const cardId = g.cards[derevi]!.cardId;
  g.cardData[cardId] = {
    ...oracle("Derevi, Empyrial Tactician", "Legendary Creature — Bird Wizard", "{G}{W}{U}", "Flying\nWhenever Derevi enters or a creature you control deals combat damage to a player, you may tap or untap target permanent.\n{1}{G}{W}{U}: Put Derevi onto the battlefield from the command zone."),
    id: cardId,
  };
  g = mana(g, "p1", "CGWU");
  return { game: g, ids: { derevi } };
}

/** Ninjutsu de commandant (#1068) : l'Ours d'Alice n'est pas bloqué, Yuriko attend dans la zone de commandement avec le mana. */
export function ninjutsuCommandant(): Scenario {
  let g = structuredClone(base(2));
  const yuriko = g.players.p1!.zones.command[0]!;
  const cardId = g.cards[yuriko]!.cardId;
  g.cardData[cardId] = {
    ...oracle("Yuriko, the Tiger's Shadow", "Legendary Creature — Human Ninja", "{1}{U}{B}", "Commander ninjutsu {U}{B} ({U}{B}, Return an unblocked attacker you control to hand: Put this card onto the battlefield from your hand or the command zone tapped and attacking.)\nWhenever a Ninja you control deals combat damage to a player, reveal the top card of your library and put that card into your hand. Each opponent loses life equal to that card's mana value."),
    id: cardId,
    power: "1",
    toughness: "3",
  };
  let ours: string;
  ({ g, id: ours } = enJeu(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" })));
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
  g = mana(act(g, "p1", { type: "nextStep" }), "p1", "UB");
  return { game: g, ids: { yuriko, ours } };
}

/** Trois sorts d'Alice sur la pile, un vert et deux bleus, et en main « Counter target blue spell. » (comme Red Elemental Blast). */
export function cibleParCouleur(): Scenario {
  let g = mana(base(2), "p1", "GUUR");
  const ids: Record<string, string> = {};
  const sort = (nom: string, couleur: "G" | "U", n: number) => {
    const id = enMain(g, "p1", oracle(nom, "Instant", `{${couleur}}`, "You gain 1 life.", { colors: [couleur], manaValue: 1 }), n);
    g = act(g, "p1", { type: "castSpell", cardId: id });
    return id;
  };
  ids.vert = sort("Sort vert", "G", 0);
  ids.bleu = sort("Sort bleu", "U", 0);
  ids.bleu2 = sort("Autre sort bleu", "U", 0);
  ids.contre = enMain(g, "p1", oracle("Contre rouge", "Instant", "{R}", "Counter target blue spell.", { colors: ["R"], manaValue: 1 }));
  return { game: g, ids };
}

/** The Pandorica en jeu : menu « Ne pas dégager à l'étape de dégagement ». */
export function resterEngage(): Scenario {
  let g = base(2);
  let pandorica: string;
  ({ g, id: pandorica } = enJeu(g, "p1", CARTES.pandorica));
  return { game: g, ids: { pandorica } };
}

/** Psychic Paper vient de s'attacher à un ours : bandeau du choix du nom et du type. */
export function nomEtType(): Scenario {
  let g = base(2);
  let papier: string, ours: string;
  ({ g, id: papier } = enJeu(g, "p1", CARTES.psychicPaper));
  ({ g, id: ours } = enJeu(g, "p1", CARTES.ours));
  g = act(g, "p1", { type: "attach", cardId: papier, targetId: ours });
  return { game: g, ids: { papier, ours } };
}

/** Clockwork Droid à l'étape de déclaration des attaquants : case « Épuiser » dans le panneau d'attaque. */
export function epuiser(): Scenario {
  let g = base(2);
  let droid: string;
  ({ g, id: droid } = enJeu(g, "p1", CARTES.clockworkDroid));
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return { game: g, ids: { droid } };
}

/** Bruno attaque Alice avec deux Ours ; Alice a une créature qui peut en bloquer deux (Night Market Guard) : elle déclare ses bloqueurs. */
export function blocageMultiple(): Scenario {
  let g = base(2);
  let garde: string, a: string, b: string;
  ({ g, id: garde } = enJeu(g, "p1", CARTES.nightMarketGuard));
  ({ g, id: a } = enJeu(g, "p2", CARTES.ours));
  ({ g, id: b } = enJeu(g, "p2", CARTES.ours));
  g = endTurn(g, "p1");
  g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p2", { type: "declareAttackers", attackers: [a, b].map((cardId) => ({ cardId, defender: "p1" })) });
  g = act(g, "p2", { type: "nextStep", to: "declareBlockers" });
  return { game: g, ids: { garde, a, b } };
}

/** Alice attaque Bruno après avoir activé Brutal Hordechief : elle choisit les blocages de Bruno à sa place. */
export function blocageDUnAutre(): Scenario {
  let g = base(2);
  let chef: string, ours: string, garde: string;
  ({ g, id: chef } = enJeu(g, "p1", CARTES.brutalHordechief));
  ({ g, id: ours } = enJeu(g, "p1", CARTES.ours));
  ({ g, id: garde } = enJeu(g, "p2", CARTES.oiseau));
  g = mana(g, "p1", "RRRRR");
  g = act(g, "p1", { type: "activateAbility", cardId: chef, index: 0 });
  const vider = () => { for (let i = 0; i < 20 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" }); };
  vider();
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
  vider();
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  return { game: g, ids: { ours, garde } };
}

/** Rassilon en jeu et un sort noir exilé jouable : menu « avec conspiration ». */
export function conspiration(): Scenario {
  let g = base(2);
  ({ g } = enJeu(g, "p1", CARTES.rassilon));
  const enMainId = enMain(g, "p1", CARTES.cantripNoir);
  g = act(g, "p1", { type: "moveCard", cardId: enMainId, to: "exile", force: true });
  const sort = g.players.p1!.zones.exile.at(-1)!;
  g.cards[sort]!.castPermission = { free: false, turn: g.turn.number, lasting: true, reason: "Rassilon, the War President", caster: "p1", lands: true };
  g = mana(g, "p1", "BB");
  return { game: g, ids: { sort } };
}

/** Fertile Footsteps vient de se résoudre (715.3d) : Beanstalk Giant exilé, menu « Lancer Beanstalk Giant (aventure) » seulement. */
export function aventureExilee(): Scenario {
  let g = base(2);
  const carte = enMain(g, "p1", CARTES.beanstalk);
  g = mana(g, "p1", "CCG");
  g = act(g, "p1", { type: "castSpell", cardId: carte, face: 1 });
  for (let i = 0; i < 20 && g.cards[carte]!.zone === "stack"; i++) {
    const choix = Object.values(g.cards).find((c) => c.cardChoice);
    if (choix) g = act(g, "p1", { type: "chooseCards", cardId: choix.instanceId, cardIds: [] });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  g = mana(g, "p1", "CCCCCCG");
  return { game: g, ids: { sort: carte } };
}

/** Exterminate! en main : menu « avec réplique » (engager un Dalek par paiement). */
export function repliqueEngager(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", CARTES.exterminate);
  g = mana(g, "p1", "BBB");
  return { game: g, ids: { sort } };
}

/** Un ours dissimulé (Ransom Note, 701.58) : menu « Retourner face visible » pour son coût de mana. */
export function dissimule(): Scenario {
  let g = base(2);
  let ours: string;
  ({ g, id: ours } = enJeu(g, "p1", CARTES.ours));
  g.cards[ours]!.faceDown = true;
  g.cards[ours]!.manifested = "cloak";
  return { game: g, ids: { ours } };
}

/** Channel (Yavimaya Bloomsage) vient de se résoudre : bouton « 1 PV → {C} » près de la réserve de mana. */
export function payerPvMana(): Scenario {
  const g = base(2);
  g.players.p1!.lifeForMana = g.turn.number;
  return { game: g, ids: {} };
}

/** Un artefact « {T}: Roll a d20 » en jeu : son activation affiche le dé visuel au centre de la table. */
export function jetDe(): Scenario {
  let g = base(2);
  let rouleur: string;
  ({ g, id: rouleur } = enJeu(g, "p1", CARTES.rouleur));
  // Bruno (seul adversaire, non piloté) passe la priorité tout seul : la capacité se résout dès qu'Alice passe.
  g = act(g, "p2", { type: "setAutoPass", mode: "endStep" });
  return { game: g, ids: { rouleur } };
}

/** Un enchantement dont la capacité déclenchée n'a qu'une cible légale (le seul adversaire) : le moteur la choisit d'office. */
export function cibleAuto(): Scenario {
  let g = base(2);
  let sentinelle: string;
  ({ g, id: sentinelle } = enJeu(g, "p1", CARTES.sentinelle));
  g = act(g, "p2", { type: "setAutoPass", mode: "endStep" });
  return { game: g, ids: { sentinelle } };
}

/** La même capacité à trois joueurs : deux adversaires possibles, Alice choisit la cible elle-même. */
export function cibleChoisie(): Scenario {
  let g = base(3);
  let sentinelle: string;
  ({ g, id: sentinelle } = enJeu(g, "p1", CARTES.sentinelle));
  for (const p of ["p2", "p3"]) g = act(g, p, { type: "setAutoPass", mode: "endStep" });
  return { game: g, ids: { sentinelle } };
}

/** Table remplie pendant que Bruno révèle trois cartes. */
export function cartesRevelees(): Scenario {
  const { game, ids } = boardRempli(4);
  const cartes = Object.values(game.cards).filter((c) => c.ownerId === "p2").slice(0, 3);
  game.reveal = { seq: 1, playerId: "p2", to: game.turnOrder, cards: structuredClone(cartes).map((c) => ({ ...c, revealedTo: [...game.turnOrder] })) };
  return { game, ids };
}

/** Un sort « n'importe quelle cible » à quatre : Bruno (p2) a la défense talismanique, on ne peut pas le cibler. */
export function cibleJoueurs(): Scenario {
  let g = base(4);
  let creature: string;
  let sienne: string;
  ({ g } = enJeu(g, "p2", oracle("Ligne ley du caveau", "Enchantment", "{2}{W}{W}", "You have hexproof.", { manaValue: 4, colors: ["W"] })));
  ({ g, id: creature } = enJeu(g, "p3", CARTES.ours));
  ({ g, id: sienne } = enJeu(g, "p1", CARTES.oiseau));
  const sort = enMain(g, "p1", oracle("Éclair du caveau", "Instant", "{R}", "Éclair du caveau deals 3 damage to any target.", { manaValue: 1, colors: ["R"] }));
  g = mana(g, "p1", "R");
  return { game: g, ids: { sort, creature, sienne } };
}

/** Balor attaque à trois joueurs : la capacité attend ses modes, un joueur différent par mode. */
export function modesJoueursDifferents(): Scenario {
  let g = base(3);
  let balor: string;
  ({ g, id: balor } = enJeu(g, "p1", oracle("Balor", "Creature — Demon", "{2}{R}{R}{R}", "Flying\nWhenever this creature attacks or dies, choose one or more. Each mode must target a different player.\n• Target opponent draws three cards, then discards three cards at random.\n• Target opponent sacrifices a nontoken artifact of their choice.\n• This creature deals damage to target opponent equal to the number of cards in their hand.", { manaValue: 5, colors: ["R"], power: "5", toughness: "4" })));
  delete g.cards[balor]!.summoningSick;
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: balor, defender: "p2" }] });
  return { game: g, ids: { balor } };
}

/** « You may sacrifice a creature. If you do… » : question Oui / Non, puis choix de la créature sur la table. */
export function sacrificeFacultatif(): Scenario {
  let g = base(2);
  let ours: string;
  ({ g } = enJeu(g, "p1", CARTES.autel));
  ({ g, id: ours } = enJeu(g, "p1", CARTES.ours, 1));
  g = act(g, "p2", { type: "setAutoPass", mode: "endStep" });
  return { game: g, ids: { ours } };
}

/** Partie déjà gagnée : Alice a achevé Bruno à coups de blessures ; l'écran de fin montre le récapitulatif. */
export function finDePartie(): Scenario {
  const g = base(2);
  const source = { controllerId: "p1", spell: true, combat: false, colors: [] as string[] };
  dealDamage(g, "Boule de feu du caveau", { kind: "player", id: "p2" }, 6, source);
  dealDamage(g, "Sentinelle du caveau", { kind: "player", id: "p2" }, g.players["p2"]!.life, source);
  return { game: g, ids: {} };
}

/** Un artefact « {T}: Flip a coin » en jeu : son activation affiche la pièce au centre de la table. */
export function jetPiece(): Scenario {
  let g = base(2);
  let lanceur: string;
  ({ g, id: lanceur } = enJeu(g, "p1", CARTES.lanceur));
  g = act(g, "p2", { type: "setAutoPass", mode: "endStep" });
  return { game: g, ids: { lanceur } };
}

/** Alice couverte de marqueurs, avec du mana dans sa réserve et des blessures de deux commandants. */
export function joueurCharge(): Scenario {
  let g = base(3);
  g = mana(g, "p1", "WUBRG");
  g.players.p1!.poison = 4;
  g.players.p1!.counters = { energy: 5, experience: 2 };
  g.players.p1!.speed = 3;
  g.players.p1!.commanderDamage = Object.fromEntries(["p2", "p3"].map((j) => [g.players[j]!.zones.command[0]!, 8]));
  return { game: g, ids: {} };
}

/** Quinze cartes en main. */
export function grandeMain(): Scenario {
  let g = base(2);
  while (g.players.p1!.zones.hand.length < 15) g = act(g, "p1", { type: "draw", count: 1 });
  return { game: g, ids: {} };
}

/** Planechase avec un plan actif, journal fermé, et une carte à mots-clés en main. */
export function planActif(): Scenario {
  const g = base(2);
  g.settings.planechase = true;
  const plan = enMain(g, "p1", oracle("Jardin du caveau", "Plane — Caveau", "", "Whenever chaos ensues, draw a card."));
  g.players["p1"]!.zones.hand = g.players["p1"]!.zones.hand.filter((id) => id !== plan);
  g.cards[plan] = { ...g.cards[plan]!, zone: "plane" };
  g.plane = [plan];
  const oiseau = enMain(g, "p1", CARTES.oiseau);
  return { game: g, ids: { plan, oiseau } };
}

/** Storm Crow en main et deux Îles : le paiement s'ouvre dans une fenêtre. */
export function paiement(): Scenario {
  let g = base(2);
  const ile = fakeCard("Île", { typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)" });
  for (let i = 0; i < 2; i++) ({ g } = enJeu(g, "p1", ile));
  const oiseau = enMain(g, "p1", CARTES.oiseau);
  return { game: g, ids: { oiseau } };
}

/** Planechase activé : le bouton « Dé planaire » de la barre affiche le dé planaire au centre de la table. */
export function dePlanaire(): Scenario {
  const g = base(2);
  g.settings.planechase = true;
  return { game: g, ids: {} };
}

/**
 * Archenemy : Alice (p1) est l'archenemy, avec une pioche de 10 machinations (Oracle exact) ; au début de sa première phase principale,
 * « Roots of All Evil » est mise en marche (zone de commandement) et sa capacité est sur la pile. En Supervillain Rumble, chacun des trois joueurs a sa pioche.
 */
export function archenemy(mode: "archenemy" | "supervillainRumble" = "archenemy", premiere?: { nom: string; texte: string }, avant: (g: GameState) => GameState = (g) => g): Scenario {
  const scheme = (name: string, oracleText: string, ongoing = false) => fakeCard(name, { typeLine: ongoing ? "Ongoing Scheme" : "Scheme", oracleText, manaCost: "", manaValue: 0, colors: [] });
  const schemes = [
    premiere ? scheme(premiere.nom, premiere.texte) : scheme("Roots of All Evil", "When you set this scheme in motion, create five 1/1 green Saproling creature tokens."),
    ...Array.from({ length: 9 }, (_, i) => scheme(`Machination ${i + 1}`, "When you set this scheme in motion, draw a card.")),
  ];
  let g = keepAllHands(createGame({
    id: "archenemy",
    seed: 3,
    mode,
    ...(mode === "archenemy" ? { archenemyId: "p1" } : {}),
    randomTurnOrder: false,
    players: ["Alice", "Bruno", "Chloé"].map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name), priorityStops: [], ...(i === 0 || mode === "supervillainRumble" ? { schemes } : {}) })),
  }));
  g = act(avant(g), "p1", { type: "nextStep", to: "main1" });
  return { game: g, ids: {} };
}

/** All Shall Smolder in My Wake : trois « up to one target » de sortes différentes ; Bruno a un enchantement et un terrain, aucun artefact. */
export function ciblesFacultatives(): Scenario {
  const ids: Record<string, string> = {};
  const s = archenemy("archenemy", { nom: "All Shall Smolder in My Wake", texte: "When you set this scheme in motion, destroy up to one target artifact, up to one target enchantment, and up to one target nonbasic land." }, (depart) => {
    let g = depart;
    // La machination voulue sur le dessus de la pioche mélangée.
    const pioche = g.players.p1!.zones.schemes;
    pioche.sort((a, b) => Number(/^All Shall/.test(g.cardData[g.cards[b]!.cardId]!.name)) - Number(/^All Shall/.test(g.cardData[g.cards[a]!.cardId]!.name)));
    ({ g, id: ids.enchantement } = enJeu(g, "p2", CARTES.sentinelle));
    ({ g, id: ids.terrain } = enJeu(g, "p2", oracle("Tour du caveau", "Land", "", "{T}: Add {C}.")));
    return g;
  });
  return { game: s.game, ids };
}

/** La sauvegarde que l'hôte de l'appli reprend (Alice = joueur 1 = l'hôte). */
/** Un artefact « Exile three cards from your graveyard: Draw a card » et quatre cartes au cimetière : sélection multiple, un seul Valider. */
export function exilCimetiere(): Scenario {
  let g = base(2);
  let oculus: string;
  ({ g, id: oculus } = enJeu(g, "p1", CARTES.oculus));
  for (let i = 0; i < 4; i++) g = act(g, "p1", { type: "moveCard", cardId: g.players.p1!.zones.hand[0]!, to: "graveyard", force: true });
  return { game: g, ids: { oculus } };
}

/** Trois jetons créés par le moteur : un Soldat 1/1 blanc, un Trésor et un jeton sans équivalent officiel (Métamorphe 13/13 vert). */
export function jetons(): Scenario {
  const g = base(2);
  const sort = enMain(g, "p1", CARTES.ours);
  for (const texte of ["Create a 1/1 white Soldier creature token.", "Create a Treasure token.", "Create a 13/13 green Shapeshifter creature token."]) {
    applySpellEffects(g, g.cards[sort]!, parseSpellEffects(texte, "Ours").effects, [], []);
  }
  return { game: g, ids: {} };
}

export function snapshotOf(s: Scenario): HostSnapshot {
  const joueurs = s.game.turnOrder.map((id, i) => ({
    id,
    name: s.game.players[id]!.name,
    token: `jeton-${id}`,
    isHost: i === 0,
    ...(s.bots?.includes(id) ? { isBot: true } : {}),
    deck: fakeDeck(s.game.players[id]!.name),
    schemes: [],
  }));
  return { format: 1, gameId: "scenario", hostKey: "cle-scenario", players: joueurs, config: { mode: "freeForAll" }, planarDeck: [], game: s.game, savedAt: Date.now() };
}

/** Champ de bataille d'Alice avec `n` ours : la taille des cartes suit le remplissage. */
export function boardRempli(n: number): Scenario {
  let g = base(2);
  g = act(g, "p1", { type: "draw", count: n });
  for (let i = 0; i < n; i++) ({ g } = enJeu(g, "p1", CARTES.ours));
  return { game: g, ids: {} };
}

/** Six terrains d'Alice, dont quatre engagés : les cartes engagées ne se chevauchent pas. */
export function terrainsEngages(): Scenario {
  let g = base(2);
  const plaine = fakeCard("Plaine", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)" });
  g = act(g, "p1", { type: "draw", count: 6 });
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    let id: string;
    ({ g, id } = enJeu(g, "p1", plaine));
    ids.push(id);
  }
  g = act(g, "p1", { type: "setTapped", cardIds: ids.slice(0, 4), tapped: true });
  return { game: g, ids: {} };
}

/**
 * Journal d'une partie contre des bots, comme l'hôte l'écrit dans `logs-parties-bots/` : état de départ (mains de
 * départ à garder), puis les deux mains gardées et le tour d'Alice passé. Sert au test de « Revoir une partie ».
 */
export function journalReplay(): GameLogFile {
  const start = openingTestGame(2);
  let g = start;
  const actions: GameLogFile["actions"] = [];
  const jouer = (actorId: string, action: GameAction) => {
    const r = applyCoreAction(g, { actorId, action: action as never });
    if (!r.ok) throw new Error(r.error);
    actions.push({ t: actions.length * 1000, version: g.version, actorId, action });
    g = r.state;
  };
  jouer("p1", { type: "keepHand" } as GameAction);
  jouer("p2", { type: "keepHand" } as GameAction);
  jouer("p1", { type: "passTurn" } as GameAction);
  const endedAt = Date.UTC(2026, 11, 18, 21, 40);
  return {
    format: 1,
    gameId: "e2e-replay",
    players: [],
    summary: {
      id: "e2e-replay",
      mode: "freeForAll",
      startedAt: endedAt - 60_000,
      endedAt,
      durationMs: 60_000,
      turns: g.turn.number,
      players: [
        { name: "Alice", commanders: ["Alice Commander"], winner: false },
        { name: "Bruno", commanders: ["Bruno Commander"], winner: false },
      ],
      winners: [],
    },
    config: {},
    seed: 42,
    actions,
    log: g.log,
    vsBots: true,
    finished: false,
    start: { engine: ENGINE_VERSION, state: start },
  };
}

/** Tour de l'adversaire, avec en main un artefact qui demande un type de créature en arrivant. */
export function choixHorsTour(): Scenario {
  let g = base(2);
  const icone = enMain(g, "p1", oracle("Icon of Ancestry", "Artifact", "{3}", "As this artifact enters, choose a creature type.\nCreatures you control of the chosen type get +1/+1.\n{3}, {T}: Look at the top three cards of your library. You may reveal a creature card of the chosen type from among them and put it into your hand. Put the rest on the bottom of your library in a random order.", { manaValue: 3 }));
  g = endTurn(g, "p1");
  return { game: g, ids: { icone } };
}

/** Table à cinq au milieu de la partie : chaque adversaire a cinq créatures et six terrains (différents : pas de pile), la place de chacun est comptée. */
/** Cinq joueurs avec artefacts et terrains : la rangée du bas, les autres à gauche et les terrains à droite. */
export function rangeeMixte(): Scenario {
  let g = base(5);
  for (const joueur of ["p1", "p2", "p3", "p4", "p5"]) {
    g = act(g, joueur, { type: "draw", count: 11 });
    for (let i = 0; i < 11; i++) {
      const carte =
        i < 2
          ? { ...CARTES.ours, name: `Ours ${i}` }
          : i < 5
            ? fakeCard(`Relique ${i}`, { typeLine: "Artifact", oracleText: "" })
            : fakeCard(`Forêt ${i}`, { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });
      ({ g } = enJeu(g, joueur, carte));
    }
  }
  return { game: g, ids: {} };
}

export function cinqJoueurs(): Scenario {
  let g = base(5);
  for (const joueur of ["p2", "p3", "p4", "p5"]) {
    g = act(g, joueur, { type: "draw", count: 11 });
    for (let i = 0; i < 11; i++) {
      const carte = i < 5 ? { ...CARTES.ours, name: `Ours ${i}` } : fakeCard(`Forêt ${i}`, { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });
      ({ g } = enJeu(g, joueur, carte));
    }
  }
  return { game: g, ids: {} };
}

/** « Venture into the dungeon » résolu, sans donjon en cours : le joueur choisit son donjon (701.49b). */
export function choixDonjon(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", oracle("S'aventurer", "Sorcery", "{G}", "Venture into the dungeon.", { manaValue: 1, colors: ["G"] }));
  g = mana(g, "p1", "G");
  g = act(g, "p1", { type: "castSpell", cardId: sort });
  while (!g.cards[sort]!.cardChoice) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return { game: g, ids: {} };
}

/** Miracle : la première carte piochée ce tour peut être révélée. */
export function miracle(): Scenario {
  let g = base(2);
  const id = g.players.p1!.zones.library[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...oracle("Temporal Mastery", "Sorcery", "{5}{U}{U}", "Take an extra turn after this one. Exile Temporal Mastery.\nMiracle {1}{U} (You may cast this card for its miracle cost when you draw it if it's the first card you drew this turn.)", { manaValue: 7, colors: ["U"], keywords: ["Miracle"] }), id: g.cards[id]!.cardId };
  g = endTurn(g, "p1");
  g = endTurn(g, "p2");
  g = act(g, "p1", { type: "nextStep", to: "draw" });
  return { game: g, ids: {} };
}

/** Ponder résolu jusqu'au rangement des trois cartes du dessus (avec « Valider et mélanger »). */
export function ponder(): Scenario {
  let g = base(2);
  const sort = enMain(g, "p1", oracle("Ponder", "Sorcery", "{U}", "Look at the top three cards of your library, then put them back in any order. You may shuffle.\nDraw a card.", { manaValue: 1, colors: ["U"] }));
  g = mana(g, "p1", "U");
  g = act(g, "p1", { type: "castSpell", cardId: sort });
  while (!(g.cards[sort] as { scry?: unknown }).scry) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return { game: g, ids: {} };
}

/** Plea for Power à trois : Alice a voté, Bruno doit voter (vote public, 701.38). */
export function voteEnCours(): Scenario {
  let g = base(3);
  const sort = enMain(g, "p1", oracle("Plea for Power", "Sorcery", "{3}{U}", "Will of the council — Starting with you, each player votes for time or knowledge. If time gets more votes, take an extra turn after this one. If knowledge gets more votes or the vote is tied, draw three cards.", { manaValue: 4, colors: ["U"] }));
  g = mana(g, "p1", "UUUU");
  g = act(g, "p1", { type: "castSpell", cardId: sort });
  while (!g.cards[sort]!.cardChoice) g = act(g, g.priority!.playerId, { type: "passPriority" });
  g = act(g, "p1", { type: "chooseCards", cardId: sort, cardIds: ["choix:time"] });
  return { game: g, ids: {} };
}

/** Vingt créatures d'Alice portant chacune un Équipement : des vignettes plus étroites que leur étiquette. */
export function etiquettesSerrees(): Scenario {
  let g = base(2);
  g = act(g, "p1", { type: "draw", count: 40 });
  const epee = oracle("Épée du très long nom", "Artifact — Equipment", "{2}", "Equip {2}", { manaValue: 2 });
  for (let i = 0; i < 20; i++) {
    let ours: string, piece: string;
    ({ g, id: ours } = enJeu(g, "p1", CARTES.ours));
    ({ g, id: piece } = enJeu(g, "p1", epee));
    g.cards[piece]!.attachedTo = ours;
  }
  return { game: g, ids: {} };
}
