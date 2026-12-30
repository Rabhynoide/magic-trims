import type { Amount } from "./effects-types-quantites.js";
import type { Effect, PermanentFilter } from "./effects-types.js";

/** Capacités activées et de loyauté : lecture `lecteurs/activees.ts`, exécution `spell-exec/activees.ts`. */
export type EffectPart25 =
  /** Asmodeus, Bag of Holding, Cold Storage, Endless Sands, Synod Sanctum : « return all cards / each creature card exiled with ~ … » ; `tien` : sous le contrôle de celui qui l'exécute. */
  | { type: "exileesReviennent"; vers: "hand" | "battlefield"; tien?: true; /** The Spot : seulement si la carte de l'événement vient d'aller dans une bibliothèque. */ siRangee?: true; /** Realm Razer : « … tapped ». */ engagees?: true; filtre?: PermanentFilter; /** « … and you lose that much life ». */ perte?: true }
  /** Balan : « attach all Equipment you control to ~ » (301.5). */
  | { type: "attacherMesEquipements" }
  /** Evra, Tree of Redemption, Tree of Perdition : « exchange your life total with ~'s toughness » (701.12, 119.7) : le total de points de vie du joueur et la force ou l'endurance de la source. */
  | { type: "echangerPv"; qui: number | "you"; stat: "power" | "toughness" }
  /** Gomazoa, Vortex Elemental, Void Stalker, Floodpits Drowner : la source et ces créatures vont dans la bibliothèque de leur propriétaire, qui la mélange. */
  | { type: "melangerAvecSource"; cible?: number; bloc?: "bloquees" | "lesDeux"; /** Gandalf : puis son propriétaire pioche autant de cartes. */ pioche?: number }
  /** Crown of the Ages, Autumn-Tail : « attach target Aura attached to a creature to another creature » ; Nomad Mythmaker : la carte d'Aura visée arrive attachée à une créature que tu contrôles (303.4f). */
  | { type: "auraVersHote"; aura: number }
  /** Grenzo, Cellar Door : « put the bottom card of your library into your graveyard. If it's a creature card …, … » ; `deSource` : de force au plus celle de la source, mise sur le champ de bataille. */
  | { type: "carteDuDessous"; joueur?: number; puis: Effect[]; reanimer?: true }
  /** Bookwurm, Screaming Swarm : « put this card from your graveyard into your library third from the top ». */
  | { type: "duCimetiereVersBibliotheque"; rang: number; /** Kogla and Yidaro : mélangée dedans. */ melange?: true }
  /** Aven Soulgazer, Smoke Teller : « look at target face-down creature » (708.5). */
  | { type: "regarderFaceCachee"; target: number }
  /** Tasigur : « return a nonland card of an opponent's choice from your graveyard to your hand » : tu désignes l'adversaire, il choisit la carte (608.2d). */
  | { type: "carteAuChoixDUnAdversaire"; filtre: PermanentFilter }
  /** Tinybones : « each opponent with no cards in hand loses 10 life ». */
  | { type: "perteMainVide"; pv: number }
  /** Pippin : « gains protection from the card type of your choice until end of turn » (702.16). */
  | { type: "protectionTypeAuChoix"; target: number }
  /** Zameck Guildmage, Combine Guildmage : « this turn, each creature you control enters with an additional +1/+1 counter on it » ; War Cadence, War Tax : la règle de ce tour, X remplacé par sa valeur (611.2c : elle vaut pour tous, présents ou non). */
  | { type: "regleDeCeTour"; texte: string }
  /** Riptide Mangler : « ~'s base power becomes equal to target creature's power » (sans durée : 611.2a), PuPu UFO (« until end of turn »), Arni. */
  | { type: "forceDeBaseDevient"; valeur: Amount }
  /** Planeswalker's Favor, Planeswalker's Scorn : l'adversaire visé révèle une carte au hasard ; la créature visée gagne ou perd autant que sa valeur de mana. */
  | { type: "revelerHasardPuisBonus"; joueur: number; creature: number; signe: 1 | -1 }
  /** Zack Fair : « put ~'s counters on that creature » (122.8 : ceux qu'il avait en quittant le champ de bataille). */
  | { type: "marqueursDeLaSourceVers"; target: number };
