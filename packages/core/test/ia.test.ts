import { describe, expect, it } from "vitest";
import { tryAction } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { canSee } from "../src/reducer.js";
import { assessPlayers, evaluatePosition, winShares } from "../src/ia/evaluation.js";
import { legalActions } from "../src/ia/coups.js";
import { determinize } from "../src/ia/determinisation.js";
import { chooseEvaluatedAction } from "../src/ia/bot-evalue.js";
import { chooseSearchAction, pickFromStats, searchRoot, type RootStats } from "../src/ia/recherche.js";
import { BOT_LEVELS, chooseLevelAction } from "../src/ia/niveaux.js";
import type { GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, openingTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Remplace la carte du dessus de la main du joueur par `data` et la met sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, owner: string, data: CardData, zone: "battlefield" | "graveyard" | "hand" = "battlefield"): { g: GameState; id: string } {
  g = structuredClone(g);
  const id = g.players[owner]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = data;
  if (zone !== "hand") g = act(g, owner, { type: "moveCard", cardId: id, to: zone, force: true });
  delete g.cards[id]!.summoningSick;
  return { g, id };
}

const bear = (name: string, p = "2", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: p, toughness: p, manaCost: "{1}", manaValue: 1, ...extra });
const forest = (name: string) => fakeCard(name, { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0 });

describe("Évaluation d'une position", () => {
  it("les parts de victoire des joueurs en lice font 1, et un joueur éliminé vaut 0", () => {
    let g = newTestGame(4);
    const shares = winShares(g);
    expect(Object.values(shares).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    // Position symétrique : parts égales.
    for (const v of Object.values(shares)) expect(v).toBeCloseTo(0.25, 2);
    g = structuredClone(g);
    g.players.p2!.life = 0;
    const after = winShares(g);
    expect(after.p2).toBe(0);
    expect(after.p1! + after.p3! + after.p4!).toBeCloseTo(1);
  });

  it("un plateau plus fort, plus de points de vie : une meilleure note ; un adversaire menaçant pèse sur les autres", () => {
    const g0 = newTestGame(3);
    const base = evaluatePosition(g0, "p1");
    const { g } = put(g0, "p1", bear("Grizzly", "4"));
    expect(evaluatePosition(g, "p1")).toBeGreaterThan(base);
    // La créature de p1 menace p2 et p3 : leur note baisse.
    expect(evaluatePosition(g, "p2")).toBeLessThan(evaluatePosition(g0, "p2"));
    expect(assessPlayers(g).p2!.incoming).toBeGreaterThan(0);
    const hurt = structuredClone(g0);
    hurt.players.p1!.life = 10;
    expect(evaluatePosition(hurt, "p1")).toBeLessThan(base);
  });

  it("les blessures de commandant et le poison comptent comme des points de vie perdus", () => {
    const g0 = newTestGame(2);
    const cmd = structuredClone(g0);
    cmd.players.p1!.commanderDamage = { x: 18 };
    expect(assessPlayers(cmd).p1!.effectiveLife).toBeLessThan(10);
    expect(evaluatePosition(cmd, "p1")).toBeLessThan(evaluatePosition(g0, "p1"));
    const poison = structuredClone(g0);
    poison.players.p1!.poison = 8;
    expect(evaluatePosition(poison, "p1")).toBeLessThan(evaluatePosition(g0, "p1"));
  });

  it("ne lit pas le contenu des mains : changer les cartes cachées d'un adversaire ne change pas la note", () => {
    const g0 = newTestGame(2);
    const g = structuredClone(g0);
    for (const id of g.players.p2!.zones.hand) g.cardData[g.cards[id]!.cardId] = bear(`Caché ${id}`, "9");
    expect(evaluatePosition(g, "p1")).toBeCloseTo(evaluatePosition(g0, "p1"), 10);
  });
});

describe("Coups légaux", () => {
  it("main de départ : garder ou faire un mulligan", () => {
    const g = openingTestGame(2);
    const { actions } = legalActions(g, "p1");
    expect(actions).toEqual(expect.arrayContaining([{ type: "keepHand" }, { type: "mulligan" }]));
  });

  it("chaque coup listé est accepté par le moteur ; rien pour un joueur qui n'a pas à agir", () => {
    let { g } = put(newTestGame(2), "p1", bear("Ours"));
    ({ g } = put(g, "p1", forest("Forêt"), "hand"));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    const { actions, complete } = legalActions(g, "p1");
    expect(complete).toBe(true);
    expect(actions.map((a) => a.type)).toEqual(expect.arrayContaining(["playLand", "nextStep"]));
    for (const a of actions) expect(tryAction(g, { actorId: "p1", action: a }).ok).toBe(true);
    expect(legalActions(g, "p2").actions).toEqual([]);
  });

  it("attaques : toutes les combinaisons créatures × joueurs attaquables", () => {
    let { g } = put(newTestGame(3), "p1", bear("Ours A"));
    ({ g } = put(g, "p1", bear("Ours B")));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    const { actions } = legalActions(g, "p1");
    const attacks = actions.filter((a) => a.type === "declareAttackers");
    // Chaque ours : pas d'attaque, p2 ou p3 : 3 × 3.
    expect(attacks).toHaveLength(9);
    expect(attacks).toContainEqual({ type: "declareAttackers", attackers: [] });
  });

  it("blocages : chaque bloqueur sur chaque attaquant, ou aucun", () => {
    let { g, id: attacker } = put(newTestGame(2), "p1", bear("Attaquant", "3"));
    let blockerA: string;
    ({ g, id: blockerA } = put(g, "p2", bear("Bloqueur A")));
    ({ g } = put(g, "p2", bear("Bloqueur B")));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    const blocks = legalActions(g, "p2").actions.filter((a) => a.type === "declareBlockers");
    expect(blocks).toHaveLength(4);
    expect(blocks).toContainEqual({ type: "declareBlockers", blocks: [{ cardId: blockerA, attackerId: attacker }] });
  });

  it("cibles d'une capacité déclenchée : toutes les cartes légales, cimetière compris", () => {
    // « Landfall — … return target creature card from your graveyard to your hand » (Emeria Shepherd).
    let { g } = put(newTestGame(2), "p1", fakeCard("Berger", { typeLine: "Creature — Angel", power: "4", toughness: "4", oracleText: "Landfall — Whenever a land you control enters, you may return target creature card from your graveyard to your hand." }));
    let deadA: string, deadB: string;
    ({ g, id: deadA } = put(g, "p1", bear("Mort A"), "graveyard"));
    ({ g, id: deadB } = put(g, "p1", bear("Mort B"), "graveyard"));
    let land: string;
    ({ g, id: land } = put(g, "p1", forest("Forêt"), "hand"));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = act(g, "p1", { type: "playLand", cardId: land });
    const targets = legalActions(g, "p1").actions.filter((a) => a.type === "chooseTargets");
    const picked = targets.map((a) => (a as Extract<GameAction, { type: "chooseTargets" }>).targets.map((t) => t.id).join());
    expect(picked).toEqual(expect.arrayContaining([deadA, deadB]));
    // Le bot simple trouve aussi une cible dans le cimetière (avant, il ne regardait que le champ de bataille et la partie se bloquait).
    expect(chooseBotAction(g, "p1")?.type).toBe("chooseTargets");
  });
});

describe("Déterminisation", () => {
  it("garde ce que le joueur voit, redistribue le reste, sans toucher à la partie", () => {
    const g = newTestGame(2);
    const before = JSON.stringify(g.players);
    const w = determinize(g, "p1", 123);
    expect(JSON.stringify(g.players)).toBe(before);
    expect(w.players.p1!.zones.hand).toEqual(g.players.p1!.zones.hand);
    expect(w.players.p2!.zones.hand).toHaveLength(g.players.p2!.zones.hand.length);
    expect(w.players.p2!.zones.library).toHaveLength(g.players.p2!.zones.library.length);
    // Les cartes de l'adversaire restent les siennes, chacune dans la zone où elle est rangée.
    const pool = new Set([...g.players.p2!.zones.hand, ...g.players.p2!.zones.library]);
    for (const id of [...w.players.p2!.zones.hand, ...w.players.p2!.zones.library]) expect(pool.has(id)).toBe(true);
    for (const id of w.players.p2!.zones.hand) expect(w.cards[id]!.zone).toBe("hand");
    expect(w.players.p2!.zones.hand).not.toEqual(g.players.p2!.zones.hand);
    // Une carte révélée à p1 ne bouge pas.
    const shown = structuredClone(g);
    const revealed = shown.players.p2!.zones.hand[0]!;
    shown.cards[revealed]!.revealedTo.push("p1");
    expect(canSee(shown, shown.cards[revealed]!, "p1")).toBe(true);
    expect(determinize(shown, "p1", 9).players.p2!.zones.hand[0]).toBe(revealed);
  });
});

describe("Bot évalué", () => {
  it("bloque l'attaquant qu'il peut tuer sans perdre sa créature", () => {
    let { g, id: attacker } = put(newTestGame(2), "p1", bear("Petit", "2"));
    let big: string;
    ({ g, id: big } = put(g, "p2", bear("Gros", "4")));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    expect(chooseEvaluatedAction(g, "p2")).toEqual({ type: "declareBlockers", blocks: [{ cardId: big, attackerId: attacker }] });
  });

  it("joue ses coups jusqu'au bout d'une partie à deux sans être refusé", { timeout: 60_000 }, () => {
    let g = newTestGame(2);
    for (let i = 0; i < 300 && g.turn.number < 6; i++) {
      const id = g.turnOrder.find((p) => chooseBotAction(g, p));
      if (!id) break;
      const action = id === "p1" ? chooseEvaluatedAction(g, id)! : chooseBotAction(g, id)!;
      g = act(g, id, action);
    }
    expect(g.turn.number).toBeGreaterThanOrEqual(6);
  });
});

describe("Bot « recherche » (étape 3)", () => {
  it("bloque l'attaquant qu'il peut tuer sans perdre sa créature", () => {
    let { g, id: attacker } = put(newTestGame(2), "p1", bear("Petit", "2"));
    let big: string;
    ({ g, id: big } = put(g, "p2", bear("Gros", "4")));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    const stats = searchRoot(g, "p2", { timeMs: 1500 })!;
    expect(stats.rounds).toBeGreaterThan(0);
    expect(chooseSearchAction(g, "p2", { timeMs: 1500 })).toEqual({ type: "declareBlockers", blocks: [{ cardId: big, attackerId: attacker }] });
  });

  it("examine la même liste de coups quelle que soit la graine (résultats de plusieurs threads additionnables)", () => {
    let { g, id: attacker } = put(newTestGame(2), "p1", bear("Petit", "2"));
    ({ g } = put(g, "p2", bear("Gros", "4")));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    const a = searchRoot(g, "p2", { timeMs: 300, seed: 1 })!;
    const b = searchRoot(g, "p2", { timeMs: 300, seed: 2 })!;
    expect(b.candidates).toEqual(a.candidates);
  });

  it("additionne les résultats des threads, la meilleure moyenne parmi les coups assez joués", () => {
    const pass = { type: "passPriority" } as const;
    const next = { type: "nextStep" } as const;
    const stats = (sum: number[], visits: number[]): RootStats => ({ candidates: [pass, next], prior: [0.5, 0.6], sum, visits, rounds: Math.max(...visits) });
    expect(pickFromStats([stats([3, 2], [4, 4]), stats([3, 2], [4, 4])])).toEqual(pass);
    expect(pickFromStats([stats([1, 2], [4, 4]), stats([1, 2], [4, 4])])).toEqual(next);
    // Sans manche jouée : la meilleure note à un coup.
    expect(pickFromStats([stats([0, 0], [0, 0])])).toEqual(next);
    // Un coup écarté tôt (peu de manches) ne gagne pas sur une moyenne d'une seule manche chanceuse.
    expect(pickFromStats([stats([3, 1], [6, 1])])).toEqual(pass);
  });

  it("joue ses coups jusqu'au tour 5 d'une partie à deux sans être refusé", { timeout: 120_000 }, () => {
    let g = newTestGame(2);
    for (let i = 0; i < 300 && g.turn.number < 5; i++) {
      const id = g.turnOrder.find((p) => chooseBotAction(g, p));
      if (!id) break;
      const action = id === "p1" ? chooseSearchAction(g, id, { timeMs: 150 })! : chooseBotAction(g, id)!;
      g = act(g, id, action);
    }
    expect(g.turn.number).toBeGreaterThanOrEqual(5);
  });

  it("les niveaux vont du bot simple à la recherche, avec de plus en plus de temps", () => {
    expect(Object.values(BOT_LEVELS).map((l) => l.kind)).toEqual(["simple", "evalue", "recherche", "recherche"]);
    const times = Object.values(BOT_LEVELS).map((l) => l.timeMs);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    const g = newTestGame(2);
    const id = g.turnOrder.find((p) => chooseBotAction(g, p))!;
    expect(chooseLevelAction(g, id, "facile")).toEqual(chooseBotAction(g, id));
  });
});
