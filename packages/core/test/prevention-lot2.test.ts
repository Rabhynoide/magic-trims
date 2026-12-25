import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/prevention-1.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}
/** Une carte du lot, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name === name)?.carte;
  if (!c) throw new Error(`Carte absente : ${name}`);
  return structuredClone(c);
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
/** Résout la pile ; `source` : la réponse à « une source de ton choix » (609.7a). */
function resolveAll(g: GameState, source?: string): GameState {
  for (let i = 0; i < 100 && g.priority && g.stack.length > 0; i++) {
    const enAttente = g.stack.find((id) => g.cards[id]!.cardChoice);
    if (enAttente) g = act(g, g.cards[enAttente]!.controllerId, { type: "chooseCards", cardId: enAttente, cardIds: [source!] });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const creature = (name: string, power: number, toughness: number, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: `${power}`, toughness: `${toughness}`, ...extra });
const eclair = fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "~ deals 3 damage to any target." });
const main = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
function attack(g: GameState, attackers: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender: "p2" })) });
}
const toDamage = (g: GameState) => act(g, "p1", { type: "nextStep", to: "combatDamage" });
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });
/** p1 lance l'Éclair (rang `n` de sa main) sur cette cible ; il n'est pas encore résolu. */
function foudre(g: GameState, cible: ReturnType<typeof carte> | ReturnType<typeof joueur>, n: number): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, "p1", eclair, n);
  g = mana(g, "p1", "R");
  return [act(g, "p1", { type: "castSpell", cardId: id, targets: [cible] }), id];
}

describe("Prévention des blessures, lot 2 : sorts et capacités", () => {
  it("Encircling Fissure : seulement les créatures de l'adversaire ciblé (615.1)", () => {
    let g = newTestGame(3);
    let a: string, fissure: string;
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    [g, fissure] = inHand(g, "p2", real("Encircling Fissure"));
    g = attack(g, [a]);
    g = mana(g, "p2", "CCW");
    g = act(g, "p2", { type: "castSpell", cardId: fissure, targets: [joueur("p3")] });
    g = toDamage(resolveAll(g));
    expect(g.players.p2!.life).toBe(38);
  });

  it("Hallow : le sort ciblé n'inflige rien, et le contrôleur gagne autant de PV", () => {
    let g = main(newTestGame(2));
    let hallow: string, sort: string;
    [g, hallow] = inHand(g, "p2", real("Hallow"));
    [g, sort] = foudre(g, joueur("p2"), 1);
    g = mana(g, "p2", "W");
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: hallow, targets: [carte(sort)] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(43);
  });

  it("Banefire : 615.12, ne peut être prévenu qu'à partir de X = 5", () => {
    for (const [x, vie] of [[4, 40], [5, 35]] as const) {
      let g = main(newTestGame(2));
      let feu: string, hallow: string;
      [g, feu] = inHand(g, "p1", real("Banefire"));
      [g, hallow] = inHand(g, "p2", { ...real("Hallow"), oracleText: "Prevent all damage target spell would deal this turn." });
      g = mana(g, "p1", `R${"C".repeat(x)}`);
      g = act(g, "p1", { type: "castSpell", cardId: feu, x, targets: [joueur("p2")] });
      g = mana(g, "p2", "W");
      g = act(g, "p1", { type: "passPriority" });
      g = act(g, "p2", { type: "castSpell", cardId: hallow, targets: [carte(feu)] });
      g = resolveAll(g);
      expect(g.players.p2!.life, `X = ${x}`).toBe(vie);
    }
  });

  it("Lightning Surge : 6 blessures à la place de 4 avec sept cartes au cimetière", () => {
    for (const [n, vie] of [[6, 36], [7, 34]] as const) {
      let g = main(newTestGame(2));
      let surge: string;
      g = act(g, "p1", { type: "moveTopOfLibrary", count: n, to: "graveyard" });
      [g, surge] = inHand(g, "p1", real("Lightning Surge"));
      g = mana(g, "p1", "CCCRR");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: surge, targets: [joueur("p2")] }));
      expect(g.players.p2!.life, `${n} cartes`).toBe(vie);
    }
  });

  it("Kitsune Palliator : 615.7, un bouclier de 1 blessure pour chaque créature et chaque joueur", () => {
    let g = main(newTestGame(2));
    let palliator: string, ours: string;
    [g, palliator] = put(g, "p1", real("Kitsune Palliator"));
    [g, ours] = put(g, "p2", creature("Ours", 2, 4));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: palliator, index: 0 }));
    [g] = foudre(g, carte(ours), 1);
    g = resolveAll(g);
    expect(g.cards[ours]!.damage).toBe(2);
    [g] = foudre(g, joueur("p2"), 1);
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(38);
    [g] = foudre(g, joueur("p2"), 1);
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(35);
  });

  it("Elvish Healer : 2 blessures prévenues sur une créature verte, 1 sinon", () => {
    for (const [couleur, blessures] of [["G", 1], ["R", 2]] as const) {
      let g = main(newTestGame(2));
      let elfe: string, ours: string;
      [g, elfe] = put(g, "p1", real("Elvish Healer"));
      [g, ours] = put(g, "p2", creature("Ours", 2, 5, { colors: [couleur] }));
      g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: elfe, index: 0, targets: [carte(ours)] }));
      [g] = foudre(g, carte(ours), 1);
      expect(resolveAll(g).cards[ours]!.damage, couleur).toBe(blessures);
    }
  });

  it("Forcefield : 1 blessure passe ; une créature bloquée ne peut pas être choisie", () => {
    let g = newTestGame(2);
    let a: string, bloquee: string, champ: string, mur: string;
    [g, a] = put(g, "p1", creature("Ogre", 5, 5));
    [g, bloquee] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, champ] = put(g, "p2", real("Forcefield"));
    [g, mur] = put(g, "p2", creature("Mur", 0, 4), 1);
    g = attack(g, [a, bloquee]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: mur, attackerId: bloquee }] });
    g = mana(g, "p2", "C");
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "activateAbility", cardId: champ, index: 0 });
    expect(() => resolveAll(g, bloquee)).toThrow();
    g = toDamage(resolveAll(g, a));
    expect(g.players.p2!.life).toBe(39);
  });

  it("Dark Sphere : la moitié prévenue est arrondie à l'inférieur", () => {
    let g = main(newTestGame(2));
    let sphere: string, sort: string;
    [g, sphere] = put(g, "p2", real("Dark Sphere"));
    [g, sort] = foudre(g, joueur("p2"), 1);
    g = act(g, "p1", { type: "passPriority" });
    g = resolveAll(act(g, "p2", { type: "activateAbility", cardId: sphere, index: 0 }), sort);
    expect(g.players.p2!.life).toBe(38);
  });

  it("Repel the Abominable : les blessures d'un Humain passent, celles d'un Ours non", () => {
    let g = newTestGame(2);
    let humain: string, ours: string, repel: string;
    [g, humain] = put(g, "p1", creature("Garde", 1, 1, { typeLine: "Creature — Human Soldier" }));
    [g, ours] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, repel] = inHand(g, "p2", real("Repel the Abominable"));
    g = attack(g, [humain, ours]);
    g = mana(g, "p2", "CW");
    g = resolveAll(act(g, "p2", { type: "castSpell", cardId: repel }));
    g = toDamage(g);
    expect(g.players.p2!.life).toBe(39);
  });
});

describe("Prévention des blessures, lot 2 : statiques", () => {
  it("Rock Hydra : un marqueur retiré par blessure prévenue, puis plus aucune prévention", () => {
    let g = newTestGame(2);
    let hydre: string;
    [g, hydre] = put(g, "p2", { ...real("Rock Hydra"), toughness: "3" });
    g = act(g, "p2", { type: "adjustCardCounter", cardId: hydre, kind: "+1/+1", delta: 3 });
    [g] = foudre(main(g), carte(hydre), 1);
    g = resolveAll(g);
    expect(g.cards[hydre]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(g.cards[hydre]!.damage ?? 0).toBe(0);
    [g] = foudre(g, carte(hydre), 1);
    g = resolveAll(g);
    expect(g.cards[hydre]!.zone).toBe("graveyard");
  });

  it("Rock Hydra : bloqueurs simultanés, 3 marqueurs ne préviennent que 3 blessures en tout", () => {
    let g = newTestGame(2);
    let hydre: string, b1: string, b2: string;
    [g, hydre] = put(g, "p1", { ...real("Rock Hydra"), toughness: "9" });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: hydre, kind: "+1/+1", delta: 3 });
    [g, b1] = put(g, "p2", creature("Ours A", 2, 2));
    [g, b2] = put(g, "p2", creature("Ours B", 2, 2), 1);
    g = attack(g, [hydre]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: hydre }, { cardId: b2, attackerId: hydre }] });
    g = toDamage(g);
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: hydre, blockers: { [b1]: 2, [b2]: 1 } });
    expect(g.cards[hydre]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(g.cards[hydre]!.damage).toBe(1);
  });

  it("Armored Transport : protégé des créatures qui le bloquent, pas d'un sort", () => {
    let g = newTestGame(2);
    let t: string, b: string;
    [g, t] = put(g, "p1", real("Armored Transport"));
    [g, b] = put(g, "p2", creature("Géant", 6, 6));
    g = attack(g, [t]);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: t }] });
    g = toDamage(g);
    expect(g.cards[t]!.zone).toBe("battlefield");
    expect(g.cards[b]!.damage).toBe(2);
  });

  it("Shield of the Avatar : X blessures en moins, X = les créatures que tu contrôles", () => {
    let g = main(newTestGame(2));
    let bouclier: string, ours: string;
    [g, bouclier] = put(g, "p2", real("Shield of the Avatar"));
    [g, ours] = put(g, "p2", creature("Ours", 2, 4), 1);
    [g] = put(g, "p2", creature("Autre", 1, 1), 2);
    g = act(g, "p2", { type: "attach", cardId: bouclier, targetId: ours });
    [g] = foudre(g, carte(ours), 1);
    expect(resolveAll(g).cards[ours]!.damage).toBe(1);
  });

  it("Caduceus : +5/+5 et la prévention seulement avec 30 PV ou plus", () => {
    let g = main(newTestGame(2));
    let caducee: string, ours: string;
    [g, caducee] = put(g, "p2", real("Caduceus, Staff of Hermes"));
    [g, ours] = put(g, "p2", creature("Ours", 2, 4), 1);
    g = act(g, "p2", { type: "attach", cardId: caducee, targetId: ours });
    expect(creatureStats(g, g.cards[ours]!)).toMatchObject({ power: 7, toughness: 9 });
    g = act(g, "p2", { type: "adjustLife", playerId: "p2", delta: -11 });
    expect(creatureStats(g, g.cards[ours]!)).toMatchObject({ power: 2, toughness: 4 });
    [g] = foudre(g, carte(ours), 1);
    expect(resolveAll(g).cards[ours]!.damage).toBe(3);
  });

  it("Armament of Nyx : ne prévient que si la créature n'est pas un enchantement", () => {
    for (const [typeLine, vie, double] of [["Creature — Bear", 40, false], ["Enchantment Creature — Bear", 36, true]] as const) {
      let g = newTestGame(2);
      let arme: string, ours: string;
      [g, ours] = put(g, "p1", creature("Ours", 2, 2, { typeLine }));
      [g, arme] = put(g, "p1", { ...real("Armament of Nyx"), typeLine: "Enchantment — Aura" }, 1);
      g = act(g, "p1", { type: "attach", cardId: arme, targetId: ours });
      expect(hasKeyword(g, g.cards[ours]!, "Double strike")).toBe(double);
      g = act(toDamage(attack(g, [ours])), "p1", { type: "nextStep", to: "main2" });
      expect(g.players.p2!.life, typeLine).toBe(vie);
    }
  });
});

describe("Prévention des blessures, lot 2 : coûts et durées", () => {
  it("Penance : la carte de la main va sur la bibliothèque, sans être défaussée ni nommée", () => {
    let g = main(newTestGame(2));
    let penance: string, autre: string;
    [g, penance] = put(g, "p1", real("Penance"));
    [g, autre] = inHand(g, "p1", creature("Carte secrète", 1, 1), 1);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: penance, index: 0 })).toContain("bibliothèque");
    const avant = g.log.length;
    g = act(g, "p1", { type: "activateAbility", cardId: penance, index: 0, discard: [autre] });
    expect(g.cardData[g.cards[g.players.p1!.zones.library[0]!]!.cardId]!.name).toBe("Carte secrète");
    expect(g.players.p1!.zones.graveyard).toHaveLength(0);
    expect(JSON.stringify(g.log.slice(avant))).not.toContain("Carte secrète");
  });

  it("Seasoned Tactician exile quatre cartes du dessus ; Necratog, la créature du dessus du cimetière", () => {
    let g = main(newTestGame(2));
    let tacticien: string, necratog: string, c1: string, c2: string, terrain: string;
    [g, tacticien] = put(g, "p1", real("Seasoned Tactician"));
    const dessus = g.players.p1!.zones.library.slice(0, 4);
    g = mana(g, "p1", "CCC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: tacticien, index: 0 }), tacticien);
    expect(dessus.map((id) => g.cards[id]!.zone)).toEqual(["exile", "exile", "exile", "exile"]);
    [g, necratog] = put(g, "p1", real("Necratog"), 1);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: necratog, index: 0 })).toContain("cimetière");
    for (const [i, c] of [creature("Première", 1, 1), creature("Seconde", 1, 1), fakeCard("Forêt", { typeLine: "Basic Land — Forest" })].entries()) {
      let id: string;
      [g, id] = inHand(g, "p1", c, 0);
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" });
      if (i === 0) c1 = id;
      else if (i === 1) c2 = id;
      else terrain = id;
    }
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: necratog, index: 0 }));
    expect([g.cards[c1!]!.zone, g.cards[c2!]!.zone, g.cards[terrain!]!.zone]).toEqual(["graveyard", "exile", "graveyard"]);
    expect(creatureStats(g, g.cards[necratog]!).power).toBe(3);
  });

  it("Angus Mackenzie : jamais à partir de l'étape de blessures de combat", () => {
    let g = newTestGame(2);
    let angus: string, a: string;
    [g, angus] = put(g, "p1", real("Angus Mackenzie"));
    [g, a] = put(g, "p1", creature("Ours", 2, 2), 1);
    g = toDamage(attack(g, [a]));
    g = mana(g, "p1", "GWU");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: angus, index: 0 })).toContain("avant l'étape de blessures");
  });

  it("Pearl Shard : l'un ou l'autre coût", () => {
    let g = main(newTestGame(2));
    let eclat: string;
    [g, eclat] = put(g, "p1", real("Pearl Shard"));
    g = mana(g, "p1", "W");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: eclat, index: 0, targets: [joueur("p1")] })).toBeTruthy();
    g = act(g, "p1", { type: "activateAbility", cardId: eclat, index: 1, targets: [joueur("p1")] });
    expect(g.cards[eclat]!.tapped).toBe(true);
  });

  it("Suppressor Skyguard : seulement si un autre adversaire de l'attaquant n'est pas attaqué, et pour ce combat", () => {
    for (const [joueurs, vie] of [[3, 40], [2, 38]] as const) {
      let g = newTestGame(joueurs);
      let a: string;
      [g, a] = put(g, "p1", creature("Ours", 2, 2));
      [g] = put(g, "p2", real("Suppressor Skyguard"));
      g = resolveAll(attack(g, [a]));
      g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
      g = act(g, "p2", { type: "declareBlockers", blocks: [] });
      g = toDamage(g);
      expect(g.players.p2!.life, `${joueurs} joueurs`).toBe(vie);
      g = act(g, "p1", { type: "nextStep", to: "main2" });
      expect(g.damagePreventions ?? []).toHaveLength(0);
    }
  });
});

describe("« Enchanted creature gets … until end of turn » : l'hôte de l'Aura", () => {
  const aura = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Enchantment — Aura", manaCost: "{R}", colors: ["R"], oracleText });

  it("Firebreathing : +1/+0 à la créature enchantée, jusqu'à la fin du tour", () => {
    let g = main(newTestGame(2));
    let souffle: string, ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g, souffle] = put(g, "p1", aura("Firebreathing", "Enchant creature\n{R}: Enchanted creature gets +1/+0 until end of turn."), 1);
    g = act(g, "p1", { type: "attach", cardId: souffle, targetId: ours });
    g = mana(g, "p1", "R");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: souffle, index: 0 }));
    expect(creatureStats(g, g.cards[ours]!)).toMatchObject({ power: 3, toughness: 2 });
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[ours]!).power).toBe(2);
  });

  it("Briar Shield : sacrifiée pour le coût, elle vise encore la créature qu'elle enchantait (608.2h)", () => {
    let g = main(newTestGame(2));
    let bouclier: string, ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g, bouclier] = put(g, "p1", aura("Briar Shield", "Enchant creature\nEnchanted creature gets +1/+1.\nSacrifice this Aura: Enchanted creature gets +3/+3 until end of turn."), 1);
    g = act(g, "p1", { type: "attach", cardId: bouclier, targetId: ours });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: bouclier, index: 0 }));
    expect(g.cards[bouclier]!.zone).toBe("graveyard");
    expect(creatureStats(g, g.cards[ours]!)).toMatchObject({ power: 5, toughness: 5 });
  });

  it("Demonspine Whip : +X/+0 à la créature équipée", () => {
    let g = main(newTestGame(2));
    let fouet: string, ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g, fouet] = put(g, "p1", fakeCard("Demonspine Whip", { typeLine: "Artifact — Equipment", oracleText: "{X}: Equipped creature gets +X/+0 until end of turn.\nEquip {1}" }), 1);
    g = act(g, "p1", { type: "attach", cardId: fouet, targetId: ours });
    g = mana(g, "p1", "CCC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: fouet, index: 0, x: 3 }));
    expect(creatureStats(g, g.cards[ours]!).power).toBe(5);
  });
});
