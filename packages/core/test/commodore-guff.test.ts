import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { restrictionFits } from "../src/reducer-mana.js";
import { abilitiesOfCard } from "../src/triggers.js";
import { stackDecision } from "../src/bot.js";
import deck from "./commodore-guff-oracle.json" with { type: "json" };

// Commodore Guff : planeswalkers et Ichormoon Gauntlet (Oracle exact de Scryfall).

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

const withLoyalty = (g: GameState, id: string, n: number) => {
  g = structuredClone(g);
  g.cards[id]!.counters.loyalty = n;
  return g;
};
const land = (name = "Montagne") => fakeCard(name, { typeLine: "Basic Land — Mountain", oracleText: "{T}: Add {R}." });
const instant = (name = "Éclair", cost = "{R}", text = "~ deals 2 damage to any target.") => fakeCard(name, { typeLine: "Instant", manaCost: cost, manaValue: mv(cost), oracleText: text });

describe("Commodore Guff : support", () => {
  it("les huit planeswalkers et artefacts du lot sont entièrement gérés", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
  });
});

describe("Ajani Vengeant −7", () => {
  it("détruit tous les terrains du joueur ciblé, pas les siens", () => {
    let g = toMain(newTestGame(2));
    let ajani: string, l1: string, l2: string, mine: string;
    [g, ajani] = put(g, "p1", real("Ajani Vengeant"));
    [g, l1] = put(g, "p2", land("A"), 0);
    [g, l2] = put(g, "p2", land("B"), 1);
    [g, mine] = put(g, "p1", land("C"), 1);
    g = withLoyalty(g, ajani, 7);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: ajani, index: 2, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[l1]!.zone).toBe("graveyard");
    expect(g.cards[l2]!.zone).toBe("graveyard");
    expect(g.cards[mine]!.zone).toBe("battlefield");
  });
});

describe("Jaya Ballard", () => {
  it("+1 : {R}{R}{R} réservés aux éphémères et rituels", () => {
    let g = toMain(newTestGame(2));
    let jaya: string;
    [g, jaya] = put(g, "p1", real("Jaya Ballard"));
    g = settle(act(g, "p1", { type: "activateAbility", cardId: jaya, index: 0 }));
    const reserved = g.players.p1!.restrictedMana ?? [];
    expect(reserved.filter((r) => r.mana === "R")).toHaveLength(3);
    expect(restrictionFits(reserved[0]!, { typeLine: "Instant", oracleText: "" })).toBe(true);
    expect(restrictionFits(reserved[0]!, { typeLine: "Sorcery", oracleText: "" })).toBe(true);
    expect(restrictionFits(reserved[0]!, { typeLine: "Creature — Bear", oracleText: "" })).toBe(false);
    expect(restrictionFits(reserved[0]!, { typeLine: "Instant", oracleText: "", ability: true })).toBe(false);
  });
  it("+1 : défausse jusqu'à trois cartes, puis pioche autant", () => {
    let g = toMain(newTestGame(2));
    let jaya: string;
    [g, jaya] = put(g, "p1", real("Jaya Ballard"));
    const before = g.players.p1!.zones.hand.length;
    const gone = g.players.p1!.zones.hand.slice(0, 2);
    g = act(g, "p1", { type: "activateAbility", cardId: jaya, index: 1 });
    for (let i = 0; i < 10 && g.priority && !pending(g) && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    g = choose(g, gone);
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(before);
    for (const id of gone) expect(g.cards[id]!.zone).toBe("graveyard");
  });
  it("+1 : zéro carte défaussée, zéro pioche", () => {
    let g = toMain(newTestGame(2));
    let jaya: string;
    [g, jaya] = put(g, "p1", real("Jaya Ballard"));
    const before = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: jaya, index: 1 });
    for (let i = 0; i < 10 && g.priority && !pending(g) && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    g = settle(choose(g, []));
    expect(g.players.p1!.zones.hand.length).toBe(before);
  });
});

describe("Kasmina, Enigmatic Mentor", () => {
  it("les sorts adverses qui visent sa créature coûtent {2} de plus", () => {
    let g = toMain(newTestGame(2));
    let kas: string, b: string, other: string;
    [g, kas] = put(g, "p2", real("Kasmina, Enigmatic Mentor"));
    [g, b] = put(g, "p2", bear("Mon ours"), 0);
    [g, other] = put(g, "p1", bear("Ours adverse"), 1);
    let bolt: string;
    [g, bolt] = inHand(g, "p1", instant(), 2);
    g = mana(g, "p1", "R");
    expect(refuse(g, "p1", { type: "castSpell", cardId: bolt, targets: [card(g, b)] })).toMatch(/mana|payer|coût/i);
    // visant une créature de son propre camp, aucune taxe
    const ok = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [card(g, other)] });
    expect(ok.stack).toContain(bolt);
    // avec {2} de plus, le sort visant la créature de Kasmina est lancé
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [card(g, b)] });
    expect(g.stack).toContain(bolt);
    expect(kas).toBeTruthy();
  });
});

describe("Teferi, Master of Time", () => {
  it("active ses capacités de loyauté au tour d'un adversaire, une fois par tour", () => {
    let g = toMain(newTestGame(2));
    let tef: string, other: string;
    [g, tef] = put(g, "p1", real("Teferi, Master of Time"));
    [g, other] = put(g, "p1", pw("Autre"), 1);
    let ping: string;
    g = endTurn(settle(g), "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    [g, ping] = inHand(g, "p2", instant("Soin", "{R}", "You gain 1 life."), 0);
    g = mana(g, "p2", "R");
    g = act(g, "p2", { type: "castSpell", cardId: ping });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.priority?.playerId).toBe("p1");
    refuse(g, "p1", { type: "activateAbility", cardId: other, index: 0 });
    g = act(g, "p1", { type: "activateAbility", cardId: tef, index: 0 });
    expect(loyalty(g, tef)).toBe(4);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: tef, index: 1, targets: [] })).toMatch(/déjà|loyauté/i);
  });
});

describe("Elspeth Resplendent +1", () => {
  it("un marqueur +1/+1 et le marqueur choisi (vol)", () => {
    let g = toMain(newTestGame(2));
    let elspeth: string, b: string;
    [g, elspeth] = put(g, "p1", real("Elspeth Resplendent"));
    [g, b] = put(g, "p1", bear(), 1);
    g = act(g, "p1", { type: "activateAbility", cardId: elspeth, index: 0, targets: [card(g, b)] });
    for (let i = 0; i < 10 && !g.replacementChoice && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.replacementChoice).toBeTruthy();
    const options = g.replacementChoice!.options.map((o: { id: string }) => o.id);
    expect(options).toEqual(expect.arrayContaining(["flying", "first strike", "lifelink", "vigilance"]));
    g = act(g, "p1", { type: "chooseReplacement", optionId: "flying" });
    g = settle(g);
    expect(counters(g, b, "+1/+1")).toBe(1);
    expect(counters(g, b, "flying")).toBe(1);
    expect(hasKeyword(g, g.cards[b]!, "Flying")).toBe(true);
  });
  it("sans cible (« up to one »), rien ne se passe", () => {
    let g = toMain(newTestGame(2));
    let elspeth: string;
    [g, elspeth] = put(g, "p1", real("Elspeth Resplendent"));
    g = settle(act(g, "p1", { type: "activateAbility", cardId: elspeth, index: 0, targets: [] }));
    expect(loyalty(g, elspeth)).toBe(6);
  });
});

describe("Teferi, Who Slows the Sunset +1", () => {
  it("dégage les permanents choisis qu'on contrôle, engage les autres, 2 PV", () => {
    let g = toMain(newTestGame(2));
    let tef: string, art: string, cre: string, ld: string;
    [g, tef] = put(g, "p1", real("Teferi, Who Slows the Sunset"));
    [g, art] = put(g, "p2", fakeCard("Pierre", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }), 0);
    [g, cre] = put(g, "p2", bear(), 1);
    [g, ld] = put(g, "p1", land(), 1);
    g = structuredClone(g);
    g.cards[ld]!.tapped = true;
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: tef, index: 0, targets: [card(g, art), card(g, cre), card(g, ld)] }));
    expect(g.cards[art]!.tapped).toBe(true);
    expect(g.cards[cre]!.tapped).toBe(true);
    expect(g.cards[ld]!.tapped).toBe(false);
    expect(g.players.p1!.life).toBe(life + 2);
  });
});

describe("Karn, Scion of Urza", () => {
  it("+1 : l'adversaire choisit la carte qui va en main, l'autre est exilée avec un marqueur silver ; −1 la récupère", () => {
    let g = toMain(newTestGame(2));
    let karn: string;
    [g, karn] = put(g, "p1", real("Karn, Scion of Urza"));
    const [a, b] = g.players.p1!.zones.library.slice(0, 2) as [string, string];
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: karn, index: 0 });
    for (let i = 0; i < 10 && !pending(g) && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = settle(choose(g, [b]));
    expect(g.cards[b]!.zone).toBe("hand");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.cards[a]!.zone).toBe("exile");
    expect(counters(g, a, "silver")).toBe(1);
    // tour suivant de p1 : −1
    g = nextMainP1(g);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: karn, index: 1 }));
    expect(g.cards[a]!.zone).toBe("hand");
  });
});

describe("Ichormoon Gauntlet", () => {
  it("donne aux planeswalkers « 0 : Proliférer » et « −12 : tour supplémentaire »", () => {
    let g = toMain(newTestGame(2));
    let gauntlet: string, w: string, b: string;
    [g, gauntlet] = put(g, "p1", real("Ichormoon Gauntlet"));
    [g, w] = put(g, "p1", pw("Marcheur", "3"), 1);
    [g, b] = put(g, "p1", bear(), 2);
    g = structuredClone(g);
    g.cards[b]!.counters["+1/+1"] = 1;
    const abilities = abilitiesOfCard(g, g.cards[w]!);
    const costs = abilities.activated.map((a) => a.cost.loyalty);
    expect(costs).toEqual(expect.arrayContaining([0, -12]));
    const idx = abilities.activated.findIndex((a) => a.cost.loyalty === 0);
    g = act(g, "p1", { type: "activateAbility", cardId: w, index: idx });
    g = settle(g);
    for (let i = 0; i < 6 && pending(g); i++) g = settle(choose(g, [b]));
    expect(counters(g, b, "+1/+1")).toBe(2);
    expect(gauntlet).toBeTruthy();
  });
  it("un sort non-créature lancé : un marqueur de plus de la sorte choisie sur la cible", () => {
    let g = toMain(newTestGame(2));
    let b: string, spell: string;
    [g] = put(g, "p1", real("Ichormoon Gauntlet"));
    [g, b] = put(g, "p2", bear(), 1);
    g = structuredClone(g);
    g.cards[b]!.counters["+1/+1"] = 1;
    [g, spell] = inHand(g, "p1", instant("Rituel", "{R}", "You gain 1 life."), 2);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = settle(g, 60, () => [card(g, b)]);
    expect(counters(g, b, "+1/+1")).toBe(2);
  });
});
