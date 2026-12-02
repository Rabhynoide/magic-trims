import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { parseToken } from "../src/effects-helpers.js";
import { selfToTilde } from "../src/text.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

const card = (name: string, typeLine: string, oracleText: string, extra = {}) => fakeCard(name, { typeLine, oracleText, ...extra });

describe("Jetons : motifs groupés", () => {
  it("une capacité entre guillemets garde ses phrases (Mercenary)", () => {
    const r = parseSpellEffects('Create a 1/1 red Mercenary creature token with "{T}: Target creature you control gets +1/+0 until end of turn. Activate only as a sorcery."', "Nezumi Linkbreaker");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "token", token: { subtypes: ["Mercenary"], abilities: ["{T}: Target creature you control gets +1/+0 until end of turn. Activate only as a sorcery."] } });
  });

  it("conditions « if you gained life / N or more life / attacked this turn » (intervening if)", () => {
    const blood = card("Restless Bloodseeker", "Creature — Vampire", "At the beginning of your end step, if you gained life this turn, create a Blood token.");
    const angel = card("Valkyrie Harbinger", "Creature — Angel", "At the beginning of each end step, if you gained 4 or more life this turn, create a 4/4 white Angel creature token with flying and vigilance.");
    const raid = card("Nightsquad Commando", "Creature — Human Soldier", "When this creature enters, if you attacked this turn, create a 1/1 white Human Soldier creature token.");
    for (const c of [blood, angel, raid]) expect(cardSupport(c).unknown, c.name).toEqual([]);
  });

  it("Nightsquad Commando : le jeton n'arrive que si on a attaqué ce tour", () => {
    const commando = card("Nightsquad Commando", "Creature — Human Soldier", "When this creature enters, if you attacked this turn, create a 1/1 white Human Soldier creature token.", { power: "2", toughness: "2" });
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", commando);
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield.filter((x) => g.cards[x]!.isToken)).toHaveLength(0);
    // Après une déclaration d'attaquants, la condition (Raid) est remplie.
    let h = toMain(newTestGame(2));
    h = structuredClone(h);
    h.players.p1!.attackedTurn = h.turn.number;
    [h] = put(h, "p1", commando);
    h = resolveAll(h);
    expect(h.players.p1!.zones.battlefield.filter((x) => h.cards[x]!.isToken)).toHaveLength(1);
  });

  it("le contrôleur de la cible crée le jeton (Rapid Hybridization), jeton avec mots-clés pour un joueur ciblé", () => {
    const r = parseSpellEffects("Destroy target creature. It can't be regenerated. That creature's controller creates a 3/3 green Frog Lizard creature token.", "Rapid Hybridization");
    expect(r.unknown).toEqual([]);
    expect(r.effects.at(-1)).toMatchObject({ type: "token", who: { controllerOf: 0 }, token: { subtypes: ["Frog", "Lizard"] } });
    const t = parseSpellEffects("Target opponent creates a 3/3 green Dinosaur creature token with trample.", "Baffling End");
    expect(t.unknown).toEqual([]);
    expect(t.effects[0]).toMatchObject({ type: "token", who: { target: 0 }, token: { keywords: ["Trample"] } });
  });

  it("jeton créature enchantement (Tunnel Surveyor)", () => {
    expect(parseToken("1/1 white Glimmer enchantment creature token")).toMatchObject({ enchantment: true, artifact: false, subtypes: ["Glimmer"] });
    expect(parseToken("1/1 colorless Thopter artifact creature token with flying")).toMatchObject({ artifact: true });
    expect(cardSupport(card("Tunnel Surveyor", "Creature — Human Scout", "When this creature enters, create a 1/1 white Glimmer enchantment creature token.")).unknown).toEqual([]);
  });

  it("« Sacrifice a token » en coût", () => {
    expect(cardSupport(card("Hardened Tactician", "Creature — Human Soldier", "{1}, Sacrifice a token: Draw a card.")).unknown).toEqual([]);
  });

  it("Aura Mutation : X = valeur de mana de l'enchantement détruit", () => {
    const aura = card("Aura Mutation", "Instant", "Destroy target enchantment. Create X 1/1 green Saproling creature tokens, where X is that enchantment's mana value.", { manaCost: "{3}{G}", manaValue: 4 });
    expect(cardSupport(aura).unknown).toEqual([]);
    let g = toMain(newTestGame(2));
    let ench: string, spell: string;
    [g, ench] = put(g, "p2", card("Gros Enchantement", "Enchantment", "", { manaCost: "{2}{W}", manaValue: 3 }));
    [g, spell] = inHand(g, "p1", aura, 0);
    g = mana(g, "p1", "CCCG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ench }] });
    g = resolveAll(g);
    expect(g.cards[ench]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.battlefield.filter((x) => g.cards[x]!.isToken)).toHaveLength(3);
  });

  it("nom court « X of Y » dans le texte (Kiora of Fire and Ashes, Rosie Cotton of South Lane)", () => {
    expect(selfToTilde("When Kiora enters, create a 5/5 red Dragon creature token with flying.", "Kiora of Fire and Ashes")).toBe("When ~ enters, create a 5/5 red Dragon creature token with flying.");
    expect(selfToTilde("When Rosie Cotton enters, create a Food token.", "Rosie Cotton of South Lane")).toBe("When ~ enters, create a Food token.");
    void creatureStats;
  });
});
