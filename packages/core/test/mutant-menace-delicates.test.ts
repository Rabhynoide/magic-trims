import { describe, expect, it } from "vitest";
import { hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./mutant-menace-delicates-oracle.json" with { type: "json" };

// Deck Mutant Menace (groupe « délicates ») : texte Oracle exact (`mutant-menace-delicates-oracle.json`, bulk Scryfall du 11/12).

type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; manaValue: number; colors: string[]; keywords: string[]; power: string | null; toughness: string | null };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: c.manaValue, colors: c.colors, keywords: c.keywords, ...(c.power !== null ? { power: c.power, toughness: c.toughness ?? undefined } : {}) });
}
const bear = (name = "Grizzly Bears") => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" });
const growth = () => fakeCard("Battlegrowth", { typeLine: "Instant", manaCost: "{G}", oracleText: "Put a +1/+1 counter on target creature." });
const shock = () => fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", oracleText: "Shock deals 2 damage to any target." });
const radSpell = () => fakeCard("Rad Test", { typeLine: "Sorcery", manaCost: "{B}", oracleText: "Each player gets two rad counters." });

function cast(g: GameState, playerId: string, card: CardData, pool: string, targets?: { kind: "card" | "player"; id: string }[]): GameState {
  let id: string;
  [g, id] = inHand(g, playerId, card);
  g = mana(g, playerId, pool);
  return resolveAll(act(g, playerId, { type: "castSpell", cardId: id, ...(targets ? { targets } : {}) }));
}

describe("Mutant Menace, cartes délicates : remplacements et prévention", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Winding Constrictor", "Bloatfly Swarm", "Mutational Advantage"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Winding Constrictor : un marqueur de plus sur ses créatures, pas sur celles de l'adversaire (614.1a)", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string;
    [g] = put(g, "p1", real("Winding Constrictor"));
    [g, mine] = put(g, "p1", bear(), 1);
    [g, theirs] = put(g, "p2", bear());
    g = cast(g, "p1", growth(), "G", [{ kind: "card", id: mine }]);
    expect(g.cards[mine]!.counters["+1/+1"]).toBe(2);
    g = cast(g, "p1", growth(), "G", [{ kind: "card", id: theirs }]);
    expect(g.cards[theirs]!.counters["+1/+1"]).toBe(1);
  });

  it("Winding Constrictor : son contrôleur reçoit un marqueur de joueur de plus, pas les autres", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Winding Constrictor"));
    g = cast(g, "p1", radSpell(), "B");
    expect(g.players.p1!.counters.rad).toBe(3);
    expect(g.players.p2!.counters.rad).toBe(2);
  });

  it("Bloatfly Swarm : arrive avec cinq marqueurs ; les blessures sont prévenues, les marqueurs retirés, chaque joueur reçoit autant de rad", () => {
    let g = toMain(newTestGame(2));
    let fly: string;
    [g, fly] = put(g, "p1", real("Bloatfly Swarm"));
    expect(g.cards[fly]!.counters["+1/+1"]).toBe(5);
    g = cast(g, "p2", shock(), "R", [{ kind: "card", id: fly }]);
    expect(g.cards[fly]!.zone).toBe("battlefield");
    expect(g.cards[fly]!.damage ?? 0).toBe(0);
    expect(g.cards[fly]!.counters["+1/+1"]).toBe(3);
    expect(g.players.p1!.counters.rad).toBe(2);
    expect(g.players.p2!.counters.rad).toBe(2);
  });

  it("Bloatfly Swarm : avec un seul marqueur, un seul marqueur retiré donc un seul rad ; sans marqueur, plus de prévention", () => {
    let g = toMain(newTestGame(2));
    let fly: string;
    [g, fly] = put(g, "p1", real("Bloatfly Swarm"));
    g = act(g, "p1", { type: "adjustCardCounter", cardId: fly, kind: "+1/+1", delta: -4 });
    expect(g.cards[fly]!.counters["+1/+1"]).toBe(1);
    g = cast(g, "p2", shock(), "R", [{ kind: "card", id: fly }]);
    expect(g.players.p1!.counters.rad).toBe(1);
    // 0/0 sans marqueur : la créature meurt (actions d'état), sans autre prévention.
    expect(g.cards[fly]!.zone).toBe("graveyard");
  });

  it("Mutational Advantage : seuls les permanents avec des marqueurs gagnent hexproof et indestructible et sont protégés des blessures", () => {
    let g = toMain(newTestGame(2));
    let marked: string, plain: string;
    [g, marked] = put(g, "p1", bear("Marqué"));
    [g, plain] = put(g, "p1", bear("Sans marqueur"), 1);
    g = cast(g, "p1", growth(), "G", [{ kind: "card", id: marked }]);
    g = cast(g, "p1", real("Mutational Advantage"), "GGU");
    // La prolifération se choisit à la résolution : on choisit le permanent marqué.
    const spell = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    expect(spell).toBeDefined();
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [marked] }));
    expect(g.cards[marked]!.counters["+1/+1"]).toBe(2);
    expect(hasKeyword(g, g.cards[marked]!, "Hexproof")).toBe(true);
    expect(hasKeyword(g, g.cards[marked]!, "Indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[plain]!, "Hexproof")).toBe(false);
    // Des blessures sans cible : prévenues pour le permanent marqué seulement (« those permanents », fixés à la résolution).
    g = cast(g, "p2", fakeCard("Electrickery", { typeLine: "Instant", manaCost: "{1}{R}", oracleText: "Electrickery deals 2 damage to each creature." }), "RR");
    expect(g.cards[marked]!.damage ?? 0).toBe(0);
    expect(g.cards[plain]!.zone).toBe("graveyard");
  });
});
