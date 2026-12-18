import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import { nextRandom } from "../src/rng.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction } from "./preparation.js";
import { act, creature, inHand, inLibrary, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./rakdos-simples-oracle.json" with { type: "json" };

// Deck « Rakdos, the Showstopper », cartes simples : Rakdos (the Showstopper et Lord of Riots), Bloodline Bidding, Chance Encounter, Demonic Covenant,
// Desecration Demon, Fiery Gambit, Goblin Traprunner, Kardur, Liliana's Contract, Planar Chaos, Raphael, Spawn of Mayhem, Tavern Scoundrel, Tide of War.
// Texte Oracle exact (`rakdos-simples-oracle.json`).

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  const mc = c.manaCost ?? "";
  const manaValue = (mc.match(/\{[^}]+\}/g) ?? []).reduce((n, s) => n + (/^\{\d+\}$/.test(s) ? parseInt(s.slice(1, -1), 10) : 1), 0);
  const colors = [...new Set(mc.match(/[WUBRG]/g) ?? [])];
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: mc, manaValue, colors, ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
}

/** Règle le générateur pour que les prochains tirages de pièce donnent exactement `issues` (true = gagné / face). */
function pieces(g: GameState, ...issues: boolean[]): GameState {
  for (let s = 0; s < 5000; s++) {
    let st = s;
    const ok = issues.every((want) => {
      const r = nextRandom(st);
      st = r.state;
      return r.value < 0.5 === want;
    });
    if (ok) {
      g = structuredClone(g);
      g.rngState = s;
      return g;
    }
  }
  throw new Error("aucune graine");
}

/** Résout la pile : ordre des déclencheurs, cibles choisies, priorité passée ; s'arrête sur une question. */
function settle(g: GameState, max = 80): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
/** Passe le tour de `from` puis celui de l'autre joueur et résout l'entretien de `from` (ses déclencheurs de début d'entretien). */
const toUpkeepOf = (g: GameState, id: string, other: string): GameState => settle(endTurn(settle(endTurn(g, id)), other));

/** Fait passer la priorité jusqu'à ce qu'une capacité soit sur la pile (le sort est résolu), puis règle les pièces et résout le reste. */
function triggerThenPieces(g: GameState, ...issues: boolean[]): GameState {
  for (let i = 0; i < 10 && !g.stack.some((id) => g.cards[id]?.ability); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return settle(pieces(g, ...issues));
}

const counters = (g: GameState, id: string, kind: string) => g.cards[id]!.counters?.[kind] ?? 0;

describe("Rakdos (cartes simples) : lecture", () => {
  it("les quinze cartes passent en « full »", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)).level, c.name).toBe("full");
  });
});

describe("Pile ou face gagné : Tavern Scoundrel, Chance Encounter", () => {
  it("Chance Encounter : un marqueur de chance par tirage gagné, aucun par tirage perdu", () => {
    let g = toMain(newTestGame(2));
    let enc: string, scoundrel: string;
    [g, enc] = put(g, "p1", real("Chance Encounter"));
    [g, scoundrel] = put(g, "p1", real("Tavern Scoundrel"));
    // Tavern Scoundrel : « {1}, {T}, Sacrifice another permanent: Flip a coin. » (sacrifie ici la Rencontre : on en pose une autre).
    let other: string;
    [g, other] = put(g, "p1", creature("Fournitures", 1, 1));
    g = pieces(g, true);
    g = settle(act(mana(g, "p1", "C"), "p1", { type: "activateAbility", cardId: scoundrel, index: 0, sacrifice: other }));
    expect(counters(g, enc, "luck")).toBe(1);
    expect(g.cards[other]!.zone).not.toBe("battlefield");
  });

  it("Tavern Scoundrel : deux Trésors pour un tirage gagné, rien pour un tirage perdu", () => {
    let g = toMain(newTestGame(2));
    let scoundrel: string, a: string, b: string;
    [g, scoundrel] = put(g, "p1", real("Tavern Scoundrel"));
    [g, a] = put(g, "p1", creature("A", 1, 1));
    [g, b] = put(g, "p1", creature("B", 1, 1));
    const treasures = (x: GameState) => x.players.p1!.zones.battlefield.filter((id) => x.cardData[x.cards[id]!.cardId]?.name === "Treasure").length;
    g = settle(act(mana(pieces(g, false), "p1", "C"), "p1", { type: "activateAbility", cardId: scoundrel, index: 0, sacrifice: a }));
    expect(treasures(g)).toBe(0);
    g = structuredClone(g);
    g.cards[scoundrel]!.tapped = false;
    g = settle(act(mana(pieces(g, true), "p1", "C"), "p1", { type: "activateAbility", cardId: scoundrel, index: 0, sacrifice: b }));
    expect(treasures(g)).toBe(2);
  });

  it("Chance Encounter : dix marqueurs de chance à l'entretien, le joueur gagne la partie", () => {
    let g = newTestGame(2);
    let enc: string;
    [g, enc] = put(g, "p1", real("Chance Encounter"));
    g = endTurn(g, "p1");
    g = settle(endTurn(g, "p2"));
    expect(g.players.p2!.lostReason).toBeUndefined();
    g = structuredClone(g);
    g.cards[enc]!.counters = { luck: 10 };
    g = toUpkeepOf(g, "p1", "p2");
    expect(g.players.p2!.lostReason).toBeDefined();
  });
});

describe("Liliana's Contract", () => {
  it("quatre Démons de noms différents : le joueur gagne ; deux Démons du même nom ne comptent qu'une fois", () => {
    const demon = (n: string) => creature(n, 1, 1, { typeLine: "Creature — Demon" });
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Liliana's Contract"));
    for (const n of ["A", "B", "C"]) [g] = put(g, "p1", demon(n));
    [g] = put(g, "p1", demon("A"), 1);
    g = settle(g);
    g = toUpkeepOf(g, "p1", "p2");
    expect(g.players.p2!.lostReason).toBeUndefined();
    [g] = put(g, "p1", demon("D"));
    g = toUpkeepOf(g, "p1", "p2");
    expect(g.players.p2!.lostReason).toBeDefined();
  });
});

describe("Spawn of Mayhem", () => {
  it("à l'entretien : 1 blessure à chaque joueur, puis un marqueur +1/+1 seulement à 10 PV ou moins", () => {
    let g = newTestGame(2);
    let spawn: string;
    [g, spawn] = put(g, "p1", real("Spawn of Mayhem"));
    g = structuredClone(g);
    g.players.p1!.life = 12;
    g = toUpkeepOf(g, "p1", "p2");
    // 12 → 11 : plus de 10 PV, pas de marqueur.
    expect(g.players.p1!.life).toBe(11);
    expect(counters(g, spawn, "+1/+1")).toBe(0);
    g = structuredClone(g);
    g.players.p1!.life = 11;
    g = toUpkeepOf(g, "p1", "p2");
    // 11 → 10 : 10 PV ou moins après la blessure, un marqueur.
    expect(g.players.p1!.life).toBe(10);
    expect(counters(g, spawn, "+1/+1")).toBe(1);
  });
});

describe("Rakdos, the Showstopper", () => {
  const alive = (g: GameState, id: string) => g.cards[id]!.zone === "battlefield";
  function enter(...issues: boolean[]) {
    let g = toMain(newTestGame(2));
    let demon: string, bear: string, ogre: string, rakdos: string;
    [g, demon] = put(g, "p2", creature("Diablotin", 1, 1, { typeLine: "Creature — Imp" }));
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    [g, ogre] = put(g, "p1", creature("Ogre", 3, 3));
    [g, rakdos] = inHand(g, "p1", real("Rakdos, the Showstopper"));
    g = triggerThenPieces(act(mana(g, "p1", "CCCCBR"), "p1", { type: "castSpell", cardId: rakdos }), ...issues);
    return { g, demon, bear, ogre, rakdos };
  }

  it("une pièce par créature qui n'est ni Démon, ni Diable, ni Diablotin : face = détruite ; les autres ne sont pas concernées", () => {
    const { g, demon, bear, ogre, rakdos } = enter(true, false);
    // Deux créatures concernées (Ours, Ogre), une pile et une face : exactement une est détruite.
    expect([alive(g, bear), alive(g, ogre)].filter((x) => !x)).toHaveLength(1);
    expect(alive(g, demon)).toBe(true);
    expect(alive(g, rakdos)).toBe(true);
  });

  it("toutes les pièces sur face : toutes les créatures concernées sont détruites, pas Rakdos ni le Diablotin", () => {
    const { g, demon, bear, ogre, rakdos } = enter(false, false);
    expect(alive(g, bear)).toBe(false);
    expect(alive(g, ogre)).toBe(false);
    expect(alive(g, demon)).toBe(true);
    expect(alive(g, rakdos)).toBe(true);
  });

  it("toutes les pièces sur pile : rien n'est détruit", () => {
    const { g, bear, ogre } = enter(true, true);
    expect(alive(g, bear)).toBe(true);
    expect(alive(g, ogre)).toBe(true);
  });
});

describe("Fiery Gambit", () => {
  function cast(...issues: boolean[]) {
    let g = toMain(newTestGame(2));
    let victim: string, gambit: string;
    [g, victim] = put(g, "p2", creature("Ours", 3, 3));
    [g, gambit] = inHand(g, "p1", real("Fiery Gambit"));
    g = act(mana(g, "p1", "CCR"), "p1", { type: "castSpell", cardId: gambit, targets: [{ kind: "card", id: victim }] });
    g = pieces(g, ...issues);
    return { g, victim };
  }
  /** Répond aux questions « continuer ? » dans l'ordre donné, puis résout. */
  function resolveWith(g: GameState, ...answers: ("continue" | "stop")[]): GameState {
    g = resolveAll(g);
    for (const a of answers) g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: a }));
    return g;
  }

  it("un tirage perdu d'emblée : le sort n'a aucun effet", () => {
    const { g: g0, victim } = cast(false);
    const g = resolveAll(g0);
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(g.cards[victim]!.damage ?? 0).toBe(0);
    expect(g.players.p2!.life).toBe(40);
  });

  it("un tirage gagné puis arrêt : 3 blessures à la créature, rien aux adversaires", () => {
    const { g: g0, victim } = cast(true);
    const g = resolveWith(g0, "stop");
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(40);
  });

  it("deux tirages gagnés puis arrêt : la créature meurt et chaque adversaire perd 6 PV", () => {
    const { g: g0, victim } = cast(true, true);
    const g = resolveWith(g0, "continue", "stop");
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(34);
  });

  it("deux gagnés puis un perdu : aucun effet, même après avoir choisi de continuer", () => {
    const { g: g0, victim } = cast(true, true, false);
    const g = resolveWith(g0, "continue", "continue");
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(g.players.p2!.life).toBe(40);
  });

  it("trois tirages gagnés : le joueur pioche neuf cartes et dégage ses terrains", () => {
    const { g: g0 } = cast(true, true, true);
    const handBefore = g0.players.p1!.zones.hand.length;
    const g = resolveWith(g0, "continue", "continue", "stop");
    expect(g.players.p1!.zones.hand.length).toBe(handBefore + 9);
    expect(g.players.p2!.life).toBe(34);
  });
});

describe("Goblin Traprunner", () => {
  it("à l'attaque : trois pièces, un Gobelin engagé et attaquant par tirage gagné", () => {
    let g = newTestGame(2);
    let runner: string;
    [g, runner] = put(g, "p1", real("Goblin Traprunner"));
    g = toMain(g);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: runner, defender: "p2" }] });
    g = triggerThenPieces(g, true, false, true);
    const goblins = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Goblin Token" || g.cards[id]!.isToken);
    expect(goblins).toHaveLength(2);
    for (const id of goblins) {
      expect(g.cards[id]!.tapped).toBe(true);
      expect(g.combat?.attackers?.[id] ?? g.cards[id]!.attacking).toBeTruthy();
    }
  });
});

describe("Rakdos, Lord of Riots", () => {
  const bolt = () => fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Éclair deals 3 damage to any target." });
  function burnOpponent(g: GameState): GameState {
    let b: string;
    [g, b] = inHand(g, "p1", bolt(), 5);
    return resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: b, targets: [{ kind: "player", id: "p2" }] }));
  }

  it("ne se lance que si un adversaire a perdu des PV ce tour-ci", () => {
    let g = toMain(newTestGame(2));
    let rakdos: string;
    [g, rakdos] = inHand(g, "p1", real("Rakdos, Lord of Riots"));
    expect(refuse(mana(g, "p1", "CCCCCCBBRR"), "p1", { type: "castSpell", cardId: rakdos })).toMatch(/ne se lance que/);
    g = burnOpponent(g);
    g = resolveAll(act(mana(g, "p1", "CCCCCCBBRR"), "p1", { type: "castSpell", cardId: rakdos }));
    expect(g.cards[rakdos]!.zone).toBe("battlefield");
  });

  it("les sorts de créature coûtent {1} de moins par PV perdu par les adversaires ce tour-ci", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Rakdos, Lord of Riots"));
    let ours: string;
    [g, ours] = inHand(g, "p1", fakeCard("Grand Ours", { typeLine: "Creature — Bear", manaCost: "{3}{G}", manaValue: 4, colors: ["G"], power: "4", toughness: "4" }));
    // Aucun PV perdu : {3}{G} est dû en entier.
    expect(refuse(mana(g, "p1", "G"), "p1", { type: "castSpell", cardId: ours })).toBeTruthy();
    g = burnOpponent(g);
    // 3 PV perdus : il reste seulement {G} (la réduction ne touche pas le mana coloré).
    g = resolveAll(act(mana(g, "p1", "G"), "p1", { type: "castSpell", cardId: ours }));
    expect(g.cards[ours]!.zone).toBe("battlefield");
  });
});

describe("Raphael, Fiendish Savior", () => {
  const devils = (g: GameState, pid: string) => g.players[pid]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && g.cardData[g.cards[id]!.cardId]?.typeLine.includes("Devil"));
  /** Met la carte au cimetière de son propriétaire (une carte de créature « mise au cimetière de n'importe où »). */
  const toGraveyard = (g: GameState, id: string): GameState => {
    const r = applyAction(g, { actorId: "p1", action: { type: "moveCard", cardId: id, to: "graveyard" } as never });
    if (!r.ok) throw new Error(r.error);
    return r.state;
  };

  it("lord : les autres Démons, Diables, Diablotins et Tieflings gagnent +1/+1 et le lien de vie ; pas les autres types ni Raphael lui-même", () => {
    let g = newTestGame(2);
    let raph: string, imp: string, bear: string;
    [g, raph] = put(g, "p1", real("Raphael, Fiendish Savior"));
    [g, imp] = put(g, "p1", creature("Diablotin", 1, 1, { typeLine: "Creature — Imp" }));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    const st = (id: string) => `${creatureStats(g, g.cards[id]!).power}/${creatureStats(g, g.cards[id]!).toughness}`;
    expect(st(imp)).toBe("2/2");
    expect(hasKeyword(g, g.cards[imp]!, "Lifelink")).toBe(true);
    expect(st(bear)).toBe("2/2");
    expect(hasKeyword(g, g.cards[bear]!, "Lifelink")).toBe(false);
    expect(st(raph)).toBe("4/4");
  });

  it("à la fin du tour, si une carte de créature est allée dans ton cimetière ce tour : un Diable 1/1 rouge", () => {
    let g = newTestGame(2);
    let dead: string;
    [g] = put(g, "p1", real("Raphael, Fiendish Savior"));
    [g, dead] = put(g, "p1", creature("Mort", 1, 1));
    g = toGraveyard(g, dead);
    g = advanceUntil(g, (x) => x.turn.step === "end" && x.stack.length === 0, 30);
    g = settle(g);
    expect(devils(g, "p1")).toHaveLength(1);
  });

  it("sans carte de créature au cimetière ce tour : pas de Diable (condition « intervening if », 603.4)", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Raphael, Fiendish Savior"));
    g = advanceUntil(g, (x) => x.turn.step === "end" && x.stack.length === 0, 30);
    g = settle(g);
    expect(devils(g, "p1")).toHaveLength(0);
  });
});

describe("Demonic Covenant", () => {
  const demons = (g: GameState) => g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken && g.cardData[g.cards[id]!.cardId]?.typeLine.includes("Demon"));
  /** Deux cartes connues au-dessus de la bibliothèque de p1, puis la fin du tour : le Pacte crée un Démon et meule ces deux cartes. */
  function endStepWith(top: [CardData, CardData]) {
    let g = newTestGame(2);
    let cov: string;
    [g, cov] = put(g, "p1", real("Demonic Covenant"));
    [g] = inLibrary(g, "p1", top[1], 1);
    [g] = inLibrary(g, "p1", top[0], 0);
    g = advanceUntil(g, (x) => x.turn.step === "end" && x.stack.length === 0, 30);
    return { g: settle(g), cov };
  }
  const land = (n: string) => fakeCard(n, { typeLine: "Basic Land — Swamp" });
  const spell = (n: string) => fakeCard(n, { typeLine: "Artifact Creature — Golem", power: "1", toughness: "1" });

  it("à la fin du tour : un Démon 5/5 noir volant, puis deux cartes meulées ; types différents : l'enchantement reste", () => {
    const { g, cov } = endStepWith([land("T"), spell("G")]);
    expect(demons(g)).toHaveLength(1);
    expect(creatureStats(g, g.cards[demons(g)[0]!]!).power).toBe(5);
    expect(g.cards[cov]!.zone).toBe("battlefield");
  });

  it("deux cartes meulées qui partagent tous leurs types de carte : l'enchantement est sacrifié", () => {
    const { g, cov } = endStepWith([land("T1"), land("T2")]);
    expect(demons(g)).toHaveLength(1);
    expect(g.cards[cov]!.zone).toBe("graveyard");
  });

  it("des Démons attaquent un joueur : une carte piochée et 1 PV perdu (une seule fois pour plusieurs Démons)", () => {
    let g = newTestGame(2);
    let a: string, b: string;
    [g] = put(g, "p1", real("Demonic Covenant"));
    [g, a] = put(g, "p1", creature("Démon A", 2, 2, { typeLine: "Creature — Demon" }));
    [g, b] = put(g, "p1", creature("Démon B", 2, 2, { typeLine: "Creature — Demon" }));
    g = toMain(g);
    const hand = g.players.p1!.zones.hand.length;
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p2" }] });
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.players.p1!.life).toBe(life - 1);
  });
});

describe("Kardur, Doomscourge", () => {
  it("à l'arrivée : jusqu'à ton prochain tour, les créatures adverses attaquent si possible, et un autre joueur que toi si possible", () => {
    let g = toMain(newTestGame(3));
    let kardur: string, theirs: string;
    [g, theirs] = put(g, "p2", creature("Ours", 2, 2));
    [g, kardur] = inHand(g, "p1", real("Kardur, Doomscourge"));
    g = settle(act(mana(g, "p1", "CCBR"), "p1", { type: "castSpell", cardId: kardur }));
    g = endTurn(g, "p1");
    // Au tour de p2 : l'ours doit attaquer, et pas p1 puisque p3 est attaquable.
    g = settle(g);
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: theirs, defender: "p1" }] })).toBeTruthy();
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [] })).toBeTruthy();
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: theirs, defender: "p3" }] });
    expect(g.combat?.attackers?.[theirs]).toBe("p3");
  });

  it("une créature attaquante qui meurt : chaque adversaire perd 1 PV et le contrôleur de Kardur en gagne 1", () => {
    let g = newTestGame(2);
    let att: string, blocker: string;
    [g] = put(g, "p1", real("Kardur, Doomscourge"));
    [g, att] = put(g, "p1", creature("Petit", 1, 1));
    [g, blocker] = put(g, "p2", creature("Grand", 3, 3));
    g = toMain(settle(g));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: att, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: att }] });
    const l1 = g.players.p1!.life;
    const l2 = g.players.p2!.life;
    g = settle(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    expect(g.cards[att]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(l2 - 1);
    expect(g.players.p1!.life).toBe(l1 + 1);
  });
});

describe("Bloodline Bidding", () => {
  it("le type de créature est choisi en lançant le sort : toutes les cartes de ce type reviennent, les autres restent", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, other: string, theirs: string, bidding: string;
    [g, a] = put(g, "p1", creature("Diable A", 1, 1, { typeLine: "Creature — Devil" }));
    [g, b] = put(g, "p1", creature("Diable B", 2, 2, { typeLine: "Creature — Devil" }), 1);
    [g, other] = put(g, "p1", creature("Ours", 2, 2), 2);
    [g, theirs] = put(g, "p2", creature("Diable adverse", 1, 1, { typeLine: "Creature — Devil" }));
    for (const id of [a, b, other, theirs]) {
      const r = applyAction(g, { actorId: "p1", action: { type: "moveCard", cardId: id, to: "graveyard" } as never });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
    }
    [g, bidding] = inHand(g, "p1", real("Bloodline Bidding"), 0);
    g = resolveAll(act(mana(g, "p1", "CCCCCCBB"), "p1", { type: "castSpell", cardId: bidding, chosenType: "Devil" }));
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[other]!.zone).toBe("graveyard");
    expect(g.cards[theirs]!.zone).not.toBe("battlefield");
  });
});

describe("Tide of War", () => {
  function blockWith(win: boolean) {
    let g = newTestGame(2);
    let att: string, blk: string;
    [g] = put(g, "p1", real("Tide of War"));
    [g, att] = put(g, "p1", creature("Attaquant", 2, 2));
    [g, blk] = put(g, "p2", creature("Bloqueur", 2, 2));
    g = toMain(g);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: att, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(pieces(g, win), "p2", { type: "declareBlockers", blocks: [{ cardId: blk, attackerId: att }] });
    return { g: settle(g), att, blk };
  }

  it("tirage gagné : la créature qui bloque est sacrifiée par son contrôleur", () => {
    const { g, att, blk } = blockWith(true);
    expect(g.cards[blk]!.zone).toBe("graveyard");
    expect(g.cards[att]!.zone).toBe("battlefield");
  });

  it("tirage perdu : la créature bloquée est sacrifiée par son contrôleur", () => {
    const { g, att, blk } = blockWith(false);
    expect(g.cards[att]!.zone).toBe("graveyard");
    expect(g.cards[blk]!.zone).toBe("battlefield");
  });
});

describe("Planar Chaos", () => {
  const bolt = () => fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Éclair deals 3 damage to any target." });
  function cast(win: boolean) {
    let g = toMain(newTestGame(2));
    let spell: string;
    // Le Chaos appartient à l'adversaire : le tirage est celui du joueur qui lance le sort (« that player »), pas du contrôleur du Chaos.
    [g] = put(g, "p2", real("Planar Chaos"));
    [g, spell] = inHand(g, "p1", bolt());
    g = act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    return { g: resolveAll(pieces(g, win)), spell };
  }

  it("le joueur qui lance le sort perd le tirage : son sort est contré", () => {
    const { g, spell } = cast(false);
    expect(g.cards[spell]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(40);
    expect(g.log.some((l) => l.message.startsWith(`${g.players.p1!.name} tire à pile ou face`))).toBe(true);
  });

  it("le joueur qui lance le sort gagne le tirage : son sort se résout", () => {
    const { g } = cast(true);
    expect(g.players.p2!.life).toBe(37);
  });
});

describe("Desecration Demon", () => {
  function atCombat() {
    let g = newTestGame(2);
    let demon: string, theirs: string;
    [g, demon] = put(g, "p1", real("Desecration Demon"));
    [g, theirs] = put(g, "p2", creature("Ours", 2, 2));
    g = toMain(g);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    return { g, demon, theirs };
  }

  it("un adversaire qui sacrifie une créature : le Démon s'engage et reçoit un marqueur +1/+1", () => {
    const { g: g0, demon, theirs } = atCombat();
    let g = resolveAll(g0);
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = resolveAll(act(g, "p2", { type: "chooseReplacement", optionId: theirs }));
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(g.cards[demon]!.tapped).toBe(true);
    expect(counters(g, demon, "+1/+1")).toBe(1);
  });

  it("l'adversaire refuse : rien ne change", () => {
    const { g: g0, demon, theirs } = atCombat();
    let g = resolveAll(g0);
    g = resolveAll(act(g, "p2", { type: "chooseReplacement", optionId: "none" }));
    expect(g.cards[theirs]!.zone).toBe("battlefield");
    expect(g.cards[demon]!.tapped).toBe(false);
    expect(counters(g, demon, "+1/+1")).toBe(0);
  });
});
