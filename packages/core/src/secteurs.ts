/**
 * Secteurs de Space Beleren (702.158, 704.5u) : alpha, bêta et gamma, une désignation que garde chaque créature tant qu'un permanent avec
 * « space sculptor », ou une capacité dont la source l'a, est là.
 */
import { isCreature } from "./combat.js";
import { editCard } from "./etat-copie.js";
import { cardName, log } from "./reducer-divers.js";
import { askReplacementChoice } from "./replacement.js";
import { staticsOfData, staticsOfKind } from "./statics-acces.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";

export type Secteur = NonNullable<CardInstance["secteur"]>;
export const SECTEURS: readonly Secteur[] = ["alpha", "beta", "gamma"];
export const nomDuSecteur = (s: Secteur): string => ({ alpha: "Alpha", beta: "Bêta", gamma: "Gamma" })[s];

/** Les joueurs qui contrôlent un sculpteur d'espace. */
function sculpteurs(g: GameState): Set<PlayerId> {
  const out = new Set<PlayerId>();
  for (const p of g.turnOrder) if (g.players[p]!.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, "sculpteurDEspace").length > 0)) out.add(p);
  return out;
}

/** 704.5u : les créatures sans secteur en reçoivent un, choisi par leur contrôleur ; 702.158b : sans plus aucun sculpteur, les désignations sont perdues. */
export function actionsDeSecteur(g: GameState, actions: (() => void)[]): void {
  const ceux = sculpteurs(g);
  if (ceux.size === 0) {
    const marquees = g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).filter((id) => g.cards[id]!.secteur);
    if (marquees.length === 0) return;
    const enPile = g.stack.some((id) => {
      const a = g.cards[id]?.ability;
      const source = a ? g.cards[a.sourceId] : undefined;
      return !!source && staticsOfData(g.cardData[source.cardId], a!.faceIndex).some((s) => s.kind === "sculpteurDEspace");
    });
    if (!enPile) for (const id of marquees) delete editCard(g, id).secteur;
    return;
  }
  const sans = (p: PlayerId) => g.players[p]!.zones.battlefield.filter((id) => !g.cards[id]!.secteur && isCreature(g, g.cards[id]!));
  if (!g.turnOrder.some((p) => sans(p).length > 0)) return;
  actions.push(() => {
    const i = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const ordre = g.turnOrder.map((_, k) => g.turnOrder[(i + k) % g.turnOrder.length]!);
    // Les joueurs sans sculpteur d'abord, puis les autres (704.5u).
    for (const p of [...ordre.filter((x) => !ceux.has(x)), ...ordre.filter((x) => ceux.has(x))]) {
      for (const id of sans(p)) {
        const nombre = (s: Secteur) => g.players[p]!.zones.battlefield.filter((x) => g.cards[x]!.secteur === s).length;
        const conseil = [...SECTEURS].sort((a, b) => nombre(a) - nombre(b))[0]!;
        const s = askReplacementChoice(p, `Dans quel secteur mettre ${cardName(g, g.cards[id]!)} ?`, SECTEURS.map((x) => ({ id: x, label: nomDuSecteur(x) })), conseil) as Secteur;
        editCard(g, id).secteur = s;
        log(g, null, `${g.players[p]!.name} met ${cardName(g, g.cards[id]!)} dans le secteur ${nomDuSecteur(s).toLowerCase()}.`);
      }
    }
  });
}
