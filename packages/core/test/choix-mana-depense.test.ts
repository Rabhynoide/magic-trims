import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import type { CardData, GameState, PlayerState } from "../src/types.js";
import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import { fakeCard, newTestGame } from "./helpers.js";

/** 601.2h : le joueur choisit quel mana de sa réserve il dépense quand il en reste. */

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Alice a cette carte en main et cette réserve ; elle la lance. */
function lancer(card: Partial<CardData>, reserve: Partial<PlayerState["manaPool"]>, extra: Partial<PlayerState> = {}): GameState {
  const g = structuredClone(newTestGame(2));
  g.turn.step = "main1";
  const p = g.players.p1!;
  const id = p.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...fakeCard("Sort", { typeLine: "Artifact", ...card }), id: cardId };
  Object.assign(p.manaPool, reserve);
  Object.assign(p, extra);
  return act(g, "p1", { type: "castSpell", cardId: id });
}

const libelles = (g: GameState) => g.replacementChoice?.options.map((o) => o.label) ?? [];
const choisir = (g: GameState, label: string) => act(g, "p1", { type: "chooseReplacement", optionId: g.replacementChoice!.options.find((o) => o.label === label)!.id });

describe("Choix du mana dépensé (601.2h)", () => {
  it("deux couleurs en réserve pour {1} : le joueur choisit laquelle garder", () => {
    let g = lancer({ manaCost: "{1}" }, { G: 1, R: 1 });
    expect(libelles(g).sort()).toEqual(["{G}, garder {R}", "{R}, garder {G}"]);
    expect(g.stack).toHaveLength(0);
    g = choisir(g, "{R}, garder {G}");
    expect(g.stack).toHaveLength(1);
    expect(g.players.p1!.manaPool).toMatchObject({ G: 1, R: 0 });
  });

  it("aucune question si tout part, si le reste est identique, ou si une seule répartition paie", () => {
    let g = lancer({ manaCost: "{2}" }, { G: 1, R: 1 });
    expect(g.replacementChoice).toBeUndefined();
    g = lancer({ manaCost: "{1}" }, { G: 3 });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.players.p1!.manaPool.G).toBe(2);
    g = lancer({ manaCost: "{G}{G}" }, { G: 2, R: 1 });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.players.p1!.manaPool).toMatchObject({ G: 0, R: 1 });
  });

  it("le coût coloré reste payé : seules les répartitions légales sont proposées", () => {
    const g = lancer({ manaCost: "{1}{G}" }, { G: 2, R: 1 });
    expect(libelles(g).sort()).toEqual(["2 × {G}, garder {R}", "{R} + {G}, garder {G}"]);
  });

  it("hybride : la couleur est au choix", () => {
    let g = lancer({ manaCost: "{G/W}" }, { G: 1, W: 1 });
    g = choisir(g, "{W}, garder {G}");
    expect(g.players.p1!.manaPool).toMatchObject({ G: 1, W: 0 });
  });

  it("mana réservé de la même couleur : dépensé d'abord, sans question", () => {
    const g = lancer({ manaCost: "{1}" }, { G: 1 }, { restrictedMana: [{ mana: "G", subtype: "Artifact", abilities: false }] });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.players.p1!.manaPool.G).toBe(1);
    expect(g.players.p1!.restrictedMana ?? []).toHaveLength(0);
  });

  it("mana neige : gardé sans question, sauf si le sort regarde le mana {S} dépensé", () => {
    const neige = { W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 };
    let g = lancer({ manaCost: "{1}" }, { U: 2 }, { snowMana: { ...neige } });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.players.p1!.snowMana!.U).toBe(1);
    g = lancer({ manaCost: "{1}", oracleText: "Scry X, where X is the amount of {S} spent to cast this spell." }, { U: 2 }, { snowMana: { ...neige } });
    g = choisir(g, "{U} (neige), garder {U}");
    expect(g.players.p1!.snowMana!.U).toBe(0);
    expect(g.cards[g.stack[0]!]!.snowSpentCast).toBe("U");
  });

  it("Arena of Glory : le joueur peut garder le mana qui donne la célérité", () => {
    const porteur = () => [{ mana: "R" as const, rider: "creatureHaste" as const, sourceId: "x", sourceName: "Arena of Glory" }];
    const ours = { manaCost: "{R}", typeLine: "Creature — Bear", power: "2", toughness: "2" };
    let g = lancer(ours, { R: 2 }, { manaRiders: porteur() });
    expect(g.replacementChoice!.options.find((o) => o.id === g.replacementChoice!.recommended)!.label).toBe("{R} (Arena of Glory), garder {R}");
    const avec = choisir(g, "{R} (Arena of Glory), garder {R}");
    expect(avec.players.p1!.manaRiders).toBeUndefined();
    g = choisir(g, "{R}, garder {R} (Arena of Glory)");
    expect(g.players.p1!.manaRiders).toHaveLength(1);
    expect(g.players.p1!.manaPool.R).toBe(1);
  });

  it("beaucoup de répartitions : une couleur après l'autre, jusqu'au compte exact", () => {
    let g = lancer({ manaCost: "{4}" }, { W: 3, U: 3, B: 3, R: 3 });
    let questions = 0;
    while (g.replacementChoice) {
      expect(g.replacementChoice.options.length).toBeLessThanOrEqual(6);
      g = act(g, "p1", { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id });
      questions++;
    }
    expect(questions).toBeLessThanOrEqual(4);
    const pool = g.players.p1!.manaPool;
    expect(pool.W + pool.U + pool.B + pool.R).toBe(8);
    expect(g.stack).toHaveLength(1);
  });

  it("un joueur bot (`autoMana`) : aucune question", () => {
    const g = lancer({ manaCost: "{1}" }, { G: 2, C: 1 }, { autoMana: true });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.players.p1!.manaPool).toMatchObject({ G: 2, C: 0 });
  });

  it("un bot sans ce réglage prend la proposition automatique", () => {
    let g = lancer({ manaCost: "{1}" }, { G: 2, C: 1 });
    g = act(g, "p1", chooseBotAction(g, "p1")!);
    expect(g.stack).toHaveLength(1);
    expect(g.players.p1!.manaPool).toMatchObject({ G: 2, C: 0 });
  });
});
