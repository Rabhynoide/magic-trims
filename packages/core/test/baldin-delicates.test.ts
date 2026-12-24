import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { canAttack, creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { modifyDamage } from "../src/statics.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// Textes Oracle exacts (bulk Scryfall du 11/12/2026) : cartes délicates du deck Baldin, Century Herdmaster.
const ORACLE: Record<string, Partial<CardData> & { typeLine: string; oracleText: string }> = {
  "Anti-Venom, Horrifying Healer": {
    typeLine: "Legendary Creature — Symbiote Hero",
    manaCost: "{W}{W}{W}{W}{W}",
    power: "5",
    toughness: "5",
    oracleText: "When Anti-Venom enters, if he was cast, return target creature card from your graveyard to the battlefield.\nIf damage would be dealt to Anti-Venom, prevent that damage and put that many +1/+1 counters on him.",
  },
  "Continue?": {
    typeLine: "Instant",
    manaCost: "{1}{W}",
    oracleText: "Choose up to four target creature cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield.",
  },
  "Rolling Stones": { typeLine: "Enchantment", manaCost: "{1}{W}", oracleText: "Wall creatures can attack as though they didn't have defender." },
};

const real = (name: string): CardData => fakeCard(name, ORACLE[name]!);

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const OPP = { controllerId: "p2", spell: false, combat: false } as const;
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });
const wall = () => fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "4", oracleText: "Defender", keywords: ["Defender"] });

/** Une créature du joueur, mise sur le champ puis détruite ce tour (dans le cimetière « depuis le champ de bataille »). */
function died(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = put(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}

describe("Deck Baldin : cartes délicates", () => {
  it("les trois cartes sont entièrement reconnues", () => {
    for (const name of Object.keys(ORACLE)) expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    // Même lecture pour « Creatures you control can attack as though they didn't have defender. »
    expect(cardSupport(fakeCard("Seigneur", { typeLine: "Enchantment", oracleText: "Creatures you control can attack as though they didn't have defender." })).level).toBe("full");
  });

  it("Anti-Venom lancé ramène une créature du cimetière ; mis en jeu sans être lancé, rien", () => {
    let g = toMain(newTestGame(2));
    let dead: string, venom: string;
    [g, dead] = died(g, "p1", bear());
    expect(g.cards[dead]!.zone).toBe("graveyard");
    // Sans être lancé : la capacité ne se déclenche pas (603.4, condition « if he was cast »).
    let g2: GameState;
    [g2] = put(g, "p1", real("Anti-Venom, Horrifying Healer"));
    g2 = resolveAll(g2);
    expect(g2.cards[dead]!.zone).toBe("graveyard");
    // Lancé : l'ours revient.
    [g, venom] = inHand(g, "p1", real("Anti-Venom, Horrifying Healer"));
    g = mana(g, "p1", "WWWWW");
    g = act(g, "p1", { type: "castSpell", cardId: venom });
    g = resolveAll(g);
    expect(g.cards[venom]!.zone).toBe("battlefield");
    expect(g.cards[dead]!.zone).toBe("battlefield");
  });

  it("Anti-Venom : les blessures qui lui seraient infligées deviennent autant de marqueurs +1/+1", () => {
    let g = toMain(newTestGame(2));
    let venom: string, other: string;
    [g, venom] = put(g, "p1", real("Anti-Venom, Horrifying Healer"));
    [g, other] = put(g, "p1", bear(), 1);
    expect(modifyDamage(g, OPP, { card: g.cards[venom]! }, 3)).toBe(0);
    expect(g.cards[venom]!.counters["+1/+1"]).toBe(3);
    expect(creatureStats(g, g.cards[venom]!)).toMatchObject({ power: 8, toughness: 8 });
    // Seulement lui : les autres créatures sont blessées normalement.
    expect(modifyDamage(g, OPP, { card: g.cards[other]! }, 2)).toBe(2);
    // Blessures qui ne peuvent pas être prévenues : infligées, et les marqueurs sont mis quand même (615.12 : les effets en plus ont lieu ; avis officiels de Sekki et Polukranos).
    g.damageUnpreventableTurn = true;
    expect(modifyDamage(g, OPP, { card: g.cards[venom]! }, 2)).toBe(2);
    expect(g.cards[venom]!.counters["+1/+1"]).toBe(5);
  });

  it("Continue? ramène jusqu'à quatre créatures mortes ce tour, pas celles d'un tour précédent", () => {
    let g = toMain(newTestGame(2));
    let old: string, a: string, b: string, spell: string;
    [g, old] = died(g, "p1", bear("Ancien"));
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = toMain(g);
    [g, a] = died(g, "p1", bear("A"));
    [g, b] = died(g, "p1", bear("B"));
    [g, spell] = inHand(g, "p1", real("Continue?"));
    g = mana(g, "p1", "WC");
    // L'ancienne créature n'est pas une cible légale (morte à un autre tour).
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: old }] } }).ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[old]!.zone).toBe("graveyard");
  });

  it("Rolling Stones : les Murs peuvent attaquer malgré le défenseur", () => {
    let g = toMain(newTestGame(2));
    let w: string;
    [g, w] = put(g, "p1", wall());
    expect(canAttack(g, g.cards[w]!)).toBe(false);
    [g] = put(g, "p1", real("Rolling Stones"), 1);
    expect(canAttack(g, g.cards[w]!)).toBe(true);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: w, defender: "p2" }] });
    expect(g.cards[w]!.tapped).toBe(true);
  });
});
