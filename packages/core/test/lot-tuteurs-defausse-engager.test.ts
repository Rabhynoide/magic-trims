import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { parseStatics } from "../src/statics.js";
import { creatureStats } from "../src/combat.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, inLibrary, mana, pending, put, resolveAll, toMain } from "./argentum-helpers.js";

// Lot « tuteurs, défausse, engager / dégager » (issues #87, #57, #79) : texte Oracle exact de Scryfall.

const HEARTWARMING = fakeCard("Heartwarming Redemption", { typeLine: "Sorcery", manaCost: "{2}{W}", colors: ["W"], oracleText: "Discard all the cards in your hand, then draw that many cards plus one. You gain life equal to the number of cards in your hand." });
const ILLUMINATE = fakeCard("Illuminate History", { typeLine: "Sorcery", manaCost: "{2}{R}{R}", colors: ["R"], oracleText: "Spell mastery — If there are two or more instant and/or sorcery cards in your graveyard, you gain 2 life.\nDiscard any number of cards, then draw that many cards. Then if there are seven or more cards in your graveyard, create a 3/2 red and white Spirit creature token." });
const TRAWLER = fakeCard("Dream Trawler", { typeLine: "Creature — Sphinx", manaCost: "{2}{W}{W}{U}{U}", power: "3", toughness: "5", colors: ["W", "U"], oracleText: "Flying, lifelink\nWhenever you draw a card, this creature gets +1/+0 until end of turn.\nWhenever this creature attacks, draw a card.\nDiscard a card: This creature gains hexproof until end of turn. Tap it. (A creature with hexproof can't be the target of spells or abilities your opponents control.)" });
const TIME_OF_NEED = fakeCard("Time of Need", { typeLine: "Sorcery", manaCost: "{2}{G}", colors: ["G"], oracleText: "Search your library for a legendary creature card, reveal it, put it into your hand, then shuffle." });
const ARMORY = fakeCard("Open the Armory", { typeLine: "Sorcery", manaCost: "{1}{W}", colors: ["W"], oracleText: "Search your library for an Aura or Equipment card, reveal it, put it into your hand, then shuffle." });
const CAMPUS_GUIDE = fakeCard("Campus Guide", { typeLine: "Artifact Creature — Construct", manaCost: "{3}", power: "2", toughness: "2", colors: [], oracleText: "When this creature enters, you may search your library for a basic land card, reveal it, then shuffle and put that card on top." });
const VRASKA = fakeCard("Vraska's Scorn", { typeLine: "Instant", manaCost: "{3}{B}", colors: ["B"], oracleText: "Target opponent loses 4 life. You may search your library and/or graveyard for a card named Vraska, Scheming Gorgon, reveal it, and put it into your hand. If you search your library this way, shuffle." });
const SPINNERETS = fakeCard("Sudden Spinnerets", { typeLine: "Instant", manaCost: "{1}{G}", colors: ["G"], oracleText: "Target creature gets +1/+3 until end of turn. Put a reach counter on it. Untap it." });
const HEROICS = fakeCard("Colossal Heroics", { typeLine: "Instant", manaCost: "{1}{G}", colors: ["G"], oracleText: "Strive — This spell costs {1}{G} more to cast for each target beyond the first.\nAny number of target creatures each get +2/+2 until end of turn. Untap those creatures." });
const MOGG = fakeCard("Shrieking Mogg", { typeLine: "Creature — Goblin", manaCost: "{2}{R}", power: "2", toughness: "2", colors: ["R"], oracleText: "Haste\nWhen this creature enters, tap all other creatures." });
const WAVES = fakeCard("Waves of Aggression", { typeLine: "Sorcery", manaCost: "{3}{R}{R}", colors: ["R"], oracleText: "Untap all creatures that attacked this turn. After this main phase, there is an additional combat phase followed by an additional main phase.\nRetrace (You may cast this card from your graveyard by discarding a land card in addition to paying its other costs.)" });
const AGNA = fakeCard("Agna Qel'a", { typeLine: "Land", oracleText: "This land enters tapped unless you control a basic land.\n{T}: Add {U}.\n{2}{U}, {T}: Draw a card, then discard a card." });
const TWIDDLE = fakeCard("Twiddle", { typeLine: "Instant", manaCost: "{U}", colors: ["U"], oracleText: "You may tap or untap target artifact, creature, or land." });
const APOTHECARY = fakeCard("Bloodroot Apothecary", { typeLine: "Creature — Human Druid", manaCost: "{1}{G}", power: "2", toughness: "2", colors: ["G"], oracleText: "When this creature enters, you and target opponent each create a Treasure token." });
const ENCRUST = fakeCard("Encrust", { typeLine: "Enchantment — Aura", manaCost: "{1}{U}{U}", colors: ["U"], oracleText: "Enchant artifact or creature\nEnchanted permanent doesn't untap during its controller's untap step and its activated abilities can't be activated." });
const ENDBRINGER = fakeCard("Endbringer", { typeLine: "Creature — Eldrazi", manaCost: "{5}", power: "5", toughness: "5", colors: [], oracleText: "Untap this creature during each other player's untap step." });
const AEROMOEBA = fakeCard("Aeromoeba", { typeLine: "Creature — Elemental", manaCost: "{3}{U}", power: "1", toughness: "4", colors: ["U"], oracleText: "Flying\nDiscard a card: Switch this creature's power and toughness until end of turn." });
const BEAR = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"], oracleText: "" });
const LEGEND = fakeCard("Test Legend", { typeLine: "Legendary Creature — Human", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"], oracleText: "" });
const SWORD = fakeCard("Test Blade", { typeLine: "Artifact — Equipment", manaCost: "{1}", colors: [], oracleText: "Equip {1}" });
const PLAINS = fakeCard("Plains", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)" });

describe("Lot tuteurs, défausse, engager / dégager", () => {
  it("les cartes sont gérées", () => {
    for (const c of [HEARTWARMING, ILLUMINATE, TRAWLER, TIME_OF_NEED, ARMORY, CAMPUS_GUIDE, VRASKA, SPINNERETS, HEROICS, MOGG, WAVES, AGNA]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Heartwarming Redemption : défausse la main puis pioche autant de cartes plus une", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", HEARTWARMING);
    g = mana(g, "p1", "CCW");
    const others = g.players.p1!.zones.hand.length - 1;
    const gy = g.players.p1!.zones.graveyard.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.players.p1!.zones.hand.length).toBe(others + 1);
    expect(g.players.p1!.zones.graveyard.length).toBe(gy + others + 1);
  });

  it("Illuminate History : autant de cartes défaussées que le joueur veut, puis autant piochées", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", ILLUMINATE);
    g = mana(g, "p1", "CCRR");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const choosing = pending(g);
    expect(choosing).toBeTruthy();
    const options = g.cards[choosing!]!.cardChoice!.options;
    const two = options.slice(0, 2);
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "chooseCards", cardId: choosing!, cardIds: two });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand);
    expect(two.every((id) => g.cards[id]!.zone === "graveyard")).toBe(true);
  });

  it("Dream Trawler : défausser donne le hexproof et engage la créature", () => {
    let g = toMain(newTestGame(2));
    let trawler: string;
    [g, trawler] = put(g, "p1", TRAWLER);
    expect(g.cards[trawler]!.tapped).toBe(false);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: trawler, index: 0, discard: [g.players.p1!.zones.hand[0]!] }));
    expect(g.cards[trawler]!.tapped).toBe(true);
  });

  it("Time of Need : cherche une créature légendaire, pas une autre", () => {
    let g = toMain(newTestGame(2));
    let spell: string, bear: string, legend: string;
    [g, spell] = inHand(g, "p1", TIME_OF_NEED);
    [g, bear] = inLibrary(g, "p1", BEAR, 0);
    [g, legend] = inLibrary(g, "p1", LEGEND, 5);
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const choosing = pending(g);
    const options = g.cards[choosing!]!.cardChoice!.options;
    expect(options).toContain(legend);
    expect(options).not.toContain(bear);
  });

  it("Open the Armory : cherche une Aura ou un Équipement", () => {
    let g = toMain(newTestGame(2));
    let spell: string, sword: string, bear: string;
    [g, spell] = inHand(g, "p1", ARMORY);
    [g, sword] = inLibrary(g, "p1", SWORD, 3);
    [g, bear] = inLibrary(g, "p1", BEAR, 0);
    g = mana(g, "p1", "CW");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const options = g.cards[pending(g)!]!.cardChoice!.options;
    expect(options).toContain(sword);
    expect(options).not.toContain(bear);
  });

  it("Sudden Spinnerets : la créature ciblée est dégagée", () => {
    let g = toMain(newTestGame(2));
    let bear: string, spell: string;
    [g, bear] = put(g, "p1", BEAR);
    g.cards[bear]!.tapped = true;
    [g, spell] = inHand(g, "p1", SPINNERETS);
    g = mana(g, "p1", "CG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[bear]!.tapped).toBe(false);
    expect(g.cards[bear]!.counters.reach).toBe(1);
  });

  it("Shrieking Mogg : toutes les autres créatures s'engagent, pas lui", () => {
    let g = toMain(newTestGame(2));
    let bear: string, mogg: string;
    [g, bear] = put(g, "p2", BEAR);
    [g, mogg] = inHand(g, "p1", MOGG);
    g = mana(g, "p1", "CCR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: mogg }));
    expect(g.cards[bear]!.tapped).toBe(true);
    expect(g.cards[mogg]!.tapped).toBe(false);
  });

  it("Agna Qel'a : arrive engagé sans terrain de base, dégagé avec", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = inHand(g, "p1", AGNA);
    g = act(g, "p1", { type: "playLand", cardId: land });
    expect(g.cards[land]!.tapped).toBe(true);
    let g2 = toMain(newTestGame(2));
    let plains: string, land2: string;
    [g2, plains] = put(g2, "p1", PLAINS);
    [g2, land2] = inHand(g2, "p1", AGNA);
    g2 = act(g2, "p1", { type: "playLand", cardId: land2 });
    expect(g2.cards[land2]!.tapped).toBe(false);
    expect(plains).toBeTruthy();
  });

  it("Twiddle : le joueur choisit d'engager ou de dégager la cible", () => {
    expect(cardSupport(TWIDDLE)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let bear: string, spell: string;
    [g, bear] = put(g, "p2", BEAR);
    [g, spell] = inHand(g, "p1", TWIDDLE);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    // Le moteur pose la question à la résolution (choix du lanceur).
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "tap" });
    g = resolveAll(g);
    expect(g.cards[bear]!.tapped).toBe(true);
  });

  it("Bloodroot Apothecary : toi et l'adversaire ciblé créez chacun un Trésor", () => {
    expect(cardSupport(APOTHECARY)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", APOTHECARY);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // La cible de la capacité déclenchée : l'unique adversaire.
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) g = act(g, "p1", { type: "chooseTargets", cardId: waiting.instanceId, targets: [{ kind: "player", id: "p2" }] } as never);
    g = resolveAll(g);
    const treasures = (pid: string) => g.players[pid]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Treasure").length;
    expect(treasures("p1")).toBe(1);
    expect(treasures("p2")).toBe(1);
  });

  it("Encrust : l'Aura donne les deux statiques (ne se dégage pas, capacités bloquées)", () => {
    expect(cardSupport(ENCRUST)).toEqual({ level: "full", unknown: [] });
    const kinds = parseStatics(ENCRUST.oracleText, ENCRUST.name);
    expect(kinds.some((s) => s.kind === "doesntUntap" && s.attached)).toBe(true);
    expect(kinds.some((s) => s.kind === "attached" && s.keywords.includes("can't activate abilities"))).toBe(true);
  });

  it("Endbringer : se dégage à l'étape de dégagement de l'adversaire", () => {
    expect(cardSupport(ENDBRINGER)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let big: string;
    [g, big] = put(g, "p1", ENDBRINGER);
    g.cards[big]!.tapped = true;
    g = resolveAll(endTurn(g, "p1"));
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.cards[big]!.tapped).toBe(false);
  });

  it("Aeromoeba : défausser échange sa force et son endurance", () => {
    expect(cardSupport(AEROMOEBA)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let amoeba: string;
    [g, amoeba] = put(g, "p1", AEROMOEBA);
    expect(creatureStats(g, g.cards[amoeba]!)).toMatchObject({ power: 1, toughness: 4 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: amoeba, index: 0, discard: [g.players.p1!.zones.hand[0]!] }));
    expect(creatureStats(g, g.cards[amoeba]!)).toMatchObject({ power: 4, toughness: 1 });
  });
});
