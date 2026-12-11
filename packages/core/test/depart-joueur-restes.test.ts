import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { turnDriverId } from "../src/modes.js";
import { giveControl, moveCardTo } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { real } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 800.4b, 800.4g, 800.4i, 800.4j : restes du départ d'un joueur (lot G de #231).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refused(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("action acceptée");
  return r.error;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.stack.some((id) => g.cards[id]!.cardChoice); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const messages = (g: GameState) => g.log.map((e) => e.message);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

const bear = fakeCard("Their Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const watcher = fakeCard("Dusk Watcher", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, oracleText: "At the beginning of each opponent's end step, you gain 1 life." });
const lantern = fakeCard("Dusk Lantern", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, oracleText: "At the beginning of each end step, you gain 1 life." });
const muster = fakeCard("Common Muster", { typeLine: "Sorcery", manaCost: "{W}", manaValue: 1, colors: ["W"], oracleText: "Each player creates a 1/1 white Soldier creature token." });
const fiction = real("Fact or Fiction");
const purge = fakeCard("Common Purge", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Each player discards a card." });
const leak = fakeCard("Mana Leak", { typeLine: "Instant", manaCost: "{1}{U}", manaValue: 2, colors: ["U"], oracleText: "Counter target spell unless its controller pays {3}." });
const shock = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Shock deals 2 damage to any target." });

describe("800.4 : restes du départ d'un joueur", () => {
  it("les cartes de test sont gérées", () => {
    for (const c of [lantern, muster, fiction, purge, shock, leak]) expect(cardSupport(c).level).toBe("full");
  });

  it("800.4j : le tour du joueur parti continue sans lui ; le suivant le fait avancer et les capacités « each end step » se déclenchent", () => {
    let g = toMain(newTestGame(3));
    let lamp: string;
    [g, lamp] = put(g, "p2", lantern);
    void lamp;
    g = act(g, "p1", { type: "concede" });
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.turn.step).toBe("main1");
    expect(turnDriverId(g)).toBe("p2");
    expect(messages(g)).toContain("Le tour de Alice continue sans joueur actif : Bruno reçoit la priorité à sa place (800.4j).");
    expect(refused(g, "p3", { type: "nextStep" })).toBe("Ce n'est pas ton tour.");
    const life = g.players.p2!.life;
    // Jusqu'à l'étape de fin : la capacité de Bruno se déclenche pendant le tour d'Alice.
    g = act(g, "p2", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(life + 1);
    expect(g.turn.activePlayerId).toBe("p1");
    // Fin du tour : le tour suivant est celui de Bruno (800.4k : Alice n'en commence plus).
    for (let i = 0; i < 10 && g.turn.activePlayerId === "p1"; i++) {
      g = g.stack.length > 0 ? resolveAll(g) : act(g, g.priority?.playerId ?? "p2", g.priority ? { type: "passPriority" } : { type: "passTurn" });
    }
    expect(g.turn.activePlayerId).toBe("p2");
  });

  it("800.4j : « each opponent's end step » ne se déclenche pas pendant le tour d'un joueur parti", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p2", watcher);
    g = act(g, "p1", { type: "concede" });
    const life = g.players.p2!.life;
    g = act(g, "p2", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(life);
  });

  it("800.4j : le joueur qui reçoit la priorité à la place du joueur actif ne peut pas jouer de rituel", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHand(g, "p2", muster);
    g = mana(g, "p2", "W");
    g = act(g, "p1", { type: "concede" });
    expect(applyAction(g, { actorId: "p2", action: { type: "castSpell", cardId: spell } }).ok).toBe(false);
  });

  it("800.4b, 800.4d : aucun jeton n'est créé pour un joueur parti", () => {
    let g = toMain(newTestGame(3));
    g = act(g, "p3", { type: "concede" });
    let spell: string;
    [g, spell] = inHand(g, "p1", muster);
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const tokens = (p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length;
    expect(tokens("p1")).toBe(1);
    expect(tokens("p2")).toBe(1);
    expect(tokens("p3")).toBe(0);
    expect(Object.values(g.cards).some((c) => c.isToken && c.ownerId === "p3")).toBe(false);
  });

  it("800.4b : un objet ne passe pas sous le contrôle d'un joueur parti, ni n'arrive sous son contrôle", () => {
    let g = toMain(newTestGame(3));
    let b: string;
    [g, b] = put(g, "p2", bear);
    let gy: string;
    [g, gy] = inHand(g, "p2", bear, 1);
    g = act(g, "p2", { type: "moveCard", cardId: gy, to: "graveyard", force: true });
    g = act(g, "p3", { type: "concede" });
    g = structuredClone(g);
    giveControl(g, g.cards[b]!, "p3");
    expect(g.cards[b]!.controllerId).toBe("p2");
    expect(g.players.p2!.zones.battlefield).toContain(b);
    moveCardTo(g, gy, "battlefield", "top", { controllerId: "p3" });
    expect(g.cards[gy]!.zone).toBe("graveyard");
    expect(messages(g).at(-1)).toBe("Their Bear reste au cimetière : Chloé a quitté la partie (800.4b).");
  });

  it("800.4g : l'adversaire qui devait séparer les tas est parti ; le lanceur choisit un autre adversaire pour le faire", () => {
    let g = toMain(newTestGame(4));
    let spell: string;
    [g, spell] = inHand(g, "p1", fiction);
    g = mana(g, "p1", "UUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // Trois adversaires : Alice choisit Bruno, qui doit séparer les tas.
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: ["joueur:p2"] });
    expect(g.cards[spell]!.cardChoice).toMatchObject({ kind: "pilesSplit", playerId: "p2" });
    const revealed = g.cards[spell]!.cardChoice!.options;
    g = act(g, "p2", { type: "concede" });
    // 800.4g : Alice choisit parmi les autres adversaires (Chloé, David) qui sépare les tas à la place de Bruno.
    expect(g.cards[spell]!.cardChoice).toMatchObject({ playerId: "p1", options: ["joueur:p3", "joueur:p4"] });
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: ["joueur:p4"] });
    expect(g.cards[spell]!.cardChoice).toMatchObject({ kind: "pilesSplit", playerId: "p4", options: revealed });
    g = act(g, "p4", { type: "chooseCards", cardId: spell, cardIds: revealed.slice(0, 2) });
    expect(g.cards[spell]!.cardChoice).toMatchObject({ playerId: "p1" });
  });

  it("800.4g : un seul autre adversaire en lice : il fait le choix sans question", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHand(g, "p1", fiction);
    g = mana(g, "p1", "UUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: ["joueur:p2"] });
    g = act(g, "p2", { type: "concede" });
    expect(g.cards[spell]!.cardChoice).toMatchObject({ kind: "pilesSplit", playerId: "p3" });
    expect(messages(g)).toContain("Bruno a quitté la partie : Chloé fait son choix pour Fact or Fiction (800.4g).");
  });

  it("800.4a : le choix d'un joueur parti qui ne portait que sur sa main n'a plus d'objet ; les autres joueurs se défaussent quand même", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHand(g, "p1", purge);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // Ordre APNAP : Alice, puis Bruno, puis Chloé.
    const h1 = g.players.p1!.zones.hand[0]!;
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [h1] });
    expect(g.cards[spell]!.cardChoice).toMatchObject({ playerId: "p2" });
    const hand3 = g.players.p3!.zones.hand.length;
    g = act(g, "p2", { type: "concede" });
    expect(messages(g)).toContain("Bruno a quitté la partie : son choix pour Common Purge n'a plus d'objet (800.4a).");
    expect(g.cards[spell]!.cardChoice).toMatchObject({ playerId: "p3" });
    g = act(g, "p3", { type: "chooseCards", cardId: spell, cardIds: [g.players.p3!.zones.hand[0]!] });
    expect(g.players.p3!.zones.hand).toHaveLength(hand3 - 1);
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("800.4f : le joueur parti ne paie pas le coût qu'on lui demandait ; la partie ne reste pas bloquée", () => {
    let g = toMain(newTestGame(3));
    let s1: string, s2: string, counter: string;
    [g, s1] = inHand(g, "p1", shock);
    [g, s2] = inHand(g, "p2", shock);
    [g, counter] = inHand(g, "p1", leak, 1);
    g = mana(g, "p1", "RUU");
    g = mana(g, "p2", "R");
    g = act(g, "p1", { type: "castSpell", cardId: s1, targets: [{ kind: "player", id: "p3" }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: s2, targets: [{ kind: "player", id: "p3" }] });
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p3", { type: "passPriority" });
    g = act(g, "p1", { type: "castSpell", cardId: counter, targets: [{ kind: "card", id: s2 }] });
    g = resolveAll(g);
    expect(g.cards[counter]!.cardChoice).toMatchObject({ playerId: "p2", payMana: "{3}" });
    g = act(g, "p2", { type: "concede" });
    expect(messages(g)).toContain("Bruno a quitté la partie : le coût de Mana Leak n'est pas payé (800.4f).");
    expect(g.cards[counter]!.zone).toBe("graveyard");
    expect(g.stack.some((id) => g.cards[id]!.cardChoice)).toBe(false);
  });

  it("800.4i : les sorts lancés par un joueur parti comptent encore pour « last turn » (loups-garous)", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHand(g, "p1", shock);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "concede" });
    g = act(g, "p2", { type: "passTurn" });
    for (let i = 0; i < 10 && g.turn.activePlayerId === "p1"; i++) g = g.stack.length > 0 ? resolveAll(g) : act(g, "p2", { type: "passTurn" });
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.lastTurnSpells).toMatchObject({ total: 1 });
  });
});
