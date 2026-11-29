import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import type { GameAction } from "../src/actions.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn } from "./helpers.js";
import { parseSpellEffects } from "../src/effects.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}

/** Lance un sort sans coût et le laisse se résoudre. */
function castAndResolve(g: GameState, playerId: string, card: CardData, targets: { kind: "player"; id: string }[] = []): GameState {
  let id: string;
  [g, id] = inHand(g, playerId, card);
  g = act(g, playerId, { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}) });
  for (let i = 0; i < 10 && g.stack.length > 0; i++) {
    for (const p of g.turnOrder) {
      if (g.stack.length === 0) break;
      if (g.priority?.playerId === p || g.turn.activePlayerId === p || true) {
        const r = applyAction(g, { actorId: p, action: { type: "passPriority" } });
        if (r.ok) g = r.state;
      }
    }
  }
  expect(g.stack.length).toBe(0);
  return g;
}

const timeWarp = fakeCard("Time Warp", { typeLine: "Sorcery", manaCost: "", oracleText: "Target player takes an extra turn after this one." });
const relentless = fakeCard("Relentless Assault", { typeLine: "Sorcery", manaCost: "", oracleText: "After this main phase, there is an additional combat phase followed by an additional main phase." });

describe("Lecture des tours et phases supplémentaires", () => {
  it("lit les phrases de Time Warp, Nexus of Fate (première phrase) et Relentless Assault", () => {
    expect(parseSpellEffects("Take an extra turn after this one.", "Walk the Aeons").unknown).toEqual([]);
    expect(parseSpellEffects("Target player takes an extra turn after this one.", "Time Warp").effects[0]).toMatchObject({ type: "extraTurn" });
    expect(parseSpellEffects("After this main phase, there is an additional combat phase followed by an additional main phase.", "Relentless Assault").effects[0]).toEqual({
      type: "extraPhases",
      phases: ["combat", "main"],
      during: "main",
    });
  });
});

describe("Tours supplémentaires (500.7)", () => {
  it("le joueur ciblé rejoue après le tour, puis l'ordre normal reprend", () => {
    let g = newTestGame(3);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = castAndResolve(g, "p1", timeWarp, [{ kind: "player", id: "p1" }]);
    expect(g.extraTurns).toEqual(["p1"]);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p1");
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.extraTurns).toBeUndefined();
  });

  it("un tour supplémentaire pris par un autre joueur ne change pas l'ordre du tour", () => {
    let g = newTestGame(3);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = castAndResolve(g, "p1", timeWarp, [{ kind: "player", id: "p3" }]);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p3");
    g = endTurn(g, "p3");
    // Le tour normal suivant est celui de p2 (qui suit p1), pas de p1.
    expect(g.turn.activePlayerId).toBe("p2");
  });

  it("le dernier tour supplémentaire créé a lieu en premier", () => {
    let g = newTestGame(3);
    g = structuredClone(g);
    g.extraTurns = ["p2", "p3"];
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p3");
    g = endTurn(g, "p3");
    expect(g.turn.activePlayerId).toBe("p2");
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p2");
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p3");
  });
});

describe("Phases supplémentaires (500.8)", () => {
  it("combat puis phase principale supplémentaires, puis le combat normal reprend", () => {
    let g = newTestGame(3);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = castAndResolve(g, "p1", relentless);
    expect(g.turn.extraPhases).toEqual(["combat", "main"]);
    const seen: string[] = [];
    for (let i = 0; i < 20 && g.turn.step !== "end"; i++) {
      g = act(g, "p1", { type: "nextStep" });
      seen.push(g.turn.step);
    }
    // Combat supplémentaire (sans attaquant : on saute à la phase principale), puis le combat normal, puis la fin.
    expect(seen).toEqual(["beginCombat", "main2", "beginCombat", "main2", "end"]);
    expect(seen[seen.length - 1]).toBe("end");
    expect(g.turn.extraPhases).toBeUndefined();
    expect(g.turn.resumeStep).toBeUndefined();
  });

  it("sans phase principale en cours, l'effet « After this main phase » n'a pas lieu", () => {
    let g = newTestGame(3);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    // Un éphémère n'est pas disponible ici : on applique directement la fonction via un sort permis.
    const instant = fakeCard("Test Assault", { typeLine: "Instant", manaCost: "", oracleText: "After this main phase, there is an additional combat phase." });
    g = castAndResolve(g, "p1", instant);
    expect(g.turn.extraPhases).toBeUndefined();
  });
});

describe("Nettoyage avec déclencheur (514.3a)", () => {
  it("une capacité déclenchée au nettoyage donne la priorité puis une nouvelle étape de nettoyage", () => {
    let g = newTestGame(2);
    // On simule un événement survenu pendant le nettoyage en le posant en attente.
    g = structuredClone(g);
    const watcher = fakeCard("Watcher", { typeLine: "Enchantment", manaCost: "", oracleText: "Whenever you gain life, each opponent loses 1 life." });
    let id: string;
    [g, id] = inHand(g, "p1", watcher);
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = act(g, "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("cleanup");
    g = structuredClone(g);
    g.events = [{ type: "lifeGain", playerId: "p1", amount: 1 }];
    g = act(g, "p1", { type: "passTurn" });
    expect(g.turn.step).toBe("cleanup");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.stack.length).toBe(1);
    for (const p of ["p1", "p2"]) g = act(g, p, { type: "passPriority" });
    g = act(g, "p1", { type: "passTurn" });
    expect(g.turn.activePlayerId).toBe("p2");
  });
});
