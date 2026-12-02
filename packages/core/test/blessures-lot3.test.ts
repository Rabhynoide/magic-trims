import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, refuse, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Blessures, lot 3 : « that was dealt damage this turn », « it deals that much damage », « blocks or becomes blocked by a creature, ~ deals N damage to that creature »,
// « deals damage to itself equal to its power », « deals N damage to that creature's controller », « If ~ was kicked, it deals N damage instead »,
// « deals damage to target player equal to the number of cards in that player's hand », « Sacrifice this creature: It deals damage equal to its power ». Texte Oracle exact.

const FATAL = fakeCard("Fatal Blow", { typeLine: "Instant", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Destroy target creature that was dealt damage this turn. It can't be regenerated." });
const STINGBLADE = fakeCard("Stingblade Assassin", { typeLine: "Creature — Faerie Assassin", manaCost: "{3}{B}", manaValue: 4, colors: ["B"], power: "3", toughness: "1", oracleText: "Flash\nFlying\nWhen this creature enters, destroy target creature an opponent controls that was dealt damage this turn." });
const SHINKA = fakeCard("Shinka Gatekeeper", { typeLine: "Creature — Ogre Warrior", manaCost: "{2}{R}", manaValue: 3, colors: ["R"], power: "3", toughness: "2", oracleText: "Whenever this creature is dealt damage, it deals that much damage to you." });
const CUR = fakeCard("Filthy Cur", { typeLine: "Creature — Dog", manaCost: "{1}{B}", manaValue: 2, colors: ["B"], power: "2", toughness: "2", oracleText: "Whenever this creature is dealt damage, you lose that much life." });
const RECKONER = fakeCard("Boros Reckoner", { typeLine: "Creature — Minotaur Wizard", manaCost: "{R/W}{R/W}{R/W}", manaValue: 3, colors: ["R", "W"], power: "3", toughness: "3", oracleText: "Whenever this creature is dealt damage, it deals that much damage to any target.\n{R/W}: This creature gains first strike until end of turn." });
const VIGILANTE = fakeCard("Somberwald Vigilante", { typeLine: "Creature — Human Warrior", manaCost: "{R}", manaValue: 1, colors: ["R"], power: "1", toughness: "1", oracleText: "Whenever this creature becomes blocked by a creature, this creature deals 1 damage to that creature." });
const INFERNO = fakeCard("Inferno Elemental", { typeLine: "Creature — Elemental", manaCost: "{4}{R}{R}", manaValue: 6, colors: ["R"], power: "4", toughness: "4", oracleText: "Whenever this creature blocks or becomes blocked by a creature, this creature deals 3 damage to that creature." });
const REPENTANCE = fakeCard("Repentance", { typeLine: "Sorcery", manaCost: "{2}{W}", manaValue: 3, colors: ["W"], oracleText: "Target creature deals damage to itself equal to its power." });
const WAVE = fakeCard("Wave of Reckoning", { typeLine: "Sorcery", manaCost: "{4}{W}", manaValue: 5, colors: ["W"], oracleText: "Each creature deals damage to itself equal to its power." });
const HEAT = fakeCard("Heat of Battle", { typeLine: "Enchantment", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], oracleText: "Whenever a creature blocks, this enchantment deals 1 damage to that creature's controller." });
const DINGUS = fakeCard("Dingus Staff", { typeLine: "Artifact", manaCost: "{4}", manaValue: 4, colors: [], oracleText: "Whenever a creature dies, this artifact deals 2 damage to that creature's controller." });
const BURST = fakeCard("Burst Lightning", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Kicker {4} (You may pay an additional {4} as you cast this spell.)\nBurst Lightning deals 2 damage to any target. If this spell was kicked, it deals 4 damage instead." });
const RUNEFLARE = fakeCard("Runeflare Trap", { typeLine: "Instant — Trap", manaCost: "{4}{R}{R}", manaValue: 6, colors: ["R"], oracleText: "If an opponent drew three or more cards this turn, you may pay {R} rather than pay this spell's mana cost.\nRuneflare Trap deals damage to target player equal to the number of cards in that player's hand." });
const SKYBREAKER = fakeCard("Skarrgan Skybreaker", { typeLine: "Creature — Giant Shaman", manaCost: "{4}{R}{R}{G}", manaValue: 7, colors: ["G", "R"], power: "3", toughness: "3", oracleText: "Bloodthirst 3 (If an opponent was dealt damage this turn, this creature enters with three +1/+1 counters on it.)\n{1}, Sacrifice this creature: It deals damage equal to its power to any target." });
const SHOCK = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Shock deals 2 damage to any target." });

const life = (g: ReturnType<typeof newTestGame>, id: string) => g.players[id]!.life;
const alive = (g: ReturnType<typeof newTestGame>, id: string) => g.cards[id]!.zone === "battlefield";

describe("Blessures lot 3 : lecture", () => {
  it("les cartes passent en « full »", () => {
    for (const c of [FATAL, STINGBLADE, SHINKA, CUR, RECKONER, VIGILANTE, INFERNO, REPENTANCE, WAVE, HEAT, DINGUS, BURST, SKYBREAKER]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("Blessures lot 3 : jeu", () => {
  it("Fatal Blow : seule une créature blessée ce tour est une cible légale", () => {
    let g = toMain(newTestGame(2));
    let bear: string, shock: string, fatal: string;
    [g, bear] = put(g, "p2", creature("Ours", 3, 3));
    [g, shock] = inHand(g, "p1", SHOCK);
    [g, fatal] = inHand(g, "p1", FATAL, 1);
    // Avant les blessures : la cible est refusée.
    expect(refuse(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: fatal, targets: [{ kind: "card", id: bear }] })).toMatch(/blessé/);
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: bear }] }));
    expect(alive(g, bear)).toBe(true);
    g = resolveAll(act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: fatal, targets: [{ kind: "card", id: bear }] }));
    expect(alive(g, bear)).toBe(false);
  });

  it("Shinka Gatekeeper : autant de blessures pour son contrôleur que celles subies", () => {
    let g = toMain(newTestGame(2));
    let shinka: string, shock: string;
    [g, shinka] = put(g, "p2", SHINKA);
    [g, shock] = inHand(g, "p1", SHOCK);
    const before = life(g, "p2");
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: shinka }] }));
    expect(life(g, "p2")).toBe(before - 2);
  });

  it("Filthy Cur : son contrôleur perd autant de PV", () => {
    let g = toMain(newTestGame(2));
    let cur: string, shock: string;
    [g, cur] = put(g, "p2", CUR);
    [g, shock] = inHand(g, "p1", SHOCK);
    const before = life(g, "p2");
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: cur }] }));
    expect(life(g, "p2")).toBe(before - 2);
  });

  it("Repentance : la créature s'inflige sa force (elle meurt si elle est assez fragile)", () => {
    let g = toMain(newTestGame(2));
    let big: string, small: string, rep: string;
    [g, big] = put(g, "p2", creature("Colosse", 5, 5));
    [g, small] = put(g, "p2", creature("Gobelin", 2, 2), 1);
    [g, rep] = inHand(g, "p1", REPENTANCE);
    g = resolveAll(act(mana(g, "p1", "WWW"), "p1", { type: "castSpell", cardId: rep, targets: [{ kind: "card", id: big }] }));
    expect(alive(g, big)).toBe(false); // 5 blessures sur 5 d'endurance : létale
    expect(alive(g, small)).toBe(true);
  });

  it("Wave of Reckoning : chaque créature s'inflige sa force", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, wave: string;
    [g, a] = put(g, "p1", creature("Garde", 1, 4));
    [g, b] = put(g, "p2", creature("Brute", 3, 3));
    [g, wave] = inHand(g, "p1", WAVE);
    g = resolveAll(act(mana(g, "p1", "WWWWW"), "p1", { type: "castSpell", cardId: wave }));
    expect(alive(g, a)).toBe(true);
    expect(g.cards[a]!.damage).toBe(1);
    expect(alive(g, b)).toBe(false);
  });

  it("Dingus Staff : 2 blessures au contrôleur de la créature morte", () => {
    let g = toMain(newTestGame(2));
    let victim: string, shock: string;
    [g] = put(g, "p1", DINGUS);
    [g, victim] = put(g, "p2", creature("Gobelin", 1, 1));
    [g, shock] = inHand(g, "p1", SHOCK);
    const before = life(g, "p2");
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: victim }] }));
    expect(alive(g, victim)).toBe(false);
    expect(life(g, "p2")).toBe(before - 2);
  });

  it("Burst Lightning : 2 blessures, 4 avec le kicker", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", BURST);
    const before = life(g, "p2");
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] }));
    expect(life(g, "p2")).toBe(before - 2);
    let spell2: string;
    [g, spell2] = inHand(g, "p1", BURST, 1);
    g = resolveAll(act(mana(g, "p1", "RRRRR"), "p1", { type: "castSpell", cardId: spell2, targets: [{ kind: "player", id: "p2" }], kicked: true }));
    expect(life(g, "p2")).toBe(before - 2 - 4);
  });

  it("Runeflare Trap : autant de blessures que de cartes en main du joueur visé", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", RUNEFLARE);
    const cards = g.players.p2!.zones.hand.length;
    const before = life(g, "p2");
    g = resolveAll(act(mana(g, "p1", "RRRRRR"), "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] }));
    expect(life(g, "p2")).toBe(before - cards);
  });

  it("Skarrgan Skybreaker : sacrifié, il inflige sa force (dernière information connue)", () => {
    let g = toMain(newTestGame(2));
    let sky: string;
    [g, sky] = put(g, "p1", SKYBREAKER);
    const before = life(g, "p2");
    g = act(mana(g, "p1", "R"), "p1", { type: "activateAbility", cardId: sky, index: 0, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(alive(g, sky)).toBe(false);
    expect(life(g, "p2")).toBe(before - 3);
  });
});

describe("Blessures lot 3 : combat", () => {
  it("Somberwald Vigilante : 1 blessure au bloqueur", () => {
    let g = toMain(newTestGame(2));
    let vig: string, blocker: string;
    [g, vig] = put(g, "p1", VIGILANTE);
    [g, blocker] = put(g, "p2", creature("Mur", 0, 3));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: vig, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: vig }] });
    g = resolveAll(g);
    expect(g.cards[blocker]!.damage).toBe(1);
  });

  it("Inferno Elemental : 3 blessures à l'attaquant quand il bloque, et au bloqueur quand il est bloqué", () => {
    let g = toMain(newTestGame(2));
    let atk: string, inferno: string;
    [g, atk] = put(g, "p1", creature("Loup", 2, 5));
    [g, inferno] = put(g, "p2", INFERNO);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: atk, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: inferno, attackerId: atk }] });
    g = resolveAll(g);
    expect(g.cards[atk]!.damage).toBe(3);
    expect(g.cards[inferno]!.damage ?? 0).toBe(0);
  });

  it("Heat of Battle : 1 blessure au contrôleur d'un bloqueur", () => {
    let g = toMain(newTestGame(2));
    let atk: string, blocker: string;
    [g] = put(g, "p1", HEAT);
    [g, atk] = put(g, "p1", creature("Loup", 2, 5));
    [g, blocker] = put(g, "p2", creature("Mur", 0, 3));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: atk, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    const before = life(g, "p2");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: atk }] });
    g = resolveAll(g);
    expect(life(g, "p2")).toBe(before - 1);
  });
});
