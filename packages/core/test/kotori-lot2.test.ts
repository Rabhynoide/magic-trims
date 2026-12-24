import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./kotori-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function fails(g: GameState, actorId: string, action: GameAction): string {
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
let fresh = 0;
/** Les cartes du jeu de test partagent leurs données : chaque carte modifiée reçoit les siennes. */
function setData(g: GameState, id: string, card: CardData): void {
  const dataId = `test-${++fresh}`;
  g.cardData[dataId] = { ...card, id: dataId };
  g.cards[id]!.cardId = dataId;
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
const choosing = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const rock = (name = "Caillou", mv = 1) => fakeCard(name, { typeLine: "Artifact", manaCost: `{${mv}}`, manaValue: mv });
const bear = (name = "Ours", p = "2", t = "2") => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: p, toughness: t });


describe("Mirrodin Besieged", () => {
  const BESIEGED = () => real("Mirrodin Besieged");

  it("est lue en entier, avec un choix nommé à l'arrivée", () => {
    expect(cardSupport(BESIEGED()).level).toBe("full");
  });

  it("Mirran : chaque artefact lancé crée un Myr ; refuse un choix hors liste", () => {
    let g = toMain(newTestGame(2));
    let ench: string, art: string;
    [g, ench] = inHand(g, "p1", BESIEGED());
    [g, art] = inHand(g, "p1", rock("Bibelot", 1), 1);
    // Réserve exacte : pas de question sur le mana à dépenser (601.2h) avant le refus.
    g = mana(g, "p1", "UCC");
    expect(fails(g, "p1", { type: "castSpell", cardId: ench, chosenType: "Dragon" })).toMatch(/Mirran ou Phyrexian/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ench, chosenType: "mirran" }));
    expect(g.cards[ench]!.chosenType).toBe("Mirran");
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: art }));
    const myr = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(myr).toHaveLength(1);
  });

  it("Phyrexian : pas de Myr ; à la fin du tour, filtrer, et perdre à 15 artefacts au cimetière (après la défausse)", () => {
    for (const [artifacts, loses] of [[13, false], [14, true]] as const) {
      let g = toMain(newTestGame(2));
      let ench: string, art: string;
      [g, ench] = inHand(g, "p1", BESIEGED());
      g = mana(g, "p1", "UUUCC");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ench, chosenType: "Phyrexian" }));
      [g, art] = inHand(g, "p1", rock("Bibelot", 1), 1);
      g = mana(g, "p1", "C");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: art }));
      expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(0);
      g = structuredClone(g);
      // Les cartes du jeu de test sont des artefacts : la carte filtrée compte aussi, d'où 13 et 14 plutôt que 14 et 15.
      // Des artefacts au cimetière : on y envoie des cartes de la bibliothèque.
      for (let n = 0; n < artifacts; n++) {
        const id = g.players.p1!.zones.library[n]!;
        // Les cartes du jeu de test partagent leurs données : celle-ci reçoit les siennes.
        setData(g, id, rock(`Ferraille ${n}`));
        g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
      }
      g = act(g, "p1", { type: "nextStep", to: "end" });
      for (let i = 0; i < 10 && g.stack.length > 0; i++) {
        const top = g.cards[g.stack.at(-1)!]!;
        if (top.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: top.instanceId, targets: [{ kind: "player", id: "p2" }] } as GameAction);
        const ch = choosing(g);
        if (ch) g = act(g, "p1", { type: "chooseCards", cardId: ch.instanceId, cardIds: [g.players.p1!.zones.hand[0]!] });
        g = resolveAll(g);
      }
      expect(g.players.p2!.hasConceded || g.players.p2!.lostReason !== undefined).toBe(loses);
    }
  });
});

describe("Emblème de Tezzeret", () => {
  it("−6 : l'emblème fait piocher chaque fois qu'un artefact que l'on contrôle devient engagé", () => {
    const tez = real("Tezzeret, Betrayer of Flesh");
    expect(cardSupport(tez).unknown.some((u) => /emblem/i.test(u))).toBe(false);
    let g = toMain(newTestGame(2));
    let t: string, r: string, other: string;
    [g, t] = put(g, "p1", tez);
    g.cards[t]!.counters = { "loyalty": 6 };
    [g, r] = put(g, "p1", fakeCard("Mana Rock", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, oracleText: "{T}: Add {C}." }), 1);
    [g, other] = put(g, "p2", fakeCard("Rock adverse", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, oracleText: "{T}: Add {C}." }));
    const minus6 = 2;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: t, index: minus6 }));
    const emblems = g.players.p1!.zones.command.filter((id) => g.cardData[g.cards[id]!.cardId]!.typeLine === "Emblem");
    expect(emblems).toHaveLength(1);
    const before = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "tapForMana", cardId: r }));
    void other;
    expect(g.players.p1!.zones.hand.length).toBe(before + 1);
  });
});

/** Fait résoudre la pile : la décision « may » reçoit `accept`, les priorités passent. */
function drive(g: GameState, accept: boolean): GameState {
  for (let i = 0; i < 12 && g.stack.length > 0; i++) {
    const t = g.cards[g.stack.at(-1)!]!;
    if (t.ability?.awaitingDecision) g = act(g, t.controllerId, { type: "decideOptional", cardId: t.instanceId, accept });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

describe("Cosima : le voyage", () => {
  const FRONT = () =>
    fakeCard("Cosima, God of the Voyage", {
      typeLine: "Legendary Creature — God",
      manaCost: "{2}{U}",
      manaValue: 3,
      power: "2",
      toughness: "2",
      oracleText:
        'At the beginning of your upkeep, you may exile Cosima. If you do, it gains "Whenever a land you control enters, if Cosima is exiled, you may put a voyage counter on it. If you don\'t, return Cosima to the battlefield with X +1/+1 counters on it and draw X cards, where X is the number of voyage counters on it."',
    });

  it("est lue en entier", () => {
    expect(cardSupport(FRONT()).level).toBe("full");
  });

  it("s'exile à l'entretien, gagne un marqueur par terrain accepté, puis revient avec X marqueurs +1/+1 et X cartes", () => {
    let g = newTestGame(2);
    let cosima: string;
    [g, cosima] = put(g, "p1", FRONT());
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    // Entretien de p1 : la capacité attend la décision.
    expect(g.stack.length).toBe(1);
    g = drive(g, true);
    expect(g.cards[cosima]!.zone).toBe("exile");
    expect(g.cards[cosima]!.voyage).toBe(0);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    // Deux terrains : on garde le voyage (un marqueur chacun).
    for (let n = 0; n < 2; n++) {
      let land: string;
      [g, land] = inHand(g, "p1", fakeCard(`Terrain ${n}`, { typeLine: "Basic Land — Island", manaValue: 0 }), n);
      g.players.p1!.landsPlayed = 0;
      g = act(g, "p1", { type: "playLand", cardId: land });
      g = drive(g, true);
    }
    expect(g.cards[cosima]!.zone).toBe("exile");
    expect(g.cards[cosima]!.voyage).toBe(2);
    // Troisième terrain : on refuse, Cosima revient avec 2 marqueurs et son contrôleur pioche 2 cartes.
    g.players.p1!.landsPlayed = 0;
    let land3: string;
    [g, land3] = inHand(g, "p1", fakeCard("Terrain 3", { typeLine: "Basic Land — Island", manaValue: 0 }), 0);
    const handBefore = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "playLand", cardId: land3 });
    g = drive(g, false);
    expect(g.cards[cosima]!.zone).toBe("battlefield");
    expect(g.cards[cosima]!.counters["+1/+1"]).toBe(2);
    expect(g.players.p1!.zones.hand.length).toBe(handBefore - 1 + 2);
    expect(g.cards[cosima]!.voyage).toBeUndefined();
  });
});
