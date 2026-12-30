import { describe, expect, it } from "vitest";
import { cantAttackPlayer, creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, refuse, toMain } from "./argentum-helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Les sept cartes délicates qui manquaient seules à un préconstruit (textes Oracle exacts).

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });
type Choix = NonNullable<GameState["replacementChoice"]>;
type Reponses = { cibles?: (c: GameState["cards"][string]) => ReturnType<typeof carte | typeof joueur>[]; choix?: (c: Choix, g: GameState) => string; accepte?: boolean; vote?: (p: string) => string };

/** Passe la priorité et répond aux demandes jusqu'à ce que la pile soit vide ou qu'une réponse manque. */
function regler(g: GameState, r: Reponses = {}, max = 80): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice) {
      if (!r.choix) return g;
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: r.choix(g.replacementChoice, g) });
      continue;
    }
    if (g.pendingCast) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const copie = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copie) {
      g = act(g, copie.retargetBy ?? copie.controllerId, { type: "chooseTargets", cardId: copie.instanceId, targets: r.cibles?.(copie) ?? copie.targets ?? [] });
      continue;
    }
    const vote = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice?.kind === "vote");
    if (vote && r.vote) {
      g = act(g, vote.cardChoice!.playerId!, { type: "chooseCards", cardId: vote.instanceId, cardIds: [`choix:${r.vote(vote.cardChoice!.playerId!)}`] });
      continue;
    }
    const attente = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (attente) {
      if (!r.cibles) return g;
      g = act(g, attente.controllerId, { type: "chooseTargets", cardId: attente.instanceId, targets: r.cibles(attente) });
      continue;
    }
    const retarget = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision || c.cardChoice);
    if (r.accepte !== undefined && retarget?.ability?.awaitingDecision) {
      g = act(g, retarget.controllerId, { type: "decideOptional", cardId: retarget.instanceId, accept: r.accepte });
      continue;
    }
    if (retarget || !g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const lancer = (g: GameState, id: string, p = "p1") => act(g, p, { type: "castSpell", cardId: id });
const attaquer = (g: GameState, ids: string[], defender = "p2") => {
  const p = g.turn.activePlayerId;
  g = act(g, p, { type: "nextStep", to: "declareAttackers" });
  return act(g, p, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
};
const pv = (g: GameState, p: string) => g.players[p]!.life;

const CARTES = ["Nihiloor", "Elrond of the White Council", "Cmdr. Troi, Outgoing Empath", "Infinite Reflection", "Tahngarth, First Mate", "Finale of Promise", "Wayta, Trainer Prodigy"];
it.each(CARTES)("%s est gérée", (n) => expect(cardSupport(real(n))).toEqual({ level: "full", unknown: [] }));

describe("Nihiloor", () => {
  const NIHILOOR = real("Nihiloor", { power: "3", toughness: "5" });
  function partie() {
    let g = toMain(newTestGame(3));
    let gros: string, petit: string, a: string, b: string, trop: string, n: string;
    [g, gros] = put(g, "p1", creature("Gros", 4, 4), 0);
    [g, petit] = put(g, "p1", creature("Petit", 2, 2), 1);
    [g, a] = put(g, "p2", creature("Cible de p2", 4, 4), 0);
    [g, trop] = put(g, "p2", creature("Trop forte", 5, 5), 1);
    [g, b] = put(g, "p3", creature("Cible de p3", 2, 2), 0);
    // Une seconde cible légale chacun : sinon la seule possible serait prise d'office.
    [g] = put(g, "p2", creature("Autre de p2", 1, 1), 2);
    [g] = put(g, "p3", creature("Autre de p3", 1, 1), 1);
    [g, n] = inHand(g, "p1", NIHILOOR, 2);
    return { g: lancer(g, n), gros, petit, a, b, trop, n };
  }
  /** Engage Gros pour p2 et Petit pour p3. */
  const engager = (x: ReturnType<typeof partie>) => (c: Choix) => {
    const veut = c.what.includes("Joueur 2") || !c.options.some((o) => o.id === x.gros) ? (c.options.some((o) => o.id === x.gros) ? x.gros : x.petit) : x.gros;
    return c.options.find((o) => o.id === veut)?.id ?? c.options[0]!.id;
  };

  it("une créature engagée par adversaire, une capacité réflexe chacune, la force de sa créature comme limite", () => {
    const x = partie();
    const g = regler(x.g, { choix: engager(x) });
    expect(g.cards[x.gros]!.tapped).toBe(true);
    expect(g.cards[x.petit]!.tapped).toBe(true);
    const reflexes = g.stack.map((id) => g.cards[id]!).filter((c) => c.ability?.needsTargets);
    expect(reflexes).toHaveLength(2);
    const de = (p: string) => reflexes.find((c) => c.ability!.eventPlayerId === p)!;
    expect(de("p2").ability!.eventCardId).toBe(x.gros);
    expect(de("p3").ability!.eventCardId).toBe(x.petit);
    refuse(g, "p1", { type: "chooseTargets", cardId: de("p2").instanceId, targets: [carte(x.trop)] });
    refuse(g, "p1", { type: "chooseTargets", cardId: de("p2").instanceId, targets: [carte(x.b)] });
    const fin = regler(g, { cibles: (c) => [carte(c.ability!.eventPlayerId === "p2" ? x.a : x.b)] });
    expect(fin.cards[x.a]!.controllerId).toBe("p1");
    expect(fin.cards[x.b]!.controllerId).toBe("p1");
  });

  it("le contrôle cesse quand tu ne contrôles plus Nihiloor", () => {
    const x = partie();
    let g = regler(x.g, { choix: engager(x), cibles: (c) => [carte(c.ability!.eventPlayerId === "p2" ? x.a : x.b)] });
    g = act(g, "p1", { type: "moveCard", cardId: x.n, to: "graveyard", force: true });
    expect(g.cards[x.a]!.controllerId).toBe("p2");
    expect(g.cards[x.b]!.controllerId).toBe("p3");
  });

  it("attaquer avec une créature d'un adversaire : 2 PV pris à son propriétaire, une fois par créature", () => {
    const x = partie();
    let g = regler(x.g, { choix: engager(x), cibles: (c) => [carte(c.ability!.eventPlayerId === "p2" ? x.a : x.b)] });
    g = structuredClone(g);
    delete g.cards[x.a]!.summoningSick;
    delete g.cards[x.b]!.summoningSick;
    g = regler(attaquer(g, [x.a, x.b], "p3"));
    expect([pv(g, "p1"), pv(g, "p2"), pv(g, "p3")]).toEqual([44, 38, 38]);
  });
});

describe("Elrond of the White Council", () => {
  const ELROND = real("Elrond of the White Council", { power: "3", toughness: "3" });
  it("les votants « fellowship » donnent une créature qui ne peut pas attaquer son propriétaire, « aid » met des marqueurs", () => {
    let g = toMain(newTestGame(3));
    let mien: string, a: string, a2: string, b: string, e: string;
    [g, mien] = put(g, "p1", creature("Mien", 2, 2), 0);
    [g, a] = put(g, "p2", creature("Ours", 2, 2), 0);
    [g, a2] = put(g, "p2", creature("Géant", 5, 5), 1);
    [g, b] = put(g, "p3", creature("Loup", 3, 3), 0);
    [g, e] = inHand(g, "p1", ELROND, 1);
    const demandes: string[] = [];
    g = regler(lancer(g, e), {
      vote: (p) => (demandes.push(p), p === "p2" ? "fellowship" : "aid"),
      choix: (c) => {
        demandes.push(c.playerId);
        expect(c.options.map((o) => o.id).sort()).toEqual([a, a2].sort());
        return a;
      },
    });
    expect(demandes).toEqual(["p1", "p2", "p3", "p2"]);
    expect(g.cards[a]!.controllerId).toBe("p1");
    expect(g.cards[a2]!.controllerId).toBe("p2");
    expect(g.cards[b]!.controllerId).toBe("p3");
    // Deux votes « aid » : la créature reçue en profite aussi.
    for (const id of [mien, a, e]) expect(g.cards[id]!.counters["+1/+1"]).toBe(2);
    expect(cantAttackPlayer(g, g.cards[a]!, "p2")).toBeTruthy();
    expect(cantAttackPlayer(g, g.cards[a]!, "p3")).toBeFalsy();
    expect(cantAttackPlayer(g, g.cards[mien]!, "p2")).toBeFalsy();
    // Elrond parti, le contrôle et l'interdiction demeurent (aucune durée).
    g = act(g, "p1", { type: "moveCard", cardId: e, to: "graveyard", force: true });
    expect(g.cards[a]!.controllerId).toBe("p1");
    expect(cantAttackPlayer(g, g.cards[a]!, "p2")).toBeTruthy();
  });
});

describe("Cmdr. Troi, Outgoing Empath", () => {
  const TROI = real("Cmdr. Troi, Outgoing Empath", { power: "2", toughness: "3" });
  const PLUIE = fakeCard("Pluie de vie", { typeLine: "Sorcery", oracleText: "You gain 3 life.", manaCost: "{5}{W}", manaValue: 6 });
  function partie() {
    let g = toMain(newTestGame(3));
    let troi: string, sort: string, souffle: string;
    [g, troi] = put(g, "p2", TROI, 0);
    [g, sort] = inHand(g, "p1", PLUIE, 0);
    // Un éphémère de p1 donne la priorité à p2 pendant le tour de p1.
    [g, souffle] = inHand(g, "p1", fakeCard("Souffle", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "{0}" }), 1);
    g = act(lancer(g, souffle), "p1", { type: "passPriority" });
    const non = refuse(g, "p2", { type: "activateAbility", cardId: troi, index: 0, targets: [joueur("p3")] });
    g = act(g, "p2", { type: "activateAbility", cardId: troi, index: 0, targets: [joueur("p1")] });
    return { g: regler(g, { choix: () => sort }), choix: regler(g), sort, non };
  }

  it("seul l'adversaire dont c'est le tour est une cible légale", () => expect(partie().non).toBeTruthy());

  it("il lance un sort sans payer : la copie est à toi et se résout d'abord", () => {
    const { g: avant, sort } = partie();
    expect(avant.pendingCast?.playerId).toBe("p1");
    const main = avant.players["p2"]!.zones.hand.length;
    let g = act(avant, "p1", { type: "castSpell", cardId: sort });
    const dessus = g.cards[g.stack.at(-1)!]!;
    expect(dessus.spellCopy).toBeTruthy();
    expect(dessus.controllerId).toBe("p2");
    g = regler(g);
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([44, 43]);
    expect(g.players["p2"]!.zones.hand.length).toBe(main);
  });

  it("il refuse : tu pioches une carte", () => {
    const { g: avant } = partie();
    const main = avant.players["p2"]!.zones.hand.length;
    const g = act(avant, "p1", { type: "declineCast", cardId: avant.pendingCast!.cardId });
    expect(g.pendingCast).toBeUndefined();
    expect(g.players["p2"]!.zones.hand.length).toBe(main + 1);
  });

  it("il ne choisit aucun sort : tu pioches une carte", () => {
    const { choix } = partie();
    const main = choix.players["p2"]!.zones.hand.length;
    expect(choix.replacementChoice!.playerId).toBe("p1");
    const rien = choix.replacementChoice!.options.find((o) => !o.cardId)!;
    expect(regler(choix, { choix: () => rien.id }).players["p2"]!.zones.hand.length).toBe(main + 1);
  });
});

describe("Infinite Reflection", () => {
  const REFLET = real("Infinite Reflection");
  function partie() {
    let g = toMain(newTestGame(2));
    let modele: string, autre: string, jeton: string, adverse: string, aura: string;
    [g, modele] = put(g, "p1", creature("Modèle", 6, 6), 0);
    [g, autre] = put(g, "p1", creature("Autre", 1, 1), 1);
    [g, jeton] = put(g, "p1", creature("Jeton", 1, 1), 2);
    g = structuredClone(g);
    g.cards[jeton]!.isToken = true;
    [g, adverse] = put(g, "p2", creature("Adverse", 1, 1), 0);
    [g, aura] = inHand(g, "p1", REFLET, 3);
    g = act(g, "p1", { type: "castSpell", cardId: aura, targets: [carte(modele)] });
    return { g, modele, autre, jeton, adverse, aura };
  }
  const force = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;

  it("tes autres créatures non-jetons deviennent des copies, puis celles qui arrivent aussi", () => {
    const x = partie();
    let g = regler(x.g);
    expect(force(g, x.autre)).toBe(6);
    expect(force(g, x.jeton)).toBe(1);
    expect(force(g, x.adverse)).toBe(1);
    let neuve: string, enFace: string;
    [g, neuve] = put(g, "p1", creature("Neuve", 1, 1), 0);
    [g, enFace] = put(g, "p2", creature("En face", 1, 1), 0);
    expect(force(g, neuve)).toBe(6);
    expect(force(g, enFace)).toBe(1);
    // L'Aura partie, les copies le restent.
    g = act(g, "p1", { type: "moveCard", cardId: x.aura, to: "graveyard", force: true });
    expect(force(g, x.autre)).toBe(6);
  });

  it("la créature enchantée partie en réponse, ses dernières valeurs sont copiées (608.2h)", () => {
    const x = partie();
    let g = x.g;
    for (let i = 0; i < 10 && g.cards[x.aura]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.stack).toHaveLength(1);
    g = act(g, "p1", { type: "moveCard", cardId: x.modele, to: "graveyard", force: true });
    g = regler(g);
    expect(force(g, x.autre)).toBe(6);
  });
});

describe("Tahngarth, First Mate", () => {
  const TAHNGARTH = real("Tahngarth, First Mate", { power: "5", toughness: "5" });
  function partie(engage: boolean) {
    let g = toMain(newTestGame(3));
    let t: string, ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2), 0);
    [g, t] = put(g, "p2", TAHNGARTH, 0);
    g = structuredClone(g);
    if (engage) g.cards[t]!.tapped = true;
    return { g, t, ours };
  }
  it("engagé : l'adversaire en prend le contrôle et il attaque le même joueur, puis revient en fin de combat", () => {
    const x = partie(true);
    let g = regler(attaquer(x.g, [x.ours], "p3"), { accepte: true });
    expect(g.cards[x.t]!.controllerId).toBe("p1");
    expect(g.combat!.attackers[x.t]).toBe("p3");
    expect(g.cards[x.t]!.tapped).toBe(true);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(pv(g, "p3")).toBe(33);
    expect(g.cards[x.t]!.controllerId).toBe("p2");
  });
  it("deux joueurs attaqués : son contrôleur d'avant choisit lequel, lui compris", () => {
    const x = partie(true);
    let autre: string;
    let g = x.g;
    [g, autre] = put(g, "p1", creature("Autre", 2, 2), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.ours, defender: "p3" }, { cardId: autre, defender: "p2" }] });
    g = regler(g, { accepte: true });
    expect(g.replacementChoice!.playerId).toBe("p2");
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual(["p2", "p3"]);
    expect(regler(g, { choix: () => "p2" }).combat!.attackers[x.t]).toBe("p2");
  });
  it("refusé : rien ne bouge", () => {
    const x = partie(true);
    const g = regler(attaquer(x.g, [x.ours], "p3"), { accepte: false });
    expect(g.cards[x.t]!.controllerId).toBe("p2");
    expect(g.combat!.attackers[x.t]).toBeUndefined();
  });
  it("dégagé : la capacité ne se déclenche pas", () => {
    const x = partie(false);
    expect(attaquer(x.g, [x.ours], "p3").stack).toHaveLength(0);
  });
  it("dégagé avant la résolution : la capacité ne fait rien (603.4)", () => {
    const x = partie(true);
    let g = attaquer(x.g, [x.ours], "p3");
    expect(g.stack).toHaveLength(1);
    g = structuredClone(g);
    g.cards[x.t]!.tapped = false;
    g = regler(g);
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[x.t]!.controllerId).toBe("p2");
  });
});

describe("Finale of Promise", () => {
  const FINALE = real("Finale of Promise", { manaCost: "{X}{R}{R}", manaValue: 2 });
  const ECLAIR = fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to any target.", manaCost: "{R}", manaValue: 1 });
  const PLUIE = fakeCard("Pluie de vie", { typeLine: "Sorcery", oracleText: "You gain 3 life.", manaCost: "{1}{W}", manaValue: 2 });
  function partie(x: number) {
    let g = toMain(newTestGame(2));
    let finale: string, eclair: string, pluie: string;
    [g, finale] = inHand(g, "p1", FINALE, 0);
    [g, eclair] = inHand(g, "p1", ECLAIR, 1);
    [g, pluie] = inHand(g, "p1", PLUIE, 2);
    for (const id of [eclair, pluie]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = mana(g, "p1", "R".repeat(x + 2));
    const jouer = (targets: string[]) => regler(act(g, "p1", { type: "castSpell", cardId: finale, x, targets: targets.map(carte) }));
    return { g, finale, eclair, pluie, jouer };
  }
  it("X = 2 : les deux cartes se lancent sans payer puis partent en exil, sans copie", () => {
    const p = partie(2);
    let g = p.jouer([p.eclair, p.pluie]);
    expect(g.pendingCast).toBeTruthy();
    g = act(g, "p1", { type: "castSpell", cardId: p.eclair, targets: [joueur("p2")] });
    g = act(g, "p1", { type: "castSpell", cardId: p.pluie });
    g = regler(g);
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([43, 37]);
    expect([g.cards[p.eclair]!.zone, g.cards[p.pluie]!.zone]).toEqual(["exile", "exile"]);
  });
  it("X = 1 : une carte de valeur 2 n'est pas une cible légale", () => {
    const p = partie(1);
    refuse(p.g, "p1", { type: "castSpell", cardId: p.finale, x: 1, targets: [carte(p.eclair), carte(p.pluie)] });
  });
  it("X = 10 : deux copies de chaque sort lancé, une carte refusée reste au cimetière sans copie", () => {
    const p = partie(10);
    const deux = act(act(p.jouer([p.eclair, p.pluie]), "p1", { type: "castSpell", cardId: p.eclair, targets: [joueur("p2")] }), "p1", { type: "castSpell", cardId: p.pluie });
    expect(deux.stack.filter((id) => deux.cards[id]!.spellCopy)).toHaveLength(4);
    let g = act(p.jouer([p.eclair, p.pluie]), "p1", { type: "castSpell", cardId: p.eclair, targets: [joueur("p2")] });
    g = regler(act(g, "p1", { type: "declineCast", cardId: p.pluie }));
    expect(g.cards[p.pluie]!.zone).toBe("graveyard");
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([40, 31]);
    const tout = regler(deux);
    expect([pv(tout, "p1"), pv(tout, "p2")]).toEqual([49, 31]);
  });
});

describe("Wayta, Trainer Prodigy", () => {
  const WAYTA = real("Wayta, Trainer Prodigy", { power: "3", toughness: "3" });
  const ENRAGE = creature("Enragé", 1, 9, { oracleText: "Whenever Enragé is dealt damage, you gain 1 life." });
  const CHOC = fakeCard("Choc", { typeLine: "Instant", oracleText: "Choc deals 2 damage to target creature.", manaCost: "{R}" });
  function blesser(nb: number, cible: "p1" | "p2") {
    let g = toMain(newTestGame(2));
    let e: string, choc: string;
    for (let i = 0; i < nb; i++) [g] = put(g, "p1", { ...WAYTA, typeLine: "Creature — Human Warrior" }, i);
    [g, e] = put(g, cible, ENRAGE, nb);
    [g, choc] = inHand(g, "p1", CHOC, cible === "p1" ? nb + 1 : nb);
    g = mana(g, "p1", "R");
    return regler(act(g, "p1", { type: "castSpell", cardId: choc, targets: [carte(e)] }));
  }
  it("une Wayta : deux déclenchements ; deux Wayta : trois", () => {
    expect(pv(blesser(0, "p1"), "p1")).toBe(41);
    expect(pv(blesser(1, "p1"), "p1")).toBe(42);
    expect(pv(blesser(2, "p1"), "p1")).toBe(43);
  });
  it("rien de plus pour la créature d'un adversaire", () => expect(pv(blesser(1, "p2"), "p2")).toBe(41));

  it("le combat coûte {2} de moins si les deux cibles sont à toi", () => {
    let g = toMain(newTestGame(2));
    let w: string, a: string, b: string, c: string;
    [g, w] = put(g, "p1", WAYTA, 0);
    [g, a] = put(g, "p1", creature("A", 2, 5), 1);
    [g, b] = put(g, "p1", ENRAGE, 2);
    [g, c] = put(g, "p2", creature("C", 2, 5), 0);
    g = mana(g, "p1", "G");
    refuse(g, "p1", { type: "activateAbility", cardId: w, index: 0, targets: [carte(a), carte(c)] });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: w, index: 0, targets: [carte(a), carte(b)] }));
    expect(g.cards[a]!.damage).toBe(1);
    expect(pv(g, "p1")).toBe(42);
  });
});

describe("Howling Mine : « if ~ is untapped » revérifié à la résolution (603.4)", () => {
  it.each([[false, 1], [true, 0]])("engagée en réponse : %s, %i carte de plus", (engagee, plus) => {
    let g = newTestGame(2);
    let mine: string;
    [g, mine] = put(g, "p1", fakeCard("Mine hurlante", { typeLine: "Artifact", oracleText: "At the beginning of each player's draw step, if Mine hurlante is untapped, that player draws an additional card." }), 0);
    g = act(g, "p1", { type: "nextStep", to: "draw" });
    expect(g.stack).toHaveLength(1);
    const main = g.players["p1"]!.zones.hand.length;
    g = structuredClone(g);
    g.cards[mine]!.tapped = engagee;
    expect(regler(g).players["p1"]!.zones.hand.length).toBe(main + plus);
  });
});
