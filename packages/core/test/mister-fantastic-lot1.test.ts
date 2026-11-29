import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, place, real, resolveAll, toMain } from "./mister-fantastic-helpers.js";

const mana = (g: GameState, pool: string): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
};
const bear = (name = "Bear") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"] });
/** Un éphémère gratuit : sert à « avoir lancé un sort non-créature ce tour ». */
const free = () => fakeCard("Gratuit", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life.", colors: [] });

function castFree(g: GameState): GameState {
  let id: string;
  [g, id] = place(g, free(), "hand", "p1", 0);
  g = act(g, "p1", { type: "castSpell", cardId: id });
  return resolveAll(g);
}
const hasSupport = (names: string[]) => {
  for (const n of names) expect(cardSupport(real(n)).level, n).toBe("full");
};

describe("Mister Fantastic : « si vous avez lancé un sort non-créature ce tour » au début du combat", () => {
  it("Mister Fantastic pioche au début du combat seulement après un sort non-créature", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Mister Fantastic"), "battlefield");
    let g2 = castFree(g);
    const hand = g2.players.p1!.zones.hand.length;
    g2 = resolveAll(act(g2, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(g2.players.p1!.zones.hand.length).toBe(hand + 1);
    // Sans sort non-créature : rien.
    const hand0 = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(g.players.p1!.zones.hand.length).toBe(hand0);
  });

  it("un sort de créature ne compte pas", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Mister Fantastic"), "battlefield");
    let id: string;
    [g, id] = place(g, fakeCard("Ours gratuit", { typeLine: "Creature — Bear", power: "1", toughness: "1", manaCost: "" }), "hand", "p1", 0);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(g.players.p1!.zones.hand.length).toBe(hand);
  });

  it("The Thing reçoit quatre marqueurs, Alicia crée un Trésor", () => {
    let g = toMain(newTestGame(2));
    let thing: string;
    [g, thing] = place(g, real("The Thing"), "battlefield");
    [g] = place(g, real("Alicia Masters, Skilled Sculptor"), "battlefield", "p1", 0);
    g = castFree(g);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(g.cards[thing]!.counters["+1/+1"]).toBe(4);
    const treasures = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Treasure");
    expect(treasures.length).toBe(1);
  });

  it("Human Torch gagne vol, double initiative et célérité", () => {
    let g = toMain(newTestGame(2));
    let torch: string;
    [g, torch] = place(g, real("Human Torch"), "battlefield");
    g = castFree(g);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(hasKeyword(g, g.cards[torch]!, "Flying")).toBe(true);
    expect(hasKeyword(g, g.cards[torch]!, "Double strike")).toBe(true);
    expect(hasKeyword(g, g.cards[torch]!, "Haste")).toBe(true);
  });
});

describe("Mister Fantastic : bonus et dégagement", () => {
  it("Jeskai Ascendancy donne +1/+1 et dégage les créatures", () => {
    let g = toMain(newTestGame(2));
    let ascendancy: string, ours: string;
    [g, ascendancy] = place(g, real("Jeskai Ascendancy"), "battlefield");
    [g, ours] = place(g, bear(), "battlefield", "p1", 0);
    g.cards[ours]!.tapped = true;
    g = castFree(g);
    // Deux capacités se déclenchent : on laisse la deuxième (piocher puis défausser) de côté, on les résout toutes.
    for (let i = 0; i < 6 && g.stack.length > 0; i++) {
      const top = g.cards[g.stack.at(-1)!]!;
      if (top.ability?.awaitingDecision) {
        g = act(g, "p1", { type: "decideOptional", cardId: top.instanceId, accept: false });
      }
      g = resolveAll(g);
    }
    expect(g.cards[ours]!.tapped).toBe(false);
    expect(creatureStats(g, g.cards[ours]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(ascendancy).toBeTruthy();
  });

  it("support : les lignes de cette PR sont reconnues", () => {
    hasSupport(["Jeskai Ascendancy", "Valley Floodcaller", "Hull Breach", "Nova Flame", "Flame On!", "Crystal, Inhuman Princess", "First Family", "Invisible Force Field"]);
  });
});

describe("Mister Fantastic : sorts", () => {
  it("Collective Effort : un marqueur sur chaque créature du joueur ciblé", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = place(g, bear("A"), "battlefield", "p1", 0);
    [g, b] = place(g, bear("B"), "battlefield", "p2", 0);
    [g, spell] = place(g, { ...real("Collective Effort"), manaCost: "" } as CardData, "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p1" }], modes: [2] } as never);
    g = resolveAll(g);
    expect(g.cards[a]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[b]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("Flame On! : autant de marqueurs que de cartes non-créature non-terrain au cimetière, et le vol", () => {
    let g = toMain(newTestGame(2));
    let ours: string, spell: string;
    [g, ours] = place(g, bear(), "battlefield", "p1", 0);
    // Deux cartes non-créature non-terrain et un terrain dans le cimetière.
    for (const [i, data] of [free(), free(), fakeCard("Forêt", { typeLine: "Basic Land — Forest" })].entries()) {
      let id: string;
      [g, id] = place(g, data, "hand", "p1", 0);
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
      expect(i).toBeGreaterThanOrEqual(0);
    }
    [g, spell] = place(g, { ...real("Flame On!"), manaCost: "" } as CardData, "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ours }] });
    g = resolveAll(g);
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(2);
    expect(hasKeyword(g, g.cards[ours]!, "Flying")).toBe(true);
  });

  it("Nova Flame : la créature inflige sa force (marqueurs compris) à chaque autre créature", () => {
    let g = toMain(newTestGame(2));
    let big: string, mine: string, theirs: string, spell: string;
    [g, big] = place(g, bear("Grosse"), "battlefield", "p1", 0);
    [g, mine] = place(g, fakeCard("Costaud", { typeLine: "Creature — Wall", power: "0", toughness: "9" }), "battlefield", "p1", 0);
    [g, theirs] = place(g, fakeCard("Costaud adverse", { typeLine: "Creature — Wall", power: "0", toughness: "9" }), "battlefield", "p2", 0);
    [g, spell] = place(g, { ...real("Nova Flame"), manaCost: "{X}{R}" } as CardData, "hand", "p1", 0);
    g = mana(g, "RRR");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 2, targets: [{ kind: "card", id: big }] } as never);
    g = resolveAll(g);
    expect(g.cards[big]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[mine]!.damage).toBe(4);
    expect(g.cards[theirs]!.damage).toBe(4);
    expect(g.cards[big]!.damage ?? 0).toBe(0);
  });

  it("Hull Breach : détruit l'artefact et l'enchantement ciblés", () => {
    let g = toMain(newTestGame(2));
    let art: string, ench: string, spell: string;
    [g, art] = place(g, fakeCard("Bibelot", { typeLine: "Artifact" }), "battlefield", "p2", 0);
    [g, ench] = place(g, fakeCard("Aura", { typeLine: "Enchantment" }), "battlefield", "p2", 0);
    [g, spell] = place(g, { ...real("Hull Breach"), manaCost: "" } as CardData, "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: art }, { kind: "card", id: ench }], modes: [2] } as never);
    g = resolveAll(g);
    expect(g.cards[art]!.zone).toBe("graveyard");
    expect(g.cards[ench]!.zone).toBe("graveyard");
  });

  it("First Family : pioche et gagne autant que de couleurs", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, bear(), "battlefield", "p1", 0);
    let spell: string;
    [g, spell] = place(g, { ...real("First Family"), manaCost: "" } as CardData, "hand", "p1", 0);
    const life = g.players.p1!.life;
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // Permanents : vert ; sort : bleu (First Family est {1}{W}{U}… ses couleurs comptent aussi).
    const colors = new Set(["G", ...real("First Family").colors]);
    expect(g.players.p1!.life).toBe(life + colors.size);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + colors.size);
  });
});

describe("Mister Fantastic : déclencheurs de lancement", () => {
  it("Crystal inflige autant de blessures que le sort a de couleurs", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Crystal, Inhuman Princess"), "battlefield");
    let spell: string;
    [g, spell] = place(g, fakeCard("Bicolore", { typeLine: "Instant", manaCost: "", colors: ["R", "U"], oracleText: "You gain 1 life." }), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(38);
  });

  it("Vivi Ornitier reçoit un marqueur et inflige 1 blessure à chaque adversaire", () => {
    let g = toMain(newTestGame(3));
    let vivi: string;
    [g, vivi] = place(g, real("Vivi Ornitier"), "battlefield");
    g = castFree(g);
    expect(g.cards[vivi]!.counters["+1/+1"]).toBe(1);
    expect(g.players.p2!.life).toBe(39);
    expect(g.players.p3!.life).toBe(39);
  });

  it("Invisible Force Field : jusqu'à quatre permanents deviennent indestructibles", () => {
    let g = toMain(newTestGame(2));
    let a: string, spell: string;
    [g, a] = place(g, bear(), "battlefield", "p1", 0);
    [g, spell] = place(g, { ...real("Invisible Force Field"), manaCost: "" } as CardData, "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }] });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[a]!, "Indestructible")).toBe(true);
    void endTurn;
  });
});

describe("Mister Fantastic : Valley Floodcaller et Seize the Day", () => {
  it("Valley Floodcaller : seules les Loutres (et Oiseaux, Grenouilles, Rats) reçoivent +1/+1 et se dégagent", () => {
    let g = toMain(newTestGame(2));
    let otter: string, ours: string;
    [g] = place(g, real("Valley Floodcaller"), "battlefield");
    [g, otter] = place(g, fakeCard("Loutre", { typeLine: "Creature — Otter", power: "1", toughness: "1" }), "battlefield", "p1", 0);
    [g, ours] = place(g, bear(), "battlefield", "p1", 0);
    g.cards[otter]!.tapped = true;
    g.cards[ours]!.tapped = true;
    g = castFree(g);
    expect(creatureStats(g, g.cards[otter]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(g.cards[otter]!.tapped).toBe(false);
    expect(creatureStats(g, g.cards[ours]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(g.cards[ours]!.tapped).toBe(true);
  });

  it("Seize the Day dégage la créature ciblée", () => {
    let g = toMain(newTestGame(2));
    let ours: string, spell: string;
    [g, ours] = place(g, bear(), "battlefield", "p1", 0);
    g.cards[ours]!.tapped = true;
    [g, spell] = place(g, { ...real("Seize the Day"), manaCost: "" } as CardData, "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ours }] });
    g = resolveAll(g);
    expect(g.cards[ours]!.tapped).toBe(false);
  });
});
