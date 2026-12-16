import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { chooseBotAction } from "../src/bot.js";
import { currentTypeLine } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, inLibrary, mana, pending, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./child-of-alara-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

const COLOR: Record<string, string> = { W: "W", U: "U", B: "B", R: "R", G: "G" };

/** Une carte du deck Child of Alara, avec son texte Oracle exact (fichier généré par `scripts/deck-oracle.mts --gaps`). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  const cost = c.manaCost ?? "";
  const colors = [...new Set((cost.match(/[WUBRG]/g) ?? []).map((x) => COLOR[x]!))];
  const mv = (cost.match(/\{(\d+)\}/g) ?? []).reduce((n, x) => n + parseInt(x.slice(1), 10), 0) + (cost.match(/\{[WUBRGC]\}/g) ?? []).length;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: cost, manaValue: mv, colors, ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
}

const field = (g: GameState, p: string, name: string) => g.players[p]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);
/** Résout la pile, en s'arrêtant sur un regard en attente. */
function settle(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.scry && !g.cards[id]!.scry!.done)) break;
    const before = g.stack.length;
    g = resolveAll(g, 1);
    if (g.stack.length === before && (g.replacementChoice || pending(g))) break;
  }
  return g;
}
const zoneOf = (g: GameState, id: string) => g.cards[id]?.zone;
const named = (g: GameState, p: string, zone: "hand" | "exile" | "graveyard" | "library", name: string) => g.players[p]!.zones[zone].filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Deck Child of Alara : support", () => {
  it("les 11 cartes autrefois non gérées sont lues entièrement", () => {
    const cards = deck as OracleCard[];
    expect(cards.length).toBe(11);
    for (const c of cards) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Enlightened Tutor, Mystical Tutor : chercher un des deux types, puis le mettre au-dessus", () => {
  it("Mystical Tutor ne propose que les éphémères et rituels, et met la carte choisie au-dessus", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Mystical Tutor"));
    let sorcery: string;
    [g, sorcery] = inLibrary(g, "p1", fakeCard("Rituel rare", { typeLine: "Sorcery" }), 30);
    [g] = inLibrary(g, "p1", creature("Ours", 2, 2), 31);
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    const choice = g.cards[pending(g)!]!.cardChoice!;
    expect(choice.options).toContain(sorcery);
    expect(choice.options.every((id) => /\b(Instant|Sorcery)\b/.test(currentTypeLine(g, g.cards[id]!)))).toBe(true);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [sorcery] }));
    const top = g.players.p1!.zones.library[0]!;
    expect(g.cardData[g.cards[top]!.cardId]!.name).toBe("Rituel rare");
  });
});

describe("Enlightened Tutor : la carte trouvée est révélée à tous (#760)", () => {
  it("la carte choisie est montrée aux adversaires et nommée dans le journal", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Enlightened Tutor"));
    let relic: string;
    [g, relic] = inLibrary(g, "p1", fakeCard("Relique", { typeLine: "Artifact" }), 30);
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [relic] }));
    expect(g.players.p1!.zones.library[0]).toBe(relic);
    expect(g.reveal?.to).toEqual(expect.arrayContaining(["p1", "p2"]));
    expect(g.reveal?.cards.map((c) => c.cardId)).toEqual([g.cards[relic]!.cardId]);
    expect(g.log.some((l) => /révèle Relique/.test(l.message))).toBe(true);
  });
});

describe("Force of Will : 1 PV et une carte bleue exilée à la place du coût de mana", () => {
  it("contrecarre un sort sans mana, en payant 1 PV et en exilant une carte bleue", () => {
    let g = toMain(newTestGame(2));
    let bolt: string;
    [g, bolt] = inHand(g, "p1", fakeCard("Sortilège", { typeLine: "Sorcery", oracleText: "You gain 5 life." }));
    let fow: string;
    [g, fow] = inHand(g, "p2", real("Force of Will"), 0);
    let blue: string;
    [g, blue] = inHand(g, "p2", fakeCard("Carte bleue", { typeLine: "Instant", colors: ["U"], manaCost: "{U}" }), 1);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: bolt });
    g = act(g, "p1", { type: "passPriority" });
    const life = g.players.p2!.life;
    expect(refuse(g, "p2", { type: "castSpell", cardId: fow, targets: [{ kind: "card", id: bolt }], alternative: true })).toMatch(/bleue/);
    g = act(g, "p2", { type: "castSpell", cardId: fow, targets: [{ kind: "card", id: bolt }], alternative: true, evokeExile: blue });
    expect(g.players.p2!.life).toBe(life - 1);
    expect(zoneOf(g, blue)).toBe("exile");
    g = resolveAll(g);
    expect(zoneOf(g, bolt)).toBe("graveyard");
  });
});

describe("Mana Drain : du mana incolore à la prochaine phase principale", () => {
  it("ajoute {C} égal à la valeur de mana du sort contrecarré au début de la phase principale suivante du lanceur", () => {
    let g = toMain(newTestGame(2));
    let big: string;
    [g, big] = inHand(g, "p1", fakeCard("Gros sort", { typeLine: "Sorcery", manaCost: "{4}", manaValue: 4, oracleText: "You gain 5 life." }));
    let drain: string;
    [g, drain] = inHand(g, "p2", real("Mana Drain"));
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "castSpell", cardId: big });
    g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "UU");
    g = act(g, "p2", { type: "castSpell", cardId: drain, targets: [{ kind: "card", id: big }] });
    g = resolveAll(g);
    expect(zoneOf(g, big)).toBe("graveyard");
    expect(g.delayedTriggers?.some((d) => d.step === "main" && d.controllerId === "p2")).toBe(true);
    // Fin du tour de p1 : la phase principale suivante de p2 est la première de son tour.
    g = endTurn(g, "p1");
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = g.stack.length > 0 ? resolveAll(g) : act(g, "p2", { type: "nextStep" });
    g = resolveAll(g);
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.players.p2!.manaPool.C).toBe(4);
    expect(g.delayedTriggers?.some((d) => d.step === "main") ?? false).toBe(false);
  });
});

describe("Forbidden Orchard : un Esprit pour l'adversaire ciblé quand on l'engage pour du mana", () => {
  it("engager le terrain pour du mana crée un jeton Esprit 1/1 chez l'adversaire", () => {
    let g = toMain(newTestGame(2));
    let orchard: string;
    [g, orchard] = put(g, "p1", real("Forbidden Orchard"));
    g = act(g, "p1", { type: "tapForMana", cardId: orchard, choice: 0 });
    if (g.stack.some((id) => g.cards[id]!.ability?.needsTargets)) {
      const ab = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
      g = act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "player", id: "p2" }] });
    }
    g = resolveAll(g);
    expect(field(g, "p2", "Spirit").length + field(g, "p2", "Esprit").length).toBe(1);
    expect(field(g, "p1", "Spirit").length).toBe(0);
  });
});

describe("Archon of Cruelty : sacrifice, défausse et perte de vie, puis pioche et gain", () => {
  it("à l'arrivée, l'adversaire sacrifie, défausse et perd 3 PV ; on pioche et on gagne 3 PV", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p2", creature("Ours adverse", 2, 2));
    let archon: string;
    [g, archon] = inHand(g, "p1", real("Archon of Cruelty"));
    g = mana(g, "p1", "BBBBBBBB");
    const lifes = [g.players.p1!.life, g.players.p2!.life];
    const hands = [g.players.p1!.zones.hand.length, g.players.p2!.zones.hand.length];
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: archon }));
    const ab = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    if (ab) g = act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "player", id: "p2" }] });
    for (let i = 0; i < 6; i++) {
      g = resolveAll(g);
      const p = pending(g);
      if (!p) break;
      const choice = g.cards[p]!.cardChoice!;
      g = act(g, choice.playerId ?? "p1", { type: "chooseCards", cardId: p, cardIds: choice.options.slice(0, choice.min) });
    }
    expect(field(g, "p2", "Ours adverse").length).toBe(0);
    expect(g.players.p2!.life).toBe(lifes[1]! - 3);
    expect(g.players.p1!.life).toBe(lifes[0]! + 3);
    expect(g.players.p2!.zones.hand.length).toBe(hands[1]! - 1);
    expect(g.players.p1!.zones.hand.length).toBe(hands[0]! - 1 + 1);
  });
});

describe("Thassa's Oracle : regard de X cartes, une au plus au-dessus, victoire si X couvre la bibliothèque", () => {
  it("garde une carte au-dessus, met les autres dessous et ne gagne pas avec une grande bibliothèque", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", fakeCard("Sphinx bleu", { typeLine: "Creature — Sphinx", manaCost: "{U}{U}", manaValue: 2, colors: ["U"], power: "1", toughness: "1" }));
    let oracle: string;
    [g, oracle] = inHand(g, "p1", real("Thassa's Oracle", { power: "1", toughness: "3" }));
    g = mana(g, "p1", "UU");
    g = settle(act(g, "p1", { type: "castSpell", cardId: oracle }));
    // Dévotion au bleu : 2 (Sphinx) + 2 (Oracle) = 4 cartes regardées.
    const scrying = g.stack.find((id) => g.cards[id]!.scry && !g.cards[id]!.scry!.done)!;
    expect(g.cards[scrying]!.scry).toMatchObject({ count: 4, keepOne: true });
    const looked = g.players.p1!.zones.library.slice(0, 4);
    expect(refuse(g, "p1", { type: "scry", cardId: scrying, top: looked.slice(0, 2), bottom: looked.slice(2) })).toMatch(/Une seule carte/);
    g = act(g, "p1", { type: "scry", cardId: scrying, top: [looked[2]!], bottom: [looked[0]!, looked[1]!, looked[3]!] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.library[0]).toBe(looked[2]);
    expect(new Set(g.players.p1!.zones.library.slice(-3))).toEqual(new Set([looked[0], looked[1], looked[3]]));
    expect(g.players.p2!.hasConceded ?? false).toBe(false);
  });

  it("gagne la partie quand X est au moins égal au nombre de cartes de la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    const lib = g.players.p1!.zones.library;
    for (const id of lib.splice(2)) {
      g.cards[id]!.zone = "exile";
      g.players.p1!.zones.exile.push(id);
    }
    let oracle: string;
    [g, oracle] = inHand(g, "p1", real("Thassa's Oracle", { power: "1", toughness: "3" }));
    g = mana(g, "p1", "UU");
    g = settle(act(g, "p1", { type: "castSpell", cardId: oracle }));
    const scrying = g.stack.find((id) => g.cards[id]!.scry && !g.cards[id]!.scry!.done)!;
    const looked = g.players.p1!.zones.library.slice(0, 2);
    g = resolveAll(act(g, "p1", { type: "scry", cardId: scrying, top: [], bottom: looked }));
    expect(g.players.p2!.hasConceded).toBe(true);
    // #389 : une seule annonce de victoire, en dernière ligne du journal (pas de « Alice gagne la partie. » en plus).
    expect(g.log.filter((e) => /gagne la partie/.test(e.message)).length).toBe(1);
    expect(g.log.at(-1)!.message).toMatch(/^Alice gagne la partie grâce à Thassa's Oracle/);
  });

  it("le bot garde au plus une carte au-dessus", () => {
    let g = toMain(newTestGame(2));
    let oracle: string;
    [g, oracle] = inHand(g, "p1", real("Thassa's Oracle", { power: "1", toughness: "3" }));
    g = mana(g, "p1", "UU");
    g = settle(act(g, "p1", { type: "castSpell", cardId: oracle }));
    const action = chooseBotAction(g, "p1");
    expect(action?.type).toBe("scry");
    if (action?.type === "scry") expect(action.top.length).toBeLessThanOrEqual(1);
  });
});

describe("Animate Dead : Aura sur une carte de créature d'un cimetière", () => {
  it("ramène la créature sous notre contrôle, lui donne -1/-0, et la fait sacrifier quand l'Aura part", () => {
    let g = toMain(newTestGame(2));
    let dead: string;
    [g, dead] = inHand(g, "p2", creature("Géant mort", 5, 5));
    g = act(g, "p2", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    let aura: string;
    [g, aura] = inHand(g, "p1", real("Animate Dead"));
    g = mana(g, "p1", "BB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: aura })).toMatch(/enchante/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: dead }] }));
    expect(zoneOf(g, dead)).toBe("battlefield");
    expect(g.cards[dead]!.controllerId).toBe("p1");
    expect(g.cards[aura]!.attachedTo).toBe(dead);
    expect(zoneOf(g, aura)).toBe("battlefield");
    expect(creatureStats(g, g.cards[dead]!)).toMatchObject({ power: 4, toughness: 5 });
    // L'Aura part : la créature est sacrifiée.
    g = act(g, "p1", { type: "moveCard", cardId: aura, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(zoneOf(g, dead)).toBe("graveyard");
  });

  it("l'Aura va au cimetière si la carte visée quitte le cimetière avant la capacité", () => {
    let g = toMain(newTestGame(2));
    let dead: string;
    [g, dead] = inHand(g, "p1", creature("Ours mort", 2, 2));
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    let aura: string;
    [g, aura] = inHand(g, "p1", real("Animate Dead"));
    g = mana(g, "p1", "BB");
    g = act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: dead }] });
    // L'Aura se résout ; sa capacité d'arrivée attend sur la pile.
    for (let i = 0; i < 4 && zoneOf(g, aura) === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(zoneOf(g, aura)).toBe("battlefield");
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "exile", force: true });
    g = resolveAll(g);
    expect(zoneOf(g, aura)).toBe("graveyard");
    expect(zoneOf(g, dead)).toBe("exile");
  });
});

describe("Necromancy : devient une Aura et ramène une créature de n'importe quel cimetière", () => {
  it("met la créature ciblée sur le champ de bataille, devient une Aura attachée, et la fait sacrifier en partant", () => {
    let g = toMain(newTestGame(2));
    let dead: string;
    [g, dead] = inHand(g, "p2", creature("Dragon mort", 6, 6));
    g = act(g, "p2", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    let necro: string;
    [g, necro] = inHand(g, "p1", real("Necromancy"));
    g = mana(g, "p1", "BBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: necro }));
    const ab = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    if (ab) g = act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: dead }] });
    g = resolveAll(g);
    expect(zoneOf(g, dead)).toBe("battlefield");
    expect(g.cards[dead]!.controllerId).toBe("p1");
    expect(g.cards[necro]!.attachedTo).toBe(dead);
    expect(currentTypeLine(g, g.cards[necro]!)).toMatch(/\bAura\b/);
    // La créature meurt : Necromancy (une Aura) va au cimetière.
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(zoneOf(g, necro)).toBe("graveyard");
  });
});

describe("Demonic Consultation : nommer une carte, exiler six cartes, révéler jusqu'au nom", () => {
  it("met la carte nommée en main et exile les autres cartes révélées", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Demonic Consultation"));
    let wanted: string;
    [g, wanted] = inLibrary(g, "p1", fakeCard("Carte voulue", { typeLine: "Sorcery" }), 9);
    const before = g.players.p1!.zones.library.length;
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    const choice = g.cards[pending(g)!]!.cardChoice!;
    expect(choice.options).toContain("choix:Carte voulue");
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:Carte voulue"] }));
    expect(zoneOf(g, wanted)).toBe("hand");
    expect(g.players.p1!.zones.library.length).toBe(before - 10);
    expect(g.players.p1!.zones.exile.length).toBe(9);
  });

  it("exile toute la bibliothèque si le nom n'y est pas", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Demonic Consultation"));
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:Demonic Consultation"] }));
    expect(g.players.p1!.zones.library.length).toBe(0);
  });
});

describe("Tainted Pact : exiler une à une jusqu'à garder une carte ou exiler deux fois le même nom", () => {
  it("le joueur refuse deux cartes puis garde la troisième", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Tainted Pact"));
    const top3 = g.players.p1!.zones.library.slice(0, 3);
    g = mana(g, "p1", "BB");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    for (const answer of ["no", "no", "yes"]) {
      expect(g.replacementChoice?.playerId).toBe("p1");
      g = act(g, "p1", { type: "chooseReplacement", optionId: answer });
      g = resolveAll(g);
    }
    expect(zoneOf(g, top3[0]!)).toBe("exile");
    expect(zoneOf(g, top3[1]!)).toBe("exile");
    expect(zoneOf(g, top3[2]!)).toBe("hand");
  });

  it("s'arrête au deuxième exemplaire d'un même nom", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Tainted Pact"));
    [g] = inLibrary(g, "p1", fakeCard("Jumeau", { typeLine: "Sorcery" }), 0);
    [g] = inLibrary(g, "p1", fakeCard("Jumeau", { typeLine: "Sorcery" }), 1);
    const third = g.players.p1!.zones.library[2]!;
    g = mana(g, "p1", "BB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "no" }));
    expect(g.replacementChoice).toBeUndefined();
    expect(named(g, "p1", "exile", "Jumeau").length).toBe(2);
    expect(zoneOf(g, third)).toBe("library");
    expect(named(g, "p1", "hand", "Jumeau").length).toBe(0);
  });
});
