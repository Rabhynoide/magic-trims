import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import type { GameAction } from "./preparation.js";
import { act, creature, essaie, partie, pose, resous, terrain, type Reponses } from "./sorts-outils.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import { ligneHorsChamp } from "../src/layers.js";
import { stateOf } from "../src/statics.js";
import { hasKeyword, type CombatKeyword } from "../src/combat.js";
import { ASSIGNS_NO_DAMAGE } from "../src/text.js";
import { attackDutyBreach } from "../src/reducer-tour.js";
import { fakeCard } from "./helpers.js";
import oracle from "./ecarts-231-oracle.json" with { type: "json" };

// Écarts aux règles comblés (#231), sur les textes Oracle exacts.

const vraie = (nom: string): CardData => {
  const c = (oracle as unknown as CardData[]).find((x) => x.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c;
};
const zone = (g: GameState, id: string) => g.cards[id]?.zone;
const pv = (g: GameState, p: string) => g.players[p]!.life;
/** Pose plusieurs cartes d'un coup ; rend leurs identifiants. */
function poser(g: GameState, ...cartes: [CardData, string?, ("battlefield" | "hand")?][]): [GameState, ...string[]] {
  const ids: string[] = [];
  for (const [carte, joueur, ou] of cartes) {
    let id: string;
    [g, id] = pose(g, carte, joueur ?? "p1", ou);
    ids.push(id);
  }
  return [g, ...ids];
}
const auCimetiere = (g: GameState, id: string, joueur = "p1") => act(g, joueur, { type: "moveCard", cardId: id, to: "graveyard", force: true } as GameAction);
const lancer = (g: GameState, id: string, r: Reponses = {}, plus: object = {}, joueur = "p1") => resous(act(g, joueur, { type: "castSpell", cardId: id, ...plus } as GameAction), r);
const sansMana = (g: GameState): GameState => {
  g = structuredClone(g);
  for (const p of Object.values(g.players)) p.manaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  return g;
};

describe("Départs et arrivées simultanés (603.10a, 614.6, 614.12)", () => {
  it("Kalitas détruit par le même balayage exile quand même les créatures adverses", () => {
    // Quel que soit l'ordre dans lequel le moteur déplace les permanents : Kalitas est au joueur qui part en premier.
    let [g, kalitas, ours, colere] = poser(partie(), [vraie("Kalitas, Traitor of Ghet")], [creature("Ours"), "p2"], [vraie("Wrath of God"), "p1", "hand"]);
    g = lancer(g, colere!);
    expect(zone(g, kalitas!)).toBe("graveyard");
    expect(zone(g, ours!)).toBe("exile");
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(1);
  });

  it("Rest in Peace détruit avec le reste : tout est exilé", () => {
    let [g, paix, ours, balayage] = poser(partie(), [vraie("Rest in Peace")], [creature("Ours"), "p2"], [vraie("Planar Cleansing"), "p1", "hand"]);
    g = lancer(g, balayage!);
    expect([zone(g, paix!), zone(g, ours!)]).toEqual(["exile", "exile"]);
  });

  it("Kalitas parti avant (autre effet) ne remplace plus rien", () => {
    let [g, kalitas, ours, colere] = poser(partie(), [vraie("Kalitas, Traitor of Ghet")], [creature("Ours"), "p2"], [vraie("Wrath of God"), "p1", "hand"]);
    g = auCimetiere(g, kalitas!);
    g = lancer(g, colere!);
    expect(zone(g, ours!)).toBe("graveyard");
  });

  it("Living Death : Containment Priest et Master Biomancer reviennent avec les autres sans modifier leur arrivée", () => {
    let [g, pretre, mage, ours, mort] = poser(partie(), [vraie("Containment Priest")], [vraie("Master Biomancer")], [creature("Ours")], [vraie("Living Death"), "p1", "hand"]);
    for (const id of [pretre!, mage!, ours!]) g = auCimetiere(g, id);
    g = lancer(g, mort!);
    expect([pretre!, mage!, ours!].map((id) => zone(g, id))).toEqual(["battlefield", "battlefield", "battlefield"]);
    expect(g.cards[ours!]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});

describe("Symboles phyrexians (107.4f)", () => {
  const marais = () => terrain("Swamp", "Basic Land — Swamp");
  const ile = () => terrain("Island", "Basic Land — Island");

  it("le joueur choisit combien il en paie en points de vie", () => {
    let [g, ours, sort] = poser(partie(), [creature("Ours"), "p2"], [vraie("Dismember"), "p1", "hand"]);
    [g] = poser(sansMana(g), [marais()], [marais()], [marais()]);
    const depart = act(g, "p1", { type: "castSpell", cardId: sort!, targets: [{ kind: "card", id: ours! }] } as GameAction);
    expect(depart.replacementChoice?.options.map((o) => o.id)).toEqual(["0", "1", "2"]);
    for (const [k, engages] of [["0", 3], ["1", 2], ["2", 1]] as const) {
      const apres = act(depart, "p1", { type: "chooseReplacement", optionId: k });
      expect(pv(apres, "p1")).toBe(pv(g, "p1") - 2 * Number(k));
      expect(apres.players.p1!.zones.battlefield.filter((id) => apres.cards[id]!.tapped)).toHaveLength(engages);
    }
  });

  it("un seul marais suffit pour {1}{B/P}{B/P} : il paie le générique, le reste en points de vie", () => {
    let [g, ours, sort] = poser(partie(), [creature("Ours"), "p2"], [vraie("Dismember"), "p1", "hand"]);
    [g] = poser(sansMana(g), [marais()]);
    g = lancer(g, sort!, {}, { targets: [{ kind: "card", id: ours! }] });
    expect(pv(g, "p1")).toBe(36);
    expect(zone(g, ours!)).toBe("graveyard");
  });

  it("Tamiyo, compléatée : deux marqueurs de loyauté de moins si le symbole est payé en points de vie", () => {
    let [g, tamiyo] = poser(partie(), [vraie("Tamiyo, Compleated Sage"), "p1", "hand"]);
    const loyaute = (k: string) => {
      const fin = lancer(g, tamiyo!, { choix: (q) => (q.includes("phyrexian") ? k : undefined) });
      return fin.cards[tamiyo!]!.counters.loyalty;
    };
    expect([loyaute("0"), loyaute("1")]).toEqual([5, 3]);
  });

  it("sans assez de points de vie, pas de paiement en points de vie", () => {
    let [g, sort] = poser(partie(), [vraie("Gitaxian Probe"), "p1", "hand"]);
    [g] = poser(sansMana(g), [ile()]);
    g.players.p1!.life = 1;
    g = act(g, "p1", { type: "castSpell", cardId: sort!, targets: [{ kind: "player", id: "p2" }] } as GameAction);
    expect(g.replacementChoice).toBeUndefined();
    expect(pv(g, "p1")).toBe(1);
    const [vide, sonde] = poser(sansMana(partie()), [vraie("Gitaxian Probe"), "p1", "hand"]);
    vide.players.p1!.life = 1;
    expect(essaie(vide, "p1", { type: "castSpell", cardId: sonde!, targets: [{ kind: "player", id: "p2" }] } as GameAction).ok).toBe(false);
  });
});

const enCombat = (g: GameState, attaquants: object[], blocages?: object[]): GameState => {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
  g = resous(act(g, "p1", { type: "declareAttackers", attackers: attaquants } as GameAction));
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" } as GameAction);
  return blocages ? act(g, "p2", { type: "declareBlockers", blocks: blocages } as GameAction) : g;
};
/** Répond aux questions en attente. */
const repondre = (g: GameState, choix: (q: string, o: { id: string; label: string }[]) => string | undefined): GameState => {
  while (g.replacementChoice) {
    const q = g.replacementChoice;
    g = act(g, q.playerId, { type: "chooseReplacement", optionId: choix(q.what, q.options) ?? q.recommended } as GameAction);
  }
  return g;
};

describe("Prévention et blessures simultanées (615.7, 120.4)", () => {
  it("un bouclier « the next 3 damage » : le joueur choisit les blessures prévenues", () => {
    let [g, gros, petit, soin] = poser(partie(), [creature("Gros", [], { power: "3", toughness: "3", oracleText: "Lifelink", keywords: ["Lifelink"] })], [creature("Petit", [], { power: "4", toughness: "4" })], [vraie("Healing Salve"), "p2", "hand"]);
    g = enCombat(g, [gros, petit].map((cardId) => ({ cardId, defender: "p2" })));
    g.damagePreventions = [{ sourceName: "Healing Salve", controllerId: "p2", toPlayers: ["p2"], remaining: 3 }] as unknown as GameState["damagePreventions"];
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" } as GameAction);
    expect(g.replacementChoice?.playerId).toBe("p2");
    const apres = repondre(g, (_q, o) => o.find((x) => x.label.startsWith("Gros"))!.id);
    expect([pv(apres, "p1"), pv(apres, "p2")]).toEqual([40, 36]);
    const autre = repondre(g, (_q, o) => o.find((x) => x.label.startsWith("Petit"))!.id);
    expect([pv(autre, "p1"), pv(autre, "p2")]).toEqual([43, 36]);
    void soin;
  });

  it("une seule phrase, un seul événement : Psionic Entity, Mangara", () => {
    const ensemble = (nom: string) => parsePermanentAbilities(vraie(nom).oracleText, nom, vraie(nom).typeLine).activated.map((a) => a.effects.effects.map((e) => !!e.ensemble));
    expect(ensemble("Psionic Entity")).toEqual([[false, true]]);
    expect(ensemble("Mangara of Corondor")).toEqual([[false, true]]);
  });

  it("Tangled Colony compte toutes les blessures du tour, même en marqueurs -1/-1", () => {
    let [g, colonie, infecte] = poser(partie(), [vraie("Tangled Colony")], [creature("Infecte", [], { power: "2", toughness: "2", oracleText: "Wither", keywords: ["Wither"] }), "p2"]);
    g = structuredClone(g);
    g.turn.activePlayerId = "p1";
    [g] = poser(g, [creature("Ogre", [], { power: "3", toughness: "3" }), "p1"]);
    g = enCombat(g, [{ cardId: colonie, defender: "p2" }], [{ cardId: infecte, attackerId: colonie }]);
    g = resous(act(g, "p1", { type: "nextStep", to: "main2" } as GameAction));
    expect(zone(g, colonie!)).toBe("graveyard");
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(2);
  });
});

describe("Types donnés dans toutes les zones (613.1d, 604.3)", () => {
  it("Conspiracy : les créatures de ton cimetière sont du type choisi", () => {
    let [g, ours] = poser(partie(), [creature("Ours")]);
    g = auCimetiere(g, ours!);
    let sort: string;
    [g, sort] = poser(g, [vraie("Zombie Apocalypse"), "p1", "hand"]) as [GameState, string];
    expect(zone(lancer(g, sort), ours!)).toBe("graveyard");
    // Conspiracy, type choisi Zombie : la créature du cimetière en est un.
    let complot: string;
    [g, complot] = poser(g, [vraie("Conspiracy")]) as [GameState, string];
    g = structuredClone(g);
    g.cards[complot]!.chosenType = "Zombie";
    expect(zone(lancer(g, sort), ours!)).toBe("battlefield");
  });

  it("Maskwood Nexus et les recherches ; un Changelin est de chaque type dans la bibliothèque aussi", () => {
    const trouvables = (avec: boolean): string[] => {
      let [g, ours, changelin, messager] = poser(partie(), [creature("Ours")], [vraie("Changeling Outcast")], [vraie("Elvish Harbinger"), "p1", "hand"]);
      for (const id of [ours!, changelin!]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "library", force: true } as GameAction);
      if (avec) [g] = poser(g, [vraie("Maskwood Nexus")]);
      const vues: string[] = [];
      lancer(g, messager!, { cartes: (o) => { vues.push(...o.map((id) => g.cardData[g.cards[id]!.cardId]!.name)); return []; } });
      return vues;
    };
    expect(trouvables(false)).toContain("Changeling Outcast");
    expect(trouvables(false)).not.toContain("Ours");
    expect(trouvables(true)).toContain("Ours");
  });

  it("Conspiracy : le type choisi remplace les types de créature des cartes en main", () => {
    let [g, complot, elfe] = poser(partie(), [vraie("Conspiracy")], [creature("Elfe", [], { typeLine: "Creature — Elf Warrior" }), "p1", "hand"]);
    g = structuredClone(g);
    g.cards[complot!]!.chosenType = "Goblin";
    expect(ligneHorsChamp(g, g.cards[elfe!]!)).toBe("Creature — Goblin");
    expect(stateOf(g, g.cards[elfe!]!).subtypes).toEqual(["Goblin"]);
  });

  it("Planar Nexus est une carte Porte dans la bibliothèque", () => {
    let [g, nexus, portes] = poser(partie(), [vraie("Planar Nexus")], [vraie("Open the Gates"), "p1", "hand"]);
    g = act(g, "p1", { type: "moveCard", cardId: nexus!, to: "library", force: true } as GameAction);
    const vues: string[] = [];
    lancer(g, portes!, { choix: (_q, o) => { vues.push(...o.map((x) => x.label)); return undefined; }, cartes: (o) => { vues.push(...o.map((id) => g.cardData[g.cards[id]!.cardId]!.name)); return []; } });
    expect(vues).toContain("Planar Nexus");
  });
});

describe("Autres écarts comblés", () => {
  it("Vexing Devil : chaque adversaire peut accepter les blessures", () => {
    let [g, demon] = poser(partie(3), [vraie("Vexing Devil"), "p1", "hand"]);
    g = lancer(g, demon!, { choix: (_q, o) => o.find((x) => x.id === "yes" || x.id === "oui")?.id });
    expect([pv(g, "p2"), pv(g, "p3")]).toEqual([36, 36]);
    expect(zone(g, demon!)).toBe("graveyard");
  });

  it("Cold Storage parti puis revenu ne rend plus les créatures exilées avant (400.7)", () => {
    let [g, froid, ours, autre] = poser(partie(), [vraie("Cold Storage")], [creature("Ours")], [creature("Autre")]);
    const exiler = (id: string) => { g = resous(act(g, "p1", { type: "activateAbility", cardId: froid!, index: 0, targets: [{ kind: "card", id }] } as GameAction)); };
    exiler(ours!);
    expect(g.cards[ours!]!.exiledWith).toBe(froid);
    g = act(g, "p1", { type: "moveCard", cardId: froid!, to: "hand", force: true } as GameAction);
    g = act(g, "p1", { type: "moveCard", cardId: froid!, to: "battlefield", force: true } as GameAction);
    expect(g.cards[ours!]!.exiledWith).toBeUndefined();
    exiler(autre!);
    g = resous(act(g, "p1", { type: "activateAbility", cardId: froid!, index: 1 } as GameAction));
    expect([zone(g, ours!), zone(g, autre!)]).toEqual(["exile", "battlefield"]);
  });

  it("Master of Cruelties n'assigne pas de blessures pendant ce combat seulement", () => {
    let [g, maitre] = poser(partie(), [vraie("Master of Cruelties")]);
    g = resous(enCombat(g, [{ cardId: maitre, defender: "p2" }]));
    expect(pv(g, "p2")).toBe(1);
    expect(hasKeyword(g, g.cards[maitre!]!, ASSIGNS_NO_DAMAGE as unknown as CombatKeyword)).toBe(true);
    g = resous(act(g, "p1", { type: "nextStep", to: "main2" } as GameAction));
    expect(pv(g, "p2")).toBe(1);
    expect(hasKeyword(g, g.cards[maitre!]!, ASSIGNS_NO_DAMAGE as unknown as CombatKeyword)).toBe(false);
  });

  it("obligée d'attaquer sans pouvoir attaquer de joueur : elle attaque un planeswalker (508.1d)", () => {
    let [g, bete, teferi] = poser(partie(), [vraie("Juggernaut")], [vraie("Teferi, Hero of Dominaria"), "p2"]);
    [g] = poser(g, [fakeCard("Refuge", { typeLine: "Enchantment", oracleText: "Creatures can't attack you." }), "p2"]);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
    expect(essaie(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bete!, defender: "p2" }] } as GameAction).ok).toBe(false);
    expect(essaie(g, "p1", { type: "declareAttackers", attackers: [] } as GameAction).ok).toBe(false);
    expect(essaie(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bete!, defender: "p2", permanent: teferi! }] } as GameAction).ok).toBe(true);
    expect(attackDutyBreach(g, g.players.p1!, [])?.instanceId).toBe(bete);
  });

  it("Esix : un effet qui crée deux sortes de jetons ne pose la question qu'une fois (614.5)", () => {
    let [g, , , sort] = poser(partie(), [vraie("Esix, Fractal Bloom")], [creature("Ours")], [fakeCard("Provisions", { typeLine: "Sorcery", oracleText: "Create a Treasure token and a Food token." }), "p1", "hand"]);
    const questions: string[] = [];
    g = lancer(g, sort!, { choix: (q, o) => { questions.push(q); return o.find((x) => /Ours/.test(x.label))?.id; } });
    expect(questions).toHaveLength(1);
    const jetons = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken).map((id) => g.cardData[g.cards[id]!.cardId]!.name);
    expect(jetons).toEqual(["Ours", "Ours"]);
  });

  it("Hit the Mother Lode : les Trésors arrivent après la carte découverte (701.57a)", () => {
    let [g, sort] = poser(partie(), [vraie("Hit the Mother Lode"), "p1", "hand"]);
    g = lancer(g, sort!);
    const tresors = (e: GameState) => e.players.p1!.zones.battlefield.filter((id) => e.cards[id]!.isToken).length;
    expect(g.pendingCast?.declined).toBe("hand");
    expect(tresors(g)).toBe(0);
    const mv = g.cardData[g.cards[g.pendingCast!.cardId]!.cardId]!.manaValue;
    g = act(g, "p1", { type: "declineCast", cardId: g.pendingCast!.cardId } as GameAction);
    expect(tresors(g)).toBe(10 - mv);
  });
});
