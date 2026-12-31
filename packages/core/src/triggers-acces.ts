import { lireRegleMana } from "./mana-regle.js";
import { manaOptionsDetailed } from "./mana.js";
import { resoudreTypes, type PermanentFilter, type SpellEffects } from "./effects.js";
import { doubleLesMorts, handGrantedAbilities, protegeLaPartie, graveyardGrantedAbilities } from "./statics.js";
import { characteristicsBeforePT, layeredAbilityLines } from "./layers.js";
import type { CardData, CardInstance, GameState, StackAbility } from "./types.js";
import { parsePermanentAbilities } from "./triggers-permanents.js";
import { V } from "./triggers-variables.js";
import { type PermanentAbilities, type TriggeredAbility } from "./triggers-lancer.js";

/**
 * Les capacités données entre guillemets (« Enchanted creature has "{T}: Draw a card." ») : chacune est une capacité
 * déclenchée ou activée que le moteur lit entièrement. Le nom de la source entre guillemets (Archery Training :
 * « … arrow counters on Archery Training ») ne peut pas se lire depuis le permanent qui reçoit la capacité : refusé.
 */
export function grantedTextsRead(texts: string[], line: string, cardName: string): boolean {
  const names = [cardName, ...cardName.split(" // "), cardName.split(",")[0]!].filter((n) => n.length > 2);
  // Kosei : la capacité que la source se donne à elle-même peut la nommer.
  const aSoi = names.some((n) => new RegExp(`(?:^|, )${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} (?:has|gains) "[^"]+"\\.?$`).test(line));
  if (!aSoi && [...line.matchAll(/"([^"]+)"/g)].some((q) => names.some((n) => q[1]!.includes(n)))) return false;
  return texts.every((text) => {
    // Les capacités de mana « {T}: Add … » et les mots-clés gagnés ne passent pas par ici (autres lectures).
    if (/ward/i.test(text) && !/^(?:When|Whenever|At) /i.test(text) && !/:/.test(text)) return true;
    // Glowcap Lantern : la carte du dessus vue par le contrôleur de la créature équipée (`looksAtTop`).
    if (/^you may look at the top card of your library any time\.?$/i.test(text)) return true;
    // Cloudsteel Kirin, The Masamune : lues par `cantLoseGame` / `cantWinGame` et `dyingExtraTriggers` sur la créature qui les a reçues.
    if (protegeLaPartie(text) || doubleLesMorts(text)) return true;
    // Imprisoned in the Moon : « "{T}: Add {C}" » (capacité de mana simple, lue par « engager pour du mana »).
    if (/^\{T\}: Add [^.]+\.?(?: Spend this mana only on costs that contain \{X\}\.)?$/.test(text.replace(/\. (Spend this mana only [^.]+)\.?$/, (tout, regle: string) => (lireRegleMana(regle) ? "." : tout))) && manaOptionsDetailed("", text.replace(/\.?$/, ".")).length > 0) return true;
    // Ichormoon Gauntlet : une capacité de loyauté donnée (« 0: Proliferate ») ne se lit que sur un planeswalker.
    const sub = parsePermanentAbilities(text, "~", /^[+−-]?(?:\d+|X):/.test(text) ? "Planeswalker" : undefined);
    // Gemcutter Buccaneer : « Equipped creature gets +2/+0 » donné à un Trésor devenu Équipement (statique de l'équipement).
    if (/^Equipped creature gets [+-]\d+\/[+-]\d+\.?$/i.test(text) && sub.unknown.length === 0 && sub.statics.length === 1 && sub.triggers.length + sub.activated.length === 0) return true;
    if (sub.unknown.length > 0 || sub.statics.length > 0 || sub.triggers.length + sub.activated.length !== 1) return false;
    if (sub.triggers.some((t) => t.effects.unknown.length > 0)) return false;
    return sub.activated.every((a) => a.effects.unknown.length === 0 && (a.effects.effects.length > 0 || !!a.effects.modes));
  });
}


/** Dernier chapitre d'une saga (0 si ce n'en est pas une). */
export function sagaChapters(data: CardData | undefined, faceIndex = 0): number {
  const face = data?.faces?.[faceIndex];
  if (!/\bSaga\b/.test(face?.typeLine ?? data?.typeLine ?? "")) return 0;
  const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
  const text = face?.oracleText ?? data?.oracleText ?? "";
  return Math.max(0, ...[...text.matchAll(/^((?:I{1,3}|IV|V|VI)(?:, (?:I{1,3}|IV|V|VI))*) —/gm)].flatMap((m) => m[1]!.split(/,\s*/).map((r) => ROMAN[r]!)));
}


/** Capacités déclenchées de la face visible d'une carte. */
/** Capacités lues, par donnée de carte puis par face : une donnée de carte n'est jamais modifiée en place (`cloneState`). */
const dataAbilities = new WeakMap<CardData, PermanentAbilities[]>();


export function abilitiesOf(data: CardData | undefined, faceIndex = 0): PermanentAbilities {
  if (!data) return { triggers: [], activated: [], statics: [], unknown: [] };
  const read = () => {
    const face = data.faces?.[faceIndex];
    return parsePermanentAbilities(face?.oracleText ?? data.oracleText, face?.name ?? data.name, face?.typeLine ?? data.typeLine);
  };
  // La clé texte de `parsePermanentAbilities` coûte cher à construire à chaque appel : une table par donnée de carte l'évite.
  if (V.noLineRewrite) return read();
  let perFace = dataAbilities.get(data);
  if (!perFace) dataAbilities.set(data, (perFace = []));
  return (perFace[faceIndex] ??= read());
}


const NO_ABILITIES: PermanentAbilities = { triggers: [], activated: [], statics: [], unknown: [] };


/** Ce que les couches changent aux capacités : les capacités imprimées perdues, et les capacités gagnées (texte, couche 6). */
export interface LayeredAbilities {
  noPrinted: boolean;
  abilities: string[];
  /** La zone de texte changée par un effet de texte (couche 3) : elle remplace les capacités imprimées. */
  textBox?: string[];
}



/**
 * Les capacités d'une carte vues à travers les couches (613.1f) : les imprimées (sauf si elles sont perdues), puis les
 * capacités activées gagnées (« Crew 5 »). Les capacités déclenchées gagnées passent par l'événement (`granted`).
 */
export function abilitiesWithLayers(data: CardData | undefined, faceIndex = 0, layered?: LayeredAbilities): PermanentAbilities {
  if (!data) return NO_ABILITIES;
  const printed = layered?.noPrinted || layered?.textBox ? NO_ABILITIES : abilitiesOf(data, faceIndex);
  const lines = layered ? layeredAbilityLines(layered) : [];
  if (lines.length === 0) return printed;
  const face = data.faces?.[faceIndex];
  const extra = parsePermanentAbilities(lines.join("\n"), face?.name ?? data.name, face?.typeLine ?? data.typeLine);
  return { ...printed, activated: [...printed.activated, ...extra.activated] };
}


/** Doom Cannon : « Sacrifice a creature of the chosen type » : le coût lu avec le type choisi par ce permanent ; « Tap enchanted creature » : avec son hôte. */
function coutsDuTypeChoisi(g: GameState, card: CardInstance, abilities: PermanentAbilities): PermanentAbilities {
  const aFixer = (f: PermanentFilter | undefined): f is PermanentFilter => !!f && !!(f.chosenType || f.objets);
  if (!abilities.activated.some((a) => aFixer(a.cost.sacrifice) || aFixer(a.cost.tapOthers?.filter))) return abilities;
  return {
    ...abilities,
    activated: abilities.activated.map((a) => {
      const { sacrifice, tapOthers } = a.cost;
      if (!aFixer(sacrifice) && !aFixer(tapOthers?.filter)) return a;
      return { ...a, cost: { ...a.cost, ...(sacrifice ? { sacrifice: resoudreTypes(g, sacrifice, card) } : {}), ...(tapOthers ? { tapOthers: { ...tapOthers, filter: resoudreTypes(g, tapOthers.filter, card) } } : {}) } };
    }),
  };
}


/** Les capacités d'un permanent après les couches (voir `abilitiesWithLayers`). */
export function abilitiesOfCard(g: GameState, card: CardInstance): PermanentAbilities {
  // Jo Grant : une carte en main peut gagner une capacité (recyclage) d'un permanent de son propriétaire.
  if (card.zone === "hand") {
    const given = handGrantedAbilities(g, card);
    if (given.length > 0) return abilitiesWithLayers(g.cardData[card.cardId], card.faceIndex, { noPrinted: false, abilities: given });
  }
  if (card.zone === "graveyard") {
    const given = graveyardGrantedAbilities(g, card);
    if (given.length > 0) return abilitiesWithLayers(g.cardData[card.cardId], card.faceIndex, { noPrinted: false, abilities: given });
  }
  const st = card.zone === "battlefield" && !card.faceDown ? characteristicsBeforePT(g, card) : undefined;
  return coutsDuTypeChoisi(g, card, abilitiesWithLayers(g.cardData[card.cardId], card.faceIndex, st && { noPrinted: st.noPrinted, abilities: st.abilities, ...(st.textBox ? { textBox: st.textBox } : {}) }));
}


/** La capacité déclenchée d'un objet de la pile : celle de la carte source, ou celle qui lui a été donnée. */
/** Les effets d'une capacité sur la pile, activée ou déclenchée (avant le choix des modes). */
export function stackAbilityEffects(data: CardData | undefined, ability: StackAbility): SpellEffects | undefined {
  // Une capacité activée gagnée (« Crew 5 » d'une Aura) garde son texte sur la pile ; une imprimée se relit depuis la carte.
  if (!ability.activated) return stackTrigger(data, ability)?.effects;
  return (ability.grantedText !== undefined ? parsePermanentAbilities(ability.grantedText, ability.sourceName, /^[+−-]?(?:\d+|X):/.test(ability.grantedText) ? "Planeswalker" : undefined).activated[0] : abilitiesOf(data, ability.faceIndex).activated[ability.index])?.effects;
}


export function stackTrigger(data: CardData | undefined, ability: StackAbility): TriggeredAbility | undefined {
  if (ability.activated) return undefined;
  if (ability.reflexive) return { text: ability.text, condition: { on: "reflexive" }, effects: ability.reflexive, ifUntapped: false, optional: false };
  if (ability.grantedText !== undefined) return parsePermanentAbilities(ability.grantedText, ability.sourceName).triggers[0];
  return abilitiesOf(data, ability.faceIndex).triggers[ability.index];
}
