import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { act, creature, inHand, put, refuse, toMain } from "./argentum-helpers.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Quatre cartes délicates qui manquaient aux derniers préconstruits (textes Oracle exacts).

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}
const carte = (id: string) => ({ kind: "card" as const, id });
type Choix = NonNullable<GameState["replacementChoice"]>;

/** Passe la priorité et répond aux questions jusqu'à ce que la pile soit vide (ou qu'une cible soit à choisir). */
function regler(g: GameState, choix: (c: Choix) => string = (c) => c.recommended, max = 80): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
    else if (g.stack.some((id) => g.cards[id]!.ability?.needsTargets)) return g;
    else if (g.stack.length > 0 && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    else return g;
  }
  return g;
}
const lancer = (g: GameState, id: string, p = "p1", plus = {}) => act(g, p, { type: "castSpell", cardId: id, ...plus });
const etape = (g: GameState, to: "declareAttackers" | "declareBlockers" | "endCombat") => act(g, g.turn.activePlayerId, { type: "nextStep", to });

const CARTES = ["Illusionist's Gambit", "Grishnákh, Brash Instigator", "Abandoned Sarcophagus", "Archangel of Strife"];
it.each(CARTES)("%s est gérée", (n) => expect(cardSupport(real(n))).toEqual({ level: "full", unknown: [] }));

describe("Archangel of Strife", () => {
  const archange = () => real("Archangel of Strife", { power: "6", toughness: "6" });
  function partie(choix: Record<string, string>) {
    let g = toMain(newTestGame(3));
    let ange: string, a: string, b: string, c: string;
    [g, a] = put(g, "p1", creature("Ours A", 2, 2), 0);
    [g, b] = put(g, "p2", creature("Ours B", 2, 2), 0);
    [g, c] = put(g, "p3", creature("Ours C", 2, 2), 0);
    [g, ange] = inHand(g, "p1", archange(), 1);
    const ordre: string[] = [];
    g = regler(lancer(g, ange), (q) => {
      ordre.push(q.playerId);
      return choix[q.playerId]!;
    });
    return { g, ange, a, b, c, ordre };
  }

  it("le joueur actif choisit d'abord, puis chacun dans l'ordre du tour ; chaque camp a son bonus", () => {
    const x = partie({ p1: "war", p2: "peace", p3: "war" });
    expect([...new Set(x.ordre)]).toEqual(["p1", "p2", "p3"]);
    expect(creatureStats(x.g, x.g.cards[x.ange]!)).toMatchObject({ power: 9, toughness: 6 });
    expect(creatureStats(x.g, x.g.cards[x.a]!)).toMatchObject({ power: 5, toughness: 2 });
    expect(creatureStats(x.g, x.g.cards[x.b]!)).toMatchObject({ power: 2, toughness: 5 });
    expect(creatureStats(x.g, x.g.cards[x.c]!)).toMatchObject({ power: 5, toughness: 2 });
    expect(JSON.stringify(viewFor(x.g, "p2"))).toContain("Bruno (paix)");
  });

  it("le bonus suit le contrôleur de la créature, et de nouveaux choix sont faits à chaque arrivée", () => {
    const x = partie({ p1: "war", p2: "peace", p3: "war" });
    let g = structuredClone(x.g);
    g = act(g, "p1", { type: "moveCard", cardId: x.ange, to: "graveyard", force: true });
    expect(g.cards[x.ange]!.choixDesJoueurs).toBeUndefined();
    expect(creatureStats(g, g.cards[x.a]!)).toMatchObject({ power: 2, toughness: 2 });
    g = act(g, "p1", { type: "moveCard", cardId: x.ange, to: "battlefield", force: true });
    g = regler(g, () => "peace");
    expect(creatureStats(g, g.cards[x.a]!)).toMatchObject({ power: 2, toughness: 5 });
    expect(creatureStats(g, g.cards[x.ange]!)).toMatchObject({ power: 6, toughness: 9 });
  });

  it("deux Archanges, un choix différent pour chacun : +3/+3", () => {
    const x = partie({ p1: "war", p2: "peace", p3: "war" });
    let autre: string;
    let g = x.g;
    [g, autre] = inHand(g, "p1", { ...archange(), name: "Autre Archange" }, 0);
    g = regler(lancer(g, autre), () => "peace");
    expect(creatureStats(g, g.cards[x.a]!)).toMatchObject({ power: 5, toughness: 5 });
  });
});

describe("Abandoned Sarcophagus", () => {
  const recyclable = (name: string, extra: Partial<CardData> = {}) => creature(name, 2, 2, { manaCost: "{0}", oracleText: "Cycling {0}", ...extra });
  const eclair = (extra: Partial<CardData> = {}) => fakeCard("Pioche", { typeLine: "Instant", manaCost: "{0}", oracleText: "Draw a card.\nCycling {0}", ...extra });
  function partie(...cartes: CardData[]) {
    let g = toMain(newTestGame(2));
    let sarco: string;
    [g, sarco] = put(g, "p1", real("Abandoned Sarcophagus"), 0);
    const ids: string[] = [];
    cartes.forEach((c, i) => {
      let id: string;
      [g, id] = inHand(g, "p1", c, i);
      ids.push(id);
    });
    return { g, sarco, ids };
  }
  const recycler = (g: GameState, id: string) => act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });

  it("une carte recyclée va au cimetière, d'où elle se lance ; éphémère, elle est ensuite exilée", () => {
    const x = partie(eclair());
    let g = recycler(x.g, x.ids[0]!);
    expect(g.cards[x.ids[0]!]!.zone).toBe("graveyard");
    // Éphémère : lancé tout de suite, il se résout avant la capacité de recyclage.
    g = lancer(g, x.ids[0]!);
    expect(g.stack.length).toBe(2);
    g = regler(g);
    expect(g.cards[x.ids[0]!]!.zone).toBe("exile");
  });

  it("une carte défaussée sans être recyclée, meulée ou morte est exilée ; les autres cartes ne le sont pas", () => {
    const x = partie(recyclable("Défaussée"), recyclable("Morte"), creature("Sans recyclage", 1, 1), recyclable("Des terrains", { oracleText: "Basic landcycling {1}" }));
    let g = x.g;
    g = act(g, "p1", { type: "moveCard", cardId: x.ids[1]!, to: "battlefield", force: true });
    for (const id of x.ids) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    expect(x.ids.map((id) => g.cards[id]!.zone)).toEqual(["exile", "exile", "graveyard", "exile"]);
  });

  it("ni un jeton, ni une carte d'un adversaire, ni un permanent qui a perdu ses capacités", () => {
    const x = partie(recyclable("Muette"));
    let g = x.g;
    let adverse: string;
    [g, adverse] = put(g, "p2", recyclable("Adverse"), 0);
    g = act(g, "p2", { type: "moveCard", cardId: adverse, to: "graveyard", force: true });
    expect(g.cards[adverse]!.zone).toBe("graveyard");
    g = act(g, "p1", { type: "moveCard", cardId: x.ids[0]!, to: "battlefield", force: true });
    [g] = put(g, "p2", fakeCard("Humilité", { typeLine: "Enchantment", oracleText: "All creatures lose all abilities and have base power and toughness 1/1." }), 0);
    g = act(g, "p1", { type: "moveCard", cardId: x.ids[0]!, to: "graveyard", force: true });
    expect(g.cards[x.ids[0]!]!.zone).toBe("graveyard");
  });

  it("ne laisse lancer ni une carte sans recyclage, ni hors du bon moment, ni jouer un terrain", () => {
    let g = toMain(newTestGame(2));
    let sans: string, avec: string, terrain: string;
    [g, sans] = inHand(g, "p1", creature("Sans", 1, 1, { manaCost: "{0}" }), 0);
    [g, avec] = inHand(g, "p1", recyclable("Avec"), 1);
    [g, terrain] = inHand(g, "p1", fakeCard("Canyon", { typeLine: "Land", manaCost: "", oracleText: "{T}: Add {R}.\nCycling {1}" }), 2);
    for (const id of [sans, avec, terrain]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    [g] = put(g, "p1", real("Abandoned Sarcophagus"), 0);
    refuse(g, "p1", { type: "castSpell", cardId: sans });
    refuse(g, "p1", { type: "playLand", cardId: terrain });
    // La créature n'a pas le flash : pas en réponse au recyclage d'une autre carte.
    let recyclee: string;
    [g, recyclee] = inHand(g, "p1", recyclable("Recyclée"), 0);
    g = recycler(g, recyclee);
    refuse(g, "p1", { type: "castSpell", cardId: avec });
    g = regler(g);
    g = regler(lancer(g, avec));
    expect(g.cards[avec]!.zone).toBe("battlefield");
  });

  it("la défausse d'une carte exilée à la place compte toujours comme une défausse (701.9)", () => {
    const x = partie(recyclable("Défaussée"), fakeCard("Oubli", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Discard a card." }));
    let g = x.g;
    [g] = put(g, "p1", fakeCard("Témoin", { typeLine: "Enchantment", oracleText: "Whenever you discard a card, you gain 3 life." }), 2);
    const pv = g.players.p1!.life;
    g = lancer(g, x.ids[1]!);
    for (let i = 0; i < 20 && (g.stack.length > 0 || g.replacementChoice); i++) {
      const c = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice);
      if (c) g = act(g, "p1", { type: "chooseCards", cardId: c.instanceId, cardIds: [x.ids[0]!] });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[x.ids[0]!]!.zone).toBe("exile");
    expect(g.players.p1!.life).toBe(pv + 3);
  });
});

describe("Grishnákh, Brash Instigator", () => {
  const gris = () => real("Grishnákh, Brash Instigator", { power: "1", toughness: "1" });
  function partie(armee = false) {
    let g = toMain(newTestGame(2));
    let petit: string, gros: string, legende: string, mien: string, id: string;
    let arm = "";
    [g, petit] = put(g, "p2", creature("Petit", 2, 2), 0);
    [g, gros] = put(g, "p2", creature("Gros", 3, 3), 1);
    [g, legende] = put(g, "p2", creature("Légende", 1, 1, { typeLine: "Legendary Creature — Elf" }), 2);
    // Une seconde cible légale : le joueur a un vrai choix.
    [g] = put(g, "p2", creature("Autre petit", 1, 1), 3);
    [g, mien] = put(g, "p1", creature("Mien", 1, 1), 0);
    if (armee) [g, arm] = put(g, "p1", creature("Armée", 1, 1, { typeLine: "Creature — Zombie Army" }), 1);
    g = structuredClone(g);
    g.cards[petit]!.tapped = true;
    [g, id] = inHand(g, "p1", gris(), 2);
    g = regler(lancer(g, id));
    return { g, petit, gros, legende, mien, arm };
  }
  const capacite = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;

  it("la capacité réflexe vise une créature non légendaire de force au plus celle de l'Armée", () => {
    const x = partie();
    const cap = capacite(x.g);
    for (const id of [x.gros, x.legende, x.mien]) refuse(x.g, "p1", { type: "chooseTargets", cardId: cap.instanceId, targets: [carte(id)] });
    let g = act(x.g, "p1", { type: "chooseTargets", cardId: cap.instanceId, targets: [carte(x.petit)] });
    g = regler(g);
    expect(g.cards[x.petit]!).toMatchObject({ controllerId: "p1", tapped: false });
    g = etape(g, "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.petit, defender: "p2" }] });
    g = advanceUntil(g, (e) => e.turn.activePlayerId === "p2", 40);
    expect(g.cards[x.petit]!.controllerId).toBe("p2");
  });

  it("une Armée plus grande permet de prendre plus gros", () => {
    const x = partie(true);
    const g = regler(act(x.g, "p1", { type: "chooseTargets", cardId: capacite(x.g).instanceId, targets: [carte(x.gros)] }));
    expect(g.cards[x.arm]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[x.gros]!.controllerId).toBe("p1");
  });

  it("la force est revue à la résolution : Armée partie = sa dernière force, cible grandie = sans effet", () => {
    const x = partie();
    const vise = act(x.g, "p1", { type: "chooseTargets", cardId: capacite(x.g).instanceId, targets: [carte(x.petit)] });
    const armee = vise.players.p1!.zones.battlefield.find((id) => /Army/.test(vise.cardData[vise.cards[id]!.cardId]!.typeLine))!;
    expect(armee).toBeTruthy();
    let g = act(vise, "p1", { type: "moveCard", cardId: armee, to: "graveyard", force: true });
    expect(regler(g).cards[x.petit]!.controllerId).toBe("p1");
    g = structuredClone(vise);
    g.cards[x.petit]!.counters["+1/+1"] = 1;
    expect(regler(g).cards[x.petit]!.controllerId).toBe("p2");
  });
});

describe("Illusionist's Gambit", () => {
  /** p1 attaque p2 avec A et B ; C reste en arrière ; p2 lance le Gambit pendant la déclaration des bloqueurs. */
  function partie(joueurs = 3) {
    let g = toMain(newTestGame(joueurs));
    let a: string, b: string, c: string, mur: string, w: string;
    [g, a] = put(g, "p1", creature("Attaquant A", 3, 3), 0);
    [g, b] = put(g, "p1", creature("Attaquant B", 2, 2), 1);
    [g, c] = put(g, "p1", creature("Resté C", 1, 1), 2);
    [g, mur] = put(g, "p2", creature("Mur", 0, 5), 0);
    [g, w] = inHand(g, "p2", real("Illusionist's Gambit"), 0);
    refuse(g, "p2", { type: "castSpell", cardId: w });
    g = etape(g, "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p2" }] });
    for (let i = 0; i < 6 && g.turn.step !== "declareBlockers"; i++) g = g.priority ? act(g, g.priority.playerId, { type: "passPriority" }) : etape(g, "declareBlockers");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: mur, attackerId: a }] });
    for (let i = 0; i < 4 && g.priority && g.priority.playerId !== "p2"; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    return { g, a, b, c, w };
  }
  function resolu(joueurs = 3) {
    const x = partie(joueurs);
    const pv = x.g.players.p2!.life;
    const g = regler(lancer(x.g, x.w, "p2"));
    return { ...x, g, pv };
  }
  const versCombat = (g: GameState) => {
    for (let i = 0; i < 30 && !(g.turn.step === "declareAttackers" && (g.turn.combats ?? 0) === 2); i++) {
      g = g.stack.length > 0 && g.priority ? act(g, g.priority.playerId, { type: "passPriority" }) : act(g, g.priority?.playerId ?? "p1", { type: "nextStep" });
    }
    expect(g.turn.step).toBe("declareAttackers");
    return g;
  };

  it("retire et dégage les attaquants : pas de blessures, puis un combat de plus", () => {
    const x = resolu();
    expect(x.g.combat!.attackers).toEqual({});
    expect([x.a, x.b].map((id) => x.g.cards[id]!.tapped)).toEqual([false, false]);
    const g = versCombat(x.g);
    expect(g.players.p2!.life).toBe(x.pv);
  });

  it("ces créatures attaquent si elles le peuvent, mais pas le lanceur ni ses planeswalkers ; les autres sont libres", () => {
    const x = resolu();
    let g = x.g;
    let pw: string;
    [g, pw] = put(g, "p2", fakeCard("Jace", { typeLine: "Legendary Planeswalker — Jace", loyalty: "3" }), 1);
    g = versCombat(g);
    refuse(g, "p1", { type: "declareAttackers", attackers: [] });
    refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.a, defender: "p3" }] });
    refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.a, defender: "p2" }, { cardId: x.b, defender: "p3" }] });
    refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.a, defender: "p2", permanent: pw }, { cardId: x.b, defender: "p3" }] });
    const bot = chooseBotAction(g, "p1");
    expect(bot?.type === "declareAttackers" && bot.attackers.filter((k) => k.cardId !== x.c).map((k) => k.defender)).toEqual(["p3", "p3"]);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.a, defender: "p3" }, { cardId: x.b, defender: "p3" }, { cardId: x.c, defender: "p2" }] });
    expect(Object.keys(g.combat!.attackers).length).toBe(3);
  });

  it("à deux joueurs, elles n'ont personne à attaquer : rien d'obligatoire", () => {
    const x = resolu(2);
    let g = versCombat(x.g);
    refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.a, defender: "p2" }] });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.c, defender: "p2" }] });
    expect(Object.keys(g.combat!.attackers)).toEqual([x.c]);
  });

  it("une créature engagée ou revenue entre-temps n'est pas obligée ; l'obligation ne dure que ce combat", () => {
    const x = resolu();
    let g = structuredClone(x.g);
    g.cards[x.b]!.tapped = true;
    g = act(g, "p1", { type: "moveCard", cardId: x.a, to: "exile", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: x.a, to: "battlefield", force: true });
    g = versCombat(g);
    expect(g.turn.attaqueObligee!.ids).toEqual([x.b]);
    g = act(g, "p1", { type: "declareAttackers", attackers: [] });
    g = endTurn(g, "p1");
    expect(g.turn.attaqueObligee).toBeUndefined();
    expect(g.turn.extraCombatObligees).toBeUndefined();
  });

  it("ne se lance pas pendant son propre tour ni à une autre étape", () => {
    let g = toMain(newTestGame(2));
    let w: string, a: string;
    [g, w] = inHand(g, "p1", real("Illusionist's Gambit"), 0);
    [g, a] = put(g, "p1", creature("A", 1, 1), 1);
    g = act(etape(g, "declareAttackers"), "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    refuse(g, "p1", { type: "castSpell", cardId: w });
    g = etape(g, "declareBlockers");
    refuse(g, "p1", { type: "castSpell", cardId: w });
  });
});
