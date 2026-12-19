import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword, protectedFromObject } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { hasCreatureType } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, mana, named, put, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import deck from "./rin-seri-oracle.json" with { type: "json" };

// Deck Rin and Seri, Inseparable (Raining Cats and Dogs) : cartes simples, avec leur texte Oracle exact.

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; faces?: unknown };

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: (c.manaCost ?? "").split(" // ")[0]!,
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.faces ? { faces: c.faces as NonNullable<CardData["faces"]> } : {}),
    ...extra,
  });
}

const cat = (name = "Chat", p = 2, t = 2) => creature(name, p, t, { typeLine: "Creature — Cat", colors: ["W"] });
const dog = (name = "Chien", p = 2, t = 2) => creature(name, p, t, { typeLine: "Creature — Dog", colors: ["R"] });
/** Résout la pile : ordre des déclencheurs gardé, cibles choisies (`pick`, par défaut le joueur p2) à mesure qu'on les demande. */
function settle(g: GameState, pick: (c: GameState["cards"][string]) => { kind: "player" | "card"; id: string }[] = () => [{ kind: "player", id: "p2" }]): GameState {
  for (let i = 0; i < 20; i++) {
    g = resolveAll(keepTriggerOrder(g));
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (!waiting) return keepTriggerOrder(g);
    g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick(waiting) });
  }
  return g;
}
const stats = (g: GameState, id: string) => creatureStats(g, g.cards[id]!);

describe("Deck Rin and Seri : support", () => {
  it("les cartes simples sont lues entièrement", () => {
    for (const c of deck as OracleCard[]) {
      const data = real(c.name);
      expect(cardSupport(data), c.name).toEqual({ level: "full", unknown: [] });
    }
  });
});

describe("Seigneurs de sous-types", () => {
  it("Feline Sovereign : les autres Chats gagnent +1/+1 et la protection contre les Chiens", () => {
    let g = toMain(newTestGame(2));
    let lord: string, c: string, d: string, other: string;
    [g, lord] = put(g, "p1", real("Feline Sovereign"));
    [g, c] = put(g, "p1", cat());
    [g, other] = put(g, "p1", dog("Allié"));
    [g, d] = put(g, "p2", dog());
    expect(stats(g, c)).toEqual({ power: 3, toughness: 3 });
    expect(stats(g, lord)).toEqual({ power: Number(real("Feline Sovereign").power), toughness: Number(real("Feline Sovereign").toughness) });
    expect(stats(g, other)).toEqual({ power: 2, toughness: 2 });
    expect(protectedFromObject(g, g.cards[c]!, g.cards[d]!)).toBe(true);
    expect(protectedFromObject(g, g.cards[c]!, g.cards[other]!)).toBe(true);
    expect(protectedFromObject(g, g.cards[lord]!, g.cards[d]!)).toBe(false);
  });

  it("Hungry Lynx : les Chats sont protégés contre les Rats", () => {
    let g = toMain(newTestGame(2));
    let c: string, r: string;
    [g, c] = put(g, "p1", cat());
    [g, r] = put(g, "p2", creature("Rat", 1, 1, { typeLine: "Creature — Rat", colors: ["B"] }));
    expect(protectedFromObject(g, g.cards[c]!, g.cards[r]!)).toBe(false);
    [g] = put(g, "p1", real("Hungry Lynx"));
    expect(protectedFromObject(g, g.cards[c]!, g.cards[r]!)).toBe(true);
  });

  it("Kaheera : les autres Chats, Élémentaires, Cauchemars, Dinosaures et Bêtes gagnent +1/+1 et la vigilance", () => {
    let g = toMain(newTestGame(2));
    let k: string, c: string, b: string, h: string;
    [g, k] = put(g, "p1", real("Kaheera, the Orphanguard"));
    [g, c] = put(g, "p1", cat());
    [g, b] = put(g, "p1", creature("Bête", 2, 2, { typeLine: "Creature — Beast" }));
    [g, h] = put(g, "p1", creature("Humain", 2, 2, { typeLine: "Creature — Human" }));
    expect(stats(g, c)).toEqual({ power: 3, toughness: 3 });
    expect(stats(g, b)).toEqual({ power: 3, toughness: 3 });
    expect(hasKeyword(g, g.cards[c]!, "Vigilance")).toBe(true);
    expect(stats(g, h)).toEqual({ power: 2, toughness: 2 });
    expect(hasKeyword(g, g.cards[h]!, "Vigilance")).toBe(false);
    // Kaheera lui-même n'est pas « autre ».
    expect(stats(g, k)).toEqual({ power: Number(real("Kaheera, the Orphanguard").power), toughness: Number(real("Kaheera, the Orphanguard").toughness) });
  });

  it("Spider-Ham : les autres animaux listés gagnent +1/+1 (Souris et Loups compris)", () => {
    let g = toMain(newTestGame(2));
    let s: string, m: string, w: string, h: string;
    [g, s] = put(g, "p1", real("Spider-Ham, Peter Porker"));
    [g, m] = put(g, "p1", creature("Souris", 1, 1, { typeLine: "Creature — Mouse" }));
    [g, w] = put(g, "p1", creature("Loup", 2, 2, { typeLine: "Creature — Wolf" }));
    [g, h] = put(g, "p1", creature("Humain", 2, 2, { typeLine: "Creature — Human" }));
    expect(stats(g, m)).toEqual({ power: 2, toughness: 2 });
    expect(stats(g, w)).toEqual({ power: 3, toughness: 3 });
    expect(stats(g, h)).toEqual({ power: 2, toughness: 2 });
    expect(stats(g, s)).toEqual({ power: Number(real("Spider-Ham, Peter Porker").power), toughness: Number(real("Spider-Ham, Peter Porker").toughness) });
  });

  it("Jetmir : vigilance à trois créatures, +1/+0 et piétinement à six, double initiative à neuf", () => {
    let g = toMain(newTestGame(2));
    let j: string;
    const bodies: string[] = [];
    g = act(g, "p1", { type: "draw", count: 4 });
    [g, j] = put(g, "p1", real("Jetmir, Nexus of Revels"));
    const base = stats(g, j);
    expect(hasKeyword(g, g.cards[j]!, "Vigilance")).toBe(false);
    for (let i = 0; i < 2; i++) {
      let id: string;
      [g, id] = put(g, "p1", creature(`Gobelin ${i}`, 1, 1, { typeLine: "Creature — Goblin" }));
      bodies.push(id);
    }
    expect(hasKeyword(g, g.cards[j]!, "Vigilance")).toBe(true);
    expect(stats(g, j).power).toBe(base.power + 1);
    expect(hasKeyword(g, g.cards[j]!, "Trample")).toBe(false);
    for (let i = 2; i < 5; i++) {
      let id: string;
      [g, id] = put(g, "p1", creature(`Gobelin ${i}`, 1, 1, { typeLine: "Creature — Goblin" }));
      bodies.push(id);
    }
    expect(hasKeyword(g, g.cards[j]!, "Trample")).toBe(true);
    expect(stats(g, j).power).toBe(base.power + 2);
    expect(hasKeyword(g, g.cards[j]!, "Double strike")).toBe(false);
    for (let i = 5; i < 8; i++) {
      let id: string;
      [g, id] = put(g, "p1", creature(`Gobelin ${i}`, 1, 1, { typeLine: "Creature — Goblin" }));
      bodies.push(id);
    }
    expect(hasKeyword(g, g.cards[j]!, "Double strike")).toBe(true);
    expect(stats(g, j).power).toBe(base.power + 3);
    expect(stats(g, bodies[0]!).power).toBe(4);
  });

  it("Prava : pendant ton tour seulement, tes jetons créature gagnent +1/+4", () => {
    let g = toMain(newTestGame(2));
    let tok: string, notTok: string, theirs: string;
    [g] = put(g, "p1", real("Prava of the Steel Legion"));
    [g, tok] = put(g, "p1", creature("Soldat", 1, 1, { typeLine: "Creature — Soldier" }));
    g = structuredClone(g);
    g.cards[tok]!.isToken = true;
    [g, notTok] = put(g, "p1", creature("Carte", 1, 1, { typeLine: "Creature — Soldier" }));
    [g, theirs] = put(g, "p2", creature("Jeton adverse", 1, 1, { typeLine: "Creature — Soldier" }));
    g = structuredClone(g);
    g.cards[theirs]!.isToken = true;
    expect(stats(g, tok)).toEqual({ power: 2, toughness: 5 });
    expect(stats(g, notTok)).toEqual({ power: 1, toughness: 1 });
    expect(stats(g, theirs)).toEqual({ power: 1, toughness: 1 });
    // Pendant le tour de l'adversaire, plus de bonus.
    g = structuredClone(g);
    g.turn.activePlayerId = "p2";
    expect(stats(g, tok)).toEqual({ power: 1, toughness: 1 });
  });
});

describe("Maskwood Nexus", () => {
  it("tes créatures sont de tous les types de créature, et tes sorts de créature aussi", () => {
    let g = toMain(newTestGame(2));
    let h: string, o: string;
    [g, h] = put(g, "p1", creature("Humain", 2, 2, { typeLine: "Creature — Human" }));
    [g, o] = put(g, "p2", creature("Humain adverse", 2, 2, { typeLine: "Creature — Human" }));
    expect(hasCreatureType(g, g.cards[h]!, "Dog")).toBe(false);
    [g] = put(g, "p1", real("Maskwood Nexus"));
    expect(hasCreatureType(g, g.cards[h]!, "Dog")).toBe(true);
    expect(hasCreatureType(g, g.cards[o]!, "Dog")).toBe(false);
  });

  it("Rin and Seri se déclenche pour un sort de créature quelconque", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", real("Rin and Seri, Inseparable"));
    [g] = put(g, "p1", real("Maskwood Nexus"));
    [g, spell] = inHand(g, "p1", creature("Humain", 1, 1, { typeLine: "Creature — Human", manaCost: "{1}", manaValue: 1 }), 0);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    // Chien (premier déclencheur) et Chat (second) : deux jetons à la résolution.
    g = settle(g);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length).toBe(2);
  });
});

describe("Kutzil, Malamet Exemplar", () => {
  it("pioche quand une créature dont la force dépasse la force de base blesse un joueur", () => {
    let g = toMain(newTestGame(2));
    let kutzil: string;
    [g, kutzil] = put(g, "p1", real("Kutzil, Malamet Exemplar"));
    [g] = put(g, "p1", real("Kaheera, the Orphanguard"));
    expect(stats(g, kutzil).power).toBeGreaterThan(Number(real("Kutzil, Malamet Exemplar").power));
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: kutzil, defender: "p2" }] });
    for (let i = 0; i < 6 && g.turn.step !== "combatDamage" && g.turn.step !== "endCombat"; i++) {
      g = act(g, "p1", { type: "nextStep" });
    }
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("ne pioche pas si la force est celle de base", () => {
    let g = toMain(newTestGame(2));
    let kutzil: string;
    [g, kutzil] = put(g, "p1", real("Kutzil, Malamet Exemplar"));
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: kutzil, defender: "p2" }] });
    for (let i = 0; i < 6 && g.turn.step !== "combatDamage" && g.turn.step !== "endCombat"; i++) {
      g = act(g, "p1", { type: "nextStep" });
    }
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand);
  });
});

describe("Roxanne, Starfall Savant", () => {
  it("crée un jeton Meteorite engagé, qui inflige 2 blessures en arrivant", () => {
    let g = toMain(newTestGame(2));
    const life = g.players.p2!.life;
    [g] = put(g, "p1", real("Roxanne, Starfall Savant"));
    g = settle(g);
    const meteorite = named(g, "p1", "Meteorite");
    expect(meteorite.length).toBe(1);
    expect(g.cards[meteorite[0]!]!.tapped).toBe(true);
    expect(g.cards[meteorite[0]!]!.isToken).toBe(true);
    expect(g.players.p2!.life).toBe(life - 2);
  });

  it("un jeton d'artefact engagé pour du mana donne un mana de plus du même type ; pas un artefact qui n'est pas un jeton", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Roxanne, Starfall Savant"));
    g = settle(g);
    const meteorite = named(g, "p1", "Meteorite")[0]!;
    g = structuredClone(g);
    g.cards[meteorite]!.tapped = false;
    delete g.cards[meteorite]!.summoningSick;
    const before = Object.values(g.players.p1!.manaPool).reduce((a, b) => a + b, 0);
    g = act(g, "p1", { type: "tapForMana", cardId: meteorite, choice: 0 });
    const after = Object.values(g.players.p1!.manaPool).reduce((a, b) => a + b, 0);
    expect(after - before).toBe(2);
    // Un artefact qui n'est pas un jeton ne donne rien de plus.
    let rock: string;
    [g, rock] = put(g, "p1", fakeCard("Pierre", { typeLine: "Artifact", oracleText: "{T}: Add {C}." }));
    const b2 = Object.values(g.players.p1!.manaPool).reduce((a, b) => a + b, 0);
    g = act(g, "p1", { type: "tapForMana", cardId: rock, choice: 0 });
    expect(Object.values(g.players.p1!.manaPool).reduce((a, b) => a + b, 0) - b2).toBe(1);
  });
});

describe("Emeritus of Truce // Swords to Plowshares", () => {
  it("un adversaire a plus de créatures : Emeritus devient préparé", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p2", cat("A"));
    [g] = put(g, "p2", cat("B"));
    let e: string;
    [g, e] = put(g, "p1", real("Emeritus of Truce // Swords to Plowshares"));
    // Le jeton Inkling va à l'adversaire (cible) : il a alors 3 créatures contre 1.
    g = settle(g);
    expect(g.players.p2!.zones.battlefield.filter((id) => g.cards[id]!.isToken && g.cardData[g.cards[id]!.cardId]!.name.includes("Inkling")).length).toBe(1);
    expect(g.cards[e]!.prepared).toBeTruthy();
  });

  it("sinon, il ne devient pas préparé", () => {
    let g = toMain(newTestGame(2));
    let e: string;
    [g, e] = put(g, "p1", real("Emeritus of Truce // Swords to Plowshares"));
    // Le jeton va à son contrôleur : plus de créatures que l'adversaire, pas de préparation.
    g = settle(g, () => [{ kind: "player", id: "p1" }]);
    expect(g.cards[e]!.prepared).toBeFalsy();
  });
});
