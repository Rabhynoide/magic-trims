import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword, protectionColors } from "../src/combat.js";
import { grantedTo } from "../src/statics.js";
import { abilitiesOfCard } from "../src/triggers.js";
import { protectedFromObject } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder, endTurn, nextStepNoBlocks, advanceUntil } from "./helpers.js";
import deck from "./rograkh-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Bear", p = "2", t = "2") => fakeCard(name, { typeLine: "Creature — Bear", power: p, toughness: t, manaCost: "{1}{G}" });
/** Un vrai sort qui met un marqueur +1/+1 sur la cible (le tour compte la pose, 122.6). */
function putCounter(g: GameState, targetId: string): GameState {
  let spell: string;
  [g, spell] = inHand(g, "p1", fakeCard("Croissance", { typeLine: "Instant", oracleText: "Put a +1/+1 counter on target creature.", manaCost: "{G}" }), 2);
  g = mana(g, "p1", "G");
  g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: targetId }] });
  return resolveAll(g);
}
/** Répond à la capacité facultative en attente (« you may »). */
function decide(g: GameState, accept: boolean): GameState {
  g = resolveAll(g);
  const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
  if (!pending) return g;
  return resolveAll(act(g, "p1", { type: "decideOptional", cardId: pending.instanceId, accept }));
}
type Pick = (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined;
/** Résout la pile en choisissant les cibles des déclencheurs (`pick`) et en acceptant les « you may » (`accept`). */
function settle(g: GameState, pick?: Pick, accept = true, max = 80): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [] });
      continue;
    }
    const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (asking) {
      g = act(g, asking.controllerId, { type: "decideOptional", cardId: asking.instanceId, accept });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const card = (id: string) => ({ kind: "card" as const, id });
const grantedKeywordsOf = (g: GameState, id: string) => grantedTo(g, g.cards[id]!).keywords;
const counters = (g: GameState, id: string) => g.cards[id]!.counters;


const equipment = (name = "Épée", equip = "{3}") => fakeCard(name, { typeLine: "Artifact — Equipment", oracleText: `Equipped creature gets +1/+1.\nEquip ${equip}`, manaCost: "{1}" });
const cardOf = (g: GameState, id: string) => g.cards[id]!;
const attachedTo = (g: GameState, id: string) => g.cards[id]!.attachedTo;
/** L'indice de la capacité d'équipement de coût `cost` (les capacités données viennent après les imprimées). */
const equipIndex = (g: GameState, id: string, cost: string) => abilitiesOfCard(g, g.cards[id]!).activated.findIndex((a) => a.equip && a.costText === cost);
/** Résout la pile, en refusant le choix de carte demandé (ex. Astor : aucune carte gardée). */
function skipChoices(g: GameState): GameState {
  for (let i = 0; i < 10; i++) {
    g = settle(g);
    const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (!asking) return g;
    g = act(g, asking.controllerId, { type: "chooseCards", cardId: asking.instanceId, cardIds: [] });
  }
  return g;
}
const refuse = (g: GameState, actor: string, action: GameAction): string => {
  const r = applyAction(g, { actorId: actor, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
};

describe("Deck Rograkh & Ardenn : cartes simples", () => {
  it("les 20 cartes simples du deck sont « full »", () => {
    for (const c of deck as OracleCard[]) if (!/^Andúril/.test(c.name)) expect(cardSupport(c as never).level, c.name).toBe("full");
  });

  it("Spirit Mantle : +1/+1 et protection contre les créatures (702.16)", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, aura: string, other: string, rock: string;
    [g, bearId] = put(g, "p1", bear());
    [g, aura] = put(g, "p1", real("Spirit Mantle"), 1);
    [g, other] = put(g, "p2", bear("Adverse"));
    [g, rock] = put(g, "p2", fakeCard("Rocher", { typeLine: "Artifact", oracleText: "" }), 1);
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: bearId });
    expect(creatureStats(g, cardOf(g, bearId))).toMatchObject({ power: 3, toughness: 3 });
    expect(protectedFromObject(g, cardOf(g, bearId), cardOf(g, other))).toBe(true);
    expect(protectedFromObject(g, cardOf(g, bearId), cardOf(g, rock))).toBe(false);
  });

  it("Unquestioned Authority : protection contre les créatures seulement", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, aura: string, other: string;
    [g, bearId] = put(g, "p1", bear());
    [g, aura] = put(g, "p1", real("Unquestioned Authority"), 1);
    [g, other] = put(g, "p2", bear("Adverse"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: bearId });
    expect(creatureStats(g, cardOf(g, bearId))).toMatchObject({ power: 2, toughness: 2 });
    expect(protectedFromObject(g, cardOf(g, bearId), cardOf(g, other))).toBe(true);
  });

  it("Sunspear Shikari : initiative et lien de vie seulement tant qu'elle est équipée", () => {
    let g = toMain(newTestGame(2));
    let shikari: string, sword: string;
    [g, shikari] = put(g, "p1", real("Sunspear Shikari"));
    [g, sword] = put(g, "p1", equipment(), 1);
    expect(hasKeyword(g, cardOf(g, shikari), "First strike")).toBe(false);
    g = act(g, "p1", { type: "attach", cardId: sword, targetId: shikari });
    expect(hasKeyword(g, cardOf(g, shikari), "First strike")).toBe(true);
    expect(hasKeyword(g, cardOf(g, shikari), "Lifelink")).toBe(true);
  });

  it("Astor : les Équipements que tu contrôles ont « Equip {1} » (en plus du leur)", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, sword: string;
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = put(g, "p1", equipment("Épée", "{3}"), 1);
    expect(equipIndex(g, sword, "{1}")).toBe(-1);
    [g] = put(g, "p1", real("Astor, Bearer of Blades"), 2);
    g = skipChoices(g);
    const i = equipIndex(g, sword, "{1}");
    expect(i).toBeGreaterThanOrEqual(0);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "activateAbility", cardId: sword, index: i, targets: [{ kind: "card", id: bearId }] });
    g = resolveAll(g);
    expect(attachedTo(g, sword)).toBe(bearId);
  });

  it("Puresteel Paladin : métal (trois artefacts), les Équipements ont « Equip {0} »", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, sword: string;
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = put(g, "p1", equipment("Épée", "{3}"), 1);
    [g] = put(g, "p1", real("Puresteel Paladin"), 2);
    g = skipChoices(g);
    // Un seul artefact : pas de métal.
    expect(equipIndex(g, sword, "{0}")).toBe(-1);
    [g] = put(g, "p1", fakeCard("Rocher", { typeLine: "Artifact" }), 0);
    [g] = put(g, "p1", fakeCard("Rocher 2", { typeLine: "Artifact" }), 0);
    g = skipChoices(g);
    const i = equipIndex(g, sword, "{0}");
    expect(i).toBeGreaterThanOrEqual(0);
    g = act(g, "p1", { type: "activateAbility", cardId: sword, index: i, targets: [{ kind: "card", id: bearId }] });
    g = resolveAll(g);
    expect(attachedTo(g, sword)).toBe(bearId);
  });

  it("Fighter Class : les capacités d'équipement coûtent {2} de moins", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, sword: string;
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = put(g, "p1", equipment("Épée", "{3}"), 1);
    [g] = put(g, "p1", fakeCard("Classe", { typeLine: "Enchantment — Class", oracleText: "Equip abilities you activate cost {2} less to activate." }), 0);
    const i = equipIndex(g, sword, "{3}");
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "activateAbility", cardId: sword, index: i, targets: [{ kind: "card", id: bearId }] });
    g = resolveAll(g);
    expect(attachedTo(g, sword)).toBe(bearId);
  });

  it("Bruenor Battlehammer : payer {0} pour le premier équipement du tour (au choix), pas pour le suivant", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, sword: string, sword2: string;
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = put(g, "p1", equipment("Épée", "{3}"), 0);
    [g, sword2] = put(g, "p1", equipment("Hache", "{3}"), 0);
    [g] = put(g, "p1", real("Bruenor Battlehammer"), 0);
    const i = equipIndex(g, sword, "{3}");
    let r = applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: sword, index: i, targets: [{ kind: "card", id: bearId }] } });
    // Le choix est posé au joueur.
    expect(r.ok && r.state.replacementChoice?.playerId).toBe("p1");
    g = act(r.ok ? r.state : g, "p1", { type: "chooseReplacement", optionId: "free" });
    g = resolveAll(g);
    expect(attachedTo(g, sword)).toBe(bearId);
    // Le deuxième équipement du tour coûte son prix : {3} refusé sans mana.
    expect(refuse(g, "p1", { type: "activateAbility", cardId: sword2, index: equipIndex(g, sword2, "{3}"), targets: [{ kind: "card", id: bearId }] })).toMatch(/mana/i);
  });

  it("Bruenor Battlehammer : le joueur peut refuser et payer le coût normal", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, sword: string;
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = put(g, "p1", equipment("Épée", "{1}"), 0);
    [g] = put(g, "p1", real("Bruenor Battlehammer"), 0);
    g = mana(g, "p1", "G");
    const action: GameAction = { type: "activateAbility", cardId: sword, index: equipIndex(g, sword, "{1}"), targets: [{ kind: "card", id: bearId }] };
    const r = applyAction(g, { actorId: "p1", action });
    g = act(r.ok ? r.state : g, "p1", { type: "chooseReplacement", optionId: "pay" });
    expect(g.players.p1!.manaPool?.G ?? 0).toBe(0);
  });

  it("Forge Anew : équiper à vitesse d'éphémère pendant son tour (refusé sans elle)", () => {
    let g = newTestGame(2);
    let bearId: string, sword: string;
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = put(g, "p1", equipment("Épée", "{0}"), 0);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    const action: GameAction = { type: "activateAbility", cardId: sword, index: equipIndex(g, sword, "{0}"), targets: [{ kind: "card", id: bearId }] };
    expect(refuse(g, "p1", action)).toMatch(/rituel|principale|pile/i);
    [g] = put(g, "p1", fakeCard("Forge", { typeLine: "Enchantment", oracleText: "During your turn, you may activate equip abilities any time you could cast an instant." }), 0);
    g = act(g, "p1", action);
    g = resolveAll(g);
    expect(attachedTo(g, sword)).toBe(bearId);
  });

  it("Brass Squire : attache un Équipement à une autre créature en l'engageant", () => {
    let g = toMain(newTestGame(2));
    let squire: string, bearId: string, sword: string;
    [g, squire] = put(g, "p1", real("Brass Squire"));
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = put(g, "p1", equipment(), 0);
    const index = abilitiesOfCard(g, cardOf(g, squire)).activated.findIndex((a) => a.cost.tap);
    g = act(g, "p1", { type: "activateAbility", cardId: squire, index, targets: [{ kind: "card", id: sword }, { kind: "card", id: bearId }] });
    g = resolveAll(g);
    expect(attachedTo(g, sword)).toBe(bearId);
    expect(cardOf(g, squire).tapped).toBe(true);
  });

  it("Kazuul's Toll Collector : {0} attache un Équipement à elle (rituel)", () => {
    let g = toMain(newTestGame(2));
    let kazuul: string, sword: string;
    [g, kazuul] = put(g, "p1", real("Kazuul's Toll Collector"));
    [g, sword] = put(g, "p1", equipment(), 0);
    const index = abilitiesOfCard(g, cardOf(g, kazuul)).activated.findIndex((a) => !a.equip);
    g = act(g, "p1", { type: "activateAbility", cardId: kazuul, index, targets: [{ kind: "card", id: sword }] });
    g = resolveAll(g);
    expect(attachedTo(g, sword)).toBe(kazuul);
  });

  it("Ardenn : au début du combat, attache autant d'Auras et d'Équipements que tu veux à un permanent légal", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, sword: string, aura: string, other: string;
    [g] = put(g, "p1", real("Ardenn, Intrepid Archaeologist"));
    [g, bearId] = put(g, "p1", bear());
    [g, other] = put(g, "p1", bear("Autre"));
    [g, sword] = put(g, "p1", equipment(), 0);
    [g, aura] = put(g, "p1", fakeCard("Bénédiction", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2." }), 0);
    g = act(g, "p1", { type: "attach", cardId: sword, targetId: other });
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: other });
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, () => [card(bearId)]);
    const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(asking.cardChoice!.options).toEqual(expect.arrayContaining([sword, aura]));
    g = act(g, "p1", { type: "chooseCards", cardId: asking.instanceId, cardIds: [sword, aura] });
    g = settle(g);
    expect(attachedTo(g, sword)).toBe(bearId);
    expect(attachedTo(g, aura)).toBe(bearId);
  });

  it("Ardenn : une Aura ne s'attache pas à un permanent que son « Enchant » interdit (303.4i)", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, aura: string, land: string;
    [g] = put(g, "p1", real("Ardenn, Intrepid Archaeologist"));
    [g, bearId] = put(g, "p1", bear());
    [g, land] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "" }), 0);
    [g, aura] = put(g, "p1", fakeCard("Bénédiction", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2." }), 0);
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: bearId });
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, () => [card(land)]);
    const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: asking.instanceId, cardIds: [aura] });
    g = settle(g);
    expect(attachedTo(g, aura)).toBe(bearId);
  });

  it("Akiri : détache un Équipement, engage la créature et la rend indestructible", () => {
    let g = toMain(newTestGame(2));
    let akiri: string, bearId: string, sword: string;
    [g, akiri] = put(g, "p1", real("Akiri, Fearless Voyager"));
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = put(g, "p1", equipment(), 0);
    g = act(g, "p1", { type: "attach", cardId: sword, targetId: bearId });
    const index = abilitiesOfCard(g, cardOf(g, akiri)).activated.findIndex((a) => !a.equip);
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "activateAbility", cardId: akiri, index });
    g = settle(g);
    const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: asking.instanceId, cardIds: [sword] });
    g = settle(g);
    expect(attachedTo(g, sword)).toBeUndefined();
    expect(cardOf(g, bearId).tapped).toBe(true);
    expect(hasKeyword(g, cardOf(g, bearId), "Indestructible")).toBe(true);
  });

  it("Akiri : pioche une carte quand tu attaques un joueur avec une créature équipée, pas sans équipement", () => {
    for (const equipped of [true, false]) {
      let g = toMain(newTestGame(2));
      let bearId: string, sword: string;
      [g] = put(g, "p1", real("Akiri, Fearless Voyager"));
      [g, bearId] = put(g, "p1", bear());
      [g, sword] = put(g, "p1", equipment(), 0);
      if (equipped) g = act(g, "p1", { type: "attach", cardId: sword, targetId: bearId });
      const hand = g.players.p1!.zones.hand.length;
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = settle(g);
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bearId, defender: "p2" }] } as GameAction);
      g = settle(g);
      expect(g.players.p1!.zones.hand.length).toBe(hand + (equipped ? 1 : 0));
    }
  });

  /** Fait avancer le combat jusqu'aux blessures (aucun bloqueur) puis résout la pile, en s'arrêtant à un choix de carte. */
  function attackWith(g: GameState, attackers: string[]): GameState {
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = settle(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender: "p2" })) });
    return settle(g);
  }

  it("Infiltration Lens : pioche deux cartes quand la créature équipée est bloquée par une créature (facultatif)", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, lens: string, blocker: string;
    [g, bearId] = put(g, "p1", bear());
    [g, lens] = put(g, "p1", real("Infiltration Lens"), 0);
    [g, blocker] = put(g, "p2", bear("Bloqueur"));
    g = act(g, "p1", { type: "attach", cardId: lens, targetId: bearId });
    const hand = g.players.p1!.zones.hand.length;
    g = attackWith(g, [bearId]);
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: bearId }] });
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });

  it("Reyav : une créature équipée qui attaque gagne la double initiative jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, sword: string, plain: string;
    [g] = put(g, "p1", real("Reyav, Master Smith"));
    [g, bearId] = put(g, "p1", bear());
    [g, plain] = put(g, "p1", bear("Simple"));
    [g, sword] = put(g, "p1", equipment(), 0);
    g = act(g, "p1", { type: "attach", cardId: sword, targetId: bearId });
    g = attackWith(g, [bearId, plain]);
    expect(hasKeyword(g, cardOf(g, bearId), "Double strike")).toBe(true);
    expect(hasKeyword(g, cardOf(g, plain), "Double strike")).toBe(false);
  });

  it("Archivist of Oghma : un adversaire qui fouille sa bibliothèque te fait gagner 1 PV et piocher", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Archivist of Oghma"));
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let spell: string;
    [g, spell] = inHand(g, "p2", fakeCard("Tuteur", { typeLine: "Sorcery", oracleText: "Search your library for a creature card, reveal it, put it into your hand, then shuffle.", manaCost: "{G}" }), 0);
    g = mana(g, "p2", "G");
    const life = g.players.p1!.life;
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p2", { type: "castSpell", cardId: spell });
    g = settle(g);
    const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (asking) g = act(g, "p2", { type: "chooseCards", cardId: asking.instanceId, cardIds: [] });
    g = settle(g);
    expect(g.players.p1!.life).toBe(life + 1);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Baird : un jeton Soldat à la fin du tour si une créature a plus de force que sa force de base", () => {
    for (const boosted of [true, false]) {
      let g = toMain(newTestGame(2));
      let bearId: string;
      [g] = put(g, "p1", real("Baird, Argivian Recruiter"));
      [g, bearId] = put(g, "p1", bear());
      if (boosted) g = putCounter(g, bearId);
      g = advanceUntil(g, (s) => s.turn.step === "end", 40);
      g = settle(g);
      const soldiers = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.isToken && c.controllerId === "p1").length;
      expect(soldiers, boosted ? "avec un marqueur" : "sans marqueur").toBe(boosted ? 1 : 0);
    }
  });

  it("Giver of Runes : le contrôleur choisit la couleur dont la créature est protégée", () => {
    let g = toMain(newTestGame(2));
    let giver: string, bearId: string, red: string;
    [g, giver] = put(g, "p1", real("Giver of Runes"));
    [g, bearId] = put(g, "p1", bear());
    [g, red] = put(g, "p2", fakeCard("Gobelin", { typeLine: "Creature — Goblin", power: "1", toughness: "1", colors: ["R"], manaCost: "{R}" }));
    const index = abilitiesOfCard(g, cardOf(g, giver)).activated.findIndex((a) => a.cost.tap);
    g = act(g, "p1", { type: "activateAbility", cardId: giver, index, targets: [{ kind: "card", id: bearId }] });
    g = settle(g);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "protection from red" });
    g = settle(g);
    expect(protectedFromObject(g, cardOf(g, bearId), cardOf(g, red))).toBe(true);
  });

  /** Met une carte de la main dans la bibliothèque de son propriétaire (pour que les recherches la trouvent). */
  function toLibrary(g: GameState, playerId: string, card: CardData): [GameState, string] {
    let id: string;
    [g, id] = inHand(g, playerId, card, 0);
    g = act(g, playerId, { type: "moveCard", cardId: id, to: "library" });
    // 400.7 : la carte change d'identité en changeant de zone.
    id = g.players[playerId]!.zones.library.find((x) => g.cardData[g.cards[x]!.cardId]?.name === card.name)!;
    return [g, id];
  }
  /** Répond aux choix de cartes en attente : `answers[i]` pour le i-ème choix. */
  function choose(g: GameState, answers: string[][]): GameState {
    for (const cardIds of answers) {
      g = settle(g);
      const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
      if (!asking) break;
      g = act(g, asking.controllerId, { type: "chooseCards", cardId: asking.instanceId, cardIds });
    }
    return settle(g);
  }

  it("Relic Seeker : en devenant renommée, cherche un Équipement et le met en main", () => {
    let g = toMain(newTestGame(2));
    let seeker: string, sword: string;
    [g, seeker] = put(g, "p1", real("Relic Seeker"));
    [g, sword] = toLibrary(g, "p1", equipment());
    g = attackWith(g, [seeker]);
    g = advanceUntil(g, (s) => s.stack.some((id) => s.cards[id]?.cardChoice || s.cards[id]?.ability?.awaitingDecision) || s.turn.step === "main2", 12);
    g = settle(g);
    g = decide(g, true);
    g = choose(g, [[sword]]);
    expect(cardOf(g, seeker).renowned).toBe(true);
    expect(cardOf(g, sword).zone).toBe("hand");
  });

  it("Stonehewer Giant : cherche un Équipement, le met sur le champ de bataille et l'attache à une créature choisie", () => {
    let g = toMain(newTestGame(2));
    let giant: string, bearId: string, sword: string;
    [g, giant] = put(g, "p1", real("Stonehewer Giant"));
    [g, bearId] = put(g, "p1", bear());
    [g, sword] = toLibrary(g, "p1", equipment());
    g = mana(g, "p1", "WW");
    const index = abilitiesOfCard(g, cardOf(g, giant)).activated.findIndex((a) => a.cost.tap);
    g = act(g, "p1", { type: "activateAbility", cardId: giant, index });
    g = choose(g, [[sword], [bearId]]);
    expect(cardOf(g, sword).zone).toBe("battlefield");
    expect(attachedTo(g, sword)).toBe(bearId);
  });

  it("Sunforger : se détache pour fouiller et lancer gratuitement un éphémère rouge ou blanc de valeur de mana 4 ou moins", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, forger: string, bolt: string, big: string;
    [g, bearId] = put(g, "p1", bear());
    [g, forger] = put(g, "p1", real("Sunforger"));
    [g, bolt] = toLibrary(g, "p1", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] }));
    [g, big] = toLibrary(g, "p1", fakeCard("Grosse foudre", { typeLine: "Instant", oracleText: "Grosse foudre deals 9 damage to any target.", manaCost: "{5}{R}", manaValue: 6, colors: ["R"] }));
    const index = abilitiesOfCard(g, cardOf(g, forger)).activated.findIndex((a) => a.cost.unattachSelf);
    expect(index).toBeGreaterThanOrEqual(0);
    g = mana(g, "p1", "RW");
    // Pas attaché : le coût « Unattach » ne peut pas être payé.
    expect(refuse(g, "p1", { type: "activateAbility", cardId: forger, index })).toMatch(/attach/i);
    g = act(g, "p1", { type: "attach", cardId: forger, targetId: bearId });
    g = act(g, "p1", { type: "activateAbility", cardId: forger, index });
    expect(attachedTo(g, forger)).toBeUndefined();
    g = settle(g);
    const asking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    // La Grosse foudre (valeur de mana 6) n'est pas proposée.
    expect(asking.cardChoice!.options).toContain(bolt);
    expect(asking.cardChoice!.options).not.toContain(big);
    g = act(g, "p1", { type: "chooseCards", cardId: asking.instanceId, cardIds: [bolt] });
    g = settle(g);
    // Le mélange donne un nouvel identifiant à la carte : le lancer proposé la suit.
    const found = g.pendingCast!.cardId;
    expect(g.cardData[g.cards[found]!.cardId]!.name).toBe("Éclair");
    const life = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: found, targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    expect(g.players.p2!.life).toBe(life - 3);
  });

  it("Fighter Class (niveau 3) : la créature visée doit bloquer l'attaquante si elle le peut", () => {
    let g = toMain(newTestGame(2));
    let bearId: string, blocker: string;
    [g] = put(g, "p1", fakeCard("Classe", { typeLine: "Enchantment — Class", oracleText: "Whenever a creature you control attacks, up to one target creature blocks it this combat if able." }));
    [g, bearId] = put(g, "p1", bear());
    [g, blocker] = put(g, "p2", bear("Bloqueur"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = settle(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bearId, defender: "p2" }] });
    g = settle(g, () => [card(blocker)]);
    g = act(g, "p1", { type: "nextStep" });
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [] })).toMatch(/bloq/i);
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: bearId }] });
    expect(g.combat?.blockers?.[blocker]).toEqual([bearId]);
  });
});
