/**
 * Présentation des préconstruits de départ (maquette « façon Arena », validée le 2026-12-28) : phrase de style,
 * quatre cartes clés (noms Oracle anglais, affichés dans la langue du joueur) et chiffres tirés des listes.
 * Un préconstruit proposé par le serveur sans ligne ici s'affiche quand même, sans ces ajouts.
 * Les listes et les chiffres sont vérifiés par `test/departs.test.ts`.
 */
export interface PresentationDepart {
  jeu: string;
  cles: [string, string, string, string];
  /** Créatures hors commandant(s). */
  creatures: number;
  /** Valeur de mana moyenne des cartes non-terrain hors commandant(s). */
  mana: number;
  /** Cadrage de l'illustration de chaque commandant (`object-position`). */
  cadrage: string[];
}

export const PRESENTATION_DEPARTS: Record<string, PresentationDepart> = {
  "sld/from-cute-to-brute": {
    jeu: "Des cartes à deux faces qui se transforment en cours de partie, dans les cinq couleurs, avec Esika pour fournir le mana de toutes les couleurs.",
    cles: ["Kinnan, Bonder Prodigy", "Archangel Avacyn", "Nicol Bolas, the Ravager", "Garruk Relentless"],
    creatures: 33,
    mana: 3.7,
    cadrage: ["50% 10%"],
  },
  "mic/undead-unleashed": {
    jeu: "Une horde de zombies qui revient sans cesse : quand l'un meurt, un autre prend sa place, et en sacrifier un fait piocher.",
    cles: ["Gisa and Geralf", "Rooftop Storm", "Death Baron", "Army of the Damned"],
    creatures: 31,
    mana: 4.0,
    cadrage: ["42% 10%"],
  },
  "who/timey-wimey": {
    jeu: "Deux commandants, des sorts qui attendent en exil et des marqueurs « temps » : tout arrive plus tard, mais en grand.",
    cles: ["The Eleventh Doctor", "Farewell", "The Day of the Doctor", "The War Doctor"],
    creatures: 22,
    mana: 3.6,
    cadrage: ["48% 10%", "50% 10%"],
  },
  "nec/buckle-up": {
    jeu: "Des véhicules et des artefacts : Kotori leur trouve un équipage à deux points de force, et l'attaque ne s'arrête plus.",
    cles: ["Shorikai, Genesis Engine", "Parhelion II", "Sai, Master Thopterist", "Smuggler's Copter"],
    creatures: 27,
    mana: 3.3,
    cadrage: ["42% 10%"],
  },
  "pip/hail-caesar": {
    jeu: "Une armée de soldats qui attaque à chaque tour. Caesar en sacrifie un pour en lever deux, piocher ou blesser.",
    cles: ["Mr. House, President and CEO", "Assemble the Legion", "Ruinous Ultimatum", "Captain of the Watch"],
    creatures: 31,
    mana: 3.2,
    cadrage: ["50% 10%"],
  },
  "40k/tyranid-swarm-collectors-edition": {
    jeu: "Des créatures énormes couvertes de marqueurs +1/+1, et de la pioche quand elles tombent.",
    cles: ["Hierophant Bio-Titan", "Tervigon", "Old One Eye", "Hardened Scales"],
    creatures: 36,
    mana: 3.3,
    cadrage: ["50% 10%"],
  },
};
