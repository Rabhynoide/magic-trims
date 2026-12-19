// Atraxa, Praetors' Voice, cartes délicates (texte Oracle exact) : Might of Old Krosa (Addendum « … instead »),
// Bring the Ending (Corrupted : contresort sans paiement possible), Ixhel, Scion of Atraxa (Corrupted : chaque adversaire
// qui a trois marqueurs poison ou plus exile le dessus de sa bibliothèque face cachée, jouable par le contrôleur d'Ixhel).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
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
  g = structuredClone(g);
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
const poison = (g: GameState, playerId: string, delta: number) => act(g, playerId, { type: "adjustPoison", playerId, delta });

const MIGHT = fakeCard("Might of Old Krosa", {
  typeLine: "Instant",
  manaCost: "{G}",
  oracleText: "Target creature gets +2/+2 until end of turn. If you cast this spell during your main phase, that creature gets +4/+4 until end of turn instead.",
});
const BRING = fakeCard("Bring the Ending", {
  typeLine: "Instant",
  manaCost: "{1}{U}",
  oracleText: "Counter target spell unless its controller pays {2}.\nCorrupted — Counter that spell instead if its controller has three or more poison counters.",
});
const IXHEL = fakeCard("Ixhel, Scion of Atraxa", {
  typeLine: "Legendary Creature — Phyrexian Angel",
  manaCost: "{1}{W}{B}{G}",
  power: "2",
  toughness: "5",
  oracleText:
    "Flying, vigilance, toxic 2\nCorrupted — At the beginning of your end step, each opponent who has three or more poison counters exiles the top card of their library face down. You may look at and play those cards for as long as they remain exiled, and you may spend mana as though it were mana of any color to cast those spells.",
});
const BEAR = fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" });
const RITUAL = fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "", oracleText: "You gain 1 life." });

describe("Might of Old Krosa (Addendum « … instead »)", () => {
  it("est entièrement gérée : +2/+2 hors de la phase principale, +4/+4 à la place pendant", () => {
    expect(cardSupport(MIGHT)).toEqual({ level: "full", unknown: [] });
    const fx = parseSpellEffects(MIGHT.oracleText, MIGHT.name).effects;
    expect(fx).toMatchObject([
      { type: "pumpTarget", power: 2, toughness: 2, ifNotMainPhase: true },
      { type: "pumpTarget", power: 4, toughness: 4, ifMainPhase: true },
    ]);
  });

  it("lancée pendant sa phase principale : seulement +4/+4", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let bear: string, might: string;
    [g, bear] = put(g, "p1", BEAR, 0);
    [g, might] = inHand(g, "p1", MIGHT, 0);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: might, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 6, toughness: 6 });
  });

  it("lancée hors de la phase principale (tour adverse) : seulement +2/+2", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let bear: string, might: string;
    [g, bear] = put(g, "p2", BEAR, 0);
    [g, might] = inHand(g, "p2", MIGHT, 0);
    g = mana(g, "p2", "G");
    // p1 lance un rituel ; p2 répond avec Might of Old Krosa pendant la phase principale de p1 (pas la sienne).
    let spell: string;
    [g, spell] = inHand(g, "p1", RITUAL, 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: might, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 4, toughness: 4 });
  });
});

describe("Bring the Ending (Corrupted)", () => {
  function setup(poisonCounters: number): { g: GameState; spell: string; cid: string } {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    if (poisonCounters) g = poison(g, "p1", poisonCounters);
    let spell: string, cid: string;
    [g, spell] = inHand(g, "p1", RITUAL, 0);
    [g, cid] = inHand(g, "p2", BRING, 0);
    g = mana(g, "p2", "UU");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: cid, targets: [{ kind: "card", id: spell }] });
    return { g: resolveAll(g), spell, cid };
  }

  it("est entièrement gérée", () => {
    expect(cardSupport(BRING)).toEqual({ level: "full", unknown: [] });
  });

  it("sans poison : le contrôleur du sort peut payer {2}", () => {
    let { g, cid } = setup(0);
    expect(g.cards[cid]!.cardChoice?.payMana).toBe("{2}");
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "chooseCards", cardId: cid, cardIds: [cid] });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(41);
  });

  it("avec deux marqueurs poison : toujours le choix de payer", () => {
    const { g, cid } = setup(2);
    expect(g.cards[cid]!.cardChoice?.payMana).toBe("{2}");
  });

  it("avec trois marqueurs poison : contré sans paiement possible", () => {
    const { g, spell } = setup(3);
    expect(g.stack).toHaveLength(0);
    expect(g.cards[spell]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(40);
  });
});

describe("Ixhel, Scion of Atraxa (Corrupted)", () => {
  it("le déclencheur de fin de tour est lu (sujet « each opponent who has three or more poison counters »)", () => {
    const unknown = cardSupport(IXHEL).unknown;
    expect(unknown.filter((l) => /Corrupted/.test(l))).toEqual([]);
    expect(parseSpellEffects("Each opponent who has three or more poison counters loses 1 life.", "X")).toMatchObject({
      effects: [{ type: "life", who: { opponentsWith: { counter: "poison", atLeast: 3 } }, amount: -1 }],
      unknown: [],
    });
    // Un effet dont les joueurs ne sont pas comptés à la résolution ne prend pas ce sujet.
    expect(parseSpellEffects("Each opponent who has three or more poison counters sacrifices a creature.", "X").unknown).toHaveLength(1);
  });

  it("à son étape de fin : seuls les adversaires empoisonnés (3+) exilent leur carte du dessus face cachée, jouable par le contrôleur d'Ixhel", () => {
    let g = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
    [g] = put(g, "p1", IXHEL, 0);
    g = poison(g, "p2", 3);
    g = poison(g, "p3", 2);
    const top2 = g.players.p2!.zones.library[0]!;
    const top3 = g.players.p3!.zones.library[0]!;
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length > 0, 20);
    g = resolveAll(g);
    const c2 = g.cards[top2]!;
    expect(c2.zone).toBe("exile");
    expect(c2.faceDown).toBe(true);
    expect(c2.revealedTo).toEqual(["p1"]);
    expect(c2.castPermission).toMatchObject({ caster: "p1", lasting: true, anyColor: true, lands: true, free: false });
    expect(g.cards[top3]!.zone).toBe("library");
  });
});
