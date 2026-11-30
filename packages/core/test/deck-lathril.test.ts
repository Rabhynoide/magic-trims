import { describe, expect, it } from "vitest";
import { parseDeckList } from "../src/deck/parse";

// Liste du deck Lathril telle que collée par le user : catégories par type seules
// sur leur ligne (« Creatures », « Lands »…), sans « // », « : » ni compte.
const LATHRIL = `Commander
1 Lathril, Blade of the Elves

Creatures
1 Llanowar Elves
1 Elvish Mystic
1 Fyndhorn Elves
1 Arbor Elf
1 Heritage Druid
1 Birchlore Rangers
1 Nettle Sentinel
1 Quirion Ranger
1 Wirewood Symbiote
1 Priest of Titania
1 Elvish Archdruid
1 Marwyn, the Nurturer
1 Circle of Dreams Druid
1 Dwynen's Elite
1 Elvish Warmaster
1 Imperious Perfect
1 Ezuri, Renegade Leader
1 Shaman of the Pack
1 Allosaurus Shepherd
1 Realmwalker
1 Leaf-Crowned Visionary
1 Beast Whisperer
1 Elvish Visionary
1 Skemfar Avenger
1 Selvala, Heart of the Wilds
1 Fauna Shaman
1 Elvish Harbinger
1 Reclamation Sage
1 Endurance
1 Seedborn Muse
1 Abomination of Llanowar
1 Craterhoof Behemoth
1 Timberwatch Elf
1 Lys Alana Huntmaster
1 Dwynen, Gilt-Leaf Daen
1 Champion of Lambholt

Artifacts
1 Skullclamp
1 Staff of Domination
1 Umbral Mantle
1 Lightning Greaves
1 Thousand-Year Elixir
1 The One Ring
1 Bolas's Citadel

Enchantments
1 Sylvan Library
1 Necropotence
1 Concordant Crossroads

Planeswalkers
1 Tyvar, Jubilant Brawler

Instants
1 Chord of Calling
1 Worldly Tutor
1 Vampiric Tutor
1 Veil of Summer
1 Heroic Intervention
1 Abrupt Decay
1 Force of Vigor
1 Assassin's Trophy

Sorceries
1 Glimpse of Nature
1 Green Sun's Zenith
1 Finale of Devastation
1 Demonic Tutor
1 Natural Order
1 Eldritch Evolution
1 Pact of the Serpent
1 Living Death
1 Toxic Deluge
1 Reanimate

Lands
1 Gaea's Cradle
1 Bayou
1 Overgrown Tomb
1 Verdant Catacombs
1 Windswept Heath
1 Wooded Foothills
1 Bloodstained Mire
1 Marsh Flats
1 Misty Rainforest
1 Polluted Delta
1 Prismatic Vista
1 Nurturing Peatland
1 Blooming Marsh
1 Llanowar Wastes
1 Command Tower
1 Exotic Orchard
1 Ancient Tomb
1 Boseiju, Who Endures
1 Castle Garenbrig
1 Wirewood Lodge
1 Phyrexian Tower
1 Yavimaya, Cradle of Growth
1 Urborg, Tomb of Yawgmoth
1 Cavern of Souls
10 Forest`;

const count = (entries: { quantity: number }[]) => entries.reduce((n, e) => n + e.quantity, 0);

describe("import du deck Lathril (catégories par type sans « // » ni « : »)", () => {
  it("garde seulement Lathril en commandant et range le reste dans le deck", () => {
    const deck = parseDeckList(LATHRIL);
    expect(deck.errors).toEqual([]);
    expect(deck.commanders.map((c) => c.name)).toEqual(["Lathril, Blade of the Elves"]);
    expect(count(deck.mainboard)).toBe(99);
    expect(deck.other).toEqual([]);
  });

  it("lit les apostrophes et les quantités supérieures à 1", () => {
    const deck = parseDeckList(LATHRIL);
    const names = deck.mainboard.map((c) => c.name);
    expect(names).toContain("Dwynen's Elite");
    expect(names).toContain("Gaea's Cradle");
    expect(deck.mainboard.find((c) => c.name === "Forest")?.quantity).toBe(10);
  });

  it("reconnaît aussi les catégories françaises seules (« Créatures », « Terrains »)", () => {
    const deck = parseDeckList(`Commandant
1 Lathril, Blade of the Elves
Créatures
1 Llanowar Elves
Éphémères
1 Worldly Tutor
Terrains
10 Forest`);
    expect(deck.errors).toEqual([]);
    expect(deck.commanders.map((c) => c.name)).toEqual(["Lathril, Blade of the Elves"]);
    expect(count(deck.mainboard)).toBe(12);
  });

  it("signale toujours une ligne sans quantité qui n'est pas une catégorie", () => {
    const deck = parseDeckList(`Commander
1 Lathril, Blade of the Elves
Creatures
Llanowar Elves`);
    expect(deck.errors.map((e) => e.text)).toEqual(["Llanowar Elves"]);
  });
});
