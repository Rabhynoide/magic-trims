import { chooseBotAction } from "../src/bot.js";
import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { modifyDamage } from "../src/statics.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./wakanda-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[]; keywords?: string[] };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}
function setData(g: GameState, id: string, card: CardData): void {
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  setData(g, id, card);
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
const waiting = (g: GameState) => g.stack.some((id) => (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice);
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const pendingModes = (g: GameState) => g.stack.some((id) => g.cards[id]!.modes && !g.cards[id]!.modes!.chosen);
const choosing = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name: string, p = "2", t = "2") => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: p, toughness: t });

describe("Wakanda : lecture", () => {
  it("les 78 cartes du deck sont gérées en entier", () => {
    const partial = (deck as OracleCard[]).map((c) => c.name).filter((n) => cardSupport(real(n)).level !== "full");
    expect(partial).toEqual([]);
  });
});

describe("Destruction filtrée et quantités", () => {
  it("Valorous Stance : détruit seulement une créature d'endurance 4 ou plus", () => {
    let g = toMain(newTestGame(2));
    let big: string, small: string, spell: string;
    [g, big] = put(g, "p2", bear("Gros", "4", "4"));
    [g, small] = put(g, "p2", bear("Petit"));
    [g, spell] = inHand(g, "p1", real("Valorous Stance"));
    g = mana(g, "p1", "CW");
    expect(() => act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: small }], modes: [1] } as GameAction)).toThrow();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: big }], modes: [1] } as GameAction));
    expect(g.cards[big]!.zone).toBe("graveyard");
    expect(g.cards[small]!.zone).toBe("battlefield");
  });

  it("Martial Coup : X = 5 détruit les autres créatures mais pas les jetons ; X = 2 ne détruit rien", () => {
    for (const [x, survives] of [[5, false], [2, true]] as const) {
      let g = toMain(newTestGame(2));
      let other: string, spell: string;
      [g, other] = put(g, "p2", bear("Ours"));
      [g, spell] = inHand(g, "p1", real("Martial Coup"));
      g = mana(g, "p1", "WWWWWWWWWWW".slice(0, x + 2));
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x } as GameAction));
      expect(g.cards[other]!.zone === "battlefield").toBe(survives);
      const soldiers = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
      expect(soldiers).toHaveLength(x);
    }
  });

  it("Overwhelming Stampede : +X/+X et piétinement, X = la plus grande force", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p1", bear("Petit", "1", "1"));
    [g, b] = put(g, "p1", bear("Gros", "5", "5"));
    [g, spell] = inHand(g, "p1", real("Overwhelming Stampede"));
    g = mana(g, "p1", "CCCGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 6, toughness: 6 });
    expect(creatureStats(g, g.cards[b]!)).toMatchObject({ power: 10, toughness: 10 });
    expect(hasKeyword(g, g.cards[a]!, "Trample")).toBe(true);
  });

  it("Greater Good : pioche autant que la force de la créature sacrifiée, puis défausse trois cartes", () => {
    let g = toMain(newTestGame(2));
    let gg: string, victim: string;
    [g, gg] = put(g, "p1", real("Greater Good"));
    [g, victim] = put(g, "p1", bear("Colosse", "4", "4"));
    const hand0 = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: gg, index: 0, sacrifice: victim });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand0 + 4);
    const choice = choosing(g)!;
    const three = choice.cardChoice!.options.slice(0, 3);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: three }));
    expect(g.players.p1!.zones.hand.length).toBe(hand0 + 1);
    expect(three.every((id) => g.cards[id]!.zone === "graveyard")).toBe(true);
  });
});

describe("Capacités activées : défausse et entretien", () => {
  it("Trading Post : défausse une carte choisie pour gagner 4 PV", () => {
    let g = toMain(newTestGame(2));
    let post: string;
    [g, post] = put(g, "p1", real("Trading Post"));
    g = mana(g, "p1", "C");
    const card = g.players.p1!.zones.hand[0]!;
    const life = g.players.p1!.life;
    expect(refuse(g, "p1", { type: "activateAbility", cardId: post, index: 0 })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: post, index: 0, discard: [card] }));
    expect(g.cards[card]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(life + 4);
  });

  it("Scourglass : seulement pendant ton entretien ; détruit tout sauf artefacts et terrains", () => {
    const setup = (g: GameState) => {
      let glass: string, c1: string, art: string;
      [g, glass] = put(g, "p1", real("Scourglass"));
      [g, c1] = put(g, "p2", bear("Ours"));
      [g, art] = put(g, "p2", fakeCard("Rouage", { typeLine: "Artifact", manaValue: 2 }));
      return { g, glass, c1, art };
    };
    const main = setup(toMain(newTestGame(2)));
    expect(refuse(main.g, "p1", { type: "activateAbility", cardId: main.glass, index: 0 })).toMatch(/entretien/);
    let s = setup(newTestGame(2));
    // Tour suivant de p1 : l'entretien.
    let g = endTurn(endTurn(s.g, "p1"), "p2");
    expect(g.turn.step).toBe("upkeep");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: s.glass, index: 0 }));
    expect(g.cards[s.c1]!.zone).toBe("graveyard");
    expect(g.cards[s.art]!.zone).toBe("battlefield");
  });
});

describe("Équipements qui s'attachent en arrivant", () => {
  it("Vibranium Strike Gauntlets : s'attache à la créature ciblée et donne +3/+0, piétinement", () => {
    let g = toMain(newTestGame(2));
    let c: string, eq: string;
    [g, c] = put(g, "p1", bear("Ours"));
    [g, eq] = inHand(g, "p1", real("Vibranium Strike Gauntlets"));
    g = mana(g, "p1", "CCCU");
    g = act(g, "p1", { type: "castSpell", cardId: eq });
    g = act(g, "p1", { type: "passPriority" });
    g = g.stack.length > 0 && g.cards[g.stack[g.stack.length - 1]!]!.ability?.needsTargets ? act(g, "p1", { type: "chooseTargets", cardId: g.stack[g.stack.length - 1]!, targets: [{ kind: "card", id: c }] }) : g;
    g = resolveAll(g);
    expect(g.cards[eq]!.attachedTo).toBe(c);
    expect(creatureStats(g, g.cards[c]!).power).toBe(5);
    expect(hasKeyword(g, g.cards[c]!, "Trample")).toBe(true);
  });
});

const OPP = { controllerId: "p2", spell: false, combat: false } as const;
const monarchOf = (g: GameState) => (g as unknown as { monarch?: string }).monarch;

describe("Prévention et remplacement", () => {
  it("Heart-Shaped Herb : prévient 1 blessure des sources adverses seulement", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Heart-Shaped Herb"));
    expect(modifyDamage(g, OPP, { player: "p1" }, 3)).toBe(2);
    expect(modifyDamage(g, OPP, { player: "p1" }, 1)).toBe(0);
    expect(modifyDamage(g, { ...OPP, controllerId: "p1" }, { player: "p1" }, 3)).toBe(3);
  });

  it("Heart-Shaped Herb : sacrifier une créature la fait revenir avec trois marqueurs et rend monarque", () => {
    let g = toMain(newTestGame(2));
    let herb: string, c: string;
    [g, herb] = put(g, "p1", real("Heart-Shaped Herb"));
    [g, c] = put(g, "p1", bear("Ours"));
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: herb, index: 0 });
    g = resolveAll(g);
    const choice = choosing(g)!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [c] }));
    expect(g.cards[herb]!.zone).toBe("graveyard");
    const back = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((x) => x.cardId === g.cards[c]!.cardId)!;
    expect(back.counters["+1/+1"]).toBe(3);
    expect(monarchOf(g)).toBe("p1");
  });

  it("Panther Habit : la créature équipée reçoit des marqueurs au lieu de blessures", () => {
    let g = toMain(newTestGame(2));
    let habit: string, c: string;
    [g, c] = put(g, "p1", bear("Ours"));
    [g, habit] = put(g, "p1", real("Panther Habit"));
    g.cards[habit]!.attachedTo = c;
    expect(modifyDamage(g, OPP, { card: g.cards[c]! }, 3)).toBe(0);
    expect(g.cards[c]!.counters["+1/+1"]).toBe(3);
  });

  it("Divine Visitation : les jetons de créature deviennent des Anges 4/4 volants et vigilants", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", real("Divine Visitation"));
    [g, spell] = inHand(g, "p1", real("Martial Coup"));
    g = mana(g, "p1", "WWWW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x: 2 } as GameAction));
    const tokens = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
    expect(tokens).toHaveLength(2);
    for (const t of tokens) {
      expect(creatureStats(g, t)).toMatchObject({ power: 4, toughness: 4 });
      expect(hasKeyword(g, t, "Flying")).toBe(true);
      expect(hasKeyword(g, t, "Vigilance")).toBe(true);
    }
  });
});

describe("Monstruosité, perles, clones, exil et combat", () => {
  it("Fleecemane Lion : monstrueux une seule fois, +1 marqueur, défense talismanique et indestructible", () => {
    let g = toMain(newTestGame(2));
    let lion: string;
    [g, lion] = put(g, "p1", real("Fleecemane Lion"));
    expect(hasKeyword(g, g.cards[lion]!, "Indestructible")).toBe(false);
    g = mana(g, "p1", "CCCGWCCCGW");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: lion, index: 0 }));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: lion, index: 0 }));
    expect(g.cards[lion]!.counters["+1/+1"]).toBe(1);
    expect(hasKeyword(g, g.cards[lion]!, "Indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[lion]!, "Hexproof")).toBe(true);
  });

  it("Helm of the Host : au début du combat, un jeton copie non légendaire de la créature équipée, avec la célérité", () => {
    let g = toMain(newTestGame(2));
    let helm: string, c: string;
    [g, c] = put(g, "p1", fakeCard("Roi", { typeLine: "Legendary Creature — Human", manaValue: 3, power: "3", toughness: "3" }));
    [g, helm] = put(g, "p1", real("Helm of the Host"));
    g.cards[helm]!.attachedTo = c;
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    const copies = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((x) => x.isToken);
    expect(copies).toHaveLength(1);
    expect(g.cardData[copies[0]!.cardId]!.typeLine).not.toMatch(/Legendary/);
    expect(hasKeyword(g, copies[0]!, "Haste")).toBe(true);
  });

  it("Kimoyo Beads : un mode différent chaque tour, Prime Bead remet les modes à zéro", () => {
    let g = toMain(newTestGame(2));
    let beads: string;
    [g, beads] = put(g, "p1", real("Kimoyo Beads"));
    const endStep = (state: GameState, mode: number): GameState => {
      state = resolveAll(act(state, "p1", { type: "nextStep", to: "end" }));
      const c = state.stack.map((id) => state.cards[id]!).find((x) => x.modes && !x.modes.chosen)!;
      expect(c).toBeTruthy();
      return resolveAll(act(state, "p1", { type: "chooseModes", cardId: c.instanceId, modes: [mode] }));
    };
    const hand = g.players.p1!.zones.hand.length;
    g = endStep(g, 0);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.cards[beads]!.modesChosen).toEqual([0]);
    // Le même mode est refusé au tour suivant.
    g = endTurn(endTurn(g, "p1"), "p2");
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    const c2 = g.stack.map((id) => g.cards[id]!).find((x) => x.modes && !x.modes.chosen)!;
    expect(refuse(g, "p1", { type: "chooseModes", cardId: c2.instanceId, modes: [0] })).toMatch(/déjà/);
    // #436 : le bot ne propose que les modes pas encore pris (`legalModes`), au lieu de rechoisir le mode 0 sans fin.
    expect(chooseBotAction(g, "p1")).toEqual({ type: "chooseModes", cardId: c2.instanceId, modes: [1] });
    const life = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "chooseModes", cardId: c2.instanceId, modes: [2] }));
    expect(g.players.p1!.life).toBe(life + 3);
    expect(g.cards[beads]!.zone).toBe("battlefield");
    expect(g.cards[beads]!.modesChosen).toBeUndefined();
  });

  it("King Solomon's Frogs : exile jusqu'à un permanent par adversaire de valeur de mana 3 ou plus, son contrôleur pioche", () => {
    let g = toMain(newTestGame(3));
    let big: string, small: string, frogs: string;
    [g, big] = put(g, "p2", fakeCard("Gros", { typeLine: "Creature — Bear", manaValue: 4, power: "4", toughness: "4" }));
    [g, small] = put(g, "p3", bear("Petit"));
    [g, frogs] = inHand(g, "p1", real("King Solomon's Frogs"));
    g = mana(g, "p1", "CCCW");
    const hand = g.players.p2!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: frogs }));
    // Une cible facultative par adversaire, choisie quand la capacité part sur la pile.
    const trig = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.needsTargets)!;
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: small }] })).toMatch(/cible/i);
    const twoOnSame = [{ kind: "card" as const, id: big }, { kind: "card" as const, id: big }];
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: twoOnSame })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: big }] }));
    expect(g.cards[big]!.zone).toBe("exile");
    expect(g.cards[small]!.zone).toBe("battlefield");
    expect(g.players.p2!.zones.hand.length).toBe(hand + 1);
  });

  it("King Solomon's Frogs : une cible chez chaque adversaire, chacun pioche", () => {
    let g = toMain(newTestGame(3));
    const big = (n: string) => fakeCard(n, { typeLine: "Creature — Bear", manaValue: 4, power: "4", toughness: "4" });
    let a: string, b: string, frogs: string;
    [g, a] = put(g, "p2", big("A"));
    [g, b] = put(g, "p3", big("B"));
    [g, frogs] = inHand(g, "p1", real("King Solomon's Frogs"));
    g = mana(g, "p1", "CCCW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: frogs }));
    const trig = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.needsTargets)!;
    const h2 = g.players.p2!.zones.hand.length;
    const h3 = g.players.p3!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] }));
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.players.p2!.zones.hand.length).toBe(h2 + 1);
    expect(g.players.p3!.zones.hand.length).toBe(h3 + 1);
  });

  it("Fight for the Throne : marqueur, combat, et monarque si la créature adverse meurt (avec ton commandant)", () => {
    for (const withCommander of [true, false]) {
      let g = toMain(newTestGame(2));
      let mine: string, theirs: string, spell: string;
      [g, mine] = put(g, "p1", bear("Ours", "2", "2"));
      [g, theirs] = put(g, "p2", bear("Cible", "2", "3"));
      if (withCommander) g.cards[mine]!.isCommander = true;
      [g, spell] = inHand(g, "p1", real("Fight for the Throne"));
      g = mana(g, "p1", "CG");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] }));
      expect(g.cards[mine]!.counters["+1/+1"]).toBe(1);
      expect(g.cards[theirs]!.zone).toBe("graveyard");
      expect(monarchOf(g)).toBe(withCommander ? "p1" : undefined);
    }
  });

  it("Hammer of Nazahn : s'attache à une créature quand un équipement arrive", () => {
    let g = toMain(newTestGame(2));
    let c: string, hammer: string;
    [g, c] = put(g, "p1", bear("Ours"));
    [g, hammer] = inHand(g, "p1", real("Hammer of Nazahn"));
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "castSpell", cardId: hammer });
    g = resolveAll(g);
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: g.stack[g.stack.length - 1]!, accept: true }));
    expect(g.cards[hammer]!.zone).toBe("battlefield");
    expect(g.cards[hammer]!.attachedTo).toBe(c);
  });
});
