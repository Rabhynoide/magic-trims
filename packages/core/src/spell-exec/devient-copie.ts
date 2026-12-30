import { editCard } from "../etat-copie.js";
import { cardName, copiable, log } from "../reducer.js";
import { askReplacementChoice } from "../replacement.js";
import type { Effect } from "../effects-types.js";
import type { CardInstance } from "../types.js";
import type { EffectContext } from "./context.js";
import { devenirCopie } from "./copies.js";
import { hoteConnu, valeursEvenement, type ValeursCopie } from "./jetons-copies.js";
import { cartesLiees, exileesAinsi } from "./lancer-gratuit.js";

/** Brique « devient une copie » (707.2, couche 1). Retourne faux si l'effet n'est pas de cette famille. */
export function applyDevientCopieEffect(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "devientCopie") return false;
  const { g, caster, ability, source, sourceName, self, state, targets, legal, card, allMatching } = c;
  const { sujet, modele } = effect;
  const porteur = ability?.sourceId ?? source.instanceId;

  const choisir = (options: CardInstance[], question: string): CardInstance | undefined => {
    if (options.length <= 1) return options[0];
    const valeur = (x: CardInstance) => g.cardData[x.cardId]?.manaValue ?? 0;
    const tri = [...options].sort((a, b) => valeur(b) - valeur(a));
    const id = askReplacementChoice(caster.id, `${sourceName} : ${question}`, tri.map((x) => ({ id: x.instanceId, cardId: x.instanceId, label: cardName(g, x) })), tri[0]!.instanceId);
    return options.find((x) => x.instanceId === id);
  };

  // Le modèle : l'objet copié et ses valeurs copiables, celles d'avant son départ s'il vient de quitter le champ de bataille (608.2h).
  const connu = (x: CardInstance | undefined): { x?: CardInstance; valeurs: ValeursCopie } | undefined => {
    if (!x || x.zone === "stack") return undefined;
    if (x.zone === "battlefield") return { x, valeurs: copiable(g, x) };
    const partie = Object.values(state.moves).some((l) => l.some((m) => m.cardId === x.instanceId && m.from === "battlefield"));
    return { x, valeurs: (partie ? x.lastKnown?.copie : undefined) ?? { dataId: x.cardId, faceIndex: 0 } };
  };
  let objet: { x?: CardInstance; valeurs: ValeursCopie } | undefined;
  if (modele === "source") objet = self ? (self.zone === "battlefield" ? { x: self, valeurs: copiable(g, self) } : { x: self, valeurs: self.lastKnown?.copie ?? { dataId: self.cardId, faceIndex: 0 } }) : undefined;
  else if (modele === "event") {
    const valeurs = valeursEvenement(c);
    // Revenue depuis, la créature d'alors est un autre objet (400.7), qui devient une copie comme les autres.
    const autre = !!ability?.eventHote && (g.cards[ability.eventCardId ?? ""]?.moves ?? 0) !== ability.eventHote.moves;
    objet = valeurs ? { x: ability?.eventCardId && !autre ? g.cards[ability.eventCardId] : undefined, valeurs } : undefined;
  } else if (modele === "hote") {
    const hote = hoteConnu(c);
    objet = hote ? { x: hote.carte, valeurs: hote.valeurs } : undefined;
  } else if (modele === "exileeAinsi") objet = connu(g.cards[exileesAinsi(c).at(-1) ?? ""]);
  else if ("cible" in modele) objet = legal[modele.cible] ? connu(card(modele.cible)) : undefined;
  else if ("choix" in modele) objet = connu(choisir(allMatching(modele.choix).filter((x) => !modele.another || x.instanceId !== porteur), "quel permanent copier ?"));
  else {
    const options = cartesLiees(g, porteur, ability?.sourceMoves).filter((x) => !x.faceDown && modele.exileeAvec.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[x.cardId]?.faces?.[0]?.typeLine ?? g.cardData[x.cardId]?.typeLine ?? "")));
    objet = connu(choisir(options, "quelle carte exilée copier ?"));
  }
  if (!objet) {
    log(g, null, `${sourceName} : rien à copier.`);
    return true;
  }
  const { x: original, valeurs } = objet;

  let sujets: (CardInstance | undefined)[];
  if (sujet === "source") sujets = [self && (ability?.sourceMoves === undefined || (self.moves ?? 0) === ability.sourceMoves) ? self : undefined];
  else if (sujet === "event") sujets = [ability?.eventCardId ? g.cards[ability.eventCardId] : undefined];
  else if (sujet === "hote") sujets = [hoteConnu(c)?.carte];
  else if ("groupe" in sujet) sujets = allMatching(sujet.groupe);
  else sujets = (sujet.each ? targets.map((_, i) => i).filter((i) => i >= sujet.cible) : [sujet.cible]).map((i) => (legal[i] ? card(i) : undefined));
  const changes = sujets.filter((x): x is CardInstance => !!x && x.zone === "battlefield" && x.instanceId !== original?.instanceId);
  if (changes.length === 0) return true;

  const nom = g.cardData[valeurs.dataId]?.faces?.[valeurs.faceIndex]?.name ?? g.cardData[valeurs.dataId]?.name ?? "?";
  if (effect.optional && askReplacementChoice(caster.id, `${sourceName} : devenir une copie de ${nom} (${changes.map((x) => cardName(g, x)).join(", ")}) ?`, [{ id: "yes", label: "Devenir une copie" }, { id: "no", label: "Non" }], "yes") !== "yes") return true;
  const duree = effect.duration === "forever" ? "" : effect.duration === "untilYourNextTurn" ? ` jusqu'au prochain tour de ${caster.name}` : " jusqu'à la fin du tour";
  for (const x of changes) {
    const avant = devenirCopie(c, editCard(g, x.instanceId), valeurs, { except: effect.except, duration: effect.duration });
    log(g, null, `${avant} devient une copie de ${nom}${duree}.`);
  }
  return true;
}
