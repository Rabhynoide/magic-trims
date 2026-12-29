import type { FormeEnPlus } from "./forme-en-plus.js";
import { RE_EN_PLUS } from "./motifs-phrases.js";
import { parseStaticCondition } from "./statics-conditions.js";
import { parsePermanentSubject } from "./statics-filtres.js";
import { filterHooks } from "./statics-types.js";
import type { StaticAbility, StaticCondition, StatiqueEnPlus } from "./statics-types.js";

type Donnes = StatiqueEnPlus & { keywords: string[]; power: number; toughness: number; addTypes?: string[]; grantText?: string[] };

/** La forme lue, en champs d'effet statique ; `null` si une valeur dépend d'un X. */
function donnes(f: FormeEnPlus): Donnes | null {
  const { base } = f;
  // Choix ou retraits que seuls les effets à résolution appliquent.
  if (f.auChoix || f.sansTypes || f.terrain) return null;
  if (base && ("compte" in base || typeof base.power !== "number" || typeof base.toughness !== "number")) return null;
  return {
    keywords: f.keywords ?? [],
    power: f.bonus?.power ?? 0,
    toughness: f.bonus?.toughness ?? 0,
    ...(f.subtypes ? { addTypes: f.subtypes } : {}),
    ...(f.types ? { addCardTypes: f.types } : {}),
    ...(f.legendary ? { legendary: true as const } : {}),
    ...(f.addColors ? { addColors: f.addColors } : {}),
    ...(f.setColors ? { setColors: f.setColors } : {}),
    ...(base ? { basePT: base as { power: number; toughness: number } } : {}),
    ...(f.perdTout ? { loseAll: true } : {}),
    ...(f.abilities ? { grantText: f.abilities } : {}),
  };
}

const RE_AUSSI = /\. The same is true for (creature|permanent) spells you control and (?:creature|nonland permanent) cards you own that aren't on the battlefield\.?$/i;

/**
 * Statiques « X is / are … in addition to its / their other colors and types » (couches 4 à 7c), dernier recours de `parseStaticLine` : le permanent
 * équipé ou enchanté, un groupe, ou la source (« As long as …, it's a 0/0 creature in addition to its other types »).
 */
export function parseStatiqueEnPlus(ligne: string): StaticAbility | null {
  if (!RE_EN_PLUS.test(ligne)) return null;
  let l = ligne.trim().replace(/\.$/, "");
  let sortsAussi: "creature" | "permanent" | undefined;
  const aussi = RE_AUSSI.exec(l);
  if (aussi) {
    sortsAussi = aussi[1]!.toLowerCase() as "creature" | "permanent";
    l = l.slice(0, aussi.index);
  }
  // Draconic Destiny : « …. It's a Dragon in addition to its other types » : une seconde phrase sur le même objet.
  l = l.replace(/(\.?"?)\. (?:It's|They're) (?=[^."]+ in addition to )/, "$1 and is ").replace(/(\.")\s+(?:It's|They're) (?=[^."]+ in addition to )/, "$1 and is ");
  let quand: string | undefined;
  let m: RegExpExecArray | null;
  if ((m = /^as long as ([^,]+), (.+)$/i.exec(l))) [quand, l] = [m[1]!, m[2]!];
  else if ((m = /^during your turn, (.+)$/i.exec(l))) [quand, l] = ["it's your turn", m[1]!];
  l = l.replace(/^(it|he|she)'s /i, "$1 is ");
  const phrase = /^(.+?) (?=(?:gets?|has|have|is|are|loses?) )(.+)$/i.exec(l);
  if (!phrase) return null;
  const sujet = phrase[1]!;
  // Nylea's Presence : « Enchanted land is every basic land type in addition to its other types » (305.6 : et leurs capacités de mana).
  if (/^enchanted land$/i.test(sujet) && /^is every basic land type in addition to its other types$/i.test(phrase[2]!)) return { kind: "attached", keywords: [], power: 0, toughness: 0, tousTerrains: true };
  const forme = filterHooks.formeEnPlus?.(phrase[2]!) ?? null;
  const d = forme ? donnes(forme) : null;
  if (!d) return null;
  const hote = /^(?:enchanted|equipped) (?:creature|permanent|land|artifact)$/i;
  if (hote.test(sujet)) return quand || sortsAussi ? null : { kind: "attached", ...d };
  // Aerial Modification : « As long as enchanted permanent is a Vehicle, it's a creature in addition to its other types ».
  const siHote = quand ? /^(?:enchanted|equipped) (?:creature|permanent) is an? ([A-Z][a-z]+)$/.exec(quand) : null;
  if (siHote && /^it$/i.test(sujet)) return { kind: "attached", ...d, ifHost: { subtype: siHote[1]! } };
  const condition: StaticCondition | null | undefined = quand ? parseStaticCondition(quand.replace(/^~ has\b/i, "it has")) : undefined;
  if (condition === null) return null;
  if (/^(?:~|it|he|she)$/i.test(sujet)) return condition && !sortsAussi ? { kind: "conditionalSelf", condition, ...d } : null;
  // Life and Limb : « All Forests and all Saprolings » : deux groupes.
  const groupe = (t: string) => parsePermanentSubject(t) ?? parsePermanentSubject(`${t.replace(/^(?:all|each) /i, "")} on the battlefield`);
  const filters = sujet.replace(/^(non[a-z]+), (?=non)/i, "$1 ").split(/ and (?=all )/i).map((t) => groupe(t));
  if (!filters.every((f): f is NonNullable<typeof f> => !!f)) return null;
  return { kind: "anthem", filters, ...d, ...(condition ? { when: condition } : {}), ...(sortsAussi ? { sortsAussi } : {}) };
}
