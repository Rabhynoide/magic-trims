import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { stackDecision } from "../src/bot.js";
import deck from "./planeswalker-party-oracle.json" with { type: "json" };

// Deck Planeswalker Party (Commodore Guff) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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

/** Répond « oui » (ou « non ») à la capacité facultative en attente. */
const accept = (g: GameState, yes = true) => {
  const d = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
  return act(g, d.controllerId, { type: "decideOptional", cardId: d.instanceId, accept: yes });
};
const loyalty = (g: GameState, id: string) => g.cards[id]!.counters.loyalty ?? 0;
const counters = (g: GameState, id: string, kind: string) => g.cards[id]!.counters[kind] ?? 0;
const pw = (name = "Marcheur", loy = "3") => fakeCard(name, { typeLine: "Legendary Planeswalker — Testeur", loyalty: loy, manaCost: "{3}", manaValue: 3, oracleText: "+1: You gain 1 life.\n−1: Draw a card." });

describe("Deck Planeswalker Party : support", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
  });
});

describe("Briques communes", () => {
  it("Nevinyrral's Disk : détruit artefacts, créatures et enchantements, pas les terrains ni les planeswalkers", () => {
    let g = toMain(newTestGame(2));
    let disk: string, bearId: string, walker: string;
    [g, disk] = put(g, "p1", real("Nevinyrral's Disk"));
    g.cards[disk]!.tapped = false;
    [g, bearId] = put(g, "p2", bear(), 0);
    [g, walker] = put(g, "p1", pw(), 1);
    g = mana(g, "p1", "C");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: disk, index: 0 }));
    expect(g.cards[disk]!.zone).toBe("graveyard");
    expect(g.cards[bearId]!.zone).toBe("graveyard");
    expect(g.cards[walker]!.zone).toBe("battlefield");
  });
  it("Mobilized District : coûte {1} de moins par créature légendaire et par planeswalker", () => {
    let g = toMain(newTestGame(2));
    let d: string;
    [g, d] = put(g, "p1", real("Mobilized District"));
    [g] = put(g, "p1", pw("A"), 1);
    [g] = put(g, "p1", fakeCard("Héros", { typeLine: "Legendary Creature — Human", power: "1", toughness: "1" }), 2);
    [g] = put(g, "p1", bear(), 3);
    g = mana(g, "p1", "CC");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: d, index: 0 }));
    expect(creatureStats(g, g.cards[d]!).power).toBe(3);
  });
  it("Oath of Jace : regard X, X = nombre de planeswalkers", () => {
    let g = toMain(newTestGame(2));
    // Seulement la ligne testée (l'arrivée fait piocher et défausser).
    [g] = put(g, "p1", fakeCard("Oath of Jace", { typeLine: "Legendary Enchantment", oracleText: real("Oath of Jace").oracleText.split("\n")[1]! }));
    [g] = put(g, "p1", pw("A"), 1);
    [g] = put(g, "p1", pw("B"), 2);
    g = settle(g);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    let seen = 0;
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) {
      const s = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
      if (s) { seen = s.scry!.count; break; }
      if (g.stack.length) g = act(g, g.priority!.playerId, { type: "passPriority" });
      else g = act(g, "p1", { type: "nextStep" });
    }
    expect(seen).toBe(2);
  });
  it("Ajani Steadfast −2 : +1/+1 sur chaque créature, loyauté sur chaque autre planeswalker", () => {
    let g = toMain(newTestGame(2));
    let ajani: string, b: string, other: string;
    [g, ajani] = put(g, "p1", real("Ajani Steadfast"));
    [g, b] = put(g, "p1", bear(), 1);
    [g, other] = put(g, "p1", pw("A"), 2);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: ajani, index: 1 }));
    expect(counters(g, b, "+1/+1")).toBe(1);
    expect(loyalty(g, other)).toBe(4);
    expect(loyalty(g, ajani)).toBe(2);
  });
  it("Oath of Gideon : chaque planeswalker arrive avec un marqueur de loyauté en plus", () => {
    let g = toMain(newTestGame(2));
    let w: string;
    [g] = put(g, "p1", real("Oath of Gideon"));
    g = settle(g);
    [g, w] = put(g, "p1", pw("A"), 1);
    expect(loyalty(g, w)).toBe(4);
  });
  it("Gatewatch Beacon : déplace un marqueur de loyauté sur le planeswalker qui arrive", () => {
    let g = toMain(newTestGame(2));
    let beacon: string, w: string;
    [g, beacon] = put(g, "p1", real("Gatewatch Beacon"));
    expect(loyalty(g, beacon)).toBe(3);
    [g, w] = put(g, "p1", pw("A"), 1);
    g = settle(g);
    g = accept(g);
    g = settle(g);
    expect(loyalty(g, w)).toBe(4);
    expect(loyalty(g, beacon)).toBe(2);
  });
  it("Nahiri −2 : exile un enchantement, un artefact engagé ou une créature engagée (pas une créature dégagée)", () => {
    let g = toMain(newTestGame(2));
    let nahiri: string, b: string, b2: string;
    [g, nahiri] = put(g, "p1", real("Nahiri, the Harbinger"));
    [g, b] = put(g, "p2", bear(), 0);
    [g, b2] = put(g, "p2", bear("Ours engagé"), 1);
    g.cards[b2]!.tapped = true;
    refuse(g, "p1", { type: "activateAbility", cardId: nahiri, index: 1, targets: [card(g, b)] });
    g = settle(act(g, "p1", { type: "activateAbility", cardId: nahiri, index: 1, targets: [card(g, b2)] }));
    expect(g.cards[b2]!.zone).toBe("exile");
  });
});

/** Remplace la carte du dessus de la bibliothèque de `playerId` par `data`. */
function onTop(g: GameState, playerId: string, data: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...data, id: cardId };
  return [g, id];
}
const bolt = () => fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Zap deals 3 damage to any target." });
const land = () => fakeCard("Plaine", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)" });

describe("Lancer pendant la résolution (608.2g)", () => {
  it("Chandra, Torch of Defiance +1 : renoncer à lancer la carte inflige 2 blessures à chaque adversaire", () => {
    let g = toMain(newTestGame(3));
    let chandra: string, top: string;
    [g, chandra] = put(g, "p1", real("Chandra, Torch of Defiance"));
    [g, top] = onTop(g, "p1", bear());
    g = settle(act(g, "p1", { type: "activateAbility", cardId: chandra, index: 0 }));
    expect(g.pendingCast?.cardId).toBe(top);
    expect(g.cards[top]!.castPermission?.free).toBe(false);
    g = act(g, "p1", { type: "declineCast", cardId: top });
    expect(g.players.p2!.life).toBe(38);
    expect(g.players.p3!.life).toBe(38);
    expect(g.cards[top]!.zone).toBe("exile");
  });
  it("Chandra, Torch of Defiance +1 : un terrain exilé ne se lance pas, les blessures sont infligées tout de suite", () => {
    let g = toMain(newTestGame(2));
    let chandra: string;
    [g, chandra] = put(g, "p1", real("Chandra, Torch of Defiance"));
    [g] = onTop(g, "p1", land());
    g = settle(act(g, "p1", { type: "activateAbility", cardId: chandra, index: 0 }));
    expect(g.pendingCast).toBeUndefined();
    expect(g.players.p2!.life).toBe(38);
  });
  it("Narset, Enlightened Master : les sorts non-créature exilés se lancent gratuitement ce tour, pas les créatures", () => {
    let g = toMain(newTestGame(2));
    let narset: string, spell: string, beast: string;
    [g, narset] = put(g, "p1", real("Narset, Enlightened Master"));
    [g, spell] = onTop(g, "p1", bolt(), 0);
    [g, beast] = onTop(g, "p1", bear(), 1);
    g = attackWith(g, "p1", [narset], "p2");
    g = settle(g);
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.cards[spell]!.castPermission?.free).toBe(true);
    expect(g.cards[spell]!.castPermission?.lasting).toBeUndefined();
    expect(g.cards[beast]!.castPermission).toBeUndefined();
  });
  it("Jace, Architect of Thought −8 : une carte non-terrain cherchée dans chaque bibliothèque, puis lancée gratuitement", () => {
    let g = toMain(newTestGame(2));
    let jace: string, mine: string, theirs: string;
    [g, jace] = put(g, "p1", real("Jace, Architect of Thought"));
    g.cards[jace]!.counters.loyalty = 8;
    [g, mine] = onTop(g, "p1", bolt(), 5);
    [g, theirs] = onTop(g, "p2", bear(), 5);
    g = act(g, "p1", { type: "activateAbility", cardId: jace, index: 2 });
    g = settle(g);
    g = choose(g, [mine]);
    g = choose(g, [theirs]);
    g = settle(g);
    expect(g.cards[mine]!.zone).toBe("exile");
    expect(g.cards[theirs]!.zone).toBe("exile");
    expect(g.pendingCast?.cardId).toBe(mine);
    g = act(g, "p1", { type: "declineCast", cardId: mine });
    expect(g.pendingCast?.cardId).toBe(theirs);
    g = act(g, "p1", { type: "castSpell", cardId: theirs });
    g = settle(g);
    expect(g.cards[theirs]!.zone).toBe("battlefield");
    expect(g.cards[theirs]!.controllerId).toBe("p1");
  });
});

describe("Emblèmes et capacités retardées", () => {
  it("Jace, Architect of Thought −8 : le joueur choisit l'ordre des lancers", () => {
    let g = toMain(newTestGame(2));
    let jace: string, mine: string, theirs: string;
    [g, jace] = put(g, "p1", real("Jace, Architect of Thought"));
    g.cards[jace]!.counters.loyalty = 8;
    [g, mine] = onTop(g, "p1", bolt(), 5);
    [g, theirs] = onTop(g, "p2", bear(), 5);
    g = act(g, "p1", { type: "activateAbility", cardId: jace, index: 2 });
    g = settle(g);
    g = choose(g, [mine]);
    g = choose(g, [theirs]);
    g = settle(g);
    expect(g.pendingCast?.cardId).toBe(mine);
    // La créature d'abord, alors que l'éclair était proposé en premier.
    g = act(g, "p1", { type: "castSpell", cardId: theirs });
    expect(g.cards[theirs]!.zone).toBe("stack");
    expect(g.pendingCast?.cardId).toBe(mine);
    // Un adversaire ne peut pas lancer une carte de la file.
    expect(applyAction(g, { actorId: "p2", action: { type: "castSpell", cardId: mine } }).ok).toBe(false);
  });
  it("Jace, Architect of Thought +1 : jusqu'à son prochain tour, chaque créature adverse qui attaque a -1/-0", () => {
    let g = toMain(newTestGame(2));
    let jace: string, b: string;
    [g, jace] = put(g, "p1", real("Jace, Architect of Thought"));
    [g, b] = put(g, "p2", bear(), 0);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: jace, index: 0 }));
    expect(g.players.p1!.zones.command.length).toBeGreaterThan(0);
    g = endTurn(g, "p1");
    g = settle(g);
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p2", [b], "p1");
    g = settle(g);
    expect(creatureStats(g, g.cards[b]!).power).toBe(1);
    g = endTurn(settle(g), "p2");
    // Au début du tour de p1, l'effet prend fin.
    expect(g.players.p1!.zones.command.some((id) => /Effet de/.test(g.cardData[g.cards[id]!.cardId]!.name))).toBe(false);
  });
  it("Chandra, Awakened Inferno +2 : chaque adversaire reçoit un emblème qui le blesse à son entretien", () => {
    let g = toMain(newTestGame(2));
    let chandra: string;
    [g, chandra] = put(g, "p1", real("Chandra, Awakened Inferno"));
    g = settle(act(g, "p1", { type: "activateAbility", cardId: chandra, index: 0 }));
    expect(g.players.p2!.zones.command.filter((id) => g.cardData[g.cards[id]!.cardId]!.typeLine === "Emblem").length).toBe(1);
    g = endTurn(g, "p1");
    for (let i = 0; i < 6 && g.players.p2!.life === 40; i++) {
      if (g.stack.length) g = settle(g);
      else g = act(g, "p2", { type: "nextStep" });
    }
    expect(g.players.p2!.life).toBe(39);
  });
  it("Chandra, Awakened Inferno −X : X choisi, retiré de la loyauté ; la créature blessée qui mourrait est exilée", () => {
    let g = toMain(newTestGame(2));
    let chandra: string, b: string;
    [g, chandra] = put(g, "p1", real("Chandra, Awakened Inferno"));
    [g, b] = put(g, "p2", bear(), 0);
    refuse(g, "p1", { type: "activateAbility", cardId: chandra, index: 2, targets: [card(g, b)], x: 7 });
    g = settle(act(g, "p1", { type: "activateAbility", cardId: chandra, index: 2, targets: [card(g, b)], x: 2 }));
    expect(loyalty(g, chandra)).toBe(4);
    expect(g.cards[b]!.zone).toBe("exile");
  });
});

describe("Capacités de loyauté (606.3)", () => {
  it("Oath of Teferi : deux capacités de loyauté par planeswalker et par tour", () => {
    let g = toMain(newTestGame(2));
    let w: string;
    [g, w] = put(g, "p1", pw());
    g = settle(act(g, "p1", { type: "activateAbility", cardId: w, index: 0 }));
    refuse(g, "p1", { type: "activateAbility", cardId: w, index: 0 });
    [g] = put(g, "p1", fakeCard("Oath of Teferi", { typeLine: "Legendary Enchantment", oracleText: real("Oath of Teferi").oracleText.split("\n")[1]! }), 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: w, index: 1 }));
    refuse(g, "p1", { type: "activateAbility", cardId: w, index: 0 });
  });
  it("The Chain Veil : une capacité de loyauté de plus ; sans capacité de loyauté, 2 PV perdus à l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    let w: string, veil: string;
    [g, veil] = put(g, "p1", real("The Chain Veil"));
    [g, w] = put(g, "p1", pw(), 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: w, index: 0 }));
    refuse(g, "p1", { type: "activateAbility", cardId: w, index: 0 });
    g = mana(g, "p1", "CCCC");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: veil, index: 0 }));
    g = settle(act(g, "p1", { type: "activateAbility", cardId: w, index: 0 }));
    expect(loyalty(g, w)).toBe(5);
    refuse(g, "p1", { type: "activateAbility", cardId: w, index: 0 });
    // Tour suivant de p1 sans capacité de loyauté : 2 PV perdus à l'étape de fin.
    g = nextMainP1(g);
    const life = g.players.p1!.life;
    g = advanceUntil(g, (x) => x.turn.step === "end" && x.stack.length === 0 && x.players.p1!.life < life, 10);
    expect(g.players.p1!.life).toBe(life - 2);
  });
});

/** Déclare des attaques (joueur ou planeswalker). */
function attackOn(g: GameState, playerId: string, list: { id: string; defender: string; permanent?: string }[], pool = ""): GameState {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  g = mana(g, playerId, pool);
  return act(g, playerId, { type: "declareAttackers", attackers: list.map((a) => ({ cardId: a.id, defender: a.defender, ...(a.permanent ? { permanent: a.permanent } : {}) })) } as GameAction);
}
/** Passe au tour de p2, en phase principale. */
function toP2Main(g: GameState): GameState {
  g = endTurn(settle(g), "p1");
  g = settle(g);
  return act(g, "p2", { type: "nextStep", to: "main1" });
}

describe("Combat autour des planeswalkers", () => {
  it("Onakke Oathkeeper : {1} par créature qui attaque un de ses planeswalkers, rien pour attaquer le joueur", () => {
    let g = toMain(newTestGame(2));
    let walker: string, b1: string, b2: string;
    [g] = put(g, "p1", real("Onakke Oathkeeper"));
    [g, walker] = put(g, "p1", pw(), 1);
    g = toP2Main(g);
    [g, b1] = put(g, "p2", bear("A"), 0);
    [g, b2] = put(g, "p2", bear("B"), 1);
    expect(() => attackOn(g, "p2", [{ id: b1, defender: "p1", permanent: walker }])).toThrow(/mana/);
    g = attackOn(g, "p2", [{ id: b1, defender: "p1", permanent: walker }, { id: b2, defender: "p1" }], "C");
    expect(g.combat!.attackers[b1]).toBe("p1");
  });
  it("Norn's Annex : {W/P} par créature, payé en PV faute de mana blanc", () => {
    let g = toMain(newTestGame(2));
    let b1: string;
    [g] = put(g, "p1", real("Norn's Annex"));
    g = toP2Main(g);
    [g, b1] = put(g, "p2", bear("A"), 0);
    const life = g.players.p2!.life;
    g = attackOn(g, "p2", [{ id: b1, defender: "p1" }]);
    expect(g.players.p2!.life).toBe(life - 2);
  });
  it("Norn's Annex : le joueur choisit de payer {W/P} en PV même s'il a du mana blanc (107.4f)", () => {
    let g = toMain(newTestGame(2));
    let b1: string, b2: string;
    [g] = put(g, "p1", real("Norn's Annex"));
    g = toP2Main(g);
    [g, b1] = put(g, "p2", bear("A"), 0);
    [g, b2] = put(g, "p2", bear("B"), 1);
    const life = g.players.p2!.life;
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = mana(g, "p2", "WW");
    // Un {W/P} en PV, l'autre en mana blanc.
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: b1, defender: "p1" }, { cardId: b2, defender: "p1" }], phyrexianLife: 1 });
    expect(g.players.p2!.life).toBe(life - 2);
    expect(g.players.p2!.manaPool.W).toBe(1);
  });
  it("Mangara : piocher quand un adversaire attaque avec deux créatures ou plus (joueur et/ou planeswalkers)", () => {
    let g = toMain(newTestGame(2));
    let walker: string, b1: string, b2: string;
    [g] = put(g, "p1", real("Mangara, the Diplomat"));
    [g, walker] = put(g, "p1", pw(), 1);
    g = toP2Main(g);
    [g, b1] = put(g, "p2", bear("A"), 0);
    [g, b2] = put(g, "p2", bear("B"), 1);
    const hand = g.players.p1!.zones.hand.length;
    g = settle(attackOn(g, "p2", [{ id: b1, defender: "p1", permanent: walker }, { id: b2, defender: "p1" }]));
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
  it("Sarkhan the Masterless : chaque Dragon blesse la créature qui attaque ; +1 anime les planeswalkers en Dragons 4/4 volants", () => {
    let g = toMain(newTestGame(2));
    let sarkhan: string, other: string, b1: string;
    [g, sarkhan] = put(g, "p1", real("Sarkhan the Masterless"));
    [g, other] = put(g, "p1", pw(), 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: sarkhan, index: 0 }));
    expect(creatureStats(g, g.cards[other]!).power).toBe(4);
    expect(hasKeyword(g, g.cards[other]!, "Flying")).toBe(true);
    expect(currentTypeLine(g, g.cards[sarkhan]!)).toMatch(/Dragon/);
    g = toP2Main(g);
    // Au tour suivant, plus de Dragons : le −3 de p1 n'a pas été utilisé ; on pose un Dragon pour p1.
    [g] = put(g, "p1", fakeCard("Dragon", { typeLine: "Creature — Dragon", power: "4", toughness: "4" }), 2);
    [g] = put(g, "p1", fakeCard("Dragon 2", { typeLine: "Creature — Dragon", power: "4", toughness: "4" }), 3);
    [g, b1] = put(g, "p2", bear("A"), 0);
    g = settle(attackOn(g, "p2", [{ id: b1, defender: "p1", permanent: sarkhan }]));
    expect(g.cards[b1]!.zone).toBe("graveyard");
  });
  it("Gideon Jura +2 : au prochain tour de l'adversaire, ses créatures doivent attaquer Gideon ; 0 : 6/6 sans blessures", () => {
    let g = toMain(newTestGame(2));
    let gideon: string, b1: string;
    [g, gideon] = put(g, "p1", real("Gideon Jura"));
    [g, b1] = put(g, "p2", bear("A"), 0);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: gideon, index: 0, targets: [{ kind: "player", id: "p2" }] }));
    g = toP2Main(g);
    expect(() => attackOn(g, "p2", [{ id: b1, defender: "p1" }])).toThrow(/doit attaquer/);
    expect(act(g, "p2", { type: "nextStep", to: "main2" }).turn.step).toBe("declareAttackers");
    g = attackOn(g, "p2", [{ id: b1, defender: "p1", permanent: gideon }]);
    g = endTurn(settle(nextStepNoBlocks(g)), "p2");
    g = settle(g);
    g = toMain(g);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: gideon, index: 2 }));
    expect(creatureStats(g, g.cards[gideon]!).power).toBe(6);
    expect(currentTypeLine(g, g.cards[gideon]!)).toMatch(/Planeswalker/);
    // Toutes les blessures qui lui seraient infligées ce tour sont prévenues.
    const loy = loyalty(g, gideon);
    let zap: string;
    [g, zap] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Éclair deals 3 damage to any target." }), 0);
    g = mana(g, "p1", "R");
    g = settle(act(g, "p1", { type: "castSpell", cardId: zap, targets: [card(g, gideon)] }));
    expect(loyalty(g, gideon)).toBe(loy);
  });
  it("Gideon Jura + « une seule créature peut attaquer » : une seule créature attaque Gideon, c'est légal (508.1d, #501)", () => {
    let g = toMain(newTestGame(2));
    let gideon: string, b1: string, b2: string;
    [g, gideon] = put(g, "p1", real("Gideon Jura"));
    [g] = put(g, "p1", fakeCard("Arbitre", { typeLine: "Creature — Construct", oracleText: "No more than one creature can attack each combat.\nNo more than one creature can block each combat.", power: "3", toughness: "5" }), 1);
    [g, b1] = put(g, "p2", bear("A"), 0);
    [g, b2] = put(g, "p2", bear("B"), 0);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: gideon, index: 0, targets: [{ kind: "player", id: "p2" }] }));
    g = toP2Main(g);
    // Une seule créature qui attaque Gideon remplit l'obligation maximale.
    expect(attackOn(g, "p2", [{ id: b1, defender: "p1", permanent: gideon }]).cards[b1]!.tapped).toBe(true);
    expect(attackOn(g, "p2", [{ id: b2, defender: "p1", permanent: gideon }]).cards[b2]!.tapped).toBe(true);
    expect(() => attackOn(g, "p2", [{ id: b1, defender: "p1", permanent: gideon }, { id: b2, defender: "p1", permanent: gideon }])).toThrow(/Une seule créature/);
    // Attaquer le joueur plutôt que Gideon reste refusé.
    expect(() => attackOn(g, "p2", [{ id: b1, defender: "p1" }])).toThrow(/doit attaquer/);
  });
  it("Vronos −2 : une cible par adversaire, remise en main ; +1 : les autres planeswalkers passent hors phase à l'étape de fin", () => {
    let g = toMain(newTestGame(3));
    let vronos: string, b2: string, b3: string, other: string;
    [g, vronos] = put(g, "p1", real("Vronos, Masked Inquisitor"));
    [g, other] = put(g, "p1", pw(), 1);
    [g, b2] = put(g, "p2", bear("A"), 0);
    [g, b3] = put(g, "p3", bear("B"), 0);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: vronos, index: 1, targets: [card(g, b2), card(g, b3)] }));
    expect(g.cards[b2]!.zone).toBe("hand");
    expect(g.cards[b3]!.zone).toBe("hand");
    g.cards[vronos]!.usedAbilities = undefined;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: vronos, index: 0, targets: [card(g, other)] }));
    expect(g.cards[other]!.zone).toBe("battlefield");
    g = advanceUntil(g, (x) => x.cards[other]!.zone === "phasedOut", 12);
    expect(g.cards[other]!.zone).toBe("phasedOut");
  });
  it("Vronos −7 : l'artefact devient un 9/9 indestructible et imblocable", () => {
    let g = toMain(newTestGame(2));
    let vronos: string, art: string;
    [g, vronos] = put(g, "p1", real("Vronos, Masked Inquisitor"));
    g.cards[vronos]!.counters.loyalty = 7;
    [g, art] = put(g, "p1", fakeCard("Babiole", { typeLine: "Artifact" }), 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: vronos, index: 2, targets: [card(g, art)] }));
    expect(creatureStats(g, g.cards[art]!).power).toBe(9);
    expect(hasKeyword(g, g.cards[art]!, "Indestructible")).toBe(true);
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[art]!).power).toBe(9);
  });
  it("Sparkshaper Visionary : les planeswalkers choisis deviennent des Oiseaux 3/3 jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g] = put(g, "p1", real("Sparkshaper Visionary"));
    [g, a] = put(g, "p1", pw("A"), 1);
    [g, b] = put(g, "p1", pw("B"), 2);
    g = act(g, "p1", { type: "nextStep" });
    g = settle(g, 60, () => [card(g, a), card(g, b)]);
    expect(creatureStats(g, g.cards[a]!).power).toBe(3);
    expect(creatureStats(g, g.cards[b]!).power).toBe(3);
    expect(hasKeyword(g, g.cards[b]!, "Hexproof")).toBe(true);
  });
  it("Semester's End : exil puis retour à l'étape de fin, avec un marqueur en plus selon le type", () => {
    let g = toMain(newTestGame(2));
    let b: string, w: string;
    [g, b] = put(g, "p1", bear(), 0);
    [g, w] = put(g, "p1", pw(), 1);
    [g] = castFree(g, "p1", real("Semester's End"), { targets: [card(g, b), card(g, w)] } as never);
    g = settle(g);
    expect(g.cards[b]!.zone).toBe("exile");
    g = advanceUntil(g, (x) => Object.values(x.cards).some((c) => c.zone === "battlefield" && x.cardData[c.cardId]?.name === "Marcheur"), 12);
    const back = Object.values(g.cards).filter((c) => c.zone === "battlefield");
    const bearBack = back.find((c) => g.cardData[c.cardId]!.name === "Ours")!;
    const pwBack = back.find((c) => g.cardData[c.cardId]!.name === "Marcheur")!;
    expect(bearBack.counters["+1/+1"]).toBe(1);
    expect(pwBack.counters.loyalty).toBe(4);
  });
});

describe("Mana réservé", () => {
  it("Interplanar Beacon : deux manas de couleurs différentes, réservés aux sorts de planeswalker", () => {
    let g = toMain(newTestGame(2));
    let beacon: string;
    [g, beacon] = put(g, "p1", real("Interplanar Beacon"));
    g = mana(g, "p1", "C");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: beacon, index: 0 }));
    expect(g.pendingMana?.count).toBe(2);
    refuse(g, "p1", { type: "chooseMana", mana: ["W", "W"] });
    g = act(g, "p1", { type: "chooseMana", mana: ["W", "U"] });
    expect(g.players.p1!.manaPool.W).toBe(0);
    expect(g.players.p1!.restrictedMana?.map((r) => r.mana)).toEqual(["W", "U"]);
    expect(g.players.p1!.restrictedMana?.[0]!.subtype).toBe("Planeswalker");
  });
  it("Narset of the Ancient Way : +1 mana réservé aux non-créatures ; −2 la carte défaussée inflige sa valeur de mana", () => {
    let g = toMain(newTestGame(2));
    let narset: string, b: string, h: string;
    [g, narset] = put(g, "p1", real("Narset of the Ancient Way"));
    g = settle(act(g, "p1", { type: "activateAbility", cardId: narset, index: 0 }));
    g = act(g, "p1", { type: "chooseMana", mana: ["R"] });
    expect(g.players.p1!.restrictedMana?.[0]).toMatchObject({ mana: "R", subtype: "Noncreature" });
    g = nextMainP1(g);
    [g, b] = put(g, "p2", bear(), 0);
    [g, h] = inHand(g, "p1", fakeCard("Sort", { typeLine: "Sorcery", manaCost: "{1}{R}", manaValue: 2, oracleText: "Draw a card." }), 0);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: narset, index: 1 }));
    g = choose(g, [h]);
    g = settle(g, 60, () => [{ kind: "card", id: b }]);
    expect(g.cards[h]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
  });
});

describe("Tuteur et marqueurs", () => {
  it("Nahiri −8 : cherche un artefact ou une créature, célérité, retour en main à l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    let nahiri: string;
    [g, nahiri] = put(g, "p1", real("Nahiri, the Harbinger"));
    g.cards[nahiri]!.counters.loyalty = 9;
    const lib = g.players.p1!.zones.library;
    const target = lib[5]!;
    g.cardData[g.cards[target]!.cardId] = { ...bear("Golem"), id: g.cards[target]!.cardId };
    g = settle(act(g, "p1", { type: "activateAbility", cardId: nahiri, index: 2 }));
    g = choose(g, [target]);
    g = settle(g);
    expect(g.cards[target]!.zone).toBe("battlefield");
    expect(hasKeyword(g, g.cards[target]!, "Haste")).toBe(true);
    g = advanceUntil(g, (s) => s.turn.step === "end");
    g = settle(g);
    expect(g.cards[target]!.zone).toBe("hand");
  });
  it("Deepglow Skate : double les marqueurs de chaque sorte sur les permanents choisis, à n'importe qui", () => {
    let g = toMain(newTestGame(2));
    let walker: string, b: string;
    [g, walker] = put(g, "p1", pw("A", "3"), 0);
    [g, b] = put(g, "p2", bear(), 0);
    g.cards[b]!.counters["+1/+1"] = 2;
    g.cards[walker]!.counters.loyalty = 3;
    [g] = castFree(g, "p1", real("Deepglow Skate"));
    g = settle(g, 60, () => [card(g, walker), card(g, b)]);
    expect(loyalty(g, walker)).toBe(6);
    expect(counters(g, b, "+1/+1")).toBe(4);
  });
});

describe("Rattrapage de terrains", () => {
  const plains = (g: GameState, playerId: string, n: number): [GameState, string[]] => {
    const ids = g.players[playerId]!.zones.library.slice(3, 3 + n);
    for (const id of ids) g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Plains", { typeLine: "Basic Land — Plains" }), id: g.cards[id]!.cardId };
    return [g, ids];
  };
  it("Oreskos Explorer : jusqu'à X Plaines, X = joueurs qui contrôlent plus de terrains", () => {
    let g = toMain(newTestGame(3));
    let found: string[];
    [g, found] = plains(g, "p1", 3);
    [g] = put(g, "p2", land(), 0);
    [g] = put(g, "p3", land(), 0);
    [g] = castFree(g, "p1", real("Oreskos Explorer"));
    g = settle(g);
    expect(pending(g).cardChoice!.max).toBe(2);
    g = choose(g, found.slice(0, 2));
    g = settle(g);
    expect(found.slice(0, 2).every((id) => g.cards[id]!.zone === "hand")).toBe(true);
  });
  it("Oreskos Explorer : X = 0, aucun choix n'est posé et la recherche se termine", () => {
    let g = toMain(newTestGame(3));
    let found: string[];
    [g, found] = plains(g, "p1", 3);
    [g] = castFree(g, "p1", real("Oreskos Explorer"));
    g = settle(g);
    expect(pending(g)?.cardChoice).toBeUndefined();
    expect(g.stack.length).toBe(0);
    expect(found.some((id) => g.cards[id]?.zone === "hand")).toBe(false);
    expect(g.log.some((e) => /ne prend aucune carte|mélange/.test(e.message))).toBe(true);
  });
  it("Cartographer's Hawk : blesse un joueur qui a plus de terrains, revient en main, puis une Plaine engagée", () => {
    let g = toMain(newTestGame(2));
    let hawk: string, found: string[];
    [g, found] = plains(g, "p1", 1);
    [g, hawk] = put(g, "p1", real("Cartographer's Hawk"));
    [g] = put(g, "p2", land(), 0);
    g = attackWith(g, "p1", [hawk], "p2");
    g = advanceUntil(g, (s) => s.stack.length > 0 || s.turn.step === "end");
    g = settle(g);
    if (pending(g)) g = choose(g, found);
    g = settle(g);
    expect(g.cards[hawk]!.zone).toBe("hand");
    expect(g.cards[found[0]!]!.zone).toBe("battlefield");
    expect(g.cards[found[0]!]!.tapped).toBe(true);
  });
  it("Cartographer's Hawk : rien si le joueur blessé n'a pas plus de terrains", () => {
    let g = toMain(newTestGame(2));
    let hawk: string;
    [g, hawk] = put(g, "p1", real("Cartographer's Hawk"));
    g = attackWith(g, "p1", [hawk], "p2");
    g = advanceUntil(g, (s) => s.turn.step === "end");
    expect(g.cards[hawk]!.zone).toBe("battlefield");
  });
});

describe("Limite de pioche", () => {
  it("Narset, Parter of Veils : chaque adversaire ne pioche qu'une carte par tour, le contrôleur n'est pas limité", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Narset, Parter of Veils"));
    const hand2 = g.players.p2!.zones.hand.length;
    g = act(g, "p2", { type: "draw", count: 3 });
    expect(g.players.p2!.zones.hand.length).toBe(hand2 + 1);
    g = act(g, "p2", { type: "draw", count: 1 });
    expect(g.players.p2!.zones.hand.length).toBe(hand2 + 1);
    const hand1 = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "draw", count: 2 });
    expect(g.players.p1!.zones.hand.length).toBe(hand1 + 2);
  });
});

describe("Chandra, Legacy of Fire", () => {
  it("0 : retire un marqueur de loyauté des permanents choisis, exile autant de cartes, jouables ce tour", () => {
    let g = toMain(newTestGame(2));
    let chandra: string, a: string, b: string;
    [g, chandra] = put(g, "p1", real("Chandra, Legacy of Fire"));
    [g, a] = put(g, "p1", pw("A"), 1);
    [g, b] = put(g, "p1", pw("B"), 2);
    const top = g.players.p1!.zones.library.slice(0, 2);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: chandra, index: 1 }));
    expect(pending(g).cardChoice!.options).toContain(chandra);
    g = choose(g, [a, b]);
    g = settle(g);
    expect(loyalty(g, a)).toBe(2);
    expect(loyalty(g, b)).toBe(2);
    expect(top.every((id) => g.cards[id]!.zone === "exile")).toBe(true);
    expect(g.cards[g.players.p1!.zones.library[0]!]!.zone).toBe("library");
  });
});

describe("Deploy the Gatewatch", () => {
  it("regarde sept cartes, pose jusqu'à deux planeswalkers, le reste dessous", () => {
    let g = toMain(newTestGame(2));
    const top = g.players.p1!.zones.library.slice(0, 7);
    for (const [i, id] of [top[1]!, top[4]!, top[6]!].entries()) g.cardData[g.cards[id]!.cardId] = { ...pw(`M${i}`), id: g.cards[id]!.cardId };
    [g] = castFree(g, "p1", real("Deploy the Gatewatch"));
    g = settle(g);
    g = choose(g, [top[1]!]);
    g = settle(g);
    g = choose(g, [top[4]!]);
    g = settle(g);
    expect(g.cards[top[1]!]!.zone).toBe("battlefield");
    expect(g.cards[top[4]!]!.zone).toBe("battlefield");
    expect(g.cards[top[6]!]!.zone).toBe("library");
    expect(g.players.p1!.zones.library.slice(-5)).toContain(top[6]!);
  });
});

describe("Forge of Heroes", () => {
  it("un commandant arrivé ce tour reçoit un +1/+1 (créature) ou un marqueur de loyauté (planeswalker)", () => {
    let g = toMain(newTestGame(2));
    let forge: string, cmd: string, walker: string, old: string;
    [g, forge] = put(g, "p1", real("Forge of Heroes"));
    [g, cmd] = put(g, "p1", bear("Général"), 1);
    [g, walker] = put(g, "p1", pw("Guff"), 2);
    [g, old] = put(g, "p1", bear("Vieux"), 3);
    g.cards[cmd]!.isCommander = true;
    g.cards[walker]!.isCommander = true;
    g.cards[old]!.isCommander = true;
    g.cards[old]!.enteredTurn = g.turn.number - 1;
    refuse(g, "p1", { type: "activateAbility", cardId: forge, index: 0, targets: [card(g, old)] });
    g = settle(act(g, "p1", { type: "activateAbility", cardId: forge, index: 0, targets: [card(g, cmd)] }));
    expect(counters(g, cmd, "+1/+1")).toBe(1);
    expect(counters(g, cmd, "loyalty")).toBe(0);
    g.cards[forge]!.tapped = false;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: forge, index: 0, targets: [card(g, walker)] }));
    expect(loyalty(g, walker)).toBe(4);
    expect(counters(g, walker, "+1/+1")).toBe(0);
  });
});

describe("Guff Rewrites History", () => {
  it("une cible par joueur, mélangée dans la bibliothèque ; chacun exile jusqu'à un non-terrain et peut le lancer gratuitement", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, other: string;
    [g, mine] = put(g, "p1", bear("Ours A"), 1);
    [g, other] = put(g, "p1", bear("Ours C"), 2);
    [g, theirs] = put(g, "p2", bear("Ours B"), 0);
    // Bibliothèque de p2 : seulement des terrains, puis l'ours visé une fois mélangé dedans.
    for (const id of g.players.p2!.zones.library) g.cardData[g.cards[id]!.cardId] = { ...land(), id: g.cards[id]!.cardId };
    // Deux cibles chez le même joueur : refusé.
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Guff Rewrites History"));
    g = mana(g, "p1", "CCCR");
    refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, mine), card(g, other)] });
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, mine), card(g, theirs)] });
    g = settle(g);
    const named = (n: string) => Object.values(g.cards).filter((c) => g.cardData[c.cardId]?.name === n);
    expect(named("Ours A").every((c) => c.zone !== "battlefield")).toBe(true);
    // p1 (joueur actif) décide d'abord, puis p2.
    expect(g.pendingCast?.playerId).toBe("p1");
    g = act(g, "p1", { type: "declineCast", cardId: g.pendingCast!.cardId });
    expect(g.pendingCast?.playerId).toBe("p2");
    const found = g.pendingCast!.cardId;
    expect(g.cardData[g.cards[found]!.cardId]!.name).toBe("Ours B");
    g = act(g, "p2", { type: "castSpell", cardId: found });
    g = settle(g);
    expect(g.cards[found]!.zone).toBe("battlefield");
    expect(g.cards[found]!.controllerId).toBe("p2");
    expect(g.players.p2!.zones.exile.filter((id) => g.cardData[g.cards[id]!.cardId]!.name === "Plaine")).toEqual([]);
  });
});

describe("Guff Rewrites History : déclencheurs « whenever you cast » pendant les lancers gratuits (603.3, #626)", () => {
  it("le lancer gratuit d'un autre joueur n'attend pas l'ordre des déclencheurs : l'ordre est demandé après les deux lancers", () => {
    let g = toMain(newTestGame(2));
    const rock = (name: string) => fakeCard(name, { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 });
    let mine: string, theirs: string;
    [g] = put(g, "p1", fakeCard("Chantre", { typeLine: "Enchantment", oracleText: "Whenever you cast a noncreature spell, you gain 1 life." }), 1);
    [g] = put(g, "p1", fakeCard("Scribe", { typeLine: "Enchantment", oracleText: "Whenever you cast a noncreature spell, you gain 2 life." }), 2);
    [g, mine] = put(g, "p1", rock("Rocher A"), 3);
    [g, theirs] = put(g, "p2", bear("Ours B"), 0);
    // p1 ne retrouve que des artefacts (sorts non-créatures), p2 seulement des terrains puis son ours.
    for (const id of g.players.p1!.zones.library) g.cardData[g.cards[id]!.cardId] = { ...rock("Rocher"), id: g.cards[id]!.cardId };
    for (const id of g.players.p2!.zones.library) g.cardData[g.cards[id]!.cardId] = { ...land(), id: g.cards[id]!.cardId };
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Guff Rewrites History"));
    g = mana(g, "p1", "CCCR");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, mine), card(g, theirs)] });
    g = settle(g);
    expect(g.pendingCast?.playerId).toBe("p1");
    const mineFound = g.pendingCast!.cardId;
    g = act(g, "p1", { type: "castSpell", cardId: mineFound });
    // Deux capacités « whenever you cast » de p1 : leur ordre attend la fin de la résolution ; p2 lance d'abord.
    expect(g.pendingCast?.playerId).toBe("p2");
    expect(stackDecision(g, "p1")).toBeNull();
    const found = g.pendingCast!.cardId;
    g = act(g, "p2", { type: "castSpell", cardId: found });
    expect(g.pendingCast).toBeUndefined();
    expect(g.triggerOrder?.[0]?.playerId).toBe("p1");
    // Les capacités se résolvent avant les deux sorts lancés pendant la résolution (608.2g, 603.3).
    const top = g.stack.slice(-2).map((id) => g.cards[id]!);
    expect(top.every((c) => c.ability)).toBe(true);
    g = settle(g);
    // 3 pour Guff Rewrites History, 3 pour le Rocher lancé pendant sa résolution.
    expect(g.players.p1!.life).toBe(46);
    expect(g.cards[mineFound]!.zone).toBe("battlefield");
    expect(g.cards[found]!.zone).toBe("battlefield");
  });
});

describe("Guff Rewrites History : une cible par joueur (601.2c)", () => {
  it("un joueur qui contrôle un permanent valide ne peut pas être laissé sans cible", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string;
    [g, mine] = put(g, "p1", bear("Ours A"), 1);
    [g, theirs] = put(g, "p2", bear("Ours B"), 0);
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Guff Rewrites History"));
    g = mana(g, "p1", "CCCR");
    refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, mine)] });
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, mine), card(g, theirs)] });
    expect(g.cards[spell]!.zone).toBe("stack");
  });
  it("« up to one target » reste facultatif", () => {
    const r = parseSpellEffects("For each player, choose up to one target creature that player controls. Destroy those creatures.", "Test");
    expect(r.targets[0]).toMatchObject({ perPlayer: true, upTo: true });
    expect(r.targets[0]!.eachRequired).toBeUndefined();
  });
});

describe("Copies", () => {
  it("Spark Double : copie d'un planeswalker non légendaire avec un marqueur de loyauté en plus ; d'une créature avec un +1/+1", () => {
    let g = toMain(newTestGame(2));
    let walker: string, b: string, sd: string;
    [g, walker] = put(g, "p1", pw("Guff", "4"), 1);
    [g, b] = put(g, "p1", bear(), 2);
    [g, sd] = castFree(g, "p1", real("Spark Double"));
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: sd, cardIds: [walker] });
    g = settle(g);
    expect(g.cards[sd]!.zone).toBe("battlefield");
    expect(currentTypeLine(g, g.cards[sd]!)).not.toMatch(/Legendary/);
    expect(loyalty(g, sd)).toBe(5);
    expect(g.cards[walker]!.zone).toBe("battlefield");
    let sd2: string;
    [g, sd2] = castFree(g, "p1", real("Spark Double"));
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: sd2, cardIds: [b] });
    g = settle(g);
    expect(counters(g, sd2, "+1/+1")).toBe(1);
    expect(counters(g, sd2, "loyalty")).toBe(0);
  });
});

describe("Saheeli, Sublime Artificer", () => {
  it("−2 : l'artefact ciblé devient une copie de l'autre cible jusqu'à la fin du tour, en restant un artefact", () => {
    let g = toMain(newTestGame(2));
    let saheeli: string, art: string, b: string;
    [g, saheeli] = put(g, "p1", real("Saheeli, Sublime Artificer"));
    [g, art] = put(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }), 1);
    [g, b] = put(g, "p1", bear("Grizzly"), 2);
    refuse(g, "p1", { type: "activateAbility", cardId: saheeli, index: 0, targets: [card(g, art), card(g, art)] });
    g = settle(act(g, "p1", { type: "activateAbility", cardId: saheeli, index: 0, targets: [card(g, art), card(g, b)] }));
    expect(g.cardData[g.cards[art]!.cardId]!.name).toBe("Grizzly");
    expect(currentTypeLine(g, g.cards[art]!)).toMatch(/Artifact Creature/);
    expect(creaturePower(g, art)).toBe(2);
    g = endTurn(settle(g), "p1");
    expect(g.cardData[g.cards[art]!.cardId]!.name).toBe("Bibelot");
  });
});

describe("Jace, Mirror Mage", () => {
  it("kické : un jeton copie non légendaire avec 1 loyauté ; 0 : pioche, révèle, retire la valeur de mana en loyauté", () => {
    let g = toMain(newTestGame(2));
    let jace: string;
    [g, jace] = inHand(g, "p1", real("Jace, Mirror Mage"));
    g = mana(g, "p1", "CCCUU");
    g = settle(act(g, "p1", { type: "castSpell", cardId: jace, kicked: true }));
    const copies = g.players.p1!.zones.battlefield.filter((id) => id !== jace && g.cardData[g.cards[id]!.cardId]!.name === "Jace, Mirror Mage");
    expect(copies.length).toBe(1);
    const token = copies[0]!;
    expect(g.cards[token]!.isToken).toBe(true);
    expect(loyalty(g, token)).toBe(1);
    expect(currentTypeLine(g, g.cards[token]!)).not.toMatch(/Legendary/);
    expect(loyalty(g, jace)).toBe(4);
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...bear(), id: g.cards[top]!.cardId };
    g = settle(act(g, "p1", { type: "activateAbility", cardId: jace, index: 1 }));
    expect(g.cards[top]!.zone).toBe("hand");
    expect(g.cards[top]!.revealedTo).toContain("p2");
    expect(loyalty(g, jace)).toBe(2);
  });
});

describe("Copies de capacités de loyauté", () => {
  const life = (g: GameState, p = "p1") => g.players[p]!.life;
  const strike = (g: GameState, id: string): GameState => {
    g = attackWith(g, "p1", [id], "p2");
    g = advanceUntil(g, (s) => s.turn.step === "combatDamage" && s.stack.length > 0 || s.turn.step === "endCombat" || s.turn.step === "main2");
    return settle(g);
  };
  it("Jaya's Phoenix : après ses blessures de combat, la prochaine capacité de loyauté du tour est copiée", () => {
    let g = toMain(newTestGame(2));
    let phoenix: string, walker: string;
    [g, phoenix] = put(g, "p1", real("Jaya's Phoenix"));
    [g, walker] = put(g, "p1", pw("A"), 1);
    g = strike(g, phoenix);
    g = advanceUntil(g, (s) => s.turn.step === "main2");
    const before = life(g);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: walker, index: 0 }));
    expect(life(g)).toBe(before + 2);
  });
  it("Bot : les copies de Saheeli (Repeated Reverberation) reçoivent deux cibles différentes au lieu de bloquer la partie (#513)", () => {
    let g = toMain(newTestGame(2));
    let saheeli: string, art: string, b: string;
    [g, saheeli] = put(g, "p1", real("Saheeli, Sublime Artificer"));
    [g, art] = put(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }), 1);
    [g, b] = put(g, "p1", bear("Grizzly"), 2);
    [g] = castFree(g, "p1", real("Repeated Reverberation"));
    g = settle(g);
    g = act(g, "p1", { type: "activateAbility", cardId: saheeli, index: 0, targets: [card(g, art), card(g, b)] });
    // État de la campagne : les copies attendent leurs cibles.
    g = { ...g, cards: { ...g.cards } };
    for (const id of g.stack) if (g.cards[id]!.ability && g.cardData[g.cards[id]!.cardId]!.name.startsWith("Saheeli")) g.cards[id] = { ...g.cards[id]!, targets: [], ability: { ...g.cards[id]!.ability!, needsTargets: true } };
    for (let i = 0; i < 3 && g.stack.some((id) => g.cards[id]!.ability?.needsTargets); i++) {
      const d = stackDecision(g, "p1");
      expect(d?.type).toBe("chooseTargets");
      if (d?.type !== "chooseTargets") return;
      expect(new Set(d.targets.map((t) => t.id)).size).toBe(2);
      g = act(g, "p1", d);
    }
    expect(g.stack.some((id) => g.cards[id]!.ability?.needsTargets)).toBe(false);
  });
  it("Repeated Reverberation : la prochaine capacité de loyauté est copiée deux fois, puis plus rien (l'éphémère suivant n'est pas copié)", () => {
    let g = toMain(newTestGame(2));
    let walker: string, b: string;
    [g, walker] = put(g, "p1", pw("A"), 1);
    [g] = castFree(g, "p1", real("Repeated Reverberation"));
    g = settle(g);
    const before = life(g);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: walker, index: 0 }));
    expect(life(g)).toBe(before + 3);
    [g, b] = castFree(g, "p1", fakeCard("Soin", { typeLine: "Instant", manaCost: "{W}", manaValue: 1, oracleText: "You gain 1 life." }));
    g = settle(g);
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(life(g)).toBe(before + 4);
  });
  it("Repeated Reverberation : le prochain éphémère est copié deux fois", () => {
    let g = toMain(newTestGame(2));
    [g] = castFree(g, "p1", real("Repeated Reverberation"));
    g = settle(g);
    const before = life(g);
    [g] = castFree(g, "p1", fakeCard("Soin", { typeLine: "Instant", manaCost: "{W}", manaValue: 1, oracleText: "You gain 1 life." }));
    g = settle(g);
    expect(life(g)).toBe(before + 3);
  });
  it("Leori : type de planeswalker choisi ; ses capacités sont copiées jusqu'à la fin du tour, pas celles d'un autre type", () => {
    let g = toMain(newTestGame(2));
    let leori: string, a: string, other: string;
    [g, leori] = put(g, "p1", real("Leori, Sparktouched Hunter"));
    [g, a] = put(g, "p1", pw("A"), 1);
    [g, other] = put(g, "p1", fakeCard("Autre", { typeLine: "Legendary Planeswalker — Chandra", loyalty: "3", manaCost: "{3}", manaValue: 3, oracleText: "+1: You gain 1 life." }), 2);
    g = attackWith(g, "p1", [leori], "p2");
    g = advanceUntil(g, (s) => s.stack.some((id) => s.cards[id]?.cardChoice) || s.turn.step === "main2", 60);
    g = settle(g);
    g = choose(g, ["choix:Testeur"]);
    g = advanceUntil(settle(g), (s) => s.turn.step === "main2");
    const before = life(g);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: a, index: 0 }));
    expect(life(g)).toBe(before + 2);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: other, index: 0 }));
    expect(life(g)).toBe(before + 3);
  });
});

describe("Teyo, Geometric Tactician", () => {
  it("−2 : jusqu'à son prochain tour, chacun n'attaque que l'adversaire le plus proche dans la direction choisie", () => {
    let g = toMain(newTestGame(3));
    let teyo: string, b1: string, b2: string;
    [g, teyo] = put(g, "p1", real("Teyo, Geometric Tactician"));
    [g, b1] = put(g, "p1", bear(), 1);
    [g, b2] = put(g, "p2", bear(), 0);
    g = settle(g);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: teyo, index: 1 }));
    g = choose(g, ["choix:Droite"]);
    g = settle(g);
    expect(g.attackDirection?.dir).toBe("right");
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: b1, defender: "p2" }] });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: b1, defender: "p3" }] });
    g = advanceUntil(g, (s) => s.turn.step === "main2");
    g = endTurn(settle(g), "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: b2, defender: "p3" }] });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: b2, defender: "p1" }] });
    g = advanceUntil(g, (s) => s.turn.step === "main2");
    for (let i = 0; i < 5 && g.turn.activePlayerId !== "p1"; i++) g = endTurn(settle(g), g.turn.activePlayerId);
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.attackDirection).toBeUndefined();
  });
});
