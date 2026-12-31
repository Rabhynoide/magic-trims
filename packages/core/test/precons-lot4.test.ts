import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, named, put, toMain } from "./argentum-helpers.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { abilitiesOfCard } from "../src/triggers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, lot 4 : cimetière et marqueurs (textes Oracle exacts).

type Cible = { kind: "card" | "player"; id: string };
type Choix = (c: NonNullable<GameState["replacementChoice"]>) => string;
const conseil: Choix = (c) => c.recommended ?? c.options[0]!.id;

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}
const corps = (power: number, toughness: number): Partial<CardData> => ({ power: String(power), toughness: String(toughness) });

function regler(g: GameState, choix: Choix = conseil): GameState {
  for (let i = 0; i < 120; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.pendingCast) return g;
    const attente = g.stack.map((id) => g.cards[id]!).find((k) => k.ability?.needsTargets);
    if (attente || g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.awaitingDecision)) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const lancer = (g: GameState, carte: CardData, targets: Cible[] = [], plus: object = {}, choix: Choix = conseil, resoudre = true): GameState => {
  let id: string;
  [g, id] = inHand(g, "p1", carte);
  g = act(g, "p1", { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}), ...plus } as never);
  return resoudre ? regler(g, choix) : g;
};
const carte = (id: string): Cible => ({ kind: "card", id });
const joueur = (id: string): Cible => ({ kind: "player", id });
const force = (g: GameState, id: string) => [creatureStats(g, g.cards[id]!).power, creatureStats(g, g.cards[id]!).toughness];
/** Avance jusqu'à `fin` en défaussant au nettoyage et en gardant les choix conseillés. */
const avancer = (g: GameState, fin: (s: GameState) => boolean): GameState => {
  for (let i = 0; i < 80 && !fin(g); i++) {
    g = regler(g);
    if (fin(g)) break;
    const p = g.players[g.turn.activePlayerId]!;
    if (g.turn.step === "cleanup" && p.zones.hand.length > 7) g = act(g, p.id, { type: "discardToHandSize", cardIds: p.zones.hand.slice(7) } as never);
    else g = nextStepNoBlocks(g);
  }
  if (!fin(g)) throw new Error(`Étape non atteinte (${g.turn.step}, ${g.turn.activePlayerId})`);
  return g;
};
const jusqua = (g: GameState, etape: string) => advanceUntil(g, (s) => s.turn.step === etape);
const attaquer = (g: GameState, ids: Record<string, string>, exert: string[] = []) =>
  act(jusqua(g, "declareAttackers"), g.turn.activePlayerId, { type: "declareAttackers", attackers: Object.entries(ids).map(([cardId, defender]) => ({ cardId, defender, ...(exert.includes(cardId) ? { exert: true } : {}) })) });

const mana = (g: GameState, pool: Record<string, number>) => Object.entries(pool).reduce((s, [m, delta]) => act(s, "p1", { type: "adjustMana", mana: m, delta } as never), g);
const auCimetiere = (g: GameState, joueurId: string, c: CardData, n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inLibrary(g, joueurId, c, n);
  g = act(g, joueurId, { type: "moveCard", cardId: id, to: "graveyard" } as never);
  return [g, id];
};
/** Choisit les cibles puis accepte les « you may » en attente. */
const repondre = (g: GameState, targets: Cible[]): GameState => {
  for (let i = 0; i < 6; i++) {
    const vise = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    const decide = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (vise) g = regler(act(g, "p1", { type: "chooseTargets", cardId: vise, targets } as never), oui);
    else if (decide) g = regler(act(g, "p1", { type: "decideOptional", cardId: decide, accept: true } as never), oui);
    else break;
  }
  return g;
};
const viderMain = (g: GameState) => g.players.p1!.zones.hand.slice(2).reduce((s, id) => act(s, "p1", { type: "moveCard", cardId: id, to: "library" } as never), g);
const enJeu = (g: GameState, id: string) => g.cards[id]!.zone === "battlefield";
const oui: Choix = (c) => c.options.find((o) => o.id === "oui")?.id ?? conseil(c);
const defausse = () => fakeCard("Rummage", { typeLine: "Sorcery", oracleText: "Discard a card.", manaCost: "{0}" });

describe("lot 4 : arrivées et marqueurs", () => {
  it("Living Lore : exile un éphémère ou rituel de son cimetière, sa force suit sa valeur de mana", () => {
    let s: string, g = toMain(newTestGame(2));
    [g, s] = auCimetiere(g, "p1", fakeCard("Gros Sort", { typeLine: "Sorcery", oracleText: "Draw a card.", manaValue: 5 }));
    g = lancer(g, real("Living Lore"));
    const lore = named(g, "p1", "Living Lore")[0]!;
    expect(g.cards[s]!.zone).toBe("exile");
    expect(force(g, lore)).toEqual([5, 5]);
  });

  it("Sin : retire les marqueurs choisis, en reçoit le double en +1/+1", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p2", creature("Cible", 2, 2));
    g.cards[a]!.counters["+1/+1"] = 3;
    g = lancer(g, real("Sin, Unending Cataclysm", corps(5, 5)), [], {}, oui);
    const sin = named(g, "p1", "Sin, Unending Cataclysm")[0]!;
    expect(g.cards[a]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(g.cards[sin]!.counters["+1/+1"]).toBe(6);
  });

  it("Agent's Toolkit : quatre marqueurs en arrivant, puis en déplace un sur la créature qui arrive", () => {
    let g = toMain(newTestGame(2));
    g = lancer(g, real("Agent's Toolkit"));
    const outil = named(g, "p1", "Agent's Toolkit")[0]!;
    expect(g.cards[outil]!.counters).toMatchObject({ "+1/+1": 1, flying: 1, deathtouch: 1, shield: 1 });
    g = lancer(g, creature("Ours", 2, 2, { manaCost: "{0}" }), [], {}, (c) => c.options.find((o) => o.id === "flying")?.id ?? conseil(c));
    const ours = named(g, "p1", "Ours")[0]!;
    expect(g.cards[ours]!.counters["flying"]).toBe(1);
    expect(g.cards[outil]!.counters["flying"] ?? 0).toBe(0);
  });
});

describe("lot 4 : capacités données au cimetière", () => {
  it("Solemn Doomguide : exhumation pour les Clercs, pas pour les autres", () => {
    let a: string, b: string, g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Solemn Doomguide", corps(2, 2)));
    [g, a] = auCimetiere(g, "p1", creature("Clerc", 1, 1, { typeLine: "Creature — Human Cleric", manaCost: "{3}{W}" }));
    [g, b] = auCimetiere(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear", manaCost: "{1}{G}" }));
    expect(abilitiesOfCard(g, g.cards[b]!).activated).toHaveLength(0);
    g = mana(g, { B: 1, C: 1 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: a, index: 0 } as never));
    expect(enJeu(g, a)).toBe(true);
    expect(hasKeyword(g, g.cards[a]!, "Haste")).toBe(true);
  });

  it("Wire Surgeons : encore au coût de mana de la créature-artefact", () => {
    let a: string, g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Wire Surgeons", corps(3, 2)));
    [g, a] = auCimetiere(g, "p1", creature("Golem", 3, 3, { typeLine: "Artifact Creature — Golem", manaCost: "{2}" }));
    g = mana(g, { C: 2 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: a, index: 0 } as never));
    expect(g.cards[a]!.zone).toBe("exile");
    expect(named(g, "p1", "Golem")).toHaveLength(2);
  });

  it("Ghost Ark : équipée, les créatures-artefacts du cimetière gagnent l'exhumation {3} jusqu'à la fin du tour", () => {
    let arche: string, pilote: string, a: string, g = toMain(newTestGame(2));
    [g, arche] = put(g, "p1", real("Ghost Ark", corps(5, 5)));
    [g, pilote] = put(g, "p1", creature("Pilote", 3, 3));
    [g, a] = auCimetiere(g, "p1", creature("Golem", 3, 3, { typeLine: "Artifact Creature — Golem", manaCost: "{6}" }));
    g = regler(act(g, "p1", { type: "activateAbility", cardId: arche, index: 0, crew: [pilote] }));
    g = mana(g, { C: 3 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: a, index: 0 } as never));
    expect(enJeu(g, a)).toBe(true);
  });
});

describe("lot 4 : folie et blitz", () => {
  it("Falkenrath Gorger : un Vampire défaussé se lance pour son coût de mana", () => {
    let v: string, g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Falkenrath Gorger", corps(2, 1)));
    g = viderMain(g);
    [g, v] = inHand(g, "p1", creature("Vampire", 2, 2, { typeLine: "Creature — Vampire", manaCost: "{1}{B}" }), 1);
    g = mana(g, { B: 1, C: 1 });
    g = lancer(g, defausse(), [], {}, (c) => c.options.find((o) => o.id === v || o.id === "madness")?.id ?? conseil(c));
    g = regler(act(g, "p1", { type: "castSpell", cardId: v } as never));
    expect(enJeu(g, v)).toBe(true);
  });

  it("Shadowgrange Archfiend : la folie coûte aussi 8 points de vie", () => {
    let d: string, g = toMain(newTestGame(2));
    g = viderMain(g);
    [g, d] = inHand(g, "p1", real("Shadowgrange Archfiend", { ...corps(8, 4) }), 1);
    g = mana(g, { B: 1, C: 2 });
    const pv = g.players.p1!.life;
    g = lancer(g, defausse(), [], {}, (c) => c.options.find((o) => o.id === "madness")?.id ?? conseil(c));
    g = regler(act(g, "p1", { type: "castSpell", cardId: d } as never));
    expect(enJeu(g, d)).toBe(true);
    expect(g.players.p1!.life).toBe(pv - 8);
  });

  it("Grave Scrabbler : ne rend une créature que si le coût de folie a été payé", () => {
    for (const folie of [false, true]) {
      let d: string, m: string, g = toMain(newTestGame(2));
      [g, m] = auCimetiere(g, "p1", creature("Mort", 2, 2), 1);
      g = viderMain(g);
      [g, d] = inHand(g, "p1", real("Grave Scrabbler", { ...corps(2, 2), manaCost: "{0}" }), 1);
      if (folie) {
        g = mana(g, { B: 1, C: 1 });
        g = lancer(g, defausse(), [], {}, (c) => c.options.find((o) => o.id === "madness")?.id ?? conseil(c));
      }
      g = regler(act(g, "p1", { type: "castSpell", cardId: d } as never));
      g = repondre(g, [carte(m)]);
      expect(g.cards[m]!.zone).toBe(folie ? "hand" : "graveyard");
    }
  });

  it("Sabin : blitz depuis le cimetière, en défaussant une carte", () => {
    let s: string, x: string, g = toMain(newTestGame(2));
    [g, s] = auCimetiere(g, "p1", real("Sabin, Master Monk", { ...corps(3, 3), manaCost: "{3}{R}" }));
    [g, x] = inHand(g, "p1", creature("Surplus", 1, 1));
    g = mana(g, { R: 2, C: 2 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: s, castAlt: "blitz", altPay: [x] } as never));
    expect(enJeu(g, s)).toBe(true);
    expect(g.cards[x]!.zone).toBe("graveyard");
    expect(hasKeyword(g, g.cards[s]!, "Haste")).toBe(true);
  });
});

describe("lot 4 : sorts et déclencheurs de cimetière", () => {
  it("Their Number Is Legion : relançable depuis le cimetière", () => {
    let s: string, g = toMain(newTestGame(2));
    [g, s] = auCimetiere(g, "p1", real("Their Number Is Legion", { manaCost: "{X}{B}" }));
    g = mana(g, { B: 1, C: 2 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: s, x: 2 } as never));
    expect(g.players.p1!.zones.battlefield).toHaveLength(2);
    expect(g.cards[s]!.zone).toBe("exile");
  });

  it("Stitch Together : en main, ou directement en jeu avec le seuil", () => {
    for (const seuil of [false, true]) {
      let c: string, g = toMain(newTestGame(2));
      [g, c] = auCimetiere(g, "p1", creature("Revenant", 2, 2));
      for (let i = 1; i <= (seuil ? 6 : 1); i++) [g] = auCimetiere(g, "p1", creature(`Os ${i}`, 1, 1), i);
      g = lancer(g, real("Stitch Together"), [carte(c)]);
      expect(g.cards[c]!.zone).toBe(seuil ? "battlefield" : "hand");
    }
  });

  it("Behemoth of Vault 0 : paie l'énergie égale à la valeur de mana et détruit", () => {
    let b: string, c: string, g = toMain(newTestGame(2));
    [g, c] = put(g, "p2", creature("Cible", 4, 4, { manaValue: 3 }));
    g = lancer(g, real("Behemoth of Vault 0", corps(6, 6)));
    b = named(g, "p1", "Behemoth of Vault 0")[0]!;
    expect(g.players.p1!.counters.energy).toBe(4);
    g = act(g, "p1", { type: "moveCard", cardId: b, to: "graveyard" } as never);
    g = regler(g);
    g = repondre(g, [carte(c)]);
    expect(g.cards[c]!.zone).toBe("graveyard");
    expect(g.players.p1!.counters.energy).toBe(1);
  });
});

describe("lot 4 : combat, terrains et marqueurs perdus", () => {
  it("Zack Fair : ses marqueurs et son Équipement passent à la créature choisie", () => {
    let z: string, e: string, b: string, g = toMain(newTestGame(2));
    g = lancer(g, real("Zack Fair", corps(0, 1)));
    z = named(g, "p1", "Zack Fair")[0]!;
    [g, e] = put(g, "p1", fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equip {0}" }), 1);
    [g, b] = put(g, "p1", creature("Ours", 2, 2), 2);
    g = regler(act(g, "p1", { type: "activateAbility", cardId: e, index: 0, targets: [carte(z)] } as never));
    g = mana(g, { C: 1 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: z, index: 0, targets: [carte(b)] } as never));
    expect(g.cards[b]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[e]!.attachedTo).toBe(b);
  });

  it("Venerable Warsinger : X vaut les blessures infligées au joueur", () => {
    let w: string, c: string, gros: string, g = toMain(newTestGame(2));
    [g, w] = put(g, "p1", real("Venerable Warsinger", corps(3, 3)));
    [g, c] = auCimetiere(g, "p1", creature("Petit", 1, 1, { manaValue: 3 }));
    [g, gros] = auCimetiere(g, "p1", creature("Gros", 5, 5, { manaValue: 4 }), 1);
    g = avancer(g, (s) => s.turn.step === "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: w, defender: "p2" }] } as never);
    g = avancer(g, (s) => s.stack.some((id) => s.cards[id]!.ability?.needsTargets));
    const t = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    expect(() => act(g, "p1", { type: "chooseTargets", cardId: t, targets: [carte(gros)] } as never)).toThrow();
    g = repondre(g, [carte(c)]);
    expect(enJeu(g, c)).toBe(true);
  });

  it("Skyclave Shade : relançable ce tour après un terrain joué pendant son tour", () => {
    let s: string, f: string, g = toMain(newTestGame(2));
    [g, s] = auCimetiere(g, "p1", real("Skyclave Shade", { ...corps(3, 1), manaCost: "{1}{B}" }));
    g = viderMain(g);
    [g, f] = inHand(g, "p1", fakeCard("Swamp", { typeLine: "Basic Land — Swamp", oracleText: "" }));
    g = regler(act(g, "p1", { type: "playLand", cardId: f } as never));
    g = repondre(g, []);
    g = mana(g, { B: 1, C: 1 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never));
    expect(enJeu(g, s)).toBe(true);
  });

  it("Puca's Covenant : la mort d'une créature à marqueurs rend un permanent assez petit", () => {
    let c: string, petit: string, g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Puca's Covenant"));
    [g, c] = put(g, "p1", creature("Porteur", 2, 2), 1);
    g.cards[c]!.counters["+1/+1"] = 2;
    [g, petit] = auCimetiere(g, "p1", creature("Petit", 1, 1, { manaValue: 2 }));
    g = act(g, "p1", { type: "moveCard", cardId: c, to: "graveyard" } as never);
    g = regler(g);
    g = repondre(g, [carte(petit)]);
    expect(g.cards[petit]!.zone).toBe("hand");
  });
});
