/**
 * Suites de « blocks / becomes blocked » sur l'autre créature
 *
 * Lecture de dernier recours de `parseSpellEffects` (`effects.ts`, juste avant les capacités retardées : une lecture existante ne change jamais) : « that creature » d'un déclencheur est lu comme un groupe
 * d'un seul objet (`PermanentFilter.objets`), ce qui ouvre tous les effets de groupe (« that creature loses first strike until end of turn »,
 * « destroy both creatures », « ~ and that creature phase out ») sans option par effet ; « target creature becomes blocked » (509.1h).
 * Les autres lecteurs lisent la phrase réécrite (`autres`). Effet produit en propre : `devientBloquee`, `changerCouleur`, `perdMotsCles`.
 */
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { knownKeyword } from "../effects-support.js";
import type { Lecteur, Lecture } from "./contexte.js";

const PLURIEL: [RegExp, string][] = [
  [/\bgets\b/, "get"],
  [/\bgains\b/, "gain"],
  [/\bloses\b/, "lose"],
  [/\bbecomes\b/, "become"],
  [/\bphases\b/, "phase"],
  [/\bassigns\b/, "assign"],
  [/\bdoesn't\b/, "don't"],
];
const auPluriel = (s: string): string => PLURIEL.reduce((t, [re, mot]) => t.replace(re, mot), s);

/** Relit la phrase réécrite, dans le même contexte ; rétablit tout si aucun lecteur ne la lit. */
export function relire(c: Lecture, phrase: string, autres: () => readonly Lecteur[]): boolean {
  const s = c.s;
  const { effects, targets, unknown } = c.result;
  const avant = [effects.length, targets.length, unknown.length] as const;
  c.s = phrase;
  if (autres().some((lire) => lire(c)) && unknown.length === avant[2] && effects.length > avant[0]) return true;
  c.s = s;
  effects.length = avant[0];
  targets.length = avant[1];
  unknown.length = avant[2];
  return false;
}

export function lireFaceAFace(autres: () => readonly Lecteur[]): Lecteur {
  return (c) => {
    const { s, result } = c;
    if (/["•]/.test(s)) return false;
    let m: RegExpExecArray | null;
    // Curtain of Light, Trap Runner : « Target unblocked attacking creature becomes blocked » ; Fog Patch : « Attacking creatures become blocked » (509.1h).
    if ((m = /^target (.+?) becomes blocked$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) return false;
      result.effects.push({ type: "devientBloquee", target: c.target({ label: permanentLabel(filter), permanent: filter }) });
      return true;
    }
    if ((m = /^(.+) become blocked$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) return false;
      result.effects.push({ type: "devientBloquee", filter });
      return true;
    }
    // Tam, Mindful First-Year : « Target creature you control becomes all colors until end of turn » ; « ~ becomes the color of your choice until end of turn » (613.1e).
    if ((m = /^(?:target (.+?)|(~)) becomes? (white|blue|black|red|green|colorless|all colors|the color of your choice)( until end of turn)?$/i.exec(s))) {
      const mot = m[3]!.toLowerCase();
      const couleurs: Record<string, string[]> = { white: ["W"], blue: ["U"], black: ["B"], red: ["R"], green: ["G"], colorless: [], "all colors": ["W", "U", "B", "R", "G"] };
      const filter = m[1] ? parsePermanentFilter(m[1]) : null;
      if (m[1] && !filter) return false;
      const sur = filter ? { target: c.target({ label: permanentLabel(filter), permanent: filter }) } : { soi: true as const };
      result.effects.push({ type: "changerCouleur", ...sur, colors: couleurs[mot] ?? [], ...(couleurs[mot] ? {} : { auChoix: true }), ...(m[4] ? {} : { duration: "forever" as const }) });
      return true;
    }
    // Groupes : « creatures you control phase out » (702.26), « … lose all abilities until end of turn » (613.1f).
    const groupe = (texte: string) => (/\btarget\b|^(?:it|that|this|those|they|he|she|~)\b/i.test(texte) ? null : parsePermanentFilter(texte.replace(/^(?:each|all) /i, "")));
    // Slip Out the Back, Merfolk Trickster : « Put a +1/+1 counter on target creature. It phases out. » : la seule cible, une créature.
    const cible = result.targets.length === 1 && result.targets[0]!.permanent?.types.includes("creature") && !result.targets[0]!.anyNumber && result.unknown.length === 0;
    if (cible && /^(?:it|that creature) phases out$/i.test(s)) {
      result.effects.push({ type: "phaseOut", target: 0 });
      return true;
    }
    if (cible && /^(?:it|that creature) loses all abilities until end of turn$/i.test(s)) {
      result.effects.push({ type: "loseAllAbilities", target: 0 });
      return true;
    }
    if ((m = /^(.+) phases? out$/i.exec(s)) && groupe(m[1]!)) {
      result.effects.push({ type: "phaseOutAll", filter: groupe(m[1]!)! });
      return true;
    }
    if ((m = /^(.+) loses? all abilities until end of turn$/i.exec(s)) && groupe(m[1]!)) {
      result.effects.push({ type: "loseAllAbilities", filter: groupe(m[1]!)! });
      return true;
    }
    if (result.targets.length > 0) return false;
    // Trial // Error : « Return all creatures blocking or blocked by target creature to their owner's hand » : la cible, puis « it » (le lien vise la première cible).
    if ((m = /^(.*\bcreatures? (?:blocking|blocked by|blocking or blocked by)) target creature\b(.*)$/i.exec(s)) && !/\btarget\b/i.test(m[1]! + m[2]!)) {
      const filter = parsePermanentFilter("creature")!;
      c.target({ label: permanentLabel(filter), permanent: filter });
      if (relire(c, `${m[1]!} it${m[2]!}`, autres)) return true;
      result.targets.length = 0;
      return false;
    }
    // Fight to the Death : « Destroy all blocking creatures and all blocked creatures » : deux groupes, détruits ensemble (aucun effet entre les deux).
    if ((m = /^destroy all blocking creatures and all blocked creatures$/i.exec(s))) {
      result.effects.push({ type: "destroyAll", filter: { types: ["creature"], notTypes: [], anyOf: [parsePermanentFilter("blocking creature")!, parsePermanentFilter("blocked creature")!] } });
      return true;
    }
    // Tormentor's Helm : « it deals 1 damage to defending player » (508.5).
    if ((m = /^(~|it) deals (\d+) damage to defending player$/i.exec(s))) {
      result.effects.push({ type: "damageGroup", amount: parseInt(m[2]!, 10), permanents: [], players: "defending", ...(m[1] === "~" ? {} : { fromEvent: true }) });
      return true;
    }
    if (/^look at defending player's hand$/i.test(s)) {
      result.effects.push({ type: "revealHand", who: "defending", look: true });
      return true;
    }
    if (/^regenerate (?:it|that creature)$/i.test(s)) {
      result.effects.push({ type: "regenerate", event: true });
      return true;
    }
    // Grasping Giant : la créature de l'événement, sur le champ de bataille.
    if (/^exile that creature until ~ leaves the battlefield$/i.test(s)) {
      result.effects.push({ type: "exileEventCard", untilLeaves: true });
      return true;
    }
    // Elder Land Wurm : « it loses defender » (sans durée : pour toujours, 611.2).
    if ((m = /^(?:it|that creature|~) loses ([a-z ]+)$/i.exec(s)) && knownKeyword(m[1]!.toLowerCase())) {
      result.effects.push({ type: "perdMotsCles", keywords: [m[1]!.toLowerCase()], duration: "forever" });
      return true;
    }
    // Une phrase d'avant n'est pas lue : on ne sait pas de quelle créature parle « that creature » (Nettling Imp).
    if (result.unknown.length > 0) return false;
    const deux = s.replace(/\b(?:both creatures|(?:~|this creature) and that creature|that creature and (?:~|this creature))(?!')/i, "both creatures in question");
    const phrase = deux !== s ? deux : s.replace(/\bthat creature(?!')/i, "creatures in question");
    if (phrase === s || /\bthat creature\b/i.test(phrase)) return false;
    // Barrow-Blade : « that creature loses all abilities until end of turn ».
    if (/^creatures in question loses all abilities until end of turn$/i.test(phrase)) {
      result.effects.push({ type: "loseAllAbilities", filter: parsePermanentFilter("creatures in question")! });
      return true;
    }
    if (/^(both )?creatures in question phases? out$/i.test(phrase)) {
      result.effects.push({ type: "phaseOutAll", filter: parsePermanentFilter(phrase.replace(/ phases? out$/i, ""))! });
      return true;
    }
    if ((m = /^creatures in question becomes (white|blue|black|red|green)( until end of turn)?$/i.exec(phrase))) {
      const couleur = { white: "W", blue: "U", black: "B", red: "R", green: "G" }[m[1]!.toLowerCase()]!;
      result.effects.push({ type: "changerCouleur", filter: parsePermanentFilter("creatures in question")!, colors: [couleur], ...(m[2] ? {} : { duration: "forever" as const }) });
      return true;
    }
    if (/^(?:both )?creatures in question\b/i.test(phrase)) return relire(c, auPluriel(phrase), autres) || relire(c, phrase.replace(/^(?:both )?creatures in question/i, (t) => `each ${t.replace("creatures", "creature")}`), autres);
    return relire(c, phrase, autres) || relire(c, phrase.replace(/\b((?:both )?creatures in question)/i, "all $1"), autres);
  };
}
