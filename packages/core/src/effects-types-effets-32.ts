import type { Amount, Effect, PermanentFilter, SpellEffects } from "./effects-types.js";

/** Cartes restantes des decks préconstruits : lecture `lecteurs/blocs-imperatifs.ts`, exécution `spell-exec/blocs-imperatifs.ts` et `spell-exec/blocs-imperatifs-suite.ts`. */
export type EffectPart32 =
  /** Effets sans paramètre, réunis en un seul membre : TypeScript refuse une union d'environ 1 000 membres (TS2590). */
  | {
      type:
        /** Stick Together (700.8d) : chacun choisit jusqu'à une créature de chaque type d'un groupe, et sacrifie les autres. */
        | "garderUnGroupe"
        /** Dawnbreak Reclaimer : toi, une carte de créature du cimetière d'un adversaire ; lui, une du tien ; les deux peuvent revenir chez leurs propriétaires. */
        | "ranimerCroise"
        /** Eumidian Wastewaker : toi et le joueur défenseur défaussez une carte ou sacrifiez un permanent ; tu pioches pour chaque carte de terrain mise ainsi au cimetière. */
        | "defausserOuSacrifier"
        /** Shriekwood Devourer : dégager jusqu'à X terrains, X la plus grande force parmi les attaquants de l'événement. */
        | "degagerTerrainsParForce"
        /** Sapling of Colfenor : la carte révélée, si c'est une créature, te fait gagner son endurance, perdre sa force, et va dans ta main. */
        | "revelerVieEtPerte"
        /** Goldwardens' Gambit, Nahiri : pour chaque jeton que cette résolution vient de créer, tu peux y attacher un Équipement que tu contrôles. */
        | "equiperLesJetons"
        /** Wildfire Devils : un joueur au hasard exile une carte d'éphémère ou de rituel de son cimetière ; tu peux en lancer une copie sans payer. */
        | "copierDUnCimetiereAuHasard"
        /** Reverse the Sands : les totaux de points de vie redistribués entre les joueurs (119.7). */
        | "redistribuerLesVies"
        /** Stumpsquall Hydra : X marqueurs +1/+1 répartis entre la source et des commandants. */
        | "repartirSurCommandants"
        /** Invincible Hymn (119.5). */
        | "vieSelonBibliotheque"
        /** Highcliff Felidar : pour chaque adversaire, une des créatures les plus fortes qu'il contrôle ; toutes sont détruites. */
        | "detruireLesPlusFortes"
        /** Trench Gorger : force et endurance de base égales au nombre de cartes exilées ainsi. */
        | "tailleSelonExilees"
        /** Warp World. */
        | "refaireLeMonde"
        /** Fractured Powerstone : « Roll the planar die » (901.9 ; hors partie Planechase, sans Plan, seul « whenever you roll a die » en dépend). */
        | "lancerDePlanaire"
        /** Territorial Hellkite : un adversaire au hasard que la source n'a pas attaqué à ton dernier combat ; elle l'attaque si elle le peut. Aucun : elle s'engage. */
        | "attaquerUnNouveau"
        /** Kodama : une carte de permanent de ta main, de valeur de mana inférieure ou égale à celle du permanent de l'événement. */
        | "poserSelonLEvenement"
        /** Timothar : le jeton créé juste avant garde la carte de l'événement, exilée ainsi. */
        | "confierAuJeton"
        /** Timothar : les cartes exilées avec la source arrivent engagées sous ton contrôle. */
        | "rendreExilees"
        /** Diabolic Servitude : exile la créature que la source a mise sur le champ de bataille. */
        | "exilerPosees"
        /** Assault Suit : le joueur de l'événement prend le contrôle de la créature équipée jusqu'à la fin du tour, si tu veux ; elle se dégage alors. */
        | "preterEquipee"
        /** Tahngarth : le joueur de l'événement prend le contrôle de la source jusqu'à la fin du combat ; elle attaque un joueur ou un planeswalker qu'il attaque, au choix de son contrôleur d'avant. */
        | "rejoindreLAttaque"
        /** Berserker's Frenzy : tu choisis autant de créatures que tu veux ; elles bloquent ce tour si elles le peuvent (509.1c). */
        | "obligerABloquer"
        /** Havengul Lich : la source gagne jusqu'à la fin du tour les capacités activées de la carte de l'événement (602.1, 613.1f). */
        | "gagnerActiveesDeLEvenement";
    }
  /** Fevered Visions : « If the player is your opponent and has four or more cards in hand, … » (le joueur de l'événement, vérifié à la résolution). */
  | { type: "siMainAdverse"; min: number; effets: Effect[] }
  /** Slaughter the Strong : chacun garde des créatures de force totale `max` ou moins, et sacrifie les autres en même temps (101.4). */
  | { type: "garderForceTotale"; max: number }
  /** Dance with Calamity : exiler le dessus autant de fois que voulu ; sous le plafond de valeur de mana totale, les sorts exilés peuvent être lancés sans payer. */
  | { type: "exilerTantQueVoulu"; plafond: number }
  /** Skullwinder, Infernal Offering : un adversaire choisi à la résolution, puis ce que toi et lui faites. */
  | { type: "avecUnAdversaire"; fait: "reprendEnMain" | "sacrifierPuisPiocher" | "ranimer"; nombre?: number }
  /** Dredge the Mire : chaque adversaire choisit une carte de son cimetière ; elles arrivent ensemble sous ton contrôle. */
  | { type: "prendreDesCimetieres"; types: string[] }
  /** Druid of Purification, Sadistic Shell Game : chacun à son tour choisit un permanent que tu ne contrôles pas ; ils sont détruits ensemble. */
  | { type: "choisirPuisDetruire"; dAbord: "toi" | "suivant"; peut?: true; filtre: PermanentFilter }
  /** Worldsoul's Rage : jusqu'à `max` cartes de terrain de ta main et de ton cimetière, engagées. */
  | { type: "poserTerrainsDepuis"; max: Amount }
  /** Transforming Flourish : si la cible a été détruite ainsi, son contrôleur exile jusqu'à une carte non-terrain, qu'il peut lancer sans payer. */
  | { type: "exilePuisLanceControleur"; target: number }
  /** Colossal Grave-Reaver : une carte de l'événement, encore au cimetière, arrive sous ton contrôle. */
  | { type: "poserUneDeLEvenement"; types: string[] }
  /** Pia Nalaar : « you may pay one or more {E}. If you do, … X is the amount of {E} paid this way ». */
  | { type: "payerEnergiePuis"; effets: Effect[] }
  /** Enchanter's Bane : la cible blesse son contrôleur de sa valeur de mana, sauf s'il la sacrifie. */
  | { type: "blesseSaufSacrifice"; target: number }
  /** Oona : une couleur, puis `effets` pour chaque carte de cette couleur exilée du dessus de la bibliothèque visée. */
  | { type: "exilerDessusSelonCouleur"; target: number; nombre: Amount; effets: Effect[] }
  /** Revival Experiment : jusqu'à une carte de chaque type de permanent, de ton cimetière au champ de bataille ; `perte` PV par carte. */
  | { type: "ranimerParType"; perte: number }
  /** Wurmquake : « for each opponent with three or more poison counters » : ces effets autant de fois. */
  | { type: "parAdversaireEmpoisonne"; seuil: number; effets: Effect[] }
  /** Call the Coppercoats : X est le nombre de créatures que contrôlent les joueurs visés à partir de `premier`. */
  | { type: "jetonsParCreaturesDes"; premier: number; effets: Effect[] }
  /** Grip of Phyresis : l'Équipement visé s'attache au jeton que cette résolution vient de créer. */
  | { type: "attacherCibleAuJeton"; target: number }
  /** Smelting Vat : parmi les `nombre` cartes du dessus, jusqu'à `max` artefacts non-créatures de valeur totale au plus celle de l'artefact sacrifié. */
  | { type: "poserArtefactsDuDessus"; nombre: number; max: number }
  /** Triumph of Saint Katherine : la source et les `nombre` cartes du dessus, mélangées face cachée, reviennent au-dessus de ta bibliothèque. */
  | { type: "melangerAvecLeDessus"; nombre: number }
  /** Reins of Power : toi et l'adversaire visé échangez toutes vos créatures jusqu'à la fin du tour. */
  | { type: "echangerLesCreatures"; target: number }
  /** Boreas Charger : un adversaire qui contrôle plus de terrains que toi ; autant de Plaines que l'écart. */
  | { type: "chercherLEcart"; sousType: string }
  /** Sudden Salvation : les cartes visées à partir de `premier` reviennent engagées chez leurs propriétaires ; une carte par adversaire qui en contrôle. */
  | { type: "revenirEtPiocher"; premier: number }
  /** Haunting Imitation : une copie 1/1 volante Esprit de chaque carte de créature révélée du dessus ; aucune : le sort retourne en main. */
  | { type: "copierLesRevelees"; sinon: Effect[] }
  /** Bloodhusk Ritualist : une carte par paiement du kicker multiple. */
  | { type: "defausserParKick"; target: number }
  /** Tectonic Hellion : chaque joueur qui contrôle le plus de terrains en sacrifie `nombre`. */
  | { type: "plusDeTerrainsSacrifie"; nombre: number }
  /** Disorienting Choice : chaque contrôleur peut exiler son permanent choisi ; autant de cartes de terrain que de permanents restés. */
  | { type: "exilerOuTerrains"; premier: number }
  /** Shellshock : `montant` à chacune des cibles ; `effets` pour chaque créature effectivement blessée. */
  | { type: "blesserEtCompter"; premier: number; montant: Amount; effets: Effect[] }
  /** Death by Dragons : chaque joueur autre que la cible fait `effets` (« you » y est ce joueur). */
  | { type: "lesAutresFont"; saufCible: number; effets: Effect[] }
  /** Mantle of the Ancients : les cartes visées à partir de `premier` arrivent attachées à l'hôte de la source. */
  | { type: "revenirAttachees"; premier: number }
  /** Love on the Battlefield, Stensian Sanguinist : « Whenever [that creature] deals combat damage to a player this combat, … », pour les créatures de l'événement ou la cible. */
  | { type: "quandBlesseCeCombat"; target?: number; texte: string }
  /** Hit the Mother Lode : des Trésors engagés, selon l'écart entre `plafond` et la valeur de mana de la carte découverte. */
  | { type: "tresorsSelonDecouverte"; plafond: number; /** Déjà calculé : les Trésors attendent que la carte soit lancée ou prise en main. */ ecart?: number }
  /** Dragonhawk : 2 blessures à chaque adversaire pour chaque carte de l'événement encore en exil. */
  | { type: "blesserParExilee"; montant: number }
  /** Trench Behemoth : la cible attaque à la prochaine phase de combat de son contrôleur, si elle le peut. */
  | { type: "forcerProchainCombat"; target: number }
  /** Heroic Return : la carte visée, si elle a ce sous-type, arrivera avec ces marqueurs +1/+1 de plus (614.12). */
  | { type: "arriveraMarquee"; target: number; sousType: string; n: number }
  /** Phenomenon Investigators : tu peux renvoyer un de ces permanents en main ; si tu le fais, ces effets. */
  | { type: "renvoyerPuis"; filtre: PermanentFilter; effets: Effect[] }
  /** Mirkwood Trapper : le joueur de l'événement choisit une créature attaquante, qui gagne +N/+N. */
  | { type: "attaquantChoisi"; power: number; toughness: number }
  /** Nihiloor : pour chaque adversaire, jusqu'à une créature dégagée que tu contrôles, engagées ensemble ; puis une capacité réflexe par créature engagée (« it » : elle, « that player » : cet adversaire). */
  | { type: "engagerParAdversaire"; reflexe: SpellEffects }
  /** Cmdr. Troi : le joueur visé peut lancer un sort de sa main sans payer ; tu le copies s'il le fait, tu pioches `sinon` cartes sinon. */
  | { type: "lanceDeSaMainEtCopie"; target: number; sinon: number }
  /** Finale of Promise : lancer sans payer les cartes de cimetière visées, exilées ensuite ; si X vaut `siX` ou plus, `fois` copies de chacun de ces sorts. */
  | { type: "lancerViseesEtCopier"; premier: number; siX: number; fois: number }
  /** Master Warcraft, Berserker's Frenzy, Brutal Hordechief, Odric : tu choisis les attaquants et / ou les bloqueurs, ce tour ou ce combat (508.1a, 509.1a ; `combat-choisi.ts`). */
  | { type: "choisirLesCombats"; attaques?: true; blocages: "tous" | "adversaires"; obliges?: true; ceCombat?: true }
  /** Dragonhawk : à ta prochaine étape de fin, le texte, avec les cartes exilées ainsi. */
  | { type: "retarderAvecExilees"; texte: string };
