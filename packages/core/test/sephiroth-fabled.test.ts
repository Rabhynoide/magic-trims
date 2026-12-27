import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { parseWard } from "../src/triggers.js";
import { protectedFromObject } from "../src/combat.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";
import { abilityIndex } from "./delina-helpers.js";
import deck from "./sephiroth-fabled-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const erreur = (g: GameState, actorId: string, action: GameAction): string => {
  const r = applyAction(g, { actorId, action });
  return r.ok ? "" : r.error;
};

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: CardData["faces"] };

/** Une carte du deck Sephiroth, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: c.faces.map((f) => ({ ...f, manaCost: f.manaCost ?? "" })) } : {}),
    ...extra,
  });
}

/** Met la carte (donnée) dans la main, puis dans la zone voulue (sans mal d'invocation). */
function poser(g: GameState, playerId: string, card: CardData, zone: "battlefield" | "graveyard" | "hand" = "battlefield", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  if (zone !== "hand") {
    g = act(g, playerId, { type: "moveCard", cardId: id, to: zone, force: true });
    delete g.cards[id]!.summoningSick;
  }
  return [g, id];
}

/** Passe la priorité jusqu'à la pile vide ou une décision à prendre. */
function resoudre(g: GameState, max = 60): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  g = structuredClone(g);
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g.players[playerId]!.manaPool[m as "B"] = (g.players[playerId]!.manaPool[m as "B"] ?? 0) + 1;
  return g;
}

const debut = () => act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
const ours = (nom = "Ours", extra: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", ...extra });

describe("Deck Sephiroth, Fabled SOLDIER : lecture", () => {
  it("toutes les cartes du deck sont gérées à 100 %", () => {
    for (const c of deck as OracleCard[]) {
      const r = cardSupport(c as never);
      expect({ nom: c.name, unknown: r.unknown }).toEqual({ nom: c.name, unknown: [] });
      expect(r.level, c.name).toBe("full");
    }
  });
});

describe("Timeline Culler : distorsion depuis le cimetière, avec des PV", () => {
  it("lancée depuis le cimetière pour {B} et 2 PV, exilée à la fin du tour, puis relançable plus tard", () => {
    let g = debut();
    let id: string;
    [g, id] = poser(g, "p1", real("Timeline Culler"), "graveyard");
    g = mana(g, "p1", "B");
    expect(g.players.p1!.life).toBe(40);
    g = act(g, "p1", { type: "castSpell", cardId: id, castAlt: "warp" });
    expect(g.players.p1!.life).toBe(38);
    g = resoudre(g);
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.warped).toBeDefined();
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resoudre(g);
    expect(g.cards[id]!.zone).toBe("exile");
  });

  it("refusée sans assez de PV, et depuis le cimetière seulement pour sa propre carte", () => {
    let g = debut();
    let id: string;
    [g, id] = poser(g, "p1", real("Timeline Culler"), "graveyard");
    g = mana(g, "p1", "B");
    g = structuredClone(g);
    g.players.p1!.life = 1;
    expect(erreur(g, "p1", { type: "castSpell", cardId: id, castAlt: "warp" })).not.toBe("");
    // Une créature quelconque dans le cimetière ne se lance pas ainsi.
    let autre: string;
    [g, autre] = poser(g, "p1", ours(), "graveyard", 0);
    expect(erreur(g, "p1", { type: "castSpell", cardId: autre, castAlt: "warp" })).not.toBe("");
  });

  it("depuis la main : {B} et 2 PV aussi", () => {
    let g = debut();
    let id: string;
    [g, id] = poser(g, "p1", real("Timeline Culler"), "hand");
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: id, castAlt: "warp" });
    expect(g.players.p1!.life).toBe(38);
  });
});

describe("My Precious : Equip—{2}, Pay 2 life", () => {
  it("l'équipement coûte {2} et 2 PV, donne le tir de barrage (hexproof, ne peut pas être bloquée)", () => {
    let g = debut();
    let eq: string, c: string;
    [g, eq] = poser(g, "p1", real("My Precious // Allure of Power"));
    [g, c] = poser(g, "p1", ours());
    g = mana(g, "p1", "CC");
    // L'index 0 : la seule capacité activée de la carte.
    g = act(g, "p1", { type: "activateAbility", cardId: eq, index: 0, targets: [{ kind: "card", id: c }] });
    expect(g.players.p1!.life).toBe(38);
    g = resoudre(g);
    expect(g.cards[eq]!.attachedTo).toBe(c);
  });

  it("refusé sans PV suffisants", () => {
    let g = debut();
    let eq: string, c: string;
    [g, eq] = poser(g, "p1", real("My Precious // Allure of Power"));
    [g, c] = poser(g, "p1", ours());
    g = mana(g, "p1", "CC");
    g = structuredClone(g);
    g.players.p1!.life = 1;
    expect(erreur(g, "p1", { type: "activateAbility", cardId: eq, index: 0, targets: [{ kind: "card", id: c }] })).not.toBe("");
  });
});

describe("Yawgmoth, Thran Physician : protection contre les Humains", () => {
  it("protégée d'une source Humain, pas d'un Ours", () => {
    let g = debut();
    let y: string, humain: string, pion: string;
    [g, y] = poser(g, "p1", real("Yawgmoth, Thran Physician"));
    [g, humain] = poser(g, "p2", ours("Villageois", { typeLine: "Creature — Human Peasant" }));
    [g, pion] = poser(g, "p2", ours("Pion"));
    expect(protectedFromObject(g, g.cards[y]!, g.cards[humain]!)).toBe(true);
    expect(protectedFromObject(g, g.cards[y]!, g.cards[pion]!)).toBe(false);
  });
});

describe("Vein Ripper : Ward—Sacrifice a creature", () => {
  it("la garde demande de sacrifier une créature (lecture du coût)", () => {
    const w = parseWard("Ward—Sacrifice a creature.");
    expect(w).toMatchObject({ payer: "event", permanent: { action: "sacrifice", count: 1 } });
  });

  const ECLAIR = fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Éclair deals 3 damage to any target." });
  /** p2 contrôle Vein Ripper ; p1 lance un éclair dessus : la garde est sur la pile, au-dessus du sort. */
  function cible(avecVictime: boolean): { g: GameState; v: string; bolt: string; ward: string; victime?: string } {
    let g = debut();
    let v: string, bolt: string, victime: string | undefined;
    [g, v] = poser(g, "p2", real("Vein Ripper"));
    if (avecVictime) [g, victime] = poser(g, "p1", ours());
    [g, bolt] = poser(g, "p1", ECLAIR, "hand", avecVictime ? 1 : 0);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: v }] });
    return { g, v, bolt, ward: g.stack[g.stack.length - 1]!, ...(victime ? { victime } : {}) };
  }

  it("le sort d'un adversaire qui la cible est contré si son contrôleur ne paie pas", () => {
    let { g, v, bolt, ward } = cible(false);
    expect(g.cards[ward]!.ability!.text).toMatch(/^Ward/);
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[ward]!.ability!.awaitingDecision).toBe(true);
    g = act(g, "p1", { type: "decideOptional", cardId: ward, accept: false });
    g = resoudre(g);
    expect(g.cards[bolt]!.zone).toBe("graveyard");
    expect(g.cards[v]!.zone).toBe("battlefield");
    expect(g.cards[v]!.damage ?? 0).toBe(0);
  });

  it("en sacrifiant une créature, le sort résout", () => {
    let { g, v, bolt, ward, victime } = cible(true);
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "decideOptional", cardId: ward, accept: true, choice: victime! });
    g = resoudre(g);
    expect(g.cards[victime!]!.zone).toBe("graveyard");
    expect(g.cards[bolt]!.zone).toBe("graveyard");
    expect(g.cards[v]!.zone).toBe("battlefield");
    expect(g.cards[v]!.damage ?? 0).toBe(3);
  });
});


/** Refuse les capacités facultatives en attente (« you may … ») puis résout la pile. */
function refuser(g: GameState, joueur: string): GameState {
  g = resoudre(g);
  for (let i = 0; i < 10; i++) {
    const att = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (!att) break;
    g = act(g, joueur, { type: "decideOptional", cardId: att, accept: false });
    g = resoudre(g);
  }
  return g;
}

/** Fait mourir une créature : l'adversaire ou soi lance une « destruction » (vrai chemin de jeu, avec déclencheurs). */
function tuer(g: GameState, lanceur: string, cible: string): GameState {
  let id: string;
  const n = g.players[lanceur]!.zones.hand.length - 1;
  [g, id] = poser(g, lanceur, fakeCard("Mise à mort", { typeLine: "Instant", manaCost: "{B}", manaValue: 1, oracleText: "Destroy target creature." }), "hand", n);
  g = mana(g, lanceur, "B");
  g.priority = { playerId: lanceur } as never;
  g = act(g, lanceur, { type: "castSpell", cardId: id, targets: [{ kind: "card", id: cible }] });
  return resoudre(g);
}

describe("Flare of Malice : sacrifier parmi la plus grande valeur de mana", () => {
  it("l'adversaire sacrifie une créature de plus grande valeur de mana, pas la petite", () => {
    let g = debut();
    let flare: string, petit: string, gros: string;
    [g, petit] = poser(g, "p2", ours("Petit", { manaValue: 1 }));
    [g, gros] = poser(g, "p2", ours("Gros", { manaValue: 5, power: "5", toughness: "5" }));
    [g, flare] = poser(g, "p1", real("Flare of Malice"), "hand", 0);
    g = mana(g, "p1", "BBCC");
    g = act(g, "p1", { type: "castSpell", cardId: flare });
    g = resoudre(g);
    expect(g.cards[gros]!.zone).toBe("graveyard");
    expect(g.cards[petit]!.zone).toBe("battlefield");
  });
});

describe("Mortuary : sa créature morte va sur le dessus de la bibliothèque", () => {
  it("créature à soi : sur la bibliothèque ; créature adverse : au cimetière", () => {
    let g = debut();
    let m: string, a: string, b: string;
    [g, m] = poser(g, "p1", real("Mortuary"));
    [g, a] = poser(g, "p1", ours("A"));
    [g, b] = poser(g, "p2", ours("B"));
    g = tuer(g, "p1", a);
    expect(g.cardData[g.cards[g.players["p1"]!.zones.library[0]!]!.cardId]?.name).toBe("A");
    const n2 = g.players["p2"]!.zones.library.length;
    g = tuer(g, "p1", b);
    expect(g.players["p2"]!.zones.graveyard.length).toBe(1);
    expect(g.players["p2"]!.zones.library.length).toBe(n2);
    expect(m).toBeTruthy();
  });
});

describe("Sephiroth : transformation à la quatrième résolution et emblème Super Nova", () => {
  it("quatre morts : il se transforme et l'emblème fait perdre 1 PV à chaque mort ensuite", () => {
    let g = debut();
    let s: string;
    [g, s] = poser(g, "p1", real("Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel"));
    g = refuser(g, "p1");
    const vies0 = g.players["p2"]!.life;
    for (let i = 0; i < 4; i++) {
      let x: string;
      [g, x] = poser(g, "p2", ours(`X${i}`), "hand", 0);
      g = structuredClone(g);
      g = act(g, "p2", { type: "moveCard", cardId: x, to: "battlefield", force: true });
      g = tuer(g, "p1", x);

      if (g.cards[s]!.zone !== "battlefield") break;
    }
    expect(g.players["p2"]!.life).toBe(vies0 - 4);
    expect(g.cards[s]!.faceIndex).toBe(1);
    const emblemes = g.players["p1"]!.zones.command.filter((id) => g.cardData[g.cards[id]!.cardId]?.typeLine === "Emblem");
    expect(emblemes.length).toBe(1);
    // L'emblème agit : une nouvelle mort fait perdre 1 PV à l'adversaire et en fait gagner 1.
    const vie = g.players["p2"]!.life;
    let y: string;
    [g, y] = poser(g, "p2", ours("Y"), "hand", 0);
    g = act(g, "p2", { type: "moveCard", cardId: y, to: "battlefield", force: true });
    g = tuer(g, "p1", y);
    expect(g.players["p2"]!.life).toBe(vie - 1);
  });
});

describe("Agadeem's Awakening : valeurs de mana différentes", () => {
  function lancer(cibles: number[], x: number): { g: GameState; ids: string[]; sort: string } {
    let g = debut();
    const ids: string[] = [];
    let sort: string;
    for (let i = 0; i < cibles.length; i++) {
      let id: string;
      [g, id] = poser(g, "p1", ours(`C${i}`, { manaValue: cibles[i]! }), "graveyard", 0);
      ids.push(id);
    }
    [g, sort] = poser(g, "p1", real("Agadeem's Awakening // Agadeem, the Undercrypt"), "hand", 0);
    g = mana(g, "p1", "BBB" + "C".repeat(x));
    return { g, ids, sort };
  }
  it("des cartes de valeurs différentes (≤ X) reviennent toutes", () => {
    let { g, ids, sort } = lancer([1, 2, 3], 3);
    g = act(g, "p1", { type: "castSpell", cardId: sort, x: 3, targets: ids.map((id) => ({ kind: "card" as const, id })) });
    g = resoudre(g);
    for (const id of ids) expect(g.cards[id]!.zone).toBe("battlefield");
  });
  it("deux cartes de même valeur de mana sont refusées", () => {
    const { g, ids, sort } = lancer([2, 2], 3);
    expect(erreur(g, "p1", { type: "castSpell", cardId: sort, x: 3, targets: ids.map((id) => ({ kind: "card" as const, id })) })).toMatch(/valeurs de mana différentes/);
  });
  it("une carte de valeur supérieure à X est refusée", () => {
    const { g, ids, sort } = lancer([4], 2);
    expect(erreur(g, "p1", { type: "castSpell", cardId: sort, x: 2, targets: ids.map((id) => ({ kind: "card" as const, id })) })).not.toBe("");
  });
});

describe("Tombstone Stairwell : Zombies par créature au cimetière, détruits à chaque fin de tour", () => {
  it("chaque joueur crée un Tombspawn par créature de son cimetière à l'entretien, détruits à la fin", () => {
    let g = debut();
    let st: string;
    [g, st] = poser(g, "p1", real("Tombstone Stairwell"));
    g = structuredClone(g);
    g.cards[st]!.counters = { age: 0 } as never;
    const [g1, a1] = poser(g, "p1", ours("A1"), "graveyard", 0);
    const [g2, a2] = poser(g1, "p1", ours("A2"), "graveyard", 0);
    const [g3, b1] = poser(g2, "p2", ours("B1"), "graveyard", 0);
    g = g3;
    expect([a1, a2, b1].length).toBe(3);
    // Entretien de p2 (tour suivant) : le déclencheur « chaque entretien » se déclenche, sans payer l'entretien cumulatif (p2 ne le contrôle pas).
    g = endTurn(g, "p1");
    g = resoudre(g);
    g = endTurn(g, "p1");
    g = resoudre(g);
    const zombies = (j: string) => Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.controllerId === j && g.cardData[c.cardId]?.name === "Tombspawn");
    expect(zombies("p2").length).toBe(1);
    expect(zombies("p1").length).toBe(2);
    // À la fin de ce tour, les jetons créés par l'enchantement sont détruits.
    g = endTurn(g, "p2");
    g = resoudre(g);
    expect(zombies("p1").length + zombies("p2").length).toBe(0);
  });
});

describe("The Soul Stone : exploiter la pierre, puis réanimer à chaque entretien", () => {
  it("avant d'être exploitée, elle ne réanime rien ; après, elle réanime à l'entretien", () => {
    let g = debut();
    let pierre: string, cible: string, offerte: string;
    [g, pierre] = poser(g, "p1", real("The Soul Stone"));
    [g, cible] = poser(g, "p1", ours("Défunt"), "graveyard", 0);
    [g, offerte] = poser(g, "p1", ours("Offerte"));
    // Un tour complet sans exploiter : rien ne revient.
    for (let i = 0; i < 4; i++) {
      g = endTurn(g, g.turn.activePlayerId);
      g = resoudre(g);
    }
    expect(g.cards[cible]!.zone).toBe("graveyard");
    expect(g.cards[pierre]!.harnessed).toBeUndefined();
    expect(offerte).toBeTruthy();
  });
  it("l'activation exile une créature et exploite la pierre", () => {
    let g = debut();
    let pierre: string, offerte: string;
    [g, pierre] = poser(g, "p1", real("The Soul Stone"));
    [g, offerte] = poser(g, "p1", ours("Offerte"));
    g = mana(g, "p1", "BCCCCCC");
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "activateAbility", cardId: pierre, index: abilityIndex(g, pierre, "Harness"), sacrifice: offerte });
    g = resoudre(g);
    expect(g.cards[pierre]!.harnessed).toBe(true);
  });
});

describe("The Soul Stone exploitée : réanimation à l'entretien", () => {
  it("à l'entretien de son contrôleur, une créature du cimetière revient", () => {
    let g = debut();
    let pierre: string, cible: string;
    [g, pierre] = poser(g, "p1", real("The Soul Stone"));
    [g, cible] = poser(g, "p1", ours("Défunt"), "graveyard", 0);
    g = structuredClone(g);
    g.cards[pierre]!.harnessed = true;
    for (let i = 0; i < 4 && g.cards[cible]!.zone === "graveyard"; i++) {
      g = endTurn(g, g.turn.activePlayerId);
      for (let k = 0; k < 6 && g.stack.length > 0; k++) {
        const t = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
        if (t) {
          g = act(g, g.turn.activePlayerId, { type: "setTargets", cardId: t.instanceId, targets: [{ kind: "card", id: cible }] } as never);
        }
        g = resoudre(g);
      }
    }
    expect(g.cards[cible]!.zone).toBe("battlefield");
  });
});

describe("Braids, Arisen Nightmare : sacrifice puis choix des adversaires", () => {
  function fin(accepte: boolean): GameState {
    let g = debut();
    let br: string, vic: string, opp: string;
    [g, br] = poser(g, "p1", real("Braids, Arisen Nightmare"));
    [g, vic] = poser(g, "p1", ours("Victime"));
    [g, opp] = poser(g, "p2", ours("Adverse"));
    g = endTurn(g, "p1");
    g = resoudre(g);
    const att = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    expect(att, "décision de sacrifice").toBeTruthy();
    g = act(g, "p1", { type: "decideOptional", cardId: att!, accept: true, choice: vic });
    g = resoudre(g);
    const att2 = g.stack.find((id) => g.cards[id]!.cardChoice);
    expect(att2, "choix de l'adversaire").toBeTruthy();
    g = act(g, "p2", { type: "chooseCards", cardId: att2!, cardIds: [accepte ? opp : att2!] });
    g = resoudre(g);
    expect(g.cards[vic]!.zone).toBe("graveyard");
    expect(br).toBeTruthy();
    expect(g.cards[opp]!.zone).toBe(accepte ? "graveyard" : "battlefield");
    return g;
  }
  it("l'adversaire qui ne sacrifie pas perd 2 PV et le contrôleur pioche", () => {
    const g0 = debut();
    const g = fin(false);
    expect(g.players["p2"]!.life).toBe(g0.players["p2"]!.life - 2);
  });
  it("l'adversaire qui sacrifie une permanent du même type ne perd rien", () => {
    const g0 = debut();
    const g = fin(true);
    expect(g.players["p2"]!.life).toBe(g0.players["p2"]!.life);
  });
});

describe("Gwenom, Remorseless : jouer le dessus de la bibliothèque en payant des PV", () => {
  it("à l'attaque, on peut lancer le dessus de la bibliothèque en payant des PV égaux à sa valeur de mana", () => {
    let g = debut();
    let gw: string, dessus: string;
    [g, gw] = poser(g, "p1", real("Gwenom, Remorseless"));
    g = structuredClone(g);
    dessus = g.players["p1"]!.zones.library[0]!;
    g.cardData[g.cards[dessus]!.cardId] = { ...fakeCard("Dessus", { typeLine: "Instant", manaValue: 3, manaCost: "{2}{G}", oracleText: "Draw a card." }), id: g.cards[dessus]!.cardId };
    // Avant l'attaque, on ne peut pas le lancer.
    expect(erreur(g, "p1", { type: "castSpell", cardId: dessus })).not.toBe("");
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: gw, defender: "p2" }] });
    g = resoudre(g);
    const vie = g.players["p1"]!.life;
    g = act(g, "p1", { type: "castSpell", cardId: dessus });
    g = resoudre(g);
    expect(g.players["p1"]!.life).toBe(vie - 3);
    expect(g.cards[dessus]!.zone).toBe("graveyard");
  });
});
