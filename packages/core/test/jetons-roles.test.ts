import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

const card = (name: string, typeLine: string, oracleText: string, extra = {}) => fakeCard(name, { typeLine, oracleText, ...extra });

const cursedCourtier = card("Cursed Courtier", "Creature — Human Noble", "Lifelink\nWhen this creature enters, create a Cursed Role token attached to it. (Enchanted creature is 1/1.)", { power: "4", toughness: "4", manaCost: "{2}{W}", manaValue: 3 });
const faunsbane = card("Faunsbane Troll", "Creature — Troll", "When this creature enters, create a Monster Role token attached to it. (Enchanted creature gets +1/+1 and has trample.)", { power: "3", toughness: "3", manaCost: "{2}{G}", manaValue: 3 });
const witchsMark = card("Witch's Mark", "Sorcery", "You may discard a card. If you do, draw two cards.\nCreate a Wicked Role token attached to up to one target creature you control. (If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1. When this token is put into a graveyard, each opponent loses 1 life.)", { manaCost: "{1}{B}", manaValue: 2 });
const asinine = card("Asinine Antics", "Sorcery", "You may cast this spell as though it had flash if you pay {2} more to cast it.\nFor each creature your opponents control, create a Cursed Role token attached to that creature. (If you control another Role on it, put that one into the graveyard. Enchanted creature is 1/1.)", { manaCost: "{3}{U}", manaValue: 4 });
const royalTreatment = card("Royal Treatment", "Instant", "Target creature you control gains hexproof until end of turn. Create a Royal Role token attached to that creature. (If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1 and has ward {1}.)", { manaCost: "{G}", manaValue: 1 });
const monstrousRage = card("Monstrous Rage", "Instant", "Target creature gets +2/+0 until end of turn. Create a Monster Role token attached to it. (If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1 and has trample.)", { manaCost: "{R}", manaValue: 1 });
const bear = card("Bear", "Creature — Bear", "", { power: "2", toughness: "2" });
const youngHeroHost = card("Embereth Veteran", "Creature — Human Knight", "{1}, Sacrifice this creature: Create a Young Hero Role token attached to another target creature. (If you control another Role on it, put that one into the graveyard. Enchanted creature has \"Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it.\")", { power: "2", toughness: "1", manaCost: "{1}{R}", manaValue: 2 });

const rolesOf = (g: ReturnType<typeof newTestGame>, host: string) =>
  Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.attachedTo === host && /Role/.test(g.cardData[c.cardId]!.typeLine));

describe("Jetons Rôle (111.10j-r, 303.7)", () => {
  it("les cartes à Rôle sont gérées", () => {
    for (const c of [cursedCourtier, faunsbane, witchsMark, youngHeroHost, royalTreatment, monstrousRage]) expect(cardSupport(c).unknown, c.name).toEqual([]);
  });

  it("lecture : « up to one target creature you control », « it », « for each creature … attached to that creature »", () => {
    const r = parseSpellEffects("Create a Wicked Role token attached to up to one target creature you control.", "Witch's Mark");
    expect(r.effects).toEqual([{ type: "roleToken", role: "Wicked", host: { target: 0 } }]);
    expect(r.targets[0]).toMatchObject({ upTo: true });
    expect(parseSpellEffects("Target creature gets +2/+0 until end of turn. Create a Monster Role token attached to it.", "Monstrous Rage").unknown).toEqual([]);
    expect(parseSpellEffects("For each creature your opponents control, create a Cursed Role token attached to that creature.", "Asinine Antics").effects[0]).toMatchObject({ type: "roleToken", role: "Cursed", host: { each: { types: ["creature"] } } });
  });

  it("Cursed Courtier : le Rôle Cursed rend la créature 1/1 (111.10j)", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", cursedCourtier);
    g = resolveAll(g);
    const roles = rolesOf(g, id);
    expect(roles).toHaveLength(1);
    expect(g.cardData[roles[0]!.cardId]!.name).toBe("Cursed");
    expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 1, toughness: 1 });
  });

  it("Faunsbane Troll : le Rôle Monster donne +1/+1 et le piétinement (111.10k)", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", faunsbane);
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[id]!, "Trample")).toBe(true);
  });

  it("303.7a : un second Rôle du même contrôleur sur le même permanent envoie le plus ancien au cimetière", () => {
    let g = toMain(newTestGame(2));
    let host: string, royal: string, rage: string;
    [g, host] = put(g, "p1", bear);
    [g, royal] = inHand(g, "p1", royalTreatment, 0);
    [g, rage] = inHand(g, "p1", monstrousRage, 1);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: royal, targets: [{ kind: "card", id: host }] });
    g = resolveAll(g);
    const first = rolesOf(g, host);
    expect(first).toHaveLength(1);
    expect(g.cardData[first[0]!.cardId]!.name).toBe("Royal");
    expect(creatureStats(g, g.cards[host]!)).toMatchObject({ power: 3, toughness: 3 });
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: rage, targets: [{ kind: "card", id: host }] });
    g = resolveAll(g);
    const second = rolesOf(g, host);
    expect(second).toHaveLength(1);
    expect(g.cardData[second[0]!.cardId]!.name).toBe("Monster");
    expect(g.cards[first[0]!.instanceId]?.zone).not.toBe("battlefield");
    // +2/+0 jusqu'à la fin du tour, +1/+1 du Rôle Monster.
    expect(creatureStats(g, g.cards[host]!)).toMatchObject({ power: 5, toughness: 3 });
  });

  it("Wicked : quand le jeton va au cimetière, chaque adversaire perd 1 PV (111.10q)", () => {
    const wickedSpell = card("Shatter the Oath", "Instant", "Create a Wicked Role token attached to up to one target creature you control. (If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1. When this token is put into a graveyard, each opponent loses 1 life.)", { manaCost: "{B}", manaValue: 1 });
    let g = toMain(newTestGame(2));
    let host: string, wicked: string, royal: string;
    [g, host] = put(g, "p1", bear);
    [g, wicked] = inHand(g, "p1", wickedSpell, 0);
    [g, royal] = inHand(g, "p1", royalTreatment, 1);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: wicked, targets: [{ kind: "card", id: host }] });
    g = resolveAll(g);
    const life = g.players.p2!.life;
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: royal, targets: [{ kind: "card", id: host }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(life - 1);
  });

  it("Asinine Antics : un Rôle Cursed sur chaque créature adverse", () => {
    let g = toMain(newTestGame(2));
    let b1: string, b2: string, spell: string;
    [g, b1] = put(g, "p2", bear);
    [g, b2] = put(g, "p2", bear, 0);
    [g, spell] = inHand(g, "p1", asinine, 0);
    g = mana(g, "p1", "CCCU");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    for (const b of [b1, b2]) {
      expect(rolesOf(g, b)).toHaveLength(1);
      expect(creatureStats(g, g.cards[b]!)).toMatchObject({ power: 1, toughness: 1 });
    }
  });

  it("Young Hero : la capacité donnée est lue (« if its toughness is 3 or less »)", () => {
    expect(cardSupport(card("Young Hero", "Token Enchantment — Aura Role", 'Enchant creature\nEnchanted creature has "Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it."')).unknown).toEqual([]);
  });
});
