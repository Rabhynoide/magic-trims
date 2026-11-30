import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { hasKeyword } from "../src/combat.js";
import { newTestGame } from "./helpers.js";
import { act, inHand, inLibrary, mana, pending, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard } from "./helpers.js";
import { abilitiesOf } from "../src/triggers.js";

describe("Coûts alternatifs de mot-clé : précipitation, blitz, spectacle, déferlement (lot 6 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Mardu Scout", "Riveteers Decoy", "Skewer the Critics", "Crush of Tentacles"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Précipitation : célérité, puis renvoyée en main au début de l'étape de fin (Mardu Scout)", () => {
    let g = toMain(newTestGame(2));
    let scout: string;
    [g, scout] = inHand(g, "p1", real("Mardu Scout"));
    // {R}{G} ne paie pas {R}{R}, mais paie le coût de précipitation {1}{R}.
    g = mana(g, "p1", "RG");
    refuse(g, "p1", { type: "castSpell", cardId: scout });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: scout, castAlt: "dash" }));
    expect(g.cards[scout]!.zone).toBe("battlefield");
    expect(hasKeyword(g, g.cards[scout]!, "Haste")).toBe(true);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(g.cards[scout]!.zone).toBe("hand");
  });

  it("Blitz : sacrifiée à l'étape de fin, elle fait piocher une carte (Riveteers Decoy)", () => {
    let g = toMain(newTestGame(2));
    let decoy: string;
    [g, decoy] = inHand(g, "p1", real("Riveteers Decoy"));
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: decoy, castAlt: "blitz" }));
    expect(hasKeyword(g, g.cards[decoy]!, "Haste")).toBe(true);
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(g.cards[decoy]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Spectacle : seulement si un adversaire a perdu des points de vie ce tour (Skewer the Critics)", () => {
    let g = toMain(newTestGame(2));
    let skewer: string;
    [g, skewer] = inHand(g, "p1", real("Skewer the Critics"));
    g = mana(g, "p1", "R");
    const target = [{ kind: "player" as const, id: "p2" }];
    expect(refuse(g, "p1", { type: "castSpell", cardId: skewer, castAlt: "spectacle", targets: target })).toMatch(/Spectacle/);
    g = act(g, "p1", { type: "adjustLife", playerId: "p2", delta: -1 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: skewer, castAlt: "spectacle", targets: target }));
    expect(g.players.p2!.life).toBe(36);
  });

  it("Déferlement : après un autre sort ce tour, avec l'effet « if this spell's surge cost was paid » (Crush of Tentacles)", () => {
    let g = toMain(newTestGame(2));
    let crush: string, skewer: string;
    [g, crush] = inHand(g, "p1", real("Crush of Tentacles"), 0);
    [g, skewer] = inHand(g, "p1", real("Skewer the Critics"), 1);
    g = mana(g, "p1", "UUUUU");
    expect(refuse(g, "p1", { type: "castSpell", cardId: crush, castAlt: "surge" })).toMatch(/Déferlement/);
    g = mana(g, "p1", "RRR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: skewer, targets: [{ kind: "player", id: "p2" }] }));
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: crush, castAlt: "surge" }));
    const octopus = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(octopus.length).toBe(1);
  });
});

describe("Transmutation (lot 6 argentum)", () => {
  it("Muddle the Mixture : depuis la main, cherche une carte de même valeur de mana", () => {
    expect(cardSupport(real("Muddle the Mixture"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let muddle: string, two: string, three: string;
    [g, muddle] = inHand(g, "p1", real("Muddle the Mixture"));
    [g, two] = inLibrary(g, "p1", fakeCard("Deux", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2 }), 5);
    [g, three] = inLibrary(g, "p1", fakeCard("Trois", { typeLine: "Creature — Bear", manaCost: "{2}{G}", manaValue: 3 }), 6);
    g = mana(g, "p1", "UUU");
    const index = abilitiesOf(g.cardData[g.cards[muddle]!.cardId]!, 0).activated.findIndex((a) => /Search your library/.test(a.text));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: muddle, index }));
    expect(g.cards[muddle]!.zone).toBe("graveyard");
    const id = pending(g)!;
    const options = g.cards[id]!.cardChoice!.options;
    expect(options).toContain(two);
    expect(options).not.toContain(three);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [two] }));
    expect(g.cards[two]!.zone).toBe("hand");
  });
});
