import type { ActivationCost } from "./activated.js";
import { matchesPermanent } from "./effects-match.js";
import type { PermanentFilter, Target, TargetSpec } from "./effects-types.js";
import { legalTargets, targetName } from "./reducer-cibles.js";
import { opponentsOf } from "./reducer-degats.js";
import { emit } from "./reducer-instances.js";
import { ActionError } from "./reducer-types.js";
import { askReplacementChoice } from "./replacement.js";
import { nextRandom } from "./rng.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";

/** Elite Headhunter : « Sacrifice another creature or an artifact » : la source n'est permise que si elle remplit la description sans « another ». */
export function filtreASacrifier(g: GameState, source: CardInstance, cost: ActivationCost, playerId: PlayerId): PermanentFilter | undefined {
  return cost.sacrifice && cost.sacrificeSoi && !matchesPermanent(g, source, cost.sacrificeSoi, playerId) ? { ...cost.sacrifice, saufIds: [source.instanceId] } : cost.sacrifice;
}

/** Les emplacements que l'activateur remplit lui-même : ni ceux d'un adversaire (Arena), ni ceux tirés au hasard (Goblin Test Pilot), toujours en fin de liste. */
export const ciblesDeLActivateur = (specs: TargetSpec[]): TargetSpec[] => specs.filter((s) => !s.parAdversaire && !s.random);

/** 601.2c : les cibles qu'un adversaire désigné par l'activateur choisit, ou que le hasard tire, ajoutées à celles de l'activateur. */
export function ciblesDesAutres(g: GameState, specs: TargetSpec[], targets: Target[], playerId: PlayerId, sourceId: CardInstanceId, nom: string): Target[] {
  const siennes = ciblesDeLActivateur(specs);
  if (siennes.length === specs.length) return targets;
  if (targets.length !== siennes.length) throw new ActionError(`Choisis ${siennes.map((t) => `une cible (${t.label})`).join(", puis ")}.`);
  const out = [...targets];
  let qui: PlayerId | undefined;
  for (const spec of specs.slice(siennes.length)) {
    let choix = legalTargets(g, spec, playerId, sourceId);
    if (spec.random) {
      if (choix.length === 0) throw new ActionError(`Aucune cible possible (${spec.label}).`);
      const r = nextRandom(g.rngState);
      g.rngState = r.state;
      emit(g, { type: "action", action: "hasard", playerId });
      out.push(choix[Math.floor(r.value * choix.length)]!);
      continue;
    }
    if (spec.parControleurDe !== undefined) {
      const t = targets[spec.parControleurDe];
      if (t?.kind === "card") qui = g.cards[t.id]?.controllerId;
    }
    if (spec.adversaireAuChoix) qui = undefined;
    const sien = spec.permanent?.controller === "opponent" && !spec.adversaireAuChoix;
    const duJoueur = (id: PlayerId): Target[] => (sien ? choix.filter((t) => t.kind === "card" && g.cards[t.id]?.controllerId === id) : choix);
    const adversaires = opponentsOf(g, playerId).filter((p) => !p.hasConceded && duJoueur(p.id).length > 0);
    if (adversaires.length === 0) throw new ActionError(`Aucune cible possible (${spec.label}).`);
    if (qui && duJoueur(qui).length === 0) throw new ActionError(`Aucune cible possible (${spec.label}).`);
    qui ??= adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(playerId, `${nom} : quel adversaire choisit la cible ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), adversaires[0]!.id);
    const chooser: PlayerId = qui;
    choix = duJoueur(chooser);
    const cle = (t: Target): string => `${t.kind}:${t.id}`;
    const conseil = [...choix].sort((a, b) => valeurPourLui(g, b, chooser) - valeurPourLui(g, a, chooser))[0]!;
    const repondu = choix.length === 1 ? cle(choix[0]!) : askReplacementChoice(chooser, `${nom} : choisis la cible (${spec.label})`, choix.map((t) => ({ id: cle(t), label: targetName(g, t) })), cle(conseil));
    out.push(choix.find((t) => cle(t) === repondu)!);
  }
  return out;
}

/** La cible conseillée à l'adversaire qui choisit : d'abord ce qui n'est pas à lui. */
const valeurPourLui = (g: GameState, t: Target, playerId: PlayerId): number => (t.kind === "player" ? (t.id === playerId ? -50 : 1) : (g.cards[t.id]!.controllerId === playerId ? -50 : 0) + (g.cardData[g.cards[t.id]!.cardId]?.manaValue ?? 0));
