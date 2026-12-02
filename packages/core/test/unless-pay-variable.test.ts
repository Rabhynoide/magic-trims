// « Counter target spell unless its controller pays … » à montant variable (Oppressive Will, Spell Rupture…) et « unless you pay N life » (texte Oracle exact).
import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";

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
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "W", delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", ...extra });
const legend = (name: string) => creature(name, { typeLine: "Legendary Creature — Human" });



const text = (name: string, typeLine: string, oracleText: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine, oracleText, manaCost: "", ...extra });

const OPPRESSIVE = text("Oppressive Will", "Instant", "Counter target spell unless its controller pays {1} for each card in your hand.");
const RUPTURE = text("Spell Rupture", "Instant", "Counter target spell unless its controller pays {X}, where X is the greatest power among creatures you control.");
const CHEAP = text("Rituel", "Sorcery", "You gain 1 life.");

/** p1 lance un sort ; p2 répond avec le contre donné. Retourne la partie en attente de la réponse de p1 (ou résolue). */
function counterSetup(counter: CardData, p2Hand = 3): { g: GameState; spell: string; cid: string } {
  let g = toMain(newTestGame(2));
  let spell: string, cid: string;
  [g, spell] = inHand(g, "p1", CHEAP, 0);
  [g, cid] = inHand(g, "p2", counter, 0);
  g = structuredClone(g);
  // La main de p2 : le contre plus de quoi atteindre la taille voulue.
  const hand = g.players.p2!.zones.hand;
  while (hand.length > p2Hand) hand.pop();
  g = act(g, "p1", { type: "castSpell", cardId: spell });
  g = act(g, "p1", { type: "passPriority" });
  g = act(g, "p2", { type: "castSpell", cardId: cid, targets: [{ kind: "card", id: spell }] });
  g = resolveAll(g);
  return { g, spell, cid };
}

describe("Contre « unless its controller pays » à montant variable", () => {
  it("les cartes sont entièrement gérées", () => {
    expect(cardSupport(OPPRESSIVE)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(RUPTURE)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(text("Spell Stutter", "Instant", "Counter target spell unless its controller pays {2} plus an additional {1} for each Faerie you control.")).level).toBe("full");
  });

  it("Oppressive Will : le coût vaut {1} par carte de la main du lanceur du contre, payé ou refusé", () => {
    // Main de p2 après avoir lancé le contre : 2 cartes → {2}.
    let { g, spell, cid } = counterSetup(OPPRESSIVE, 3);
    const life = g.players.p1!.life;
    const choice = g.cards[cid]!.cardChoice!;
    expect(choice.payMana).toBe("{2}");
    expect(choice.playerId).toBe("p1");
    // Payer : le sort n'est pas contré.
    let paid = mana(g, "p1", "GG");
    paid = act(paid, "p1", { type: "chooseCards", cardId: cid, cardIds: [cid] });
    paid = resolveAll(paid);
    expect(paid.players.p1!.life).toBe(life + 1);
    // Refuser : le sort est contré (pas de vie gagnée).
    g = act(g, "p1", { type: "chooseCards", cardId: cid, cardIds: [] });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life);
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("une main vide donne un coût nul : le sort n'est pas contré", () => {
    const { g } = counterSetup(OPPRESSIVE, 1);
    expect(g.players.p1!.life).toBe(41);
  });

  it("Spell Rupture : {X} = la plus grande force parmi les créatures du contrôleur du contre", () => {
    let g = toMain(newTestGame(2));
    let spell: string, cid: string;
    [g] = put(g, "p2", creature("Grosse", { power: "5", toughness: "5" }), 1);
    [g, spell] = inHand(g, "p1", CHEAP, 0);
    [g, cid] = inHand(g, "p2", RUPTURE, 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: cid, targets: [{ kind: "card", id: spell }] });
    g = resolveAll(g);
    expect(g.cards[cid]!.cardChoice!.payMana).toBe("{5}");
  });
});

const SANGROPHAGE = text("Sangrophage", "Creature — Vampire", "At the beginning of your upkeep, tap this creature unless you pay 2 life.", { power: "4", toughness: "3" });

describe("« … unless you pay N life »", () => {
  it("Sangrophage est entièrement gérée", () => {
    expect(cardSupport(SANGROPHAGE).level).toBe("full");
  });

  it("Sangrophage : payer 2 PV la laisse dégagée, refuser l'engage", () => {
    for (const pay of [true, false]) {
      let g = toMain(newTestGame(2));
      let c: string;
      [g, c] = put(g, "p1", SANGROPHAGE);
      g = endTurn(g, "p1");
      g = endTurn(g, "p2");
      g = resolveAll(g);
      const ability = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision)!;
      expect(ability).toBeDefined();
      const life = g.players.p1!.life;
      g = act(g, "p1", { type: "decideOptional", cardId: ability.instanceId, accept: pay });
      g = resolveAll(g);
      expect(g.cards[c]!.tapped, `payé : ${pay}`).toBe(!pay);
      expect(g.players.p1!.life).toBe(pay ? life - 2 : life);
    }
  });
});
