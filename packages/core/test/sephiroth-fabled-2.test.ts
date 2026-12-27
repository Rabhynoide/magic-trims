import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { parseWard } from "../src/triggers.js";
import { protectedFromObject } from "../src/combat.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";
import { abilityIndex } from "./delina-helpers.js";
import deck from "./sephiroth-fabled-2-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const erreur = (g: GameState, actorId: string, action: GameAction): string => {
  const r = applyAction(g, { actorId, action });
  return r.ok ? "" : r.error;
};

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: CardData["faces"] };

/** Une carte du deck Sephiroth, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: c.faces.map((f) => ({ ...f, manaCost: f.manaCost ?? "" })) } : {}),
    ...extra,
  });
}

/** Met la carte (donnée) dans la main, puis dans la zone voulue (sans mal d'invocation). */
function poser(g: GameState, playerId: string, card: CardData, zone: "battlefield" | "graveyard" | "hand" = "battlefield", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  if (zone !== "hand") {
    g = act(g, playerId, { type: "moveCard", cardId: id, to: zone, force: true });
    delete g.cards[id]!.summoningSick;
  }
  return [g, id];
}

/** Passe la priorité jusqu'à la pile vide ou une décision à prendre. */
function resoudre(g: GameState, max = 60): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  g = structuredClone(g);
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g.players[playerId]!.manaPool[m as "B"] = (g.players[playerId]!.manaPool[m as "B"] ?? 0) + 1;
  return g;
}

const debut = () => act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
const ours = (nom = "Ours", extra: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", ...extra });

const LISTE = deck as OracleCard[];

describe("Deck Sephiroth (2e liste) : lecture", () => {
  it("les cartes restantes du deck sont gérées à 100 %", () => {
    for (const c of LISTE) {
      const r = cardSupport(c as never);
      expect({ nom: c.name, unknown: r.unknown }).toEqual({ nom: c.name, unknown: [] });
      expect(r.level, c.name).toBe("full");
    }
  });
});

describe("Endrek Sahr : déclencheur d'état à sept Thrulls", () => {
  const thrull = (n: number) => fakeCard(`Thrull ${n}`, { typeLine: "Creature — Thrull", manaCost: "", power: "1", toughness: "1" });

  it("est sacrifié dès que son contrôleur contrôle sept Thrulls (Endrek n'en est pas un)", () => {
    let g = debut();
    let endrek: string;
    [g, endrek] = poser(g, "p1", real("Endrek Sahr, Master Breeder"));
    g = resoudre(g);
    expect(g.cards[endrek]!.zone).toBe("battlefield");
    for (let i = 0; i < 6; i++) [g] = poser(g, "p1", thrull(i), "battlefield", 0);
    g = resoudre(g);
    expect(g.cards[endrek]!.zone).toBe("battlefield");
    g = structuredClone(g);
    const idPioche = g.players["p1"]!.zones.library.shift()!;
    g.players["p1"]!.zones.hand.push(idPioche);
    g.cards[idPioche]!.zone = "hand";
    [g] = poser(g, "p1", thrull(6), "battlefield", 0);
    g = resoudre(g);
    expect(g.cards[endrek]!.zone).toBe("graveyard");
  });
});

describe("Gisa, the Hellraiser : Ward—{2}, Pay 2 life", () => {
  it("lit le coût composé (mana et points de vie)", () => {
    expect(parseWard("Ward—{2}, Pay 2 life.")).toMatchObject({ payer: "event", mana: "{2}", life: 2 });
  });

  const ECLAIR = fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Éclair deals 3 damage to any target." });
  function cible(): { g: GameState; gisa: string; bolt: string; ward: string } {
    let g = debut();
    let gisa: string, bolt: string;
    [g, gisa] = poser(g, "p2", real("Gisa, the Hellraiser"));
    [g, bolt] = poser(g, "p1", ECLAIR, "hand", 0);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: gisa }] });
    return { g, gisa, bolt, ward: g.stack[g.stack.length - 1]! };
  }
  const passer = (g: GameState) => act(act(g, g.priority!.playerId, { type: "passPriority" }), g.priority ? "p2" : "p1", { type: "passPriority" });

  it("sans payer, le sort est contré", () => {
    let { g, gisa, bolt, ward } = cible();
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[ward]!.ability!.awaitingDecision).toBe(true);
    g = act(g, "p1", { type: "decideOptional", cardId: ward, accept: false });
    g = resoudre(g);
    expect(g.cards[bolt]!.zone).toBe("graveyard");
    expect(g.cards[gisa]!.damage ?? 0).toBe(0);
  });

  it("en payant {2} et 2 PV, le sort résout", () => {
    let { g, gisa, ward } = cible();
    g = mana(g, "p1", "BB");
    const pv = g.players["p1"]!.life;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "decideOptional", cardId: ward, accept: true });
    g = resoudre(g);
    expect(g.players["p1"]!.life).toBe(pv - 2);
    expect(g.cards[gisa]!.damage ?? 0).toBe(3);
  });

  it("sans le mana, le coût composé est refusé", () => {
    let { g, ward } = cible();
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(erreur(g, "p1", { type: "decideOptional", cardId: ward, accept: true })).not.toBe("");
    void passer;
  });
});

/** Résout la pile jusqu'à une question de résolution (nombre de PV à payer). */
function jusquAuChoix(g: GameState): GameState {
  for (let i = 0; i < 20 && !g.replacementChoice && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

describe("Plague of Vermin : PV payés à tour de rôle, un Rat par PV", () => {
  function lancer(): { g: GameState } {
    let g = debut();
    let plague: string;
    [g, plague] = poser(g, "p1", real("Plague of Vermin"), "hand", 0);
    g = mana(g, "p1", "BBBBBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: plague, targets: [] });
    return { g };
  }
  const rats = (g: GameState, pid: string) => g.players[pid]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && /Rat/.test(g.cardData[g.cards[id]!.cardId]?.name ?? "")).length;

  it("personne ne paie : aucun jeton", () => {
    let { g } = lancer();
    g = jusquAuChoix(g);
    for (let i = 0; i < 12 && g.replacementChoice; i++) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: "0" });
    expect(rats(g, "p1") + rats(g, "p2")).toBe(0);
  });

  it("chaque joueur reçoit autant de Rats que de PV payés, et le tour de table recommence tant que quelqu'un paie", () => {
    let { g } = lancer();
    g = jusquAuChoix(g);
    const vie1 = g.players["p1"]!.life;
    const vie2 = g.players["p2"]!.life;
    // Tour 1 : p1 paie 2, p2 paie 1 ; tour 2 : personne.
    const reponses = ["2", "1", "0", "0"];
    for (const r of reponses) {
      expect(g.replacementChoice).toBeTruthy();
      g = act(g, g.replacementChoice!.playerId, { type: "chooseReplacement", optionId: r });
    }
    g = resoudre(g);
    expect(g.replacementChoice).toBeUndefined();
    expect(rats(g, "p1")).toBe(2);
    expect(rats(g, "p2")).toBe(1);
    expect(g.players["p1"]!.life).toBe(vie1 - 2);
    expect(g.players["p2"]!.life).toBe(vie2 - 1);
  });
});
