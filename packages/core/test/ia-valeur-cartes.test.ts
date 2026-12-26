import { describe, expect, it } from "vitest";
import { assessPlayers, JUGEMENTS } from "../src/ia/evaluation.js";
import { abilityWorth, manaWorth } from "../src/ia/valeur-cartes.js";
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
