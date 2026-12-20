import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { chooseBotAction, stackDecision } from "../src/bot.js";
import { legalActions } from "../src/ia/coups.js";
import { PILE_MAX_COPIES } from "../src/ia/garde-copies.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import oracle from "./ulalek-delicates-oracle.json" with { type: "json" };

// Ulalek, Fused Atrocity : les cartes délicates côté règles du deck, texte Oracle exact (Scryfall, `ulalek-delicates-oracle.json`).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (oracle as unknown as Partial<CardData>[]).find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { ...c, ...extra });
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
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const copying = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copying) {
      g = act(g, copying.retargetBy ?? copying.controllerId, { type: "chooseTargets", cardId: copying.instanceId, targets: copying.targets ?? [] });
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
/** Fait avancer en acceptant les choix recommandés. */
function drive(g: GameState, accept = true, pick?: Parameters<typeof settle>[2]): GameState {
  for (let i = 0; i < 20; i++) {
    g = settle(g, 60, pick);
    const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (asking) g = act(g, asking.controllerId, { type: "decideOptional", cardId: asking.instanceId, accept });
    else if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.recommended });
    else break;
  }
  return g;
}
/** Répond aux choix de cartes en attente (premières options) puis fait avancer. */
function answerChoices(g: GameState): GameState {
  for (let i = 0; i < 10; i++) {
    const choosing = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (!choosing) break;
    const ch = choosing.cardChoice!;
    g = act(g, ch.playerId ?? choosing.controllerId, { type: "chooseCards", cardId: choosing.instanceId, cardIds: ch.options.slice(0, ch.min) });
    g = settle(g);
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours", p = "2", t = "2", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: p, toughness: t, manaCost: "{1}{G}", manaValue: 2, colors: ["G"], ...extra });
const land = (name = "Terrain") => fakeCard(name, { typeLine: "Land", manaCost: "", manaValue: 0 });

describe("Ulalek, cartes délicates : support", () => {
  for (const c of oracle as { name: string }[]) {
    it(`${c.name} est entièrement gérée`, () => {
      expect(cardSupport(real(c.name)).unknown).toEqual([]);
      expect(cardSupport(real(c.name)).level).toBe("full");
    });
  }
});

describe("Scorched Ruins : sacrifier deux terrains dégagés à la place (614.12)", () => {
  it("avec deux terrains dégagés : le joueur les choisit, Scorched Ruins arrive", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, ruins: string;
    [g, a] = put(g, "p1", land("Terrain A"));
    [g, b] = put(g, "p1", land("Terrain B"));
    [g, c] = put(g, "p1", land("Terrain C"));
    g = act(g, "p1", { type: "setTapped", cardIds: [c], tapped: true });
    [g, ruins] = inHand(g, "p1", real("Scorched Ruins"), 3);
    g = act(g, "p1", { type: "playLand", cardId: ruins });
    // Le terrain engagé n'est pas proposé.
    expect(g.replacementChoice?.options.map((o) => o.id).sort()).toEqual([a, b].sort());
    g = act(g, "p1", { type: "chooseReplacement", optionId: a });
    if (g.replacementChoice) g = act(g, "p1", { type: "chooseReplacement", optionId: b });
    expect(g.cards[ruins]!.zone).toBe("battlefield");
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[c]!.zone).toBe("battlefield");
  });
  it("avec un seul terrain dégagé : Scorched Ruins va au cimetière", () => {
    let g = toMain(newTestGame(2));
    let a: string, ruins: string;
    [g, a] = put(g, "p1", land("Terrain A"));
    [g, ruins] = inHand(g, "p1", real("Scorched Ruins"), 1);
    g = act(g, "p1", { type: "playLand", cardId: ruins });
    expect(g.cards[ruins]!.zone).toBe("graveyard");
    expect(g.cards[a]!.zone).toBe("battlefield");
  });
});

describe("Eldrazi Mimic : force et endurance de base copiées jusqu'à la fin du tour", () => {
  it("une autre créature incolore arrive : Mimic prend sa force et son endurance (couche 7b)", () => {
    let g = toMain(newTestGame(2));
    let mimic: string, big: string;
    [g, mimic] = put(g, "p1", real("Eldrazi Mimic"));
    [g, big] = inHand(g, "p1", fakeCard("Colosse", { typeLine: "Creature — Eldrazi", power: "6", toughness: "5", manaCost: "{6}", manaValue: 6 }), 1);
    g = mana(g, "p1", "CCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: big, targets: [] });
    g = drive(g);
    expect(g.cards[big]!.zone).toBe("battlefield");
    expect(creatureStats(g, g.cards[mimic]!)).toEqual({ power: 6, toughness: 5 });
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[mimic]!)).toEqual({ power: 2, toughness: 1 });
  });
  it("une créature de couleur n'active rien", () => {
    let g = toMain(newTestGame(2));
    let mimic: string, b: string;
    [g, mimic] = put(g, "p1", real("Eldrazi Mimic"));
    [g, b] = inHand(g, "p1", bear("Ours vert", "4", "4"), 1);
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "castSpell", cardId: b, targets: [] });
    g = settle(g);
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(creatureStats(g, g.cards[mimic]!)).toEqual({ power: 2, toughness: 1 });
  });
});

describe("Hideous Taskmaster", () => {
  it("une créature volée par adversaire, dégagée, avec piétinement, célérité et annihilateur 1 jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(3));
    let tm: string, b2: string, b3: string;
    [g, b2] = put(g, "p2", bear("Ours de p2"));
    [g, b3] = put(g, "p3", bear("Ours de p3"));
    for (let i = 0; i < 2; i++) [g] = put(g, "p2", land(`Terrain ${i}`), 1);
    g = act(g, "p2", { type: "setTapped", cardIds: [b2], tapped: true });
    [g, tm] = inHand(g, "p1", real("Hideous Taskmaster"));
    g = mana(g, "p1", "CCCCCCR");
    g = act(g, "p1", { type: "castSpell", cardId: tm, targets: [] });
    g = settle(g, 60, () => [card(b2), card(b3)]);
    expect(g.cards[b2]!.controllerId).toBe("p1");
    expect(g.cards[b3]!.controllerId).toBe("p1");
    expect(g.cards[b2]!.tapped).toBeFalsy();
    for (const id of [b2, b3]) {
      expect(hasKeyword(g, g.cards[id]!, "Trample")).toBe(true);
      expect(hasKeyword(g, g.cards[id]!, "Haste")).toBe(true);
    }
    // L'annihilateur gagné se déclenche à l'attaque : p2 sacrifie un permanent.
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "nextStep" });
    const before = g.players.p2!.zones.battlefield.length;
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: b3, defender: "p2" }] });
    g = settle(g);
    g = answerChoices(g);
    expect(g.players.p2!.zones.battlefield.length).toBe(before - 1);
    g = endTurn(g, "p1");
    expect(g.cards[b3]!.controllerId).toBe("p3");
  });
  it("son annihilateur 1 imprimé se déclenche une seule fois", () => {
    let g = toMain(newTestGame(2));
    let tm: string;
    [g, tm] = put(g, "p1", real("Hideous Taskmaster"));
    for (let i = 0; i < 3; i++) [g] = put(g, "p2", land(`Terrain ${i}`));
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "nextStep" });
    const before = g.players.p2!.zones.battlefield.length;
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: tm, defender: "p2" }] });
    g = settle(g);
    g = answerChoices(g);
    expect(g.players.p2!.zones.battlefield.length).toBe(before - 1);
  });
});

const eldraziBolt = () => fakeCard("Éclair eldrazi", { typeLine: "Kindred Instant — Eldrazi", oracleText: "Éclair eldrazi deals 3 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] });

describe("Ulalek, Fused Atrocity : payer {C}{C} pour copier tous ses sorts puis ses autres capacités", () => {
  it("un sort Eldrazi lancé : il est copié (707.10)", () => {
    let g = toMain(newTestGame(2));
    let bolt: string;
    [g] = put(g, "p1", real("Ulalek, Fused Atrocity"));
    [g, bolt] = inHand(g, "p1", eldraziBolt(), 1);
    g = mana(g, "p1", "RCC");
    const life = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    g = drive(g);
    expect(g.players.p2!.life).toBe(life - 6);
    expect(g.log.some((l) => /copie Éclair eldrazi/.test(l.message))).toBe(true);
  });
  it("sans payer : rien n'est copié", () => {
    let g = toMain(newTestGame(2));
    let bolt: string;
    [g] = put(g, "p1", real("Ulalek, Fused Atrocity"));
    [g, bolt] = inHand(g, "p1", eldraziBolt(), 1);
    g = mana(g, "p1", "R");
    const life = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    g = drive(g, false);
    expect(g.players.p2!.life).toBe(life - 3);
  });
  it("les capacités déclenchées de son contrôleur sur la pile sont copiées aussi, pas celle d'Ulalek", () => {
    let g = toMain(newTestGame(3));
    let tm: string, b2: string, b3: string;
    [g] = put(g, "p1", real("Ulalek, Fused Atrocity"));
    [g, b2] = put(g, "p2", bear("Ours de p2"));
    [g, b3] = put(g, "p3", bear("Ours de p3"));
    [g, tm] = inHand(g, "p1", real("Hideous Taskmaster"), 1);
    g = mana(g, "p1", "CCCCCCRCC");
    g = act(g, "p1", { type: "castSpell", cardId: tm, targets: [] });
    // Ordre des déclencheurs : la capacité d'Ulalek d'abord (elle se résout avant celle de Taskmaster et copie le sort et la capacité de Taskmaster).
    const order = g.triggerOrder?.[0];
    if (order) {
      const ul = order.ids.filter((id) => /Ulalek/.test(g.cards[id]!.ability?.sourceName ?? ""));
      g = act(g, "p1", { type: "orderTriggers", ids: [...ul, ...order.ids.filter((id) => !ul.includes(id))] });
    }
    g = drive(g, true, () => [card(b2), card(b3)]);
    const msgs = g.log.map((l) => l.message);
    expect(msgs.some((m) => /copie Hideous Taskmaster, puis 1 capacité \(Hideous Taskmaster\)/.test(m))).toBe(true);
    // Deux Taskmaster : l'original et le jeton (copie d'un sort de permanent, 707.10f).
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken && /Hideous/.test(g.cardData[g.cards[id]!.cardId]!.name)).length).toBe(1);
    expect(g.cards[b2]!.controllerId).toBe("p1");
  });
});

describe("Ulalek et Echoes of Eternity : copies en chaîne (#864)", () => {
  const colorlessBolt = () => fakeCard("Éclair incolore", { typeLine: "Kindred Instant — Eldrazi", oracleText: "Éclair incolore deals 3 damage to any target.", manaCost: "{1}", manaValue: 1, colors: [] });
  /** Lance l'éclair incolore avec Ulalek et Echoes : deux capacités d'Ulalek (doublées, 603.2d) et celle d'Echoes sur la pile. */
  function chain(extraMana: string): GameState {
    let g = toMain(newTestGame(2));
    let bolt: string;
    [g] = put(g, "p1", real("Ulalek, Fused Atrocity"));
    [g] = put(g, "p1", real("Echoes of Eternity"), 1);
    [g, bolt] = inHand(g, "p1", colorlessBolt(), 2);
    g = mana(g, "p1", "C" + extraMana);
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    // Les capacités d'Ulalek se résolvent d'abord, celle d'Echoes en dernier.
    while (g.triggerOrder?.length) {
      const ids = g.triggerOrder[0]!.ids;
      const echoes = ids.filter((id) => /Echoes/.test(g.cards[id]!.ability?.sourceName ?? ""));
      g = act(g, "p1", { type: "orderTriggers", ids: [...ids.filter((id) => !echoes.includes(id)), ...echoes] });
    }
    return g;
  }
  const top = (g: GameState) => g.cards[g.stack[g.stack.length - 1]!]!;
  /** Garde les cibles des copies (707.10c), sinon passe la priorité. */
  const step = (g: GameState): GameState => {
    const copying = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copying) return act(g, "p1", { type: "chooseTargets", cardId: copying.instanceId, targets: copying.targets ?? [] });
    return act(g, g.priority!.playerId, { type: "passPriority" });
  };
  const untilAsked = (g: GameState): GameState => {
    for (let i = 0; i < 20 && !top(g).ability?.awaitingDecision; i++) g = step(g);
    return g;
  };
  it("deux capacités d'Ulalek et une d'Echoes se déclenchent ; les copies ne sont pas lancées et ne redéclenchent rien (707.10)", () => {
    let g = chain("CC");
    const ulalek = g.stack.filter((id) => g.cards[id]!.ability?.sourceName === "Ulalek, Fused Atrocity");
    expect(ulalek.length).toBe(2);
    expect(g.stack.filter((id) => g.cards[id]!.ability?.sourceName === "Echoes of Eternity").length).toBe(1);
    const before = g.stack.length;
    // La capacité du dessus se résout : on paie {C}{C}, elle copie les sorts et toutes les AUTRES capacités, pas elle-même.
    g = untilAsked(g);
    g = act(g, "p1", { type: "decideOptional", cardId: top(g).instanceId, accept: true });
    for (let i = 0; i < 20; i++) {
      const copying = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
      if (!copying) break;
      g = act(g, "p1", { type: "chooseTargets", cardId: copying.instanceId, targets: copying.targets ?? [] });
    }
    expect(g.stack.length).toBe(2 * (before - 1));
    expect(g.triggerOrder?.length ?? 0).toBe(0);
  });
  it("avec beaucoup de mana, le bot laisse la chaîne s'éteindre en un nombre borné d'actions", () => {
    let g = chain("C".repeat(60));
    g.players.p2!.life = 100000;
    let peak = 0, n = 0;
    for (; n < 3000 && (g.stack.length > 0 || g.triggerOrder?.length); n++) {
      peak = Math.max(peak, g.stack.length);
      const actor = g.triggerOrder?.[0]?.playerId ?? g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets || c.ability?.awaitingDecision)?.controllerId ?? g.priority!.playerId;
      const a = chooseBotAction(g, actor);
      if (!a) throw new Error(`aucune action pour ${actor}`);
      g = act(g, actor, a);
    }
    expect(g.stack.length).toBe(0);
    expect(peak).toBeLessThan(2 * PILE_MAX_COPIES);
    expect(n).toBeLessThan(1000);
  });
  it("le bot paie {C}{C} quand la pile est petite, et s'arrête quand elle est déjà grande", () => {
    const g = untilAsked(chain("CCCC"));
    const asking = top(g);
    expect(asking.ability?.sourceName).toBe("Ulalek, Fused Atrocity");
    expect(stackDecision(g, "p1")).toMatchObject({ type: "decideOptional", accept: true });
    // Pile artificiellement grande : des copies du sort sous la capacité qui demande.
    const big = structuredClone(g);
    const boltId = big.stack[0]!;
    for (let k = big.stack.length; k < PILE_MAX_COPIES; k++) {
      const id = `pile-${k}`;
      big.cards[id] = { ...structuredClone(big.cards[boltId]!), instanceId: id, isToken: true };
      big.stack.splice(1, 0, id);
    }
    expect(stackDecision(big, "p1")).toMatchObject({ type: "decideOptional", accept: false });
    const offered = legalActions(big, "p1", { limit: 50 }).actions.filter((a) => a.type === "decideOptional");
    expect(offered.every((a) => a.type === "decideOptional" && !a.accept)).toBe(true);
  });
});

describe("Echoes of Eternity : les capacités déclenchées des sorts et autres permanents incolores se déclenchent une fois de plus", () => {
  it("le déclencheur de lancement d'un sort incolore (Hideous Taskmaster, dévotion) se déclenche deux fois", () => {
    let g = toMain(newTestGame(3));
    let tm: string;
    [g] = put(g, "p1", real("Echoes of Eternity"));
    [g] = put(g, "p2", bear("Ours de p2"));
    [g, tm] = inHand(g, "p1", real("Hideous Taskmaster"), 1);
    g = mana(g, "p1", "CCCCCCR");
    g = act(g, "p1", { type: "castSpell", cardId: tm, targets: [] });
    const onStack = (): number => g.stack.filter((id) => g.cards[id]!.ability?.sourceName === "Hideous Taskmaster").length + (g.triggerOrder?.[0]?.ids.filter((id) => g.cards[id]?.ability?.sourceName === "Hideous Taskmaster").length ?? 0);
    expect(onStack()).toBeGreaterThanOrEqual(2);
  });
  it("un permanent de couleur ne profite pas du doublement", () => {
    let g = toMain(newTestGame(2));
    let mimic: string, big: string;
    [g] = put(g, "p1", real("Echoes of Eternity"));
    [g, mimic] = put(g, "p1", real("Eldrazi Mimic", { colors: ["G"] }));
    [g, big] = inHand(g, "p1", fakeCard("Colosse", { typeLine: "Creature — Eldrazi", power: "6", toughness: "5", manaCost: "{6}", manaValue: 6 }), 2);
    g = mana(g, "p1", "CCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: big, targets: [] });
    g = drive(g);
    // Echoes copie aussi Colosse (sort incolore) : deux créatures arrivent, une capacité de Mimic chacune, sans doublement.
    const triggered = g.log.filter((l) => /^Capacité de Eldrazi Mimic : «/.test(l.message)).length;
    expect(triggered).toBe(2);
    expect(g.cards[mimic]!.zone).toBe("battlefield");
  });
  it("un autre permanent incolore : sa capacité se déclenche deux fois", () => {
    let g = toMain(newTestGame(2));
    let big: string;
    [g] = put(g, "p1", real("Echoes of Eternity"));
    [g] = put(g, "p1", real("Eldrazi Mimic"));
    [g, big] = inHand(g, "p1", fakeCard("Colosse", { typeLine: "Creature — Eldrazi", power: "6", toughness: "5", manaCost: "{6}", manaValue: 6 }), 2);
    g = mana(g, "p1", "CCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: big, targets: [] });
    g = drive(g);
    // Deux arrivées (Colosse et sa copie par Echoes), chacune déclenche Mimic deux fois.
    expect(g.log.filter((l) => /^Capacité de Eldrazi Mimic : «/.test(l.message)).length).toBe(4);
  });
});

describe("Benthic Anomaly : jeton copie d'une créature choisie par adversaire, aux totaux, Eldrazi incolore", () => {
  it("copie de l'une des créatures choisies, force et endurance totales, incolore, Eldrazi seulement", () => {
    let g = toMain(newTestGame(3));
    let ba: string;
    [g] = put(g, "p2", bear("Ours de p2", "3", "2", { typeLine: "Legendary Artifact Creature — Bear" }));
    [g] = put(g, "p3", bear("Ours de p3", "4", "5"));
    [g, ba] = inHand(g, "p1", real("Benthic Anomaly"));
    g = mana(g, "p1", "CCCCCCU");
    g = act(g, "p1", { type: "castSpell", cardId: ba, targets: [] });
    g = drive(g);
    const token = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => c.isToken);
    expect(token).toBeDefined();
    const data = g.cardData[token!.cardId]!;
    expect(creatureStats(g, token!)).toEqual({ power: 7, toughness: 7 });
    expect(data.colors).toEqual([]);
    // 205.1a : types de carte et de créature remplacés ; le supertype reste si l'original légendaire est copié.
    expect(data.typeLine.replace(/^Legendary /, "")).toBe("Creature — Eldrazi");
    expect(g.cards[ba]!.zone).toBe("battlefield");
  });
  it("aucun adversaire avec une créature : pas de jeton", () => {
    let g = toMain(newTestGame(2));
    let ba: string;
    [g, ba] = inHand(g, "p1", real("Benthic Anomaly"));
    g = mana(g, "p1", "CCCCCCU");
    g = act(g, "p1", { type: "castSpell", cardId: ba, targets: [] });
    g = drive(g);
    expect(g.players.p1!.zones.battlefield.some((id) => g.cards[id]!.isToken)).toBe(false);
  });
});
