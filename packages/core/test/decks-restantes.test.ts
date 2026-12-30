// Cartes restantes des decks : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/decks-restantes-1.json et -2.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { grantedTo } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, nextStepNoBlocks } from "./helpers.js";
import { act, artefact, auCimetiere, creature, dessus, enJeu, essaie, foret, lance, main, non, ours, oui, partie, pose, resous, stats, surCarte, terrain, vraie, zone, type Reponses } from "./sorts-outils.js";

const joueur = (id: string) => [{ kind: "player" as const, id }];
const pv = (g: GameState, j: string) => g.players[j]!.life;
const force = (n: string, f: number, plus: Partial<CardData> = {}) => creature(n, [], { power: String(f), toughness: String(f), ...plus });
const enchantement = (nom: string, plus: Partial<CardData> = {}) => creature(nom, [], { typeLine: "Enchantment", power: undefined, toughness: undefined, ...plus });
const etape = (g: GameState, to: string, r: Reponses = {}) => resous(act(g, g.turn.activePlayerId, { type: "nextStep", to } as GameAction), r);
/** p1 attaque avec ces créatures ; déclencheurs d'attaque résolus. */
function attaque(g: GameState, qui: string[], defenseur = "p2", r: Reponses = {}): GameState {
  const actif = g.turn.activePlayerId;
  if (g.turn.step !== "beginCombat") g = etape(g, "beginCombat", r);
  g = act(g, actif, { type: "nextStep", to: "declareAttackers" } as GameAction);
  return resous(act(g, actif, { type: "declareAttackers", attackers: qui.map((cardId) => ({ cardId, defender: defenseur })) } as GameAction), r);
}
/** Jusqu'à cette étape, sans bloqueur. */
function jusqua(g: GameState, step: string, r: Reponses = {}): GameState {
  for (let i = 0; i < 20 && g.turn.step !== step; i++) g = resous(nextStepNoBlocks(g), r);
  return g;
}
const tours = (g: GameState, n: number) => { for (let i = 0; i < n; i++) g = resous(endTurn(resous(g), g.turn.activePlayerId)); return g; };
const active = (g: GameState, j: string, cardId: string, index: number, plus: object = {}, r: Reponses = {}) => resous(act(g, j, { type: "activateAbility", cardId, index, targets: [], ...plus } as GameAction), r);
const plein = (g: GameState): GameState => { g = structuredClone(g); for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 9, U: 9, B: 9, R: 9, G: 9, C: 9 }; return g; };

describe("Cartes restantes des decks : sorts", () => {
  it("chaque joueur garde des créatures de force totale 4 ou moins (Slaughter the Strong)", () => {
    let g = partie(2), a, b, c, d;
    [g, a] = pose(g, force("A", 3));
    [g, b] = pose(g, force("B", 1));
    [g, c] = pose(g, force("C", 5));
    [g, d] = pose(g, force("D", 5), "p2");
    g = lance(g, "Slaughter the Strong", [], { choix: (_q, o) => o.find((x) => /A|B/.test(x.label))?.id });
    expect([a, b, c, d].map((x) => zone(g, x))).toEqual(["battlefield", "battlefield", "graveyard", "graveyard"]);
  });

  it("échange de toutes les créatures jusqu'à la fin du tour (Reins of Power)", () => {
    let g = partie(2), a, b;
    [g, a] = pose(g, ours());
    [g, b] = pose(g, creature("Loup"), "p2");
    g = lance(g, "Reins of Power", joueur("p2"));
    expect([g.cards[a]!.controllerId, g.cards[b]!.controllerId]).toEqual(["p2", "p1"]);
    g = tours(g, 1);
    expect([g.cards[a]!.controllerId, g.cards[b]!.controllerId]).toEqual(["p1", "p2"]);
  });

  it("plus de capacités, 0/2 (Sudden Spoiling)", () => {
    let g = partie(2), a, b;
    [g, a] = pose(g, force("Volant", 5, { oracleText: "Flying", keywords: ["Flying"] }), "p2");
    [g, b] = pose(g, ours());
    g = lance(g, "Sudden Spoiling", joueur("p2"));
    expect([stats(g, a), stats(g, b)]).toEqual(["0/2", "2/2"]);
    expect(stats(tours(g, 1), a)).toBe("5/5");
  });

  it("X cartes du cimetière d'un joueur ; un point de vie par carte exilée (Suffer the Past)", () => {
    let g = partie(2), a, b;
    [g, a] = auCimetiere(g, ours(), "p2");
    [g, b] = auCimetiere(g, ours(), "p2");
    const [x, y] = [pv(g, "p1"), pv(g, "p2")];
    g = lance(g, "Suffer the Past", [...joueur("p2"), ...surCarte(a, b)], {}, { x: 2 });
    expect([a, b].map((c) => zone(g, c))).toEqual(["exile", "exile"]);
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([x + 2, y - 2]);
  });

  it("une cible de plus par kick, X blessures à chacune (Comet Storm)", () => {
    let g = partie(2), a;
    [g, a] = pose(g, force("A", 3), "p2");
    const y = pv(g, "p2");
    g = lance(g, "Comet Storm", [...surCarte(a), ...joueur("p2")], {}, { x: 3, kicked: true, kickCount: 1 });
    expect(zone(g, a)).toBe("graveyard");
    expect(pv(g, "p2")).toBe(y - 3);
  });

  it("le contrôleur exile, sinon tu cherches un terrain par permanent resté (Disorienting Choice)", () => {
    for (const [rep, terrains, ou] of [[oui, 0, "exile"], [non, 1, "battlefield"]] as const) {
      let g = partie(2), a;
      [g, a] = pose(g, artefact("Relique"), "p2");
      [g] = dessus(g, "p1", foret());
      const n = enJeu(g, "p1", /./).length;
      g = lance(g, "Disorienting Choice", surCarte(a), { choix: rep, cartes: (o) => o.slice(0, 1) });
      expect(zone(g, a)).toBe(ou);
      expect(enJeu(g, "p1", /./).length - n).toBe(terrains);
    }
  });

  it("une copie 1/1 Esprit volante de chaque créature révélée (Haunting Imitation)", () => {
    let g = partie(2);
    [g] = dessus(g, "p1", force("Géant", 7));
    [g] = dessus(g, "p2", foret());
    g = lance(g, "Haunting Imitation", []);
    const [j] = enJeu(g, "p1", /Géant/);
    expect(stats(g, j!)).toBe("1/1");
    expect(g.cards[j!]!.isToken).toBe(true);
    expect(enJeu(g, "p1", /Haunting/)).toEqual([]);
  });

  it("aucune créature révélée : le sort revient en main (Haunting Imitation)", () => {
    let g = partie(2);
    [g] = dessus(g, "p1", foret());
    [g] = dessus(g, "p2", foret());
    const n = main(g, "p1");
    g = lance(g, "Haunting Imitation", []);
    expect(main(g, "p1")).toBe(n);
  });

  it("deux fois plus de jetons et de marqueurs, pour tous (Primal Vigor)", () => {
    let g = partie(2);
    [g] = pose(g, vraie("Primal Vigor"));
    g = lance(g, "Death by Dragons", joueur("p1"));
    expect(enJeu(g, "p2", /Dragon/)).toHaveLength(2);
    expect(enJeu(g, "p1", /Dragon/)).toHaveLength(0);
  });

  it("les marqueurs en plus si un Héros arrive (Heroic Return)", () => {
    let g = partie(2), h, o;
    [g, h] = auCimetiere(g, creature("Héros", [], { typeLine: "Creature — Human Hero" }));
    [g, o] = auCimetiere(g, ours());
    expect(stats(lance(g, "Heroic Return", surCarte(h)), h)).toBe("4/4");
    expect(stats(lance(g, "Heroic Return", surCarte(o)), o)).toBe("2/2");
  });

  it("sacrifiée à la prochaine étape de fin, PV égaux à son endurance (Spinal Embrace)", () => {
    let g = partie(2), a;
    [g, a] = pose(g, creature("Géant", [], { power: "3", toughness: "6" }), "p2");
    g = etape(g, "beginCombat");
    const x = pv(g, "p1");
    g = lance(plein(g), "Spinal Embrace", surCarte(a));
    expect(g.cards[a]!.controllerId).toBe("p1");
    g = jusqua(g, "end");
    expect(zone(g, a)).toBe("graveyard");
    expect(pv(g, "p1")).toBe(x + 6);
  });

  it("le prochain sort met X marqueurs, X sa valeur de mana (Ride the Avalanche)", () => {
    let g = partie(2), o, s;
    [g, o] = pose(g, ours());
    g = lance(g, "Ride the Avalanche", []);
    [g, s] = pose(g, creature("Gros", [], { manaCost: "{5}", manaValue: 5 }), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: s, targets: [] } as GameAction), { cible: surCarte(o) });
    expect(stats(g, o)).toBe("7/7");
  });
});

describe("Cartes restantes des decks : permanents", () => {
  it("les blessures flétrissent, pas de gain de PV (Everlasting Torment)", () => {
    let g = partie(2), a, b;
    [g] = pose(g, vraie("Everlasting Torment"));
    [g, a] = pose(g, ours());
    [g, b] = pose(g, force("Mur", 5), "p2");
    g = attaque(g, [a]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" } as GameAction);
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] } as GameAction);
    g = jusqua(g, "main2");
    expect(g.cards[b]!.counters["-1/-1"]).toBe(2);
  });

  it("le mana rouge reste, le vert part (Leyline Tyrant)", () => {
    let g = partie(2);
    [g] = pose(g, vraie("Leyline Tyrant"));
    g = etape(g, "beginCombat");
    expect([g.players.p1!.manaPool.R, g.players.p1!.manaPool.G, g.players.p2!.manaPool.R]).toEqual([9, 0, 0]);
  });

  it("peut attaquer malgré le défenseur le joueur qui l'a attaqué à son dernier tour (Weathered Sentinels)", () => {
    let g = partie(3), s, o;
    [g, s] = pose(g, vraie("Weathered Sentinels"));
    [g, o] = pose(g, ours(), "p2");
    g = tours(g, 1);
    g = attaque(g, [o], "p1");
    g = tours(jusqua(g, "main2"), 2);
    expect(g.turn.activePlayerId).toBe("p1");
    g = act(etape(g, "beginCombat"), "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
    const dec = (d: string) => essaie(g, "p1", { type: "declareAttackers", attackers: [{ cardId: s, defender: d }] } as GameAction);
    expect(dec("p3").ok).toBe(false);
    expect(dec("p2").ok).toBe(true);
    expect(stats(resous(dec("p2").ok ? (dec("p2") as { state: GameState }).state : g), s)).toBe("5/8");
  });

  it("la carte posée par la capacité ne la redéclenche pas (Kodama of the East Tree)", () => {
    let g = partie(2), t1, t2, t3;
    [g] = pose(g, vraie("Kodama of the East Tree"));
    [g, t1] = pose(g, foret(), "p1", "hand");
    [g, t2] = pose(g, foret(), "p1", "hand");
    [g, t3] = pose(g, foret(), "p1", "hand");
    g = resous(act(g, "p1", { type: "playLand", cardId: t1 } as GameAction), { choix: (_q, o) => o.find((x) => x.id === "oui" || x.id === t2)?.id ?? o[0]!.id, cartes: (o) => o.filter((x) => x === t2) });
    expect([t1, t2, t3].map((x) => zone(g, x))).toEqual(["battlefield", "battlefield", "hand"]);
  });

  it("combat en plus après la phase principale, dégagement, +1/+0 par attaque (Moraug)", () => {
    let g = partie(2), m, t;
    [g, m] = pose(g, vraie("Moraug, Fury of Akoum"));
    [g, t] = pose(g, foret(), "p1", "hand");
    g = attaque(g, [m]);
    expect(stats(g, m)).toBe("7/6");
    g = jusqua(g, "main2");
    expect(g.cards[m]!.tapped).toBe(true);
    g = resous(act(g, "p1", { type: "playLand", cardId: t } as GameAction));
    g = resous(nextStepNoBlocks(g));
    expect(g.turn.step).toBe("beginCombat");
    expect(g.cards[m]!.tapped).toBe(false);
    g = attaque(g, [m]);
    expect(stats(g, m)).toBe("8/6");
  });

  it("doit attaquer l'adversaire tiré au hasard, puis l'autre au combat suivant (Territorial Hellkite)", () => {
    let g = partie(3), h;
    [g, h] = pose(g, vraie("Territorial Hellkite"));
    const possibles = (e: GameState) => ["p2", "p3"].filter((d) => essaie(act(e, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction), "p1", { type: "declareAttackers", attackers: [{ cardId: h, defender: d }] } as GameAction).ok);
    g = etape(g, "beginCombat");
    const [premier, ...autres] = possibles(g);
    expect(autres).toEqual([]);
    g = attaque(g, [h], premier);
    g = etape(tours(jusqua(g, "main2"), 3), "beginCombat");
    expect(possibles(g)).toEqual(["p2", "p3"].filter((x) => x !== premier));
  });

  it("le joueur le plus riche doit être attaqué, sauf avec Silver Surfer (Galactus)", () => {
    let g = partie(3), gal;
    [g, gal] = pose(g, vraie("Galactus, Devourer of Worlds"));
    g = structuredClone(g);
    g.players.p3!.life = 50;
    const permis = (e: GameState, d: string | null) => essaie(act(etape(e, "beginCombat"), "p1", { type: "nextStep", to: "declareAttackers" } as GameAction), "p1", { type: "declareAttackers", attackers: d ? [{ cardId: gal, defender: d }] : [] } as GameAction).ok;
    expect([null, "p2", "p3"].map((d) => permis(g, d))).toEqual([false, false, true]);
    [g] = pose(g, creature("Silver Surfer, Galactus's Herald"));
    expect([null, "p2", "p3"].map((d) => permis(g, d))).toEqual([true, true, true]);
  });

  it("force, endurance et types de la dernière créature exilée (Duplicant)", () => {
    let g = partie(2), d, a;
    [g, a] = pose(g, creature("Dragon", [], { typeLine: "Creature — Dragon", power: "6", toughness: "5" }), "p2");
    [g, d] = pose(g, vraie("Duplicant"), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: d, targets: [] } as GameAction), { cible: surCarte(a), choix: oui });
    expect(zone(g, a)).toBe("exile");
    expect(stats(g, d)).toBe("6/5");
  });

  it("le jeton rend la carte exilée (Timothar)", () => {
    let g = partie(2), v;
    [g] = pose(g, vraie("Timothar, Baron of Bats"));
    [g, v] = pose(g, creature("Vampire", [], { typeLine: "Creature — Vampire" }));
    g = resous(act(g, "p1", { type: "moveCard", cardId: v, to: "graveyard", force: true } as GameAction));
    expect(zone(g, v)).toBe("exile");
    const [jeton] = enJeu(g, "p1", /^(?!Timothar).*(?:Bat|Chauve)/i);
    g = structuredClone(g);
    delete g.cards[jeton!]!.summoningSick;
    g = jusqua(attaque(g, [jeton!]), "main2");
    expect(enJeu(g, "p1", /^(?!Timothar).*(?:Bat|Chauve)/i)).toEqual([]);
    const [revenu] = enJeu(g, "p1", /^Vampire$/);
    expect(g.cards[revenu!]!.tapped).toBe(true);
  });

  it("la créature ramenée part en exil quand l'enchantement part ; si elle meurt, il revient en main (Diabolic Servitude)", () => {
    const monte = (): [GameState, string, string] => {
      let g = partie(2), d, o;
      [g, o] = auCimetiere(g, ours());
      [g, d] = pose(g, vraie("Diabolic Servitude"), "p1", "hand");
      g = resous(act(g, "p1", { type: "castSpell", cardId: d, targets: [] } as GameAction), { cible: surCarte(o) });
      return [g, d, enJeu(g, "p1", /^Ours$/)[0]!];
    };
    const va = (g: GameState, cardId: string) => resous(act(g, "p1", { type: "moveCard", cardId, to: "graveyard", force: true } as GameAction));
    let [g, d, o] = monte();
    g = va(g, d);
    expect(zone(g, o)).toBe("exile");
    [g, d, o] = monte();
    g = va(g, o);
    expect([zone(g, d), zone(g, o)]).toEqual(["hand", "exile"]);
  });

  it("deux créatures d'un même cimetière (Night Soil)", () => {
    let g = partie(2), n, a, b, c;
    [g, n] = pose(g, vraie("Night Soil"));
    [g, a] = auCimetiere(g, ours(), "p2");
    [g, b] = auCimetiere(g, ours());
    [g, c] = auCimetiere(g, ours(), "p2");
    const act1 = (ids: string[]) => essaie(g, "p1", { type: "activateAbility", cardId: n, index: 0, targets: [], exile: ids } as GameAction);
    expect(act1([a, b]).ok).toBe(false);
    const r = act1([a, c]);
    if (!r.ok) throw new Error(r.error);
    expect(enJeu(resous(r.state), "p1", /Saproling|Saprobionte/i)).toHaveLength(1);
  });

  it("X est la vie payée à l'arrivée (Phyrexian Processor)", () => {
    let g = partie(2), p;
    const x = pv(g, "p1");
    [g, p] = pose(g, vraie("Phyrexian Processor"), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: p, targets: [] } as GameAction), { choix: (_q, o) => o.find((k) => k.id === "5")?.id ?? o[0]!.id });
    const paye = x - pv(g, "p1");
    expect(paye).toBeGreaterThan(0);
    g = active(plein(g), "p1", p, 0);
    expect(stats(g, enJeu(g, "p1", /Minion/i)[0]!)).toBe(`${paye}/${paye}`);
  });

  it("retire tous les marqueurs et les prend (Thief of Blood)", () => {
    let g = partie(2), o, t;
    [g, o] = pose(g, ours(), "p2");
    g = structuredClone(g);
    g.cards[o]!.counters = { "+1/+1": 3 };
    [g, t] = pose(g, vraie("Thief of Blood"), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: t, targets: [] } as GameAction));
    expect([stats(g, o), stats(g, t)]).toEqual(["2/2", "4/4"]);
  });

  it("ni sacrifiée, ni contre toi ; prêtée à chaque entretien adverse (Assault Suit)", () => {
    let g = partie(3), s, o;
    [g, o] = pose(g, ours());
    [g, s] = pose(g, vraie("Assault Suit"));
    g = structuredClone(g);
    g.cards[s]!.attachedTo = o;
    expect(stats(g, o)).toBe("4/4");
    expect(grantedTo(g, g.cards[o]!).keywords).toContain("cant be sacrificed");
    expect(zone(lance(g, "Slaughter the Strong", [], { choix: (_q, x) => x.find((y) => y.id === "fini")?.id }), o)).toBe("battlefield");
    g = resous(endTurn(g, "p1"), { choix: oui });
    if (g.turn.step === "untap" || g.turn.step === "upkeep") g = etape(g, "main1", { choix: oui });
    expect(g.cards[o]!.controllerId).toBe("p2");
    g = act(etape(g, "beginCombat"), "p2", { type: "nextStep", to: "declareAttackers" } as GameAction);
    const dec = (d: string) => essaie(g, "p2", { type: "declareAttackers", attackers: [{ cardId: o, defender: d }] } as GameAction).ok;
    expect([dec("p1"), dec("p3")]).toEqual([false, true]);
  });

  it("{X} de moins, X la force de la créature visée (Belt of Giant Strength)", () => {
    let g = partie(2), b, a, c;
    [g, b] = pose(g, vraie("Belt of Giant Strength"));
    [g, a] = pose(g, force("A", 7));
    [g, c] = pose(g, force("C", 1));
    g = structuredClone(g);
    g.players.p1!.manaPool = { ...g.players.p1!.manaPool, W: 0, U: 0, B: 0, R: 0, G: 0, C: 3 };
    const eq = (x: string) => essaie(g, "p1", { type: "activateAbility", cardId: b, index: 0, targets: surCarte(x) } as GameAction);
    expect(eq(c).ok).toBe(false);
    const r = eq(a);
    if (!r.ok) throw new Error(r.error);
    expect(stats(resous(r.state), a)).toBe("10/10");
  });

  it("702.128a : embaumée, la copie reste blanche, Zombie et sans coût (Vizier of Many Faces)", () => {
    let g = partie(2), o, v;
    [g, o] = pose(g, creature("Géant", ["G"], { typeLine: "Creature — Giant", power: "6", toughness: "6", manaCost: "{4}{G}", manaValue: 5 }), "p2");
    [g, v] = auCimetiere(g, vraie("Vizier of Many Faces"));
    g = active(g, "p1", v, 0, {}, { choix: (_q, x) => x.find((y) => y.id === o || y.id === "oui" || y.id === "yes")?.id });
    const [copie] = enJeu(g, "p1", /Géant/);
    const d = g.cardData[g.cards[copie!]!.cardId]!;
    expect([stats(g, copie!), d.manaCost, d.colors.join(), /Giant.*Zombie|Zombie.*Giant/.test(d.typeLine)]).toEqual(["6/6", "", "W", true]);
  });

  it("deux modes, deux joueurs différents (Shadrix Silverquill)", () => {
    let g = partie(3), s;
    [g, s] = pose(g, vraie("Shadrix Silverquill"));
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" } as GameAction);
    const cap = () => Object.values(g.cards).find((c) => c.ability?.sourceId === s)!;
    const choisis = (a: string, b: string) => essaie(g, "p1", { type: "chooseTargets", cardId: cap().instanceId, targets: [...joueur(a), ...joueur(b)] } as GameAction);
    g = act(g, "p1", { type: "chooseModes", cardId: cap().instanceId, modes: [0, 1] });
    expect(choisis("p2", "p2").ok).toBe(false);
    const r = choisis("p1", "p2");
    if (!r.ok) throw new Error(r.error);
    const n = main(g, "p2");
    g = resous(r.state);
    expect(enJeu(g, "p1", /Inkling/)).toHaveLength(1);
    expect([main(g, "p2") - n, pv(g, "p2")]).toEqual([1, 39]);
  });

  it("702.174b : le cadeau promis en lançant une créature arrive avant sa capacité d'arrivée (Scrapshooter)", () => {
    for (const promis of [true, false]) {
      let g = partie(2), s, a;
      [g, a] = pose(g, artefact("Relique"), "p2");
      [g, s] = pose(g, vraie("Scrapshooter"), "p1", "hand");
      const n = main(g, "p2");
      g = resous(act(g, "p1", { type: "castSpell", cardId: s, targets: [], ...(promis ? { gift: "p2" } : {}) } as GameAction), { cible: surCarte(a) });
      expect([main(g, "p2") - n, zone(g, a)]).toEqual(promis ? [1, "graveyard"] : [0, "battlefield"]);
    }
  });

  it("exactement deux attaquants : initiative, une carte, un marqueur par créature qui blesse (Love on the Battlefield)", () => {
    let g = partie(2), a, b;
    [g] = pose(g, vraie("Love on the Battlefield"));
    [g, a] = pose(g, ours());
    [g, b] = pose(g, ours());
    const n = main(g, "p1");
    g = attaque(g, [a, b]);
    expect(main(g, "p1")).toBe(n + 1);
    expect(grantedTo(g, g.cards[a]!).keywords).toContain("first strike");
    g = jusqua(g, "main2");
    expect([stats(g, a), stats(g, b)]).toEqual(["3/3", "3/3"]);
  });

  it("X artefacts détruits en recyclant (Rampaging War Mammoth)", () => {
    let g = partie(2), m, a, b;
    [g, a] = pose(g, artefact("A"), "p2");
    [g, b] = pose(g, artefact("B"), "p2");
    [g, m] = pose(g, vraie("Rampaging War Mammoth"), "p1", "hand");
    // X = 1 : deux cibles, c'est trop.
    expect(() => active(g, "p1", m, 0, { x: 1 }, { cible: surCarte(a, b) })).toThrow();
    g = active(g, "p1", m, 0, { x: 2 }, { cible: surCarte(a, b) });
    expect([zone(g, a), zone(g, b)]).toEqual(["graveyard", "graveyard"]);
  });

  it("celui qui t'attaque prend deux marqueurs rad par attaquant (Struggle for Project Purity, Enclave)", () => {
    let g = partie(3), e, a, b;
    [g, e] = pose(g, vraie("Struggle for Project Purity"), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: e, targets: [], chosenType: "Enclave" } as GameAction));
    [g, a] = pose(g, ours(), "p2");
    [g, b] = pose(g, ours(), "p2");
    g = tours(g, 1);
    g = attaque(g, [a, b], "p1");
    expect(g.players.p2!.counters.rad).toBe(4);
  });

  it("protection contre les couleurs hors de l'identité de ton commandant (Commander's Plate)", () => {
    let g = partie(2), p, o;
    [g, o] = pose(g, ours());
    [g, p] = pose(g, vraie("Commander's Plate"));
    g = structuredClone(g);
    g.cards[p]!.attachedTo = o;
    expect(stats(g, o)).toBe("5/5");
    expect(grantedTo(g, g.cards[o]!).keywords.some((k) => /^protection from/.test(k))).toBe(true);
  });

  it("un autre joueur attaque ailleurs avec deux créatures : il pioche ; s'il t'attaque, non (Firemane Commando)", () => {
    for (const [cible, plus] of [["p3", 1], ["p1", 0]] as const) {
      let g = partie(3), a, b;
      [g] = pose(g, vraie("Firemane Commando"));
      [g, a] = pose(g, ours(), "p2");
      [g, b] = pose(g, ours(), "p2");
      g = etape(tours(g, 1), "beginCombat");
      const n = main(g, "p2");
      g = attaque(g, [a, b], cible);
      expect(main(g, "p2") - n).toBe(plus);
    }
  });

  it("613.1f : les capacités activées des terrains exilés (Steward of the Harvest)", () => {
    let g = partie(2), s, t;
    [g, t] = auCimetiere(g, terrain("Source", "Land", "{T}: You gain 3 life."));
    [g, s] = pose(g, vraie("Steward of the Harvest"), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: s, targets: [] } as GameAction), { cible: surCarte(t) });
    expect(zone(g, t)).toBe("exile");
    g = structuredClone(g);
    delete g.cards[s]!.summoningSick;
    const x = pv(g, "p1");
    const r = [0, 100, 1000, 2000].map((index) => essaie(g, "p1", { type: "activateAbility", cardId: s, index, targets: [] } as GameAction)).find((k) => k.ok);
    if (!r?.ok) throw new Error("capacité non donnée");
    expect(pv(resous(r.state), "p1")).toBe(x + 3);
  });
});
