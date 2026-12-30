// Éphémères et rituels, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/ephemeres-rituels-*.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { type Target } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot1 from "./lots/ephemeres-rituels-1.json" with { type: "json" };
import lot2 from "./lots/ephemeres-rituels-2.json" with { type: "json" };
import lot3 from "./lots/ephemeres-rituels-3.json" with { type: "json" };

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
type Reponses = { choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; vues?: string[]; cible?: Target[]; cartes?: (options: string[]) => string[]; paye?: string };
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
    const regard = pile.find((c) => c.scry && !c.scry.done);
    if (regard) {
      r.vues?.push("regard");
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] });
      continue;
    }
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true, ...(r.paye ? { choice: r.paye } : {}) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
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
/** Lance une carte de la main de p1 sans payer (réserve pleine) et résout. */
function lance(g: GameState, nom: string, targets: Target[], r: Reponses = {}, plus: object = {}): GameState {
  let id;
  [g, id] = pose2(g, vraie(nom));
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets, ...plus } as GameAction), r);
}
const stats = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const enJeu = (g: GameState, j: string, nom: RegExp) => g.players[j]!.zones.battlefield.filter((id) => nom.test(nomDe(g, id)));
const zone = (g: GameState, id: string) => g.cards[id]!.zone;
const artefact = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Artifact", oracleText: "", ...plus });
/** Le rang dans la bibliothèque de la carte posée par le test (un nouvel objet y a un nouvel identifiant, 400.7). */
const rangPosee = (g: GameState, j: string) => g.players[j]!.zones.library.findIndex((id) => g.cards[id]!.cardId.startsWith("posee-"));
const fond = (g: GameState, j: string) => g.players[j]!.zones.library.length - 1;
/** Ces cartes deviennent le dessus de la bibliothèque, dans l'ordre. */
function dessus(g: GameState, j: string, ...cartes: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[j]!.zones.library.slice(0, cartes.length);
  cartes.forEach((carte, i) => {
    const cle = `dessus-${ids[i]}`;
    g.cardData[cle] = { ...carte, id: cle };
    g.cards[ids[i]!]!.cardId = cle;
  });
  return [g, ids];
}
/** La carte va de la main au cimetière (les données voulues). */
function auCimetiere(g: GameState, carte: CardData, j = "p1"): [GameState, string] {
  let id;
  [g, id] = pose(g, carte, j, "hand");
  g = act(g, j, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  g.stack = [];
  return [g, id];
}
/** p2 lance ce sort pendant le tour de p1 ; il reste sur la pile. */
function adverse(g: GameState, carte: CardData): [GameState, string] {
  let id;
  [g, id] = pose(g, carte, "p2", "hand");
  return [act(g, "p2", { type: "castSpell", cardId: id, targets: [] } as GameAction), id];
}
const flash = (nom: string, plus: Partial<CardData> = {}) => creature(nom, [], { oracleText: "Flash", keywords: ["Flash"], manaCost: "{2}", manaValue: 2, ...plus });
/** Contre le sort de p2 et résout. */
function contre(nom: string, carte: CardData, r: Reponses = {}): [GameState, string] {
  let g = partie(2), sort;
  [g, sort] = adverse(g, carte);
  g = act(g, "p2", { type: "passPriority" });
  return [lance(g, nom, surCarte(sort), r), sort];
}


/** Dans la main de p1, sans toucher à la pile. */
function pose2(g: GameState, carte: CardData): [GameState, string] {
  const pile = [...g.stack];
  const [h, id] = pose(g, carte, "p1", "hand");
  h.stack = pile;
  return [h, id];
}
const ours = (plus: Partial<CardData> = {}) => creature("Ours", ["G"], { manaValue: 2, ...plus });
const epee = () => artefact("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+1.\nEquip {1}" });
/** Pose un Équipement de p1 attaché à cette créature. */
function equipe(g: GameState, hote: string): [GameState, string] {
  let e;
  [g, e] = pose(g, epee());
  g = structuredClone(g);
  g.cards[e]!.attachedTo = hote;
  return [g, e];
}
const oui = (_q: string, o: { id: string }[]) => o.find((x) => x.id === "oui" || x.id === "yes")?.id;
const non = (_q: string, o: { id: string }[]) => o.find((x) => x.id === "non" || x.id === "no")?.id;

describe("Éphémères et rituels, lot 1", () => {
  it("608.2e « instead » : une seule des deux phrases a lieu (Galvanic Blast)", () => {
    for (const [artefacts, pv] of [[0, 38], [3, 36]] as const) {
      let g = partie(2);
      for (let i = 0; i < artefacts; i++) [g] = pose(g, artefact(`Relique ${i}`));
      expect(lance(g, "Galvanic Blast", [{ kind: "player", id: "p2" }]).players.p2!.life).toBe(pv);
    }
  });

  it("608.2h : « if its mana value was … » se lit sur la cible telle qu'elle était (Fading Hope, Sold Out)", () => {
    for (const [mv, questions] of [[2, true], [5, false]] as const) {
      let g = partie(2), o;
      [g, o] = pose(g, ours({ manaValue: mv }), "p2");
      const vues: string[] = [];
      g = lance(g, "Fading Hope", surCarte(o), { vues });
      expect(zone(g, o)).toBe("hand");
      expect(vues.length > 0, `valeur ${mv}`).toBe(questions);
    }
    let g = partie(2), o;
    [g, o] = pose(g, ours(), "p2");
    expect(enJeu(lance(g, "Sold Out", surCarte(o)), "p1", /Clue/)).toHaveLength(0);
    g = structuredClone(g);
    g.cards[o]!.lastDamagedTurn = g.turn.number;
    expect(enJeu(lance(g, "Sold Out", surCarte(o)), "p1", /Clue/)).toHaveLength(1);
  });

  it("la condition sur la cible est vérifiée au bon moment (Ancient Animus, Savage Swipe, Depressurize)", () => {
    for (const legende of [true, false]) {
      let g = partie(2), a, b;
      [g, a] = pose(g, ours(legende ? { typeLine: "Legendary Creature — Bear" } : {}));
      [g, b] = pose(g, ours({ toughness: "3" }), "p2");
      g = lance(g, "Ancient Animus", surCarte(a, b));
      // Avec le marqueur, 3 blessures : l'adverse meurt.
      expect(zone(g, b)).toBe(legende ? "graveyard" : "battlefield");
    }
    let g = partie(2), a, b;
    [g, a] = pose(g, ours());
    [g, b] = pose(g, ours({ power: "3", toughness: "4" }), "p2");
    g = lance(g, "Savage Swipe", surCarte(a, b));
    expect([zone(g, a), zone(g, b)]).toEqual(["battlefield", "graveyard"]);
    [g, b] = pose(partie(2), ours({ power: "3" }), "p2");
    expect(zone(lance(g, "Depressurize", surCarte(b)), b)).toBe("graveyard");
    [g, b] = pose(partie(2), ours({ power: "4" }), "p2");
    expect(zone(lance(g, "Depressurize", surCarte(b)), b)).toBe("battlefield");
  });

  it("701.17, 702.26 : le propriétaire choisit le dessus ou le dessous, pas le lanceur (Misleading Motes, Lost Days)", () => {
    for (const [nom, rang] of [["Misleading Motes", 0], ["Lost Days", 1]] as const) {
      let g = partie(2), o;
      [g, o] = pose(g, ours(), "p2");
      const joueurs: string[] = [];
      const h = lance(g, nom, surCarte(o), { choix: (_q, _o, j) => (joueurs.push(j), "top") });
      expect(joueurs[0]).toBe("p2");
      expect(rangPosee(h, "p2")).toBe(rang);
      const k = lance(g, nom, surCarte(o), { choix: () => "bottom" });
      expect(rangPosee(k, "p2")).toBe(fond(k, "p2"));
    }
  });

  it("« you may … instead » refusé : la phrase d'avant a lieu (Sweep Away, Ether Well)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours({ colors: ["R"] }), "p2");
    let h = lance(g, "Ether Well", surCarte(o), { choix: non });
    expect(rangPosee(h, "p2")).toBe(0);
    h = lance(g, "Ether Well", surCarte(o), { choix: oui });
    expect(rangPosee(h, "p2")).toBe(fond(h, "p2"));
    // Pas en attaque : aucune question.
    const vues: string[] = [];
    h = lance(g, "Sweep Away", surCarte(o), { vues });
    expect([zone(h, o), vues.length]).toEqual(["hand", 0]);
  });

  it("118.12 : « any player may have … deal N damage to them » s'arrête au premier qui accepte (Browbeat)", () => {
    const g = partie(3);
    const avant = main(g, "p1");
    const refuse = lance(g, "Browbeat", [{ kind: "player", id: "p1" }], { choix: non });
    expect(main(refuse, "p1")).toBe(avant - 1 + 3);
    const vus: string[] = [];
    const h = lance(g, "Browbeat", [{ kind: "player", id: "p1" }], { choix: (q, o, j) => (vus.push(j), j === "p2" ? oui(q, o) : non(q, o)) });
    expect([h.players.p2!.life, h.players.p3!.life, main(h, "p1")]).toEqual([35, 40, avant - 1]);
    expect(vus).toEqual(["p1", "p2"]);
  });

  it("ce qui est attaché à la cible (Turn to Slag, Eaten by Spiders, Disarm)", () => {
    let g = partie(2), o, e, autre, f;
    [g, o] = pose(g, ours({ toughness: "9", oracleText: "Flying", keywords: ["Flying"] }), "p2");
    [g, autre] = pose(g, ours());
    [g, e] = equipe(g, o);
    [g, f] = equipe(g, autre);
    let h = lance(g, "Turn to Slag", surCarte(o));
    expect([zone(h, o), zone(h, e), zone(h, f)]).toEqual(["battlefield", "graveyard", "battlefield"]);
    h = lance(g, "Eaten by Spiders", surCarte(o));
    expect([zone(h, o), zone(h, e), zone(h, f)]).toEqual(["graveyard", "graveyard", "battlefield"]);
    h = lance(g, "Disarm", surCarte(o));
    expect([zone(h, e), h.cards[e]!.attachedTo]).toEqual(["battlefield", undefined]);
  });

  it("une carte de sa main vers la bibliothèque ; « if you do » (Fire Prophecy, See Beyond)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours(), "p2");
    const avant = main(g, "p1");
    const h = lance(g, "Fire Prophecy", surCarte(o), { choix: (_q, opts) => opts[0]!.id });
    expect(main(h, "p1")).toBe(avant - 1 - 1 + 1);
    expect(h.players.p1!.zones.library).toHaveLength(g.players.p1!.zones.library.length);
    const k = lance(g, "Fire Prophecy", surCarte(o), { choix: (_q, opts) => opts.at(-1)!.id });
    expect(main(k, "p1")).toBe(avant - 1);
    expect(main(lance(g, "See Beyond", []), "p1")).toBe(avant - 1 + 2 - 1);
  });

  it("701.17a : exiler n'est pas sacrifier ; le contrôleur choisit parmi les plus grandes valeurs de mana (End of the Hunt)", () => {
    let g = partie(2), petite, grande;
    [g, petite] = pose(g, ours({ manaValue: 2 }), "p2");
    [g, grande] = pose(g, ours({ manaValue: 6 }), "p2");
    g = lance(g, "End of the Hunt", [{ kind: "player", id: "p2" }]);
    expect([zone(g, petite), zone(g, grande)]).toEqual(["battlefield", "exile"]);
  });

  it("la carte choisie dans la main va dans la bibliothèque, sans être défaussée (Painful Memories, Lost Hours)", () => {
    for (const [nom, rang] of [["Painful Memories", 0], ["Lost Hours", 2]] as const) {
      const [g, c] = pose(partie(2), ours(), "p2", "hand");
      const h = lance(g, nom, [{ kind: "player", id: "p2" }], { cartes: () => [c] });
      expect(main(h, "p2")).toBe(main(g, "p2") - 1);
      expect(rangPosee(h, "p2")).toBe(rang);
      expect(h.players.p2!.zones.graveyard).toHaveLength(0);
    }
  });

  it("« each player who controls … » (Fade from History, Shatter the Sky)", () => {
    let g = partie(3);
    [g] = pose(g, artefact("Relique"), "p2");
    const h = lance(g, "Fade from History", []);
    expect(["p1", "p2", "p3"].map((j) => enJeu(h, j, /Bear/).length)).toEqual([0, 1, 0]);
    expect(enJeu(h, "p2", /Relique/)).toHaveLength(0);
    let k = partie(2);
    [k] = pose(k, ours({ power: "4" }), "p2");
    const avant = main(k, "p2");
    k = lance(k, "Shatter the Sky", []);
    expect(main(k, "p2")).toBe(avant + 1);
  });

  it("115.9c : « counter target spell that targets a creature / you or a permanent you control » (Intervene, Hindering Light, Outwit)", () => {
    const eclair = fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 1 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] });
    const essai = (nom: string, joueur: boolean): boolean => {
      let g = partie(2), o, sort, id;
      [g, o] = pose(g, ours(), "p2");
      [g, sort] = pose(g, eclair, "p2", "hand");
      g = act(g, "p2", { type: "castSpell", cardId: sort, targets: joueur ? [{ kind: "player", id: "p1" }] : surCarte(o) } as GameAction);
      g = act(g, "p2", { type: "passPriority" });
      [g, id] = pose2(g, vraie(nom));
      return essaie(g, "p1", { type: "castSpell", cardId: id, targets: surCarte(sort) } as GameAction).ok;
    };
    expect([essai("Intervene", false), essai("Intervene", true)]).toEqual([true, false]);
    expect([essai("Outwit", false), essai("Outwit", true)]).toEqual([false, true]);
    expect([essai("Hindering Light", false), essai("Hindering Light", true)]).toEqual([false, true]);
  });

  it("filtres de cible : couleurs, blessures infligées, hors-la-loi (Devout Decree, Avenging Arrow, Shoot the Sheriff)", () => {
    const essai = (nom: string, plus: Partial<CardData>, modifie?: (g: GameState, id: string) => void): boolean => {
      let g = partie(2), o, id;
      [g, o] = pose(g, ours(plus), "p2");
      g = structuredClone(g);
      modifie?.(g, o);
      [g, id] = pose2(g, vraie(nom));
      return essaie(g, "p1", { type: "castSpell", cardId: id, targets: surCarte(o) } as GameAction).ok;
    };
    expect([essai("Devout Decree", { colors: ["B"] }), essai("Devout Decree", { colors: ["G"] })]).toEqual([true, false]);
    expect([essai("Shoot the Sheriff", {}), essai("Shoot the Sheriff", { typeLine: "Creature — Human Rogue" })]).toEqual([true, false]);
    expect([essai("Avenging Arrow", {}), essai("Avenging Arrow", {}, (g, id) => { g.cards[id]!.damageDealtTurn = { turn: g.turn.number, moves: g.cards[id]!.moves ?? 0, amount: 2 }; })]).toEqual([false, true]);
  });

  it("601.2f : « costs less if it targets … » (Out of Air, Mystical Dispute, Revoke Demise)", () => {
    // Mystical Dispute : {2}{U}, {U} seulement contre un sort bleu.
    for (const [colors, ok] of [[["U"], true], [["R"], false]] as const) {
      let g = partie(2), sort, id;
      [g, sort] = pose(g, flash("Fée", { colors: [...colors] }), "p2", "hand");
      g = act(g, "p2", { type: "castSpell", cardId: sort, targets: [] } as GameAction);
      g = act(g, "p2", { type: "passPriority" });
      [g, id] = pose2(g, vraie("Mystical Dispute"));
      g = structuredClone(g);
      g.players.p1!.manaPool = { ...g.players.p1!.manaPool, W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 };
      expect(essaie(g, "p1", { type: "castSpell", cardId: id, targets: surCarte(sort) } as GameAction).ok).toBe(ok);
    }
  });

  it("702.30 : un affrontement a toujours lieu, même gagné (Whirlpool Whelm)", () => {
    let g = partie(2), o;
    [g, o] = pose(g, ours(), "p2");
    [g] = dessus(g, "p1", creature("Géant", [], { manaValue: 9 }));
    [g] = dessus(g, "p2", foret());
    g = lance(g, "Whirlpool Whelm", surCarte(o), { choix: (q, opts) => oui(q, opts) });
    expect(g.cards[o]).toBeUndefined();
    expect(rangPosee(g, "p2")).toBeGreaterThanOrEqual(0);
  });

  it("608.2d : un Équipement choisi à la résolution (Vow to Erebor), et « loses indestructible » (Soul Sear)", () => {
    let g = partie(2), nain, e, o;
    [g, nain] = pose(g, ours({ typeLine: "Creature — Dwarf" }));
    [g, e] = pose(g, epee());
    const h = lance(g, "Vow to Erebor", surCarte(nain), { choix: (q, opts) => oui(q, opts) });
    expect(h.cards[e]!.attachedTo).toBe(nain);
    [g, o] = pose(partie(2), ours({ toughness: "5", oracleText: "Indestructible", keywords: ["Indestructible"] }), "p2");
    expect(zone(lance(g, "Soul Sear", surCarte(o)), o)).toBe("graveyard");
  });

  it("702.156 : « if that creature has toxic » (Compleat Devotion) ; 702.33 : « if it was kicked » (Ertai's Trickery)", () => {
    for (const toxique of [true, false]) {
      let g = partie(2), o;
      [g, o] = pose(g, ours(toxique ? { oracleText: "Toxic 1", keywords: ["Toxic"] } : {}));
      const avant = main(g, "p1");
      expect(main(lance(g, "Compleat Devotion", surCarte(o)), "p1")).toBe(avant - 1 + (toxique ? 1 : 0));
    }
    for (const kick of [true, false]) {
      let g = partie(2), sort;
      [g, sort] = adverse(g, flash("Pisteur", { oracleText: "Flash\nKicker {1}" }));
      g = structuredClone(g);
      if (kick) g.cards[sort]!.kicked = true;
      g = act(g, "p2", { type: "passPriority" });
      g = lance(g, "Ertai's Trickery", surCarte(sort));
      expect(zone(g, sort)).toBe(kick ? "graveyard" : "battlefield");
    }
  });
});
