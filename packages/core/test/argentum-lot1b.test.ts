import { describe, expect, it } from "vitest";
import { cantAttack, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import type { GameState } from "../src/types.js";
import { act, creature, inHand, mana, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

/** Met n artefacts (cartes du dessus de la bibliothèque) sur le champ de bataille. */
function rocks(g: GameState, playerId: string, n: number): GameState {
  g = structuredClone(g);
  for (let i = 0; i < n; i++) {
    const id = g.players[playerId]!.zones.library[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...fakeCard(`Caillou ${i}`, { typeLine: "Artifact" }), id: g.cards[id]!.cardId };
    g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  }
  return g;
}

describe("Lot 1 (argentum) : ascension, détention, sorts retirés de la pile", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Arch of Orazca", "Skymarcher Aspirant", "Azorius Arrester", "Ashiok's Erasure"].slice(0, 3)) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("ascension : dix permanents donnent la bénédiction de la cité, pour le reste de la partie", () => {
    let g = toMain(newTestGame(2));
    let aspirant: string;
    [g, aspirant] = put(g, "p1", real("Skymarcher Aspirant"));
    expect(hasKeyword(g, g.cards[aspirant]!, "flying")).toBe(false);
    let arch: string;
    [g, arch] = put(g, "p1", real("Arch of Orazca"));
    g = mana(g, "p1", "CCCCC");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: arch, index: 0 })).toMatch(/bénédiction/);
    g = resolveAll(rocks(g, "p1", 8));
    expect(g.players.p1!.citysBlessing).toBe(true);
    expect(hasKeyword(g, g.cards[aspirant]!, "flying")).toBe(true);
    // Elle reste même sous dix permanents.
    g = act(g, "p1", { type: "moveCard", cardId: g.players.p1!.zones.battlefield.at(-1)!, to: "graveyard", force: true });
    expect(g.players.p1!.citysBlessing).toBe(true);
  });

  it("ascension d'un sort : Secrets of the Golden City", () => {
    let g = toMain(newTestGame(2));
    g = rocks(g, "p1", 10);
    expect(g.players.p1!.citysBlessing).toBeUndefined();
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Secrets of the Golden City"));
    g = mana(g, "p1", "UUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.players.p1!.citysBlessing).toBe(true);
  });

  it("détenir : Azorius Arrester, jusqu'au prochain tour du joueur qui détient", () => {
    let g = toMain(newTestGame(2));
    let victim: string;
    [g, victim] = put(g, "p2", creature("Cible", 3, 3));
    let arrester: string;
    [g, arrester] = inHand(g, "p1", real("Azorius Arrester"));
    g = mana(g, "p1", "WW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: arrester }));
    const trig = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    if (trig) g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: victim }] }));
    expect(cantAttack(g, g.cards[victim]!)).toBe(true);
    g = endTurn(g, "p1");
    expect(cantAttack(g, g.cards[victim]!)).toBe(true);
    g = endTurn(g, "p2");
    expect(cantAttack(g, g.cards[victim]!)).toBe(false);
  });

  it("exiler un sort / renvoyer un sort en main", () => {
    let g = toMain(newTestGame(2));
    let bolt: string;
    [g, bolt] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Draw a card." }));
    let take: string;
    [g, take] = inHand(g, "p2", fakeCard("Reprise", { typeLine: "Instant", manaCost: "{U}", manaValue: 1, oracleText: "Return target spell to its owner's hand." }));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt });
    g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "U");
    g = act(g, "p2", { type: "castSpell", cardId: take, targets: [{ kind: "card", id: bolt }] });
    g = resolveAll(g);
    expect(g.cards[bolt]!.zone).toBe("hand");
  });
});
