import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { cardSupport } from "../src/effects.js";
import { legalModes } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Bugs trouvés par le benchmark bot contre bot du 2026-12-08 (#437, #439, #443).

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

/** Met une carte de la main du joueur sur le champ de bataille, sous les traits de `card`. */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Joue un terrain de la main du joueur actif (pour le landfall). */
function playLand(g: GameState, playerId: string, n: number): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 }), id: cardId };
  g = act(g, playerId, { type: "playLand", cardId: id });
  return [g, id];
}

const bear = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });

// Oracle exact (Retreat to Kazandu, Zendikar Rising).
const RETREAT = fakeCard("Retreat to Kazandu", {
  typeLine: "Enchantment",
  manaCost: "{2}{G}",
  oracleText: "Landfall — Whenever a land you control enters, choose one —\n• Put a +1/+1 counter on target creature.\n• You gain 2 life.",
});
// Tous les modes visent : sans créature, aucun mode possible.
const TOUS_VISENT = fakeCard("Retraite visée", {
  typeLine: "Enchantment",
  oracleText: "Landfall — Whenever a land you control enters, choose one —\n• Put a +1/+1 counter on target creature.\n• Tap target creature.",
});

describe("700.2b / 603.3c : mode d'une capacité déclenchée sans cible légale (#437)", () => {
  it("Retreat to Kazandu sans créature : le mode « target creature » est refusé, l'autre passe", () => {
    expect(cardSupport(RETREAT).level).toBe("full");
    let g = newTestGame(2);
    [g] = put(g, "p1", RETREAT);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g] = playLand(g, "p1", 0);
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.sourceName === "Retreat to Kazandu")!;
    expect(trig.modes).toEqual({ atStack: true });
    expect(legalModes(g, trig)).toEqual([1]);
    expect(refuse(g, "p1", { type: "chooseModes", cardId: trig.instanceId, modes: [0] })).toMatch(/aucune cible légale/);
    // Le bot ne propose que le mode possible.
    expect(chooseBotAction(g, "p1")).toEqual({ type: "chooseModes", cardId: trig.instanceId, modes: [1] });
    g = act(g, "p1", { type: "chooseModes", cardId: trig.instanceId, modes: [1] });
    for (let i = 0; i < 6 && g.stack.length > 0 && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.players.p1!.life).toBe(42);
  });

  it("avec une créature : le bot vise la créature du mode choisi (les cibles du mode, pas celles de la capacité seule)", () => {
    let g = newTestGame(2);
    let ours: string;
    [g] = put(g, "p1", RETREAT);
    [g, ours] = put(g, "p2", bear());
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g] = playLand(g, "p1", 0);
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.sourceName === "Retreat to Kazandu")!;
    expect(legalModes(g, trig)).toEqual([0, 1]);
    g = act(g, "p1", { type: "chooseModes", cardId: trig.instanceId, modes: [0] });
    // Une seule créature : la cible est choisie d'office ; sinon le bot la donne.
    const waiting = g.cards[trig.instanceId]!;
    if (waiting.ability?.needsTargets) g = act(g, "p1", chooseBotAction(g, "p1")!);
    expect(g.cards[trig.instanceId]!.targets).toEqual([{ kind: "card", id: ours }]);
  });

  it("aucun mode possible : la capacité est retirée de la pile (603.3c)", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", TOUS_VISENT);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g] = playLand(g, "p1", 0);
    expect(g.stack.some((id) => g.cards[id]?.ability?.sourceName === "Retraite visée")).toBe(false);
    expect(g.log.some((e) => /aucun mode possible/.test(e.message))).toBe(true);
  });
});

describe("Répartition des blessures en attente d'un attaquant sorti du combat (#443, 800.4a)", () => {
  it("le joueur attaqué perd après l'initiative : l'attaquant bloqué par deux créatures n'attend plus de répartition", () => {
    let g = newTestGame(3);
    let vif: string, lourd: string, b1: string, b2: string;
    [g, vif] = put(g, "p1", bear("Vif", { keywords: ["First strike"] }));
    [g, lourd] = put(g, "p1", bear("Lourd", { power: "4", toughness: "4" }), 0);
    [g, b1] = put(g, "p2", bear("Ours A"));
    [g, b2] = put(g, "p2", bear("Ours B"), 0);
    g = structuredClone(g);
    g.players.p2!.life = 2;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: vif, defender: "p2" }, { cardId: lourd, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: lourd }, { cardId: b2, attackerId: lourd }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    // L'initiative de Vif tue Bruno ; Lourd quitte le combat avec lui (800.4a) : plus rien à répartir, la partie avance.
    expect(g.players.p2!.hasConceded).toBe(true);
    expect(g.combat?.damagePending).toBeUndefined();
    expect(chooseBotAction(g, "p1")?.type).not.toBe("assignCombatDamage");
    // 510.4 : la seconde étape des blessures a lieu même sans attaquant restant, puis le combat finit.
    g = act(g, "p1", { type: "nextStep" });
    expect(g.combat?.damagePending).toBeUndefined();
    g = act(g, "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("endCombat");
  });
});

describe("Cartes disparues encore référencées (#439)", () => {
  it("un joueur quitte la partie avec une Aura jeton attachée à sa créature : pas de « Carte introuvable » (800.4a)", () => {
    let g = newTestGame(3);
    let hote: string, aura: string;
    [g, hote] = put(g, "p2", bear("Hôte"));
    [g, aura] = put(g, "p2", fakeCard("Marque", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+1." }), 0);
    g = structuredClone(g);
    g.cards[aura]!.isToken = true;
    g.cards[aura]!.attachedTo = hote;
    g = act(g, "p2", { type: "concede" });
    expect(g.players.p2!.hasConceded).toBe(true);
    expect(g.cards[aura]).toBeUndefined();
    expect(g.players.p2!.zones.battlefield).toEqual([]);
  });

  it("la pile se vide parce que le lanceur du sort a perdu : plus de priorité sur une pile vide", () => {
    let g = newTestGame(3);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    const sortAlice = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[sortAlice]!.cardId] = { ...fakeCard("Saignée", { typeLine: "Sorcery", manaCost: "{0}", manaValue: 0, oracleText: "Target player loses 5 life." }), id: g.cards[sortAlice]!.cardId };
    g.players.p2!.life = 5;
    g = act(g, "p1", { type: "castSpell", cardId: sortAlice, targets: [{ kind: "player", id: "p2" }] });
    // Une capacité de Bruno attend sous le sort d'Alice (posée à la main : seul compte qu'elle soit à lui).
    g = structuredClone(g);
    const cap = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[cap]!.cardId] = { ...fakeCard("Pioche", { typeLine: "Instant", manaCost: "{0}", manaValue: 0, oracleText: "Draw a card." }), id: g.cards[cap]!.cardId };
    g.players.p2!.zones.hand = g.players.p2!.zones.hand.filter((id) => id !== cap);
    Object.assign(g.cards[cap]!, { zone: "stack", spellCopy: true });
    g.stack.unshift(cap);
    for (let i = 0; i < 3 && g.stack.includes(sortAlice); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    // Bruno a perdu : sa copie cesse d'exister (800.4a), la pile est vide et personne ne garde une priorité qui « résoudrait » le vide.
    expect(g.players.p2!.hasConceded).toBe(true);
    expect(g.stack).toEqual([]);
    expect(g.priority).toBeNull();
    g = act(g, "p1", { type: "nextStep" });
  });
});
