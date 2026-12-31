import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, named, put, toMain } from "./argentum-helpers.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { abilitiesOfCard } from "../src/triggers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, lot 5c : une carte (ou une règle) par test, textes Oracle exacts.

type Cible = { kind: "card" | "player"; id: string };
type Choix = (c: NonNullable<GameState["replacementChoice"]>) => string;
const conseil: Choix = (c) => c.recommended ?? c.options[0]!.id;

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}
const corps = (power: number, toughness: number): Partial<CardData> => ({ power: String(power), toughness: String(toughness) });

function regler(g: GameState, choix: Choix = conseil): GameState {
  for (let i = 0; i < 120; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.pendingCast) return g;
    const attente = g.stack.map((id) => g.cards[id]!).find((k) => k.ability?.needsTargets);
    if (attente || g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.awaitingDecision)) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const lancer = (g: GameState, carte: CardData, targets: Cible[] = [], plus: object = {}, choix: Choix = conseil, resoudre = true): GameState => {
  let id: string;
  [g, id] = inHand(g, "p1", carte);
  g = act(g, "p1", { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}), ...plus } as never);
  return resoudre ? regler(g, choix) : g;
};
const carte = (id: string): Cible => ({ kind: "card", id });
const joueur = (id: string): Cible => ({ kind: "player", id });
const force = (g: GameState, id: string) => [creatureStats(g, g.cards[id]!).power, creatureStats(g, g.cards[id]!).toughness];
/** Avance jusqu'à `fin` en défaussant au nettoyage et en gardant les choix conseillés. */
const avancer = (g: GameState, fin: (s: GameState) => boolean): GameState => {
  for (let i = 0; i < 80 && !fin(g); i++) {
    g = regler(g);
    if (fin(g)) break;
    const p = g.players[g.turn.activePlayerId]!;
    if (g.turn.step === "cleanup" && p.zones.hand.length > 7) g = act(g, p.id, { type: "discardToHandSize", cardIds: p.zones.hand.slice(7) } as never);
    else g = nextStepNoBlocks(g);
  }
  if (!fin(g)) throw new Error(`Étape non atteinte (${g.turn.step}, ${g.turn.activePlayerId})`);
  return g;
};
const jusqua = (g: GameState, etape: string) => advanceUntil(g, (s) => s.turn.step === etape);
const attaquer = (g: GameState, ids: Record<string, string>, exert: string[] = []) =>
  act(jusqua(g, "declareAttackers"), g.turn.activePlayerId, { type: "declareAttackers", attackers: Object.entries(ids).map(([cardId, defender]) => ({ cardId, defender, ...(exert.includes(cardId) ? { exert: true } : {}) })) });

const mana = (g: GameState, pool: Record<string, number>) => Object.entries(pool).reduce((s, [m, delta]) => act(s, "p1", { type: "adjustMana", mana: m, delta } as never), g);
const auCimetiere = (g: GameState, joueurId: string, c: CardData, n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inLibrary(g, joueurId, c, n);
  g = act(g, joueurId, { type: "moveCard", cardId: id, to: "graveyard" } as never);
  return [g, id];
};
/** Choisit les cibles puis accepte les « you may » en attente. */
const repondre = (g: GameState, targets: Cible[]): GameState => {
  for (let i = 0; i < 6; i++) {
    const vise = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    const decide = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (vise) g = regler(act(g, "p1", { type: "chooseTargets", cardId: vise, targets } as never), oui);
    else if (decide) g = regler(act(g, "p1", { type: "decideOptional", cardId: decide, accept: true } as never), oui);
    else break;
  }
  return g;
};
const viderMain = (g: GameState) => g.players.p1!.zones.hand.slice(2).reduce((s, id) => act(s, "p1", { type: "moveCard", cardId: id, to: "library" } as never), g);
const enJeu = (g: GameState, id: string) => g.cards[id]!.zone === "battlefield";
const oui: Choix = (c) => c.options.find((o) => o.id === "oui")?.id ?? conseil(c);
const defausse = () => fakeCard("Rummage", { typeLine: "Sorcery", oracleText: "Discard a card.", manaCost: "{0}" });

const aura = (g: GameState, joueurId: string, c: CardData, hote: Cible): [GameState, string] => {
  let id: string;
  if (joueurId === "p1") {
    [g, id] = inHand(g, "p1", c, 1);
    g = regler(act(g, "p1", { type: "castSpell", cardId: id, targets: [hote] } as never));
    return [g, id];
  }
  throw new Error("Seul p1 lance");
};
/** Une carte à deux faces (Aventure). */
const aventure = (name: string): CardData => {
  const c = (precons as unknown as { cards: Record<string, { t: string; f: { n: string; t: string; o: string }[] }> }).cards[name]!;
  const plus = [{ manaCost: "{1}{W}", power: "2", toughness: "2" }, { manaCost: "{2}{B}" }];
  return fakeCard(name, { typeLine: c.t, manaCost: "{1}{W}", manaValue: 2, layout: "adventure", ...corps(2, 2), faces: c.f.map((f, i) => ({ name: f.n, typeLine: f.t, oracleText: f.o, ...plus[i] })) } as never);
};
/** Résout la pile en répondant aux cartes à choisir et aux « you may » (`cartes` d'abord, sinon la première possible). */
const toutResoudre = (g: GameState, choix: Choix = conseil, cartes: string[] = []): GameState => {
  for (let i = 0; i < 40 && (g.stack.length || g.replacementChoice); i++) {
    g = regler(g, choix);
    const pick = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice);
    const decide = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (pick) {
      const c = pick.cardChoice!;
      const pris = cartes.filter((x) => c.options.includes(x));
      g = act(g, c.playerId ?? pick.controllerId, { type: "chooseCards", cardId: pick.instanceId, cardIds: pris.length ? pris : c.options.slice(0, Math.max(1, c.min ?? 1)) } as never);
    } else if (decide) g = act(g, g.cards[decide]!.controllerId, { type: "decideOptional", cardId: decide, accept: true } as never);
    else break;
  }
  return g;
};
/** Les capacités que ce permanent a en ce moment, en plus de celles imprimées. */
const donnees = (g: GameState, id: string) => characteristics(g, g.cards[id]!).abilities.join();
const jetons = (g: GameState, j: string) => g.players[j]!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
/** Donne son texte à un choix par question (motif), sinon le conseil. */
const selon = (...regles: [RegExp, string][]): Choix => (c) => {
  for (const [motif, id] of regles) if (motif.test(c.what) && c.options.some((o) => o.id === id)) return id;
  return conseil(c);
};
const bibliotheque = (g: GameState, j: string, cartes: CardData[]): [GameState, string[]] => {
  const ids: string[] = [];
  cartes.forEach((c, i) => {
    let id: string;
    [g, id] = inLibrary(g, j, c, i);
    ids.push(id);
  });
  return [g, ids];
};
const rituel = (nom: string, mv = 1) => fakeCard(nom, { typeLine: "Sorcery", oracleText: "You gain 1 life.", manaCost: `{${mv}}`, manaValue: mv });
const ours = (nom = "Ours", f = 2, e = 2, plus: Partial<CardData> = {}) => creature(nom, f, e, { manaCost: "{0}", ...plus });
const poisson = () => fakeCard("Pêche", { typeLine: "Sorcery", oracleText: "Create a 1/1 blue Fish creature token.", manaCost: "{0}" });
const jetonOurs = () => fakeCard("Appel", { typeLine: "Sorcery", oracleText: "Create a 2/2 green Bear creature token.", manaCost: "{0}" });

const artefact = (nom: string, mv = 1, texte = "") => fakeCard(nom, { typeLine: "Artifact", oracleText: texte, manaCost: `{${mv}}`, manaValue: mv });
const terrain = (nom: string, type = "Basic Land — Forest") => fakeCard(nom, { typeLine: type, oracleText: "", manaCost: "" });
const pv = (g: GameState, j: string) => g.players[j]!.life;
/** p1 déclare ces attaquants, sans bloqueurs, jusqu'aux blessures de combat. */
const frapper = (g: GameState, ids: Record<string, string>, choix: Choix = conseil) => {
  g = attaquer(g, ids);
  for (let i = 0; i < 20 && !["combatDamage", "endCombat", "main2"].includes(g.turn.step); i++) g = g.stack.length || g.replacementChoice ? regler(g, choix) : nextStepNoBlocks(g);
  return g;
};
const activer = (g: GameState, id: string, abilityIndex = 0, targets: Cible[] = [], plus: object = {}, p = "p1") => act(g, p, { type: "activateAbility", cardId: id, index: abilityIndex, ...(targets.length ? { targets } : {}), ...plus } as never);
/** Le prochain tour de p1, à sa première phase principale. */
const tourSuivant = (g: GameState) => {
  const t = g.turn.number;
  return avancer(g, (s) => s.turn.number > t && s.turn.activePlayerId === "p1" && s.turn.step === "main1");
};

/** Choisit les modes, puis les cibles, de la capacité ou du sort en attente. */
const moder = (g: GameState, mode: number, targets: Cible[] = [], choix: Choix = conseil) => {
  const id = g.stack.at(-1)!;
  g = act(g, "p1", { type: "chooseModes", cardId: id, modes: [mode] } as never);
  if (targets.length && g.cards[id]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: id, targets } as never);
  return regler(g, choix);
};
const devinette = () => fakeCard("Bout de bois", { typeLine: "Artifact", oracleText: "{2}: Untap target creature.", manaCost: "{0}" });

describe("lot 5c : sorts", () => {
  it("Fireball : X divisé également, arrondi à l'inférieur, {1} de plus par cible après la première", () => {
    let g = toMain(newTestGame(3)), a: string, b: string, f: string;
    [g, a] = put(g, "p2", ours("A", 1, 9));
    [g, b] = put(g, "p2", ours("B", 1, 9), 1);
    [g, f] = inHand(g, "p1", real("Fireball", { manaCost: "{X}{R}" }));
    const tir = { type: "castSpell", cardId: f, x: 7, targets: [carte(a), carte(b), joueur("p3")] } as never;
    expect(() => act(mana(g, { R: 1, C: 8 }), "p1", tir)).toThrow();
    g = regler(act(mana(g, { R: 1, C: 9 }), "p1", tir));
    expect([g.cards[a]!.damage, g.cards[b]!.damage, pv(g, "p3")]).toEqual([2, 2, 38]);
  });

  it("Fireball : une cible devenue illégale ne compte plus dans la division (608.2b)", () => {
    let g = toMain(newTestGame(2)), a: string, f: string;
    [g, a] = put(g, "p2", ours("A", 1, 9));
    [g, f] = inHand(g, "p1", real("Fireball", { manaCost: "{X}{R}" }));
    g = act(mana(g, { R: 1, C: 5 }), "p1", { type: "castSpell", cardId: f, x: 4, targets: [carte(a), joueur("p2")] } as never);
    g = regler(act(g, "p2", { type: "moveCard", cardId: a, to: "hand" } as never));
    expect(pv(g, "p2")).toBe(36);
  });

  it("Decoy Gambit : chaque contrôleur fait piocher ou rend sa créature", () => {
    let g = toMain(newTestGame(3)), a: string, b: string;
    [g, a] = put(g, "p2", ours("A"));
    [g, b] = put(g, "p3", ours("B"));
    const avant = main(g, "p1");
    g = lancer(g, real("Decoy Gambit"), [carte(a), carte(b)], {}, (c) => (c.playerId === "p2" ? "oui" : "non"));
    expect(enJeu(g, a)).toBe(true);
    expect(g.cards[b]!.zone).toBe("hand");
    expect(main(g, "p1") - avant).toBe(0); // une carte piochée, moins Decoy Gambit
  });

  it("Drown in the Loch : la valeur de mana se compare au cimetière du contrôleur de la cible", () => {
    let g = toMain(newTestGame(3)), a: string, b: string, d: string;
    [g, a] = put(g, "p2", ours("A", 2, 2, { manaValue: 2 }));
    [g, b] = put(g, "p3", ours("B", 2, 2, { manaValue: 2 }));
    for (const n of [0, 1]) [g] = auCimetiere(g, "p2", rituel(`R${n}`), n);
    [g, d] = inHand(g, "p1", real("Drown in the Loch"));
    expect(() => act(g, "p1", { type: "castSpell", cardId: d, modes: [1], targets: [carte(b)] } as never)).toThrow();
    g = regler(act(g, "p1", { type: "castSpell", cardId: d, modes: [1], targets: [carte(a)] } as never));
    expect(enJeu(g, a)).toBe(false);
  });

  it("Lifestream's Blessing : la plus grande force au lancement, et 2X points de vie depuis l'exil", () => {
    let g = toMain(newTestGame(2)), a: string;
    [g, a] = put(g, "p1", ours("Gros", 4, 4));
    const avant = main(g, "p1");
    g = lancer(g, real("Lifestream's Blessing"), [], {}, conseil, false);
    g = regler(act(g, "p1", { type: "moveCard", cardId: a, to: "hand" } as never));
    expect(main(g, "p1") - avant).toBe(4); // quatre piochées, la créature en main, moins le sort
    expect(pv(g, "p1")).toBe(40);
  });

  it("Lifestream's Blessing : présagé puis lancé depuis l'exil, 2X points de vie en plus", () => {
    let g = toMain(newTestGame(2)), l: string;
    [g] = put(g, "p1", ours("Gros", 4, 4));
    [g, l] = inHand(g, "p1", real("Lifestream's Blessing", { manaCost: "{4}{G}{G}", keywords: ["Foretell"] }));
    g = act(mana(g, { C: 2 }), "p1", { type: "foretell", cardId: l } as never);
    g = tourSuivant(g);
    const avant = main(g, "p1");
    g = regler(act(mana(g, { G: 1, C: 4 }), "p1", { type: "castSpell", cardId: l } as never));
    expect([main(g, "p1") - avant, pv(g, "p1")]).toEqual([4, 48]);
  });

  it("Teferi's Reproach : protection contre tout, total de points de vie figé, permanents déphasés jusqu'à son tour", () => {
    let g = toMain(newTestGame(2)), a: string, t: string, r: string;
    [g, a] = put(g, "p2", ours("A"));
    [g, t] = put(g, "p2", terrain("Forêt"), 1);
    [g, r] = inHand(g, "p1", real("Teferi's Reproach"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: r, targets: [joueur("p2")] } as never));
    expect(g.cards[a]!.zone).toBe("phasedOut");
    expect(enJeu(g, t)).toBe(true);
    expect(g.cards[r]!.zone).toBe("exile");
    const choc = fakeCard("Choc", { typeLine: "Instant", oracleText: "Choc deals 2 damage to target player.", manaCost: "{0}" });
    expect(() => lancer(g, choc, [joueur("p2")])).toThrow();
    g = lancer(g, fakeCard("Drain", { typeLine: "Sorcery", oracleText: "Each opponent loses 3 life.", manaCost: "{0}" }));
    expect(pv(g, "p2")).toBe(40);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    expect(enJeu(g, a)).toBe(true);
    expect(pv(g, "p2")).toBe(40);
  });

  it("Tempt with Mayhem : une copie, plus une par adversaire qui a copié", () => {
    let g = toMain(newTestGame(3)), s: string, t: string;
    [g, s] = inHand(g, "p1", rituel("Baume", 0));
    [g, t] = inHand(g, "p1", real("Tempt with Mayhem"), 1);
    g = act(g, "p1", { type: "castSpell", cardId: s } as never);
    g = act(g, "p1", { type: "castSpell", cardId: t, targets: [carte(s)] } as never);
    g = regler(g, (c) => (c.playerId === "p2" ? "oui" : c.playerId === "p3" ? "non" : conseil(c)));
    expect([pv(g, "p1"), pv(g, "p2"), pv(g, "p3")]).toEqual([43, 41, 40]);
  });

  it("Audacious Swap : le propriétaire mélange, exile le dessus, puis terrain en jeu ou sort gratuit", () => {
    for (const cas of ["terrain", "sort"] as const) {
      let g = toMain(newTestGame(2)), a: string, e: string, s: string;
      const garni = cas === "terrain" ? terrain("Forêt") : rituel("Baume", 5);
      g = structuredClone(g);
      for (const id of g.players.p2!.zones.library) g.cardData[g.cards[id]!.cardId] = { ...garni, id: g.cards[id]!.cardId } as never;
      [g, a] = put(g, "p2", { ...garni, name: "Visé", typeLine: "Artifact" } as never);
      g.cardData[g.cards[a]!.cardId] = { ...g.cardData[g.cards[a]!.cardId]!, ...(cas === "terrain" ? { typeLine: "Artifact Land", oracleText: "" } : { typeLine: "Artifact", manaCost: "{0}" }) };
      [g, e] = put(g, "p2", fakeCard("Ench", { typeLine: "Enchantment", oracleText: "" }), 1);
      [g, s] = inHand(g, "p1", real("Audacious Swap"));
      expect(() => act(g, "p1", { type: "castSpell", cardId: s, targets: [carte(e)] } as never)).toThrow();
      const n = g.players.p2!.zones.battlefield.length;
      g = regler(act(g, "p1", { type: "castSpell", cardId: s, targets: [carte(a)] } as never));
      if (cas === "terrain") expect(g.players.p2!.zones.battlefield.length).toBe(n);
      else {
        expect(g.pendingCast?.playerId).toBe("p2");
        g = regler(act(g, "p2", { type: "castSpell", cardId: g.pendingCast!.cardId } as never));
        expect(g.players.p2!.zones.battlefield.length === n || pv(g, "p2") === 41).toBe(true);
      }
    }
  });

  it("Make an Example : chaque adversaire fait deux piles, je choisis celle qu'il sacrifie", () => {
    let g = toMain(newTestGame(2)), a: string, b: string, d: string, mien: string;
    [g, a] = put(g, "p2", ours("A", 5, 5));
    [g, b] = put(g, "p2", ours("B", 1, 1), 1);
    [g, d] = put(g, "p2", ours("C", 1, 1), 2);
    [g, mien] = put(g, "p1", ours("Mien"));
    const posees: string[] = [];
    g = lancer(g, real("Make an Example"), [], {}, (c) => {
      posees.push(c.playerId);
      if (c.playerId === "p1") return "deux";
      return c.options.find((o) => o.id === a)?.id ?? c.options.find((o) => ![a, b, d].includes(o.id))?.id ?? conseil(c);
    });
    expect(posees).toContain("p2");
    expect([a, b, d, mien].map((x) => enJeu(g, x))).toEqual([true, false, false, true]);
  });
});

describe("lot 5c : créatures et déclencheurs", () => {
  it("Marath : autant de marqueurs que de mana dépensé ; X ne peut pas être 0 ; un jeton X/X", () => {
    let g = toMain(newTestGame(2)), m: string;
    [g, m] = inHand(g, "p1", real("Marath, Will of the Wild", { ...corps(0, 0), manaCost: "{R}{G}{W}" }));
    g = regler(act(mana(g, { R: 1, G: 1, W: 1 }), "p1", { type: "castSpell", cardId: m } as never));
    expect(g.cards[m]!.counters["+1/+1"]).toBe(3);
    expect(() => activer(g, m, 0, [], { x: 0 })).toThrow();
    g = moder(activer(mana(g, { C: 2 }), m, 0, [], { x: 2 }), 2);
    expect(g.cards[m]!.counters["+1/+1"]).toBe(1);
    expect(jetons(g, "p1").map((id) => force(g, id))).toEqual([[2, 2]]);
  });

  it("Naya Soulbeast : les marqueurs viennent des cartes du dessus de chaque bibliothèque", () => {
    let g = toMain(newTestGame(2)), n: string;
    [g] = bibliotheque(g, "p1", [rituel("R", 4)]);
    [g] = bibliotheque(g, "p2", [rituel("S", 3)]);
    [g, n] = inHand(g, "p1", real("Naya Soulbeast", corps(0, 0)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: n } as never));
    expect(force(g, n)).toEqual([7, 7]);
  });

  it("Nascent Metamorph : copie de la première créature révélée, jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2)), n: string, ids: string[];
    [g, n] = put(g, "p1", real("Nascent Metamorph", { ...corps(1, 1), keywords: [] }));
    [g, ids] = bibliotheque(g, "p2", [terrain("T"), ours("Géant", 6, 6), rituel("R")]);
    g = tourSuivant(g);
    [g, ids] = bibliotheque(g, "p2", [terrain("T"), ours("Géant", 6, 6), rituel("R")]);
    g = attaquer(g, { [n]: "p2" });
    g = g.stack.some((id) => g.cards[id]!.ability?.needsTargets) ? repondre(g, [joueur("p2")]) : regler(g);
    expect(nomDe(g, n)).toBe("Géant");
    expect(force(g, n)).toEqual([6, 6]);
    expect(g.players.p2!.zones.library.slice(-2).sort()).toEqual(ids.slice(0, 2).sort());
    expect(g.players.p2!.zones.library[0]).toBe(ids[2]);
    g = tourSuivant(g);
    expect(nomDe(g, n)).toBe("Nascent Metamorph");
  });

  it("Wort : deux Gobelins, et la conspiration pour un sort rouge ou vert seulement", () => {
    let g = toMain(newTestGame(2)), w: string, s: string, bleu: string;
    [g, w] = inHand(g, "p1", real("Wort, the Raidmother", corps(3, 3)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: w } as never));
    const deux = jetons(g, "p1");
    expect(deux).toHaveLength(2);
    [g, s] = inHand(g, "p1", { ...rituel("Rouge", 1), manaCost: "{R}", colors: ["R"] } as never);
    [g, bleu] = inHand(g, "p1", { ...rituel("Bleu", 1), manaCost: "{U}", colors: ["U"] } as never, 1);
    g = mana(g, { R: 1, U: 1 });
    expect(() => act(g, "p1", { type: "castSpell", cardId: bleu, conspire: deux } as never)).toThrow();
    g = regler(act(g, "p1", { type: "castSpell", cardId: s, conspire: deux } as never));
    expect(pv(g, "p1")).toBe(42);
  });

  it("Bold Plagiarist : le même nombre et le même type, mis par l'adversaire ; pas de réponse à mes marqueurs", () => {
    let g = toMain(newTestGame(2)), b: string, a: string, mien: string;
    [g, b] = put(g, "p1", real("Bold Plagiarist", corps(2, 2)));
    [g, mien] = put(g, "p1", ours("Mien"), 1);
    const deux = fakeCard("Deux", { typeLine: "Instant", oracleText: "Put two +1/+1 counters on target creature.", manaCost: "{0}" });
    g = lancer(g, deux, [carte(mien)]);
    expect(g.cards[b]!.counters["+1/+1"] ?? 0).toBe(0);
    [g, a] = put(g, "p2", ours("A"));
    let s: string;
    [g, s] = inHand(g, "p2", deux);
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    g = regler(act(g, "p2", { type: "castSpell", cardId: s, targets: [carte(a)] } as never));
    expect(g.cards[a]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[b]!.counters["+1/+1"]).toBe(2);
  });

  it("Guardian Archon : protection contre le joueur choisi en secret, une seule fois", () => {
    let g = toMain(newTestGame(3)), a: string, x: string;
    [g, x] = put(g, "p1", ours("X"));
    [g, a] = inHand(g, "p1", real("Guardian Archon", corps(5, 5)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: a } as never), (c) => c.options.find((o) => o.id === "p3")?.id ?? conseil(c));
    expect(g.cards[a]!.secretPlayer).toBe("p3");
    g = regler(activer(g, a, 0, [carte(x)]));
    expect(() => activer(g, a, 0, [carte(x)])).toThrow();
    const choc = (n: string) => fakeCard(n, { typeLine: "Instant", oracleText: `${n} deals 1 damage to any target.`, manaCost: "{0}" });
    let deP2: string, deP3: string;
    [g, deP2] = inHand(g, "p2", choc("Choc"));
    [g, deP3] = inHand(g, "p3", choc("Foudre"));
    g = lancer(g, choc("Amorce"), [joueur("p2")], {}, conseil, false);
    g = act(g, "p1", { type: "passPriority" } as never);
    g = act(g, "p2", { type: "castSpell", cardId: deP2, targets: [joueur("p1")] } as never);
    g = act(g, "p2", { type: "passPriority" } as never);
    for (const t of [joueur("p1"), carte(x)]) expect(() => act(g, "p3", { type: "castSpell", cardId: deP3, targets: [t] } as never)).toThrow();
    expect(pv(regler(g), "p1")).toBe(39);
  });

  it("Gideon : un marqueur de plus par créature adverse, une créature 5/5, puis tout le reste exilé", () => {
    let g = toMain(newTestGame(2)), gi: string, a: string;
    [g, gi] = put(g, "p1", real("Gideon, Champion of Justice", { loyalty: "4" }));
    [g, a] = put(g, "p2", ours("A"));
    g = structuredClone(g);
    g.cards[gi]!.counters = { loyalty: 4 };
    const plus = regler(activer(g, gi, 0, [joueur("p2")]));
    expect(plus.cards[gi]!.counters.loyalty).toBe(6);
    const corps5 = regler(activer(g, gi, 1));
    expect(force(corps5, gi)).toEqual([4, 4]);
    expect(characteristics(corps5, corps5.cards[gi]!).types.map((t) => t.toLowerCase())).toEqual(expect.arrayContaining(["planeswalker", "creature"]));
    expect(hasKeyword(corps5, corps5.cards[gi]!, "Indestructible")).toBe(true);
    g.cards[gi]!.counters = { loyalty: 16 };
    g = regler(activer(g, gi, 2));
    expect(enJeu(g, gi)).toBe(true);
    expect(g.cards[a]!.zone).toBe("exile");
  });

  it("Aboleth Spawn : la copie de la capacité d'arrivée adverse se résout avant l'originale", () => {
    let g = toMain(newTestGame(2)), v: string;
    [g] = put(g, "p1", real("Aboleth Spawn", corps(2, 3)));
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    [g, v] = inHand(g, "p2", ours("Visiteur", 2, 2, { oracleText: "When Visiteur enters, you gain 3 life." }));
    const [a, b] = [pv(g, "p1"), pv(g, "p2")];
    g = act(g, "p2", { type: "castSpell", cardId: v } as never);
    g = toutResoudre(g, oui);
    expect([pv(g, "p1") - a, pv(g, "p2") - b]).toEqual([3, 3]);
  });

  it("Professor Hojo : la première capacité de mon tour qui vise ma créature coûte {2} de moins ; une carte par tour", () => {
    let g = toMain(newTestGame(2)), x: string, o1: string, o2: string;
    [g] = put(g, "p1", real("Professor Hojo", corps(2, 2)));
    [g, x] = put(g, "p1", ours("X"), 1);
    [g, o1] = put(g, "p1", devinette(), 2);
    [g, o2] = put(g, "p1", devinette(), 3);
    const avant = main(g, "p1");
    g = regler(activer(g, o1, 0, [carte(x)]));
    expect(main(g, "p1") - avant).toBe(1);
    expect(() => activer(g, o2, 0, [carte(x)])).toThrow();
    g = regler(activer(mana(g, { C: 2 }), o2, 0, [carte(x)]));
    expect(main(g, "p1") - avant).toBe(1);
  });

  it("Yuffie : contrôle de l'artefact tant que je la contrôle, puis un Équipement attaché", () => {
    let g = toMain(newTestGame(2)), y: string, epee: string;
    [g, epee] = put(g, "p2", fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +2/+0.\nEquip {2}", manaCost: "{1}" }));
    [g, y] = inHand(g, "p1", real("Yuffie, Materia Hunter", corps(3, 3)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: y } as never));
    g = toutResoudre(repondre(g, [carte(epee)]), (c) => c.options.find((o) => o.id === epee)?.id ?? conseil(c));
    expect(g.cards[epee]!.controllerId).toBe("p1");
    expect(g.cards[epee]!.attachedTo).toBe(y);
    expect(force(g, y)).toEqual([5, 3]);
    g = act(g, "p1", { type: "moveCard", cardId: y, to: "graveyard" } as never);
    expect(g.cards[epee]!.controllerId).toBe("p2");
  });

  it("Dack Fayden : une créature par adversaire, chacun la sienne, provoquée pour le reste de la partie", () => {
    let g = toMain(newTestGame(3)), d: string, ids: string[];
    [g, ids] = bibliotheque(g, "p1", [ours("Un", 1, 1, { manaValue: 1 }), terrain("T"), ours("Deux", 2, 2, { manaValue: 5 }), ours("Trois")]);
    [g, d] = inHand(g, "p1", real("Dack Fayden, Helping Hand", corps(4, 6)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: d } as never), (c) => (/prend le contrôle/.test(c.what) ? "p3" : conseil(c)));
    expect(g.cards[ids[2]!]!.controllerId).toBe("p3");
    expect(g.cards[ids[0]!]!.controllerId).toBe("p2");
    expect(g.cards[ids[0]!]!.goadedForever).toEqual(["p1"]);
    expect(["p1", "p2", "p3"].flatMap((j) => named(g, j, "Trois"))).toEqual([]);
    expect(g.players.p1!.zones.library.map((x) => nomDe(g, x))).toEqual(expect.arrayContaining(["T", "Trois"]));
  });

  it("The Ur-Sphinx : chacun meule autant de cartes, et un sort gratuit au plus par joueur", () => {
    let g = tourSuivant(toMain(newTestGame(2))), u: string;
    [g, u] = put(g, "p1", real("The Ur-Sphinx", { ...corps(10, 10), keywords: ["Flying", "Haste"], oracleText: `${real("The Ur-Sphinx").oracleText}\nHaste` }));
    let un: string, autre: string, moi: string[], lui: string[];
    [g, un] = put(g, "p1", ours("S2", 1, 1, { typeLine: "Creature — Sphinx", oracleText: "Haste", keywords: ["Haste"] }), 1);
    [g, moi] = bibliotheque(g, "p1", [rituel("M1", 1), rituel("M2", 2)]);
    [g, lui] = bibliotheque(g, "p2", [terrain("T"), rituel("L", 3)]);
    g = regler(attaquer(g, { [u]: "p2", [un]: "p2" }));
    expect([...moi, ...lui].every((x) => g.cards[x]!.zone === "graveyard")).toBe(true);
    const premiers: string[] = [];
    for (let i = 0; i < 4 && g.pendingCast; i++) {
      premiers.push(g.cards[g.pendingCast.cardId]!.ownerId);
      g = regler(act(g, "p1", { type: "castSpell", cardId: g.pendingCast.cardId } as never));
    }
    expect(premiers.sort()).toEqual(["p1", "p2"]);
    autre = moi[0]!;
    expect(() => act(g, "p1", { type: "castSpell", cardId: autre } as never)).toThrow();
  });

  it("The Ur-Dragon : autant de cartes piochées que de Dragons attaquants", () => {
    let g = tourSuivant(toMain(newTestGame(2))), d: string, e: string, h: string;
    const dragon = { typeLine: "Creature — Dragon", oracleText: "Haste", keywords: ["Haste"] };
    [g] = put(g, "p1", fakeCard("Ur", { typeLine: "Enchantment", oracleText: "Whenever one or more Dragons you control attack, draw that many cards." }));
    [g, d] = put(g, "p1", ours("D1", 1, 1, dragon), 1);
    [g, e] = put(g, "p1", ours("D2", 1, 1, dragon), 2);
    [g, h] = put(g, "p1", ours("H", 1, 1, { oracleText: "Haste", keywords: ["Haste"] }), 3);
    const avant = main(g, "p1");
    expect(main(regler(attaquer(g, { [d]: "p2", [e]: "p2", [h]: "p2" })), "p1") - avant).toBe(2);
  });

  it("Coram : un terrain et un sort par tour, parmi les cartes meulées ce tour-ci dans tous les cimetières", () => {
    let g = toMain(newTestGame(2)), c0: string, t: string, s: string, s2: string, vieux: string;
    [g, c0] = put(g, "p1", real("Coram, the Undertaker", corps(0, 5)));
    [g, vieux] = inHand(g, "p2", rituel("Défaussé", 0));
    g = act(g, "p2", { type: "moveCard", cardId: vieux, to: "graveyard" } as never);
    [g, t] = auCimetiere(g, "p2", terrain("Forêt"), 0);
    [g, s] = auCimetiere(g, "p2", ours("Ogre", 6, 6), 1);
    [g, s2] = auCimetiere(g, "p1", rituel("Mien", 0), 2);
    expect(force(g, c0)).toEqual([6, 5]);
    expect(() => act(g, "p1", { type: "castSpell", cardId: vieux } as never)).toThrow();
    g = act(g, "p1", { type: "playLand", cardId: t } as never);
    expect(g.cards[t]!).toMatchObject({ zone: "battlefield", controllerId: "p1" });
    const autre = regler(act(g, "p1", { type: "castSpell", cardId: s2 } as never));
    expect(pv(autre, "p1")).toBe(41);
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never));
    expect(g.cards[s]!).toMatchObject({ zone: "battlefield", controllerId: "p1" });
    expect(() => act(g, "p1", { type: "castSpell", cardId: s2 } as never)).toThrow();
  });

  it("Sawhorn Nemesis : double les blessures infligées au joueur choisi et à ses permanents", () => {
    let g = toMain(newTestGame(3)), s: string, a: string;
    [g, a] = put(g, "p3", ours("A", 1, 9));
    [g, s] = inHand(g, "p1", real("Sawhorn Nemesis", corps(2, 4)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never), (c) => c.options.find((o) => o.id === "p3")?.id ?? conseil(c));
    const choc = fakeCard("Choc", { typeLine: "Instant", oracleText: "Choc deals 2 damage to any target.", manaCost: "{0}" });
    g = lancer(lancer(lancer(g, choc, [joueur("p3")]), choc, [joueur("p2")]), choc, [carte(a)]);
    expect([pv(g, "p3"), pv(g, "p2"), g.cards[a]!.damage]).toEqual([36, 38, 4]);
  });

  it("Cryptic Pursuit : une créature manifestée qui meurt n'est pas exilée ; sa mort déclenche les autres capacités", () => {
    let g = toMain(newTestGame(2)), dessus: string;
    [g] = put(g, "p1", real("Cryptic Pursuit"));
    [g] = put(g, "p1", fakeCard("Veilleur", { typeLine: "Enchantment", oracleText: "Whenever a creature you control dies, you gain 5 life." }), 1);
    [g, dessus] = inLibrary(g, "p1", ours("Secrète"));
    g = regler(lancer(g, rituel("Baume", 0)));
    const avant = pv(g, "p1");
    // L'éphémère lancé manifeste lui aussi une carte.
    g = lancer(g, fakeCard("Mort", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{0}" }), [carte(dessus)], {}, conseil, false);
    for (let i = 0; i < 12 && g.stack.length; i++) g = act(keepTriggerOrder(g), g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[dessus]!.zone).toBe("graveyard");
    expect(pv(g, "p1") - avant).toBe(5);
  });

  it("Cryptic Pursuit : manifeste, puis l'éphémère manifesté qui meurt se lance jusqu'à mon prochain tour", () => {
    let g = toMain(newTestGame(2)), dessus: string;
    [g] = put(g, "p1", real("Cryptic Pursuit"));
    [g, dessus] = inLibrary(g, "p1", rituel("Secret", 0));
    g = regler(lancer(g, rituel("Baume", 0)));
    expect(g.cards[dessus]!).toMatchObject({ zone: "battlefield", faceDown: true });
    expect(force(g, dessus)).toEqual([2, 2]);
    g = toutResoudre(lancer(g, fakeCard("Mort", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{0}" }), [carte(dessus)], {}, conseil, false));
    expect(g.cards[dessus]!.zone).toBe("exile");
    g = tourSuivant(g);
    const avant = pv(g, "p1");
    g = regler(act(g, "p1", { type: "castSpell", cardId: dessus } as never));
    expect(pv(g, "p1") - avant).toBe(1);
  });
});
