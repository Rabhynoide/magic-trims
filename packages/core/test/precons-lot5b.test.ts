import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, named, put, toMain } from "./argentum-helpers.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { abilitiesOfCard } from "../src/triggers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, lot 5b : choix à l'arrivée, copies, lancers gratuits, folie, blitz (textes Oracle exacts).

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

describe("lot 5b : sorts", () => {
  it("Aethersnatch : prend le contrôle du sort ciblé", () => {
    let g = toMain(newTestGame(2)), ours1: string, vol: string;
    [g, ours1] = inHand(g, "p1", ours());
    g = act(g, "p1", { type: "castSpell", cardId: ours1 } as never);
    g = act(g, "p1", { type: "passPriority" } as never);
    [g, vol] = inHand(g, "p2", real("Aethersnatch"));
    g = act(g, "p2", { type: "castSpell", cardId: vol, targets: [carte(ours1)] } as never);
    g = regler(g);
    expect(g.cards[ours1]!.controllerId).toBe("p2");
    expect(enJeu(g, ours1)).toBe(true);
  });

  it("Trade Secrets : deux cartes, jusqu'à quatre, et l'adversaire recommence", () => {
    let g = toMain(newTestGame(2));
    const [a, b] = [main(g, "p1"), main(g, "p2")];
    let fois = 0;
    g = lancer(g, real("Trade Secrets"), [joueur("p2")], {}, (c) => (/recommencer/.test(c.what) ? (fois++ === 0 ? "oui" : "non") : /combien/.test(c.what) ? "3" : conseil(c)));
    expect(main(g, "p2") - b).toBe(4);
    expect(main(g, "p1") - a).toBe(5); // six cartes, moins Trade Secrets
  });

  it("Fortunate Few : chacun sauve un permanent qu'il ne contrôle pas, les autres sont détruits", () => {
    let g = toMain(newTestGame(3)), a: string, b: string, c3: string, d: string, l: string;
    [g, a] = put(g, "p1", ours("A"));
    [g, b] = put(g, "p2", ours("B"));
    [g, c3] = put(g, "p3", ours("C"));
    [g, d] = put(g, "p2", artefact("D"));
    [g, l] = put(g, "p2", terrain("L"));
    g = lancer(g, real("Fortunate Few"), [], {}, (c) => (c.playerId === "p1" ? b : c.playerId === "p2" ? a : conseil(c)));
    // p3 ne peut choisir ni A ni B (déjà choisis) ni C (à lui) : il reste D.
    expect([a, b, d, l].map((x) => enJeu(g, x))).toEqual([true, true, true, true]);
    expect(enJeu(g, c3)).toBe(false);
  });

  it("Scattering Stroke : affrontement gagné, le mana est proposé à la prochaine phase principale", () => {
    let g = toMain(newTestGame(2)), sort: string, contre: string;
    [g] = inLibrary(g, "p1", rituel("Gros", 6));
    [g] = inLibrary(g, "p2", rituel("Petit", 1));
    [g, sort] = inHand(g, "p1", { ...rituel("Trois", 3), manaCost: "{0}" });
    g = act(g, "p1", { type: "castSpell", cardId: sort } as never);
    [g, contre] = inHand(g, "p1", real("Scattering Stroke"));
    g = act(g, "p1", { type: "castSpell", cardId: contre, targets: [carte(sort)] } as never);
    g = toutResoudre(g);
    expect(g.cards[sort]!.zone).toBe("graveyard");
    expect(g.delayedTriggers?.[0]?.text).toBe("At the beginning of your precombat main phase, you may add {C}{C}{C}.");
    g = toutResoudre(avancer(g, (s) => s.stack.some((id) => s.cards[id]!.ability?.awaitingDecision)));
    expect(g.turn.step).toBe("main2");
    expect(g.players.p1!.manaPool.C).toBe(3);
  });

  it("March from Velis Vel : les terrains du type choisi deviennent des copies avec la célérité", () => {
    let g = toMain(newTestGame(2)), a: string, b: string, l: string, m: string;
    [g, a] = put(g, "p1", terrain("Porte 1", "Land — Gate"));
    [g, b] = put(g, "p1", terrain("Porte 2", "Land — Gate"));
    [g, l] = put(g, "p1", terrain("Forêt"));
    [g, m] = put(g, "p1", ours("Géant", 5, 5));
    g = lancer(g, real("March from Velis Vel"), [carte(m)]);
    expect([a, b, l].map((x) => nomDe(g, x))).toEqual(["Géant", "Géant", "Forêt"]);
    expect(force(g, a)).toEqual([5, 5]);
    expect(hasKeyword(g, g.cards[a]!, "Haste")).toBe(true);
    g = tourSuivant(g);
    expect(nomDe(g, a)).toBe("Porte 1");
  });

  it("Abstract Performance : l'adversaire envoie une pile au cimetière, un sort de l'autre est gratuit, le reste en main", () => {
    let g = toMain(newTestGame(2)), ids: string[];
    [g, ids] = bibliotheque(g, "p1", [...[1, 2, 3, 4].map((i) => rituel(`Cachée ${i}`, i)), ...[1, 2, 3, 4].map((i) => rituel(`Visible ${i}`, i))]);
    const avant = main(g, "p1");
    g = lancer(g, real("Abstract Performance"), [], {}, selon([/quelle pile/, "visible"], [/quel sort/, ids[3]!]));
    expect(ids.slice(4).every((id) => g.cards[id]!.zone === "graveyard")).toBe(true);
    expect(g.pendingCast?.cardId).toBe(ids[3]);
    g = regler(act(g, "p1", { type: "castSpell", cardId: ids[3]! } as never));
    expect(g.cards[ids[3]!]!.zone).toBe("graveyard");
    expect(pv(g, "p1")).toBe(41);
    expect(main(g, "p1") - avant).toBe(2); // trois cartes, moins Abstract Performance
  });

  it("Avacyn's Judgment : 2 blessures normalement, X avec la folie", () => {
    let g = toMain(newTestGame(2)), id: string;
    const c = real("Avacyn's Judgment", { manaCost: "{1}{R}", manaValue: 2 });
    g = mana(g, { R: 2 });
    g = lancer(g, c, [joueur("p2"), joueur("p2")]);
    expect(pv(g, "p2")).toBe(38);
    g = viderMain(g);
    [g, id] = inHand(g, "p1", c, 1);
    g = mana(g, { R: 6 });
    g = lancer(g, defausse(), [], {}, (c) => c.options.find((o) => o.id === "madness")?.id ?? conseil(c));
    expect(g.pendingCast?.cardId).toBe(id);
    g = act(g, "p1", { type: "castSpell", cardId: id, x: 5, targets: Array.from({ length: 5 }, () => joueur("p2")) } as never);
    g = regler(g);
    expect(pv(g, "p2")).toBe(33);
  });
});

describe("lot 5b : choix à l'arrivée", () => {
  it("Pramikon : n'attaque que l'adversaire le plus proche dans la direction choisie", () => {
    let g = toMain(newTestGame(3)), a: string, w: string;
    [g, a] = put(g, "p1", ours("A", 2, 2, { keywords: ["Haste"], oracleText: "Haste" }));
    [g, w] = put(g, "p1", real("Pramikon, Sky Rampart", corps(1, 5)));
    g = regler(g, selon([/gauche/, "right"]));
    expect(g.cards[w]!.directionChoisie).toBe("right");
    expect(() => attaquer(g, { [a]: "p2" })).toThrow();
    expect(() => attaquer(g, { [a]: "p3" })).not.toThrow();
  });

  it("Seal of the Guildpact : {1} de moins par couleur choisie du sort", () => {
    let g = toMain(newTestGame(2)), s: string, x: string;
    [g, s] = put(g, "p1", real("Seal of the Guildpact"));
    g = regler(g, (c) => (/1\/2/.test(c.what) ? "W" : "U"));
    expect(g.cards[s]!.couleursChoisies).toEqual(["W", "U"]);
    [g, x] = inHand(g, "p1", ours("Azorius", 2, 2, { manaCost: "{2}{W}{U}", manaValue: 4, colors: ["W", "U"] }));
    g = mana(g, { W: 1, U: 1 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: x } as never));
    expect(enJeu(g, x)).toBe(true);
  });

  it("Emissary of Grudges : nouvelles cibles si le joueur révélé contrôle le sort et me vise", () => {
    const partie = (secret: string) => {
      let g = toMain(newTestGame(3)), e: string, foudre: string;
      [g, e] = put(g, "p1", real("Emissary of Grudges", corps(6, 5)));
      g = regler(g, selon([/secret/, secret]));
      g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
      [g, foudre] = inHand(g, "p2", fakeCard("Foudre", { typeLine: "Instant", oracleText: "Foudre deals 3 damage to any target.", manaCost: "{0}" }));
      g = act(g, "p2", { type: "castSpell", cardId: foudre, targets: [joueur("p1")] } as never);
      while (g.priority && g.priority.playerId !== "p1") g = act(g, g.priority.playerId, { type: "passPriority" } as never);
      g = activer(g, e, 0, [carte(foudre)]);
      g = act(g, "p1", { type: "passPriority" } as never);
      for (let i = 0; i < 4 && g.stack.length > 1; i++) g = act(g, g.priority!.playerId, { type: "passPriority" } as never);
      return g.cards[foudre]!;
    };
    expect(partie("p2")).toMatchObject({ newTargets: true, retargetBy: "p1" });
    expect(partie("p3").newTargets).toBeUndefined();
  });

  it("Wall of Stolen Identity : la créature copiée est engagée et ne se dégage plus", () => {
    let g = toMain(newTestGame(2)), m: string, w: string;
    [g, m] = put(g, "p2", ours("Géant", 5, 5));
    [g, w] = inHand(g, "p1", real("Wall of Stolen Identity", corps(0, 0)));
    g = act(g, "p1", { type: "castSpell", cardId: w } as never);
    g = toutResoudre(g, selon([/copie/, m]), [m]);
    expect(nomDe(g, w)).toBe("Géant");
    expect(g.cardData[g.cards[w]!.cardId]!.typeLine).toMatch(/Wall/);
    expect(hasKeyword(g, g.cards[w]!, "Defender")).toBe(true);
    expect(g.cards[m]!.tapped).toBe(true);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    expect(g.cards[m]!.tapped).toBe(true);
    g = act(g, "p1", { type: "moveCard", cardId: w, to: "graveyard" } as never);
    const t = g.turn.number;
    g = avancer(g, (s) => s.turn.number > t && s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    expect(g.cards[m]!.tapped).toBe(false);
  });
});

describe("lot 5b : créatures et enchantements", () => {
  it("Illuna : exile jusqu'à un permanent non-terrain, au choix champ de bataille ou main", () => {
    for (const [ou, zone] of [["champ", "battlefield"], ["main", "hand"]] as const) {
      let g = toMain(newTestGame(2)), hote: string, i: string, ids: string[];
      [g, hote] = put(g, "p1", ours("Hôte"));
      [g, ids] = bibliotheque(g, "p1", [terrain("T"), rituel("R"), ours("Trouvée")]);
      [g, i] = inHand(g, "p1", real("Illuna, Apex of Wishes", { ...corps(6, 6), manaCost: "{2}{G}{U}{R}", oracleText: "Mutate {0}\nFlying, trample\nWhenever this creature mutates, exile cards from the top of your library until you exile a nonland permanent card. Put that card onto the battlefield or into your hand." }));
      g = act(g, "p1", { type: "castSpell", cardId: i, castAlt: "mutate", targets: [carte(hote)] } as never);
      g = toutResoudre(g, selon([/où mettre/, ou]));
      expect(ids.map((x) => g.cards[x]!.zone)).toEqual(["exile", "exile", zone]);
    }
  });

  it("Scion of the Ur-Dragon : devient une copie du Dragon mis au cimetière jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2)), s: string, d: string;
    [g, s] = put(g, "p1", real("Scion of the Ur-Dragon", corps(4, 4)));
    [g, d] = inLibrary(g, "p1", ours("Drake", 7, 7, { typeLine: "Creature — Dragon" }));
    g = mana(g, { C: 2 });
    g = toutResoudre(activer(g, s), (c) => c.options.find((o) => o.id === d)?.id ?? conseil(c), [d]);
    expect(g.cards[d]!.zone).toBe("graveyard");
    expect(nomDe(g, s)).toBe("Drake");
    expect(nomDe(tourSuivant(g), s)).toBe("Scion of the Ur-Dragon");
  });

  it("Gigantoplasm : la capacité donnée à la copie fixe sa force et son endurance de base, sans durée", () => {
    let g = toMain(newTestGame(2)), m: string, x: string;
    [g, m] = put(g, "p2", ours("Géant", 5, 5));
    [g, x] = inHand(g, "p1", real("Gigantoplasm", corps(0, 0)));
    g = toutResoudre(act(g, "p1", { type: "castSpell", cardId: x } as never), selon([/copie/, m]), [m]);
    expect(nomDe(g, x)).toBe("Géant");
    expect(g.log.some((l) => /à la main/.test(l.message))).toBe(false);
    g = mana(g, { C: 3 });
    g = regler(activer(g, x, 0, [], { x: 3 }));
    expect(force(g, x)).toEqual([3, 3]);
    expect(force(tourSuivant(g), x)).toEqual([3, 3]);
  });

  it("O-Kagachi : exile seulement si le joueur m'a attaqué pendant son dernier tour", () => {
    for (const attaque of [true, false]) {
      let g = toMain(newTestGame(2)), o: string, x: string, b: string;
      [g, o] = put(g, "p1", real("O-Kagachi, Vengeful Kami", corps(6, 6)));
      [g, x] = put(g, "p2", artefact("Bibelot"));
      [g, b] = put(g, "p2", ours());
      g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
      if (attaque) g = attaquer(g, { [b]: "p1" });
      g = tourSuivant(g);
      g = frapper(g, { [o]: "p2" });
      g = repondre(g, [carte(x)]);
      expect(g.cards[x]!.zone).toBe(attaque ? "exile" : "battlefield");
    }
  });

  it("Midnight Arsonist : jusqu'à X artefacts sans capacité de mana", () => {
    let g = toMain(newTestGame(2)), a: string, b: string, m: string, v: string;
    [g] = put(g, "p1", ours("Vampire 2", 1, 1, { typeLine: "Creature — Vampire" }));
    [g, a] = put(g, "p2", artefact("A"));
    [g, b] = put(g, "p2", artefact("B", 1, "{2}, {T}: Draw a card."));
    [g, m] = put(g, "p2", artefact("Caillou", 1, "{T}: Add {C}."));
    [g, v] = inHand(g, "p1", real("Midnight Arsonist", corps(3, 2)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: v } as never));
    const vise = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    expect(() => act(g, "p1", { type: "chooseTargets", cardId: vise, targets: [carte(m)] } as never)).toThrow();
    g = regler(act(g, "p1", { type: "chooseTargets", cardId: vise, targets: [carte(a), carte(b)] } as never));
    expect([a, b, m].map((x) => enJeu(g, x))).toEqual([false, false, true]);
  });

  it("Turf War : un marqueur par joueur, puis l'attaquant prend un terrain contesté", () => {
    let g = toMain(newTestGame(2)), l1: string, l2: string, t: string, a: string;
    [g, l1] = put(g, "p1", terrain("L1"));
    [g, l2] = put(g, "p2", terrain("L2"));
    [g, a] = put(g, "p1", ours("A", 2, 2, { oracleText: "Haste", keywords: ["Haste"] }));
    [g, t] = inHand(g, "p1", real("Turf War"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: t } as never));
    g = repondre(g, [carte(l1), carte(l2)]);
    expect([l1, l2].map((x) => g.cards[x]!.counters.contested)).toEqual([1, 1]);
    g = regler(frapper(g, { [a]: "p2" }));
    expect(g.cards[l2]!.controllerId).toBe("p1");
    expect(g.cards[l2]!.tapped).toBe(false);
  });

  it("Mogg Assassin : la pièce décide ; l'adversaire de la première cible choisit la seconde", () => {
    for (let graine = 1; graine <= 6; graine++) {
      let g = toMain(newTestGame(3, graine)), m: string, x: string, moi: string;
      [g, m] = put(g, "p1", real("Mogg Assassin", { ...corps(2, 1), keywords: ["Haste"], oracleText: `Haste\n${real("Mogg Assassin").oracleText}` }));
      [g, x] = put(g, "p3", ours("Visée"));
      [g, moi] = put(g, "p1", ours("La mienne"));
      let choisi = "";
      g = activer(g, m, 0, [carte(x)]);
      g = regler(g, (c) => {
        choisi = c.playerId;
        return c.options.find((o) => o.id.endsWith(moi))?.id ?? conseil(c);
      });
      expect(choisi).toBe("p3");
      expect([enJeu(g, x), enJeu(g, moi)].filter(Boolean)).toHaveLength(1);
    }
  });

  it("Risky Move : le joueur actif en prend le contrôle, puis risque une créature", () => {
    let change = 0;
    for (let graine = 1; graine <= 8; graine++) {
      let g = toMain(newTestGame(2, graine)), r: string, c2: string;
      [g, r] = put(g, "p1", real("Risky Move"));
      [g, c2] = put(g, "p2", ours("Celle de p2"));
      g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
      expect(g.cards[r]!.controllerId).toBe("p2");
      if (g.cards[c2]!.controllerId === "p1") change++;
    }
    expect(change).toBeGreaterThan(0);
    expect(change).toBeLessThan(8);
  });

  it("Gyrus : seulement une carte de créature de force inférieure", () => {
    let g = toMain(newTestGame(2)), y: string, petit: string, gros: string;
    [g, y] = put(g, "p1", real("Gyrus, Waker of Corpses", { ...corps(3, 3), keywords: ["Haste"], oracleText: `Haste\n${real("Gyrus, Waker of Corpses").oracleText}` }));
    [g, petit] = auCimetiere(g, "p1", ours("Petit", 2, 2));
    [g, gros] = auCimetiere(g, "p1", ours("Égal", 3, 3));
    g = attaquer(g, { [y]: "p2" });
    const vise = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    expect(() => act(g, "p1", { type: "chooseTargets", cardId: vise, targets: [carte(gros)] } as never)).toThrow();
    g = toutResoudre(repondre(g, [carte(petit)]));
    expect(g.cards[petit]!.zone).toBe("exile");
    const [j] = jetons(g, "p1");
    expect(nomDe(g, j!)).toBe("Petit");
    expect(g.combat?.attackers[j!]).toBe("p2");
    g = avancer(g, (s) => s.turn.step === "main2");
    expect(jetons(g, "p1")).toHaveLength(0);
  });

  it("Plargg and Nassari : l'adversaire retire une carte, jusqu'à deux autres se lancent gratuitement", () => {
    let g = toMain(newTestGame(3));
    const ids: string[] = [];
    [g] = put(g, "p1", real("Plargg and Nassari", corps(5, 4)));
    g = avancer(g, (s) => s.turn.activePlayerId === "p3" && s.turn.step === "main1");
    for (const j of ["p1", "p2", "p3"]) {
      let deux: string[];
      [g, deux] = bibliotheque(g, j, [terrain(`T ${j}`), rituel(`R ${j}`, 4)]);
      ids.push(deux[1]!);
    }
    const [a, b, c3] = ids as [string, string, string];
    g = act(g, "p3", { type: "nextStep", to: "end" } as never);
    for (let i = 0; i < 60 && !g.pendingCast; i++) g = g.replacementChoice || g.stack.length ? regler(g, selon([/quel adversaire/, "p2"], [/choisis une carte/, a])) : g.turn.step === "cleanup" && main(g, g.turn.activePlayerId) > 7 ? act(g, g.turn.activePlayerId, { type: "discardToHandSize", cardIds: g.players[g.turn.activePlayerId]!.zones.hand.slice(7) } as never) : nextStepNoBlocks(g);
    expect([b, c3]).toContain(g.pendingCast?.cardId);
    const avant = pv(g, "p1");
    g = regler(act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId } as never));
    g = regler(act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId } as never));
    expect(pv(g, "p1") - avant).toBe(2);
    expect(g.cards[a]!.zone).toBe("exile");
  });

  it("Lucius the Eternal : exilé, il revient quand la créature ciblée quitte le champ de bataille", () => {
    let g = toMain(newTestGame(2)), l: string, x: string, y: string;
    [g, l] = put(g, "p1", real("Lucius the Eternal", corps(5, 3)));
    [g, x] = put(g, "p2", ours("Visée"));
    [g, y] = put(g, "p2", ours("Autre"));
    g = act(g, "p1", { type: "moveCard", cardId: l, to: "graveyard" } as never);
    g = repondre(g, [carte(x)]);
    expect(g.cards[l]!.zone).toBe("exile");
    g = regler(act(g, "p2", { type: "moveCard", cardId: y, to: "graveyard" } as never));
    expect(g.cards[l]!.zone).toBe("exile");
    g = tourSuivant(g);
    g = regler(act(g, "p2", { type: "moveCard", cardId: x, to: "hand" } as never));
    expect(enJeu(g, l)).toBe(true);
    expect(g.delayedTriggers ?? []).toHaveLength(0);
  });

  it("Canoptek Wraith : payer {3} et se sacrifier, puis deux terrains de base du même nom", () => {
    let g = toMain(newTestGame(2)), w: string, l: string, f: string[];
    [g, w] = put(g, "p1", real("Canoptek Wraith", { ...corps(2, 1), keywords: ["Haste"], oracleText: `Haste\n${real("Canoptek Wraith").oracleText}` }));
    [g, l] = put(g, "p1", terrain("Forest"));
    [g, f] = bibliotheque(g, "p1", [terrain("Forest"), terrain("Swamp", "Basic Land — Swamp"), terrain("Forest")]);
    g = jusqua(g, "beginCombat");
    g = attaquer(g, { [w]: "p2" });
    g = nextStepNoBlocks(g);
    for (let i = 0; i < 5 && g.stack.length === 0 && pv(g, "p2") === 40; i++) g = nextStepNoBlocks(g);
    g = mana(g, { C: 3 });
    g = toutResoudre(g, conseil, f);
    expect(g.cards[w]!.zone).toBe("graveyard");
    // Le mélange renomme les cartes de la bibliothèque : on les retrouve par leur nom.
    const terrains = g.players.p1!.zones.battlefield.filter((x) => x !== l && nomDe(g, x) === "Forest");
    expect(terrains.map((x) => g.cards[x]!.tapped)).toEqual([true, true]);
  });

  it("The Ruinous Powers : le propriétaire du sort lancé perd sa valeur de mana", () => {
    let g = toMain(newTestGame(2)), x: string;
    [g] = put(g, "p1", real("The Ruinous Powers"));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "end");
    [g, x] = inLibrary(g, "p2", { ...rituel("Volée", 3), manaCost: "{3}" });
    g = avancer(g, (s) => s.turn.activePlayerId === "p1" && s.turn.step === "main1");
    expect(g.cards[x]!.zone).toBe("exile");
    g = mana(g, { C: 3 });
    g = act(g, "p1", { type: "castSpell", cardId: x } as never);
    expect(g.stack).toHaveLength(2);
    g = regler(g);
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([41, 37]);
  });

  it("Anrakyr : un artefact de la main ou du cimetière, en points de vie", () => {
    let g = toMain(newTestGame(2)), k: string, a: string, trop: string;
    [g, k] = put(g, "p1", real("Anrakyr the Traveller", { ...corps(4, 4), keywords: ["Haste"], oracleText: `Haste\n${real("Anrakyr the Traveller").oracleText}` }));
    [g, a] = auCimetiere(g, "p1", artefact("Relique", 6));
    [g, trop] = inHand(g, "p1", artefact("Colosse", 41));
    g = attaquer(g, { [k]: "p2" });
    let vues: string[] = [];
    g = toutResoudre(g, (c) => ((vues = c.options.map((o) => o.id)), a));
    if (vues.length) expect(vues).not.toContain(trop);
    expect(g.pendingCast?.cardId).toBe(a);
    g = regler(act(g, "p1", { type: "castSpell", cardId: a } as never));
    expect(enJeu(g, a)).toBe(true);
    expect(pv(g, "p1")).toBe(34);
  });

  it("Henzie : blitz donné au coût de mana, moins cher par lancement du commandant", () => {
    let g = toMain(newTestGame(2)), x: string, petit: string;
    [g] = put(g, "p1", real("Henzie \"Toolbox\" Torre", corps(3, 3)));
    [g, x] = inHand(g, "p1", ours("Brute", 5, 4, { manaCost: "{4}{R}", manaValue: 5, colors: ["R"] }));
    [g, petit] = inHand(g, "p1", ours("Petit", 2, 2, { manaCost: "{3}", manaValue: 3 }), 1);
    g = mana(g, { R: 1, C: 3 });
    expect(() => act(g, "p1", { type: "castSpell", cardId: petit, castAlt: "blitz" } as never)).toThrow();
    expect(() => act(g, "p1", { type: "castSpell", cardId: x, castAlt: "blitz" } as never)).toThrow();
    const avecTaxe = structuredClone(g);
    avecTaxe.players.p1!.commanderCasts = { [g.players.p1!.zones.command[0]!]: 1 };
    g = regler(act(avecTaxe, "p1", { type: "castSpell", cardId: x, castAlt: "blitz" } as never));
    expect(hasKeyword(g, g.cards[x]!, "Haste")).toBe(true);
    const avant = main(g, "p1");
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    expect(g.cards[x]!.zone).toBe("graveyard");
    expect(main(g, "p1")).toBe(avant + 1);
  });

  it("Sunken Palace : copie le sort, ou la capacité, payé avec ce mana", () => {
    const palais = (g: GameState): GameState => {
      let p: string;
      [g, p] = put(g, "p1", real("Sunken Palace"));
      if (g.cards[p]!.tapped) g = act(g, "p1", { type: "setTapped", cardIds: [p], tapped: false } as never);
      for (let i = 0; i < 7; i++) [g] = auCimetiere(g, "p1", rituel(`C${i}`));
      g = mana(g, { U: 1, C: 1 });
      const idx = abilitiesOfCard(g, g.cards[p]!).activated.findIndex((a) => /Exile seven/.test(a.text));
      return regler(activer(g, p, idx, [], { exile: g.players.p1!.zones.graveyard.slice(0, 7) }));
    };
    let g = palais(toMain(newTestGame(2))), s: string, t: string;
    expect(g.players.p1!.manaPool.U).toBe(1);
    [g, s] = inHand(g, "p1", { ...rituel("Soin"), manaCost: "{U}" });
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never));
    expect(pv(g, "p1")).toBe(42);
    let h = toMain(newTestGame(2));
    [h, t] = put(h, "p1", artefact("Fontaine", 1, "{U}: You gain 3 life."));
    h = palais(h);
    h = regler(activer(h, t));
    expect(pv(h, "p1")).toBe(46);
  });
});
