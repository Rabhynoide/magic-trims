import { colorsOf } from "../combat.js";
import type { Effect } from "../effects.js";
import { addContinuousEffect, characteristics, printedTextLines, textBoxOf } from "../layers.js";
import { askReplacementChoice } from "../replacement.js";
import { cardName, log } from "../reducer.js";
import { opponentsOf } from "../reducer-degats.js";
import { grantKeywords } from "../reducer-sorts.js";
import { TERRAINS_DE_BASE, TERRAINS_DE_BASE_FR } from "../text.js";
import type { GameState, PlayerId } from "../types.js";
import type { EffectContext } from "./context.js";
import { permanentsTouches } from "./types-creature.js";

const MOTS: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
const NOMS: Record<string, string> = { white: "blanc", blue: "bleu", black: "noir", red: "rouge", green: "vert", artifacts: "les artefacts", colorless: "incolore", ...TERRAINS_DE_BASE_FR };

/** La couleur la plus présente chez les adversaires (conseil par défaut). */
function couleurAdverse(g: GameState, moi: PlayerId): string {
  const vues: Record<string, number> = {};
  for (const o of opponentsOf(g, moi)) for (const id of o.zones.battlefield) for (const k of colorsOf(g, g.cards[id]!)) vues[k] = (vues[k] ?? 0) + 1;
  return Object.keys(MOTS).sort((a, b) => (vues[b] ?? 0) - (vues[a] ?? 0))[0]!;
}

/** Effets de `lecteurs/couleurs.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyCouleursEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, source, sourceName, card } = c;
  switch (effect.type) {
    case "nommerCouleur": {
      const choisie = askReplacementChoice(caster.id, `${sourceName} : quelle couleur ?`, Object.keys(MOTS).map((k) => ({ id: k, label: NOMS[MOTS[k]!]! })), couleurAdverse(g, caster.id));
      source.chosenType = choisie;
      log(g, null, `${caster.name} choisit la couleur ${NOMS[MOTS[choisie]!]} (${sourceName}).`);
      return true;
    }
    case "protectionAuChoix": {
      const objets = effect.toi ? [] : permanentsTouches(c, effect);
      if (!effect.toi && objets.length === 0) return true;
      let contre: string[];
      if (effect.couleursDe !== undefined) {
        // 608.2h : la cible peut avoir été exilée par la phrase d'avant : ses couleurs telles qu'elle était.
        const modele = card(effect.couleursDe) ?? undefined;
        if (!modele) return true;
        contre = (modele.zone === "battlefield" ? colorsOf(g, modele) : (modele.lastKnown?.colors ?? colorsOf(g, modele))).map((k) => MOTS[k]!);
      } else {
        const choisit = effect.par === "controleur" ? objets[0]!.controllerId : caster.id;
        const options = [...(effect.aussi ? [effect.aussi] : []), ...Object.values(MOTS)];
        contre = [askReplacementChoice(choisit, `${sourceName} : protection contre quoi ?`, options.map((id) => ({ id, label: NOMS[id]! })), MOTS[couleurAdverse(g, choisit)]!)];
      }
      if (contre.length === 0) return true;
      const dit = contre.map((k) => NOMS[k]).join(", ");
      if (effect.toi) {
        const lettres = Object.keys(MOTS).filter((k) => contre.includes(MOTS[k]!));
        caster.protectionFrom = { turn: g.turn.number, colors: [...new Set([...(caster.protectionFrom?.turn === g.turn.number ? caster.protectionFrom.colors : []), ...lettres])] };
        log(g, null, `${caster.name} a la protection contre ${dit} jusqu'à la fin du tour.`);
        return true;
      }
      for (const x of objets) grantKeywords(g, x, contre.map((k) => `protection from ${k}`));
      log(g, null, `${objets.map((x) => cardName(g, x)).join(", ")} : protection contre ${dit} jusqu'à la fin du tour.`);
      return true;
    }
    case "changerMots": {
      const x = card(effect.target);
      if (!x || x.zone !== "battlefield") return true;
      const texte = [...(textBoxOf(g, x) ?? printedTextLines(g, x)), characteristics(g, x).subtypes.join(" ")].join("\n");
      const presents = [...Object.values(MOTS).filter((m) => new RegExp(`\\b(?:non)?${m}\\b`, "i").test(texte)), ...TERRAINS_DE_BASE.filter((t) => new RegExp(`\\b${t}s?\\b|\\b${t}walk\\b`, "i").test(texte))];
      if (presents.length === 0) {
        log(g, null, `${cardName(g, x)} : aucun mot à remplacer dans son texte.`);
        return true;
      }
      const de = askReplacementChoice(caster.id, `${sourceName} : quel mot remplacer dans ${cardName(g, x)} ?`, presents.map((id) => ({ id, label: NOMS[id]! })), presents[0]!);
      const vers = (TERRAINS_DE_BASE.includes(de) ? TERRAINS_DE_BASE : Object.values(MOTS)).filter((m) => m !== de);
      const par = askReplacementChoice(caster.id, `${sourceName} : ${NOMS[de]} devient quoi ?`, vers.map((id) => ({ id, label: NOMS[id]! })), vers[0]!);
      addContinuousEffect(g, { layer: 3, duration: { type: effect.duration === "forever" ? "forever" : "endOfTurn" }, affected: [x.instanceId], mod: { kind: "remplaceMot", from: de, to: par } });
      log(g, null, `${cardName(g, x)} : « ${NOMS[de]} » devient « ${NOMS[par]} » dans son texte${effect.duration === "forever" ? "" : " jusqu'à la fin du tour"}.`);
      return true;
    }
    default:
      return false;
  }
}
