/**
 * Capacités activées, suite (lecture `lecteurs/activees-suite.ts`, exécution `spell-exec/activees-suite.ts`).
 * Une carte défaussée, meulée, exilée, sacrifiée ou engagée pour payer le coût est connue par `StackAbility.coutCartes`.
 */
import type { StaticCondition } from "./statics-types.js";
import type { Effect, PermanentFilter } from "./effects-types.js";

/** Ce qui est comparé entre l'objet ciblé et le coût payé (608.2h), la réserve de mana ou toi. */
export type RelationDeCible = "memeValeurQueLeCout" | "memeNomQueLeCout" | "partageUnTypeAvecLeCout" | "valeurDeLaReserve" | "possedeeParToi" | "couleurLaPlusCommune";

export type EffectPart31 =
  /** Effets sans paramètre, réunis en un seul membre : TypeScript refuse une union d'environ 1 000 membres (TS2590). */
  | {
      type:
        /** Thanos : « choose odd or even. Destroy each other creature with mana value of the chosen quality » (zéro est pair). */
        | "detruirePairOuImpair"
        /** Skyship Weatherlight : une carte exilée avec la source, prise au hasard, va dans la main de son propriétaire. */
        | "exileeAuHasardEnMain"
        /** Dakra Mystic : chacun révèle le dessus de sa bibliothèque ; tu peux tout mettre au cimetière, sinon chacun pioche. */
        | "revelerDessusDeChacun"
        /** Credit Voucher : « shuffle any number of cards from your hand into your library, then draw that many cards ». */
        | "melangerMainPuisPiocher"
        /** Charmed Pendant : « for each colored mana symbol in the milled card's mana cost, add one mana of that color » (capacité de mana). */
        | "manaDeLaCarteDuCout"
        /** Tarnation Vista : « for each color among monocolored permanents you control, add one mana of that color » (capacité de mana). */
        | "manaDesMonocolores"
        /** Foraging Wickermaw : « ~ becomes that color until end of turn » : la couleur du mana que la capacité vient de produire. */
        | "prendreCouleurDuMana"
        /** The Celestus : « if it's night, it becomes day. Otherwise, it becomes night » (731). */
        | "basculerJourNuit"
        /** Northampton Farm : « return a creature card exiled with ~ to the battlefield under your control. Return each other card exiled with ~ to its owner's hand ». */
        | "uneExileeEtLeReste"
        /** Evershrike : « you may put an Aura card with mana value X or less from your hand onto the battlefield attached to it. If you don't, exile ~ ». */
        | "auraDeLaMainOuExil"
        /** Myojin of Grim Betrayal : les cartes de créature mises dans un cimetière ce tour, d'où que ce soit. */
        | "reanimerDuTour"
        /** Mordenkainen : « exchange your hand and library, then shuffle » (701.12). */
        | "echangerMainEtBibliotheque"
        /** Zareth San : « put this card from your hand onto the battlefield tapped and attacking » (508.4 : le joueur choisit ce qu'elle attaque). */
        | "arriverDeLaMainAttaquante"
        /** Cryptic Gateway : une carte de créature de ta main qui partage un type de créature avec chaque créature engagée pour le coût. */
        | "poserSelonLesEngagees"
        /** Double the number of each kind of counter you have (Aetheric Amplifier). */
        | "doublerMesMarqueurs";
    }
  /** Hisoka, Jester's Scepter, Holistic Wisdom, Glissa Sunseeker, Saffi : la suite n'a lieu que si la cible répond à cette relation, vérifiée à la résolution. */
  | { type: "siCible"; target: number; relation: RelationDeCible; effets: Effect[] }
  /** Acorn Catapult, Arcum Dagsson, Cybernetica : le contrôleur du permanent visé (dernière information connue) ou le joueur visé fait la suite. */
  | { type: "faitParVise"; target: number; effets: Effect[] }
  /** Arcum Dagsson, Goblin Welder : « target artifact creature's controller sacrifices it » (701.21a : le contrôleur seul peut sacrifier). */
  | { type: "faireSacrifier"; target: number }
  /** Pendant of Prosperity : « ~'s owner draws a card, then that player may … ». */
  | { type: "faitParProprietaire"; effets: Effect[] }
  /** Angrath, Minotaur Pirate : « ~ deals damage to that player equal to their total power » : celle des créatures détruites juste avant. */
  | { type: "blesserForceDetruite"; target: number }
  /** Watchers of the Dead : « each opponent chooses two cards in their graveyard and exiles the rest ». */
  | { type: "garderAuCimetiere"; nombre: number }
  /** Wand of Denial. */
  | { type: "dessusPayerPourMeuler"; target: number; pv: number }
  /** Sivriss : « for each opponent, you mill a card, then return that card from your graveyard to your hand unless that player pays 3 life ». */
  | { type: "meulerParAdversaire"; pv: number }
  /** Orcish Librarian : regarder N cartes du dessus, en exiler M au hasard, remettre le reste dans l'ordre voulu. */
  | { type: "dessusExilAuHasard"; regarder: number; exiler: number }
  /** Phyrexian Grimoire : « target opponent chooses one of the top two cards of your graveyard. Exile that card and put the other one into your hand » (404.2). */
  | { type: "dessusDuCimetiereAuChoix"; target: number }
  /** Rakdos Augermage : chacun révèle sa main et défausse la carte que l'autre choisit. */
  | { type: "defausseCroisee"; target: number }
  /** Soldevi Adnate : « add an amount of {B} equal to the sacrificed creature's mana value » (capacité de mana). */
  | { type: "manaValeurSacrifiee"; couleur: string }
  /** Sage of Hours : « for each five counters removed this way, take an extra turn after this one ». */
  | { type: "tourParPaquet"; de: number }
  /** Ashling the Pilgrim : « remove all +1/+1 counters from ~, and it deals that much damage to each creature and each player ». */
  | { type: "retirerPuisBlesserTout"; marqueur: string }
  /** Whipkeeper : « ~ deals damage to target creature equal to the damage already dealt to it this turn ». */
  | { type: "blesserDuDejaSubi"; target: number }
  /** Heretic's Punishment : « ~ deals damage to that permanent or player equal to the greatest mana value among the milled cards ». */
  | { type: "blesserPlusGrandeMeulee"; target: number }
  /** Guinan : « if you put two or more +1/+1 counters on creatures this way, … » : le nombre de marqueurs réellement mis par `marquer`. */
  | { type: "marquerPuisSi"; marquer: Effect[]; marqueur: string; seuil: number; effets: Effect[] }
  /** Portent Tracker : « if an opponent protects it, remove a defense counter from it. Otherwise, put a defense counter on it ». */
  | { type: "defenseSelonProtecteur"; target: number }
  /** Jhoira of the Ghitu : N marqueurs de temps sur la carte exilée pour le coût, qui gagne la suspension si elle ne l'a pas (702.62). */
  | { type: "suspendreLaCarteDuCout"; nombre: number }
  /** Zimone and Dina : « if [condition], repeat this process once » : la condition est vérifiée après la première fois. */
  | { type: "repeterSiCondition"; cond: StaticCondition; effets: Effect[] }
  /** Sequestered Stash : « you may put an artifact card from your graveyard on top of your library ». */
  | { type: "duCimetiereSurLeDessus"; filtre: PermanentFilter }
  /** Linessa, Teferi : ce joueur renvoie en main un de ses permanents par filtre, l'un après l'autre. */
  | { type: "renvoyerLesSiens"; target: number; filtres: PermanentFilter[] }
  /** Teferi, Temporal Pilgrim : « then they shuffle each nonland permanent they control into its owner's library ». */
  | { type: "melangerLesSiens"; target: number; filtre: PermanentFilter }
  /** Tariel : « choose a creature card at random from target opponent's graveyard. Put that card onto the battlefield under your control ». */
  | { type: "auHasardDuCimetiere"; target: number; filtre: PermanentFilter }
  /** Rakdos Riteknife : ce joueur sacrifie autant de permanents de son choix que la source avait de marqueurs (608.2h). */
  | { type: "sacrifierParMarqueur"; target: number; marqueur: string }
  /** Animation Module, Dathon : « choose a counter on target permanent or player. Give that permanent or player another counter of that kind ». */
  | { type: "encoreUnMarqueur"; target: number }
  /** Resourceful Defense, Black Panther : des marqueurs passent d'une cible à l'autre (122.5) ; `tous` d'une sorte, sinon au choix ; `ensuite` : si au moins un est passé, le nombre est « that much ». */
  | { type: "passerDesMarqueurs"; de: number; vers: number | "source"; sorte?: string; nombre?: number; ensuite?: Effect[] }
  /** Nahiri, Winter Soldier : « you may attach an Equipment you control to it » : le jeton créé juste avant, ou la source. */
  | { type: "attacherUnEquipement"; a: "source" | "cree" }
  /** Outpace Oblivion : « ~ deals 2 damage to each player who doesn't have max speed ». */
  | { type: "blesserSansVitesseMax"; nombre: number }
  /** Alluring Siren : « target creature an opponent controls attacks you this turn if able » (508.1d). */
  | { type: "obligerAAttaquerToi"; target: number }
  /** Stormscale Anarch, Storm Elemental : ce qui se passe si la carte donnée pour le coût répond au filtre, et sinon. */
  | { type: "selonLaCarteDuCout"; filtre: PermanentFilter; oui: Effect[]; non: Effect[] }
  /** Baba Lysaga : « if there were three or more card types among the sacrificed permanents, … ». */
  | { type: "selonTypesSacrifies"; nombre: number; effets: Effect[] }
  /** Fiery Bombardment : autant de blessures que de symboles de cette couleur dans le coût de la créature sacrifiée. */
  | { type: "blesserSymbolesDuCout"; target: number; couleur: string }
  /** Jolrael : « all lands target player controls become 3/3 creatures until end of turn. They're still lands ». */
  | { type: "animerLesSiens"; target: number; filtre: PermanentFilter; force: number; endurance: number }
  /** Kayla's Music Box : « until end of turn, you may play cards you own exiled with ~ » ; `une` : Muse Vessel, celle que tu choisis. */
  | { type: "jouerLesLiees"; une?: true }
  /** Soul Ransom : « ~'s controller sacrifices it, then draws two cards » : activée par un adversaire, la suite est faite par le contrôleur de la source. */
  | { type: "controleurSacrifieEtPioche"; nombre: number }
  /** Arcane Lighthouse : « until end of turn, creatures your opponents control lose hexproof and shroud and can't have hexproof or shroud » : ceux présents à la résolution (611.2c). */
  | { type: "perdMotsClesFixes"; filtre: PermanentFilter; motsCles: string[] }
  /** « You may … » : le contrôleur choisit à la résolution (608.2d). */
  | { type: "facultatif"; question: string; effets: Effect[] }
  /** Cellar Door : la carte du dessous de la bibliothèque au cimetière (ce n'est pas meuler, 701.17a), puis la suite si c'est une carte de créature. */
  | { type: "dessousAuCimetiere"; target: number; siCreature: Effect[] }
  /** Banshee : la moitié de X arrondie à l'inférieur à la cible, la moitié arrondie au supérieur à toi. */
  | { type: "blesserMoitieDeX"; target: number };
