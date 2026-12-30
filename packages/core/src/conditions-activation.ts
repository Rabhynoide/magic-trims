/**
 * Conditions des « Activate only if … » (602.5b) que `parseStaticCondition` ne lit pas. Les faits publics du tour ou du combat sont aussi proposés
 * aux autres conditions (`parseConditionFait`) ; celles qui regardent les caractéristiques de la source (« if ~ is blue ») restent réservées aux
 * capacités activées : un effet statique de la source dépendrait de lui-même.
 */
import { ligneHorsChamp } from "./layers.js";
import { areTeammates } from "./modes.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";
import { filterHooks, type ConditionActivation, type StaticCondition } from "./statics-types.js";
import { numberOf } from "./statics-conditions.js";

const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const singulier = (np: string): string => np.replace(/(\S+)$/, (w) => (/ies$/.test(w) ? w.replace(/ies$/, "y") : w.replace(/s$/, "")));
const filtreDe = (np: string) => filterHooks.parse?.(np.replace(/^an? /i, "").trim()) ?? null;

type Lire = (text: string) => StaticCondition | null;

/** Faits publics : combat en cours, tour en cours, cimetière. */
export function parseConditionFait(texte: string, lire: Lire): StaticCondition | null {
  const t = texte.trim().replace(/\bthis (?:creature|artifact|enchantment|equipment|aura|vehicle|land|permanent)\b/gi, "~");
  let m: RegExpExecArray | null;
  // Arcum's Sleigh, Kjeldoran Guard : le joueur défenseur (802.2a : un seul d'entre eux suffit, au choix de celui qui active).
  if ((m = /^defending player controls (no |an? )(.+)$/i.exec(t))) {
    const aucun = /^no/i.test(m[1]!);
    const filtre = filtreDe(aucun ? singulier(m[2]!) : m[2]!);
    return filtre && { kind: "autreControle", qui: "defenseur", filtre, ...(aucun ? { aucun: true as const } : {}) };
  }
  // Groundling Pouncer : « an opponent controls a creature with flying ».
  if ((m = /^an opponent controls an? (.+? with .+)$/i.exec(t))) {
    const filtre = filtreDe(m[1]!);
    return filtre && { kind: "autreControle", qui: "adversaire", filtre };
  }
  // Blitzball : « an opponent was dealt combat damage by a legendary creature this turn ».
  if (/^an opponent was dealt combat damage by a legendary creature this turn$/i.test(t)) return { kind: "blesseParLegendaire" };
  // Lost Monarch of Ifnir.
  if ((m = /^a player was dealt combat damage by an? ([A-Z][a-z]+) this turn$/.exec(t))) return { kind: "blesseParLegendaire", sousType: m[1]! };
  // Idol of Oblivion : un jeton qui arrive sous votre contrôle est un jeton que vous avez créé (111.2, 701.7a).
  if (/^you(?:'ve| have)? created a token this turn$/i.test(t)) return { kind: "journal", fait: "arrive", min: 1, qui: "you", filtre: { types: [], notTypes: [], token: true } };
  // Master's Guide-Mural : « ~ or another artifact entered the battlefield under your control this turn ».
  if ((m = /^~ or another (\w+) entered(?: the battlefield)? under your control this turn$/i.exec(t))) {
    const autre = lire(`a ${m[1]!} entered the battlefield under your control this turn`) ?? lire(`an ${m[1]!} entered the battlefield under your control this turn`);
    return autre && { kind: "any", conds: [{ kind: "self", state: "enteredThisTurn" }, autre] };
  }
  if ((m = /^there are (\w+) or more permanent types among cards in your graveyard$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "typesPermanentsCimetiere", min: numberOf(m[1]!)! };
  // Nemesis Phoenix : « you're attacking two or more opponents ».
  if ((m = /^you(?:'re| are) attacking (\w+) or more opponents$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "adversairesAttaques", min: numberOf(m[1]!)! };
  // Sea Troll : « ~ blocked or was blocked by a blue creature this turn ».
  if ((m = /^~ blocked or was blocked by an? (white|blue|black|red|green) creature this turn$/i.exec(t))) return { kind: "aCroise", couleur: COULEURS[m[1]!.toLowerCase()]! };
  // The Biblioplex : « you have exactly zero or seven cards in hand ».
  if ((m = /^you have exactly (\w+) or (\w+) cards in hand$/i.exec(t))) {
    const ns = [m[1]!, m[2]!].map((w) => (/^zero$/i.test(w) ? 0 : numberOf(w)));
    return ns.some((n) => n === undefined) ? null : { kind: "any", conds: ns.map((n): StaticCondition => ({ kind: "player", whose: "you", stat: "hand", min: n!, max: n! })) };
  }
  // Puca's Eye : « there are five colors among permanents you control ».
  if (/^there are five colors among permanents you control$/i.test(t)) return { kind: "controlsEachColor" };
  if ((m = /^you control (\w+ or more) differently named (.+)$/i.exec(t))) return lire(`you control ${m[1]!} ${m[2]!} with different names`);
  if (/^at least one creature is blocking ~$/i.test(t)) return { kind: "self", state: "blocked" };
  // Churning Reservoir : marqueurs retirés, ou partis au cimetière avec le permanent.
  if ((m = /^an? ([^ ]+) counter was removed from a permanent you controlled this turn or a permanent with an? \1 counter on it was put into a graveyard this turn$/i.exec(t))) {
    const genre = m[1]!.toLowerCase();
    return { kind: "any", conds: [{ kind: "journal", fait: "marqueurOte", min: 1, qui: "you", genre }, { kind: "journal", fait: "part", min: 1, vers: "graveyard", avecMarqueur: genre }] };
  }
  // Cavernous Maw : « the number of other Caves you control plus the number of Cave cards in your graveyard is three or greater ».
  if ((m = /^the number of (other )?([A-Z][a-z]+)s you control plus the number of \2 cards in your graveyard is (\w+) or greater$/.exec(t)) && numberOf(m[3]!) !== undefined)
    return { kind: "sousTypeEtCimetiere", subtype: m[2]!, ...(m[1] ? { autre: true as const } : {}), min: numberOf(m[3]!)! };
  return null;
}

/** L'état de la source ou de son hôte, jugé au moment d'activer. */
export function parseConditionActivation(texte: string): StaticCondition | null {
  const t = texte.trim().replace(/\bthis (?:creature|artifact|enchantment|equipment|aura|vehicle|land|permanent)\b/gi, "~");
  let m: RegExpExecArray | null;
  const soi = (np: string): StaticCondition | null => {
    const filtre = filtreDe(np);
    return filtre && { kind: "soi", filtre };
  };
  if (/^~ is a creature$/i.test(t)) return { kind: "etatSource", etat: "creature" };
  if ((m = /^~ is(n't)? (white|blue|black|red|green|legendary)$/i.exec(t))) {
    const c = soi(`${m[2]!} permanent`);
    return c && m[1] ? { kind: "not", cond: c } : c;
  }
  if ((m = /^~ (has|doesn't have) (defender|flying)$/i.exec(t))) {
    const c = soi(`creature with ${m[2]!}`);
    return c && /^d/i.test(m[1]!) ? { kind: "not", cond: c } : c;
  }
  if (/^~ isn't enchanted$/i.test(t)) return { kind: "not", cond: { kind: "self", state: "enchanted" } };
  if ((m = /^there are no ([^ ]+) counters on ~$/i.exec(t))) return { kind: "selfCounters", counter: m[1]!.toLowerCase(), max: 0 };
  // Nature's Chosen : « enchanted creature is white and untapped ».
  if ((m = /^enchanted creature is (white|blue|black|red|green) and (untapped|tapped)$/i.exec(t))) {
    const filtre = filtreDe(`${m[2]!} ${m[1]!} creature`);
    return filtre && { kind: "hote", filtre };
  }
  // Rocket Launcher : le contrôle continu depuis le début du dernier tour de son contrôleur, comme le mal d'invocation (302.6).
  if (/^you(?:'ve| have) controlled ~ continuously since the beginning of your most recent turn$/i.test(t)) return { kind: "controleContinu" };
  return null;
}

export function conditionActivationHolds(g: GameState, cond: ConditionActivation, source: CardInstance): boolean {
  const moi = source.controllerId;
  const adversaire = (id: PlayerId) => id !== moi && !g.players[id]!.hasConceded && !areTeammates(g, id, moi);
  switch (cond.kind) {
    case "autreControle": {
      const attaques = new Set<string>(Object.values(g.combat?.attackers ?? {}));
      const qui = g.turnOrder.filter((id) => (cond.qui === "defenseur" ? attaques.has(id) : adversaire(id)));
      return qui.some((id) => g.players[id]!.zones.battlefield.some((x) => filterHooks.match?.(g, g.cards[x]!, cond.filtre, id)) !== !!cond.aucun);
    }
    case "blesseParLegendaire":
      return g.turnOrder.some((id) => {
        const b = g.players[id]!.combatDamagedBy;
        if (cond.sousType) return b?.turn === g.turn.number && b.sources.some((s) => s.subtypes.includes(cond.sousType!) || s.subtypes.includes("*"));
        return id !== moi && !areTeammates(g, id, moi) && b?.turn === g.turn.number && b.sources.some((s) => s.legendaire);
      });
    case "typesPermanentsCimetiere": {
      const lignes = g.players[moi]!.zones.graveyard.map((id) => g.cardData[g.cards[id]!.cardId]?.faces?.[g.cards[id]!.faceIndex]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      return ["Artifact", "Battle", "Creature", "Enchantment", "Land", "Planeswalker"].filter((t) => lignes.some((l) => new RegExp(`\\b${t}\\b`).test(l))).length >= cond.min;
    }
    case "adversairesAttaques":
      return new Set(Object.entries(g.combat?.attackers ?? {}).filter(([id, j]) => g.cards[id]?.controllerId === moi && g.players[j] && adversaire(j)).map(([, j]) => j)).size >= cond.min;
    case "aCroise":
      if (g.journalTour?.turn !== g.turn.number) return false;
      return g.journalTour.faits.some((f) => f.k === "bloque" && ((f.id === source.instanceId && !!f.face?.couleurs?.includes(cond.couleur)) || (f.face?.id === source.instanceId && !!f.couleurs?.includes(cond.couleur))));
    case "sousTypeEtCimetiere": {
      const p = g.players[moi]!;
      const filtre = filtreDe(`${cond.subtype}`);
      const carte = (id: string) => new RegExp(`\\b${cond.subtype}\\b`).test(ligneHorsChamp(g, g.cards[id]!).split("—")[1] ?? "");
      const enJeu = filtre ? p.zones.battlefield.filter((id) => !(cond.autre && id === source.instanceId) && filterHooks.match?.(g, g.cards[id]!, filtre, moi)).length : 0;
      return enJeu + p.zones.graveyard.filter(carte).length >= cond.min;
    }
    case "soi":
      return source.zone === "battlefield" && (filterHooks.match?.(g, source, cond.filtre, moi) ?? false);
    case "controleContinu":
      return source.zone === "battlefield" && !source.summoningSick;
  }
}
