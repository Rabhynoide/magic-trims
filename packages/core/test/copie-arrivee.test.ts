import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// « You may have ~ enter as a copy of … » est un remplacement de l'arrivée (614.1c, 707.9) : il vaut pour toute arrivée sur le
// champ de bataille (réanimation, mise en jeu par The Prismatic Bridge…), pas seulement pour le sort lancé depuis la main.

const sparkDouble = fakeCard("Spark Double", {
  typeLine: "Creature — Illusion",
  manaCost: "{3}{U}",
  manaValue: 4,
  colors: ["U"],
  power: "0",
  toughness: "0",
  oracleText:
    "You may have this creature enter as a copy of a creature or planeswalker you control, except it enters with an additional +1/+1 counter on it if it's a creature, it enters with an additional loyalty counter on it if it's a planeswalker, and it isn't legendary.",
});
const clone = fakeCard("Clone", { typeLine: "Creature — Shapeshifter", manaCost: "{3}{U}", manaValue: 4, colors: ["U"], power: "0", toughness: "0", oracleText: "You may have Clone enter as a copy of any creature on the battlefield." });
const essence = fakeCard("Essence of the Wild", { typeLine: "Creature — Avatar", manaCost: "{3}{G}{G}{G}", manaValue: 6, colors: ["G"], power: "6", toughness: "6", oracleText: "Creatures you control enter as a copy of this creature." });
const bear = (name: string, manaValue = 2) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue, colors: ["G"], power: "2", toughness: "2" });
const raise = fakeCard("Réanimation", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Return target creature card from your graveyard to the battlefield." });
const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;

function inGraveyard(g: GameState, playerId: string, card: CardData): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card);
  return [act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true }), id];
}
/** Lance la réanimation sur `target` et résout la pile jusqu'à une éventuelle question. */
function reanimate(g: GameState, target: string): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", raise);
  g = mana(g, "p1", "B");
  return resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: target }] }));
}

describe("Arriver en copie sans être lancé (614.1c, 707.9)", () => {
  it("les cartes sont gérées", () => {
    expect(cardSupport(sparkDouble).level).toBe("full");
    expect(cardSupport(clone).level).toBe("full");
  });

  it("Spark Double réanimé : son contrôleur choisit ce qu'il copie, avec le marqueur +1/+1 en plus", () => {
    let g = toMain(newTestGame(2));
    let small: string, big: string, theirs: string, sd: string;
    [g, small] = put(g, "p1", bear("Petit ours", 2), 0);
    [g, big] = put(g, "p1", bear("Gros ours", 5), 1);
    [g, theirs] = put(g, "p2", bear("Ours adverse", 6), 0);
    [g, sd] = inGraveyard(g, "p1", sparkDouble);
    g = reanimate(g, sd);
    const q = g.replacementChoice!;
    expect(q.playerId).toBe("p1");
    // « you control » : pas la créature de l'adversaire ; le bot prend la plus grande valeur de mana.
    expect(q.options.map((o) => o.id)).toEqual(expect.arrayContaining([small, big, "aucune"]));
    expect(q.options.map((o) => o.id)).not.toContain(theirs);
    expect(q.recommended).toBe(big);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: small }));
    expect(g.cards[sd]!.zone).toBe("battlefield");
    expect(nameOf(g, sd)).toBe("Petit ours");
    expect(g.cards[sd]!.counters["+1/+1"]).toBe(1);
  });

  it("le joueur peut refuser : Clone arrive en 0/0 et meurt", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g] = put(g, "p2", bear("Ours adverse"), 0);
    [g, c] = inGraveyard(g, "p1", clone);
    g = reanimate(g, c);
    expect(g.replacementChoice?.options.map((o) => o.label)).toContain(`Ours adverse (${g.players.p2!.name})`);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "aucune" }));
    expect(g.cards[c]!.zone).toBe("graveyard");
  });

  it("sans rien à copier, pas de question", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = inGraveyard(g, "p1", clone);
    g = reanimate(g, c);
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[c]!.zone).toBe("graveyard");
  });

  it("avec Essence of the Wild (616.1c), Clone réanimé arrive en copie d'Essence sans question", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g] = put(g, "p1", essence, 0);
    [g] = put(g, "p2", bear("Ours adverse"), 0);
    [g, c] = inGraveyard(g, "p1", clone);
    g = reanimate(g, c);
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[c]!.zone).toBe("battlefield");
    expect(nameOf(g, c)).toBe("Essence of the Wild");
  });
});
