import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { flipCoin } from "../src/pile-ou-face.js";
import { nextRandom } from "../src/rng.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import type { Target } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { parseWard } from "../src/triggers-corps.js";
import { advanceUntil, fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import deck from "./rakdos-delicates-oracle.json" with { type: "json" };

// Deck Rakdos, the Showstopper : les cartes délicates (pile ou face remplacé, copies, remplacements, exil lié).
// Oracle exact (Scryfall), généré par scripts/deck-oracle.mts.
const DECK = deck as unknown as CardData[];

function real(name: string): CardData {
  const c = DECK.find((d) => d.name === name);
  if (!c) throw new Error(`carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost ?? "", manaValue: 0, power: c.power, toughness: c.toughness });
}

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte de la main du joueur, réécrite avec `card`, déplacée dans `to`. */
function place(g: GameState, playerId: string, card: CardData, to: "battlefield" | "hand" | "graveyard", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  if (to !== "hand") g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true });
  if (to === "battlefield") delete g.cards[id]!.summoningSick;
  return [g, id];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}

const resolveAll = (g: GameState) => advanceUntil(g, (s) => s.stack.length === 0 && !s.replacementChoice, 60);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
function settle(g: GameState, pick?: (c: GameState["cards"][string]) => Target[] | undefined, max = 80): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets || c.newTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? (waiting.newTargets ? (waiting.targets ?? []) : []) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

/** Une graine dont le premier tirage donne `win` (`nextRandom(graine).value < 0.5` = gagné). */
function seedFor(...wins: boolean[]): number {
  for (let seed = 1; ; seed++) {
    let st = seed;
    let ok = true;
    for (const w of wins) {
      const r = nextRandom(st);
      st = r.state;
      if ((r.value < 0.5) !== w) ok = false;
    }
    if (ok) return seed;
  }
}

const bear = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, ...extra });
const tokensOf = (g: GameState, p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
const card = (id: string): Target => ({ kind: "card", id });

describe("Rakdos, the Showstopper : cartes délicates", () => {
  it("toutes les cartes délicates sont gérées", () => {
    const manques = DECK.map((c) => [c.name, cardSupport(c)] as const).filter(([, s]) => s.level !== "full");
    expect(manques.map(([n, s]) => `${n} : ${s.unknown.join(" | ")}`)).toEqual([]);
  });

  it("Krark's Thumb : deux pièces, le joueur garde celle qu'il veut (gagnée par défaut)", () => {
    let g = newTestGame(2);
    [g] = place(g, "p1", real("Krark's Thumb"), "battlefield");
    for (let seed = 1; seed < 30; seed++) {
      const h = structuredClone(g);
      h.rngState = seed;
      const a = nextRandom(seed);
      const b = nextRandom(a.state);
      const won = flipCoin(h, "p1");
      expect(won).toBe(a.value < 0.5 || b.value < 0.5);
      expect(h.rngState).toBe(b.state);
      // Préférence « perdre » : le joueur garde une pièce perdue s'il y en a une.
      const k = structuredClone(g);
      k.rngState = seed;
      expect(flipCoin(k, "p1", { prefer: false })).toBe(a.value < 0.5 && b.value < 0.5);
    }
    // Sans le Pouce : une seule pièce.
    const solo = newTestGame(2);
    solo.rngState = 7;
    expect(flipCoin(solo, "p1")).toBe(nextRandom(7).value < 0.5);
  });

  it("« Whenever you win a coin flip » se déclenche sur un tirage gagné", () => {
    let g = newTestGame(2);
    [g] = place(g, "p1", fakeCard("Chanceux", { typeLine: "Enchantment", oracleText: "Whenever you win a coin flip, you gain 1 life." }), "battlefield");
    let seed = 1;
    while (nextRandom(seed).value >= 0.5) seed++;
    g = toMain(g);
    let spell: string;
    [g, spell] = place(g, "p1", fakeCard("Pièce", { typeLine: "Sorcery", oracleText: "Flip a coin.", manaCost: "", manaValue: 0 }), "hand");
    g.rngState = seed;
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: spell } as GameAction);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 1);
  });

  it("The Darkness Crystal : la créature adverse qui meurt est exilée (+2 PV), puis revient engagée sous mon contrôle avec deux marqueurs +1/+1", () => {
    let g = toMain(newTestGame(2));
    let crystal: string, foe: string, mine: string;
    [g, crystal] = place(g, "p1", real("The Darkness Crystal"), "battlefield");
    [g, foe] = place(g, "p2", bear("Ours adverse"), "battlefield");
    [g, mine] = place(g, "p1", bear("Mon ours"), "battlefield");
    const life = g.players.p1!.life;
    let spell: string;
    [g, spell] = place(g, "p1", fakeCard("Colère", { typeLine: "Sorcery", oracleText: "Destroy all creatures.", manaCost: "{W}", manaValue: 1 }), "hand");
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "castSpell", cardId: spell } as GameAction);
    g = settle(g);
    expect(g.cards[foe]!.zone).toBe("exile");
    expect(g.cards[foe]!.exiledWith).toBe(crystal);
    expect(g.cards[mine]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(life + 2);
    g = mana(g, "p1", "BBCCCC");
    g = act(g, "p1", { type: "activateAbility", cardId: crystal, index: 0, targets: [card(foe)] });
    g = settle(g);
    const back = g.cards[foe]!;
    expect(back.zone).toBe("battlefield");
    expect(back.controllerId).toBe("p1");
    expect(back.tapped).toBe(true);
    expect(back.counters["+1/+1"]).toBe(2);
  });

  it("Valgavoth : les cartes adverses vont en exil au lieu du cimetière, jouables pendant mon tour en payant des PV", () => {
    let g = toMain(newTestGame(2));
    let valg: string, foe: string, mine: string;
    [g, valg] = place(g, "p1", real("Valgavoth, Terror Eater"), "battlefield");
    [g, foe] = place(g, "p2", bear("Ours adverse", { manaValue: 3, manaCost: "{2}{G}" }), "battlefield");
    [g, mine] = place(g, "p1", bear("Mon ours"), "battlefield");
    const kill = (g: GameState, victim: string): GameState => {
      let spell: string;
      [g, spell] = place(g, "p1", fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}", manaValue: 1 }), "hand");
      g = mana(g, "p1", "B");
      g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(victim)] } as GameAction);
      return settle(g);
    };
    g = kill(g, mine);
    g = kill(g, foe);
    // Ma créature et mes sorts vont dans mon cimetière ; la carte adverse est exilée, liée à Valgavoth.
    expect(g.cards[mine]!.zone).toBe("graveyard");
    expect(g.cards[foe]!.zone).toBe("exile");
    expect(g.cards[foe]!.exiledWith).toBe(valg);
    // Une carte défaussée par l'adversaire (de sa main) : exilée aussi.
    const hand = g.players.p2!.zones.hand[0]!;
    g = act(g, "p2", { type: "moveCard", cardId: hand, to: "graveyard", force: true });
    expect(g.cards[hand]!.zone).toBe("exile");
    // Pendant mon tour : jouable en payant des PV égaux à sa valeur de mana (3), sans mana.
    expect(g.cards[foe]!.castPermission?.lifeForMv).toBe(true);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: foe } as GameAction);
    g = settle(g);
    expect(g.cards[foe]!.zone).toBe("battlefield");
    expect(g.cards[foe]!.controllerId).toBe("p1");
    expect(g.players.p1!.life).toBe(life - 3);
  });

  it("Valgavoth : garde « sacrifier trois permanents non-terrains »", () => {
    const w = parseWard("Ward—Sacrifice three nonland permanents.");
    expect(w?.permanent?.count).toBe(3);
    expect(w?.permanent?.filter.notTypes).toContain("land");
  });

  it("Ardyn : au début du combat, exile une carte de créature d'un cimetière et crée un jeton copie 5/5 Démon noir", () => {
    let g = toMain(newTestGame(2));
    let dead: string;
    [g] = place(g, "p1", real("Ardyn, the Usurper"), "battlefield");
    [g, dead] = place(g, "p2", fakeCard("Elfe", { typeLine: "Creature — Elf Druid", power: "1", toughness: "1", manaCost: "{G}", manaValue: 1, colors: ["G"], oracleText: "{T}: Add {G}." }), "graveyard");
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, () => [card(dead)]);
    expect(g.cards[dead]!.zone).toBe("exile");
    const [tok] = tokensOf(g, "p1");
    expect(tok).toBeDefined();
    const t = g.cards[tok!]!;
    expect(creatureStats(g, t)).toMatchObject({ power: 5, toughness: 5 });
    const ch = characteristics(g, t);
    expect(ch.colors).toEqual(["B"]);
    expect(ch.subtypes).toEqual(["Demon"]);
  });

  it("Abyssal Harvester : copie Cauchemar de la carte morte ce tour, les autres Cauchemars sont exilés", () => {
    let g = toMain(newTestGame(2));
    let harvester: string, old: string, dead: string;
    [g, harvester] = place(g, "p1", real("Abyssal Harvester"), "battlefield");
    [g, old] = place(g, "p1", bear("Vieux cauchemar", { typeLine: "Creature — Bear Nightmare" }), "battlefield");
    g.cards[old]!.isToken = true;
    [g, dead] = place(g, "p2", bear("Ours mort"), "battlefield");
    // Une carte mise au cimetière ce tour (par la destruction).
    let spell: string;
    [g, spell] = place(g, "p1", fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}", manaValue: 1 }), "hand");
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(dead)] } as GameAction);
    g = settle(g);
    expect(g.cards[dead]!.zone).toBe("graveyard");
    g = act(g, "p1", { type: "activateAbility", cardId: harvester, index: 0, targets: [card(dead)] });
    g = settle(g);
    expect(g.cards[dead]!.zone).toBe("exile");
    expect(g.cards[old]?.zone ?? "gone").not.toBe("battlefield");
    const toks = tokensOf(g, "p1");
    expect(toks).toHaveLength(1);
    const ch = characteristics(g, g.cards[toks[0]!]!);
    expect(ch.subtypes).toEqual(expect.arrayContaining(["Bear", "Nightmare"]));
  });

  it("Abyssal Harvester : une carte arrivée au cimetière un tour précédent n'est pas une cible", () => {
    let g = toMain(newTestGame(2));
    let harvester: string, dead: string;
    [g, harvester] = place(g, "p1", real("Abyssal Harvester"), "battlefield");
    [g, dead] = place(g, "p2", bear("Ours ancien"), "graveyard");
    g.cards[dead]!.graveyardTurn = g.turn.number - 1;
    expect(() => act(g, "p1", { type: "activateAbility", cardId: harvester, index: 0, targets: [card(dead)] })).toThrow();
  });

  it("Mirror March : un jeton copie par tirage gagné, avec la célérité, exilés à l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, "p1", real("Mirror March"), "battlefield");
    let b: string;
    [g, b] = place(g, "p1", bear("Ours"), "hand");
    g = mana(g, "p1", "GC");
    g = act(g, "p1", { type: "castSpell", cardId: b } as GameAction);
    for (let i = 0; i < 10 && !g.stack.some((id) => g.cards[id]!.ability); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    // Deux tirages gagnés puis un perdu : deux jetons.
    g.rngState = seedFor(true, true, false);
    g = settle(g);
    expect(g.cards[b]!.zone).toBe("battlefield");
    const toks = tokensOf(g, "p1");
    expect(toks).toHaveLength(2);
    for (const id of toks) {
      expect(g.cards[id]!.cardId).toBe(g.cards[b]!.cardId);
      expect(hasKeyword(g, g.cards[id]!, "Haste")).toBe(true);
    }
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length === 0, 60);
    g = settle(g);
    for (const id of toks) expect(g.cards[id]?.zone ?? "gone").not.toBe("battlefield");
  });

  it("Krark, the Thumbless : tirage perdu, le sort retourne en main ; gagné, il est copié", () => {
    for (const win of [false, true]) {
      let g = toMain(newTestGame(2));
      [g] = place(g, "p1", real("Krark, the Thumbless"), "battlefield");
      let spell: string;
      [g, spell] = place(g, "p1", fakeCard("Choc", { typeLine: "Instant", oracleText: "Choc deals 2 damage to any target.", manaCost: "{R}", manaValue: 1 }), "hand");
      g = mana(g, "p1", "R");
      const life = g.players.p2!.life;
      g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] } as GameAction);
      g.rngState = seedFor(win);
      g = settle(g, (c) => (c.ability ? [{ kind: "player", id: "p2" }] : undefined));
      if (win) {
        expect(g.players.p2!.life).toBe(life - 4);
        expect(g.cards[spell]!.zone).toBe("graveyard");
      } else {
        expect(g.players.p2!.life).toBe(life);
        expect(g.cards[spell]!.zone).toBe("hand");
      }
    }
  });

  it("Impulsive Maneuvers : tirage gagné, blessures de combat doublées une fois ; perdu, prévenues", () => {
    for (const win of [true, false]) {
      let g = toMain(newTestGame(2));
      [g] = place(g, "p1", real("Impulsive Maneuvers"), "battlefield");
      let atk: string;
      [g, atk] = place(g, "p1", bear("Attaquant", { power: "3", toughness: "3" }), "battlefield");
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: atk, defender: "p2" }] });
      g.rngState = seedFor(win);
      const life = g.players.p2!.life;
      g = settle(g);
      for (let i = 0; i < 6 && g.turn.step !== "endCombat"; i++) g = settle(nextStepNoBlocks(g));
      expect(g.players.p2!.life).toBe(win ? life - 6 : life);
    }
  });

  it("Captive Audience : arrive sous le contrôle de l'adversaire choisi", () => {
    let g = toMain(newTestGame(3));
    let ench: string;
    [g, ench] = place(g, "p1", real("Captive Audience"), "hand");
    g = mana(g, "p1", "BRCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: ench } as GameAction);
    g = settle(g);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "p3" });
    g = settle(g);
    expect(g.cards[ench]!.zone).toBe("battlefield");
    expect(g.cards[ench]!.controllerId).toBe("p3");
  });
});

