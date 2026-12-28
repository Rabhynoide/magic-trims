/**
 * « enchanted creature » dans l'effet d'une capacité de l'Aura (« {G}: Regenerate enchanted creature », « Sacrifice this Aura: Return enchanted creature to its
 * owner's hand »), lu comme l'objet de l'événement (« that creature », « it ») : tout ce que les lecteurs savent faire de lui vaut alors pour l'hôte, sans
 * effet propre. Dernier recours : seulement une capacité non lue autrement. `SpellEffects.hote` le dit à l'exécution, qui pose l'hôte dans `eventCardId`.
 *
 * L'hôte est celui que l'Aura a à la résolution, ou le dernier qu'elle a eu si elle a quitté le champ de bataille (608.2h : sacrifiée pour le coût).
 */
import type { Effect, SpellEffects } from "./effects-types.js";
import { sourceLastKnown } from "./statics.js";
import type { CardInstance, GameState, StackAbility } from "./types.js";

const HOTE = /(?<!\btarget |\ban |\ban untapped |\bnontoken )\b(?:enchanted|equipped) (creature|land|permanent|artifact|enchantment|planeswalker)\b/gi;
const PRONOM = /\b(?:it|its|that (?:creature|permanent|land|artifact|enchantment|card))\b/i;

/** Les écritures du corps où l'hôte devient « that creature » ou « it » ; aucune si un pronom d'avant parle déjà d'un autre objet. */
function ecritures(corps: string): string[] {
  HOTE.lastIndex = 0;
  const premier = HOTE.exec(corps);
  HOTE.lastIndex = 0;
  if (!premier || PRONOM.test(corps.slice(0, premier.index)) || /"/.test(corps)) return [];
  // Krovikan Plague : « … to any target. Put a -0/-1 counter on enchanted creature » : après une cible, « that creature » serait la cible.
  if (/\btarget\b/i.test(corps.slice(0, [...corps.matchAll(HOTE)].at(-1)!.index))) return [];
  const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const nomme = corps.replace(HOTE, (_, quoi: string) => `that ${quoi.toLowerCase()}`);
  const pronom = corps.replace(new RegExp(`${HOTE.source}('s)?`, "gi"), (_, _quoi: string, s?: string) => (s ? "its" : "it"));
  return [nomme, pronom].map(majuscule);
}

/** Relit le corps d'une capacité avec l'hôte comme objet de l'événement ; `null` si aucune écriture n'est lue entière. */
export function relireSurLHote<T extends { effects: SpellEffects }>(corps: string, lire: (texte: string) => T | null): T | null {
  for (const texte of ecritures(corps)) {
    const lu = lire(texte);
    if (!lu || lu.effects.unknown.length > 0 || (lu.effects.effects.length === 0 && !lu.effects.modes)) continue;
    const effects = remettreLHote(corps, lu.effects.effects);
    if (effects) return { ...lu, effects: { ...lu.effects, effects, hote: true } };
  }
  return null;
}

/** Les effets où « it » aurait désigné la source (l'Aura) sont rendus à l'hôte ; `null` si l'un d'eux ne sait parler que de la source. */
function remettreLHote(corps: string, effects: Effect[]): Effect[] | null {
  const infliges = /\benchanted (?:creature|permanent|land) deals\b/i.test(corps);
  // Les blessures viendraient à la fois de l'Aura et de l'hôte : on ne sait plus dire lesquelles.
  if (infliges && /(?:~|this aura) deals\b/i.test(corps)) return null;
  const nommeLAura = /~|\bthis aura\b/i.test(corps);
  const out: Effect[] = [];
  for (const e of effects) {
    // Parasitic Implant : « enchanted creature's controller sacrifices it ».
    if (e.type === "sacrificeSelf" && /\bcontroller sacrifices (?:it|that|enchanted)\b/i.test(corps)) out.push({ type: "sacrificeEvent", by: "controller" });
    // Dizzying Gaze : « Enchanted creature deals 1 damage to … » : la créature est la source des blessures (119.7).
    else if (infliges && (e.type === "damage" || (e.type === "damageGroup" && e.permanents.length === 0))) out.push({ ...e, fromEvent: true });
    else if (infliges && /damage|bite/i.test(e.type)) return null;
    else if (!nommeLAura && /"type":"\w*Self"|"(?:on|of|sur|de)":"(?:self|source)"|"(?:self|soi)":true/.test(JSON.stringify(e))) return null;
    else out.push(e);
  }
  return out;
}

/** Pose l'hôte comme objet de l'événement : à la mise sur la pile (cibles), puis au début de la résolution (l'Aura a pu bouger). */
export function poserHote(g: GameState, card: CardInstance, ability: StackAbility): void {
  const source = g.cards[ability.sourceId];
  const parti = sourceLastKnown(g, card);
  const id = parti ? parti.attachedTo : source?.zone === "battlefield" ? source.attachedTo : undefined;
  const hote = id ? g.cards[id] : undefined;
  // 400.7 : revenu ou parti ailleurs, l'hôte n'est plus le même objet ; seul son contrôleur d'alors reste connu.
  const autre = !hote || hote.zone !== "battlefield" || (parti && ability.eventCardId === id && ability.eventCardMoves !== undefined && ability.eventCardMoves !== (hote.moves ?? 0));
  if (autre) {
    if (ability.eventCardId) ability.eventCardId = "hôte parti";
    return;
  }
  ability.eventCardId = hote.instanceId;
  ability.eventCardMoves = hote.moves ?? 0;
  ability.eventZone = "battlefield";
  ability.eventControllerId = hote.controllerId;
}
