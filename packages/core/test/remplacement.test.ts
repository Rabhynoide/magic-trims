import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { resolveReplacements, runWithReplacementAnswers, ReplacementChoiceNeeded, type Replacement } from "../src/replacement.js";
import { applyAction } from "./preparation.js";
import { modifyDamage } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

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
  return [g, id];
}

type N = { n: number };
const fx = (id: string, f: (n: number) => number, extra: Partial<Replacement<N>> = {}): Replacement<N> => ({ id, label: id, applies: (e) => e.n > 0, apply: (e) => ({ n: f(e.n) }), ...extra });

describe("Cadre des effets de remplacement (614, 616.1)", () => {
  it("614.5 : deux effets « double » donnent ×4, chacun une seule fois", () => {
    const out = resolveReplacements({ n: 2 }, [fx("a", (n) => n * 2), fx("b", (n) => n * 2)]);
    expect(out.event.n).toBe(8);
    expect(out.applied.sort()).toEqual(["a", "b"]);
    expect(out.ambiguous).toBe(false);
  });

  it("l'ordre compte : +2 puis ×2 ou ×2 puis +2 — le joueur concerné obtient le plus favorable, et l'ambiguïté est signalée", () => {
    const effects = [fx("plus", (n) => n + 2), fx("double", (n) => n * 2)];
    const out = resolveReplacements({ n: 3 }, effects, { score: (e) => e.n });
    expect(out.event.n).toBe(8); // (3+2)×2 = 10 ou 3×2+2 = 8 : le plus faible pour qui reçoit
    expect(out.ambiguous).toBe(true);
  });

  it("616.1 : l'ordre voulu par le joueur est respecté", () => {
    const effects = [fx("plus", (n) => n + 2), fx("double", (n) => n * 2)];
    expect(resolveReplacements({ n: 3 }, effects, { score: (e) => e.n, order: ["plus"] }).event.n).toBe(10);
  });

  it("616.1a : un remplacement de soi-même passe avant les autres", () => {
    const order: string[] = [];
    const effects = [fx("autre", (n) => n + 1, { commit: () => order.push("autre") }), fx("soi", (n) => n * 10, { self: true, commit: () => order.push("soi") })];
    const out = resolveReplacements({ n: 1 }, effects);
    expect(out.applied).toEqual(["soi", "autre"]);
    expect(out.event.n).toBe(11);
    expect(order).toEqual(["soi", "autre"]);
  });

  it("616.2 : un effet devenu applicable après un autre s'applique, et un événement vidé arrête les suivants (614.7)", () => {
    const chained: Replacement<N> = { id: "tardif", label: "t", applies: (e) => e.n === 100, apply: () => ({ n: 7 }) };
    expect(resolveReplacements({ n: 1 }, [chained, fx("gros", () => 100)]).event.n).toBe(7);
    expect(resolveReplacements({ n: 5 }, [fx("zéro", () => 0), fx("plus", (n) => n + 2)]).event.n).toBe(0);
  });

  it("les effets de bord ne sont lancés qu'à l'application réelle", () => {
    let done = 0;
    const out = resolveReplacements({ n: 1 }, [fx("a", (n) => n + 1, { commit: () => done++ }), fx("b", (n) => n * 3)], { score: (e) => e.n });
    expect(done).toBe(1);
    expect(out.applied).toHaveLength(2);
  });
});

describe("Blessures : remplacements et prévention", () => {
  const furnace = fakeCard("Fournaise", { typeLine: "Enchantment", oracleText: "If a source would deal damage to you, it deals double that damage to you instead." });
  const herb = fakeCard("Herbe", { typeLine: "Artifact", oracleText: "If a source an opponent controls would deal damage to you, prevent 1 of that damage." });
  const swath = fakeCard("Voile", { typeLine: "Enchantment", oracleText: "If an instant or sorcery source you control would deal damage to a permanent or player, it deals that much damage plus 2 to that permanent or player instead." });

  it("doublement et prévention de 1 : le joueur frappé choisit de prévenir d'abord, ça donne (5−1)×2", () => {
    let g = newTestGame(2);
    [g] = put(g, "p2", furnace);
    [g] = put(g, "p2", herb);
    const dealt = modifyDamage(g, { controllerId: "p1", spell: false, combat: false }, { player: "p2" }, 5);
    expect(dealt).toBe(8);
  });

  it("un bonus de sort (+2) et un doublement : le plus favorable pour qui reçoit", () => {
    let g = newTestGame(2);
    [g] = put(g, "p2", furnace);
    [g] = put(g, "p1", swath);
    const dealt = modifyDamage(g, { controllerId: "p1", spell: true, combat: false }, { player: "p2" }, 3);
    expect(dealt).toBe(8); // 3×2+2 plutôt que (3+2)×2
  });
});

describe("Destruction : bouclier et régénération", () => {
  it("un seul des deux remplacements est utilisé par destruction", () => {
    let g = newTestGame(2);
    let c: string;
    [g, c] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    g = structuredClone(g);
    g.cards[c]!.counters.shield = 1;
    g.cards[c]!.regenerationShield = true;
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = fakeCard("Mise à mort", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}", id: g.cards[id]!.cardId });
    g = act(g, "p1", { type: "adjustMana", mana: "B", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: c }] });
    for (let i = 0; i < 10 && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    // Les deux remplacements s'appliquent à la même destruction : le contrôleur choisit lequel est utilisé (616.1).
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual(["regeneration", "shield"]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "shield" });
    expect(g.cards[c]!.zone).toBe("battlefield");
    // Le bouclier a servi, la régénération reste.
    expect(g.cards[c]!.counters.shield ?? 0).toBe(0);
    expect(g.cards[c]!.regenerationShield).toBe(true);
  });
});

describe("616.1 : le joueur concerné choisit l'ordre", () => {
  const effects = [fx("plus", (n) => n + 2), fx("double", (n) => n * 2)];
  const chooser = { playerId: "p2", what: "3 blessures" };

  it("sans réponse, la question est posée (l'option la plus favorable est recommandée)", () => {
    try {
      runWithReplacementAnswers([], () => resolveReplacements({ n: 3 }, effects, { score: (e) => e.n, chooser }));
      throw new Error("la question aurait dû être posée");
    } catch (err) {
      expect(err).toBeInstanceOf(ReplacementChoiceNeeded);
      const q = err as ReplacementChoiceNeeded;
      expect(q.playerId).toBe("p2");
      expect(q.options.map((o) => o.id).sort()).toEqual(["double", "plus"]);
      expect(q.recommended).toBe("double");
    }
  });

  it("avec la réponse, l'ordre choisi est appliqué", () => {
    const out = runWithReplacementAnswers(["plus"], () => resolveReplacements({ n: 3 }, effects, { score: (e) => e.n, chooser }));
    expect(out.event.n).toBe(10);
  });

  it("pas de question quand l'ordre ne change rien", () => {
    const same2 = [fx("a", (n) => n * 2), fx("b", (n) => n * 2)];
    expect(runWithReplacementAnswers([], () => resolveReplacements({ n: 2 }, same2, { chooser })).event.n).toBe(8);
  });

  const furnace = fakeCard("Fournaise", { typeLine: "Enchantment", oracleText: "If a source would deal damage to you, it deals double that damage to you instead." });
  const herb = fakeCard("Herbe", { typeLine: "Artifact", oracleText: "If a source an opponent controls would deal damage to you, prevent 1 of that damage." });

  it("dans la partie : l'action est suspendue, le joueur choisit, puis elle est rejouée", () => {
    let g = newTestGame(2);
    [g] = put(g, "p2", furnace);
    [g] = put(g, "p2", herb);
    let bolt: string;
    [g, bolt] = [structuredClone(g), g.players.p1!.zones.hand[0]!];
    g.cardData[g.cards[bolt]!.cardId] = fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to any target.", manaCost: "{R}", id: g.cards[bolt]!.cardId });
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    const life = g.players.p2!.life;
    let waiting = g;
    for (let i = 0; i < 4 && !waiting.replacementChoice && waiting.priority; i++) waiting = act(waiting, waiting.priority.playerId, { type: "passPriority" });
    expect(waiting.replacementChoice).toBeDefined();
    expect(waiting.replacementChoice!.playerId).toBe("p2");
    expect(waiting.players.p2!.life).toBe(life);
    // Tant qu'il n'a pas choisi, rien d'autre n'est possible.
    expect(applyAction(waiting, { actorId: "p1", action: { type: "passPriority" } }).ok).toBe(false);
    expect(applyAction(waiting, { actorId: "p1", action: { type: "chooseReplacement", optionId: waiting.replacementChoice!.recommended } }).ok).toBe(false);
    expect(chooseBotAction(waiting, "p2")).toEqual({ type: "chooseReplacement", optionId: waiting.replacementChoice!.recommended });
    const done = act(waiting, "p2", { type: "chooseReplacement", optionId: waiting.replacementChoice!.recommended });
    expect(done.replacementChoice).toBeUndefined();
    expect(done.players.p2!.life).toBe(life - 4); // (3 − 1) × 2
  });

  it("800.4h : le joueur qui doit choisir quitte la partie, le joueur suivant dans l'ordre du tour choisit à sa place", () => {
    let g = newTestGame(3);
    [g] = put(g, "p2", furnace);
    [g] = put(g, "p2", herb);
    let bolt: string;
    [g, bolt] = [structuredClone(g), g.players.p1!.zones.hand[0]!];
    g.cardData[g.cards[bolt]!.cardId] = fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to any target.", manaCost: "{R}", id: g.cards[bolt]!.cardId });
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    let waiting = g;
    for (let i = 0; i < 6 && !waiting.replacementChoice && waiting.priority; i++) waiting = act(waiting, waiting.priority.playerId, { type: "passPriority" });
    expect(waiting.replacementChoice!.playerId).toBe("p2");
    waiting = act(waiting, "p2", { type: "concede" });
    expect(waiting.replacementChoice!.playerId).toBe("p3");
    const done = act(waiting, "p3", { type: "chooseReplacement", optionId: waiting.replacementChoice!.recommended });
    expect(done.replacementChoice).toBeUndefined();
  });
});
