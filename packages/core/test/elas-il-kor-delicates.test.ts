import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";

// Deck Elas il-Kor, Sadistic Pilgrim : les cartes délicates (déclenchements supplémentaires, copies de jetons).
// Oracle exact (Scryfall).
const ORACLE = {
  "Teysa Karlov": {
    t: "Legendary Creature — Human Advisor",
    o: "If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.\nCreature tokens you control have vigilance and lifelink.",
    p: "2",
    d: "4",
  },
  "Ocelot Pride": {
    t: "Creature — Cat Mercenary",
    o: "First strike, lifelink\nAt the beginning of your end step, if you gained life this turn, create a 1/1 white Cat creature token. Then if you have the city's blessing, for each token you control that entered this turn, create a token that's a copy of it.\nAscend (If you control ten or more permanents, you get the city's blessing for the rest of the game.)",
    p: "1",
    d: "1",
  },
} as const;

function real(name: keyof typeof ORACLE): CardData {
  const c = ORACLE[name];
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "", manaValue: 0, power: c.p, toughness: c.d });
}

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte de la main du joueur, réécrite avec `card`, déplacée dans `to`. */
function place(g: GameState, playerId: string, card: CardData, to: "battlefield" | "hand", n = 0): [GameState, string] {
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

const resolveAll = (g: GameState) => advanceUntil(g, (s) => s.stack.length === 0, 60);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2" });
/** « Zulaport » : un permanent dont la capacité se déclenche à la mort d'une autre créature de son contrôleur. */
const mourner = () => fakeCard("Pleureur", { typeLine: "Creature — Human Cleric", power: "1", toughness: "1", oracleText: "Whenever another creature you control dies, each opponent loses 1 life." });
const artist = () => fakeCard("Artiste", { typeLine: "Creature — Vampire", power: "0", toughness: "1", oracleText: "Whenever this creature or another creature dies, each opponent loses 1 life." });

function destroy(g: GameState, target: string): GameState {
  let spell: string;
  [g, spell] = place(g, "p1", fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}", manaValue: 1 }), "hand", 0);
  g = mana(g, "p1", "B");
  g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: target }] } as GameAction);
  return resolveAll(g);
}

function wrath(g: GameState): GameState {
  let spell: string;
  [g, spell] = place(g, "p1", fakeCard("Colère", { typeLine: "Sorcery", oracleText: "Destroy all creatures.", manaCost: "{W}", manaValue: 1 }), "hand", 0);
  g = mana(g, "p1", "W");
  g = act(g, "p1", { type: "castSpell", cardId: spell } as GameAction);
  return resolveAll(g);
}

describe("Elas il-Kor : cartes délicates", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const name of Object.keys(ORACLE) as (keyof typeof ORACLE)[]) expect(cardSupport(real(name)).level, name).toBe("full");
  });

  it("sans Teysa Karlov, la mort d'une créature déclenche une fois", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g] = place(g, "p1", mourner(), "battlefield", 0);
    [g, b] = place(g, "p1", bear(), "battlefield", 0);
    const life = g.players.p2!.life;
    g = destroy(g, b);
    expect(g.players.p2!.life).toBe(life - 1);
  });

  it("Teysa Karlov : une capacité déclenchée par une mort se déclenche une fois de plus", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g] = place(g, "p1", real("Teysa Karlov"), "battlefield", 0);
    [g] = place(g, "p1", mourner(), "battlefield", 0);
    [g, b] = place(g, "p1", bear(), "battlefield", 0);
    const life = g.players.p2!.life;
    g = destroy(g, b);
    expect(g.players.p2!.life).toBe(life - 2);
  });

  it("Teysa Karlov : la capacité « quand ~ meurt » de la créature elle-même aussi (603.10a)", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g] = place(g, "p1", real("Teysa Karlov"), "battlefield", 0);
    [g, b] = place(g, "p1", fakeCard("Ours fidèle", { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "When this creature dies, you gain 3 life." }), "battlefield", 0);
    const life = g.players.p1!.life;
    g = destroy(g, b);
    expect(g.players.p1!.life).toBe(life + 6);
  });

  it("Teysa Karlov : la mort d'une créature adverse double aussi ma capacité ; pas celle d'un permanent adverse", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g] = place(g, "p1", real("Teysa Karlov"), "battlefield", 0);
    [g] = place(g, "p1", artist(), "battlefield", 0);
    [g] = place(g, "p2", artist(), "battlefield", 0);
    [g, b] = place(g, "p2", bear(), "battlefield", 0);
    const l1 = g.players.p1!.life;
    const l2 = g.players.p2!.life;
    g = destroy(g, b);
    // Mon Artiste : deux fois ; celui de l'adversaire : une fois.
    expect(g.players.p2!.life).toBe(l2 - 2);
    expect(g.players.p1!.life).toBe(l1 - 1);
  });

  it("Teysa Karlov : une capacité qui ne vient pas d'une mort n'est pas doublée", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g] = place(g, "p1", real("Teysa Karlov"), "battlefield", 0);
    [g] = place(g, "p1", fakeCard("Gardien", { typeLine: "Creature — Human", power: "1", toughness: "1", oracleText: "Whenever another creature you control leaves the battlefield, you gain 1 life." }), "battlefield", 0);
    [g, b] = place(g, "p1", bear(), "battlefield", 0);
    let spell: string;
    [g, spell] = place(g, "p1", fakeCard("Bannissement", { typeLine: "Instant", oracleText: "Exile target creature.", manaCost: "{W}", manaValue: 1 }), "hand", 0);
    g = mana(g, "p1", "W");
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: b }] } as GameAction);
    g = resolveAll(g);
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.players.p1!.life).toBe(life + 1);
  });

  it("Teysa Karlov : un départ vers le cimetière qui est une mort est doublé", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g] = place(g, "p1", real("Teysa Karlov"), "battlefield", 0);
    [g] = place(g, "p1", fakeCard("Gardien", { typeLine: "Creature — Human", power: "1", toughness: "1", oracleText: "Whenever another creature you control leaves the battlefield, you gain 1 life." }), "battlefield", 0);
    [g, b] = place(g, "p1", bear(), "battlefield", 0);
    const life = g.players.p1!.life;
    g = destroy(g, b);
    expect(g.players.p1!.life).toBe(life + 2);
  });

  it("Teysa Karlov morte en même temps que les autres créatures voit encore ces morts (603.10a)", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, "p1", real("Teysa Karlov"), "battlefield", 0);
    [g] = place(g, "p1", artist(), "battlefield", 0);
    [g] = place(g, "p1", bear(), "battlefield", 0);
    const life = g.players.p2!.life;
    g = wrath(g);
    // Trois créatures meurent (Teysa, l'Artiste, l'Ours) : l'Artiste se déclenche deux fois pour chacune.
    expect(g.players.p2!.life).toBe(life - 6);
  });

  it("deux Teysa Karlov : trois déclenchements", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g] = place(g, "p1", real("Teysa Karlov"), "battlefield", 0);
    // Une seconde, non légendaire (règle des légendes) : même texte.
    [g] = place(g, "p1", { ...real("Teysa Karlov"), name: "Teysa bis", typeLine: "Creature — Human Advisor" }, "battlefield", 0);
    [g] = place(g, "p1", mourner(), "battlefield", 0);
    [g, b] = place(g, "p1", bear(), "battlefield", 0);
    const life = g.players.p2!.life;
    g = destroy(g, b);
    expect(g.players.p2!.life).toBe(life - 3);
  });
});

describe("Ocelot Pride", () => {
  const atEndStepDone = (g: GameState) => advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length === 0 && !s.pendingTriggers?.length, 40);
  const gainLife = (g: GameState) => {
    g = structuredClone(g);
    g.players.p1!.lifeGainedThisTurn = { turn: g.turn.number, amount: 1 };
    return g;
  };
  const tokens = (g: GameState) => g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);

  it("sans vie gagnée ce tour : rien", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, "p1", real("Ocelot Pride"), "battlefield", 0);
    g = atEndStepDone(g);
    expect(tokens(g)).toHaveLength(0);
  });

  it("vie gagnée, sans la bénédiction de la cité : un seul jeton Chat 1/1 blanc", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, "p1", real("Ocelot Pride"), "battlefield", 0);
    g = atEndStepDone(gainLife(g));
    const made = tokens(g);
    expect(made).toHaveLength(1);
    const cat = g.cardData[g.cards[made[0]!]!.cardId]!;
    expect(cat.typeLine).toMatch(/Cat/);
    expect(g.players.p1!.citysBlessing).toBeFalsy();
  });

  it("avec la bénédiction : une copie de chaque jeton arrivé ce tour (le Chat compris), pas des anciens", () => {
    let g = toMain(newTestGame(2));
    let old: string, fresh: string;
    [g] = place(g, "p1", real("Ocelot Pride"), "battlefield", 0);
    [g, old] = place(g, "p1", fakeCard("Soldat", { typeLine: "Token Creature — Soldier", power: "1", toughness: "1" }), "battlefield", 0);
    [g, fresh] = place(g, "p1", fakeCard("Esprit", { typeLine: "Token Creature — Spirit", power: "1", toughness: "1", oracleText: "Flying" }), "battlefield", 0);
    g = structuredClone(g);
    g.cards[old]!.isToken = true;
    g.cards[old]!.enteredTurn = g.turn.number - 1;
    g.cards[fresh]!.isToken = true;
    g.cards[fresh]!.enteredTurn = g.turn.number;
    g.players.p1!.citysBlessing = true;
    g = atEndStepDone(gainLife(g));
    const names = tokens(g).map((id) => g.cardData[g.cards[id]!.cardId]!.name).sort();
    // Soldat (ancien, pas copié), Esprit + sa copie, Chat + sa copie.
    expect(names.filter((n) => n === "Soldat")).toHaveLength(1);
    expect(names.filter((n) => n === "Esprit")).toHaveLength(2);
    expect(tokens(g).filter((id) => /Cat/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))).toHaveLength(2);
  });

  it("le Chat qui fait le dixième permanent donne la bénédiction à temps (702.131b)", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, "p1", real("Ocelot Pride"), "battlefield", 0);
    // Neuf permanents avant le Chat.
    g = act(g, "p1", { type: "draw", count: 5 });
    for (let i = 0; i < 8; i++) [g] = place(g, "p1", fakeCard(`Terrain ${i}`, { typeLine: "Land" }), "battlefield", 0);
    expect(g.players.p1!.zones.battlefield).toHaveLength(9);
    expect(g.players.p1!.citysBlessing).toBeFalsy();
    g = atEndStepDone(gainLife(g));
    expect(g.players.p1!.citysBlessing).toBe(true);
    expect(tokens(g).filter((id) => /Cat/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))).toHaveLength(2);
  });
});

describe("« If you don't have the city's blessing » (lecture commune avec Ocelot Pride)", () => {
  const elevator = () => fakeCard("Ascenseur", { typeLine: "Artifact", oracleText: "Ascend (If you control ten or more permanents, you get the city's blessing for the rest of the game.)\n{T}: Add {G}, {U}, or {R}. If you don't have the city's blessing, you lose 1 life." });

  for (const blessed of [false, true]) {
    it(`capacité de mana : ${blessed ? "pas de perte avec" : "1 PV perdu sans"} la bénédiction`, () => {
      let g = toMain(newTestGame(2));
      let el: string;
      [g, el] = place(g, "p1", elevator(), "battlefield", 0);
      if (blessed) {
        g = structuredClone(g);
        g.players.p1!.citysBlessing = true;
      }
      const life = g.players.p1!.life;
      g = act(g, "p1", { type: "activateAbility", cardId: el, index: 0, manaChoice: "G" } as GameAction);
      expect(g.players.p1!.life).toBe(blessed ? life : life - 1);
    });
  }
});
