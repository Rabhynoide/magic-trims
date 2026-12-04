import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { hasKeyword } from "../src/combat.js";
import { newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, pending, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import type { GameState } from "../src/types.js";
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

describe("Victime et réplique : copies du sort (lot 6 argentum)", () => {
  /** Les deux joueurs passent : la capacité déclenchée du dessus se résout. */
  function resolveTrigger(g: GameState): GameState {
    g = act(g, "p1", { type: "passPriority" });
    return act(g, "p2", { type: "passPriority" });
  }
  /** Sans coût de victime payé, la capacité ne se déclenche pas (si intervenant, 603.4). */
  it("Victime non payée : pas de capacité déclenchée, pas de copie", () => {
    let g = toMain(newTestGame(2));
    let light: string, a: string;
    [g, light] = inHand(g, "p1", real("Light 'Em Up"));
    [g, a] = put(g, "p2", creature("Cible A", 2, 2));
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "castSpell", cardId: light, targets: [{ kind: "card", id: a }] });
    expect(g.stack).toEqual([light]);
  });
  /** Donne de nouvelles cibles à chaque copie qui en attend. */
  function retarget(g: GameState, target: { kind: "player" | "card"; id: string }): GameState {
    for (let i = 0; i < 10; i++) {
      const copy = g.stack.find((id) => g.cards[id]!.newTargets);
      if (!copy) break;
      g = act(g, "p1", { type: "chooseTargets", cardId: copy, targets: [target] });
    }
    return g;
  }

  it("Réplique payée deux fois : trois sorts (Pyromatics)", () => {
    expect(cardSupport(real("Pyromatics"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let pyro: string;
    [g, pyro] = inHand(g, "p1", real("Pyromatics"));
    g = mana(g, "p1", "RRRRRR");
    g = act(g, "p1", { type: "castSpell", cardId: pyro, targets: [{ kind: "player", id: "p2" }], kicked: true, kickCount: 2 });
    // 702.56a : la capacité déclenchée de réplique est sur la pile, au-dessus du sort ; on peut y répondre avant les copies.
    expect(g.stack).toHaveLength(2);
    expect(g.cards[g.stack[1]!]!.ability?.text).toBe("Replicate");
    g = resolveTrigger(g);
    expect(g.stack).toHaveLength(3);
    g = resolveAll(retarget(g, { kind: "player", id: "p2" }));
    expect(g.players.p2!.life).toBe(37);
  });

  it("Victime 2 : une créature de force 2 ou plus sacrifiée, le sort est copié (Light 'Em Up)", () => {
    expect(cardSupport(real("Light 'Em Up"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let light: string, small: string, big: string, a: string, b: string;
    [g, small] = put(g, "p1", creature("Petit", 1, 1));
    [g, big] = put(g, "p1", creature("Grand", 2, 2));
    [g, light] = inHand(g, "p1", real("Light 'Em Up"));
    [g, a] = put(g, "p2", creature("Cible A", 2, 2));
    [g, b] = put(g, "p2", creature("Cible B", 2, 2));
    g = mana(g, "p1", "RR");
    expect(refuse(g, "p1", { type: "castSpell", cardId: light, targets: [{ kind: "card", id: a }], casualty: small })).toMatch(/force 2/);
    g = act(g, "p1", { type: "castSpell", cardId: light, targets: [{ kind: "card", id: a }], casualty: big });
    expect(g.cards[big]!.zone).toBe("graveyard");
    expect(g.cards[g.stack.at(-1)!]!.ability?.text).toBe("Casualty");
    g = resolveAll(retarget(resolveTrigger(g), { kind: "card", id: b }));
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
  });
});
