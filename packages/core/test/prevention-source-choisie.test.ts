import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// 609.7 / 615.8 / 615.9 : préventions qui visent « une source de ton choix », et « la prochaine fois » qu'une source infligerait des blessures.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("action acceptée");
  return r.error;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
/** Résout la pile jusqu'à un choix de carte en attente (renvoyé) ou une pile vide. */
function resolveUntilChoice(g: GameState): [GameState, string | undefined] {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) {
    const pending = g.stack.find((id) => g.cards[id]!.cardChoice);
    if (pending) return [g, pending];
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return [g, g.stack.find((id) => g.cards[id]!.cardChoice)];
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const creature = (name: string, colors: string[], power = "2") => fakeCard(name, { typeLine: "Creature — Bear", power, toughness: "2", colors });
const oracle = (name: string, typeLine: string, manaCost: string, oracleText: string) => fakeCard(name, { typeLine, manaCost, oracleText, colors: ["W"], manaValue: 1 });
const CIRCLE = oracle("Circle of Protection: Red", "Enchantment", "{1}{W}", "{1}: The next time a red source of your choice would deal damage to you this turn, prevent that damage.");
const PAY_NO_HEED = oracle("Pay No Heed", "Instant", "{W}", "Prevent all damage a source of your choice would deal this turn.");
const HEALING_GRACE = oracle("Healing Grace", "Instant", "{W}", "Prevent the next 3 damage that would be dealt to any target this turn by a source of your choice. You gain 3 life.");
const AWE_STRIKE = oracle("Awe Strike", "Instant", "{W}", "The next time target creature would deal damage this turn, prevent that damage. You gain life equal to the damage prevented this way.");

function attack(g: GameState, attackers: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender: "p2" })) });
}
const toDamage = (g: GameState) => act(g, "p1", { type: "nextStep", to: "combatDamage" });

describe("Prévention : une source de ton choix (609.7) et la prochaine fois (615.8)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [CIRCLE, PAY_NO_HEED, HEALING_GRACE]) expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
  });

  it("Circle of Protection: Red : seule une source rouge peut être choisie, et seule sa prochaine blessure est prévenue", () => {
    let g = newTestGame(2);
    let red: string, green: string, circle: string;
    [g, red] = put(g, "p1", creature("Ours rouge", ["R"]));
    [g, green] = put(g, "p1", creature("Ours vert", ["G"], "3"), 1);
    [g, circle] = put(g, "p2", CIRCLE);
    g = attack(g, [red, green]);
    g = mana(g, "p2", "C");
    g = act(g, "p2", { type: "activateAbility", cardId: circle, index: 0 });
    let pending: string | undefined;
    [g, pending] = resolveUntilChoice(g);
    expect(pending).toBeDefined();
    expect(g.cards[pending!]!.cardChoice!.options).toContain(red);
    expect(g.cards[pending!]!.cardChoice!.options).not.toContain(green);
    expect(refuse(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: [green] })).toBeTruthy();
    g = act(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: [red] });
    g = resolveAll(g);
    g = toDamage(g);
    // L'ours rouge est prévenu, l'ours vert inflige ses 3 blessures.
    expect(g.players.p2!.life).toBe(37);
    expect(g.damagePreventions?.[0]).toMatchObject({ once: true, used: true });
  });

  it("609.7a : la source d'une capacité sur la pile (sacrifiée) et un objet de la zone de commandement peuvent être choisis", () => {
    let g = newTestGame(2);
    let sapper: string, boss: string, circle: string;
    [g, sapper] = put(g, "p1", fakeCard("Sapeur", { typeLine: "Creature — Goblin", power: "1", toughness: "1", colors: ["R"], oracleText: "Sacrifice this creature: It deals 2 damage to each opponent." }));
    [g, boss] = inHand(g, "p1", fakeCard("Commandant rouge", { typeLine: "Legendary Creature — Goblin", power: "3", toughness: "3", colors: ["R"] }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: boss, to: "command", force: true });
    expect(g.cards[boss]!.zone).toBe("command");
    [g, circle] = put(g, "p2", CIRCLE);
    g = act(g, "p1", { type: "activateAbility", cardId: sapper, index: 0 });
    expect(g.cards[sapper]!.zone).toBe("graveyard");
    // p2 répond : la capacité du Sapeur est sur la pile, sa source est au cimetière.
    g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "C");
    g = act(g, "p2", { type: "activateAbility", cardId: circle, index: 0 });
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p1", { type: "passPriority" });
    const pending = g.stack.find((id) => g.cards[id]!.cardChoice);
    expect(pending).toBeDefined();
    expect(g.cards[pending!]!.cardChoice!.options).toContain(sapper);
    expect(g.cards[pending!]!.cardChoice!.options).toContain(boss);
    g = act(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: [sapper] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(40);
  });

  it("Pay No Heed : toutes les blessures de la source choisie sont prévenues jusqu'à la fin du tour", () => {
    let g = newTestGame(2);
    let bear: string, heed: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "4"));
    [g, heed] = inHand(g, "p2", PAY_NO_HEED);
    g = attack(g, [bear]);
    g = mana(g, "p2", "W");
    g = act(g, "p2", { type: "castSpell", cardId: heed });
    let pending: string | undefined;
    [g, pending] = resolveUntilChoice(g);
    g = act(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: [bear] });
    g = resolveAll(g);
    g = toDamage(g);
    expect(g.players.p2!.life).toBe(40);
    expect(g.log.map((l) => l.message).join("\n")).toMatch(/Pay No Heed : chaque fois que Ours infligerait des blessures ce tour, elles sont prévenues/);
    g = endTurn(g, "p1");
    expect(g.damagePreventions).toBeUndefined();
  });

  it("Healing Grace : seules 3 blessures de la source choisie sont prévenues pour la cible", () => {
    let g = newTestGame(2);
    let bear: string, grace: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "5"));
    [g, grace] = inHand(g, "p2", HEALING_GRACE);
    g = attack(g, [bear]);
    g = mana(g, "p2", "W");
    g = act(g, "p2", { type: "castSpell", cardId: grace, targets: [{ kind: "player", id: "p2" }] });
    let pending: string | undefined;
    [g, pending] = resolveUntilChoice(g);
    g = act(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: [bear] });
    g = resolveAll(g);
    g = toDamage(g);
    // 40 + 3 PV gagnés - (5 - 3) blessures.
    expect(g.players.p2!.life).toBe(41);
  });

  it("Awe Strike : la prochaine blessure de la créature ciblée est prévenue", () => {
    let g = newTestGame(2);
    let bear: string, strike: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "3"));
    [g, strike] = inHand(g, "p2", AWE_STRIKE);
    g = attack(g, [bear]);
    g = mana(g, "p2", "W");
    g = act(g, "p2", { type: "castSpell", cardId: strike, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    g = toDamage(g);
    // Aucune blessure subie, et 3 PV gagnés (la suite, 615.5).
    expect(g.players.p2!.life).toBe(43);
    expect(g.damagePreventions?.[0]).toMatchObject({ once: true, used: true });
  });

  it("Awe Strike : la créature qui piétine ne blesse ni le bloqueur ni le joueur (un seul événement, 615.8)", () => {
    let g = newTestGame(2);
    let wurm: string, wall: string, strike: string;
    [g, wurm] = put(g, "p1", fakeCard("Guivre", { typeLine: "Creature — Wurm", power: "5", toughness: "5", colors: ["G"], keywords: ["Trample"], oracleText: "Trample" }));
    [g, wall] = put(g, "p2", creature("Ours", ["G"], "2"));
    [g, strike] = inHand(g, "p2", AWE_STRIKE, 1);
    g = attack(g, [wurm]);
    g = mana(g, "p2", "W");
    g = act(g, "p2", { type: "castSpell", cardId: strike, targets: [{ kind: "card", id: wurm }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: wall, attackerId: wurm }] });
    g = toDamage(g);
    // Le joueur attaquant répartit : 2 au bloqueur, 3 au joueur.
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: wurm, blockers: { [wall]: 2 }, defender: 3 });
    expect(g.cards[wall]!.zone).toBe("battlefield");
    expect(g.cards[wall]!.damage ?? 0).toBe(0);
    // Aucune blessure au joueur, et 5 PV gagnés (2 + 3 prévenues).
    expect(g.players.p2!.life).toBe(45);
  });

  it("sans source possible, rien n'est demandé ni prévenu", () => {
    let g = newTestGame(2);
    let circle: string;
    [g, circle] = put(g, "p2", CIRCLE);
    g = mana(g, "p2", "C");
    g = act(g, "p2", { type: "activateAbility", cardId: circle, index: 0 });
    g = resolveAll(g);
    expect(g.log.map((l) => l.message).join("\n")).toMatch(/aucune source choisie/);
    expect(g.damagePreventions ?? []).toHaveLength(0);
  });
});

const CANDLES = oracle("Candles' Glow", "Instant — Arcane", "{1}{W}", "Prevent the next 3 damage that would be dealt to any target this turn. You gain life equal to the damage prevented this way.\nSplice onto Arcane {1}{W} (As you cast an Arcane spell, you may reveal this card from your hand and pay its splice cost. If you do, add this card's effects to that spell.)");
const TEST_OF_FAITH = oracle("Test of Faith", "Instant", "{1}{W}", "Prevent the next 3 damage that would be dealt to target creature this turn. For each 1 damage prevented this way, put a +1/+1 counter on that creature.");
const TEMPER = oracle("Temper", "Instant", "{X}{1}{W}", "Prevent the next X damage that would be dealt to target creature this turn. For each 1 damage prevented this way, put a +1/+1 counter on that creature.");
const DEFLECTING_PALM = fakeCard("Deflecting Palm", { typeLine: "Instant", manaCost: "{R}{W}", manaValue: 2, colors: ["R", "W"], oracleText: "The next time a source of your choice would deal damage to you this turn, prevent that damage. If damage is prevented this way, Deflecting Palm deals that much damage to that source's controller." });
const HONORABLE_PASSAGE = oracle("Honorable Passage", "Instant", "{1}{W}", "The next time a source of your choice would deal damage to any target this turn, prevent that damage. If damage from a red source is prevented this way, Honorable Passage deals that much damage to the source's controller.");

/** Lance un sort de p2 pendant l'attaque, choisit la source s'il le faut, puis passe aux blessures. */
function castAndChoose(g: GameState, spell: string, extra: Partial<Extract<GameAction, { type: "castSpell" }>>, choice?: string): GameState {
  g = act(g, "p2", { type: "castSpell", cardId: spell, ...extra });
  let pending: string | undefined;
  [g, pending] = resolveUntilChoice(g);
  if (pending) g = act(g, "p2", { type: "chooseCards", cardId: pending, cardIds: choice ? [choice] : [] });
  return toDamage(resolveAll(g));
}

describe("Prévention : la suite « prevented this way » (615.5)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [CANDLES, TEST_OF_FAITH, TEMPER, DEFLECTING_PALM, HONORABLE_PASSAGE, AWE_STRIKE]) expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
  });

  it("Candles' Glow : le gain de PV vaut les blessures réellement prévenues (2), pas le bouclier (3)", () => {
    let g = newTestGame(2);
    let bear: string, glow: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "2"));
    [g, glow] = inHand(g, "p2", CANDLES);
    g = attack(g, [bear]);
    g = mana(g, "p2", "WC");
    g = castAndChoose(g, glow, { targets: [{ kind: "player", id: "p2" }] });
    expect(g.players.p2!.life).toBe(42);
    expect(g.log.map((l) => l.message).join("\n")).toMatch(/Candles' Glow : 2 blessures prévenues/);
  });

  it("Awe Strike : son lanceur gagne autant de PV que les blessures prévenues", () => {
    let g = newTestGame(2);
    let bear: string, strike: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "3"));
    [g, strike] = inHand(g, "p2", AWE_STRIKE);
    g = attack(g, [bear]);
    g = mana(g, "p2", "W");
    g = castAndChoose(g, strike, { targets: [{ kind: "card", id: bear }] });
    expect(g.players.p2!.life).toBe(43);
  });

  it("Test of Faith : un marqueur +1/+1 par blessure prévenue sur le bloqueur ciblé", () => {
    let g = newTestGame(2);
    let bear: string, wall: string, faith: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "2"));
    [g, wall] = put(g, "p2", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "4" }));
    [g, faith] = inHand(g, "p2", TEST_OF_FAITH, 1);
    g = attack(g, [bear]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: wall, attackerId: bear }] });
    g = resolveAll(g);
    g = mana(g, "p2", "WC");
    g = castAndChoose(g, faith, { targets: [{ kind: "card", id: wall }] });
    expect(g.cards[wall]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[wall]!.damage ?? 0).toBe(0);
  });

  it("Temper : X = 1 ne prévient qu'une blessure, donc un seul marqueur", () => {
    let g = newTestGame(2);
    let bear: string, wall: string, temper: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "3"));
    [g, wall] = put(g, "p2", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "4" }));
    [g, temper] = inHand(g, "p2", TEMPER, 1);
    g = attack(g, [bear]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: wall, attackerId: bear }] });
    g = resolveAll(g);
    g = mana(g, "p2", "WCC");
    g = castAndChoose(g, temper, { x: 1, targets: [{ kind: "card", id: wall }] });
    expect(g.cards[wall]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[wall]!.damage).toBe(2);
  });

  it("Deflecting Palm : les blessures prévenues sont renvoyées au contrôleur de la source", () => {
    let g = newTestGame(2);
    let bear: string, palm: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "3"));
    [g, palm] = inHand(g, "p2", DEFLECTING_PALM);
    g = attack(g, [bear]);
    g = mana(g, "p2", "RW");
    g = castAndChoose(g, palm, {}, bear);
    expect(g.players.p2!.life).toBe(40);
    expect(g.players.p1!.life).toBe(37);
  });

  it("Honorable Passage : la suite n'a lieu que si la source est rouge", () => {
    for (const [colors, p1Life] of [[["R"], 37], [["G"], 40]] as const) {
      let g = newTestGame(2);
      let bear: string, passage: string;
      [g, bear] = put(g, "p1", creature("Ours", [...colors], "3"));
      [g, passage] = inHand(g, "p2", HONORABLE_PASSAGE);
      g = attack(g, [bear]);
      g = mana(g, "p2", "WC");
      g = castAndChoose(g, passage, { targets: [{ kind: "player", id: "p2" }] }, bear);
      expect(g.players.p2!.life, colors.join()).toBe(40);
      expect(g.players.p1!.life, colors.join()).toBe(p1Life);
    }
  });
});

const red = (name: string, typeLine: string, manaCost: string, oracleText: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine, manaCost, oracleText, colors: ["R"], manaValue: 2, ...extra });
const FLARING_PAIN = red("Flaring Pain", "Instant", "{1}{R}", "Damage can't be prevented this turn.\nFlashback {R} (You may cast this card from your graveyard for its flashback cost. Then exile it.)");
const COMBUST = red("Combust", "Instant", "{1}{R}", "This spell can't be countered.\nCombust deals 5 damage to target white or blue creature. The damage can't be prevented.");
const EXCRUCIATOR = red("Excruciator", "Creature — Avatar", "{6}{R}{R}", "Damage that would be dealt by this creature can't be prevented.", { power: "7", toughness: "7", manaValue: 8 });
const WILD_SLASH = red("Wild Slash", "Instant", "{R}", "Ferocious — If you control a creature with power 4 or greater, damage can't be prevented this turn.\nWild Slash deals 2 damage to any target.", { manaValue: 1 });
const DARKNESS = fakeCard("Darkness", { typeLine: "Instant", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Prevent all combat damage that would be dealt this turn." });
const SHIELDED = fakeCard("Gardien blanc", { typeLine: "Creature — Spirit", power: "2", toughness: "2", colors: ["W"], oracleText: "Prevent all damage that would be dealt to this creature." });

describe("Blessures qui ne peuvent pas être prévenues (615.12)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [FLARING_PAIN, COMBUST, EXCRUCIATOR, WILD_SLASH]) expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
  });

  it("Flaring Pain : Pay No Heed ne prévient plus rien ce tour, et l'effet cesse au nettoyage", () => {
    let g = newTestGame(2);
    let bear: string, pain: string, heed: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "3"));
    [g, pain] = inHand(g, "p1", FLARING_PAIN, 1);
    [g, heed] = inHand(g, "p2", PAY_NO_HEED);
    g = mana(g, "p1", "RC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: pain }));
    expect(g.damageUnpreventableTurn).toBe(true);
    g = attack(g, [bear]);
    g = mana(g, "p2", "W");
    g = castAndChoose(g, heed, {}, bear);
    expect(g.players.p2!.life).toBe(37);
    g = endTurn(g, "p1");
    expect(g.damageUnpreventableTurn).toBeUndefined();
  });

  it("Combust : ses blessures passent à travers une prévention de la créature", () => {
    let g = newTestGame(2);
    let guard: string, combust: string;
    [g, guard] = put(g, "p2", SHIELDED);
    [g, combust] = inHand(g, "p1", COMBUST);
    g = mana(g, "p1", "RC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: combust, targets: [{ kind: "card", id: guard }] }));
    expect(g.cards[guard]!.zone).toBe("graveyard");
  });

  it("sans « can't be prevented », la même prévention protège la créature (témoin)", () => {
    let g = newTestGame(2);
    let guard: string, bolt: string;
    [g, guard] = put(g, "p2", SHIELDED);
    [g, bolt] = inHand(g, "p1", red("Éclair", "Instant", "{R}", "Éclair deals 5 damage to target creature.", { manaValue: 1 }));
    g = mana(g, "p1", "R");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: guard }] }));
    expect(g.cards[guard]!.zone).toBe("battlefield");
  });

  it("Excruciator : ses blessures de combat ne sont pas prévenues par Darkness, celles d'une autre créature si", () => {
    let g = newTestGame(2);
    let exc: string, bear: string, dark: string;
    [g, exc] = put(g, "p1", EXCRUCIATOR);
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "2"), 1);
    [g, dark] = inHand(g, "p2", DARKNESS);
    g = attack(g, [exc, bear]);
    g = mana(g, "p2", "B");
    g = castAndChoose(g, dark, {});
    expect(g.players.p2!.life).toBe(33);
  });

  it("Wild Slash : la condition Ferocious est lue (sans créature de force 4, la prévention fonctionne)", () => {
    for (const [power, unpreventable] of [["4", true], ["2", undefined]] as const) {
      let g = newTestGame(2);
      let slash: string;
      [g] = put(g, "p1", creature("Ours", ["G"], power));
      [g, slash] = inHand(g, "p1", WILD_SLASH, 1);
      g = mana(g, "p1", "R");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: slash, targets: [{ kind: "player", id: "p2" }] }));
      expect(g.damageUnpreventableTurn, power).toBe(unpreventable);
      expect(g.players.p2!.life).toBe(38);
    }
  });
});

const INKSHIELD = oracle("Inkshield", "Instant", "{3}{W}{B}", "Prevent all combat damage that would be dealt to you this turn. For each 1 damage prevented this way, create a 2/1 white and black Inkling creature token with flying.");
const SHOCK = fakeCard("Choc", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Choc deals 2 damage to any target." });

describe("Prévention : jetons par blessure prévenue et préventions conditionnelles (615)", () => {
  it("Inkshield : un jeton Inkling par blessure de combat prévenue", () => {
    expect(cardSupport(INKSHIELD)).toMatchObject({ level: "full", unknown: [] });
    let g = newTestGame(2);
    let bear: string, shield: string;
    [g, bear] = put(g, "p1", creature("Ours", ["G"], "3"));
    [g, shield] = inHand(g, "p2", INKSHIELD);
    g = attack(g, [bear]);
    g = mana(g, "p2", "WBCCC");
    g = castAndChoose(g, shield, {});
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(40);
    const inklings = g.players.p2!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(inklings).toHaveLength(3);
  });

  it("« As long as … , prevent all damage that would be dealt to ~ » : seulement quand la condition est remplie", () => {
    const ward = fakeCard("Gardien", { typeLine: "Creature — Soldier", power: "2", toughness: "2", oracleText: "As long as you control an artifact, prevent all damage that would be dealt to this creature." });
    expect(cardSupport(ward)).toMatchObject({ level: "full", unknown: [] });
    const relic = fakeCard("Relique", { typeLine: "Artifact", oracleText: "" });
    for (const withArtifact of [true, false]) {
      let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
      let w: string, shock: string;
      [g, w] = put(g, "p1", ward);
      if (withArtifact) g = put(g, "p1", relic, 1)[0];
      [g, shock] = inHand(g, "p1", SHOCK, 2);
      g = mana(g, "p1", "R");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: w }] }));
      expect(g.cards[w]!.zone, `artefact : ${withArtifact}`).toBe(withArtifact ? "battlefield" : "graveyard");
    }
  });

  it("« During your turn, prevent all damage that would be dealt to you » : pendant le tour de son contrôleur seulement", () => {
    const sanctuary = fakeCard("Sanctuaire", { typeLine: "Enchantment", oracleText: "During your turn, prevent all damage that would be dealt to you." });
    expect(cardSupport(sanctuary)).toMatchObject({ level: "full", unknown: [] });
    for (const owner of ["p1", "p2"]) {
      let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
      let shock: string;
      g = put(g, owner, sanctuary)[0];
      [g, shock] = inHand(g, "p1", SHOCK, 1);
      g = mana(g, "p1", "R");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: owner }] }));
      expect(g.players[owner]!.life, owner).toBe(owner === "p1" ? 40 : 38);
    }
  });
});
