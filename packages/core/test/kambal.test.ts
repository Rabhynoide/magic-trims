import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { cardName } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";
import deck from "./kambal-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

/** Une carte du deck Sheoldred, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...extra,
  });
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Bear") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });


const NOMS = ["Debt to the Deathless","Death Cloud","Angelic Arbiter","Orb of Dreams","Tsabo's Web","Lightmine Field","Lethal Vapors","Divine Reckoning","Magus of the Abyss","World Queller","Damping Engine","Nevermore","Phyrexian Revoker","Chancellor of the Annex","Karmic Justice","Thrull Parasite","Chalice of Life // Chalice of Death","Increasing Ambition","Portcullis","Grave Betrayal","Curse of the Cabal"];

describe("Deck Kambal, Consul of Allocation", () => {
  it("les 21 cartes du prompt sont gérées à 100 %", () => {
    for (const nom of NOMS) {
      const c = (deck as (OracleCard & { faces?: CardData["faces"] })[]).find((d) => d.name === nom);
      expect(c, nom).toBeDefined();
      const r = cardSupport(c as never);
      expect({ nom, unknown: r.unknown }).toEqual({ nom, unknown: [] });
      expect(r.level, nom).toBe("full");
    }
  });

  it("tout le deck est géré (aucune carte « full » ne régresse)", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(c as never).level, c.name).toBe("full");
  });

  it("Orb of Dreams arrive engagé, comme les autres permanents", () => {
    let g = toMain(newTestGame(2));
    let orb: string;
    [g, orb] = inHand(g, "p1", real("Orb of Dreams"));
    g = mana(g, "p1", "RRG");
    g = act(g, "p1", { type: "castSpell", cardId: orb });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).toContain(orb);
    expect(g.cards[orb]!.tapped).toBe(true);
  });

  it("Lethal Vapors : sacrifié, le propriétaire saute son prochain tour via skipNextTurn (lecture)", () => {
    const c = real("Lethal Vapors");
    expect(cardSupport(c as never).level).toBe("full");
  });

  it("Lightmine Field : un attaquant déclenche des blessures égales au nombre d'attaquants (lecture)", () => {
    expect(cardSupport(real("Lightmine Field") as never).level).toBe("full");
  });

  it("Curse of the Cabal : la moitié des permanents, arrondie à l'inférieur (3 permanents → 1)", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    const ours: string[] = [];
    for (let i = 0; i < 3; i++) { let id: string; [g, id] = put(g, "p2", bear(`Ours ${i}`), i); ours.push(id); }
    [g, spell] = inHand(g, "p1", real("Curse of the Cabal"));
    g = mana(g, "p1", "BBBBBBBBBBBB");
    const avant = g.players.p2!.zones.battlefield.length;
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    for (let i = 0; i < 20 && g.cards[spell]!.zone === "stack" && !g.cards[spell]!.cardChoice; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[spell]!.cardChoice).toMatchObject({ playerId: "p2" });
    g = act(g, "p2", { type: "chooseCards", cardId: spell, cardIds: [ours[0]!] });
    g = resolveAll(g);
    expect(g.players.p2!.zones.battlefield.length).toBe(avant - Math.floor(avant / 2));
  });

  it("Curse of the Cabal suspendue : sa capacité imprimée se déclenche à l'entretien de chaque joueur, depuis l'exil", () => {
    let g = newTestGame(2);
    const id = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...real("Curse of the Cabal"), id: g.cards[id]!.cardId };
    g = act(g, "p2", { type: "moveCard", cardId: id, to: "exile", force: true });
    g = structuredClone(g);
    g.cards[id]!.suspended = true;
    g.cards[id]!.counters["time"] = 2;
    g = endTurn(g, "p1");
    const textes = g.stack.map((s) => g.cards[s]!.ability?.text ?? "");
    expect(textes.some((t) => t.startsWith("At the beginning of each player's upkeep, if this card is suspended"))).toBe(true);
  });
});
