import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { characteristics } from "../src/layers.js";
import type { ManaType } from "../src/mana.js";
import { cardTypeLine } from "../src/statics.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./tyranid-delicates-oracle.json" with { type: "json" };

// Deck Tyranid Swarm (The Swarmlord) : les cartes « délicates côté règles » (copie retardée, remplacement « exile it instead »), avec leur texte Oracle exact.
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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: unknown };

/** Valeur de mana d'un coût (« {X} » vaut 0). */
const mv = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : m[1] === "X" ? 0 : 1), 0);

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: mv((c.manaCost ?? "").split(" // ")[0]!),
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: (c.faces as NonNullable<CardData["faces"]>).map((f, i) => ({ ...f, manaCost: (c.manaCost ?? "").split(" // ")[i] ?? "" })) } : {}),
  });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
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
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
/** Résout la pile : ordre des déclencheurs gardé, remplacements dans l'ordre proposé, cibles « up to » laissées vides, regards gardés dessus. */
function settle(g: GameState, max = 80, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id });
      continue;
    }
    if (g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const scry = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scry) {
      g = act(g, scry.controllerId, { type: "scry", cardId: scry.instanceId, top: g.players[scry.controllerId]!.zones.library.slice(0, scry.scry!.count), bottom: [] });
      continue;
    }
    // Copie (« You may choose new targets for the copy ») : les mêmes cibles sont gardées.
    const copy = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copy) {
      g = act(g, copy.retargetBy ?? copy.controllerId, { type: "chooseTargets", cardId: copy.instanceId, targets: copy.targets ?? [] });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const player = (id: string) => ({ kind: "player" as const, id });
const bear = (name = "Ours", cost = "{1}{G}") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: cost, manaValue: mv(cost), colors: ["G"] });
const stats = (g: GameState, id: string) => creatureStats(g, g.cards[id]!);
const plus = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
const choose = (g: GameState, ids: string[]) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: ids });
};
/** Le coût de mana payé en incolore pour le générique et X (X fois). */
const costPool = (cost: string, x = 0) => cost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, "C".repeat(x)).replace(/\{G\/U\}/g, "G");
const cast = (g: GameState, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}, playerId = "p1", n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data, n);
  g = mana(g, playerId, costPool(data.manaCost.split(" // ")[extra.face ?? 0]!, extra.x ?? 0));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
const tokensNamed = (g: GameState, playerId: string, re: RegExp) => g.players[playerId]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && re.test(g.cardData[g.cards[id]!.cardId]?.name ?? ""));


/** Fin du tour du joueur actif, puis phase principale du suivant. */
function nextTurn(g: GameState): GameState {
  g = settle(endTurn(settle(g), g.turn.activePlayerId));
  return settle(act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" }));
}
const land = (name = "Forest") => fakeCard(name, { typeLine: `Basic Land — ${name}`, manaCost: "", manaValue: 0 });
const relic = (name = "Relique", cost = "{4}", text = "") => fakeCard(name, { typeLine: "Artifact", oracleText: text, manaCost: cost, manaValue: mv(cost) });
const creature = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], ...extra });
/** Remplace la carte n° `i` de la bibliothèque (0 = dessus). */
function libraryCard(g: GameState, playerId: string, i: number, data: CardData): string {
  const id = g.players[playerId]!.zones.library[i]!;
  g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
  return id;
}
const loyalty = (g: GameState, id: string) => g.cards[id]!.counters.loyalty ?? 0;
const pw = (g: GameState, playerId: string, name: string, n = 0): [GameState, string] => put(g, playerId, real(name), n);
const activate = (g: GameState, id: string, index: number, targets: { kind: "card" | "player"; id: string }[] = [], playerId = "p1") =>
  settle(act(g, playerId, { type: "activateAbility", cardId: id, index, ...(targets.length ? { targets } : {}) } as GameAction));


describe("Tyranid Swarm : cartes délicates", () => {
  it("Magus Lucea Kane est entièrement gérée ; Mawloc : seule « Ravenous » (mot-clé, autre lot) peut rester", () => {
    expect(cardSupport(real("Magus Lucea Kane")).level).toBe("full");
    expect(cardSupport(real("Mawloc")).unknown.filter((u) => u !== "Ravenous")).toEqual([]);
  });

  describe("Mawloc : combat puis exil au lieu de mourir (614.1a)", () => {
    it("la créature adverse combattue qui mourrait ce tour est exilée à la place", () => {
      let g = toMain(newTestGame(2));
      let ours: string;
      [g, ours] = put(g, "p2", bear("Ours adverse"));
      let mawloc: string;
      [g, mawloc] = cast(g, real("Mawloc"), { x: 0 });
      g = settle(g, 80, () => [card(ours)]);
      expect(g.cards[mawloc]!.zone).not.toBe("stack");
      expect(g.cards[ours]!.zone).toBe("exile");
    });
    it("sans cible choisie (« up to one »), rien ne se passe", () => {
      let g = toMain(newTestGame(2));
      let ours: string;
      [g, ours] = put(g, "p2", bear("Ours adverse"));
      [g] = cast(g, real("Mawloc"), { x: 0 });
      g = settle(g, 80, () => []);
      expect(g.cards[ours]!.zone).toBe("battlefield");
      expect(g.cards[ours]!.damage ?? 0).toBe(0);
      expect(g.cards[ours]!.exileIfDiesTurn).toBeUndefined();
    });
    it("la créature combattue qui survit garde ses blessures, et meurt exilée plus tard dans le tour", () => {
      let g = toMain(newTestGame(2));
      let gros: string;
      [g, gros] = put(g, "p2", creature("Gros", { power: "1", toughness: "4" }));
      [g] = cast(g, real("Mawloc"), { x: 0 });
      g = settle(g, 80, () => [card(gros)]);
      expect(g.cards[gros]!.zone).toBe("battlefield");
      expect(g.cards[gros]!.exileIfDiesTurn).toBe(g.turn.number);
      [g] = cast(g, fakeCard("Choc", { typeLine: "Instant", oracleText: "Choc deals 2 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] }), { targets: [card(gros)] } as Partial<Extract<GameAction, { type: "castSpell" }>>, "p1", 1);
      g = settle(g);
      expect(g.cards[gros]!.zone).toBe("exile");
    });
  });

  describe("Magus Lucea Kane : copie du prochain sort ou de la prochaine capacité à {X} (603.7, 707.10)", () => {
    const life = (g: GameState, p = "p1") => g.players[p]!.life;
    const xSort = (name = "Soin X") => fakeCard(name, { typeLine: "Sorcery", oracleText: "You gain X life.", manaCost: "{X}{W}", manaValue: 1 });
    const fixe = () => fakeCard("Soin fixe", { typeLine: "Sorcery", oracleText: "You gain 1 life.", manaCost: "{W}", manaValue: 1 });
    const xRelique = () => relic("Relique X", "{1}", "{X}, {T}: You gain X life.");

    it("{T} : ajoute {C}{C}, puis le prochain sort à {X} est copié une fois (même X), le suivant non", () => {
      let g = toMain(newTestGame(2));
      let magus: string;
      [g, magus] = put(g, "p1", real("Magus Lucea Kane"));
      g = act(g, "p1", { type: "activateAbility", cardId: magus, index: 0 });
      g = settle(g);
      expect(g.cards[magus]!.tapped).toBe(true);
      expect(g.players.p1!.manaPool.C ?? 0).toBeGreaterThanOrEqual(2);
      // Un sort sans {X} ne consomme pas la copie.
      let before = life(g);
      [g] = cast(g, fixe(), {}, "p1", 1);
      g = settle(g);
      expect(life(g)).toBe(before + 1);
      before = life(g);
      [g] = cast(g, xSort(), { x: 3 }, "p1", 2);
      g = settle(g);
      expect(life(g)).toBe(before + 6);
      before = life(g);
      [g] = cast(g, xSort("Soin X bis"), { x: 2 }, "p1", 3);
      g = settle(g);
      expect(life(g)).toBe(before + 2);
    });

    it("la prochaine capacité à {X} activée est copiée, et le sort à {X} qui suit ne l'est plus", () => {
      let g = toMain(newTestGame(2));
      let magus: string, relique: string;
      [g, magus] = put(g, "p1", real("Magus Lucea Kane"));
      [g, relique] = put(g, "p1", xRelique(), 1);
      g = settle(act(g, "p1", { type: "activateAbility", cardId: magus, index: 0 }));
      g = mana(g, "p1", "C");
      let before = life(g);
      g = settle(act(g, "p1", { type: "activateAbility", cardId: relique, index: 0, x: 3 } as GameAction));
      expect(life(g)).toBe(before + 6);
      before = life(g);
      [g] = cast(g, xSort(), { x: 1 }, "p1", 2);
      g = settle(g);
      expect(life(g)).toBe(before + 1);
    });

    it("la copie ne dure que ce tour", () => {
      let g = toMain(newTestGame(2));
      let magus: string;
      [g, magus] = put(g, "p1", real("Magus Lucea Kane"));
      g = settle(act(g, "p1", { type: "activateAbility", cardId: magus, index: 0 }));
      expect((g.delayedTriggers ?? []).filter((d) => d.sourceId === magus)).toHaveLength(2);
      const turn = g.turn.number;
      // « Spiritual Leader » au début du combat : le marqueur va sur Magus.
      for (let i = 0; i < 5 && g.turn.number === turn; i++) g = settle(endTurn(settle(g, 80, () => [card(magus)]), "p1"), 80, () => [card(magus)]);
      expect(g.turn.number).toBeGreaterThan(turn);
      expect((g.delayedTriggers ?? []).filter((d) => d.sourceId === magus)).toHaveLength(0);
    });
  });
});
