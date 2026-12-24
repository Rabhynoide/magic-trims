import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, BEAR, library, mana, put, real, refuse, resolveAll, setData, toMain } from "./sheoldred-v2-helpers.js";

const lifeOf = (g: GameState, id: string) => g.players[id]!.life;
const cardIn = (g: GameState, name: string, owner: string) => Object.values(g.cards).find((c) => c.ownerId === owner && g.cardData[c.cardId]?.name === name)!;
/** Un sort en main, avec la carte voulue. */
function inHandOf(g: GameState, player: string, name: string, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[player]!.zones.hand[n]!;
  setData(g, id, real(name));
  return [g, id];
}
const pending = (g: GameState) => g.stack.find((id) => g.cards[id]!.cardChoice);

describe("Tuteurs : Vampiric Tutor, Imperial Seal, Entomb, Praetor's Grasp", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const n of ["Vampiric Tutor", "Imperial Seal", "Entomb", "Praetor's Grasp", "Ad Nauseam", "Torment of Hailfire", "Crypt Ghast"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual([]);
    }
  });

  it("Vampiric Tutor : la carte choisie est mélangée puis mise sur le dessus ; on perd 2 PV", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Vampiric Tutor");
    const target = g.players.p1!.zones.library[40]!;
    setData(g, target, BEAR("Cible"));
    g = mana(g, "p1", "B");
    const before = lifeOf(g, "p1");
    const libraryBefore = g.players.p1!.zones.library.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    const waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.options).toContain(target);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: waiting, cardIds: [target] }));
    expect(g.players.p1!.zones.library[0]).toBe(target);
    expect(lifeOf(g, "p1")).toBe(before - 2);
    expect(g.players.p1!.zones.library).toHaveLength(libraryBefore);
  });

  it("Imperial Seal : même effet, au rituel", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Imperial Seal");
    const target = g.players.p1!.zones.library[10]!;
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [target] }));
    expect(g.players.p1!.zones.library[0]).toBe(target);
  });

  it("Entomb : la carte va au cimetière, puis on mélange", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Entomb");
    const target = g.players.p1!.zones.library[5]!;
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [target] }));
    expect(g.cards[target]!.zone).toBe("graveyard");
  });

  it("Praetor's Grasp : exile face cachée une carte de la bibliothèque de l'adversaire, qu'on peut jouer (en payant)", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Praetor's Grasp");
    const target = g.players.p2!.zones.library[7]!;
    setData(g, target, BEAR("Ours volé"));
    g = mana(g, "p1", "CBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] }));
    const waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.options).toContain(target);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: waiting, cardIds: [target] }));
    expect(g.cards[target]!.zone).toBe("exile");
    expect(g.cards[target]!.revealedTo).toEqual(["p1"]);
    expect(g.cards[target]!.castPermission).toMatchObject({ free: false, lasting: true, caster: "p1" });
    // Il faut payer le coût, et seul p1 peut la lancer.
    expect(refuse(g, "p2", { type: "castSpell", cardId: target })).toBeTruthy();
    g = mana(g, "p1", "CG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: target }));
    expect(g.cards[target]!.zone).toBe("battlefield");
    expect(g.cards[target]!.controllerId).toBe("p1");
  });

  it("Praetor's Grasp : sans cible adverse valide, rien n'est exilé", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Praetor's Grasp");
    g = mana(g, "p1", "CBB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p1" }] })).toMatch(/invalide/i);
  });
});

describe("Ad Nauseam", () => {
  it("révèle, met en main, perd la valeur de mana ; répète tant que le joueur veut", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Ad Nauseam");
    let top: string[];
    [g, top] = library(g, "p1", [BEAR("A"), BEAR("B"), fakeCard("C", { manaValue: 5, manaCost: "{5}" })]);
    g = mana(g, "p1", "CCCBB");
    const before = lifeOf(g, "p1");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    let waiting = pending(g)!;
    // Première passe faite : A en main, -2 PV.
    expect(g.cards[top[0]!]!.zone).toBe("hand");
    expect(lifeOf(g, "p1")).toBe(before - 2);
    expect(g.cards[waiting]!.cardChoice!.confirm).toBe(true);
    // Répéter : B, puis C (5 PV).
    g = act(g, "p1", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    waiting = pending(g)!;
    expect(lifeOf(g, "p1")).toBe(before - 4);
    g = act(g, "p1", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    expect(g.cards[top[2]!]!.zone).toBe("hand");
    expect(lifeOf(g, "p1")).toBe(before - 9);
    // S'arrêter : le sort finit, les cartes restent en main.
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [] }));
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 3);
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("s'arrête tout seul quand la bibliothèque est vide", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Ad Nauseam");
    g.players.p1!.zones.library = g.players.p1!.zones.library.slice(0, 1);
    g = mana(g, "p1", "CCCBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [pending(g)!] }));
    expect(g.stack).toHaveLength(0);
  });
});

describe("Torment of Hailfire", () => {
  const setup = () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Torment of Hailfire");
    return { g, spell };
  };

  it("chaque adversaire choisit à chaque tour : perdre 3 PV, sacrifier un non-terrain ou défausser", () => {
    let { g, spell } = setup();
    let bear: string;
    [g, bear] = put(g, "p2", BEAR());
    const discard = g.players.p3!.zones.hand[0]!;
    g = mana(g, "p1", "XXBB".replace(/X/g, "B"));
    const l2 = lifeOf(g, "p2");
    const l3 = lifeOf(g, "p3");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 2 });
    g = resolveAll(g);
    // Tour 1, p2 : choisit de sacrifier l'Ours.
    let waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseCards", cardId: waiting, cardIds: [bear] });
    // Tour 1, p3 : choisit de défausser.
    waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p3");
    g = act(g, "p3", { type: "chooseCards", cardId: waiting, cardIds: [discard] });
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(g.cards[discard]!.zone).toBe("graveyard");
    // Tour 2, p2 : perd 3 PV (il n'a plus de non-terrain, mais a une main : il choisit de perdre la vie).
    waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    waiting = pending(g)!;
    g = act(g, "p3", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    g = resolveAll(g);
    expect(g.stack).toHaveLength(0);
    expect(lifeOf(g, "p2")).toBe(l2 - 3);
    expect(lifeOf(g, "p3")).toBe(l3 - 3);
  });

  it("un adversaire sans carte ni permanent non-terrain perd les PV sans choisir", () => {
    let { g, spell } = setup();
    g.players.p2!.zones.hand = [];
    g.players.p3!.zones.hand = [];
    g = mana(g, "p1", "BBB");
    const l2 = lifeOf(g, "p2");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x: 1 }));
    expect(pending(g)).toBeUndefined();
    expect(lifeOf(g, "p2")).toBe(l2 - 3);
  });

  it("un adversaire à 0 point de vie ne perd qu'à la fin de la résolution (704.3) ; s'il abandonne, il est sauté sans décaler les suivants (800.4a, #577)", () => {
    let g = toMain(newTestGame(4));
    let spell: string;
    [g, spell] = inHandOf(g, "p1", "Torment of Hailfire");
    g.players.p2!.life = 3;
    g = mana(g, "p1", "BBBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x: 2 }));
    // Tour 1 : p2 choisit de perdre 3 PV ; la perte attend le choix de tous (101.4).
    let waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    expect(lifeOf(g, "p2")).toBe(3);
    // Puis p3 (et non p4), puis p4.
    waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p3");
    g = act(g, "p3", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p4");
    g = act(g, "p4", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    // Les pertes ont eu lieu : p2 est à 0 point de vie, mais pas d'action d'état pendant la résolution (704.3).
    expect(lifeOf(g, "p2")).toBe(0);
    expect(g.players.p2!.hasConceded).toBe(false);
    // Tour 2 : pendant son choix, p2 abandonne (104.3a : tout de suite) ; il est sauté.
    expect(g.cards[pending(g)!]!.cardChoice!.playerId).toBe("p2");
    g = act(g, "p2", { type: "concede" });
    expect(g.players.p2!.hasConceded).toBe(true);
    waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p3");
    g = act(g, "p3", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    waiting = pending(g)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p4");
    g = resolveAll(act(g, "p4", { type: "chooseCards", cardId: waiting, cardIds: [waiting] }));
    expect(g.stack).toHaveLength(0);
  });

  it("X = 0 : rien ne se passe", () => {
    let { g, spell } = setup();
    g = mana(g, "p1", "BB");
    const l2 = lifeOf(g, "p2");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x: 0 }));
    expect(lifeOf(g, "p2")).toBe(l2);
  });
});

describe("Crypt Ghast : extort", () => {
  it("en lançant un sort, payer {W/B} fait perdre 1 PV à chaque adversaire et gagner autant de PV", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Crypt Ghast"));
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "", manaValue: 0, oracleText: "You gain 1 life." }));
    g = mana(g, "p1", "B");
    const before = [lifeOf(g, "p1"), lifeOf(g, "p2"), lifeOf(g, "p3")];
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    const trigger = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    expect(trigger).toBeDefined();
    g = act(g, "p1", { type: "decideOptional", cardId: trigger, accept: true });
    g = resolveAll(g);
    expect(lifeOf(g, "p2")).toBe(before[1]! - 1);
    expect(lifeOf(g, "p3")).toBe(before[2]! - 1);
    expect(lifeOf(g, "p1")).toBe(before[0]! + 1 + 2);
  });

  it("Bloodletter : l'extort gagne la perte réelle, doublée", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Crypt Ghast"));
    [g] = put(g, "p1", real("Bloodletter of Aclazotz"), 0);
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "", manaValue: 0, oracleText: "Draw a card." }));
    g = mana(g, "p1", "B");
    const before = [lifeOf(g, "p1"), lifeOf(g, "p2")];
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    const trigger = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: trigger, accept: true }));
    expect(lifeOf(g, "p2")).toBe(before[1]! - 2);
    expect(lifeOf(g, "p1")).toBe(before[0]! + 2);
  });
});

void cardIn;
