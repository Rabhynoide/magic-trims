import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { chooseBotAction } from "../src/bot.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Met une carte de la main du joueur sur le champ de bataille avec les données voulues. */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

/** Pose des blessures sans rien vérifier, puis fait passer les actions d'état par une action sans effet. */
function wound(g: GameState, damage: Record<string, number>): GameState {
  g = structuredClone(g);
  for (const [id, n] of Object.entries(damage)) g.cards[id]!.damage = n;
  return act(g, "p1", { type: "adjustLife", playerId: "p1", delta: 0 });
}

const creature = (name: string, power: string, toughness: string, text = "", extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power, toughness, oracleText: text, ...extra });

describe("Actions d'état simultanées (704.3)", () => {
  it("une créature qui meurt n'épargne pas celle qu'elle affaiblissait au même moment", () => {
    let g = newTestGame(2);
    let lord: string, victim: string;
    [g, lord] = put(g, "p1", creature("Weakener", "2", "2", "Creatures your opponents control get -1/-1."));
    [g, victim] = put(g, "p2", creature("Victim", "3", "3"));
    // Weakener (2/2) a 2 blessures ; Victim (2/2 avec l'effet) en a 2 : les deux sont détruites au même moment.
    g = wound(g, { [lord]: 2, [victim]: 2 });
    expect(g.cards[lord]!.zone).toBe("graveyard");
    expect(g.cards[victim]!.zone).toBe("graveyard");
  });

  it("une créature qui meurt ne tue pas au même passage celle qu'elle renforçait (vérifiée de nouveau ensuite)", () => {
    let g = newTestGame(2);
    let lord: string, ally: string;
    [g, lord] = put(g, "p1", creature("Anthem", "2", "2", "Other creatures you control get +1/+1."));
    [g, ally] = put(g, "p1", creature("Ally", "1", "1"));
    g = wound(g, { [lord]: 2, [ally]: 1 });
    expect(g.cards[lord]!.zone).toBe("graveyard");
    // 704.3 : l'allié n'avait pas de blessures mortelles au premier passage ; il meurt au passage suivant.
    expect(g.cards[ally]!.zone).toBe("graveyard");
    const deaths = g.log.map((l) => l.message).filter((m) => / meurt\.$/.test(m));
    expect(deaths).toEqual(["Anthem meurt.", "Ally meurt."]);
  });

  it("Blood Artist qui meurt avec deux autres créatures voit les trois morts", () => {
    let g = newTestGame(2);
    let artist: string, a: string, b: string;
    [g, artist] = put(g, "p1", creature("Blood Artist", "0", "1", "Whenever Blood Artist or another creature dies, target player loses 1 life and you gain 1 life."));
    [g, a] = put(g, "p1", creature("Ours", "2", "2"));
    [g, b] = put(g, "p2", creature("Loup", "2", "2"));
    g = wound(g, { [artist]: 1, [a]: 2, [b]: 2 });
    expect([artist, a, b].map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "graveyard", "graveyard"]);
    const triggers = g.stack.filter((id) => g.cards[id]!.ability).length + (g.triggerOrder?.flatMap((o) => o.ids).length ?? 0);
    expect(triggers).toBe(3);
  });

  it("légende d'endurance nulle et règle des légendes en même temps : le choix porte sur les deux", () => {
    const hero = fakeCard("Hero", { typeLine: "Legendary Creature — Human", power: "1", toughness: "1" });
    const setup = (): [GameState, string, string] => {
      let g = newTestGame(2);
      let first: string, second: string;
      [g, first] = put(g, "p1", hero, 0);
      g = structuredClone(g);
      g.cards[first]!.counters["-1/-1"] = 1;
      [g, second] = put(g, "p1", hero, 0);
      return [g, first, second];
    };
    let [g, first, second] = setup();
    // Les deux actions d'état s'appliquent au même état : rien ne part avant le choix du joueur.
    expect(g.cards[first]!.zone).toBe("battlefield");
    expect(g.legendChoices).toEqual([{ playerId: "p1", name: "Hero", ids: [first, second] }]);
    g = act(g, "p1", { type: "keepLegend", cardId: second });
    expect(g.cards[first]!.zone).toBe("graveyard");
    expect(g.cards[second]!.zone).toBe("battlefield");
    // Garder celle d'endurance nulle : elle meurt quand même, en même temps que l'autre.
    [g, first, second] = setup();
    g = act(g, "p1", { type: "keepLegend", cardId: first });
    expect(g.cards[first]!.zone).toBe("graveyard");
    expect(g.cards[second]!.zone).toBe("graveyard");
  });

  it("deux joueurs choisissent pour la règle des légendes : rien ne part avant le dernier choix", () => {
    let g = newTestGame(2);
    const hero = fakeCard("Hero", { typeLine: "Legendary Creature — Human", power: "1", toughness: "1" });
    let a1: string, b1: string;
    [g, a1] = put(g, "p1", hero, 0);
    [g, b1] = put(g, "p2", hero, 0);
    // Les deux doublons arrivent ensemble (posés directement, puis une action sans effet vérifie les actions d'état).
    g = structuredClone(g);
    const dup = (pid: string) => {
      const p = g.players[pid]!;
      const id = p.zones.hand.shift()!;
      const card = g.cards[id]!;
      g.cardData[card.cardId] = { ...hero, id: card.cardId };
      card.zone = "battlefield";
      p.zones.battlefield.push(id);
      return id;
    };
    const a2 = dup("p1");
    const b2 = dup("p2");
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: 0 });
    expect(g.legendChoices).toHaveLength(2);
    g = act(g, "p1", { type: "keepLegend", cardId: a1 });
    expect(g.legendChoices).toHaveLength(1);
    expect(g.cards[a2]!.zone).toBe("battlefield");
    g = act(g, "p2", { type: "keepLegend", cardId: b2 });
    expect(g.legendChoices).toBeUndefined();
    expect([a1, a2, b1, b2].map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "graveyard", "graveyard", "battlefield"]);
  });

  it("choix de nom/type et règle des légendes en même temps pour le même joueur : le bot répond et le moteur accepte les deux ordres (#502)", () => {
    const hero = fakeCard("Hero", { typeLine: "Legendary Creature — Human", power: "1", toughness: "1" });
    const setup = (): [GameState, string, string] => {
      let g = newTestGame(2);
      let first: string, second: string;
      [g, first] = put(g, "p1", hero, 0);
      [g, second] = put(g, "p1", hero, 0);
      g = structuredClone(g);
      g.nameTypeChoice = { cardId: first, playerId: "p1" };
      return [g, first, second];
    };
    expect(setup()[0].legendChoices).toHaveLength(1);
    // Ordre 1 : le type d'abord, puis la légende.
    let [g, first, second] = setup();
    g = act(g, "p1", { type: "chooseNameType", cardId: first, name: "Grizzly Bears", creatureType: "Elf" });
    g = act(g, "p1", { type: "keepLegend", cardId: second });
    expect(g.legendChoices).toBeUndefined();
    // Ordre 2 : la légende d'abord, puis le type.
    [g, first, second] = setup();
    g = act(g, "p1", { type: "keepLegend", cardId: second });
    g = act(g, "p1", { type: "chooseNameType", cardId: first, name: "Grizzly Bears", creatureType: "Elf" });
    expect(g.nameTypeChoice).toBeUndefined();
    // Le bot répond à l'un puis à l'autre sans blocage.
    [g] = setup();
    for (let i = 0; i < 2; i++) {
      const action = chooseBotAction(g, "p1");
      expect(action).not.toBeNull();
      g = act(g, "p1", action!);
    }
    expect(g.nameTypeChoice).toBeUndefined();
    expect(g.legendChoices).toBeUndefined();
  });
});
