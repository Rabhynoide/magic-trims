import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { chooseRolloutAction } from "../src/ia/politique-suite.js";
import { ANTICIPATIONS, chooseSearchAction, searchRoot } from "../src/ia/recherche.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
/** Remplace la carte du dessus de la main du joueur par `data`, laissée en main ou mise sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, owner: string, data: CardData, zone: "battlefield" | "hand" = "battlefield"): { g: GameState; id: string } {
  g = structuredClone(g);
  const p = g.players[owner]!;
  const id = p.zones.hand.find((c) => !g.cardData[g.cards[c]!.cardId]!.name.startsWith("T·"))!;
  g.cardData[g.cards[id]!.cardId] = { ...data, name: `T·${data.name}` };
  if (zone === "battlefield") g = act(g, owner, { type: "moveCard", cardId: id, to: zone, force: true });
  delete g.cards[id]!.summoningSick;
  return { g, id };
}
const bear = (name: string, p: string, t = p, mv = 2) => fakeCard(name, { typeLine: "Creature — Bear", power: p, toughness: t, manaCost: `{${mv}}`, manaValue: mv });
const life = (g: GameState, id: string, n: number) => { g = structuredClone(g); g.players[id]!.life = n; return g; };

describe("Les façons d'anticiper", () => {
  it("chaque façon d'anticiper donne un coup légal, même sans avoir le temps de finir une manche", () => {
    let { g } = put(newTestGame(2), "p1", bear("Ours", "2"));
    ({ g } = put(g, "p2", bear("Mur", "0", "4")));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    for (const options of Object.values(ANTICIPATIONS)) {
      const action = chooseSearchAction(g, "p1", { ...options, timeMs: Infinity, maxRounds: 1 })!;
      expect(applyAction(g, { actorId: "p1", action }).ok).toBe(true);
      expect(searchRoot(g, "p1", { ...options, timeMs: 1 })).not.toBeNull();
    }
  });
});

describe("La suite imaginée (politique-suite)", () => {
  const attackStep = (g: GameState) => act(g, "p1", { type: "nextStep", to: "declareAttackers" });

  it("garde un bloqueur quand la riposte serait mortelle, là où le bot simple attaque", () => {
    let { g, id: mien } = put(newTestGame(2), "p1", bear("Mien", "3"));
    ({ g } = put(g, "p2", bear("Sien", "5", "1")));
    g = life(g, "p1", 5);
    // La créature adverse est engagée : elle ne bloque pas, mais elle attaquera au tour suivant.
    g = structuredClone(g);
    g.cards[g.players.p2!.zones.battlefield.at(-1)!]!.tapped = true;
    g = attackStep(g);
    expect(chooseBotAction(g, "p1")).toEqual({ type: "declareAttackers", attackers: [{ cardId: mien, defender: "p2" }] });
    expect(chooseRolloutAction(g, "p1")).toEqual({ type: "declareAttackers", attackers: [] });
  });

  it("attaque quand même si l'attaque est mortelle", () => {
    let { g, id: mien } = put(newTestGame(2), "p1", bear("Mien", "3"));
    g = life(life(g, "p1", 1), "p2", 3);
    expect(chooseRolloutAction(attackStep(g), "p1")).toEqual({ type: "declareAttackers", attackers: [{ cardId: mien, defender: "p2" }] });
  });

  it("échange un petit bloqueur contre un gros attaquant fragile", () => {
    let { g, id: gros } = put(newTestGame(2), "p1", bear("Gros", "5", "2", 5));
    let petit: string;
    ({ g, id: petit } = put(g, "p2", bear("Petit", "2", "2", 1)));
    g = act(attackStep(g), "p1", { type: "declareAttackers", attackers: [{ cardId: gros, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    expect(chooseBotAction(g, "p2")).toEqual({ type: "declareBlockers", blocks: [] });
    expect(chooseRolloutAction(g, "p2")).toEqual({ type: "declareBlockers", blocks: [{ cardId: petit, attackerId: gros }] });
  });

  it("lance sa suppression sur la meilleure créature adverse, jamais sur la sienne", () => {
    let { g } = put(newTestGame(2), "p1", bear("Mienne", "7"));
    let cible: string, sort: string;
    ({ g } = put(g, "p2", bear("Petite", "1")));
    ({ g, id: cible } = put(g, "p2", bear("Grosse", "5")));
    ({ g, id: sort } = put(g, "p1", fakeCard("Mort", { typeLine: "Sorcery", oracleText: "Destroy target creature.", manaCost: "{0}", manaValue: 0 }), "hand"));
    // Plus de terrain à jouer ce tour : le sort est le seul coup.
    g = structuredClone(g);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    g.players.p1!.landsPlayed = 9;
    expect(chooseRolloutAction(g, "p1")).toMatchObject({ type: "castSpell", cardId: sort, targets: [{ kind: "card", id: cible }] });
  });
});
