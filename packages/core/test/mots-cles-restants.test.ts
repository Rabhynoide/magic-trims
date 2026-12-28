import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword, protectedFromObject } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, CardInstance, GameState, ReplacementOption } from "../src/types.js";
import type { ManaType } from "../src/mana.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./mots-cles-restants-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; manaValue: number; colors?: string[]; power?: string; toughness?: string };

/** Une carte avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { ...c, colors: (c.colors ?? []) as CardData["colors"] });
}
const bear = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card);
  g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true });
  if (to === "battlefield") delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const names = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name);
const pt = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });

interface Reponses {
  /** Réponse à une question de résolution (l'identifiant d'option) ; « recommandé » par défaut. */
  choix?: (what: string, options: ReplacementOption[]) => string | undefined;
  cibles?: (c: CardInstance) => { kind: "card" | "player"; id: string }[];
  /** Lancer la carte proposée (`true`) ou la refuser. */
  lancer?: (g: GameState, id: string) => GameAction | undefined;
}

/** Résout la pile en répondant aux questions ; note ce qui a été demandé dans `vues`. */
function settle(g: GameState, r: Reponses = {}, vues: { qui: string; quoi: string; secret?: boolean }[] = []): GameState {
  for (let i = 0; i < 80; i++) {
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      vues.push({ qui: q.playerId, quoi: q.what, ...(q.secret ? { secret: true } : {}) });
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options) ?? q.recommended });
      continue;
    }
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    if (g.pendingCast) {
      const id = g.pendingCast.cardId;
      g = act(g, g.pendingCast.playerId, r.lancer?.(g, id) ?? { type: "declineCast", cardId: id });
      continue;
    }
    const attente = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (attente) {
      g = act(g, attente.controllerId, { type: "chooseTargets", cardId: attente.instanceId, targets: r.cibles?.(attente) ?? [] });
      continue;
    }
    const copie = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copie) {
      g = act(g, copie.controllerId, { type: "chooseTargets", cardId: copie.instanceId, targets: r.cibles?.(copie) ?? copie.targets ?? [] });
      continue;
    }
    const decision = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (decision) {
      g = act(g, decision.controllerId, { type: "decideOptional", cardId: decision.instanceId, accept: true });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("La pile ne se vide pas");
}
/** Tue une créature (blessures mortelles d'un effet : ici, déplacée au cimetière). */
const tue = (g: GameState, joueurId: string, id: string) => act(g, joueurId, { type: "moveCard", cardId: id, to: "graveyard", force: true });

describe("Mots-clés restants : support", () => {
  it("toutes les cartes de référence sont gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toMatchObject({ level: "full" });
  });
});

describe("Montée de niveau (702.87, 711)", () => {
  it("Student of Warfare : force, endurance et capacités suivent le palier", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", real("Student of Warfare"));
    expect(pt(g, id)).toBe("1/1");
    expect(hasKeyword(g, g.cards[id]!, "First strike")).toBe(false);
    for (let n = 1; n <= 7; n++) {
      g = settle(act(mana(g, "p1", "W"), "p1", { type: "activateAbility", cardId: id, index: 0 }));
      expect(g.cards[id]!.counters["level"]).toBe(n);
      expect(pt(g, id), `niveau ${n}`).toBe(n < 2 ? "1/1" : n < 7 ? "3/3" : "4/4");
      expect(hasKeyword(g, g.cards[id]!, "First strike"), `niveau ${n}`).toBe(n >= 2 && n < 7);
      expect(hasKeyword(g, g.cards[id]!, "Double strike"), `niveau ${n}`).toBe(n >= 7);
    }
  });

  it("la montée de niveau s'active à la vitesse d'un rituel", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", real("Student of Warfare"));
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = mana(g, "p1", "W");
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: id, index: 0 } }).ok).toBe(false);
  });

  it("Joraga Treespeaker : la capacité de mana n'existe qu'à partir de son palier", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", real("Joraga Treespeaker"));
    expect(applyAction(g, { actorId: "p1", action: { type: "tapForMana", cardId: id } }).ok).toBe(false);
    g = settle(act(mana(g, "p1", "GG"), "p1", { type: "activateAbility", cardId: id, index: 0 }));
    g = act(g, "p1", { type: "tapForMana", cardId: id });
    expect(g.players.p1!.manaPool.G).toBe(2);
    expect(pt(g, id)).toBe("1/2");
  });

  it("Hexdrinker : protection contre les éphémères au premier palier, contre tout au second", () => {
    let g = toMain(newTestGame(2));
    let id: string, eclair: string, ours: string;
    [g, eclair] = inHand(g, "p2", fakeCard("Choc", { typeLine: "Instant", colors: ["R"] }));
    [g, ours] = put(g, "p1", bear("Ours"));
    [g, id] = put(g, "p1", real("Hexdrinker"));
    const protege = (n: number) => {
      const h = structuredClone(g);
      h.cards[id]!.counters["level"] = n;
      return [eclair, ours].map((s) => protectedFromObject(h, h.cards[id]!, h.cards[s]!));
    };
    expect(protege(0)).toEqual([false, false]);
    expect(protege(3)).toEqual([true, false]);
    expect(protege(8)).toEqual([true, true]);
  });
});

describe("Recouvrement (702.59)", () => {
  const partie = () => {
    let g = toMain(newTestGame(2));
    let resize: string, ours: string;
    [g, resize] = put(g, "p1", real("Resize"), "graveyard");
    [g, ours] = put(g, "p1", bear("Ours"));
    return { g, resize, ours };
  };
  it("payer rend la carte à la main", () => {
    const p = partie();
    const vues: { qui: string; quoi: string }[] = [];
    const g = settle(tue(mana(p.g, "p1", "GG"), "p1", p.ours), { choix: () => "yes" }, vues);
    expect(vues).toHaveLength(1);
    expect(g.cards[p.resize]!.zone).toBe("hand");
  });
  it("ne pas payer l'exile ; la créature d'un adversaire ne compte pas", () => {
    const p = partie();
    expect(settle(tue(mana(p.g, "p1", "GG"), "p1", p.ours), { choix: () => "no" }).cards[p.resize]!.zone).toBe("exile");
    const [g, autre] = put(p.g, "p2", bear("Ours adverse"));
    expect(settle(tue(g, "p2", autre)).cards[p.resize]!.zone).toBe("graveyard");
  });
  it("Garza's Assassin : payer la moitié des points de vie, et sa propre mort ne la déclenche pas", () => {
    let g = toMain(newTestGame(2));
    let assassin: string, ours: string;
    [g, assassin] = put(g, "p1", real("Garza's Assassin"));
    g = settle(tue(g, "p1", assassin));
    expect(g.cards[assassin]!.zone).toBe("graveyard");
    [g, ours] = put(g, "p1", bear("Ours"));
    g = structuredClone(g);
    g.players.p1!.life = 15;
    g = settle(tue(g, "p1", ours), { choix: () => "yes" });
    expect(g.players.p1!.life).toBe(7);
    expect(g.cards[assassin]!.zone).toBe("hand");
  });
});

describe("Ondulation (702.60)", () => {
  it("Surging Flame : les cartes du même nom se lancent gratuitement, le reste va dessous", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Surging Flame"));
    g = structuredClone(g);
    const dessus = g.players.p1!.zones.library.slice(0, 4);
    const jumelle = dessus[2]!;
    g.cardData[g.cards[jumelle]!.cardId] = { ...real("Surging Flame"), id: g.cards[jumelle]!.cardId };
    const vie = g.players.p2!.life;
    let propose = 0;
    g = act(mana(g, "p1", "RR"), "p1", { type: "castSpell", cardId: id, targets: [joueur("p2")] });
    g = settle(g, {
      lancer: (_e, c) => {
        propose++;
        expect(c).toBe(jumelle);
        return { type: "castSpell", cardId: c, targets: [joueur("p2")] };
      },
    });
    expect(propose).toBe(1);
    expect(g.players.p2!.life).toBe(vie - 4);
    // Les trois autres cartes sont dessous ; la seconde ondulation en a révélé quatre autres.
    const biblio = g.players.p1!.zones.library;
    for (const c of dessus.filter((x) => x !== jumelle)) expect(biblio.indexOf(c)).toBeGreaterThan(biblio.length - 8);
  });
});

describe("Tempête funèbre (702.69)", () => {
  it("Bitter Ordeal : une copie par permanent mis au cimetière ce tour", () => {
    let g = toMain(newTestGame(2));
    let sort: string;
    for (const n of ["A", "B"]) {
      let ours: string;
      [g, ours] = put(g, "p2", bear(`Ours ${n}`));
      g = settle(tue(g, "p2", ours));
    }
    [g, sort] = inHand(g, "p1", real("Bitter Ordeal"));
    g = act(mana(g, "p1", "BBB"), "p1", { type: "castSpell", cardId: sort, targets: [joueur("p2")] });
    // La capacité se résout : deux copies au-dessus du sort.
    while (g.stack.some((id) => g.cards[id]!.ability)) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.stack.filter((id) => g.cards[id]!.spellCopy)).toHaveLength(2);
  });
});

describe("Épique (702.50)", () => {
  it("Endless Swarm : plus aucun sort, et une copie sans épique à chacun de ses entretiens", () => {
    let g = toMain(newTestGame(2));
    let sort: string, autre: string;
    [g, sort] = inHand(g, "p1", real("Endless Swarm"));
    g = settle(act(mana(g, "p1", "GGGGGGGG"), "p1", { type: "castSpell", cardId: sort }));
    const serpents = (e: GameState) => names(e, e.players.p1!.zones.battlefield).filter((n) => n === "Snake").length;
    const premiers = serpents(g);
    expect(premiers).toBe(g.players.p1!.zones.hand.length);
    [g, autre] = inHand(g, "p1", bear("Ours"));
    g = mana(g, "p1", "GG");
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: autre } })).toMatchObject({ ok: false, error: expect.stringContaining("pour le reste de la partie") });
    // La carte peut quitter le cimetière : la capacité revient quand même, tour après tour.
    g = act(g, "p1", { type: "moveCard", cardId: sort, to: "exile", force: true });
    let avant = premiers;
    for (let tour = 0; tour < 2; tour++) {
      g = endTurn(g, "p1");
      g = settle(g);
      expect(serpents(g), "pas pendant l'entretien d'un adversaire").toBe(avant);
      g = endTurn(g, "p2");
      if (g.turn.step === "untap") g = act(g, "p1", { type: "nextStep", to: "upkeep" });
      const main = g.players.p1!.zones.hand.length;
      g = settle(g);
      expect(serpents(g)).toBe(avant + main);
      avant += main;
      expect(g.delayedTriggers).toHaveLength(1);
      g = act(g, "p1", { type: "nextStep", to: "main1" });
    }
  });
});

describe("Amplification (702.38)", () => {
  it("Embalmed Brawler : un marqueur par carte révélée qui partage un type, au choix, sans montrer les autres", () => {
    let g = toMain(newTestGame(2));
    let id: string, a: string, b: string;
    [g, id] = inHand(g, "p1", real("Embalmed Brawler"), 0);
    [g, a] = inHand(g, "p1", fakeCard("Zombie A", { typeLine: "Creature — Zombie" }), 1);
    [g, b] = inHand(g, "p1", fakeCard("Zombie B", { typeLine: "Creature — Zombie Wizard" }), 2);
    [g] = inHand(g, "p1", bear("Ours"), 3);
    const vues: { qui: string; quoi: string; secret?: boolean }[] = [];
    g = act(mana(g, "p1", "BBB"), "p1", { type: "castSpell", cardId: id });
    g = settle(g, { choix: (w) => (w.includes("Zombie A") ? "yes" : "no") }, vues);
    expect(vues.map((v) => v.quoi).filter((q) => q.includes("amplification"))).toHaveLength(2);
    expect(vues.every((v) => v.secret)).toBe(true);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[a]!.zone).toBe("hand");
    expect(g.cards[b]!.revealedTo).not.toContain("p2");
  });
  it("vaut aussi pour une arrivée sans lancer, N marqueurs par carte (Kilnmouth Dragon)", () => {
    let g = toMain(newTestGame(2));
    [g] = inHand(g, "p1", fakeCard("Dragon A", { typeLine: "Creature — Dragon" }), 1);
    let id: string;
    [g, id] = inHand(g, "p1", real("Kilnmouth Dragon"), 0);
    g = settle(act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true }), { choix: () => "yes" });
    expect(g.cards[id]!.counters["+1/+1"]).toBe(3);
  });
});

describe("Tribut (702.104)", () => {
  const joue = (paie: boolean) => {
    let g = toMain(newTestGame(3));
    let id: string;
    [g, id] = inHand(g, "p1", real("Fanatic of Xenagos"));
    const vues: { qui: string; quoi: string }[] = [];
    g = act(mana(g, "p1", "RRG"), "p1", { type: "castSpell", cardId: id });
    g = settle(g, { choix: (_w, o) => (o.some((x) => x.id === "p3") ? "p3" : paie ? "yes" : "no") }, vues);
    return { g, id, vues };
  };
  it("payé : le marqueur, et la capacité ne se déclenche pas ; c'est l'adversaire choisi qui répond", () => {
    const { g, id, vues } = joue(true);
    expect(vues.map((v) => v.qui)).toEqual(["p1", "p3"]);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
    expect(hasKeyword(g, g.cards[id]!, "Haste")).toBe(false);
    expect(pt(g, id)).toBe("4/4");
  });
  it("refusé : pas de marqueur, la capacité se déclenche", () => {
    const { g, id } = joue(false);
    expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(hasKeyword(g, g.cards[id]!, "Haste")).toBe(true);
    expect(pt(g, id)).toBe("4/4");
  });
});

describe("Incrément (702.191)", () => {
  it("Cuboid Colony : le mana dépensé doit dépasser la force ou l'endurance", () => {
    let g = toMain(newTestGame(2));
    let id: string, un: string, deux: string;
    [g, id] = put(g, "p1", real("Cuboid Colony"));
    expect(pt(g, id)).toBe("1/1");
    [g, un] = inHand(g, "p1", fakeCard("Babiole", { manaCost: "{1}" }));
    g = settle(act(mana(g, "p1", "C"), "p1", { type: "castSpell", cardId: un }));
    expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
    [g, deux] = inHand(g, "p1", bear("Ours"));
    g = settle(act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: deux }));
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
  });
});

describe("Firebending (702.189)", () => {
  it("Firebending Student : autant de mana rouge que sa force, gardé jusqu'à la fin du combat", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", real("Firebending Student"));
    g = structuredClone(g);
    g.cards[id]!.counters["+1/+1"] = 2;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = settle(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] }));
    expect(g.players.p1!.manaPool.R).toBe(3);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    expect(g.players.p1!.manaPool.R).toBe(3);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.players.p1!.manaPool.R).toBe(0);
  });
  it("Sozin's Comet : chaque créature gagne la capacité pour le tour", () => {
    let g = toMain(newTestGame(2));
    let ours: string, sort: string;
    [g, ours] = put(g, "p1", bear("Ours"));
    [g, sort] = inHand(g, "p1", real("Sozin's Comet"));
    g = settle(act(mana(g, "p1", "RRRRR"), "p1", { type: "castSpell", cardId: sort }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = settle(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] }));
    expect(g.players.p1!.manaPool.R).toBe(5);
  });
});

describe("Déphasage (702.26a)", () => {
  it("Sandbar Crocodile : une étape de dégagement sur deux", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", real("Sandbar Crocodile"));
    const zones: string[] = [];
    for (let i = 0; i < 4; i++) {
      g = endTurn(g, g.turn.activePlayerId!);
      zones.push(g.cards[id]!.zone);
    }
    // Tour de p2 (rien), de p1 (il part), de p2 (toujours parti), de p1 (il revient et ne repart pas).
    expect(zones).toEqual(["battlefield", "phasedOut", "phasedOut", "battlefield"]);
  });
});

describe("Déphasage d'un permanent qui n'est pas une créature", () => {
  it("Teferi's Isle part à l'étape de dégagement", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", real("Teferi's Isle"));
    g = endTurn(endTurn(g, "p1"), "p2");
    expect(g.cards[id]!.zone).toBe("phasedOut");
  });
});

describe("Grandeur", () => {
  it("Tarox Bladewing : seulement une autre carte du même nom", () => {
    let g = toMain(newTestGame(2));
    let id: string, jumeau: string, ours: string;
    [g, id] = put(g, "p1", real("Tarox Bladewing"));
    [g, jumeau] = inHand(g, "p1", real("Tarox Bladewing"), 0);
    [g, ours] = inHand(g, "p1", bear("Ours"), 1);
    const essai = (cartes: string[]) => applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: id, index: 0, discard: cartes } });
    expect(essai([ours])).toMatchObject({ ok: false, error: expect.stringContaining("Tarox Bladewing") });
    const r = essai([jumeau]);
    if (!r.ok) throw new Error(r.error);
    g = settle(r.state);
    expect(g.cards[jumeau]!.zone).toBe("graveyard");
    expect(pt(g, id)).toBe("8/7");
  });
});

describe("Pourfendre (702.148)", () => {
  const partie = () => {
    let g = toMain(newTestGame(2));
    let petit: string, gros: string, sort: string;
    [g, petit] = put(g, "p2", bear("Ours"));
    [g, gros] = put(g, "p2", bear("Géant", { manaValue: 6, manaCost: "{6}" }));
    [g, sort] = inHand(g, "p1", real("Path of Peril"));
    return { g: mana(g, "p1", "WBBBBBB"), petit, gros, sort };
  };
  it("Path of Peril : au coût normal, le texte entre crochets compte ; pourfendu, il est retiré", () => {
    const p = partie();
    const normal = settle(act(p.g, "p1", { type: "castSpell", cardId: p.sort }));
    expect([normal.cards[p.petit]!.zone, normal.cards[p.gros]!.zone]).toEqual(["graveyard", "battlefield"]);
    const pourfendu = settle(act(p.g, "p1", { type: "castSpell", cardId: p.sort, alternative: true }));
    expect([pourfendu.cards[p.petit]!.zone, pourfendu.cards[p.gros]!.zone]).toEqual(["graveyard", "graveyard"]);
  });
  it("Wash Away : un sort lancé de la main n'est une cible que pour le coût de pourfendre", () => {
    let g = toMain(newTestGame(2));
    let ours: string, sort: string;
    [g, ours] = inHand(g, "p1", bear("Ours"));
    [g, sort] = inHand(g, "p2", real("Wash Away"));
    g = act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: ours });
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "UUU");
    expect(applyAction(g, { actorId: "p2", action: { type: "castSpell", cardId: sort, targets: [carte(ours)] } }).ok).toBe(false);
    g = settle(act(g, "p2", { type: "castSpell", cardId: sort, targets: [carte(ours)], alternative: true }));
    expect(g.cards[ours]!.zone).toBe("graveyard");
  });
  it("Lantern Flare : X = les créatures contrôlées, ou le X payé", () => {
    let g = toMain(newTestGame(2));
    let sort: string, cible: string;
    [g] = put(g, "p1", bear("Ours"));
    [g, cible] = put(g, "p2", bear("Mur", { toughness: "9" }));
    [g, sort] = inHand(g, "p1", real("Lantern Flare"));
    const vie = g.players.p1!.life;
    expect(settle(act(mana(g, "p1", "WR"), "p1", { type: "castSpell", cardId: sort, targets: [carte(cible)] })).players.p1!.life).toBe(vie + 1);
    expect(settle(act(mana(g, "p1", "WRCCCC"), "p1", { type: "castSpell", cardId: sort, targets: [carte(cible)], alternative: true, x: 4 })).players.p1!.life).toBe(vie + 4);
  });
});

describe("Hantise (702.55)", () => {
  it("Belfry Spirit : hante une créature, puis se déclenche depuis l'exil à la mort de celle-ci", () => {
    let g = toMain(newTestGame(2));
    let esprit: string, ours: string, autre: string;
    [g, ours] = put(g, "p2", bear("Ours"));
    [g, autre] = put(g, "p2", bear("Autre"));
    [g, esprit] = put(g, "p1", real("Belfry Spirit"));
    g = settle(g);
    const chauves = (e: GameState) => names(e, e.players.p1!.zones.battlefield).filter((n) => n === "Bat").length;
    expect(chauves(g)).toBe(2);
    g = settle(tue(g, "p1", esprit), { cibles: () => [carte(ours)] });
    expect(g.cards[esprit]!.zone).toBe("exile");
    g = settle(tue(g, "p2", autre));
    expect(chauves(g)).toBe(2);
    g = settle(tue(g, "p2", ours));
    expect(chauves(g)).toBe(4);
  });
  it("la créature hantée qui change de zone est un nouvel objet (400.7)", () => {
    let g = toMain(newTestGame(2));
    let esprit: string, ours: string;
    [g, ours] = put(g, "p2", bear("Ours"));
    [g, esprit] = put(g, "p1", real("Belfry Spirit"));
    g = settle(settle(tue(settle(g), "p1", esprit), { cibles: () => [carte(ours)] }));
    g = act(g, "p2", { type: "moveCard", cardId: ours, to: "hand", force: true });
    g = act(g, "p2", { type: "moveCard", cardId: ours, to: "battlefield", force: true });
    const avant = g.players.p1!.zones.battlefield.length;
    g = settle(tue(g, "p2", ours));
    expect(g.players.p1!.zones.battlefield).toHaveLength(avant);
  });
  it("Seize the Soul : le sort résolu hante une créature ; un sort contrecarré, non", () => {
    let g = toMain(newTestGame(2));
    let sort: string, a: string, b: string, c: string;
    [g, a] = put(g, "p2", bear("A"));
    [g, b] = put(g, "p2", bear("B"));
    [g, c] = put(g, "p2", bear("C"));
    [g, sort] = inHand(g, "p1", real("Seize the Soul"));
    g = act(mana(g, "p1", "WWBB"), "p1", { type: "castSpell", cardId: sort, targets: [carte(a)] });
    const contre = settle(act(g, "p1", { type: "moveCard", cardId: sort, to: "graveyard", force: true }));
    expect(contre.cards[sort]!.zone).toBe("graveyard");
    g = settle(g, { cibles: () => [carte(b)] });
    expect(g.cards[sort]!.zone).toBe("exile");
    g = settle(tue(g, "p2", b), { cibles: () => [carte(c)] });
    expect(g.cards[c]!.zone).toBe("graveyard");
    expect(names(g, g.players.p1!.zones.battlefield).filter((n) => n === "Spirit")).toHaveLength(2);
  });
});

describe("Renfort sur un éphémère (702.77)", () => {
  it("Earthbrawn s'active de la main", () => {
    let g = toMain(newTestGame(2));
    let ours: string, sort: string;
    [g, ours] = put(g, "p1", bear("Ours"));
    [g, sort] = inHand(g, "p1", real("Earthbrawn"));
    g = settle(act(mana(g, "p1", "GG"), "p1", { type: "activateAbility", cardId: sort, index: 0, targets: [carte(ours)] }));
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[sort]!.zone).toBe("graveyard");
  });
});
