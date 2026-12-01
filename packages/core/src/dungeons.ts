/**
 * Donjons (309) et initiative (725). Les cartes de donjon ne sont pas dans les decks : leur texte Oracle (Scryfall)
 * est gardé ici comme les jetons prédéfinis, et lu comme tout le reste (salles « Nom — effet. (Leads to: …) »).
 * Idée de découpage reprise d'argentum-engine (MIT, © Vincent Bons), sans code copié.
 */

/** Texte Oracle des donjons où l'on peut entrer (« venture into the dungeon » : les trois premiers ; l'initiative : Undercity). */
export const DUNGEON_TEXTS: Record<string, string> = {
  "Lost Mine of Phandelver": `Cave Entrance — Scry 1. (Leads to: Goblin Lair, Mine Tunnels)
Goblin Lair — Create a 1/1 red Goblin creature token. (Leads to: Storeroom, Dark Pool)
Mine Tunnels — Create a Treasure token. (Leads to: Dark Pool, Fungi Cavern)
Storeroom — Put a +1/+1 counter on target creature. (Leads to: Temple of Dumathoin)
Dark Pool — Each opponent loses 1 life and you gain 1 life. (Leads to: Temple of Dumathoin)
Fungi Cavern — Target creature gets -4/-0 until your next turn. (Leads to: Temple of Dumathoin)
Temple of Dumathoin — Draw a card.`,
  "Dungeon of the Mad Mage": `Yawning Portal — You gain 1 life. (Leads to: Dungeon Level)
Dungeon Level — Scry 1. (Leads to: Goblin Bazaar, Twisted Caverns)
Goblin Bazaar — Create a Treasure token. (Leads to: Lost Level)
Twisted Caverns — Target creature can't attack until your next turn. (Leads to: Lost Level)
Lost Level — Scry 2. (Leads to: Runestone Caverns, Muiral's Graveyard)
Runestone Caverns — Exile the top two cards of your library. You may play them. (Leads to: Deep Mines)
Muiral's Graveyard — Create two 1/1 black Skeleton creature tokens. (Leads to: Deep Mines)
Deep Mines — Scry 3. (Leads to: Mad Wizard's Lair)
Mad Wizard's Lair — Draw three cards and reveal them. You may cast one of them without paying its mana cost.`,
  "Tomb of Annihilation": `Trapped Entry — Each player loses 1 life. (Leads to: Veils of Fear, Oubliette)
Veils of Fear — Each player loses 2 life unless they discard a card. (Leads to: Sandfall Cell)
Sandfall Cell — Each player loses 2 life unless they sacrifice a creature, artifact, or land of their choice. (Leads to: Cradle of the Death God)
Oubliette — Discard a card and sacrifice a creature, an artifact, and a land. (Leads to: Cradle of the Death God)
Cradle of the Death God — Create The Atropal, a legendary 4/4 black God Horror creature token with deathtouch.`,
  Undercity: `Secret Entrance — Search your library for a basic land card, reveal it, put it into your hand, then shuffle. (Leads to: Forge, Lost Well)
Forge — Put two +1/+1 counters on target creature. (Leads to: Trap!, Arena)
Lost Well — Scry 2. (Leads to: Arena, Stash)
Trap! — Target player loses 5 life. (Leads to: Archives)
Arena — Goad target creature. (Leads to: Archives, Catacombs)
Stash — Create a Treasure token. (Leads to: Catacombs)
Archives — Draw a card. (Leads to: Throne of the Dead Three)
Catacombs — Create a 4/1 black Skeleton creature token with menace. (Leads to: Throne of the Dead Three)
Throne of the Dead Three — Reveal the top ten cards of your library. Put a creature card from among them onto the battlefield with three +1/+1 counters on it. It gains hexproof until your next turn. Then shuffle.`,
};

/** « Venture into the dungeon » : on ne peut pas entrer dans Undercity ainsi (725.2 / 309.4a). */
export const VENTURE_DUNGEONS = ["Lost Mine of Phandelver", "Dungeon of the Mad Mage", "Tomb of Annihilation"];

export interface DungeonRoom {
  name: string;
  /** L'effet de la capacité de salle (« When you move your venture marker into this room, … »). */
  effect: string;
  leadsTo: string[];
}

/** Les salles d'un donjon, dans l'ordre (la première est l'entrée, une salle sans suite est la dernière). */
export function dungeonRooms(name: string): DungeonRoom[] {
  const text = DUNGEON_TEXTS[name] ?? "";
  return text.split("\n").flatMap((line) => {
    const m = /^(.+?) — (.+?)(?: \(Leads to: (.+)\))?$/.exec(line.trim());
    return m ? [{ name: m[1]!, effect: m[2]!, leadsTo: m[3] ? m[3].split(/,\s*/) : [] }] : [];
  });
}

/** Le texte de capacité déclenchée d'une salle, lu par le moteur comme une capacité donnée. */
export function roomTriggerText(room: DungeonRoom): string {
  return `When you venture into this room, ${room.effect.charAt(0).toLowerCase()}${room.effect.slice(1)}`;
}

/** L'initiative (725) : ses deux capacités déclenchées, une par ligne (lues par le moteur). */
export const INITIATIVE_TEXT = "At the beginning of your upkeep, venture into Undercity.";
