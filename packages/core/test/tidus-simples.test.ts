import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword, protectionColors } from "../src/combat.js";
import { grantedTo } from "../src/statics.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder, endTurn, nextStepNoBlocks, advanceUntil } from "./helpers.js";
import deck from "./tidus-simples-oracle.json" with { type: "json" };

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

describe("Deck Tidus, Yuna's Guardian : cartes simples", () => {
  it("les 20 cartes simples du deck sont « full »", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(c as never).level, c.name).toBe("full");
  });

  it("Wakka : un marqueur mis ce tour donne un marqueur à chaque autre créature à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let wakka: string, other: string;
    [g, wakka] = put(g, "p1", real("Wakka, Devoted Guardian"));
    [g, other] = put(g, "p1", bear("Ours"), 1);
    g = putCounter(g, wakka);
    g = advanceUntil(g, (s) => s.turn.step === "end", 40);
    g = resolveAll(g);
    expect(counters(g, other)["+1/+1"]).toBe(1);
  });

  it("Wakka : sans marqueur mis ce tour, rien à la fin du tour (603.4)", () => {
    let g = toMain(newTestGame(2));
    let other: string;
    [g] = put(g, "p1", real("Wakka, Devoted Guardian"));
    [g, other] = put(g, "p1", bear("Ours"), 1);
    g = advanceUntil(g, (s) => s.turn.step === "end", 40);
    g = resolveAll(g);
    expect(counters(g, other)["+1/+1"] ?? 0).toBe(0);
  });

  it("Fathom Mage : pioche quand un marqueur +1/+1 est mis sur elle (facultatif)", () => {
    let g = toMain(newTestGame(2));
    let mage: string;
    [g, mage] = put(g, "p1", real("Fathom Mage"));
    const hand = g.players.p1!.zones.hand.length;
    g = putCounter(g, mage);
    g = decide(g, true);
    expect(counters(g, mage)["+1/+1"]).toBe(1);
    // le sort a quitté la main (-1), la carte piochée y entre (+1)
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 1);
  });

  it("Sab-Sunen : marqueur au début de la première phase principale, deux cartes piochées si le total est impair, et il ne peut attaquer qu'avec un total pair", () => {
    let g = newTestGame(2);
    let sab: string;
    [g, sab] = put(g, "p1", real("Sab-Sunen, Luxa Embodied"));
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = resolveAll(g);
    // 1 marqueur (impair) : deux cartes piochées, et il ne peut plus attaquer.
    expect(counters(g, sab)["+1/+1"]).toBe(1);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
    // Aucune créature ne peut attaquer : le combat est sauté.
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(g.turn.step).toBe("main2");
    // 2 marqueurs (pair) au tour suivant : pas de pioche, et il peut attaquer.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = advanceUntil(g, (s) => s.turn.step === "main1" && s.turn.activePlayerId === "p1" && s.turn.number >= 3, 60);
    g = resolveAll(g);
    expect(counters(g, sab)["+1/+1"]).toBe(2);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(g.turn.step).toBe("declareAttackers");
    expect(() => act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: sab, defender: "p2" }] })).not.toThrow();
  });

  it("Flare of Fortitude : le sacrifice d'une créature blanche non-jeton remplace le coût, les PV ne changent plus et les permanents sont protégés", () => {
    let g = toMain(newTestGame(2));
    let angel: string, ally: string, flare: string;
    [g, angel] = put(g, "p1", fakeCard("Ange", { typeLine: "Creature — Angel", power: "2", toughness: "2", manaCost: "{1}{W}", colors: ["W"] }));
    [g, ally] = put(g, "p1", bear("Ours"), 1);
    [g, flare] = inHand(g, "p1", real("Flare of Fortitude"), 2);
    // Sans créature blanche à sacrifier : refusé.
    expect(() => act(g, "p1", { type: "castSpell", cardId: flare, alternative: true, sacrifice: ally })).toThrow(/sacrifier/i);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: flare, alternative: true, sacrifice: angel });
    expect(g.cards[angel]!.zone).toBe("graveyard");
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[ally]!, "Indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[ally]!, "Hexproof")).toBe(true);
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -3 });
    expect(g.players.p1!.life).toBe(life - 3);
  });

  it("Dawn's Truce : sans cadeau, seulement l'abri ; avec cadeau, aussi indestructible", () => {
    for (const gift of [false, true]) {
      let g = toMain(newTestGame(2));
      let ally: string, spell: string;
      [g, ally] = put(g, "p1", bear("Ours"));
      [g, spell] = inHand(g, "p1", real("Dawn's Truce"), 1);
      g = mana(g, "p1", "CW");
      g = act(g, "p1", { type: "castSpell", cardId: spell, ...(gift ? { gift: "p2" } : {}) });
      g = settle(g);
      expect(hasKeyword(g, g.cards[ally]!, "Hexproof"), `cadeau ${gift}`).toBe(true);
      expect(hasKeyword(g, g.cards[ally]!, "Indestructible"), `cadeau ${gift}`).toBe(gift);
    }
  });

  it("Auron : à l'attaque, +1/+1 puis exil d'une créature du défenseur de force inférieure, jusqu'à ce qu'Auron parte", () => {
    let g = toMain(newTestGame(2));
    let auron: string, small: string, big: string;
    [g, auron] = put(g, "p1", real("Auron, Venerated Guardian"));
    [g, small] = put(g, "p2", bear("Petit", "2", "2"));
    [g, big] = put(g, "p2", bear("Gros", "5", "5"), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: auron, defender: "p2" }] });
    g = settle(g, (c) => (c.ability?.sourceId === auron ? [card(small)] : undefined));
    expect(counters(g, auron)["+1/+1"]).toBe(1);
    expect(g.cards[small]!.zone).toBe("exile");
    expect(g.cards[big]!.zone).toBe("battlefield");
  });

  it("Auron : une créature de force égale ou supérieure n'est pas une cible légale", () => {
    let g = toMain(newTestGame(2));
    let auron: string, big: string;
    [g, auron] = put(g, "p1", real("Auron, Venerated Guardian"));
    [g, big] = put(g, "p2", bear("Gros", "3", "3"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: auron, defender: "p2" }] });
    g = settle(g, () => [card(big)]);
    // Auron a 3 de force après le marqueur : le 3/3 n'est pas « de force inférieure ».
    expect(g.cards[big]!.zone).toBe("battlefield");
  });

  it("Sword of Truth and Justice : +2/+2 et protection contre le blanc et le bleu (702.16)", () => {
    let g = toMain(newTestGame(2));
    let host: string, sword: string, white: string, blue: string, red: string;
    [g, host] = put(g, "p1", bear("Hôte"));
    [g, sword] = put(g, "p1", real("Sword of Truth and Justice"), 1);
    g = act(g, "p1", { type: "attach", cardId: sword, targetId: host });
    [g, white] = put(g, "p2", bear("Blanche", "1", "1"));
    [g, blue] = put(g, "p2", bear("Bleue", "1", "1"), 1);
    [g, red] = put(g, "p2", bear("Rouge", "1", "1"), 2);
    g = structuredClone(g);
    g.cardData[g.cards[white]!.cardId]!.colors = ["W"];
    g.cardData[g.cards[blue]!.cardId]!.colors = ["U"];
    g.cardData[g.cards[red]!.cardId]!.colors = ["R"];
    expect(creatureStats(g, g.cards[host]!)).toEqual({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[host]!, "Protection")).toBeDefined();
    expect(protectionColors(g, g.cards[host]!).sort()).toEqual(["U", "W"]);
  });

  it("Herald of Secret Streams : les créatures avec un marqueur +1/+1 ne peuvent pas être bloquées ; Sphere Grid leur donne portée et piétinement", () => {
    let g = toMain(newTestGame(2));
    let marked: string, plain: string;
    [g] = put(g, "p1", real("Herald of Secret Streams"));
    [g] = put(g, "p1", real("Sphere Grid"), 1);
    [g, marked] = put(g, "p1", bear("Marquée"), 2);
    [g, plain] = put(g, "p1", bear("Nue"), 3);
    g = putCounter(g, marked);
    expect(hasKeyword(g, g.cards[marked]!, "Reach")).toBe(true);
    expect(hasKeyword(g, g.cards[marked]!, "Trample")).toBe(true);
    expect(hasKeyword(g, g.cards[plain]!, "Reach")).toBe(false);
    expect(grantedKeywordsOf(g, marked)).toContain("can't be blocked");
    expect(grantedKeywordsOf(g, plain)).not.toContain("can't be blocked");
  });

  it("Bristly Bill : double les marqueurs +1/+1 de chaque créature qu'on contrôle (701.10e)", () => {
    let g = toMain(newTestGame(2));
    let bill: string, a: string, b: string, theirs: string;
    [g, bill] = put(g, "p1", real("Bristly Bill, Spine Sower"));
    [g, a] = put(g, "p1", bear("A"), 1);
    [g, b] = put(g, "p1", bear("B"), 2);
    [g, theirs] = put(g, "p2", bear("Autre"));
    g = act(g, "p1", { type: "adjustCardCounter", cardId: a, kind: "+1/+1", delta: 3 });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: bill, kind: "+1/+1", delta: 1 });
    g = act(g, "p2", { type: "adjustCardCounter", cardId: theirs, kind: "+1/+1", delta: 2 });
    g = mana(g, "p1", "CCCGG");
    g = act(g, "p1", { type: "activateAbility", cardId: bill, index: 0 });
    g = settle(g);
    expect(counters(g, a)["+1/+1"]).toBe(6);
    expect(counters(g, bill)["+1/+1"]).toBe(2);
    expect(counters(g, b)["+1/+1"] ?? 0).toBe(0);
    expect(counters(g, theirs)["+1/+1"]).toBe(2);
  });

  it("Maester Seymour : monstruosité X = marqueurs parmi les créatures, et marqueurs égaux à sa force au début du combat", () => {
    let g = toMain(newTestGame(2));
    let seymour: string, ally: string;
    [g, seymour] = put(g, "p1", real("Maester Seymour"));
    [g, ally] = put(g, "p1", bear("Ours"), 1);
    g = act(g, "p1", { type: "adjustCardCounter", cardId: ally, kind: "+1/+1", delta: 2 });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: ally, kind: "stun", delta: 1 });
    g = mana(g, "p1", "CCCGG");
    g = act(g, "p1", { type: "activateAbility", cardId: seymour, index: 0 });
    g = settle(g);
    // X = 3 marqueurs parmi les créatures que l'on contrôle (2 +1/+1 et 1 étourdissement) avant la résolution.
    expect(counters(g, seymour)["+1/+1"]).toBe(3);
    expect(g.cards[seymour]!.monstrous).toBe(true);
    // Début du combat : autant de marqueurs que sa force (1/3 de base + 3 = 4) sur une autre créature.
    const before = counters(g, ally)["+1/+1"]!;
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, () => [card(ally)]);
    expect(counters(g, ally)["+1/+1"]).toBe(before + 4);
  });

  it("Lulu : quand un adversaire t'attaque, un marqueur d'étourdissement sur une créature qui t'attaque (122.1d)", () => {
    let g = newTestGame(2);
    let lulu: string, attacker: string;
    [g, lulu] = put(g, "p1", real("Lulu, Stern Guardian"));
    g = endTurn(g, "p1");
    g = settle(g);
    [g, attacker] = put(g, "p2", bear("Assaillant"));
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p1" }] });
    g = settle(g, (c) => (c.ability?.sourceId === lulu ? [card(attacker)] : undefined));
    expect(counters(g, attacker).stun).toBe(1);
  });

  it("Arwen : arrive avec un marqueur d'indestructibilité, puis le retire pour donner des marqueurs +1/+1 et de lien de vie", () => {
    let g = toMain(newTestGame(2));
    let arwen: string, friend: string;
    [g, arwen] = put(g, "p1", real("Arwen, Mortal Queen"));
    [g, friend] = put(g, "p1", bear("Amie"), 1);
    expect(counters(g, arwen).indestructible).toBe(1);
    expect(hasKeyword(g, g.cards[arwen]!, "Indestructible")).toBe(true);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: arwen, index: 0, targets: [card(friend)] });
    g = settle(g);
    expect(counters(g, arwen).indestructible ?? 0).toBe(0);
    for (const id of [arwen, friend]) {
      expect(counters(g, id)["+1/+1"], id).toBe(1);
      expect(counters(g, id).lifelink, id).toBe(1);
    }
    expect(hasKeyword(g, g.cards[friend]!, "Indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[friend]!, "Lifelink")).toBe(true);
  });

  it("Rikku : une créature qui reçoit un marqueur ne peut pas être bloquée ce tour", () => {
    let g = toMain(newTestGame(2));
    let hero: string, wall: string;
    [g] = put(g, "p1", real("Rikku, Resourceful Guardian"));
    [g, hero] = put(g, "p1", bear("Héros"), 1);
    [g, wall] = put(g, "p2", bear("Mur", "0", "4"));
    g = putCounter(g, hero);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: hero, defender: "p2" }] });
    g = settle(g);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    expect(() => act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: wall, attackerId: hero }] })).toThrow();
  });

  it("Rikku : « Steal » déplace un marqueur d'une créature adverse sur une des tiennes, au timing d'un sorcery", () => {
    let g = toMain(newTestGame(2));
    let rikku: string, mine: string, theirs: string;
    [g, rikku] = put(g, "p1", real("Rikku, Resourceful Guardian"));
    [g, mine] = put(g, "p1", bear("Mienne"), 1);
    [g, theirs] = put(g, "p2", bear("Leur"));
    g = act(g, "p2", { type: "adjustCardCounter", cardId: theirs, kind: "+1/+1", delta: 1 });
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: rikku, index: 0, targets: [card(theirs), card(mine)] });
    g = settle(g);
    expect(counters(g, theirs)["+1/+1"] ?? 0).toBe(0);
    expect(counters(g, mine)["+1/+1"]).toBe(1);
  });

  it("The Ozolith : garde les marqueurs d'une créature qui part, puis les déplace sur une créature au début du combat", () => {
    let g = toMain(newTestGame(2));
    let oz: string, victim: string, heir: string;
    [g, oz] = put(g, "p1", real("The Ozolith"));
    [g, victim] = put(g, "p1", bear("Victime"), 1);
    [g, heir] = put(g, "p1", bear("Héritier"), 2);
    g = act(g, "p1", { type: "adjustCardCounter", cardId: victim, kind: "+1/+1", delta: 2 });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: victim, kind: "stun", delta: 1 });
    g = act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard" });
    g = settle(g);
    expect(counters(g, oz)["+1/+1"]).toBe(2);
    expect(counters(g, oz).stun).toBe(1);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, () => [card(heir)]);
    expect(counters(g, heir)["+1/+1"]).toBe(2);
    expect(counters(g, heir).stun).toBe(1);
    expect(Object.values(counters(g, oz)).reduce((a, b) => a + (b ?? 0), 0)).toBe(0);
  });

  it("The Ozolith : une créature sans marqueur qui part ne déclenche rien (603.4)", () => {
    let g = toMain(newTestGame(2));
    let oz: string, victim: string;
    [g, oz] = put(g, "p1", real("The Ozolith"));
    [g, victim] = put(g, "p1", bear("Victime"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard" });
    expect(g.stack).toHaveLength(0);
    expect(counters(g, oz)["+1/+1"] ?? 0).toBe(0);
  });

  it("Luminous Broodmoth : une créature sans vol qui meurt revient avec un marqueur de vol (une seule fois)", () => {
    let g = toMain(newTestGame(2));
    let victim: string, flier: string;
    [g] = put(g, "p1", real("Luminous Broodmoth"));
    [g, victim] = put(g, "p1", bear("Victime"), 1);
    [g, flier] = put(g, "p1", fakeCard("Oiseau", { typeLine: "Creature — Bird", power: "1", toughness: "1", oracleText: "Flying" }), 2);
    g = act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard" });
    g = settle(g);
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(counters(g, victim).flying).toBe(1);
    expect(hasKeyword(g, g.cards[victim]!, "Flying")).toBe(true);
    // Une créature qui avait déjà le vol ne revient pas.
    g = act(g, "p1", { type: "moveCard", cardId: flier, to: "graveyard" });
    g = settle(g);
    expect(g.cards[flier]!.zone).toBe("graveyard");
    // Avec son marqueur de vol, la créature ressuscitée n'est plus concernée.
    g = act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard" });
    g = settle(g);
    expect(g.cards[victim]!.zone).toBe("graveyard");
  });

  it("Reluctant Role Model : engagée en seconde phase principale, elle reçoit un marqueur au choix (vol, lien de vie ou +1/+1)", () => {
    let g = toMain(newTestGame(2));
    let rrm: string;
    [g, rrm] = put(g, "p1", real("Reluctant Role Model"));
    g = act(g, "p1", { type: "setTapped", cardIds: [rrm], tapped: true });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = settle(g);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "lifelink" });
    g = settle(g);
    expect(counters(g, rrm).lifelink).toBe(1);
    expect(hasKeyword(g, g.cards[rrm]!, "Lifelink")).toBe(true);
  });

  it("Reluctant Role Model : dégagée en seconde phase principale, rien (603.4)", () => {
    let g = toMain(newTestGame(2));
    let rrm: string;
    [g, rrm] = put(g, "p1", real("Reluctant Role Model"));
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = settle(g);
    expect(g.replacementChoice).toBeUndefined();
    expect(Object.keys(counters(g, rrm))).toHaveLength(0);
  });

  it("Reluctant Role Model : quand une créature à nous meurt avec des marqueurs, ils passent sur une créature visée", () => {
    let g = toMain(newTestGame(2));
    let rrm: string, victim: string;
    [g, rrm] = put(g, "p1", real("Reluctant Role Model"));
    [g, victim] = put(g, "p1", bear("Victime"), 1);
    g = act(g, "p1", { type: "adjustCardCounter", cardId: victim, kind: "+1/+1", delta: 2 });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: victim, kind: "flying", delta: 1 });
    g = act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard" });
    g = settle(g, () => [card(rrm)]);
    expect(counters(g, rrm)["+1/+1"]).toBe(2);
    expect(counters(g, rrm).flying).toBe(1);
  });

  it("Yuna, Grand Summoner : {T} ajoute un mana, et la prochaine créature lancée ce tour arrive avec deux marqueurs +1/+1 de plus", () => {
    let g = toMain(newTestGame(2));
    let yuna: string, first: string, second: string;
    [g, yuna] = put(g, "p1", real("Yuna, Grand Summoner"));
    [g, first] = inHand(g, "p1", bear("Première"), 1);
    g = structuredClone(g);
    g.cardData[g.cards[g.players.p1!.zones.hand[2]!]!.cardId] = { ...bear("Seconde"), id: g.cards[g.players.p1!.zones.hand[2]!]!.cardId };
    second = g.players.p1!.zones.hand[2]!;
    g = act(g, "p1", { type: "activateAbility", cardId: yuna, index: 0, color: "G" });
    expect(g.players.p1!.manaPool.G).toBe(1);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: first });
    g = settle(g);
    expect(counters(g, first)["+1/+1"]).toBe(2);
    // Une seule fois : la créature suivante arrive sans marqueur.
    g = mana(g, "p1", "GC");
    g = act(g, "p1", { type: "castSpell", cardId: second });
    g = settle(g);
    expect(g.cards[second]!.zone).toBe("battlefield");
    expect(counters(g, second)["+1/+1"] ?? 0).toBe(0);
  });

  it("Yuna, Grand Summoner : un autre permanent à nous qui part au cimetière avec des marqueurs donne autant de marqueurs +1/+1 à une créature", () => {
    let g = toMain(newTestGame(2));
    let victim: string, heir: string;
    [g] = put(g, "p1", real("Yuna, Grand Summoner"));
    [g, victim] = put(g, "p1", fakeCard("Relique", { typeLine: "Artifact", manaCost: "{2}" }), 1);
    [g, heir] = put(g, "p1", bear("Héritier"), 2);
    g = act(g, "p1", { type: "adjustCardCounter", cardId: victim, kind: "charge", delta: 2 });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: victim, kind: "stun", delta: 1 });
    g = act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard" });
    g = settle(g, () => [card(heir)]);
    expect(counters(g, heir)["+1/+1"]).toBe(3);
  });

  it("Tromell : prolifère autant de fois que de créatures non-jetons arrivées ce tour", () => {
    let g = toMain(newTestGame(2));
    let trom: string, tgt: string;
    [g, trom] = put(g, "p1", real("Tromell, Seymour's Butler"));
    [g, tgt] = put(g, "p2", bear("Cible"));
    g = act(g, "p2", { type: "adjustCardCounter", cardId: tgt, kind: "+1/+1", delta: 1 });
    [g] = put(g, "p1", bear("A"), 1);
    [g] = put(g, "p1", bear("B"), 2);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: trom, index: 0 });
    g = settle(g);
    for (let i = 0; i < 6 && g.stack.some((id) => g.cards[id]!.cardChoice); i++) {
      const holder = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
      g = act(g, "p1", { type: "chooseCards", cardId: holder.instanceId, cardIds: holder.cardChoice!.options.filter((o) => o === tgt) });
      g = settle(g);
    }
    // Tromell, A et B sont arrivées ce tour : prolifération 3 fois (le +1/+1 de Tromell compte aussi sur A et B).
    expect(counters(g, tgt)["+1/+1"]).toBe(4);
  });

  it("O'aka : engagée, retire un marqueur d'un permanent non-terrain qu'on contrôle pour piocher une carte", () => {
    let g = toMain(newTestGame(2));
    let oaka: string, host: string;
    [g, oaka] = put(g, "p1", real("O'aka, Traveling Merchant"));
    [g, host] = put(g, "p1", bear("Hôte"), 1);
    g = act(g, "p1", { type: "adjustCardCounter", cardId: host, kind: "+1/+1", delta: 1 });
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: oaka, index: 0, counters: [{ id: host, kind: "+1/+1" }] });
    g = settle(g);
    expect(counters(g, host)["+1/+1"] ?? 0).toBe(0);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
});
