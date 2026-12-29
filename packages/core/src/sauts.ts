/**
 * Étapes et phases sautées (500.11, 614.10) : « Target player skips their next draw step » (Fatigue), « skips their next combat phase » (Blinding Angel),
 * « skips all combat phases of their next turn » (False Peace), « Players skip their upkeep steps » (Eon Hub), « Skip your draw step » (Solitary Confinement).
 * Une étape sautée n'a pas lieu du tout : ni action de tour, ni déclencheur « au début de », ni priorité (614.10a : on saute la prochaine qui aurait eu lieu).
 * L'étape de dégagement garde son compteur (`skipUntapSteps`) : elle ouvre le tour, et rien n'y demande la priorité.
 */
import { staticConditionHolds, skipsDrawStep, staticsOfKind } from "./statics.js";
import type { GameState, PhaseSautable, PlayerId } from "./types.js";

export const NOM_PHASE: Record<PhaseSautable | "untap", string> = { untap: "étape de dégagement", upkeep: "étape d'entretien", draw: "étape de pioche", combat: "phase de combat", main: "phase principale" };

/** Un statique fait-il sauter cette étape à ce joueur (Stasis, Eon Hub : tous les joueurs) ? */
export function etapeSauteeParStatique(g: GameState, playerId: PlayerId, etape: "untap" | "upkeep"): boolean {
  return g.turnOrder.some((id) =>
    g.players[id]!.zones.battlefield.some((c) => {
      const source = g.cards[c]!;
      return staticsOfKind(g, source, "sauteEtape").some((s) => s.kind === "sauteEtape" && s.etape === etape && (s.tous || id === playerId) && (!s.when || staticConditionHolds(g, s.when, source)));
    }),
  );
}

/** Le tour de ces joueurs commence : « … of their next turn » désigne maintenant ce tour ; ce qui visait un tour passé est oublié. */
export function sautsAuDebutDuTour(g: GameState, actifs: PlayerId[]): void {
  for (const p of Object.values(g.players)) {
    if (!p.sautsPhase) continue;
    p.sautsPhase = p.sautsPhase
      .map((s) => (s.tour === "prochain" && actifs.includes(p.id) ? { ...s, tour: g.turn.number } : s))
      .filter((s) => typeof s.tour !== "number" || s.tour >= g.turn.number);
    if (p.sautsPhase.length === 0) delete p.sautsPhase;
  }
}

/** Cette étape ou phase doit-elle être sautée par l'un des joueurs actifs (805.4 : l'équipe la saute ensemble) ? Le saut « de la prochaine » est alors consommé. */
export function sauteMaintenant(g: GameState, actifs: PlayerId[], quoi: PhaseSautable): boolean {
  if (actifs.some((id) => (quoi === "draw" ? skipsDrawStep(g, id) : quoi === "upkeep" && etapeSauteeParStatique(g, id, "upkeep")))) return true;
  let saute = false;
  for (const id of actifs) {
    const p = g.players[id]!;
    const i = (p.sautsPhase ?? []).findIndex((s) => s.quoi === quoi && (s.tour === undefined || s.tour === g.turn.number));
    if (i < 0) continue;
    saute = true;
    if (!p.sautsPhase![i]!.toutes) p.sautsPhase = p.sautsPhase!.filter((_, j) => j !== i);
    if (p.sautsPhase!.length === 0) delete p.sautsPhase;
  }
  return saute;
}
