import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./wilhelt-oracle.json" with { type: "json" };

// Deck Wilhelt, the Rotcleaver : cartes simples (Zombies, decayed, seigneurs), texte Oracle exact.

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
/** Fait avancer la partie : ordre des déclencheurs, cibles « up to » laissées vides, regards gardés dessus, priorité. */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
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
const zombie = (name = "Zombie test", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Zombie", power: "2", toughness: "2", manaCost: "{1}{B}", manaValue: 2, ...extra });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });

const SIMPLES = [
  "Wilhelt, the Rotcleaver", "Gempalm Polluter", "Gravecrawler", "Lord of the Undead", "Zombie Master", "Hordewing Skaab", "Ravenous Rotbelly",
  "Rooftop Storm", "Curse of the Restless Dead", "Funeral Room // Awakening Hall", "Keep Safe", "Field of the Dead", "Isolated Watchtower",
  "Jadar, Ghoulcaller of Nephalia", "Mikaeus, the Unhallowed", "Chart a Course", "Empty the Laboratory",
];

describe("Deck Wilhelt : support", () => {
  it.each(SIMPLES)("%s est entièrement géré", (name) => {
    expect(cardSupport(real(name)).level).toBe("full");
  });
});

describe("Seigneurs Zombie et decayed", () => {
  it("Lord of the Undead : les autres Zombies (de tous les joueurs) gagnent +1/+1, pas les autres types ni lui-même", () => {
    let g = toMain(newTestGame(2));
    let lord: string, mine: string, theirs: string, other: string;
    [g, lord] = put(g, "p1", real("Lord of the Undead"), 0);
    [g, mine] = put(g, "p1", zombie("Zombie A"), 1);
    [g, theirs] = put(g, "p2", zombie("Zombie B"), 0);
    [g, other] = put(g, "p1", bear(), 2);
    expect(creatureStats(g, g.cards[lord]!).power).toBe(Number(real("Lord of the Undead").power));
    expect(creatureStats(g, g.cards[mine]!).power).toBe(3);
    expect(creatureStats(g, g.cards[theirs]!).toughness).toBe(3);
    expect(creatureStats(g, g.cards[other]!).power).toBe(2);
  });

  it("Zombie Master : les autres Zombies ont la traversée des marais", () => {
    let g = toMain(newTestGame(2));
    let z: string, o: string;
    [g] = put(g, "p1", real("Zombie Master"), 0);
    [g, z] = put(g, "p2", zombie(), 0);
    [g, o] = put(g, "p2", bear(), 1);
    expect(hasKeyword(g, g.cards[z]!, "Swampwalk")).toBe(true);
    expect(hasKeyword(g, g.cards[o]!, "Swampwalk")).toBe(false);
  });

  it("Jadar : un jeton 2/2 decayed à la fin du tour, jamais deux à la fois ; le jeton ne peut pas bloquer", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Jadar, Ghoulcaller of Nephalia"), 0);
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = settle(g);
    const tokens = () => g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens()).toHaveLength(1);
    const tok = g.cards[tokens()[0]!]!;
    expect(hasKeyword(g, tok, "Decayed")).toBe(true);
    // Un jeton decayed est déjà là : pas de second jeton au prochain tour.
    g = nextMainP1(g);
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = settle(g);
    expect(tokens()).toHaveLength(1);
  });

  it("Wilhelt : un autre Zombie qui meurt donne un jeton decayed, mais pas un Zombie decayed", () => {
    let g = toMain(newTestGame(2));
    let z: string, d: string;
    [g] = put(g, "p1", real("Wilhelt, the Rotcleaver"), 0);
    [g, z] = put(g, "p1", zombie(), 1);
    [g, d] = put(g, "p1", zombie("Zombie pourri", { oracleText: "Decayed (This creature can't block. When it attacks, sacrifice it at end of combat.)" }), 2);
    const tokens = () => g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    g = act(g, "p1", { type: "moveCard", cardId: d, to: "graveyard", force: true });
    g = settle(g);
    expect(tokens()).toHaveLength(0);
    g = act(g, "p1", { type: "moveCard", cardId: z, to: "graveyard", force: true });
    g = settle(g);
    expect(tokens()).toHaveLength(1);
    expect(hasKeyword(g, g.cards[tokens()[0]!]!, "Decayed")).toBe(true);
    expect(g.cards[tokens()[0]!]!.cardId).toContain("Zombie");
  });
});

describe("Gravecrawler, Rooftop Storm", () => {
  it("Gravecrawler se lance depuis le cimetière seulement avec un Zombie", () => {
    let g = toMain(newTestGame(2));
    let gc: string;
    [g, gc] = inHand(g, "p1", real("Gravecrawler"));
    g = act(g, "p1", { type: "moveCard", cardId: gc, to: "graveyard" });
    g = mana(g, "p1", "B");
    expect(() => act(g, "p1", { type: "castSpell", cardId: gc, targets: [] })).toThrow();
    [g] = put(g, "p1", zombie(), 0);
    g = act(g, "p1", { type: "castSpell", cardId: gc, targets: [] });
    expect(g.cards[gc]!.zone).toBe("stack");
  });

  it("Rooftop Storm : un sort de créature Zombie se lance pour {0}, pas un autre sort de créature", () => {
    let g = toMain(newTestGame(2));
    let z: string, b: string;
    [g] = put(g, "p1", real("Rooftop Storm"), 0);
    [g, b] = inHand(g, "p1", bear("Ours cher"), 0);
    expect(() => act(g, "p1", { type: "castSpell", cardId: b, targets: [], grantedAlt: "free" })).toThrow();
    [g, z] = inHand(g, "p1", zombie("Zombie cher"), 1);
    g = act(g, "p1", { type: "castSpell", cardId: z, targets: [], grantedAlt: "free" });
    expect(g.cards[z]!.zone).toBe("stack");
  });
});

describe("Field of the Dead, Salle funéraire, Chart a Course", () => {
  const land = (name: string) => fakeCard(name, { typeLine: "Basic Land — Swamp", oracleText: "{T}: Add {B}." });

  it("Field of the Dead : un jeton Zombie seulement avec sept terrains de noms différents", () => {
    let g = toMain(newTestGame(2));
    for (let i = 0; i < 6; i++) [g] = put(g, "p1", land(`Terrain ${i}`), 0);
    [g] = put(g, "p1", real("Field of the Dead"), 0);
    g = settle(g);
    const tokens = () => g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens()).toHaveLength(1);
    // Un terrain du même nom qu'un autre ne change pas le nombre de noms (toujours 7) : un nouveau jeton, car il arrive.
    g = act(g, "p1", { type: "draw", count: 1 });
    [g] = put(g, "p1", land("Terrain 0"), 0);
    g = settle(g);
    expect(tokens()).toHaveLength(2);
  });

  it("Field of the Dead : pas de jeton avec six noms différents", () => {
    let g = toMain(newTestGame(2));
    for (let i = 0; i < 5; i++) [g] = put(g, "p1", land(`Terrain ${i}`), 0);
    [g] = put(g, "p1", real("Field of the Dead"), 0);
    g = settle(g);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(0);
  });

  it("Funeral Room // Awakening Hall : déverrouiller la porte de droite ramène toutes les créatures du cimetière", () => {
    let g = toMain(newTestGame(2));
    let room: string, a: string, b: string;
    [g, room] = inHand(g, "p1", real("Funeral Room // Awakening Hall"));
    g = mana(g, "p1", "CCB");
    g = act(g, "p1", { type: "castSpell", cardId: room, face: 0, targets: [] });
    g = settle(g);
    expect(g.cards[room]!.unlocked).toEqual([true, false]);
    [g, a] = inHand(g, "p1", zombie("Mort A"), 1);
    [g, b] = inHand(g, "p1", bear("Mort B"), 2);
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: b, to: "graveyard", force: true });
    g = settle(g);
    const life = g.players.p2!.life;
    g = mana(g, "p1", "BBBBBBBB");
    g = act(g, "p1", { type: "unlockDoor", cardId: room, door: 1 });
    g = settle(g);
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[b]!.zone).toBe("battlefield");
    // Les créatures qui reviennent déclenchent le drain de la première porte seulement quand elles meurent : ici aucune mort.
    expect(g.players.p2!.life).toBe(life);
  });

  it("Chart a Course : pioche deux cartes, défausse une carte sauf si le joueur a attaqué", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Chart a Course"));
    g = mana(g, "p1", "CU");
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = settle(g);
    const pick = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(pick).toBeDefined();
    expect(pick!.cardChoice!.min).toBe(1);
    // Sans avoir attaqué : main = avant - sort + 2 cartes, puis une défausse.
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 2);
  });
});

describe("Ravenous Rotbelly, Empty the Laboratory", () => {
  /** Répond aux choix de remplacement en prenant la première option, jusqu'à ce que la pile soit vide. */
  function drain(g: GameState, answers: string[] = []): GameState {
    for (let i = 0; i < 40; i++) {
      if (g.replacementChoice) {
        const opts = g.replacementChoice.options;
        const wanted = answers.shift();
        g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: opts.find((o) => o.id === wanted)?.id ?? opts[0]!.id });
        continue;
      }
      const before = g;
      g = settle(g);
      if (g === before) break;
    }
    return g;
  }

  it("Ravenous Rotbelly : sacrifie deux Zombies, l'adversaire sacrifie autant de créatures", () => {
    let g = toMain(newTestGame(2));
    let z1: string, z2: string, e1: string, e2: string, e3: string, rot: string;
    [g, z1] = put(g, "p1", zombie("Zombie 1"), 0);
    [g, z2] = put(g, "p1", zombie("Zombie 2"), 0);
    [g, e1] = put(g, "p2", bear("Ennemi 1"), 0);
    [g, e2] = put(g, "p2", bear("Ennemi 2"), 0);
    [g, e3] = put(g, "p2", bear("Ennemi 3"), 0);
    [g, rot] = inHand(g, "p1", real("Ravenous Rotbelly"));
    g = mana(g, "p1", "CCCCBB");
    g = act(g, "p1", { type: "castSpell", cardId: rot, targets: [] });
    g = settle(g);
    // « Tu peux » : accepter la capacité, puis choisir un à un les Zombies à sacrifier.
    for (let i = 0; i < 20; i++) {
      if (g.replacementChoice?.playerId === "p1") {
        const opts = g.replacementChoice.options;
        const pick = opts.find((o) => o.id === z1 || o.id === z2) ?? opts.find((o) => o.id === "stop") ?? opts[0]!;
        g = act(g, "p1", { type: "chooseReplacement", optionId: pick.id });
        g = settle(g);
        continue;
      }
      const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
      if (waiting) {
        g = act(g, "p1", { type: "decideOptional", cardId: waiting.instanceId, accept: true });
        g = settle(g);
        continue;
      }
      break;
    }
    g = drain(g);
    expect(g.cards[z1]!.zone).toBe("graveyard");
    expect(g.cards[z2]!.zone).toBe("graveyard");
    const choice = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(choice.cardChoice!.min).toBe(2);
    g = act(g, "p2", { type: "chooseCards", cardId: choice.instanceId, cardIds: [e1, e2] });
    g = drain(g);
    const left = [e1, e2, e3].filter((id) => g.cards[id]!.zone === "battlefield").length;
    expect(left).toBeLessThanOrEqual(1);
  });
});

describe("Empty the Laboratory", () => {
  it("sacrifie X Zombies, révèle jusqu'à X Zombies et les met en jeu, le reste dessous", () => {
    let g = toMain(newTestGame(2));
    let z1: string, z2: string, spell: string;
    [g, z1] = put(g, "p1", zombie("Zombie 1"), 0);
    [g, z2] = put(g, "p1", zombie("Zombie 2"), 0);
    [g, spell] = inHand(g, "p1", real("Empty the Laboratory"));
    // Dessus de la bibliothèque : Ours, Zombie A, Ours, Zombie B, Ours.
    g = structuredClone(g);
    const top = g.players.p1!.zones.library.slice(0, 5);
    const kinds = [bear("Ours 1"), zombie("Zombie A"), bear("Ours 2"), zombie("Zombie B"), bear("Ours 3")];
    top.forEach((id, i) => {
      const cid = g.cards[id]!.cardId;
      g.cardData[cid] = { ...kinds[i]!, id: cid };
    });
    g = mana(g, "p1", "CCUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [], x: 2 });
    g = settle(g);
    for (let i = 0; i < 20 && g.replacementChoice; i++) {
      const opts = g.replacementChoice.options;
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: (opts.find((o) => o.id === z1 || o.id === z2) ?? opts[0]!).id });
      g = settle(g);
    }
    expect(g.cards[z1]!.zone).toBe("graveyard");
    expect(g.cards[z2]!.zone).toBe("graveyard");
    // Les deux Zombies arrivent ; les deux Ours révélés vont dessous, le troisième (non révélé) reste dessus.
    expect(g.cards[top[1]!]!.zone).toBe("battlefield");
    expect(g.cards[top[3]!]!.zone).toBe("battlefield");
    const lib = g.players.p1!.zones.library;
    expect(lib.indexOf(top[0]!)).toBeGreaterThanOrEqual(lib.length - 2);
    expect(lib.indexOf(top[2]!)).toBeGreaterThanOrEqual(lib.length - 2);
    expect(lib[0]).toBe(top[4]);
  });
});

describe("Hordewing Skaab, Gempalm Polluter, Mikaeus", () => {
  it("Hordewing Skaab : deux adversaires blessés par des Zombies = une seule capacité, piocher 2 puis défausser 2", () => {
    let g = toMain(newTestGame(3));
    let hw: string, z: string;
    [g, hw] = put(g, "p1", real("Hordewing Skaab"), 0);
    [g, z] = put(g, "p1", zombie(), 0);
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: hw, defender: "p2" }, { cardId: z, defender: "p3" }] });
    for (let i = 0; i < 30 && !g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision) && g.turn.step !== "main2"; i++) {
      g = settle(g);
      if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision)) break;
      g = act(g, g.priority?.playerId ?? "p1", { type: "nextStep" });
    }
    const waiting = g.stack.map((id) => g.cards[id]!).filter((c) => c.ability?.awaitingDecision);
    expect(waiting).toHaveLength(1);
    g = act(g, "p1", { type: "decideOptional", cardId: waiting[0]!.instanceId, accept: true });
    g = settle(g);
    const pick = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(pick?.cardChoice?.min).toBe(2);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
    const chosen = g.players.p1!.zones.hand.slice(0, 2);
    g = act(g, "p1", { type: "chooseCards", cardId: pick!.instanceId, cardIds: chosen });
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand);
  });

  it("Mikaeus : détruit l'Humain qui blesse son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let human: string;
    [g] = put(g, "p1", real("Mikaeus, the Unhallowed"), 0);
    [g, human] = put(g, "p2", fakeCard("Humain", { typeLine: "Creature — Human", power: "2", toughness: "2" }), 0);
    // L'Humain de p2 attaque p1 pendant le tour de p2.
    g = endTurn(settle(g), "p1");
    for (let i = 0; i < 20 && !(g.turn.activePlayerId === "p2" && g.turn.step === "main1"); i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    delete g.cards[human]!.summoningSick;
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: human, defender: "p1" }] });
    for (let i = 0; i < 20 && g.cards[human]!.zone === "battlefield" && g.turn.step !== "main2"; i++) {
      g = settle(g);
      if (g.cards[human]!.zone !== "battlefield") break;
      const r = applyAction(g, { actorId: g.priority?.playerId ?? "p2", action: { type: "nextStep" } });
      g = r.ok ? r.state : act(g, "p1", { type: "declareBlockers", blocks: [] });
    }
    g = settle(g);
    expect(g.cards[human]!.zone).toBe("graveyard");
  });
});

describe("Curse of the Restless Dead, Keep Safe, Gempalm Polluter", () => {
  it("Curse of the Restless Dead : un terrain du joueur ensorcelé donne un jeton à son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let curse: string;
    [g, curse] = put(g, "p1", real("Curse of the Restless Dead"), 0);
    g = structuredClone(g);
    g.cards[curse]!.attachedPlayer = "p2";
    // Un terrain de p1 n'est pas concerné.
    [g] = put(g, "p1", fakeCard("Marais", { typeLine: "Basic Land — Swamp" }), 0);
    g = settle(g);
    const tokens = () => g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens()).toHaveLength(0);
    [g] = put(g, "p2", fakeCard("Île", { typeLine: "Basic Land — Island" }), 0);
    g = settle(g);
    expect(tokens()).toHaveLength(1);
    expect(hasKeyword(g, g.cards[tokens()[0]!]!, "Decayed")).toBe(true);
  });

  it("Keep Safe : ne peut cibler qu'un sort qui cible un permanent de son lanceur", () => {
    let g = toMain(newTestGame(2));
    let mine: string, bolt: string, plain: string, keep: string;
    [g, mine] = put(g, "p1", bear("Mon ours"), 0);
    [g, bolt] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 2 damage to target creature.", manaCost: "{R}", manaValue: 1, colors: ["R"] }), 0);
    [g, plain] = inHand(g, "p1", fakeCard("Rituel", { typeLine: "Instant", oracleText: "You gain 2 life.", manaCost: "{W}", manaValue: 1 }), 1);
    [g, keep] = inHand(g, "p1", real("Keep Safe"), 2);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: mine }] });
    g = mana(g, "p1", "CU");
    const bad = applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: keep, targets: [{ kind: "card", id: plain }] } });
    expect(bad.ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: keep, targets: [{ kind: "card", id: bolt }] });
    expect(g.cards[keep]!.zone).toBe("stack");
  });
});
