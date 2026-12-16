import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { stateOf } from "../src/statics-comptage.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./jorn-delicates-oracle.json" with { type: "json" };

// Deck Jorn, God of Winter : les cartes délicates (Oracle exact du bulk Scryfall du 11/12).

type Oracle = { name: string; typeLine: string; oracleText: string; manaCost: string; manaValue: number; power?: string | null; toughness?: string | null; colors: string[]; keywords: string[] };
function real(name: string): CardData {
  const c = (deck as Oracle[]).find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: c.manaValue, colors: c.colors, keywords: c.keywords, ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}) });
}

/** Résout la pile en choisissant les cibles des capacités qui en attendent. */
function run(g: GameState, pick: (g: GameState) => { kind: "card" | "player"; id: string }[] = () => []): GameState {
  for (let i = 0; i < 50; i++) {
    g = resolveAll(g);
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (!waiting) return g;
    g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick(g) });
  }
  return g;
}

describe("Deck Jorn : cartes délicates", () => {
  it("les cartes sont gérées", () => {
    for (const c of deck as Oracle[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Gilded Drake (701.12b)", () => {
  const cast = (g: GameState): [GameState, string] => {
    let drake: string;
    [g, drake] = inHand(g, "p1", real("Gilded Drake"));
    g = mana(g, "p1", "UC");
    return [act(g, "p1", { type: "castSpell", cardId: drake, targets: [] }), drake];
  };

  it("échange le contrôle de la Drake et de la créature ciblée", () => {
    let g = toMain(newTestGame(2));
    let bear: string, drake: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    [g, drake] = cast(g);
    g = run(g, () => [{ kind: "card", id: bear }]);
    expect(g.cards[drake]!.controllerId).toBe("p2");
    expect(g.cards[bear]!.controllerId).toBe("p1");
  });

  it("sans cible : la Drake est sacrifiée", () => {
    let g = toMain(newTestGame(2));
    let drake: string;
    [g, drake] = cast(g);
    g = run(g, () => []);
    expect(g.cards[drake]!.zone).toBe("graveyard");
  });

  it("cible devenue illégale : la capacité se résout quand même et la Drake est sacrifiée", () => {
    let g = toMain(newTestGame(2));
    let bear: string, drake: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    [g, drake] = cast(g);
    g = resolveAll(g);
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: bear }] });
    g = act(g, "p2", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = run(g);
    expect(g.cards[drake]!.zone).toBe("graveyard");
    expect(g.cards[drake]!.ownerId).toBe("p1");
  });
});

describe("Ascendant Spirit (205.1b, 613.4b)", () => {
  // {S} : du mana venant d'une source neige (`snowMana`).
  const snow = (g: GameState): GameState => {
    g = structuredClone(mana(g, "p1", "CCCC"));
    g.players.p1!.snowMana = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 4 };
    return g;
  };
  const activate = (g: GameState, id: string, index: number) => resolveAll(act(snow(g), "p1", { type: "activateAbility", cardId: id, index }));

  it("devient Spirit Warrior 2/3, puis Angel 4/4 avec un marqueur vol, puis gagne deux marqueurs et la pioche", () => {
    let g = toMain(newTestGame(2));
    let spirit: string;
    [g, spirit] = put(g, "p1", real("Ascendant Spirit"));
    // Pas encore un Guerrier ni un Ange : les deux dernières capacités ne font rien.
    g = activate(g, spirit, 1);
    g = activate(g, spirit, 2);
    expect(g.cards[spirit]!.counters ?? {}).toEqual({});
    expect(creatureStats(g, g.cards[spirit]!)).toMatchObject({ power: 1, toughness: 1 });
    g = activate(g, spirit, 0);
    expect(stateOf(g, g.cards[spirit]!).subtypes).toEqual(expect.arrayContaining(["Spirit", "Warrior"]));
    expect(creatureStats(g, g.cards[spirit]!)).toMatchObject({ power: 2, toughness: 3 });
    g = activate(g, spirit, 1);
    expect(g.cards[spirit]!.counters?.flying).toBe(1);
    expect(stateOf(g, g.cards[spirit]!).subtypes).toEqual(expect.arrayContaining(["Angel"]));
    expect(creatureStats(g, g.cards[spirit]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[spirit]!, "Flying")).toBe(true);
    g = activate(g, spirit, 2);
    expect(creatureStats(g, g.cards[spirit]!)).toMatchObject({ power: 6, toughness: 6 });
    // Le texte donné reste après la fin du tour (sans durée).
    expect(JSON.stringify(g).includes("Whenever ~ deals combat damage to a player, draw a card.")).toBe(true);
  });
});

describe("Moritte of the Frost (707.9b)", () => {
  const castOn = (g: GameState, copied: string): [GameState, string] => {
    let moritte: string;
    [g, moritte] = inHand(g, "p1", real("Moritte of the Frost"));
    g = resolveAll(act(mana(g, "p1", "GUUCC"), "p1", { type: "castSpell", cardId: moritte }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: moritte, cardIds: [copied] }));
    return [g, moritte];
  };

  it("copie une créature : légendaire et neige en plus, deux marqueurs +1/+1 et changelin", () => {
    let g = toMain(newTestGame(2));
    let bear: string, moritte: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, moritte] = castOn(g, bear);
    const data = g.cardData[g.cards[moritte]!.cardId]!;
    expect(data.name).toBe("Ours");
    expect(data.typeLine).toMatch(/^Legendary Snow Creature — Beast$/);
    expect(g.cards[moritte]!.counters["+1/+1"]).toBe(2);
    expect(creatureStats(g, g.cards[moritte]!)).toEqual({ power: 4, toughness: 4 });
    expect(data.keywords).toContain("Changeling");
  });

  it("copie un artefact non-créature : légendaire et neige, sans marqueurs ni changelin", () => {
    let g = toMain(newTestGame(2));
    let rock: string, moritte: string;
    [g, rock] = put(g, "p1", fakeCard("Caillou", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, colors: [], oracleText: "{T}: Add {C}." }));
    [g, moritte] = castOn(g, rock);
    const data = g.cardData[g.cards[moritte]!.cardId]!;
    expect(data.typeLine).toBe("Legendary Snow Artifact");
    expect(g.cards[moritte]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(data.keywords).not.toContain("Changeling");
  });
});

describe("Draugr Necromancer (614.6, 601.2f)", () => {
  const KILL = fakeCard("Meurtre", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Destroy target creature." });
  const GREEN = creature("Ours vert", 2, 2, { manaCost: "{G}{G}" });
  const kill = (g: GameState, victim: string): GameState => {
    let k: string;
    [g, k] = inHand(g, "p1", KILL);
    return resolveAll(act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: k, targets: [{ kind: "card", id: victim }] }));
  };

  it("une créature adverse qui meurt est exilée avec un marqueur glace, et se lance avec du mana neige de n'importe quelle couleur", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", real("Draugr Necromancer"));
    [g, bear] = put(g, "p2", GREEN);
    g = kill(g, bear);
    expect(g.cards[bear]!.zone).toBe("exile");
    expect(g.cards[bear]!.counters.ice).toBe(1);
    // Du mana bleu qui ne vient pas d'une source neige ne paie pas {G}.
    g = mana(g, "p1", "UU");
    expect(() => act(g, "p1", { type: "castSpell", cardId: bear })).toThrow();
    g = structuredClone(g);
    g.players.p1!.snowMana = { W: 0, U: 2, B: 0, R: 0, G: 0, C: 0 };
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bear }));
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[bear]!.controllerId).toBe("p1");
  });

  it("ses propres créatures ne sont pas concernées", () => {
    let g = toMain(newTestGame(2));
    let mine: string;
    [g] = put(g, "p1", real("Draugr Necromancer"));
    [g, mine] = put(g, "p1", creature("Ours", 2, 2), 1);
    g = kill(g, mine);
    expect(g.cards[mine]!.zone).toBe("graveyard");
  });
});
