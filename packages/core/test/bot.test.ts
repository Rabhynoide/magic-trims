import { describe, expect, it } from "vitest";
import { applyAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { createGame } from "../src/setup.js";
import type { CardData, GameState } from "../src/types.js";
import type { ResolvedDeck } from "../src/deck/resolve.js";
import { fakeCard, newTestGame, keepAllHands } from "./helpers.js";

/** Un deck jouable : 40 forêts et des créatures de 1 à 4 manas. */
function greenDeck(prefix: string): ResolvedDeck {
  const forest = fakeCard(`${prefix} Forest`, {
    typeLine: "Basic Land — Forest",
    oracleText: "({T}: Add {G}.)",
    manaCost: "",
    manaValue: 0,
  });
  const creatures: CardData[] = Array.from({ length: 59 }, (_, i) => {
    const mv = 1 + (i % 4);
    return fakeCard(`${prefix} Beast ${i}`, {
      typeLine: "Creature — Beast",
      manaCost: `{${mv - 1}}{G}`.replace("{0}", ""),
      manaValue: mv,
      power: String(mv),
      toughness: String(mv),
      keywords: i % 7 === 0 ? ["Flying"] : [],
    });
  });
  return {
    commanders: [
      fakeCard(`${prefix} Commander`, {
        typeLine: "Legendary Creature — Elf",
        manaCost: "{2}{G}",
        manaValue: 3,
        power: "3",
        toughness: "3",
      }),
    ],
    cards: [{ card: forest, quantity: 40 }, ...creatures.map((card) => ({ card, quantity: 1 }))],
  };
}

function botGame(): GameState {
  return keepAllHands(createGame({
    id: "bots",
    seed: 7,
    mode: "duel",
    randomTurnOrder: false,
    players: [
      { id: "b1", name: "Bot 1", deck: greenDeck("A"), priorityStops: [] },
      { id: "b2", name: "Bot 2", deck: greenDeck("B"), priorityStops: [] },
    ],
  }));
}

/** Fait jouer les bots jusqu'à ce que plus aucun n'ait d'action, ou `max` actions. */
function run(g: GameState, bots: string[], max: number, until?: (g: GameState) => boolean): { g: GameState; actions: number } {
  let actions = 0;
  for (; actions < max && !until?.(g); actions++) {
    let acted = false;
    for (const id of bots) {
      const action = chooseBotAction(g, id);
      if (!action) continue;
      const r = applyAction(g, { actorId: id, action });
      if (!r.ok) throw new Error(`${id} : action refusée ${JSON.stringify(action)} : ${r.error}`);
      g = r.state;
      acted = true;
      break;
    }
    if (!acted) break;
  }
  return { g, actions };
}

describe("Bot", () => {
  it("deux bots jouent une partie sans se bloquer", { timeout: 30000 }, () => {
    const { g } = run(botGame(), ["b1", "b2"], 3000, (s) => s.turn.number > 10);
    // La partie avance : plusieurs tours, des terrains et des créatures en jeu, des points de vie perdus.
    expect(g.turn.number).toBeGreaterThan(8);
    const lands = g.players.b1!.zones.battlefield.filter((id) => /Forest/.test(g.cardData[g.cards[id]!.cardId]!.name));
    expect(lands.length).toBeGreaterThan(3);
    expect(g.players.b1!.life + g.players.b2!.life).toBeLessThan(40);
  });

  it("attend son tour, et passe la priorité sur les sorts adverses", () => {
    let g = botGame();
    expect(chooseBotAction(g, "b2")).toBeNull();
    g = run(g, ["b1", "b2"], 100, (s) => s.turn.activePlayerId === "b2").g;
    // Le bot 1 a joué un terrain et fini son tour : c'est au joueur 2.
    expect(g.turn.activePlayerId).toBe("b2");
    expect(g.players.b1!.zones.battlefield.length).toBeGreaterThan(0);
  });

  it("bloque une attaque mortelle", () => {
    let g = botGame();
    g = structuredClone(g);
    // Le bot 2 n'a plus que 3 PV et une créature ; le bot 1 attaque avec une 4/4.
    g.players.b2!.life = 3;
    const put = (owner: string, name: string, p: string) => {
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = fakeCard(name, { typeLine: "Creature — Beast", power: p, toughness: p });
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const big = put("b1", "Big", "4");
    const small = put("b2", "Small", "1");
    const step = (actor: string, action: Parameters<typeof applyAction>[1]["action"]) => {
      const r = applyAction(g, { actorId: actor, action });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
    };
    step("b1", { type: "nextStep", to: "declareAttackers" });
    step("b1", { type: "declareAttackers", attackers: [{ cardId: big, defender: "b2" }] });
    step("b1", { type: "nextStep" });
    expect(chooseBotAction(g, "b2")).toEqual({ type: "declareBlockers", blocks: [{ cardId: small, attackerId: big }] });
  });
});

describe("Bot au nettoyage", () => {
  it("défausse ses cartes les plus chères jusqu'à 7, puis le tour passe", () => {
    let g = newTestGame(2);
    const r0 = applyAction(g, { actorId: "p1", action: { type: "moveTopOfLibrary", count: 2, to: "hand" } });
    if (!r0.ok) throw new Error(r0.error);
    g = r0.state;
    const r1 = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "cleanup" } });
    if (!r1.ok) throw new Error(r1.error);
    g = r1.state;
    const action = chooseBotAction(g, "p1");
    expect(action?.type).toBe("discardToHandSize");
    const r2 = applyAction(g, { actorId: "p1", action: action! });
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.state.players.p1!.zones.hand).toHaveLength(7);
    expect(r2.state.turn.activePlayerId).toBe("p2");
  });
});

describe("Bot face à une taxe d'attaque", () => {
  it("n'attaque pas quand il ne peut pas payer {2} par attaquant (Propaganda) au lieu de se figer", () => {
    let g = newTestGame(2);
    const tax = fakeCard("Propaganda", {
      typeLine: "Enchantment",
      manaCost: "{2}{U}",
      oracleText: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.",
    });
    const put = (owner: string, card: CardData): string => {
      g = structuredClone(g);
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const bear = put("p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }));
    put("p2", tax);
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!r.ok) throw new Error(r.error);
    g = r.state;
    // Aucun mana pour la taxe : le bot ne propose pas l'attaque refusée, il déclare zéro attaquant.
    const action = chooseBotAction(g, "p1");
    expect(action).toEqual({ type: "declareAttackers", attackers: [] });
    const done = applyAction(g, { actorId: "p1", action: action! });
    expect(done.ok).toBe(true);
    expect(bear).toBeTruthy();
  });
});

describe("Bot : mana gardé pour la taxe d'attaque (#456)", () => {
  // p1 a un Ours prêt, deux forêts et une créature à {1}{G} en main ; p2 a Propaganda (ou rien).
  function setup(withTax: boolean) {
    let g = newTestGame(2);
    const put = (owner: string, card: CardData): string => {
      g = structuredClone(g);
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const forest = () => fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0 });
    const bear = put("p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }));
    put("p1", forest());
    put("p1", forest());
    if (withTax) put("p2", fakeCard("Propaganda", {
      typeLine: "Enchantment",
      manaCost: "{2}{U}",
      oracleText: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.",
    }));
    g = structuredClone(g);
    // Une seule carte en main : une créature à {1}{G} (le bot la lancerait avant le combat sans taxe).
    const p1 = g.players.p1!;
    const spell = p1.zones.hand[0]!;
    g.cardData[g.cards[spell]!.cardId] = { ...fakeCard("Loup", { typeLine: "Creature — Wolf", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2" }), id: g.cards[spell]!.cardId };
    for (const id of p1.zones.hand.slice(1)) { p1.zones.hand = p1.zones.hand.filter((h) => h !== id); p1.zones.library.push(id); g.cards[id]!.zone = "library"; }
    p1.landsPlayed = 1;
    g.turn.step = "main1";
    return { g, bear, spell };
  }

  it("Propaganda chez l'adversaire : pas de sort avant le combat, il attaque en payant la taxe", () => {
    const { g, bear } = setup(true);
    const action = chooseBotAction(g, "p1")!;
    expect(action).toEqual({ type: "nextStep", to: "declareAttackers" });
    const r = applyAction(g, { actorId: "p1", action });
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
    const attack = chooseBotAction(r.ok ? r.state : g, "p1")!;
    expect(attack).toEqual({ type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    const done = applyAction(r.ok ? r.state : g, { actorId: "p1", action: attack });
    expect(done.ok, done.ok ? "" : done.error).toBe(true);
  });

  it("sans taxe : il lance toujours sa créature avant le combat", () => {
    const { g, spell } = setup(false);
    expect(chooseBotAction(g, "p1")).toMatchObject({ type: "castSpell", cardId: spell });
  });
});

describe("Bot et obligations d'attaque (508.1d)", () => {
  function setup(extra: (put: (owner: string, card: CardData) => string) => void) {
    let g = newTestGame(3);
    const put = (owner: string, card: CardData): string => {
      g = structuredClone(g);
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const bear = put("p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }));
    extra(put);
    g.cards[bear]!.goadedBy = ["p2"];
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!r.ok) throw new Error(r.error);
    return { g: r.state, bear };
  }
  const tax = (): CardData => fakeCard("Propaganda", {
    typeLine: "Enchantment",
    manaCost: "{2}{U}",
    oracleText: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.",
  });

  it("provoquée : attaque le joueur sans taxe (p3) plutôt que de proposer une attaque refusée", () => {
    const { g, bear } = setup((put) => { put("p2", tax()); });
    const action = chooseBotAction(g, "p1")!;
    const done = applyAction(g, { actorId: "p1", action });
    expect(done.ok, done.ok ? "" : done.error).toBe(true);
    expect(action).toEqual({ type: "declareAttackers", attackers: [{ cardId: bear, defender: "p3" }] });
  });

  it("provoquée, tous les adversaires taxent et rien à payer : le bot déclare zéro attaquant et le moteur l'accepte", () => {
    const { g } = setup((put) => { put("p2", tax()); put("p3", tax()); });
    const action = chooseBotAction(g, "p1")!;
    const done = applyAction(g, { actorId: "p1", action });
    expect(done.ok, done.ok ? "" : done.error).toBe(true);
  });

  it("Gideon Jura : le bot attaque le planeswalker désigné au lieu de proposer une attaque refusée", () => {
    const { g, bear } = setup((put) => {
      const pw = put("p2", fakeCard("Gideon", { typeLine: "Legendary Planeswalker — Gideon", manaCost: "{2}{W}{W}", loyalty: "6" } as Partial<CardData>));
      void pw;
    });
    const pwId = Object.values(g.cards).find((c) => c.zone === "battlefield" && c.controllerId === "p2")!.instanceId;
    g.cards[bear]!.goadedBy = [];
    g.forcedAttacks = [{ playerId: "p1", permanentId: pwId, created: 0, turn: g.turn.number }];
    const action = chooseBotAction(g, "p1")!;
    const done = applyAction(g, { actorId: "p1", action });
    expect(done.ok, done.ok ? "" : done.error).toBe(true);
    expect(action).toEqual({ type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2", permanent: pwId }] });
  });

  it("une capacité à ordonner et une légende à choisir en même temps : le bot ordonne d'abord", () => {
    const g = newTestGame(2);
    g.legendChoices = [{ playerId: "p1", ids: ["a", "b"] }] as GameState["legendChoices"];
    g.triggerOrder = [{ playerId: "p1", ids: ["x", "y"] }] as GameState["triggerOrder"];
    expect(chooseBotAction(g, "p1")).toEqual({ type: "orderTriggers", ids: ["x", "y"] });
  });

  it("deux créatures provoquées mais une seule peut attaquer : le bot en déclare une et le moteur l'accepte", () => {
    let g = keepAllHands(newTestGame(3));
    const put = (owner: string, card: CardData): string => {
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const a = put("p1", fakeCard("Ours A", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }));
    const b = put("p1", fakeCard("Ours B", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }));
    put("p2", fakeCard("Silent Arbiter", { typeLine: "Artifact Creature — Construct", manaCost: "{4}", power: "1", toughness: "5", oracleText: "No more than one creature can attack each combat.\nNo more than one creature can block each combat." }));
    g.cards[a]!.goadedBy = ["p2"];
    g.cards[b]!.goadedBy = ["p2"];
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!r.ok) throw new Error(r.error);
    const action = chooseBotAction(r.state, "p1")!;
    const done = applyAction(r.state, { actorId: "p1", action });
    expect(done.ok, done.ok ? "" : done.error).toBe(true);
    expect(action.type === "declareAttackers" && action.attackers.length).toBe(1);
  });

  it("une seule créature peut attaquer, une obligée d'attaquer Gideon et une provoquée : le bot déclare l'attaque qui respecte le plus d'obligations (#570)", () => {
    let g = keepAllHands(newTestGame(3));
    const put = (owner: string, card: CardData): string => {
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const kobold = put("p1", fakeCard("Kobold", { typeLine: "Creature — Kobold", manaCost: "{0}", power: "0", toughness: "1" }));
    const ours = put("p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }));
    const gideon = put("p2", fakeCard("Gideon", { typeLine: "Legendary Planeswalker — Gideon", manaCost: "{3}{W}{W}", loyalty: "6" } as Partial<CardData>));
    put("p3", fakeCard("Silent Arbiter", { typeLine: "Artifact Creature — Construct", manaCost: "{4}", power: "1", toughness: "5", oracleText: "No more than one creature can attack each combat.\nNo more than one creature can block each combat." }));
    g.cards[ours]!.goadedBy = ["p3"];
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!r.ok) throw new Error(r.error);
    const s = r.state;
    s.forcedAttacks = [{ playerId: "p1", permanentId: gideon, created: 0, turn: s.turn.number, creatureId: kobold }];
    const declare = (attackers: { cardId: string; defender: string; permanent?: string }[]) => applyAction(s, { actorId: "p1", action: { type: "declareAttackers", attackers } });
    // La provoquée qui attaque un autre joueur que son provocateur respecte deux obligations (701.15b), le kobold sur Gideon une seule.
    expect(declare([{ cardId: kobold, defender: "p2", permanent: gideon }]).ok).toBe(false);
    expect(declare([{ cardId: ours, defender: "p3" }]).ok).toBe(false);
    expect(declare([]).ok).toBe(false);
    const best = declare([{ cardId: ours, defender: "p2" }]);
    expect(best.ok, best.ok ? "" : best.error).toBe(true);
    const action = chooseBotAction(s, "p1")!;
    const done = applyAction(s, { actorId: "p1", action });
    expect(done.ok, done.ok ? "" : done.error).toBe(true);
    expect(action).toEqual({ type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
  });

  it("une seule créature peut attaquer et seul le kobold est obligé d'attaquer Gideon : il l'attaque, même sans force (#570)", () => {
    let g = keepAllHands(newTestGame(3));
    const put = (owner: string, card: CardData): string => {
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const kobold = put("p1", fakeCard("Kobold", { typeLine: "Creature — Kobold", manaCost: "{0}", power: "0", toughness: "1" }));
    put("p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "4", toughness: "4" }));
    const gideon = put("p2", fakeCard("Gideon", { typeLine: "Legendary Planeswalker — Gideon", manaCost: "{3}{W}{W}", loyalty: "6" } as Partial<CardData>));
    put("p3", fakeCard("Silent Arbiter", { typeLine: "Artifact Creature — Construct", manaCost: "{4}", power: "1", toughness: "5", oracleText: "No more than one creature can attack each combat.\nNo more than one creature can block each combat." }));
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!r.ok) throw new Error(r.error);
    const s = r.state;
    s.forcedAttacks = [{ playerId: "p1", permanentId: gideon, created: 0, turn: s.turn.number, creatureId: kobold }];
    const action = chooseBotAction(s, "p1")!;
    const done = applyAction(s, { actorId: "p1", action });
    expect(done.ok, done.ok ? "" : done.error).toBe(true);
    expect(action).toEqual({ type: "declareAttackers", attackers: [{ cardId: kobold, defender: "p2", permanent: gideon }] });
  });

  it("provoquées par p2 et p3 limité à une créature : le moteur accepte la meilleure répartition et le bot la déclare", () => {
    let g = keepAllHands(newTestGame(3));
    const put = (owner: string, card: CardData): string => {
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const bear = (n: string) => fakeCard(n, { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" });
    const a = put("p1", bear("Ours A"));
    const b = put("p1", bear("Ours B"));
    put("p3", fakeCard("Judoon", { typeLine: "Creature — Judoon", manaCost: "{3}", power: "1", toughness: "1", oracleText: "No more than one creature can attack you each combat." }));
    g.cards[a]!.goadedBy = ["p2"];
    g.cards[b]!.goadedBy = ["p2"];
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!r.ok) throw new Error(r.error);
    // Les deux vers p2 (le provocateur) alors que p3 est attaquable : refusé ; une vers p3 et l'autre vers p2 : la meilleure répartition possible.
    const both = applyAction(r.state, { actorId: "p1", action: { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p2" }] } });
    expect(both.ok).toBe(false);
    const split = applyAction(r.state, { actorId: "p1", action: { type: "declareAttackers", attackers: [{ cardId: a, defender: "p3" }, { cardId: b, defender: "p2" }] } });
    expect(split.ok, split.ok ? "" : split.error).toBe(true);
    const action = chooseBotAction(r.state, "p1")!;
    expect(action.type === "declareAttackers" && action.attackers.length).toBe(2);
    const done = applyAction(r.state, { actorId: "p1", action });
    expect(done.ok, done.ok ? "" : done.error).toBe(true);
  });

  it("passPriority refusé pendant le choix d'un autre joueur : le message nomme celui qui doit choisir", () => {
    let g = keepAllHands(newTestGame(3));
    const spell = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[spell]!.cardId] = { ...fakeCard("Sort", { typeLine: "Sorcery", manaCost: "{1}" }), id: g.cards[spell]!.cardId };
    g = structuredClone(g);
    g.cards[spell]!.zone = "stack";
    g.players.p1!.zones.hand = g.players.p1!.zones.hand.filter((id) => id !== spell);
    g.stack.push(spell);
    g.cards[spell]!.cardChoice = { index: 0, options: ["choix:A", "choix:B"], min: 1, max: 1, label: "choix", playerId: "p2" } as never;
    g.priority = { playerId: "p1", passed: [] };
    const r = applyAction(g, { actorId: "p1", action: { type: "passPriority" } });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain(`${g.players.p2!.name} doit d'abord choisir une carte`);
    expect(chooseBotAction(g, "p2")).toMatchObject({ type: "chooseCards" });
  });

  function tezzeretChoice(withArtifact: boolean) {
    let g = keepAllHands(newTestGame(2));
    const [spell, a, b, c] = g.players.p1!.zones.hand;
    const set = (id: string, typeLine: string, manaCost: string) => { const cid = "T" + id; g.cards[id]!.cardId = cid; g.cardData[cid] = { ...fakeCard("X" + id, { typeLine, manaCost, manaValue: Number(/\d+/.exec(manaCost)![0]) }), id: cid }; };
    set(spell!, "Sorcery", "{1}"); set(a!, "Creature", "{1}"); set(b!, "Creature", "{5}"); set(c!, withArtifact ? "Artifact" : "Creature", "{2}");
    g = structuredClone(g);
    g.cards[spell!]!.zone = "stack";
    g.players.p1!.zones.hand = g.players.p1!.zones.hand.filter((id) => id !== spell);
    g.stack.push(spell!);
    g.cards[spell!]!.cardChoice = { index: 0, options: [a!, b!, c!], min: 1, max: 2, label: "défausse", lessIfType: "artifact" } as never;
    g.priority = { playerId: "p1", passed: [] };
    return { g, a: a!, b: b!, c: c! };
  }

  it("Tezzeret : le bot défausse un seul artefact s'il en a un, sinon les deux cartes les plus chères", () => {
    const withArt = tezzeretChoice(true);
    expect(chooseBotAction(withArt.g, "p1")).toMatchObject({ type: "chooseCards", cardIds: [withArt.c] });
    const without = tezzeretChoice(false);
    const act = chooseBotAction(without.g, "p1");
    expect(act).toMatchObject({ type: "chooseCards" });
    expect(act && "cardIds" in act && [...act.cardIds].sort()).toEqual([without.b, without.c].sort());
    const r = applyAction(without.g, { actorId: "p1", action: act! });
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
  });

  it("lancer proposé au bot pendant que l'ordre des déclencheurs d'un autre attend : le lancer d'abord, personne ne reste bloqué (603.3, #626)", () => {
    const g = structuredClone(keepAllHands(newTestGame(2)));
    const spell = g.players.p1!.zones.hand[0]!;
    g.pendingCast = { cardId: spell, playerId: "p1", declined: "bottom" } as never;
    g.triggerOrder = [{ playerId: "p2", ids: [] }];
    expect(chooseBotAction(g, "p2")).toBeNull();
    const act = chooseBotAction(g, "p1");
    expect(act).toMatchObject({ type: expect.stringMatching(/^(castSpell|declineCast)$/) });
    const r = applyAction(g, { actorId: "p1", action: act! });
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
  });
});

describe("Bot en fin de partie : sortir des impasses (#456)", () => {
  function setup(turn: number) {
    let g = newTestGame(2);
    const put = (owner: string, card: CardData): string => {
      g = structuredClone(g);
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const bear = put("p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }));
    put("p2", fakeCard("Mur", { typeLine: "Creature — Wall", manaCost: "{2}", power: "3", toughness: "3" }));
    g.turn.number = turn;
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!r.ok) throw new Error(r.error);
    return { g: r.state, bear };
  }

  it("début de partie : n'envoie pas sa 2/2 contre une 3/3 qui la tuerait", () => {
    const { g } = setup(5);
    expect(chooseBotAction(g, "p1")).toEqual({ type: "declareAttackers", attackers: [] });
  });

  it("fin de partie : engage sa créature même face à un bloqueur plus fort quand la riposte n'est pas mortelle", () => {
    const { g, bear } = setup(45);
    expect(chooseBotAction(g, "p1")).toEqual({ type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
  });

  it("à trois : si le plus faible est bien gardé, attaque l'adversaire sans bloqueur plutôt que de rester figé", () => {
    let g = newTestGame(3);
    const put = (owner: string, card: CardData): string => {
      g = structuredClone(g);
      const id = g.players[owner]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
      const r = applyAction(g, { actorId: owner, action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const bear = put("p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }));
    put("p2", fakeCard("Mur", { typeLine: "Creature — Wall", manaCost: "{2}", power: "3", toughness: "3" }));
    g.players.p2!.life = 10;
    g.turn.number = 5;
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!r.ok) throw new Error(r.error);
    expect(chooseBotAction(r.state, "p1")).toEqual({ type: "declareAttackers", attackers: [{ cardId: bear, defender: "p3" }] });
  });
});

describe("choix de commandant avant choix de mana (#669, #720)", () => {
  it("le propriétaire du commandant répond d'abord, le bot au mana attend (Culling Ritual avec Ashling) : plus d'interblocage", () => {
    let g = structuredClone(newTestGame(3));
    const cmd = g.players.p1!.zones.command[0]!;
    g.commanderChoices = [{ cardId: cmd, zone: "graveyard", ownerId: "p1" }];
    g.pendingMana = { playerId: "p3", count: 2, allowed: ["B", "G"], sourceName: "Ashling" };
    // Le moteur refuse tout sauf le choix de commandant tant qu'il est en attente.
    expect(chooseBotAction(g, "p3")).toBeNull();
    const a = chooseBotAction(g, "p1")!;
    expect(a).toEqual({ type: "commanderZone", cardId: cmd, accept: true });
    const r = applyAction(g, { actorId: "p1", action: a });
    if (!r.ok) throw new Error(r.error);
    g = r.state;
    expect(chooseBotAction(g, "p3")).toEqual({ type: "chooseMana", mana: ["B", "B"] });
    const m = applyAction(g, { actorId: "p3", action: chooseBotAction(g, "p3")! });
    expect(m.ok).toBe(true);
  });

  it("le même joueur : commandant d'abord, puis mana", () => {
    const g = structuredClone(newTestGame(3));
    const cmd = g.players.p3!.zones.command[0]!;
    g.commanderChoices = [{ cardId: cmd, zone: "graveyard", ownerId: "p3" }];
    g.pendingMana = { playerId: "p3", count: 2, allowed: ["B", "G"], sourceName: "Ashling" };
    expect(chooseBotAction(g, "p3")).toEqual({ type: "commanderZone", cardId: cmd, accept: true });
  });
});

describe("benchmark 1163682609 : interblocages du mana et de la provocation", () => {
  it("mana « any combination » en attente et ordre de capacités en attente (Culling Ritual + Butcher of Malakir) : le mana se choisit d'abord", () => {
    const g = structuredClone(newTestGame(3));
    g.pendingMana = { playerId: "p3", count: 2, allowed: ["B", "G"], sourceName: "Culling Ritual" };
    g.triggerOrder = [{ playerId: "p2", ids: ["a", "b"] }];
    const a = chooseBotAction(g, "p3")!;
    expect(a).toEqual({ type: "chooseMana", mana: ["B", "B"] });
    const r = applyAction(g, { actorId: "p3", action: a });
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
    expect(chooseBotAction(r.ok ? r.state : g, "p2")).toEqual({ type: "orderTriggers", ids: ["a", "b"] });
  });

  it("Ravener et provocation par le même joueur : attaquer le provocateur ou un autre joueur est permis (508.1d), le bot n'est plus bloqué", () => {
    let g = newTestGame(3);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }), id: g.cards[id]!.cardId };
    const m = applyAction(g, { actorId: "p1", action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
    if (!m.ok) throw new Error(m.error);
    g = m.state;
    delete g.cards[id]!.summoningSick;
    g.cards[id]!.goadedBy = ["p2"];
    g.forcedPlayerAttacks = [{ creatureId: id, defender: "p2", turn: g.turn.number }];
    const n = applyAction(g, { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } });
    if (!n.ok) throw new Error(n.error);
    for (const defender of ["p2", "p3"]) {
      const r = applyAction(n.state, { actorId: "p1", action: { type: "declareAttackers", attackers: [{ cardId: id, defender }] } });
      expect(r.ok, r.ok ? "" : r.error).toBe(true);
    }
    const a = chooseBotAction(n.state, "p1")!;
    expect(a.type).toBe("declareAttackers");
    expect((a as { attackers: unknown[] }).attackers).toHaveLength(1);
  });
});
