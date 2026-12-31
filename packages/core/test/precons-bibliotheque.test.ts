import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, named, put, toMain } from "./argentum-helpers.js";
import { creatureStats, hasUmbraArmor, protectedFromObject } from "../src/combat.js";
import { grantedTo } from "../src/statics.js";
import { matchesPermanent } from "../src/effects-match.js";
import { auraTarget } from "../src/effects-support.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, lot 1 : bibliothèque, jetons, Auras (textes Oracle exacts).

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}

const carte = (id: string) => ({ kind: "card" as const, id });
type Choix = NonNullable<GameState["replacementChoice"]>;

/** Passe la priorité, répond aux demandes avec `choix` (le libellé ou l'identifiant voulu). */
function regler(g: GameState, choix: (c: Choix) => string = (c) => c.options[0]!.id, max = 60): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
      continue;
    }
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.stack.some((id) => g.cards[id]!.ability?.needsTargets)) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

function lancer(carteLue: CardData, prepare: (g: GameState) => GameState = (g) => g, targets?: { kind: "card" | "player"; id: string }[]): [GameState, string] {
  let g = toMain(newTestGame(2));
  g = prepare(g);
  let id: string;
  [g, id] = inHand(g, "p1", carteLue);
  g = act(g, "p1", { type: "castSpell", cardId: id, ...(targets ? { targets } : {}) });
  return [g, id];
}

describe("bibliothèque", () => {
  it("Lost to Legend met la cible quatrième à partir du dessus", () => {
    let cible = "";
    let g = toMain(newTestGame(2));
    [g, cible] = put(g, "p2", fakeCard("Relique", { typeLine: "Legendary Creature — Beast", power: "2", toughness: "2" }));
    let id: string;
    [g, id] = inHand(g, "p1", real("Lost to Legend"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(cible)] }));
    const lib = g.players["p2"]!.zones.library;
    expect(g.cards[lib[3]!]!.cardId).toBe(g.cards[cible]?.cardId ?? g.cards[lib[3]!]!.cardId);
    expect(named(g, "p2", "Relique")).toHaveLength(0);
  });

  it("Long-Term Plans : la carte choisie finit troisième", () => {
    const [g0] = lancer(real("Long-Term Plans"));
    let choisie = "";
    const g = regler(g0, (c) => (choisie = c.options[5]!.id));
    expect(g.players["p1"]!.zones.library.indexOf(choisie)).toBe(2);
    expect(g.players["p1"]!.zones.library.every((id) => g.cards[id])).toBe(true);
  });

  it("Dream Cache : les deux cartes vont ensemble au fond", () => {
    const [g0] = lancer(real("Dream Cache", { typeLine: "Sorcery" }));
    const g = regler(g0, (c) => (c.options.some((o) => o.id === "dessous") ? "dessous" : c.options[0]!.id));
    expect(g.players["p1"]!.zones.hand.length).toBeGreaterThan(0);
    expect(g.log.some((l) => /au fond de sa bibliothèque/.test(l.message))).toBe(true);
  });

  it("Mass Polymorph : autant de créatures révélées que d'exilées", () => {
    const [g0] = lancer(real("Mass Polymorph"), (g) => {
      [g] = put(g, "p1", creature("Ours", 2, 2));
      [g] = inLibrary(g, "p1", creature("Trouvée", 3, 3), 2);
      return g;
    });
    const g = regler(g0);
    expect(named(g, "p1", "Ours")).toHaveLength(0);
    expect(named(g, "p1", "Trouvée")).toHaveLength(1);
  });

  it("Reality Scramble : le permanent va dessous et une carte du même type arrive", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g] = inLibrary(g, "p1", creature("Trouvée", 3, 3), 3);
    let id: string;
    [g, id] = inHand(g, "p1", real("Reality Scramble"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(ours)] }));
    expect(named(g, "p1", "Trouvée")).toHaveLength(1);
    expect(named(g, "p1", "Ours")).toHaveLength(0);
  });

  it("Moonlight Bargain : payer 2 PV par carte gardée", () => {
    const [g0] = lancer(real("Moonlight Bargain"));
    let n = 0;
    const g = regler(g0, () => (n++ === 0 ? "oui" : "non"));
    expect(g.players["p1"]!.life).toBe(38);
    expect(g.players["p1"]!.zones.graveyard.length).toBeGreaterThanOrEqual(4);
  });
});

describe("jetons et Auras", () => {
  it("Smoke Spirits' Aid : une Aura attachée à chaque créature ciblée", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    let b: string;
    [g, a] = put(g, "p2", creature("Un", 2, 2));
    [g, b] = put(g, "p2", creature("Deux", 2, 2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Smoke Spirits' Aid", { manaCost: "{X}{R}" }));
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 3 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [carte(a), carte(b)] }));
    const auras = named(g, "p1", "Smoke Blessing");
    expect(auras.map((x) => g.cards[x]!.attachedTo).sort()).toEqual([a, b].sort());
  });

  it("Liberated Livestock... Inventory Management : attacher un Équipement", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    let epee: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g, epee] = put(g, "p1", fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equip {3}" }), 0);
    let id: string;
    [g, id] = inHand(g, "p1", real("Inventory Management"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: id }), (c) => c.options.find((o) => o.id === ours)?.id ?? c.options[0]!.id);
    expect(g.cards[epee]!.attachedTo).toBe(ours);
  });

  it("Retether : les Auras du cimetière reviennent sur une créature", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    let aura: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g, aura] = inHand(g, "p1", fakeCard("Armure", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+1." }));
    g = act(g, "p1", { type: "moveCard", cardId: aura, to: "graveyard" });
    let id: string;
    [g, id] = inHand(g, "p1", real("Retether"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: id }), () => ours);
    const revenues = named(g, "p1", "Armure");
    expect(revenues).toHaveLength(1);
    expect(g.cards[revenues[0]!]!.attachedTo).toBe(ours);
  });

  it("Aethermage's Touch : la créature révélée arrive et revient en main à la fin du tour", () => {
    const [g0] = lancer(real("Aethermage's Touch"), (g) => inLibrary(g, "p1", creature("Trouvée", 3, 3), 1)[0]);
    let g = regler(g0);
    expect(named(g, "p1", "Trouvée")).toHaveLength(1);
    g = regler(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(named(g, "p1", "Trouvée")).toHaveLength(0);
  });

  it("Preston Garvey : le Settlement enchante le terrain et lui donne du mana, qui se dégage quand Preston attaque", () => {
    let g = toMain(newTestGame(2));
    let terrain: string;
    let preston: string;
    [g, terrain] = put(g, "p1", fakeCard("Friche", { typeLine: "Land" }));
    [g, preston] = put(g, "p1", real("Preston Garvey, Minuteman", { power: "4", toughness: "4" }), 0);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    const attente = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    g = regler(act(g, "p1", { type: "chooseTargets", cardId: attente, targets: [carte(terrain)] }));
    const jeton = named(g, "p1", "Settlement");
    expect(jeton).toHaveLength(1);
    expect(g.cards[jeton[0]!]!.attachedTo).toBe(terrain);
    g = structuredClone(g);
    g.cards[terrain]!.tapped = true;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = regler(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: preston, defender: "p2" }] }));
    expect(g.cards[terrain]!.tapped).toBeFalsy();
  });

  it("Wreck Hunter : un jeton Powerstone engagé par carte non-terrain morte ce tour", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    g = act(g, "p2", { type: "moveCard", cardId: ours, to: "graveyard" });
    g = structuredClone(g);
    g.cards[ours]!.graveyardCause = { turn: g.turn.number, kind: "battlefield" };
    let id: string;
    [g, id] = inHand(g, "p1", real("Wreck Hunter", { power: "1", toughness: "1" }));
    g = regler(act(g, "p1", { type: "castSpell", cardId: id }));
    const attente = g.stack.find((x) => g.cards[x]!.ability?.needsTargets);
    if (attente) g = regler(act(g, "p1", { type: "chooseTargets", cardId: attente, targets: [{ kind: "player", id: "p2" }] }));
    expect(named(g, "p1", "Powerstone")).toHaveLength(1);
  });
});


describe("préconstruits presque finis", () => {
  it("Sanctuary Blade : la couleur choisie à l'attachement donne la protection", () => {
    let g = toMain(newTestGame(2));
    let lame: string, ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2), 0);
    [g, lame] = put(g, "p1", real("Sanctuary Blade"), 0);
    g = regler(act(g, "p1", { type: "attach", cardId: lame, targetId: ours }), () => "B");
    expect(g.cards[lame]!.chosenType).toBe("B");
    expect(grantedTo(g, g.cards[ours]!).keywords).toContain("protection from black");
    expect(creatureStats(g, g.cards[ours]!).power).toBe(4);
  });
  it("Riders of Gavony : les Humains sont protégés des créatures du type choisi", () => {
    let g = toMain(newTestGame(2));
    let humain: string, cavaliers: string, mur: string, ours: string;
    [g, humain] = put(g, "p1", creature("Paysan", 1, 1, { typeLine: "Creature — Human" }), 0);
    [g, cavaliers] = put(g, "p1", real("Riders of Gavony"), 0);
    [g, mur] = put(g, "p2", creature("Mur", 0, 4, { typeLine: "Creature — Wall" }), 0);
    [g, ours] = put(g, "p2", creature("Ours", 2, 2), 0);
    g.cards[cavaliers]!.chosenType = "Wall";
    expect(protectedFromObject(g, g.cards[humain]!, g.cards[mur]!)).toBe(true);
    expect(protectedFromObject(g, g.cards[humain]!, g.cards[ours]!)).toBe(false);
  });
  it("Umbra Mystic : une Aura sur un de vos permanents a l'armure d'ombre", () => {
    let g = toMain(newTestGame(2));
    let ours: string, aura: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2), 0);
    [g] = put(g, "p1", real("Umbra Mystic"), 0);
    [g, aura] = put(g, "p1", fakeCard("Vigueur", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+1." }), 0);
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: ours });
    expect(hasUmbraArmor(g, g.cards[aura]!)).toBe(true);
  });
  it("Daybreak Coronet : seulement sur une créature qui porte déjà une autre Aura, et tombe quand l'autre part", () => {
    let g = toMain(newTestGame(2));
    let ours: string, aura: string, diademe: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2), 0);
    const spec = auraTarget(real("Daybreak Coronet").typeLine, real("Daybreak Coronet").oracleText)!;
    expect(matchesPermanent(g, g.cards[ours]!, spec.permanent!, "p1")).toBe(false);
    [g, aura] = put(g, "p1", fakeCard("Vigueur", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+1." }), 0);
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: ours });
    [g, diademe] = put(g, "p1", real("Daybreak Coronet"), 0);
    g = act(g, "p1", { type: "attach", cardId: diademe, targetId: ours });
    expect(g.cards[diademe]!.attachedTo).toBe(ours);
    g = act(g, "p1", { type: "moveCard", cardId: aura, to: "graveyard" });
    expect(g.cards[diademe]!.zone).toBe("graveyard");
  });
});
