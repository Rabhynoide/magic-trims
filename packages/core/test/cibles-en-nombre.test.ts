import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { hasKeyword } from "../src/combat.js";
import { maxCopies } from "../src/deck/validate.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/cibles-seuils-x-1.json" with { type: "json" };

/** Comportements du lot « cibles-seuils-x-1 » : cibles en nombre X, seuils variables, défausses comptées (#50, #54, #64). */
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const refuse = (g: GameState, actorId: string, action: GameAction): boolean => !applyAction(g, { actorId, action }).ok;

/** Une carte du lot, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((d) => d.carte.name === name)?.carte;
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
}
const creature = (name: string, power: number, toughness: number, manaValue = 2) => fakeCard(name, { typeLine: "Creature — Bear", power: String(power), toughness: String(toughness), manaCost: `{${manaValue}}`, manaValue });
const artifact = (name: string, manaValue: number) => fakeCard(name, { typeLine: "Artifact", manaCost: `{${manaValue}}`, manaValue });
const swamp = fakeCard("Swamp", { typeLine: "Basic Land — Swamp", oracleText: "({T}: Add {B}.)" });
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });
const main = (g: GameState, p: string) => g.players[p]!.zones.hand.length;

function inHand(g: GameState, p: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function put(g: GameState, p: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, p, card);
  g = structuredClone(act(g, p, { type: "moveCard", cardId: id, to, force: true }));
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}
const mana = (g: GameState, p: string, pool: Partial<Record<"W" | "U" | "B" | "R" | "G" | "C", number>>): GameState => {
  g = structuredClone(g);
  Object.assign(g.players[p]!.manaPool, pool);
  return g;
};
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

describe("Cibles en nombre X (601.2c)", () => {
  it("Distorting Wake : exactement X cibles, toutes renvoyées", () => {
    let g = toMain(newTestGame(2)), a: string, b: string, id: string;
    [g, a] = put(g, "p2", creature("A", 2, 2));
    [g, b] = put(g, "p2", artifact("B", 1));
    [g, id] = inHand(g, "p1", real("Distorting Wake"));
    g = mana(g, "p1", { U: 3, C: 2 });
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a)] })).toBe(true);
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a), carte(a)] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a), carte(b)] }));
    expect([a, b].map((c) => g.cards[c]!.zone)).toEqual(["hand", "hand"]);
  });

  it("Icy Blast : X créatures engagées, qui ne se dégagent pas si la férocité est remplie", () => {
    for (const feroce of [false, true]) {
      let g = toMain(newTestGame(2)), a: string, b: string, id: string;
      [g, a] = put(g, "p2", creature("A", 2, 2));
      [g, b] = put(g, "p2", creature("B", 2, 2));
      if (feroce) [g] = put(g, "p1", creature("Gros", 4, 4));
      [g, id] = inHand(g, "p1", real("Icy Blast"));
      g = mana(g, "p1", { U: 1, C: 2 });
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a), carte(b)] }));
      expect([a, b].map((c) => g.cards[c]!.tapped)).toEqual([true, true]);
      expect([a, b].map((c) => !!g.cards[c]!.skipUntap)).toEqual([feroce, feroce]);
    }
  });

  it("Crackle with Power : cinq fois X blessures à chacune des cibles, au plus X", () => {
    let g = toMain(newTestGame(3)), id: string;
    [g, id] = inHand(g, "p1", real("Crackle with Power"));
    g = mana(g, "p1", { R: 10, C: 0 });
    const vies = [g.players.p2!.life, g.players.p3!.life];
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, x: 1, targets: [joueur("p2"), joueur("p3")] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [joueur("p2"), joueur("p3")] }));
    expect([g.players.p2!.life, g.players.p3!.life]).toEqual([vies[0]! - 10, vies[1]! - 10]);
  });

  it("Return to the Ranks : X cartes de créature du cimetière reviennent sur le champ de bataille", () => {
    let g = toMain(newTestGame(2)), a: string, b: string, gros: string, id: string;
    [g, a] = put(g, "p1", creature("A", 2, 2, 2), "graveyard");
    [g, b] = put(g, "p1", creature("B", 1, 1, 1), "graveyard");
    [g, gros] = put(g, "p1", creature("Gros", 5, 5, 5), "graveyard");
    [g, id] = inHand(g, "p1", real("Return to the Ranks"));
    g = mana(g, "p1", { W: 2, C: 2 });
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a), carte(gros)] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a), carte(b)] }));
    expect([a, b, gros].map((c) => g.cards[c]!.zone)).toEqual(["battlefield", "battlefield", "graveyard"]);
  });

  it("Aether Burst : « up to X », X compté dans les cimetières au moment de lancer", () => {
    let g = toMain(newTestGame(2)), a: string, b: string, id: string;
    [g, a] = put(g, "p2", creature("A", 2, 2));
    [g, b] = put(g, "p2", creature("B", 2, 2));
    [g, id] = inHand(g, "p1", real("Aether Burst"));
    g = mana(g, "p1", { U: 1, C: 1 });
    const action = { type: "castSpell" as const, cardId: id, targets: [carte(a), carte(b)] };
    expect(refuse(g, "p1", action)).toBe(true);
    let autre: string;
    [g, autre] = inHand(g, "p2", real("Aether Burst"));
    g = act(g, "p2", { type: "moveCard", cardId: autre, to: "graveyard", force: true });
    g = resolveAll(act(g, "p1", action));
    expect([a, b].map((c) => g.cards[c]!.zone)).toEqual(["hand", "hand"]);
  });

  it("Divine Resilience : une cible sans kick, n'importe quel nombre avec", () => {
    let g = toMain(newTestGame(2)), a: string, b: string, id: string;
    [g, a] = put(g, "p1", creature("A", 2, 2));
    [g, b] = put(g, "p1", creature("B", 2, 2));
    [g, id] = inHand(g, "p1", real("Divine Resilience"));
    g = mana(g, "p1", { W: 2, C: 2 });
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, targets: [carte(a), carte(b)] })).toBe(true);
    const seule = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(a)] }));
    expect(hasKeyword(seule, seule.cards[a]!, "Indestructible")).toBe(true);
    const deux = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, kicked: true, targets: [carte(a), carte(b)] }));
    expect(hasKeyword(deux, deux.cards[a]!, "Indestructible")).toBe(true);
    expect(hasKeyword(deux, deux.cards[b]!, "Indestructible")).toBe(true);
  });
});

describe("Seuils variables", () => {
  it("Killing Glare : la force est comparée au X annoncé", () => {
    let g = toMain(newTestGame(2)), a: string, id: string;
    [g, a] = put(g, "p2", creature("A", 3, 3));
    [g, id] = inHand(g, "p1", real("Killing Glare"));
    g = mana(g, "p1", { B: 1, C: 3 });
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a)] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x: 3, targets: [carte(a)] }));
    expect(g.cards[a]!.zone).toBe("graveyard");
  });

  it("Stir the Grave : valeur de mana X ou moins", () => {
    let g = toMain(newTestGame(2)), a: string, id: string;
    [g, a] = put(g, "p1", creature("A", 3, 3, 3), "graveyard");
    [g, id] = inHand(g, "p1", real("Stir the Grave"));
    g = mana(g, "p1", { B: 1, C: 3 });
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a)] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x: 3, targets: [carte(a)] }));
    expect(g.cards[a]!.zone).toBe("battlefield");
  });

  it("Spell Blast : valeur de mana du sort exactement égale à X", () => {
    let g = toMain(newTestGame(2)), sort: string, id: string;
    [g, sort] = inHand(g, "p1", creature("Sort", 2, 2, 2));
    [g, id] = inHand(g, "p2", real("Spell Blast"));
    g = mana(mana(g, "p1", { C: 2 }), "p2", { U: 1, C: 3 });
    g = act(g, "p1", { type: "castSpell", cardId: sort });
    g = act(g, "p1", { type: "passPriority" });
    const cible = [carte(sort)];
    expect(refuse(g, "p2", { type: "castSpell", cardId: id, x: 3, targets: cible })).toBe(true);
    g = resolveAll(act(g, "p2", { type: "castSpell", cardId: id, x: 2, targets: cible }));
    expect(g.cards[sort]!.zone).toBe("graveyard");
  });

  it("Legacy's Allure et Ratchet Bomb : les marqueurs de la source sacrifiée comptent encore (608.2h)", () => {
    let g = toMain(newTestGame(2)), allure: string, a: string, gros: string;
    [g, allure] = put(g, "p1", real("Legacy's Allure"));
    [g, a] = put(g, "p2", creature("A", 2, 2));
    [g, gros] = put(g, "p2", creature("Gros", 3, 3));
    g = structuredClone(g);
    g.cards[allure]!.counters = { treasure: 2 };
    expect(refuse(g, "p1", { type: "activateAbility", cardId: allure, index: 0, targets: [carte(gros)] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: allure, index: 0, targets: [carte(a)] }));
    expect(g.cards[allure]!.zone).toBe("graveyard");
    expect(g.cards[a]!.controllerId).toBe("p1");

    let h = toMain(newTestGame(2)), bombe: string, deux: string, trois: string;
    [h, bombe] = put(h, "p1", real("Ratchet Bomb"));
    [h, deux] = put(h, "p2", creature("Deux", 2, 2, 2));
    [h, trois] = put(h, "p2", creature("Trois", 2, 2, 3));
    h = structuredClone(h);
    h.cards[bombe]!.counters = { charge: 2 };
    h = resolveAll(act(h, "p1", { type: "activateAbility", cardId: bombe, index: 1 }));
    expect([bombe, deux, trois].map((c) => h.cards[c]!.zone)).toEqual(["graveyard", "graveyard", "battlefield"]);
  });

  it("Scrap Welder : X est la valeur de mana de l'artefact sacrifié", () => {
    let g = toMain(newTestGame(2)), welder: string, trois: string, deux: string, autre: string;
    [g, welder] = put(g, "p1", real("Scrap Welder"));
    [g, trois] = put(g, "p1", artifact("Trois", 3));
    [g, deux] = put(g, "p1", artifact("Deux", 2), "graveyard");
    [g, autre] = put(g, "p1", artifact("Autre", 3), "graveyard");
    const active = (cible: string): GameAction => ({ type: "activateAbility", cardId: welder, index: 0, sacrifice: trois, targets: [carte(cible)] }) as GameAction;
    expect(refuse(g, "p1", active(autre))).toBe(true);
    g = resolveAll(act(g, "p1", active(deux)));
    expect([trois, deux].map((c) => g.cards[c]!.zone)).toEqual(["graveyard", "battlefield"]);
  });
});

describe("Défausses comptées", () => {
  it("Mind Twist et Mind Sludge : X cartes, et une par marais contrôlé", () => {
    let g = toMain(newTestGame(2)), id: string;
    [g, id] = inHand(g, "p1", real("Mind Twist"));
    g = mana(g, "p1", { B: 1, C: 3 });
    const avant = main(g, "p2");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x: 3, targets: [joueur("p2")] }));
    expect(main(g, "p2")).toBe(avant - 3);

    [g] = put(g, "p1", swamp);
    [g] = put(g, "p1", swamp);
    [g, id] = inHand(g, "p1", real("Mind Sludge"));
    g = mana(g, "p1", { B: 1, C: 4 });
    const reste = main(g, "p2");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [joueur("p2")] });
    while (g.stack.length > 0 && !Object.values(g.cards).some((c) => c.cardChoice)) g = act(g, g.priority!.playerId, { type: "passPriority" });
    // Bruno choisit lui-même ses deux cartes (une par marais).
    const pile = Object.values(g.cards).find((c) => c.cardChoice)!;
    expect(pile.cardChoice!.playerId).toBe("p2");
    g = resolveAll(act(g, "p2", { type: "chooseCards", cardId: pile.instanceId, cardIds: g.players.p2!.zones.hand.slice(0, 2) }));
    expect(main(g, "p2")).toBe(reste - 2);
  });
});

describe("Mettre depuis la main selon les marqueurs", () => {
  it("Jhoira : les marqueurs qu'elle vient de recevoir comptent", () => {
    let g = toMain(newTestGame(2)), jhoira: string, deux: string, trois: string;
    [g, jhoira] = put(g, "p1", real("Jhoira, Ageless Innovator"));
    [g, deux] = inHand(g, "p1", artifact("Deux", 2), 0);
    [g, trois] = inHand(g, "p1", artifact("Trois", 3), 1);
    g = act(g, "p1", { type: "activateAbility", cardId: jhoira, index: 0 });
    while (g.stack.length > 0 && !Object.values(g.cards).some((c) => c.cardChoice)) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const pile = Object.values(g.cards).find((c) => c.cardChoice)!;
    expect(pile.cardChoice!.options).toContain(deux);
    expect(pile.cardChoice!.options).not.toContain(trois);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pile.instanceId, cardIds: [deux] }));
    expect(g.cards[deux]!.zone).toBe("battlefield");
  });
});

describe("Créatures qui infligent des blessures égales à leur force", () => {
  it("Backlash : la créature engagée blesse son contrôleur", () => {
    let g = toMain(newTestGame(2)), a: string, id: string;
    [g, a] = put(g, "p2", creature("A", 4, 4));
    [g, id] = inHand(g, "p1", real("Backlash"));
    g = mana(g, "p1", { B: 1, R: 1, C: 1 });
    const vie = g.players.p2!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(a)] }));
    expect(g.cards[a]!.tapped).toBe(true);
    expect(g.players.p2!.life).toBe(vie - 4);
  });

  it("Band Together : deux créatures frappent la même cible, une même créature ne compte pas deux fois", () => {
    let g = toMain(newTestGame(2)), a: string, b: string, gros: string, id: string;
    [g, a] = put(g, "p1", creature("A", 2, 2));
    [g, b] = put(g, "p1", creature("B", 3, 3));
    [g, gros] = put(g, "p2", creature("Gros", 5, 5));
    [g, id] = inHand(g, "p1", real("Band Together"));
    g = mana(g, "p1", { G: 1, C: 2 });
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, targets: [carte(a), carte(a), carte(gros)] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(a), carte(b), carte(gros)] }));
    expect(g.cards[gros]!.zone).toBe("graveyard");
  });
});

describe("Construction du deck (100.2a, 903.5b)", () => {
  it("« any number of cards named » et « up to seven » lèvent la limite d'un exemplaire", () => {
    expect(maxCopies(real("Persistent Petitioners"))).toBe(Infinity);
    expect(maxCopies(real("Seven Dwarves"))).toBe(7);
  });
});
