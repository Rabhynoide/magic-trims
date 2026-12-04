import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, fails, place, real, resolveAll, toMain } from "./mister-fantastic-helpers.js";

const addMana = (g: GameState, pool: string): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
};
const free = (name = "Gratuit") => fakeCard(name, { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." });
/** Met une carte (données données) directement au cimetière du joueur 1. */
function toGraveyard(g: GameState, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = place(g, card, "hand", "p1", n);
  g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}

describe("Mister Fantastic : cartes lancées depuis le cimetière", () => {
  it("Seize the Day en rétrospective : lancé pour {2}{R}, puis exilé", () => {
    let g = toMain(newTestGame(2));
    let bear: string, seize: string;
    [g, bear] = place(g, fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), "battlefield", "p1", 0);
    g.cards[bear]!.tapped = true;
    [g, seize] = toGraveyard(g, real("Seize the Day"), 0);
    // Sans rétrospective, impossible depuis le cimetière.
    expect(fails(g, "p1", { type: "castSpell", cardId: seize, targets: [{ kind: "card", id: bear }] })).toMatch(/commandant|main/);
    g = addMana(g, "RRR");
    g = act(g, "p1", { type: "castSpell", cardId: seize, graveyardCast: "flashback", targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(g.cards[bear]!.tapped).toBe(false);
    expect(g.cards[seize]!.zone).toBe("exile");
    expect(g.players.p1!.manaPool.R).toBe(0);
  });

  it("une rétrospective refusée sans le mana, et une carte sans rétrospective est refusée", () => {
    let g = toMain(newTestGame(2));
    let seize: string, plain: string;
    [g, seize] = toGraveyard(g, real("Seize the Day"), 0);
    [g, plain] = toGraveyard(g, free(), 0);
    expect(fails(g, "p1", { type: "castSpell", cardId: seize, graveyardCast: "flashback", targets: [{ kind: "card", id: seize }] })).toBeTruthy();
    expect(fails(g, "p1", { type: "castSpell", cardId: plain, graveyardCast: "flashback" })).toMatch(/rétrospective/);
  });

  it("Perturbation : Malevolent Hermit revient transformé (face Benevolent Geist) pour {2}{U}", () => {
    let g = toMain(newTestGame(2));
    let hermit: string;
    [g, hermit] = toGraveyard(g, real("Malevolent Hermit // Benevolent Geist"), 0);
    g = addMana(g, "UUU");
    g = act(g, "p1", { type: "castSpell", cardId: hermit, graveyardCast: "disturb" });
    g = resolveAll(g);
    expect(g.cards[hermit]!.zone).toBe("battlefield");
    expect(g.cards[hermit]!.faceIndex).toBe(1);
    expect(g.players.p1!.manaPool.U).toBe(0);
  });

  it("Underworld Breach : échappée = coût de mana + trois autres cartes exilées", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Underworld Breach"), "battlefield");
    let spell: string;
    const fillers: string[] = [];
    [g, spell] = toGraveyard(g, fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "You gain 1 life." }), 0);
    for (let i = 0; i < 3; i++) {
      let id: string;
      [g, id] = toGraveyard(g, free(`Reste ${i}`), 0);
      fillers.push(id);
    }
    g = addMana(g, "R");
    expect(fails(g, "p1", { type: "castSpell", cardId: spell, graveyardCast: "escape", escapeExile: fillers.slice(0, 2) })).toMatch(/exactement 3/);
    g = act(g, "p1", { type: "castSpell", cardId: spell, graveyardCast: "escape", escapeExile: fillers });
    g = resolveAll(g);
    for (const id of fillers) expect(g.cards[id]!.zone).toBe("exile");
    // L'échappée ne l'exile pas : il retourne au cimetière.
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("Convoke : les créatures engagées paient {1} ou un mana de leur couleur", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, spell: string;
    [g, a] = place(g, fakeCard("Blanc 1", { typeLine: "Creature — Soldier", power: "1", toughness: "1", colors: ["W"] }), "battlefield", "p1", 0);
    [g, b] = place(g, fakeCard("Blanc 2", { typeLine: "Creature — Soldier", power: "1", toughness: "1", colors: ["W"] }), "battlefield", "p1", 0);
    [g, c] = place(g, fakeCard("Vert", { typeLine: "Creature — Elf", power: "1", toughness: "1", colors: ["G"] }), "battlefield", "p1", 0);
    [g, spell] = place(g, fakeCard("Test Convoke", { typeLine: "Instant", manaCost: "{2}{W}{W}", colors: ["W"], oracleText: "Convoke\nYou gain 1 life." }), "hand", "p1", 0);
    g = addMana(g, "C");
    const life = g.players.p1!.life;
    // Deux blancs paient {W}{W}, le vert paie {1}, un {C} paie le dernier {1}.
    g = act(g, "p1", { type: "castSpell", cardId: spell, convoke: [a, b, c] });
    g = resolveAll(g);
    expect(g.cards[a]!.tapped && g.cards[b]!.tapped && g.cards[c]!.tapped).toBe(true);
    expect(g.players.p1!.life).toBe(life + 1);
    expect(g.players.p1!.manaPool.C).toBe(0);
  });

  it("support : rétrospective, convocation, perturbation, échappée reconnues", () => {
    for (const n of ["Seize the Day", "Galvanic Iteration", "Underworld Breach", "Malevolent Hermit // Benevolent Geist"]) {
      const level = cardSupport(real(n)).level;
      // Le Hermit reste partiel (ses autres lignes viennent dans un autre lot).
      if (n.startsWith("Malevolent")) expect(cardSupport(real(n)).unknown.join()).not.toMatch(/Disturb/);
      else expect(level, n).toBe("full");
    }
  });
});

describe("Mister Fantastic : copier un sort ou une capacité", () => {
  it("Cosmic Crucible copie un sort non-créature, une seule fois par tour", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Cosmic Crucible"), "battlefield");
    const cast = (state: GameState, accept: boolean): GameState => {
      let id: string;
      [state, id] = place(state, free(), "hand", "p1", 0);
      state = act(state, "p1", { type: "castSpell", cardId: id });
      // La capacité facultative attend la réponse.
      for (let i = 0; i < 10 && state.stack.length > 0; i++) {
        const top = state.cards[state.stack.at(-1)!]!;
        if (top.ability?.awaitingDecision) state = act(state, "p1", { type: "decideOptional", cardId: top.instanceId, accept });
        else state = act(state, state.priority!.playerId, { type: "passPriority" });
      }
      return state;
    };
    const life = g.players.p1!.life;
    g = cast(g, true);
    expect(g.players.p1!.life).toBe(life + 2);
    g = cast(g, true);
    expect(g.players.p1!.life).toBe(life + 3);
  });

  it("Galvanic Iteration : le prochain éphémère ou rituel lancé ce tour est copié", () => {
    let g = toMain(newTestGame(2));
    let galvanic: string, spell: string;
    [g, galvanic] = place(g, { ...real("Galvanic Iteration") } as CardData, "hand", "p1", 0);
    g = addMana(g, "UR");
    g = act(g, "p1", { type: "castSpell", cardId: galvanic });
    g = resolveAll(g);
    expect(g.delayedTriggers?.length).toBe(1);
    const life = g.players.p1!.life;
    [g, spell] = place(g, free(), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    // 603.7 / 707.10 : la capacité retardée va sur la pile au-dessus du sort ; la copie est faite à sa résolution.
    expect(g.stack).toHaveLength(2);
    expect(g.cards[g.stack[1]!]!.ability).toBeTruthy();
    expect(g.stack.some((id) => g.cards[id]!.spellCopy)).toBe(false);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 2);
    expect(g.delayedTriggers).toBeUndefined();
    // Une seule fois.
    [g, spell] = place(g, free(), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 3);
  });

  it("Mister Fantastic copie deux fois une capacité déclenchée qu'il contrôle", () => {
    let g = toMain(newTestGame(2));
    let mf: string;
    [g, mf] = place(g, real("Mister Fantastic"), "battlefield");
    [g] = place(g, fakeCard("Fontaine", { typeLine: "Artifact", oracleText: "At the beginning of combat on your turn, you gain 1 life." }), "battlefield", "p1", 0);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    const trigger = g.stack.find((id) => g.cards[id]!.ability?.sourceName === "Fontaine")!;
    expect(trigger).toBeTruthy();
    g = addMana(g, "RGWU");
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: mf, index: 0, targets: [{ kind: "card", id: trigger }] });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 3);
  });
});

describe("Mister Fantastic : jouer des cartes exilées et regarder le dessus", () => {
  it("Expressive Iteration : une carte en main, une dessous, une exilée jouable ce tour", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = place(g, { ...real("Expressive Iteration"), manaCost: "" } as CardData, "hand", "p1", 0);
    const [a, b, c] = g.players.p1!.zones.library.slice(0, 3) as [string, string, string];
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("stack");
    // Première décision : la carte pour la main ; seconde : celle du dessous.
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [b] });
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [a] });
    g = resolveAll(g);
    expect(g.cards[b]!.zone).toBe("hand");
    expect(g.cards[a]!.zone).toBe("library");
    expect(g.players.p1!.zones.library.at(-1)).toBe(a);
    expect(g.cards[c]!.zone).toBe("exile");
    expect(g.cards[c]!.castPermission).toMatchObject({ caster: "p1", turn: g.turn.number });
  });

  it("Flow State : deux cartes en main si un éphémère et un rituel sont au cimetière", () => {
    const run = (withBoth: boolean): number => {
      let g = toMain(newTestGame(2));
      if (withBoth) {
        [g] = toGraveyard(g, fakeCard("Éphémère", { typeLine: "Instant" }), 0);
        [g] = toGraveyard(g, fakeCard("Rituel", { typeLine: "Sorcery" }), 0);
      }
      let spell: string;
      [g, spell] = place(g, { ...real("Flow State"), manaCost: "" } as CardData, "hand", "p1", 0);
      const top = g.players.p1!.zones.library.slice(0, 3);
      const hand = g.players.p1!.zones.hand.length;
      g = act(g, "p1", { type: "castSpell", cardId: spell });
      g = resolveAll(g);
      g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: withBoth ? [top[0]!, top[1]!] : [top[0]!] });
      // Deux cartes restantes : leur ordre au-dessous est demandé (401.4) ; une seule : rien à ranger.
      const order = g.cards[spell]!.cardChoice;
      expect(order?.kind).toBe(withBoth ? undefined : "order");
      if (order) g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: order.options });
      g = resolveAll(g);
      return g.players.p1!.zones.hand.length - (hand - 1);
    };
    expect(run(false)).toBe(1);
    expect(run(true)).toBe(2);
  });

  it("Jeska's Will : exile les trois cartes du dessus, jouables ce tour", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = place(g, { ...real("Jeska's Will"), manaCost: "" } as CardData, "hand", "p1", 0);
    const top = g.players.p1!.zones.library.slice(0, 3);
    g = act(g, "p1", { type: "castSpell", cardId: spell, modes: [1] });
    g = resolveAll(g);
    for (const id of top) {
      expect(g.cards[id]!.zone).toBe("exile");
      expect(g.cards[id]!.castPermission).toMatchObject({ caster: "p1", lands: true });
    }
  });
});
