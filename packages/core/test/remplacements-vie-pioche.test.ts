import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 614.1a / 614.11 / 616 : remplacements du gain de vie et de la pioche (« If you would gain life / draw a card, … instead »).
// Textes Oracle exacts (bulk Scryfall).

const card = (name: string, typeLine: string, manaCost: string, oracleText: string, pt?: [string, string]): CardData =>
  fakeCard(name, { typeLine, manaCost, oracleText, manaValue: 3, colors: ["W"], ...(pt ? { power: pt[0], toughness: pt[1] } : {}) });

const RHOX = card("Rhox Faithmender", "Creature — Rhino Monk", "{3}{W}", "Lifelink (Damage dealt by this creature also causes you to gain that much life.)\nIf you would gain life, you gain twice that much life instead.", ["1", "5"]);
const ANGEL = card("Angel of Vitality", "Creature — Angel", "{2}{W}", "Flying\nIf you would gain life, you gain that much life plus 1 instead.\nThis creature gets +2/+2 as long as you have 25 or more life.", ["2", "2"]);
const TAINTED = card("Tainted Remedy", "Enchantment", "{2}{B}", "If an opponent would gain life, that player loses that much life instead.");
const VORTEX = card("Sulfuric Vortex", "Enchantment", "{1}{R}{R}", "At the beginning of each player's upkeep, this enchantment deals 2 damage to that player.\nIf a player would gain life, that player gains no life instead.");
const PHIAL = card("Phial of Galadriel", "Legendary Artifact", "{3}", "If you would draw a card while you have no cards in hand, draw two cards instead.\nIf you would gain life while you have 5 or less life, you gain twice that much life instead.\n{T}: Add one mana of any color.");
const THOUGHT = card("Thought Reflection", "Enchantment", "{4}{U}{U}{U}", "If you would draw a card, draw two cards instead.");
const ARCHIVE = card("Alhammarret's Archive", "Legendary Artifact", "{5}", "If you would gain life, you gain twice that much life instead.\nIf you would draw a card except the first one you draw in each of your draw steps, draw two cards instead.");
const FAMILIAR = card("Obstinate Familiar", "Creature — Lizard", "{R}", "If you would draw a card, you may skip that draw instead.", ["1", "1"]);
const SCRIVENER = card("Blood Scrivener", "Creature — Zombie Wizard", "{1}{B}", "If you would draw a card while you have no cards in hand, instead you draw two cards and you lose 1 life.", ["2", "1"]);
const PURSUIT = card("Pursuit of Knowledge", "Enchantment", "{3}{W}", "If you would draw a card, you may put a study counter on this enchantment instead.\nRemove three study counters from this enchantment, Sacrifice this enchantment: Draw seven cards.");
const WORSHIP = card("Words of Worship", "Enchantment", "{2}{W}", "{1}: The next time you would draw a card this turn, you gain 5 life instead.");
const WILDING = card("Words of Wilding", "Enchantment", "{2}{G}", "{1}: The next time you would draw a card this turn, create a 2/2 green Bear creature token instead.");
const REED = card("Reed Richards, Smartest Man", "Legendary Creature — Human Scientist Hero", "{5}{U}", "Reach\nYou have no maximum hand size.\nThe first time you would draw a card each turn except the first card you draw during each of your draw steps, you draw four cards instead.", ["2", "4"]);

const HEAL = fakeCard("Healing Salve", { typeLine: "Instant", manaCost: "{W}", oracleText: "Target player gains 3 life.", colors: ["W"], manaValue: 1 });
const DIVINATION = fakeCard("Opt Lite", { typeLine: "Instant", manaCost: "{U}", oracleText: "Draw a card.", colors: ["U"], manaValue: 1 });

function heal(g: GameState, target: string, n = 0): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", HEAL, n);
  g = mana(g, "p1", "W");
  return resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: target }] }));
}
function draw(g: GameState, n = 0): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", DIVINATION, n);
  g = mana(g, "p1", "U");
  return resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [] }));
}
const hand = (g: GameState, p = "p1") => g.players[p]!.zones.hand.length;
const life = (g: GameState, p = "p1") => g.players[p]!.life;

describe("Remplacements du gain de vie et de la pioche (lot 4)", () => {
  it("les cartes sont gérées", () => {
    for (const c of [RHOX, ANGEL, TAINTED, VORTEX, PHIAL, THOUGHT, ARCHIVE, FAMILIAR, SCRIVENER, PURSUIT, WORSHIP, WILDING, REED]) expect(cardSupport(c).level, c.name).toBe("full");
  });

  it("Rhox Faithmender double, Angel of Vitality ajoute 1 : le joueur choisit l'ordre (616.1)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", RHOX);
    const before = life(g);
    g = heal(g, "p1");
    expect(life(g)).toBe(before + 6);
    [g] = put(g, "p1", ANGEL);
    let id: string;
    [g, id] = inHand(g, "p1", HEAL);
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p1" }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const choice = g.replacementChoice!;
    expect(choice.playerId).toBe("p1");
    // Ajouter d'abord : (3 + 1) × 2 = 8 (recommandé) ; doubler d'abord : 3 × 2 + 1 = 7.
    const angel = choice.options.find((o) => /PV de plus/.test(o.label))!;
    expect(choice.recommended).toBe(angel.id);
    const rhox = choice.options.find((o) => o !== angel)!;
    const mid = life(g);
    g = act(g, "p1", { type: "chooseReplacement", optionId: rhox.id });
    expect(life(g)).toBe(mid + 7);
  });

  it("Tainted Remedy : l'adversaire perd les PV au lieu d'en gagner ; pas son contrôleur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", TAINTED);
    const [a, b] = [life(g, "p1"), life(g, "p2")];
    g = heal(g, "p2");
    expect(life(g, "p2")).toBe(b - 3);
    g = heal(g, "p1");
    expect(life(g, "p1")).toBe(a + 3);
  });

  it("Sulfuric Vortex : personne ne gagne de PV", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p2", VORTEX);
    const a = life(g);
    g = heal(g, "p1");
    expect(life(g)).toBe(a);
  });

  it("Phial of Galadriel : double le gain seulement à 5 PV ou moins", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", PHIAL);
    const a = life(g);
    g = heal(g, "p1");
    expect(life(g)).toBe(a + 3);
    g = structuredClone(g);
    g.players.p1!.life = 5;
    g = heal(g, "p1");
    expect(life(g)).toBe(11);
  });

  it("Thought Reflection : deux cartes au lieu d'une, sans se réappliquer (614.5) ; deux exemplaires donnent quatre cartes", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", THOUGHT);
    let h = hand(g);
    g = draw(g);
    // La carte lancée quitte la main, puis deux cartes piochées.
    expect(hand(g)).toBe(h - 1 + 2);
    [g] = put(g, "p1", THOUGHT);
    h = hand(g);
    g = draw(g);
    expect(hand(g)).toBe(h - 1 + 4);
  });

  it("Alhammarret's Archive : pas la première pioche de l'étape de pioche, mais les suivantes", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", ARCHIVE);
    const h = hand(g);
    g = draw(g);
    expect(hand(g)).toBe(h - 1 + 2);
  });

  it("Obstinate Familiar : le joueur choisit de passer la pioche ou non", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", FAMILIAR);
    let id: string;
    [g, id] = inHand(g, "p1", DIVINATION);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.replacementChoice?.kind).toBe("choice");
    const h = hand(g);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    expect(hand(g)).toBe(h);
    expect(g.log.some((l) => /passe une pioche/.test(l.message))).toBe(true);
  });

  it("Blood Scrivener : main vide, deux cartes et 1 PV perdu", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", SCRIVENER);
    g = structuredClone(g);
    // Vider la main sauf la carte à lancer.
    const p1 = g.players.p1!;
    for (const id of p1.zones.hand.slice(1)) {
      g.cards[id]!.zone = "library";
      p1.zones.library.push(id);
    }
    p1.zones.hand.splice(1);
    const a = life(g);
    g = draw(g);
    expect(hand(g)).toBe(2);
    expect(life(g)).toBe(a - 1);
  });

  it("Pursuit of Knowledge : un marqueur d'étude au lieu de piocher, si le joueur le veut", () => {
    let g = toMain(newTestGame(2));
    let pursuit: string, id: string;
    [g, pursuit] = put(g, "p1", PURSUIT);
    [g, id] = inHand(g, "p1", DIVINATION);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const h = hand(g);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    expect(g.cards[pursuit]!.counters.study).toBe(1);
    expect(hand(g)).toBe(h);
  });

  it("Words of Worship et Words of Wilding : la prochaine pioche de ce tour est remplacée, une seule fois", () => {
    let g = toMain(newTestGame(2));
    let worship: string;
    [g, worship] = put(g, "p1", WORSHIP);
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: worship, index: 0 }));
    const [a, h] = [life(g), hand(g)];
    g = draw(g);
    expect(life(g)).toBe(a + 5);
    expect(hand(g)).toBe(h - 1);
    g = draw(g);
    expect(hand(g)).toBe(h - 1);
    let wilding: string;
    [g, wilding] = put(g, "p1", WILDING);
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: wilding, index: 0 }));
    const bf = g.players.p1!.zones.battlefield.length;
    g = draw(g);
    expect(g.players.p1!.zones.battlefield.length).toBe(bf + 1);
  });

  it("Reed Richards : quatre cartes, la première fois seulement dans le tour", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", REED);
    let h = hand(g);
    g = draw(g);
    expect(hand(g)).toBe(h - 1 + 4);
    h = hand(g);
    g = draw(g);
    expect(hand(g)).toBe(h - 1 + 1);
  });
});
