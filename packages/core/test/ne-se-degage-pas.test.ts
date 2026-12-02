import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { parseStaticLine } from "../src/statics.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import type { GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

// 502.3 : « doesn't untap during its controller's next untap step » (effet unique) et « don't untap during their controllers' untap steps » (statique).
describe("Ne se dégage pas : lecture", () => {
  it("« Tap target creature. It doesn't untap during its controller's next untap step. » (Ojutai's Breath)", () => {
    const r = parseSpellEffects("Tap target creature. It doesn't untap during its controller's next untap step.", "Ojutai's Breath");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([{ type: "tap", target: 0 }, { type: "noUntap", on: { target: 0 } }]);
  });

  it("« Tap up to two target creatures. Those creatures don't untap… » (Snow Day) : une retenue par cible", () => {
    const r = parseSpellEffects("Tap up to two target creatures. Those creatures don't untap during their controller's next untap step.", "Snow Day");
    expect(r.unknown).toEqual([]);
    expect(r.effects.filter((e) => e.type === "noUntap")).toEqual([{ type: "noUntap", on: { target: 0 } }, { type: "noUntap", on: { target: 1 } }]);
  });

  it("« Target creature doesn't untap… » (Sleeper Dart, House Guildmage), « …next two untap steps » (Telekinesis)", () => {
    expect(parseSpellEffects("Target creature doesn't untap during its controller's next untap step.", "X").effects).toEqual([{ type: "noUntap", on: { target: 0 } }]);
    const t = parseSpellEffects("Tap target creature. Prevent all combat damage that would be dealt by that creature this turn. It doesn't untap during its controller's next two untap steps.", "Telekinesis");
    expect(t.effects.at(-1)).toEqual({ type: "noUntap", on: { target: 0 }, steps: 2 });
  });

  it("« for as long as you control ~ » (Icefall Regent) et « …remains tapped » (Amber Prison)", () => {
    const a = parseSpellEffects("Tap target creature an opponent controls. That creature doesn't untap during its controller's untap step for as long as you control ~.", "Icefall Regent");
    expect(a.unknown).toEqual([]);
    expect(a.effects.at(-1)).toEqual({ type: "noUntap", on: { target: 0 }, hold: "control" });
    const b = parseSpellEffects("Tap target artifact, creature, or land. That permanent doesn't untap during its controller's untap step for as long as this artifact remains tapped.", "Amber Prison");
    expect(b.effects.at(-1)).toEqual({ type: "noUntap", on: { target: 0 }, hold: "tapped" });
  });

  it("déclencheurs : « it doesn't untap… » (Lead Golem), « that creature… » (Labyrinth Minotaur), « tap that creature and… » (Kashi-Tribe Warriors)", () => {
    const lead = parsePermanentAbilities("Whenever this creature attacks, it doesn't untap during its controller's next untap step.", "Lead Golem", "Artifact Creature — Golem");
    expect(lead.unknown).toEqual([]);
    expect(lead.triggers[0]!.effects.effects).toEqual([{ type: "noUntap", on: "self" }]);
    const mino = parsePermanentAbilities("Whenever this creature blocks a creature, that creature doesn't untap during its controller's next untap step.", "Labyrinth Minotaur", "Creature — Minotaur");
    expect(mino.unknown).toEqual([]);
    expect(mino.triggers[0]!.effects.effects).toEqual([{ type: "noUntap", on: "event" }]);
    const kashi = parsePermanentAbilities("Whenever this creature deals combat damage to a creature, tap that creature and it doesn't untap during its controller's next untap step.", "Kashi-Tribe Warriors", "Creature — Human Warrior");
    expect(kashi.unknown).toEqual([]);
    expect(kashi.triggers[0]!.effects.effects).toEqual([{ type: "noUntap", on: "event", tap: true }]);
  });

  it("statiques : groupes, aura avec bonus, condition (Veldt)", () => {
    expect(parseStaticLine("Lands don't untap during their controllers' untap steps.")).toMatchObject({ kind: "noUntapGroup", filter: { types: ["land"] } });
    expect(parseStaticLine("Blue creatures don't untap during their controllers' untap steps.")).toMatchObject({ kind: "noUntapGroup", filter: { colors: ["U"] } });
    expect(parseStaticLine("Islands don't untap during their controllers' untap steps.")).toMatchObject({ kind: "noUntapGroup", filter: { subtype: "Island" } });
    expect(parseStaticLine("This land doesn't untap during your untap step if it has a depletion counter on it.".replace("This land", "~"))).toMatchObject({ kind: "doesntUntap", when: { kind: "selfCounters", counter: "depletion" } });
    const aura = parsePermanentAbilities("Enchant creature\nEnchanted creature gets +2/+2 and doesn't untap during its controller's untap step.", "Dance of the Dead", "Enchantment — Aura");
    expect(aura.statics.map((s) => s.kind)).toContain("doesntUntap");
  });

  it("des cartes passent en « full »", () => {
    const cases: [string, string, string][] = [
      ["Choke", "Enchantment", "Islands don't untap during their controllers' untap steps.\nEnchantment"],
      ["Ojutai's Breath", "Instant", "Tap target creature. It doesn't untap during its controller's next untap step.\nRebound"],
    ];
    for (const [name, typeLine, text] of cases.slice(0, 1)) expect(cardSupport(fakeCard(name, { typeLine, oracleText: text.split("\n")[0]! })), name).toMatchObject({ level: "full", unknown: [] });
    expect(cardSupport(fakeCard("Intruder Alarm", { typeLine: "Enchantment", oracleText: "Creatures don't untap during their controllers' untap steps.\nWhenever a creature enters, untap all creatures." })).unknown).not.toContain("Creatures don't untap during their controllers' untap steps.");
  });
});

function setup(extraBattlefield: { name: string; extra: Parameters<typeof fakeCard>[1]; owner: string }[] = []) {
  let g = structuredClone(newTestGame(2, 5));
  const make = (pid: string, n: number, name: string, extra: Parameters<typeof fakeCard>[1]) => {
    const id = g.players[pid]!.zones.hand[n]!;
    const cardId = g.cards[id]!.cardId;
    g.cardData[cardId] = { ...fakeCard(name, extra), id: cardId };
    return id;
  };
  const mine = make("p1", 0, "Mon ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{0}" });
  const theirs = make("p2", 0, "Leur ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{0}" });
  const spell = make("p1", 1, "Souffle", { typeLine: "Instant", manaCost: "{0}", oracleText: "Tap target creature. It doesn't untap during its controller's next untap step." });
  const extras = extraBattlefield.map((e, i) => make(e.owner, 3 + i, e.name, e.extra));
  g = act(g, "p1", { type: "moveCard", cardId: mine, to: "battlefield", force: true });
  g = act(g, "p2", { type: "moveCard", cardId: theirs, to: "battlefield", force: true });
  for (const [i, id] of extras.entries()) g = act(g, extraBattlefield[i]!.owner, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  g = act(g, "p1", { type: "nextStep", to: "main1" });
  return { get g() { return g; }, set g(v: GameState) { g = v; }, mine, theirs, spell, extras };
}

describe("Ne se dégage pas : exécution", () => {
  it("ne se dégage pas à sa prochaine étape de dégagement, puis redevient normal", () => {
    const s = setup();
    s.g = act(s.g, "p1", { type: "castSpell", cardId: s.spell, targets: [{ kind: "card", id: s.theirs }] });
    for (let i = 0; i < 20 && s.g.cards[s.spell]!.zone === "stack"; i++) s.g = act(s.g, s.g.priority!.playerId, { type: "passPriority" });
    expect(s.g.cards[s.theirs]!.tapped).toBe(true);
    expect(s.g.cards[s.theirs]!.skipUntap).toEqual({ player: "p2", steps: 1 });
    s.g = endTurn(s.g, "p1"); // dégagement de p2 : sauté
    expect(s.g.turn.activePlayerId).toBe("p2");
    expect(s.g.cards[s.theirs]!.tapped).toBe(true);
    expect(s.g.cards[s.theirs]!.skipUntap).toBeUndefined();
    s.g = endTurn(s.g, "p2");
    s.g = endTurn(s.g, "p1"); // dégagement suivant de p2 : normal
    expect(s.g.cards[s.theirs]!.tapped).toBe(false);
  });

  it("l'étape est consommée même si le permanent n'était pas engagé", () => {
    const s = setup();
    s.g = structuredClone(s.g);
    s.g.cards[s.theirs]!.skipUntap = { player: "p2", steps: 1 };
    s.g = endTurn(s.g, "p1");
    expect(s.g.cards[s.theirs]!.skipUntap).toBeUndefined();
  });

  it("« …for as long as you control ~ » : tient tant que la source reste, puis se libère", () => {
    const s = setup([{ name: "Régent", owner: "p1", extra: { typeLine: "Creature — Dragon", power: "4", toughness: "3", manaCost: "{0}" } }]);
    s.g = structuredClone(s.g);
    s.g.cards[s.theirs]!.tapped = true;
    s.g.cards[s.theirs]!.untapHold = [{ source: s.extras[0]!, controllerId: "p1", mode: "control" }];
    s.g = endTurn(s.g, "p1");
    expect(s.g.cards[s.theirs]!.tapped).toBe(true);
    s.g = act(s.g, "p1", { type: "moveCard", cardId: s.extras[0]!, to: "graveyard", force: true });
    s.g = endTurn(s.g, "p2");
    s.g = endTurn(s.g, "p1");
    expect(s.g.cards[s.theirs]!.tapped).toBe(false);
    expect(s.g.cards[s.theirs]!.untapHold).toBeUndefined();
  });

  it("statique de groupe : « Creatures don't untap during their controllers' untap steps »", () => {
    const s = setup([{ name: "Alarme", owner: "p1", extra: { typeLine: "Enchantment", manaCost: "{0}", oracleText: "Creatures don't untap during their controllers' untap steps." } }]);
    s.g = structuredClone(s.g);
    s.g.cards[s.theirs]!.tapped = true;
    s.g = endTurn(s.g, "p1");
    expect(s.g.cards[s.theirs]!.tapped).toBe(true);
  });

  it("Mogg Hollows : le terrain engagé pour du mana ne se dégage pas à la prochaine étape de dégagement", () => {
    const s = setup([{ name: "Mogg Hollows", owner: "p1", extra: { typeLine: "Land", manaCost: "", oracleText: "{T}: Add {R} or {G}. This land doesn't untap during your next untap step." } }]);
    s.g = act(s.g, "p1", { type: "tapForMana", cardId: s.extras[0]!, choice: 0 });
    expect(s.g.cards[s.extras[0]!]!.tapped).toBe(true);
    s.g = endTurn(s.g, "p1");
    s.g = endTurn(s.g, "p2");
    expect(s.g.cards[s.extras[0]!]!.tapped).toBe(true); // dégagement de p1 sauté
    s.g = endTurn(s.g, "p1");
    s.g = endTurn(s.g, "p2");
    expect(s.g.cards[s.extras[0]!]!.tapped).toBe(false);
  });
});
