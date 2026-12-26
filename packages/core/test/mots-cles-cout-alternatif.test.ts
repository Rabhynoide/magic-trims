import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { waitingForBlockers } from "../src/bot.js";
import { legalActions } from "../src/ia/coups.js";
import { playableIds } from "../src/playable.js";
import { viewFor } from "../src/view.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";
import { act, BEAR, inHand, mana, put, refuse, resolveAll, toMain } from "./sheoldred-v2-helpers.js";
import type { GameAction } from "../src/actions.js";

type Lancer = Extract<GameAction, { type: "castSpell" }>;
const carte = (name: string, typeLine: string, manaCost: string, manaValue: number, oracleText: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine, manaCost, manaValue, oracleText, ...extra });
const KARAI = () =>
  carte("Karai, Future of the Foot", "Legendary Creature — Human Ninja", "{1}{W}{B}", 3, "Sneak {2}{W}{B} (You may cast this spell for {2}{W}{B} if you also return an unblocked attacker you control to hand during the declare blockers step. She enters tapped and attacking.)\nWhenever Karai deals combat damage to a player, return target creature card from your graveyard to your hand. If her sneak cost was paid this turn, instead return that card to the battlefield.", { power: "3", toughness: "3", colors: ["W", "B"] });
const RONIN = () =>
  carte("The Last Ronin's Technique", "Instant", "{3}{W}", 4, "Sneak {1}{W} (You may cast this spell for {1}{W} if you also return an unblocked attacker you control to hand during the declare blockers step.)\nCreate three 1/1 white Ninja Turtle Spirit creature tokens. If this spell's sneak cost was paid, they enter tapped and attacking.", { colors: ["W"] });
const BOLT = () => carte("Electro's Bolt", "Sorcery", "{2}{R}", 3, "Electro's Bolt deals 4 damage to target creature.\nMayhem {1}{R} (You may cast this card from your graveyard for {1}{R} if you discarded it this turn. Timing rules still apply.)", { colors: ["R"] });
const OSCORP = () => carte("Oscorp Industries", "Land", "", 0, "This land enters tapped.\nWhen this land enters from a graveyard, you lose 2 life.\n{T}: Add {U}, {B}, or {R}.\nMayhem (You may play this card from your graveyard if you discarded it this turn. Timing rules still apply.)");
const RAID = () => carte("Monastery Raid", "Sorcery", "{2}{R}", 3, "Freerunning {X}{R} (You may cast this spell for its freerunning cost if you dealt combat damage to a player this turn with an Assassin or commander.)\nExile the top two cards of your library. If this spell's freerunning cost was paid, exile the top X cards of your library instead. You may play the exiled cards until the end of your next turn.", { colors: ["R"] });
const DETECTION = () => carte("Escape Detection", "Instant", "{1}{U}{U}", 3, "Freerunning—Return a blue creature you control to its owner's hand. (You may cast this spell for its freerunning cost if you dealt combat damage to a player this turn with an Assassin or commander.)\nReturn target creature to its owner's hand.\nDraw a card.", { colors: ["U"] });
const REILLY = () => carte("Scarlet Spider, Ben Reilly", "Legendary Creature — Spider Human Hero", "{1}{R}{G}", 3, "Web-slinging {R}{G} (You may cast this spell for {R}{G} if you also return a tapped creature you control to its owner's hand.)\nTrample\nSensational Save — If Scarlet Spider was cast using web-slinging, he enters with X +1/+1 counters on him, where X is the mana value of the returned creature.", { power: "4", toughness: "3", colors: ["R", "G"] });
const NINJA_TEEN = () => carte("Ninja Teen", "Enchantment — Class", "{2}{B}", 3, "(Gain the next level as a sorcery to add its ability.)\nWhenever a creature you control leaves the battlefield, each opponent loses 1 life.\n{1}{B}: Level 2\nCreatures you control get +1/+0 and have menace.\n{B}: Level 3\nCreature cards in your graveyard have sneak {3}{B}.\nYou may cast creature spells from your graveyard using their sneak abilities.", { colors: ["B"] });
const ASSASSIN = () => carte("Assassin bleu", "Creature — Human Assassin", "{U}", 1, "", { power: "1", toughness: "1", colors: ["U"] });

/** p1 attaque p2 avec ces créatures ; arrêt à l'étape de déclaration des bloqueurs, aucun bloqueur. */
function attaque(g: GameState, ids: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
  return advanceUntil(g, (s) => s.turn.step === "declareBlockers" && !waitingForBlockers(s));
}
/** Défausse la carte de sa main (au choix du joueur, comme un effet de défausse). */
function defausse(g: GameState, id: string): GameState {
  g = structuredClone(g);
  const p = g.players[g.cards[id]!.ownerId]!;
  p.zones.hand = p.zones.hand.filter((c) => c !== id);
  p.zones.graveyard.push(id);
  Object.assign(g.cards[id]!, { zone: "graveyard", graveyardCause: { turn: g.turn.number, kind: "discard" } });
  return g;
}

describe("Mots-clés à coût alternatif : sneak, mayhem, freerunning, web-slinging", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [KARAI(), RONIN(), BOLT(), OSCORP(), RAID(), DETECTION(), REILLY(), NINJA_TEEN()]) expect([c.name, cardSupport(c).unknown]).toEqual([c.name, []]);
  });

  it("sneak (702.190) : seulement à la déclaration des bloqueurs, en renvoyant un attaquant non bloqué ; arrive engagée et attaque le même joueur", () => {
    let g = toMain(newTestGame(3));
    let ours: string, reste: string, karai: string;
    [g, ours] = put(g, "p1", BEAR(), 0);
    [g, reste] = put(g, "p1", BEAR("Ours resté"), 0);
    [g, karai] = inHand(g, "p1", KARAI(), 0);
    g = mana(g, "p1", "WWBB");
    const sneak = (altPay: string[]): Lancer => ({ type: "castSpell", cardId: karai, castAlt: "sneak", altPay });
    expect(refuse(g, "p1", sneak([ours]))).toMatch(/déclaration des bloqueurs/);
    g = attaque(g, [ours]);
    g = mana(g, "p1", "WWBB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: karai })).toBeTruthy();
    expect(refuse(g, "p1", sneak([reste]))).toMatch(/il faut renvoyer/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: karai, castAlt: "sneak" })).toMatch(/il faut renvoyer/);
    // Interface : la carte est « jouable » à cette étape ; le bot trouve le coup.
    expect(playableIds(viewFor(g, "p1")).has(karai)).toBe(true);
    expect(legalActions(g, "p1").actions).toContainEqual(expect.objectContaining(sneak([ours])));
    g = act(g, "p1", sneak([ours]));
    expect(g.cards[ours]!.zone).toBe("hand");
    g = resolveAll(g);
    expect(g.cards[karai]).toMatchObject({ zone: "battlefield", tapped: true });
    expect(g.combat!.attackers[karai]).toBe("p2");
    // Coût payé ce tour : la créature ciblée revient sur le champ de bataille au lieu de la main.
    g = defausse(g, ours);
    const vie = g.players.p2!.life;
    // Une seule cible légale : le moteur la choisit.
    g = resolveAll(advanceUntil(g, (s) => s.stack.length > 0));
    expect(g.players.p2!.life).toBe(vie - 3);
    expect(g.cards[ours]!.zone).toBe("battlefield");
  });

  it("sneak : un attaquant bloqué ne peut pas être renvoyé", () => {
    let g = toMain(newTestGame(2));
    let ours: string, mur: string, karai: string;
    [g, ours] = put(g, "p1", BEAR(), 0);
    [g, mur] = put(g, "p2", BEAR("Mur"), 0);
    [g, karai] = inHand(g, "p1", KARAI(), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    for (let i = 0; i < 6 && g.turn.step !== "declareBlockers"; i++) g = act(g, g.priority?.playerId ?? "p1", { type: g.priority ? "passPriority" : "nextStep" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: mur, attackerId: ours }] });
    g = mana(g, "p1", "WWBB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: karai, castAlt: "sneak", altPay: [ours] })).toMatch(/il faut renvoyer/);
  });

  it("The Last Ronin's Technique : jetons engagés et attaquants seulement avec le coût de sneak", () => {
    let g = toMain(newTestGame(2));
    let ours: string, sort: string;
    [g, ours] = put(g, "p1", BEAR(), 0);
    [g, sort] = inHand(g, "p1", RONIN(), 0);
    const jetons = (s: GameState) => s.players.p1!.zones.battlefield.map((id) => s.cards[id]!).filter((c) => c.isToken);
    const normal = resolveAll(act(mana(g, "p1", "WWWW"), "p1", { type: "castSpell", cardId: sort }));
    expect(jetons(normal).map((c) => c.tapped)).toEqual([false, false, false]);
    g = mana(attaque(g, [ours]), "p1", "WW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, castAlt: "sneak", altPay: [ours] }));
    expect(jetons(g).map((c) => c.tapped)).toEqual([true, true, true]);
    for (const j of jetons(g)) expect(g.combat!.attackers[j.instanceId]).toBe("p2");
  });

  it("mayhem (702.187) : depuis le cimetière, seulement si la carte a été défaussée ce tour", () => {
    let g = toMain(newTestGame(2));
    let cible: string, sort: string;
    [g, cible] = put(g, "p2", BEAR(), 0);
    [g, sort] = inHand(g, "p1", BOLT(), 0);
    g = mana(g, "p1", "RR");
    const lancer: Lancer = { type: "castSpell", cardId: sort, castAlt: "mayhem", targets: [{ kind: "card", id: cible }] };
    expect(refuse(g, "p1", lancer)).toMatch(/défaussé/);
    g = defausse(g, sort);
    const ancien = structuredClone(g);
    ancien.cards[sort]!.graveyardCause!.turn -= 1;
    expect(refuse(ancien, "p1", lancer)).toMatch(/défaussé/);
    expect(legalActions(g, "p1").actions).toContainEqual(expect.objectContaining({ cardId: sort, castAlt: "mayhem" }));
    g = resolveAll(act(g, "p1", lancer));
    expect(g.cards[cible]!.zone).toBe("graveyard");
    expect(g.cards[sort]!.zone).toBe("graveyard");
    // 400.7 : c'est un nouvel objet, qui n'a pas été défaussé.
    expect(refuse(mana(g, "p1", "RR"), "p1", { ...lancer, targets: [] })).toMatch(/défaussé/);
  });

  it("mayhem sans coût (702.187c) : Oscorp Industries se joue depuis le cimetière et coûte 2 PV", () => {
    let g = toMain(newTestGame(2));
    let terrain: string;
    [g, terrain] = inHand(g, "p1", OSCORP(), 0);
    g = defausse(g, terrain);
    const vie = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "playLand", cardId: terrain }));
    expect(g.cards[terrain]).toMatchObject({ zone: "battlefield", tapped: true });
    expect(g.players.p1!.life).toBe(vie - 2);
  });

  it("freerunning (702.173) : après des blessures de combat d'un Assassin ; coût en X ou en créature renvoyée", () => {
    let g = toMain(newTestGame(2));
    let tueur: string, ours: string, raid: string, detection: string;
    [g, tueur] = put(g, "p1", ASSASSIN(), 0);
    [g, ours] = put(g, "p1", BEAR(), 0);
    [g, raid] = inHand(g, "p1", RAID(), 0);
    [g, detection] = inHand(g, "p1", DETECTION(), 1);
    const lancerRaid: Lancer = { type: "castSpell", cardId: raid, castAlt: "freerunning", x: 3 };
    expect(refuse(mana(g, "p1", "RRRR"), "p1", lancerRaid)).toMatch(/Assassins/);
    // Un Ours qui touche ne suffit pas.
    const sans = advanceUntil(attaque(structuredClone(g), [ours]), (s) => s.turn.step === "main2");
    expect(refuse(mana(sans, "p1", "RRRR"), "p1", lancerRaid)).toMatch(/Assassins/);
    g = advanceUntil(attaque(g, [tueur]), (s) => s.turn.step === "main2");
    // Escape Detection : une créature bleue, sans mana.
    expect(refuse(g, "p1", { type: "castSpell", cardId: detection, castAlt: "freerunning", altPay: [ours], targets: [{ kind: "card", id: ours }] })).toMatch(/il faut renvoyer/);
    const parti = resolveAll(act(g, "p1", { type: "castSpell", cardId: detection, castAlt: "freerunning", altPay: [tueur], targets: [{ kind: "card", id: ours }] }));
    expect([parti.cards[tueur]!.zone, parti.cards[ours]!.zone]).toEqual(["hand", "hand"]);
    const exil = g.players.p1!.zones.exile.length;
    g = resolveAll(act(mana(g, "p1", "RRRR"), "p1", lancerRaid));
    expect(g.players.p1!.zones.exile.length).toBe(exil + 3);
  });

  it("web-slinging (702.188) : renvoie une créature engagée ; Ben Reilly arrive avec sa valeur de mana en marqueurs", () => {
    let g = toMain(newTestGame(2));
    let ours: string, spider: string;
    [g, ours] = put(g, "p1", BEAR(), 0);
    [g, spider] = inHand(g, "p1", REILLY(), 0);
    g = mana(g, "p1", "RG");
    const lancer: Lancer = { type: "castSpell", cardId: spider, castAlt: "web-slinging", altPay: [ours] };
    expect(refuse(g, "p1", lancer)).toMatch(/il faut renvoyer/);
    g = structuredClone(g);
    g.cards[ours]!.tapped = true;
    g = resolveAll(act(g, "p1", lancer));
    expect(g.cards[ours]!.zone).toBe("hand");
    expect(g.cards[spider]).toMatchObject({ zone: "battlefield", tapped: false });
    expect(g.cards[spider]!.counters["+1/+1"]).toBe(2);
  });

  it("Ninja Teen niveau 3 : une créature du cimetière se lance pour son coût de sneak donné", () => {
    let g = toMain(newTestGame(2));
    let classe: string, ours: string, mort: string;
    [g, classe] = put(g, "p1", NINJA_TEEN(), 0);
    [g, ours] = put(g, "p1", BEAR(), 0);
    [g, mort] = inHand(g, "p1", BEAR("Ours mort"), 0);
    g = defausse(g, mort);
    const lancer: Lancer = { type: "castSpell", cardId: mort, castAlt: "sneak", altPay: [ours] };
    const niveau1 = mana(attaque(structuredClone(g), [ours]), "p1", "BBBB");
    expect(refuse(niveau1, "p1", lancer)).toBeTruthy();
    for (const cout of ["BB", "B"]) g = resolveAll(act(mana(g, "p1", cout), "p1", { type: "activateAbility", cardId: classe, index: 0 }));
    g = resolveAll(act(mana(attaque(g, [ours]), "p1", "BBBB"), "p1", lancer));
    expect(g.cards[mort]).toMatchObject({ zone: "battlefield", tapped: true });
    expect(g.combat!.attackers[mort]).toBe("p2");
  });
});
