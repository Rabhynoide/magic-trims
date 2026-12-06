import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./quandrix-oracle.json" with { type: "json" };

// Deck Quandrix Unlimited (Zimone, Infinite Analyst) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; faces?: unknown };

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

describe("Deck Quandrix Unlimited : support", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
  });
});

describe("X des sorts (107.3, 601.2b)", () => {
  it("Primo, the Unbounded arrive avec deux fois X marqueurs ; Lifeblood Hydra en arrive avec X", () => {
    let g = toMain(newTestGame(2));
    let primo: string;
    [g, primo] = cast(g, real("Primo, the Unbounded"), { x: 3 });
    g = settle(g);
    expect(plus(g, primo)).toBe(6);
    expect(hasKeyword(g, g.cards[primo]!, "trample")).toBe(true);
  });
  it("Silkguard : au plus X cibles (« each of up to X target creatures »)", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", bear("Ours B"), 1);
    const [g1] = inHand(g, "p1", real("Silkguard"), 2);
    const id = g1.players.p1!.zones.hand[2]!;
    expect(refuse(mana(g1, "p1", "CG"), "p1", { type: "castSpell", cardId: id, x: 1, targets: [card(a), card(b)] })).toBeTruthy();
    [g] = cast(g, real("Silkguard"), { x: 2, targets: [card(a), card(b)] }, "p1", 2);
    g = settle(g);
    expect([plus(g, a), plus(g, b)]).toEqual([1, 1]);
    expect(hasKeyword(g, g.cards[a]!, "hexproof")).toBe(true);
  });
  it("Curse of the Swine : exactement X cibles ; chaque contrôleur crée un Sanglier 2/2 par créature exilée", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p2", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"), 1);
    const [g1] = inHand(g, "p1", real("Curse of the Swine"));
    expect(refuse(mana(g1, "p1", "CCUU"), "p1", { type: "castSpell", cardId: g1.players.p1!.zones.hand[0]!, x: 2, targets: [card(a)] })).toBeTruthy();
    [g] = cast(g, real("Curse of the Swine"), { x: 2, targets: [card(a), card(b)] });
    g = settle(g);
    expect(g.cards[a]?.zone ?? "exile").toBe("exile");
    expect(tokensNamed(g, "p2", /Boar/)).toHaveLength(2);
  });
  it("Entrancing Melody : la cible doit avoir une valeur de mana égale à X", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p2", bear());
    const [g1] = inHand(g, "p1", real("Entrancing Melody"));
    expect(refuse(mana(g1, "p1", "CCCUU"), "p1", { type: "castSpell", cardId: g1.players.p1!.zones.hand[0]!, x: 3, targets: [card(ours)] })).toMatch(/Cible invalide|cible/i);
    [g] = cast(g, real("Entrancing Melody"), { x: 2, targets: [card(ours)] });
    g = settle(g);
    expect(g.cards[ours]!.controllerId).toBe("p1");
  });
  it("Open the Way : X ne peut pas dépasser le nombre de joueurs ; les terrains révélés arrivent engagés", () => {
    let g = toMain(newTestGame(2));
    const [g1] = inHand(g, "p1", real("Open the Way"));
    expect(refuse(mana(g1, "p1", "CCCGG"), "p1", { type: "castSpell", cardId: g1.players.p1!.zones.hand[0]!, x: 3 })).toBeTruthy();
    const lib = g.players.p1!.zones.library;
    const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 });
    for (const i of [1, 3]) g.cardData[g.cards[lib[i]!]!.cardId] = { ...forest, id: g.cards[lib[i]!]!.cardId };
    const lands = [lib[1]!, lib[3]!];
    [g] = cast(g, real("Open the Way"), { x: 2 });
    g = settle(g);
    for (const id of lands) {
      expect(g.cards[id]!.zone).toBe("battlefield");
      expect(g.cards[id]!.tapped).toBe(true);
    }
  });
  it("Hydroid Krasis : en le lançant, gagne la moitié de X en PV et pioche la moitié de X (arrondi inférieur)", () => {
    let g = toMain(newTestGame(2));
    const life = g.players.p1!.life;
    let krasis: string;
    [g, krasis] = cast(g, real("Hydroid Krasis"), { x: 5 });
    const hand = g.players.p1!.zones.hand.length;
    g = settle(g);
    expect(g.players.p1!.life).toBe(life + 2);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
    expect(plus(g, krasis)).toBe(5);
  });
  it("The Goose Mother : la moitié de X Nourritures, arrondi supérieur", () => {
    let g = toMain(newTestGame(2));
    [g] = cast(g, real("The Goose Mother"), { x: 3 });
    g = settle(g);
    expect(tokensNamed(g, "p1", /Food/)).toHaveLength(2);
  });
  it("Commander's Insight : X cartes plus une par lancement de commandant depuis la zone de commandement", () => {
    let g = toMain(newTestGame(2));
    g.players.p1!.commanderCasts = { cmd: 2 };
    [g] = cast(g, real("Commander's Insight"), { x: 1, targets: [player("p1")] });
    const hand = g.players.p1!.zones.hand.length;
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 3);
  });
  it("Kinetic Ooze : détruit un artefact de valeur de mana X ou moins", () => {
    let g = toMain(newTestGame(2));
    let relic: string;
    [g, relic] = put(g, "p2", fakeCard("Relique", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3 }));
    let ooze: string;
    [g, ooze] = cast(g, real("Kinetic Ooze"), { x: 3 });
    g = settle(g, 80, () => [card(relic)]);
    expect(plus(g, ooze)).toBe(3);
    expect(g.cards[relic]?.zone ?? "graveyard").toBe("graveyard");
  });
});

describe("Marqueurs +1/+1", () => {
  it("Benevolent Hydra et Ozolith : un marqueur de plus chacun sur une autre créature (614.1a)", () => {
    let g = toMain(newTestGame(2));
    let ozolith: string, ours: string;
    [g] = put(g, "p1", real("Benevolent Hydra"));
    [g, ozolith] = put(g, "p1", real("Ozolith, the Shattered Spire"), 1);
    [g, ours] = put(g, "p1", bear(), 2);
    g = mana(g, "p1", "CG");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: ozolith, index: 0, targets: [card(ours)] }));
    expect(plus(g, ours)).toBe(3);
  });
  it("Tanazir Quandrix double les marqueurs d'une créature (701.10e : c'est en mettre autant)", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p1", bear());
    g.cards[ours]!.counters["+1/+1"] = 3;
    [g] = cast(g, real("Tanazir Quandrix"), {}, "p1", 1);
    g = settle(g, 80, () => [card(ours)]);
    expect(plus(g, ours)).toBe(6);
  });
  it("Grove's Bounty : X marqueurs répartis entre les cibles (601.2d)", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", bear("Ours B"), 1);
    [g] = cast(g, real("Elusive Otter"), { face: 1, x: 3, targets: [card(a), card(a), card(b)] }, "p1", 2);
    g = settle(g);
    expect([plus(g, a), plus(g, b)]).toEqual([2, 1]);
  });
  it("Lattice Library : arrive avec X marqueurs d'étude et crée une Fractale avec autant de marqueurs", () => {
    let g = toMain(newTestGame(2));
    [g] = cast(g, real("Lattice Library"), { x: 2 });
    g = settle(g);
    const fractal = tokensNamed(g, "p1", /Fractal/);
    expect(fractal).toHaveLength(1);
    expect(plus(g, fractal[0]!)).toBe(2);
  });
  it("Oversimplify : chaque joueur crée une Fractale avec la force totale de ses créatures exilées", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", bear("Ours A"));
    [g] = put(g, "p2", bear("Ours B"));
    [g] = put(g, "p2", bear("Ours C"), 1);
    [g] = cast(g, real("Oversimplify"), {}, "p1", 1);
    g = settle(g);
    const mine = tokensNamed(g, "p1", /Fractal/);
    const theirs = tokensNamed(g, "p2", /Fractal/);
    expect(plus(g, mine[0]!)).toBe(2);
    expect(plus(g, theirs[0]!)).toBe(4);
  });
  it("Lifeblood Hydra : en mourant, gagne des PV et pioche autant que sa force", () => {
    let g = toMain(newTestGame(2));
    let hydra: string;
    [g, hydra] = cast(g, real("Lifeblood Hydra"), { x: 3 });
    g = settle(g);
    const life = g.players.p1!.life;
    const hand = g.players.p1!.zones.hand.length;
    g = settle(act(g, "p1", { type: "moveCard", cardId: hydra, to: "graveyard" }));
    expect(g.players.p1!.life).toBe(life + 3);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 3);
  });
});

describe("Force et endurance de base (613.4b)", () => {
  it("Biomass Mutation : les créatures ont une force et une endurance de base X/X, les marqueurs s'ajoutent", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p1", bear());
    g.cards[ours]!.counters["+1/+1"] = 1;
    [g] = cast(g, real("Biomass Mutation"), { x: 5 }, "p1", 1);
    g = settle(g);
    expect([stats(g, ours).power, stats(g, ours).toughness]).toEqual([6, 6]);
  });
});

describe("Préparé (722) et Channel", () => {
  it("Yavimaya Bloomsage devient préparé ; la copie de Channel se lance, et permet de payer 1 PV pour {C}", () => {
    let g = toMain(newTestGame(2));
    let bloom: string, big: string;
    [g, bloom] = put(g, "p1", real("Yavimaya Bloomsage"));
    [g, big] = put(g, "p1", fakeCard("Géant", { typeLine: "Creature — Giant", power: "6", toughness: "6" }), 1);
    g = advanceUntil(g, (s) => s.turn.step === "end" || s.stack.some((id) => s.cards[id]!.ability?.needsTargets));
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    g = settle(act(g, "p1", { type: "chooseTargets", cardId: trigger.instanceId, targets: [card(big)] }));
    expect(g.cards[bloom]!.prepared).toBeTruthy();
    const copy = g.cards[bloom]!.prepared!;
    expect(g.cards[copy]!.zone).toBe("exile");
    // La copie est un rituel : elle se lance au tour suivant de p1, en phase principale.
    g = mana(g, "p1", "GG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: copy, face: 1 })).toBeTruthy();
    g = endTurn(endTurn(settle(g), "p1"), "p2");
    g = advanceUntil(g, (s) => s.turn.step === "main1", 10);
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "castSpell", cardId: copy, face: 1 });
    expect(g.cards[bloom]!.prepared).toBeUndefined();
    g = settle(g);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "payLifeForMana" });
    expect(g.players.p1!.life).toBe(life - 1);
    expect(g.players.p1!.manaPool.C).toBe(1);
    let next = advanceUntil(g, (s) => s.stack.some((id) => s.cards[id]!.ability?.needsTargets), 20);
    next = advanceUntil(settle(next, 80, () => [card(bloom)]), (s) => s.turn.activePlayerId === "p2", 20);
    expect(refuse(next, "p1", { type: "payLifeForMana" })).toMatch(/Aucun effet/);
  });
});

describe("Mana", () => {
  it("Elementalist's Palette : le mana réservé ne paie qu'un coût qui contient {X}", () => {
    let g = toMain(newTestGame(2));
    let palette: string;
    [g, palette] = put(g, "p1", real("Elementalist's Palette"));
    g.cards[palette]!.counters.charge = 2;
    g = act(g, "p1", { type: "activateAbility", cardId: palette, index: 0 });
    expect(g.players.p1!.restrictedMana?.filter((r) => r.xCost)).toHaveLength(2);
    // Un sort sans X ne peut pas utiliser ce mana.
    const [g1, ours] = inHand(g, "p1", bear("Ours", "{2}"));
    expect(refuse(g1, "p1", { type: "castSpell", cardId: ours })).toMatch(/mana/);
    // Un sort avec X, oui (X = 1, {G} en plus).
    g = mana(g, "p1", "G");
    let krasisLike: string;
    [g, krasisLike] = inHand(g, "p1", real("Primal Might"));
    let target: string;
    [g, target] = put(g, "p1", bear(), 1);
    g = act(g, "p1", { type: "castSpell", cardId: krasisLike, x: 2, targets: [card(target)] });
    expect(g.players.p1!.restrictedMana ?? []).toHaveLength(0);
  });
  it("Astral Cornucopia : une couleur choisie, un mana par marqueur de charge", () => {
    let g = toMain(newTestGame(2));
    let corn: string;
    [g, corn] = cast(g, real("Astral Cornucopia"), { x: 2 });
    g = settle(g);
    expect(g.cards[corn]!.counters.charge).toBe(2);
    g = act(g, "p1", { type: "activateAbility", cardId: corn, index: 0, color: "U" });
    expect(g.players.p1!.manaPool.U).toBe(2);
  });
  it("Opal Palace : couleur de l'identité du commandant ; le commandant arrive avec un marqueur par lancement depuis la zone de commandement", () => {
    let g = toMain(newTestGame(2));
    const cmd = g.players.p1!.zones.command[0]!;
    g.cardData[g.cards[cmd]!.cardId] = { ...bear("Chef", "{G}"), id: g.cards[cmd]!.cardId, typeLine: "Legendary Creature — Elf", colorIdentity: ["G"] };
    let palace: string;
    [g, palace] = put(g, "p1", real("Opal Palace"));
    g = mana(g, "p1", "C");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: palace, index: 0, color: "U" })).toMatch(/identité/);
    g = act(g, "p1", { type: "activateAbility", cardId: palace, index: 0, color: "G" });
    g = act(g, "p1", { type: "castSpell", cardId: cmd });
    g = settle(g);
    expect(g.cards[cmd]!.zone).toBe("battlefield");
    expect(plus(g, cmd)).toBe(1);
  });
  it("Study Hall : le mana dépensé pour le commandant déclenche un regard X", () => {
    let g = toMain(newTestGame(2));
    const cmd = g.players.p1!.zones.command[0]!;
    g.cardData[g.cards[cmd]!.cardId] = { ...bear("Chef", "{G}"), id: g.cards[cmd]!.cardId, typeLine: "Legendary Creature — Elf", colorIdentity: ["G"] };
    let hall: string;
    [g, hall] = put(g, "p1", real("Study Hall"));
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: hall, index: 0, color: "G" });
    g = act(g, "p1", { type: "castSpell", cardId: cmd });
    expect(g.stack).toHaveLength(2);
    expect(g.cards[g.stack.at(-1)!]!.ability?.sourceName).toBe("Study Hall");
  });
});

describe("Unbound Flourishing", () => {
  it("double X d'un sort de permanent : Primordial Hydra arrive avec 2X marqueurs", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Unbound Flourishing"));
    let hydra: string;
    [g, hydra] = cast(g, real("Primordial Hydra"), { x: 2 }, "p1", 1);
    g = settle(g);
    expect(plus(g, hydra)).toBe(4);
  });
  it("copie un éphémère dont le coût contient {X}", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Unbound Flourishing"));
    [g] = cast(g, real("Commander's Insight"), { x: 1, targets: [player("p1")] }, "p1", 1);
    const hand = g.players.p1!.zones.hand.length;
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });
});

describe("Zimone", () => {
  it("Zimone, Infinite Analyst : le premier sort avec {X} coûte {1} de moins par marqueur, puis elle prend deux marqueurs", () => {
    let g = toMain(newTestGame(2));
    let zimone: string;
    [g, zimone] = put(g, "p1", real("Zimone, Infinite Analyst"));
    g.cards[zimone]!.counters["+1/+1"] = 2;
    let ooze: string;
    [g, ooze] = inHand(g, "p1", real("Kinetic Ooze"), 1);
    // X = 2, {G} : {2}{G} moins {2}.
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: ooze, x: 2 });
    g = settle(g);
    expect(plus(g, zimone)).toBe(4);
  });
  it("Zimone, All-Questioning : un terrain arrivé ce tour et un nombre premier de terrains créent Primo avec autant de marqueurs", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Zimone, All-Questioning"));
    const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 });
    [g] = put(g, "p1", forest, 1);
    let land: string;
    [g, land] = inHand(g, "p1", forest, 1);
    g = act(g, "p1", { type: "playLand", cardId: land });
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length === 0 && !s.triggerOrder?.length, 40);
    g = settle(g);
    const primo = tokensNamed(g, "p1", /Primo/);
    expect(primo).toHaveLength(1);
    expect(plus(g, primo[0]!)).toBe(2);
  });
});

describe("Choix pendant la résolution", () => {
  it("Expansion Algorithm : proliférer X fois, un choix par prolifération (701.34)", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p1", bear());
    g.cards[ours]!.counters["+1/+1"] = 1;
    [g] = cast(g, real("Expansion Algorithm"), { x: 2 }, "p1", 1);
    g = settle(g);
    expect(pending(g).cardChoice!.label).toMatch(/Prolifération 1 sur 2/);
    g = choose(g, [ours]);
    g = settle(choose(g, [ours]));
    expect(plus(g, ours)).toBe(3);
  });
  it("Zimone's Hypothesis : un marqueur, puis impair ou pair ; les créatures de cette parité retournent en main (zéro est pair)", () => {
    let g = toMain(newTestGame(2));
    let ours: string, zero: string;
    [g, ours] = put(g, "p1", bear());
    [g, zero] = put(g, "p2", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "4" }));
    [g] = cast(g, real("Zimone's Hypothesis"), {}, "p1", 1);
    g = settle(g);
    g = choose(g, [ours]);
    const odd = pending(g).cardChoice!.options.find((o) => /Impair/.test(o))!;
    g = settle(choose(g, [odd]));
    expect(g.cards[ours]!.zone).toBe("hand");
    expect(g.cards[zero]!.zone).toBe("battlefield");
  });
  it("Nexus Mentality : déplacer tous les marqueurs d'un permanent sur un autre", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", bear("Ours B"), 1);
    g.cards[a]!.counters["+1/+1"] = 2;
    [g] = cast(g, real("Nexus Mentality"), { modes: [0], targets: [card(a), card(b)] }, "p1", 2);
    g = settle(g);
    expect([plus(g, a), plus(g, b)]).toEqual([0, 2]);
  });
  it("Nexus Mentality : retirer tous les marqueurs et piocher une carte par marqueur retiré", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    g.cards[a]!.counters["+1/+1"] = 2;
    [g] = cast(g, real("Nexus Mentality"), { modes: [1], targets: [card(a)] }, "p1", 1);
    const hand = g.players.p1!.zones.hand.length;
    g = settle(g);
    expect(plus(g, a)).toBe(0);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });
  it("Animist's Awakening : les terrains parmi les X cartes arrivent engagés ; maîtrise des sorts : ils se dégagent", () => {
    let g = toMain(newTestGame(2));
    const lib = g.players.p1!.zones.library;
    const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 });
    g.cardData[g.cards[lib[0]!]!.cardId] = { ...forest, id: g.cards[lib[0]!]!.cardId };
    const land = lib[0]!;
    const sorcery = fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "{1}" });
    for (const n of [1, 2]) {
      let id: string;
      [g, id] = inHand(g, "p1", sorcery, n);
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    }
    [g] = cast(g, real("Animist's Awakening"), { x: 3 });
    g = settle(g);
    expect(g.cards[land]!.zone).toBe("battlefield");
    expect(g.cards[land]!.tapped).toBe(false);
  });
});
