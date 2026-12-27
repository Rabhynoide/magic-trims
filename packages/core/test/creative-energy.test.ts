import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import { goadersOf } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./creative-energy-oracle.json" with { type: "json" };

// Deck Creative Energy (Satya, Aetherflux Genius) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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
    manaValue: mv((c.manaCost ?? "").split(" // ").join("")),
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
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]?.cardChoice); i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
let firstTrigger: RegExp | undefined;
/** Fait avancer la partie : ordre des déclencheurs, cibles « up to » laissées vides, regards gardés dessus, priorité. */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      const ids = [...g.triggerOrder[0]!.ids];
      // Ordre choisi (603.3b) : les capacités dont le texte correspond à `firstTrigger` se résolvent d'abord.
      if (firstTrigger) ids.sort((a, b) => Number(firstTrigger!.test(g.cards[b]!.ability?.text ?? "")) - Number(firstTrigger!.test(g.cards[a]!.ability?.text ?? "")));
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids });
      continue;
    }
    const scry = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scry) {
      const shown = g.players[scry.controllerId]!.zones.library.slice(0, scry.scry!.count);
      g = act(g, scry.controllerId, { type: "scry", cardId: scry.instanceId, top: shown, bottom: [] });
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
/** Jusqu'à la phase principale du prochain tour de p1 (chapitres de saga, entretien). */
function nextMainP1(g: GameState, pick?: Parameters<typeof settle>[2]): GameState {
  g = endTurn(settle(g), "p1");
  for (let i = 0; i < 30 && !(g.turn.activePlayerId === "p1" && g.turn.step === "main1" && g.stack.length === 0); i++) {
    g = settle(g, 60, pick);
    if (g.turn.activePlayerId !== "p1") g = endTurn(g, g.turn.activePlayerId);
    else if (g.stack.length === 0 && g.turn.step !== "main1") g = act(g, "p1", { type: "nextStep" });
  }
  return settle(g, 60, pick);
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (_g: GameState, id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const creaturePower = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;

const castFree = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data);
  g = mana(g, playerId, data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, ""));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
const answer = (g: GameState, option: 1 | 2) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: [`choix:Option ${option}`] });
};
/** Jusqu'au début du combat de p1 (déclencheurs « at the beginning of combat on your turn »). */
function toCombat(g: GameState): GameState {
  for (let i = 0; i < 5 && g.turn.step !== "beginCombat"; i++) g = act(g, "p1", { type: "nextStep" });
  return settle(g);
}


function attackWith(g: GameState, playerId: string, ids: string[], defender: string): GameState {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  return act(g, playerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
}
const choose = (g: GameState, ids: string[]) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: ids });
};

const energy = (g: GameState, p = "p1") => g.players[p]!.counters.energy ?? 0;
const setEnergy = (g: GameState, n: number, p = "p1") => {
  g.players[p]!.counters.energy = n;
  return g;
};
const confirm = (g: GameState, yes = true) => {
  // Payer de l'énergie : décidé quand l'effet s'applique (608.2c).
  const rc = g.replacementChoice;
  if (rc?.options.some((o) => o.id === "pay")) return act(g, rc.playerId, { type: "chooseReplacement", optionId: yes ? "pay" : "no" });
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: yes ? [p.instanceId] : [] });
};

describe("Deck Creative Energy : support", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
  });
});

describe("Énergie (107.14, 122.1b)", () => {
  it("Aethertide Whale : six {E} à l'arrivée ; Izzet Generatorium en donne un de plus (614.1a)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Izzet Generatorium"));
    [g] = castFree(g, "p1", real("Aethertide Whale"));
    g = settle(g);
    expect(energy(g)).toBe(7);
  });
  it("Aether Refinery et Izzet Generatorium : le joueur qui reçoit choisit l'ordre des remplacements (616.1)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Aether Refinery"));
    [g] = put(g, "p1", real("Izzet Generatorium"), 1);
    [g] = castFree(g, "p1", real("Aethertide Whale"));
    g = settle(g);
    expect(g.replacementChoice).toBeTruthy();
    const first = g.replacementChoice!.options.find((o) => /Refinery/.test(o.label))!;
    g = act(g, "p1", { type: "chooseReplacement", optionId: first.id });
    g = settle(g);
    // Deux fois six (12), puis un de plus : 13.
    expect(energy(g)).toBe(13);
  });
  it("Roil Cartographer : payer six {E} est un coût ; sans assez d'énergie, l'activation est refusée", () => {
    let g = toMain(newTestGame(2));
    let roil: string;
    [g, roil] = put(g, "p1", real("Roil Cartographer"));
    setEnergy(g, 5);
    refuse(g, "p1", { type: "activateAbility", cardId: roil, index: 0 });
    setEnergy(g, 6);
    const hand = g.players.p1!.zones.hand.length;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: roil, index: 0 }));
    expect(energy(g)).toBe(0);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 3);
  });
  it("Izzet Generatorium : piocher seulement après avoir payé quatre {E} ce tour", () => {
    let g = toMain(newTestGame(2));
    let gen: string, roil: string;
    [g, gen] = put(g, "p1", real("Izzet Generatorium"));
    [g, roil] = put(g, "p1", real("Roil Cartographer"), 1);
    refuse(g, "p1", { type: "activateAbility", cardId: gen, index: 0 });
    setEnergy(g, 6);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: roil, index: 0 }));
    const hand = g.players.p1!.zones.hand.length;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: gen, index: 0 }));
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
  it("Confiscation Coup : payer l'énergie égale à la valeur de mana prend le contrôle", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = put(g, "p2", bear("A"));
    [g] = castFree(g, "p1", real("Confiscation Coup"), { targets: [card(g, a)] });
    g = settle(g);
    g = confirm(g);
    g = settle(g);
    expect(g.cards[a]!.controllerId).toBe("p1");
    expect(energy(g)).toBe(2);
    expect(g.log.map((l) => l.message).join("\n")).toContain("reçoit 4 marqueurs d'énergie.");
  });
  it("Payer de l'énergie : décidé quand l'effet s'applique, avec les {E} reçus plus tôt en quantité variable (608.2c)", () => {
    let g = toMain(newTestGame(2));
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", bear(`Ours ${i}`), i === 0 ? 0 : 1);
    setEnergy(g, 0);
    const hand = g.players.p1!.zones.hand.length;
    [g] = castFree(g, "p1", fakeCard("Recharge", { typeLine: "Sorcery", manaCost: "{U}", manaValue: 1, colors: ["U"], oracleText: "You get {E} for each creature you control, then you may pay {E}{E}{E}. If you do, draw two cards." }));
    g = settle(g);
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(["pay", "no"]);
    g = settle(confirm(g));
    expect(energy(g)).toBe(0);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 2);
  });
  it("Confiscation Coup : sans payer, rien ne change et l'énergie reste", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = put(g, "p2", bear("A"));
    [g] = castFree(g, "p1", real("Confiscation Coup"), { targets: [card(g, a)] });
    g = settle(g);
    g = confirm(g, false);
    g = settle(g);
    expect(g.cards[a]!.controllerId).toBe("p2");
    expect(energy(g)).toBe(4);
  });
});

/** Jusqu'au déclencheur des blessures de combat (aucun bloqueur). */
const toDamageTrigger = (g: GameState) => advanceUntil(g, (s) => s.stack.some((id) => s.cards[id]!.ability));
/** Jusqu'au choix demandé à l'étape de fin de p1. */
const toEndStep = (g: GameState) => advanceUntil(settle(g), (s) => s.turn.step === "end" && (!!s.replacementChoice || s.stack.some((id) => s.cards[id]!.cardChoice)), 40);
/** Donne à la carte n du dessus de la bibliothèque de `p` les données `data`. */
function onTop(g: GameState, p: string, data: CardData, n = 0): string {
  const id = g.players[p]!.zones.library[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
  return id;
}
const land = (name = "Terrain") => fakeCard(name, { typeLine: "Land", manaCost: "", manaValue: 0 });

describe("Cartes du deck", () => {
  it("Aetherworks Marvel : un artefact qui va au cimetière donne {E} ; six {E} : lancer un sort parmi les six du dessus, depuis la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let marvel: string, relic: string;
    [g, marvel] = put(g, "p1", real("Aetherworks Marvel"));
    [g, relic] = put(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact" }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: relic, to: "graveyard", force: true });
    g = settle(g);
    expect(energy(g)).toBe(1);
    setEnergy(g, 6);
    for (let i = 0; i < 6; i++) onTop(g, "p1", land(`T${i}`), i);
    const spell = onTop(g, "p1", bear("Sort"), 2);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: marvel, index: 0 }));
    expect(pending(g).cardChoice!.options).toEqual([spell]);
    g = choose(g, [spell]);
    g = settle(g);
    expect(g.pendingCast?.cardId).toBe(spell);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = settle(g);
    expect(g.cards[spell]!.zone).toBe("battlefield");
    expect(g.players.p1!.zones.library.slice(-5).every((id) => /^T/.test(g.cardData[g.cards[id]!.cardId]!.name))).toBe(true);
  });
  it("Aetherworks Marvel : renoncer au lancer met la carte dessous avec les autres", () => {
    let g = toMain(newTestGame(2));
    let marvel: string;
    [g, marvel] = put(g, "p1", real("Aetherworks Marvel"));
    setEnergy(g, 6);
    const spell = onTop(g, "p1", bear("Sort"), 0);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: marvel, index: 0 }));
    g = choose(g, [spell]);
    g = settle(g);
    g = act(g, "p1", { type: "declineCast", cardId: spell });
    expect(g.cards[spell]!.zone).toBe("library");
    expect(g.players.p1!.zones.library.slice(-6)).toContain(spell);
  });
  it("Aetherworks Marvel : la carte non lancée est mêlée au hasard aux autres cartes du dessous", () => {
    let g = toMain(newTestGame(2));
    let marvel: string;
    [g, marvel] = put(g, "p1", real("Aetherworks Marvel"));
    setEnergy(g, 6);
    for (let i = 0; i < 6; i++) onTop(g, "p1", land(`T${i}`), i);
    const spell = onTop(g, "p1", bear("Sort"), 0);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: marvel, index: 0 }));
    g = choose(g, [spell]);
    g = settle(g);
    const positions = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const h = act({ ...structuredClone(g), rngState: seed * 7919 }, "p1", { type: "declineCast", cardId: spell });
      const bottom = h.players.p1!.zones.library.slice(-6);
      expect(bottom).toContain(spell);
      expect(bottom.filter((id) => id !== spell).every((id) => /^T/.test(h.cardData[h.cards[id]!.cardId]!.name))).toBe(true);
      positions.add(bottom.indexOf(spell));
    }
    expect(positions.size).toBeGreaterThan(1);
  });
  it("Coalition Relic : à la première phase principale, retire ses marqueurs de charge et ajoute autant de mana", () => {
    let g = newTestGame(2);
    let relic: string;
    [g, relic] = put(g, "p1", real("Coalition Relic"));
    g.cards[relic]!.counters.charge = 2;
    g = toMain(g);
    g = settle(g);
    if (g.pendingMana) g = act(g, "p1", { type: "chooseMana", mana: ["R", "G"] });
    expect(g.cards[relic]!.counters.charge ?? 0).toBe(0);
    const pool = g.players.p1!.manaPool;
    expect(Object.values(pool).reduce((a, b) => a + b, 0)).toBe(2);
  });
  it("Combustible Gearhulk : l'adversaire ciblé choisit ; s'il refuse la pioche, meule de trois et blessures égales à leur valeur de mana", () => {
    let g = toMain(newTestGame(2));
    for (let i = 0; i < 3; i++) onTop(g, "p1", fakeCard(`M${i}`, { manaValue: i + 1, manaCost: `{${i + 1}}` }), i);
    let hulk: string;
    [g, hulk] = castFree(g, "p1", real("Combustible Gearhulk"));
    g = settle(g, 60, () => [{ kind: "player", id: "p2" }]);
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    const life = g.players.p2!.life;
    g = answer(g, 2);
    g = settle(g);
    expect(g.players.p2!.life).toBe(life - 6);
    expect(g.cards[hulk]!.zone).toBe("battlefield");
  });
  it("Combustible Gearhulk : si l'adversaire accepte, je pioche trois cartes", () => {
    let g = toMain(newTestGame(2));
    [g] = castFree(g, "p1", real("Combustible Gearhulk"));
    g = settle(g, 60, () => [{ kind: "player", id: "p2" }]);
    const hand = g.players.p1!.zones.hand.length;
    const life = g.players.p2!.life;
    g = answer(g, 1);
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 3);
    expect(g.players.p2!.life).toBe(life);
  });
  it("Brudiclad : crée un Myr puis chaque autre jeton devient une copie du jeton choisi (pour toujours)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Brudiclad, Telchor Engineer"));
    [g] = castFree(g, "p1", real("Scurry of Gremlins"));
    g = settle(g);
    const gremlin = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.isToken && /Gremlin/.test(g.cardData[g.cards[id]!.cardId]!.name))!;
    g = toCombat(g);
    expect(pending(g).cardChoice!.options).toContain(gremlin);
    expect(pending(g).cardChoice!.options.length).toBe(3);
    g = choose(g, [gremlin]);
    g = settle(g);
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens.length).toBe(3);
    expect(tokens.every((id) => /Gremlin/.test(g.cardData[g.cards[id]!.cardId]!.name))).toBe(true);
    g = endTurn(g, "p1");
    expect(tokens.every((id) => /Gremlin/.test(g.cardData[g.cards[id]!.cardId]!.name))).toBe(true);
  });
  it("Satya : jeton copie engagé et attaquant ; à l'étape de fin, sacrifié sauf si on paie sa valeur de mana en {E}", () => {
    let g = toMain(newTestGame(2));
    let satya: string, a: string;
    [g, satya] = put(g, "p1", real("Satya, Aetherflux Genius"));
    [g, a] = put(g, "p1", bear("Gardien"), 1);
    g = attackWith(g, "p1", [satya], "p2");
    g = settle(g, 60, () => [card(g, a)]);
    const copy = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
    expect(g.cards[copy]!.tapped).toBe(true);
    expect(g.combat?.attackers[copy]).toBe("p2");
    expect(energy(g)).toBe(2);
    g = toEndStep(g);
    g = confirm(g);
    g = settle(g);
    expect(g.cards[copy]!.zone).toBe("battlefield");
    expect(energy(g)).toBe(0);
  });
  it("Grenzo : blessures de combat à un joueur, mode 1 : provoquer une créature de ce joueur", () => {
    let g = toMain(newTestGame(2));
    let grenzo: string, b: string;
    [g, grenzo] = put(g, "p1", real("Grenzo, Havoc Raiser"));
    [g, b] = put(g, "p2", bear("B"));
    g = attackWith(g, "p1", [grenzo], "p2");
    g = toDamageTrigger(g);
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability)!;
    g = act(g, "p1", { type: "chooseModes", cardId: trig.instanceId, modes: [0] });
    g = settle(g, 60, () => [card(g, b)]);
    expect(goadersOf(g, g.cards[b]!)).toEqual(["p1"]);
  });
  it("Grenzo : mode 2 : exile le dessus de sa bibliothèque, lançable ce tour avec du mana de n'importe quel type", () => {
    let g = toMain(newTestGame(2));
    let grenzo: string;
    [g, grenzo] = put(g, "p1", real("Grenzo, Havoc Raiser"));
    const top = onTop(g, "p2", fakeCard("Sort bleu", { typeLine: "Artifact", manaCost: "{U}{U}", manaValue: 2 }), 0);
    g = attackWith(g, "p1", [grenzo], "p2");
    g = toDamageTrigger(g);
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability)!;
    g = act(g, "p1", { type: "chooseModes", cardId: trig.instanceId, modes: [1] });
    g = settle(g);
    expect(g.cards[top]!.zone).toBe("exile");
    expect(g.cards[top]!.castPermission?.anyColor).toBe(true);
    for (let i = 0; i < 5 && g.turn.step !== "main2"; i++) g = settle(act(g, "p1", { type: "nextStep" }));
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "castSpell", cardId: top });
    g = settle(g);
    expect(g.cards[top]!.zone).toBe("battlefield");
    expect(g.cards[top]!.controllerId).toBe("p1");
  });
  it("Amped Raptor : lancé depuis la main, exile jusqu'à un non-terrain, à lancer en payant sa valeur de mana en {E}", () => {
    let g = toMain(newTestGame(2));
    onTop(g, "p1", land("T0"), 0);
    const spell = onTop(g, "p1", bear("Sort"), 1);
    [g] = castFree(g, "p1", real("Amped Raptor"));
    g = settle(g);
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.pendingCast?.cardId).toBe(spell);
    expect(energy(g)).toBe(2);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    expect(energy(g)).toBe(0);
    g = settle(g);
    expect(g.cards[spell]!.zone).toBe("battlefield");
  });
  it("Amped Raptor : mis sur le champ de bataille sans être lancé, n'exile rien", () => {
    let g = toMain(newTestGame(2));
    const spell = onTop(g, "p1", bear("Sort"), 0);
    [g] = put(g, "p1", real("Amped Raptor"));
    g = settle(g);
    expect(g.cards[spell]!.zone).toBe("library");
    expect(energy(g)).toBe(2);
  });
  it("Aurora Shifter : paie {E}{E} au début du combat, devient une copie et garde ses deux capacités", () => {
    let g = toMain(newTestGame(2));
    let shifter: string, a: string;
    [g, shifter] = put(g, "p1", real("Aurora Shifter"));
    [g, a] = put(g, "p1", fakeCard("Géant", { typeLine: "Creature — Giant", power: "5", toughness: "5" }), 1);
    setEnergy(g, 2);
    g = toCombat(g);
    g = confirm(g);
    g = settle(g, 60, () => [card(g, a)]);
    expect(energy(g)).toBe(0);
    expect(creatureStats(g, g.cards[shifter]!).power).toBe(5);
    const text = g.cardData[g.cards[shifter]!.cardId]!.oracleText;
    expect(text).toMatch(/you may pay \{E\}\{E\}/);
    expect(text).toMatch(/you get that many \{E\}/);
    void hasKeyword;
  });
});

describe("Cartes du deck (suite)", () => {
  it("Satya : sans payer l'énergie, le jeton est sacrifié à l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    let satya: string, a: string;
    [g, satya] = put(g, "p1", real("Satya, Aetherflux Genius"));
    [g, a] = put(g, "p1", bear("Gardien"), 1);
    g = attackWith(g, "p1", [satya], "p2");
    g = settle(g, 60, () => [card(g, a)]);
    const copy = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
    g = toEndStep(g);
    g = confirm(g, false);
    g = settle(g);
    expect(g.cards[copy]).toBeUndefined();
    expect(energy(g)).toBe(2);
  });
  it("Demolition Field : détruit un terrain non de base adverse ; chacun peut chercher un terrain de base", () => {
    let g = toMain(newTestGame(2));
    let field: string, nb: string;
    [g, field] = put(g, "p1", real("Demolition Field"));
    [g, nb] = put(g, "p2", fakeCard("Tour", { typeLine: "Land", manaCost: "", manaValue: 0 }));
    const basic2 = onTop(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 }), 3);
    const basic1 = onTop(g, "p1", fakeCard("Island", { typeLine: "Basic Land — Island", manaCost: "", manaValue: 0 }), 3);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: field, index: 0, targets: [card(g, nb)] });
    g = settle(g);
    for (let i = 0; i < 4 && g.stack.some((id) => g.cards[id]!.cardChoice); i++) {
      const p = pending(g);
      const want = p.cardChoice!.options.filter((id) => id === basic1 || id === basic2);
      g = choose(g, want.slice(0, 1));
      g = settle(g);
    }
    expect(g.cards[nb]!.zone).toBe("graveyard");
    expect(g.cards[basic2]!.zone).toBe("battlefield");
    expect(g.cards[basic1]!.zone).toBe("battlefield");
    expect(g.cards[field]!.zone).toBe("graveyard");
  });
  it("Myr Battlesphere : engager X Myr donne +X/+0 et X blessures au joueur attaqué", () => {
    let g = toMain(newTestGame(2));
    let sphere: string;
    [g, sphere] = castFree(g, "p1", real("Myr Battlesphere"));
    g = settle(g);
    const myrs = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(myrs.length).toBe(4);
    delete g.cards[sphere]!.summoningSick;
    g = attackWith(g, "p1", [sphere], "p2");
    g = settle(g);
    const life = g.players.p2!.life;
    g = choose(g, myrs.slice(0, 3));
    g = settle(g);
    expect(g.players.p2!.life).toBe(life - 3);
    expect(creatureStats(g, g.cards[sphere]!).power).toBe(7);
    expect(myrs.slice(0, 3).every((id) => g.cards[id]!.tapped)).toBe(true);
  });
  it("Skyclave Apparition : exile un permanent ; en partant, son propriétaire crée un jeton X/X (X = valeur de mana)", () => {
    let g = toMain(newTestGame(2));
    let a: string, sky: string;
    [g, a] = put(g, "p2", fakeCard("Trois", { typeLine: "Creature — Bear", power: "3", toughness: "3", manaCost: "{2}{G}", manaValue: 3 }));
    [g, sky] = castFree(g, "p1", real("Skyclave Apparition"));
    g = settle(g, 60, () => [card(g, a)]);
    expect(g.cards[a]!.zone).toBe("exile");
    g = act(g, "p1", { type: "moveCard", cardId: sky, to: "graveyard", force: true });
    g = settle(g);
    const token = g.players.p2!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
    expect(creatureStats(g, g.cards[token]!).power).toBe(3);
  });
  it("Hourglass of the Lost : retirer X marqueurs de temps et l'exiler rend chaque permanent de valeur de mana X", () => {
    let g = toMain(newTestGame(2));
    let glass: string, two: string, one: string;
    [g, glass] = put(g, "p1", real("Hourglass of the Lost"));
    [g, two] = put(g, "p1", bear("Deux"), 1);
    [g, one] = put(g, "p1", fakeCard("Un", { typeLine: "Artifact", manaValue: 1 }), 2);
    g = act(g, "p1", { type: "moveCard", cardId: two, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: one, to: "graveyard", force: true });
    g.cards[glass]!.counters.time = 3;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: glass, index: 1, x: 2 } as GameAction));
    expect(g.cards[glass]!.zone).toBe("exile");
    expect(g.cards[two]!.zone).toBe("battlefield");
    expect(g.cards[one]!.zone).toBe("graveyard");
  });
  it("Filigree Racer : en payant {E}{E}, un éphémère du cimetière gagne le jump-start ce tour", () => {
    let g = toMain(newTestGame(2));
    let racer: string, bolt: string;
    [g, racer] = put(g, "p1", real("Filigree Racer"));
    [g, bolt] = put(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "You gain 3 life." }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: bolt, to: "graveyard", force: true });
    g = settle(g);
    setEnergy(g, 2);
    g.cardData[g.cards[racer]!.cardId] = { ...g.cardData[g.cards[racer]!.cardId]!, typeLine: "Artifact Creature — Vehicle", power: "4", toughness: "3" };
    g = attackWith(g, "p1", [racer], "p2");
    g = confirm(settle(g));
    g = settle(g, 60, () => [card(g, bolt)]);
    expect(g.cards[bolt]!.jumpStartTurn).toBe(g.turn.number);
    expect(energy(g)).toBe(0);
  });
});
