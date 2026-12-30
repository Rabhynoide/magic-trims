/**
 * Déclaration des attaquants (508.1) et des bloqueurs (509.1) : une action imposée par le tour (703.4), faite au début de l'étape,
 * avant que quiconque reçoive la priorité (508.2, 509.2). Tant qu'elle est attendue, personne ne lance de sort, n'active de capacité
 * ni ne fait d'action spéciale ; seules les capacités de mana restent permises au joueur qui déclare, si attaquer ou bloquer peut
 * demander du mana (508.1i, 509.1e). Ce qui s'est déclenché entre-temps attend la fin de la déclaration pour aller sur la pile (603.3).
 */
import { declarantsAttendus, defendingSide, pendingBlockers } from "./reducer-combat.js";
import { names } from "./reducer-divers.js";
import { samePriorityUnit } from "./reducer-instances.js";
import { ActionError } from "./reducer-types.js";
import { activePlayers } from "./reducer-verification.js";
import { attackTaxFor, blockTaxFor, combatTaxOn } from "./statics.js";
import { isCreature } from "./combat.js";
import type { CardInstance, GameState, PlayerState } from "./types.js";

/**
 * La déclaration que la partie attend, ou `null`. Avec un objet sur la pile (partie enregistrée par un moteur d'avant la version 337),
 * les joueurs ont la priorité : la pile se résout d'abord, puis la déclaration a lieu.
 */
export function declarationAttendue(g: GameState): "attaquants" | "bloqueurs" | null {
  if (!g.combat || g.stack.length > 0 || g.priority || g.declarationLibre) return null;
  if (g.turn.step === "declareAttackers") return g.combat.attackersDeclared ? null : "attaquants";
  if (g.turn.step === "declareBlockers") return pendingBlockers(g).length > 0 ? "bloqueurs" : null;
  return null;
}

const creaturesDe = (g: GameState, p: PlayerState): CardInstance[] => p.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c));

/** Attaquer ou bloquer peut-il coûter du mana à ce joueur (Ghostly Prison, War Cadence, Brainwash…) ? */
function declarerPeutCouterDuMana(g: GameState, actor: PlayerState, quoi: "attaquants" | "bloqueurs"): boolean {
  const duMana = (t: { generic: number; mana?: string }) => t.generic > 0 || !!t.mana;
  if (quoi === "attaquants") {
    const defenseurs = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !samePriorityUnit(g, id, actor.id));
    return creaturesDe(g, actor).some((c) => duMana(combatTaxOn(g, c, "attack")) || defenseurs.some((d) => duMana(attackTaxFor(g, d, false, c)) || duMana(attackTaxFor(g, d, true, c))));
  }
  const attaquants = Object.entries(g.combat!.attackers).filter(([id, d]) => g.cards[id]?.zone === "battlefield" && defendingSide(g, d).includes(actor.id)).map(([id]) => g.cards[id]!);
  return creaturesDe(g, actor).some((c) => attaquants.some((a) => duMana(combatTaxOn(g, c, "block", [a])) || duMana(blockTaxFor(g, c, a))));
}

function refus(g: GameState, actor: PlayerState, quoi: "attaquants" | "bloqueurs"): ActionError {
  const qui = quoi === "attaquants" ? activePlayers(g) : declarantsAttendus(g);
  if (!qui.some((p) => p.id === actor.id)) return new ActionError(`Attends la déclaration des ${quoi} de ${names(qui)} : tu pourras agir juste après.`);
  return new ActionError(
    quoi === "attaquants"
      ? "Déclare d'abord tes attaquants (ou aucun) : tu pourras agir juste après. Pour agir avant l'attaque, fais-le à l'étape de début de combat."
      : "Déclare d'abord tes bloqueurs (ou aucun) : tu pourras agir juste après. Pour agir avant les blocages, fais-le à l'étape des attaquants.",
  );
}

/** Le joueur peut-il lancer un sort, activer une capacité ou faire une action spéciale (117.1) : il a la priorité, et aucune déclaration n'est attendue ? */
export function assertPeutAgir(g: GameState, actor: PlayerState): void {
  if (g.priority && !samePriorityUnit(g, g.priority.playerId, actor.id)) {
    throw new ActionError(`Attends d'avoir la priorité (c'est à ${g.players[g.priority.playerId]!.name}).`);
  }
  const quoi = declarationAttendue(g);
  if (quoi) throw refus(g, actor, quoi);
}

/** Capacités de mana pendant une déclaration attendue : seulement le joueur qui déclare, et seulement si elle peut coûter du mana (508.1i, 509.1e). */
export function assertManaPermis(g: GameState, actor: PlayerState): void {
  const quoi = declarationAttendue(g);
  if (!quoi) return;
  const payeurs = quoi === "attaquants" ? activePlayers(g) : pendingBlockers(g);
  if (!payeurs.some((p) => p.id === actor.id) || !declarerPeutCouterDuMana(g, actor, quoi)) throw refus(g, actor, quoi);
}
