// Capacités statiques, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/statiques-*.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { matchesPermanent } from "../src/effects-match.js";
import type { Target } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot1 from "./lots/statiques-1.json" with { type: "json" };
import lot2 from "./lots/statiques-2.json" with { type: "json" };
import lot3 from "./lots/statiques-3.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = ([lot1, lot2, lot3] as unknown as { cartes: { carte: CardData }[] }[]).flatMap((l) => l.cartes).find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const essaie = (g: GameState, joueur: string, action: GameAction) => applyAction(g, { actorId: joueur, action });
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = essaie(g, joueur, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, colors: string[] = [], plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", colors, ...plus });
const terrain = (nom: string, typeLine = "Land", oracleText = "") => fakeCard(nom, { typeLine, oracleText, manaCost: "", manaValue: 0, colors: [] });
const foret = () => terrain("Forest", "Basic Land — Forest");

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[joueur]!.zones.hand.find((x) => !g.cards[x]!.cardId.startsWith("posee-"))!;
  const cle = `posee-${id}`;
  g.cardData[cle] = { ...carte, id: cle };
  g.cards[id]!.cardId = cle;
  if (ou !== "hand") g = act(g, joueur, { type: "moveCard", cardId: id, to: ou, force: true });
  g.stack = [];
  delete g.triggerOrder;
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
type Reponses = { choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; vues?: string[]; cible?: Target[]; cartes?: (options: string[]) => string[]; paye?: string; modes?: number[][] };
const cardNom = (g: GameState, c: { cardId: string }) => g.cardData[c.cardId]?.name ?? "";
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 200; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      r.vues?.push(`${q.playerId} ${q.options.map((o) => o.label).join("|")}`);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const choix = Object.values(g.cards).find((c) => c.cardChoice);
    if (choix) {
      const k = choix.cardChoice!;
      const par = k.playerId ?? choix.controllerId;
      r.vues?.push(`${par} ${k.options.map((id) => g.cardData[g.cards[id]!.cardId]!.name).join("|")}`);
      g = act(g, par, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes?.(k.options) ?? k.options.slice(0, k.min) });
      continue;
    }
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.ability!.decider ?? attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true, ...(r.paye ? { choice: r.paye } : {}) });
      continue;
    }
    const modal = pile.find((c) => c.modes && !c.modes.chosen);
    if (modal) {
      r.vues?.push(`modes ${cardNom(g, modal)}`);
      g = act(g, modal.controllerId, { type: "chooseModes", cardId: modal.instanceId, modes: r.modes?.shift() ?? [0] } as GameAction);
      continue;
    }
    const regard = pile.find((c) => c.scry && !c.scry.done);
    if (regard) {
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] });
      continue;
    }
    if (g.pendingCast || !g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const partie = (n = 2): GameState => {
  const g = structuredClone(act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" }));
  for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 9, U: 9, B: 9, R: 9, G: 9, C: 9 };
  return g;
};
const surCarte = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
const surJoueur = (id: string): Target[] => [{ kind: "player", id }];
/** Un éphémère sans effet gênant, de valeur de mana 1 si rien d'autre n'est dit. */
const ephemere = (nom: string, oracleText = "You gain 1 life.", plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Instant", oracleText, manaCost: "{R}", manaValue: 1, colors: ["R"], power: undefined, toughness: undefined, ...plus });
/** Met la carte en main et la lance (réserve pleine), sans résoudre ; p2 reçoit d'abord la priorité. */
function annonce(g: GameState, carte: CardData, joueur = "p1", targets: Target[] = [], plus: object = {}): [GameState, string] {
  let id: string;
  [g, id] = pose(g, carte, joueur, "hand");
  for (let i = 0; i < 4 && g.priority && g.priority.playerId !== joueur; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return [act(g, joueur, { type: "castSpell", cardId: id, targets, ...plus } as GameAction), id];
}
function lance(g: GameState, carte: CardData, joueur = "p1", targets: Target[] = [], r: Reponses = {}, plus: object = {}): [GameState, string] {
  const [h, id] = annonce(g, carte, joueur, targets, plus);
  return [resous(h, r), id];
}

/** Déplace une carte posée (elle garde son texte). */
const vers = (g: GameState, id: string, to: string, joueur = "p1") => {
  g = structuredClone(act(g, joueur, { type: "moveCard", cardId: id, to, force: true } as GameAction));
  g.stack = [];
  delete g.triggerOrder;
  return g;
};
const zone = (g: GameState, id: string) => g.cards[id]?.zone;
const arrive = (quoi = "creature", nom = "Témoin", types = "Enchantment") => fakeCard(nom, { typeLine: types, oracleText: `Whenever a ${quoi} enters, you gain 1 life.`, power: undefined, toughness: undefined });

describe("déclenchements empêchés ou doublés (603.2d)", () => {
  it("Torpor Orb : une créature qui arrive ne déclenche rien, un artefact si", () => {
    let g = partie();
    [g] = pose(g, vraie("Torpor Orb"));
    [g] = pose(g, arrive("creature"));
    [g] = pose(g, arrive("artifact", "Témoin d'artefact"));
    const vie = g.players.p1!.life;
    [g] = lance(g, creature("Ours"));
    expect(g.players.p1!.life).toBe(vie);
    [g] = lance(g, fakeCard("Bille", { typeLine: "Artifact", oracleText: "", power: undefined, toughness: undefined }));
    expect(g.players.p1!.life).toBe(vie + 1);
  });

  it("Elesh Norn, Mother of Machines : muette pour les permanents adverses, double pour les siens", () => {
    let g = partie();
    [g] = pose(g, vraie("Elesh Norn, Mother of Machines"));
    [g] = pose(g, arrive());
    [g] = pose(g, arrive(), "p2");
    const [a, b] = [g.players.p1!.life, g.players.p2!.life];
    [g] = lance(g, creature("Ours"));
    expect([g.players.p1!.life - a, g.players.p2!.life - b]).toEqual([2, 0]);
  });

  it("Hushbringer : la mort d'une créature ne déclenche rien, même morte en même temps (603.10a)", () => {
    const meurt = creature("Fragile", [], { oracleText: "When this creature dies, you gain 3 life." });
    let g = partie();
    let a: string;
    let h: string;
    [g, a] = pose(g, meurt);
    const vie = g.players.p1!.life;
    const seule = resous(act(g, "p1", { type: "moveCard", cardId: a, to: "graveyard", force: true } as GameAction));
    expect(seule.players.p1!.life).toBe(vie + 3);
    [g, h] = pose(g, vraie("Hushbringer"));
    const [apres] = lance(g, ephemere("Colère", "Destroy all creatures.", { typeLine: "Sorcery" }));
    expect([zone(apres, a), zone(apres, h)]).toEqual(["graveyard", "graveyard"]);
    expect(apres.players.p1!.life).toBe(vie);
  });

  it("Veyran : lancer un éphémère double la capacité ; un sort de créature non", () => {
    let g = partie();
    [g] = pose(g, vraie("Veyran, Voice of Duality"));
    [g] = pose(g, fakeCard("Témoin", { typeLine: "Enchantment", oracleText: "Whenever you cast a spell, you gain 1 life.", power: undefined, toughness: undefined }));
    let vie = g.players.p1!.life;
    [g] = lance(g, ephemere("Étincelle", "Draw a card."));
    expect(g.players.p1!.life).toBe(vie + 2);
    vie = g.players.p1!.life;
    [g] = lance(g, creature("Ours"));
    expect(g.players.p1!.life).toBe(vie + 1);
  });

  it("Delney : seules les créatures de force 2 ou moins sont doublées", () => {
    let g = partie();
    [g] = pose(g, vraie("Delney, Streetwise Lookout"));
    const texte = "Whenever you cast a noncreature spell, you gain 1 life.";
    [g] = pose(g, creature("Petit", [], { oracleText: texte }));
    [g] = pose(g, creature("Grand", [], { oracleText: texte, power: "3", toughness: "3" }));
    const vie = g.players.p1!.life;
    [g] = lance(g, ephemere("Étincelle", "Draw a card."));
    expect(g.players.p1!.life).toBe(vie + 3);
  });

  it("Gandalf the White : un artefact qui arrive double, une créature ordinaire non", () => {
    let g = partie();
    [g] = pose(g, vraie("Gandalf the White"));
    [g] = pose(g, arrive("creature"));
    [g] = pose(g, arrive("artifact", "Témoin d'artefact"));
    let vie = g.players.p1!.life;
    [g] = lance(g, fakeCard("Bille", { typeLine: "Artifact", oracleText: "", power: undefined, toughness: undefined }));
    expect(g.players.p1!.life).toBe(vie + 2);
    vie = g.players.p1!.life;
    [g] = lance(g, creature("Ours"));
    expect(g.players.p1!.life).toBe(vie + 1);
  });
});

describe("groupes et couches (613)", () => {
  it("Muraganda Petroglyphs : seulement les créatures sans capacité", () => {
    let g = partie();
    let nue: string;
    let volante: string;
    [g, nue] = pose(g, creature("Ours"));
    [g, volante] = pose(g, creature("Oiseau", [], { oracleText: "Flying", keywords: ["Flying"] }));
    [g] = pose(g, vraie("Muraganda Petroglyphs"));
    expect([creatureStats(g, g.cards[nue]!).power, creatureStats(g, g.cards[volante]!).power]).toEqual([4, 2]);
  });

  it("Lovisa Coldeyes : +2/+2 et la célérité à chaque Guerrier, une seule fois s'il est aussi Barbare", () => {
    let g = partie();
    let x: string;
    let ours: string;
    [g, x] = pose(g, creature("Brute", [], { typeLine: "Creature — Barbarian Warrior" }), "p2");
    [g, ours] = pose(g, creature("Ours"));
    [g] = pose(g, vraie("Lovisa Coldeyes"));
    expect(creatureStats(g, g.cards[x]!)).toMatchObject({ power: 4, toughness: 4 });
    expect([hasKeyword(g, g.cards[x]!, "Haste"), hasKeyword(g, g.cards[ours]!, "Haste")]).toEqual([true, false]);
  });

  it("Thurid, Mare of Destiny : les autres Pégases (« Pegasi »), pas elle-même", () => {
    let g = partie();
    let pegase: string;
    let thurid: string;
    [g, pegase] = pose(g, creature("Poulain", [], { typeLine: "Creature — Pegasus" }));
    [g, thurid] = pose(g, vraie("Thurid, Mare of Destiny"));
    expect([creatureStats(g, g.cards[pegase]!).power, creatureStats(g, g.cards[thurid]!).power]).toEqual([3, 2]);
  });

  it("Graaz : 5/3 de base et Juggernauts en plus, pas lui-même", () => {
    let g = partie();
    let ours: string;
    let graaz: string;
    [g, ours] = pose(g, creature("Ours"));
    [g, graaz] = pose(g, vraie("Graaz, Unstoppable Juggernaut"));
    expect(creatureStats(g, g.cards[ours]!)).toMatchObject({ power: 5, toughness: 3 });
    expect(creatureStats(g, g.cards[graaz]!)).toMatchObject({ power: 7, toughness: 5 });
    expect(matchesPermanent(g, g.cards[ours]!, { types: ["creature"], notTypes: [], subtype: "Juggernaut" }, "p1")).toBe(true);
  });

  it("Warden of the Wall : une créature 2/3 volante pendant le tour des autres seulement", () => {
    let g = partie();
    let w: string;
    [g, w] = pose(g, vraie("Warden of the Wall"));
    const filtre = { types: ["creature"], notTypes: [] };
    expect(matchesPermanent(g, g.cards[w]!, filtre, "p1")).toBe(false);
    const autre = structuredClone(g);
    autre.turn.activePlayerId = "p2";
    expect(matchesPermanent(autre, autre.cards[w]!, filtre, "p1")).toBe(true);
    expect(creatureStats(autre, autre.cards[w]!)).toMatchObject({ power: 2, toughness: 3 });
  });

  it("Mirror Gallery : la règle des légendes ne s'applique à aucun joueur (704.5j)", () => {
    let g = partie();
    const legende = creature("Roi", [], { typeLine: "Legendary Creature — Human" });
    [g] = pose(g, vraie("Mirror Gallery"));
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      let id: string;
      [g, id] = pose(g, { ...legende }, "p2");
      ids.push(id);
    }
    g = resous(g);
    expect(ids.map((id) => zone(g, id))).toEqual(["battlefield", "battlefield"]);
    expect(g.replacementChoice).toBeFalsy();
  });
});

describe("protections (702.16)", () => {
  it("Mistmeadow Skulk : un sort de valeur de mana 3 ou plus ne peut pas le cibler", () => {
    let g = partie();
    let skulk: string;
    [g, skulk] = pose(g, vraie("Mistmeadow Skulk"), "p2");
    const trait = (mv: number) => ephemere(`Trait ${mv}`, "This spell deals 1 damage to target creature.", { manaValue: mv, manaCost: `{${mv - 1}}{R}` });
    expect(() => annonce(g, trait(3), "p1", surCarte(skulk))).toThrow();
    expect(() => annonce(g, trait(2), "p1", surCarte(skulk))).not.toThrow();
  });

  it("Absolute Virtue : un adversaire ne peut ni cibler ni blesser son contrôleur ; lui-même le peut", () => {
    let g = partie();
    [g] = pose(g, vraie("Absolute Virtue"), "p2");
    const vie = g.players.p2!.life;
    expect(() => annonce(g, ephemere("Trait", "This spell deals 3 damage to target player."), "p1", surJoueur("p2"))).toThrow();
    const [apres] = lance(g, ephemere("Onde", "This spell deals 3 damage to each opponent."));
    expect(apres.players.p2!.life).toBe(vie);
    const [soi] = lance(g, ephemere("Trait", "This spell deals 3 damage to target player."), "p2", surJoueur("p2"));
    expect(soi.players.p2!.life).toBe(vie - 3);
  });

  it("Favor of the Mighty : la plus grande valeur de mana est protégée de chaque couleur, pas de l'incolore", () => {
    let g = partie();
    let gros: string;
    let petit: string;
    [g, gros] = pose(g, creature("Géant", [], { manaValue: 9 }), "p2");
    [g, petit] = pose(g, creature("Ours", [], { manaValue: 2 }), "p2");
    [g] = pose(g, vraie("Favor of the Mighty"));
    const rouge = ephemere("Trait", "This spell deals 1 damage to target creature.");
    expect(() => annonce(g, rouge, "p1", surCarte(gros))).toThrow();
    expect(() => annonce(g, rouge, "p1", surCarte(petit))).not.toThrow();
    expect(() => annonce(g, { ...rouge, colors: [], manaCost: "{1}" }, "p1", surCarte(gros))).not.toThrow();
  });
});

describe("mots-clés donnés aux sorts", () => {
  it("Imoti : la cascade à partir d'une valeur de mana de 6 seulement", () => {
    let g = partie();
    [g] = pose(g, vraie("Imoti, Celebrant of Bounty"));
    const vues: string[] = [];
    const [petit] = annonce(g, creature("Ours", [], { manaValue: 5, manaCost: "{5}" }));
    expect(petit.stack.length).toBe(1);
    const [gros] = annonce(g, creature("Géant", [], { manaValue: 6, manaCost: "{6}" }));
    expect(gros.stack.length).toBe(2);
    expect(vues).toEqual([]);
  });

  it("Silverquill, the Disputant : victime 1 sur un éphémère, copié si une créature est sacrifiée", () => {
    let g = partie();
    let ours: string;
    [g] = pose(g, vraie("Silverquill, the Disputant"));
    [g, ours] = pose(g, creature("Ours"));
    const vie = g.players.p1!.life;
    [g] = lance(g, ephemere("Baume", "You gain 2 life."), "p1", [], {}, { casualty: ours });
    expect(zone(g, ours)).toBe("graveyard");
    expect(g.players.p1!.life).toBe(vie + 4);
  });

  it("Radiant Scrollwielder : les blessures d'un rituel font gagner autant de PV (702.15)", () => {
    let g = partie();
    [g] = pose(g, vraie("Radiant Scrollwielder"));
    const vie = g.players.p1!.life;
    [g] = lance(g, ephemere("Trait", "This spell deals 3 damage to target player."), "p1", surJoueur("p2"));
    expect(g.players.p1!.life).toBe(vie + 3);
  });

  it("Samut, Tyrant of Naktamun : personne ne répond à son éphémère (seconde scindée, 702.61)", () => {
    let g = partie();
    [g] = pose(g, vraie("Samut, Tyrant of Naktamun"));
    let reponse: string;
    [g, reponse] = pose(g, ephemere("Réponse"), "p2", "hand");
    [g] = annonce(g, ephemere("Baume", "You gain 2 life."));
    g = act(g, "p1", { type: "passPriority" });
    expect(essaie(g, "p2", { type: "castSpell", cardId: reponse, targets: [] } as GameAction).ok).toBe(false);
  });
});

describe("jouer des cartes hors de la main (601.3)", () => {
  const lancer = (g: GameState, cardId: string, plus: object = {}, joueur = "p1") => essaie(g, joueur, { type: "castSpell", cardId, targets: [], ...plus } as GameAction);

  it("Squee, the Immortal : du cimetière et de l'exil, mais pas de la bibliothèque", () => {
    let g = partie();
    let squee: string;
    [g, squee] = pose(g, vraie("Squee, the Immortal"));
    for (const [ou, permis] of [["graveyard", true], ["exile", true], ["library", false]] as const) expect(lancer(vers(g, squee, ou), squee).ok, ou).toBe(permis);
    // 406.3 : exilée face cachée, elle n'a plus de texte.
    const cachee = vers(g, squee, "exile");
    cachee.cards[squee]!.faceDown = true;
    expect(lancer(cachee, squee).ok).toBe(false);
  });

  it("Squee, Dubious Monarch : {3}{R} et quatre autres cartes exilées à la place du coût de mana", () => {
    let g = partie();
    let squee: string;
    const autres: string[] = [];
    [g, squee] = pose(g, vraie("Squee, Dubious Monarch"));
    g = vers(g, squee, "graveyard");
    for (let i = 0; i < 4; i++) {
      let id: string;
      [g, id] = pose(g, creature(`Ours ${i}`));
      g = vers(g, id, "graveyard");
      autres.push(id);
    }
    expect(lancer(g, squee).ok).toBe(false);
    expect(lancer(g, squee, { extraCosts: [{ cards: [squee, ...autres.slice(1)] }] }).ok).toBe(false);
    const total = (x: GameState) => Object.values(x.players.p1!.manaPool).reduce((a, b) => a + (b as number), 0);
    const avant = total(g);
    g = act(g, "p1", { type: "castSpell", cardId: squee, targets: [], extraCosts: [{ cards: autres }] } as GameAction);
    expect(avant - total(g)).toBe(4);
    expect(autres.map((id) => zone(g, id))).toEqual(["exile", "exile", "exile", "exile"]);
    expect(zone(resous(g), squee)).toBe("battlefield");
  });

  it("Falco Spara, Pactweaver : le dessus de la bibliothèque contre un marqueur d'une de ses créatures", () => {
    let g = partie();
    let falco: string;
    [g, falco] = pose(g, vraie("Falco Spara, Pactweaver"));
    const ours = g.players.p1!.zones.library[0]!;
    g.cardData["dessus"] = { ...creature("Ours"), id: "dessus" };
    g.cards[ours]!.cardId = "dessus";
    g.cards[falco]!.counters = {};
    expect(lancer(g, ours).ok).toBe(false);
    g.cards[falco]!.counters = { shield: 1 };
    g = act(g, "p1", { type: "castSpell", cardId: ours, targets: [] } as GameAction);
    expect(g.cards[falco]!.counters.shield ?? 0).toBe(0);
    expect(zone(resous(g), ours)).toBe("battlefield");
  });

  it("Nightveil Specter : les cartes adverses exilées avec elle, sous son contrôle ; plus rien sans elle", () => {
    let g = partie();
    let specter: string;
    let ours: string;
    let foretAdverse: string;
    [g, specter] = pose(g, vraie("Nightveil Specter"));
    [g, ours] = pose(g, creature("Ours"), "p2");
    [g, foretAdverse] = pose(g, foret(), "p2");
    for (const id of [ours, foretAdverse]) {
      g = vers(g, id, "exile", "p2");
      expect(lancer(g, id).ok).toBe(false);
      g.cards[id]!.exiledWith = specter;
    }
    expect(lancer(g, ours, {}, "p2").ok).toBe(false);
    const sans = vers(g, specter, "graveyard");
    expect(lancer(sans, ours).ok).toBe(false);
    g = resous(act(g, "p1", { type: "castSpell", cardId: ours, targets: [] } as GameAction));
    g = act(g, "p1", { type: "playLand", cardId: foretAdverse } as GameAction);
    expect([ours, foretAdverse].map((id) => [zone(g, id), g.cards[id]!.controllerId, g.cards[id]!.ownerId])).toEqual([["battlefield", "p1", "p2"], ["battlefield", "p1", "p2"]]);
  });

  it("Maestros Ascendancy : une fois par tour, en sacrifiant une créature, puis le sort est exilé", () => {
    let g = partie();
    let a: string;
    let b: string;
    let ours: string;
    let ours2: string;
    [g] = pose(g, vraie("Maestros Ascendancy"));
    [g, a] = pose(g, ephemere("Baume", "You gain 2 life."));
    [g, b] = pose(g, ephemere("Baume bis", "You gain 2 life."));
    for (const id of [a, b]) g = vers(g, id, "graveyard");
    [g, ours] = pose(g, creature("Ours"));
    [g, ours2] = pose(g, creature("Ours bis"));
    expect(lancer(g, a).ok).toBe(false);
    g = resous(act(g, "p1", { type: "castSpell", cardId: a, targets: [], extraCosts: [{ cards: [ours] }] } as GameAction));
    expect([zone(g, a), zone(g, ours)]).toEqual(["exile", "graveyard"]);
    expect(lancer(g, b, { extraCosts: [{ cards: [ours2] }] }).ok).toBe(false);
  });

  it("Aluren : chaque joueur, sans payer et comme avec le flash, seulement jusqu'à une valeur de mana de 3", () => {
    let g = partie();
    let petit: string;
    let gros: string;
    [g] = pose(g, vraie("Aluren"));
    [g, petit] = pose(g, creature("Ours", [], { manaValue: 3, manaCost: "{3}" }), "p2", "hand");
    [g, gros] = pose(g, creature("Géant", [], { manaValue: 4, manaCost: "{4}" }), "p2", "hand");
    [g] = annonce(g, ephemere("Baume", "You gain 2 life."));
    g = act(g, "p1", { type: "passPriority" });
    expect(lancer(g, petit, {}, "p2").ok).toBe(false);
    expect(lancer(g, gros, { grantedAlt: "free" }, "p2").ok).toBe(false);
    expect(lancer(g, petit, { grantedAlt: "free" }, "p2").ok).toBe(true);
  });

  it("Omnipresence : la limite suit le nombre de créatures contrôlées", () => {
    let g = partie();
    let sort: string;
    [g] = pose(g, vraie("Omnipresence"));
    [g, sort] = pose(g, creature("Géant", [], { manaValue: 2, manaCost: "{2}" }), "p1", "hand");
    [g] = pose(g, creature("Ours"));
    expect(lancer(g, sort, { grantedAlt: "free" }).ok).toBe(false);
    [g] = pose(g, creature("Ours bis"));
    expect(lancer(g, sort, { grantedAlt: "free" }).ok).toBe(true);
  });
});
