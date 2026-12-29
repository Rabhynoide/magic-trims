// Équipements, lot 1 : comportement en jeu des familles les plus délicates (textes Oracle exacts : test/lots/equipements-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { abilitiesOfCard } from "../src/triggers.js";
import type { Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/equipements-1.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = applyAction(g, { actorId: joueur, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const refuse = (g: GameState, joueur: string, action: GameAction) => expect(applyAction(g, { actorId: joueur, action }).ok).toBe(false);
const creature = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", ...plus });
const terrain = (nom: string, typeLine = "Land") => fakeCard(nom, { typeLine, oracleText: "", manaCost: "", manaValue: 0 });
const equipement = (nom: string) => fakeCard(nom, { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+0.\nEquip {1}" });

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "graveyard" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const pris = new Set(Object.keys(g.cards).filter((id) => g.cardData[g.cards[id]!.cardId]?.id.startsWith("posee-")));
  const id = g.players[joueur]!.zones.hand.find((x) => !pris.has(x))!;
  const cle = `posee-${id}`;
  g.cardData[cle] = { ...carte, id: cle };
  g.cards[id]!.cardId = cle;
  if (ou !== "hand") g = act(g, joueur, { type: "moveCard", cardId: id, to: ou, force: true });
  g.stack = [];
  delete g.triggerOrder;
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const attache = (g: GameState, equip: string, hote: string): GameState => {
  g = structuredClone(g);
  g.cards[equip]!.attachedTo = hote;
  return g;
};

type Reponses = { accepte?: boolean; sacrifie?: string; cible?: (c: CardInstance, g: GameState) => Target[]; choix?: (question: string, options: { id: string; label: string }[]) => string | undefined; cartes?: (options: string[], g: GameState) => string[] };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 300; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible?.(cibles, g) ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: r.accepte ?? true, ...(r.sacrifie ? { choice: r.sacrifie } : {}) });
      continue;
    }
    const choix = pile.find((c) => c.cardChoice);
    if (choix) {
      const k = choix.cardChoice!;
      g = act(g, k.playerId ?? choix.controllerId, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes?.(k.options, g) ?? k.options.slice(0, k.min) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const attaque = (g: GameState, ids: string[], defender = "p2"): GameState => {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
};
/** Du choix des attaquants jusqu'après les blessures de combat. */
function frappe(g: GameState, r: Reponses = {}, blocs: { cardId: string; attackerId: string }[] = []): GameState {
  g = resous(g, r);
  for (let i = 0; i < 12 && g.turn.step !== "main2"; i++) {
    if (g.turn.step === "declareBlockers" && !g.combat?.blocksDeclared?.includes("p2")) {
      g = resous(act(g, "p2", { type: "declareBlockers", blocks: blocs }), r);
      continue;
    }
    g = resous(act(g, g.priority?.playerId ?? "p1", { type: "nextStep" }), r);
  }
  return g;
}
const active = (g: GameState, id: string, texte: string, plus: object = {}): GameState => {
  const index = abilitiesOfCard(g, g.cards[id]!).activated.findIndex((a) => a.text.includes(texte));
  if (index < 0) throw new Error(`Capacité introuvable : ${texte}`);
  return act(g, g.cards[id]!.controllerId, { type: "activateAbility", cardId: id, index, ...plus });
};
const stats = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const main = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const mana = (g: GameState, n: number): GameState => { g = structuredClone(g); g.players.p1!.manaPool.C = n; return g; };
const visee = (id: string): Target[] => [{ kind: "card", id }];
/** Un ours de p1 équipé de la carte voulue. */
function equipe(nom: string, hote: CardData = creature("Porteur"), joueurs = 2): { g: GameState; hote: string; equip: string } {
  let g = newTestGame(joueurs, 7);
  let h: string, e: string;
  [g, h] = pose(g, hote);
  [g, e] = pose(g, vraie(nom));
  g = attache(g, e, h);
  return { g, hote: h, equip: e };
}

describe("Capacités données qui nomment l'Équipement (201.5a)", () => {
  it("Blazing Torch : l'Équipement est sacrifié et inflige les blessures", () => {
    let { g, hote, equip } = equipe("Blazing Torch");
    g = main(g);
    g = active(g, hote, "Blazing Torch", { targets: [{ kind: "player", id: "p2" }] });
    expect(g.cards[equip]!.zone).toBe("graveyard");
    expect(g.cards[hote]!.zone).toBe("battlefield");
    expect(g.cards[hote]!.tapped).toBe(true);
    g = resous(g);
    expect(g.players.p2!.life).toBe(38);
  });
  it("Hankyu : les marqueurs vont sur l'Équipement, puis sont retirés pour les blessures", () => {
    let { g, hote, equip } = equipe("Hankyu");
    g = main(g);
    g = resous(active(g, hote, "Put an aim counter"));
    expect(g.cards[equip]!.counters.aim).toBe(1);
    expect(g.cards[hote]!.counters.aim ?? 0).toBe(0);
    g = structuredClone(g);
    g.cards[equip]!.counters.aim = 3;
    g.cards[hote]!.tapped = false;
    g = resous(active(g, hote, "Remove all aim counters", { targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[equip]!.counters.aim ?? 0).toBe(0);
    expect(g.players.p2!.life).toBe(37);
  });
  it("Shuriken : détaché, il change de contrôleur, sauf d'un Ninja", () => {
    for (const ninja of [false, true]) {
      let { g, hote, equip } = equipe("Shuriken", creature("Porteur", ninja ? { typeLine: "Creature — Human Ninja" } : {}));
      let cible: string;
      [g, cible] = pose(g, creature("Cible", { toughness: "5" }), "p2");
      g = resous(active(main(g), hote, "Unattach", { targets: visee(cible) }));
      expect(g.cards[cible]!.damage).toBe(2);
      expect(g.cards[equip]!.attachedTo).toBeUndefined();
      expect(g.cards[equip]!.controllerId).toBe(ninja ? "p1" : "p2");
    }
  });
});

describe("Déclencheurs de blessures de combat", () => {
  it("Mask of Memory : accepté, deux cartes puis une défausse ; refusé, rien", () => {
    for (const oui of [true, false]) {
      let { g, hote } = equipe("Mask of Memory");
      g = attaque(g, [hote]);
      const [m, c] = [g.players.p1!.zones.hand.length, g.players.p1!.zones.graveyard.length];
      g = frappe(g, { choix: (_q, o) => (oui ? undefined : o.at(-1)!.id), accepte: oui });
      expect(g.players.p1!.zones.hand.length - m).toBe(oui ? 1 : 0);
      expect(g.players.p1!.zones.graveyard.length - c).toBe(oui ? 1 : 0);
    }
  });
  it("Sword of Feast and Famine : défausse, puis tous ses terrains se dégagent", () => {
    let { g, hote } = equipe("Sword of Feast and Famine");
    let t: string;
    [g, t] = pose(g, terrain("Forêt"));
    g.cards[t]!.tapped = true;
    g = attaque(g, [hote]);
    g.cards[t]!.tapped = true;
    const m = g.players.p2!.zones.hand.length;
    g = frappe(g);
    expect(g.players.p2!.life).toBe(36);
    expect(g.players.p2!.zones.hand.length).toBe(m - 1);
    expect(g.cards[t]!.tapped).toBe(false);
  });
  it("Sword of Light and Shadow : 3 points de vie même sans cible, le retour reste facultatif", () => {
    for (const cas of ["retour", "refus", "sans cible"]) {
      let { g, hote } = equipe("Sword of Light and Shadow");
      let mort: string;
      [g, mort] = pose(g, creature("Mort"), "p1", "graveyard");
      g = frappe(attaque(g, [hote]), { cible: () => (cas === "sans cible" ? [] : visee(mort)), choix: (_q, o) => (cas === "refus" ? o.at(-1)!.id : undefined) });
      expect(g.players.p1!.life, cas).toBe(43);
      expect(g.cards[mort]!.zone, cas).toBe(cas === "retour" ? "hand" : "graveyard");
    }
  });
  it("Sword of Hearth and Home : la créature ciblée revient, avec un terrain de base", () => {
    let { g, hote } = equipe("Sword of Hearth and Home");
    let c: string;
    [g, c] = pose(g, creature("Voyageur"));
    g.cards[c]!.counters["+1/+1"] = 2;
    g = structuredClone(g);
    const plaine = g.players.p1!.zones.library[5]!;
    g.cardData.plaine = { ...terrain("Plaine", "Basic Land — Plains"), id: "plaine" };
    g.cards[plaine]!.cardId = "plaine";
    g = frappe(attaque(g, [hote]), { cible: () => visee(c), cartes: (o) => o.slice(0, 1), choix: (_q, o) => o.find((x) => x.id === plaine)?.id });
    const enJeu = g.players.p1!.zones.battlefield.map((id) => g.cardData[g.cards[id]!.cardId]!.name);
    expect(enJeu).toContain("Voyageur");
    expect(enJeu).toContain("Plaine");
    const retour = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((x) => g.cardData[x.cardId]!.name === "Voyageur")!;
    expect(retour.counters["+1/+1"] ?? 0).toBe(0);
  });
  it("Worldslayer : tout est détruit sauf lui", () => {
    let { g, hote, equip } = equipe("Worldslayer");
    let t: string;
    [g, t] = pose(g, terrain("Île"), "p2");
    g = frappe(attaque(g, [hote]));
    expect([g.cards[hote]!.zone, g.cards[t]!.zone, g.cards[equip]!.zone]).toEqual(["graveyard", "graveyard", "battlefield"]);
  });
  it("Whispersteel Dagger : une seule créature du cimetière du joueur blessé, ce tour", () => {
    let { g, hote } = equipe("Whispersteel Dagger");
    let a: string, b: string, e: string;
    [g, a] = pose(g, creature("Revenant", { manaCost: "{B}", manaValue: 1 }), "p2", "graveyard");
    [g, b] = pose(g, creature("Autre", { manaCost: "{B}", manaValue: 1 }), "p2", "graveyard");
    [g, e] = pose(g, fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "Éclair deals 3 damage to any target." }), "p2", "graveyard");
    g = frappe(attaque(g, [hote]));
    expect(g.turn.step).toBe("main2");
    g = mana(g, 4);
    refuse(g, "p1", { type: "castSpell", cardId: e, targets: [{ kind: "player", id: "p2" }] } as GameAction);
    g = resous(act(g, "p1", { type: "castSpell", cardId: a } as GameAction));
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[a]!.controllerId).toBe("p1");
    refuse(g, "p1", { type: "castSpell", cardId: b } as GameAction);
  });
});

describe("Combat", () => {
  it("Godsend : exile un bloqueur, et les adversaires ne peuvent plus lancer ce nom", () => {
    let { g, hote } = equipe("Godsend");
    let b1: string, b2: string, copie: string;
    [g, b1] = pose(g, creature("Mur"), "p2");
    [g, b2] = pose(g, creature("Autre mur", { toughness: "9" }), "p2");
    [g, copie] = pose(g, creature("Mur", { manaCost: "", typeLine: "Creature — Wall", oracleText: "Flash" , keywords: ["Flash"]}), "p2", "hand");
    g = attaque(g, [hote]);
    g = frappe(g, { choix: (_q, o) => o.find((x) => x.id === b1)?.id }, [b1, b2].map((cardId) => ({ cardId, attackerId: hote })));
    expect([g.cards[b1]!.zone, g.cards[b2]!.zone]).toEqual(["exile", "battlefield"]);
    const r = applyAction(g, { actorId: "p2", action: { type: "castSpell", cardId: copie } as GameAction });
    expect(r.ok).toBe(false);
  });
  it("Kusari-Gama : les blessures au bloqueur s'étendent aux autres créatures du défenseur seulement", () => {
    let { g, hote } = equipe("Kusari-Gama", creature("Porteur", { power: "3", toughness: "9" }));
    let b: string, autre: string, mien: string;
    [g, b] = pose(g, creature("Bloqueur", { toughness: "9" }), "p2");
    [g, autre] = pose(g, creature("Autre", { toughness: "9" }), "p2");
    [g, mien] = pose(g, creature("Mien", { toughness: "9" }));
    g = frappe(attaque(g, [hote]), {}, [{ cardId: b, attackerId: hote }]);
    expect([g.cards[b]!.damage, g.cards[autre]!.damage, g.cards[mien]!.damage]).toEqual([3, 3, undefined]);
  });
  it("Barret Wallace : autant de blessures que de créatures équipées", () => {
    let g = newTestGame(2, 7);
    let barret: string, o: string, e1: string, e2: string;
    [g, barret] = pose(g, vraie("Barret Wallace"));
    [g, o] = pose(g, creature("Ours"));
    [g, e1] = pose(g, equipement("Épée"));
    [g, e2] = pose(g, equipement("Hache"));
    g = attache(attache(g, e1, barret), e2, o);
    g = resous(attaque(g, [barret]));
    expect(g.players.p2!.life).toBe(38);
  });
  it("Rhuk : prend les Équipements de la créature qui attaque, ou qui meurt", () => {
    for (const meurt of [false, true]) {
      let g = newTestGame(2, 7);
      let rhuk: string, o: string, e: string;
      [g, rhuk] = pose(g, vraie("Rhuk, Hexgold Nabber"));
      [g, o] = pose(g, creature("Ours"));
      [g, e] = pose(g, equipement("Épée"));
      g = attache(g, e, o);
      if (meurt) {
        g = structuredClone(g);
        g.cards[o]!.damage = 9;
        g = resous(act(g, "p1", { type: "nextStep" }));
        expect(g.cards[o]!.zone).toBe("graveyard");
      } else g = resous(attaque(g, [o]));
      expect(g.cards[e]!.attachedTo, meurt ? "mort" : "attaque").toBe(rhuk);
    }
  });
  it("Saw : ni la créature équipée ni l'Équipement ne se sacrifient", () => {
    let { g, hote, equip } = equipe("Saw");
    let t: string;
    [g, t] = pose(g, terrain("Forêt"));
    g = attaque(g, [hote]);
    const avant = g.players.p1!.zones.hand.length;
    for (const interdit of [hote, equip]) expect(() => resous(g, { sacrifie: interdit })).toThrow();
    g = resous(g, { sacrifie: t });
    expect([g.cards[t]!.zone, g.cards[hote]!.zone, g.cards[equip]!.zone]).toEqual(["graveyard", "battlefield", "battlefield"]);
    expect(g.players.p1!.zones.hand.length).toBe(avant + 1);
  });
  it("Trepanation Blade : +1/+0 par carte révélée, puis tout au cimetière", () => {
    let { g, hote } = equipe("Trepanation Blade");
    g = structuredClone(g);
    const dessus = g.players.p2!.zones.library.slice(0, 3);
    for (const [i, id] of dessus.entries()) {
      g.cardData[`rev${i}`] = { ...(i === 2 ? terrain("Marais") : creature("Rêve")), id: `rev${i}` };
      g.cards[id]!.cardId = `rev${i}`;
    }
    g = resous(attaque(g, [hote]));
    expect(stats(g, hote)).toBe("5/2");
    expect(dessus.map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "graveyard", "graveyard"]);
  });
  it("Marisi : incite toutes les créatures du joueur blessé, pas les autres", () => {
    let g = newTestGame(3, 7);
    let marisi: string, a: string, b: string;
    [g, marisi] = pose(g, vraie("Marisi, Breaker of the Coil"));
    [g, a] = pose(g, creature("À p2"), "p2");
    [g, b] = pose(g, creature("À p3"), "p3");
    g = frappe(attaque(g, [marisi]));
    expect(!!g.cards[a]!.goadedBy?.length).toBe(true);
    expect(!!g.cards[b]!.goadedBy?.length).toBe(false);
  });
});

describe("Bonus et statiques de l'hôte", () => {
  it("Relic Axe : +1/+1, ou +2/+1 pour un Guerrier", () => {
    const a = equipe("Relic Axe");
    expect(stats(a.g, a.hote)).toBe("3/3");
    const b = equipe("Relic Axe", creature("Guerrier", { typeLine: "Creature — Human Warrior" }));
    expect(stats(b.g, b.hote)).toBe("4/3");
  });
  it("Giant's Amulet, Hunter's Blowgun, Multiclass Baldric : des mots-clés sous condition", () => {
    const amulette = equipe("Giant's Amulet");
    expect(hasKeyword(amulette.g, amulette.g.cards[amulette.hote]!, "Hexproof")).toBe(true);
    amulette.g.cards[amulette.hote]!.tapped = true;
    expect(hasKeyword(structuredClone(amulette.g), amulette.g.cards[amulette.hote]!, "Hexproof")).toBe(false);
    const sarbacane = equipe("Hunter's Blowgun");
    const a = (mot: "Deathtouch" | "Reach", g = sarbacane.g) => hasKeyword(g, g.cards[sarbacane.hote]!, mot);
    expect([a("Deathtouch"), a("Reach")]).toEqual([true, false]);
    const adverse = structuredClone(sarbacane.g);
    adverse.turn.activePlayerId = "p2";
    expect([a("Deathtouch", adverse), a("Reach", adverse)]).toEqual([false, true]);
    const baudrier = equipe("Multiclass Baldric", creature("Porteur", { typeLine: "Creature — Human Rogue" }));
    expect((["Lifelink", "Deathtouch", "Flying"] as const).map((k) => hasKeyword(baudrier.g, baudrier.g.cards[baudrier.hote]!, k))).toEqual([false, true, false]);
  });
  it("Aettir and Priwen : force et endurance de base égales aux points de vie, les bonus s'ajoutent", () => {
    let { g, hote } = equipe("Aettir and Priwen");
    g.cards[hote]!.counters["+1/+1"] = 1;
    expect(stats(g, hote)).toBe("41/41");
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -10 } as GameAction);
    expect(stats(g, hote)).toBe("31/31");
  });
  it("Cloudsteel Kirin : attaché, son contrôleur ne perd pas à 0 point de vie ; détaché, il perd", () => {
    let { g, hote, equip } = equipe("Cloudsteel Kirin", creature("Porteur"), 3);
    expect(hasKeyword(g, g.cards[hote]!, "Flying")).toBe(true);
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -45 } as GameAction);
    expect(g.players.p1!.hasConceded).toBe(false);
    g = structuredClone(g);
    delete g.cards[equip]!.attachedTo;
    g = act(g, "p1", { type: "nextStep" });
    expect(g.players.p1!.hasConceded).toBe(true);
  });
  it("Ring of Evos Isle : le marqueur va sur l'hôte bleu seulement", () => {
    for (const bleu of [true, false]) {
      let { g, hote } = equipe("Ring of Evos Isle", creature("Porteur", { colors: bleu ? ["U"] : ["R"] }));
      g.turn.step = "untap";
      g = resous(act(g, "p1", { type: "nextStep", to: "upkeep" }));
      g = resous(act(g, "p1", { type: "nextStep", to: "main1" }));
      expect(g.cards[hote]!.counters["+1/+1"] ?? 0).toBe(bleu ? 1 : 0);
    }
  });
  it("Bronze Cudgels : +1, puis +2 à la deuxième résolution du tour", () => {
    let { g, hote, equip } = equipe("Bronze Cudgels");
    g = mana(main(g), 4);
    g = resous(active(g, equip, "{2}"));
    expect(stats(g, hote)).toBe("3/2");
    g = resous(active(g, equip, "{2}"));
    expect(stats(g, hote)).toBe("5/2");
  });
  it("Thirsting Axe : la créature qui n'a blessé aucune créature est sacrifiée", () => {
    for (const bloque of [true, false]) {
      let { g, hote } = equipe("Thirsting Axe", creature("Porteur", { toughness: "9" }));
      let b: string;
      [g, b] = pose(g, creature("Bloqueur"), "p2");
      g = frappe(attaque(g, [hote]), {}, bloque ? [{ cardId: b, attackerId: hote }] : []);
      g = resous(act(g, "p1", { type: "nextStep", to: "end" }));
      expect(g.cards[hote]!.zone).toBe(bloque ? "battlefield" : "graveyard");
    }
  });
});

describe("Déclenchements doublés (603.2d)", () => {
  it("The Masamune : une créature qui meurt déclenche l'hôte une fois de plus", () => {
    let { g } = equipe("The Masamune", creature("Porteur", { oracleText: "Whenever another creature dies, you gain 1 life." }));
    let o: string;
    [g, o] = pose(g, creature("Ours"), "p2");
    g = structuredClone(g);
    g.cards[o]!.damage = 9;
    g = resous(act(g, "p1", { type: "nextStep" }));
    expect(g.players.p1!.life).toBe(42);
  });
  const nain = () => creature("Porteur", { oracleText: "Whenever this creature attacks, you gain 1 life." });
  it("Wizard's Staff : une capacité de l'hôte se déclenche une fois de plus, pas celle d'un autre", () => {
    let { g, hote } = equipe("Wizard's Staff", nain());
    let autre: string;
    [g, autre] = pose(g, nain());
    g = resous(attaque(g, [hote, autre]));
    expect(g.players.p1!.life).toBe(43);
  });
  it("Cloud : ses capacités et celles des Équipements attachés, seulement s'il est équipé", () => {
    for (const equipee of [true, false]) {
      let g = newTestGame(2, 7);
      let cloud: string, e: string;
      [g, cloud] = pose(g, vraie("Cloud, Midgar Mercenary"));
      [g, e] = pose(g, fakeCard("Lame", { typeLine: "Artifact — Equipment", oracleText: "Whenever equipped creature attacks, you gain 1 life.\nEquip {1}" }));
      let o: string;
      [g, o] = pose(g, creature("Ours"));
      g = attache(g, e, equipee ? cloud : o);
      g = resous(attaque(g, [equipee ? cloud : o]));
      expect(g.players.p1!.life).toBe(equipee ? 42 : 41);
    }
  });
});

describe("Transformations et jetons", () => {
  it("Dancing Sword : devient une créature 2/1 volante, plus un Équipement", () => {
    let { g, hote, equip } = equipe("Dancing Sword");
    g = structuredClone(g);
    g.cards[hote]!.damage = 9;
    g = resous(act(g, "p1", { type: "nextStep" }));
    expect(stats(g, equip)).toBe("2/1");
    expect(hasKeyword(g, g.cards[equip]!, "Flying")).toBe(true);
    let o: string;
    [g, o] = pose(g, creature("Ours"));
    g = mana(main(g), 3);
    // Il garde « Equip {1} », mais seul un Équipement peut être attaché ainsi (301.5c, 701.3b).
    const r = applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: equip, index: 0, targets: visee(o) } });
    if (r.ok) g = resous(r.state);
    expect(g.cards[equip]!.attachedTo).toBeUndefined();
  });
  it("Mabel : Cragflame arrive avec ses capacités et s'équipe", () => {
    let g = main(newTestGame(2, 7));
    let mabel: string;
    [g, mabel] = pose(g, vraie("Mabel, Heir to Cragflame"), "p1", "hand");
    g = act(g, "p1", { type: "moveCard", cardId: mabel, to: "battlefield", force: true });
    g = resous(g);
    const jeton = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Cragflame")!;
    expect(jeton).toBeDefined();
    g = resous(active(mana(g, 2), jeton, "Equip", { targets: visee(mabel) }));
    expect(g.cards[jeton]!.attachedTo).toBe(mabel);
    expect(stats(g, mabel)).toBe("4/4");
    expect(hasKeyword(g, g.cards[mabel]!, "Trample")).toBe(true);
  });
  it("Oathkeeper : ne ramène que la carte de Samouraï", () => {
    for (const samourai of [true, false]) {
      let { g, hote } = equipe("Oathkeeper, Takeno's Daisho", creature("Porteur", { typeLine: samourai ? "Creature — Human Samurai" : "Creature — Bear" }));
      g = structuredClone(g);
      g.cards[hote]!.damage = 9;
      g = resous(act(g, "p1", { type: "nextStep" }));
      const nom = g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Porteur");
      expect(nom).toBe(samourai);
    }
  });
  it("Construct a Cosmic Cube : la deuxième pioche crée le Scélérat et met le marqueur", () => {
    let g = main(newTestGame(2, 7));
    let cube: string;
    [g, cube] = pose(g, vraie("Construct a Cosmic Cube"));
    let s: string;
    [g, s] = pose(g, fakeCard("Pioche", { typeLine: "Instant", manaCost: "", oracleText: "Draw two cards." }), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: s } as GameAction));
    expect(g.cards[cube]!.counters.plan).toBe(1);
    const v = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
    expect(hasKeyword(g, g.cards[v]!, "Menace")).toBe(true);
  });
});
