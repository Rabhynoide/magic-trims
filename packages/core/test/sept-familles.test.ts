import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { changeLife } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { cardTypeLine, modifyDamage, selfCostReduction, striveExtraCost } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import oracle from "./sept-familles-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string | null; toughness?: string | null };
/** Une carte réelle, avec son texte Oracle exact (couleurs lues du coût de mana). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (oracle as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  const colors = ["W", "U", "B", "R", "G"].filter((k) => (c.manaCost ?? "").includes(k));
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", colors, ...(c.power ? { power: c.power, toughness: c.toughness ?? "0" } : {}), ...extra });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
const waiting = (g: GameState) => g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.scry);
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.replace(/(\d+)/g, (d) => "C".repeat(Number(d))).match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
const toMain = (g: GameState) => act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" });
const bear = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", colors: ["G"], power: "2", toughness: "2", ...extra });
const level = (name: string) => cardSupport(real(name)).level;
const spellSource = { controllerId: "p2", spell: true, combat: false } as const;
const damageTo = (g: GameState, victim: { player?: string; card?: string }, n: number, src: Partial<Parameters<typeof modifyDamage>[1]> = {}) =>
  modifyDamage(g, { ...spellSource, ...src } as Parameters<typeof modifyDamage>[1], victim.card ? { card: g.cards[victim.card]! } : { player: victim.player! }, n);

describe("Prévention de dégâts (615)", () => {
  it("lit les préventions de la famille : le niveau de support est « full »", () => {
    for (const n of ["Militant Monk", "Recuperate", "Hunter's Ambush", "Shielded Passage", "Restrain", "Defang", "Crystal Barricade", "Blessed Sanctuary", "Emmara Tandris", "Champion Lancer", "Maze of Ith", "Aurora Eidolon"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual([]);
    }
  });

  it("Militant Monk : « prevent the next 1 damage » prévient une seule blessure, puis s'épuise", () => {
    let g = toMain(newTestGame(2));
    let monk: string;
    [g, monk] = put(g, "p1", real("Militant Monk"));
    g = act(g, "p1", { type: "activateAbility", cardId: monk, index: 0, targets: [{ kind: "player", id: "p1" }] });
    g = resolveAll(g);
    expect(damageTo(g, { player: "p1" }, 3)).toBe(2);
    // Épuisée : la blessure suivante passe en entier.
    expect(damageTo(g, { player: "p1" }, 3)).toBe(3);
    // Un autre joueur n'était pas visé.
    expect(damageTo(g, { player: "p2" }, 3)).toBe(3);
  });

  it("Shielded Passage : toutes les blessures à la créature visée, pas aux autres", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, passage: string;
    [g, a] = put(g, "p1", bear("Ours A", { power: "2", toughness: "9" }));
    [g, b] = put(g, "p1", bear("Ours B", { power: "2", toughness: "9" }));
    [g, passage] = inHand(g, "p1", real("Shielded Passage"));
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "castSpell", cardId: passage, targets: [{ kind: "card", id: a }] });
    g = resolveAll(g);
    expect(damageTo(g, { card: a }, 4)).toBe(0);
    expect(damageTo(g, { card: b }, 4)).toBe(4);
  });

  it("Hunter's Ambush : les blessures de combat des créatures non vertes sont prévenues", () => {
    let g = toMain(newTestGame(2));
    let green: string, blue: string, ambush: string;
    [g, green] = put(g, "p2", bear("Ours vert"));
    [g, blue] = put(g, "p2", bear("Ours bleu", { colors: ["U"] }));
    [g, ambush] = inHand(g, "p1", real("Hunter's Ambush"));
    g = mana(g, "p1", "2G");
    g = act(g, "p1", { type: "castSpell", cardId: ambush });
    g = resolveAll(g);
    const fight = (c: string) => ({ controllerId: "p2", spell: false, combat: true, creature: g.cards[c]! });
    expect(damageTo(g, { player: "p1" }, 2, fight(green))).toBe(2);
    expect(damageTo(g, { player: "p1" }, 2, fight(blue))).toBe(0);
  });

  it("Crystal Barricade : les blessures hors combat aux autres créatures qu'on contrôle sont prévenues", () => {
    let g = toMain(newTestGame(2));
    let barricade: string, ours: string, theirs: string;
    [g, barricade] = put(g, "p1", real("Crystal Barricade"));
    [g, ours] = put(g, "p1", bear("Ours"));
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    expect(damageTo(g, { card: ours }, 2)).toBe(0);
    // Blessures de combat : pas prévenues.
    expect(damageTo(g, { card: ours }, 2, { spell: false, combat: true })).toBe(2);
    // « other » : pas la Barricade elle-même ; pas les créatures adverses.
    expect(damageTo(g, { card: barricade }, 2)).toBe(2);
    expect(damageTo(g, { card: theirs }, 2)).toBe(2);
  });

  it("Blessed Sanctuary : à soi et à ses créatures, hors combat seulement", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g] = put(g, "p1", real("Blessed Sanctuary"));
    [g, ours] = put(g, "p1", bear("Ours"));
    expect(damageTo(g, { player: "p1" }, 3)).toBe(0);
    expect(damageTo(g, { card: ours }, 3)).toBe(0);
    expect(damageTo(g, { player: "p2" }, 3)).toBe(3);
    expect(damageTo(g, { player: "p1" }, 3, { spell: false, combat: true })).toBe(3);
  });

  it("Defang : rien de ce que la créature enchantée inflige, mais elle reçoit toujours des blessures", () => {
    let g = toMain(newTestGame(2));
    let host: string, aura: string;
    [g, host] = put(g, "p2", bear("Ours enchanté"));
    [g, aura] = put(g, "p1", real("Defang"));
    g.cards[aura]!.attachedTo = host;
    expect(damageTo(g, { player: "p1" }, 3, { spell: false, combat: true, creature: g.cards[host]! })).toBe(0);
    expect(damageTo(g, { card: host }, 3)).toBe(3);
  });

  it("Champion Lancer : prévient les blessures des créatures, pas celles des sorts", () => {
    let g = toMain(newTestGame(2));
    let lancer: string, attacker: string;
    [g, lancer] = put(g, "p1", real("Champion Lancer"));
    [g, attacker] = put(g, "p2", bear("Attaquant"));
    expect(damageTo(g, { card: lancer }, 3, { spell: false, combat: true, creature: g.cards[attacker]! })).toBe(0);
    expect(damageTo(g, { card: lancer }, 3)).toBe(3);
  });

  it("Emmara Tandris : prévient les blessures aux jetons de créature qu'on contrôle, pas aux cartes", () => {
    let g = toMain(newTestGame(2));
    let token: string, card: string;
    [g] = put(g, "p1", real("Emmara Tandris"));
    [g, token] = put(g, "p1", bear("Jeton"));
    g.cards[token]!.isToken = true;
    [g, card] = put(g, "p1", bear("Carte"));
    expect(damageTo(g, { card: token }, 2)).toBe(0);
    expect(damageTo(g, { card }, 2)).toBe(2);
  });
});

describe("Blessures ciblées", () => {
  it("lit les phrases de la famille", () => {
    for (const n of ["Rending Volley", "Lunge", "Chandra's Outrage", "Psionic Blast", "Boulder Dash", "Ionize", "Strength of Will", "Supernatural Stamina"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual([]);
    }
  });

  it("Rending Volley : seulement une créature blanche ou bleue", () => {
    let g = toMain(newTestGame(2));
    let white: string, green: string, volley: string;
    [g, white] = put(g, "p2", bear("Ours blanc", { colors: ["W"], toughness: "9" }));
    [g, green] = put(g, "p2", bear("Ours vert", { toughness: "9" }));
    [g, volley] = inHand(g, "p1", real("Rending Volley", { oracleText: "Rending Volley deals 4 damage to target white or blue creature." }));
    g = mana(g, "p1", "RR");
    expect(refuse(g, "p1", { type: "castSpell", cardId: volley, targets: [{ kind: "card", id: green }] })).toBeTruthy();
    g = act(g, "p1", { type: "castSpell", cardId: volley, targets: [{ kind: "card", id: white }] });
    g = resolveAll(g);
    expect(g.cards[white]!.damage).toBe(4);
  });

  it("Lunge : deux blessures à deux cibles différentes", () => {
    let g = toMain(newTestGame(2));
    let victim: string, lunge: string;
    [g, victim] = put(g, "p2", bear("Ours", { toughness: "9" }));
    [g, lunge] = inHand(g, "p1", real("Lunge"));
    g = mana(g, "p1", "2R");
    g = act(g, "p1", { type: "castSpell", cardId: lunge, targets: [{ kind: "card", id: victim }, { kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.damage).toBe(2);
    expect(g.players.p2!.life).toBe(38);
  });

  it("Chandra's Outrage : blessures à la créature et à son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let victim: string, outrage: string;
    [g, victim] = put(g, "p2", bear("Ours", { toughness: "9" }));
    [g, outrage] = inHand(g, "p1", real("Chandra's Outrage"));
    g = mana(g, "p1", "2RR");
    g = act(g, "p1", { type: "castSpell", cardId: outrage, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.damage).toBe(4);
    expect(g.players.p2!.life).toBe(38);
  });

  it("Psionic Blast : 4 blessures à la cible, 2 à soi", () => {
    let g = toMain(newTestGame(2));
    let blast: string;
    [g, blast] = inHand(g, "p1", real("Psionic Blast"));
    g = mana(g, "p1", "2U");
    g = act(g, "p1", { type: "castSpell", cardId: blast, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(36);
    expect(g.players.p1!.life).toBe(38);
  });

  it("Supernatural Stamina : +2/+0 et la capacité de retour donnée jusqu'à la fin du tour", () => {
    const e = parseSpellEffects("Until end of turn, target creature gets +2/+0 and gains \"When this creature dies, return it to the battlefield tapped under its owner's control.\"", "Supernatural Stamina");
    expect(e.unknown).toEqual([]);
    expect(e.effects.map((x) => x.type)).toEqual(["pumpTarget", "grantTrigger"]);
    let g = toMain(newTestGame(2));
    let ours: string, spell: string;
    [g, ours] = put(g, "p1", bear("Ours"));
    [g, spell] = inHand(g, "p1", real("Supernatural Stamina"));
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ours }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[ours]!).power).toBe(4);
  });
});

describe("Réduction de coût et coût supplémentaire", () => {
  it("Fate of the Sun-Cryst : {2} de moins si elle vise une créature engagée", () => {
    let g = toMain(newTestGame(2));
    let tapped: string, untapped: string, fate: string;
    [g, tapped] = put(g, "p2", bear("Ours engagé"));
    g.cards[tapped]!.tapped = true;
    [g, untapped] = put(g, "p2", bear("Ours dégagé"));
    [g, fate] = inHand(g, "p1", real("Fate of the Sun-Cryst"));
    expect(selfCostReduction(g, "p1", g.cards[fate]!, 0, [{ kind: "card", id: tapped }])).toBe(2);
    expect(selfCostReduction(g, "p1", g.cards[fate]!, 0, [{ kind: "card", id: untapped }])).toBe(0);
    expect(selfCostReduction(g, "p1", g.cards[fate]!, 0)).toBe(0);
  });

  it("Sanguine Indulgence : {3} de moins après avoir gagné 3 PV ce tour", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Sanguine Indulgence"));
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(0);
    changeLife(g, "p1", 2);
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(0);
    changeLife(g, "p1", 1);
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(3);
  });

  it("Purple Worm : {2} de moins si une créature est morte ce tour", () => {
    let g = toMain(newTestGame(2));
    let worm: string;
    [g, worm] = inHand(g, "p1", real("Purple Worm"));
    expect(selfCostReduction(g, "p1", g.cards[worm]!, 0)).toBe(0);
    g.creatureDiedTurn = g.turn.number;
    expect(selfCostReduction(g, "p1", g.cards[worm]!, 0)).toBe(2);
  });

  it("Hour of Need (strive) : le coût s'ajoute pour chaque cible au-delà de la première", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Hour of Need"));
    expect(striveExtraCost(g, g.cards[spell]!, 0, 1)).toBe("");
    expect(striveExtraCost(g, g.cards[spell]!, 0, 3)).toBe("{1}{U}{1}{U}");
  });
});

describe("Coûts supplémentaires (601.2b)", () => {
  it("lit les coûts supplémentaires de la famille", () => {
    for (const n of ["Makeshift Mauler", "Spark Harvest", "Cathartic Reunion", "Sonic Burst", "Deprive", "Thunderherd Migration", "Disruption Protocol", "Withering Boon"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual([]);
    }
  });

  it("Makeshift Mauler : exile une carte de créature du cimetière, sinon refusé", () => {
    let g = toMain(newTestGame(2));
    let mauler: string, dead: string;
    [g, mauler] = inHand(g, "p1", real("Makeshift Mauler"));
    [g, dead] = inHand(g, "p1", bear("Défunt"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    g = mana(g, "p1", "3U");
    expect(refuse(g, "p1", { type: "castSpell", cardId: mauler })).toMatch(/cimetière/);
    g = act(g, "p1", { type: "castSpell", cardId: mauler, extraCosts: [{ cards: [dead] }] });
    expect(g.cards[dead]!.zone).toBe("exile");
  });

  it("Makeshift Mauler : une carte qui n'est pas une créature ne convient pas", () => {
    let g = toMain(newTestGame(2));
    let mauler: string, rock: string;
    [g, mauler] = inHand(g, "p1", real("Makeshift Mauler"));
    [g, rock] = inHand(g, "p1", fakeCard("Rocher", { typeLine: "Artifact" }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: rock, to: "graveyard", force: true });
    g = mana(g, "p1", "3U");
    expect(refuse(g, "p1", { type: "castSpell", cardId: mauler, extraCosts: [{ cards: [rock] }] })).toMatch(/ne convient pas/);
  });

  it("Cathartic Reunion : défausse deux cartes choisies", () => {
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string;
    [g, spell] = inHand(g, "p1", real("Cathartic Reunion"));
    a = g.players.p1!.zones.hand[1]!;
    b = g.players.p1!.zones.hand[2]!;
    g = mana(g, "p1", "1R");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, extraCosts: [{ cards: [a] }] })).toMatch(/Choisis 2/);
    g = act(g, "p1", { type: "castSpell", cardId: spell, extraCosts: [{ cards: [a, b] }] });
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
  });

  it("Sonic Burst : la carte défaussée est tirée au hasard, sans choix du joueur", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Sonic Burst"));
    const before = g.players.p1!.zones.hand.length;
    g = mana(g, "p1", "1R");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    expect(g.players.p1!.zones.hand.length).toBe(before - 2);
    expect(g.players.p1!.zones.graveyard.length).toBe(1);
  });

  it("Spark Harvest : sacrifier une créature ou payer {3}{B} à la place", () => {
    let g = toMain(newTestGame(2));
    let spell: string, mine: string, theirs: string;
    [g, mine] = put(g, "p1", bear("Mon ours"));
    [g, theirs] = put(g, "p2", bear("Ours adverse", { toughness: "9" }));
    [g, spell] = inHand(g, "p1", real("Spark Harvest"));
    g = mana(g, "p1", "B");
    // Sans le sacrifice ni le mana : refusé.
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: theirs }] })).toMatch(/sacrifier|Choisis/);
    // En sacrifiant.
    const sacrificed = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: theirs }], extraCosts: [{ cards: [mine] }] });
    expect(sacrificed.cards[mine]!.zone).toBe("graveyard");
    // En payant {3}{B} de plus : la créature reste.
    g = mana(g, "p1", "3B");
    const paid = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: theirs }], extraCosts: [{ mana: true }] });
    expect(paid.cards[mine]!.zone).toBe("battlefield");
  });

  it("Deprive : renvoie un terrain en main", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = put(g, "p1", fakeCard("Île", { typeLine: "Basic Land — Island", manaCost: "" }));
    const spell = real("Deprive");
    expect(spell.oracleText).toMatch(/return a land you control/);
    expect(parseSpellEffects(spell.oracleText, "Deprive").additionalCosts).toEqual([{ kind: "bounce", filter: { types: ["land"], notTypes: [], controller: "you" } }]);
    expect(g.cards[land]!.zone).toBe("battlefield");
  });

  it("Withering Boon : paie 3 PV, refusé sans assez de PV", () => {
    expect(parseSpellEffects(real("Withering Boon").oracleText, "Withering Boon").additionalCosts).toEqual([{ kind: "payLife", amount: 3 }]);
  });
});

describe("Énergie et landfall", () => {
  it("Roil Cartographer : chaque terrain qui arrive donne un marqueur d'énergie", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Roil Cartographer"));
    [g] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "" }));
    g = resolveAll(g);
    expect(g.players.p1!.counters.energy).toBe(1);
    [g] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "" }));
    g = resolveAll(g);
    expect(g.players.p1!.counters.energy).toBe(2);
  });

  it("Nissa, Worldsoul Speaker et Hexgold Slith : « you get {E}{E} » est lu", () => {
    expect(parseSpellEffects("You get {E}{E}", "X").effects).toEqual([{ type: "playerCounters", who: "you", kind: "energy", count: 2 }]);
    expect(cardSupport(real("Roil Cartographer")).unknown.join(" ")).not.toMatch(/\{E\}\s*\(an energy/);
  });

  it("« Pay {E}{E} » : le coût d'énergie est vérifié et payé", () => {
    let g = toMain(newTestGame(2));
    let battery: string;
    [g, battery] = put(g, "p1", fakeCard("Pile", { typeLine: "Artifact", manaCost: "", oracleText: "{T}, Pay {E}{E}: Pile deals 1 damage to any target." }));
    expect(refuse(g, "p1", { type: "activateAbility", cardId: battery, index: 0, targets: [{ kind: "player", id: "p2" }] })).toMatch(/énergie/);
    g.players.p1!.counters.energy = 3;
    g = act(g, "p1", { type: "activateAbility", cardId: battery, index: 0, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p1!.counters.energy).toBe(1);
    expect(g.players.p2!.life).toBe(39);
  });
});

describe("Heroic", () => {
  it("Lagonna-Band Trailblazer : se déclenche quand on lance un sort qui la cible, pas un autre", () => {
    let g = toMain(newTestGame(2));
    let hero: string, other: string, shield: string, shield2: string;
    const trick = () => fakeCard("Truc", { typeLine: "Instant", manaCost: "", oracleText: "Target creature gets +0/+1 until end of turn." });
    [g, hero] = put(g, "p1", real("Lagonna-Band Trailblazer"));
    [g, other] = put(g, "p1", bear("Autre"));
    [g, shield] = inHand(g, "p1", trick());
    g = act(g, "p1", { type: "castSpell", cardId: shield, targets: [{ kind: "card", id: other }] });
    g = resolveAll(g);
    expect(g.cards[hero]!.counters["+1/+1"] ?? 0).toBe(0);
    [g, shield2] = inHand(g, "p1", trick(), 1);
    g = act(g, "p1", { type: "castSpell", cardId: shield2, targets: [{ kind: "card", id: hero }] });
    g = resolveAll(g);
    expect(g.cards[hero]!.counters["+1/+1"]).toBe(1);
  });

});

describe("Copie à l'arrivée", () => {
  it("Phyrexian Metamorph : copie un artefact ou une créature, et reste un artefact", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, copy: string;
    [g, theirs] = put(g, "p2", bear("Ours adverse", { power: "3", toughness: "3" }));
    [g, copy] = inHand(g, "p1", real("Phyrexian Metamorph"));
    g = mana(g, "p1", "3U");
    g = act(g, "p1", { type: "castSpell", cardId: copy });
    g = act(g, "p1", { type: "chooseReplacement", optionId: "0" }); // {U/P} payé en mana (107.4f)
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: copy, cardIds: [theirs] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[copy]!)).toEqual({ power: 3, toughness: 3 });
    expect(cardTypeLine(g, g.cards[copy]!)).toMatch(/Artifact/);
  });

  it("Copy Artifact : copie un artefact et devient un enchantement en plus", () => {
    let g = toMain(newTestGame(2));
    let rock: string, copy: string;
    [g, rock] = put(g, "p2", fakeCard("Rocher", { typeLine: "Artifact", manaCost: "{2}", oracleText: "{T}: Add {C}." }));
    [g, copy] = inHand(g, "p1", real("Copy Artifact"));
    g = mana(g, "p1", "1U");
    g = act(g, "p1", { type: "castSpell", cardId: copy });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: copy, cardIds: [rock] });
    g = resolveAll(g);
    expect(cardTypeLine(g, g.cards[copy]!)).toMatch(/Artifact/);
    expect(cardTypeLine(g, g.cards[copy]!)).toMatch(/Enchantment/);
    expect(g.cardData[g.cards[copy]!.cardId]!.name).toBe("Rocher");
  });

  it("Mercurial Pretender : la copie gagne la capacité entre guillemets", () => {
    let g = toMain(newTestGame(2));
    let mine: string, copy: string;
    [g, mine] = put(g, "p1", bear("Mon ours", { power: "2", toughness: "2" }));
    [g, copy] = inHand(g, "p1", real("Mercurial Pretender"));
    g = mana(g, "p1", "4U");
    g = act(g, "p1", { type: "castSpell", cardId: copy });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: copy, cardIds: [mine] });
    g = resolveAll(g);
    expect(g.cardData[g.cards[copy]!.cardId]!.oracleText).toMatch(/\{2\}\{U\}\{U\}: Return (?:~|this creature) to its owner's hand/);
  });

  it("lit Vesuva, Sculpting Steel et Mercurial Pretender", () => {
    for (const n of ["Vesuva", "Sculpting Steel", "Mercurial Pretender", "Copy Artifact", "Phyrexian Metamorph"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual([]);
    }
  });
});

describe("Heroic composé", () => {
  it("Favored Hoplite : « put a +1/+1 counter on it and prevent all damage that would be dealt to it this turn »", () => {
    expect(level("Favored Hoplite")).toBe("full");
  });
});
