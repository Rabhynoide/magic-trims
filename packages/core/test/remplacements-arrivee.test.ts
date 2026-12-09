import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { choosable, type Replacement } from "../src/replacement.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";

// 616.1b, c : les remplacements d'arrivée qui changent le contrôleur (Gather Specimens) passent d'abord, puis ceux qui font arriver
// en copie (Essence of the Wild, Infinite Reflection), puis les autres (arrive engagé, avec des marqueurs) lus sur l'objet tel qu'il arrive.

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
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "G", delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) {
    g = keepTriggerOrder(g);
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return keepTriggerOrder(g);
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const where = (g: GameState, id: string) => Object.values(g.players).find((p) => p.zones.battlefield.includes(id))?.id;

const essence = fakeCard("Essence of the Wild", {
  typeLine: "Creature — Avatar",
  manaCost: "{3}{G}{G}{G}",
  manaValue: 6,
  colors: ["G"],
  power: "6",
  toughness: "6",
  oracleText: "Creatures you control enter as a copy of this creature.",
});
const reflection = fakeCard("Infinite Reflection", {
  typeLine: "Enchantment — Aura",
  manaCost: "{5}{U}",
  manaValue: 6,
  colors: ["U"],
  oracleText:
    "Enchant creature\nWhen this Aura enters attached to a creature, each other nontoken creature you control becomes a copy of that creature.\nNontoken creatures you control enter as a copy of enchanted creature.",
});
const specimens = fakeCard("Gather Specimens", {
  typeLine: "Instant",
  manaCost: "{3}{U}{U}{U}",
  manaValue: 6,
  colors: ["U"],
  oracleText: "If a creature would enter the battlefield under an opponent's control this turn, it enters under your control instead.",
});
const sentinel = fakeCard("Rusted Sentinel", {
  typeLine: "Artifact Creature — Golem",
  manaCost: "{4}",
  manaValue: 4,
  power: "3",
  toughness: "4",
  oracleText: "This creature enters tapped.",
});
const bears = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2" });
const ox = fakeCard("Bronze Ox", { typeLine: "Creature — Ox", manaCost: "{1}", manaValue: 1, power: "1", toughness: "1" });
const raise = fakeCard("Raise the Alarm", { typeLine: "Instant", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], oracleText: "Create two 1/1 white Soldier creature tokens." });
const rock = fakeCard("Mind Stone", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, oracleText: "{T}: Add {C}." });
const clone = fakeCard("Clone", {
  typeLine: "Creature — Shapeshifter",
  manaCost: "{3}{U}",
  manaValue: 4,
  colors: ["U"],
  power: "0",
  toughness: "0",
  oracleText: "You may have Clone enter as a copy of any creature on the battlefield.",
});

describe("Remplacements d'arrivée, ordre 616.1b et c", () => {
  it("lit les trois phrases", () => {
    expect(cardSupport(essence).level).toBe("full");
    expect(cardSupport(specimens).level).toBe("full");
    // La première ligne (« becomes a copy of that creature » pour les autres créatures) n'est pas lue.
    expect(cardSupport(reflection).unknown).toHaveLength(1);
  });

  it("616.1 : un remplacement de contrôle passe avant une copie, une copie avant les autres", () => {
    const r = (id: string, extra: Partial<Replacement<number>>): Replacement<number> => ({ id, label: id, applies: () => true, apply: (e) => e, ...extra });
    const all = [r("autre", {}), r("copie", { tier: "copy" }), r("controle", { tier: "control" })];
    expect(choosable(all).map((x) => x.id)).toEqual(["controle"]);
    expect(choosable(all.slice(0, 2)).map((x) => x.id)).toEqual(["copie"]);
    expect(choosable([r("soi", { self: true }), ...all]).map((x) => x.id)).toEqual(["soi"]);
  });

  it("Essence of the Wild : Rusted Sentinel arrive en copie dégagée (exemple de 616.1f)", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", essence, 0);
    let sentry: string;
    [g, sentry] = put(g, "p1", sentinel, 1);
    expect(nameOf(g, sentry)).toBe("Essence of the Wild");
    expect(g.cards[sentry]!.tapped).toBe(false);
    expect(g.log.some((l) => /arrive en copie de Essence of the Wild/.test(l.message))).toBe(true);
  });

  it("Essence of the Wild ne touche ni les créatures des adversaires, ni les non-créatures, et s'applique aux jetons", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", essence, 0);
    let theirs: string;
    [g, theirs] = put(g, "p2", bears, 0);
    expect(nameOf(g, theirs)).toBe("Grizzly Bears");
    let stone: string;
    [g, stone] = put(g, "p1", rock, 1);
    expect(nameOf(g, stone)).toBe("Mind Stone");
    g = toMain(g);
    let spell: string;
    [g, spell] = inHand(g, "p1", raise, 2);
    g = mana(g, "p1", "WW");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens).toHaveLength(2);
    for (const id of tokens) expect(nameOf(g, id)).toBe("Essence of the Wild");
  });

  it("Clone avec Essence of the Wild : pas de question, il arrive en copie d'Essence", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", essence, 0);
    [g] = put(g, "p2", bears, 0);
    g = toMain(g);
    let c: string;
    [g, c] = inHand(g, "p1", clone, 1);
    g = mana(g, "p1", "UUUU");
    g = act(g, "p1", { type: "castSpell", cardId: c });
    g = resolveAll(g);
    expect(g.cards[c]!.cardChoice).toBeUndefined();
    expect(g.cards[c]!.zone).toBe("battlefield");
    expect(nameOf(g, c)).toBe("Essence of the Wild");
  });

  it("Infinite Reflection : une créature non-jeton arrive en copie de la créature enchantée, Essence of the Wild comprise", () => {
    let g = newTestGame(2);
    let oxId: string;
    [g, oxId] = put(g, "p1", ox, 0);
    let aura: string;
    [g, aura] = put(g, "p1", reflection, 1);
    g.cards[aura]!.attachedTo = oxId;
    [g] = put(g, "p1", essence, 2);
    expect(g.players.p1!.zones.battlefield.map((id) => nameOf(g, id))).toEqual(["Bronze Ox", "Infinite Reflection", "Bronze Ox"]);
  });

  it("deux copies possibles : question au contrôleur, sa réponse est suivie", () => {
    let g = newTestGame(2);
    let oxId: string;
    [g, oxId] = put(g, "p1", ox, 0);
    let aura: string;
    [g, aura] = put(g, "p1", reflection, 1);
    g.cards[aura]!.attachedTo = oxId;
    // L'Essence est placée directement (sans arrivée), pour avoir deux sources de copie à la fois.
    let ess: string;
    [g, ess] = inHand(g, "p1", essence, 2);
    g.cards[ess]!.zone = "battlefield";
    g.players.p1!.zones.hand = g.players.p1!.zones.hand.filter((id) => id !== ess);
    g.players.p1!.zones.battlefield.push(ess);
    g = toMain(g);
    let c: string;
    [g, c] = inHand(g, "p1", bears, 3);
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "castSpell", cardId: c });
    g = resolveAll(g);
    const choice = g.replacementChoice!;
    expect(choice.playerId).toBe("p1");
    expect(choice.options).toHaveLength(2);
    // Appliquer d'abord Infinite Reflection : l'Essence l'emporte ensuite (dernière appliquée).
    const first = choice.options.find((o) => /Infinite Reflection/.test(o.label))!;
    g = act(g, "p1", { type: "chooseReplacement", optionId: first.id });
    g = resolveAll(g);
    expect(g.cards[c]!.zone).toBe("battlefield");
    expect(nameOf(g, c)).toBe("Essence of the Wild");
  });

  it("Gather Specimens : la créature et les jetons d'un adversaire arrivent sous mon contrôle, jusqu'à la fin du tour", () => {
    let g = newTestGame(2);
    g = toMain(g);
    let gs: string;
    [g, gs] = inHand(g, "p1", specimens, 0);
    g = mana(g, "p1", "UUUCCC");
    g = act(g, "p1", { type: "castSpell", cardId: gs });
    g = resolveAll(g);
    expect(g.enterControls).toHaveLength(1);
    let bear: string;
    [g, bear] = put(g, "p2", bears, 0);
    expect(g.cards[bear]!.controllerId).toBe("p1");
    expect(g.cards[bear]!.ownerId).toBe("p2");
    expect(where(g, bear)).toBe("p1");
    // Une non-créature n'est pas concernée ; mes propres créatures non plus.
    let stone: string;
    [g, stone] = put(g, "p2", rock, 1);
    expect(g.cards[stone]!.controllerId).toBe("p2");
    let mine: string;
    [g, mine] = put(g, "p1", ox, 1);
    expect(g.cards[mine]!.controllerId).toBe("p1");
    // Les jetons d'un adversaire aussi (créés directement sur le champ de bataille, 111.1).
    for (const n of [0, 1]) {
      let t: string;
      [g, t] = inHand(g, "p2", fakeCard("Soldier", { typeLine: "Token Creature — Soldier", power: "1", toughness: "1" }), n);
      g = structuredClone(g);
      g.cards[t]!.isToken = true;
      g = act(g, "p2", { type: "moveCard", cardId: t, to: "battlefield", force: true });
    }
    const tokens = Object.values(g.cards).filter((c) => c.isToken && c.zone === "battlefield");
    expect(tokens).toHaveLength(2);
    for (const t of tokens) {
      expect(t.controllerId).toBe("p1");
      expect(where(g, t.instanceId)).toBe("p1");
    }
  });

  it("Gather Specimens puis Essence of the Wild du nouveau contrôleur : contrôle d'abord (616.1b), puis copie (616.1c)", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", essence, 0);
    g = toMain(g);
    let gs: string;
    [g, gs] = inHand(g, "p1", specimens, 1);
    g = mana(g, "p1", "UUUCCC");
    g = act(g, "p1", { type: "castSpell", cardId: gs });
    g = resolveAll(g);
    let bear: string;
    [g, bear] = put(g, "p2", bears, 0);
    expect(g.cards[bear]!.controllerId).toBe("p1");
    expect(nameOf(g, bear)).toBe("Essence of the Wild");
  });

  it("l'effet de Gather Specimens prend fin au nettoyage", () => {
    let g = newTestGame(2);
    g = toMain(g);
    let gs: string;
    [g, gs] = inHand(g, "p1", specimens, 0);
    g = mana(g, "p1", "UUUCCC");
    g = act(g, "p1", { type: "castSpell", cardId: gs });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "cleanup" });
    expect(g.enterControls).toBeUndefined();
  });
});
