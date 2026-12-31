import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword, totalToxic, unblockableBy } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { grantedTo } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame, nextStepNoBlocks } from "./helpers.js";
import deck from "./atraxa-praetors-voice-oracle.json" with { type: "json" };

// Deck Atraxa, Praetors' Voice (cartes simples) : Contaminant Grafter, Norn's Decree, Skrelv's Hive, Necrogen Communion,
// Skrelv Defector Mite, Vishgraz, Phyresis Outbreak, Ezuri. Texte Oracle exact du fichier généré par `scripts/deck-oracle.mts`.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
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

function resolveAll(g: GameState, max = 60): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

const bear = (name = "Bear", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", ...extra });

/** p1 attaque p2 avec ces créatures, sans bloqueur, jusqu'après les blessures de combat. */
function attack(g: GameState, ids: string[], defender = "p2"): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
  g = resolveAll(g);
  for (let i = 0; i < 4 && g.turn.step !== "combatDamage" && g.turn.step !== "endCombat"; i++) g = resolveAll(nextStepNoBlocks(g));
  return resolveAll(g);
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

describe("Atraxa, Praetors' Voice : cartes simples", () => {
  it("les huit cartes sont gérées entièrement", () => {
    for (const n of ["Contaminant Grafter", "Norn's Decree", "Skrelv's Hive", "Necrogen Communion", "Skrelv, Defector Mite", "Vishgraz, the Doomhive", "Phyresis Outbreak", "Ezuri, Stalker of Spheres"]) {
      expect(cardSupport(real(n)).level, n).toBe("full");
    }
  });

  it("toxique dans une liste de mots-clés : « Trample, toxic 1 », « Menace, toxic 1 », « Flying, vigilance, toxic 2 »", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string;
    [g, a] = put(g, "p1", bear("Grafter", { oracleText: "Trample, toxic 1" }));
    [g, b] = put(g, "p1", bear("Vish", { oracleText: "Menace, toxic 1" }), 1);
    [g, c] = put(g, "p1", bear("Ixhel", { oracleText: "Flying, vigilance, toxic 2" }), 2);
    expect([a, b, c].map((id) => totalToxic(g, g.cards[id]!))).toEqual([1, 1, 2]);
    expect(hasKeyword(g, g.cards[a]!, "Trample")).toBe(true);
    expect(hasKeyword(g, g.cards[b]!, "Menace")).toBe(true);
    expect(hasKeyword(g, g.cards[c]!, "Flying")).toBe(true);
    g = attack(g, [a, b, c]);
    expect(g.players.p2!.poison).toBe(4);
  });

  it("Necrogen Communion donne toxic 2 à la créature enchantée (702.164b : cumulé avec le sien)", () => {
    let g = toMain(newTestGame(2));
    let creature: string, aura: string;
    [g, creature] = put(g, "p1", bear("Toxic bear", { oracleText: "Toxic 1" }));
    [g, aura] = put(g, "p1", real("Necrogen Communion"), 1);
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: creature });
    expect(totalToxic(g, g.cards[creature]!)).toBe(3);
    g = attack(g, [creature]);
    expect(g.players.p2!.poison).toBe(3);
  });

  it("Skrelv's Hive : lien de vie pour les créatures toxiques seulement, une fois l'adversaire corrompu", () => {
    let g = toMain(newTestGame(2));
    let hive: string, toxic: string, plain: string;
    [g, hive] = put(g, "p1", real("Skrelv's Hive"));
    [g, toxic] = put(g, "p1", bear("Toxic bear", { oracleText: "Toxic 1" }), 1);
    [g, plain] = put(g, "p1", bear("Plain bear"), 2);
    expect(hive).toBeTruthy();
    expect(hasKeyword(g, g.cards[toxic]!, "Lifelink")).toBe(false);
    g = act(g, "p1", { type: "adjustPoison", playerId: "p2", delta: 3 });
    expect(hasKeyword(g, g.cards[toxic]!, "Lifelink")).toBe(true);
    expect(hasKeyword(g, g.cards[plain]!, "Lifelink")).toBe(false);
  });

  it("Phyresis Outbreak : un marqueur poison à chaque adversaire, puis -1/-1 par marqueur de leur contrôleur", () => {
    let g = toMain(newTestGame(3));
    let big: string, other: string, mine: string, spell: string;
    [g, big] = put(g, "p2", bear("Big", { power: "5", toughness: "5" }));
    [g, other] = put(g, "p3", bear("Other", { power: "4", toughness: "4" }));
    [g, mine] = put(g, "p1", bear("Mine", { power: "4", toughness: "4" }), 1);
    g = act(g, "p1", { type: "adjustPoison", playerId: "p2", delta: 1 });
    [g, spell] = inHand(g, "p1", real("Phyresis Outbreak"), 0);
    for (const m of "1BB") if (/[BR]/.test(m)) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // p2 : 1 + 1 = 2 marqueurs ; p3 : 1 marqueur.
    expect(g.players.p2!.poison).toBe(2);
    expect(g.players.p3!.poison).toBe(1);
    expect(creatureStats(g, g.cards[big]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(creatureStats(g, g.cards[other]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(creatureStats(g, g.cards[mine]!)).toMatchObject({ power: 4, toughness: 4 });
  });

  it("Norn's Decree : le joueur qui attaque un joueur empoisonné pioche (et lui seul)", () => {
    let g = toMain(newTestGame(2));
    let decree: string, atk: string;
    [g, decree] = put(g, "p2", real("Norn's Decree"));
    [g, atk] = put(g, "p1", bear("Attacker"));
    expect(decree).toBeTruthy();
    // p2 n'est pas empoisonné : l'attaque ne fait rien piocher (mais p1, adversaire du contrôleur de l'enchantement, reçoit un marqueur).
    const hand = g.players.p1!.zones.hand.length;
    g = attack(g, [atk]);
    expect(g.players.p1!.poison).toBe(1);
    expect(g.players.p1!.zones.hand.length).toBe(hand);
    // p2 empoisonné : au tour suivant de p1, l'attaque contre lui fait piocher p1.
    g = act(g, "p1", { type: "adjustPoison", playerId: "p2", delta: 1 });
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = toMain(g);
    const before = g.players.p1!.zones.hand.length;
    g = attack(g, [atk]);
    expect(g.players.p1!.zones.hand.length).toBe(before + 1);
  });

  it("Norn's Decree : la créature d'un adversaire qui blesse le contrôleur lui donne un marqueur poison", () => {
    let g = newTestGame(2);
    let decree: string, atk: string;
    // p1 contrôle l'enchantement ; p2 attaque p1 pendant son tour.
    [g, decree] = put(g, "p1", real("Norn's Decree"));
    [g, atk] = put(g, "p2", bear("Attacker"));
    expect(decree).toBeTruthy();
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    delete g.cards[atk]!.summoningSick;
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: atk, defender: "p1" }] });
    for (let i = 0; i < 4 && g.turn.step !== "combatDamage" && g.turn.step !== "endCombat"; i++) g = resolveAll(nextStepNoBlocks(g));
    g = resolveAll(g);
    expect(g.players.p2!.poison).toBe(1);
    expect(g.players.p1!.poison).toBe(0);
  });

  it("Ezuri : « Whenever you proliferate, draw a card » (ici, deux proliférations par son propre arrivée payée)", () => {
    let g = toMain(newTestGame(2));
    let ezuri: string;
    for (const m of "CCC") g = act(g, "p1", { type: "adjustMana", mana: m as "C", delta: 1 });
    [g, ezuri] = put(g, "p1", real("Ezuri, Stalker of Spheres"));
    const before = g.players.p1!.zones.hand.length;
    for (let i = 0; i < 20; i++) {
      g = keepTriggerOrder(g);
      const decide = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
      const choice = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
      if (decide) g = act(g, "p1", { type: "decideOptional", cardId: decide.instanceId, accept: true });
      else if (choice) g = act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [] });
      else if (g.stack.length > 0 && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
      else break;
    }
    expect(ezuri).toBeTruthy();
    expect(g.players.p1!.zones.hand.length).toBe(before + 2);
  });

  it("Skrelv, Defector Mite : toxic 1, défense talismanique et blocage interdit pour la couleur choisie", () => {
    let g = toMain(newTestGame(2));
    let skrelv: string, ally: string, blackBlocker: string, greenBlocker: string;
    [g, skrelv] = put(g, "p1", real("Skrelv, Defector Mite"));
    [g, ally] = put(g, "p1", bear("Ally"), 1);
    [g, blackBlocker] = put(g, "p2", fakeCard("Black blocker", { typeLine: "Creature — Zombie", power: "1", toughness: "1", manaCost: "{B}", colors: ["B"] }));
    [g, greenBlocker] = put(g, "p2", fakeCard("Green blocker", { typeLine: "Creature — Elf", power: "1", toughness: "1", manaCost: "{G}", colors: ["G"] }), 1);
    g = act(g, "p1", { type: "adjustMana", mana: "W", delta: 1 });
    g = act(g, "p1", { type: "activateAbility", cardId: skrelv, index: 0, targets: [{ kind: "card", id: ally }] });
    g = act(g, "p1", { type: "chooseReplacement", optionId: "0" }); // {W/P} payé en mana (107.4f)
    g = resolveAll(g);
    // La couleur se choisit à la résolution (608.2d) : noir.
    for (let i = 0; i < 20 && !g.replacementChoice && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "black" });
    g = resolveAll(g);
    expect(totalToxic(g, g.cards[ally]!)).toBe(1);
    // Hexproof contre le noir seulement, et seules les créatures noires ne peuvent plus bloquer.
    expect(grantedTo(g, g.cards[ally]!).keywords).toContain("hexproof from black");
    expect(unblockableBy(g, g.cards[ally]!, g.cards[blackBlocker]!)).toBe(true);
    expect(unblockableBy(g, g.cards[ally]!, g.cards[greenBlocker]!)).toBe(false);
  });
});
