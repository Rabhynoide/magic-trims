// Éphémères et rituels, lot 2 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/ephemeres-rituels-4.json et -5.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { parseSpellEffects } from "../src/effects.js";
import { cantLoseGame, cantWinGame, playerHasShroud } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn } from "./helpers.js";
import { act, adverse, artefact, auCimetiere, creature, dessus, enJeu, essaie, foret, lance, main, nomDe, ours, partie, pose, pose2, resous, surCarte, vraie, zone, type Reponses } from "./sorts-outils.js";
import lot4 from "./lots/ephemeres-rituels-4.json" with { type: "json" };
import lot5 from "./lots/ephemeres-rituels-5.json" with { type: "json" };

const joueur = (id: string) => [{ kind: "player" as const, id }];
const nomme = (nom: string): Reponses["choix"] => (_q, o) => o.find((x) => x.label === nom)?.id;
const enMain = (g: GameState, j: string) => g.players[j]!.zones.hand.map((id) => nomDe(g, id));

describe("Éphémères et rituels, lot 2", () => {
  it("un texte relu deux fois donne la même lecture (une capacité gardée en cache n'est pas modifiée)", () => {
    for (const { carte } of [...lot4.cartes, ...lot5.cartes] as unknown as { carte: CardData }[]) {
      const lire = () => parseSpellEffects(carte.oracleText, carte.name, { alternative: true });
      expect(lire(), carte.name).toEqual(lire());
    }
    const lire = () => parseSpellEffects("Dark Temper deals 2 damage to target creature. If you control a black permanent, destroy the creature instead.", "Dark Temper", { alternative: true });
    lire();
    expect(lire().unknown).toEqual([]);
  });

  it("115.1 : un objet choisi à la résolution n'est pas visé ; son contrôleur choisit (Imperial Edict)", () => {
    let g = partie(2), a, b;
    [g, a] = pose(g, creature("Géant", [], { keywords: ["Hexproof"], oracleText: "Hexproof" }), "p2");
    [g, b] = pose(g, ours(), "p2");
    const vues: string[] = [];
    g = lance(g, "Imperial Edict", joueur("p2"), { vues, choix: nomme("Géant") });
    expect(vues[0]).toMatch(/^p2 /);
    expect([zone(g, a), zone(g, b)]).toEqual(["graveyard", "battlefield"]);
  });

  it("608.2e : chaque adversaire accepte ou refuse l'offre, tu recommences pour chacun qui accepte (Tempt with Vengeance)", () => {
    const g = lance(partie(3), "Tempt with Vengeance", [], { choix: (q, o, j) => (/offre/.test(q) ? (j === "p2" ? "oui" : "non") : o[0]!.id) }, { x: 2 });
    expect(["p1", "p2", "p3"].map((j) => enJeu(g, j, /Elemental|Élémentaire/i).length)).toEqual([4, 2, 0]);
  });

  it("l'offre d'une copie : la cible de la première phrase vaut pour tous (Tempt with Reflections)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours());
    g = lance(g, "Tempt with Reflections", surCarte(o), { choix: (_q, x) => x.find((y) => y.id === "oui")?.id });
    expect([enJeu(g, "p1", /Ours/).length, enJeu(g, "p2", /Ours/).length]).toEqual([3, 1]);
  });

  it("ami ou ennemi, joueur par joueur (Virtus's Maneuver)", () => {
    let g = partie(3), mort, a, b;
    [g, mort] = auCimetiere(g, ours());
    [g, a] = pose(g, creature("A"), "p2");
    [g, b] = pose(g, creature("B"), "p3");
    g = lance(g, "Virtus's Maneuver", [], { choix: (q, o) => (/ami ou ennemi/.test(q) ? (/Chloé/.test(q) ? "ennemi" : "ami") : o[0]!.id) });
    expect(enMain(g, "p1")).toContain("Ours");
    expect(g.players.p1!.zones.graveyard).not.toContain(mort);
    expect([zone(g, a), zone(g, b)]).toEqual(["battlefield", "graveyard"]);
  });

  it("révéler jusqu'à une créature, même si la cible est un jeton ou indestructible (Polymorph)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours(), "p2");
    [g] = dessus(g, "p2", foret(), creature("Dragon"), foret());
    const n = g.players.p2!.zones.library.length;
    g = lance(g, "Polymorph", surCarte(o));
    expect(zone(g, o)).toBe("graveyard");
    expect(enJeu(g, "p2", /Dragon/)).toHaveLength(1);
    expect(g.players.p2!.zones.library).toHaveLength(n - 1);
  });

  it("deux cibles d'un même joueur, l'une choisie par lui (Retribution) ; deux joueurs différents : refusé", () => {
    let g = partie(3), a, b, c;
    [g, a] = pose(g, creature("A", [], { toughness: "3" }), "p2");
    [g, b] = pose(g, creature("B", [], { toughness: "3" }), "p2");
    [g, c] = pose(g, creature("C"), "p3");
    const [h, id] = pose2(g, vraie("Retribution"));
    expect(essaie(h, "p1", { type: "castSpell", cardId: id, targets: surCarte(a, c) } as GameAction).ok).toBe(false);
    const vues: string[] = [];
    g = lance(g, "Retribution", surCarte(a, b), { vues, choix: nomme("B") });
    expect(vues[0]).toMatch(/^p2 /);
    expect([zone(g, a), zone(g, b)]).toEqual(["battlefield", "graveyard"]);
    expect(creatureStats(g, g.cards[a]!).toughness).toBe(2);
  });

  it("une des deux cibles devient illégale : l'autre est la choisie, rien d'autre (Incriminate)", () => {
    let g = partie(2), a, b, id;
    [g, a] = pose(g, creature("A"), "p2");
    [g, b] = pose(g, creature("B"), "p2");
    [g, id] = pose2(g, vraie("Incriminate"));
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: surCarte(a, b) } as GameAction);
    const pile = [...g.stack];
    g = structuredClone(act(g, "p1", { type: "moveCard", cardId: a, to: "exile", force: true }));
    g.stack = pile;
    g = resous(g);
    expect(zone(g, b)).toBe("graveyard");
  });

  it("702.183 « Tiered » : le coût du mode choisi s'ajoute (Fire Magic)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours(), "p2");
    const avant = Object.values(g.players.p1!.manaPool).reduce((x, y) => x + y, 0);
    const paye = (mode: number) => {
      const h = lance(g, "Fire Magic", [], {}, { modes: [mode] });
      return [avant - Object.values(h.players.p1!.manaPool).reduce((x, y) => x + y, 0), zone(h, o)];
    };
    const base = vraie("Fire Magic").manaValue;
    expect(paye(0)).toEqual([base, "battlefield"]);
    expect(paye(1)).toEqual([base + 2, "graveyard"]);
  });

  it("« you may choose two instead » : seulement si la condition est remplie en lançant le sort (Flame of Anor)", () => {
    for (const sorcier of [false, true]) {
      let g = partie(2), r, o, id;
      if (sorcier) [g] = pose(g, creature("Mage", [], { typeLine: "Creature — Human Wizard" }));
      [g, r] = pose(g, artefact("Relique"), "p2");
      [g, o] = pose(g, ours(), "p2");
      [g, id] = pose2(g, vraie("Flame of Anor"));
      expect(essaie(g, "p1", { type: "castSpell", cardId: id, modes: [1, 2], targets: surCarte(r, o) } as GameAction).ok).toBe(sorcier);
    }
  });

  it("608.2e : la valeur de mana supplémentaire ne compte que si la condition est remplie (Fatal Push)", () => {
    for (const [mv, parti, vers] of [[2, false, "graveyard"], [4, false, "battlefield"], [4, true, "graveyard"], [5, true, "battlefield"]] as const) {
      let g = partie(2), o, f;
      [g, o] = pose(g, ours({ manaValue: mv }), "p2");
      if (parti) {
        [g, f] = pose(g, foret());
        g = act(g, "p1", { type: "moveCard", cardId: f, to: "hand", force: true });
      }
      expect(zone(lance(g, "Fatal Push", surCarte(o)), o), `${mv} ${parti}`).toBe(vers);
    }
  });

  it("la plus faible : n'importe quelle créature peut être visée, vérifié à la résolution (Wretched Banquet)", () => {
    let g = partie(2), a, b;
    [g, a] = pose(g, creature("A", [], { power: "1" }), "p2");
    [g, b] = pose(g, creature("B", [], { power: "3" }), "p2");
    expect(zone(lance(g, "Wretched Banquet", surCarte(b)), b)).toBe("battlefield");
    expect(zone(lance(g, "Wretched Banquet", surCarte(a)), a)).toBe("graveyard");
  });

  it("simultanément : les engagées se dégagent, les dégagées s'engagent (Breaking Wave)", () => {
    let g = partie(2), a, b;
    [g, a] = pose(g, ours());
    [g, b] = pose(g, ours(), "p2");
    g = structuredClone(g);
    g.cards[a]!.tapped = true;
    g = lance(g, "Breaking Wave", []);
    expect([!!g.cards[a]!.tapped, !!g.cards[b]!.tapped]).toEqual([false, true]);
  });

  it("un choix à la résolution : terrain ou non, créature ou terrain (Abundant Harvest, Winding Way)", () => {
    let g = partie(2);
    [g] = dessus(g, "p1", ours(), foret(), ours(), artefact("Relique"));
    const h = lance(g, "Abundant Harvest", [], { choix: nomme("Terrain") });
    expect(enMain(h, "p1")).toContain("Forest");
    const k = lance(g, "Winding Way", [], { choix: nomme("Créature") });
    expect(enMain(k, "p1").filter((n) => n === "Ours")).toHaveLength(2);
    expect(k.players.p1!.zones.graveyard.map((id) => nomDe(k, id))).toEqual(expect.arrayContaining(["Forest", "Relique"]));
  });

  it("chacun son tour, jusqu'à ce que personne ne pose (Eureka)", () => {
    let g = partie(2);
    [g] = pose(g, creature("Dragon"), "p1", "hand");
    [g] = pose(g, creature("Hydre"), "p2", "hand");
    const n = [main(g, "p1"), main(g, "p2")];
    const ordre: string[] = [];
    g = lance(g, "Eureka", [], { choix: (_q, o, j) => { const x = o.find((y) => /Dragon|Hydre/.test(y.label)); if (x) ordre.push(j); return x?.id ?? o.find((y) => !g.cards[y.id])?.id; } });
    expect(ordre).toEqual(["p1", "p2"]);
    expect([enJeu(g, "p1", /Dragon/).length, enJeu(g, "p2", /Hydre/).length]).toEqual([1, 1]);
    expect(main(g, "p2")).toBe(n[1]! - 1);
  });

  it("le total de vie de chacun devient le plus bas (Repay in Kind)", () => {
    const g = structuredClone(partie(3));
    g.players.p2!.life = 7;
    const h = lance(g, "Repay in Kind", []);
    expect(["p1", "p2", "p3"].map((j) => h.players[j]!.life)).toEqual([7, 7, 7]);
  });

  it("Oblation : c'est le propriétaire qui pioche, même si un autre contrôle le permanent", () => {
    let g = partie(3), o;
    [g, o] = pose(g, ours(), "p2");
    g = structuredClone(g);
    g.cards[o]!.controllerId = "p3";
    g.players.p2!.zones.battlefield = g.players.p2!.zones.battlefield.filter((x) => x !== o);
    g.players.p3!.zones.battlefield.push(o);
    const n = [main(g, "p2"), main(g, "p3")];
    g = lance(g, "Oblation", surCarte(o));
    expect(g.cards[o]?.zone === "battlefield").toBe(false);
    expect([main(g, "p2"), main(g, "p3")]).toEqual([n[0]! + 2, n[1]]);
  });

  it("702.47 : greffe sur un éphémère ou un rituel quelconque (Everdream)", () => {
    let g = partie(2), id, ev;
    [g, ev] = pose2(g, vraie("Everdream"));
    [g, id] = pose2(g, vraie("Repay in Kind"));
    const n = main(g, "p1");
    g = resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [], splice: [ev] } as unknown as GameAction));
    expect(main(g, "p1")).toBe(n - 1 + 1);
    expect(zone(g, ev)).toBe("hand");
  });

  it("611.2c : une règle pour ce tour vaut pour les permanents qui arrivent ensuite (Due Respect)", () => {
    let g = lance(partie(2), "Due Respect", []), o;
    [g, o] = pose2(g, ours({ manaCost: "{1}{G}" }));
    g = resous(act(g, "p1", { type: "castSpell", cardId: o, targets: [] } as GameAction));
    expect(zone(g, o)).toBe("battlefield");
    expect(g.cards[o]!.tapped).toBe(true);
  });

  it("104.3b, 702.18 : ni défaite ni cible ce tour-ci, puis tout revient à la normale (Angel's Grace, Gilded Light)", () => {
    let g = lance(partie(2), "Angel's Grace", []);
    expect([cantLoseGame(g, "p1"), cantWinGame(g, "p2"), cantLoseGame(g, "p2")]).toEqual([true, true, false]);
    g = lance(g, "Gilded Light", []);
    expect([playerHasShroud(g, "p1"), playerHasShroud(g, "p2")]).toEqual([true, false]);
    g = endTurn(g, "p1");
    expect([cantLoseGame(g, "p1"), cantWinGame(g, "p2"), playerHasShroud(g, "p1")]).toEqual([false, false, false]);
  });

  it("les choix d'un effet fait par un autre joueur, ou répété, lui sont posés (Tempt with Immortality, Tempt with Discovery, Full Flowering)", () => {
    let g = partie(2), j;
    [g] = auCimetiere(g, creature("A"));
    [g] = auCimetiere(g, creature("B"));
    [g] = auCimetiere(g, creature("C"), "p2");
    [g] = auCimetiere(g, creature("D"), "p2");
    const vues: string[] = [];
    const accepte: Reponses["choix"] = (_q, o) => (o.find((x) => x.id === "oui") ?? o.find((x) => x.label === "D") ?? o[0]!).id;
    g = lance(g, "Tempt with Immortality", [], { vues, choix: accepte, cartes: (o) => [o.at(-1)!] });
    expect(enJeu(g, "p1", /^[AB]$/)).toHaveLength(2);
    expect(enJeu(g, "p2", /^[CD]$/)).toHaveLength(1);
    expect(vues.some((v) => /^p2 .*C.*D|^p2 .*D.*C/.test(v))).toBe(true);

    g = partie(2);
    for (const p of ["p1", "p2"]) [g] = dessus(g, p, foret(), foret(), ours());
    g = lance(g, "Tempt with Discovery", [], { choix: accepte, cartes: (o) => [o[0]!] });
    expect([enJeu(g, "p1", /./).length, enJeu(g, "p2", /./).length]).toEqual([2, 1]);

    g = partie(2);
    [g, j] = pose(g, ours());
    g = structuredClone(g);
    g.cards[j]!.isToken = true;
    g = lance(g, "Full Flowering", [], { cartes: (o) => [o[0]!] }, { x: 3 });
    expect(enJeu(g, "p1", /Ours/)).toHaveLength(4);
  });

  it("Mana Short vide la réserve ; Ghostly Flicker rend les deux cartes en même temps", () => {
    let g = partie(2), t, a, b;
    [g, t] = pose(g, foret(), "p2");
    g = lance(g, "Mana Short", joueur("p2"));
    expect(g.cards[t]!.tapped).toBe(true);
    expect(Object.values(g.players.p2!.manaPool).every((x) => x === 0)).toBe(true);
    [g, a] = pose(g, ours());
    [g, b] = pose(g, artefact("Relique"));
    g = structuredClone(g);
    g.cards[a]!.tapped = g.cards[b]!.tapped = true;
    g = lance(g, "Ghostly Flicker", surCarte(a, b));
    expect([...enJeu(g, "p1", /Ours|Relique/)].map((id) => !!g.cards[id]!.tapped)).toEqual([false, false]);
  });

  it("un adversaire a moins ou plus que toi (Timely Reinforcements)", () => {
    let g = structuredClone(partie(2));
    expect(enJeu(lance(g, "Timely Reinforcements", []), "p1", /Sold/)).toHaveLength(0);
    g.players.p1!.life = 10;
    [g] = pose(g, ours(), "p2");
    const h = lance(g, "Timely Reinforcements", []);
    expect(h.players.p1!.life).toBe(16);
    expect(enJeu(h, "p1", /Sold/)).toHaveLength(3);
  });

  it("108.3 : tout ce qu'un joueur possède revient dans sa main (Hurkyl's Recall) ; meule = valeur du sort contrecarré (Induce Paranoia)", () => {
    let g = partie(2), r, s;
    [g, r] = pose(g, artefact("Relique"), "p2");
    g = lance(g, "Hurkyl's Recall", joueur("p2"));
    expect(zone(g, r)).toBe("hand");
    g = partie(2);
    [g, s] = adverse(g, creature("Éclair vivant", [], { oracleText: "Flash", keywords: ["Flash"], manaCost: "{3}", manaValue: 3 }));
    g = act(g, "p2", { type: "passPriority" });
    const n = g.players.p2!.zones.library.length;
    // 106.4 : du mana noir doit avoir servi.
    g = structuredClone(g);
    g.players.p1!.manaPool = { W: 0, U: 2, B: 2, R: 0, G: 0, C: 0 };
    g = lance(g, "Induce Paranoia", surCarte(s));
    expect(zone(g, s)).toBe("graveyard");
    expect(g.players.p2!.zones.library).toHaveLength(n - 3);
  });
});
