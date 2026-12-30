import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import cartes from "./jetons-attaquants-oracle.json" with { type: "json" };

// #1198 : une créature qui arrive attaquante peut viser un planeswalker ou une bataille (508.4), au choix de son contrôleur.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const brimaz = (): CardData => {
  const c = cartes.find((x) => x.name === "Brimaz, King of Oreskos")!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, power: "3", toughness: "4" });
};

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && !g.replacementChoice && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

/** Brimaz (p1) attaque `cible` ; p2 contrôle un planeswalker et protège une bataille de p1. */
function attaque(vers: "joueur" | "planeswalker", joueurs = 2): { g: GameState; pw: string; bataille: string } {
  let g = act(newTestGame(joueurs, 4), "p1", { type: "nextStep", to: "main1" });
  let roi: string, pw: string, bataille: string;
  [g, roi] = put(g, "p1", brimaz());
  [g, pw] = put(g, "p2", fakeCard("Sage", { typeLine: "Legendary Planeswalker — Sage", oracleText: "+1: You gain 1 life.", loyalty: "5" }));
  [g, bataille] = put(g, "p1", fakeCard("Siège", { typeLine: "Battle — Siege", oracleText: "", defense: "4" }));
  g = structuredClone(g);
  g.cards[bataille]!.protectorId = "p2";
  g.cards[pw]!.counters.loyalty = 5;
  g.cards[bataille]!.counters.defense = 4;
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: roi, defender: "p2", ...(vers === "planeswalker" ? { permanent: pw } : {}) }] });
  return { g: resolveAll(g), pw, bataille };
}

const jeton = (g: GameState) => g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => c.isToken)!.instanceId;

describe("Créature arrivant attaquante : joueur, planeswalker ou bataille (508.4, #1198)", () => {
  it("à deux joueurs, le choix est posé dès qu'il y a un planeswalker ou une bataille à attaquer", () => {
    const { g, pw, bataille } = attaque("joueur");
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice?.options.map((o) => o.id).sort()).toEqual(["p2", pw, bataille].sort());
    expect(g.replacementChoice?.recommended).toBe("p2");
  });

  it("elle attaque le planeswalker choisi, et `attackers` garde son contrôleur", () => {
    const { g: avant, pw } = attaque("joueur");
    const g = act(avant, "p1", { type: "chooseReplacement", optionId: pw });
    expect(g.combat!.attackers[jeton(g)]).toBe("p2");
    expect(g.combat!.attackTargets?.[jeton(g)]).toBe(pw);
  });

  it("elle attaque la bataille choisie, défendue par son protecteur", () => {
    const { g: avant, bataille } = attaque("joueur");
    const g = act(avant, "p1", { type: "chooseReplacement", optionId: bataille });
    expect(g.combat!.attackers[jeton(g)]).toBe("p2");
    expect(g.combat!.attackTargets?.[jeton(g)]).toBe(bataille);
  });

  it("proposé par défaut (bots) : ce qu'attaque la source", () => {
    const { g, pw } = attaque("planeswalker");
    expect(g.replacementChoice?.recommended).toBe(pw);
  });

  it("à quatre joueurs, tous les adversaires et leurs permanents sont proposés", () => {
    const { g, pw, bataille } = attaque("joueur", 4);
    expect(g.replacementChoice?.options.map((o) => o.id).sort()).toEqual(["p2", "p3", "p4", pw, bataille].sort());
  });
});
