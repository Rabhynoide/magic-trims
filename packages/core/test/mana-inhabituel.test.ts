import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { cardSupport } from "../src/index.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";
import { act, attackWith, mana, put, settle, toMain } from "./ahoy-aide.js";

/** Capacités de mana inhabituelles (#68) : restrictions (106.6), destinataire, remplacements (106.12b), coûts et dépense (609.4b). */

const permanent = (name: string, typeLine: string, oracleText: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine, oracleText, manaCost: "", manaValue: 0, ...(/\bCreature\b/.test(typeLine) ? { power: "2", toughness: "4" } : {}), ...extra });
const FORET = permanent("Forest", "Basic Land — Forest", "({T}: Add {G}.)");
const total = (g: GameState, p = "p1") => Object.values(g.players[p]!.manaPool).reduce((a, b) => a + b, 0);
const refus = (g: GameState, p: string, action: GameAction) => {
  const r = applyAction(g, { actorId: p, action });
  return r.ok ? null : r.error;
};
/** Remplace la n-ième carte de la main par cette carte. */
function enMain(g: GameState, p: string, carte: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...carte, id: g.cards[id]!.cardId };
  return [g, id];
}
const debut = (n = 2) => toMain(newTestGame(n));

describe("Dépense du mana", () => {
  it("Crypt Rats : X se paie seulement avec du mana noir", () => {
    let [g, rats] = put(debut(), "p1", permanent("Crypt Rats", "Creature — Rat", "{X}: This creature deals X damage to each creature and each player. Spend only black mana on X."));
    g = mana(g, "p1", "RBB");
    expect(refus(g, "p1", { type: "activateAbility", cardId: rats, index: 0, x: 3 })).toMatch(/Pas assez de mana/);
    g = act(g, "p1", { type: "activateAbility", cardId: rats, index: 0, x: 2 });
    expect(g.players.p1!.manaPool).toMatchObject({ R: 1, B: 0 });
    const vie = g.players.p2!.life;
    expect(settle(g).players.p2!.life).toBe(vie - 2);
  });

  it("Chromatic Orrery : tout mana paie toute couleur ; Oath of Nissa : seulement un planeswalker", () => {
    const sort = fakeCard("Sort bleu", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "{U}{U}", manaValue: 2, colors: ["U"] });
    let [g, id] = enMain(debut(), "p1", sort);
    g = mana(g, "p1", "CC");
    expect(refus(g, "p1", { type: "castSpell", cardId: id })).toMatch(/Pas assez de mana/);
    const [orrery] = put(g, "p1", permanent("Chromatic Orrery", "Legendary Artifact", "You may spend mana as though it were mana of any color.\n{T}: Add {C}{C}{C}{C}{C}."), 1);
    expect(total(act(orrery, "p1", { type: "castSpell", cardId: id }))).toBe(0);
    const [oath] = put(g, "p1", permanent("Oath of Nissa", "Legendary Enchantment", "You may spend mana as though it were mana of any color to cast planeswalker spells."), 1);
    expect(refus(oath, "p1", { type: "castSpell", cardId: id })).toMatch(/Pas assez de mana/);
  });

  it("Sunglasses of Urza : le mana blanc paie le rouge, pas le bleu", () => {
    const lunettes = permanent("Sunglasses of Urza", "Artifact", "You may spend white mana as though it were red mana.");
    for (const [cout, ok] of [["{R}", true], ["{U}", false]] as const) {
      let [g, id] = enMain(debut(), "p1", fakeCard("Sort", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: cout, manaValue: 1 }));
      [g] = put(g, "p1", lunettes, 1);
      g = mana(g, "p1", "W");
      expect(refus(g, "p1", { type: "castSpell", cardId: id }) === null).toBe(ok);
    }
  });

  it("Cryptic Trilobite : ce mana ne lance pas de sort, mais active une capacité", () => {
    let [g, tri] = put(debut(), "p1", permanent("Cryptic Trilobite", "Creature — Trilobite", "Remove a +1/+1 counter from this creature: Add {C}{C}. Spend this mana only to activate abilities.\n{2}: You gain 1 life."));
    g = structuredClone(g);
    g.cards[tri]!.counters["+1/+1"] = 1;
    let sort: string;
    [g, sort] = enMain(g, "p1", fakeCard("Sort", { typeLine: "Artifact", oracleText: "", manaCost: "{2}", manaValue: 2 }));
    g = act(g, "p1", { type: "activateAbility", cardId: tri, index: 0 });
    expect(g.players.p1!.restrictedMana).toHaveLength(2);
    expect(refus(g, "p1", { type: "castSpell", cardId: sort })).toMatch(/Pas assez de mana/);
    g = act(g, "p1", { type: "activateAbility", cardId: tri, index: 1 });
    expect(g.players.p1!.restrictedMana ?? []).toHaveLength(0);
  });

  it("Nix : contrecarre seulement un sort lancé sans dépenser de mana", () => {
    const nix = fakeCard("Nix", { typeLine: "Instant", oracleText: "Counter target spell if no mana was spent to cast it.", manaCost: "", manaValue: 0 });
    for (const [cout, contrecarre] of [["{0}", true], ["{1}", false]] as const) {
      let [g, sort] = enMain(debut(), "p1", fakeCard("Sort", { typeLine: "Instant", oracleText: "You gain 5 life.", manaCost: cout, manaValue: 0 }));
      let id: string;
      [g, id] = enMain(g, "p2", nix);
      g = mana(g, "p1", cout === "{1}" ? "C" : "");
      const vie = g.players.p1!.life;
      g = act(g, "p1", { type: "castSpell", cardId: sort });
      g = act(g, "p1", { type: "passPriority" });
      g = settle(act(g, "p2", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: sort }] }));
      expect(g.players.p1!.life).toBe(vie + (contrecarre ? 0 : 5));
    }
  });
});

describe("Qui reçoit le mana, et jusqu'à quand", () => {
  it("Victory Chimes : le joueur choisi reçoit le mana", () => {
    let [g, id] = put(debut(), "p1", permanent("Victory Chimes", "Artifact", "{T}: A player of your choice adds {C}."));
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    g = act(g, "p1", { type: "chooseReplacement", optionId: g.replacementChoice!.options.find((o) => /p2|Joueur 2|2/.test(`${o.id} ${o.label}`))!.id });
    expect(g.players.p2!.manaPool.C).toBe(1);
    expect(total(g)).toBe(0);
  });

  it("Yurlok : chaque joueur ajoute {B}{R}{G} et perd autant de points de vie que de mana non dépensé", () => {
    let [g, id] = put(debut(), "p1", permanent("Yurlok of Scorch Thrash", "Legendary Creature — Lizard Shaman", "Vigilance\nA player losing unspent mana causes that player to lose that much life.\n{1}, {T}: Each player adds {B}{R}{G}."));
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    expect([total(g, "p1"), total(g, "p2")]).toEqual([3, 3]);
    const vies = [g.players.p1!.life, g.players.p2!.life];
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    expect([g.players.p1!.life, g.players.p2!.life]).toEqual([vies[0]! - 3, vies[1]! - 3]);
  });

  it("Conduit of Storms : le mana arrive à la phase principale suivante de ce tour", () => {
    let [g, id] = put(debut(), "p1", permanent("Conduit of Storms", "Creature — Werewolf Horror", "Whenever this creature attacks, add {R} at the beginning of your next main phase this turn."));
    g = settle(attackWith(g, "p1", [id], "p2"));
    expect(total(g)).toBe(0);
    g = settle(act(g, "p1", { type: "nextStep", to: "main2" }));
    expect(g.players.p1!.manaPool.R).toBe(1);
    expect(g.delayedTriggers ?? []).toHaveLength(0);
  });
});

describe("Mana remplacé ou augmenté", () => {
  it("Contamination : tout terrain engagé produit {B}, quelle que soit la quantité", () => {
    let [g, foret] = put(debut(), "p1", permanent("Bois", "Land", "{T}: Add {G}{G}."));
    [g] = put(g, "p2", permanent("Contamination", "Enchantment", "If a land is tapped for mana, it produces {B} instead of any other type and amount."));
    g = act(g, "p1", { type: "tapForMana", cardId: foret });
    expect(g.players.p1!.manaPool).toMatchObject({ B: 1, G: 0 });
  });

  it("Naked Singularity : chaque type de base produit la couleur dite", () => {
    let [g, foret] = put(debut(), "p1", FORET);
    [g] = put(g, "p2", permanent("Naked Singularity", "Artifact", "If tapped for mana, Plains produce {R}, Islands produce {G}, Swamps produce {W}, Mountains produce {U}, and Forests produce {B} instead of any other type."));
    g = act(g, "p1", { type: "tapForMana", cardId: foret });
    expect(g.players.p1!.manaPool).toMatchObject({ B: 1, G: 0 });
  });

  it("Groundchuck & Dirtbag : {G} en plus pour chaque terrain engagé par son contrôleur seulement", () => {
    let [g, a] = put(debut(), "p1", FORET);
    let b: string;
    [g, b] = put(g, "p2", FORET);
    [g] = put(g, "p1", permanent("Groundchuck & Dirtbag", "Legendary Creature — Ox Mole Mutant", "Trample\nWhenever you tap a land for mana, add {G}."));
    g = act(g, "p1", { type: "tapForMana", cardId: a });
    g = act(g, "p2", { type: "tapForMana", cardId: b });
    expect([g.players.p1!.manaPool.G, g.players.p2!.manaPool.G]).toEqual([2, 1]);
  });

  it("Divergent Growth : les terrains gagnent une capacité de mana jusqu'à la fin du tour", () => {
    let [g, foret] = put(debut(), "p1", FORET);
    let sort: string;
    [g, sort] = enMain(g, "p1", fakeCard("Divergent Growth", { typeLine: "Instant", oracleText: 'Until end of turn, lands you control gain "{T}: Add one mana of any color."', manaCost: "", manaValue: 0 }));
    expect(refus(g, "p1", { type: "tapForMana", cardId: foret, choice: 1 })).not.toBeNull();
    g = settle(act(g, "p1", { type: "castSpell", cardId: sort }));
    g = act(g, "p1", { type: "tapForMana", cardId: foret, choice: 1 });
    expect(total(g)).toBe(1);
  });
});

describe("Coûts", () => {
  it("Millikin : la carte est meulée en payant, sans passer par la pile", () => {
    let [g, id] = put(debut(), "p1", permanent("Millikin", "Artifact Creature — Construct", "{T}, Mill a card: Add {C}."));
    const [biblio, cimetiere] = [g.players.p1!.zones.library.length, g.players.p1!.zones.graveyard.length];
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.manaPool.C).toBe(1);
    expect([g.players.p1!.zones.library.length, g.players.p1!.zones.graveyard.length]).toEqual([biblio - 1, cimetiere + 1]);
    // 118.3 : bibliothèque vide, le coût ne peut pas être payé.
    let [vide, autre] = put(debut(), "p1", permanent("Millikin", "Artifact Creature — Construct", "{T}, Mill a card: Add {C}."));
    vide = structuredClone(vide);
    vide.players.p1!.zones.library = [];
    expect(refus(vide, "p1", { type: "activateAbility", cardId: autre, index: 0 })).not.toBeNull();
  });

  it("Cadaverous Bloom : la carte de la main est exilée, pas défaussée", () => {
    let [g, id] = put(debut(), "p1", permanent("Cadaverous Bloom", "Enchantment", "Exile a card from your hand: Add {B}{B} or {G}{G}."));
    const carte = g.players.p1!.zones.hand[0]!;
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0, discard: [carte] });
    expect(g.cards[carte]!.zone).toBe("exile");
    expect(refus(g, "p1", { type: "chooseMana", mana: ["B", "G"] })).toMatch(/même couleur/);
    g = act(g, "p1", { type: "chooseMana", mana: ["G", "G"] });
    expect(g.players.p1!.manaPool.G).toBe(2);
  });
});

describe("Autres phrases du lot", () => {
  it("Harsh Mentor : blesse pour une capacité de créature, pas pour une capacité de mana", () => {
    let [g] = put(debut(), "p2", permanent("Harsh Mentor", "Creature — Human Cleric", "Whenever an opponent activates an ability of an artifact, creature, or land on the battlefield, if it isn't a mana ability, this creature deals 2 damage to that player."));
    let id: string;
    [g, id] = put(g, "p1", permanent("Source", "Creature — Elf", "{1}: Add {G}.\n{0}: This creature gets +1/+0 until end of turn."));
    g = mana(g, "p1", "C");
    const vie = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: id, index: 0 }));
    expect(g.players.p1!.life).toBe(vie);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: id, index: 1 }));
    expect(g.players.p1!.life).toBe(vie - 2);
  });

  it("Genesis Effect : le jeton Planète est un terrain engagé qui a sa capacité de mana", () => {
    let [g, sort] = enMain(debut(), "p1", fakeCard("Planète", { typeLine: "Instant", oracleText: 'Create a tapped Planet land token named New Planet with "{T}: Add one mana of any color."', manaCost: "", manaValue: 0 }));
    g = settle(act(g, "p1", { type: "castSpell", cardId: sort }));
    const jeton = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => c.isToken)!;
    expect(jeton.tapped).toBe(true);
    expect(g.cardData[jeton.cardId]).toMatchObject({ name: "New Planet", typeLine: "Token Land — Planet" });
    g = structuredClone(g);
    g.cards[jeton.instanceId]!.tapped = false;
    g = act(g, "p1", { type: "tapForMana", cardId: jeton.instanceId, choice: 3 });
    expect(total(g)).toBe(1);
  });

  it("Misfortune Teller : « Otherwise » = ni créature, ni terrain", () => {
    const texte = "Exile target card from a graveyard. If it was a creature card, you gain 1 life. If it was a land card, you gain 2 life. Otherwise, you gain 5 life.";
    for (const [type, gain] of [["Creature — Elf", 1], ["Basic Land — Forest", 2], ["Artifact", 5]] as const) {
      let [g, sort] = enMain(debut(), "p1", fakeCard("Sort", { typeLine: "Sorcery", oracleText: texte, manaCost: "", manaValue: 0 }));
      let morte: string;
      [g, morte] = enMain(g, "p1", permanent("Carte", type, ""), 1);
      g = act(g, "p1", { type: "moveCard", cardId: morte, to: "graveyard", force: true } as GameAction);
      const vie = g.players.p1!.life;
      g = settle(act(g, "p1", { type: "castSpell", cardId: sort, targets: [{ kind: "card", id: morte }] }));
      expect(g.players.p1!.life - vie).toBe(gain);
    }
  });

  it("Neheb, Dreadhorde Champion : autant de {R} que de cartes défaussées, gardé jusqu'à la fin du tour", () => {
    let [g, id] = put(debut(), "p1", permanent("Neheb, Dreadhorde Champion", "Legendary Creature — Zombie", "Whenever Neheb deals combat damage to a player or planeswalker, you may discard any number of cards. If you do, draw that many cards and add that much {R}. Until end of turn, you don't lose this mana as steps and phases end.", { power: "5" }));
    g = attackWith(g, "p1", [id], "p2");
    g = advanceUntil(g, (s) => s.stack.some((x) => s.cards[x]!.ability));
    for (let i = 0; i < 10 && g.stack.length > 0; i++) {
      const attente = g.stack.map((x) => g.cards[x]!).find((c) => c.ability?.awaitingDecision || c.cardChoice);
      if (attente?.cardChoice) g = act(g, "p1", { type: "chooseCards", cardId: attente.instanceId, cardIds: g.players.p1!.zones.hand.slice(0, 2) });
      else if (attente) g = act(g, "p1", { type: "decideOptional", cardId: attente.instanceId, accept: true });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.players.p1!.manaPool.R).toBe(2);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.players.p1!.manaPool.R).toBe(2);
  });

  it("Leyline Immersion : la garde et la capacité entre guillemets sont toutes deux données", () => {
    const aura = permanent("Leyline Immersion", "Enchantment — Aura", 'Enchant legendary creature\nEnchanted creature has ward {2} and "{T}: Add five mana in any combination of colors. Spend this mana only to cast spells."');
    expect(cardSupport(aura).level).toBe("full");
    let [g, ours] = put(debut(), "p1", permanent("Ours", "Legendary Creature — Bear", ""));
    let id: string;
    [g, id] = put(g, "p1", aura);
    g = structuredClone(g);
    g.cards[id]!.attachedTo = ours;
    let trait: string;
    [g, trait] = enMain(g, "p2", fakeCard("Trait", { typeLine: "Instant", oracleText: "Trait deals 3 damage to target creature.", manaCost: "", manaValue: 0 }));
    let rien: string;
    [g, rien] = enMain(g, "p1", fakeCard("Rien", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "", manaValue: 0 }));
    g = act(g, "p1", { type: "castSpell", cardId: rien });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: trait, targets: [{ kind: "card", id: ours }] });
    expect(g.stack.some((x) => g.cards[x]!.ability?.controllerId === "p1" || g.cards[x]!.ability?.sourceId === ours)).toBe(true);
  });
});
