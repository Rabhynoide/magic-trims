import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, BEAR, mana, put, real, resolveAll, SWAMP, setData, toMain, waiting } from "./sheoldred-v2-helpers.js";

const lifeOf = (g: GameState, id: string) => g.players[id]!.life;
const FOREST = () => fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });
const choose = (g: GameState, player: string, optionId: string) => act(g, player, { type: "chooseReplacement", optionId });

describe("Remplacements à l'arrivée : Mox Diamond, Lake of the Dead (614.12)", () => {
  it("sont entièrement gérées", () => {
    for (const n of ["Mox Diamond", "Lake of the Dead", "Witch's Cottage", "Bojuka Bog", "Necropotence", "Chrome Mox"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual([]);
    }
  });

  it("Mox Diamond : défausser un terrain à la place, il arrive sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    const [land, mox] = g.players.p1!.zones.hand;
    setData(g, land!, FOREST());
    setData(g, mox!, real("Mox Diamond"));
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: mox! });
    g = act(g, "p1", { type: "passPriority" });
    g = g.priority && g.stack.length > 0 && !g.replacementChoice ? act(g, g.priority.playerId, { type: "passPriority" }) : g;
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice!.options.map((o) => o.id)).toContain(land);
    g = choose(g, "p1", land!);
    g = resolveAll(g);
    expect(g.cards[mox!]!.zone).toBe("battlefield");
    expect(g.cards[land!]!.zone).toBe("graveyard");
  });

  it("Mox Diamond : refuser de défausser, il va au cimetière", () => {
    let g = toMain(newTestGame(2));
    const [land, mox] = g.players.p1!.zones.hand;
    setData(g, land!, FOREST());
    setData(g, mox!, real("Mox Diamond"));
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: mox! });
    for (let i = 0; i < 4 && !g.replacementChoice && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.replacementChoice).toBeDefined();
    g = choose(g, "p1", "non");
    g = resolveAll(g);
    expect(g.cards[mox!]!.zone).toBe("graveyard");
    expect(g.cards[land!]!.zone).toBe("hand");
  });

  it("Mox Diamond : sans carte de terrain en main, il va au cimetière (aucune question)", () => {
    let g = toMain(newTestGame(2));
    const mox = g.players.p1!.zones.hand[0]!;
    setData(g, mox, real("Mox Diamond"));
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: mox }));
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[mox]!.zone).toBe("graveyard");
  });

  it("Lake of the Dead : joué sans Marais, il va au cimetière ; avec un seul Marais, il le sacrifie sans question", () => {
    let g = toMain(newTestGame(2));
    let lake = g.players.p1!.zones.hand[0]!;
    setData(g, lake, real("Lake of the Dead"));
    let g2 = act(g, "p1", { type: "playLand", cardId: lake });
    expect(g2.cards[lake]!.zone).toBe("graveyard");
    let swamp: string;
    [g, swamp] = put(g, "p1", SWAMP(), 1);
    lake = g.players.p1!.zones.hand[0]!;
    setData(g, lake, real("Lake of the Dead"));
    g = act(g, "p1", { type: "playLand", cardId: lake });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[lake]!.zone).toBe("battlefield");
    expect(g.cards[swamp]!.zone).toBe("graveyard");
  });

  it("Lake of the Dead : avec plusieurs Marais, le joueur choisit lequel sacrifier", () => {
    let g = toMain(newTestGame(2));
    let s1: string, s2: string;
    [g, s1] = put(g, "p1", SWAMP(), 1);
    [g, s2] = put(g, "p1", SWAMP(), 1);
    const lake = g.players.p1!.zones.hand[0]!;
    setData(g, lake, real("Lake of the Dead"));
    g = act(g, "p1", { type: "playLand", cardId: lake });
    expect(g.replacementChoice?.kind).toBe("choice");
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual([s1, s2].sort());
    g = choose(g, "p1", s2);
    expect(g.cards[lake]!.zone).toBe("battlefield");
    expect(g.cards[s2]!.zone).toBe("graveyard");
    expect(g.cards[s1]!.zone).toBe("battlefield");
  });
});

describe("Witch's Cottage, Bojuka Bog", () => {
  it("Witch's Cottage arrive engagé, sauf avec trois autres Marais ; arrivé dégagé, il remet une créature du cimetière sur sa bibliothèque", () => {
    let g = toMain(newTestGame(2));
    const cottage = g.players.p1!.zones.hand[0]!;
    setData(g, cottage, real("Witch's Cottage"));
    g = act(g, "p1", { type: "playLand", cardId: cottage });
    expect(g.cards[cottage]!.tapped).toBe(true);
    expect(g.stack).toHaveLength(0);

    g = toMain(newTestGame(2));
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", SWAMP(), 1);
    const cottage2 = g.players.p1!.zones.hand[0]!;
    setData(g, cottage2, real("Witch's Cottage"));
    const dead = g.players.p1!.zones.library[0]!;
    setData(g, dead, BEAR("Défunt"));
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    g = act(g, "p1", { type: "playLand", cardId: cottage2 });
    expect(g.cards[cottage2]!.tapped).toBeFalsy();
    expect(g.stack).toHaveLength(1);
    g = resolveAll(g);
    // Le déclencheur est facultatif (« you may ») : on accepte puis on choisit la cible.
    for (let i = 0; i < 4 && g.stack.length > 0; i++) {
      const top = g.stack[g.stack.length - 1]!;
      const c = g.cards[top]!;
      if (c.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: top, targets: [{ kind: "card", id: dead }] });
      else if (c.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: top, accept: true });
      else break;
      g = resolveAll(g);
    }
    // Règle 400.7 : la carte est un nouvel objet une fois en bibliothèque.
    expect(g.players.p1!.zones.graveyard).toHaveLength(0);
    expect(g.cardData[g.cards[g.players.p1!.zones.library[0]!]!.cardId]!.name).toBe("Défunt");
  });

  it("Witch's Cottage : Urborg compte (tout terrain est un Marais)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Urborg, Tomb of Yawgmoth"), 1);
    for (let i = 0; i < 2; i++) [g] = put(g, "p1", FOREST(), 1);
    const cottage = g.players.p1!.zones.hand[0]!;
    setData(g, cottage, real("Witch's Cottage"));
    g = act(g, "p1", { type: "playLand", cardId: cottage });
    expect(g.cards[cottage]!.tapped).toBeFalsy();
  });

  it("Bojuka Bog : exile le cimetière d'un joueur ciblé", () => {
    let g = toMain(newTestGame(2));
    const dead = g.players.p2!.zones.library.slice(0, 3);
    for (const d of dead) g = act(g, "p2", { type: "moveCard", cardId: d, to: "graveyard", force: true });
    const bog = g.players.p1!.zones.hand[0]!;
    setData(g, bog, real("Bojuka Bog"));
    g = act(g, "p1", { type: "playLand", cardId: bog });
    for (let i = 0; i < 3 && g.stack.length > 0; i++) {
      const top = g.stack[g.stack.length - 1]!;
      if (g.cards[top]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: top, targets: [{ kind: "player", id: "p2" }] });
      g = resolveAll(g);
    }
    expect(dead.every((d) => g.cards[d]!.zone === "exile")).toBe(true);
    expect(g.cards[bog]!.tapped).toBe(true);
  });
});

describe("Necropotence", () => {
  const NECRO = () => real("Necropotence");

  it("Pay 1 life : exile la carte du dessus face cachée, mise en main au début de la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let necro: string;
    [g, necro] = put(g, "p1", NECRO());
    const top = g.players.p1!.zones.library[0]!;
    const before = lifeOf(g, "p1");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: necro, index: 0 }));
    expect(lifeOf(g, "p1")).toBe(before - 1);
    expect(g.cards[top]!.zone).toBe("exile");
    expect(g.cards[top]!.revealedTo).toEqual(["p1"]);
    expect(g.delayedTriggers).toHaveLength(1);
    // Jusqu'à l'étape de fin, la carte reste exilée.
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.cards[top]!.zone).toBe("hand");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.delayedTriggers).toBeUndefined();
  });

  it("peut être activée plusieurs fois (plusieurs PV, plusieurs cartes)", () => {
    let g = toMain(newTestGame(2));
    let necro: string;
    [g, necro] = put(g, "p1", NECRO());
    const tops = g.players.p1!.zones.library.slice(0, 3);
    for (let i = 0; i < 3; i++) g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: necro, index: 0 }));
    expect(tops.every((t) => g.cards[t]!.zone === "exile")).toBe(true);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(tops.every((t) => g.cards[t]!.zone === "hand")).toBe(true);
  });

  it("Whenever you discard a card, exile that card from your graveyard", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", NECRO());
    const deal = g.players.p1!.zones.hand[0]!;
    setData(g, deal, real("Dark Deal"));
    const hand = [...g.players.p1!.zones.hand].filter((id) => id !== deal);
    g = mana(g, "p1", "CCB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: deal }));
    expect(hand.every((id) => g.cards[id]!.zone === "exile")).toBe(true);
  });

  it("n'exile pas une carte défaussée par un adversaire", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", NECRO());
    const deal = g.players.p1!.zones.hand[0]!;
    setData(g, deal, real("Dark Deal"));
    const theirs = [...g.players.p2!.zones.hand];
    g = mana(g, "p1", "CCB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: deal }));
    expect(theirs.every((id) => g.cards[id]!.zone === "graveyard")).toBe(true);
  });
});

describe("Chrome Mox", () => {
  it("Empreinte : exile une carte non artefact et non terrain de la main ; produit une couleur de cette carte", () => {
    let g = toMain(newTestGame(2));
    const [mox, red, land] = g.players.p1!.zones.hand;
    setData(g, mox!, real("Chrome Mox"));
    setData(g, red!, fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"] }));
    setData(g, land!, FOREST());
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: mox! });
    g = resolveAll(g);
    // « you may » : oui, puis le choix de la carte (les terrains ne sont pas proposés).
    for (let i = 0; i < 3; i++) {
      const top = g.stack[g.stack.length - 1];
      if (!top) break;
      const c = g.cards[top]!;
      if (c.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: top, accept: true });
      else if (c.cardChoice) {
        expect(c.cardChoice.options).toContain(red);
        expect(c.cardChoice.options).not.toContain(land);
        g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [red!] });
      } else break;
      g = resolveAll(g);
    }
    expect(g.cards[red!]!.zone).toBe("exile");
    expect(g.cards[mox!]!.imprinted).toBe(red);
    g.cards[mox!]!.tapped = false;
    g = act(g, "p1", { type: "tapForMana", cardId: mox! });
    expect(g.players.p1!.manaPool.R).toBe(1);
  });

  it("sans empreinte (carte incolore ou aucune carte), il ne produit aucun mana", () => {
    let g = toMain(newTestGame(2));
    let mox: string;
    [g, mox] = put(g, "p1", real("Chrome Mox"));
    g = resolveAll(g);
    expect(() => act(g, "p1", { type: "tapForMana", cardId: mox })).toThrow();
  });
});

void endTurn; void waiting; void BEAR;
