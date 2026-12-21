import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cantBeCountered } from "../src/statics.js";
import { manaValueOfCost } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./azusa-delicates-oracle.json" with { type: "json" };

// Deck Azusa, Lost but Seeking : les cartes délicates (Oracle exact du bulk Scryfall du 20/12).

type Oracle = { name: string; typeLine: string; oracleText: string; manaCost?: string; power?: string | null; toughness?: string | null; faces?: NonNullable<CardData["faces"]> };
function real(name: string): CardData {
  const c = (deck as Oracle[]).find((d) => d.name === name || d.name.split(" // ")[0] === name)!;
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText,
    manaCost: c.manaCost ?? "",
    manaValue: manaValueOfCost((c.manaCost ?? "").split(" // ")[0]!),
    colors: ["G"],
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
    ...(c.faces ? { faces: c.faces.map((f, i) => ({ ...f, manaCost: (c.manaCost ?? "").split(" // ")[i] ?? "" })) } : {}),
  });
}
/** Une face d'une carte double, seule (Zilortha, la face arrière d'Invasion of Ikoria). */
function face(name: string, i: number): CardData {
  const f = (deck as Oracle[]).find((d) => d.name.split(" // ")[0] === name)!.faces![i]!;
  return fakeCard(f.name, { typeLine: f.typeLine, oracleText: f.oracleText, manaCost: "", manaValue: 0, colors: ["G"], ...(f.power ? { power: f.power, toughness: f.toughness ?? undefined } : {}) });
}
const settle = (g: GameState) => resolveAll(g);
const toGraveyard = (g: GameState, p: string, card: CardData, n: number): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, p, card, n);
  return [act(g, p, { type: "moveCard", cardId: id, to: "graveyard", force: true }), id];
};

describe("Deck Azusa : cartes délicates", () => {
  it("les cartes sont gérées", () => {
    for (const c of deck as Oracle[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Turn the Earth (cartes de n'importe quels cimetières, 608.2b)", () => {
  it("jusqu'à trois cartes de cimetières retournent dans la bibliothèque de leur propriétaire, puis 2 PV", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, spell: string;
    [g, a] = toGraveyard(g, "p2", creature("Ours A", 2, 2), 0);
    [g, b] = toGraveyard(g, "p2", creature("Ours B", 2, 2), 0);
    [g, c] = toGraveyard(g, "p1", creature("Ours C", 2, 2), 0);
    [g, spell] = inHand(g, "p1", real("Turn the Earth"));
    g = mana(g, "p1", "G");
    g = settle(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }, { kind: "card", id: b }, { kind: "card", id: c }] }));
    // 400.7 : chaque carte devient un nouvel objet dans la bibliothèque de son propriétaire.
    const inLibrary = (p: string, name: string) => g.players[p]!.zones.library.some((id) => g.cardData[g.cards[id]!.cardId]?.name === name);
    expect(inLibrary("p2", "Ours A") && inLibrary("p2", "Ours B") && inLibrary("p1", "Ours C")).toBe(true);
    expect([a, b, c].every((id) => !g.players.p1!.zones.graveyard.includes(id) && !g.players.p2!.zones.graveyard.includes(id))).toBe(true);
    expect(g.players.p1!.life).toBe(42);
  });
});

describe("Destiny Spinner", () => {
  it("les sorts de créature et d'enchantement de son contrôleur ne peuvent pas être contrecarrés, les autres si", () => {
    let g = toMain(newTestGame(2));
    let bear: string, sorcery: string;
    [g] = put(g, "p1", real("Destiny Spinner"));
    [g, bear] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: "{G}", manaValue: 1 }));
    [g, sorcery] = inHand(g, "p1", fakeCard("Pioche", { typeLine: "Sorcery", oracleText: "Draw a card.", manaCost: "{G}", manaValue: 1 }), 1);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: bear, targets: [] });
    expect(cantBeCountered(g, g.cards[bear]!)).toBe(true);
    g = settle(g);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: sorcery, targets: [] });
    expect(cantBeCountered(g, g.cards[sorcery]!)).toBe(false);
  });

  it("{3}{G} : un terrain devient une créature X/X piétinement et célérité, X = nombre d'enchantements", () => {
    let g = toMain(newTestGame(2));
    let spinner: string, land: string;
    [g, spinner] = put(g, "p1", real("Destiny Spinner"));
    [g] = put(g, "p1", fakeCard("Glorieux", { typeLine: "Enchantment", oracleText: "", manaCost: "{1}", manaValue: 1 }), 1);
    [g, land] = put(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), 2);
    g = mana(g, "p1", "GCCC");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: spinner, index: 0, targets: [{ kind: "card", id: land }] }));
    const stats = creatureStats(g, g.cards[land]!);
    expect([stats.power, stats.toughness]).toEqual([2, 2]);
    expect(hasKeyword(g, g.cards[land]!, "Trample")).toBe(true);
    expect(hasKeyword(g, g.cards[land]!, "Haste")).toBe(true);
  });
});

describe("Frenzied Baloth (615.12 : blessures de combat non prévenables)", () => {
  it("les blessures de combat passent malgré « Prevent all combat damage »", () => {
    let g = toMain(newTestGame(2));
    let baloth: string;
    [g, baloth] = put(g, "p1", real("Frenzied Baloth"));
    [g] = put(g, "p2", fakeCard("Brouillard", { typeLine: "Enchantment", oracleText: "Prevent all combat damage that would be dealt to you.", manaCost: "{1}", manaValue: 1 }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: baloth, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.players.p2!.life).toBe(37);
  });
});

describe("Zilortha, Apex of Ikoria (blessures « as though it weren't blocked »)", () => {
  it("une créature non-Humaine bloquée peut infliger toutes ses blessures au joueur attaqué ; un Humain non", () => {
    let g = toMain(newTestGame(2));
    let beast: string, human: string, b1: string, b2: string;
    [g] = put(g, "p1", face("Invasion of Ikoria", 1));
    [g, beast] = put(g, "p1", creature("Bête", 4, 4), 1);
    [g, human] = put(g, "p1", creature("Soldat", 3, 3, { typeLine: "Creature — Human Soldier" }), 2);
    [g, b1] = put(g, "p2", creature("Mur A", 0, 5));
    [g, b2] = put(g, "p2", creature("Mur B", 0, 5), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: beast, defender: "p2" }, { cardId: human, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: beast }, { cardId: b2, attackerId: human }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    // Seule la Bête attend une répartition (l'Humain, bloqué par une créature sans piétinement, n'a rien à choisir).
    expect(g.combat!.damagePending).toEqual([beast]);
    expect(g.combat!.damageSplit![beast]!.asUnblocked).toBe(true);
    expect(refuse(g, "p1", { type: "assignCombatDamage", attackerId: beast, blockers: { [b1]: 1 }, defender: 3 })).toMatch(/piétinement/);
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: beast, blockers: { [b1]: 0 }, defender: 4 });
    expect(g.players.p2!.life).toBe(36);
    expect(g.cards[b1]!.damage ?? 0).toBe(0);
    expect(g.cards[b2]!.damage).toBe(3);
  });
});

describe("Invasion of Ikoria (recherche « library and/or graveyard », non-Humain, X du sort)", () => {
  it("une créature non-Humaine du cimetière, de valeur de mana X ou moins, arrive sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let human: string, beast: string, big: string, siege: string;
    [g, human] = toGraveyard(g, "p1", creature("Soldat", 2, 2, { typeLine: "Creature — Human Soldier", manaValue: 2 }), 0);
    [g, beast] = toGraveyard(g, "p1", creature("Bête", 3, 3, { manaValue: 2 }), 0);
    [g, big] = toGraveyard(g, "p1", creature("Géant", 6, 6, { manaValue: 3 }), 0);
    [g, siege] = inHand(g, "p1", real("Invasion of Ikoria"));
    g = mana(g, "p1", "GGCC");
    g = settle(act(g, "p1", { type: "castSpell", cardId: siege, targets: [], x: 2 }));
    // Le joueur dit où il cherche (ici : les deux), puis choisit : seule la Bête convient (Humain exclu, Géant trop cher pour X = 2).
    for (let i = 0; i < 4; i++) {
      const pick = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
      if (!pick) break;
      const options = pick.cardChoice!.options;
      expect(options).not.toContain(human);
      expect(options).not.toContain(big);
      g = settle(act(g, "p1", { type: "chooseCards", cardId: pick.instanceId, cardIds: options.includes(beast) ? [beast] : options.slice(-1) }));
    }
    expect(g.cards[beast]!.zone).toBe("battlefield");
    expect(g.cards[human]!.zone).toBe("graveyard");
  });
});

describe("Shifting Woodland (délire, copie jusqu'à la fin du tour)", () => {
  it("devient une copie d'une carte de permanent du cimetière, seulement avec quatre types de cartes au cimetière", () => {
    let g = toMain(newTestGame(2));
    let woodland: string, beast: string;
    [g, woodland] = put(g, "p1", real("Shifting Woodland"));
    [g, beast] = toGraveyard(g, "p1", creature("Bête", 5, 5, { typeLine: "Creature — Beast" }), 0);
    g = mana(g, "p1", "GGCC");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: woodland, index: 0, targets: [{ kind: "card", id: beast }] })).toMatch(/condition d'activation/);
    [g] = toGraveyard(g, "p1", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Draw a card." }), 0);
    [g] = toGraveyard(g, "p1", fakeCard("Rituel", { typeLine: "Sorcery", oracleText: "Draw a card." }), 0);
    [g] = toGraveyard(g, "p1", fakeCard("Plaine", { typeLine: "Land", oracleText: "" }), 0);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: woodland, index: 0, targets: [{ kind: "card", id: beast }] }));
    expect(g.cardData[g.cards[woodland]!.cardId]!.name).toBe("Bête");
    expect(creatureStats(g, g.cards[woodland]!).power).toBe(5);
    // 514.2 : la copie cesse au nettoyage.
    g = endTurn(g, "p1");
    expect(g.cardData[g.cards[woodland]!.cardId]!.name).toBe("Shifting Woodland");
  });
});

describe("Springheart Nantuko (608.2d : payer pendant la résolution)", () => {
  it("attachée par la grâce : payer {1}{G} crée un jeton copie de la créature enchantée", () => {
    let g = toMain(newTestGame(2));
    let bear: string, nantuko: string, land: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, nantuko] = inHand(g, "p1", real("Springheart Nantuko"));
    g = mana(g, "p1", "GC");
    g = settle(act(g, "p1", { type: "castSpell", cardId: nantuko, castAlt: "bestow", targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[nantuko]!.attachedTo).toBe(bear);
    [g, land] = inHand(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }));
    g = settle(act(g, "p1", { type: "playLand", cardId: land }));
    const pick = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice?.payMana);
    expect(pick?.cardChoice?.payMana).toBe("{1}{G}");
    g = mana(g, "p1", "GC");
    g = settle(act(g, "p1", { type: "chooseCards", cardId: pick!.instanceId, cardIds: pick!.cardChoice!.options }));
    const names = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken).map((c) => g.cardData[c.cardId]!.name);
    expect(names).toEqual(["Ours"]);
  });

  it("sans payer (ou non attachée) : un jeton Insecte 1/1", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g] = put(g, "p1", real("Springheart Nantuko"));
    [g, land] = inHand(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }));
    g = settle(act(g, "p1", { type: "playLand", cardId: land }));
    expect(g.stack.some((id) => g.cards[id]!.cardChoice)).toBe(false);
    const tokens = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
    expect(tokens.map((c) => g.cardData[c.cardId]!.name)).toEqual(["Insect"]);
  });
});

describe("Walk-In Closet // Forgotten Cellar (porte déverrouillée)", () => {
  it("ce tour : sorts lançables depuis le cimetière, et les cartes qui iraient au cimetière sont exilées", () => {
    let g = toMain(newTestGame(2));
    let room: string, sorcery: string;
    [g, room] = inHand(g, "p1", real("Walk-In Closet"));
    g = mana(g, "p1", "GCC");
    g = settle(act(g, "p1", { type: "castSpell", cardId: room, face: 0, targets: [] }));
    [g, sorcery] = toGraveyard(g, "p1", fakeCard("Pioche", { typeLine: "Sorcery", oracleText: "Draw a card.", manaCost: "{1}", manaValue: 1 }), 0);
    expect(refuse(g, "p1", { type: "castSpell", cardId: sorcery, targets: [] })).toBeTruthy();
    g = mana(g, "p1", "GGCCC");
    g = settle(act(g, "p1", { type: "unlockDoor", cardId: room, door: 1 }));
    g = mana(g, "p1", "C");
    g = settle(act(g, "p1", { type: "castSpell", cardId: sorcery, targets: [] }));
    // Le rituel résolu irait au cimetière : il est exilé à la place.
    expect(g.cards[sorcery]!.zone).toBe("exile");
  });
});
