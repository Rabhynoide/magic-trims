// Affichage : effets temporaires et conférés visibles sur les permanents (badges, source, durée).
import { describe, expect, it } from "vitest";
import { parseSpellEffects } from "../src/effects.js";
import { endTurnEffects } from "../src/layers.js";
import { applySpellEffects, grantKeywords } from "../src/reducer.js";
import { viewFor, type VisibleCardView } from "../src/view.js";
import { fakeCard, newTestGame } from "./helpers.js";

function setup() {
  const g = structuredClone(newTestGame(2));
  const [creatureId, spellId] = g.players.p1!.zones.hand as [string, string];
  const creature = g.cards[creatureId]!;
  g.cardData[creature.cardId] = { ...fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "" }), id: creature.cardId };
  const spell = g.cards[spellId]!;
  g.cardData[spell.cardId] = { ...fakeCard("Cri de guerre", { typeLine: "Sorcery", oracleText: "Creatures you control get +2/+2 and gain flying until end of turn." }), id: spell.cardId };
  g.players.p1!.zones.hand = g.players.p1!.zones.hand.filter((id) => id !== creatureId);
  g.players.p1!.zones.battlefield.push(creatureId);
  creature.zone = "battlefield";
  return { g, creature, spell };
}

const seen = (g: ReturnType<typeof setup>["g"], id: string) => viewFor(g, "p1").players.p1!.zones.battlefield.find((c) => c.instanceId === id) as VisibleCardView;

describe("Effets visibles sur les cartes", () => {
  it("aucun effet : pas de liste", () => {
    const { g, creature } = setup();
    expect(seen(g, creature.instanceId).effects).toBeUndefined();
  });

  it("sort « +2/+2 et vol jusqu'à la fin du tour » : badges, source et durée, puis disparition au nettoyage", () => {
    const { g, creature, spell } = setup();
    const parsed = parseSpellEffects(g.cardData[spell.cardId]!.oracleText!, "Cri de guerre");
    expect(parsed.unknown).toEqual([]);
    applySpellEffects(g, spell, parsed.effects, [], []);
    const effects = seen(g, creature.instanceId).effects ?? [];
    const flying = effects.find((e) => e.kind === "gain");
    expect(flying).toMatchObject({ badge: "Vol", temporary: true, source: "Cri de guerre", duration: "jusqu'à la fin du tour" });
    const pt = effects.find((e) => e.kind === "pt");
    expect(pt).toMatchObject({ badge: "+2/+2", temporary: true, source: "Cri de guerre" });
    endTurnEffects(g);
    delete creature.ptBoost;
    delete creature.ptBoostFrom;
    expect(seen(g, creature.instanceId).effects).toBeUndefined();
  });

  it("mot-clé jusqu'au prochain tour d'un joueur : la durée nomme le joueur", () => {
    const { g, creature } = setup();
    grantKeywords(g, creature, ["lifelink"], "p2");
    const effect = seen(g, creature.instanceId).effects![0]!;
    expect(effect.badge).toBe("Lien de vie");
    expect(effect.duration).toContain(g.players.p2!.name);
  });
});
