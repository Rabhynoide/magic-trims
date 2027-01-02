// Cartes manquantes, lot O2 (copies) : une carte (ou une règle) par test ; la lecture et la fumée sont dans `lots/manquantes-o2`.
import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { colorsOf, hasKeyword } from "../src/combat.js";
import { currentTypeLine, stackTargetSpecs } from "../src/reducer.js";
import { act, inHand, inLibrary, put, refuse } from "./argentum-helpers.js";
import { activer, artefact, attaquer, auCimetiere, avancer, carte, cartesDuLot, type Choix, type Cible, conseil, deplacer, detruire, force, jetons, joueur, lancer, main, mana, nomDe, ours, partie, pv, refuseSort, regler, rituel, selon, terrain, viserEnAttente, zone, zones } from "./aides-manquantes.js";
import lot from "./lots/manquantes-o2.json" with { type: "json" };

const real = cartesDuLot(lot);
const copieDe = (g: GameState, id: string) => nomDe(g, id);
const enJeu = (g: GameState, j = "p1") => g.players[j]!.zones.battlefield;
const type = (g: GameState, id: string) => currentTypeLine(g, g.cards[id]!);
const oui = selon([/./, "yes"]);
const non = selon([/./, "no"]);
const volant = (nom: string, f: number, e: number, plus: Partial<CardData> = {}) => ours(nom, f, e, { oracleText: "Flying", keywords: ["Flying"], ...plus });
/** Lance toutes les copies proposées l'une après l'autre. */
const lancerCopies = (g: GameState, cibles: Cible[] = [], choix: Choix = conseil) => {
  for (let i = 0; i < 10 && g.pendingCast; i++) {
    const id = g.pendingCast.cardId ?? g.pendingCast.cardIds![0]!;
    g = regler(act(g, g.pendingCast.playerId, { type: "castSpell", cardId: id, ...(cibles.length ? { targets: cibles } : {}) } as never), choix);
  }
  return g;
};
const debutDeTour = (etape: string, j = "p1") => (g: GameState) => g.turn.activePlayerId === j && g.turn.step === etape && g.turn.number > 1;

describe("cartes manquantes, lot O2 : devenir une copie", () => {
  it("Assimilation Aegis : la créature équipée copie l'exilée tant que l'équipement reste attaché", () => {
    let g = partie();
    let gros: string, moi: string, autre: string, e: string;
    [g, gros] = put(g, "p2", volant("Dragon", 6, 6));
    [g, moi] = put(g, "p1", ours("Petit", 1, 1));
    [g, autre] = put(g, "p1", ours("Autre", 1, 2), 1);
    g = lancer(mana(g, { C: 4 }), real("Assimilation Aegis"));
    e = enJeu(g).find((id) => nomDe(g, id) === "Assimilation Aegis")!;
    g = viserEnAttente(g, [carte(gros)]);
    expect(zone(g, gros)).toBe("exile");
    g = regler(activer(g, e, 0, [carte(moi)]));
    expect([copieDe(g, moi), ...force(g, moi)]).toEqual(["Dragon", 6, 6]);
    g = regler(activer(g, e, 0, [carte(autre)]));
    expect([copieDe(g, moi), copieDe(g, autre)]).toEqual(["Petit", "Dragon"]);
    // L'équipement part : l'exilée revient, la copie cesse.
    g = lancer(g, rituel("Casse", 0, "Destroy target artifact."), [carte(e)]);
    expect(copieDe(g, autre)).toBe("Autre");
    expect(zone(g, gros)).toBe("battlefield");
  });

  it("Blade of Shared Souls : copie facultative d'une autre créature", () => {
    let g = partie();
    let moi: string, gros: string;
    [g, moi] = put(g, "p1", ours("Petit", 1, 1));
    [g, gros] = put(g, "p1", volant("Dragon", 6, 6), 1);
    let e: string;
    [g, e] = put(g, "p1", real("Blade of Shared Souls"));
    // « For Mirrodin! » : le jeton rebelle est équipé, sans copier.
    g = regler(g, non);
    if (g.stack.length) g = viserEnAttente(g, [carte(gros)], non);
    g = regler(activer(mana(g, { C: 2 }), e, 0, [carte(moi)]), oui);
    g = viserEnAttente(g, [carte(gros)], oui);
    expect([copieDe(g, moi), ...force(g, moi)]).toEqual(["Dragon", 6, 6]);
  });

  it("Secret Invasion : copie jusqu'à ce que l'aura parte, garde {2}", () => {
    let g = partie();
    let gros: string, moi: string;
    [g, gros] = put(g, "p2", volant("Dragon", 6, 6));
    [g, moi] = put(g, "p1", ours("Petit", 1, 1));
    g = lancer(g, real("Secret Invasion"), [carte(moi)]);
    g = viserEnAttente(g, [carte(gros)]);
    expect([zone(g, gros), copieDe(g, moi)]).toEqual(["exile", "Dragon"]);
    const aura = enJeu(g).find((id) => nomDe(g, id) === "Secret Invasion")!;
    g = lancer(g, rituel("Casse", 0, "Destroy target enchantment."), [carte(aura)]);
    expect([zone(g, gros), copieDe(g, moi)]).toEqual(["battlefield", "Petit"]);
  });

  it("Secret Invasion sur un jeton exilé : la copie garde ses valeurs", () => {
    let g = partie();
    let moi: string;
    [g, moi] = put(g, "p1", ours("Petit", 1, 1));
    g = lancer(g, rituel("Soldat", 0, "Target opponent creates a 5/5 green Beast creature token."), [joueur("p2")]);
    const b = jetons(g, "p2")[0]!;
    g = viserEnAttente(lancer(g, real("Secret Invasion"), [carte(moi)]), [carte(b)]);
    expect(force(g, moi)).toEqual([5, 5]);
  });

  it("Metamorphic Alteration : la créature enchantée copie la créature choisie", () => {
    let g = partie();
    let gros: string, moi: string;
    [g, gros] = put(g, "p2", volant("Dragon", 6, 6));
    [g, moi] = put(g, "p1", ours("Petit", 1, 1));
    g = lancer(g, real("Metamorphic Alteration"), [carte(moi)], {}, (c) => c.options.find((o) => o.id === gros)?.id ?? conseil(c));
    expect([copieDe(g, moi), ...force(g, moi)]).toEqual(["Dragon", 6, 6]);
    const aura = enJeu(g).find((id) => nomDe(g, id) === "Metamorphic Alteration")!;
    expect(hasKeyword(g, g.cards[moi]!, "flying")).toBe(true);
    g = lancer(g, rituel("Casse", 0, "Destroy target enchantment."), [carte(aura)]);
    expect([copieDe(g, moi), ...force(g, moi)]).toEqual(["Petit", 1, 1]);
  });

  it("Vesuvan Doppelganger : sans la couleur, et copie une autre créature à l'entretien", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = put(g, "p2", ours("Vert", 3, 3, { colors: ["G"] }));
    [g, b] = put(g, "p2", ours("Rouge", 5, 5, { colors: ["R"] }), 1);
    g = lancer(g, real("Vesuvan Doppelganger", { colors: ["U"] }), [], {}, conseil, [a]);
    const moi = enJeu(g).find((id) => nomDe(g, id) === "Vert")!;
    expect(colorsOf(g, g.cards[moi]!)).toEqual(["U"]);
    g = avancer(g, debutDeTour("upkeep"));
    g = viserEnAttente(g, [carte(b)], oui);
    expect([copieDe(g, moi), ...colorsOf(g, g.cards[moi]!)]).toEqual(["Rouge", "U"]);
    // La capacité est conservée.
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    g = avancer(g, debutDeTour("upkeep"));
    g = viserEnAttente(g, [carte(a)], oui);
    expect(copieDe(g, moi)).toBe("Vert");
  });

  it("Dermotaxi : copie la carte exilée jusqu'à la fin du tour, encore Véhicule artefact", () => {
    let g = partie();
    let c: string, a: string, b: string;
    [g, c] = auCimetiere(g, "p2", volant("Dragon", 6, 6));
    [g, a] = put(g, "p1", ours("A"));
    [g, b] = put(g, "p1", ours("B"), 1);
    g = lancer(g, real("Dermotaxi"), [], {}, (x) => x.options.find((o) => o.id === c)?.id ?? conseil(x));
    expect(zone(g, c)).toBe("exile");
    const d = enJeu(g).find((id) => nomDe(g, id) === "Dermotaxi")!;
    g = regler(activer(g, d, 0, [], { tap: [a, b] }));
    expect(copieDe(g, d)).toBe("Dragon");
    expect(type(g, d)).toMatch(/Artifact.*Creature.*Vehicle/);
  });

  it("Mimeoplasm : X cartes exilées, trois marqueurs chacune, puis copie 0/0", () => {
    let g = partie();
    const cs: string[] = [];
    for (let i = 0; i < 3; i++) {
      let c: string;
      [g, c] = auCimetiere(g, "p1", volant(`Dragon${i}`, 6, 6), i);
      cs.push(c);
    }
    g = lancer(mana(g, { C: 4 }), real("Mimeoplasm, Revered One", { manaCost: "{X}" }), [], { x: 2 }, (c) => c.options.find((o) => cs.includes(o.id))?.id ?? conseil(c));
    const m = enJeu(g)[0]!;
    expect(cs.filter((c) => zone(g, c) === "exile")).toHaveLength(2);
    expect(g.cards[m]!.counters["+1/+1"]).toBe(6);
    const pris = cs.find((c) => zone(g, c) === "exile")!;
    g = regler(activer(g, m, 0, [carte(pris)]));
    expect(copieDe(g, m)).toContain("Dragon");
    expect(force(g, m)).toEqual([6, 6]);
    expect(hasKeyword(g, g.cards[m]!, "flying")).toBe(true);
  });

  it("Dinosaur Headdress : la créature équipée copie une carte de la fabrication", () => {
    let g = partie();
    let axe: string, mat: string, moi: string;
    [g, axe] = put(g, "p1", real("Paleontologist's Pick-Axe // Dinosaur Headdress"));
    [g, mat] = put(g, "p1", volant("Dragon", 6, 6), 1);
    [g, moi] = put(g, "p1", ours("Petit", 1, 1), 2);
    const i = 1;
    g = regler(activer(mana(g, { C: 5 }), axe, i, [], { exile: [mat] }));
    expect(zone(g, mat)).toBe("exile");
    g = viserEnAttente(g, [carte(moi)]);
    expect([copieDe(g, moi), ...force(g, moi)]).toEqual(["Dragon", 6, 6]);
  });

  it("The Fourteenth Doctor : les Docteurs au cimetière, arrive en copie avec la célérité", () => {
    let g = partie();
    let d: string;
    [g, d] = inLibrary(g, "p1", volant("Dixième", 5, 5, { typeLine: "Legendary Creature — Time Lord Doctor" }), 0);
    const n = g.players["p1"]!.zones.library.length;
    g = lancer(g, real("The Fourteenth Doctor"), [], {}, oui, [d]);
    expect([zone(g, d), g.players["p1"]!.zones.graveyard.length, g.players["p1"]!.zones.library.length]).toEqual(["graveyard", 1, n - 1]);
    const m = enJeu(g)[0]!;
    expect(copieDe(g, m)).toBe("Dixième");
    expect(hasKeyword(g, g.cards[m]!, "haste")).toBe(true);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect(hasKeyword(g, g.cards[m]!, "haste")).toBe(false);
  });

  it("Niko : les Éclats copient la créature exilée, qui revient à l'étape de fin", () => {
    let g = partie();
    let c: string;
    [g, c] = put(g, "p1", volant("Dragon", 6, 6));
    g = lancer(mana(g, { C: 2 }), real("Niko, Light of Hope"));
    const n = enJeu(g).find((id) => nomDe(g, id).startsWith("Niko"))!;
    const ecl = jetons(g, "p1");
    expect(ecl).toHaveLength(2);
    g = structuredClone(g);
    g.cards[n]!.summoningSick = false;
    g = regler(activer(g, n, 0, [carte(c)]));
    expect([zone(g, c), ...ecl.map((e) => copieDe(g, e))]).toEqual(["exile", "Dragon", "Dragon"]);
    g = avancer(g, (s) => s.turn.step === "end" && s.stack.length === 0 && zone(s, c) === "battlefield");
    expect(ecl.map((e) => copieDe(g, e))).toEqual(["Shard", "Shard"]);
  });

  it("Mystic Reflection : les prochaines créatures arrivent en copies, une seule fois", () => {
    let g = partie();
    let c: string;
    [g, c] = put(g, "p2", volant("Dragon", 6, 6));
    g = lancer(g, real("Mystic Reflection"), [carte(c)]);
    g = lancer(g, rituel("Deux soldats", 0, "Create two 1/1 white Soldier creature tokens."));
    expect(jetons(g, "p1").map((id) => copieDe(g, id))).toEqual(["Dragon", "Dragon"]);
    g = lancer(g, ours("Suivante", 1, 1));
    expect(enJeu(g).some((id) => nomDe(g, id) === "Suivante")).toBe(true);
  });

  it("Deceiver of Form : les autres créatures copient la carte révélée", () => {
    let g = partie();
    let d: string, a: string, r: string;
    [g, d] = put(g, "p1", real("Deceiver of Form"));
    [g, a] = put(g, "p1", ours("Petit", 1, 1), 1);
    [g, r] = inLibrary(g, "p1", volant("Dragon", 6, 6));
    g = avancer(g, (s) => s.turn.step === "beginCombat" && s.stack.length === 0 && !s.replacementChoice, oui);
    expect([copieDe(g, a), copieDe(g, d)]).toEqual(["Dragon", "Deceiver of Form"]);
    expect(g.players["p1"]!.zones.library.at(-1)).toBe(r);
  });

  it("Shapeshifter's Marrow : devient la carte de créature révélée", () => {
    let g = partie();
    let m: string, r: string;
    [g, m] = put(g, "p1", real("Shapeshifter's Marrow"));
    [g, r] = inLibrary(g, "p2", volant("Dragon", 6, 6));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "upkeep" && s.stack.length === 0);
    expect([zone(g, r), copieDe(g, m), type(g, m).includes("Creature")]).toEqual(["graveyard", "Dragon", true]);
  });

  it("Lazav : crime, marqueur, copie jusqu'à la fin du tour", () => {
    let g = partie();
    let l: string, c: string;
    [g, l] = put(g, "p1", real("Lazav, Familiar Stranger"));
    [g, c] = auCimetiere(g, "p2", volant("Dragon", 6, 6));
    const choix: Choix = (x) => x.options.find((o) => o.id === c)?.id ?? oui(x);
    g = regler(lancer(g, rituel("Crime", 0, "~ deals 1 damage to target player."), [joueur("p2")], {}, choix), choix, [c]);
    expect([g.cards[l]!.counters["+1/+1"], zone(g, c), copieDe(g, l), ...force(g, l)]).toEqual([1, "exile", "Dragon", 7, 7]);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect(copieDe(g, l)).toBe("Lazav, Familiar Stranger");
  });

  it("Taskmaster : copie en gardant son nom et ses types", () => {
    let g = partie();
    let t: string, c: string;
    [g, t] = put(g, "p1", real("Taskmaster, Mercenary Mimic"));
    [g, c] = auCimetiere(g, "p2", volant("Dragon", 6, 6));
    g = avancer(g, debutDeTour("main1"));
    g = viserEnAttente(g, [carte(c)]);
    expect([copieDe(g, t), ...force(g, t)]).toEqual(["Taskmaster, Mercenary Mimic", 6, 6]);
    expect(type(g, t)).toMatch(/Legendary.*Creature — Human Mercenary Villain/);
    expect(hasKeyword(g, g.cards[t]!, "flying")).toBe(true);
  });

  it("The Animus : marqueur de mémoire puis copie jusqu'à ton prochain tour", () => {
    let g = partie();
    let a: string, l: string, c: string;
    [g, a] = put(g, "p1", real("The Animus"));
    [g, l] = put(g, "p1", ours("Légende", 1, 1, { typeLine: "Legendary Creature — Human" }), 1);
    [g, c] = auCimetiere(g, "p2", volant("Dragon", 6, 6, { typeLine: "Legendary Creature — Dragon" }));
    g = avancer(g, (s) => s.turn.step === "end");
    g = viserEnAttente(g, [carte(c)]);
    expect([zone(g, c), g.cards[c]!.counters["memory"]]).toEqual(["exile", 1]);
    g = avancer(g, debutDeTour("main1"));
    g = regler(activer(g, a, 0, [carte(l), carte(c)]));
    expect(copieDe(g, l)).toBe("Dragon");
  });

  it("Court of Vantress : jeton pour le monarque, copie sinon", () => {
    let g = partie();
    let v: string;
    [g, v] = put(g, "p2", artefact("Relique"));
    g = lancer(g, real("Court of Vantress"));
    expect(g.monarch).toBe("p1");
    const court = enJeu(g)[0]!;
    let h = avancer(g, debutDeTour("upkeep"));
    h = viserEnAttente(h, [carte(v)], oui);
    expect(jetons(h, "p1", "Relique")).toHaveLength(1);
    let k = structuredClone(g);
    k.monarch = "p3";
    k = viserEnAttente(avancer(k, debutDeTour("upkeep")), [carte(v)], oui);
    expect(copieDe(k, court)).toBe("Relique");
  });

  it("Kaya : un jeton copie une carte de créature exilée, avec le vol", () => {
    let g = partie();
    let k: string, c: string;
    [g, k] = put(g, "p1", real("Kaya, Spirits' Justice", { loyalty: "3" }));
    g = lancer(g, rituel("Soldat", 0, "Create a 1/1 white Soldier creature token."));
    const s = jetons(g, "p1")[0]!;
    [g, c] = auCimetiere(g, "p1", ours("Géant", 7, 7));
    g = lancer(g, rituel("Exil", 0, "Exile target card from a graveyard."), [carte(c)], {}, (x) => x.options.find((o) => o.id === c)?.id ?? oui(x));
    g = viserEnAttente(g, [carte(s)], (x) => x.options.find((o) => o.id === c)?.id ?? oui(x));
    expect(k).toBeTruthy();
    expect([copieDe(g, s), ...force(g, s), hasKeyword(g, g.cards[s]!, "flying")]).toEqual(["Géant", 7, 7, true]);
  });
});

describe("cartes manquantes, lot O2 : jetons copies", () => {
  it("Altaïr : exile avec un marqueur, jetons attaquants exilés à la fin du combat", () => {
    let g = partie();
    let a: string, c: string, vieux: string;
    [g, a] = put(g, "p1", real("Altaïr Ibn-La'Ahad"));
    [g, c] = auCimetiere(g, "p1", ours("Tueur", 4, 4, { typeLine: "Creature — Human Assassin" }));
    [g, vieux] = auCimetiere(g, "p1", ours("Ancien", 5, 5), 1);
    g = structuredClone(deplacer(g, vieux, "exile"));
    g.cards[vieux]!.counters["memory"] = 1;
    g = viserEnAttente(attaquer(g, { [a]: "p2" }), [carte(c)]);
    const js = jetons(g, "p1");
    expect(js.map((j) => copieDe(g, j)).sort()).toEqual(["Ancien", "Tueur"]);
    expect(js.every((j) => g.cards[j]!.tapped && g.combat?.attackers[j])).toBe(true);
    expect(g.cards[c]!.counters["memory"]).toBe(1);
    g = avancer(g, (s) => s.turn.step === "main2");
    expect(jetons(g, "p1")).toHaveLength(0);
  });

  it("Arna Kennerüd : marqueurs doublés, copies attachées à la créature", () => {
    let g = partie();
    let c: string, e: string;
    [g] = put(g, "p1", real("Arna Kennerüd, Skycaptain"));
    [g, c] = put(g, "p1", ours("Porteur", 2, 2), 1);
    [g, e] = put(g, "p1", artefact("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+1.\nEquip {0}" }), 2);
    g = regler(activer(g, e, 0, [carte(c)]));
    g = structuredClone(g);
    g.cards[c]!.counters["+1/+1"] = 2;
    g = regler(attaquer(g, { [c]: "p2" }));
    expect(g.cards[c]!.counters["+1/+1"]).toBe(4);
    expect(jetons(g, "p1", "Épée").map((j) => g.cards[j]!.attachedTo)).toEqual([c]);
    expect(force(g, c)).toEqual([8, 8]);
  });

  it("Stangg : le jumeau légendaire attaque avec les copies des attachés, tout est sacrifié", () => {
    let g = partie();
    let s: string, e: string;
    [g, s] = put(g, "p1", real("Stangg, Echo Warrior"));
    [g, e] = put(g, "p1", artefact("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+1.\nEquip {0}" }), 2);
    g = regler(activer(g, e, 0, [carte(s)]));
    g = regler(attaquer(g, { [s]: "p2" }));
    const [j] = jetons(g, "p1", "Stangg Twin");
    expect([type(g, j!), ...force(g, j!), !!g.combat?.attackers[j!]]).toEqual(["Legendary Token Creature — Human Warrior", 4, 5, true]);
    expect(jetons(g, "p1", "Épée").map((x) => g.cards[x]!.attachedTo)).toEqual([j]);
    g = avancer(g, (x) => x.turn.activePlayerId === "p2");
    expect(jetons(g, "p1")).toHaveLength(0);
    expect(zones(g, s, e)).toEqual(["battlefield", "battlefield"]);
  });

  it("Coiling Rebirth : la copie 1/1 seulement si le cadeau est promis et la créature non légendaire", () => {
    for (const [legende, promis, attendu] of [[false, true, 1], [true, true, 0], [false, false, 0]] as const) {
      let g = partie();
      let c: string;
      [g, c] = auCimetiere(g, "p1", ours("Revenant", 4, 4, { typeLine: `${legende ? "Legendary " : ""}Creature — Bear` }));
      g = lancer(g, real("Coiling Rebirth"), [carte(c)], promis ? { gift: "p2" } : {});
      expect(zone(g, c)).toBe("battlefield");
      const js = jetons(g, "p1", "Revenant");
      expect(js).toHaveLength(attendu);
      if (js[0]) expect(force(g, js[0])).toEqual([1, 1]);
    }
  });

  it("Daretti : trois copies d'un artefact du champ de bataille ou d'un cimetière", () => {
    for (const ou of ["jeu", "cimetiere"] as const) {
      let g = partie();
      let d: string, a: string;
      [g, d] = put(g, "p1", real("Daretti, Ingenious Iconoclast", { loyalty: "8" }));
      [g, a] = ou === "jeu" ? put(g, "p2", artefact("Relique")) : auCimetiere(g, "p2", artefact("Relique"));
      g = structuredClone(g);
      g.cards[d]!.counters["loyalty"] = 8;
      g = regler(activer(g, d, 2, [carte(a)]));
      expect(jetons(g, "p1", "Relique")).toHaveLength(3);
    }
  });

  it("Dual Nature : jeton à l'arrivée, homonymes exilés au départ, tous ses jetons à la fin", () => {
    let g = partie();
    let n: string;
    [g, n] = put(g, "p1", real("Dual Nature"));
    g = lancer(g, ours("Loup", 3, 3));
    g = lancer(g, ours("Chat", 1, 1));
    expect(jetons(g, "p1").map((j) => copieDe(g, j)).sort()).toEqual(["Chat", "Loup"]);
    const loup = enJeu(g).find((id) => copieDe(g, id) === "Loup" && !g.cards[id]!.isToken)!;
    g = lancer(g, detruire(), [carte(loup)]);
    expect(jetons(g, "p1").map((j) => copieDe(g, j))).toEqual(["Chat"]);
    g = lancer(g, rituel("Casse", 0, "Destroy target enchantment."), [carte(n)]);
    expect(jetons(g, "p1")).toHaveLength(0);
  });

  it("Echo Chamber : un adversaire choisit la créature ; célérité, exilée à la fin", () => {
    let g = partie(2);
    let e: string, a: string, b: string;
    [g, e] = put(g, "p1", real("Echo Chamber"));
    [g, a] = put(g, "p2", ours("Faible", 1, 1));
    [g, b] = put(g, "p2", ours("Fort", 6, 6), 1);
    g = mana(g, { C: 4 });
    const choix: Choix = (c) => c.options.find((o) => o.id === a)?.id ?? conseil(c);
    g = act(g, "p1", { type: "activateAbility", cardId: e, index: 0 } as never);
    if (g.stack.some((id) => g.cards[id]!.ability?.needsTargets)) g = act(g, "p2", { type: "chooseTargets", cardId: g.stack[0]!, targets: [carte(a)] } as never);
    g = regler(g, choix);
    const [j] = jetons(g, "p1");
    expect([copieDe(g, j!), hasKeyword(g, g.cards[j!]!, "haste")]).toEqual(["Faible", true]);
    expect(b).toBeTruthy();
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect(jetons(g, "p1")).toHaveLength(0);
  });

  it("Elemental Expressionist : exilée au lieu de quitter le jeu, un Élémental 4/4", () => {
    let g = partie();
    let c: string;
    [g] = put(g, "p1", real("Elemental Expressionist"));
    [g, c] = put(g, "p1", ours("Petit", 1, 1), 1);
    g = viserEnAttente(lancer(g, rituel("Sort", 0)), [carte(c)]);
    g = lancer(g, detruire(), [carte(c)]);
    if (g.stack.length) g = viserEnAttente(g, [carte(enJeu(g)[0]!)]);
    expect(zone(g, c)).toBe("exile");
    expect(jetons(g, "p1").map((j) => force(g, j))).toEqual([[4, 4]]);
  });

  it("Firion : la copie de l'équipement réduit le coût d'équipement de {2} et part au prochain entretien", () => {
    let g = partie();
    let f: string;
    [g, f] = put(g, "p1", real("Firion, Wild Rose Warrior"));
    g = lancer(g, artefact("Marteau", { manaCost: "{0}", typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +3/+0.\nEquip {2}" }));
    const [j] = jetons(g, "p1", "Marteau");
    g = regler(activer(g, j!, 0, [carte(f)]));
    expect([g.cards[j!]!.attachedTo, hasKeyword(g, g.cards[f]!, "haste"), force(g, f)[0]]).toEqual([f, true, 6]);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "draw");
    expect(jetons(g, "p1")).toHaveLength(0);
  });

  it("Grist : revient transformé quand une créature arrive du cimetière ; +1 et −6", () => {
    let g = partie();
    let gr: string, c: string;
    [g, gr] = put(g, "p1", real("Grist, Voracious Larva // Grist, the Plague Swarm"));
    [g, c] = auCimetiere(g, "p1", ours("Revenant", 4, 4));
    g = lancer(mana(g, { G: 1 }), rituel("Retour", 0, "Return target creature card from your graveyard to the battlefield."), [carte(c)], {}, oui);
    expect([zone(g, gr), g.cards[gr]!.faceIndex]).toEqual(["battlefield", 1]);
    [g] = inLibrary(g, "p1", ours("Noire", 2, 2, { colors: ["B"] }), 0);
    [g] = inLibrary(g, "p1", ours("Verte", 3, 3, { colors: ["G"] }), 1);
    const h = regler(activer(g, gr, 0));
    expect(jetons(h, "p1").map((j) => h.cards[j]!.counters["deathtouch"])).toEqual([1]);
    let k = structuredClone(h);
    k.cards[gr]!.counters["loyalty"] = 7;
    k.cards[gr]!.loyaltyActivatedTurn = undefined as never;
    k = avancer(k, debutDeTour("main1"));
    k = regler(activer(k, gr, 2));
    const js = jetons(k, "p1").filter((j) => /Noire|Verte/.test(copieDe(k, j)));
    expect(js.map((j) => [...force(k, j), type(k, j)])).toEqual([[1, 1, "Creature — Insect"], [1, 1, "Creature — Insect"]]);
  });

  it("Grub : copie attaquante de la créature flétrie, sacrifiée à l'étape de fin", () => {
    let g = partie();
    let gr: string, c: string;
    [g, gr] = put(g, "p1", real("Grub, Storied Matriarch // Grub, Notorious Auntie"));
    [g, c] = put(g, "p1", ours("Fort", 6, 6), 1);
    g = structuredClone(g);
    g.cards[gr]!.faceIndex = 1;
    g = regler(attaquer(g, { [gr]: "p2" }), (x) => x.options.find((o) => o.id === c)?.id ?? oui(x));
    expect(g.cards[c]!.counters["-1/-1"]).toBe(1);
    const [j] = jetons(g, "p1", "Fort");
    expect([...force(g, j!), !!g.combat?.attackers[j!]]).toEqual([6, 6, true]);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect(jetons(g, "p1", "Fort")).toHaveLength(0);
  });

  it("Imperial Mask : défense talismanique ; sans coéquipier, pas de jeton", () => {
    let g = partie();
    g = lancer(g, real("Imperial Mask"));
    expect(jetons(g, "p1")).toHaveLength(0);
    const [h, id] = inHand(g, "p2", { ...rituel("Éclair", 0, "~ deals 3 damage to target player."), typeLine: "Instant" });
    refuse(h, "p2", { type: "castSpell", cardId: id, targets: [joueur("p1")] } as never);
  });

  it("Leonardo da Vinci : l'artefact défaussé devient un Thopter 0/2 volant", () => {
    for (const k of [artefact("Relique"), rituel("Sort")]) {
      let g = partie();
      let l: string, a: string;
      [g, l] = put(g, "p1", real("Leonardo da Vinci"));
      [g, a] = inHand(g, "p1", k);
      g = regler(activer(mana(g, { U: 1, C: 2 }), l, 1), conseil, [a]);
      const js = jetons(g, "p1");
      if (k.typeLine === "Sorcery") {
        expect([js.length, zone(g, a)]).toEqual([0, "graveyard"]);
        continue;
      }
      expect(zone(g, a)).toBe("exile");
      expect([copieDe(g, js[0]!), type(g, js[0]!), ...force(g, js[0]!), hasKeyword(g, g.cards[js[0]!]!, "flying")]).toEqual(["Relique", "Artifact Creature — Thopter", 0, 2, true]);
    }
  });

  it("Lucy MacLean : un autre joueur crée la copie, pioche si c'est un adversaire, une fois par tour", () => {
    let g = partie();
    [g] = put(g, "p1", real("Lucy MacLean, Positively Armed"));
    const avant = main(g, "p1");
    g = lancer(g, rituel("Soldat", 0, "Create a 1/1 white Soldier creature token."), [], {}, oui);
    g = viserEnAttente(g, [joueur("p2")], oui);
    expect([jetons(g, "p2").length, jetons(g, "p1").length, main(g, "p1") - avant]).toEqual([1, 1, 0]);
    // Déjà fait ce tour : plus rien pour le jeton créé ainsi ni pour le suivant (603.2h).
    if (g.stack.length) g = viserEnAttente(g, [joueur("p3")], oui);
    expect(jetons(g, "p3")).toHaveLength(0);
    g = lancer(g, rituel("Soldat2", 0, "Create a 1/1 white Soldier creature token."), [], {}, oui);
    expect([jetons(g, "p2").length, jetons(g, "p1").length]).toEqual([1, 2]);
  });

  it("Mirage Phalanx : chaque créature appariée crée sa copie, sans association d'âmes", () => {
    let g = partie();
    let c: string;
    [g, c] = put(g, "p1", ours("Ami", 2, 2));
    g = lancer(g, real("Mirage Phalanx"), [], {}, (x) => x.options.find((o) => o.id === c)?.id ?? oui(x), [c]);
    g = avancer(g, (s) => s.turn.step === "beginCombat" && s.stack.length === 0 && jetons(s, "p1").length > 0);
    const js = jetons(g, "p1");
    expect(js.map((j) => copieDe(g, j)).sort()).toEqual(["Ami", "Mirage Phalanx"]);
    expect(js.every((j) => hasKeyword(g, g.cards[j]!, "haste"))).toBe(true);
    const copie = js.find((j) => copieDe(g, j) === "Mirage Phalanx")!;
    expect(hasKeyword(g, g.cards[copie]!, "soulbond")).toBe(false);
    g = avancer(g, (s) => s.turn.step === "main2");
    expect(jetons(g, "p1")).toHaveLength(0);
  });

  it("Ochre Jelly : se scinde à l'étape de fin, moitié des marqueurs", () => {
    for (const [x, n] of [[5, 2], [1, undefined]] as const) {
      let g = partie();
      g = lancer(mana(g, { C: x }), real("Ochre Jelly", { manaCost: "{X}" }), [], { x });
      const o = enJeu(g)[0]!;
      expect(g.cards[o]!.counters["+1/+1"]).toBe(x);
      g = lancer(g, detruire(), [carte(o)]);
      expect(jetons(g, "p1")).toHaveLength(0);
      g = avancer(g, (s) => s.turn.step === "end" && s.stack.length === 0 && (n === undefined || jetons(s, "p1").length > 0) || s.turn.activePlayerId === "p2");
      expect(jetons(g, "p1").map((j) => [copieDe(g, j), g.cards[j]!.counters["+1/+1"]])).toEqual(n ? [["Ochre Jelly", n]] : []);
    }
  });

  it("Ran and Shaw : copie non légendaire si lancé avec trois Dragons ou Leçons au cimetière", () => {
    for (const n of [3, 2]) {
      let g = partie();
      for (let i = 0; i < n; i++) g = auCimetiere(g, "p1", ours(`D${i}`, 1, 1, { typeLine: i ? "Creature — Dragon" : "Sorcery — Lesson" }), i)[0];
      g = lancer(g, real("Ran and Shaw"));
      const js = jetons(g, "p1");
      expect(js.map((j) => type(g, j))).toEqual(n === 3 ? ["Creature — Dragon"] : []);
    }
  });

  it("Shelob : copie Nourriture d'une créature blessée par une Araignée", () => {
    let g = partie();
    let s: string, c: string;
    [g, s] = put(g, "p1", real("Shelob, Child of Ungoliant"));
    [g, c] = put(g, "p2", ours("Victime", 2, 2));
    g = lancer(g, rituel("Morsure", 0, "Target creature you control fights target creature an opponent controls."), [carte(s), carte(c)]);
    const [j] = jetons(g, "p1", "Victime");
    expect(type(g, j!)).toBe("Artifact — Food");
    const vie = pv(g, "p1");
    g = regler(activer(mana(g, { C: 2 }), j!, 0));
    expect(pv(g, "p1")).toBe(vie + 3);
    // Sans blessure d'Araignée : rien.
    let h = partie(), d: string;
    [h] = put(h, "p1", real("Shelob, Child of Ungoliant"));
    [h, d] = put(h, "p2", ours("Autre", 2, 2));
    h = lancer(h, detruire(), [carte(d)]);
    expect(jetons(h, "p1")).toHaveLength(0);
  });

  it("Sin : exile au hasard un permanent, recommence tant que c'est un terrain", () => {
    let g = partie();
    let c: string;
    g = auCimetiere(g, "p1", terrain("Forêt"), 0)[0];
    [g, c] = auCimetiere(g, "p1", ours("Bête", 3, 3), 1);
    g = auCimetiere(g, "p1", rituel("Sort"), 2)[0];
    g = lancer(g, real("Sin, Spira's Punishment"));
    const js = jetons(g, "p1");
    expect(js.every((j) => g.cards[j]!.tapped)).toBe(true);
    expect(js.at(-1) && copieDe(g, js.at(-1)!)).toBe("Bête");
    expect(zone(g, c)).toBe("exile");
  });

  it("Soul Separator : Esprit 1/1 volant et Zombie de la force de la carte", () => {
    let g = partie();
    let s: string, c: string;
    [g, s] = put(g, "p1", real("Soul Separator"));
    [g, c] = auCimetiere(g, "p1", ours("Géant", 7, 5));
    g = regler(activer(mana(g, { C: 5 }), s, 0, [carte(c)]));
    const js = jetons(g, "p1");
    const geant = js.find((j) => copieDe(g, j) === "Géant")!;
    expect([...force(g, geant), /Spirit/.test(type(g, geant)), hasKeyword(g, g.cards[geant]!, "flying")]).toEqual([1, 1, true, true]);
    expect(js.filter((j) => j !== geant).map((j) => [...force(g, j), type(g, j)])).toEqual([[7, 5, "Token Creature — Zombie"]]);
  });

  it("Thousand-Faced Shadow : copie seulement depuis la main et en attaquant", () => {
    let g = partie();
    let a: string, n: string;
    [g, a] = put(g, "p1", volant("Dragon", 6, 6));
    [g, n] = inHand(g, "p1", real("Thousand-Faced Shadow"));
    let b: string;
    [g, b] = put(g, "p1", ours("Renvoyé", 1, 1), 1);
    g = attaquer(mana(g, { U: 2, C: 2 }), { [a]: "p2", [b]: "p2" });
    g = avancer(g, (s) => s.turn.step === "declareBlockers");
    g = mana(g, { U: 2, C: 2 });
    g = act(g, "p1", { type: "activateAbility", cardId: n, index: 0, sacrifice: b } as never);
    g = viserEnAttente(regler(g), [carte(a)]);
    const [j] = jetons(g, "p1", "Dragon");
    expect([g.cards[j!]!.tapped, !!g.combat?.attackers[j!]]).toEqual([true, true]);
    // Lancé normalement : rien.
    const h = lancer(partie(), real("Thousand-Faced Shadow"));
    expect([h.stack.length, jetons(h, "p1").length]).toEqual([0, 0]);
  });

  it("Twilight Diviner : copie d'une créature venue du cimetière, une fois par tour", () => {
    let g = partie();
    [g] = put(g, "p1", real("Twilight Diviner"));
    g = regler(g);
    let a: string, b: string;
    [g, a] = auCimetiere(g, "p1", ours("Un", 1, 1));
    [g, b] = auCimetiere(g, "p1", ours("Deux", 2, 2), 1);
    g = lancer(g, ours("Main", 1, 1));
    expect(jetons(g, "p1")).toHaveLength(0);
    const retour = () => rituel("Retour", 0, "Return target creature card from your graveyard to the battlefield.");
    g = lancer(g, retour(), [carte(a)]);
    expect(jetons(g, "p1").map((j) => copieDe(g, j))).toEqual(["Un"]);
    g = lancer(g, retour(), [carte(b)]);
    expect(jetons(g, "p1")).toHaveLength(1);
  });

  it("Ultron : la copie d'un artefact non créature devient un Robot 2/2", () => {
    let g = partie();
    [g] = put(g, "p1", real("Ultron, Artificial Malevolence"));
    g = lancer(mana(g, { C: 2 }), artefact("Relique", { manaCost: "{0}" }), [], {}, oui);
    const [j] = jetons(g, "p1");
    expect([copieDe(g, j!), type(g, j!), ...force(g, j!)]).toEqual(["Relique", "Artifact Creature — Robot Villain", 2, 2]);
    // Un artefact-créature garde ses caractéristiques.
    g = lancer(mana(g, { C: 2 }), ours("Golem", 5, 5, { typeLine: "Artifact Creature — Golem" }), [], {}, oui);
    expect(jetons(g, "p1", "Golem").map((x) => [...force(g, x), type(g, x)])).toEqual([[5, 5, "Artifact Creature — Golem"]]);
  });

  it("Yenna : enchantement au nom unique, copie non légendaire, Aura : dégagement et regard 2", () => {
    let g = partie();
    let y: string, a: string, c: string;
    [g, y] = put(g, "p1", real("Yenna, Redtooth Regent"));
    [g, c] = put(g, "p1", ours("Porteur", 2, 2), 1);
    g = lancer(g, fakeAura("Aura légendaire"), [carte(c)]);
    a = enJeu(g).find((id) => copieDe(g, id) === "Aura légendaire")!;
    g = mana(g, { C: 4 });
    g = regler(activer(g, y, 0, [carte(a)]), (x) => x.options.find((o) => o.id === c)?.id ?? conseil(x));
    const [j] = jetons(g, "p1");
    expect([type(g, j!), g.cards[j!]!.attachedTo !== undefined, g.cards[y]!.tapped]).toEqual(["Enchantment — Aura", true, false]);
    refuse(g, "p1", { type: "activateAbility", cardId: y, index: 0, targets: [carte(a)] } as never);
  });
});

describe("cartes manquantes, lot O2 : copies de sorts et de capacités", () => {
  it("Barroom Brawl : combat avec l'adversaire de gauche, qui peut copier à son tour", () => {
    let g = partie();
    let a: string, b: string, c: string;
    [g, a] = put(g, "p1", ours("Un", 3, 9));
    [g, b] = put(g, "p2", ours("Deux", 2, 9));
    [g, c] = put(g, "p3", ours("Trois", 1, 9));
    refuseSort(g, real("Barroom Brawl"), [carte(a), carte(c)]);
    const h = lancer(g, real("Barroom Brawl"), [carte(a), carte(b)], {}, non);
    expect([h.cards[a]!.damage, h.cards[b]!.damage, h.cards[c]!.damage]).toEqual([2, 3, undefined]);
    // p2 copie (nouvelles cibles : sa créature et celle de p3), p3 refuse.
    let n = 0;
    let k = lancer(g, real("Barroom Brawl"), [carte(a), carte(b)], {}, (x) => (/copier ce sort/.test(x.what) ? (n++ === 0 ? "yes" : "no") : conseil(x)));
    const s = k.stack.find((id) => k.cards[id]!.newTargets);
    expect(s).toBeTruthy();
    k = regler(act(k, "p2", { type: "chooseTargets", cardId: s!, targets: [carte(b), carte(c)] } as never), non);
    expect([k.cards[a]!.damage, k.cards[b]!.damage, k.cards[c]!.damage]).toEqual([2, 4, 2]);
  });

  it("Chandra : +1 blesse le joueur et une créature à lui, qui ne peut pas bloquer", () => {
    let g = partie();
    let ch: string, a: string, c: string;
    [g, ch] = put(g, "p1", real("Chandra, Pyromaster", { loyalty: "4" }));
    [g, a] = put(g, "p2", ours("Chez p2", 2, 3));
    [g, c] = put(g, "p3", ours("Chez p3", 2, 3));
    refuse(g, "p1", { type: "activateAbility", cardId: ch, index: 0, targets: [joueur("p2"), carte(c)] } as never);
    const vie = pv(g, "p2");
    g = regler(activer(g, ch, 0, [joueur("p2"), carte(a)]));
    expect([pv(g, "p2"), g.cards[a]!.damage]).toEqual([vie - 1, 1]);
  });

  it("Chandra : −7 copie trois fois l'éphémère choisi", () => {
    let g = partie();
    let ch: string, s: string;
    [g, ch] = put(g, "p1", real("Chandra, Pyromaster", { loyalty: "8" }));
    g = structuredClone(g);
    g.cards[ch]!.counters["loyalty"] = 8;
    [g, s] = inLibrary(g, "p1", rituel("Gain", 5, "You gain 2 life."), 0);
    const vie = pv(g, "p1");
    g = lancerCopies(regler(activer(g, ch, 2), (x) => x.options.find((o) => o.id === s)?.id ?? conseil(x)));
    expect([pv(g, "p1"), zone(g, s)]).toEqual([vie + 6, "exile"]);
  });

  it("Chef's Kiss : le sort adverse et sa copie visent au hasard les autres", () => {
    let g = partie();
    let e: string, k: string;
    [g, e] = inHand(g, "p2", { ...rituel("Éclair", 0, "~ deals 3 damage to target player."), typeLine: "Instant" });
    [g, k] = inHand(g, "p1", real("Chef's Kiss"));
    const vies = ["p1", "p2", "p3"].map((j) => pv(g, j));
    g = act(g, "p2", { type: "castSpell", cardId: e, targets: [joueur("p1")] } as never);
    while (g.priority!.playerId !== "p1") g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = regler(act(g, "p1", { type: "castSpell", cardId: k, targets: [carte(e)] } as never));
    const pertes = ["p1", "p2", "p3"].map((j, i) => vies[i]! - pv(g, j));
    expect(pertes[0]).toBe(0);
    expect(pertes[1]! + pertes[2]!).toBe(6);
  });

  it("Display of Power : copie chaque sort visé, ne se copie pas", () => {
    let g = partie();
    let a: string, b: string, d: string;
    const ephemere = (n: string, t: string) => ({ ...rituel(n, 0, t), typeLine: "Instant" });
    [g, a] = inHand(g, "p1", ephemere("Gain", "You gain 1 life."));
    [g, b] = inHand(g, "p1", ephemere("Gros gain", "You gain 10 life."), 1);
    [g, d] = inHand(g, "p1", real("Display of Power"), 2);
    const vie = pv(g, "p1");
    g = act(g, "p1", { type: "castSpell", cardId: a } as never);
    g = act(g, "p1", { type: "castSpell", cardId: b } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: d, targets: [carte(a), carte(b)] } as never));
    expect(pv(g, "p1")).toBe(vie + 22);
  });

  it("Howl of the Horde : une copie, deux avec le raid", () => {
    for (const raid of [false, true]) {
      let g = partie();
      let a: string;
      [g, a] = put(g, "p1", ours("Attaquant", 1, 1));
      if (raid) g = avancer(attaquer(g, { [a]: "p2" }), (s) => s.turn.step === "main2");
      g = lancer(g, real("Howl of the Horde"));
      const vie = pv(g, "p1");
      g = lancer(g, rituel("Gain", 0, "You gain 1 life."));
      expect(pv(g, "p1")).toBe(vie + (raid ? 3 : 2));
      g = lancer(g, rituel("Gain2", 0, "You gain 1 life."));
      expect(pv(g, "p1")).toBe(vie + (raid ? 4 : 3));
    }
  });

  it("Infinite Diversity : X types de créature hors Borg", () => {
    let g = partie();
    [g] = put(g, "p1", ours("A", 1, 1, { typeLine: "Creature — Human Wizard" }));
    [g] = put(g, "p1", ours("B", 1, 1, { typeLine: "Creature — Borg Robot" }), 1);
    let s: string;
    [g, s] = auCimetiere(g, "p1", rituel("Gain", 5, "You gain 2 life."));
    const vie = pv(g, "p1");
    g = lancerCopies(lancer(g, real("Infinite Diversity"), [carte(s)]));
    expect([pv(g, "p1"), zone(g, s)]).toEqual([vie + 4, "exile"]);
  });

  it("Jacob Frye : copie une carte Assassin du cimetière, à payer", () => {
    let g = partie();
    let j: string, c: string, x: string;
    [g, j] = put(g, "p1", real("Jacob Frye"));
    g = viserEnAttente(g, [joueur("p1")]);
    [g, c] = auCimetiere(g, "p1", ours("Tueur", 4, 4, { typeLine: "Creature — Human Assassin", manaCost: "{2}", manaValue: 2 }));
    [g, x] = auCimetiere(g, "p1", ours("Ours", 4, 4), 1);
    g = avancer(attaquer(g, { [j]: "p2" }), (s) => s.stack.some((id) => s.cards[id]!.ability?.needsTargets || s.cards[id]!.ability) || s.turn.step === "main2");
    g = mana(g, { C: 2 });
    g = viserEnAttente(g, [carte(c)]);
    expect([zone(g, c), zone(g, x), !!g.pendingCast]).toEqual(["exile", "graveyard", true]);
    g = lancerCopies(g);
    expect(jetons(g, "p1", "Tueur")).toHaveLength(1);
  });

  it("Jadzi : magecraft, terrain en jeu, sinon lancer pour {1}", () => {
    let g = partie();
    let s: string, t: string;
    [g] = put(g, "p1", real("Jadzi, Oracle of Arcavios // Journey to the Oracle"));
    [g, t] = inLibrary(g, "p1", terrain("Forêt"), 0);
    g = lancer(g, rituel("Un", 0));
    const vie = pv(g, "p1");
    expect(zone(g, t)).toBe("battlefield");
    [g, s] = inLibrary(g, "p1", rituel("Gros", 6, "You gain 9 life."), 0);
    g = lancer(mana(g, { C: 1 }), rituel("Deux", 0, "You gain 0 life."));
    expect(g.pendingCast?.cardId).toBe(s);
    g = lancerCopies(g);
    expect(pv(g, "p1")).toBe(vie + 9);
  });

  it("Massimo : la créature gagne la copie de la carte exilée quand elle blesse", () => {
    let g = partie();
    let s: string;
    [g] = put(g, "p1", real("Massimo, the Magician"));
    g = regler(g);
    [g, s] = auCimetiere(g, "p1", rituel("Gain", 1, "You gain 2 life."));
    g = viserEnAttente(lancer(g, ours("Frappeur", 1, 1)), [carte(s)]);
    expect(zone(g, s)).toBe("exile");
    const f = enJeu(g).find((id) => copieDe(g, id) === "Frappeur")!;
    g = structuredClone(g);
    g.cards[f]!.summoningSick = false;
    const vie = pv(g, "p1");
    g = avancer(attaquer(g, { [f]: "p2" }), (x) => !!x.pendingCast || x.turn.step === "main2");
    g = lancerCopies(g);
    expect([pv(g, "p1"), zone(g, s)]).toEqual([vie + 2, "exile"]);
  });

  it("Psychic Rebuttal : contrecarre un sort qui te vise ; maîtrise des sorts, copie", () => {
    for (const maitrise of [true, false]) {
      let g = partie();
      let e: string, k: string;
      if (maitrise) for (let i = 0; i < 2; i++) g = auCimetiere(g, "p1", rituel(`S${i}`), i)[0];
      [g, e] = inHand(g, "p2", { ...rituel("Éclair", 0, "~ deals 3 damage to target player."), typeLine: "Instant" });
      [g, k] = inHand(g, "p1", real("Psychic Rebuttal"));
      const vies = [pv(g, "p1"), pv(g, "p2")];
      g = act(g, "p2", { type: "castSpell", cardId: e, targets: [joueur("p1")] } as never);
      while (g.priority!.playerId !== "p1") g = act(g, g.priority!.playerId, { type: "passPriority" });
      g = regler(act(g, "p1", { type: "castSpell", cardId: k, targets: [carte(e)] } as never), oui);
      const c = g.stack.find((id) => g.cards[id]!.newTargets);
      expect(!!c).toBe(maitrise);
      if (c) g = regler(act(g, "p1", { type: "chooseTargets", cardId: c, targets: [joueur("p2")] } as never));
      expect([zone(g, e), pv(g, "p1"), pv(g, "p2")]).toEqual(["graveyard", vies[0], vies[1]! - (maitrise ? 3 : 0)]);
    }
  });

  it("Radiate : une copie pour chaque autre cible possible", () => {
    let g = partie();
    let e: string, r: string;
    [g, e] = inHand(g, "p1", { ...rituel("Éclair", 0, "~ deals 3 damage to target player."), typeLine: "Instant" });
    [g, r] = inHand(g, "p1", real("Radiate"), 1);
    const vies = ["p1", "p2", "p3"].map((j) => pv(g, j));
    g = act(g, "p1", { type: "castSpell", cardId: e, targets: [joueur("p2")] } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: r, targets: [carte(e)] } as never));
    expect(["p1", "p2", "p3"].map((j, i) => vies[i]! - pv(g, j))).toEqual([3, 3, 3]);
  });

  it("Saruman : au deuxième sort, meule puis copie une carte de valeur de mana égale ou moindre", () => {
    let g = partie();
    let a: string, b: string;
    [g] = put(g, "p1", real("Saruman of Many Colors"));
    [g, a] = auCimetiere(g, "p2", rituel("Gain", 2, "You gain 4 life."));
    [g, b] = auCimetiere(g, "p2", rituel("Trop cher", 5), 1);
    for (let i = 0; i < 2; i++) for (const j of ["p2", "p3"]) g = inLibrary(g, j, terrain(`T${i}`), i)[0];
    g = lancer(g, rituel("Un", 0, "You gain 0 life."));
    expect(g.players["p2"]!.zones.graveyard).toHaveLength(2);
    g = lancer(mana(g, { C: 3 }), rituel("Deux", 3, "You gain 0 life."));
    const attente = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    if (attente) refuse(g, "p1", { type: "chooseTargets", cardId: attente, targets: [carte(b)] } as never);
    const vie = pv(g, "p1");
    g = lancerCopies(viserEnAttente(g, [carte(a)]));
    expect([zone(g, a), pv(g, "p1"), g.players["p3"]!.zones.graveyard.length]).toEqual(["exile", vie + 4, 2]);
  });

  it("Spellweaver Helix : lancer l'une copie l'autre", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = auCimetiere(g, "p2", rituel("Gain", 6, "You gain 5 life."));
    [g, b] = auCimetiere(g, "p2", rituel("Petit", 0, "You gain 0 life."), 1);
    g = viserEnAttente(lancer(g, real("Spellweaver Helix"), [], {}, oui), [carte(a), carte(b)], oui);
    expect(zones(g, a, b)).toEqual(["exile", "exile"]);
    const vie = pv(g, "p1");
    g = lancerCopies(lancer(g, rituel("Petit", 0, "You gain 0 life."), [], {}, oui));
    expect(pv(g, "p1")).toBe(vie + 5);
  });

  it("Spider-Verse : copie un sort lancé d'ailleurs que la main, célérité pour un permanent, une fois par tour", () => {
    let g = partie();
    let c: string;
    [g] = put(g, "p1", real("Spider-Verse"));
    [g, c] = auCimetiere(g, "p1", ours("Revenant", 2, 2, { oracleText: "You may cast this card from your graveyard." }));
    g = regler(act(g, "p1", { type: "castSpell", cardId: c } as never), oui);
    const [j] = jetons(g, "p1", "Revenant");
    expect(hasKeyword(g, g.cards[j!]!, "haste")).toBe(true);
    expect(hasKeyword(g, g.cards[c]!, "haste")).toBe(false);
    g = lancer(g, ours("Main", 1, 1), [], {}, oui);
    expect(jetons(g, "p1")).toHaveLength(1);
  });

  it("Uldaros Theorix : une carte par type, copies pour 6 de valeur de mana en tout", () => {
    let g = partie();
    let a: string, b: string, c: string;
    [g, a] = auCimetiere(g, "p1", rituel("Gain", 3, "You gain 2 life."));
    [g, b] = auCimetiere(g, "p1", ours("Bête", 3, 3, { manaCost: "{3}", manaValue: 3 }), 1);
    [g, c] = auCimetiere(g, "p1", artefact("Cher", { manaCost: "{1}", manaValue: 1 }), 2);
    const vie = pv(g, "p1");
    g = lancer(g, real("Uldaros Theorix"));
    const id = g.stack.find((x) => g.cards[x]!.ability?.needsTargets)!;
    const specs = stackTargetSpecs(g, g.cards[id]!)!.map((t) => t.graveyard?.types?.[0]);
    const targets = ([[c, "artifact"], [b, "creature"], [a, "sorcery"]] as const).map(([x, t]) => ({ ...carte(x), slot: specs.indexOf(t) }));
    g = lancerCopies(regler(act(g, "p1", { type: "chooseTargets", cardId: id, targets } as never)));
    expect(zones(g, a, b, c)).toEqual(["exile", "exile", "exile"]);
    // Cher (1) et Bête (3) lancées : il reste 2, Gain (3) n'est plus proposée.
    expect([pv(g, "p1") - vie, jetons(g, "p1").length]).toEqual([0, 2]);
  });

  it("Wandering Archaic : payer {2} évite la copie", () => {
    for (const paie of [true, false]) {
      let g = partie();
      let s: string;
      [g] = put(g, "p1", real("Wandering Archaic // Explore the Vastlands"));
      [g, s] = inHand(g, "p2", { ...rituel("Gain", 0, "You gain 3 life."), typeLine: "Instant" });
      const vies = [pv(g, "p1"), pv(g, "p2")];
      g = mana(g, { C: 2 }, "p2");
      g = regler(act(g, "p2", { type: "castSpell", cardId: s } as never), (c) => (/payer|paie|pay/i.test(c.what) ? (paie ? (c.options.find((o) => o.id !== "no")?.id ?? "yes") : "no") : oui(c)));
      expect([pv(g, "p1") - vies[0]!, pv(g, "p2") - vies[1]!]).toEqual([paie ? 0 : 3, 3]);
    }
  });

  it("Zethi : X cartes exilées avec un marqueur, copiées à l'attaque en payant", () => {
    let g = partie();
    let a: string, b: string;
    const eph = (n: string, t: string) => ({ ...rituel(n, 1, t), typeLine: "Instant" });
    [g, a] = auCimetiere(g, "p1", eph("Gain", "You gain 2 life."));
    [g, b] = auCimetiere(g, "p1", eph("Gain5", "You gain 5 life."), 1);
    g = lancer(mana(g, { W: 2 }), real("Zethi, Arcane Blademaster"), [], { kicked: true, kickCount: 2 });
    g = viserEnAttente(g, [carte(a), carte(b)]);
    expect([a, b].map((x) => g.cards[x]!.counters["kick"])).toEqual([1, 1]);
    const z = enJeu(g)[0]!;
    g = structuredClone(g);
    g.cards[z]!.summoningSick = false;
    const vie = pv(g, "p1");
    g = regler(mana(attaquer(g, { [z]: "p2" }), { W: 2 }));
    g = lancerCopies(g);
    expect([pv(g, "p1"), ...zones(g, a, b)]).toEqual([vie + 7, "exile", "exile"]);
  });

  it("Curse of Shaken Faith : 2 blessures dès le deuxième sort, et pour chaque copie", () => {
    let g = partie();
    g = lancer(g, real("Curse of Shaken Faith"), [joueur("p1")]);
    // Aura lancée : premier sort du tour.
    const vie = pv(g, "p1");
    g = lancer(g, rituel("Deux", 0, "You gain 0 life."));
    expect(pv(g, "p1")).toBe(vie - 2);
    let s: string, f: string;
    [g, s] = inHand(g, "p1", { ...rituel("Trois", 0, "You gain 0 life."), typeLine: "Instant" });
    [g, f] = inHand(g, "p1", { ...rituel("Fourche", 0, "Copy target instant or sorcery spell."), typeLine: "Instant" }, 1);
    g = act(g, "p1", { type: "castSpell", cardId: s } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: f, targets: [carte(s)] } as never));
    expect(pv(g, "p1")).toBe(vie - 8);
  });

  it("Dynaheir : capacités sans attendre, copie de la capacité payée quatre ou plus", () => {
    let g = partie();
    let d: string, o: string, p: string;
    [g, d] = put(g, "p1", real("Dynaheir, Invoker Adept"));
    [g, o] = put(g, "p1", ours("Outil", 1, 1, { oracleText: "{T}: You gain 1 life.\n{4}: You gain 3 life.\n{2}: You gain 1 life." }), 1);
    [g, p] = put(g, "p2", ours("Outil adverse", 1, 1, { oracleText: "{T}: You gain 1 life." }));
    g = structuredClone(g);
    for (const x of [d, o, p]) g.cards[x]!.summoningSick = true;
    const vie = pv(g, "p1");
    g = regler(activer(g, o, 0));
    expect(pv(g, "p1")).toBe(vie + 1);
    g = regler(activer(g, d, 0));
    g = regler(activer(mana(g, { C: 2 }), o, 2));
    expect(pv(g, "p1")).toBe(vie + 2);
    g = regler(activer(mana(g, { C: 4 }), o, 1));
    expect(pv(g, "p1")).toBe(vie + 8);
    g = regler(activer(mana(g, { C: 4 }), o, 1));
    expect(pv(g, "p1")).toBe(vie + 11);
  });

  it("Firebender Ascension : un marqueur par capacité d'attaque, copie au quatrième", () => {
    let g = partie();
    let f: string, a: string;
    [g, f] = put(g, "p1", real("Firebender Ascension"));
    [g, a] = put(g, "p1", ours("Chanteur", 1, 1, { oracleText: "Whenever this creature attacks, you gain 2 life." }), 1);
    let h = structuredClone(g);
    const vie = pv(g, "p1");
    g = regler(attaquer(g, { [a]: "p2" }), oui);
    expect([g.cards[f]!.counters["quest"], pv(g, "p1")]).toEqual([1, vie + 2]);
    h.cards[f]!.counters["quest"] = 3;
    h = regler(attaquer(h, { [a]: "p2" }), oui);
    expect([h.cards[f]!.counters["quest"], pv(h, "p1")]).toEqual([4, vie + 4]);
  });

  it("Explore the Vastlands : chacun prend un terrain et un sort, gagne 3 points de vie", () => {
    let g = partie();
    let t: string, s: string;
    [g, t] = inLibrary(g, "p2", terrain("Forêt"), 0);
    [g, s] = inLibrary(g, "p2", rituel("Sort"), 1);
    for (const n of [2, 3, 4]) g = inLibrary(g, "p2", ours(`O${n}`), n)[0];
    const k = real("Wandering Archaic // Explore the Vastlands");
    const face = k.faces![1]!;
    const vies = ["p1", "p2"].map((j) => pv(g, j));
    const avant = main(g, "p2");
    g = lancer(g, rituel("Explore the Vastlands", 0, face.oracleText), [], {}, (c) => c.options.find((o) => o.id === t || o.id === s)?.id ?? conseil(c));
    expect(main(g, "p2") - avant).toBe(2);
    expect(["p1", "p2"].map((j, i) => pv(g, j) - vies[i]!)).toEqual([3, 3]);
  });
});

function fakeAura(nom: string): CardData {
  return ours(nom, 0, 0, { typeLine: "Legendary Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+1.", power: undefined, toughness: undefined });
}
