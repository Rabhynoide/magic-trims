import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import type { GameState, PlayerId } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { autoPassBanner } from "../src/auto-passage.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Trois joueurs qui s'arrêtent aux étapes clés (arrêts par défaut) ; Alice (p1) est en première phase principale. */
function game(step: GameState["turn"]["step"] = "main1"): GameState {
  const g = newTestGame(3, 42, true);
  g.turn.step = step;
  return g;
}

/** Donne au joueur un éphémère gratuit « 3 blessures à n'importe quelle cible » ; retourne son identifiant. */
function giveBolt(g: GameState, playerId: PlayerId, name = "Foudre"): string {
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...fakeCard(name, { typeLine: "Instant", manaCost: "", manaValue: 0, oracleText: `${name} deals 3 damage to any target.` }), id: g.cards[id]!.cardId };
  return id;
}

describe("Passages automatiques (touches 2, 5, 6, 0)", () => {
  it("6 pendant le tour d'un autre : ses arrêts sont ignorés jusqu'au tour suivant, sans rien changer pour les autres", () => {
    let g = game("main2");
    g = act(g, "p2", { type: "setAutoPass", mode: "turn" });
    g = act(g, "p1", { type: "passTurn" });
    // Bruno ne s'arrête pas à l'étape de fin ; Chloé, sans automatisme, garde son arrêt.
    expect(g.turn.step).toBe("end");
    expect(g.priority).toMatchObject({ playerId: "p3", pending: { type: "passTurn" } });
    g = act(g, "p3", { type: "passPriority" });
    // Nouveau tour : l'automatisme a pris fin.
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.players.p2!.autoPass).toBeUndefined();
  });

  it("6 passe aussi sur la pile, et s'arrête quand un sort vise le joueur", () => {
    let g = structuredClone(game());
    const boltA = giveBolt(g, "p1", "Foudre");
    const boltB = giveBolt(g, "p3", "Éclair");
    g = act(g, "p2", { type: "setAutoPass", mode: "turn" });
    // Un sort qui vise Chloé : Bruno passe pour lui.
    g = act(g, "p1", { type: "castSpell", cardId: boltA, targets: [{ kind: "player", id: "p3" }] });
    g = act(g, "p1", { type: "passPriority" });
    expect(g.priority!.playerId).toBe("p3");
    expect(g.priority!.passed).toEqual(expect.arrayContaining(["p1", "p2"]));
    // Chloé répond en visant Bruno : l'automatisme de Bruno s'arrête, il reçoit la priorité.
    g = act(g, "p3", { type: "castSpell", cardId: boltB, targets: [{ kind: "player", id: "p2" }] });
    g = act(g, "p3", { type: "passPriority" });
    g = act(g, "p1", { type: "passPriority" });
    expect(g.priority!.playerId).toBe("p2");
    expect(g.players.p2!.autoPass).toBeUndefined();
  });

  it("6 pour le joueur actif : il finit son tour, l'arbitre reprend après les étapes où les autres répondent", () => {
    let g = game();
    g = act(g, "p1", { type: "setAutoPass", mode: "turn" });
    // Bruno s'arrête au début du combat (arrêts par défaut).
    expect(g.turn.step).toBe("beginCombat");
    expect(g.priority!.playerId).toBe("p2");
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p3", { type: "passPriority" });
    // Le tour reprend tout seul jusqu'à la prochaine étape où quelqu'un répond.
    expect(["declareAttackers", "end"]).toContain(g.turn.step);
    for (let i = 0; i < 10 && g.priority && g.turn.activePlayerId === "p1"; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.players.p1!.autoPass).toBeUndefined();
  });

  it("6 pour le joueur actif qui doit défausser : il reprend la main au nettoyage", () => {
    let g = game();
    g = act(g, "p2", { type: "setPriorityStops", stops: [] });
    g = act(g, "p3", { type: "setPriorityStops", stops: [] });
    g = structuredClone(g);
    const extra = g.players.p1!.zones.library.shift()!;
    g.players.p1!.zones.hand.push(extra);
    g.cards[extra]!.zone = "hand";
    g = act(g, "p1", { type: "setAutoPass", mode: "turn" });
    expect(g.turn.step).toBe("cleanup");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.players.p1!.autoPass).toBeUndefined();
  });

  it("0 pour un autre joueur : il s'arrête à l'étape de fin même sans arrêt, et seulement là", () => {
    let g = game("main1");
    g = act(g, "p2", { type: "setPriorityStops", stops: [] });
    g = act(g, "p3", { type: "setPriorityStops", stops: [] });
    g = act(g, "p2", { type: "setAutoPass", mode: "endStep" });
    g = act(g, "p1", { type: "passTurn" });
    expect(g.turn.step).toBe("end");
    expect(g.priority).toMatchObject({ playerId: "p2", pending: { type: "passTurn" } });
    expect(g.players.p2!.autoPass).toBeUndefined();
  });

  it("0 pour le joueur actif : il avance jusqu'à son étape de fin", () => {
    let g = game("main1");
    g = act(g, "p2", { type: "setPriorityStops", stops: [] });
    g = act(g, "p3", { type: "setPriorityStops", stops: [] });
    g = act(g, "p1", { type: "setAutoPass", mode: "endStep" });
    expect(g.turn.step).toBe("end");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.players.p1!.autoPass).toBeUndefined();
  });

  it("2 : passe tant que personne n'ajoute rien à la pile, puis s'arrête pile vide", () => {
    let g = structuredClone(game());
    const bolt = giveBolt(g, "p1");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p3" }] });
    g = act(g, "p2", { type: "setAutoPass", mode: "response" });
    g = act(g, "p1", { type: "passPriority" });
    expect(g.priority!.playerId).toBe("p3");
    g = act(g, "p3", { type: "passPriority" });
    expect(g.stack).toEqual([]);
    expect(g.players.p2!.autoPass).toBeUndefined();
  });

  it("2 : un nouvel objet sur la pile arrête l'automatisme", () => {
    let g = structuredClone(game());
    const boltA = giveBolt(g, "p1", "Foudre");
    const boltB = giveBolt(g, "p3", "Éclair");
    g = act(g, "p1", { type: "castSpell", cardId: boltA, targets: [{ kind: "player", id: "p3" }] });
    g = act(g, "p2", { type: "setAutoPass", mode: "response" });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p3", { type: "castSpell", cardId: boltB, targets: [{ kind: "player", id: "p1" }] });
    g = act(g, "p3", { type: "passPriority" });
    g = act(g, "p1", { type: "passPriority" });
    expect(g.priority!.playerId).toBe("p2");
    expect(g.players.p2!.autoPass).toBeUndefined();
  });

  it("2 avec la priorité, pile vide : le joueur passe d'abord", () => {
    let g = game("upkeep");
    g = act(g, "p1", { type: "nextStep" });
    expect(g.priority!.playerId).toBe("p2");
    g = act(g, "p2", { type: "setAutoPass", mode: "response" });
    expect(g.priority!.playerId).toBe("p3");
    expect(g.players.p2!.autoPass).toBeUndefined();
  });

  it("5 annule l'automatisme en cours", () => {
    let g = game();
    g = act(g, "p2", { type: "setAutoPass", mode: "turn" });
    g = act(g, "p2", { type: "setAutoPass", mode: null });
    expect(g.players.p2!.autoPass).toBeUndefined();
    g = act(g, "p1", { type: "passTurn" });
    expect(g.priority!.playerId).toBe("p2");
  });

  it("le réglage est privé : seule la vue de son propriétaire le reçoit, avec ses arrêts", () => {
    let g = game();
    g = act(g, "p2", { type: "setAutoPass", mode: "turn" });
    expect(viewFor(g, "p2").players.p2!.autoPass).toMatchObject({ mode: "turn" });
    expect(viewFor(g, "p1").players.p2!.autoPass).toBeUndefined();
    expect(viewFor(g, "p1").players.p2!.priorityStops).toBeUndefined();
    // Rien au journal.
    expect(g.log[g.log.length - 1]!.message).not.toMatch(/automatique/i);
  });

  it("refuse un mode inconnu et pendant les mains de départ", () => {
    const g = game();
    expect(applyAction(g, { actorId: "p2", action: { type: "setAutoPass", mode: "tout" as never } })).toMatchObject({ ok: false });
    const opening = structuredClone(g);
    opening.players.p2!.handKept = false;
    expect(applyAction(opening, { actorId: "p2", action: { type: "setAutoPass", mode: "turn" } })).toMatchObject({ ok: false });
  });
});

describe("Bandeau de l'automatisme en cours", () => {
  it("dit l'automatisme du joueur et comment l'annuler, seulement dans sa vue", () => {
    let g = game();
    expect(autoPassBanner(viewFor(g, "p2"), "p2")).toBeNull();
    g = act(g, "p2", { type: "setAutoPass", mode: "turn" });
    expect(autoPassBanner(viewFor(g, "p2"), "p2")).toBe("Passe jusqu'à la fin du tour · 5 pour annuler");
    expect(autoPassBanner(viewFor(g, "p1"), "p2")).toBeNull();
  });
});
