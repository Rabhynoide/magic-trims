import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport, modesCost, parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./pantlaza-oracle.json" with { type: "json" };

// Deck Pantlaza, Sun-Favored : cartes simples (Oracle exact dans `pantlaza-oracle.json`).
type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; manaValue: number; colors: string[]; power?: string; toughness?: string };

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: c.manaValue, colors: c.colors, ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
}
const dino = (name: string, power: number, toughness: number) => fakeCard(name, { typeLine: "Creature — Dinosaur", manaValue: 3, manaCost: "{3}", power: String(power), toughness: String(toughness), colors: ["G"] });
const beast = (name: string, power: number, toughness: number) => fakeCard(name, { typeLine: "Creature — Beast", manaValue: 2, manaCost: "{2}", power: String(power), toughness: String(toughness), colors: ["G"] });
const bolt = (n: number) => fakeCard("Foudre", { typeLine: "Instant", oracleText: `Foudre deals ${n} damage to any target.`, manaCost: "{R}", manaValue: 1, colors: ["R"] });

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
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function inLibrary(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
type Pick = (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined;
/** Passe la priorité jusqu'à ce qu'un choix soit demandé (décision, cartes, rejeu, lancer en attente) ou que la pile soit vide. */
function settle(g: GameState, pick?: Pick, max = 60): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision || (g.cards[id]?.modes && !g.cards[id]!.modes!.chosen))) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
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
/** Accepte un « you may » en attente. */
function accept(g: GameState, playerId = "p1"): GameState {
  const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
  if (!trigger) throw new Error("Aucune décision en attente");
  return act(g, playerId, { type: "decideOptional", cardId: trigger.instanceId, accept: true });
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const player = (id: string) => ({ kind: "player" as const, id });
const pt = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
const named = (g: GameState, playerId: string, name: string) => g.players[playerId]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);
const pendingChoice = (g: GameState) => g.stack.find((id) => g.cards[id]!.cardChoice);

describe("Pantlaza, Sun-Favored : cartes simples", () => {
  it("les dix cartes sont entièrement gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Tooth and Nail : l'intrication se lit, coûte {2} et choisit les deux modes ; un seul mode sans la payer", () => {
    const parsed = parseSpellEffects(real("Tooth and Nail").oracleText, "Tooth and Nail");
    expect(parsed.modes?.entwine).toBe("{2}");
    expect(modesCost(parsed, [1])).toBe("");
    expect(modesCost(parsed, [0, 1])).toBe("{2}");
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string, c: string;
    [g, spell] = inHand(g, "p1", real("Tooth and Nail"), 0);
    [g, a] = inHand(g, "p1", beast("Ours A", 2, 2), 1);
    [g, b] = inHand(g, "p1", beast("Ours B", 3, 3), 2);
    [g, c] = inHand(g, "p1", beast("Ours C", 4, 4), 3);
    g = mana(g, "p1", "GGGGGGG");
    // Mode 2 seul : au plus deux créatures de la main arrivent (pas trois).
    let one = act(structuredClone(g), "p1", { type: "castSpell", cardId: spell, modes: [1] });
    one = settle(one);
    const choice = pendingChoice(one);
    expect(choice).toBeDefined();
    expect(one.cards[choice!]!.cardChoice!.max).toBe(2);
    expect(refuse(one, "p1", { type: "chooseCards", cardId: choice!, cardIds: [a, b, c] })).toBeTruthy();
    one = settle(act(one, "p1", { type: "chooseCards", cardId: choice!, cardIds: [a, c] }));
    expect([one.cards[a]!.zone, one.cards[b]!.zone, one.cards[c]!.zone]).toEqual(["battlefield", "hand", "battlefield"]);
    // Les deux modes sans payer l'intrication : le mana ne suffit pas ({7} seulement).
    expect(refuse(structuredClone(g), "p1", { type: "castSpell", cardId: spell, modes: [0, 1] })).toMatch(/mana/i);
    // Avec {2} de plus : les deux modes sont acceptés.
    const both = act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: spell, modes: [0, 1] });
    expect(both.stack).toContain(spell);
  });

  it("Pantlaza : découvrir X (endurance du Dinosaure arrivé), une seule fois par tour", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inLibrary(g, "p1", fakeCard("Petit sort", { typeLine: "Sorcery", manaValue: 2, manaCost: "{1}{G}", oracleText: "You gain 3 life.", colors: ["G"] }), 0);
    // Pantlaza (endurance 4) arrive : découvrir 4 trouve le sort de valeur de mana 2.
    [g] = put(g, "p1", real("Pantlaza, Sun-Favored"));
    g = settle(g);
    g = settle(accept(g));
    expect(g.pendingCast?.cardId).toBe(spell);
    g = act(g, "p1", { type: "declineCast", cardId: spell });
    expect(g.cards[spell]!.zone).toBe("hand");
    // Un autre Dinosaure arrive ce tour : plus de découverte (« only once each turn »).
    [g] = put(g, "p1", dino("Autre dino", 1, 1), 0);
    g = settle(g);
    expect(g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision)).toBe(false);
    expect(g.pendingCast).toBeFalsy();
  });

  it("Belligerent Yearling : sa force de base devient celle du Dinosaure arrivé, jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let yearling: string;
    [g, yearling] = put(g, "p1", real("Belligerent Yearling"));
    expect(pt(g, yearling)).toBe("1/2");
    [g] = put(g, "p1", dino("Gros dino", 5, 5), 0);
    g = settle(g);
    g = settle(accept(g));
    expect(pt(g, yearling)).toBe("5/2");
    // Jusqu'à la fin du tour seulement.
    g = endTurn(g, "p1");
    expect(pt(g, yearling)).toBe("1/2");
  });

  it("Wrathful Raptors : le Dinosaure blessé inflige autant de blessures à une cible qui n'est pas un Dinosaure", () => {
    let g = toMain(newTestGame(2));
    let ally: string, foe: string, otherDino: string, spell: string;
    [g] = put(g, "p1", real("Wrathful Raptors"));
    [g, ally] = put(g, "p1", dino("Allié", 2, 6), 0);
    [g, otherDino] = put(g, "p2", dino("Dino adverse", 1, 6), 0);
    [g, foe] = put(g, "p2", beast("Ours adverse", 2, 4), 1);
    [g, spell] = inHand(g, "p1", bolt(3), 0);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(ally)] });
    // La capacité cible : un Dinosaure n'est pas une cible légale, l'Ours oui.
    const waiting = (s: GameState) => s.stack.map((id) => s.cards[id]!).find((c) => c.ability?.needsTargets);
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const trigger = waiting(g);
    expect(trigger).toBeDefined();
    expect(applyAction(g, { actorId: "p1", action: { type: "chooseTargets", cardId: trigger!.instanceId, targets: [card(otherDino)] } }).ok).toBe(false);
    g = settle(g, () => [card(foe)]);
    expect(g.cards[foe]!.damage).toBe(3);
    expect(g.cards[otherDino]!.damage ?? 0).toBe(0);
  });

  it("Regal Behemoth : un mana de la couleur choisie en plus, seulement en étant le monarque", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g] = put(g, "p1", real("Regal Behemoth"));
    [g, land] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), 0);
    g = settle(g);
    expect(g.monarch).toBe("p1");
    const before = { ...g.players.p1!.manaPool };
    g = act(g, "p1", { type: "tapForMana", cardId: land, choice: 0 } as GameAction);
    // La couleur du mana en plus est choisie par le joueur (rejeu de l'action).
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "U" });
    expect(g.players.p1!.manaPool.G).toBe((before.G ?? 0) + 1);
    expect(g.players.p1!.manaPool.U).toBe((before.U ?? 0) + 1);
    // Sans être le monarque : pas de mana en plus.
    let h = toMain(newTestGame(2));
    let land2: string;
    [h] = put(h, "p1", real("Regal Behemoth"));
    [h, land2] = put(h, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), 0);
    h = settle(h);
    h = structuredClone(h);
    h.monarch = "p2";
    h = act(h, "p1", { type: "tapForMana", cardId: land2, choice: 0 } as GameAction);
    expect(h.replacementChoice).toBeFalsy();
    expect(h.players.p1!.manaPool.G).toBe(1);
  });

  it("From the Rubble : revient avec un marqueur de finalité, une créature du type choisi seulement", () => {
    let g = toMain(newTestGame(2));
    let rubble: string, dinoCard: string, bearCard: string;
    [g, rubble] = inHand(g, "p1", real("From the Rubble"), 0);
    [g, dinoCard] = inHand(g, "p1", dino("Dino mort", 2, 2), 1);
    [g, bearCard] = inHand(g, "p1", beast("Ours mort", 2, 2), 2);
    g = act(g, "p1", { type: "moveCard", cardId: dinoCard, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: bearCard, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: rubble, to: "battlefield", force: true });
    g = settle(g);
    // Le type de créature choisi en arrivant (posé ici directement).
    g.cards[rubble]!.chosenType = "Dinosaur";
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = settle(g, (c) => [card(dinoCard)]);
    expect(g.cards[dinoCard]!.zone).toBe("battlefield");
    expect(g.cards[dinoCard]!.counters.finality).toBe(1);
    expect(g.cards[bearCard]!.zone).toBe("graveyard");
  });

  it("Gishath : révèle autant de cartes que de blessures, les Dinosaures vont sur le champ de bataille, le reste dessous", () => {
    let g = toMain(newTestGame(2));
    let gishath: string;
    [g, gishath] = put(g, "p1", real("Gishath, Sun's Avatar"));
    const top: string[] = [];
    const kinds = [dino("Dino A", 1, 1), beast("Ours B", 1, 1), dino("Dino C", 1, 1), beast("Ours D", 1, 1), beast("Ours E", 1, 1), beast("Ours F", 1, 1), dino("Dino G", 1, 1), beast("Ours H", 1, 1)];
    kinds.forEach((k, i) => {
      let id: string;
      [g, id] = inLibrary(g, "p1", k, i);
      top.push(id);
    });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: gishath, defender: "p2" }] });
    g = advanceUntil(g, (s) => !!pendingChoice(s));
    const choice = pendingChoice(g)!;
    // Les 7 premières cartes sont révélées (7 blessures) ; seuls les Dinosaures sont choisissables, autant que l'on veut.
    expect(g.cards[choice]!.cardChoice!.options.sort()).toEqual([top[0], top[2], top[6]].sort());
    expect(g.cards[choice]!.cardChoice!.max).toBe(3);
    g = settle(act(g, "p1", { type: "chooseCards", cardId: choice, cardIds: [top[0]!, top[6]!] }));
    expect([g.cards[top[0]!]!.zone, g.cards[top[6]!]!.zone, g.cards[top[2]!]!.zone, g.cards[top[1]!]!.zone]).toEqual(["battlefield", "battlefield", "library", "library"]);
    // La huitième carte n'a pas été révélée : toujours en haut de la bibliothèque.
    expect(g.players.p1!.zones.library[0]).toBe(top[7]);
    // Les autres cartes révélées sont dessous.
    expect(g.players.p1!.zones.library.slice(-5).sort()).toEqual([top[1], top[2], top[3], top[4], top[5]].sort());
  });

  it("Ghalta and Mavren : un Dinosaure X/X engagé et attaquant, ou X Vampires (X = autres attaquants)", () => {
    const attack = (modeIndex: number) => {
      let g = toMain(newTestGame(2));
      let ghalta: string, a: string, b: string;
      [g, ghalta] = put(g, "p1", real("Ghalta and Mavren"));
      [g, a] = put(g, "p1", beast("Ours 3/3", 3, 3), 0);
      [g, b] = put(g, "p1", beast("Ours 5/1", 5, 1), 0);
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [ghalta, a, b].map((cardId) => ({ cardId, defender: "p2" })) });
      g = settle(g);
      const modal = g.stack.map((id) => g.cards[id]!).find((c) => c.modes && !c.modes.chosen);
      expect(modal).toBeDefined();
      g = act(g, "p1", { type: "chooseModes", cardId: modal!.instanceId, modes: [modeIndex] });
      return { g: settle(g), ghalta };
    };
    const first = attack(0);
    const [token] = named(first.g, "p1", "Dinosaur Token").length ? named(first.g, "p1", "Dinosaur Token") : first.g.players.p1!.zones.battlefield.filter((id) => first.g.cards[id]!.isToken);
    expect(token).toBeDefined();
    expect(pt(first.g, token!)).toBe("5/5");
    expect(first.g.cards[token!]!.tapped).toBe(true);
    expect(first.g.combat!.attackers[token!]).toBe("p2");
    const second = attack(1);
    const vampires = second.g.players.p1!.zones.battlefield.filter((id) => second.g.cards[id]!.isToken);
    expect(vampires).toHaveLength(2);
    expect(pt(second.g, vampires[0]!)).toBe("1/1");
  });

  it("Bronzebeak Foragers : met dans le cimetière la carte exilée de valeur de mana X et fait gagner X PV", () => {
    let g = toMain(newTestGame(2));
    let foe: string, foragers: string;
    [g, foe] = put(g, "p2", beast("Ours adverse", 2, 2), 0);
    [g, foragers] = put(g, "p1", real("Bronzebeak Foragers"));
    g = settle(g, () => [card(foe)]);
    expect(g.cards[foe]!.zone).toBe("exile");
    expect(g.cards[foe]!.exiledWith).toBe(foragers);
    const life = g.players.p1!.life;
    // X = 3 : la carte a une valeur de mana de 2, ce n'est pas une cible légale.
    g = mana(g, "p1", "WWWW");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: foragers, index: 0, x: 3, targets: [card(foe)] } as GameAction)).toBeTruthy();
    g = settle(act(g, "p1", { type: "activateAbility", cardId: foragers, index: 0, x: 2, targets: [card(foe)] } as GameAction), () => [card(foe)]);
    expect(g.cards[foe]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(life + 2);
  });

  it("Descendants' Path : lance gratuitement la créature qui partage un type, sinon la met dessous", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Descendants' Path"));
    [g] = put(g, "p1", dino("Mon dino", 2, 2), 0);
    let match: string, miss: string;
    [g, match] = inLibrary(g, "p1", dino("Dino du dessus", 3, 3), 0);
    let h: GameState;
    h = endTurn(endTurn(g, "p1"), "p2");
    h = settle(h);
    expect(h.pendingCast?.cardId).toBe(match);
    // Lancée sans payer son coût : elle arrive sur la pile puis sur le champ de bataille.
    h = settle(act(h, "p1", { type: "castSpell", cardId: match, permission: undefined } as GameAction));
    expect(h.cards[match]!.zone).toBe("battlefield");
    // Une créature qui ne partage aucun type va dessous.
    [g, miss] = inLibrary(g, "p1", beast("Ours du dessus", 2, 2), 0);
    h = settle(endTurn(endTurn(g, "p1"), "p2"));
    expect(h.pendingCast).toBeFalsy();
    expect(h.cards[miss]!.zone).toBe("library");
    expect(h.players.p1!.zones.library.at(-1)).toBe(miss);
  });
});
