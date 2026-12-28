import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, refuse, toMain } from "./argentum-helpers.js";
import lot from "./lots/imblocables-1.json" with { type: "json" };

// « Ne peut pas être bloquée » (509.1b), prévision (702.57) et étapes sautées (500.11, 614.10) : exécution, sur les textes Oracle exacts du lot.

function vraie(name: string): CardData {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((x) => x.carte.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c.carte;
}
const cible = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });
const activer = (g: GameState, cardId: string, index: number, plus: object = {}) => act(g, "p1", { type: "activateAbility", cardId, index, ...plus } as GameAction);

/** Résout la pile ; `oui` : payer ou accepter ; `choix` : l'objet choisi. */
function regler(g: GameState, oui = true, choix?: string): GameState {
  for (let i = 0; i < 80; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      const id = q.options.find((o) => o.id === choix)?.id ?? (q.options.some((o) => o.id === "yes") ? (oui ? "yes" : "no") : q.options[0]!.id);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: id });
      continue;
    }
    if (g.stack.length === 0) return g;
    const regard = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (regard) {
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] } as GameAction);
      continue;
    }
    const main = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (main) {
      g = act(g, main.cardChoice!.playerId ?? main.controllerId, { type: "chooseCards", cardId: main.instanceId, cardIds: oui ? main.cardChoice!.options.slice(0, 1) : [] } as GameAction);
      continue;
    }
    const attente = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (attente) g = act(g, attente.ability!.decider ?? attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: oui, ...(choix ? { choice: choix } : {}) });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
/** p1 attaque p2 avec `a`, puis les déclencheurs se règlent. */
function attaquer(g: GameState, a: string, oui = true, choix?: string): GameState {
  g = act(regler(g), "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
  return regler(g, oui, choix);
}
/** L'erreur du blocage de `a` par `ids`, ou `null` s'il passe. */
function bloquer(g: GameState, a: string, ids: string[]): string | null {
  if (g.turn.step !== "declareBlockers") g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  const r = applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: ids.map((cardId) => ({ cardId, attackerId: a })) } });
  return r.ok ? null : r.error;
}
function table(p1: CardData[], p2: CardData[]): { g: GameState; a: string[]; b: string[] } {
  let g = toMain(newTestGame(2));
  const a: string[] = [];
  const b: string[] = [];
  for (const [pid, liste, ids] of [["p1", p1, a], ["p2", p2, b]] as const)
    for (const c of liste) {
      const [h, id] = put(g, pid, c);
      g = h;
      ids.push(id);
    }
  return { g, a, b };
}
const mur = (nom = "Mur", types = "Creature — Wall") => fakeCard(nom, { typeLine: types, power: "0", toughness: "4", oracleText: "" });
const ours = (nom = "Ours", types = "Creature — Bear") => fakeCard(nom, { typeLine: types, power: "2", toughness: "2", oracleText: "" });

describe("Conditions sur le joueur défenseur", () => {
  it("Tanglewalker : seulement si le défenseur contrôle un terrain-artefact", () => {
    for (const [terrain, bloquable] of [["Artifact Land", false], ["Land", true]] as const) {
      const { g, a, b } = table([vraie("Tanglewalker"), ours()], [ours("B"), fakeCard("Terre", { typeLine: terrain, oracleText: "" })]);
      expect(bloquer(attaquer(g, a[1]!), a[1]!, [b[0]!]) === null).toBe(bloquable);
    }
  });
  it("Graxiplon : bloquable seulement avec trois créatures qui partagent un type", () => {
    const deux = table([vraie("Graxiplon")], [ours("B1"), ours("B2"), mur()]);
    expect(bloquer(attaquer(deux.g, deux.a[0]!), deux.a[0]!, [deux.b[0]!])).not.toBeNull();
    const trois = table([vraie("Graxiplon")], [ours("B1"), ours("B2"), ours("B3")]);
    expect(bloquer(attaquer(trois.g, trois.a[0]!), trois.a[0]!, [trois.b[0]!])).toBeNull();
  });
  it("Hooded Horror : imbloquable tant que le défenseur a le plus de créatures, à égalité aussi", () => {
    const egal = table([vraie("Hooded Horror")], [ours()]);
    expect(bloquer(attaquer(egal.g, egal.a[0]!), egal.a[0]!, [egal.b[0]!])).not.toBeNull();
    const moins = table([vraie("Hooded Horror"), ours("X")], [ours()]);
    expect(bloquer(attaquer(moins.g, moins.a[0]!), moins.a[0]!, [moins.b[0]!])).toBeNull();
  });
  it("Tromokratis : toutes les créatures ou aucune ; défense talismanique hors du combat", () => {
    const { g, a, b } = table([vraie("Tromokratis")], [ours("B1"), ours("B2")]);
    expect(hasKeyword(g, g.cards[a[0]!]!, "Hexproof")).toBe(true);
    const h = attaquer(g, a[0]!);
    expect(hasKeyword(h, h.cards[a[0]!]!, "Hexproof")).toBe(false);
    expect(bloquer(h, a[0]!, [b[0]!])).not.toBeNull();
    expect(bloquer(h, a[0]!, b)).toBeNull();
  });
  it("Ogre Marauder : le défenseur sacrifie une créature, ou ne peut pas bloquer", () => {
    const { g, a, b } = table([vraie("Ogre Marauder")], [ours("B1"), ours("B2")]);
    const refus = attaquer(g, a[0]!, false);
    expect(bloquer(refus, a[0]!, [b[0]!])).not.toBeNull();
    const paye = attaquer(g, a[0]!, true, b[1]!);
    expect(paye.cards[b[1]!]!.zone).toBe("graveyard");
    expect(bloquer(paye, a[0]!, [b[0]!])).toBeNull();
  });
});

describe("Bloqueurs décrits", () => {
  it("Doorman et Tower of Coireall : les Murs", () => {
    const t = table([vraie("Tower of Coireall"), ours()], [mur(), ours("B")]);
    let g = regler(activer(t.g, t.a[0]!, 0, { targets: [cible(t.a[1]!)] }));
    g = attaquer(g, t.a[1]!);
    expect(bloquer(g, t.a[1]!, [t.b[0]!])).not.toBeNull();
    expect(bloquer(g, t.a[1]!, [t.b[1]!])).toBeNull();
  });
  it("Kor Castigator : les Eldrazi Scions, pas les autres Eldrazi", () => {
    const t = table([vraie("Kor Castigator")], [ours("Scion", "Creature — Eldrazi Scion"), ours("Eldrazi", "Creature — Eldrazi")]);
    const g = attaquer(t.g, t.a[0]!);
    expect(bloquer(g, t.a[0]!, [t.b[0]!])).not.toBeNull();
    expect(bloquer(g, t.a[0]!, [t.b[1]!])).toBeNull();
  });
  it("Secret Tunnel : les deux cibles partagent un type de créature", () => {
    const t = table([vraie("Secret Tunnel"), ours("A1"), ours("A2"), mur()], []);
    const g = mana(t.g, "p1", "CCCC");
    const index = 0;
    expect(refuse(g, "p1", { type: "activateAbility", cardId: t.a[0]!, index, targets: [cible(t.a[1]!), cible(t.a[3]!)] } as GameAction)).toMatch(/type de créature/);
    const h = regler(activer(g, t.a[0]!, index, { targets: [cible(t.a[1]!), cible(t.a[2]!)] }));
    expect(h.cards[t.a[0]!]!.tapped).toBe(true);
  });
});

describe("Coûts qui engagent ou rendent un autre permanent", () => {
  it("Sure-Footed Infiltrator : un autre Rogue, jamais lui-même", () => {
    const t = table([vraie("Sure-Footed Infiltrator"), ours("R", "Creature — Rogue")], [ours("B")]);
    expect(refuse(t.g, "p1", { type: "activateAbility", cardId: t.a[0]!, index: 0, tap: [t.a[0]!] } as GameAction)).toMatch(/autre permanent/);
    let g = regler(activer(t.g, t.a[0]!, 0, { tap: [t.a[1]!] }));
    expect(g.cards[t.a[1]!]!.tapped).toBe(true);
    g = attaquer(g, t.a[0]!);
    expect(bloquer(g, t.a[0]!, [t.b[0]!])).not.toBeNull();
  });
  it("Biblioplex Kraken : renvoyer une autre créature pour être imbloquable, ou refuser", () => {
    const t = table([vraie("Biblioplex Kraken"), ours("Rendu")], [ours("B")]);
    const oui = attaquer(t.g, t.a[0]!, true);
    expect(oui.cards[t.a[1]!]?.zone ?? "hand").toBe("hand");
    expect(bloquer(oui, t.a[0]!, [t.b[0]!])).not.toBeNull();
    const non = attaquer(t.g, t.a[0]!, false);
    expect(non.cards[t.a[1]!]!.zone).toBe("battlefield");
    expect(bloquer(non, t.a[0]!, [t.b[0]!])).toBeNull();
  });
});

describe("Capacités retardées sur la créature ciblée", () => {
  it("Goblin Sappers : la créature ciblée et le Gobelin sont détruits à la fin du combat", () => {
    const t = table([vraie("Goblin Sappers"), ours()], [ours("B")]);
    let g = regler(activer(mana(t.g, "p1", "RR"), t.a[0]!, 0, { targets: [cible(t.a[1]!)] }));
    g = attaquer(g, t.a[1]!);
    expect(bloquer(g, t.a[1]!, [t.b[0]!])).not.toBeNull();
    expect(g.cards[t.a[0]!]!.zone).toBe("battlefield");
    g = regler(act(g, "p1", { type: "nextStep", to: "main2" }));
    expect(g.cards[t.a[0]!]!.zone).toBe("graveyard");
    expect(g.cards[t.a[1]!]!.zone).toBe("graveyard");
  });
  it("Karakyk Guardian perd la défense talismanique dès qu'il a infligé des blessures", () => {
    const t = table([vraie("Karakyk Guardian")], []);
    expect(hasKeyword(t.g, t.g.cards[t.a[0]!]!, "Hexproof")).toBe(true);
    let g = attaquer(t.g, t.a[0]!);
    g = regler(act(g, "p1", { type: "nextStep", to: "main2" }));
    expect(g.players.p2!.life).toBeLessThan(40);
    expect(hasKeyword(g, g.cards[t.a[0]!]!, "Hexproof")).toBe(false);
  });
  it("Tail Swipe : la créature que tu contrôles est la première cible, puis les deux se battent", () => {
    const t = table([ours("A")], [ours("B")]);
    const [h, id] = inHand(t.g, "p1", { ...vraie("Tail Swipe"), manaCost: "" });
    const g = regler(act(h, "p1", { type: "castSpell", cardId: id, targets: [cible(t.a[0]!), cible(t.b[0]!)] } as GameAction));
    expect(g.cards[t.a[0]!]!.zone).toBe("battlefield");
    expect(creatureStats(g, g.cards[t.a[0]!]!).power).toBe(3);
    expect(g.cards[t.b[0]!]!.zone).toBe("graveyard");
  });
  it("Riverfall Mimic : seulement un sort à la fois bleu et rouge", () => {
    for (const [colors, force] of [[["U"], 2], [["U", "R"], 3]] as [string[], number][]) {
      const t = table([{ ...vraie("Riverfall Mimic"), power: "2", toughness: "1" }], []);
      const [h, id] = inHand(t.g, "p1", fakeCard("Sort", { typeLine: "Instant", manaCost: "", manaValue: 0, colors, oracleText: "You gain 1 life." }));
      const g = regler(act(h, "p1", { type: "castSpell", cardId: id } as GameAction));
      expect(creatureStats(g, g.cards[t.a[0]!]!).power).toBe(force);
    }
  });
});

describe("Prévision (702.57)", () => {
  it("pendant son entretien, une fois par tour, et la carte reste révélée en main jusqu'à l'étape suivante", () => {
    let [g, id] = inHand(toMain(newTestGame(2)), "p1", vraie("Writ of Passage"));
    const [h, ours1] = put(g, "p1", ours(), 1);
    g = mana(h, "p1", "UUUU");
    const prevoir = { type: "activateAbility", cardId: id, index: 0, targets: [cible(ours1)] } as GameAction;
    expect(g.turn.step).not.toBe("upkeep");
    expect(refuse(g, "p1", prevoir)).toMatch(/entretien/);
    g = structuredClone(g);
    g.turn.step = "upkeep";
    g = act(g, "p1", prevoir);
    expect(g.cards[id]!.zone).toBe("hand");
    expect(g.cards[id]!.revealedTo).toContain("p2");
    g = regler(g);
    expect(refuse(g, "p1", prevoir)).toMatch(/tour/);
    g = toMain(g);
    expect(g.cards[id]!.revealedTo).not.toContain("p2");
  });
  it("Steeling Stance (éphémère) : la prévision ne fait pas partie du sort", () => {
    const t = table([ours("A")], []);
    const [h, id] = inHand(t.g, "p1", { ...vraie("Steeling Stance"), manaCost: "" });
    const g = regler(act(h, "p1", { type: "castSpell", cardId: id } as GameAction));
    expect(creatureStats(g, g.cards[t.a[0]!]!).power).toBe(3);
  });
});

describe("Étapes, phases et tours sautés", () => {
  /** Lance une carte du lot de sa main, sans coût. */
  const lancer = (g: GameState, name: string, targets: object[] = []) => {
    const [h, id] = inHand(g, "p1", { ...vraie(name), manaCost: "" });
    return regler(act(h, "p1", { type: "castSpell", cardId: id, targets } as GameAction));
  };
  /** Avance jusqu'à la phase principale du joueur suivant. */
  const tourSuivant = (g: GameState) => {
    const avant = g.turn.number;
    for (let i = 0; i < 60 && !(g.turn.number > avant && g.turn.step === "main1"); i++) {
      const p = g.players[g.turn.activePlayerId]!;
      const trop = p.zones.hand.length - 7;
      if (g.turn.step === "cleanup" && trop > 0) g = act(g, p.id, { type: "discardToHandSize", cardIds: p.zones.hand.slice(0, trop) } as GameAction);
      else g = regler(act(g, p.id, { type: "nextStep" }));
    }
    return g;
  };
  it("Fatigue : le joueur ciblé ne pioche pas à son prochain tour, puis repioche", () => {
    let g = lancer(toMain(newTestGame(2)), "Fatigue", [joueur("p2")]);
    const main = g.players.p2!.zones.hand.length;
    g = tourSuivant(g);
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.players.p2!.zones.hand.length).toBe(main);
    g = tourSuivant(tourSuivant(g));
    expect(g.players.p2!.zones.hand.length).toBe(main + 1);
  });
  it("Empty City Ruse : aucune phase de combat au prochain tour de l'adversaire", () => {
    let g = tourSuivant(lancer(toMain(newTestGame(2)), "Empty City Ruse", [joueur("p2")]));
    expect(g.turn.activePlayerId).toBe("p2");
    g = regler(act(g, "p2", { type: "nextStep" }));
    expect(g.turn.step).toBe("main2");
  });
  it("Eater of Days : son contrôleur saute ses deux prochains tours", () => {
    let g = lancer(toMain(newTestGame(2)), "Eater of Days");
    const actifs: string[] = [];
    for (let i = 0; i < 4; i++) actifs.push((g = tourSuivant(g)).turn.activePlayerId);
    expect(actifs).toEqual(["p2", "p2", "p2", "p1"]);
  });
  it("Stasis : personne ne dégage pendant son étape de dégagement", () => {
    const t = table([vraie("Stasis")], [ours()]);
    let g = structuredClone(t.g);
    g.cards[t.b[0]!]!.tapped = true;
    g = tourSuivant(g);
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.cards[t.b[0]!]!.tapped).toBe(true);
  });
  it("Eon Hub : pas d'entretien, donc aucun déclencheur d'entretien", () => {
    const veilleur = fakeCard("Veilleur", { typeLine: "Enchantment", oracleText: "At the beginning of your upkeep, you gain 1 life." });
    const avec = table([vraie("Eon Hub")], [veilleur]);
    expect(tourSuivant(avec.g).players.p2!.life).toBe(40);
    const sans = table([], [veilleur]);
    expect(tourSuivant(sans.g).players.p2!.life).toBe(41);
  });
});

it("les cartes du lot sont gérées", () => {
  for (const { carte } of lot.cartes as unknown as { carte: CardData }[]) expect(cardSupport(carte).level, carte.name).toBe("full");
});
