import { describe, expect, it } from "vitest";
import { cardSupport, matchesPermanent } from "../src/effects.js";
import { parsePermanentFilter } from "../src/effects-filters.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { hasCreatureType } from "../src/statics-couts.js";
import type { CardData, GameState } from "../src/types.js";
import type { GameAction } from "./preparation.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Rin and Seri, Inseparable : cartes délicates du Prompt moteur (Jinnie Fay, Mirror Entity, Skyknight Squire), textes Oracle exacts.

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}

/** Skyknight Squire n'est pas dans les préconstruits : texte Oracle exact du bulk Scryfall (2026-12-18). */
const SQUIRE = fakeCard("Skyknight Squire", {
  typeLine: "Creature — Cat Scout",
  oracleText: "Whenever another creature you control enters, put a +1/+1 counter on this creature.\nAs long as this creature has three or more +1/+1 counters on it, it has flying and is a Knight in addition to its other types.",
  power: "1",
  toughness: "1",
});
const MIRROR = real("Mirror Entity", { power: "1", toughness: "1" });
const JINNIE = real("Jinnie Fay, Jetmir's Second", { power: "3", toughness: "3" });

const sorcery = (name: string, text: string) => fakeCard(name, { typeLine: "Sorcery", oracleText: text, manaCost: "{W}", manaValue: 1 });
const mine = (g: GameState, pid = "p1") => g.players[pid]!.zones.battlefield.map((id) => g.cards[id]!);
const tokens = (g: GameState) => mine(g).filter((c) => c.isToken);
const tokenNames = (g: GameState) => tokens(g).map((c) => g.cardData[c.cardId]!.name).sort();

describe("Skyknight Squire", () => {
  it("est géré", () => expect(cardSupport(SQUIRE)).toEqual({ level: "full", unknown: [] }));

  it("vol et Chevalier à partir de trois marqueurs +1/+1 seulement", () => {
    let g = toMain(newTestGame(2));
    let squire: string;
    [g, squire] = put(g, "p1", SQUIRE);
    g = structuredClone(g);
    g.cards[squire]!.counters = { "+1/+1": 2 };
    expect(hasKeyword(g, g.cards[squire]!, "Flying")).toBe(false);
    expect(hasCreatureType(g, g.cards[squire]!, "Knight")).toBe(false);
    g = structuredClone(g);
    g.cards[squire]!.counters = { "+1/+1": 3 };
    expect(hasKeyword(g, g.cards[squire]!, "Flying")).toBe(true);
    expect(hasCreatureType(g, g.cards[squire]!, "Knight")).toBe(true);
    // « in addition to its other types » : il reste un Chat Éclaireur.
    expect(hasCreatureType(g, g.cards[squire]!, "Cat")).toBe(true);
    expect(matchesPermanent(g, g.cards[squire]!, parsePermanentFilter("Knight you control")!, "p1")).toBe(true);
  });
});

describe("Mirror Entity", () => {
  it("est gérée", () => expect(cardSupport(MIRROR)).toEqual({ level: "full", unknown: [] }));

  it("{X} : base X/X et tous les types de créature jusqu'à la fin du tour, pour les créatures contrôlées à la résolution (611.2c)", () => {
    let g = toMain(newTestGame(2));
    let mirror: string, bear: string, late: string;
    [g, mirror] = put(g, "p1", MIRROR);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    [g, late] = inHand(g, "p1", creature("Retardataire", 1, 1, { typeLine: "Creature — Bear", manaCost: "{G}", manaValue: 1 }));
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mirror, index: 0, x: 4 } as GameAction));
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(creatureStats(g, g.cards[mirror]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(hasCreatureType(g, g.cards[bear]!, "Elf")).toBe(true);
    expect(matchesPermanent(g, g.cards[bear]!, parsePermanentFilter("Wizard you control")!, "p1")).toBe(true);
    // Une créature arrivée après la résolution n'est pas touchée.
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: late }));
    expect(g.cards[late]!.zone).toBe("battlefield");
    expect(creatureStats(g, g.cards[late]!)).toMatchObject({ power: 1, toughness: 1 });
    expect(hasCreatureType(g, g.cards[late]!, "Elf")).toBe(false);
    // Fin du tour : tout redevient normal.
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(hasCreatureType(g, g.cards[bear]!, "Elf")).toBe(false);
  });
});

describe("Jinnie Fay, Jetmir's Second", () => {
  it("est gérée", () => expect(cardSupport(JINNIE)).toEqual({ level: "full", unknown: [] }));

  /** Lance le rituel `spell` avec Jinnie Fay (et `extra`) en jeu, en répondant `answer` à la question du remplacement. */
  function cast(spell: CardData, answer: string | undefined, extra: CardData[] = [], targets?: (g: GameState) => { kind: "card"; id: string }[]): GameState {
    let g = toMain(newTestGame(2));
    let s: string;
    [g] = put(g, "p1", JINNIE);
    for (const c of extra) [g] = put(g, "p1", c, 0);
    [g, s] = inHand(g, "p1", spell);
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, ...(targets ? { targets: targets(g) } : {}) } as GameAction));
    if (answer !== undefined) {
      expect(g.replacementChoice?.playerId).toBe("p1");
      g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: answer }));
    }
    expect(g.replacementChoice).toBeFalsy();
    return g;
  }
  const SOLDIERS = sorcery("Recrutement", "Create two 1/1 white Soldier creature tokens.");

  it("le joueur peut garder les jetons d'origine", () => {
    expect(tokenNames(cast(SOLDIERS, "keep"))).toEqual(["Soldier", "Soldier"]);
  });

  it("ou créer autant de Chats 2/2 verts avec la célérité", () => {
    const g = cast(SOLDIERS, "t0");
    expect(tokenNames(g)).toEqual(["Cat", "Cat"]);
    for (const t of tokens(g)) {
      expect(creatureStats(g, t)).toMatchObject({ power: 2, toughness: 2 });
      expect(hasKeyword(g, t, "Haste")).toBe(true);
      expect(g.cardData[t.cardId]!.colors).toEqual(["G"]);
    }
  });

  it("vaut pour tout jeton : un Trésor devient un Chien 3/1 avec la vigilance", () => {
    const g = cast(sorcery("Butin", "Create a Treasure token."), "t1");
    expect(tokenNames(g)).toEqual(["Dog"]);
    const [dog] = tokens(g);
    expect(creatureStats(g, dog!)).toMatchObject({ power: 3, toughness: 1 });
    expect(hasKeyword(g, dog!, "Vigilance")).toBe(true);
  });

  it("« that many » : après un doublement, deux fois plus de Chats (616.1)", () => {
    const DOUBLER = fakeCard("Doubleur", { typeLine: "Enchantment", oracleText: "If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead." });
    expect(tokenNames(cast(SOLDIERS, "t0", [DOUBLER]))).toEqual(["Cat", "Cat", "Cat", "Cat"]);
  });

  it("un jeton copie est remplacé lui aussi (707.2 : il est créé)", () => {
    const COPY = sorcery("Clonage", "Create a token that's a copy of target creature you control.");
    const g = cast(COPY, "t0", [], (g) => [{ kind: "card", id: mine(g).find((c) => g.cardData[c.cardId]!.name === "Jinnie Fay, Jetmir's Second")!.instanceId }]);
    expect(tokenNames(g)).toEqual(["Cat"]);
  });

  it("ne remplace rien si un autre joueur crée les jetons (« if you would create »)", () => {
    let g = toMain(newTestGame(2));
    let s: string;
    [g] = put(g, "p1", JINNIE);
    [g, s] = inHand(g, "p1", sorcery("Offrande", "Target opponent creates a Treasure token."));
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "player", id: "p2" }] } as GameAction));
    expect(g.replacementChoice).toBeFalsy();
    expect(tokens(g)).toEqual([]);
    expect(mine(g, "p2").filter((c) => c.isToken).map((c) => g.cardData[c.cardId]!.name)).toEqual(["Treasure"]);
  });
});
