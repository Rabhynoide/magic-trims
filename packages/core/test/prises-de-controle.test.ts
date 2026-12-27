import { describe, expect, it } from "vitest";
import { characteristics } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import blocage from "./lots/blocage-1.json" with { type: "json" };
import lot from "./lots/prises-de-controle-1.json" with { type: "json" };
import { applyAction, type GameAction } from "./preparation.js";

// « … gains control of … » (613.1b) : qui prend le contrôle, de quoi et pour combien de temps, sur le texte Oracle exact des cartes du lot.

const essai = (g: GameState, actorId: string, action: GameAction) => applyAction(g, { actorId, action });

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = essai(g, actorId, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function real(name: string): CardData {
  const c = [lot, blocage].flatMap((l) => (l as unknown as { cartes: { carte: CardData }[] }).cartes).find((x) => x.carte.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c.carte;
}

const creature = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", colors: ["G"], manaCost: "{1}{G}", ...extra });

function enMain(g: GameState, p: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function poser(g: GameState, p: string, card: CardData): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = act(g, p, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

const choixDeCarte = (g: GameState) => g.stack.map((id) => g.cards[id]).find((c) => c?.cardChoice);

/** Résout la pile ; `choix` : cible ou carte donnée dès qu'on la demande. */
function resoudre(g: GameState, choix?: { kind: "card" | "player"; id: string }): GameState {
  for (let i = 0; i < 80; i++) {
    const attente = g.stack.map((id) => g.cards[id]).find((c) => c?.ability?.needsTargets);
    const regard = g.stack.map((id) => g.cards[id]).find((c) => c?.scry && !c.scry.done);
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: [...g.triggerOrder[0]!.ids] });
    else if (regard) g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] });
    else if (g.cards[g.stack.at(-1) ?? ""]?.ability?.awaitingDecision) g = act(g, g.cards[g.stack.at(-1)!]!.controllerId, { type: "decideOptional", cardId: g.stack.at(-1)!, accept: true });
    else if (attente) g = act(g, attente.controllerId, { type: "chooseTargets", cardId: attente.instanceId, targets: choix ? [choix] : [] });
    else if (choixDeCarte(g)) g = act(g, choixDeCarte(g)!.controllerId, { type: "chooseCards", cardId: choixDeCarte(g)!.instanceId, cardIds: [choixDeCarte(g)!.cardChoice!.options[0]!] });
    else if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: "yes" });
    else if (g.priority && g.stack.length > 0) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}

const mana = (g: GameState, p = "p1") => {
  g = structuredClone(g);
  g.players[p]!.manaPool = { W: 20, U: 20, B: 20, R: 20, G: 20, C: 20 };
  return g;
};
const depart = (joueurs = 2) => mana(act(newTestGame(joueurs), "p1", { type: "nextStep", to: "main1" }));
const carte = (id: string) => ({ kind: "card" as const, id });
const active = (g: GameState, id: string, index: number, cible?: string) => resoudre(act(g, "p1", { type: "activateAbility", cardId: id, index, ...(cible ? { targets: [carte(cible)] } : {}) }));
const etat = (g: GameState, id: string) => characteristics(g, g.cards[id]!);
const pt = (g: GameState, id: string) => [etat(g, id).power, etat(g, id).toughness];
const lancer = (g: GameState, card: CardData, cible?: string): [GameState, string] => {
  let id: string;
  [g, id] = enMain(g, "p1", card);
  return [resoudre(act(g, "p1", { type: "castSpell", cardId: id, ...(cible ? { targets: [carte(cible)] } : {}) }), cible ? carte(cible) : undefined), id];
};

const chef = (g: GameState, id: string) => g.cards[id]!.controllerId;
/** Passe les tours jusqu'à l'entretien de ce joueur (déclencheurs sur la pile, pas encore résolus). */
const entretien = (g: GameState, p: string) => {
  do g = endTurn(g, g.turn.activePlayerId);
  while (g.turn.activePlayerId !== p);
  return g;
};
const attaque = (g: GameState, p: string, ids: string[], defenseur: string) => {
  g = act(g, p, { type: "nextStep", to: "declareAttackers" });
  return act(g, p, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: defenseur })) });
};
const vie = (g: GameState, p: string, life: number) => {
  g = structuredClone(g);
  g.players[p]!.life = life;
  return g;
};

describe("qui prend le contrôle", () => {
  it("Drooling Ogre : le joueur qui lance un artefact", () => {
    let [g, ogre] = poser(depart(), "p2", real("Drooling Ogre"));
    [g] = lancer(g, fakeCard("Babiole", { manaCost: "{1}" }));
    expect(chef(g, ogre)).toBe("p1");
  });

  it("Karona : le joueur actif la dégage et la contrôle à chaque entretien", () => {
    let [g, karona] = poser(depart(), "p1", real("Karona, False God"));
    g = act(g, "p1", { type: "setTapped", cardIds: [karona], tapped: true });
    g = resoudre(entretien(g, "p2"));
    expect(chef(g, karona)).toBe("p2");
    expect(g.cards[karona]!.tapped).toBe(false);
  });

  it("Ghazbán Ogre : celui qui a le plus de points de vie ; rien en cas d'égalité", () => {
    let [g, chiens] = poser(depart(3), "p1", real("Ghazbán Ogre"));
    const egalite = resoudre(entretien(g, "p1"));
    expect(chef(egalite, chiens)).toBe("p1");
    g = resoudre(entretien(vie(g, "p3", 50), "p1"));
    expect(chef(g, chiens)).toBe("p3");
  });

  it("Loxodon Peacekeeper : le moins de points de vie ; à égalité, son contrôleur choisit", () => {
    let [g, lox] = poser(depart(3), "p1", real("Loxodon Peacekeeper"));
    g = vie(vie(g, "p2", 10), "p3", 10);
    g = entretien(g, "p1");
    for (let i = 0; i < 6 && !g.replacementChoice; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.replacementChoice!.playerId).toBe("p1");
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual(["p2", "p3"]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "p3" });
    expect(chef(resoudre(g), lox)).toBe("p3");
  });

  it("Act of Authority : le contrôleur du permanent exilé", () => {
    let [g, leurre] = poser(depart(), "p2", fakeCard("Leurre"));
    let acte: string, babiole: string;
    [g, acte] = poser(g, "p1", real("Act of Authority"));
    [g, babiole] = poser(resoudre(g, carte(leurre)), "p2", fakeCard("Babiole"));
    g = resoudre(entretien(g, "p1"), carte(babiole));
    expect(g.cards[babiole]!.zone).toBe("exile");
    expect(chef(g, acte)).toBe("p2");
  });

  it("Contested War Zone et Contested Game Ball : l'attaquant qui blesse le joueur", () => {
    let [g, zone] = poser(depart(), "p2", real("Contested War Zone"));
    let ballon: string, ours: string;
    [g, ballon] = poser(g, "p2", real("Contested Game Ball"));
    g = act(g, "p2", { type: "setTapped", cardIds: [ballon], tapped: true });
    [g, ours] = poser(g, "p1", creature("Ours"));
    g = resoudre(advanceUntil(attaque(g, "p1", [ours], "p2"), (s) => s.stack.length > 0 || !!s.triggerOrder?.length));
    expect(chef(g, zone)).toBe("p1");
    expect(chef(g, ballon)).toBe("p1");
    expect(g.cards[ballon]!.tapped).toBe(false);
  });

  it("Crag Saurian : le contrôleur de la source des blessures", () => {
    let [g, saurien] = poser(depart(), "p2", real("Crag Saurian"));
    let ping: string;
    [g, ping] = poser(g, "p1", creature("Pyromane", { oracleText: "{T}: This creature deals 1 damage to any target." }));
    g = active(g, ping, 0, saurien);
    expect(chef(g, saurien)).toBe("p1");
  });

  it("Bucknard's Everfull Purse : le joueur à droite (celui qui joue avant)", () => {
    let [g, bourse] = poser(depart(3), "p1", real("Bucknard's Everfull Purse"));
    g = active(g, bourse, 0);
    expect(chef(g, bourse)).toBe("p3");
  });

  it("Goblin Festival : seulement si le tirage est perdu", () => {
    const vus = new Set<string>();
    for (let graine = 1; graine < 12; graine++) {
      let [g, fete] = poser(mana(act(newTestGame(2, graine), "p1", { type: "nextStep", to: "main1" })), "p1", real("Goblin Festival"));
      g = act(g, "p1", { type: "activateAbility", cardId: fete, index: 0, targets: [{ kind: "player", id: "p2" }] });
      g = resoudre(g);
      const perdu = g.log.some((l) => /pile ou face et perd/.test(l.message));
      expect(chef(g, fete)).toBe(perdu ? "p2" : "p1");
      vus.add(chef(g, fete));
    }
    expect([...vus].sort()).toEqual(["p1", "p2"]);
  });
});

describe("de quoi", () => {
  it("Brooding Saurian : chacun reprend ses permanents non-jetons", () => {
    let [g] = poser(depart(), "p1", real("Brooding Saurian"));
    let ours: string;
    [g, ours] = poser(g, "p2", creature("Ours"));
    g = structuredClone(g);
    [g] = lancer(g, fakeCard("Larcin", { typeLine: "Sorcery", oracleText: "Gain control of target creature." }), ours);
    expect(chef(g, ours)).toBe("p1");
    g = resoudre(advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length > 0));
    expect(chef(g, ours)).toBe("p2");
  });

  it("Hellkite Tyrant : tous les artefacts du joueur blessé seulement", () => {
    let [g, dragon] = poser(depart(3), "p1", real("Hellkite Tyrant"));
    let a: string, b: string;
    [g, a] = poser(g, "p2", fakeCard("Babiole A"));
    [g, b] = poser(g, "p3", fakeCard("Babiole B"));
    g = resoudre(advanceUntil(attaque(g, "p1", [dragon], "p2"), (s) => s.stack.length > 0));
    expect([chef(g, a), chef(g, b)]).toEqual(["p1", "p3"]);
  });

  it("Sky Swallower : tout sauf lui", () => {
    let g = depart();
    let ours: string, avaleur: string;
    [g, ours] = poser(g, "p1", creature("Ours"));
    [g, avaleur] = enMain(g, "p1", real("Sky Swallower"));
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: avaleur }), { kind: "player", id: "p2" });
    expect([chef(g, ours), chef(g, avaleur)]).toEqual(["p2", "p1"]);
  });

  it("Fractured Loyalty : le contrôleur du sort qui cible la créature enchantée", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours"));
    let aura: string;
    [g, aura] = poser(g, "p2", real("Fractured Loyalty"));
    g = act(g, "p2", { type: "attach", cardId: aura, targetId: ours });
    let sort: string;
    [g, sort] = enMain(g, "p1", fakeCard("Croissance", { typeLine: "Instant", oracleText: "Target creature gets +3/+3 until end of turn." }));
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: sort, targets: [carte(ours)] }));
    expect(chef(g, ours)).toBe("p1");
    expect(pt(g, ours)).toEqual([5, 5]);
  });

  it("Willbreaker : la créature d'un adversaire ciblée, tant que tu contrôles Willbreaker", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours"));
    let briseuse: string, sort: string;
    [g, briseuse] = poser(g, "p1", real("Willbreaker"));
    [g, sort] = enMain(g, "p1", fakeCard("Croissance", { typeLine: "Instant", oracleText: "Target creature gets +3/+3 until end of turn." }));
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: sort, targets: [carte(ours)] }));
    expect(chef(g, ours)).toBe("p1");
    g = act(g, "p1", { type: "moveCard", cardId: briseuse, to: "graveyard", force: true });
    expect(chef(g, ours)).toBe("p2");
  });

  it("Inniaz : chacun reçoit un permanent du joueur à sa droite, au choix du contrôleur", () => {
    let [g, inniaz] = poser(depart(3), "p1", real("Inniaz, the Gale Force"));
    const oiseaux: string[] = [];
    for (const n of ["A", "B"]) {
      let id: string;
      [g, id] = poser(g, "p1", creature(`Oiseau ${n}`, { oracleText: "Flying", keywords: ["Flying"] }));
      oiseaux.push(id);
    }
    let x: string, y: string;
    [g, x] = poser(g, "p2", fakeCard("Babiole X"));
    [g, y] = poser(g, "p3", fakeCard("Babiole Y"));
    const deux = resoudre(attaque(g, "p1", oiseaux, "p2"));
    expect([chef(deux, x), chef(deux, y)]).toEqual(["p2", "p3"]);
    g = attaque(g, "p1", [inniaz, ...oiseaux], "p2");
    for (let i = 0; i < 10 && !g.replacementChoice; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = resoudre(act(g, "p1", { type: "chooseReplacement", optionId: oiseaux[0]! }));
    expect([chef(g, oiseaux[0]!), chef(g, x), chef(g, y)]).toEqual(["p2", "p3", "p1"]);
  });
});

describe("pour combien de temps", () => {
  it("Treasure Nabber : jusqu'à la fin de ton prochain tour", () => {
    let [g] = poser(depart(), "p2", real("Treasure Nabber"));
    let caillou: string;
    [g, caillou] = poser(g, "p1", fakeCard("Caillou", { oracleText: "{T}: Add {C}." }));
    g = resoudre(act(g, "p1", { type: "tapForMana", cardId: caillou }));
    expect(chef(g, caillou)).toBe("p2");
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(chef(g, caillou)).toBe("p2");
    g = endTurn(g, "p2");
    expect(chef(g, caillou)).toBe("p1");
  });

  it("Tolarian Entrancer : le bloqueur change de contrôleur à la fin du combat, pour de bon", () => {
    let [g, sirene] = poser(depart(), "p1", { ...real("Tolarian Entrancer"), power: "1", toughness: "5" });
    let mur: string;
    [g, mur] = poser(g, "p2", creature("Mur"));
    g = advanceUntil(attaque(g, "p1", [sirene], "p2"), (s) => s.turn.step === "declareBlockers");
    g = resoudre(act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: mur, attackerId: sirene }] }));
    expect(chef(g, mur)).toBe("p2");
    g = resoudre(advanceUntil(g, (s) => s.turn.step === "endCombat" || s.turn.step === "main2"));
    expect(chef(g, mur)).toBe("p1");
    expect(chef(endTurn(resoudre(g), "p1"), mur)).toBe("p1");
  });

  it("Ray of Command : la créature est engagée quand tu en perds le contrôle", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours"));
    [g] = lancer(g, real("Ray of Command"), ours);
    expect([chef(g, ours), g.cards[ours]!.tapped]).toEqual(["p1", false]);
    g = act(g, "p1", { type: "nextStep", to: "end" });
    for (let i = 0; i < 12 && !g.cards[ours]!.tapped && g.turn.number === 1; i++) g = resoudre(act(g, g.priority?.playerId ?? "p1", { type: "nextStep" }));
    expect(chef(g, ours)).toBe("p2");
  });
});

describe("échanges", () => {
  const echange = (nom: string, a: CardData, b: CardData): [GameState, string, string] => {
    let [g, x] = poser(depart(), "p1", a);
    let y: string, sort: string;
    [g, y] = poser(g, "p2", b);
    [g, sort] = enMain(g, "p1", real(nom));
    return [resoudre(act(g, "p1", { type: "castSpell", cardId: sort, targets: [carte(x), carte(y)] })), x, y];
  };
  it("Legerdemain : échange s'ils partagent « artefact » ou « créature »", () => {
    const [g, x, y] = echange("Legerdemain", fakeCard("Babiole"), creature("Golem", { typeLine: "Artifact Creature — Golem" }));
    expect([chef(g, x), chef(g, y)]).toEqual(["p2", "p1"]);
  });
  it("Gauntlets of Chaos : les Auras attachées sont détruites", () => {
    let [g, gants] = poser(depart(), "p1", real("Gauntlets of Chaos"));
    let x: string, y: string, aura: string;
    [g, x] = poser(g, "p1", creature("Ours"));
    [g, y] = poser(g, "p2", creature("Loup"));
    [g, aura] = poser(g, "p2", fakeCard("Force", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2." }));
    g = act(g, "p2", { type: "attach", cardId: aura, targetId: y });
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: gants, index: 0, targets: [carte(x), carte(y)] }));
    expect([chef(g, x), chef(g, y), g.cards[aura]!.zone]).toEqual(["p2", "p1", "graveyard"]);
  });
});

describe("suites", () => {
  it("Stiltzkin : « If they do » pioche une carte", () => {
    let [g, mog] = poser(depart(), "p1", real("Stiltzkin, Moogle Merchant"));
    let babiole: string;
    [g, babiole] = poser(g, "p1", fakeCard("Babiole"));
    const main = g.players.p1!.zones.hand.length;
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: mog, index: 0, targets: [{ kind: "player", id: "p2" }, carte(babiole)] }));
    expect(chef(g, babiole)).toBe("p2");
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });

  it("Zidane : un Trésor quand un adversaire prend un de tes permanents", () => {
    let [g] = poser(depart(), "p2", real("Zidane, Tantalus Thief"));
    g = resoudre(g);
    let ours: string;
    [g, ours] = poser(g, "p2", creature("Ours"));
    [g] = lancer(g, fakeCard("Larcin", { typeLine: "Sorcery", oracleText: "Gain control of target creature." }), ours);
    expect(chef(g, ours)).toBe("p1");
    expect(g.players.p2!.zones.battlefield.filter((id) => /Treasure/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))).toHaveLength(1);
  });
});

describe("capacités données entre guillemets", () => {
  it("The Book of Exalted Deeds : l'Ange gagne « You can't lose the game »", () => {
    let [g, livre] = poser(depart(), "p1", real("The Book of Exalted Deeds"));
    let ange: string;
    [g, ange] = poser(g, "p1", creature("Ange", { typeLine: "Creature — Angel" }));
    g = active(g, livre, 0, ange);
    expect(g.cards[ange]!.counters?.enlightened).toBe(1);
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -60 });
    expect(g.players.p1!.life).toBeLessThan(0);
    expect(g.players.p1!.hasConceded).toBeFalsy();
  });

  it("capacités de mana : Rain of Filth (sacrifier un terrain) et Wrenn and One", () => {
    let [g, marais] = poser(depart(), "p1", fakeCard("Swamp", { typeLine: "Basic Land — Swamp", manaCost: "", manaValue: 0 }));
    let wrenn: string;
    [g, wrenn] = poser(g, "p1", real("Wrenn and One"));
    g = structuredClone(g);
    g.cards[wrenn]!.counters = { loyalty: 3 };
    g = active(g, wrenn, 0);
    [g] = lancer(g, real("Rain of Filth"));
    const vert = g.players.p1!.manaPool.G;
    g = act(g, "p1", { type: "tapForMana", cardId: wrenn });
    expect(g.players.p1!.manaPool.G).toBe(vert + 1);
    const noir = g.players.p1!.manaPool.B;
    g = act(g, "p1", { type: "activateAbility", cardId: marais, index: 0 });
    expect(g.players.p1!.manaPool.B).toBe(noir + 1);
    expect(g.cards[marais]!.zone).toBe("graveyard");
  });

  it("Can't Stay Away : la créature revenue est exilée au lieu de mourir", () => {
    let [g, ours] = enMain(depart(), "p1", creature("Ours"));
    g = act(g, "p1", { type: "moveCard", cardId: ours, to: "graveyard", force: true });
    [g] = lancer(g, real("Can't Stay Away"), ours);
    expect(g.cards[ours]!.zone).toBe("battlefield");
    [g] = lancer(g, fakeCard("Trépas", { typeLine: "Sorcery", oracleText: "Destroy target creature." }), ours);
    expect(g.cards[ours]!.zone).toBe("exile");
  });

  it("Captivating Glance : l'adversaire de l'affrontement prend la créature si tu ne gagnes pas", () => {
    let [g, ours] = poser(depart(3), "p1", creature("Ours"));
    let aura: string;
    [g, aura] = poser(g, "p1", real("Captivating Glance"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: ours });
    g = structuredClone(g);
    for (const [p, mv] of [["p1", 1], ["p3", 9]] as const) {
      const id = g.players[p]!.zones.library[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...fakeCard(`Dessus ${p}`, { manaValue: mv }), id: g.cards[id]!.cardId };
    }
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length > 0);
    for (let i = 0; i < 20 && g.stack.length > 0; i++) {
      const choix = choixDeCarte(g);
      if (choix) g = act(g, choix.cardChoice!.playerId ?? "p1", { type: "chooseCards", cardId: choix.instanceId, cardIds: choix.cardChoice!.options.includes("joueur:p3") ? ["joueur:p3"] : [] });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(chef(g, ours)).toBe("p3");
  });

  it("Retraction Helix : la créature gagne une capacité activable, jusqu'à la fin du tour", () => {
    let [g, ours] = poser(depart(), "p1", creature("Ours"));
    let babiole: string;
    [g, babiole] = poser(g, "p2", fakeCard("Babiole"));
    [g] = lancer(g, real("Retraction Helix"), ours);
    const apres = endTurn(g, "p1");
    g = active(g, ours, 0, babiole);
    expect(g.cards[babiole]!.zone).toBe("hand");
    expect(g.cards[ours]!.tapped).toBe(true);
    expect(essai(apres, "p1", { type: "activateAbility", cardId: ours, index: 0, targets: [carte(babiole)] }).ok).toBe(false);
  });

  it("Vorpal Sword : l'Équipement gagne « equipped creature deals combat damage … loses the game »", () => {
    let [g, epee] = poser(depart(3), "p1", real("Vorpal Sword"));
    let ours: string;
    [g, ours] = poser(g, "p1", creature("Ours"));
    g = act(g, "p1", { type: "attach", cardId: epee, targetId: ours });
    g = active(g, epee, 0);
    g = resoudre(advanceUntil(attaque(g, "p1", [ours], "p2"), (s) => s.stack.length > 0));
    expect(g.players.p2!.hasConceded).toBe(true);
  });

  it("Full Steam Ahead : pas bloquable par plus d'une créature", () => {
    let [g, ours] = poser(depart(), "p1", creature("Ours"));
    let a: string, b: string;
    [g, a] = poser(g, "p2", creature("Mur A"));
    [g, b] = poser(g, "p2", creature("Mur B"));
    [g] = lancer(g, real("Full Steam Ahead"));
    expect(pt(g, ours)).toEqual([4, 4]);
    g = advanceUntil(attaque(g, "p1", [ours], "p2"), (s) => s.turn.step === "declareBlockers");
    const bloque = (...ids: string[]) => essai(g, "p2", { type: "declareBlockers", blocks: ids.map((cardId) => ({ cardId, attackerId: ours })) }).ok;
    expect(bloque(a, b)).toBe(false);
    expect(bloque(a)).toBe(true);
  });
  it("Rivaz of the Claw : la capacité donnée au sort suit le permanent (« When this creature dies, exile it »)", () => {
    let [g] = poser(depart(), "p1", real("Rivaz of the Claw"));
    let dragon: string;
    [g, dragon] = enMain(g, "p1", creature("Drake", { typeLine: "Creature — Dragon", manaCost: "{R}" }));
    g = act(g, "p1", { type: "moveCard", cardId: dragon, to: "graveyard", force: true });
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: dragon }));
    expect(g.cards[dragon]!.zone).toBe("battlefield");
    g = act(g, "p1", { type: "moveCard", cardId: dragon, to: "graveyard", force: true });
    expect(resoudre(g).cards[dragon]!.zone).toBe("exile");
  });
});
