/**
 * De quel objet parle « it », « that card », « that creature » ? (608.2c)
 *
 * « the number of counters on it / on that creature » : l'objet dont parle la phrase n'est pas toujours la source. Un éphémère ou un rituel ne
 * porte pas de marqueurs : c'est sa cible (Parting Thoughts, Flay Essence). Dans « Whenever a creature … dies, … for each counter on it », c'est
 * l'objet de l'événement (Cleopatra, The Ooze). Les lecteurs écrivent les marqueurs de la source ; la lecture est corrigée ici.
 */
import type { Effect, SpellEffects } from "./effects-types.js";

type Remplacant = (genre: string) => unknown;

/** Remplace, partout dans les effets, le décompte des marqueurs de la source. */
function remplacer(o: unknown, par: Remplacant): unknown {
  if (Array.isArray(o)) return o.map((v) => remplacer(v, par));
  if (!o || typeof o !== "object") return o;
  if ("q" in o) {
    const q = o.q as { counters?: string; count?: { kind?: string; counter?: string } };
    const genre = q.counters ?? (q.count?.kind === "selfCounters" ? q.count.counter : undefined);
    if (genre !== undefined) return { ...o, q: par(genre) };
  }
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, remplacer(v, par)]));
}

const DE_LA_CIBLE = /\bcounters? on (?:it|that (?:creature|permanent|planeswalker|artifact))\b/i;
/** Texte où le nom de la carte est déjà remplacé par « ~ ». */
const PARLE_DE_LA_SOURCE = /~|\bthis (?:creature|artifact|enchantment|land|permanent|vehicle|equipment|aura|token)\b/i;

/** Sort ou capacité dont la seule créature nommée est la cible : ses marqueurs au moment où l'effet s'applique, ou juste avant son départ (608.2h). */
export function marqueursDeLaCible(texte: string, lu: SpellEffects): void {
  // Shrine of Burning Rage : « It deals damage equal to the number of charge counters on it to any target » : aucune cible nommée avant « it », c'est la source.
  if (!/\btarget\b/i.test(texte.slice(0, Math.max(0, texte.search(DE_LA_CIBLE)))) || /^it\b/i.test(texte) || PARLE_DE_LA_SOURCE.test(texte)) return;
  const cible = lu.targets.findIndex((t) => t.permanent);
  if (cible >= 0) lu.effects = remplacer(lu.effects, (genre) => ({ marqueursDe: { cible, genre } })) as SpellEffects["effects"];
}

/** Capacité déclenchée par un autre objet (`evenement` : le texte de l'événement, `corps` : celui de l'effet). */
export function marqueursDeLObjet(evenement: string, corps: string, lu: SpellEffects): void {
  if (!/^(?:an?|another|one or more) .*\b(?:dies|leaves the battlefield|attacks alone)$/i.test(evenement) || !DE_LA_CIBLE.test(corps) || PARLE_DE_LA_SOURCE.test(corps)) return;
  lu.effects = remplacer(lu.effects, (genre) => ({ eventCounters: genre })) as SpellEffects["effects"];
}

/** « it », « that card » lus comme l'objet de l'événement alors que l'effet d'avant vient d'en nommer un autre. */
export function objetDeLaPhrasePrecedente(lu: SpellEffects): void {
  lu.effects = lu.effects.flatMap((e, i): Effect[] => {
    const avant = lu.effects[i - 1];
    // Restoration Angel, Displacer Kitten : « exile target …, then return it to the battlefield » : la carte que cette capacité vient d'exiler.
    if (e.type === "returnEventCard" && avant?.type === "exile") return [{ ...e, exilee: true }];
    // The Black Arrow : « If a Dragon is dealt damage this way, destroy it. » : la créature blessée.
    if (e.type === "destroyEvent" && e.target === undefined && e.ifTargetIs?.blesse) return [{ type: "destroy", target: e.ifTargetIs.target, ifTargetIs: e.ifTargetIs }];
    // Lifebane Zombie : « You choose a … card from it and exile that card. » : la carte choisie, exilée au lieu d'être défaussée.
    if (e.type === "chooseDiscard" && lu.effects[i + 1]?.type === "exileEventCard") return [{ ...e, exile: true }];
    if (e.type === "exileEventCard" && avant?.type === "chooseDiscard") return [];
    // Kitnap : « tap enchanted creature. … put three stun counters on it. » : la créature enchantée, pas l'Aura qui arrive.
    if (e.type === "counterEvent" && avant?.type === "tapAttached" && e.times === undefined) return [{ ...e, type: "counterAttached" } as Effect];
    return [e];
  });
}
