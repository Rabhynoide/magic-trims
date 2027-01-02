/** Cartes Commander manquantes, lot S2 : effets de `lecteurs/manquantes-s2.ts`, exécutés par `spell-exec/manquantes-s2.ts`. */
export type EffectPart45 = { type: "manquantesS2"; op: OpS2 };

/** Les opérations de `manquantesS2` (un seul membre dans `EffectBase`). */
export type OpS2 =
  /** Stargaze : regarde 2X cartes du dessus, en prend X en main, le reste au cimetière. */
  | { op: "regarderDoubleX" }
  /** Cosmic Rebirth : la carte de permanent ciblée arrive (valeur de mana 3 ou moins, facultatif), sinon va dans ta main. */
  | { op: "renaitreOuReprendre"; cible: number; max: number }
  /** Command the Dreadhorde : blessures égales à la valeur de mana totale des cartes ciblées, puis elles arrivent sous ton contrôle. */
  | { op: "armeeDesMorts" }
  /** Officious Interrogation : enquête X fois, X étant le nombre de créatures que contrôlent les joueurs ciblés. */
  | { op: "enqueterParCreatures" }
  /** Settle the Wreckage : exile les créatures attaquantes du joueur ciblé, qui peut chercher autant de terrains de base. */
  | { op: "exilerAttaquantsEtTerrains"; cible: number }
  /** The Ring Goes South : révèle jusqu'à X terrains (X : tes créatures légendaires), les met en jeu engagés. */
  | { op: "revelerTerrainsLegendaires" }
  /** Turntimber Symbiosis : regarde `n` cartes, peut en mettre une de créature en jeu (avec `bonus` marqueurs si valeur de mana `max` ou moins). */
  | { op: "symbiose"; n: number; max: number; bonus: number }
  /** Winnowing : pour chaque joueur tu choisis une créature ; ses autres créatures sans type commun sont sacrifiées. */
  | { op: "ecremer" }
  /** Soulfire Eruption : pour chaque cible, exile la carte du dessus et inflige sa valeur de mana ; jouables jusqu'à la fin de ton prochain tour. */
  | { op: "eruption" }
  /** Glen Elendra's Answer : contrecarre tous les sorts et capacités adverses, un jeton par objet contrecarré. */
  | { op: "contrerTout" }
  /** Search for Blex : regarde cinq cartes, prends-en autant que tu veux, 3 points de vie perdus par carte prise. */
  | { op: "chercherAuPrix"; n: number; pv: number }
  /** Olórin's Searing Light : chaque adversaire exile sa créature de plus grande force (avec la maîtrise, des blessures égales à cette force). */
  | { op: "lumiereFulgurante" }
  /** Doomsday : cinq cartes de ta bibliothèque et de ton cimetière, le reste exilé, les cinq sur le dessus dans l'ordre choisi. */
  | { op: "jugementDernier"; n: number }
  /** Another Round : exile des créatures que tu contrôles puis les ramène, X fois de plus. */
  | { op: "tourneeSupplementaire" }
  /** Zoyowa's Justice : le propriétaire de la cible la mélange dans sa bibliothèque puis découvre X (sa valeur de mana). */
  | { op: "justiceDeZoyowa"; cible: number }
  /** Avatar's Wrath : jusqu'à une créature choisie, « airbend » de toutes les autres. */
  | { op: "airbendAutres"; cible: number }
  /** Suspend : la carte exilée ciblée gagne la suspension si elle ne l'a pas. */
  | { op: "donnerSuspension"; cible: number }
  /** Earthshape : les créatures de force au plus égale à celle du terrain animé gagnent défense talismanique et indestructible. */
  | { op: "protegerSousForce"; cible: number }
  /** Kamahl's Will : chaque terrain ciblé devient une créature Élémental 1/1 avec vigilance, indestructible et célérité. */
  | { op: "animerTerrains" }
  /** Howlpack Piper : carte de créature de ta main ; un Loup ou un Loup-garou dégage la source. */
  | { op: "poserPuisDegager"; types: string[] }
  /** Kellan Joins Up, Jace Reawakened : exile une carte non-terrain de valeur de mana `max` ou moins de ta main : complotée (702.170c). */
  | { op: "comploterDeMain"; max: number }
  /** Acererak : pour chaque adversaire, un jeton Zombie à moins qu'il ne sacrifie une créature. */
  | { op: "zombiesSaufSacrifice" }
  /** Outlaws' Merriment : un des trois jetons au hasard. */
  | { op: "jetonAuHasard" }
  /** Sonic : un marqueur +1/+1 sur chaque créature que tu contrôles avec le flash ou la célérité. */
  | { op: "marqueurRapides" }
  /** Pact Weapon : pioche et révèle ; la créature attaquante gagne +X/+X et tu perds X points de vie. */
  | { op: "armeDuPacte" }
  /** Rowan's Grim Search (702.166) : ces effets seulement si le sort a été marchandé (« bargained »). */
  | { op: "siMarchande"; effets: import("./effects-types.js").Effect[] }
  /** Vivien −2 : une carte de créature de valeur de mana inférieure à celle du sort qui a déclenché. */
  | { op: "creatureMoinsChere" };
