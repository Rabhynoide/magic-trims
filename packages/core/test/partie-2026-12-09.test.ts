// Partie du 2026-12-09 (Fynn contre Zimone, 19 tours) : écarts trouvés dans le journal exporté.
import { describe, expect, it } from "vitest";
import { creatureStats, isCreature } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

/** Une carte des préconstruits, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}

function library(g: GameState, playerId: string, cards: CardData[]): GameState {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return g;
}

const forest = fakeCard("Forêt", { typeLine: "Basic Land — Forest", colors: [] });
const messages = (g: GameState, from = 0) => g.log.slice(from).map((e) => e.message);

/** Résout la pile en répondant « oui » aux capacités facultatives et en gardant les cartes regardées au-dessus. */
function settle(g: GameState): GameState {
  for (let i = 0; i < 50 && g.stack.length > 0; i++) {
    const top = g.stack.map((id) => g.cards[id]!);
    const scrying = top.find((c) => c.scry && !c.scry.done);
    const deciding = top.find((c) => c.ability?.awaitingDecision);
    if (scrying) {
      const looked = g.players[scrying.controllerId]!.zones.library.slice(0, scrying.scry!.count);
      g = act(g, scrying.controllerId, { type: "scry", cardId: scrying.instanceId, top: looked, bottom: [] });
    } else if (deciding) g = act(g, deciding.ability!.decider ?? deciding.controllerId, { type: "decideOptional", cardId: deciding.instanceId, accept: true });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

describe("Arixmethes manifesté puis retourné face visible (701.40a, 708.8)", () => {
  function manifestThenTurnUp(): [GameState, string] {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Zimone, Mystery Unraveler", { power: "3", toughness: "3" }));
    g = library(g, "p1", [real("Arixmethes, Slumbering Isle", { power: "12", toughness: "12", manaCost: "{2}{G}{U}" }), creature("Ours", 2, 2)]);
    let land: string;
    [g, land] = inHand(g, "p1", forest);
    g = resolveAll(act(g, "p1", { type: "playLand", cardId: land }));
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "0" }));
    const arix = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.faceDown)!;
    // Face cachée, la carte n'a aucun texte : pas de « enters … with five slumber counters » (rien qui la trahisse).
    expect(g.cards[arix]!.counters).toEqual({});
    expect(g.cards[arix]!.tapped).toBe(false);
    let land2: string;
    [g, land2] = inHand(g, "p1", forest);
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: land2, to: "battlefield", force: true }));
    const yes = g.replacementChoice!.options.find((o) => o.id === arix)!;
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: yes.id }));
    expect(g.cards[arix]!.faceDown).toBe(false);
    return [g, arix];
  }

  it("retourné face visible, il n'a aucun marqueur sommeil : c'est une créature 12/12 avec le mal d'invocation", () => {
    const [g, arix] = manifestThenTurnUp();
    expect(g.cards[arix]!.counters).toEqual({});
    expect(isCreature(g, g.cards[arix]!)).toBe(true);
    expect(creatureStats(g, g.cards[arix]!).power).toBe(12);
    // Arrivé ce tour (face cachée) : il ne peut pas s'engager pour du mana (302.6).
    expect(refuse(g, "p1", { type: "tapForMana", cardId: arix, choice: 0 })).toMatch(/mal d'invocation/);
  });

  it("sans marqueur, « remove a slumber counter » ne fait rien et le journal ne dit pas qu'il en perd un", () => {
    let [g] = manifestThenTurnUp();
    let spell: string;
    [g, spell] = inHand(g, "p1", creature("Elfe", 1, 1, { manaCost: "{G}" }));
    g = mana(g, "p1", "G");
    const from = g.log.length;
    g = settle(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(messages(g, from).some((m) => /accepte/.test(m))).toBe(true);
    expect(messages(g, from).filter((m) => /perd .*marqueur/.test(m))).toEqual([]);
  });
});

describe("Journal", () => {
  it("Ram Through : une seule ligne pour les blessures infligées", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", creature("Vipère", 2, 1, { oracleText: "Deathtouch", keywords: ["Deathtouch"] }));
    [g, theirs] = put(g, "p2", creature("Oculus", 5, 5));
    [g, spell] = inHand(g, "p1", real("Ram Through"), 1);
    g = mana(g, "p1", "CG");
    const from = g.log.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] }));
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(messages(g, from).filter((m) => /^Vipère inflige/.test(m))).toEqual(["Vipère inflige 2 blessures à Oculus."]);
  });

  it("Ponder : « se résout » vient avant le regard des cartes", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Ponder"));
    g = mana(g, "p1", "U");
    const from = g.log.length;
    g = settle(act(g, "p1", { type: "castSpell", cardId: spell }));
    const log = messages(g, from);
    const resolves = log.findIndex((m) => /^Ponder se résout/.test(m));
    const looks = log.findIndex((m) => /regarde/.test(m));
    expect(resolves).toBeGreaterThanOrEqual(0);
    expect(looks).toBeGreaterThan(resolves);
    expect(log.filter((m) => /^Ponder se résout/.test(m)).length).toBe(1);
  });

  it("Eureka Moment : « se résout » vient avant la pioche", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Eureka Moment"));
    g = mana(g, "p1", "GUCC");
    const from = g.log.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    const log = messages(g, from);
    const resolves = log.findIndex((m) => /^Eureka Moment se résout/.test(m));
    const draws = log.findIndex((m) => /pioche 2 cartes/.test(m));
    expect(resolves).toBeGreaterThanOrEqual(0);
    expect(draws).toBeGreaterThan(resolves);
  });

  it("surveillance 1 : « regarde la carte du dessus »", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Coup d'œil", { typeLine: "Sorcery", oracleText: "Surveil 1.", manaCost: "{U}" }));
    g = mana(g, "p1", "U");
    const from = g.log.length;
    g = settle(act(g, "p1", { type: "castSpell", cardId: spell }));
    const log = messages(g, from);
    expect(log.some((m) => /regarde la carte du dessus de sa bibliothèque \(surveillance 1\)/.test(m))).toBe(true);
    expect(log.some((m) => /les 1 carte/.test(m))).toBe(false);
  });
});
