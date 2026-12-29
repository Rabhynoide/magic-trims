// Déclencheurs d'attaque, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/attaque-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword, canBlock } from "../src/combat.js";
import { parseSpellEffects, type Target } from "../src/effects.js";

import { matchesPermanent } from "../src/effects-match.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/attaque-1.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const essaie = (g: GameState, joueur: string, action: GameAction) => applyAction(g, { actorId: joueur, action });
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = essaie(g, joueur, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, colors: string[] = [], plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", colors, ...plus });
const terrain = (nom: string, typeLine = "Land", oracleText = "") => fakeCard(nom, { typeLine, oracleText, manaCost: "", manaValue: 0, colors: [] });
const foret = () => terrain("Forest", "Basic Land — Forest");

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[joueur]!.zones.hand.find((x) => !g.cards[x]!.cardId.startsWith("posee-"))!;
  const cle = `posee-${id}`;
  g.cardData[cle] = { ...carte, id: cle };
  g.cards[id]!.cardId = cle;
  if (ou !== "hand") g = act(g, joueur, { type: "moveCard", cardId: id, to: ou, force: true });
  g.stack = [];
  delete g.triggerOrder;
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
type Reponses = { choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; vues?: string[]; cible?: Target[]; cartes?: (options: string[]) => string[]; paye?: string };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 200; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      r.vues?.push(`${q.playerId} ${q.options.map((o) => o.label).join("|")}`);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const choix = Object.values(g.cards).find((c) => c.cardChoice);
    if (choix) {
      const k = choix.cardChoice!;
      const par = k.playerId ?? choix.controllerId;
      r.vues?.push(`${par} ${k.options.map((id) => g.cardData[g.cards[id]!.cardId]!.name).join("|")}`);
      g = act(g, par, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes?.(k.options) ?? k.options.slice(0, k.min) });
      continue;
    }
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true, ...(r.paye ? { choice: r.paye } : {}) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const partie = (n = 2): GameState => {
  const g = structuredClone(act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" }));
  for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 9, U: 9, B: 9, R: 9, G: 9, C: 9 };
  return g;
};
const surCarte = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
/** Lance une carte de la main de p1 sans payer (réserve pleine) et résout. */
function lance(g: GameState, nom: string, targets: Target[], r: Reponses = {}, plus: object = {}): GameState {
  let id;
  [g, id] = pose(g, vraie(nom), "p1", "hand");
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets, ...plus } as GameAction), r);
}
/** Déclare ces attaquants (créature, joueur, planeswalker éventuel) puis résout les déclencheurs. */
function declare(g: GameState, attaques: [string, string, string?][], joueur = "p1", r: Reponses = {}): GameState {
  g = act(g, joueur, { type: "nextStep", to: "declareAttackers" });
  return resous(act(g, joueur, { type: "declareAttackers", attackers: attaques.map(([cardId, defender, permanent]) => ({ cardId, defender, ...(permanent ? { permanent } : {}) })) }), r);
}
const stats = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const jetons = (g: GameState, j: string, nom: RegExp) => g.players[j]!.zones.battlefield.filter((id) => nom.test(g.cardData[g.cards[id]!.cardId]!.name));
const planeswalker = () => fakeCard("Marcheur", { typeLine: "Legendary Planeswalker — Ral", oracleText: "", loyalty: "5" });
const mourant = (g: GameState, id: string) => g.cards[id]!.zone;

describe("joueur défenseur à plus de deux joueurs (508.5)", () => {
  it("Swathcutter Giant ne blesse que les créatures du joueur qu'il attaque", () => {
    let g = partie(3), geant, a, b;
    [g, geant] = pose(g, vraie("Swathcutter Giant"));
    [g, a] = pose(g, creature("Ourson A", [], { toughness: "1" }), "p2");
    [g, b] = pose(g, creature("Ourson B", [], { toughness: "1" }), "p3");
    g = declare(g, [[geant, "p3"]]);
    expect(mourant(g, a)).toBe("battlefield");
    expect(mourant(g, b)).toBe("graveyard");
  });
  it("deux attaquants, deux défenseurs : chacun le sien", () => {
    let g = partie(3), dragon, bouc, a, b;
    [g, dragon] = pose(g, vraie("Bane of Bala Ged"));
    [g, bouc] = pose(g, creature("Autre"));
    for (const j of ["p2", "p3"]) for (let i = 0; i < 3; i++) [g] = pose(g, terrain(`Terre ${j}${i}`), j);
    [a, b] = [g.players.p2!.zones.battlefield.length, g.players.p3!.zones.battlefield.length];
    g = declare(g, [[bouc, "p2"], [dragon, "p3"]]);
    expect(g.players.p2!.zones.battlefield.length).toBe(a);
    expect(g.players.p3!.zones.battlefield.length).toBe(b - 2);
    expect(g.players.p3!.zones.exile.length).toBe(2);
  });
  it("Killmonger compte les artefacts du seul joueur défenseur", () => {
    let g = partie(3), k;
    [g, k] = pose(g, vraie("Killmonger, Ruthless Usurper"));
    for (let i = 0; i < 3; i++) [g] = pose(g, fakeCard(`Babiole ${i}`, { typeLine: "Artifact", oracleText: "" }), "p2");
    [g] = pose(g, fakeCard("Bidule", { typeLine: "Artifact", oracleText: "" }), "p3");
    g = declare(g, [[k, "p3"]]);
    expect(stats(g, k)).toBe("4/3");
  });
  it("Siege Dragon regarde les murs du joueur attaqué, pas ceux des autres", () => {
    let g = partie(3), d, x;
    [g, d] = pose(g, vraie("Siege Dragon"));
    [g] = pose(g, creature("Mur", [], { typeLine: "Creature — Wall" }), "p2");
    [g, x] = pose(g, creature("Ourson"), "p3");
    g = declare(g, [[d, "p3"]]);
    expect(mourant(g, x)).toBe("graveyard");
  });
});

describe("une capacité par joueur attaqué (508.3e)", () => {
  it("Breena : seulement pour l'adversaire qui a plus de points de vie qu'un autre ; l'attaquant pioche", () => {
    let g = partie(3), breena, a, b;
    [g, breena] = pose(g, vraie("Breena, the Demagogue"));
    [g, a] = pose(g, creature("Ourson A"));
    [g, b] = pose(g, creature("Ourson B"));
    g.players.p2!.life = 30;
    g.players.p3!.life = 20;
    const avant = main(g, "p1");
    const g1 = declare(g, [[a, "p2"], [b, "p3"]]);
    expect(main(g1, "p1")).toBe(avant + 1);
    const total = [breena, a, b].reduce((n, id) => n + (g1.cards[id]!.counters["+1/+1"] ?? 0), 0);
    expect(total).toBe(2);
    expect(main(declare(g, [[b, "p3"]]), "p1")).toBe(avant);
  });
  it("Frenzied Gorespawn : un planeswalker attaqué ne compte pas comme un joueur", () => {
    let g = partie(3), pw, a, b;
    [g] = pose(g, vraie("Frenzied Gorespawn"));
    [g, a] = pose(g, creature("Ourson A"));
    [g, b] = pose(g, creature("Ourson B"));
    [g, pw] = pose(g, planeswalker(), "p3");
    g.cards[pw]!.counters = { loyalty: 5 };
    g = declare(g, [[a, "p2"], [b, "p3", pw]]);
    expect(hasKeyword(g, g.cards[a]!, "Menace")).toBe(true);
    expect(hasKeyword(g, g.cards[b]!, "Menace")).toBe(false);
  });
  it("Jolene : une seule fois, même si plusieurs adversaires sont attaqués", () => {
    let g = partie(3), a, b;
    [g] = pose(g, vraie("Jolene, the Plunder Queen"));
    [g, a] = pose(g, creature("Ourson A"));
    [g, b] = pose(g, creature("Ourson B"));
    g = declare(g, [[a, "p2"], [b, "p3"]]);
    expect(jetons(g, "p1", /Treasure/).length).toBe(2); // un, plus le sien (« plus an additional »)
  });
  it("Echoing Assault : la copie attaque ce joueur-là, sans question", () => {
    let g = partie(3), a;
    [g] = pose(g, vraie("Echoing Assault"));
    [g, a] = pose(g, creature("Ourson A"));
    const vues: string[] = [];
    g = declare(g, [[a, "p3"]], "p1", { cible: surCarte(a), vues });
    const copie = Object.keys(g.combat!.attackers).find((id) => id !== a)!;
    expect(g.combat!.attackers[copie]).toBe("p3");
    expect(stats(g, copie)).toBe("1/1");
    expect(vues).toEqual([]);
  });
});

describe("les créatures de l'attaque", () => {
  it("Sabotage Strategist : seulement celles qui t'attaquent", () => {
    let g = partie(3), a, b;
    [g] = pose(g, vraie("Sabotage Strategist"));
    g = act(g, "p1", { type: "nextStep", to: "cleanup" } as GameAction);
    while (g.turn.activePlayerId !== "p2") g = endTurn(g, g.turn.activePlayerId);
    g = structuredClone(g);
    [g, a] = pose(g, creature("Ourson A"), "p2");
    [g, b] = pose(g, creature("Ourson B"), "p2");
    g = declare(g, [[a, "p1"], [b, "p3"]], "p2");
    expect(stats(g, a)).toBe("1/2");
    expect(stats(g, b)).toBe("2/2");
  });
  it("Angelic Guardian : les attaquantes, pas les autres créatures", () => {
    let g = partie(2), a, b;
    [g] = pose(g, vraie("Angelic Guardian"));
    [g, a] = pose(g, creature("Ourson A"));
    [g, b] = pose(g, creature("Ourson B"));
    g = declare(g, [[a, "p2"]]);
    expect(hasKeyword(g, g.cards[a]!, "Indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[b]!, "Indestructible")).toBe(false);
  });
  it("Desert Were-Worm : force totale 12, une phase de combat de plus, une seule fois par tour", () => {
    let g = partie(2), gros;
    [g] = pose(g, vraie("Desert Were-Worm"));
    [g, gros] = pose(g, creature("Colosse", [], { power: "12", toughness: "12" }));
    g = declare(g, [[gros, "p2"]]);
    expect(g.cards[gros]!.tapped).toBe(false);
    expect(g.turn.extraPhases).toEqual(["combat"]);
    // Le combat suivant du même tour : plus « for the first time each turn ».
    g = resous(act(g, "p1", { type: "nextStep", to: "endCombat" } as GameAction));
    for (let i = 0; i < 5 && g.turn.step !== "declareAttackers"; i++) g = resous(act(g, "p1", { type: "nextStep" } as GameAction));
    expect(g.turn.step).toBe("declareAttackers");
    g = resous(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: gros, defender: "p2" }] }));
    expect(g.cards[gros]!.tapped).toBe(true);
  });
  it("Desert Were-Worm : sous 12, rien", () => {
    let g = partie(2), a;
    [g] = pose(g, vraie("Desert Were-Worm"));
    [g, a] = pose(g, creature("Moyen", [], { power: "11", toughness: "11" }));
    g = declare(g, [[a, "p2"]]);
    expect(g.cards[a]!.tapped).toBe(true);
  });
  it("Roar of Resistance : seulement celles qui attaquent tes adversaires", () => {
    let g = partie(3), a;
    [g] = pose(g, vraie("Roar of Resistance"));
    for (let i = 0; i < 2; i++) [g] = pose(g, terrain("Mountain", "Basic Land — Mountain", "({T}: Add {R}.)"));
    [g, a] = pose(g, creature("Ourson A"));
    g = declare(g, [[a, "p2"]]);
    expect(stats(g, a)).toBe("4/2");
  });
  it("Canal Courier : il faut une autre créature contre un autre joueur", () => {
    let g = partie(3), c, a, x;
    [g, c] = pose(g, vraie("Canal Courier"));
    [g, a] = pose(g, creature("Ourson A"));
    [g, x] = pose(g, creature("Bloqueur"), "p2");
    const differents = declare(g, [[c, "p2"], [a, "p3"]]);
    const meme = declare(g, [[c, "p2"], [a, "p2"]]);
    expect(canBlock(differents, differents.cards[x]!, differents.cards[c]!)).toBe(false);
    expect(canBlock(meme, meme.cards[x]!, meme.cards[c]!)).toBe(true);
  });
});

describe("choix du joueur défenseur", () => {
  it("Shakedown Heavy : s'il accepte, tu pioches et l'attaquant quitte le combat ; sinon rien", () => {
    let g = partie(3), h;
    [g, h] = pose(g, vraie("Shakedown Heavy"));
    const avant = main(g, "p1");
    const joue = (id: string) => {
      const vues: string[] = [];
      const r = declare(g, [[h, "p3"]], "p1", { vues, choix: (_q, o) => (o.some((x) => x.id === id) ? id : undefined) });
      expect(vues[0]).toMatch(/^p3 /);
      return r;
    };
    const oui = joue("yes");
    expect([main(oui, "p1"), oui.cards[h]!.tapped, oui.combat?.attackers[h]]).toEqual([avant + 1, false, undefined]);
    const non = joue("no");
    expect([main(non, "p1"), non.cards[h]!.tapped, non.combat?.attackers[h]]).toEqual([avant, true, "p3"]);
  });
  it("Drana : le défenseur choisit une créature non légendaire, elle revient avec un marqueur et devient un Vampire", () => {
    let g = partie(3), d, a, b, l;
    [g, d] = pose(g, vraie("Drana, the Last Bloodchief"));
    const auCimetiere = (nom: string, plus = {}) => {
      let id;
      [g, id] = pose(g, creature(nom, [], plus));
      g = resous(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true } as GameAction));
      return id;
    };
    a = auCimetiere("Ourson A");
    b = auCimetiere("Ourson B");
    l = auCimetiere("Légende", { typeLine: "Legendary Creature — Bear" });
    const vues: string[] = [];
    g = declare(g, [[d, "p2"]], "p1", { vues, choix: (_q, o) => o.find((x) => x.label.includes("Ourson B"))?.id });
    expect(vues[0]).toMatch(/^p2 /);
    expect(vues[0]).not.toMatch(/Légende/);
    expect([mourant(g, a), mourant(g, b), mourant(g, l)]).toEqual(["graveyard", "battlefield", "graveyard"]);
    expect(stats(g, b)).toBe("3/3");
    expect(matchesPermanent(g, g.cards[b]!, { types: ["creature"], notTypes: [], subtype: "Vampire" }, "p1") && matchesPermanent(g, g.cards[b]!, { types: [], notTypes: [], subtype: "Bear" }, "p1")).toBe(true);
  });
  it("Marvo : le conflit oppose l'attaquant et le joueur défenseur", () => {
    let g = partie(3), m;
    [g, m] = pose(g, vraie("Marvo, Deep Operative"));
    const vues: string[] = [];
    g = declare(g, [[m, "p3"]], "p1", { vues });
    expect(vues.some((v) => v.startsWith("p2 "))).toBe(false);
    expect(vues.some((v) => v.startsWith("p3 "))).toBe(true);
  });
});

describe("« you may have it … » : la bonne créature", () => {
  it("Cloak of Confusion : la créature enchantée n'inflige rien, le défenseur défausse", () => {
    let g = partie(3), a, aura;
    [g, a] = pose(g, creature("Ourson A"));
    [g, aura] = pose(g, vraie("Cloak of Confusion"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: a } as unknown as GameAction);
    const [p2, p3, vie] = [main(g, "p2"), main(g, "p3"), g.players.p3!.life];
    g = declare(g, [[a, "p3"]]);
    g = resous(act(g, "p1", { type: "nextStep", to: "endCombat" } as GameAction));
    expect([main(g, "p2"), main(g, "p3"), g.players.p3!.life]).toEqual([p2, p3 - 1, vie]);
  });
  it("Cyclops Gladiator : les blessures viennent de lui, puis lui reviennent", () => {
    let g = partie(2), c, x;
    [g, c] = pose(g, vraie("Cyclops Gladiator"));
    [g, x] = pose(g, creature("Proie", [], { power: "3", toughness: "9" }), "p2");
    g = declare(g, [[c, "p2"]], "p1", { cible: surCarte(x) });
    expect([g.cards[x]!.damage, g.cards[c]!.damage]).toEqual([4, 3]);
  });
});

describe("source des blessures", () => {
  it("Rage Forger : c'est la créature qui attaque qui les inflige (lien de vie)", () => {
    let g = partie(2), a;
    [g] = pose(g, vraie("Rage Forger"));
    [g, a] = pose(g, creature("Ourson A", [], { oracleText: "Lifelink", keywords: ["Lifelink"] } as Partial<CardData>));
    g = structuredClone(g);
    g.cards[a]!.counters = { "+1/+1": 1 };
    const [moi, lui] = [g.players.p1!.life, g.players.p2!.life];
    g = declare(g, [[a, "p2"]], "p1", { cible: [{ kind: "player", id: "p2" }] });
    expect([g.players.p1!.life, g.players.p2!.life]).toEqual([moi + 1, lui - 1]);
  });
});

describe("« If it's a … » après une cible", () => {
  it("Topple the Statue détruit un artefact et laisse une créature engagée", () => {
    let g = partie(2), art, x;
    [g, art] = pose(g, fakeCard("Statue", { typeLine: "Artifact", oracleText: "" }), "p2");
    [g, x] = pose(g, creature("Ourson"), "p2");
    expect(mourant(lance(g, "Topple the Statue", surCarte(art)), art)).toBe("graveyard");
    const h = lance(g, "Topple the Statue", surCarte(x));
    expect([mourant(h, x), h.cards[x]!.tapped]).toEqual(["battlefield", true]);
  });
  it("Shields Up! : marqueur sur une créature, pas sur un artefact", () => {
    let g = partie(2), art, x;
    [g, art] = pose(g, fakeCard("Statue", { typeLine: "Artifact", oracleText: "" }));
    [g, x] = pose(g, creature("Ourson"));
    expect(lance(g, "Shields Up!", surCarte(art)).cards[art]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(lance(g, "Shields Up!", surCarte(x)).cards[x]!.counters["+1/+1"]).toBe(1);
  });
  it("Essence Flux : le marqueur va sur l'Esprit revenu", () => {
    let g = partie(2), x, y;
    [g, x] = pose(g, creature("Fantôme", [], { typeLine: "Creature — Spirit" }));
    [g, y] = pose(g, creature("Ourson"));
    const h = lance(g, "Essence Flux", surCarte(x));
    expect([mourant(h, x), h.cards[x]!.counters["+1/+1"]]).toEqual(["battlefield", 1]);
    expect(lance(g, "Essence Flux", surCarte(y)).cards[y]!.counters["+1/+1"] ?? 0).toBe(0);
  });
  it("Flare of Faith : +3/+3 pour un Humain à la place de +2/+2", () => {
    let g = partie(2), h, x;
    [g, h] = pose(g, creature("Soldat", [], { typeLine: "Creature — Human" }));
    [g, x] = pose(g, creature("Ourson"));
    expect(stats(lance(g, "Flare of Faith", surCarte(h)), h)).toBe("5/5");
    expect(stats(lance(g, "Flare of Faith", surCarte(x)), x)).toBe("4/4");
  });
  it("« If that creature is a token » n'est pas pris pour un type de créature", () => {
    expect(parseSpellEffects("Destroy target creature. If that creature is a token, draw a card.", "Zz").effects.some((e) => JSON.stringify(e).includes('"subtype":"token"'))).toBe(false);
  });
});

describe("autres cas", () => {
  it("The Fugitive Doctor : le flashback coûte {2}{R}{G}", () => {
    let g = partie(2), d, s, clue;
    [g, d] = pose(g, vraie("The Fugitive Doctor"));
    [g, clue] = pose(g, fakeCard("Clue", { typeLine: "Artifact — Clue", oracleText: "" }));
    [g, s] = pose(g, fakeCard("Éclat", { typeLine: "Sorcery", oracleText: "Draw a card.", manaCost: "{9}" }), "p1", "hand");
    g = resous(act(g, "p1", { type: "moveCard", cardId: s, to: "graveyard", force: true } as GameAction));
    g = declare(g, [[d, "p2"]], "p1", { cible: surCarte(s), paye: clue });
    expect(mourant(g, clue)).not.toBe("battlefield");
    expect(JSON.stringify(g)).toContain("{2}{R}{G}");
  });
  it("Rakdos : la moitié des permanents non Démons, arrondie au-dessus", () => {
    let g = partie(2), r;
    [g, r] = pose(g, vraie("Rakdos the Defiler"));
    for (let i = 0; i < 5; i++) [g] = pose(g, terrain(`Terre ${i}`));
    const n = g.players.p1!.zones.battlefield.length - 1;
    g = declare(g, [[r, "p2"]]);
    expect(g.players.p1!.zones.battlefield.length - 1).toBe(n - Math.ceil(n / 2));
  });
  it("Archnemesis passe sur le joueur qui t'attaque", () => {
    let g = partie(3), aura, a;
    [g, aura] = pose(g, vraie("Archnemesis"));
    g = structuredClone(g);
    g.cards[aura]!.attachedPlayer = "p3";
    while (g.turn.activePlayerId !== "p2") g = endTurn(g, g.turn.activePlayerId);
    g = structuredClone(g);
    [g, a] = pose(g, creature("Ourson A"), "p2");
    g = declare(g, [[a, "p1"]], "p2");
    expect(g.cards[aura]!.attachedPlayer).toBe("p2");
  });
});
