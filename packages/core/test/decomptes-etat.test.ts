import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import oracle from "./decomptes-etat-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const real = (name: string): CardData => {
  const c = (oracle as Partial<CardData>[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { ...c, manaCost: c.manaCost ?? "" });
};
const creature = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], ...extra });
const land = (name: string, typeLine = "Basic Land — Swamp") => fakeCard(name, { typeLine, manaCost: "", manaValue: 0 });
let serial = 0;

/** Pose une carte de la main dans une zone (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, to: "battlefield" | "graveyard" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library.at(-1)!;
  const cardId = `t-${serial++}`;
  g.cardData[cardId] = { ...card, id: cardId };
  g.cards[id]!.cardId = cardId;
  g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function puts(g: GameState, playerId: string, cards: CardData[], to: "battlefield" | "graveyard" | "hand" = "battlefield"): GameState {
  for (const c of cards) [g] = put(g, playerId, c, to);
  return g;
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
/** Vide la pile, sans répondre aux choix. */
function resolveAll(g: GameState, max = 60): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const main = () => act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
/** Lance une carte réelle depuis la main de p1, payée avec `pool`, et la résout. */
function cast(g: GameState, name: string, pool: string, extra: Record<string, unknown> = {}): [GameState, string] {
  let id: string;
  [g, id] = put(g, "p1", real(name), "hand");
  g = mana(g, "p1", pool);
  return [resolveAll(act(g, "p1", { type: "castSpell", cardId: id, ...extra } as GameAction)), id];
}
/** Passe les tours jusqu'à l'entretien suivant du joueur, ses déclencheurs sur la pile. */
function upkeepOf(g: GameState, playerId: string): GameState {
  do {
    while (g.players[g.turn.activePlayerId]!.zones.hand.length > 7) g = act(g, g.turn.activePlayerId, { type: "moveCard", cardId: g.players[g.turn.activePlayerId]!.zones.hand[0]!, to: "library", force: true });
    g = endTurn(g, g.turn.activePlayerId);
  } while (g.turn.activePlayerId !== playerId);
  return g;
}
const life = (g: GameState) => ["p1", "p2", "p3"].map((p) => g.players[p]!.life);
const hand = (g: GameState, p = "p1") => g.players[p]!.zones.hand.length;
const tokens = (g: GameState, name: string) => Object.values(g.cards).filter((c) => c.isToken && c.zone === "battlefield" && g.cardData[c.cardId]!.name.includes(name));

describe("Décomptes de l'état de la partie", () => {
  it("toutes ces cartes sont gérées", () => {
    expect((oracle as { name: string }[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => c.name)).toEqual([]);
  });

  describe("chez un joueur précis", () => {
    it("Price of Progress : chaque joueur est compté pour lui-même, les terrains de base ne comptent pas", () => {
      let g = main();
      g = puts(g, "p1", [land("Marais"), land("Tour", "Land")]);
      g = puts(g, "p2", [land("Tour2", "Land"), land("Tour3", "Land"), land("Tour4", "Land")]);
      const before = life(g);
      [g] = cast(g, "Price of Progress", "RR");
      expect(life(g)).toEqual([before[0]! - 2, before[1]! - 6, before[2]!]);
    });

    it("Chaotic Backlash : les permanents blancs et/ou bleus de la cible, un permanent bicolore compté une seule fois", () => {
      let g = main();
      g = puts(g, "p2", [creature("Azur", { colors: ["W", "U"] }), creature("Blanc", { colors: ["W"] }), creature("Vert")]);
      g = puts(g, "p3", [creature("Bleu", { colors: ["U"] })]);
      const before = life(g);
      [g] = cast(g, "Chaotic Backlash", "RRRRR", { targets: [{ kind: "player", id: "p2" }] });
      expect(life(g)).toEqual([before[0], before[1]! - 4, before[2]]);
    });

    it("Viseling : jamais de blessures négatives (107.1b)", () => {
      let [g] = put(main(), "p1", real("Viseling"));
      g = upkeepOf(g, "p2");
      const n = hand(g, "p2");
      const before = g.players.p2!.life;
      const pleine = resolveAll(structuredClone(g));
      expect(pleine.players.p2!.life).toBe(before - Math.max(0, n - 4));
      expect(n).toBeGreaterThan(4);
      for (const id of [...g.players.p2!.zones.hand].slice(2)) g = act(g, "p2", { type: "moveCard", cardId: id, to: "library", force: true });
      expect(resolveAll(g).players.p2!.life).toBe(before);
    });

    it("Karma : les marais du joueur dont c'est l'entretien", () => {
      let [g] = put(main(), "p1", real("Karma"));
      g = puts(g, "p1", [land("M1"), land("M2"), land("M3")]);
      g = puts(g, "p2", [land("M4")]);
      const before = g.players.p2!.life;
      g = resolveAll(upkeepOf(g, "p2"));
      expect(g.players.p2!.life).toBe(before - 1);
    });

    it("Gerrard Capashen : la main de l'adversaire ciblé, pas celle du contrôleur", () => {
      let [g] = put(main(), "p1", real("Gerrard Capashen"));
      g = upkeepOf(g, "p1");
      const trigger = g.stack.at(-1)!;
      for (const id of [...g.players.p2!.zones.hand].slice(3)) g = act(g, "p2", { type: "moveCard", cardId: id, to: "library", force: true });
      const before = g.players.p1!.life;
      if (g.cards[trigger]!.ability!.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "player", id: "p2" }] } as GameAction);
      expect(resolveAll(g).players.p1!.life).toBe(before + 3);
    });
  });

  describe("ce qui s'est passé ce tour ou « de cette façon »", () => {
    it("Deadly Tempest, Kaya's Wrath : les créatures que chacun contrôlait, jetons compris ; Ceaseless Conflict : hors jetons", () => {
      let g = main();
      g = puts(g, "p1", [creature("A"), creature("B")]);
      g = puts(g, "p2", [creature("C"), creature("Indestructible", { keywords: ["Indestructible"], oracleText: "Indestructible" })]);
      g = structuredClone(g);
      const jeton = Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]!.name === "B")!;
      jeton.isToken = true;
      const before = life(g);
      expect(life(cast(g, "Deadly Tempest", "BBBBBB")[0])).toEqual([before[0]! - 2, before[1]! - 1, before[2]]);
      expect(life(cast(g, "Kaya's Wrath", "WWBB")[0])).toEqual([before[0]! + 2, before[1], before[2]]);
      expect(tokens(cast(g, "Ceaseless Conflict", "WWWWW")[0], "Spirit")).toHaveLength(1);
    });

    it("Storm Entity ne se compte pas elle-même", () => {
      let [g, id] = cast(main(), "Storm Entity", "RR");
      expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
      [g, id] = cast(g, "Storm Entity", "RR");
      expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
    });

    it("Frantic Inventory : les exemplaires au cimetière, pas celui qui se résout", () => {
      let g = puts(main(), "p1", [real("Frantic Inventory"), real("Frantic Inventory")], "graveyard");
      const n = hand(g);
      [g] = cast(g, "Frantic Inventory", "UU");
      expect(hand(g)).toBe(n + 3);
    });

    it("Blood Tyrant : un marqueur par point de vie réellement perdu", () => {
      let [g, id] = put(main(), "p1", real("Blood Tyrant"));
      g = upkeepOf(g, "p1");
      expect(resolveAll(g).cards[id]!.counters["+1/+1"]).toBe(3);
    });

    it("Hollow One : {2} de moins par carte défaussée ce tour", () => {
      let g = main();
      [g] = cast(g, "Brilliant Spectrum", "UUUU");
      const choice = g.cards[g.stack[0]!]!;
      g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: choice.cardChoice!.options.slice(0, 2) }));
      expect(g.players.p1!.turnCounts).toMatchObject({ discarded: 2 });
      const [after, id] = cast(g, "Hollow One", "C");
      expect(after.cards[id]!.zone).toBe("battlefield");
    });
  });

  describe("mana dépensé, coût payé", () => {
    it("Shantotto et Grandmother Goby : le mana dépensé, même si le sort vient d'être contrecarré", () => {
      let [g, shan] = put(main(), "p1", real("Shantotto, Tactician Magician"));
      const base = creatureStats(g, g.cards[shan]!).power;
      [g] = cast(g, "Frantic Inventory", "UU");
      expect(creatureStats(g, g.cards[shan]!).power).toBe(base + 2);
      [g] = put(main(), "p1", real("Grandmother Goby"));
      [g] = cast(g, "Unified Front", "WWWW");
      expect(tokens(g, "Merfolk")).toHaveLength(4);
      expect(tokens(g, "Kor")).toHaveLength(0);
    });

    it("Unified Front (convergence) : un jeton par couleur dépensée", () => {
      expect(tokens(cast(main(), "Unified Front", "WWUB")[0], "Kor")).toHaveLength(3);
    });

    it("Brilliant Spectrum : la pioche avant la défausse compte aussi les couleurs", () => {
      const g = main();
      const n = hand(g);
      expect(hand(cast(g, "Brilliant Spectrum", "UBRG")[0])).toBe(n + 4);
    });

    it("Morbid Curiosity : la valeur de mana d'un artefact non-créature sacrifié", () => {
      const [g, rock] = put(main(), "p1", fakeCard("Roc", { manaValue: 3, manaCost: "{3}" }));
      const n = hand(g);
      expect(hand(cast(g, "Morbid Curiosity", "BBB", { sacrifice: rock })[0])).toBe(n + 3);
    });

    it("Ramos : un marqueur par couleur du sort, aucun pour un sort incolore", () => {
      let [g, id] = put(main(), "p1", real("Ramos, Dragon Engine"));
      [g] = cast(g, "Unified Front", "WWWW");
      expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
      [g] = cast(g, "Hollow One", "CCCCC");
      expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
    });
  });

  describe("force, endurance et marqueurs", () => {
    it("Prime Speaker Zegana : la plus grande force des autres créatures, puis pioche égale à sa force", () => {
      let [g] = put(main(), "p1", creature("Géant", { power: "4", toughness: "4" }));
      const n = hand(g);
      let id: string;
      [g, id] = cast(g, "Prime Speaker Zegana", "GGUUGG");
      expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 5, toughness: 5 });
      expect(hand(g)).toBe(n + 5);
    });

    it("Realm Seekers : les cartes de toutes les mains", () => {
      const g = main();
      const total = ["p1", "p2", "p3"].reduce((n, p) => n + hand(g, p), 0);
      const [after, id] = cast(g, "Realm Seekers", "GGGGGG");
      expect(after.cards[id]!.counters["+1/+1"]).toBe(total);
    });

    it("Knight of New Alara : +1/+1 par couleur de chaque créature multicolore, ni la mono, ni elle-même", () => {
      let [g, knight] = put(main(), "p1", real("Knight of New Alara"));
      let tri: string, mono: string;
      [g, tri] = put(g, "p1", creature("Tri", { colors: ["W", "U", "B"] }));
      [g, mono] = put(g, "p1", creature("Mono"));
      expect([tri, mono, knight].map((id) => creatureStats(g, g.cards[id]!).power)).toEqual([5, 2, 2]);
    });

    it("Sword of the Squeak : la force ou l'endurance de base 1, sans compter les marqueurs", () => {
      let [g, sword] = put(main(), "p1", real("Sword of the Squeak"));
      let rat: string;
      [g, rat] = put(g, "p1", creature("Souris", { power: "1", toughness: "3" }));
      [g] = put(g, "p1", creature("Ours"));
      g = structuredClone(g);
      g.cards[rat]!.counters["+1/+1"] = 1;
      g.cards[sword]!.attachedTo = rat;
      expect(creatureStats(g, g.cards[rat]!)).toMatchObject({ power: 3, toughness: 5 });
    });

    it("Scourge of the Skyclaves : 20 moins le plus haut total de points de vie, valeur négative comprise (107.1b)", () => {
      let g = main();
      for (const p of ["p1", "p2", "p3"]) g = act(g, p, { type: "adjustLife", playerId: p, delta: 13 - g.players[p]!.life });
      let id: string;
      [g, id] = put(g, "p2", real("Scourge of the Skyclaves"));
      expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 7, toughness: 7 });
      g = structuredClone(g);
      g.cards[id]!.counters["+1/+1"] = 10;
      g = act(g, "p3", { type: "adjustLife", playerId: "p3", delta: 12 });
      expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 5, toughness: 5 });
    });
  });

  describe("recherche « up to X »", () => {
    const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!.cardChoice).find(Boolean);
    it("Prismatic Undercurrents et Nightmare Incursion : X est bien compté au moment du choix", () => {
      let g = puts(main(), "p1", [creature("Rouge", { colors: ["R"] }), land("M1"), land("M2")]);
      g = structuredClone(g);
      for (const id of g.players.p1!.zones.library.slice(0, 6)) g.cardData[g.cards[id]!.cardId] = { ...land("Forêt", "Basic Land — Forest"), id: g.cards[id]!.cardId };
      expect(pending(cast(g, "Prismatic Undercurrents", "GGGG")[0])?.max).toBe(2);
      expect(pending(cast(g, "Nightmare Incursion", "BBBBBB", { targets: [{ kind: "player", id: "p2" }] })[0])?.max).toBe(2);
    });
  });

  it("Stinging Study : la valeur de mana de son commandant", () => {
    let g = structuredClone(main());
    const cmd = Object.values(g.cards).find((c) => c.isCommander && c.ownerId === "p1")!;
    g.cardData[cmd.cardId] = { ...g.cardData[cmd.cardId]!, manaValue: 4 };
    const [n, pv] = [hand(g), g.players.p1!.life];
    [g] = cast(g, "Stinging Study", "BBBBB");
    expect([hand(g), g.players.p1!.life]).toEqual([n + 4, pv - 4]);
  });
});
