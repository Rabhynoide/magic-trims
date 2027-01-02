/**
 * Les statiques d'une sorte en vigueur : permanents, puis effets « until end of turn » de `GameState.statiquesTour`. Sans dépendance au réducteur, pour que les
 * lectures de base (`combat.ts`, `triggers-conditions.ts`) puissent s'en servir ; `remplacements-actifs.ts` y ajoute le nom de la source.
 */
import { withReadOnlyLayers } from "./layers.js";
import { aStatiqueImprime, staticsOf } from "./statics-acces.js";
import { staticConditionHolds } from "./statics-conditions.js";
import type { StaticAbility } from "./statics-types.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";

export interface StatiqueEnVigueur<K extends StaticAbility["kind"]> {
  s: Extract<StaticAbility, { kind: K }>;
  /** Identité stable de l'effet (614.5). */
  id: string;
  /** Le permanent qui porte l'effet, ou la source de l'effet du tour. */
  source: CardInstance;
  controllerId: PlayerId;
  /** Le nom de la source d'un effet du tour, tel que l'effet l'a retenu. */
  nomDEffet?: string;
  /** « The next time … » : à appeler quand l'effet s'applique (il est alors consommé). */
  consommer?: () => void;
}

/** Les statiques de ces sortes, conditions vérifiées ; `playerId` : seulement ceux que contrôle ce joueur. */
export function statiquesEnVigueur<K extends StaticAbility["kind"]>(g: GameState, playerId: PlayerId | undefined, ...kinds: K[]): StatiqueEnVigueur<K>[] {
  return withReadOnlyLayers(g, () => {
    const out: StatiqueEnVigueur<K>[] = [];
    const veut = (s: StaticAbility): s is Extract<StaticAbility, { kind: K }> => (kinds as string[]).includes(s.kind);
    for (const pid of playerId ? [playerId] : g.turnOrder) {
      const p = g.players[pid];
      if (!p || p.hasConceded) continue;
      for (const id of p.zones.battlefield) {
        const source = g.cards[id]!;
        if (source.faceDown || !aStatiqueImprime(g, source, ...kinds)) continue;
        staticsOf(g, source).forEach((s, i) => {
          if (!veut(s) || ("when" in s && s.when && !staticConditionHolds(g, s.when, source))) return;
          out.push({ s, id: `${s.kind}:${id}:${i}`, source, controllerId: pid });
        });
      }
    }
    for (const e of g.statiquesTour ?? []) {
      if ((playerId && e.controllerId !== playerId) || !veut(e.statique)) continue;
      const source = { ...(g.cards[e.source.instanceId] ?? e.source), controllerId: e.controllerId };
      out.push({ s: e.statique, id: `tour:${e.id}`, source, controllerId: e.controllerId, nomDEffet: e.sourceName, ...(e.uneFois ? { consommer: () => void (g.statiquesTour = (g.statiquesTour ?? []).filter((x) => x.id !== e.id)) } : {}) });
    }
    return out;
  });
}
