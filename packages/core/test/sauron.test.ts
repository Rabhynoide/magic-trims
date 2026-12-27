import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { hasKeyword, unblockableBy } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { abilitiesOfCard } from "../src/triggers.js";
import deck from "./sauron-oracle.json" with { type: "json" };

// Deck Sauron, the Dark Lord : les cartes du Prompt moteur (Oracle exact de Scryfall), lecture et comportement.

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
    colors: [...new Set((c.manaCost ?? "").match(/[WUBRG]/g) ?? [])],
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
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.newTargets || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.stack.some((id) => g.cards[id]?.modes && !g.cards[id]!.modes!.chosen)) return g;
    if (g.triggerOrder?.length) {
      const ids = [...g.triggerOrder[0]!.ids];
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
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const player = (id: string) => ({ kind: "player" as const, id });
const bear = (name = "Ours", subtype = "Bear") => fakeCard(name, { typeLine: `Creature — ${subtype}`, power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] });
const blue = (name = "Esprit bleu") => fakeCard(name, { typeLine: "Creature — Spirit", power: "1", toughness: "1", manaCost: "{U}", manaValue: 1, colors: ["U"] });

const zone = (g: GameState, p: string, z: "hand" | "graveyard" | "library" | "battlefield") => g.players[p]!.zones[z];
const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const answer = (g: GameState, id: string) => act(g, g.replacementChoice!.playerId, { type: "chooseReplacement", optionId: id });
const toGrave = (g: GameState, p: string, c: CardData, n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, p, c, n);
  return [act(g, p, { type: "moveCard", cardId: id, to: "graveyard", force: true }), id];
};
const knight = () => fakeCard("Chevalier", { typeLine: "Creature — Human Knight", power: "2", toughness: "2", manaCost: "{1}", manaValue: 1, colors: [] });
const legend = () => fakeCard("Relique", { typeLine: "Legendary Artifact", oracleText: "", manaCost: "{1}", manaValue: 1 });
const idx = (g: GameState, id: string, part: string) => abilitiesOfCard(g, g.cards[id]!).activated.findIndex((a) => a.text.includes(part));
const bolt = () => fakeCard("Éclair", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}", manaValue: 1, colors: ["B"] });
const chooseCards = (g: GameState, ids: string[]) => {
  const c = zone(g, "p1", "battlefield").concat(g.stack).map((id) => g.cards[id]!).find((x) => x.cardChoice)!;
  return act(g, c.cardChoice!.playerId ?? c.controllerId, { type: "chooseCards", cardId: c.instanceId, cardIds: ids });
};

describe("deck Sauron : lecture", () => {
  for (const c of deck as OracleCard[]) {
    it(`${c.name} est gérée entièrement`, () => {
      expect(cardSupport(real(c.name)).unknown).toEqual([]);
      expect(cardSupport(real(c.name)).level).toBe("full");
    });
  }
});

describe("Sauron, the Dark Lord", () => {
  it("garde : le contrôleur du sort sacrifie un artefact ou une créature légendaire, sinon le sort est contrecarré", () => {
    let g = toMain(newTestGame(2));
    let sauron: string, spell: string;
    [g, sauron] = put(g, "p2", real("Sauron, the Dark Lord"));
    [g, spell] = inHand(g, "p1", bolt());
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(sauron)] });
    g = settle(g);
    g = act(g, "p1", { type: "decideOptional", cardId: g.stack.at(-1)!, accept: false });
    g = settle(g);
    // Aucun permanent légendaire à sacrifier : le sort est contrecarré.
    expect(zone(g, "p2", "battlefield")).toContain(sauron);
    expect(zone(g, "p1", "graveyard")).toContain(spell);
  });

  it("garde : payée en sacrifiant un artefact légendaire", () => {
    let g = toMain(newTestGame(2));
    let sauron: string, spell: string, relic: string;
    [g, sauron] = put(g, "p2", real("Sauron, the Dark Lord"));
    [g, relic] = put(g, "p1", legend(), 1);
    [g, spell] = inHand(g, "p1", bolt());
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(sauron)] });
    g = settle(g);
    g = act(g, "p1", { type: "decideOptional", cardId: g.stack.at(-1)!, accept: true, choice: relic });
    g = settle(g);
    expect(zone(g, "p1", "graveyard")).toContain(relic);
    expect(zone(g, "p2", "graveyard")).toContain(sauron);
  });

  it("tentation par l'Anneau : la main est défaussée et quatre cartes sont piochées", () => {
    let g = toMain(newTestGame(2));
    let ring: string;
    [g] = put(g, "p1", real("Sauron, the Dark Lord"));
    [g, ring] = put(g, "p1", fakeCard("Tentateur", { typeLine: "Artifact", oracleText: "{0}: The Ring tempts you." }), 1);
    const before = [...zone(g, "p1", "hand")];
    g = act(g, "p1", { type: "activateAbility", cardId: ring, index: 0 });
    g = settle(g);
    for (let i = 0; i < 10 && g.stack.length > 0; i++) {
      if (g.replacementChoice) g = answer(g, g.replacementChoice.options.find((o) => /oui|yes/i.test(o.id))?.id ?? g.replacementChoice.options[0]!.id);
      else if (g.stack.some((id) => g.cards[id]?.cardChoice)) g = chooseCards(g, []);
      else if (g.stack.some((id) => g.cards[id]?.ability?.awaitingDecision)) g = act(g, "p1", { type: "decideOptional", cardId: g.stack.at(-1)!, accept: true });
      else g = settle(g);
    }
    expect(zone(g, "p1", "hand")).toHaveLength(4);
    for (const id of before) expect(zone(g, "p1", "graveyard")).toContain(id);
  });
});

describe("Shadowspear", () => {
  it("les permanents adverses perdent la défense talismanique et l'indestructible", () => {
    let g = toMain(newTestGame(2));
    let spear: string, theirs: string, mine: string;
    const shield = fakeCard("Bouclier", { typeLine: "Artifact", oracleText: "Hexproof, indestructible" });
    [g, spear] = put(g, "p1", real("Shadowspear"));
    [g, theirs] = put(g, "p2", shield);
    [g, mine] = put(g, "p1", shield, 1);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: spear, index: 0 });
    g = settle(g);
    expect(hasKeyword(g, g.cards[theirs]!, "Hexproof")).toBe(false);
    expect(hasKeyword(g, g.cards[theirs]!, "Indestructible")).toBe(false);
    expect(hasKeyword(g, g.cards[mine]!, "Indestructible")).toBe(true);
  });
});

describe("Mount Doom", () => {
  it("jusqu'à deux créatures choisies survivent, les autres sont détruites", () => {
    let g = toMain(newTestGame(2));
    let doom: string, relic: string, a: string, b: string, c: string;
    [g, doom] = put(g, "p1", real("Mount Doom"));
    [g, relic] = put(g, "p1", legend(), 1);
    [g, a] = put(g, "p1", bear("A"), 2);
    [g, b] = put(g, "p2", bear("B"));
    [g, c] = put(g, "p2", bear("C"), 1);
    g = mana(g, "p1", "CCCCCBR");
    g = act(g, "p1", { type: "activateAbility", cardId: doom, index: idx(g, doom, "Sacrifice"), sacrifice: relic });
    g = settle(g);
    g = chooseCards(g, [a, b]);
    g = settle(g);
    expect(zone(g, "p1", "battlefield")).toContain(a);
    expect(zone(g, "p2", "battlefield")).toContain(b);
    expect(zone(g, "p2", "battlefield")).not.toContain(c);
    for (const id of [doom, relic]) expect(zone(g, "p1", "graveyard")).toContain(id);
  });
});

describe("The Black Gate", () => {
  it("la créature ne peut pas être bloquée par les créatures du joueur qui a le plus de points de vie", () => {
    let g = toMain(newTestGame(3));
    let gate: string, me: string, rich: string, poor: string;
    [g, gate] = put(g, "p1", real("The Black Gate"));
    g = act(g, "p1", { type: "setTapped", cardIds: [gate], tapped: false });
    [g, me] = put(g, "p1", bear("Moi"), 1);
    [g, rich] = put(g, "p2", bear("Riche"));
    [g, poor] = put(g, "p3", bear("Pauvre"));
    g = act(g, "p2", { type: "adjustLife", playerId: "p2", delta: 5 });
    g = mana(g, "p1", "CB");
    g = act(g, "p1", { type: "activateAbility", cardId: gate, index: idx(g, gate, "Choose"), targets: [card(me)] });
    g = settle(g);
    expect(unblockableBy(g, g.cards[me]!, g.cards[rich]!)).toBe(true);
    expect(unblockableBy(g, g.cards[me]!, g.cards[poor]!)).toBe(false);
  });
});

describe("Haakon, Stromgald Scourge", () => {
  it("ne se lance que depuis le cimetière, puis permet d'y lancer des Chevaliers", () => {
    let g = toMain(newTestGame(2));
    let haakon: string, other: string;
    [g, haakon] = inHand(g, "p1", real("Haakon, Stromgald Scourge"));
    g = mana(g, "p1", "CBB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: haakon })).toMatch(/cimetière/);
    g = act(g, "p1", { type: "moveCard", cardId: haakon, to: "graveyard", force: true });
    [g, other] = toGrave(g, "p1", knight());
    g = act(g, "p1", { type: "castSpell", cardId: haakon });
    g = settle(g);
    expect(zone(g, "p1", "battlefield")).toContain(haakon);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: other });
    g = settle(g);
    expect(zone(g, "p1", "battlefield")).toContain(other);
  });
});

describe("Riddles in the Dark", () => {
  it("un tas va en main, l'autre au cimetière", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Riddles in the Dark"));
    g = mana(g, "p1", "CCUU");
    const top = zone(g, "p1", "library").slice(0, 4);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = settle(g);
    for (let i = 0; i < 4; i++) g = answer(g, i === 0 ? "down" : "up");
    g = answer(g, "up");
    g = settle(g);
    for (const id of top.slice(1)) expect(zone(g, "p1", "hand")).toContain(id);
    expect(zone(g, "p1", "graveyard")).toContain(top[0]);
  });
});

describe("Afterlife from the Loam", () => {
  it("une créature du cimetière de chaque joueur arrive sous mon contrôle, en tant que Zombie", () => {
    let g = toMain(newTestGame(2));
    let spell: string, mine: string, theirs: string;
    [g, spell] = inHand(g, "p1", real("Afterlife from the Loam"));
    [g, mine] = toGrave(g, "p1", bear("Mien"), 1);
    [g, theirs] = toGrave(g, "p2", bear("Sien"));
    g = mana(g, "p1", "CCCCCCBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(mine), card(theirs)] });
    g = settle(g);
    for (const id of [mine, theirs]) {
      expect(zone(g, "p1", "battlefield")).toContain(id);
      expect(currentTypeLine(g, g.cards[id]!)).toContain("Zombie");
    }
  });
});
