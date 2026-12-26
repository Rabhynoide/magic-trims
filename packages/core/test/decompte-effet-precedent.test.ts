import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { parseActivatedLine } from "../src/activated.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function poser(oracleText: string, typeLine: string, extra: Partial<{ counters: Record<string, number> }> = {}) {
  let g = structuredClone(newTestGame(2, 7));
  const id = g.players["p1"]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...g.cardData[g.cards[id]!.cardId]!, ...fakeCard("Test", { typeLine, manaCost: "", oracleText }) } as never;
  g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
  g = structuredClone(g);
  const c = g.cards[id]!;
  c.tapped = false;
  c.summoningSick = false;
  c.counters = { ...extra.counters };
  return { g, id };
}

function resoudre(g: GameState): GameState {
  for (let i = 0; i < 8 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
}

describe("Décompte de l'effet précédent : marqueurs retirés en coût", () => {
  it("« Remove all … counters from ~ » : tous les marqueurs, leur nombre sert de quantité (Essence Bottle)", () => {
    const a = parseActivatedLine("{T}, Remove all elixir counters from ~: You gain 2 life for each elixir counter removed this way.", false)!;
    expect(a.cost.removeCounter).toEqual({ kind: "elixir", count: 0, all: true });
    expect(a.effects.unknown).toEqual([]);
    const { g, id } = poser("{T}, Remove all elixir counters from this artifact: You gain 2 life for each elixir counter removed this way.", "Artifact", { counters: { elixir: 4 } });
    const avant = g.players["p1"]!.life;
    const fin = resoudre(act(g, "p1", { type: "activateAbility", cardId: id, index: 0 }));
    expect(fin.cards[id]!.counters["elixir"] ?? 0).toBe(0);
    expect(fin.players["p1"]!.life).toBe(avant + 8);
  });

  it("Torture Chamber : les blessures valent le nombre de marqueurs retirés", () => {
    const a = parseActivatedLine("{1}, {T}, Remove all pain counters from ~: It deals damage to target creature equal to the number of pain counters removed this way.", false)!;
    expect(a.cost.removeCounter?.all).toBe(true);
    expect(a.effects.unknown).toEqual([]);
    expect(a.effects.effects[0]).toMatchObject({ type: "damage", amount: { q: { countersRemoved: true } } });
  });

  it("Painbringer et Corpseweft : cartes exilées du cimetière en coût", () => {
    for (const texte of [
      "{T}, Exile any number of cards from your graveyard: Target creature gets -X/-X until end of turn, where X is the number of cards exiled this way.",
      "{1}{B}, Exile one or more creature cards from your graveyard: Create a tapped X/X black Zombie Horror creature token, where X is twice the number of cards exiled this way.",
    ]) {
      const a = parseActivatedLine(texte, false)!;
      expect(a.cost.exileFromGraveyard?.countX).toBe(true);
      expect(a.effects.unknown).toEqual([]);
    }
    expect(cardSupport(fakeCard("Painbringer", { typeLine: "Creature — Human Wizard", oracleText: "{T}, Exile any number of cards from your graveyard: Target creature gets -X/-X until end of turn, where X is the number of cards exiled this way." })).level).toBe("full");
  });
});

describe("Décompte de l'effet précédent : cartes révélées de la main (Metalworker)", () => {
  it("révéler N artefacts de la main donne deux mana incolores par carte", () => {
    const texte = "{T}: Reveal any number of artifact cards in your hand. Add {C}{C} for each card revealed this way.";
    const a = parseActivatedLine(texte, false)!;
    expect(a.effects.unknown).toEqual([]);
    expect(a.cost.revealCards).toBeDefined();
    const { g: g0, id } = poser(texte, "Creature — Human Artificer");
    const g1 = structuredClone(g0);
    const main = g1.players["p1"]!.zones.hand.slice(0, 3);
    for (const [i, cid] of main.entries()) g1.cardData[g1.cards[cid]!.cardId] = { ...g1.cardData[g1.cards[cid]!.cardId]!, ...fakeCard(`Machine ${i}`, { typeLine: "Artifact", manaCost: "{1}", oracleText: "" }) } as never;
    const fin = act(g1, "p1", { type: "activateAbility", cardId: id, index: 0, x: 2, reveal: [main[0]!, main[1]!] });
    expect(fin.players["p1"]!.manaPool.C).toBe(4);
  });
});

describe("Décompte de l'effet précédent : cartes révélées (Parley, Madcap Experiment)", () => {
  function jouer(texte: string, dessus: { p1: string; p2: string }) {
    let g = structuredClone(newTestGame(2, 7));
    const id = g.players["p1"]!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...g.cardData[g.cards[id]!.cardId]!, ...fakeCard("Parley", { typeLine: "Sorcery", manaCost: "{0}", oracleText: texte }) } as never;
    for (const p of ["p1", "p2"] as const) {
      const top = g.players[p]!.zones.library[0]!;
      g.cardData[g.cards[top]!.cardId] = { ...g.cardData[g.cards[top]!.cardId]!, ...fakeCard(`Dessus ${p}`, { typeLine: dessus[p], manaCost: "", oracleText: "" }) } as never;
    }
    g.turn.step = "main1";
    g.turn.activePlayerId = "p1";
    const avant = g.players["p1"]!.life;
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [] });
    return { g: resoudre(g), avant };
  }

  it("« for each nonland card revealed this way » : seules les cartes non-terrain comptent", () => {
    const texte = "Each player reveals the top card of their library. You gain 2 life for each nonland card revealed this way.";
    expect(cardSupport(fakeCard("Parley", { typeLine: "Sorcery", oracleText: texte })).level).toBe("full");
    const a = jouer(texte, { p1: "Creature — Elf", p2: "Land" });
    expect(a.g.players["p1"]!.life).toBe(a.avant + 2);
    const b = jouer(texte, { p1: "Creature — Elf", p2: "Instant" });
    expect(b.g.players["p1"]!.life).toBe(b.avant + 4);
    const c = jouer(texte, { p1: "Land", p2: "Basic Land — Forest" });
    expect(c.g.players["p1"]!.life).toBe(c.avant);
  });

  it("Madcap Experiment : « the number of cards revealed this way » compte toujours les cartes révélées", () => {
    const m = cardSupport(fakeCard("Madcap Experiment", { typeLine: "Sorcery", oracleText: "Reveal cards from the top of your library until you reveal an artifact card. Put that card onto the battlefield and the rest on the bottom of your library in a random order. Madcap Experiment deals damage to you equal to the number of cards revealed this way." }));
    expect(m.level).toBe("full");
  });
});
