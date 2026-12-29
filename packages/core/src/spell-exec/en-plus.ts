import { editCardOf } from "../etat-copie.js";
import { KEYWORD_HELP, type Effect } from "../effects.js";
import type { ValeurDeBase } from "../forme-en-plus.js";
import { addContinuousEffect, addPtBoost, characteristics } from "../layers.js";
import { askReplacementChoice } from "../replacement.js";
import { cardName, log } from "../reducer.js";
import { grantAbilityText } from "../reducer-sorts.js";
import { TERRAINS_DE_BASE_FR } from "../text.js";
import type { CardInstance, ContinuousEffect } from "../types.js";
import { movedThisWay, type EffectContext } from "./context.js";
import { permanentsTouches } from "./types-creature.js";

const COULEURS: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };
const TYPES: Record<string, string> = { Artifact: "artefact", Creature: "créature", Enchantment: "enchantement", Land: "terrain" };

/** « becomes … in addition to its other colors and types » (couches 4 à 7c, objets et valeurs fixés à la résolution, 611.2c). Faux si l'effet n'est pas de cette famille. */
export function applyEnPlusEffect(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "devientEnPlus") return false;
  const { g, caster, ability, source } = c;
  let { forme } = effect;
  const srcId = ability?.sourceId ?? source.instanceId;
  let list: CardInstance[];
  if (effect.sur === "arrives") {
    const ids = new Set(movedThisWay(c.state, { to: "battlefield" }).map((m) => m.cardId));
    list = [...ids].map((id) => g.cards[id]).filter((x): x is CardInstance => !!x && x.zone === "battlefield");
  } else list = permanentsTouches(c, effect as Parameters<typeof permanentsTouches>[1]);
  if (effect.sauf) list = list.filter((x) => x.instanceId !== srcId);
  if (effect.siPas) list = list.filter((x) => !characteristics(g, x).types.includes(effect.siPas!));
  if (effect.siEst) list = list.filter((x) => characteristics(g, x).types.includes(effect.siEst!));
  if (effect.marqueur) list = list.filter((x) => (x.counters[effect.marqueur!] ?? 0) > 0);
  if (list.length === 0) return true;
  if (forme.auChoix) {
    // 608.2d : un seul choix pour tous les objets touchés.
    const couleur = forme.auChoix === "couleur";
    const options = couleur ? Object.entries(COULEURS).map(([id, label]) => ({ id, label })) : (forme.auChoix as string[]).map((id) => ({ id, label: TERRAINS_DE_BASE_FR[id] ?? id }));
    const pris = askReplacementChoice(caster.id, `${c.sourceName} : ${couleur ? "quelle couleur" : "quel type de terrain"} ?`, options, options[0]!.id);
    forme = { ...forme, ...(couleur ? { setColors: [pris] } : { terrain: [pris] }) };
  }
  const affected = list.map((x) => x.instanceId);
  const forever = effect.duration === "forever";
  const duration: ContinuousEffect["duration"] = effect.marqueur ? { type: "marqueur", counter: effect.marqueur } : forever ? { type: "forever" } : effect.duration ? { type: "untilTurnOf", playerId: caster.id } : { type: "endOfTurn" };
  const ajoute = (layer: ContinuousEffect["layer"], mod: ContinuousEffect["mod"]) => addContinuousEffect(g, { layer, duration, affected, mod });
  if (forme.remplace) ajoute(4, { kind: "setCardTypes", types: forme.types ?? [] });
  else if (forme.types || forme.legendary) ajoute(4, { kind: "addCardTypes", types: forme.types ?? [], ...(forme.legendary ? { supertypes: ["Legendary"] } : {}) });
  if (forme.nom) ajoute(3, { kind: "nom", nom: forme.nom });
  if (forme.sansTypes) ajoute(4, { kind: "removeCardTypes", types: forme.sansTypes });
  if (forme.sansSousTypes) ajoute(4, { kind: "removeSubtypes", subtypes: forme.sansSousTypes });
  if (forme.subtypes) ajoute(4, { kind: "addSubtypes", subtypes: forme.subtypes });
  if (forme.addColors) ajoute(5, { kind: "addColors", colors: forme.addColors });
  if (forme.setColors) ajoute(5, { kind: "setColors", colors: forme.setColors });
  if (forme.terrain) ajoute(4, { kind: "typesTerrain", types: forme.terrain });
  if (forme.perdTout) ajoute(6, { kind: "loseAllAbilities" });
  if (forme.keywords) ajoute(6, { kind: "keywords", keywords: forme.keywords.map((k) => k.toLowerCase()) });
  for (const x of list) for (const texte of forme.abilities ?? []) grantAbilityText(g, x, texte, duration);
  let stats = "";
  if (forme.base) {
    const { base } = forme;
    const valeur = (v: ValeurDeBase) => (v === "quantité" ? c.amountOf(effect.xDe ?? 0) : v === "X" ? c.x : v);
    if ("compte" in base) ajoute("7b", { kind: "basePT", compte: base.compte, ...(base.forceSeule ? { forceSeule: true } : {}) });
    else {
      const [power, toughness] = [valeur(base.power), valeur(base.toughness)];
      ajoute("7b", { kind: "basePT", power, toughness });
      stats = ` ${power}/${toughness}`;
    }
  }
  // Flowstone Armor, Quicksmith Spy : aucun type ajouté, seulement un bonus, des mots-clés ou des capacités.
  const sansType = !forme.types && !forme.subtypes && !forme.addColors && !forme.setColors && !forme.legendary;
  // « gets +2/+2 … until end of turn » : la seule durée lue pour un bonus.
  if (forme.bonus) for (const x of list) addPtBoost(g, editCardOf(g, x), forme.bonus.power, forme.bonus.toughness);
  const jusqua = effect.marqueur ? ` tant qu'il porte un marqueur ${effect.marqueur}` : forever ? "" : effect.duration ? ` jusqu'au prochain tour de ${caster.name}` : " jusqu'à la fin du tour";
  // « becomes red and gains haste » : une couleur seule n'est pas « en plus de ses autres types ».
  const couleurSeule = !!forme.setColors && !forme.types && !forme.subtypes && !forme.addColors && !forme.legendary && !forme.remplace;
  if (sansType || couleurSeule) {
    const signe = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
    const gains = [...(forme.bonus ? [`${signe(forme.bonus.power)}/${signe(forme.bonus.toughness)}`] : []), ...(forme.keywords ?? []).map((k) => KEYWORD_HELP[k.toLowerCase()]?.name.toLowerCase() ?? k), ...(forme.abilities ?? []).map((t) => `« ${t} »`)];
    const pluriel = list.length > 1;
    const faits = [
      ...(forme.perdTout || forme.terrain?.length === 0 ? [`${pluriel ? "perdent" : "perd"} toutes ses capacités`] : []),
      ...(forme.terrain?.length ? [`${pluriel ? "deviennent" : "devient"} ${forme.terrain.map((t) => TERRAINS_DE_BASE_FR[t] ?? t).join(" ")}`] : []),
      ...(couleurSeule ? [`${pluriel ? "deviennent" : "devient"} ${forme.setColors!.length === 5 ? "de toutes les couleurs" : forme.setColors!.map((k) => COULEURS[k] ?? k).join(" et ") || "incolore"}`] : []),
      ...(forme.sansTypes ? [`${pluriel ? "ne sont" : "n'est"} plus ${forme.sansTypes.map((t) => TYPES[t] ?? t).join(" ni ")}`] : []),
      ...(stats ? [`${pluriel ? "ont" : "a"} une force et une endurance de base de${stats}`] : []),
      ...(gains.length > 0 ? [`${pluriel ? "gagnent" : "gagne"} ${gains.join(", ")}`] : []),
    ];
    log(g, null, `${list.map((x) => cardName(g, x)).join(", ")} ${faits.join(" et ")}${jusqua}.`);
    return true;
  }
  const quoi = [...(forme.legendary ? ["légendaire"] : []), ...(forme.types ?? []).map((t) => TYPES[t] ?? t), ...(forme.subtypes ?? []), ...(forme.addColors ?? forme.setColors ?? []).map((k) => COULEURS[k] ?? k), ...(forme.setColors?.length === 0 ? ["incolore"] : [])].join(" ");
  log(g, null, `${list.map((x) => cardName(g, x)).join(", ")} ${list.length > 1 ? "deviennent" : "devient"} ${quoi}${stats} ${forme.remplace ? "et perd tous ses autres types" + (forme.perdTout ? " et capacités" : "") : "en plus de ses autres types"}${jusqua}.`);
  return true;
}
