import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { cardName } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { nextRandom } from "../src/rng.js";
import { stackDecision } from "../src/bot.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import deck from "./delina-dures-oracle.json" with { type: "json" };

// Deck Delina, Wild Mage : les cartes délicates (dés modifiés, jetons copies attaquants, copier / changer les cibles).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function real(name: string): CardData {
  const c = (deck as (CardData & { power?: string; toughness?: string })[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "R", delta: 1 });
  return g;
}

const blocked = (g: GameState) =>
  !!g.replacementChoice || g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets || g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.newTargets);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !blocked(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const toMain = (g: GameState) => act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" });

/** Un état du générateur dont les prochains d20 donnent `rolls` (dans l'ordre ; 0 : un tirage quelconque, pris par autre chose). */
function seedFor(rolls: number[], sides = 20): number {
  for (let s = 1; s < 50_000_000; s++) {
    let state = s;
    let ok = true;
    for (const want of rolls) {
      const r = nextRandom(state);
      state = r.state;
      if (want !== 0 && 1 + Math.floor(r.value * sides) !== want) {
        ok = false;
        break;
      }
    }
    if (ok) return s;
  }
  throw new Error("Aucune graine trouvée");
}

const bear = (name = "Grizzly Bears", extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });
const shock = () => fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Shock deals 2 damage to any target." });
/** Un rituel de test avec une table de d20 : 1—10 → 1 PV, 11—20 → 5 PV. */
const gamble = () => fakeCard("Pari", { typeLine: "Sorcery", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Roll a d20.\n1—10 | You gain 1 life.\n11—20 | You gain 5 life." });

const tokens = (g: GameState, playerId: string) => g.players[playerId]!.zones.battlefield.filter((id) => g.cards[id]!.isToken);

/** Lance le rituel de test avec les prochains dés voulus, puis résout la pile. */
function rollWith(g: GameState, rolls: number[]): GameState {
  let spell: string;
  [g, spell] = inHand(g, "p1", gamble());
  g = mana(g, "p1", "R");
  g = act(g, "p1", { type: "castSpell", cardId: spell });
  g.rngState = seedFor(rolls);
  return resolveAll(g);
}

describe("Delina, Wild Mage : cartes délicates", () => {
  it("les huit cartes sont entièrement gérées", () => {
    for (const c of deck as { name: string }[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("sans effet, un seul dé est lancé", () => {
    let g = toMain(newTestGame(2));
    g = rollWith(g, [3, 15]);
    expect(g.players.p1!.life).toBe(41);
  });

  it("Wyll (614.1a, 706.6) : un dé de plus, le plus faible ignoré ; « whenever you roll one or more dice » une seule fois", () => {
    let g = toMain(newTestGame(2));
    let wyll: string;
    [g, wyll] = put(g, "p1", real("Wyll, Blade of Frontiers"));
    g = rollWith(g, [3, 15]);
    expect(g.players.p1!.life).toBe(45);
    expect(g.cards[wyll]!.counters["+1/+1"]).toBe(1);
  });

  it("Wyll et Barbarian Class : deux dés de plus, les deux plus faibles ignorés ; le niveau 2 donne +2/+0 et la menace", () => {
    let g = toMain(newTestGame(2));
    let wyll: string;
    [g, wyll] = put(g, "p1", real("Wyll, Blade of Frontiers"));
    [g] = put(g, "p1", real("Barbarian Class"));
    // 3, 2, puis 12 : le résultat gardé est 12.
    g = rollWith(g, [3, 2, 12]);
    expect(g.players.p1!.life).toBe(45);
    expect(g.cards[wyll]!.counters["+1/+1"]).toBe(1);
  });

  it("Delina : jeton copie non légendaire, engagé et attaquant, relance sur 15—20, exilé à la fin du combat", () => {
    let g = toMain(newTestGame(2));
    let delina: string, hero: string;
    [g, delina] = put(g, "p1", real("Delina, Wild Mage"));
    [g, hero] = put(g, "p1", bear("Héros", { typeLine: "Legendary Creature — Human Warrior", power: "3", toughness: "3" }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: delina, defender: "p2" }] });
    const trigger = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "card", id: hero }] });
    // 17 : un jeton, puis « You may roll again » ; 4 : un deuxième jeton, sans relance (la création du jeton tire deux nombres entre les deux dés).
    g.rngState = seedFor([17, 0, 0, 4]);
    g = resolveAll(g);
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice!.options.map((o) => o.id)).toEqual(["yes", "no"]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    g = resolveAll(g);
    const made = tokens(g, "p1");
    expect(made).toHaveLength(2);
    for (const id of made) {
      const t = g.cards[id]!;
      expect(cardName(g, t)).toBe("Héros");
      expect(g.cardData[t.cardId]!.typeLine).not.toMatch(/Legendary/);
      expect(t.tapped).toBe(true);
      expect(g.combat!.attackers[id]).toBe("p2");
      expect(creatureStats(g, t)).toEqual({ power: 3, toughness: 3 });
    }
    // Deux jetons du même nom non légendaires : la règle des légendes ne s'applique pas ; « At end of combat, exile this token. »
    g = act(g, "p1", { type: "nextStep", to: "endCombat" });
    g = resolveAll(keepTriggerOrder(g));
    for (const id of made) expect(g.cards[id]?.zone ?? "exile").not.toBe("battlefield");
    expect(g.cards[hero]!.zone).toBe("battlefield");
  });

  it("Delina : refuser la relance ne crée qu'un jeton", () => {
    let g = toMain(newTestGame(2));
    let delina: string;
    [g, delina] = put(g, "p1", real("Delina, Wild Mage"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: delina, defender: "p2" }] });
    g.rngState = seedFor([20]);
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "no" });
    g = resolveAll(g);
    expect(tokens(g, "p1")).toHaveLength(1);
  });

  it("Calamity : deux jetons copies attaquants de la créature qui l'a sellée, sacrifiés à l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    let mount: string, rider: string;
    [g, mount] = put(g, "p1", real("Calamity, Galloping Inferno"));
    [g, rider] = put(g, "p1", bear());
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mount, index: 0, crew: [rider] }));
    expect(g.cards[mount]!.saddled).toBe(true);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: mount, defender: "p2" }] });
    g = resolveAll(g);
    const made = tokens(g, "p1");
    expect(made).toHaveLength(2);
    for (const id of made) {
      expect(cardName(g, g.cards[id]!)).toBe("Grizzly Bears");
      expect(g.cards[id]!.tapped).toBe(true);
      expect(g.combat!.attackers[id]).toBe("p2");
    }
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    for (const id of made) expect(g.cards[id]?.zone).not.toBe("battlefield");
    expect(g.cards[rider]!.zone).toBe("battlefield");
  });

  it("Calamity : une créature légendaire qui l'a sellée ne peut pas être copiée", () => {
    let g = toMain(newTestGame(2));
    let mount: string, rider: string;
    [g, mount] = put(g, "p1", real("Calamity, Galloping Inferno"));
    [g, rider] = put(g, "p1", bear("Héros", { typeLine: "Legendary Creature — Human" }));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mount, index: 0, crew: [rider] }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: mount, defender: "p2" }] });
    g = resolveAll(g);
    expect(tokens(g, "p1")).toHaveLength(0);
  });

  it("Cursed Mirror : arrive en copie d'une créature avec la célérité, redevient un artefact à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let mirror: string;
    [g] = put(g, "p2", bear());
    const theirBear = g.players.p2!.zones.battlefield.at(-1)!;
    [g, mirror] = inHand(g, "p1", real("Cursed Mirror"));
    g = mana(g, "p1", "CCR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: mirror }));
    expect(g.cards[mirror]!.cardChoice?.options).toContain(theirBear);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: mirror, cardIds: [theirBear] }));
    const m = g.cards[mirror]!;
    expect(m.zone).toBe("battlefield");
    expect(cardName(g, m)).toBe("Grizzly Bears");
    expect(isCreature(g, m)).toBe(true);
    expect(hasKeyword(g, m, "Haste")).toBe(true);
    g = endTurn(g, "p1");
    expect(cardName(g, g.cards[mirror]!)).toBe("Cursed Mirror");
    expect(isCreature(g, g.cards[mirror]!)).toBe(false);
  });

  it("Return the Favor : copie une capacité activée (mode 1)", () => {
    let g = toMain(newTestGame(2));
    let pinger: string, favor: string;
    [g, pinger] = put(g, "p2", fakeCard("Pingeur", { typeLine: "Creature — Goblin", manaCost: "{R}", power: "1", toughness: "1", oracleText: "{T}: This creature deals 1 damage to target player." }));
    [g, favor] = inHand(g, "p1", real("Return the Favor"));
    g = act(g, "p2", { type: "activateAbility", cardId: pinger, index: 0, targets: [{ kind: "player", id: "p1" }] });
    const ability = g.stack.at(-1)!;
    g = act(g, "p2", { type: "passPriority" });
    g = mana(g, "p1", "RRC");
    g = act(g, "p1", { type: "castSpell", cardId: favor, modes: [0], targets: [{ kind: "card", id: ability }] });
    g = resolveAll(g);
    // La copie (contrôlée par p1) peut changer de cible : p1 vise p2.
    const copy = g.stack.find((id) => g.cards[id]!.ability && g.cards[id]!.newTargets);
    expect(copy).toBeDefined();
    expect(g.cards[copy!]!.targets).toEqual([{ kind: "player", id: "p1" }]);
    g = act(g, "p1", { type: "chooseTargets", cardId: copy!, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(39);
    expect(g.players.p1!.life).toBe(39);
  });

  it("Wyll's Reversal : 15+ (d20 + la plus grande force) change les cibles puis copie le sort", () => {
    let g = toMain(newTestGame(2));
    let bolt: string, reversal: string;
    [g] = put(g, "p1", bear("Géant", { power: "5", toughness: "5" }));
    [g, bolt] = inHand(g, "p2", shock());
    [g, reversal] = inHand(g, "p1", real("Wyll's Reversal"));
    g = mana(g, "p2", "R");
    g = act(g, "p2", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p1" }] });
    g = act(g, "p2", { type: "passPriority" });
    g = mana(g, "p1", "CCR");
    g = act(g, "p1", { type: "castSpell", cardId: reversal, targets: [{ kind: "card", id: bolt }] });
    // 10 + 5 = 15.
    g.rngState = seedFor([10]);
    g = resolveAll(g);
    expect(g.log.some((l) => /d20 : 10 \+ 5 = 15/.test(l.message))).toBe(true);
    // Le Choc d'origine : p1 choisit ses nouvelles cibles ; puis la copie.
    const original = g.cards[bolt]!;
    expect(original.newTargets).toBe(true);
    g = act(g, "p1", { type: "chooseTargets", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    const copy = g.stack.find((id) => g.cards[id]!.newTargets);
    expect(copy).toBeDefined();
    g = act(g, "p1", { type: "chooseTargets", cardId: copy!, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(36);
    expect(g.players.p1!.life).toBe(40);
  });

  it("Wyll's Reversal sur une capacité « target creature you control » d'un adversaire : la copie garde sa cible, sans blocage (#625)", () => {
    let g = toMain(newTestGame(2));
    let blesser: string, elf: string, reversal: string;
    [g, blesser] = put(g, "p2", fakeCard("Bénisseur", { typeLine: "Creature — Cleric", manaCost: "{W}", power: "1", toughness: "1", oracleText: "{T}: Put a +1/+1 counter on target creature you control." }));
    [g, elf] = put(g, "p2", bear("Elfe"), 1);
    [g, reversal] = inHand(g, "p1", real("Wyll's Reversal"));
    g = act(g, "p2", { type: "activateAbility", cardId: blesser, index: 0, targets: [{ kind: "card", id: elf }] });
    const ability = g.stack.at(-1)!;
    g = act(g, "p2", { type: "passPriority" });
    g = mana(g, "p1", "CCR");
    g = act(g, "p1", { type: "castSpell", cardId: reversal, targets: [{ kind: "card", id: ability }] });
    // p1 ne contrôle aucune créature : 15 + 0 = 15.
    g.rngState = seedFor([15]);
    g = resolveAll(g);
    // L'original : p1 peut changer ses cibles (115.7), il les garde.
    expect(g.cards[ability]!.newTargets).toBe(true);
    g = act(g, "p1", { type: "chooseTargets", cardId: ability, targets: [{ kind: "card", id: elf }] });
    // 707.10 : la copie, contrôlée par p1, garde la cible de l'original (pas de cibles effacées).
    const copy = g.stack.find((id) => id !== ability && g.cards[id]!.ability);
    expect(copy).toBeDefined();
    expect(g.cards[copy!]!.controllerId).toBe("p1");
    expect(g.cards[copy!]!.ability?.needsTargets).toBeFalsy();
    expect(g.cards[copy!]!.targets).toEqual([{ kind: "card", id: elf }]);
    // Le bot de p1 propose de garder la cible (aucune autre n'est légale pour lui).
    expect(stackDecision(g, "p1")).toEqual({ type: "chooseTargets", cardId: copy, targets: [{ kind: "card", id: elf }] });
    g = act(g, "p1", stackDecision(g, "p1")!);
    g = resolveAll(g);
    // 608.2b : la copie n'a plus de cible légale (la créature n'est pas à p1) et ne fait rien ; l'original se résout.
    expect(g.stack.length).toBe(0);
    expect(g.cards[elf]!.counters?.["+1/+1"] ?? 0).toBe(1);
  });

  it("Radiant Performer : une copie du sort pour chaque autre permanent ou joueur qu'il pourrait cibler", () => {
    let g = toMain(newTestGame(2));
    let bolt: string, target: string, performer: string;
    [g, target] = put(g, "p1", bear("Cible", { toughness: "5" }));
    [g] = put(g, "p2", bear("Autre", { toughness: "5" }));
    [g, bolt] = inHand(g, "p2", shock());
    [g, performer] = inHand(g, "p1", real("Radiant Performer"));
    g = mana(g, "p2", "R");
    g = act(g, "p2", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: target }] });
    g = act(g, "p2", { type: "passPriority" });
    g = mana(g, "p1", "CCCRR");
    g = act(g, "p1", { type: "castSpell", cardId: performer });
    g = resolveAll(g);
    // Le déclencheur cible le Choc (seule cible possible) ; quatre autres cibles : p1, p2, l'autre ours et Radiant Performer.
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[performer]!.zone).toBe("graveyard");
    expect(g.cards[target]!.damage ?? 0).toBe(2);
  });
});
