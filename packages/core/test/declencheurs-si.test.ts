import { describe, expect, it } from "vitest";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, named, put, resolveAll, toMain } from "./argentum-helpers.js";
import { creatureStats } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import cartes from "./declencheurs-si-oracle.json" with { type: "json" };

// Condition d'intervention « Whenever X, if Y, Z » (603.4), circonstance « while Y » (603.2), deux événements pour une capacité (603.2c),
// journal du tour et dernière information connue (603.10a). Oracle exact.

const carte = (nom: string): CardData => {
  const c = cartes.find((x) => x.name === nom)!;
  return fakeCard(nom, c as Partial<CardData>);
};
const declenchees = (g: GameState, nom: string) => g.stack.filter((id) => g.cards[id]!.ability?.sourceName === nom).length;
const versCimetiere = (g: GameState, id: string) => act(g, g.cards[id]!.controllerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
const attaque = (g: GameState, id: string) => act(act(g, "p1", { type: "nextStep", to: "declareAttackers" }), "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
const esprit = (nom: string, p = 2) => creature(nom, p, p, { typeLine: "Creature — Spirit" });
/** Main vide : pas de défausse au nettoyage en faisant passer les tours. */
const vider = (g: GameState, p: string) => g.players[p]!.zones.hand.reduce((x, id) => act(x, p, { type: "moveCard", cardId: id, to: "graveyard", force: true }), g);
const debut = () => toMain(newTestGame(2));

describe("« if » : vérifié au déclenchement et à la résolution (603.4)", () => {
  it("Kezzerdrix : 4 blessures si les adversaires n'ont aucune créature, revérifié à la résolution", () => {
    let g = debut();
    let avecOurs: GameState;
    [g] = put(g, "p1", carte("Kezzerdrix"));
    g = vider(g, "p1");
    const surPile = (x: GameState) => declenchees(x, "Kezzerdrix") > 0;
    [avecOurs] = put(g, "p2", creature("Ours", 2, 2));
    g = advanceUntil(vider(g, "p2"), surPile, 60);
    expect(g.turn.activePlayerId).toBe("p1");
    const vie = g.players["p1"]!.life;
    expect(resolveAll(g).players["p1"]!.life).toBe(vie - 4);
    // Une créature arrive chez l'adversaire avant la résolution : la capacité ne fait rien.
    [g] = inLibrary(g, "p2", creature("Ours", 2, 2));
    g = act(g, "p2", { type: "moveCard", cardId: g.players["p2"]!.zones.library[0]!, to: "battlefield", force: true });
    expect(resolveAll(g).players["p1"]!.life).toBe(vie);
    // Une créature dès le départ : elle ne se déclenche pas.
    const entretienPasse = (x: GameState) => x.turn.activePlayerId === "p1" && x.turn.number > 1 && x.turn.step === "main1";
    expect(advanceUntil(vider(avecOurs, "p2"), entretienPasse, 60).players["p1"]!.life).toBe(vie);
  });

  it("Hulkling : compare la force ou l'endurance de la créature qui arrive", () => {
    let g = debut();
    let h: string;
    [g, h] = put(g, "p1", carte("Hulkling, Burgeoning Bruiser"));
    [g] = put(g, "p1", creature("Petit", 0, 1));
    expect(g.stack.length).toBe(0);
    [g] = put(g, "p1", creature("Mur", 0, 9));
    expect(g.stack.length).toBe(1);
    expect(resolveAll(g).cards[h]!.counters["+1/+1"]).toBe(1);
  });

  it("Infernal Vessel : revient en Démon la première fois, pas la seconde (603.10a)", () => {
    let g = debut();
    let v: string;
    [g, v] = put(g, "p1", carte("Infernal Vessel"));
    g = resolveAll(versCimetiere(g, v));
    expect(g.cards[v]!.zone).toBe("battlefield");
    expect(g.cards[v]!.counters["+1/+1"]).toBe(2);
    g = resolveAll(versCimetiere(g, v));
    expect(g.cards[v]!.zone).toBe("graveyard");
  });

  it("Slayer's Plate : l'Esprit seulement si la créature équipée était un Humain", () => {
    for (const [type, n] of [["Creature — Human", 1], ["Creature — Bear", 0]] as const) {
      let g = debut();
      let p: string, c: string;
      [g, p] = put(g, "p1", carte("Slayer's Plate"));
      [g, c] = put(g, "p1", creature("Porteur", 1, 1, { typeLine: type }));
      g = act(g, "p1", { type: "attach", cardId: p, targetId: c });
      g = resolveAll(versCimetiere(g, c));
      expect(named(g, "p1", "Spirit").length).toBe(n);
    }
  });

  it("Weatherseed Totem : revient en main seulement s'il était une créature", () => {
    let g = debut();
    let t: string;
    [g, t] = put(g, "p1", carte("Weatherseed Totem"));

    expect(resolveAll(versCimetiere(g, t)).cards[t]!.zone).toBe("graveyard");
    g = mana(g, "p1", "GGGGG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: t, index: 0 }));
    expect(resolveAll(versCimetiere(g, t)).cards[t]!.zone).toBe("hand");
  });

  it("Void Mirror : contrecarre un sort payé sans mana coloré", () => {
    for (const [pool, zone] of [["CC", "graveyard"], ["CR", "battlefield"]] as const) {
      let g = debut();
      let s: string;
      [g] = put(g, "p2", carte("Void Mirror"));
      [g, s] = inHand(g, "p1", creature("Ours", 2, 2));
      g = resolveAll(act(mana(g, "p1", pool), "p1", { type: "castSpell", cardId: s }));
      expect(g.cards[s]!.zone).toBe(zone);
    }
  });

  it("Alex Wilder : ni un sort lancé de la main, ni une créature mise sur le champ de bataille", () => {
    let g = debut();
    let s: string;
    [g] = put(g, "p1", carte("Alex Wilder, Runaway"));
    expect(g.stack.length).toBe(0);
    [g, s] = inHand(g, "p1", creature("Ours", 2, 2));
    g = act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: s });
    g = resolveAll(g);
    expect(g.cards[s]!.zone).toBe("battlefield");
    expect(creatureStats(g, g.cards[s]!).power).toBe(2);
  });

  it("Iname as One : seulement si elle est lancée de la main", () => {
    let g = debut();
    let i: string;
    const sansSort = put(g, "p1", carte("Iname as One"))[0];
    expect(declenchees(sansSort, "Iname as One")).toBe(0);
    [g, i] = inHand(g, "p1", carte("Iname as One"));
    g = act(mana(g, "p1", "BBGGCCCCCCCC"), "p1", { type: "castSpell", cardId: i });
    for (let k = 0; k < 2; k++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[i]!.zone).toBe("battlefield");
    expect(declenchees(g, "Iname as One")).toBe(1);
  });

  it("Adamant : trois manas de la même couleur dépensés pour le lancer", () => {
    for (const [pool, n] of [["RRR", 1], ["RRG", 0]] as const) {
      let g = debut();
      let s: string;
      [g, s] = inHand(g, "p1", creature("Forgeron", 2, 2, { manaCost: "{2}{R}", manaValue: 3, colors: ["R"], oracleText: "Adamant — When this creature enters, if at least three mana of the same color was spent to cast it, draw a card." }));
      g = act(mana(g, "p1", pool), "p1", { type: "castSpell", cardId: s });
      for (let k = 0; k < 2; k++) g = act(g, g.priority!.playerId, { type: "passPriority" });
      expect(declenchees(g, "Forgeron")).toBe(n);
    }
  });

  it("Alex Wilder lancé du cimetière (évasion) se donne +2/+0", () => {
    let g = debut();
    let a: string;
    [g, a] = inHand(g, "p1", carte("Alex Wilder, Runaway"));
    g = structuredClone(g);
    for (const id of g.players["p1"]!.zones.hand.slice(0, 4)) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    const autres = g.players["p1"]!.zones.graveyard.filter((id) => id !== a).slice(0, 3);
    g = act(mana(g, "p1", "RRR"), "p1", { type: "castSpell", cardId: a, graveyardCast: "escape", escapeExile: autres });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(declenchees(g, "Alex Wilder, Runaway")).toBe(1);
  });
});

describe("Pronom repris de la condition", () => {
  it("Volition Reins dégage le permanent enchanté, pas l'Aura", () => {
    let g = debut();
    let r: string, c: string;
    [g, c] = put(g, "p2", creature("Ours", 2, 2));
    g = act(g, "p2", { type: "setTapped", cardIds: [c], tapped: true } as never);
    [g, r] = inHand(g, "p1", carte("Volition Reins"));
    g = resolveAll(act(mana(g, "p1", "UUUCCC"), "p1", { type: "castSpell", cardId: r, targets: [{ kind: "card", id: c }] } as never));
    expect(g.cards[r]!.attachedTo).toBe(c);
    expect(g.cards[c]!.tapped).toBe(false);
    expect(g.cards[c]!.controllerId).toBe("p1");
  });

  it("Romulan Bird-of-Prey : les marqueurs vont sur le vaisseau, pas sur le sort", () => {
    let g = debut();
    let v: string, s: string;
    [g, v] = put(g, "p1", carte("Romulan Bird-of-Prey"));
    [g, s] = inHand(g, "p1", fakeCard("Babiole", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, oracleText: "" }));
    g = resolveAll(act(mana(g, "p1", "C"), "p1", { type: "castSpell", cardId: s }));
    expect(g.cards[v]!.counters["charge"]).toBe(2);
    expect(g.cards[s]!.counters["charge"] ?? 0).toBe(0);
  });
});

describe("Journal du tour", () => {
  it("Kami of Transience revient du cimetière si un enchantement y est allé ce tour-ci", () => {
    for (const oui of [true, false]) {
      let g = debut();
      let k: string, e: string;
      [g, k] = put(g, "p1", carte("Kami of Transience"));
      g = structuredClone(g);
      [g, e] = put(g, "p1", fakeCard("Voile", { typeLine: oui ? "Enchantment" : "Artifact", oracleText: "" }));
      g = versCimetiere(versCimetiere(g, e), k);
      g = advanceUntil(g, (x) => declenchees(x, "Kami of Transience") > 0 || x.turn.activePlayerId === "p2", 20);
      // Le Kami est lui-même une créature-enchantement ? Non : seul le Voile compte.
      expect(declenchees(g, "Kami of Transience")).toBe(oui ? 1 : 0);
    }
  });

  it("Predatory Advantage : l'adversaire qui n'a pas lancé de créature à son tour", () => {
    for (const lance of [true, false]) {
      let g = debut();
      let s: string;
      [g] = put(g, "p2", carte("Predatory Advantage"));
      if (lance) {
        [g, s] = inHand(g, "p1", creature("Ours", 2, 2));
        g = resolveAll(act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: s }));
      }
      g = resolveAll(advanceUntil(g, (x) => x.stack.length > 0 || x.turn.activePlayerId === "p2", 20));
      expect(named(g, "p2", "Lizard").length).toBe(lance ? 0 : 1);
    }
  });
});

describe("« while » : au déclenchement seulement (603.2)", () => {
  it("Pugnacious Hammerskull : marqueur d'étourdissement s'il attaque sans autre Dinosaure", () => {
    let g = debut();
    let h: string;
    [g, h] = put(g, "p1", carte("Pugnacious Hammerskull"));
    const avec = put(g, "p1", creature("Raptor", 2, 2, { typeLine: "Creature — Dinosaur" }))[0];
    expect(attaque(avec, h).stack.length).toBe(0);
    g = attaque(g, h);
    expect(g.stack.length).toBe(1);
    // Un autre Dinosaure arrivé avant la résolution n'y change rien.
    [g] = put(g, "p1", creature("Raptor", 2, 2, { typeLine: "Creature — Dinosaur" }));
    expect(resolveAll(g).cards[h]!.counters["stun"]).toBe(1);
  });
});

describe("Deux événements pour une capacité", () => {
  it("Carrot Cake : un Lapin à l'arrivée, un autre au sacrifice", () => {
    let g = debut();
    let c: string;
    [g, c] = put(g, "p1", carte("Carrot Cake"));
    // Le regard se range d'abord, puis la pile se vide.
    const finir = (x: GameState) => {
      for (let i = 0; i < 20 && x.stack.length > 0; i++) {
        const regard = x.stack.find((id) => x.cards[id]!.scry && !x.cards[id]!.scry!.done);
        x = regard ? act(x, "p1", { type: "scry", cardId: regard, top: x.players["p1"]!.zones.library.slice(0, 1), bottom: [] }) : act(x, x.priority!.playerId, { type: "passPriority" });
      }
      return x;
    };
    expect(declenchees(g, "Carrot Cake")).toBe(1);
    g = finir(g);
    expect(named(g, "p1", "Rabbit").length).toBe(1);
    g = act(mana(g, "p1", "CC"), "p1", { type: "activateAbility", cardId: c, index: 0 });
    expect(g.stack.length).toBe(2); // la capacité activée et le déclencheur du sacrifice
    expect(named(finir(g), "p1", "Rabbit").length).toBe(2);
  });

  it("Millicent : elle-même ou un autre Esprit non-jeton, qui meurt ou blesse un joueur", () => {
    let g = debut();
    let e: string, m: string;
    [g, m] = put(g, "p1", carte("Millicent, Restless Revenant"));
    [g, e] = put(g, "p1", esprit("Spectre"));
    const mort = resolveAll(versCimetiere(g, e));
    expect(named(mort, "p1", "Spirit").length).toBe(1);
    expect(named(resolveAll(versCimetiere(mort, named(mort, "p1", "Spirit")[0]!)), "p1", "Spirit").length).toBe(0);
    expect(named(resolveAll(versCimetiere(g, m)), "p1", "Spirit").length).toBe(1);
    g = advanceUntil(attaque(g, e), (x) => x.turn.step === "main2", 10);
    expect(named(g, "p1", "Spirit").length).toBe(1);
  });
});
