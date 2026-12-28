import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Capacités « Activate only … » (602.5b) et les effets et coûts lus dans le même lot. Textes Oracle exacts.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}
/** Met une carte de la main du joueur dans une zone (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, to: "battlefield" | "graveyard" | "exile" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true });
  g = structuredClone(g);
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: Partial<Record<"W" | "U" | "B" | "R" | "G" | "C", number>>): GameState {
  g = structuredClone(g);
  Object.assign(g.players[playerId]!.manaPool, pool);
  return g;
}
/** Passe jusqu'à vider la pile, en répondant aux choix par `reponses` (sinon l'option recommandée). */
function resoudre(g: GameState, reponses: string[] = []): GameState {
  for (let i = 0; i < 60; i++) {
    const choix = g.replacementChoice;
    if (choix) g = act(g, choix.playerId, { type: "chooseReplacement", optionId: reponses.shift() ?? choix.recommended });
    else if (g.priority && g.stack.length > 0) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", oracleText: "", power: "2", toughness: "2", ...extra });
const activer = (cardId: string, index = 0, targets: { kind: "card" | "player"; id: string }[] = []): GameAction => ({ type: "activateAbility", cardId, index, targets });

describe("fin du tour (724.1)", () => {
  const sundial = fakeCard("Sundial of the Infinite", { typeLine: "Artifact", oracleText: "{1}, {T}: End the turn. Activate only during your turn." });
  const timeStop = fakeCard("Time Stop", { typeLine: "Instant", manaCost: "{4}{U}{U}", oracleText: "End the turn. (Exile all spells and abilities from the stack, including this card. The player whose turn it is discards down to their maximum hand size. Damage wears off, and \"this turn\" and \"until end of turn\" effects end.)" });

  it("Sundial : passe au nettoyage, sans étape de fin (724.1d, 724.1e)", () => {
    let [g, id] = put(newTestGame(2), "p1", sundial);
    let fin: string;
    [g, fin] = put(g, "p1", fakeCard("Fin", { typeLine: "Enchantment", oracleText: "At the beginning of your end step, you gain 5 life." }));
    g = mana(toMain(g), "p1", { C: 1 });
    const vie = g.players["p1"]!.life;
    g = resoudre(act(g, "p1", activer(id)));
    expect(g.turn.step).toBe("cleanup");
    expect(g.stack).toEqual([]);
    expect(g.priority).toBeNull();
    expect(g.finDuTour).toBeUndefined();
    expect(g.players["p1"]!.life).toBe(vie);
    expect(g.cards[fin]!.zone).toBe("battlefield");
  });

  it("Sundial : pas pendant le tour d'un adversaire (602.5b)", () => {
    let [g, id] = put(newTestGame(2), "p2", sundial);
    g = mana(toMain(g), "p2", { C: 1 });
    expect(refuse(g, "p2", activer(id))).toMatch(/tour/);
  });

  it("Time Stop : exile toute la pile, lui compris, et retire les attaquants du combat (724.1b, 724.1d)", () => {
    let [g, stop] = inHand(newTestGame(2), "p2", timeStop);
    let sort: string;
    [g, sort] = inHand(g, "p1", fakeCard("Tir", { typeLine: "Instant", manaCost: "{R}", oracleText: "Tir deals 3 damage to any target." }));
    g = mana(mana(toMain(g), "p1", { R: 1 }), "p2", { U: 6 });
    g = act(g, "p1", { type: "castSpell", cardId: sort, targets: [{ kind: "player", id: "p2" }] } as GameAction);
    g = act(g, "p1", { type: "passPriority" });
    const vie = g.players["p2"]!.life;
    g = act(g, "p2", { type: "castSpell", cardId: stop } as GameAction);
    g = resoudre(g);
    expect(g.cards[stop]!.zone).toBe("exile");
    expect(g.cards[sort]!.zone).toBe("exile");
    expect(g.players["p2"]!.life).toBe(vie);
    expect(g.turn.step).toBe("cleanup");
    expect(g.turn.activePlayerId).toBe("p1");
  });

  it("les cartes du lot sont gérées", () => {
    for (const c of [sundial, timeStop]) expect(cardSupport(c).level).toBe("full");
  });
});

describe("conditions et moments d'activation (602.5b)", () => {
  it("Desert : seulement pendant l'étape de fin de combat", () => {
    const desert = fakeCard("Desert", { typeLine: "Land — Desert", oracleText: "{T}: Add {C}.\n{T}: This land deals 1 damage to target attacking creature. Activate only during the end of combat step." });
    expect(cardSupport(desert).level).toBe("full");
    let [g, id] = put(newTestGame(2), "p2", desert);
    let ours: string;
    [g, ours] = put(g, "p1", creature("Ours"));
    g = act(toMain(g), "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] } as GameAction);
    expect(refuse(g, "p2", activer(id, 0, [{ kind: "card", id: ours }]))).toMatch(/fin de combat|fin du combat|combat/);
  });

  it("Idol of Oblivion : seulement si un jeton a été créé ce tour", () => {
    const idol = fakeCard("Idol of Oblivion", { typeLine: "Artifact", oracleText: "{T}: Draw a card. Activate only if you created a token this turn.\n{8}, {T}, Sacrifice this artifact: Create a 10/10 colorless Eldrazi creature token." });
    let [g, id] = put(newTestGame(2), "p1", idol);
    let sort: string;
    g = toMain(g);
    refuse(g, "p1", activer(id));
    [g, sort] = inHand(g, "p1", fakeCard("Jeton", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Create a 1/1 white Soldier creature token." }));
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: sort } as GameAction));
    const main = g.players["p1"]!.zones.hand.length;
    g = resoudre(act(g, "p1", activer(id)));
    expect(g.players["p1"]!.zones.hand.length).toBe(main + 1);
  });
});

describe("équipement à coût non manacé (702.6a)", () => {
  it("Leather Armor : équiper une seule fois par tour", () => {
    const armure = fakeCard("Leather Armor", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +0/+1 and has ward {1}.\nEquip {0}. Activate only once each turn." });
    let [g, id] = put(newTestGame(2), "p1", armure);
    let a: string, b: string;
    [g, a] = put(g, "p1", creature("A"));
    [g, b] = put(g, "p1", creature("B"));
    g = resoudre(act(toMain(g), "p1", activer(id, 0, [{ kind: "card", id: a }])));
    expect(g.cards[id]!.attachedTo).toBe(a);
    refuse(g, "p1", activer(id, 0, [{ kind: "card", id: b }]));
  });
  it("Nightmare Lash : « Equip—Pay 3 life »", () => {
    const fouet = fakeCard("Nightmare Lash", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+1 for each Swamp you control.\nEquip—Pay 3 life. (Pay 3 life: Attach to target creature you control. Equip only as a sorcery.)" });
    let [g, id] = put(newTestGame(2), "p1", fouet);
    let a: string;
    [g, a] = put(g, "p1", creature("A"));
    g = toMain(g);
    const vie = g.players["p1"]!.life;
    g = resoudre(act(g, "p1", activer(id, 0, [{ kind: "card", id: a }])));
    expect(g.players["p1"]!.life).toBe(vie - 3);
    expect(g.cards[id]!.attachedTo).toBe(a);
  });
});

describe("capacités activées des éphémères et rituels", () => {
  const marteau = fakeCard("Hammer of Bogardan", { typeLine: "Sorcery", manaCost: "{1}{R}{R}", oracleText: "Hammer of Bogardan deals 3 damage to any target.\n{2}{R}{R}{R}: Return this card from your graveyard to your hand. Activate only during your upkeep." });
  it("Hammer of Bogardan : lancé, il inflige ses blessures et va au cimetière", () => {
    let [g, id] = inHand(newTestGame(2), "p1", marteau);
    g = mana(toMain(g), "p1", { R: 3 });
    const vie = g.players["p2"]!.life;
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p2" }] } as GameAction));
    expect(g.players["p2"]!.life).toBe(vie - 3);
    expect(g.cards[id]!.zone).toBe("graveyard");
    expect(refuse(mana(g, "p1", { R: 5 }), "p1", activer(id))).toMatch(/entretien/);
  });
  it("Hammer of Bogardan : revient en main pendant son entretien", () => {
    let [g, id] = put(newTestGame(2), "p1", marteau, "graveyard");
    g = structuredClone(g);
    g.turn.step = "upkeep";
    g = resoudre(act(mana(g, "p1", { R: 5 }), "p1", activer(id)));
    expect(g.cards[id]!.zone).toBe("hand");
  });
  it("Torrent Elemental : de l'exil au champ de bataille, engagé", () => {
    const torrent = fakeCard("Torrent Elemental", { typeLine: "Creature — Elemental", power: "3", toughness: "5", oracleText: "Flying\nWhenever this creature attacks, tap all creatures defending player controls.\n{3}{B/G}{B/G}: Put this card from exile onto the battlefield tapped. Activate only as a sorcery." });
    let [g, id] = put(newTestGame(2), "p1", torrent, "exile");
    g = resoudre(act(mana(toMain(g), "p1", { G: 5 }), "p1", activer(id)));
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.tapped).toBe(true);
  });
});

describe("effets isolés", () => {
  it("Scuttlemutt : la ou les couleurs au choix (105.3)", () => {
    const mutt = fakeCard("Scuttlemutt", { typeLine: "Artifact Creature — Scarecrow", power: "2", toughness: "2", oracleText: "{T}: Add one mana of any color.\n{T}: Target creature becomes the color or colors of your choice until end of turn." });
    let [g, id] = put(newTestGame(2), "p1", mutt);
    let a: string;
    [g, a] = put(g, "p2", creature("A"));
    g = resoudre(act(toMain(g), "p1", activer(id, 0, [{ kind: "card", id: a }])), ["U", "R", "fin"]);
    expect([...characteristics(g, g.cards[a]!).colors].sort()).toEqual(["R", "U"]);
  });
  it("Owen Grady : le marqueur au choix du joueur (122.1b)", () => {
    const owen = fakeCard("Owen Grady, Raptor Trainer", { typeLine: "Legendary Creature — Human Soldier Scientist", power: "3", toughness: "3", oracleText: "{T}: Put your choice of a reach, menace, trample, or haste counter on target Dinosaur. Activate only as a sorcery." });
    let [g, id] = put(newTestGame(2), "p1", owen);
    let dino: string;
    [g, dino] = put(g, "p1", creature("Dino", { typeLine: "Creature — Dinosaur" }));
    g = resoudre(act(toMain(g), "p1", activer(id, 0, [{ kind: "card", id: dino }])), ["trample"]);
    expect(hasKeyword(g, g.cards[dino]!, "Trample")).toBe(true);
    expect(hasKeyword(g, g.cards[dino]!, "Reach")).toBe(false);
  });
  it("Volrath's Dungeon : le joueur ciblé choisit la carte", () => {
    const donjon = fakeCard("Volrath's Dungeon", { typeLine: "Enchantment", oracleText: "Pay 5 life: Destroy this enchantment. Any player may activate this ability but only during their turn.\nDiscard a card: Target player puts a card from their hand on top of their library. Activate only as a sorcery." });
    expect(cardSupport(donjon).level).toBe("full");
    let [g, id] = put(newTestGame(2), "p1", donjon);
    g = toMain(g);
    const main = [...g.players["p2"]!.zones.hand];
    const choisie = main[2]!;
    const carte = g.cards[choisie]!.cardId;
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 1, targets: [{ kind: "player", id: "p2" }], discard: [g.players["p1"]!.zones.hand[0]!] });
    while (!g.replacementChoice && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = resoudre(g, [choisie]);
    // 400.7 : dans la bibliothèque, un nouvel objet ; la carte est la même.
    expect(g.cards[g.players["p2"]!.zones.library[0]!]!.cardId).toBe(carte);
    expect(g.players["p2"]!.zones.hand).toHaveLength(main.length - 1);
  });
  it("Planeswalker's Fury : une carte révélée au hasard, blessures égales à sa valeur de mana", () => {
    const fury = fakeCard("Planeswalker's Fury", { typeLine: "Enchantment", oracleText: "{3}{R}: Target opponent reveals a card at random from their hand. This enchantment deals damage equal to that card's mana value to that player. Activate only as a sorcery." });
    let [g, id] = put(newTestGame(2), "p1", fury);
    g = mana(toMain(g), "p1", { R: 4 });
    for (const c of g.players["p2"]!.zones.hand) g.cardData[g.cards[c]!.cardId] = { ...g.cardData[g.cards[c]!.cardId]!, manaValue: 4 };
    const vie = g.players["p2"]!.life;
    const main = [...g.players["p2"]!.zones.hand];
    g = resoudre(act(g, "p1", activer(id, 0, [{ kind: "player", id: "p2" }])));
    expect(g.players["p2"]!.life).toBe(vie - 4);
    expect(g.players["p2"]!.zones.hand).toEqual(main);
  });
  it("Battlefield Scrounger : trois cartes du cimetière sous la bibliothèque, pas en exil", () => {
    const scrounger = fakeCard("Battlefield Scrounger", { typeLine: "Creature — Centaur", power: "3", toughness: "3", oracleText: "Threshold — Put three cards from your graveyard on the bottom of your library: This creature gets +3/+3 until end of turn. Activate only once each turn and only if there are seven or more cards in your graveyard." });
    expect(cardSupport(scrounger).level).toBe("full");
    let [g, id] = put(newTestGame(2), "p1", scrounger);
    const cimetiere: string[] = [];
    for (let i = 0; i < 4; i++) {
      let c: string;
      [g, c] = put(g, "p1", creature(`C${i}`), "graveyard");
      cimetiere.push(c);
    }
    g = toMain(g);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: id, index: 0, exile: cimetiere.slice(0, 3) })).not.toBe("");
    g = structuredClone(g);
    const p1 = g.players["p1"]!;
    for (const c of p1.zones.library.splice(-3)) {
      p1.zones.graveyard.push(c);
      g.cards[c]!.zone = "graveyard";
    }
    const cartes = cimetiere.slice(0, 3).map((c) => g.cards[c]!.cardId);
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: id, index: 0, exile: cimetiere.slice(0, 3) }));
    expect(g.players["p1"]!.zones.library.slice(-3).map((c) => g.cards[c]!.cardId).sort()).toEqual(cartes.sort());
    expect(g.players["p1"]!.zones.exile).toEqual([]);
    expect(characteristics(g, g.cards[id]!).power).toBe(6);
  });
});
