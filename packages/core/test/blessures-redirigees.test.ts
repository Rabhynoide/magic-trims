import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// 614.9 : redirections de blessures (« … is dealt to X instead »), statiques ou jusqu'à la fin du tour.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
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
function resolveUntilChoice(g: GameState): [GameState, string | undefined] {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) {
    const pending = g.stack.find((id) => g.cards[id]!.cardChoice);
    if (pending) return [g, pending];
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return [g, g.stack.find((id) => g.cards[id]!.cardChoice)];
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const real = (name: string, typeLine: string, manaCost: string, oracleText: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine, manaCost, oracleText, colors: ["W"], manaValue: 1, ...extra });
const creature = (name: string, power = "2", toughness = "2") => fakeCard(name, { typeLine: "Creature — Bear", power, toughness, colors: ["G"] });
const SHOCK = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", oracleText: "Shock deals 2 damage to any target.", colors: ["R"], manaValue: 1 });
const PARIAH = real("Pariah", "Enchantment — Aura", "{2}{W}", "Enchant creature\nAll damage that would be dealt to you is dealt to enchanted creature instead.");
const EN_KOR = real("Warrior en-Kor", "Creature — Kor Warrior Knight", "{3}{W}", "{0}: The next 1 damage that would be dealt to this creature this turn is dealt to target creature you control instead.", { power: "2", toughness: "2" });
const BEACON = real("Beacon of Destiny", "Creature — Human Cleric", "{1}{W}", "{T}: The next time a source of your choice would deal damage to you this turn, that damage is dealt to this creature instead.", { power: "1", toughness: "3" });
const BODYGUARDS = real("Weathered Bodyguards", "Artifact Creature — Golem", "{5}", "As long as this creature is untapped, all combat damage that would be dealt to you by unblocked creatures is dealt to this creature instead.\nMorph {3}{W}", { power: "2", toughness: "5" });
const LINK = real("Treacherous Link", "Enchantment — Aura", "{1}{B}", "Enchant creature\nAll damage that would be dealt to enchanted creature is dealt to its controller instead.");
const PALISADE = real("Palisade Giant", "Creature — Giant Soldier", "{4}{W}{W}", "All damage that would be dealt to you and other permanents you control is dealt to this creature instead.", { power: "2", toughness: "7" });
const HARMS_WAY = real("Harm's Way", "Instant", "{W}", "The next 2 damage that a source of your choice would deal to you and/or permanents you control this turn is dealt to any target instead.");
const MIRROR_STRIKE = real("Mirror Strike", "Instant", "{3}{W}", "All combat damage that would be dealt to you this turn by target unblocked creature is dealt to its controller instead.");
const KOR_CHANT = real("Kor Chant", "Instant", "{2}{W}", "All damage that would be dealt this turn to target creature you control by a source of your choice is dealt to another target creature instead.");
const SHIELD_DANCER = real("Shield Dancer", "Creature — Human Rebel", "{2}{W}", "{2}{W}: The next time target attacking creature would deal combat damage to this creature this turn, that creature deals that damage to itself instead.", { power: "1", toughness: "3" });
const GLARECASTER = real("Glarecaster", "Creature — Bird Cleric", "{4}{W}{W}", "Flying\n{5}{W}: The next time damage would be dealt to this creature and/or you this turn, that damage is dealt to any target instead.", { power: "3", toughness: "3" });

function shock(g: GameState, target: { kind: "card" | "player"; id: string }, n = 0): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", SHOCK, n);
  g = mana(g, "p1", "R");
  g = act(g, "p1", { type: "castSpell", cardId: id, targets: [target] });
  return resolveAll(g);
}
function attack(g: GameState, attackers: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender: "p2" })) });
}
const toDamage = (g: GameState) => act(g, "p1", { type: "nextStep", to: "combatDamage" });
const life = (g: GameState, p = "p2") => g.players[p]!.life;

describe("Blessures redirigées (614.9)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [PARIAH, EN_KOR, BEACON, BODYGUARDS, LINK, PALISADE, HARMS_WAY, MIRROR_STRIKE, KOR_CHANT, SHIELD_DANCER, GLARECASTER]) {
      expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  it("Pariah : les blessures destinées au joueur vont à la créature enchantée ; plus de créature, plus de redirection", () => {
    let g = newTestGame(2);
    let bear: string, aura: string;
    [g, bear] = put(g, "p2", creature("Ours", "2", "5"));
    [g, aura] = put(g, "p2", PARIAH, 1);
    g.cards[aura]!.attachedTo = bear;
    const before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before);
    expect(g.cards[bear]!.damage).toBe(2);
    g = act(g, "p2", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = shock(g, { kind: "player", id: "p2" }, 1);
    expect(life(g)).toBe(before - 2);
  });

  it("616.1 : deux redirections s'appliquent : le joueur touché choisit celle qui s'applique", () => {
    let g = newTestGame(2);
    let bearA: string, bearB: string, auraA: string, auraB: string;
    [g, bearA] = put(g, "p2", creature("Ours A", "2", "5"));
    [g, bearB] = put(g, "p2", creature("Ours B", "2", "5"), 1);
    [g, auraA] = put(g, "p2", PARIAH, 2);
    [g, auraB] = put(g, "p2", { ...PARIAH, name: "Pariah B" }, 3);
    g.cards[auraA]!.attachedTo = bearA;
    g.cards[auraB]!.attachedTo = bearB;
    const before = life(g);
    let id: string;
    [g, id] = inHand(g, "p1", SHOCK);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p2" }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.replacementChoice?.playerId).toBe("p2");
    expect(g.replacementChoice?.options).toHaveLength(2);
    const second = g.replacementChoice!.options.find((o) => /Pariah B/.test(o.label))!;
    g = act(g, "p2", { type: "chooseReplacement", optionId: second.id });
    expect(g.replacementChoice).toBeUndefined();
    expect(life(g)).toBe(before);
    expect(g.cards[bearA]!.damage ?? 0).toBe(0);
    expect(g.cards[bearB]!.damage).toBe(2);
  });

  it("616.1 : une redirection et une prévention au même joueur : le joueur choisit laquelle passe d'abord", () => {
    const setup = (shield: number): [GameState, string] => {
      let g = newTestGame(2);
      let bear: string, aura: string;
      [g, bear] = put(g, "p2", creature("Ours", "2", "5"));
      [g, aura] = put(g, "p2", PARIAH, 1);
      g.cards[aura]!.attachedTo = bear;
      g.damagePreventions = [{ sourceName: "Healing Salve", controllerId: "p2", remaining: shield, toPlayers: ["p2"] }];
      let id: string;
      [g, id] = inHand(g, "p1", SHOCK, 2);
      g = mana(g, "p1", "R");
      g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p2" }] });
      g = act(g, "p1", { type: "passPriority" });
      g = act(g, "p2", { type: "passPriority" });
      return [g, bear];
    };
    // La redirection d'abord : Pariah envoie les 2 blessures à l'Ours, la prévention n'est pas entamée.
    let [g, bear] = setup(3);
    const before = life(g);
    expect(g.replacementChoice?.playerId).toBe("p2");
    expect(g.replacementChoice!.options.map((o) => o.label).join(" | ")).toMatch(/Pariah.*autres effets/);
    g = act(g, "p2", { type: "chooseReplacement", optionId: g.replacementChoice!.options.find((o) => /Pariah/.test(o.label))!.id });
    expect(g.cards[bear]!.damage).toBe(2);
    expect(life(g)).toBe(before);
    expect(g.damagePreventions?.[0]?.remaining).toBe(3);
    // La prévention d'abord : tout est prévenu, l'Ours ne reçoit rien.
    [g, bear] = setup(3);
    g = act(g, "p2", { type: "chooseReplacement", optionId: g.replacementChoice!.options.find((o) => /autres effets/.test(o.label))!.id });
    expect(g.cards[bear]!.damage ?? 0).toBe(0);
    expect(life(g)).toBe(before);
    expect(g.damagePreventions?.[0]?.remaining).toBe(1);
    // La prévention d'abord, mais elle ne prévient qu'une blessure : le reste est encore redirigé (616.1f), sans être prévenu deux fois (614.5).
    [g, bear] = setup(1);
    g = act(g, "p2", { type: "chooseReplacement", optionId: g.replacementChoice!.options.find((o) => /autres effets/.test(o.label))!.id });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[bear]!.damage).toBe(1);
    expect(life(g)).toBe(before);
    expect(g.damagePreventions?.[0]?.remaining).toBe(0);
  });

  it("Warrior en-Kor : chaque activation redirige 1 blessure ; le reste est infligé normalement", () => {
    let g = newTestGame(2);
    let kor: string, bear: string;
    [g, kor] = put(g, "p2", EN_KOR);
    [g, bear] = put(g, "p2", creature("Ours", "2", "4"), 1);
    g = act(g, "p2", { type: "activateAbility", cardId: kor, index: 0, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    g = shock(g, { kind: "card", id: kor });
    expect(g.cards[kor]!.damage).toBe(1);
    expect(g.cards[bear]!.damage).toBe(1);
    expect(g.damageRedirects?.[0]).toMatchObject({ remaining: 0 });
    g = endTurn(g, "p1");
    expect(g.damageRedirects).toBeUndefined();
  });

  it("614.9 : une destination qui a quitté le champ de bataille ne reçoit rien, les blessures restent au destinataire initial", () => {
    let g = newTestGame(2);
    let kor: string, bear: string;
    [g, kor] = put(g, "p2", EN_KOR);
    [g, bear] = put(g, "p2", creature("Ours", "2", "4"), 1);
    g = act(g, "p2", { type: "activateAbility", cardId: kor, index: 0, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    g = act(g, "p2", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = shock(g, { kind: "card", id: kor });
    expect(g.cards[kor]!.zone).toBe("graveyard");
  });

  it("Beacon of Destiny : la prochaine blessure de la source choisie va à Beacon, la suivante au joueur", () => {
    let g = newTestGame(2);
    let bear: string, beacon: string;
    [g, bear] = put(g, "p1", creature("Ours", "2", "2"));
    [g, beacon] = put(g, "p2", BEACON);
    g = attack(g, [bear]);
    g = act(g, "p2", { type: "activateAbility", cardId: beacon, index: 0 });
    let pending: string | undefined;
    [g, pending] = resolveUntilChoice(g);
    expect(g.cards[pending!]!.cardChoice!.options).toContain(bear);
    g = act(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: [bear] });
    g = resolveAll(g);
    const before = life(g);
    g = toDamage(g);
    expect(life(g)).toBe(before);
    expect(g.cards[beacon]!.damage).toBe(2);
    expect(g.damageRedirects?.[0]).toMatchObject({ once: true, used: true });
  });

  it("Weathered Bodyguards : redirige les blessures de combat non bloquées tant qu'il est dégagé, pas les autres", () => {
    let g = newTestGame(2);
    let bear: string, guard: string;
    [g, bear] = put(g, "p1", creature("Ours", "3", "3"));
    [g, guard] = put(g, "p2", BODYGUARDS);
    const before = life(g);
    g = shock(g, { kind: "player", id: "p2" });
    expect(life(g)).toBe(before - 2);
    g = attack(g, [bear]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [] });
    g = toDamage(g);
    expect(life(g)).toBe(before - 2);
    expect(g.cards[guard]!.damage).toBe(3);
    let g2 = newTestGame(2);
    let bear2: string, guard2: string;
    [g2, bear2] = put(g2, "p1", creature("Ours", "3", "3"));
    [g2, guard2] = put(g2, "p2", BODYGUARDS);
    g2.cards[guard2]!.tapped = true;
    const before2 = life(g2);
    g2 = act(attack(g2, [bear2]), "p1", { type: "nextStep", to: "declareBlockers" });
    g2 = toDamage(g2);
    expect(life(g2)).toBe(before2 - 3);
  });

  it("Treacherous Link : les blessures de la créature enchantée vont à son contrôleur", () => {
    let g = newTestGame(2);
    let bear: string, link: string;
    [g, bear] = put(g, "p2", creature("Ours"));
    [g, link] = put(g, "p1", LINK);
    g.cards[link]!.attachedTo = bear;
    const before = life(g);
    g = shock(g, { kind: "card", id: bear });
    expect(g.cards[bear]!.damage ?? 0).toBe(0);
    expect(life(g)).toBe(before - 2);
  });

  it("Palisade Giant : reçoit les blessures du joueur et de ses autres permanents, et les siennes", () => {
    let g = newTestGame(2);
    let bear: string, giant: string;
    [g, giant] = put(g, "p2", PALISADE);
    [g, bear] = put(g, "p2", creature("Ours"), 1);
    const before = life(g);
    g = shock(g, { kind: "card", id: bear });
    g = shock(g, { kind: "player", id: "p2" }, 1);
    g = shock(g, { kind: "card", id: giant }, 2);
    expect(g.cards[bear]!.damage ?? 0).toBe(0);
    expect(life(g)).toBe(before);
    expect(g.cards[giant]!.damage).toBe(6);
  });

  it("Harm's Way : 2 des 3 blessures de la source choisie vont à la cible, la dernière au joueur", () => {
    let g = newTestGame(2);
    let bear: string, way: string;
    [g, bear] = put(g, "p1", creature("Ours", "3", "4"));
    [g, way] = inHand(g, "p2", HARMS_WAY);
    g = attack(g, [bear]);
    g = mana(g, "p2", "W");
    g = act(g, "p2", { type: "castSpell", cardId: way, targets: [{ kind: "player", id: "p1" }] });
    let pending: string | undefined;
    [g, pending] = resolveUntilChoice(g);
    g = act(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: [bear] });
    g = resolveAll(g);
    const [b1, b2] = [life(g, "p1"), life(g)];
    g = toDamage(g);
    expect(life(g, "p1")).toBe(b1 - 2);
    expect(life(g)).toBe(b2 - 1);
  });

  it("Mirror Strike : les blessures de combat de la créature non bloquée visée vont à son contrôleur", () => {
    let g = newTestGame(2);
    let bear: string, strike: string;
    [g, bear] = put(g, "p1", creature("Ours", "3", "3"));
    [g, strike] = inHand(g, "p2", MIRROR_STRIKE);
    g = attack(g, [bear]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = mana(g, "p2", "WWWW");
    g = act(g, "p2", { type: "castSpell", cardId: strike, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    const [b1, b2] = [life(g, "p1"), life(g)];
    g = toDamage(g);
    expect(life(g, "p1")).toBe(b1 - 3);
    expect(life(g)).toBe(b2);
  });

  it("Kor Chant : les deux cibles sont différentes ; les blessures de la source choisie changent de créature", () => {
    let g = newTestGame(2);
    let mine: string, other: string, chant: string;
    [g, mine] = put(g, "p2", creature("Ours", "2", "4"));
    [g, other] = put(g, "p1", creature("Loup", "2", "4"));
    [g, chant] = inHand(g, "p2", KOR_CHANT);
    g = mana(g, "p2", "WWW");
    const r = applyAction(g, { actorId: "p2", action: { type: "castSpell", cardId: chant, targets: [{ kind: "card", id: mine }, { kind: "card", id: mine }] } });
    expect(r.ok).toBe(false);
    g = act(g, "p2", { type: "castSpell", cardId: chant, targets: [{ kind: "card", id: mine }, { kind: "card", id: other }] });
    let pending: string | undefined;
    [g, pending] = resolveUntilChoice(g);
    g = act(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: [other] });
    g = resolveAll(g);
    expect(g.damageRedirects?.[0]).toMatchObject({ toCardIds: [mine], byChosen: { ids: [other] }, dest: { card: other } });
  });
});
