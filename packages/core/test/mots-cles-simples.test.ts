import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { colorsOf, creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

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

/** Les cartes de l'inventaire, avec leur texte Oracle exact (sans le texte de rappel). */
const CARDS: Record<string, { typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string }> = {
  "Monastery Swiftspear": { typeLine: "Creature — Human Monk", oracleText: "Haste\nProwess", power: "1", toughness: "2" },
  "Aven Squire": { typeLine: "Creature — Bird Soldier", oracleText: "Flying\nExalted", power: "1", toughness: "1" },
  "Devoted Retainer": { typeLine: "Creature — Human Samurai", oracleText: "Bushido 1", power: "1", toughness: "1" },
  "Benalish Cavalry": { typeLine: "Creature — Human Knight", oracleText: "Flanking", power: "2", toughness: "2" },
  "Hundred-Talon Kami": { typeLine: "Creature — Spirit Samurai", oracleText: "Flying\nSoulshift 4", power: "2", toughness: "1" },
  "Pouncing Jaguar": { typeLine: "Creature — Cat", oracleText: "Echo {G}", power: "2", toughness: "2" },
  Grapeshot: { typeLine: "Sorcery", oracleText: "Grapeshot deals 1 damage to any target.\nStorm", manaCost: "{1}{R}" },
};

function real(name: string): CardData {
  const c = CARDS[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost ?? "{1}", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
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
    // S'arrête quand une capacité attend une réponse ou des cibles.
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.newTargets)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const stats = (g: GameState, id: string) => creatureStats(g, g.cards[id]!);
const mana = (g: GameState, playerId: string, pool: Record<string, number>) => {
  g = structuredClone(g);
  Object.assign(g.players[playerId]!.manaPool, pool);
  return g;
};

describe("Mots-clés simples : support", () => {
  for (const name of Object.keys(CARDS)) {
    it(`${name} est gérée`, () => {
      const c = CARDS[name]!;
      expect(cardSupport({ name, typeLine: c.typeLine, oracleText: c.oracleText }).level).toBe("full");
    });
  }
  it("Devoid est lu, seul ou avec d'autres mots-clés", () => {
    expect(cardSupport({ name: "Eldrazi Test", typeLine: "Creature — Eldrazi Drone", oracleText: "Devoid" }).level).toBe("full");
    expect(cardSupport({ name: "Eldrazi Test", typeLine: "Creature — Eldrazi Drone", oracleText: "Devoid\nFlying, prowess" }).level).toBe("full");
  });
});

describe("Devoid (702.114)", () => {
  it("une carte Devoid est incolore même si son coût est coloré", () => {
    let g = newTestGame(2);
    let id: string;
    [g, id] = put(g, "p1", fakeCard("Eldrazi Test", { typeLine: "Creature — Eldrazi Drone", oracleText: "Devoid", manaCost: "{2}{R}", colors: ["R"], power: "2", toughness: "2" }));
    expect(colorsOf(g, g.cards[id]!)).toEqual([]);
  });
});

describe("Prowess (702.108)", () => {
  it("+1/+1 quand on lance un sort non-créature, mais pas pour une créature", () => {
    let g = newTestGame(2);
    let swift: string, spell: string, bear: string;
    [g, swift] = put(g, "p1", real("Monastery Swiftspear"));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, bear] = inHand(g, "p1", fakeCard("Test Bear", { typeLine: "Creature — Bear", manaCost: "", power: "2", toughness: "2" }), 0);
    g = act(g, "p1", { type: "castSpell", cardId: bear });
    g = resolveAll(g);
    expect(stats(g, swift)).toEqual({ power: 1, toughness: 2 });
    [g, spell] = inHand(g, "p1", fakeCard("Test Rituel", { typeLine: "Sorcery", manaCost: "", oracleText: "You gain 1 life." }), 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(stats(g, swift)).toEqual({ power: 2, toughness: 3 });
    // Jusqu'à la fin du tour.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    expect(stats(g, swift)).toEqual({ power: 1, toughness: 2 });
  });
});

describe("Exalted (702.83)", () => {
  it("la créature qui attaque seule gagne +1/+1 ; pas si elle n'est pas seule", () => {
    let g = newTestGame(2);
    let squire: string, other: string;
    [g, squire] = put(g, "p1", real("Aven Squire"));
    [g, other] = put(g, "p1", fakeCard("Test Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    const alone = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: other, defender: "p2" }] });
    expect(resolveAll(alone).cards[other]!.ptBoost).toEqual({ power: 1, toughness: 1 });
    expect(stats(resolveAll(alone), other)).toEqual({ power: 3, toughness: 3 });
    const together = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: other, defender: "p2" }, { cardId: squire, defender: "p2" }] });
    expect(stats(resolveAll(together), other)).toEqual({ power: 2, toughness: 2 });
  });
});

describe("Bushido (702.45)", () => {
  it("+N/+N quand elle bloque et quand elle est bloquée", () => {
    let g = newTestGame(2);
    let samurai: string, attacker: string;
    [g, samurai] = put(g, "p2", real("Devoted Retainer"));
    [g, attacker] = put(g, "p1", fakeCard("Test Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: samurai, attackerId: attacker }] });
    g = resolveAll(g);
    expect(stats(g, samurai)).toEqual({ power: 2, toughness: 2 });
    expect(stats(g, attacker)).toEqual({ power: 2, toughness: 2 });
  });
  it("+N/+N quand elle attaque et qu'on la bloque", () => {
    let g = newTestGame(2);
    let samurai: string, blocker: string;
    [g, samurai] = put(g, "p1", real("Devoted Retainer"));
    [g, blocker] = put(g, "p2", fakeCard("Test Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: samurai, defender: "p2" }] });
    g = resolveAll(g);
    expect(stats(g, samurai)).toEqual({ power: 1, toughness: 1 });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: samurai }] });
    g = resolveAll(g);
    expect(stats(g, samurai)).toEqual({ power: 2, toughness: 2 });
  });
});

describe("Flanking (702.25)", () => {
  it("le bloqueur sans Flanking gagne -1/-1 ; pas celui qui a Flanking", () => {
    let g = newTestGame(2);
    let knight: string, blocker: string;
    [g, knight] = put(g, "p1", real("Benalish Cavalry"));
    [g, blocker] = put(g, "p2", fakeCard("Test Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: knight, defender: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: knight }] });
    g = resolveAll(g);
    expect(stats(g, blocker)).toEqual({ power: 1, toughness: 1 });

    let h = newTestGame(2);
    let k1: string, k2: string;
    [h, k1] = put(h, "p1", real("Benalish Cavalry"));
    [h, k2] = put(h, "p2", real("Benalish Cavalry"), 0);
    h = act(h, "p1", { type: "nextStep", to: "declareAttackers" });
    h = act(h, "p1", { type: "declareAttackers", attackers: [{ cardId: k1, defender: "p2" }] });
    h = resolveAll(h);
    h = act(h, "p1", { type: "nextStep", to: "main2" });
    h = act(h, "p2", { type: "declareBlockers", blocks: [{ cardId: k2, attackerId: k1 }] });
    h = resolveAll(h);
    expect(stats(h, k2)).toEqual({ power: 2, toughness: 2 });
  });
});

describe("Soulshift (702.46)", () => {
  it("renvoie en main un Esprit de valeur de mana N ou moins, pas un autre type ni une carte trop chère", () => {
    let g = newTestGame(2);
    let kami: string;
    [g, kami] = put(g, "p1", real("Hundred-Talon Kami"));
    g = structuredClone(g);
    const make = (name: string, typeLine: string, manaValue: number) => {
      const id = g.players.p1!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...fakeCard(name, { typeLine, manaValue }), id: g.cards[id]!.cardId };
      g.players.p1!.zones.hand.splice(0, 1);
      g.players.p1!.zones.graveyard.push(id);
      g.cards[id]!.zone = "graveyard";
      return id;
    };
    const spirit = make("Petit Esprit", "Creature — Spirit", 3);
    const bigSpirit = make("Gros Esprit", "Creature — Spirit", 5);
    const bear = make("Ours", "Creature — Bear", 2);
    g = act(g, "p1", { type: "moveCard", cardId: kami, to: "graveyard", force: true });
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability)!;
    // Ni l'Esprit de valeur de mana 5 ni l'Ours ne sont des cibles légales (702.46a : Esprit de valeur 4 ou moins).
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: trigger.instanceId, targets: [{ kind: "card", id: bigSpirit }] })).toBeTruthy();
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: trigger.instanceId, targets: [{ kind: "card", id: bear }] })).toBeTruthy();
    g = act(g, "p1", { type: "chooseTargets", cardId: trigger.instanceId, targets: [{ kind: "card", id: spirit }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: true });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand).toContain(spirit);
    expect(g.players.p1!.zones.graveyard).toContain(bigSpirit);
  });
});

describe("Écho (702.30)", () => {
  it("à l'entretien suivant, il faut payer le coût d'écho ou sacrifier ; ensuite plus rien", () => {
    let g = newTestGame(2);
    let jaguar: string;
    [g, jaguar] = put(g, "p1", real("Pouncing Jaguar"));
    expect(g.cards[jaguar]!.echoDue).toBe(true);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    // Entretien de p1 : la capacité attend la réponse de p1.
    g = resolveAll(g);
    const ability = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(ability).toBeTruthy();
    g = mana(g, "p1", { G: 1 });
    g = act(g, "p1", { type: "decideOptional", cardId: ability!.instanceId, accept: true });
    g = resolveAll(g);
    expect(g.cards[jaguar]!.zone).toBe("battlefield");
    expect(g.cards[jaguar]!.echoDue).toBeUndefined();
    // Tour suivant : plus de déclenchement.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    expect(g.stack.length).toBe(0);
    expect(g.cards[jaguar]!.zone).toBe("battlefield");
  });
  it("sans payer, le permanent est sacrifié", () => {
    let g = newTestGame(2);
    let jaguar: string;
    [g, jaguar] = put(g, "p1", real("Pouncing Jaguar"));
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    const ability = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    g = act(g, "p1", { type: "decideOptional", cardId: ability!.instanceId, accept: false });
    g = resolveAll(g);
    expect(g.cards[jaguar]!.zone).toBe("graveyard");
  });
});

describe("Storm (702.40)", () => {
  it("une copie par sort lancé avant, tous joueurs confondus", () => {
    let g = newTestGame(2);
    let a: string, b: string, storm: string;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, a] = inHand(g, "p1", fakeCard("Test Sort A", { typeLine: "Sorcery", manaCost: "", oracleText: "You gain 1 life." }), 0);
    g = act(g, "p1", { type: "castSpell", cardId: a });
    g = resolveAll(g);
    [g, b] = inHand(g, "p1", fakeCard("Test Sort B", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." }), 0);
    g = act(g, "p1", { type: "castSpell", cardId: b });
    g = resolveAll(g);
    [g, storm] = inHand(g, "p1", real("Grapeshot"), 0);
    g = mana(g, "p1", { R: 1, C: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: storm, targets: [{ kind: "player", id: "p2" }] } as GameAction);
    expect(g.cards[storm]!.stormCount).toBe(2);
    g = resolveAll(g, 200);
    // 702.40a : on peut choisir de nouvelles cibles pour chaque copie (ici, on garde la même).
    const copies = g.stack.map((id) => g.cards[id]!).filter((c) => c.spellCopy);
    expect(copies.length).toBe(2);
    for (const copy of copies) g = act(g, "p1", { type: "chooseTargets", cardId: copy.instanceId, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g, 200);
    // Le sort et ses 2 copies infligent 1 blessure chacun.
    expect(g.players.p2!.life).toBe(37);
  });
});
void refuse;
