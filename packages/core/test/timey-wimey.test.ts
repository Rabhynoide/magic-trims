import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { addContinuousEffect, characteristics } from "../src/layers.js";
import { cardSupport } from "../src/effects.js";
import { abilitiesOf, abilitiesOfCard } from "../src/triggers.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex } from "./mister-fantastic-helpers.js";
import deck from "./timey-wimey-oracle.json" with { type: "json" };

// Deck Timey-Wimey (Rose Tyler & The Tenth Doctor) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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

/** Une carte en exil, suspendue (avec la suspension imprimée) et `n` marqueurs de temps. */
function suspended(g: GameState, playerId: string, data: CardData, n: number): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, data);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "exile", force: true });
  g.cards[id]!.counters.time = n;
  g.cards[id]!.suspended = true;
  return [g, id];
}
const castFree = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data);
  g = mana(g, playerId, data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};

describe("Voyage dans le temps (701.56)", () => {
  it("All of History, All at Once : un marqueur de plus sur un permanent, un de moins sur une carte suspendue", () => {
    let g = toMain(newTestGame(2));
    let perm: string, sus: string;
    [g, perm] = put(g, "p1", fakeCard("Horloge", { typeLine: "Artifact" }));
    g.cards[perm]!.counters.time = 2;
    [g, sus] = suspended(g, "p1", real("Dinosaurs on a Spaceship"), 3);
    [g] = castFree(g, "p1", real("All of History, All at Once"));
    g = resolveAll(g);
    const ch = pending(g);
    expect(ch.cardChoice!.options.sort()).toEqual([perm, sus].sort());
    g = act(g, "p1", { type: "chooseCards", cardId: ch.instanceId, cardIds: [perm] });
    const ch2 = pending(g);
    expect(ch2.cardChoice!.options).toEqual([sus]);
    g = act(g, "p1", { type: "chooseCards", cardId: ch2.instanceId, cardIds: [sus] });
    g = resolveAll(g);
    expect(g.cards[perm]!.counters.time).toBe(3);
    expect(g.cards[sus]!.counters.time).toBe(2);
  });
});

/** Met une carte donnée au-dessus de la bibliothèque du joueur. */
function onTop(g: GameState, playerId: string, data: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
  return [g, id];
}
const land = (name = "Forêt") => fakeCard(name, { typeLine: "Basic Land — Forest" });
const attack = (g: GameState, ids: string[]) => {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
};

describe("Suspension gagnée et marqueurs de temps", () => {
  it("The Tenth Doctor : l'attaque exile jusqu'à une carte non-terrain, qui reçoit trois marqueurs de temps et la suspension", () => {
    let g = toMain(newTestGame(2));
    let doc: string, spell: string;
    [g, doc] = put(g, "p1", real("The Tenth Doctor"));
    [g, spell] = onTop(g, "p1", bear("Sans suspension"));
    g = structuredClone(g);
    const second = g.players.p1!.zones.library[1]!;
    g.cardData[g.cards[second]!.cardId] = { ...land(), id: g.cards[second]!.cardId };
    // La carte non-terrain est la deuxième : la première (un terrain) reste aussi en exil.
    g.players.p1!.zones.library.splice(0, 2, second, spell);
    g = settle(attack(g, [doc]));
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.cards[spell]!.counters.time).toBe(3);
    expect(g.cards[spell]!.gainsSuspend).toBe(true);
    expect(g.cards[second]!.zone).toBe("exile");
    // Elle est suspendue : elle perd un marqueur à l'entretien de son propriétaire.
    g = nextMainP1(g);
    expect(g.cards[spell]!.counters.time).toBe(2);
  });

  it("Rose Tyler : un marqueur de temps par carte suspendue et par autre permanent avec un marqueur de temps", () => {
    let g = toMain(newTestGame(2));
    let rose: string, clock: string;
    [g, rose] = put(g, "p1", real("Rose Tyler"));
    [g, clock] = put(g, "p1", fakeCard("Horloge", { typeLine: "Artifact" }));
    g.cards[clock]!.counters.time = 1;
    [g] = suspended(g, "p1", real("Dinosaurs on a Spaceship"), 4);
    g = settle(attack(g, [rose]));
    expect(g.cards[rose]!.counters.time).toBe(2);
    expect(creaturePower(g, rose)).toBe(2 + 2);
  });

  it("Kate Stewart : un jeton Soldat quand on met des marqueurs de temps sur un permanent qu'on contrôle", () => {
    let g = toMain(newTestGame(2));
    let kate: string, clock: string;
    [g, kate] = put(g, "p1", real("Kate Stewart"));
    void kate;
    [g, clock] = put(g, "p1", fakeCard("Horloge", { typeLine: "Artifact" }));
    g.cards[clock]!.counters.time = 1;
    const before = g.players.p1!.zones.battlefield.length;
    [g] = castFree(g, "p1", real("All of History, All at Once"));
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [clock] });
    g = settle(g);
    expect(g.cards[clock]!.counters.time).toBe(2);
    expect(g.players.p1!.zones.battlefield.length).toBe(before + 1);
  });

  it("Dinosaurs on a Spaceship : un jeton Dinosaure par marqueur de temps retiré en exil", () => {
    let g = toMain(newTestGame(2));
    let dino: string;
    [g, dino] = suspended(g, "p1", real("Dinosaurs on a Spaceship"), 4);
    const before = g.players.p1!.zones.battlefield.length;
    g = nextMainP1(g);
    expect(g.cards[dino]!.counters.time).toBe(3);
    expect(g.players.p1!.zones.battlefield.length).toBe(before + 1);
  });

  it("Regenerations Restored : regard 1 et 1 PV quand un marqueur de temps est retiré ; exilé au dernier, avec un tour supplémentaire", () => {
    let g = toMain(newTestGame(2));
    let regen: string;
    [g, regen] = put(g, "p1", real("Regenerations Restored"));
    g.cards[regen]!.counters.time = 1;
    const life = g.players.p1!.life;
    // Disparition (« sacrifie-le ») et Regenerations se déclenchent ensemble : on résout d'abord celle qui exile.
    firstTrigger = /scry 1/i;
    g = nextMainP1(g);
    firstTrigger = undefined;
    expect(g.players.p1!.life).toBe(life + 1);
    expect(g.cards[regen]!.zone).toBe("exile");
    expect(g.log.some((l) => /tour supplémentaire/i.test(l.message))).toBe(true);
  });

  it("The Wedding of River Song : chaque joueur peut exiler une carte de sa main avec des marqueurs de temps (et la suspension)", () => {
    let g = toMain(newTestGame(2));
    let w: string;
    [g, w] = inHand(g, "p1", real("The Wedding of River Song"), 0);
    g = structuredClone(g);
    const mine = g.players.p1!.zones.hand[1]!;
    g.cardData[g.cards[mine]!.cardId] = { ...bear("Ourse"), id: g.cards[mine]!.cardId };
    const theirs = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[theirs]!.cardId] = { ...bear("Ours adverse"), id: g.cards[theirs]!.cardId };
    g = mana(g, "p1", "CCW");
    g = act(g, "p1", { type: "castSpell", cardId: w, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [mine] });
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [theirs] });
    // Voyage dans le temps : les deux cartes exilées comptent, mais seule la mienne est à moi.
    expect(pending(g).cardChoice!.options).toEqual([mine]);
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [] });
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [mine] });
    g = settle(g);
    expect(g.cards[mine]!.zone).toBe("exile");
    expect(g.cards[mine]!.counters.time).toBe(1);
    expect(g.cards[theirs]!.counters.time).toBe(2);
    expect(g.cards[theirs]!.gainsSuspend).toBe(true);
  });

  it("Clockspinning : retirer un marqueur de temps d'une carte suspendue ciblée", () => {
    let g = toMain(newTestGame(2));
    let sus: string;
    [g, sus] = suspended(g, "p1", real("Dinosaurs on a Spaceship"), 4);
    [g] = castFree(g, "p1", real("Clockspinning"), { targets: [card(g, sus)] });
    g = resolveAll(g);
    const ch = pending(g);
    expect(ch.cardChoice!.options).toEqual(["choix:Retirer un marqueur temps", "choix:Ajouter un marqueur temps"]);
    g = act(g, "p1", { type: "chooseCards", cardId: ch.instanceId, cardIds: ["choix:Retirer un marqueur temps"] });
    g = settle(g);
    expect(g.cards[sus]!.counters.time).toBe(3);
  });

  it("Rory Williams : lancé depuis la main, il part en exil avec trois marqueurs de temps et la suspension, puis on enquête", () => {
    let g = toMain(newTestGame(2));
    let rory: string;
    [g, rory] = castFree(g, "p1", real("Rory Williams"));
    g = settle(g);
    expect(g.cards[rory]!.zone).toBe("exile");
    expect(g.cards[rory]!.counters.time).toBe(3);
    expect(g.cards[rory]!.gainsSuspend).toBe(true);
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Clue")).toBe(true);
  });
});

describe("Autres cartes du deck", () => {
  it("Thriving Bluff : la couleur rouge ne peut pas être choisie", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = inHand(g, "p1", real("Thriving Bluff"));
    expect(refuse(g, "p1", { type: "playLand", cardId: b, chosenType: "R" })).toMatch(/couleur/);
    g = act(g, "p1", { type: "playLand", cardId: b, chosenType: "U" });
    expect(g.cards[b]!.chosenType).toBe("U");
    expect(g.cards[b]!.tapped).toBe(true);
  });

  it("Sally Sparrow : une seule enquête quand plusieurs créatures partent ensemble", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Sally Sparrow"));
    [g] = put(g, "p1", bear("Ours 1"));
    [g] = put(g, "p1", bear("Ours 2"));
    [g] = castFree(g, "p1", fakeCard("Colère", { typeLine: "Sorcery", oracleText: "Destroy all creatures.", manaCost: "" }));
    g = settle(g);
    const clues = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Clue").length;
    expect(clues).toBe(1);
  });

  it("Sally Sparrow (603.10a) : partie à une étape de la résolution, elle ne voit pas les départs des étapes suivantes", () => {
    let g = toMain(newTestGame(2));
    let sally: string, bear1: string;
    [g, sally] = put(g, "p1", real("Sally Sparrow"));
    [g, bear1] = put(g, "p1", bear("Ours 1"));
    // Deux effets successifs : Sally est détruite d'abord, l'ours ensuite ; ils ne partent pas en même temps.
    [g] = castFree(g, "p1", fakeCard("Double exil", { typeLine: "Sorcery", oracleText: "Destroy target creature. Destroy another target creature.", manaCost: "" }), { targets: [card(g, sally), card(g, bear1)] });
    g = settle(g);
    expect(g.cards[sally]!.zone).toBe("graveyard");
    expect(g.cards[bear1]!.zone).toBe("graveyard");
    const clues = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Clue").length;
    expect(clues).toBe(0);
  });

  it("Partner with : à l'arrivée, le joueur ciblé peut chercher le partenaire", () => {
    const amy = abilitiesOf(real("Amy Pond")).triggers;
    expect(amy.some((t) => t.condition.on === "enters" && t.effects.effects.some((e) => e.type === "search" && e.names?.[0] === "Rory Williams"))).toBe(true);
  });
});

describe("Timey-Wimey, second lot", () => {
  it("Run for Your Life : deux cibles gagnent la célérité et ne peuvent être bloquées que par des créatures avec la célérité", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", bear("Ours B"), 1);
    [g] = castFree(g, "p1", real("Run for Your Life"), { targets: [card(g, a), card(g, b)] });
    g = resolveAll(g);
    for (const id of [a, b]) {
      expect(characteristics(g, g.cards[id]!).keywords).toEqual(expect.arrayContaining(["haste", "can't be blocked except by creatures with haste"]));
    }
  });

  it("Judoon Enforcers : une seule créature peut attaquer son contrôleur à chaque combat", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g] = put(g, "p2", real("Judoon Enforcers"));
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", bear("Ours B"), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p2" }] })).toMatch(/Une seule créature/);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    expect(g.cards[a]!.attackedTurn).toBe(g.turn.number);
  });

  it("Gallifrey Falls // No More : lancée fusionnée depuis la main, les deux moitiés s'appliquent (coût total)", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", bear("Mon ours"));
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    [g, spell] = inHand(g, "p1", real("Gallifrey Falls // No More"), 1);
    g = mana(g, "p1", "CCCCRR");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, fuse: true, targets: [card(g, mine)] })).toBeTruthy();
    g = mana(g, "p1", "CCW");
    g = act(g, "p1", { type: "castSpell", cardId: spell, fuse: true, targets: [card(g, mine)] });
    g = resolveAll(g);
    // Les blessures d'abord (moitié gauche), puis la mise hors phase (702.102d) : l'ours adverse est exilé ; le mien, hors phase
    // avant les actions d'état, ne meurt pas.
    expect(g.cards[theirs]!.zone).toBe("exile");
    expect(g.cards[mine]!.zone).toBe("phasedOut");
    expect(g.cardData[g.cards[spell]!.cardId]!.name).toBe("Gallifrey Falls // No More");
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("The Ninth Doctor : dégagé pendant l'étape de dégagement, une étape d'entretien supplémentaire", () => {
    let g = toMain(newTestGame(2));
    let doc: string;
    [g, doc] = put(g, "p1", real("The Ninth Doctor"));
    g.cards[doc]!.tapped = true;
    g = nextMainP1(g);
    expect(g.log.some((l) => /entretien supplémentaire/i.test(l.message))).toBe(true);
    expect(g.log.filter((l) => /^Étape : entretien|entretien/i.test(l.message)).length).toBeGreaterThan(0);
  });

  it("As Foretold : une fois par tour, un sort de valeur de mana au plus égale à ses marqueurs de temps pour {0}", () => {
    let g = toMain(newTestGame(2));
    let af: string, spell: string;
    [g, af] = put(g, "p1", real("As Foretold"));
    g.cards[af]!.counters.time = 2;
    [g, spell] = inHand(g, "p1", bear("Ours"), 1);
    g = act(g, "p1", { type: "castSpell", cardId: spell, grantedAlt: "free" });
    expect(g.stack).toContain(spell);
  });

  it("The Face of Boe : lancer un sort avec la suspension de sa main pour son coût de suspension", () => {
    let g = toMain(newTestGame(2));
    let boe: string, sus: string;
    [g, boe] = put(g, "p1", real("The Face of Boe"));
    [g, sus] = inHand(g, "p1", fakeCard("Sort suspendu", { typeLine: "Sorcery", manaCost: "{5}{R}", manaValue: 6, oracleText: "Suspend 3—{R}\nYou gain 5 life." }), 1);
    g = act(g, "p1", { type: "activateAbility", cardId: boe, index: abilityIndex(g, boe, "suspend") });
    g = resolveAll(g);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [sus] });
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: sus });
    g = settle(g);
    expect(g.players.p1!.life).toBe(life + 5);
  });

  it("Everybody Lives! : les joueurs ne peuvent pas perdre de PV ni la partie ce tour", () => {
    let g = toMain(newTestGame(2));
    [g] = castFree(g, "p1", real("Everybody Lives!"));
    g = resolveAll(g);
    const life = g.players.p2!.life;
    // Défense talismanique : l'adversaire ne peut plus être ciblé.
    const [h, aimed] = inHand(g, "p1", fakeCard("Saignée", { typeLine: "Instant", manaCost: "", oracleText: "Target player loses 50 life." }), 1);
    expect(refuse(h, "p1", { type: "castSpell", cardId: aimed, targets: [{ kind: "player", id: "p2" }] })).toMatch(/Cible/);
    [g] = castFree(g, "p1", fakeCard("Saignée", { typeLine: "Instant", manaCost: "", oracleText: "Each opponent loses 50 life." }));
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(life);
    expect(g.players.p2!.hasConceded).toBe(false);
  });

  it("Coward // Killer : la créature devient un Coward ; Killer blesse aussi celles qui partagent un type de créature", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string;
    [g, a] = put(g, "p2", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"), 1);
    [g, c] = put(g, "p2", fakeCard("Elfe", { typeLine: "Creature — Elf", power: "1", toughness: "4" }), 2);
    [g] = castFree(g, "p1", real("Coward // Killer"), { face: 0, targets: [card(g, c)] });
    g = resolveAll(g);
    g = settle(g);
    expect(characteristics(g, g.cards[c]!).subtypes).toContain("Coward");
    [g] = castFree(g, "p1", real("Coward // Killer"), { face: 1, targets: [card(g, a)] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[c]!.zone).toBe("battlefield");
  });

  it("Donna Noble : appariée à l'arrivée d'une autre créature ; blessures à la créature appariée renvoyées à un adversaire", () => {
    let g = toMain(newTestGame(2));
    let donna: string, bearId: string;
    [g, donna] = put(g, "p1", real("Donna Noble"));
    g = settle(g);
    [g, bearId] = put(g, "p1", bear("Ours"), 1);
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [bearId] });
    g = settle(g);
    expect(g.cards[donna]!.pairedWith).toBe(bearId);
    const life = g.players.p2!.life;
    [g] = castFree(g, "p1", fakeCard("Choc", { typeLine: "Instant", manaCost: "", oracleText: "Choc deals 2 damage to any target." }), { targets: [card(g, bearId)] });
    g = settle(g, 60, () => [{ kind: "player", id: "p2" }]);
    expect(g.players.p2!.life).toBe(life - 2);
  });
});

describe("Timey-Wimey, dernières cartes", () => {
  it("Wilfred Mott : un marqueur de temps, puis un permanent non-terrain de valeur de mana 3 ou moins parmi les X du dessus", () => {
    let g = toMain(newTestGame(2));
    let w: string, top: string;
    [g, w] = put(g, "p1", real("Wilfred Mott"));
    g.cards[w]!.counters.time = 1;
    [g, top] = onTop(g, "p1", bear("Ours du dessus"));
    g = endTurn(settle(g), "p1");
    g = endTurn(settle(g), "p2");
    for (let i = 0; i < 10 && !pending(g); i++) g = resolveAll(g);
    expect(g.cards[w]!.counters.time).toBe(2);
    expect(pending(g).cardChoice!.options).toContain(top);
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [top] });
    g = settle(g);
    expect(g.cards[top]!.zone).toBe("battlefield");
  });

  it("Out of Time : les créatures sont hors phase tant qu'il reste, un marqueur de temps par créature ; elles reviennent quand il part", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, oot: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"));
    g.cards[a]!.tapped = true;
    [g, oot] = castFree(g, "p1", real("Out of Time"));
    g = settle(g);
    expect(g.cards[a]!.zone).toBe("phasedOut");
    expect(g.cards[b]!.zone).toBe("phasedOut");
    expect(g.cards[a]!.tapped).toBe(false);
    expect(g.cards[oot]!.counters.time).toBe(2);
    // L'étape de dégagement ne les ramène pas.
    g = nextMainP1(g);
    expect(g.cards[a]!.zone).toBe("phasedOut");
    g = act(g, "p1", { type: "moveCard", cardId: oot, to: "graveyard", force: true });
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[b]!.zone).toBe("battlefield");
  });

  it("The Moment : détruit chaque permanent non-terrain de valeur de mana au plus égale à ses marqueurs, puis se sacrifie", () => {
    let g = toMain(newTestGame(2));
    let m: string, small: string, big: string;
    [g, m] = put(g, "p1", real("The Moment"));
    g.cards[m]!.counters.time = 2;
    [g, small] = put(g, "p2", bear("Petit ours"));
    [g, big] = put(g, "p2", fakeCard("Gros", { typeLine: "Creature — Giant", power: "5", toughness: "5", manaCost: "{4}{G}", manaValue: 5 }), 1);
    g = mana(g, "p1", "CCC");
    g = act(g, "p1", { type: "activateAbility", cardId: m, index: abilityIndex(g, m, "Destroy each") });
    g = settle(g);
    expect(g.cards[small]!.zone).toBe("graveyard");
    expect(g.cards[big]!.zone).toBe("battlefield");
    expect(g.cards[m]!.zone).toBe("graveyard");
  });

  it("The Pandorica : le permanent hors phase ne revient pas tant qu'elle reste engagée, et elle peut rester engagée", () => {
    let g = toMain(newTestGame(2));
    let pan: string, victim: string;
    [g, pan] = put(g, "p1", real("The Pandorica"));
    [g, victim] = put(g, "p2", bear("Ours"));
    g = mana(g, "p1", "CW");
    g = act(g, "p1", { type: "activateAbility", cardId: pan, index: abilityIndex(g, pan, "phases out"), targets: [card(g, victim)] });
    g = settle(g);
    expect(g.cards[victim]!.zone).toBe("phasedOut");
    g = act(g, "p1", { type: "stayTapped", cardId: pan, keep: true });
    g = nextMainP1(g);
    expect(g.cards[pan]!.tapped).toBe(true);
    expect(g.cards[victim]!.zone).toBe("phasedOut");
    // Sans choix d'avance, la question se pose pendant l'étape de dégagement (502.3).
    g = act(g, "p1", { type: "stayTapped", cardId: pan, keep: false });
    g = endTurn(settle(g), "p1");
    for (let i = 0; i < 10 && !g.replacementChoice; i++) g = endTurn(settle(g), g.turn.activePlayerId);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "keep" });
    expect(g.cards[pan]!.tapped).toBe(true);
    g = endTurn(settle(g), "p1");
    for (let i = 0; i < 10 && !g.replacementChoice; i++) g = endTurn(settle(g), g.turn.activePlayerId);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "untap" });
    expect(g.cards[pan]!.tapped).toBe(false);
    g = settle(g);
    expect(g.cards[victim]!.zone).toBe("battlefield");
  });

  it("TARDIS : en attaquant avec un Time Lord, le prochain sort a la cascade", () => {
    let g = toMain(newTestGame(2));
    let t: string, lord: string, spell: string, low: string;
    [g, t] = put(g, "p1", real("TARDIS"));
    [g, lord] = put(g, "p1", real("The Tenth Doctor"), 1);
    g = act(g, "p1", { type: "activateAbility", cardId: t, index: abilityIndex(g, t, "Crew"), crew: [lord] } as GameAction);
    g = settle(g);
    g = attack(g, [t]);
    g = settle(g);
    [g, low] = onTop(g, "p1", fakeCard("Petit sort", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "You gain 3 life." }));
    [g, spell] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{2}{R}", manaValue: 3, oracleText: "You gain 1 life." }), 2);
    g = mana(g, "p1", "CCR");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    // 702.85 : le sort a la cascade (mot-clé donné), pas une capacité retardée de TARDIS.
    expect(g.cards[spell]!.spellGrants).toContain("Cascade");
    expect(g.delayedTriggers ?? []).toHaveLength(0);
    g = resolveAll(g);
    expect(g.pendingCast?.cardId).toBe(low);
  });

  it("TARDIS : « Whenever you cast a spell with cascade » voit le sort qui a reçu la cascade", () => {
    let g = toMain(newTestGame(2));
    let t: string, lord: string, spell: string;
    [g, t] = put(g, "p1", real("TARDIS"));
    [g, lord] = put(g, "p1", real("The Tenth Doctor"), 1);
    [g] = put(g, "p1", fakeCard("Compagnon", { typeLine: "Creature — Human", power: "1", toughness: "1", oracleText: "Whenever you cast a spell with cascade, you gain 5 life." }), 1);
    g = act(g, "p1", { type: "activateAbility", cardId: t, index: abilityIndex(g, t, "Crew"), crew: [lord] } as GameAction);
    g = settle(g);
    g = attack(g, [t]);
    g = settle(g);
    [g, spell] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{2}{R}", manaValue: 3, oracleText: "You gain 1 life." }), 2);
    g = mana(g, "p1", "CCR");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    expect(g.stack.map((id) => g.cards[id]!.ability?.text ?? "").some((x) => /gain 5 life/.test(x))).toBe(true);
  });

  it("Idris : exile un autre artefact jusqu'à son départ, en gagne les capacités et +X/+X", () => {
    let g = toMain(newTestGame(2));
    let art: string, idris: string;
    [g, art] = put(g, "p1", fakeCard("Pierre", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3, oracleText: "{T}: You gain 2 life." }));
    [g, idris] = castFree(g, "p1", real("Idris, Soul of the TARDIS"));
    g = settle(g);
    expect(g.cards[art]!.zone).toBe("exile");
    const base = parseInt(real("Idris, Soul of the TARDIS").power ?? "0", 10);
    expect(creaturePower(g, idris)).toBe(base + 3);
    delete g.cards[idris]!.summoningSick;
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: idris, index: abilitiesOfCard(g, g.cards[idris]!).activated.findIndex((a) => a.text.includes("gain 2 life")) });
    g = settle(g);
    expect(g.players.p1!.life).toBe(life + 2);
    g = act(g, "p1", { type: "moveCard", cardId: idris, to: "graveyard", force: true });
    expect(g.cards[art]!.zone).toBe("battlefield");
  });

  it("Adipose Offspring : lancé avec émergence, autant de jetons que l'endurance de la créature sacrifiée", () => {
    let g = toMain(newTestGame(2));
    let big: string, ad: string;
    [g, big] = put(g, "p1", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "4", manaCost: "{2}", manaValue: 2 }));
    [g, ad] = inHand(g, "p1", real("Adipose Offspring"), 1);
    g = mana(g, "p1", "CCCCCCCW");
    g = act(g, "p1", { type: "castSpell", cardId: ad, castAlt: "emerge", sacrifice: big });
    g = settle(g);
    const aliens = g.players.p1!.zones.battlefield.filter((id) => /Alien/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "") && g.cards[id]!.isToken);
    expect(aliens.length).toBe(4);
  });

  it("Everything Comes to Dust : épargne les créatures qui partagent un type avec une créature qui l'a convoqué", () => {
    let g = toMain(newTestGame(2));
    let c1: string, keep: string, gone: string, art: string, spell: string;
    [g, c1] = put(g, "p1", bear("Ours convoqué"));
    [g, keep] = put(g, "p2", bear("Ours adverse"));
    [g, gone] = put(g, "p2", fakeCard("Elfe", { typeLine: "Creature — Elf", power: "1", toughness: "1" }), 1);
    [g, art] = put(g, "p2", fakeCard("Bibelot", { typeLine: "Artifact" }), 2);
    [g, spell] = inHand(g, "p1", real("Everything Comes to Dust"), 1);
    const cost = real("Everything Comes to Dust").manaCost;
    g = mana(g, "p1", cost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10) - 1)).replace(/[{}]/g, ""));
    g = act(g, "p1", { type: "castSpell", cardId: spell, convoke: [c1] });
    g = settle(g);
    expect(g.cards[keep]!.zone).toBe("battlefield");
    expect(g.cards[c1]!.zone).toBe("battlefield");
    expect(g.cards[gone]!.zone).toBe("exile");
    expect(g.cards[art]!.zone).toBe("exile");
  });

  it("Psychic Paper : en s'attachant, un nom et un type choisis ; la créature équipée les prend, avec l'épreuve et imblocable", () => {
    let g = toMain(newTestGame(2));
    let paper: string, host: string;
    [g, paper] = put(g, "p1", real("Psychic Paper"));
    [g, host] = put(g, "p1", bear("Ours"), 1);
    g = mana(g, "p1", real("Psychic Paper").oracleText!.match(/Equip (\{[^}]+\})+/)![0].replace(/Equip |[{}]/g, "").replace(/\d+/g, (n) => "C".repeat(parseInt(n, 10))));
    g = act(g, "p1", { type: "activateAbility", cardId: paper, index: abilityIndex(g, paper, "Equip"), targets: [card(g, host)] });
    g = resolveAll(g);
    expect(g.nameTypeChoice?.cardId).toBe(paper);
    expect(refuse(g, "p1", { type: "nextStep" })).toMatch(/nom et type/);
    g = act(g, "p1", { type: "chooseNameType", cardId: paper, name: "Grizzly Bears", creatureType: "Elf" });
    const st = characteristics(g, g.cards[host]!);
    expect(st.name).toBe("Grizzly Bears");
    expect(st.subtypes).toContain("Elf");
    expect(st.subtypes).not.toContain("Bear");
    expect(st.keywords).toContain("can't be blocked");
    expect(st.abilities).toContain("Ward {1}");
  });
});

describe("deck Timey-Wimey : support", () => {
  it("toutes les cartes du deck sont « full »", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toMatchObject({ level: "full", unknown: [] });
  });
});
