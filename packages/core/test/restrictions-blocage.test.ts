import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import type { GameAction } from "../src/actions.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}
function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const mk = (name: string, oracle: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: oracle, keywords: oracle.split(", ").filter((k) => !k.includes(" ") || /strike/.test(k)), ...extra });

/** Attaquant de p1 contre p2 ; le bloqueur de p2 essaie de bloquer. Renvoie l'erreur, ou null si le blocage passe. */
function tryBlock(attacker: CardData, blocker: CardData, setup?: (g: GameState) => GameState): string | null {
  let g = newTestGame(2);
  let a: string, b: string;
  [g, a] = put(g, "p1", attacker);
  [g, b] = put(g, "p2", blocker);
  if (setup) g = setup(g);
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  const r = applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] } });
  return r.ok ? null : r.error;
}

describe("Restrictions de blocage (509.1b)", () => {
  it("peur : seulement par des créatures noires ou des artefacts", () => {
    const fear = mk("Peureux", "Fear", { colors: ["B"] });
    expect(tryBlock(fear, mk("Vert", "", { colors: ["G"] }))).not.toBeNull();
    expect(tryBlock(fear, mk("Noir", "", { colors: ["B"] }))).toBeNull();
    expect(tryBlock(fear, mk("Golem", "", { typeLine: "Artifact Creature — Golem" }))).toBeNull();
  });

  it("intimidation : artefact ou couleur partagée", () => {
    const int = mk("Intimidant", "Intimidate", { colors: ["R", "W"] });
    expect(tryBlock(int, mk("Vert", "", { colors: ["G"] }))).not.toBeNull();
    expect(tryBlock(int, mk("Incolore", ""))).not.toBeNull();
    expect(tryBlock(int, mk("Blanc", "", { colors: ["W"] }))).toBeNull();
    expect(tryBlock(int, mk("Golem", "", { typeLine: "Artifact Creature — Golem" }))).toBeNull();
  });

  it("rôder : pas par une créature de plus grande force", () => {
    const sk = mk("Rôdeur", "Skulk", { power: "2" });
    expect(tryBlock(sk, mk("Gros", "", { power: "3" }))).not.toBeNull();
    expect(tryBlock(sk, mk("Egal", "", { power: "2" }))).toBeNull();
  });

  it("cavalerie : seulement par la cavalerie", () => {
    const h = mk("Cavalier", "Horsemanship");
    expect(tryBlock(h, mk("Simple", ""))).not.toBeNull();
    expect(tryBlock(h, mk("Autre cavalier", "Horsemanship"))).toBeNull();
  });

  it("ombre : bloquée seulement par l'ombre, et l'ombre ne bloque que l'ombre", () => {
    const sh = mk("Ombre", "Shadow");
    expect(tryBlock(sh, mk("Simple", ""))).not.toBeNull();
    expect(tryBlock(sh, mk("Ombre 2", "Shadow"))).toBeNull();
    expect(tryBlock(mk("Normal", ""), mk("Ombre 2", "Shadow"))).not.toBeNull();
  });

  it("marcheur de terrain : imblocable si le joueur attaqué contrôle un tel terrain", () => {
    const walker = mk("Marcheur", "Swampwalk");
    const swamp = (g: GameState) => put(g, "p2", fakeCard("Swamp", { typeLine: "Basic Land — Swamp" }))[0];
    expect(tryBlock(walker, mk("Bloqueur", ""), swamp)).not.toBeNull();
    const forest = (g: GameState) => put(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest" }))[0];
    expect(tryBlock(walker, mk("Bloqueur", ""), forest)).toBeNull();
  });

  it("protection : contre une couleur, contre les créatures, contre tout", () => {
    expect(tryBlock(mk("Pro-vert", "Protection from green"), mk("Vert", "", { colors: ["G"] }))).not.toBeNull();
    expect(tryBlock(mk("Pro-vert", "Protection from green"), mk("Rouge", "", { colors: ["R"] }))).toBeNull();
    expect(tryBlock(mk("Pro-créatures", "Protection from creatures"), mk("Simple", ""))).not.toBeNull();
    expect(tryBlock(mk("Pro-tout", "Protection from everything"), mk("Simple", ""))).not.toBeNull();
    expect(tryBlock(mk("Pro-ours", "Protection from Bears"), mk("Ours", ""))).not.toBeNull();
    expect(tryBlock(mk("Pro-mono", "Protection from monocolored"), mk("Rouge", "", { colors: ["R"] }))).not.toBeNull();
    expect(tryBlock(mk("Pro-mono", "Protection from monocolored"), mk("Rg", "", { colors: ["R", "G"] }))).toBeNull();
  });

  it("vol : toujours refusé sans vol ni portée", () => {
    const fly = mk("Volant", "Flying");
    expect(tryBlock(fly, mk("Sol", ""))).not.toBeNull();
    expect(tryBlock(fly, mk("Portée", "Reach"))).toBeNull();
  });

  it("un blocage illégal est refusé avec la raison, même si un autre bloqueur légal existe", () => {
    let g = newTestGame(2);
    let a: string, green: string;
    [g, a] = put(g, "p1", mk("Peureux", "Fear", { colors: ["B"] }));
    [g] = put(g, "p2", mk("Noir", "", { colors: ["B"] }));
    [g, green] = put(g, "p2", mk("Vert", "", { colors: ["G"] }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: green, attackerId: a }] })).toMatch(/peur/);
  });
});
