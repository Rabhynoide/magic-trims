import { type Effect, type Target } from "./effects.js";
import { kickConditionHolds } from "./statics.js";
import { type CardInstance, type GameState, type PlayerState } from "./types.js";
import { villainChoosers } from "./reducer-effets.js";
import { choixRepartition } from "./reducer-choix-repartition.js";
import { choixSanctions } from "./reducer-choix-sanctions.js";
import { choixJoueurs } from "./reducer-choix-joueurs.js";
import { choixExilTemps } from "./reducer-choix-exil-temps.js";
import { choixPermanents } from "./reducer-choix-permanents.js";
import { choixMain } from "./reducer-choix-main.js";
import { choixChacun } from "./reducer-choix-chacun.js";
import { choixBibliotheque } from "./reducer-choix-bibliotheque.js";
import { choixRecherche } from "./reducer-choix-recherche.js";

/** Ce que partagent les étapes de `startCardChoice` (une par famille de choix, modules reducer-choix-*.ts). */
export interface ContexteChoix {
  g: GameState;
  card: CardInstance;
  effects: Effect[];
  targets: Target[];
  legal: boolean[];
  controller: PlayerState;
}

const ETAPES: ((c: ContexteChoix, effect: Effect, index: number) => boolean | undefined)[] = [
  choixRepartition,
  choixSanctions,
  choixJoueurs,
  choixExilTemps,
  choixPermanents,
  choixMain,
  choixChacun,
  choixBibliotheque,
  choixRecherche,
];

/**
 * Un effet qui demande de choisir des cartes (recherche dans la bibliothèque,
 * carte d'une main révélée) : la résolution attend le choix du contrôleur.
 */
export function startCardChoice(g: GameState, card: CardInstance, effects: Effect[], targets: Target[], legal: boolean[]): boolean {
  const controller = g.players[card.controllerId]!;
  const c: ContexteChoix = { g, card, effects, targets, legal, controller };
  for (const [index, effect] of effects.entries()) {
    // Kicker (702.33) : un effet réservé au sort avec ou sans kicker ne demande rien s'il n'aura pas lieu (Grow from the Ashes).
    if (!card.ability && (!kickConditionHolds(card, effect) || (effect.ifNotKicked && card.kicked))) continue;
    // Monarque, initiative, donjon terminé (« If you've completed a dungeon, untap all creatures you control instead ») : un effet qui n'aura pas lieu ne demande rien.
    if (effect.ifDesignation) {
      const d = effect.ifDesignation;
      const has = d.which === "monarch" ? g.monarch === controller.id : d.which === "initiative" ? g.initiative === controller.id : (controller.completedDungeons?.length ?? 0) > 0;
      if (has === !!d.not) continue;
    }
    // Choix scélérat : un effet d'une option que personne n'a prise ne demande rien (ses choix viennent après ceux du choix scélérat).
    if (effect.villain && card.choices?.[effect.villain.index] && villainChoosers(g, card, { villain: effect.villain.index, option: effect.villain.option }).length === 0) continue;
    // Les étapes, dans l'ordre : chacune rend true (choix demandé), false (effet suivant) ou undefined (étape suivante).
    for (const etape of ETAPES) {
      const r = etape(c, effect, index);
      if (r === true) return true;
      if (r === false) break;
    }
  }
  return false;
}
