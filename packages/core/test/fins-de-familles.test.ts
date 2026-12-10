import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import { cardManaOptions } from "../src/reducer-mana.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Fins de cinq familles d'effets (#83, #88, #93, #98, #99) : cartes des préconstruits, texte Oracle exact (`precon-oracle.json`).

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

/** Une carte des préconstruits avec son texte Oracle exact ; coût, force et endurance (absents du fichier) donnés par le test. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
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
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
const castFree = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data);
  g = mana(g, playerId, data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
/** Met une carte donnée sur le dessus de la bibliothèque du joueur. */
function onTop(g: GameState, playerId: string, data: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...data, id: cardId };
  return [g, id];
}
const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });
const altisaur = () => real("Apex Altisaur", { manaCost: "{7}{G}{G}", manaValue: 9, power: "10", toughness: "10" });

describe("#83 : Apex Altisaur, « it fights » dans une capacité déclenchée", () => {
  it("est gérée", () => expect(cardSupport(altisaur())).toEqual({ level: "full", unknown: [] }));

  it("en arrivant, il se bat ; blessé, il se bat de nouveau (enrage)", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p2", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"), 1);
    let apex: string;
    [g, apex] = castFree(g, "p1", altisaur());
    // Première cible : l'ours A (à l'arrivée) ; seconde : l'ours B (blessé par le premier combat).
    const picks = [a, b];
    g = settle(g, 80, () => [card(g, picks.shift()!)]);
    expect(g.cards[a]!.zone).toBe("graveyard");
    // Blessé par le premier combat (Enrage), il combat le second ours.
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[apex]!.damage).toBe(4);
  });
});

describe("#98 : plusieurs recyclages de type sur une ligne", () => {
  const rannet = () => real("Valley Rannet", { manaCost: "{4}{R}{G}", manaValue: 6, power: "6", toughness: "3" });
  it("Valley Rannet : deux capacités depuis la main (Montagne, Forêt)", () => {
    expect(cardSupport(rannet())).toEqual({ level: "full", unknown: [] });
    const abilities = parsePermanentAbilities(rannet().oracleText, "Valley Rannet", rannet().typeLine).activated;
    expect(abilities.map((a) => [a.zone, a.costText, a.cost.discardSelf])).toEqual([["hand", "{2}", true], ["hand", "{2}", true]]);
  });

  it("le recyclage de forêt va chercher une Forêt", () => {
    let g = toMain(newTestGame(2));
    let r: string, f: string;
    [g, f] = onTop(g, "p1", forest);
    [g, r] = inHand(g, "p1", rannet());
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: r, index: 1 });
    g = resolveAll(g);
    const choice = pending(g);
    if (choice) g = act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [f] });
    g = settle(g);
    expect(g.cards[r]!.zone).toBe("graveyard");
    expect(g.cards[f]!.zone).toBe("hand");
  });
});

describe("#99 : renvoyer un terrain en main (Kefnet, Wonderscape Sage)", () => {
  it("Kefnet the Mindful : piocher, puis renvoyer un terrain au choix (ou aucun)", () => {
    const kefnet = real("Kefnet the Mindful", { manaCost: "{2}{U}", manaValue: 3, power: "5", toughness: "5" });
    expect(cardSupport(kefnet)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let k: string, land: string;
    [g, k] = put(g, "p1", kefnet);
    [g, land] = put(g, "p1", forest, 1);
    const hand = g.players.p1!.zones.hand.length;
    g = mana(g, "p1", "CCCU");
    g = act(g, "p1", { type: "activateAbility", cardId: k, index: 0 });
    g = resolveAll(g);
    let choice = pending(g);
    expect(choice.cardChoice!.min).toBe(0);
    g = settle(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [] }));
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.cards[land]!.zone).toBe("battlefield");
    g = mana(g, "p1", "CCCU");
    g = act(g, "p1", { type: "activateAbility", cardId: k, index: 0 });
    g = resolveAll(g);
    choice = pending(g);
    g = settle(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [land] }));
    expect(g.cards[land]!.zone).toBe("hand");
  });

  it("Wonderscape Sage : défausse seulement si le terrain renvoyé n'avait pas de type non de base", () => {
    const sage = real("Wonderscape Sage", { manaCost: "{2}{U}", manaValue: 3, power: "1", toughness: "3" });
    expect(cardSupport(sage)).toEqual({ level: "full", unknown: [] });
    const desert = fakeCard("Désert", { typeLine: "Land — Desert", oracleText: "{T}: Add {C}." });
    let g = toMain(newTestGame(2));
    let s: string, f: string, d: string;
    [g, s] = put(g, "p1", sage);
    [g, f] = put(g, "p1", forest, 1);
    [g, d] = put(g, "p1", desert, 1);
    // Désert : pioche sans défausse.
    let hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: s, index: 0, sacrifice: d });
    g = settle(resolveAll(g));
    expect(pending(g)).toBeUndefined();
    expect(g.cards[d]!.zone).toBe("hand");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
    // Forêt (type de base seulement) : pioche puis défausse.
    g = nextMainP1(g);
    hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: s, index: 0, sacrifice: f });
    g = resolveAll(g);
    const choice = pending(g);
    expect(choice).toBeDefined();
    g = settle(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [g.players.p1!.zones.hand[0]!] }));
    expect(g.cards[f]!.zone).toBe("hand");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1 + 1 - 1);
  });
});

describe("#93 : surveiller", () => {
  it("Dream Eater : surveiller 4, puis la capacité réflexe facultative renvoie un permanent adverse", () => {
    const eater = real("Dream Eater", { manaCost: "{4}{U}{U}", manaValue: 6, power: "4", toughness: "3" });
    expect(cardSupport(eater)).toEqual({ level: "full", unknown: [] });
    for (const accept of [true, false]) {
      let g = toMain(newTestGame(2));
      let target: string;
      [g, target] = put(g, "p2", bear());
      [g] = castFree(g, "p1", eater);
      g = settle(g, 80, () => [card(g, target)]);
      const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
      expect(waiting, "la capacité réflexe attend le oui / non").toBeDefined();
      g = settle(act(g, "p1", { type: "decideOptional", cardId: waiting.instanceId, accept }));
      expect(g.cards[target]!.zone).toBe(accept ? "hand" : "battlefield");
    }
  });

  it("Enhanced Surveillance : deux cartes de plus regardées à chaque surveillance", () => {
    const enhanced = real("Enhanced Surveillance", { manaCost: "{1}{U}", manaValue: 2 });
    expect(cardSupport(enhanced)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", enhanced);
    [g] = castFree(g, "p1", fakeCard("Regard", { typeLine: "Sorcery", oracleText: "Surveil 2.", manaCost: "" }));
    for (let i = 0; i < 10 && !g.stack.some((id) => g.cards[id]!.scry); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const spell = g.stack.map((id) => g.cards[id]!).find((c) => c.scry)!;
    expect(spell.scry!.count).toBe(4);
  });

  it("Watcher of Hours : surveiller 1 quand on retire un marqueur de temps en exil", () => {
    const watcher = real("Watcher of Hours", { manaCost: "{4}{U}{U}", manaValue: 6, power: "4", toughness: "4" });
    expect(cardSupport(watcher)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let w: string;
    [g, w] = inHand(g, "p1", watcher);
    g = act(g, "p1", { type: "moveCard", cardId: w, to: "exile", force: true });
    g.cards[w]!.counters.time = 3;
    g.cards[w]!.suspended = true;
    const before = g.players.p1!.surveilsThisTurn;
    expect(before).toBeUndefined();
    g = endTurn(settle(g), "p1");
    g = endTurn(settle(g), "p2");
    // Entretien de p1 : le marqueur est retiré, Watcher of Hours se déclenche.
    for (let i = 0; i < 20 && !(g.players.p1!.surveilsThisTurn?.turn === g.turn.number); i++) {
      g = settle(g);
      if (g.stack.length === 0) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    }
    expect(g.cards[w]!.counters.time).toBe(2);
    expect(g.players.p1!.surveilsThisTurn?.count).toBe(1);
  });
});

describe("#88 : terrains engagés sous condition", () => {
  it("Mirage Mesa, Big Apple, 3 a.m. : engagé, couleur choisie, mana de cette couleur", () => {
    for (const name of ["Mirage Mesa", "Big Apple, 3 a.m."]) {
      const land = real(name);
      expect(cardSupport(land), name).toEqual({ level: "full", unknown: [] });
      let g = toMain(newTestGame(2));
      let l: string;
      [g, l] = inHand(g, "p1", land);
      g = act(g, "p1", { type: "playLand", cardId: l, chosenType: "B" });
      expect(g.cards[l]!.tapped).toBe(true);
      expect(g.cards[l]!.chosenType).toBe("B");
      expect(cardManaOptions(g, g.cards[l]!)).toEqual([["B"]]);
    }
  });

  it("Coldsteel Heart : « one mana of the chosen color » est lu ; Thriving : la couleur choisie aussi", () => {
    const heart = real("Coldsteel Heart", { manaCost: "{2}", manaValue: 2 });
    expect(cardSupport(heart)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let h: string, gate: string;
    [g, h] = put(g, "p1", heart);
    g.cards[h]!.chosenType = "R";
    expect(cardManaOptions(g, g.cards[h]!)).toEqual([["R"]]);
    [g, gate] = put(g, "p1", real("Cliffgate"));
    g.cards[gate]!.chosenType = "U";
    expect(cardManaOptions(g, g.cards[gate]!)).toEqual([["R"], ["U"]]);
  });

  it("Den of the Bugbear : dégagé avec un autre terrain, engagé avec deux", () => {
    const den = real("Den of the Bugbear");
    expect(cardSupport(den)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", forest, 1);
    let id: string;
    [g, id] = inHand(g, "p1", den);
    g = act(g, "p1", { type: "playLand", cardId: id });
    expect(g.cards[id]!.tapped).toBe(false);
    g = nextMainP1(g);
    [g, id] = inHand(g, "p1", den);
    g = act(g, "p1", { type: "playLand", cardId: id });
    expect(g.cards[id]!.tapped).toBe(true);
  });

  it("Lair of the Hydra : X/X jusqu'à la fin du tour, X ne peut pas valoir 0", () => {
    const lair = real("Lair of the Hydra");
    expect(cardSupport(lair)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let l: string;
    [g, l] = put(g, "p1", lair);
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: l, index: 0, x: 0 })).toBeTruthy();
    g = mana(g, "p1", "CCC");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: l, index: 0, x: 3 }));
    expect(creatureStats(g, g.cards[l]!)).toMatchObject({ power: 3, toughness: 3 });
  });

  it("Temple of the Dragon Queen : dégagé en contrôlant un Dragon, sinon en en révélant un", () => {
    const temple = real("Temple of the Dragon Queen");
    expect(cardSupport(temple)).toEqual({ level: "full", unknown: [] });
    const dragon = fakeCard("Dragon", { typeLine: "Creature — Dragon", power: "4", toughness: "4", manaCost: "{4}{R}", manaValue: 5 });
    // Rien à révéler, aucun Dragon : engagé.
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", temple);
    g = act(g, "p1", { type: "playLand", cardId: id, chosenType: "R" });
    expect(g.cards[id]!.tapped).toBe(true);
    // Un Dragon contrôlé : dégagé sans rien révéler.
    g = toMain(newTestGame(2));
    [g] = put(g, "p1", dragon, 1);
    [g, id] = inHand(g, "p1", temple);
    g = act(g, "p1", { type: "playLand", cardId: id, chosenType: "R" });
    expect(g.cards[id]!.tapped).toBe(false);
    // Un Dragon en main, révélé : dégagé.
    g = toMain(newTestGame(2));
    [g] = inHand(g, "p1", dragon, 1);
    [g, id] = inHand(g, "p1", temple);
    g = act(g, "p1", { type: "playLand", cardId: id, chosenType: "R", untap: true });
    expect(g.cards[id]!.tapped).toBe(false);
  });
});
