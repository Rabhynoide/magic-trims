import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parsePermanentAbilities } from "../src/index.js";
import { parseGraveyardTarget } from "../src/effects-types-filtres.js";
import { isLegalTarget } from "../src/effects-match.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Retour depuis le cimetière (#52) : filtres de cible (couleur, base, hors-la-loi, « with mutate / foretell / a cycling ability », « with no abilities »)
// et « if …, you may … » dans une capacité déclenchée.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte des préconstruits, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}

/** Met une carte de la main de `playerId` dans son cimetière, avec ces données. */
function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n] ?? g.players[playerId]!.zones.library[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true }), id];
}

describe("Retour depuis le cimetière : lecture", () => {
  for (const name of ["Call to the Netherworld", "Charred Graverobber", "Groundskeeper", "Nucklavee", "Otrimi, the Ever-Playful", "Emeria, the Sky Ruin", "Oversold Cemetery"]) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("les nouveaux filtres de carte de cimetière", () => {
    expect(parseGraveyardTarget("target black creature card from your graveyard")).toMatchObject({ types: ["creature"], colors: ["B"], whose: "you" });
    expect(parseGraveyardTarget("target red sorcery card from your graveyard")).toMatchObject({ types: ["sorcery"], colors: ["R"] });
    expect(parseGraveyardTarget("target basic land card from your graveyard")).toMatchObject({ types: ["land"], basic: true });
    expect(parseGraveyardTarget("target outlaw card from your graveyard")).toMatchObject({ subtypes: ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"] });
    expect(parseGraveyardTarget("target creature card with mutate from your graveyard")).toMatchObject({ types: ["creature"], withKeyword: "mutate" });
    expect(parseGraveyardTarget("target instant or sorcery card with a cycling ability from your graveyard")).toMatchObject({ types: ["instant", "sorcery"], withKeyword: "cycling" });
    expect(parseGraveyardTarget("target creature card with no abilities from your graveyard")).toMatchObject({ types: ["creature"], noAbilities: true });
  });

  it("« if …, you may … » : la condition portée par l'effet facultatif", () => {
    const t = parsePermanentAbilities(real("Emeria, the Sky Ruin").oracleText, "Emeria, the Sky Ruin", "Land").triggers[0]!;
    expect(t.optional).toBe(true);
    expect(t.effects.effects[0]).toMatchObject({ ifControls: { atLeast: 7, filter: { subtype: "Plains" } } });
    const o = parsePermanentAbilities(real("Oversold Cemetery").oracleText, "Oversold Cemetery", "Enchantment").triggers[0]!;
    // Clause « if » intercalée (603.4) : vérifiée au déclenchement et à la résolution.
    expect(o).toMatchObject({ optional: true, ifState: { condition: { kind: "count", count: { kind: "graveyard", types: ["creature"], whose: "you" }, min: 4 } } });
  });
});

describe("Retour depuis le cimetière : cibles légales", () => {
  it("couleur, base, mot-clé imprimé, sans capacité", () => {
    let g = newTestGame(2, 3);
    let black: string, green: string, basic: string, nonbasic: string, mutate: string, cycler: string, vanilla: string, flyer: string;
    [g, black] = toGraveyard(g, "p1", fakeCard("Noir", { typeLine: "Creature — Zombie", colors: ["B"] }));
    [g, green] = toGraveyard(g, "p1", fakeCard("Vert", { typeLine: "Creature — Elf", colors: ["G"] }));
    [g, basic] = toGraveyard(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest" }));
    [g, nonbasic] = toGraveyard(g, "p1", fakeCard("Grotte", { typeLine: "Land" }));
    [g, mutate] = toGraveyard(g, "p1", fakeCard("Mutant", { typeLine: "Creature — Beast", oracleText: "Mutate {2}{G} (If you cast this spell for its mutate cost, put it over or under target non-Human creature you own.)\nTrample" }));
    [g, cycler] = toGraveyard(g, "p1", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Deal 2 damage to any target.\nBasic landcycling {1}" }));
    [g, vanilla] = toGraveyard(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", oracleText: "" }));
    [g, flyer] = toGraveyard(g, "p1", fakeCard("Oiseau", { typeLine: "Creature — Bird", oracleText: "Flying" }));
    const legal = (text: string, id: string) => isLegalTarget(g, { label: "carte", graveyard: parseGraveyardTarget(text)! }, { kind: "card", id }, "p1", undefined);
    expect(legal("target black creature card from your graveyard", black)).toBe(true);
    expect(legal("target black creature card from your graveyard", green)).toBe(false);
    expect(legal("target basic land card from your graveyard", basic)).toBe(true);
    expect(legal("target basic land card from your graveyard", nonbasic)).toBe(false);
    expect(legal("target creature card with mutate from your graveyard", mutate)).toBe(true);
    expect(legal("target creature card with mutate from your graveyard", flyer)).toBe(false);
    expect(legal("target instant or sorcery card with a cycling ability from your graveyard", cycler)).toBe(true);
    expect(legal("target creature card with no abilities from your graveyard", vanilla)).toBe(true);
    expect(legal("target creature card with no abilities from your graveyard", flyer)).toBe(false);
  });
});
