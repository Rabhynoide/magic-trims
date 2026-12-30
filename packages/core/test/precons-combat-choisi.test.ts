import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { timeoutAction } from "../src/clock.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { cardTypeLine } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { act, creature, inHand, inLibrary, mana, put, refuse, toMain } from "./argentum-helpers.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Les six dernières cartes délicates qui manquaient seules à un préconstruit (textes Oracle exacts).

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}
const carte = (id: string) => ({ kind: "card" as const, id });
type Choix = NonNullable<GameState["replacementChoice"]>;

/** Passe la priorité et répond aux questions jusqu'à ce que la pile soit vide. */
function regler(g: GameState, choix: (c: Choix, g: GameState) => string = (c) => c.recommended, max = 80): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice, g) });
    else if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision)) {
      const c = g.stack.map((id) => g.cards[id]!).find((k) => k.ability?.awaitingDecision)!;
      g = act(g, c.controllerId, { type: "decideOptional", cardId: c.instanceId, accept: false });
    } else if (g.stack.some((id) => g.cards[id]!.cardChoice)) return g;
    else if (g.stack.length > 0 && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    else return g;
  }
  return g;
}
/** Répond aux questions dans l'ordre donné. */
const suite = (...ids: string[]) => () => ids.shift() ?? "fini";
const lancer = (g: GameState, id: string, p = "p1", plus = {}) => act(g, p, { type: "castSpell", cardId: id, ...plus });
const etape = (g: GameState, to: "declareAttackers" | "declareBlockers") => act(g, g.turn.activePlayerId, { type: "nextStep", to });
const attaquer = (g: GameState, ids: string[], defender = "p2") => act(etape(g, "declareAttackers"), g.turn.activePlayerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });

const CARTES = ["Master Warcraft", "Berserker's Frenzy", "Brutal Hordechief", "Dune Chanter", "Chorus of the Conclave", "Havengul Lich"];
it.each(CARTES)("%s est gérée", (n) => expect(cardSupport(real(n))).toEqual({ level: "full", unknown: [] }));

describe("Master Warcraft", () => {
  function partie(extra: Partial<CardData> = {}) {
    let g = toMain(newTestGame(3));
    let a: string, b: string, d: string, e: string, w: string;
    [g, a] = put(g, "p1", creature("Attaquant A", 3, 3), 0);
    [g, b] = put(g, "p1", creature("Attaquant B", 2, 2, extra), 1);
    [g, d] = put(g, "p2", creature("Bloqueur D", 1, 1), 0);
    [g, e] = put(g, "p2", creature("Bloqueur E", 5, 5), 1);
    [g, w] = inHand(g, "p3", real("Master Warcraft"), 0);
    return { g: regler(lancer(g, w, "p3")), a, b, d, e };
  }

  it("le lanceur choisit le groupe, le joueur actif choisit qui est attaqué", () => {
    const x = partie();
    let g = etape(x.g, "declareAttackers");
    expect(g.replacementChoice?.playerId).toBe("p3");
    g = regler(g, suite(x.b, "fini"));
    expect(g.combat!.attaqueChoisie!.ids).toEqual([x.b]);
    refuse(g, "p1", { type: "declareAttackers", attackers: [] });
    refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.a, defender: "p2" }] });
    refuse(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: x.b, defender: "p3" }] });
    expect(g.combat!.attackers).toEqual({ [x.b]: "p3" });
  });

  it("personne n'attaque si le lanceur ne choisit aucune créature", () => {
    const g = regler(etape(partie().g, "declareAttackers"), suite("fini"));
    expect(g.combat?.attackersDeclared ?? true).toBe(true);
    expect(Object.keys(g.combat?.attackers ?? {})).toEqual([]);
  });

  it("le lanceur ne peut pas laisser de côté une créature qui doit attaquer (508.1d)", () => {
    const x = partie({ oracleText: "Attaquant B attacks each combat if able." });
    let g = etape(x.g, "declareAttackers");
    expect(g.replacementChoice!.options.map((o) => o.id)).not.toContain("fini");
    g = regler(g, suite(x.b, "fini"));
    expect(g.combat!.attaqueChoisie!.ids).toEqual([x.b]);
  });

  it("le lanceur déclare aussi les bloqueurs du défenseur, qui ne le peut plus", () => {
    const x = partie();
    let g = regler(etape(x.g, "declareAttackers"), suite(x.a, x.b, "fini"));
    g = act(g, "p1", { type: "declareAttackers", attackers: [x.a, x.b].map((cardId) => ({ cardId, defender: "p2" })) });
    g = etape(regler(g), "declareBlockers");
    expect(viewFor(g, "p2").blocagesDelegues).toEqual({ p2: "p3" });
    expect(timeoutAction(g, "p3")).toEqual({ type: "declareBlockers", blocks: [], pour: "p2" });
    refuse(g, "p2", { type: "declareBlockers", blocks: [] });
    refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: x.e, attackerId: x.a }] });
    g = act(g, "p3", { type: "declareBlockers", pour: "p2", blocks: [{ cardId: x.d, attackerId: x.a }] });
    expect(g.combat!.blocksDeclared).toContain("p2");
    expect(g.combat!.blockers[x.d]).toBeDefined();
  });

  it("un bot suit le groupe choisi", () => {
    const x = partie();
    let g = regler(etape(x.g, "declareAttackers"), suite(x.b, "fini"));
    expect(timeoutAction(g, "p1")).toMatchObject({ type: "declareAttackers", attackers: [{ cardId: x.b }] });
    for (let i = 0; i < 5 && !g.combat?.attackersDeclared; i++) {
      const acteur = g.priority?.playerId ?? "p1";
      g = act(g, acteur, chooseBotAction(g, acteur) ?? { type: "passPriority" });
    }
    expect(Object.keys(g.combat!.attackers)).toEqual([x.b]);
  });

  it("ne se lance plus une fois les attaquants déclarés, ni après un premier combat", () => {
    let g = toMain(newTestGame(2));
    let a: string, w: string;
    [g, a] = put(g, "p1", creature("Attaquant", 3, 3));
    [g, w] = inHand(g, "p1", real("Master Warcraft"));
    g = attaquer(g, [a]);
    refuse(g, "p1", { type: "castSpell", cardId: w });
    g = act(regler(g), "p1", { type: "nextStep", to: "main2" });
    refuse(g, "p1", { type: "castSpell", cardId: w });
  });
});

describe("Coûts d'attaque et de blocage : jamais obligatoires", () => {
  const PRISON = fakeCard("Ghostly Prison", { typeLine: "Enchantment", oracleText: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you." });
  const ARCHANGE = creature("Archangel of Tithes", 3, 5, { oracleText: "As long as this creature is attacking, creatures can't block unless their controller pays {1} for each of those creatures." });

  it("le joueur actif refuse de payer : le lanceur choisit un nouveau groupe", () => {
    let g = toMain(newTestGame(2));
    let a: string, w: string;
    [g, a] = put(g, "p1", creature("Attaquant", 3, 3), 0);
    [g] = put(g, "p2", PRISON, 0);
    [g, w] = inHand(g, "p2", real("Master Warcraft"), 1);
    g = regler(etape(regler(lancer(g, w, "p2")), "declareAttackers"), suite(a, "fini"));
    expect(g.combat!.attaqueChoisie!.ids).toEqual([a]);
    g = act(g, "p1", { type: "declareAttackers", attackers: [] });
    g = regler(g, suite("fini"));
    expect(g.combat?.attackersDeclared ?? true).toBe(true);
    expect(Object.keys(g.combat?.attackers ?? {})).toEqual([]);
  });

  it("le défenseur refuse de payer pour bloquer : nouvelle déclaration sans cette créature", () => {
    for (const paie of [true, false]) {
      let g = toMain(newTestGame(2));
      let ange: string, d: string, w: string;
      [g, ange] = put(g, "p1", ARCHANGE, 0);
      [g, d] = put(g, "p2", creature("Bloqueur", 1, 1), 0);
      [g, w] = inHand(g, "p1", real("Master Warcraft"), 1);
      g = etape(regler(attaquer(regler(lancer(g, w)), [ange])), "declareBlockers");
      g = mana(g, "p2", "G");
      g = act(g, "p1", { type: "declareBlockers", pour: "p2", blocks: [{ cardId: d, attackerId: ange }] });
      expect(g.replacementChoice?.playerId).toBe("p2");
      g = act(g, "p2", { type: "chooseReplacement", optionId: paie ? "oui" : "non" });
      if (paie) {
        expect(g.combat!.blockers[d]).toBeDefined();
        expect(g.players.p2!.manaPool.G).toBe(0);
      } else {
        expect(g.combat!.blocksDeclared).not.toContain("p2");
        refuse(g, "p1", { type: "declareBlockers", pour: "p2", blocks: [{ cardId: d, attackerId: ange }] });
        g = act(g, "p1", { type: "declareBlockers", pour: "p2", blocks: [] });
        expect(g.combat!.blocksDeclared).toContain("p2");
      }
    }
  });
});

describe("Brutal Hordechief", () => {
  function partie() {
    let g = toMain(newTestGame(3));
    let h: string, a: string, d: string, e: string, loin: string;
    [g, h] = put(g, "p1", real("Brutal Hordechief", { power: "3", toughness: "3" }), 0);
    [g, a] = put(g, "p1", creature("Attaquant", 4, 4), 1);
    [g, d] = put(g, "p2", creature("Bloqueur D", 1, 1), 0);
    [g, e] = put(g, "p2", creature("Bloqueur E", 1, 1), 1);
    [g, loin] = put(g, "p3", creature("Chez p3", 1, 1), 0);
    g = mana(g, "p1", "RRRRR");
    g = regler(act(g, "p1", { type: "activateAbility", cardId: h, index: 0 }));
    return { g, h, a, d, e, loin };
  }

  it("les créatures adverses doivent bloquer, selon le choix du contrôleur", () => {
    const x = partie();
    let g = etape(regler(attaquer(x.g, [x.a, x.h])), "declareBlockers");
    expect(g.players.p2!.life).toBe(38);
    expect(g.players.p1!.life).toBe(42);
    refuse(g, "p2", { type: "declareBlockers", blocks: [] });
    refuse(g, "p1", { type: "declareBlockers", pour: "p2", blocks: [{ cardId: x.d, attackerId: x.a }] });
    g = act(g, "p1", { type: "declareBlockers", pour: "p2", blocks: [{ cardId: x.d, attackerId: x.a }, { cardId: x.e, attackerId: x.a }] });
    expect(Object.keys(g.combat!.blockers).sort()).toEqual([x.d, x.e].sort());
  });

  it("vaut aussi pour une créature arrivée après la résolution", () => {
    const x = partie();
    let g = x.g;
    let tard: string;
    [g, tard] = put(g, "p2", creature("Tardive", 1, 1), 2);
    g = etape(regler(attaquer(g, [x.a])), "declareBlockers");
    refuse(g, "p1", { type: "declareBlockers", pour: "p2", blocks: [x.d, x.e].map((cardId) => ({ cardId, attackerId: x.a })) });
    act(g, "p1", { type: "declareBlockers", pour: "p2", blocks: [x.d, x.e, tard].map((cardId) => ({ cardId, attackerId: x.a })) });
  });

  it("l'effet cesse à la fin du tour", () => {
    const x = partie();
    const g = endTurn(x.g, "p1");
    expect(viewFor(g, "p1").blocagesDelegues).toBeUndefined();
    expect(g.turn.activePlayerId).toBe("p2");
  });
});

describe("Berserker's Frenzy", () => {
  /** Lance le sort avec chaque graine jusqu'à obtenir une issue où `voulu` est vrai. */
  function lance(voulu: (g: GameState) => boolean) {
    for (let graine = 1; graine < 60; graine++) {
      let g = toMain(newTestGame(2, graine));
      let a: string, d: string, e: string, f: string;
      [g, a] = put(g, "p1", creature("Attaquant", 4, 4), 0);
      [g, d] = put(g, "p2", creature("Bloqueur D", 1, 1), 0);
      [g, e] = put(g, "p2", creature("Bloqueur E", 1, 1), 1);
      [g, f] = inHand(g, "p1", real("Berserker's Frenzy"), 1);
      g = lancer(g, f);
      while (g.stack.length > 0 && !g.replacementChoice) g = act(g, g.priority!.playerId, { type: "passPriority" });
      if (voulu(g)) return { g, a, d, e };
    }
    throw new Error("Aucune graine");
  }

  it("1 à 14 : les créatures choisies doivent bloquer, leur contrôleur choisit comment", () => {
    const x = lance((g) => !!g.replacementChoice);
    let g = regler(x.g, suite(x.d, "fin", "fini", "stop"));
    if (g.replacementChoice) throw new Error(JSON.stringify(g.replacementChoice.options));
    g = etape(regler(attaquer(g, [x.a])), "declareBlockers");
    refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: x.e, attackerId: x.a }] });
    act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: x.d, attackerId: x.a }] });
  });

  it("15 à 20 : le lanceur choisit les blocages", () => {
    const x = lance((g) => !!g.choixDuCombat);
    const g = etape(regler(attaquer(x.g, [x.a])), "declareBlockers");
    refuse(g, "p2", { type: "declareBlockers", blocks: [] });
    act(g, "p1", { type: "declareBlockers", pour: "p2", blocks: [] });
  });
});

describe("Dune Chanter", () => {
  const foret = fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "" });
  const ligne = (g: GameState, id: string) => cardTypeLine(g, g.cards[id]!);

  it("terrains en jeu et cartes de terrain de son propriétaire sont des Déserts, pas ceux des autres", () => {
    let g = toMain(newTestGame(2));
    let enJeu: string, main: string, bib: string, autre: string, chantre: string;
    [g, enJeu] = put(g, "p1", foret, 0);
    [g, main] = inHand(g, "p1", foret, 0);
    [g, bib] = inLibrary(g, "p1", foret, 3);
    [g, autre] = inHand(g, "p2", foret, 0);
    expect(ligne(g, main)).toBe("Basic Land — Forest");
    [g, chantre] = put(g, "p1", real("Dune Chanter", { power: "2", toughness: "4" }), 1);
    for (const id of [enJeu, main, bib]) expect(ligne(g, id)).toBe("Basic Land — Forest Desert");
    expect(ligne(g, autre)).toBe("Basic Land — Forest");
    g = act(g, "p1", { type: "moveCard", cardId: chantre, to: "graveyard", force: true });
    expect(ligne(g, main)).toBe("Basic Land — Forest");
  });

  it("Yuma voit une carte Désert arriver au cimetière, Hazezon permet de la jouer", () => {
    let g = toMain(newTestGame(2));
    let f: string;
    [g] = put(g, "p1", real("Dune Chanter", { power: "2", toughness: "4" }), 0);
    [g] = put(g, "p1", real("Yuma, Proud Protector", { power: "6", toughness: "6" }), 0);
    [g] = put(g, "p1", real("Hazezon, Shaper of Sand", { power: "3", toughness: "3" }), 0);
    [g, f] = inHand(g, "p1", foret, 0);
    g = regler(act(g, "p1", { type: "moveCard", cardId: f, to: "graveyard", force: true }));
    const nommes = (nom: RegExp) => g.players.p1!.zones.battlefield.filter((id) => nom.test(g.cardData[g.cards[id]!.cardId]!.typeLine)).length;
    expect(nommes(/Plant Warrior/)).toBe(1);
    g = regler(act(g, "p1", { type: "playLand", cardId: f }));
    expect(g.cards[f]!.zone).toBe("battlefield");
    expect(nommes(/Sand Warrior/)).toBe(2);
  });

  it("une recherche de « Desert card » trouve n'importe quel terrain", () => {
    let g = toMain(newTestGame(2));
    let f: string, c: string;
    [g] = put(g, "p1", real("Dune Chanter", { power: "2", toughness: "4" }), 0);
    [g, f] = inLibrary(g, "p1", fakeCard("Terrain simple", { typeLine: "Land", oracleText: "{T}: Add {C}.", manaCost: "" }), 5);
    [g, c] = inHand(g, "p1", real("Map the Frontier"), 0);
    g = regler(lancer(g, c));
    const choix = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice)?.cardChoice;
    expect(choix?.options).toContain(f);
  });

  it("« as long as there is a Desert card in your graveyard »", () => {
    let g = toMain(newTestGame(2));
    let naga: string, f: string;
    [g, naga] = put(g, "p1", creature("Hydre", 2, 2, { oracleText: "This creature gets +1/+1 as long as there is a Desert card in your graveyard." }), 0);
    [g, f] = inHand(g, "p1", foret, 0);
    g = act(g, "p1", { type: "moveCard", cardId: f, to: "graveyard", force: true });
    expect(creatureStats(g, g.cards[naga]!).power).toBe(2);
    [g] = put(g, "p1", real("Dune Chanter", { power: "2", toughness: "4" }), 0);
    expect(creatureStats(g, g.cards[naga]!).power).toBe(3);
  });

  it("« Activate only if … there is a Desert card in your graveyard » (Wall of Forgotten Pharaohs)", () => {
    let g = toMain(newTestGame(2));
    let mur: string, f: string;
    [g, mur] = put(g, "p1", creature("Mur", 0, 4, { oracleText: "{T}: This creature deals 1 damage to target player or planeswalker. Activate only if you control a Desert or there is a Desert card in your graveyard." }), 0);
    [g, f] = inHand(g, "p1", foret, 0);
    g = act(g, "p1", { type: "moveCard", cardId: f, to: "graveyard", force: true });
    const tir = { type: "activateAbility" as const, cardId: mur, index: 0, targets: [{ kind: "player" as const, id: "p2" }] };
    refuse(g, "p1", tir);
    [g] = put(g, "p1", real("Dune Chanter", { power: "2", toughness: "4" }), 0);
    act(g, "p1", tir);
  });
});

describe("Chorus of the Conclave", () => {
  function partie(plus: Partial<CardData> = {}) {
    let g = toMain(newTestGame(2));
    let c: string;
    [g] = put(g, "p1", real("Chorus of the Conclave", { power: "3", toughness: "8" }), 0);
    [g, c] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: "{1}{G}", ...plus }), 0);
    return { g: mana(g, "p1", "GGGGG"), c };
  }

  it("le mana payé en plus devient autant de marqueurs +1/+1", () => {
    const { g, c } = partie();
    const q = lancer(g, c);
    expect(q.replacementChoice!.options.map((o) => o.id)).toEqual(["0", "1", "2", "3"]);
    const fin = regler(q, () => "3");
    expect(fin.cards[c]!.counters["+1/+1"]).toBe(3);
    expect(fin.players.p1!.manaPool.G).toBe(0);
  });

  it("rien de plus : aucun marqueur ; un sort qui n'est pas une créature n'est pas concerné", () => {
    const { g, c } = partie();
    expect(regler(lancer(g, c), () => "0").cards[c]!.counters["+1/+1"] ?? 0).toBe(0);
    const y = partie({ typeLine: "Artifact", power: undefined, toughness: undefined });
    expect(lancer(y.g, y.c).replacementChoice).toBeFalsy();
  });

  it("la convocation paie aussi le supplément", () => {
    const x = partie({ oracleText: "Convoke" });
    let g = x.g;
    let aide: string;
    [g, aide] = put(g, "p1", creature("Aide", 1, 1), 1);
    const q = lancer(g, x.c, "p1", { convoke: [aide] });
    expect(q.replacementChoice!.options).toHaveLength(5);
    const fin = regler(q, () => "4");
    expect(fin.cards[x.c]!.counters["+1/+1"]).toBe(4);
    expect(fin.cards[aide]!.tapped).toBe(true);
  });

  it("un sort contrecarré ne garde pas ses marqueurs", () => {
    const { g, c } = partie();
    let h = lancer(g, c);
    h = act(h, "p1", { type: "chooseReplacement", optionId: "2" });
    h = act(h, "p1", { type: "moveCard", cardId: c, to: "graveyard", force: true });
    expect(h.cards[c]!.enterExtraCounters).toBeUndefined();
  });
});

describe("Havengul Lich", () => {
  const mage = creature("Mage", 1, 1, { manaCost: "{B}", oracleText: "{T}: Mage deals 1 damage to any target.\nWhen Mage enters, you gain 1 life." });
  function partie(proprietaire = "p2") {
    let g = toMain(newTestGame(2));
    let l: string, m: string;
    [g, l] = put(g, "p1", real("Havengul Lich", { power: "4", toughness: "4" }), 0);
    [g, m] = inHand(g, proprietaire, mage, 1);
    g = act(g, proprietaire, { type: "moveCard", cardId: m, to: "graveyard", force: true });
    g = mana(g, "p1", "BBB");
    g = regler(act(g, "p1", { type: "activateAbility", cardId: l, index: 0, targets: [carte(m)] }));
    return { g, l, m };
  }

  it("lancer la carte d'un adversaire, puis gagner sa capacité activée avant qu'elle arrive", () => {
    const x = partie();
    let g = lancer(x.g, x.m);
    expect(g.stack).toHaveLength(2);
    g = act(act(g, "p1", { type: "passPriority" }), "p2", { type: "passPriority" });
    expect(g.stack).toEqual([x.m]);
    g = regler(g);
    expect(g.cards[x.m]!.controllerId).toBe("p1");
    const pv = g.players.p2!.life;
    g = regler(act(g, "p1", { type: "activateAbility", cardId: x.l, index: 1, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[x.l]!.tapped).toBe(true);
    expect(g.players.p2!.life).toBe(pv - 1);
  });

  it("l'autorisation et la capacité ne valent que ce tour", () => {
    const x = partie("p1");
    let g = endTurn(x.g, "p1");
    refuse(g, "p1", { type: "castSpell", cardId: x.m });
    g = toMain(endTurn(g, "p2"));
    refuse(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: x.m });
  });

  it("une carte partie du cimetière puis revenue est un nouvel objet (400.7)", () => {
    const x = partie("p1");
    let g = act(x.g, "p1", { type: "moveCard", cardId: x.m, to: "hand", force: true });
    g = lancer(g, x.m);
    expect(g.stack).toEqual([x.m]);
  });
});

describe("« Whenever a <sous-type non créature> you control enters »", () => {
  const entrer = (oracle: string, arrivant: Partial<CardData>) => {
    let g = toMain(newTestGame(2));
    let src: string, id: string;
    [g, src] = put(g, "p1", creature("Source", 2, 2, { oracleText: oracle }), 0);
    [g, id] = inHand(g, "p1", fakeCard("Arrivant", { manaCost: "{0}", ...arrivant }), 0);
    return { g: regler(lancer(g, id)), src, id };
  };

  it("un sanctuaire qui n'est pas une créature déclenche", () => {
    const { g, src } = entrer("Whenever another Shrine you control enters, put a +1/+1 counter on this creature.", { typeLine: "Legendary Enchantment — Shrine" });
    expect(creatureStats(g, g.cards[src]!).power).toBe(3);
  });

  it("Kolodin : c'est le véhicule arrivé qui devient une créature-artefact, pas la source", () => {
    const { g, src, id } = entrer("Whenever a Vehicle you control enters, it becomes an artifact creature until end of turn.", { typeLine: "Artifact — Vehicle", power: "4", toughness: "4", oracleText: "Crew 2" });
    expect(cardTypeLine(g, g.cards[id]!)).toMatch(/Creature/);
    expect(cardTypeLine(g, g.cards[src]!)).not.toMatch(/Artifact/);
  });
});
