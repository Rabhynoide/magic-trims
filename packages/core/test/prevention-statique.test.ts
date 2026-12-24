import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 615 : préventions statiques avec leur suite (615.5, 615.12, 615.13), « of the chosen color », et 616.1f (un effet à la fois avec une redirection).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, extra: Record<string, unknown> = {}): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  Object.assign(g.cards[id]!, extra);
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
/** Passe la priorité jusqu'à ce que la pile soit vide ou qu'une question soit posée. */
function settle(g: GameState): GameState {
  for (let i = 0; i < 60 && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) {
    if (g.stack.some((id) => g.cards[id]!.cardChoice)) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const real = (name: string, typeLine: string, manaCost: string, oracleText: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine, manaCost, oracleText, colors: ["W"], manaValue: 1, ...extra });
const creature = (name: string, power = "2", toughness = "2", colors = ["G"]) => fakeCard(name, { typeLine: "Creature — Bear", power, toughness, colors });
const shockOf = (n: number, extra = "") => fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", oracleText: `Shock deals ${n} damage to any target.${extra}`, colors: ["R"], manaValue: 1 });
function shock(g: GameState, target: { kind: "card" | "player"; id: string }, n = 2, extra = ""): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", shockOf(n, extra));
  g = mana(g, "p1", "R");
  g = act(g, "p1", { type: "castSpell", cardId: id, targets: [target] });
  return settle(g);
}
const player = (id: string) => ({ kind: "player" as const, id });
const card = (id: string) => ({ kind: "card" as const, id });
const life = (g: GameState, p = "p2") => g.players[p]!.life;

const HYDRA = real("Phyrexian Hydra", "Creature — Phyrexian Hydra", "{3}{G}{G}", "Infect\nIf damage would be dealt to this creature, prevent that damage. Put a -1/-1 counter on this creature for each 1 damage prevented this way.", { power: "7", toughness: "7" });
const SWANS = real("Swans of Bryn Argoll", "Creature — Bird Spirit", "{2}{W/U}{W/U}", "Flying\nIf a source would deal damage to this creature, prevent that damage. The source's controller draws cards equal to the damage prevented this way.", { power: "4", toughness: "3" });
const HOSTILITY = real("Hostility", "Creature — Elemental Incarnation", "{3}{R}{R}{R}", "Haste\nIf a spell you control would deal damage to an opponent, prevent that damage. Create a 3/1 red Elemental Shaman creature token with haste for each 1 damage prevented this way.\nWhen Hostility is put into a graveyard from anywhere, shuffle it into its owner's library.", { power: "6", toughness: "6" });
const VIGOR = real("Vigor", "Creature — Elemental Incarnation", "{3}{G}{G}{G}", "Trample\nIf damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.\nWhen Vigor is put into a graveyard from anywhere, shuffle it into its owner's library.", { power: "6", toughness: "6" });
const CONJURANT = real("Ugin's Conjurant", "Creature — Spirit Monk", "{X}", "This creature enters with X +1/+1 counters on it.\nIf damage would be dealt to this creature while it has a +1/+1 counter on it, prevent that damage and remove that many +1/+1 counters from this creature.", { power: "0", toughness: "1" });
const VINDICATOR = real("Phyrexian Vindicator", "Creature — Phyrexian Horror", "{W}{W}{W}{W}", "If damage would be dealt to this creature, prevent that damage. When damage is prevented this way, this creature deals that much damage to any other target.", { power: "5", toughness: "5" });
const SPHERE = real("Sphere of Law", "Enchantment", "{3}{W}", "If a red source would deal damage to you, prevent 2 of that damage.");
const SUFFERING = real("Angel of Suffering", "Creature — Nightmare Angel", "{3}{B}{B}", "Flying\nIf damage would be dealt to you, prevent that damage and mill twice that many cards.", { power: "5", toughness: "3" });
const LICHENTHROPE = real("Lichenthrope", "Creature — Plant Fungus", "{3}{G}{G}", "If damage would be dealt to this creature, put that many -1/-1 counters on it instead.\nAt the beginning of your upkeep, remove a -1/-1 counter from this creature.", { power: "5", toughness: "5" });
const WARD = real("Prismatic Ward", "Enchantment — Aura", "{1}{W}", "Enchant creature\nAs this Aura enters, choose a color.\nPrevent all damage that would be dealt to enchanted creature by sources of the chosen color.");
const STORY = real("Story Circle", "Enchantment", "{1}{W}{W}", "As this enchantment enters, choose a color.\n{W}: The next time a source of your choice of the chosen color would deal damage to you this turn, prevent that damage.");
const JUDGMENT = real("Harsh Judgment", "Enchantment", "{2}{W}{W}", "As this enchantment enters, choose a color.\nIf an instant or sorcery spell of the chosen color would deal damage to you, it deals that damage to its controller instead.");
const RESISTANCE = real("Spirit of Resistance", "Enchantment", "{2}{W}", "As long as you control a permanent of each color, prevent all damage that would be dealt to you.");
const RAZORBACK = real("Woolly Razorback", "Creature — Boar Beast", "{2}{W}{W}", "This creature enters with three ice counters on it.\nAs long as this creature has an ice counter on it, prevent all combat damage it would deal and it has defender.\nWhenever this creature blocks, remove an ice counter from it.", { power: "7", toughness: "7" });
const FORWARD = real("New Way Forward", "Instant", "{2}{U}{R}{W}", "The next time a source of your choice would deal damage to you this turn, prevent that damage. When damage is prevented this way, New Way Forward deals that much damage to that source's controller and you draw that many cards.");
const MINISTRATION = real("Samite Ministration", "Instant", "{1}{W}", "Prevent all damage that would be dealt to you this turn by a source of your choice. Whenever damage from a black or red source is prevented this way this turn, you gain that much life.");
const HYMN = real("Serra's Hymn", "Enchantment", "{W}", "At the beginning of your upkeep, you may put a verse counter on this enchantment.\nSacrifice this enchantment: Prevent the next X damage that would be dealt this turn to any number of targets, divided as you choose, where X is the number of verse counters on this enchantment.");
const PARIAH = real("Pariah", "Enchantment — Aura", "{2}{W}", "Enchant creature\nAll damage that would be dealt to you is dealt to enchanted creature instead.");
const FURNACE = real("Furnace of Rath", "Enchantment", "{1}{R}{R}{R}", "If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.", { colors: ["R"] });

describe("Préventions statiques avec suite (615)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [HYDRA, SWANS, HOSTILITY, VIGOR, CONJURANT, VINDICATOR, SPHERE, SUFFERING, LICHENTHROPE, WARD, STORY, JUDGMENT, RESISTANCE, RAZORBACK, FORWARD, MINISTRATION, HYMN]) {
      expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  it("Phyrexian Hydra : un marqueur -1/-1 par blessure prévenue ; aucun si elles ne peuvent pas être prévenues (615.12)", () => {
    let [g, hydra] = put(newTestGame(2), "p2", HYDRA);
    g = shock(g, card(hydra), 3);
    expect(g.cards[hydra]!.damage ?? 0).toBe(0);
    expect(g.cards[hydra]!.counters["-1/-1"]).toBe(3);
    g = shock(g, card(hydra), 2, " The damage can't be prevented.");
    expect(g.cards[hydra]!.damage).toBe(2);
    expect(g.cards[hydra]!.counters["-1/-1"]).toBe(3);
  });

  it("Swans of Bryn Argoll : le contrôleur de la source pioche", () => {
    let [g, swans] = put(newTestGame(2), "p2", SWANS);
    const library = g.players.p1!.zones.library.length;
    const other = g.players.p2!.zones.library.length;
    g = shock(g, card(swans), 3);
    expect(g.cards[swans]!.damage ?? 0).toBe(0);
    expect(g.players.p1!.zones.library.length).toBe(library - 3);
    expect(g.players.p2!.zones.library.length).toBe(other);
  });

  it("Hostility : un sort contre un adversaire crée des jetons, pas de blessure ; un sort contre soi blesse", () => {
    let [g] = put(newTestGame(2), "p1", HOSTILITY);
    const before = life(g);
    g = shock(g, player("p2"), 2);
    expect(life(g)).toBe(before);
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens).toHaveLength(2);
    const mine = life(g, "p1");
    g = shock(g, player("p1"), 2);
    expect(life(g, "p1")).toBe(mine - 2);
  });

  it("Vigor : la créature touchée grandit, Vigor lui-même n'est pas protégé", () => {
    let g = newTestGame(2);
    let vigor: string, bear: string;
    [g, vigor] = put(g, "p2", VIGOR);
    [g, bear] = put(g, "p2", creature("Ours"));
    g = shock(g, card(bear), 3);
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(3);
    g = shock(g, card(vigor), 2);
    expect(g.cards[vigor]!.damage).toBe(2);
  });

  it("Ugin's Conjurant : retire les marqueurs, même si les blessures ne peuvent pas être prévenues (615.12) ; sans marqueur, plus de prévention", () => {
    let [g, monk] = put(newTestGame(2), "p2", { ...CONJURANT, toughness: "9" }, { counters: { "+1/+1": 5 } });
    g = shock(g, card(monk), 2);
    expect(g.cards[monk]!.counters["+1/+1"]).toBe(3);
    expect(g.cards[monk]!.damage ?? 0).toBe(0);
    g = shock(g, card(monk), 1, " The damage can't be prevented.");
    expect(g.cards[monk]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[monk]!.damage).toBe(1);
    g = shock(g, card(monk), 4);
    expect(g.cards[monk]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(g.cards[monk]!.damage).toBe(1);
    g = shock(g, card(monk), 2);
    expect(g.cards[monk]!.damage).toBe(3);
  });

  it("Phyrexian Vindicator : capacité déclenchée sur la pile, avec sa cible (615.13)", () => {
    let [g, vind] = put(newTestGame(2), "p2", VINDICATOR);
    const before = life(g, "p1");
    let id: string;
    [g, id] = inHand(g, "p1", shockOf(3));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [card(vind)] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.cards[vind]!.damage ?? 0).toBe(0);
    const trigger = g.stack.at(-1)!;
    expect(g.cards[trigger]!.controllerId).toBe("p2");
    expect(applyAction(g, { actorId: "p2", action: { type: "chooseTargets", cardId: trigger, targets: [card(vind)] } }).ok).toBe(false);
    g = act(g, "p2", { type: "chooseTargets", cardId: trigger, targets: [player("p1")] });
    g = settle(g);
    expect(life(g, "p1")).toBe(before - 3);
  });

  it("Sphere of Law : 2 blessures de moins d'une source rouge, à chaque fois", () => {
    let [g] = put(newTestGame(2), "p2", SPHERE);
    const before = life(g);
    g = shock(g, player("p2"), 3);
    g = shock(g, player("p2"), 3);
    expect(life(g)).toBe(before - 2);
  });

  it("Angel of Suffering : meule le double, en une fois", () => {
    let [g] = put(newTestGame(2), "p2", SUFFERING);
    const [before, library] = [life(g), g.players.p2!.zones.library.length];
    g = shock(g, player("p2"), 2);
    expect(life(g)).toBe(before);
    expect(g.players.p2!.zones.library.length).toBe(library - 4);
  });

  it("Lichenthrope : un remplacement (614.1a), même pour des blessures qui ne peuvent pas être prévenues", () => {
    let [g, plant] = put(newTestGame(2), "p2", LICHENTHROPE);
    g = shock(g, card(plant), 2, " The damage can't be prevented.");
    expect(g.cards[plant]!.damage ?? 0).toBe(0);
    expect(g.cards[plant]!.counters["-1/-1"]).toBe(2);
  });

  it("Prismatic Ward : seulement les sources de la couleur choisie", () => {
    for (const [color, damage] of [["R", 0], ["G", 1]] as const) {
      let g = newTestGame(2);
      let bear: string;
      [g, bear] = put(g, "p2", creature("Ours", "2", "4"));
      [g] = put(g, "p2", WARD, { attachedTo: bear, chosenType: color });
      g = shock(g, card(bear), 1);
      expect(g.cards[bear]!.damage ?? 0, color).toBe(damage);
    }
  });

  it("Story Circle : seules les sources de la couleur choisie sont proposées, la prochaine blessure est prévenue", () => {
    let g = newTestGame(2);
    let red: string, green: string, circle: string;
    [g, red] = put(g, "p2", creature("Gobelin", "2", "2", ["R"]));
    [g, green] = put(g, "p2", creature("Ours"));
    [g, circle] = put(g, "p1", STORY, { chosenType: "R" });
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "activateAbility", cardId: circle, index: 0 });
    g = settle(g);
    const pending = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    expect(g.cards[pending]!.cardChoice!.options).toContain(red);
    expect(g.cards[pending]!.cardChoice!.options).not.toContain(green);
    g = act(g, "p1", { type: "chooseCards", cardId: pending, cardIds: [red] });
    g = settle(g);
    expect(g.damagePreventions?.[0]).toMatchObject({ once: true, toPlayers: ["p1"], byChosen: { ids: [red], colors: ["R"] } });
  });

  it("Harsh Judgment : le sort de la couleur choisie blesse son contrôleur", () => {
    let [g] = put(newTestGame(2), "p2", JUDGMENT, { chosenType: "R" });
    const [a, b] = [life(g, "p1"), life(g)];
    g = shock(g, player("p2"), 2);
    expect([life(g, "p1"), life(g)]).toEqual([a - 2, b]);
    [g] = put(newTestGame(2), "p2", JUDGMENT, { chosenType: "G" });
    g = shock(g, player("p2"), 2);
    expect(life(g)).toBe(b - 2);
  });

  it("Spirit of Resistance : seulement avec les cinq couleurs parmi ses permanents", () => {
    let [g] = put(newTestGame(2), "p2", RESISTANCE);
    const before = life(g);
    g = shock(g, player("p2"), 2);
    expect(life(g)).toBe(before - 2);
    [g] = put(g, "p2", creature("Arc-en-ciel", "2", "2", ["U", "B", "R", "G"]));
    g = shock(g, player("p2"), 2);
    expect(life(g)).toBe(before - 2);
  });

  it("Serra's Hymn : X = les marqueurs couplet de l'enchantement sacrifié", () => {
    let [g, hymn] = put(newTestGame(2), "p1", HYMN, { counters: { verse: 3 } });
    const before = life(g, "p1");
    g = act(g, "p1", { type: "activateAbility", cardId: hymn, index: 0, targets: [player("p1"), player("p1"), player("p1")] });
    g = settle(g);
    expect(g.cards[hymn]!.zone).toBe("graveyard");
    expect(g.damagePreventions?.[0]).toMatchObject({ remaining: 3, toPlayers: ["p1"] });
    g = shock(g, player("p1"), 4);
    expect(life(g, "p1")).toBe(before - 1);
  });

  it("New Way Forward et Samite Ministration : la suite est une capacité déclenchée sur la pile", () => {
    for (const [spell, pool, me, them, drawn] of [[FORWARD, "UURRW", 0, -3, 3], [MINISTRATION, "WW", 3, 0, 0]] as const) {
      let g = newTestGame(2);
      let bolt: string, id: string;
      [g, bolt] = inHand(g, "p1", shockOf(3));
      g = mana(g, "p1", "R");
      const [a, b, library] = [life(g, "p1"), life(g), g.players.p2!.zones.library.length];
      g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [player("p2")] });
      g = act(g, "p1", { type: "passPriority" });
      [g, id] = inHand(g, "p2", spell);
      g = mana(g, "p2", pool);
      g = act(g, "p2", { type: "castSpell", cardId: id, targets: [] });
      g = settle(g);
      const pending = g.stack.find((x) => g.cards[x]!.cardChoice)!;
      g = act(g, "p2", { type: "chooseCards", cardId: pending, cardIds: [bolt] });
      // Le Shock se résout : tout est prévenu, la suite attend sur la pile.
      while (g.cards[bolt]!.zone === "stack") g = act(g, g.priority!.playerId, { type: "passPriority" });
      expect(g.stack, spell.name).toHaveLength(1);
      expect([life(g, "p1"), life(g)]).toEqual([a, b]);
      g = settle(g);
      expect([life(g, "p1") - a, life(g) - b], spell.name).toEqual([them, me]);
      expect(library - g.players.p2!.zones.library.length).toBe(drawn);
    }
  });
});

describe("616.1f : redirection et autres effets, un à la fois", () => {
  it("doublement d'abord, puis redirection, en gardant la prévention pour soi", () => {
    let g = newTestGame(2);
    let bear: string;
    [g, bear] = put(g, "p2", creature("Ours", "2", "9"));
    [g] = put(g, "p2", PARIAH, { attachedTo: bear });
    [g] = put(g, "p2", FURNACE);
    g.damagePreventions = [{ sourceName: "Healing Salve", controllerId: "p2", remaining: 3, toPlayers: ["p2"] }];
    const before = life(g);
    g = shock(g, player("p2"), 2);
    const options = () => g.replacementChoice!.options;
    expect(options().map((o) => o.label).join(" | ")).toMatch(/Pariah.*Furnace.*Healing Salve/);
    const pick = (re: RegExp) => (g = act(g, "p2", { type: "chooseReplacement", optionId: options().find((o) => re.test(o.label))!.id }));
    pick(/Furnace/);
    // Le choix recommence : la redirection et la prévention restent proposées, plus le doublement (614.5).
    expect(options().map((o) => o.label).join(" | ")).toMatch(/^Pariah[^|]*\| Healing Salve[^|]*$/);
    pick(/Pariah/);
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[bear]!.damage).toBe(4);
    expect(g.damagePreventions?.[0]?.remaining).toBe(3);
    expect(life(g)).toBe(before);
  });
});

describe("Force Bubble : remplacement et capacité d'état", () => {
  const BUBBLE = real("Force Bubble", "Enchantment", "{2}{W}{W}", "If damage would be dealt to you, put that many depletion counters on this enchantment instead.\nWhen there are four or more depletion counters on this enchantment, sacrifice it.\nAt the beginning of each end step, remove all depletion counters from this enchantment.");
  it("les blessures deviennent des marqueurs ; à quatre, elle est sacrifiée", () => {
    expect(cardSupport(BUBBLE)).toMatchObject({ level: "full", unknown: [] });
    let [g, bubble] = put(newTestGame(2), "p2", BUBBLE);
    const before = life(g);
    g = shock(g, player("p2"), 3);
    expect(g.cards[bubble]!.counters.depletion).toBe(3);
    expect(g.cards[bubble]!.zone).toBe("battlefield");
    g = settle(shock(g, player("p2"), 3));
    expect(life(g)).toBe(before);
    expect(g.cards[bubble]!.zone).toBe("graveyard");
  });
});
