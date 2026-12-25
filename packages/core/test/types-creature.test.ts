import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { hasCreatureType, isCreatureSubtype } from "../src/statics-couts.js";
import { NOMBRE_DE_TYPES_DE_CREATURE } from "../src/statics-comptage.js";
import { currentTypeLine } from "../src/reducer.js";
import { cardManaOptions } from "../src/reducer-mana.js";
import type { CardData, GameState } from "../src/types.js";
import type { GameAction } from "./preparation.js";
import { endTurn, keepTriggerOrder, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, put, refuse, toMain } from "./argentum-helpers.js";
import lot from "./lots/type-choisi-1.json" with { type: "json" };

// Type de créature choisi, gagné, perdu ou partagé (205.3m, 305.7, 613.1d) : exécution, sur les textes Oracle exacts du lot.

function vraie(name: string): CardData {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((x) => x.carte.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c.carte;
}
const cible = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });
const sorte = (nom: string, type: string, p = 2, t = 2) => creature(nom, p, t, { typeLine: `Creature — ${type}` });
const force = (g: GameState, id: string) => {
  const { power, toughness } = creatureStats(g, g.cards[id]!);
  return `${power}/${toughness}`;
};
const landManaOptions = (g: GameState, id: string) => cardManaOptions(g, g.cards[id]!).flat();
const est = (g: GameState, id: string, type: string) => hasCreatureType(g, g.cards[id]!, type);

/** Résout la pile ; répond aux choix par `type` s'il est proposé (sinon la première option). */
function regler(g: GameState, type?: string): GameState {
  for (let i = 0; i < 80; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const r = g.replacementChoice;
      g = act(g, r.playerId, { type: "chooseReplacement", optionId: r.options.find((o) => o.id === type)?.id ?? r.options[0]!.id });
      continue;
    }
    if (g.stack.length === 0) return g;
    const cartes = g.stack.map((id) => g.cards[id]!);
    const choix = cartes.find((c) => c.cardChoice);
    const attente = cartes.find((c) => c.ability?.awaitingDecision);
    if (choix) g = act(g, choix.controllerId, { type: "chooseCards", cardId: choix.instanceId, cardIds: choix.cardChoice!.options.slice(0, 1) } as GameAction);
    else if (attente) g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const activer = (g: GameState, cardId: string, index = 0, extra: object = {}) => act(g, "p1", { type: "activateAbility", cardId, index, ...extra } as GameAction);
/** Un permanent dont le type choisi en arrivant est `type`. */
function poser(g: GameState, joueurId: string, nom: string, type: string): [GameState, string] {
  let id: string;
  [g, id] = put(g, joueurId, vraie(nom));
  g = structuredClone(g);
  g.cards[id]!.chosenType = type;
  return [g, id];
}
function lancer(g: GameState, nom: string, manas: string, extra: object = {}, type?: string): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", vraie(nom));
  return regler(act(mana(g, "p1", manas), "p1", { type: "castSpell", cardId: id, ...extra } as GameAction), type);
}

describe("types choisis à la résolution", () => {
  it("Witch's Vengeance : -3/-3 aux créatures du type choisi, chez tous les joueurs", () => {
    let g = toMain(newTestGame(2));
    let elfe: string, ours: string;
    [g, elfe] = put(g, "p2", sorte("Elfe", "Elf", 4, 4));
    [g, ours] = put(g, "p1", sorte("Ours", "Bear", 4, 4));
    g = lancer(g, "Witch's Vengeance", "BBB", {}, "Elf");
    expect([force(g, elfe), force(g, ours)]).toEqual(["1/1", "4/4"]);
  });

  it("Mistform Stalker : remplace ses types jusqu'à la fin du tour ; Mistform Sliver : en plus", () => {
    let g = toMain(newTestGame(2));
    let brume: string, elfe: string, sliver: string;
    [g, brume] = put(g, "p1", vraie("Mistform Stalker"));
    [g, elfe] = put(g, "p1", sorte("Elfe", "Elf"));
    [g, sliver] = put(g, "p1", vraie("Mistform Sliver"));
    g = regler(activer(mana(g, "p1", "C"), brume), "Elf");
    expect([est(g, brume, "Elf"), est(g, brume, "Illusion")]).toEqual([true, false]);
    g = regler(activer(mana(g, "p1", "C"), sliver), "Elf");
    expect([est(g, sliver, "Elf"), est(g, sliver, "Sliver"), est(g, elfe, "Sliver")]).toEqual([true, true, false]);
    g = endTurn(g, "p1");
    expect([est(g, brume, "Elf"), est(g, brume, "Illusion"), est(g, sliver, "Elf")]).toEqual([false, true, false]);
  });

  it("Imagecrafter : Wall n'est pas proposé", () => {
    let g = toMain(newTestGame(2));
    let image: string, mur: string;
    [g, image] = put(g, "p1", vraie("Imagecrafter"));
    [g, mur] = put(g, "p2", sorte("Mur", "Wall", 0, 4));
    g = activer(g, image, 0, { targets: [cible(mur)] });
    for (let i = 0; i < 4 && !g.replacementChoice; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.replacementChoice!.options.map((o) => o.id)).not.toContain("Wall");
    g = regler(g, "Human");
    expect([est(g, mur, "Human"), est(g, mur, "Wall")]).toEqual([true, false]);
  });

  it("Selective Snare : les cibles doivent avoir un type en commun", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, id: string;
    [g, a] = put(g, "p2", sorte("Elfe guerrier", "Elf Warrior"));
    [g, b] = put(g, "p2", sorte("Gobelin guerrier", "Goblin Warrior"));
    [g, c] = put(g, "p2", sorte("Elfe", "Elf"));
    [g, id] = inHand(g, "p1", vraie("Selective Snare"));
    g = mana(g, "p1", "UUUUU");
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, x: 3, targets: [a, b, c].map(cible) })).toMatch(/partager un type/);
    g = regler(act(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [a, b].map(cible) }));
    expect([a, b, c].map((x) => g.cards[x]!.zone)).toEqual(["hand", "hand", "battlefield"]);
  });

  it("Selfless Safewright : le type choisi vaut pour les autres permanents seulement", () => {
    let g = toMain(newTestGame(2));
    let elfe: string, ours: string;
    [g, elfe] = put(g, "p1", sorte("Elfe", "Elf"));
    [g, ours] = put(g, "p1", sorte("Ours", "Bear"));
    g = lancer(g, "Selfless Safewright", "GGGGG", {}, "Elf");
    expect([elfe, ours].map((x) => hasKeyword(g, g.cards[x]!, "Indestructible"))).toEqual([true, false]);
  });

  it("Riptide Shapeshifter : révèle jusqu'à une créature du type choisi", () => {
    let g = toMain(newTestGame(2));
    let meta: string, ours: string, elfe: string;
    [g, meta] = put(g, "p1", vraie("Riptide Shapeshifter"));
    [g, ours] = inLibrary(g, "p1", sorte("Ours", "Bear"), 0);
    [g, elfe] = inLibrary(g, "p1", sorte("Elfe", "Elf"), 1);
    g = regler(activer(mana(g, "p1", "UUUU"), meta), "Elf");
    // L'Ours révélé est mélangé dans la bibliothèque (son identifiant change).
    expect([g.cards[elfe]!.zone, g.cards[ours]?.zone ?? "library"]).toEqual(["battlefield", "library"]);
  });
});

describe("tous les types, aucun type", () => {
  it("Blades of Velis Vel touche les deux cibles ; Nameless Inversion retire les types d'un Changelin", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", sorte("Ours", "Bear", 2, 5));
    [g, b] = put(g, "p1", creature("Changelin", 2, 5, { typeLine: "Creature — Shapeshifter", oracleText: "Changeling" }));
    expect(est(g, b, "Goblin")).toBe(true);
    let h = lancer(g, "Blades of Velis Vel", "RR", { targets: [cible(a), cible(b)] });
    expect([est(h, a, "Goblin"), est(h, b, "Goblin"), force(h, a), force(h, b)]).toEqual([true, true, "4/5", "4/5"]);
    h = lancer(g, "Nameless Inversion", "BB", { targets: [cible(b)] });
    expect([est(h, b, "Goblin"), est(h, b, "Shapeshifter"), force(h, b)]).toEqual([false, false, "5/2"]);
  });

  it("Shields of Velis Vel : seulement les créatures du joueur ciblé", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", sorte("Ours", "Bear"));
    [g, b] = put(g, "p2", sorte("Ours", "Bear"));
    g = lancer(g, "Shields of Velis Vel", "W", { targets: [joueur("p1")] });
    expect([est(g, a, "Elf"), est(g, b, "Elf"), force(g, a), force(g, b)]).toEqual([true, false, "2/3", "2/2"]);
  });

  it("Mutavault : tous les types jusqu'à la fin du tour ; Soulstone Sanctuary : pour toujours", () => {
    let g = toMain(newTestGame(2));
    let muta: string, sanctuaire: string;
    [g, muta] = put(g, "p1", vraie("Mutavault"));
    [g, sanctuaire] = put(g, "p1", vraie("Soulstone Sanctuary"));
    g = regler(activer(mana(g, "p1", "C"), muta));
    g = regler(activer(mana(g, "p1", "CCCC"), sanctuaire));
    expect([est(g, muta, "Goblin"), force(g, muta), est(g, sanctuaire, "Elf"), force(g, sanctuaire)]).toEqual([true, "2/2", true, "3/3"]);
    g = endTurn(g, "p1");
    expect([est(g, muta, "Goblin"), est(g, sanctuaire, "Elf"), force(g, sanctuaire), hasKeyword(g, g.cards[sanctuaire]!, "Vigilance")]).toEqual([false, true, "3/3", true]);
    expect(currentTypeLine(g, g.cards[sanctuaire]!)).toMatch(/Land/);
  });

  it("Runed Stalactite et Mistform Ultimus : tous les types", () => {
    let g = toMain(newTestGame(2));
    let ours: string, stalactite: string, ultimus: string;
    [g, ours] = put(g, "p1", sorte("Ours", "Bear"));
    [g, stalactite] = put(g, "p1", vraie("Runed Stalactite"));
    [g, ultimus] = put(g, "p1", vraie("Mistform Ultimus"));
    g = regler(activer(mana(g, "p1", "CC"), stalactite, 0, { targets: [cible(ours)] }));
    expect([est(g, ours, "Elf"), force(g, ours), est(g, ultimus, "Elf"), est(g, ultimus, "Illusion")]).toEqual([true, "3/3", true, true]);
  });

  it("les sous-types d'artefact et d'enchantement ne sont pas des types de créature (205.3g, 205.3h)", () => {
    expect(["Equipment", "Vehicle", "Aura", "Treasure", "Forest", "Elf"].map(isCreatureSubtype)).toEqual([false, false, false, false, false, true]);
  });
});

describe("types de terrain de base", () => {
  it("Sea Snidd : le terrain perd ses types et ses capacités imprimées (305.7) ; Navigator's Compass : en plus", () => {
    let g = toMain(newTestGame(2));
    let betail: string, muta: string, boussole: string;
    [g, betail] = put(g, "p1", vraie("Sea Snidd"));
    [g, muta] = put(g, "p1", vraie("Mutavault"));
    [g, boussole] = put(g, "p1", vraie("Navigator's Compass"));
    let h = regler(activer(g, betail, 0, { targets: [cible(muta)] }), "Mountain");
    expect(currentTypeLine(h, h.cards[muta]!)).toBe("Land — Mountain");
    expect(landManaOptions(h, muta)).toEqual(["R"]);
    expect(refuse(mana(h, "p1", "C"), "p1", { type: "activateAbility", cardId: muta, index: 0 } as GameAction)).toBeTruthy();
    h = endTurn(h, "p1");
    expect(landManaOptions(h, muta)).toEqual(["C"]);
    h = regler(activer(g, boussole, 0, { targets: [cible(muta)] }), "Mountain");
    expect(landManaOptions(h, muta).sort()).toEqual(["C", "R"]);
  });
});

describe("partager un type de créature", () => {
  it("Coat of Arms : +1/+1 par autre créature qui partage un type, Changelin compris", () => {
    let g = toMain(newTestGame(2));
    const ids: string[] = [];
    for (const [qui, type] of [["p1", "Elf Warrior"], ["p2", "Goblin Warrior"], ["p1", "Elf"], ["p2", "Bear"]] as const) {
      let id: string;
      [g, id] = put(g, qui, sorte(type, type));
      ids.push(id);
    }
    [g] = put(g, "p1", vraie("Coat of Arms"));
    expect(ids.map((id) => force(g, id))).toEqual(["4/4", "3/3", "3/3", "2/2"]);
    let change: string;
    [g, change] = put(g, "p1", creature("Changelin", 1, 1, { typeLine: "Creature — Shapeshifter", oracleText: "Changeling" }));
    expect(force(g, change)).toBe("5/5");
    expect(force(g, ids[3]!)).toBe("3/3");
  });

  it("Crown of Fury : la créature enchantée même sans type, et celles qui en partagent un ; l'Aura est déjà partie (608.2h)", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, couronne: string;
    [g, a] = put(g, "p1", sorte("Elfe", "Elf"));
    [g, b] = put(g, "p2", sorte("Elfe adverse", "Elf"));
    [g, c] = put(g, "p1", sorte("Ours", "Bear"));
    [g, couronne] = put(g, "p1", vraie("Crown of Fury"));
    g = act(g, "p1", { type: "attach", cardId: couronne, targetId: a } as GameAction);
    g = regler(activer(g, couronne));
    expect(g.cards[couronne]!.zone).toBe("graveyard");
    expect([a, b, c].map((x) => hasKeyword(g, g.cards[x]!, "First strike"))).toEqual([true, true, false]);
    expect([a, b, c].map((x) => force(g, x))).toEqual(["3/2", "3/2", "2/2"]);
  });

  it("Endemic Plague : d'après les types de la créature sacrifiée", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string;
    [g, a] = put(g, "p1", sorte("Elfe", "Elf"));
    [g, b] = put(g, "p2", sorte("Elfe adverse", "Elf"));
    [g, c] = put(g, "p2", sorte("Ours", "Bear"));
    g = lancer(g, "Endemic Plague", "BBBB", { sacrifice: a });
    expect([b, c].map((x) => g.cards[x]!.zone)).toEqual(["graveyard", "battlefield"]);
  });

  it("Mana Echoes : le mana compte la créature arrivée", () => {
    let g = toMain(newTestGame(2));
    let elfe: string;
    [g] = put(g, "p1", vraie("Mana Echoes"));
    [g] = put(g, "p1", sorte("Elfe", "Elf"));
    g = regler(g);
    g = structuredClone(g);
    g.players.p1!.manaPool.C = 0;
    [g, elfe] = inHand(g, "p1", { ...sorte("Elfe", "Elf"), manaCost: "" });
    g = regler(act(g, "p1", { type: "moveCard", cardId: elfe, to: "battlefield", force: true }));
    expect(g.players.p1!.manaPool.C).toBe(2);
  });

  it("Diligent Zookeeper : +1/+1 par type de la créature ; un Changelin est aussi un Humain", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string;
    [g, a] = put(g, "p1", sorte("Elfe guerrier", "Elf Warrior"));
    [g, b] = put(g, "p1", creature("Changelin", 1, 1, { typeLine: "Creature — Shapeshifter", oracleText: "Changeling" }));
    [g, c] = put(g, "p1", sorte("Humain", "Human"));
    [g] = put(g, "p1", vraie("Diligent Zookeeper"));
    expect([a, b, c].map((x) => force(g, x))).toEqual(["4/4", "1/1", "2/2"]);
  });
});

describe("type choisi en arrivant (607.2d)", () => {
  it("Shared Triumph, Plague Engineer, Steely Resolve", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string;
    [g, a] = put(g, "p1", sorte("Elfe", "Elf"));
    [g, b] = put(g, "p2", sorte("Elfe adverse", "Elf"));
    [g, c] = put(g, "p2", sorte("Ours", "Bear"));
    let h = poser(g, "p1", "Shared Triumph", "Elf")[0];
    expect([a, b, c].map((x) => force(h, x))).toEqual(["3/3", "3/3", "2/2"]);
    h = poser(g, "p1", "Plague Engineer", "Elf")[0];
    expect([a, b, c].map((x) => force(h, x))).toEqual(["2/2", "1/1", "2/2"]);
    h = poser(g, "p1", "Steely Resolve", "Bear")[0];
    expect([a, b, c].map((x) => hasKeyword(h, h.cards[x]!, "Shroud"))).toEqual([false, false, true]);
  });

  it("Conspiracy remplace les types, Arcane Adaptation les ajoute, aussi pour les sorts lancés", () => {
    let g = toMain(newTestGame(2));
    let a: string, sort: string;
    [g, a] = put(g, "p1", sorte("Ours", "Bear"));
    let h = poser(g, "p1", "Conspiracy", "Elf")[0];
    expect([est(h, a, "Elf"), est(h, a, "Bear")]).toEqual([true, false]);
    h = poser(g, "p1", "Arcane Adaptation", "Elf")[0];
    expect([est(h, a, "Elf"), est(h, a, "Bear")]).toEqual([true, true]);
    [h, sort] = inHand(h, "p1", sorte("Ours", "Bear"));
    h = act(mana(h, "p1", "GG"), "p1", { type: "castSpell", cardId: sort } as GameAction);
    expect(h.players.p1!.castHistory!.spells.at(-1)!.typeLine).toMatch(/Bear Elf/);
  });

  it("Doom Cannon : seule une créature du type choisi peut être sacrifiée", () => {
    let g = toMain(newTestGame(2));
    let canon: string, elfe: string, ours: string;
    [g, canon] = poser(g, "p1", "Doom Cannon", "Elf");
    [g, elfe] = put(g, "p1", sorte("Elfe", "Elf"));
    [g, ours] = put(g, "p1", sorte("Ours", "Bear"));
    g = mana(g, "p1", "CCC");
    const tir = (sacrifice: string) => ({ type: "activateAbility", cardId: canon, index: 0, targets: [joueur("p2")], sacrifice }) as GameAction;
    expect(refuse(g, "p1", tir(ours))).toBeTruthy();
    g = regler(act(g, "p1", tir(elfe)));
    expect(g.players.p2!.life).toBe(37);
  });

  it("Kindred Boon : la cible doit être du type choisi", () => {
    let g = toMain(newTestGame(2));
    let faveur: string, elfe: string, ours: string;
    [g, faveur] = poser(g, "p1", "Kindred Boon", "Elf");
    [g, elfe] = put(g, "p1", sorte("Elfe", "Elf"));
    [g, ours] = put(g, "p1", sorte("Ours", "Bear"));
    g = mana(g, "p1", "WW");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: faveur, index: 0, targets: [cible(ours)] } as GameAction)).toMatch(/Cible invalide/);
    g = regler(activer(g, faveur, 0, { targets: [cible(elfe)] }));
    expect(hasKeyword(g, g.cards[elfe]!, "Indestructible")).toBe(true);
  });

  it("Three Tree City : une couleur, autant de mana que de créatures du type choisi", () => {
    let g = toMain(newTestGame(2));
    let ville: string;
    [g, ville] = poser(g, "p1", "Three Tree City", "Elf");
    for (const t of ["Elf", "Elf", "Bear"]) [g] = put(g, "p1", sorte(t, t));
    g = regler(activer(mana(g, "p1", "CC"), ville, 0, { color: "G" }));
    expect(g.players.p1!.manaPool.G).toBe(2);
  });

  it("Belbe's Portal : seulement une carte de créature du type choisi", () => {
    let g = toMain(newTestGame(2));
    let portail: string, elfe: string, ours: string;
    [g, portail] = poser(g, "p1", "Belbe's Portal", "Elf");
    [g, elfe] = inHand(g, "p1", sorte("Elfe", "Elf"), 0);
    [g, ours] = inHand(g, "p1", sorte("Ours", "Bear"), 1);
    g = regler(activer(mana(g, "p1", "CCC"), portail));
    expect([elfe, ours].map((x) => g.cards[x]!.zone)).toEqual(["battlefield", "hand"]);
  });

  it("Metallic Mimic et Banner of Kinship : marqueurs d'arrivée d'après le type choisi", () => {
    let g = toMain(newTestGame(2));
    let elfe: string, ours: string, banniere: string;
    [g] = poser(g, "p1", "Metallic Mimic", "Elf");
    [g, elfe] = put(g, "p1", sorte("Elfe", "Elf"));
    [g, ours] = put(g, "p1", sorte("Ours", "Bear"));
    expect([elfe, ours].map((x) => g.cards[x]!.counters["+1/+1"] ?? 0)).toEqual([1, 0]);
    [g, banniere] = inHand(g, "p1", vraie("Banner of Kinship"));
    g = regler(act(mana(g, "p1", "CCCCC"), "p1", { type: "castSpell", cardId: banniere, chosenType: "Elf" } as GameAction));
    expect(g.cards[banniere]!.counters["fellowship"]).toBe(2);
    expect([force(g, elfe), force(g, ours)]).toEqual(["5/5", "2/2"]);
  });

  it("Caller of the Hunt : le type choisi en le lançant", () => {
    let g = toMain(newTestGame(2));
    let chasse: string;
    for (const p of ["p1", "p2"]) [g] = put(g, p, sorte("Elfe", "Elf"));
    [g, chasse] = inHand(g, "p1", vraie("Caller of the Hunt"));
    g = regler(act(mana(g, "p1", "GGG"), "p1", { type: "castSpell", cardId: chasse, chosenType: "Elf" } as GameAction));
    expect(force(g, chasse)).toBe("2/2");
  });
});

describe("décomptes de types", () => {
  it("Captain Jonathan Archer : les types parmi ses créatures non-Borg", () => {
    let g = toMain(newTestGame(2));
    let archer: string;
    [g, archer] = put(g, "p1", vraie("Captain Jonathan Archer"));
    [g] = put(g, "p1", sorte("Elfe guerrier", "Elf Warrior"));
    [g] = put(g, "p1", sorte("Borg", "Borg Drone"));
    g = regler(g);
    const base = creatureStats(g, g.cards[archer]!).power;
    g = regler(activer(mana(g, "p1", "G"), archer, 0, { targets: [cible(archer)] }));
    // Human, Officer, Elf, Warrior, Dog (Porthos).
    expect(creatureStats(g, g.cards[archer]!).power).toBe(base + 5);
    expect(NOMBRE_DE_TYPES_DE_CREATURE).toBeGreaterThan(300);
  });

  it("Synchronized Eviction coûte {2} de moins avec deux créatures du même type", () => {
    let g = toMain(newTestGame(2));
    let sort: string, vise: string;
    [g, vise] = put(g, "p2", sorte("Ours", "Bear"));
    [g] = put(g, "p1", sorte("Elfe", "Elf Warrior"));
    [g, sort] = inHand(g, "p1", vraie("Synchronized Eviction"));
    g = mana(g, "p1", "CCU");
    const jeu = { type: "castSpell", cardId: sort, targets: [cible(vise)] } as GameAction;
    let h = put(g, "p1", sorte("Ours", "Bear"), 1)[0];
    expect(refuse(h, "p1", jeu)).toBeTruthy();
    h = put(g, "p1", sorte("Gobelin", "Goblin Warrior"), 1)[0];
    expect(regler(act(h, "p1", jeu)).cards[vise]?.zone ?? "library").toBe("library");
  });

  it("les cartes du lot sont gérées", () => {
    for (const n of ["Coat of Arms", "Mistform Ultimus", "Radiant Destiny"]) expect(cardSupport(vraie(n)).level).toBe("full");
  });
});
