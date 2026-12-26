import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function resoudre(g: GameState): GameState {
  for (let i = 0; i < 8 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
}

/** Un sort gratuit dans la main de p1, `main` autres cartes dans sa main, `creatures` créatures chez p2 ; le sort est lancé et résolu. */
function lancer(texte: string, opts: { main: number; creatures?: number; typesMain?: string[]; types?: string; cible?: boolean }) {
  let g = structuredClone(newTestGame(2, 7));
  const hand = [...g.players["p1"]!.zones.hand];
  const id = hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...g.cardData[g.cards[id]!.cardId]!, ...fakeCard("Sort", { typeLine: opts.types ?? "Sorcery", manaCost: "{0}", oracleText: texte }) } as never;
  for (const [i, cid] of hand.slice(1).entries()) {
    if (i >= opts.main) g = act(g, "p1", { type: "moveCard", cardId: cid, to: "library", force: true });
    else g.cardData[g.cards[cid]!.cardId] = { ...g.cardData[g.cards[cid]!.cardId]!, ...fakeCard(`Carte ${i}`, { typeLine: opts.typesMain?.[i] ?? "Instant", manaCost: "{1}", oracleText: "" }) } as never;
  }
  for (const cid of g.players["p2"]!.zones.hand.slice(0, opts.creatures ?? 0)) {
    g.cardData[g.cards[cid]!.cardId] = { ...g.cardData[g.cards[cid]!.cardId]!, ...fakeCard("Victime", { typeLine: "Creature — Bear", manaCost: "{1}", oracleText: "" }) } as never;
    g = act(g, "p2", { type: "moveCard", cardId: cid, to: "battlefield", force: true });
  }
  for (const cid of [...g.players["p2"]!.zones.hand]) g = act(g, "p2", { type: "moveCard", cardId: cid, to: "library", force: true });
  g = structuredClone(g);
  g.turn.step = "main1";
  g.turn.activePlayerId = "p1";
  g = act(g, "p1", { type: "castSpell", cardId: id, targets: [] });
  return resoudre(g);
}

const creatures = (g: GameState, p: string) => g.players[p]!.zones.battlefield.filter((c) => /Creature/.test(g.cardData[g.cards[c]!.cardId]!.typeLine)).length;

describe("« exiled / discarded / sacrificed this way » : sacrifice pour chaque carte défaussée (Malfegor)", () => {
  const texte = "Discard your hand. Each opponent sacrifices a creature of their choice for each card discarded this way.";
  it("est lu en entier", () => {
    expect(cardSupport(fakeCard("Malfegor", { typeLine: "Sorcery", oracleText: texte })).level).toBe("full");
  });
  it("autant de sacrifices que de cartes défaussées (limité aux créatures de l'adversaire)", () => {
    const g = lancer(texte, { main: 2, creatures: 2 });
    expect(creatures(g, "p2")).toBe(0);
  });
  it("une main vide : aucun sacrifice", () => {
    const g = lancer(texte, { main: 0, creatures: 2 });
    expect(creatures(g, "p2")).toBe(2);
  });
});

describe("« exiled / discarded / sacrificed this way » : « If you discarded a card this way » (Fanatic of the Harrowing)", () => {
  const texte = "Each player discards a card. If you discarded a card this way, draw a card.";
  it("est lu en entier", () => {
    expect(cardSupport(fakeCard("Fanatic", { typeLine: "Sorcery", oracleText: texte })).level).toBe("full");
  });
  it("pioche seulement si le lanceur a défaussé lui-même", () => {
    const avec = lancer(texte, { main: 1 });
    const sans = lancer(texte, { main: 0 });
    // Avec des cartes en main : défausse 1, pioche 1 ; sans carte : rien à défausser, donc rien à piocher.
    expect(avec.players["p1"]!.zones.hand.length).toBe(1);
    expect(sans.players["p1"]!.zones.hand.length).toBe(0);
  });
});

describe("« exiled / discarded / sacrificed this way » : défausse d'un type, couleur, « at least one »", () => {
  it("Mind Maggots : « discard any number of creature cards » (seules les créatures sont proposées)", () => {
    const t = "When this creature enters, discard any number of creature cards. For each card discarded this way, put two +1/+1 counters on this creature.";
    expect(cardSupport(fakeCard("Mind Maggots", { typeLine: "Creature — Insect", oracleText: t })).level).toBe("full");
  });
  it("Culmination of Studies : « for each blue card exiled this way »", () => {
    const t = "Exile the top X cards of your library. For each land card exiled this way, create a Treasure token. For each blue card exiled this way, draw a card. For each red card exiled this way, Culmination of Studies deals 1 damage to each opponent.";
    expect(cardSupport(fakeCard("Culmination of Studies", { typeLine: "Sorcery", oracleText: t })).level).toBe("full");
  });
  it("Soul-Shackled Zombie : « If at least one creature card was exiled this way, … »", () => {
    const t = "When this creature enters, exile up to two target cards from a single graveyard. If at least one creature card was exiled this way, each opponent loses 2 life and you gain 2 life.";
    expect(cardSupport(fakeCard("Soul-Shackled Zombie", { typeLine: "Creature — Zombie", oracleText: t })).level).toBe("full");
  });
  it("Forget : « draws as many cards as they discarded this way »", () => {
    const t = "Target player discards two cards, then draws as many cards as they discarded this way. Exile ~.";
    expect(cardSupport(fakeCard("Forget", { typeLine: "Sorcery", oracleText: t })).level).toBe("full");
  });
});

describe("« exiled / discarded / sacrificed this way » : « If you sacrificed a creature this way »", () => {
  it("Garruk et Gowron : un permanent sacrifié par le joueur lui-même", () => {
    const g = "Each player sacrifices a creature of their choice. If you sacrificed a creature this way, create a 4/4 green Beast creature token with trample.";
    expect(cardSupport(fakeCard("Garruk", { typeLine: "Sorcery", oracleText: g })).level).toBe("full");
    const w = "Sacrifice another creature: ~ gains trample until end of turn. If you sacrificed a Klingon this way, you draw a card and lose 1 life.";
    expect(cardSupport(fakeCard("Gowron", { typeLine: "Creature — Klingon", oracleText: w })).level).toBe("full");
  });
});
