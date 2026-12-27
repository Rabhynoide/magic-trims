import { describe, expect, it } from "vitest";
import { assessPlayers, JUGEMENTS } from "../src/ia/evaluation.js";
import { abilityWorth, manaWorth } from "../src/ia/valeur-cartes.js";
import { chooseEvaluatedAction, MAX_ACTIVATIONS_PAR_TOUR } from "../src/ia/bot-evalue.js";
import { chooseSearchAction } from "../src/ia/recherche.js";
import { abilitiesOf } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { applyAction, type GameAction } from "./preparation.js";

const W = JUGEMENTS["complet"]!;

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Met `data` à la place d'une carte de la main du joueur, puis la déplace dans `zone`. */
function put(g: GameState, owner: string, data: CardData, zone: "battlefield" | "hand" = "battlefield"): { g: GameState; id: string } {
  g = structuredClone(g);
  const id = g.players[owner]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = data;
  if (zone !== "hand") g = act(g, owner, { type: "moveCard", cardId: id, to: zone, force: true });
  return { g, id };
}

const enchantment = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Enchantment", oracleText, manaCost: "{3}", manaValue: 3 });
const artifact = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Artifact", oracleText, manaCost: "{2}", manaValue: 2 });
const creature = (name: string, oracleText = "") => fakeCard(name, { typeLine: "Creature — Bear", oracleText, power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const board = (data: CardData) => assessPlayers(put(newTestGame(2), "p1", data).g, W).p1!.board;
const perRound = (data: CardData) => abilityWorth(abilitiesOf(data)).perRound;
const mana = (data: CardData) => manaWorth(data, 0, abilitiesOf(data));

describe("Jugement des capacités", () => {
  it("une pioche à chaque tour vaut plus qu'un permanent de même coût sans effet durable", () => {
    const arena = enchantment("Arène", "At the beginning of your upkeep, you draw a card and you lose 1 life.");
    const spent = enchantment("Arrivée", "When this enchantment enters, draw a card.");
    expect(board(arena)).toBeGreaterThan(board(spent) + 1);
  });

  it("un effet d'arrivée est passé, une pioche offerte à tous ne rapporte rien", () => {
    expect(perRound(creature("Visionnaire", "When this creature enters, draw a card."))).toBe(0);
    expect(perRound(artifact("Mine", "At the beginning of each player's draw step, that player draws an additional card."))).toBe(0);
  });

  it("une suppression répétée et une créature à jetons valent plus que leur force", () => {
    const plain = board(creature("Ours"));
    expect(board(creature("Assassin", "{T}: Destroy target creature."))).toBeGreaterThan(plain + 2);
    expect(board(creature("Meneur", "At the beginning of your upkeep, create a 1/1 green Saproling creature token."))).toBeGreaterThan(plain + 1);
  });

  it("le mana : une pierre compte comme un terrain, deux manas comptent plus, un Trésor compte peu", () => {
    const rock = mana(artifact("Pierre", "{T}: Add {C}."));
    const treasure = mana(artifact("Trésor", "{T}, Sacrifice this artifact: Add one mana of any color."));
    expect(rock).toBe(1);
    expect(mana(artifact("Anneau", "{T}: Add {C}{C}."))).toBeGreaterThan(rock);
    expect(treasure).toBeGreaterThan(0);
    expect(treasure).toBeLessThan(0.5);
    expect(mana(artifact("Babiole", "{T}: Draw a card."))).toBe(0);
  });

  it("une créature adverse neutralisée par une Aura ne vaut presque plus rien", () => {
    const host = put(newTestGame(2), "p2", creature("Ours"));
    const aura = put(host.g, "p1", fakeCard("Pacifisme", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature can't attack or block.", manaCost: "{1}{W}", manaValue: 2 }), "hand");
    const g = act(act(aura.g, "p1", { type: "moveCard", cardId: aura.id, to: "battlefield", force: true }), "p1", { type: "attach", cardId: aura.id, targetId: host.id });
    const before = assessPlayers(host.g, W).p2!, after = assessPlayers(g, W).p2!;
    expect(after.board).toBeLessThan(before.board / 2);
    expect(after.offense).toBe(0);
  });
});

describe("Coups gratuits qui ne changent rien", () => {
  it("n'équipe pas sans fin d'une créature à l'autre quand son huitième terrain vaut plus en main que posé", () => {
    let g = newTestGame(2);
    const greaves = fakeCard("Jambières", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature has haste and shroud.\nEquip {0}", manaCost: "{2}", manaValue: 2 });
    const forest = (n: number) => fakeCard(`Forêt ${n}`, { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0 });
    for (const card of [creature("Ours A"), creature("Ours B"), greaves]) g = put(g, "p1", card).g;
    // Sept terrains en jeu, un huitième en main.
    for (let n = 0; n < 7; n++) {
      const id = g.players.p1!.zones.library[0]!;
      g = structuredClone(g);
      g.cardData[g.cards[id]!.cardId] = forest(n);
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    }
    const land = put(g, "p1", forest(8), "hand");
    g = land.g;
    for (const id of g.players.p1!.zones.hand.filter((k) => k !== land.id)) { g.cards[id]!.zone = "graveyard"; g.players.p1!.zones.graveyard.push(id); }
    g.players.p1!.zones.hand = [land.id];
    g.turn.step = "main2";
    let equips = 0;
    for (let n = 0; n < 40 && g.turn.number === 1; n++) {
      const mover = g.turnOrder.map((id) => [id, chooseEvaluatedAction(g, id, { timeMs: Infinity, weights: JUGEMENTS.complet! })] as const).find(([, a]) => a);
      if (!mover) break;
      if (mover[1]!.type === "activateAbility") equips++;
      g = act(g, mover[0], mover[1]!);
    }
    expect(g.cards[land.id]!.zone).toBe("battlefield");
    expect(equips).toBeLessThan(3);
  });

  it("cesse d'activer une capacité gratuite après quelques fois dans le même tour, même si elle paraît toujours bonne", () => {
    let g = newTestGame(2);
    g = put(g, "p1", creature("Fabrique", "{0}: Create a 1/1 green Saproling creature token.")).g;
    g.turn.step = "main2";
    let activations = 0;
    for (let n = 0; n < 80 && g.turn.number === 1; n++) {
      const mover = g.turnOrder.map((id) => [id, chooseEvaluatedAction(g, id, { timeMs: Infinity, weights: JUGEMENTS.complet! })] as const).find(([, a]) => a);
      if (!mover) break;
      if (mover[1]!.type === "activateAbility") activations++;
      g = act(g, mover[0], mover[1]!);
    }
    expect(activations).toBe(MAX_ACTIVATIONS_PAR_TOUR);
    expect(g.turn.number).toBe(2);
  });

  // Même borne pour la recherche (niveaux Difficile et Expert), #1045.
  it("le bot « recherche » cesse lui aussi d'activer sans fin une capacité gratuite", () => {
    let g = newTestGame(2);
    g = put(g, "p1", creature("Fabrique", "{0}: Create a 1/1 green Saproling creature token.")).g;
    g.turn.step = "main2";
    let activations = 0;
    for (let n = 0; n < 80 && g.turn.number === 1; n++) {
      const mover = g.turnOrder.map((id) => [id, chooseSearchAction(g, id, { timeMs: Infinity, maxRounds: 2, rolloutActions: 20 })] as const).find(([, a]) => a);
      if (!mover) break;
      if (mover[1]!.type === "activateAbility") activations++;
      g = act(g, mover[0], mover[1]!);
    }
    expect(activations).toBeLessThanOrEqual(MAX_ACTIVATIONS_PAR_TOUR);
    expect(g.turn.number).toBe(2);
  }, 60_000);
});
