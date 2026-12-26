// Lecture des statiques qui donnent un mot-clé à coût alternatif (sneak, mayhem, freerunning, web-slinging) ; utilisées par `statics-cout-mot-cle.ts`.
// Seulement des types importés : ce module est chargé par `statics-lecture.ts`, au milieu du cycle des statiques.
import type { StaticAbility } from "./statics-types.js";

export type AltKeyword = "sneak" | "mayhem" | "freerunning" | "web-slinging";

/** Lecture des statiques qui donnent ces mots-clés, ou `null`. */
export function parseAltKeywordGrant(l: string): StaticAbility | null {
  const K = "(sneak|mayhem|freerunning|web-slinging)";
  let m: RegExpExecArray | null;
  // Ezio Auditore : « Assassin spells you cast have freerunning {B}{B}. »
  if ((m = new RegExp(`^([A-Z][a-z]+) spells you cast have ${K} ((?:\\{[^}]+\\})+)$`).exec(l)) && !/^(?:Artifact|Creature|Enchantment|Instant|Sorcery|Legendary|Historic|Colorless|Noncreature)$/.test(m[1]!)) return { kind: "grantAltKeyword", keyword: m[2] as AltKeyword, cost: m[3]!, subtype: m[1]! };
  // Amazing Spider-Man : « Each legendary spell you cast that's one or more colors has web-slinging {G}{W}{U}. »
  if ((m = new RegExp(`^each (legendary|artifact|creature|enchantment|instant|sorcery) spell you cast( that's one or more colors)? has ${K} ((?:\\{[^}]+\\})+)$`, "i").exec(l))) return { kind: "grantAltKeyword", keyword: m[3]!.toLowerCase() as AltKeyword, cost: m[4]!, type: m[1]!.toLowerCase(), ...(m[2] ? { colored: true } : {}) };
  // Green Goblin : « Each nonland card in your graveyard has mayhem. The mayhem cost is equal to its mana cost. »
  if ((m = new RegExp(`^each (nonland|artifact|creature|enchantment|instant|sorcery) card in your graveyard has ${K}\\. (?:the|its) \\2 cost is equal to its mana cost$`, "i").exec(l))) return { kind: "grantAltKeyword", keyword: m[2]!.toLowerCase() as AltKeyword, graveyard: true, ...(m[1]!.toLowerCase() === "nonland" ? {} : { type: m[1]!.toLowerCase() }) };
  // Ninja Teen : « Creature cards in your graveyard have sneak {3}{B}. », « You may cast creature spells from your graveyard using their sneak abilities. »
  if ((m = new RegExp(`^(artifact|creature|enchantment|instant|sorcery) cards in your graveyard have ${K} ((?:\\{[^}]+\\})+)$`, "i").exec(l))) return { kind: "grantAltKeyword", keyword: m[2]!.toLowerCase() as AltKeyword, cost: m[3]!, type: m[1]!.toLowerCase(), graveyard: true };
  if ((m = new RegExp(`^you may cast (artifact|creature|enchantment|instant|sorcery) spells from your graveyard using their ${K} abilities$`, "i").exec(l))) return { kind: "graveyardAltKeyword", keyword: m[2]!.toLowerCase() as AltKeyword, type: m[1]!.toLowerCase() };
  return null;
}
