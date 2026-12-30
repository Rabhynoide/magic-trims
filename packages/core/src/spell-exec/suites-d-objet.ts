import { matchesCardInHand } from "../effects-match.js";
import { editCard } from "../etat-copie.js";
import type { Effect } from "../effects.js";
import { FINALITY, addCounters, cardName, log, moveCardTo, plural, setCounter, turnFaceUpByEffect } from "../reducer.js";
import { grantAbilityText } from "../reducer-sorts.js";
import { addContinuousEffect } from "../layers.js";
import { askReplacementChoice } from "../replacement.js";
import type { CardInstance, ContinuousEffect } from "../types.js";
import type { EffectContext } from "./context.js";

const LIEU = { hand: "ta main", graveyard: "ton cimetière", command: "la zone de commandement", exiledWith: "l'exil" };

/** Objets posés par un effet précédent (`gainPrecedents`), carte choisie à la résolution (`deplacerCarte`), permanent retourné. Faux si l'effet n'est pas de cette famille. */
export function applySuitesDObjetEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, ability, source, sourceName } = c;
  if (effect.type === "gainPrecedents") {
    const ids = c.objetsAvant(effect.avant).filter((id) => g.cards[id]?.zone === "battlefield");
    if (ids.length === 0) return true;
    // « They gain haste. Sacrifice them at the beginning of the next end step. » : la phrase suivante parle des mêmes objets.
    for (const id of ids) c.noteObject(id);
    // Objets fixés à la résolution (611.2c).
    const duration: ContinuousEffect["duration"] = effect.duration === "untilYourNextTurn" ? { type: "untilTurnOf", playerId: caster.id } : { type: effect.duration === "forever" ? "forever" : "endOfTurn" };
    if (effect.keywords) addContinuousEffect(g, { layer: 6, duration, affected: ids, mod: { kind: "keywords", keywords: effect.keywords } });
    const marqueurs = effect.marqueurs ? c.amountOf(effect.marqueurs.n) : 0;
    for (const id of ids) {
      for (const texte of effect.textes ?? []) grantAbilityText(g, g.cards[id]!, texte, duration);
      if (effect.exilSiPart) editCard(g, id).exileIfLeavesBattlefield = true;
      if (effect.marqueurs) {
        const mis = marqueurs > 0 ? addCounters(g, editCard(g, id), effect.marqueurs.kind, marqueurs) : 0;
        if (mis > 0) log(g, null, `${cardName(g, g.cards[id]!)} reçoit ${plural(mis, "marqueur")} ${effect.marqueurs.kind}.`);
      }
    }
    if (effect.keywords || effect.textes) log(g, null, `${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")} ${ids.length > 1 ? "gagnent" : "gagne"} ${[...(effect.keywords ?? []), ...(effect.textes ?? []).map((t) => `« ${t} »`)].join(", ")}${effect.duration === "forever" ? "" : effect.duration ? " jusqu'à ton prochain tour" : " jusqu'à la fin du tour"}.`);
    return true;
  }
  if (effect.type === "retournerCible") {
    const t = c.card(effect.target);
    if (t) turnFaceUpByEffect(g, t);
    return true;
  }
  if (effect.type !== "deplacerCarte") return false;
  const srcId = ability?.sourceId ?? source.instanceId;
  const convient = (k: CardInstance | undefined): k is CardInstance => !!k && !k.isToken && (!effect.commandant || (k.isCommander && k.ownerId === caster.id)) && (!effect.filter || matchesCardInHand(g, k, effect.filter, caster.id, srcId));
  const options = effect.zones.flatMap((zone) => {
    const ids = zone === "exiledWith" ? g.turnOrder.flatMap((p) => g.players[p]!.zones.exile).filter((id) => g.cards[id]?.exiledWith === srcId && !g.cards[id]!.faceDown) : caster.zones[zone];
    return ids.map((id) => g.cards[id]).filter(convient).map((k) => ({ id: k.instanceId, label: `${cardName(g, k)} (${LIEU[zone]})` }));
  });
  if (options.length === 0) return true;
  let choisies = options.map((o) => o.id);
  if (!effect.toutes) {
    const aucune = "aucune";
    // La main est cachée : si le choix est obligatoire, il se fait quand même, la carte est seulement montrée en arrivant.
    const pick =
      options.length === 1 && !effect.facultatif
        ? options[0]!.id
        : askReplacementChoice(caster.id, `${sourceName} : quelle carte ${effect.to === "hand" ? "mettre dans ta main" : "mettre sur le champ de bataille"} ?`, [...options, ...(effect.facultatif ? [{ id: aucune, label: "Aucune" }] : [])], options[0]!.id, effect.zones.includes("hand"));
    choisies = pick === aucune ? [] : [pick];
  }
  for (const id of choisies) {
    const nom = cardName(g, g.cards[id]!);
    const la = moveCardTo(g, id, effect.to, "top", effect.to === "battlefield" ? { controllerId: caster.id, ...(effect.engagee ? { tapped: true } : {}) } : {});
    if (effect.finalite && la.zone === "battlefield") setCounter(g, la, FINALITY, (la.counters[FINALITY] ?? 0) + 1);
    log(g, null, effect.to === "hand" ? `${caster.name} met ${nom} dans sa main.` : `${caster.name} met ${nom} sur le champ de bataille${effect.finalite ? " avec un marqueur de finalité" : ""}.`);
  }
  return true;
}
