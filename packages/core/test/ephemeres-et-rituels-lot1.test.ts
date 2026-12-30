import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard } from "./helpers.js";
import { vraie, essaie, act, creature, foret, pose, partie, surCarte, lance, main, enJeu, zone, artefact, rangPosee, fond, dessus, adverse, flash, contre, pose2, ours, epee, equipe, oui, non } from "./sorts-outils.js";

describe("Éphémères et rituels, lot 1", () => {
  it("608.2e « instead » : une seule des deux phrases a lieu (Galvanic Blast)", () => {
    for (const [artefacts, pv] of [[0, 38], [3, 36]] as const) {
      let g = partie(2);
      for (let i = 0; i < artefacts; i++) [g] = pose(g, artefact(`Relique ${i}`));
      expect(lance(g, "Galvanic Blast", [{ kind: "player", id: "p2" }]).players.p2!.life).toBe(pv);
    }
  });

  it("608.2h : « if its mana value was … » se lit sur la cible telle qu'elle était (Fading Hope, Sold Out)", () => {
    for (const [mv, questions] of [[2, true], [5, false]] as const) {
      let g = partie(2), o;
      [g, o] = pose(g, ours({ manaValue: mv }), "p2");
      const vues: string[] = [];
      g = lance(g, "Fading Hope", surCarte(o), { vues });
      expect(zone(g, o)).toBe("hand");
      expect(vues.length > 0, `valeur ${mv}`).toBe(questions);
    }
    let g = partie(2), o;
    [g, o] = pose(g, ours(), "p2");
    expect(enJeu(lance(g, "Sold Out", surCarte(o)), "p1", /Clue/)).toHaveLength(0);
    g = structuredClone(g);
    g.cards[o]!.lastDamagedTurn = g.turn.number;
    expect(enJeu(lance(g, "Sold Out", surCarte(o)), "p1", /Clue/)).toHaveLength(1);
  });

  it("la condition sur la cible est vérifiée au bon moment (Ancient Animus, Savage Swipe, Depressurize)", () => {
    for (const legende of [true, false]) {
      let g = partie(2), a, b;
      [g, a] = pose(g, ours(legende ? { typeLine: "Legendary Creature — Bear" } : {}));
      [g, b] = pose(g, ours({ toughness: "3" }), "p2");
      g = lance(g, "Ancient Animus", surCarte(a, b));
      // Avec le marqueur, 3 blessures : l'adverse meurt.
      expect(zone(g, b)).toBe(legende ? "graveyard" : "battlefield");
    }
    let g = partie(2), a, b;
    [g, a] = pose(g, ours());
    [g, b] = pose(g, ours({ power: "3", toughness: "4" }), "p2");
    g = lance(g, "Savage Swipe", surCarte(a, b));
    expect([zone(g, a), zone(g, b)]).toEqual(["battlefield", "graveyard"]);
    [g, b] = pose(partie(2), ours({ power: "3" }), "p2");
    expect(zone(lance(g, "Depressurize", surCarte(b)), b)).toBe("graveyard");
    [g, b] = pose(partie(2), ours({ power: "4" }), "p2");
    expect(zone(lance(g, "Depressurize", surCarte(b)), b)).toBe("battlefield");
  });

  it("701.17, 702.26 : le propriétaire choisit le dessus ou le dessous, pas le lanceur (Misleading Motes, Lost Days)", () => {
    for (const [nom, rang] of [["Misleading Motes", 0], ["Lost Days", 1]] as const) {
      let g = partie(2), o;
      [g, o] = pose(g, ours(), "p2");
      const joueurs: string[] = [];
      const h = lance(g, nom, surCarte(o), { choix: (_q, _o, j) => (joueurs.push(j), "top") });
      expect(joueurs[0]).toBe("p2");
      expect(rangPosee(h, "p2")).toBe(rang);
      const k = lance(g, nom, surCarte(o), { choix: () => "bottom" });
      expect(rangPosee(k, "p2")).toBe(fond(k, "p2"));
    }
  });

  it("« you may … instead » refusé : la phrase d'avant a lieu (Sweep Away, Ether Well)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours({ colors: ["R"] }), "p2");
    let h = lance(g, "Ether Well", surCarte(o), { choix: non });
    expect(rangPosee(h, "p2")).toBe(0);
    h = lance(g, "Ether Well", surCarte(o), { choix: oui });
    expect(rangPosee(h, "p2")).toBe(fond(h, "p2"));
    // Pas en attaque : aucune question.
    const vues: string[] = [];
    h = lance(g, "Sweep Away", surCarte(o), { vues });
    expect([zone(h, o), vues.length]).toEqual(["hand", 0]);
  });

  it("118.12 : « any player may have … deal N damage to them » s'arrête au premier qui accepte (Browbeat)", () => {
    const g = partie(3);
    const avant = main(g, "p1");
    const refuse = lance(g, "Browbeat", [{ kind: "player", id: "p1" }], { choix: non });
    expect(main(refuse, "p1")).toBe(avant - 1 + 3);
    const vus: string[] = [];
    const h = lance(g, "Browbeat", [{ kind: "player", id: "p1" }], { choix: (q, o, j) => (vus.push(j), j === "p2" ? oui(q, o) : non(q, o)) });
    expect([h.players.p2!.life, h.players.p3!.life, main(h, "p1")]).toEqual([35, 40, avant - 1]);
    expect(vus).toEqual(["p1", "p2"]);
  });

  it("ce qui est attaché à la cible (Turn to Slag, Eaten by Spiders, Disarm)", () => {
    let g = partie(2), o, e, autre, f;
    [g, o] = pose(g, ours({ toughness: "9", oracleText: "Flying", keywords: ["Flying"] }), "p2");
    [g, autre] = pose(g, ours());
    [g, e] = equipe(g, o);
    [g, f] = equipe(g, autre);
    let h = lance(g, "Turn to Slag", surCarte(o));
    expect([zone(h, o), zone(h, e), zone(h, f)]).toEqual(["battlefield", "graveyard", "battlefield"]);
    h = lance(g, "Eaten by Spiders", surCarte(o));
    expect([zone(h, o), zone(h, e), zone(h, f)]).toEqual(["graveyard", "graveyard", "battlefield"]);
    h = lance(g, "Disarm", surCarte(o));
    expect([zone(h, e), h.cards[e]!.attachedTo]).toEqual(["battlefield", undefined]);
  });

  it("une carte de sa main vers la bibliothèque ; « if you do » (Fire Prophecy, See Beyond)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours(), "p2");
    const avant = main(g, "p1");
    const h = lance(g, "Fire Prophecy", surCarte(o), { choix: (_q, opts) => opts[0]!.id });
    expect(main(h, "p1")).toBe(avant - 1 - 1 + 1);
    expect(h.players.p1!.zones.library).toHaveLength(g.players.p1!.zones.library.length);
    const k = lance(g, "Fire Prophecy", surCarte(o), { choix: (_q, opts) => opts.at(-1)!.id });
    expect(main(k, "p1")).toBe(avant - 1);
    expect(main(lance(g, "See Beyond", []), "p1")).toBe(avant - 1 + 2 - 1);
  });

  it("701.17a : exiler n'est pas sacrifier ; le contrôleur choisit parmi les plus grandes valeurs de mana (End of the Hunt)", () => {
    let g = partie(2), petite, grande;
    [g, petite] = pose(g, ours({ manaValue: 2 }), "p2");
    [g, grande] = pose(g, ours({ manaValue: 6 }), "p2");
    g = lance(g, "End of the Hunt", [{ kind: "player", id: "p2" }]);
    expect([zone(g, petite), zone(g, grande)]).toEqual(["battlefield", "exile"]);
  });

  it("la carte choisie dans la main va dans la bibliothèque, sans être défaussée (Painful Memories, Lost Hours)", () => {
    for (const [nom, rang] of [["Painful Memories", 0], ["Lost Hours", 2]] as const) {
      const [g, c] = pose(partie(2), ours(), "p2", "hand");
      const h = lance(g, nom, [{ kind: "player", id: "p2" }], { cartes: () => [c] });
      expect(main(h, "p2")).toBe(main(g, "p2") - 1);
      expect(rangPosee(h, "p2")).toBe(rang);
      expect(h.players.p2!.zones.graveyard).toHaveLength(0);
    }
  });

  it("« each player who controls … » (Fade from History, Shatter the Sky)", () => {
    let g = partie(3);
    [g] = pose(g, artefact("Relique"), "p2");
    const h = lance(g, "Fade from History", []);
    expect(["p1", "p2", "p3"].map((j) => enJeu(h, j, /Bear/).length)).toEqual([0, 1, 0]);
    expect(enJeu(h, "p2", /Relique/)).toHaveLength(0);
    let k = partie(2);
    [k] = pose(k, ours({ power: "4" }), "p2");
    const avant = main(k, "p2");
    k = lance(k, "Shatter the Sky", []);
    expect(main(k, "p2")).toBe(avant + 1);
  });

  it("115.9c : « counter target spell that targets a creature / you or a permanent you control » (Intervene, Hindering Light, Outwit)", () => {
    const eclair = fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 1 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] });
    const essai = (nom: string, joueur: boolean): boolean => {
      let g = partie(2), o, sort, id;
      [g, o] = pose(g, ours(), "p2");
      [g, sort] = pose(g, eclair, "p2", "hand");
      g = act(g, "p2", { type: "castSpell", cardId: sort, targets: joueur ? [{ kind: "player", id: "p1" }] : surCarte(o) } as GameAction);
      g = act(g, "p2", { type: "passPriority" });
      [g, id] = pose2(g, vraie(nom));
      return essaie(g, "p1", { type: "castSpell", cardId: id, targets: surCarte(sort) } as GameAction).ok;
    };
    expect([essai("Intervene", false), essai("Intervene", true)]).toEqual([true, false]);
    expect([essai("Outwit", false), essai("Outwit", true)]).toEqual([false, true]);
    expect([essai("Hindering Light", false), essai("Hindering Light", true)]).toEqual([false, true]);
  });

  it("filtres de cible : couleurs, blessures infligées, hors-la-loi (Devout Decree, Avenging Arrow, Shoot the Sheriff)", () => {
    const essai = (nom: string, plus: Partial<CardData>, modifie?: (g: GameState, id: string) => void): boolean => {
      let g = partie(2), o, id;
      [g, o] = pose(g, ours(plus), "p2");
      g = structuredClone(g);
      modifie?.(g, o);
      [g, id] = pose2(g, vraie(nom));
      return essaie(g, "p1", { type: "castSpell", cardId: id, targets: surCarte(o) } as GameAction).ok;
    };
    expect([essai("Devout Decree", { colors: ["B"] }), essai("Devout Decree", { colors: ["G"] })]).toEqual([true, false]);
    expect([essai("Shoot the Sheriff", {}), essai("Shoot the Sheriff", { typeLine: "Creature — Human Rogue" })]).toEqual([true, false]);
    expect([essai("Avenging Arrow", {}), essai("Avenging Arrow", {}, (g, id) => { g.cards[id]!.damageDealtTurn = { turn: g.turn.number, moves: g.cards[id]!.moves ?? 0, amount: 2 }; })]).toEqual([false, true]);
  });

  it("601.2f : « costs less if it targets … » (Out of Air, Mystical Dispute, Revoke Demise)", () => {
    // Mystical Dispute : {2}{U}, {U} seulement contre un sort bleu.
    for (const [colors, ok] of [[["U"], true], [["R"], false]] as const) {
      let g = partie(2), sort, id;
      [g, sort] = pose(g, flash("Fée", { colors: [...colors] }), "p2", "hand");
      g = act(g, "p2", { type: "castSpell", cardId: sort, targets: [] } as GameAction);
      g = act(g, "p2", { type: "passPriority" });
      [g, id] = pose2(g, vraie("Mystical Dispute"));
      g = structuredClone(g);
      g.players.p1!.manaPool = { ...g.players.p1!.manaPool, W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 };
      expect(essaie(g, "p1", { type: "castSpell", cardId: id, targets: surCarte(sort) } as GameAction).ok).toBe(ok);
    }
  });

  it("702.30 : un affrontement a toujours lieu, même gagné (Whirlpool Whelm)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours(), "p2");
    [g] = dessus(g, "p1", creature("Géant", [], { manaValue: 9 }));
    [g] = dessus(g, "p2", foret());
    g = lance(g, "Whirlpool Whelm", surCarte(o), { choix: (q, opts) => oui(q, opts) });
    expect(g.cards[o]).toBeUndefined();
    expect(rangPosee(g, "p2")).toBeGreaterThanOrEqual(0);
  });

  it("608.2d : un Équipement choisi à la résolution (Vow to Erebor), et « loses indestructible » (Soul Sear)", () => {
    let g = partie(2), nain, e, o;
    [g, nain] = pose(g, ours({ typeLine: "Creature — Dwarf" }));
    [g, e] = pose(g, epee());
    const h = lance(g, "Vow to Erebor", surCarte(nain), { choix: (q, opts) => oui(q, opts) });
    expect(h.cards[e]!.attachedTo).toBe(nain);
    [g, o] = pose(partie(2), ours({ toughness: "5", oracleText: "Indestructible", keywords: ["Indestructible"] }), "p2");
    expect(zone(lance(g, "Soul Sear", surCarte(o)), o)).toBe("graveyard");
  });

  it("702.156 : « if that creature has toxic » (Compleat Devotion) ; 702.33 : « if it was kicked » (Ertai's Trickery)", () => {
    for (const toxique of [true, false]) {
      let g = partie(2), o;
      [g, o] = pose(g, ours(toxique ? { oracleText: "Toxic 1", keywords: ["Toxic"] } : {}));
      const avant = main(g, "p1");
      expect(main(lance(g, "Compleat Devotion", surCarte(o)), "p1")).toBe(avant - 1 + (toxique ? 1 : 0));
    }
    for (const kick of [true, false]) {
      let g = partie(2), sort;
      [g, sort] = adverse(g, flash("Pisteur", { oracleText: "Flash\nKicker {1}" }));
      g = structuredClone(g);
      if (kick) g.cards[sort]!.kicked = true;
      g = act(g, "p2", { type: "passPriority" });
      g = lance(g, "Ertai's Trickery", surCarte(sort));
      expect(zone(g, sort)).toBe(kick ? "graveyard" : "battlefield");
    }
  });
});
