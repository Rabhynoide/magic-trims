import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import { stackDecision } from "../src/bot.js";
import { costReductions } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./grand-larceny-simples-oracle.json" with { type: "json" };

// Deck Grand Larceny (commandant Gonti, Canny Acquisitor) : cartes « simples » du Prompt moteur, texte Oracle exact (`grand-larceny-simples-oracle.json`).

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
type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string };
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", manaValue: c.manaValue ?? 0, ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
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
/** Résout la pile ; s'arrête sur un choix en attente (cartes, décision, lancer gratuit, remplacement). */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined | null): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.newTargets || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      const choisi = pick?.(waiting);
      if (choisi === null) return g;
      g = act(g, waiting.ability!.targetChooser ?? waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: choisi ?? [{ kind: "player", id: "p2" }] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours", type = "Creature — Bear", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: type, power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, ...extra });
const zoneOf = (g: GameState, id: string) => g.cards[id]!.zone;
const gain7 = (name = "Gros sort", type = "Sorcery") => fakeCard(name, { typeLine: type, manaCost: "{5}{R}", manaValue: 6, oracleText: "You gain 7 life." });
/** Remplace la carte à la position `n` de la bibliothèque de `playerId`. */
function libSet(g: GameState, playerId: string, n: number, data: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...data, id: cardId };
  return [g, id];
}
/** p1 attaque p2 avec `id` et on va jusqu'aux blessures de combat (la pile est résolue jusqu'au premier choix). */
function attackAndHit(g: GameState, id: string, pick?: Parameters<typeof settle>[2]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
  g = advanceUntil(g, (s) => s.turn.step === "combatDamage" || s.turn.step === "endCombat" || !!s.pendingCast || !!s.stack.length, 40);
  return settle(g, 60, pick);
}

/** Les noms des dernières cartes de la bibliothèque (une carte qui change de zone change d'identifiant). */
const libNames = (g: GameState, playerId: string, from: number) => g.players[playerId]!.zones.library.slice(from).map((id) => g.cardData[g.cards[id]!.cardId]!.name);

const SIMPLES = (deck as OracleCard[]).map((c) => c.name);

describe("Grand Larceny : cartes simples", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    for (const name of SIMPLES) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Fallen Shinobi : le joueur blessé exile ses deux premières cartes, qu'on peut jouer ce tour sans payer (terrain compris)", () => {
    let g = toMain(newTestGame(2));
    let shinobi: string, top0: string, top1: string;
    [g, shinobi] = put(g, "p1", real("Fallen Shinobi", { power: "5", toughness: "4" }));
    [g, top0] = libSet(g, "p2", 0, fakeCard("Montagne", { typeLine: "Basic Land — Mountain" }));
    [g, top1] = libSet(g, "p2", 1, gain7());
    g = attackAndHit(g, shinobi);
    expect(zoneOf(g, top0)).toBe("exile");
    expect(zoneOf(g, top1)).toBe("exile");
    expect(g.cards[top1]!.castPermission).toMatchObject({ free: true, caster: "p1" });
    expect(g.cards[top0]!.castPermission?.lands).toBe(true);
    // La permission ne vaut que ce tour.
    expect(g.cards[top1]!.castPermission!.turn).toBe(g.turn.number);
  });

  it("Silent-Blade Oni : on regarde la main du joueur blessé (seul le lanceur la voit) et on lance un sort de cette main gratuitement", () => {
    let g = toMain(newTestGame(2));
    let oni: string, spell: string;
    [g, oni] = put(g, "p1", real("Silent-Blade Oni", { power: "6", toughness: "5" }));
    [g, spell] = inHand(g, "p2", gain7(), 0);
    g = attackAndHit(g, oni);
    const choice = pending(g);
    expect(choice?.cardChoice?.options).toContain(spell);
    expect(g.cards[spell]!.revealedTo).toEqual(["p1"]);
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "chooseCards", cardId: choice!.instanceId, cardIds: [spell] }));
    expect(g.pendingCast?.cardId).toBe(spell);
    expect(g.pendingCast?.playerId).toBe("p1");
    g = settle(act(g, "p1", { type: "castSpell", cardId: spell, targets: [] }));
    expect(g.players.p1!.life).toBe(life + 7);
    expect(zoneOf(g, spell)).toBe("graveyard");
  });

  it("Dazzling Sphinx : exil jusqu'à un éphémère ou un rituel, lancé gratuitement ; les autres cartes vont dessous", () => {
    for (const cast of [true, false]) {
      let g = toMain(newTestGame(2));
      let sphinx: string, land: string, hit: string;
      [g, sphinx] = put(g, "p1", real("Dazzling Sphinx", { power: "4", toughness: "4" }));
      [g, land] = libSet(g, "p2", 0, fakeCard("Montagne", { typeLine: "Basic Land — Mountain" }));
      [g, hit] = libSet(g, "p2", 1, gain7());
      const lib = g.players.p2!.zones.library.length;
      const life = g.players.p1!.life;
      g = attackAndHit(g, sphinx);
      expect(g.pendingCast?.cardId).toBe(hit);
      if (cast) {
        g = settle(act(g, "p1", { type: "castSpell", cardId: hit, targets: [] }));
        expect(g.players.p1!.life).toBe(life + 7);
        expect(zoneOf(g, hit)).toBe("graveyard");
        // Seule la carte non lancée (le terrain) est remise dessous.
        expect(libNames(g, "p2", -1)).toEqual(["Montagne"]);
        expect(g.players.p2!.zones.library.length).toBe(lib - 1);
      } else {
        g = settle(act(g, "p1", { type: "declineCast", cardId: hit } as GameAction));
        expect(g.players.p2!.zones.library.length).toBe(lib);
        expect(libNames(g, "p2", -2).sort()).toEqual(["Gros sort", "Montagne"]);
      }
    }
  });

  it("Stolen Goods : l'adversaire exile jusqu'à un non-terrain, qu'on peut lancer gratuitement jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let spell: string, land: string, hit: string;
    [g, spell] = inHand(g, "p1", real("Stolen Goods"), 0);
    [g, land] = libSet(g, "p2", 0, fakeCard("Montagne", { typeLine: "Basic Land — Mountain" }));
    [g, hit] = libSet(g, "p2", 1, gain7());
    g = mana(g, "p1", "UUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    expect(zoneOf(g, land)).toBe("exile");
    expect(zoneOf(g, hit)).toBe("exile");
    expect(g.cards[hit]!.castPermission).toMatchObject({ free: true, caster: "p1" });
    // Les autres cartes exilées ne se lancent pas.
    expect(g.cards[land]!.castPermission).toBeUndefined();
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "castSpell", cardId: hit, targets: [] }));
    expect(g.players.p1!.life).toBe(life + 7);
  });

  it("Villainous Wealth : exile les X cartes du dessus, puis on lance gratuitement les sorts de valeur de mana X ou moins (un par un)", () => {
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string, c: string;
    [g, spell] = inHand(g, "p1", real("Villainous Wealth"), 0);
    [g, a] = libSet(g, "p2", 0, gain7("Petit sort"));
    g.cardData[g.cards[a]!.cardId]!.manaValue = 2;
    [g, b] = libSet(g, "p2", 1, gain7("Gros sort"));
    g.cardData[g.cards[b]!.cardId]!.manaValue = 5;
    [g, c] = libSet(g, "p2", 2, fakeCard("Montagne", { typeLine: "Basic Land — Mountain" }));
    g = mana(g, "p1", "BGUUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 3, targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    expect([a, b, c].map((id) => zoneOf(g, id))).toEqual(["exile", "exile", "exile"]);
    // Seul le sort de valeur de mana 2 est proposé (5 > X ; le terrain n'est pas un sort).
    expect(g.pendingCast?.cardId).toBe(a);
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "castSpell", cardId: a, targets: [] }));
    expect(g.players.p1!.life).toBe(life + 7);
    expect(g.pendingCast).toBeUndefined();
    expect(zoneOf(g, b)).toBe("exile");
  });

  it("Mind's Dilation : le premier sort de l'adversaire exile sa carte du dessus ; un non-terrain peut être lancé gratuitement, pas le suivant", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Mind's Dilation"));
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let top: string, shock: string;
    [g, top] = libSet(g, "p2", 0, gain7("Sort du dessus"));
    [g, shock] = inHand(g, "p2", fakeCard("Doux zéphyr", { typeLine: "Instant", manaCost: "{G}", manaValue: 1, oracleText: "You gain 1 life." }), 0);
    g = mana(g, "p2", "G");
    g = act(g, "p2", { type: "castSpell", cardId: shock, targets: [] });
    g = settle(g);
    expect(zoneOf(g, top)).toBe("exile");
    expect(g.pendingCast?.cardId).toBe(top);
    expect(g.pendingCast?.playerId).toBe("p1");
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "castSpell", cardId: top, targets: [] }));
    expect(g.players.p1!.life).toBe(life + 7);
    // Le second sort du tour ne redéclenche rien.
    const topBefore = g.players.p2!.zones.library[0]!;
    let again: string;
    [g, again] = inHand(g, "p2", fakeCard("Doux zéphyr", { typeLine: "Instant", manaCost: "{G}", manaValue: 1, oracleText: "You gain 1 life." }), 0);
    g = mana(g, "p2", "G");
    g = settle(act(g, "p2", { type: "castSpell", cardId: again, targets: [] }));
    expect(g.players.p2!.zones.library[0]).toBe(topBefore);
  });

  it("Mind's Dilation : un terrain exilé n'est pas proposé", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Mind's Dilation"));
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let top: string, spell: string;
    [g, top] = libSet(g, "p2", 0, fakeCard("Montagne", { typeLine: "Basic Land — Mountain" }));
    [g, spell] = inHand(g, "p2", fakeCard("Doux zéphyr", { typeLine: "Instant", manaCost: "{G}", manaValue: 1, oracleText: "You gain 1 life." }), 0);
    g = mana(g, "p2", "G");
    g = settle(act(g, "p2", { type: "castSpell", cardId: spell, targets: [] }));
    expect(zoneOf(g, top)).toBe("exile");
    expect(g.pendingCast).toBeUndefined();
  });

  it("Edric : le contrôleur de la créature qui blesse un adversaire d'Edric peut piocher (même une créature d'un autre joueur)", () => {
    let g = toMain(newTestGame(3));
    let attacker: string;
    [g] = put(g, "p1", real("Edric, Spymaster of Trest", { power: "2", toughness: "2" }));
    [g, attacker] = put(g, "p1", bear("Attaquant"));
    const hand = g.players.p1!.zones.hand.length;
    g = attackAndHit(g, attacker);
    // « its controller may draw » : le contrôleur de la créature (p1) choisit combien de cartes piocher.
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = settle(act(g, "p1", { type: "chooseReplacement", optionId: "1" }));
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.players.p2!.zones.hand.length).toBe(7);
  });

  it("Void Attendant : {1}{G} et une carte d'un adversaire en exil mise dans son cimetière donnent un jeton Scion 1/1", () => {
    let g = toMain(newTestGame(2));
    let attendant: string, exiled: string;
    [g, attendant] = put(g, "p1", real("Void Attendant", { power: "3", toughness: "3" }));
    [g, exiled] = libSet(g, "p2", 0, gain7());
    g = structuredClone(g);
    g = act(g, "p2", { type: "moveCard", cardId: exiled, to: "exile" });
    g.cards[exiled]!.revealedTo = ["p1", "p2"];
    const idx = 0;
    g = mana(g, "p1", "GG");
    // Sans carte choisie : refusé.
    expect(refuse(g, "p1", { type: "activateAbility", cardId: attendant, index: idx })).toMatch(/exil/i);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: attendant, index: idx, exile: [exiled] }));
    const tokens = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
    expect(tokens).toHaveLength(1);
    expect(g.players.p2!.zones.graveyard.map((id) => g.cardData[g.cards[id]!.cardId]!.name)).toContain("Gros sort");
  });

  it("Plasm Capture : contre le sort, puis au début de la prochaine première phase principale, ajoute autant de mana (couleurs au choix) que sa valeur de mana", () => {
    let g = toMain(newTestGame(2));
    let spell: string, capture: string;
    [g, spell] = inHand(g, "p1", gain7("Gros sort"), 0);
    g = mana(g, "p1", "RRRRRR");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    [g, capture] = inHand(g, "p2", real("Plasm Capture"), 0);
    g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "GGUU");
    g = act(g, "p2", { type: "castSpell", cardId: capture, targets: [card(spell)] });
    g = settle(g);
    expect(zoneOf(g, spell)).toBe("graveyard");
    expect(g.delayedTriggers?.some((d) => d.playerId === "p2")).toBe(true);
    // Le tour de p2 : au début de sa phase principale, il ajoute 6 mana (au choix).
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = settle(g);
    if (g.stack.length) g = act(g, "p2", { type: "passPriority" });
    if (g.stack.length) g = act(g, "p1", { type: "passPriority" });
    expect(g.pendingMana).toMatchObject({ playerId: "p2", count: 6 });
    g = act(g, "p2", { type: "chooseMana", mana: ["U", "U", "U", "U", "U", "U"] });
    expect(g.players.p2!.manaPool.U).toBe(6);
  });

  it("Ukkima : quand elle quitte le champ de bataille, elle inflige autant de blessures que sa force au joueur visé et son contrôleur gagne autant de PV", () => {
    let g = toMain(newTestGame(2));
    let ukkima: string, kill: string;
    [g, ukkima] = put(g, "p1", real("Ukkima, Stalking Shadow", { power: "3", toughness: "3" }));
    g = settle(g);
    [g, kill] = inHand(g, "p2", fakeCard("Coup fatal", { typeLine: "Instant", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Destroy target creature." }), 0);
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = mana(g, "p2", "B");
    const p2life = g.players.p2!.life;
    const p1life = g.players.p1!.life;
    g = act(g, "p2", { type: "castSpell", cardId: kill, targets: [card(ukkima)] });
    g = settle(g);
    expect(g.players.p2!.life).toBe(p2life - 3);
    expect(g.players.p1!.life).toBe(p1life + 3);
  });

  it("Orochi Soul-Reaver : un Trésor et la carte du dessus de la bibliothèque du joueur blessé manifestée sous notre contrôle", () => {
    let g = toMain(newTestGame(2));
    let orochi: string, top: string;
    [g, orochi] = put(g, "p1", real("Orochi Soul-Reaver", { power: "4", toughness: "4" }));
    [g, top] = libSet(g, "p2", 0, bear("Dessus"));
    g = attackAndHit(g, orochi);
    const mine = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!);
    expect(mine.some((c) => g.cardData[c.cardId]!.name === "Treasure")).toBe(true);
    const manifested = mine.find((c) => c.faceDown && c.manifested === "manifest");
    expect(manifested).toBeTruthy();
    expect(manifested!.controllerId).toBe("p1");
    expect(g.cardData[manifested!.cardId]!.name).toBe("Dessus");
    expect(g.players.p2!.zones.library).not.toContain(manifested!.instanceId);
  });

  it("Thieving Amalgam : manifeste la carte du dessus de la bibliothèque de l'adversaire à son entretien", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Thieving Amalgam", { power: "6", toughness: "6" }));
    let top: string;
    [g, top] = libSet(g, "p2", 0, bear("Dessus"));
    g = endTurn(g, "p1");
    g = settle(g);
    const manifested = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => c.faceDown && c.manifested === "manifest");
    expect(manifested).toBeTruthy();
    expect(g.cardData[manifested!.cardId]!.name).toBe("Dessus");
    expect(g.players.p2!.zones.library.map((id) => g.cardData[g.cards[id]!.cardId]!.name)).not.toContain("Dessus");
    expect(top).toBeTruthy();
  });

  it("Thieving Amalgam : une créature qu'on contrôle sans la posséder meurt : son propriétaire perd 2 PV et on gagne 2 PV ; une créature à nous, rien", () => {
    for (const stolen of [true, false]) {
      let g = toMain(newTestGame(2));
      let theirs: string;
      [g] = put(g, "p1", real("Thieving Amalgam", { power: "6", toughness: "6" }));
      if (stolen) {
        [g, theirs] = inHand(g, "p2", bear("Voleur"), 0);
        g = act(g, "p2", { type: "moveCard", cardId: theirs, to: "battlefield", controllerId: "p1", force: true });
      } else {
        [g, theirs] = put(g, "p1", bear("À nous"));
      }
      let kill: string;
      [g, kill] = inHand(g, "p1", fakeCard("Coup fatal", { typeLine: "Instant", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Destroy target creature." }), 0);
      g = mana(g, "p1", "B");
      const p1 = g.players.p1!.life;
      const p2 = g.players.p2!.life;
      g = settle(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(theirs)] }));
      expect(zoneOf(g, theirs)).toBe("graveyard");
      expect(g.players.p1!.life).toBe(stolen ? p1 + 2 : p1);
      expect(g.players.p2!.life).toBe(stolen ? p2 - 2 : p2);
    }
  });

  it("Bladegriff Prototype : le joueur blessé choisit lui-même le permanent non-terrain détruit (contrôlé par l'un des adversaires de Bladegriff)", () => {
    let g = toMain(newTestGame(2));
    let griff: string, mine: string, land: string;
    [g, griff] = put(g, "p1", real("Bladegriff Prototype", { power: "3", toughness: "3" }));
    [g, mine] = put(g, "p2", bear("Petit"));
    [g] = put(g, "p2", bear("Autre"));
    [g, land] = put(g, "p2", fakeCard("Montagne", { typeLine: "Basic Land — Mountain" }), 1);
    g = attackAndHit(g, griff, () => null);
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    expect(waiting?.ability?.targetChooser).toBe("p2");
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: waiting!.instanceId, targets: [card(mine)] })).toMatch(/joueur blessé/);
    expect(refuse(g, "p2", { type: "chooseTargets", cardId: waiting!.instanceId, targets: [card(land)] })).toMatch(/Cible invalide/);
    g = settle(act(g, "p2", { type: "chooseTargets", cardId: waiting!.instanceId, targets: [card(mine)] }));
    expect(zoneOf(g, mine)).toBe("graveyard");
  });

  it("Bladegriff Prototype (#721) : le bot du joueur blessé ne choisit jamais un permanent du contrôleur de la capacité", () => {
    let g = toMain(newTestGame(3));
    let griff: string, theirs: string;
    [g, griff] = put(g, "p1", real("Bladegriff Prototype", { power: "3", toughness: "3" }));
    // Une créature plus forte chez le contrôleur : le bot la prenait avant, le moteur la refusait.
    [g] = put(g, "p1", fakeCard("Géant", { typeLine: "Creature — Giant", manaCost: "{5}", power: "9", toughness: "9" }));
    [g, theirs] = put(g, "p2", bear("Petit"));
    [g] = put(g, "p2", bear("Autre"));
    g = attackAndHit(g, griff, () => null);
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    expect(waiting.ability?.targetChooser).toBe("p2");
    const a = stackDecision(g, "p2");
    expect(a).toMatchObject({ type: "chooseTargets", cardId: waiting.instanceId });
    const t = (a as { targets: { id: string }[] }).targets[0]!;
    expect(g.cards[t.id]!.controllerId).toBe("p2");
    g = settle(act(g, "p2", a!));
    expect(zoneOf(g, t.id)).toBe("graveyard");
    expect(theirs).toBeTruthy();
  });

  it("Bladegriff Prototype (benchmark 1163682609) : le joueur blessé éliminé par les blessures ne choisit plus, un autre adversaire le fait à sa place (800.4g)", () => {
    let g = toMain(newTestGame(3));
    let griff: string, theirs: string;
    [g, griff] = put(g, "p1", real("Bladegriff Prototype", { power: "3", toughness: "3" }));
    [g, theirs] = put(g, "p3", bear("Petit"));
    [g] = put(g, "p2", bear("Autre"));
    g = attackAndHit(g, griff, () => null);
    // La capacité attend le choix de p2 ; p2 quitte la partie (éliminé par d'autres blessures au même moment) : p3, autre adversaire, choisit.
    expect(g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)?.ability?.targetChooser).toBe("p2");
    g = act(g, "p2", { type: "concede" });
    expect(g.players.p2!.hasConceded).toBe(true);
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    expect(waiting.ability?.targetChooser).toBe("p3");
    const a = stackDecision(g, "p3");
    expect(a).toMatchObject({ type: "chooseTargets", cardId: waiting.instanceId });
    g = settle(act(g, "p3", a!));
    expect(zoneOf(g, theirs)).toBe("graveyard");
  });

  it("Bladegriff Prototype : à quatre joueurs, le contrôleur désigne l'adversaire qui choisit à la place du joueur parti (800.4g)", () => {
    let g = toMain(newTestGame(4));
    let griff: string;
    [g, griff] = put(g, "p1", real("Bladegriff Prototype", { power: "3", toughness: "3" }));
    [g] = put(g, "p3", bear("Petit"));
    [g] = put(g, "p4", bear("Autre"));
    g = attackAndHit(g, griff, () => null);
    g = act(g, "p2", { type: "concede" });
    expect(g.replacementChoice).toMatchObject({ playerId: "p1" });
    expect(g.replacementChoice!.options.map((o) => o.id)).toEqual(["p3", "p4"]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "p4" });
    expect(g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)?.ability?.targetChooser).toBe("p4");
  });

  it("Gonti, Canny Acquisitor, Doc Aurlock et Sage of the Beyond : réductions de coût selon la zone d'origine et le propriétaire", () => {
    const spell = (zone?: string, ownerId?: string) => ({ typeLine: "Instant", colors: ["U"], oracleText: "", zone, ownerId });
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Doc Aurlock, Grizzled Genius", { power: "3", toughness: "3" }));
    expect(costReductions(g, "p1", spell("graveyard")).generic).toBe(2);
    expect(costReductions(g, "p1", spell("exile")).generic).toBe(2);
    expect(costReductions(g, "p1", spell("hand")).generic).toBe(0);
    [g] = put(g, "p1", real("Gonti, Canny Acquisitor", { power: "2", toughness: "2" }));
    // Un sort lancé mais appartenant à un autre joueur coûte {1} de moins ; un sort à nous, non.
    expect(costReductions(g, "p1", spell("hand", "p2")).generic).toBe(1);
    expect(costReductions(g, "p1", spell("hand", "p1")).generic).toBe(0);
    expect(costReductions(g, "p1", spell("exile", "p2")).generic).toBe(3);
    [g] = put(g, "p1", real("Sage of the Beyond", { power: "4", toughness: "4" }));
    expect(costReductions(g, "p1", spell("hand", "p1")).generic).toBe(0);
    expect(costReductions(g, "p1", spell("exile", "p1")).generic).toBe(4);
  });

  it("Doc Aurlock : comploter une carte de la main coûte {2} de moins", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Doc Aurlock, Grizzled Genius", { power: "3", toughness: "3" }));
    let plotter: string;
    [g, plotter] = inHand(g, "p1", fakeCard("Comploteur", { typeLine: "Sorcery", manaCost: "{4}{R}", manaValue: 5, oracleText: "Plot {3}{R}\nYou gain 3 life." }), 0);
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "plot", cardId: plotter });
    expect(zoneOf(g, plotter)).toBe("exile");
    expect(g.cards[plotter]!.castPermission?.plotted).toBe(true);
  });

  it("Sage of the Beyond : le présage fonctionne sur une créature (action spéciale, coût de présage)", () => {
    let g = toMain(newTestGame(2));
    let sage: string;
    [g, sage] = inHand(g, "p1", real("Sage of the Beyond", { power: "4", toughness: "4" }), 0);
    g = mana(g, "p1", "UU");
    g = act(g, "p1", { type: "foretell", cardId: sage });
    expect(zoneOf(g, sage)).toBe("exile");
    expect(g.cards[sage]!.castPermission?.foretell).toBe("{4}{U}");
  });

  it("Savvy Trader : exile une carte de permanent de notre cimetière, qu'on peut jouer tant qu'elle reste exilée", () => {
    let g = toMain(newTestGame(2));
    let dead: string;
    [g, dead] = inHand(g, "p1", bear("Défunt"), 0);
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard" });
    let trader: string;
    [g, trader] = inHand(g, "p1", real("Savvy Trader", { power: "1", toughness: "3" }), 0);
    g = mana(g, "p1", "WWWWWWG");
    g = act(g, "p1", { type: "castSpell", cardId: trader, targets: [] });
    g = settle(g, 60, () => [{ kind: "card", id: dead }]);
    expect(zoneOf(g, dead)).toBe("exile");
    expect(g.cards[dead]!.castPermission).toMatchObject({ caster: "p1", lasting: true });
  });

  it("Heartless Conscription : exile toutes les créatures, que le lanceur peut jouer tant qu'elles restent exilées, avec du mana de n'importe quel type", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, conscription: string;
    [g, mine] = put(g, "p1", bear("À moi"));
    [g, theirs] = put(g, "p2", bear("À lui"));
    [g, conscription] = inHand(g, "p1", real("Heartless Conscription"), 0);
    g = mana(g, "p1", "BBBBBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: conscription, targets: [] });
    g = settle(g);
    for (const id of [mine, theirs]) {
      expect(zoneOf(g, id)).toBe("exile");
      expect(g.cards[id]!.castPermission).toMatchObject({ caster: "p1", lasting: true, anyType: true });
    }
  });

  it("Dream-Thief's Bandana : au premier coup, la carte du dessus de la bibliothèque est exilée face cachée et jouable avec du mana de n'importe quel type", () => {
    let g = toMain(newTestGame(2));
    let bandana: string, host: string, top: string;
    [g, host] = put(g, "p1", bear("Porteur"));
    [g, bandana] = put(g, "p1", real("Dream-Thief's Bandana"));
    g = act(g, "p1", { type: "attach", cardId: bandana, targetId: host });
    [g, top] = libSet(g, "p2", 0, bear("Dessus"));
    g = attackAndHit(g, host);
    const exiled = Object.values(g.cards).find((c) => c.zone === "exile" && g.cardData[c.cardId]!.name === "Dessus");
    expect(exiled).toBeTruthy();
    expect(exiled!.faceDown).toBe(true);
    expect(exiled!.castPermission).toMatchObject({ caster: "p1", lasting: true, anyType: true });
    expect(top).toBeTruthy();
  });
});
