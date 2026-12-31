import type { Amount, Effect, PermanentFilter } from "./effects-types.js";

/** « ~ », « that creature » (l'objet de l'événement), « enchanted creature », une cible. */
export type ObjetNomme = "soi" | "event" | "hote" | { target: number };

/** Déclencheurs aux événements rares et étapes du tour : lecture `lecteurs/evenements-rares.ts`, exécution `spell-exec/evenements-rares.ts`. */
export type EffectPart29 =
  /** Shape Stealer, Halfdane, Galion : « ~'s base power and toughness become equal to that creature's power and toughness until … » (couche 7b, valeurs fixées à la résolution). */
  | { type: "forceComme"; qui: ObjetNomme; modele: ObjetNomme }
  /** Serene Sleuth : « each creature you control is no longer goaded » (701.15). */
  | { type: "plusProvoquees"; filtre: PermanentFilter }
  /** Monsoon, Angel's Trumpet : engage les permanents dégagés de ce joueur qui répondent au filtre ; leur nombre est celui de « tapped this way ». */
  | { type: "engagerCeuxDuJoueur"; filtre: PermanentFilter }
  /** Liliana's Scrounger, SOLDIER Military Program : « put a loyalty counter on a Liliana planeswalker you control », « on each of up to two Soldiers you control » : choisis à la résolution, sans cibler. */
  | { type: "marquerAuChoix"; filtre: PermanentFilter; marqueur: string; nombre: Amount; jusqua?: number }
  /** Bleeding Effect, Concerted Effort : chaque mot-clé que porte une de ces cartes (`cimetiere`) ou créatures est donné à tes créatures jusqu'à la fin du tour. */
  | { type: "motsClesPartages"; motsCles: string[]; cimetiere?: true }
  /** Akroma, Vision of Ixidor : +1/+1 par mot-clé de la liste que porte chaque autre créature que tu contrôles. */
  | { type: "bonusParMotCle"; motsCles: string[] }
  /** Gluntch : des joueurs différents choisis l'un après l'autre, chacun fait la suite qui lui revient. */
  | { type: "joueursTourATour"; suites: { effets: Effect[] }[] }
  /** Atemsis : « you may reveal your hand. If cards with at least six different mana values are revealed this way, that player loses the game. » */
  | { type: "revelerPourVaincre"; valeurs: number }
  /** Auntie Ool : « draw a card if you control that creature. If you don't control it, its controller loses 1 life. » */
  | { type: "selonControleur"; oui: Effect[]; non: Effect[] }
  /** Steam Vines, Kudzu : « that player attaches ~ to a land of their choice » : le contrôleur du terrain engagé choisit (`facultatif` : « may »). */
  | { type: "deplacerAura"; /** Ce qui se passe avant : l'Aura reste en jeu même si son hôte part, les actions d'état attendent la fin de la résolution (704.4). */ avant: Effect[]; facultatif?: true }
  /** Crystalline Giant : une sorte de marqueur que la source n'a pas, prise au hasard dans la liste. */
  | { type: "marqueurAuHasard"; parmi: string[] }
  /** Bounty of the Luxa : « remove all flood counters from ~. If no counters were removed this way, … Otherwise, … ». */
  | { type: "retirerPuis"; marqueur: string; aucun: Effect[]; sinon: Effect[] }
  /** Aggression, Insubordination : seulement si la créature enchantée n'a pas attaqué ce tour. */
  | { type: "siHoteOisif"; effets: Effect[] }
  /** Effets sans paramètre, réunis en un seul membre : TypeScript refuse une union d'environ 1 000 membres (TS2590). */
  | {
      type:
        /** Ruhan of the Fomori, Raving Dead : « choose an opponent at random. ~ attacks that player this combat if able. » (508.1d) */
        | "attaquerAuHasard"
        /** Manabond : « you may reveal your hand and put all land cards from it onto the battlefield. If you do, discard your hand. » */
        | "poserSesTerrains"
        /** The Endstone : « your life total becomes half your starting life total, rounded up » (119.5). */
        | "moitieDesPvDeDepart"
        /** Sol'Kanar, Zuko : « exile ~, then return it to the battlefield under an opponent's control ». */
        | "revenirChezUnAdversaire"
        /** Omenpath Journey : « choose a card at random exiled with ~ and put it onto the battlefield tapped ». */
        | "exileeAuHasard"
        /** Kynaios and Tiro : « each player may put a land card from their hand onto the battlefield, then each opponent who didn't draws a card ». */
        | "terrainOuPioche"
        /** Disciple of Deceit : « you may discard a nonland card. If you do, search your library for a card with the same mana value ». */
        | "defausserPourChercher"
        /** Oskar, Rubbish Reclaimer : « you may cast it from your graveyard » : lancée pendant la résolution, en payant ses coûts (608.2g). */
        | "lancerLaDefaussee"
        /** Conspiracy Theorist : « you may exile one of them from your graveyard. If you do, you may cast it this turn. » */
        | "exilerUneDefaussee"
        /** Toluz : « exile them from your graveyard » : les cartes du lot, liées à la source (607.2a). */
        | "exilerLesDefaussees"
        /** Elemental Resonance : « add mana equal to enchanted permanent's mana cost » (106.8). */
        | "manaDuCoutEnchante"
        /** Profaner of the Dead : « return to their owners' hands all creatures your opponents control with toughness less than the exploited creature's toughness ». */
        | "renvoyerMoinsEndurantes"
        /** Defiant Vanguard : « destroy it and all creatures it blocked this turn ». */
        | "detruireSoiEtBloquees"
        /** Sengir, the Dark Baron : « you gain life equal to that player's life total as the turn began ». */
        | "vieDuPerdant"
        /** Kratos : « ~ deals damage to that player equal to the number of creatures that player controls that didn't attack this turn ». */
        | "blesserSelonSesRestees"
        /** Stuffy Doll : « it deals that much damage to the chosen player ». */
        | "blesserLeJoueurChoisi"
        /** Discover : « discover again for the same value » (701.57). */
        | "redecouvrir";
    };
