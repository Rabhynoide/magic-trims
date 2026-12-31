import { describe, expect, it } from "vitest";
import { stackDecision } from "../src/bot.js";
import { legalActions } from "../src/ia/coups.js";
import { peutPayerMana } from "../src/reducer-mots-cles-cout.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, named, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

// Défauts du benchmark du 2026-12-31 (#1235, #1237, #1238, #1239), sur les textes Oracle exacts.

const ANIKTHEA = fakeCard("Anikthea, Hand of Erebos", {
  typeLine: "Legendary Enchantment Creature — Demigod", power: "4", toughness: "4", colors: ["W", "B", "G"],
  oracleText: "Menace\nOther enchantment creatures you control have menace.\nWhenever Anikthea enters or attacks, exile up to one target non-Aura enchantment card from your graveyard. Create a token that's a copy of that card, except it's a 3/3 black Zombie creature in addition to its other types.",
});
const ENCHANTEMENT = fakeCard("Honor of the Pure", { typeLine: "Enchantment", oracleText: "White creatures you control get +1/+1.", colors: ["W"], manaCost: "{1}{W}", manaValue: 2 });
const NEMESIS = fakeCard("Nemesis Trap", {
  typeLine: "Instant — Trap", colors: ["B"], manaCost: "{4}{B}{B}", manaValue: 6,
  oracleText: "If a white creature is attacking, you may pay {B}{B} rather than pay this spell's mana cost.\nExile target attacking creature. Create a token that's a copy of that creature. Exile it at the beginning of the next end step.",
});
const MORDOR = fakeCard("Mordor on the March", {
  typeLine: "Sorcery", colors: ["B", "R"], manaCost: "{3}{B}{R}", manaValue: 5,
  oracleText: "Exile a creature card from your graveyard. Create a token that's a copy of it. It gains haste until end of turn. Exile it at the beginning of the next end step.\nStorm (When you cast this spell, copy it for each spell cast before it this turn.)",
});
const SIGNET = fakeCard("Boros Signet", { typeLine: "Artifact", oracleText: "{1}, {T}: Add {R}{W}.", manaCost: "{2}", manaValue: 2 });
const PLAINE = fakeCard("Plains", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)" });
const KILLER_SERVICE = fakeCard("Killer Service", {
  typeLine: "Enchantment", colors: ["G"],
  oracleText: "When this enchantment enters, create a number of Food tokens equal to the number of opponents you have. (They're artifacts with \"{2}, {T}, Sacrifice this token: You gain 3 life.\")\nAt the beginning of your end step, you may pay {2} and sacrifice a token. If you do, create a 4/4 green Rhino Warrior creature token.",
});
const REAPER = fakeCard("Time Reaper", {
  typeLine: "Creature — Alien", power: "4", toughness: "3", colors: ["B"],
  oracleText: "Flying, haste\nConsume Anomaly — Whenever this creature deals combat damage to a player, put target face-up card they own in exile on the bottom of their library. If you do, you gain 3 life.",
});
const CHIMERE = fakeCard("Treeshaker Chimera", { typeLine: "Creature — Chimera", power: "8", toughness: "5", colors: ["B", "G"], oracleText: "All creatures able to block this creature do so.\nWhen this creature dies, draw three cards." });

const auCimetiere = (g: GameState, carte: CardData, n: number): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, "p1", carte, n);
  return [act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true }), id];
};
const jetons = (g: GameState, pid = "p1") => g.players[pid]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);

describe("#1235 : la copie porte sur la carte exilée", () => {
  it("Anikthea avec une cible : le jeton est une copie de l'enchantement exilé, une créature Zombie noire 3/3", () => {
    let g = toMain(newTestGame(2));
    let enchantement: string;
    [g, enchantement] = auCimetiere(g, ENCHANTEMENT, 0);
    [g] = put(g, "p1", ANIKTHEA);
    const capacite = g.stack.at(-1)!;
    if (g.cards[capacite]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: capacite, targets: [{ kind: "card", id: enchantement }] });
    g = resolveAll(g);
    expect(g.cards[enchantement]!.zone).toBe("exile");
    expect(named(g, "p1", "Anikthea, Hand of Erebos")).toHaveLength(1);
    expect(jetons(g)).toHaveLength(1);
    const copie = g.cardData[jetons(g)[0]!.cardId]!;
    expect(copie).toMatchObject({ name: "Honor of the Pure", power: "3", toughness: "3" });
    expect(copie.typeLine).toMatch(/Creature/);
  });
  it("Anikthea sans cible (cimetière vide, ou aucune choisie) : aucun jeton", () => {
    let [g] = put(toMain(newTestGame(2)), "p1", ANIKTHEA);
    g = resolveAll(g);
    expect(jetons(g)).toHaveLength(0);

    [g] = auCimetiere(toMain(newTestGame(2)), ENCHANTEMENT, 0);
    [g] = put(g, "p1", ANIKTHEA);
    g = act(g, "p1", { type: "chooseTargets", cardId: g.stack.at(-1)!, targets: [] });
    g = resolveAll(g);
    expect(jetons(g)).toHaveLength(0);
  });
  it("Mordor on the March : copie de la carte de créature exilée", () => {
    let g = toMain(newTestGame(2));
    let sort: string;
    [g] = auCimetiere(g, creature("Ours mort", 5, 5), 0);
    [g, sort] = inHand(g, "p1", MORDOR);
    g = mana(g, "p1", "BRCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort }));
    expect(jetons(g).map((c) => g.cardData[c.cardId]!.name)).toEqual(["Ours mort"]);
  });
  it("Nemesis Trap : copie de la créature attaquante exilée", () => {
    let g = toMain(newTestGame(2));
    let ours: string, piege: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g, piege] = inHand(g, "p2", NEMESIS);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    g = mana(g, "p2", "BBCCCC");
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: piege, targets: [{ kind: "card", id: ours }] });
    g = resolveAll(g);
    expect(g.cards[ours]!.zone).toBe("exile");
    expect(jetons(g, "p2").map((c) => g.cardData[c.cardId]!.name)).toEqual(["Ours"]);
  });
});

describe("#1237 : un coût impossible n'est pas proposé (118.3)", () => {
  it("un Signet seul ne paie rien ; avec une autre source, il paie", () => {
    let [g] = put(toMain(newTestGame(2)), "p1", SIGNET);
    expect(peutPayerMana(g, g.players.p1!, "{1}")).toBe(false);
    [g] = put(g, "p1", PLAINE);
    expect(peutPayerMana(g, g.players.p1!, "{1}")).toBe(true);
    expect(peutPayerMana(g, g.players.p1!, "{R}{W}")).toBe(true);
    expect(peutPayerMana(g, g.players.p1!, "{3}")).toBe(false);
  });
  it("Killer Service avec deux Signets pour tout mana : pas de question", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", SIGNET);
    [g] = put(g, "p1", SIGNET);
    [g] = put(g, "p1", KILLER_SERVICE);
    g = resolveAll(g);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(g.stack).toHaveLength(0);
    expect(g.replacementChoice).toBeUndefined();
    expect(g.log.some((e) => /ne peut pas aller au bout/.test(e.message))).toBe(false);
  });
  it("une réponse impossible découverte après coup disparaît du choix au lieu de reposer la question sans fin", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", creature("Aide", 1, 1));
    [g] = put(g, "p1", SIGNET);
    [g] = put(g, "p1", fakeCard("Source d'eau", { typeLine: "Enchantment", oracleText: "When this enchantment enters, you may waterbend {2}. If you do, draw a card." }));
    const main = g.players.p1!.zones.hand.length;
    const repondre = (id: string) => (g = act(g, "p1", { type: "chooseReplacement", optionId: id }));
    g = resolveAll(g);
    repondre("yes");
    repondre(g.replacementChoice!.options.find((o) => o.label === "Aide")!.id);
    // Le Signet seul ne paie pas le {1} qui reste : la question revient sans cette réponse.
    repondre("mana");
    expect(g.replacementChoice!.options.map((o) => o.label)).toEqual(["Boros Signet"]);
    repondre(g.replacementChoice!.options[0]!.id);
    g = resolveAll(g);
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.zones.hand).toHaveLength(main + 1);
  });
  it("les cartes jouables proposées ne comptent pas un Signet seul", () => {
    let g = toMain(newTestGame(2));
    let sort: string;
    [g] = put(g, "p1", SIGNET);
    [g, sort] = inHand(g, "p1", fakeCard("Babiole", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, oracleText: "" }));
    const lancer = (s: GameState) => legalActions(s, "p1").actions.some((a) => a.type === "castSpell" && a.cardId === sort);
    expect(lancer(g)).toBe(false);
    [g] = put(g, "p1", PLAINE, 1);
    expect(lancer(g)).toBe(true);
  });
});

describe("#1238 : Time Reaper", () => {
  function frappe(vie: number, joueurs: number, exilees: number) {
    let g = toMain(newTestGame(joueurs));
    let faucheuse: string;
    [g, faucheuse] = put(g, "p1", REAPER);
    for (let i = 0; i < exilees; i++) g = act(g, "p2", { type: "moveCard", cardId: g.players.p2!.zones.hand[0]!, to: "exile", force: true });
    g.players.p2!.life = vie;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: faucheuse, defender: "p2" }] });
    return act(g, "p1", { type: "nextStep", to: "combatDamage" });
  }
  it("les blessures éliminent le joueur : la capacité n'a plus de cible, la partie continue (603.3d, 800.4a)", () => {
    const g = frappe(4, 3, 2);
    expect(g.players.p2!.hasConceded).toBe(true);
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.life).toBe(40);
  });
  it("le joueur blessé abandonne pendant le choix de la cible : la capacité est retirée", () => {
    let g = frappe(40, 3, 2);
    expect(g.cards[g.stack[0]!]!.ability!.needsTargets).toBe(true);
    g = act(g, "p2", { type: "concede" });
    expect(g.stack).toHaveLength(0);
  });
  it("le bot choisit une carte en exil", () => {
    let g = frappe(40, 2, 2);
    const choix = stackDecision(g, "p1");
    expect(choix?.type).toBe("chooseTargets");
    g = resolveAll(act(g, "p1", choix as never));
    expect(g.players.p1!.life).toBe(43);
    expect(g.players.p2!.zones.exile).toHaveLength(1);
  });
});

describe("#1239 : leurre et nombreux bloqueurs (509.1c)", () => {
  function leurre(texteEnPlus: string, bloqueurs: number) {
    let g = toMain(newTestGame(2));
    const a: string[] = [];
    let id: string;
    for (const c of [{ ...CHIMERE, oracleText: `${texteEnPlus}${CHIMERE.oracleText}` }, creature("Ours", 2, 2), creature("Loup", 2, 2)]) {
      [g, id] = put(g, "p1", c);
      a.push(id);
    }
    const b: string[] = [];
    g = structuredClone(g);
    for (let i = 0; i < bloqueurs; i++) {
      const nid = `bloqueur${i}`;
      const modele = g.cards[a[1]!]!;
      g.cards[nid] = { ...structuredClone(modele), instanceId: nid, ownerId: "p2", controllerId: "p2", ...(modele.baseControllerId ? { baseControllerId: "p2" } : {}) };
      g.players.p2!.zones.battlefield.push(nid);
      b.push(nid);
    }
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: a.map((cardId) => ({ cardId, defender: "p2" })) });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    return { g, a, b };
  }
  it("vingt bloqueurs : la déclaration est vérifiée sans délai", () => {
    const { g, a, b } = leurre("", 20);
    const debut = Date.now();
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: b.slice(1).map((cardId) => ({ cardId, attackerId: a[0]! })) })).toMatch(/20 exigences à respecter, 19 respectées/);
    act(g, "p2", { type: "declareBlockers", blocks: b.map((cardId) => ({ cardId, attackerId: a[0]! })) });
    expect(Date.now() - debut).toBeLessThan(5000);
  });
  it("leurre qui ne peut être bloqué que par une créature : un seul bloqueur suffit", () => {
    const { g, a, b } = leurre("This creature can't be blocked by more than one creature.\n", 3);
    refuse(g, "p2", { type: "declareBlockers", blocks: [] });
    act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b[0]!, attackerId: a[0]! }] });
  });
});
