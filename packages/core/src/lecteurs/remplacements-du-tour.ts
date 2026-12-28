/**
 * Remplacements « if … would …, … instead » créés par un sort ou une capacité, pour le tour ou une seule fois (611.2, 614.1a, 614.11)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS`) : « until end of turn, if one or more tokens would be created under your control, … instead » (Kaya),
 * « the next time you would lose the game this turn, instead … » (Stunning Reversal), « the next time you would draw a card this turn, <suite> instead » (les Words),
 * « each time target permanent would deal damage … this turn, … instead » (Overblaze), « the next time damage would be dealt to target creature this turn, destroy that
 * creature instead » (Kill-Suit Cultist). Les phrases sans durée se lisent dans `statics-remplacements.ts`.
 * Effets produits : `statiqueTour`, `drawShield`, `damageModifyTurn`, `detruireAuLieuDesBlessures`, `interdire`, `exileIfDies`.
 */
import { parseDamageModify } from "../damage-modify.js";
import { parseSpellEffects } from "../effects.js";
import type { Effect } from "../effects-types.js";
import { lireRemplacement, suiteImmediate } from "../statics-remplacements.js";
import type { StaticAbility } from "../statics-types.js";
import type { Lecture } from "./contexte.js";
import { lireInterdictions } from "./interdictions.js";
import { drawShieldLabel } from "./outils.js";

/** Les remplacements qui valent pour un joueur ou pour tous, sans parler du permanent qui les porte : un effet peut les tenir jusqu'à la fin du tour. */
const tenable = (st: StaticAbility): boolean =>
  st.kind === "tokenDouble" || st.kind === "plancherPv" || (st.kind === "marqueursRemplaces" && !st.soi) || (st.kind === "arriveeExilee" && !st.soi) || (st.kind === "tokenReplace" && !!st.of) || st.kind === "tokenExtra";

export function lireRemplacementsDuTour(c: Lecture): boolean {
  const { result, s, sentences, sentence, followUps, target } = c;
  if (!/\binstead\b/i.test(s)) return false;
  /** La phrase suivante, sans son point, et de quoi la consommer. */
  const suivante = (sentences[sentences.indexOf(sentence) + 1] ?? "").trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if ((m = /^until end of turn, ((?:if|damage) .+)$/i.exec(s))) {
    const st = lireRemplacement(m[1]!);
    if (!st || !tenable(st) || ("when" in st && st.when)) return false;
    result.effects.push({ type: "statiqueTour", statique: st });
    return true;
  }
  if ((m = /^the next time you would lose the game this turn, (instead .+)$/i.exec(s))) {
    const st = lireRemplacement(`If you would lose the game, ${m[1]!}`);
    if (st?.kind !== "defaiteRemplacee") return false;
    result.effects.push({ type: "statiqueTour", statique: st, uneFois: true });
    return true;
  }
  // Words of Waste, Words of Wind, Words of War ; Urabrask : « the next time they would draw a card this turn, instead they exile … . They may play it this turn. »
  if ((m = /^the next time (you|they|that player) would draw a card this turn, (?:instead (.+)|(.+) instead)$/i.exec(s))) {
    const event = !/^you$/i.test(m[1]!);
    const texte = (m[2] ?? m[3])!;
    const jouer = /^(?:they|that player|you) may play (?:it|that card) this turn$/i.test(suivante);
    const effets = suiteImmediate(jouer ? `${texte}. ${suivante}` : texte, event);
    if (effets) {
      if (jouer) followUps.push(/^(?:they|that player|you) may play (?:it|that card) this turn$/i);
      result.effects.push({ type: "drawShield", effects: effets, label: drawShieldLabel(effets), ...(event ? { event: true } : {}) });
      return true;
    }
    // Words of War : la cible se choisit à l'activation (601.2c) ; les blessures ont lieu à la place de la pioche.
    const lu = event || result.targets.length > 0 ? null : parseSpellEffects(`${texte.charAt(0).toUpperCase()}${texte.slice(1)}.`, c.cardName);
    if (!lu || lu.unknown.length > 0 || lu.targets.length === 0 || !lu.effects.every((e: Effect) => e.type === "damage")) return false;
    for (const t of lu.targets) target(t);
    result.effects.push({ type: "drawShield", effects: lu.effects, label: drawShieldLabel(lu.effects), cibles: true });
    return true;
  }
  if ((m = /^each time target (permanent|creature) (would deal damage to a permanent or player this turn, it deals .+ instead)$/i.exec(s))) {
    const dm = parseDamageModify(`If a source ${m[2]!}`);
    if (!dm?.turn) return false;
    const creature = /^creature$/i.test(m[1]!);
    result.effects.push({ type: "damageModifyTurn", mod: dm.mod, target: target({ label: creature ? "créature" : "permanent", permanent: { types: creature ? ["creature"] : [], notTypes: [] } }) });
    return true;
  }
  // Lightning, Army of One : « until your next turn, if a source would deal damage to that player or a permanent that player controls, … ».
  if ((m = /^until your next turn, (if .+? would deal damage) to that player or a permanent that player controls, (it deals .+ instead)$/i.exec(s))) {
    const dm = parseDamageModify(`${m[1]!}, ${m[2]!}`);
    if (!dm || dm.turn) return false;
    result.effects.push({ type: "damageModifyTurn", mod: dm.mod, duration: "untilYourNextTurn", versEvent: true });
    return true;
  }
  if (/^the next time damage would be dealt to target creature this turn, destroy that creature instead$/i.test(s)) {
    result.effects.push({ type: "detruireAuLieuDesBlessures", target: target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }) });
    return true;
  }
  // Flames of the Blood Hand : le gain est remplacé par rien ; même résultat que « can't gain life this turn » pour ce joueur (119.7).
  if (/^if that player(?: or that planeswalker's controller)? would gain life this turn, that player gains no life instead$/i.test(s)) {
    return lireInterdictions({ ...c, s: "that player can't gain life this turn" });
  }
  // Unnatural Aggression : « If the creature an opponent controls would die this turn, exile it instead » : la créature adverse du combat.
  if (/^if the creature an opponent controls would die this turn, exile it instead$/i.test(s)) {
    const f = [...result.effects].reverse().find((e): e is Extract<Effect, { type: "fight" }> => e.type === "fight");
    if (typeof f?.b !== "number") return false;
    result.effects.push({ type: "exileIfDies", target: f.b });
    return true;
  }
  return false;
}
