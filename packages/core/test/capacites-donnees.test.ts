// Capacités données entre guillemets (613.1f, couche 6) : « Enchanted creature has "{T}: Draw a card." »,
// « Enchanted land has "{T}: …" », « All Slivers have "…" », « Equipped creature gets +1/+1 and has "Whenever this creature attacks, …" ».
// La capacité appartient au permanent qui la reçoit : c'est son contrôleur qui l'active ou qui la voit se déclencher.
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { grantedAbilityTexts } from "../src/layers.js";
import { applyAction } from "./preparation.js";
import { abilitiesOfCard } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): void {
  expect(applyAction(g, { actorId, action }).ok).toBe(false);
}

/** Textes Oracle exacts (Scryfall). */
const ORACLE: Record<string, { typeLine: string; oracleText: string }> = {
  "Ocular Halo": { typeLine: "Enchantment — Aura", oracleText: 'Enchant creature\nEnchanted creature has "{T}: Draw a card."\n{W}: Enchanted creature gains vigilance until end of turn.' },
  "Squirrel Nest": { typeLine: "Enchantment — Aura", oracleText: 'Enchant land\nEnchanted land has "{T}: Create a 1/1 green Squirrel creature token."' },
  "Telekinetic Sliver": { typeLine: "Creature — Sliver", oracleText: 'All Slivers have "{T}: Tap target permanent."' },
  "Diamond Pick-Axe": {
    typeLine: "Artifact — Equipment",
    oracleText: 'Indestructible (Effects that say "destroy" don\'t destroy this Equipment.)\nEquipped creature gets +1/+1 and has "Whenever this creature attacks, create a Treasure token." (It\'s an artifact with "{T}, Sacrifice this token: Add one mana of any color.")\nEquip {2}',
  },
  "Commanding Presence": { typeLine: "Enchantment — Aura", oracleText: 'Enchant creature\nEnchanted creature gets +2/+2 and has first strike and "Whenever this creature deals combat damage to a player, create a 1/1 white Human Soldier creature token."' },
  "Archery Training": {
    typeLine: "Enchantment — Aura",
    oracleText: 'Enchant creature\nAt the beginning of your upkeep, you may put an arrow counter on this Aura.\nEnchanted creature has "{T}: This creature deals X damage to target attacking or blocking creature, where X is the number of arrow counters on Archery Training."',
  },
  "Ghostly Touch": { typeLine: "Enchantment — Aura", oracleText: 'Enchant creature\nEnchanted creature has "Whenever this creature attacks, you may tap or untap target permanent."' },
};

function real(name: string): CardData {
  const c = ORACLE[name]!;
  return fakeCard(name, { ...c, ...(/\bCreature\b/.test(c.typeLine) ? { power: "1", toughness: "1" } : {}) });
}

/** Pose une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function attach(g: GameState, source: string, host: string): GameState {
  g = structuredClone(g);
  g.cards[source]!.attachedTo = host;
  return g;
}

function resolveAll(g: GameState, max = 50): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const BEAR = fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
const grantedIndex = (g: GameState, id: string) => abilitiesOfCard(g, g.cards[id]!).activated.length - 1;

describe("Capacités données entre guillemets : lecture", () => {
  it("les cartes dont la capacité donnée est lue sont entièrement gérées", () => {
    for (const name of ["Ocular Halo", "Squirrel Nest", "Telekinetic Sliver", "Diamond Pick-Axe", "Commanding Presence"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("une capacité donnée non lue, ou qui nomme la source, laisse la ligne non gérée", () => {
    // (Ghostly Touch, « you may tap or untap target permanent », est désormais lue : exemple inventé à la place.)
    expect(cardSupport({ ...real("Ghostly Touch"), oracleText: 'Enchant creature\nEnchanted creature has "Whenever this creature attacks, frobnicate target permanent."' }).level).toBe("partial");
    // « arrow counters on Archery Training » : depuis la créature, le nom de l'Aura ne peut pas désigner la créature.
    expect(cardSupport(real("Archery Training")).unknown).toHaveLength(1);
  });
});

describe("Capacités données entre guillemets : en jeu", () => {
  it("Ocular Halo : la capacité « {T}: Draw a card. » est celle de la créature enchantée, activée par son contrôleur et non par celui de l'Aura", () => {
    let g = toMain(newTestGame(2));
    let halo: string, halo2: string, bear: string, foe: string;
    [g, bear] = put(g, "p1", BEAR);
    [g, foe] = put(g, "p2", BEAR);
    [g, halo] = put(g, "p2", real("Ocular Halo"));
    [g, halo2] = put(g, "p1", real("Ocular Halo"));
    g = attach(attach(g, halo, bear), halo2, foe);
    expect(grantedAbilityTexts(g, g.cards[bear]!)).toEqual(["{T}: Draw a card."]);
    // p1 contrôle l'Aura posée sur la créature de p2, pas la créature : il ne peut pas activer sa capacité.
    refuse(g, "p1", { type: "activateAbility", cardId: foe, index: grantedIndex(g, foe) });
    const before = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: bear, index: grantedIndex(g, bear) }));
    expect(g.cards[bear]!.tapped).toBe(true);
    expect(g.players.p1!.zones.hand.length).toBe(before + 1);
  });

  it("Squirrel Nest : le terrain enchanté crée un Écureuil en s'engageant ; l'Aura partie, la capacité disparaît", () => {
    let g = toMain(newTestGame(2));
    let nest: string, land: string;
    [g, land] = put(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }));
    [g, nest] = put(g, "p1", real("Squirrel Nest"));
    g = attach(g, nest, land);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: land, index: grantedIndex(g, land) }));
    const squirrels = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]!.typeLine.includes("Squirrel"));
    expect(squirrels).toHaveLength(1);
    expect(creatureStats(g, g.cards[squirrels[0]!]!)).toEqual({ power: 1, toughness: 1 });
    g = act(g, "p1", { type: "moveCard", cardId: nest, to: "graveyard", force: true });
    expect(grantedAbilityTexts(g, g.cards[land]!)).toEqual([]);
  });

  it("Telekinetic Sliver : chaque Slime a « {T}: Tap target permanent. », pas les autres créatures", () => {
    let g = toMain(newTestGame(2));
    let sliver: string, bear: string, foe: string;
    [g, sliver] = put(g, "p1", real("Telekinetic Sliver"));
    [g, bear] = put(g, "p1", BEAR);
    [g, foe] = put(g, "p2", BEAR);
    expect(grantedAbilityTexts(g, g.cards[sliver]!)).toEqual(["{T}: Tap target permanent."]);
    expect(grantedAbilityTexts(g, g.cards[bear]!)).toEqual([]);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: sliver, index: grantedIndex(g, sliver), targets: [{ kind: "card", id: foe }] }));
    expect(g.cards[foe]!.tapped).toBe(true);
  });

  it("Diamond Pick-Axe : la créature équipée a +1/+1 et crée un Trésor quand elle attaque", () => {
    let g = toMain(newTestGame(2));
    let axe: string, bear: string;
    [g, bear] = put(g, "p1", BEAR);
    [g, axe] = put(g, "p1", real("Diamond Pick-Axe"));
    g = attach(g, axe, bear);
    expect(creatureStats(g, g.cards[bear]!)).toEqual({ power: 3, toughness: 3 });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] }));
    const treasures = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]!.name === "Treasure");
    expect(treasures).toHaveLength(1);
  });

  it("Commanding Presence : +2/+2, l'initiative et la capacité déclenchée donnée", () => {
    let g = toMain(newTestGame(2));
    let aura: string, bear: string;
    [g, bear] = put(g, "p1", BEAR);
    [g, aura] = put(g, "p1", real("Commanding Presence"));
    g = attach(g, aura, bear);
    expect(creatureStats(g, g.cards[bear]!)).toEqual({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[bear]!, "First strike")).toBe(true);
    expect(grantedAbilityTexts(g, g.cards[bear]!)).toEqual(["Whenever ~ deals combat damage to a player, create a 1/1 white Human Soldier creature token."]);
  });
});
