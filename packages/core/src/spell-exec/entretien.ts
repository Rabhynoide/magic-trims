import type { ResolutionCost } from "../effects-types-cibles.js";
import { matchesPermanent } from "../effects.js";
import type { Effect } from "../effects-types.js";
import type { CoutParAge } from "../effects-types-effets-19.js";
import { creatureStats, isCreature, objectInfo, totalToxic } from "../combat.js";
import { editCardOf } from "../etat-copie.js";
import { addContinuousEffect } from "../layers.js";
import { addCounters, addRevealed, announceReveal, cardName, changeLife, dealDamage, drawCards, log, moveCardTo, opponentsOf, payLife, plural, removeCounters, sacrificePermanent, tapCard, untap } from "../reducer.js";
import { transformPermanent } from "../reducer-divers.js";
import { applySpellEffects } from "../reducer-effets.js";
import { choixBibliotheque } from "../reducer-choix-bibliotheque.js";
import { etapeDeChoix, type ContexteChoix } from "../reducer-choix-cartes.js";
import { choixJoueurs } from "../reducer-choix-joueurs.js";
import { choixMain } from "../reducer-choix-main.js";
import { choixRecherche } from "../reducer-choix-recherche.js";
import { askReplacementChoice } from "../replacement.js";
import { hasCreatureType, sacrifiables, stateOf } from "../statics.js";
import { counterLabel } from "../counters.js";
import type { CardInstance, CardInstanceId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { proposerPaiement } from "./cout-resolution.js";
import { auHasard } from "./defausse.js";

const valeur = (c: EffectContext, id: CardInstanceId): number => c.g.cardData[c.g.cards[id]!.cardId]?.manaValue ?? 0;

/** Les effets dont le choix se fait d'habitude par `cardChoice` (`startCardChoice`, fait pour les effets directs de l'objet sur la pile) : l'étape qui le prépare. */
const CHOIX: Partial<Record<Effect["type"], (k: ContexteChoix, e: Effect, i: number) => boolean | undefined>> = {
  putFromHand: (k, e, i) => choixMain(k, e, i),
  returnChoose: (k, e, i) => choixBibliotheque(k, e, i),
  search: (k, e, i) => choixRecherche(k, e, i),
  discardPlayers: (k, e, i) => choixJoueurs(k, e, i),
};

/** Ces effets, avec `p` à la place du contrôleur : « you », « your hand » y sont les siens ; la source reste la même. Leurs choix sont faits ici, l'un après l'autre. */
export function faireCommeJoueur(c: EffectContext, p: PlayerState, effets: Effect[], targets: EffectContext["targets"] = [], legal: EffectContext["legal"] = []): void {
  const { cardChoice: _, choices: __, ...reste } = c.source;
  const source: CardInstance = { ...reste, controllerId: p.id };
  effets.forEach((e, i) => {
    const k0: ContexteChoix = { g: c.g, card: source, effects: effets, targets: [], legal: [], controller: p };
    const etape = CHOIX[e.type] ?? ((k: ContexteChoix) => etapeDeChoix(k, i));
    while (etape(k0, e, i) && source.cardChoice) {
      const k = source.cardChoice;
      delete source.cardChoice;
      const pris = choisir(c, k.playerId ?? p.id, `${c.sourceName} : ${k.label}`, k.options, k.max, { min: k.min, secret: true, conseil: (id) => (e.type === "discardPlayers" || e.type.startsWith("sacrifice") ? -1 : 1) * valeur(c, id) });
      source.choices = { ...(source.choices ?? {}), [k.index]: pris };
      if (k.index === i) break;
    }
  });
  applySpellEffects(c.g, source, effets, targets, legal);
}

/** Le coût d'entretien cumulatif multiplié par le nombre de marqueurs d'âge (702.24a). */
function fois(k: ResolutionCost, n: number): ResolutionCost {
  return {
    ...k,
    text: n > 1 ? `${k.text} (${n} fois)` : k.text,
    ...(k.mana ? { mana: k.mana.repeat(n) } : {}),
    ...(k.life ? { life: k.life * n } : {}),
    ...(k.sacrifice ? { sacrifice: { ...k.sacrifice, count: k.sacrifice.count * n } } : {}),
    ...(k.discard ? { discard: { ...k.discard, count: k.discard.count * n } } : {}),
  };
}

const NOM_DU_COUT = (k: CoutParAge, n: number): string => {
  switch (k.genre) {
    case "marqueurSoi": return `mettre ${plural(n, `marqueur ${counterLabel(k.kind)}`, `marqueurs ${counterLabel(k.kind)}`)} dessus`;
    case "pioche": return `piocher ${plural(n, "carte")}`;
    case "mana": return `ajouter ${k.mana.repeat(n)}`;
    case "marqueurAdverse": return `mettre ${plural(n, `marqueur ${counterLabel(k.kind)}`, `marqueurs ${counterLabel(k.kind)}`)} sur des créatures adverses`;
    case "adversaire": return n > 1 ? `${k.texte} (${n} fois)` : k.texte;
    case "deuxCartesDUnCimetiere": return `mettre deux cartes d'un même cimetière au-dessous de la bibliothèque${n > 1 ? ` (${n} fois)` : ""}`;
    case "cout": return k.cout.text;
  }
};

/** Propose le coût et le fait payer ; faux s'il n'a pas été payé. */
function payerParAge(c: EffectContext, k: CoutParAge, n: number, porteur: CardInstance): boolean {
  const { g, caster, sourceName } = c;
  if (k.genre === "cout") return proposerPaiement(c, caster, [fois(k.cout, n)]);
  const creatures = () => opponentsOf(g, caster.id).flatMap((o) => o.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)));
  const cimetieres = () => g.turnOrder.filter((id) => g.players[id]!.zones.graveyard.length >= 2);
  // 118.3 : payer en entier, ou pas du tout.
  const possible =
    k.genre === "marqueurAdverse" ? creatures().length > 0
      : k.genre === "deuxCartesDUnCimetiere" ? g.turnOrder.reduce((t, id) => t + Math.floor(g.players[id]!.zones.graveyard.length / 2), 0) >= n
        : k.genre === "adversaire" ? opponentsOf(g, caster.id).length > 0
          : true;
  const texte = NOM_DU_COUT(k, n);
  if (!possible) {
    log(g, null, `${sourceName} : ${caster.name} ne peut pas payer l'entretien cumulatif (${texte}).`);
    return false;
  }
  if (askReplacementChoice(caster.id, `${sourceName} : payer l'entretien cumulatif (${texte}) ?`, [{ id: "yes", label: "Payer" }, { id: "no", label: "Ne pas payer" }], "yes") !== "yes") return false;
  log(g, null, `${caster.name} paie l'entretien cumulatif de ${sourceName} : ${texte}.`);
  if (k.genre === "marqueurSoi") addCounters(g, g.cards[porteur.instanceId]!, k.kind, n);
  else if (k.genre === "pioche") drawCards(g, caster, n);
  else if (k.genre === "mana") faireCommeJoueur(c, caster, [{ type: "mana", mana: [...k.mana.repeat(n).matchAll(/[WUBRGC]/g)].map((x) => x[0]) }]);
  else
    for (let i = 0; i < n; i++) {
      if (k.genre === "marqueurAdverse") {
        const [id] = choisir(c, caster.id, `${sourceName} : quelle créature adverse reçoit un marqueur ${counterLabel(k.kind)} ?`, creatures(), 1, { conseil: (x) => -creatureStats(g, g.cards[x]!).power });
        if (id) addCounters(g, g.cards[id]!, k.kind, 1);
      } else if (k.genre === "adversaire") {
        const adversaires = opponentsOf(g, caster.id);
        const id = adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel adversaire${n > 1 ? ` (${i + 1} sur ${n})` : ""} ?`, adversaires.map((o) => ({ id: o.id, label: o.name })), adversaires[0]!.id);
        faireCommeJoueur(c, g.players[id]!, k.effets);
      } else {
        // Les fois suivantes doivent rester payables : un cimetière n'est proposé que s'il a encore deux cartes.
        const ids = cimetieres();
        const pid = ids.length === 1 ? ids[0]! : askReplacementChoice(caster.id, `${sourceName} : dans quel cimetière prendre deux cartes ?`, ids.map((x) => ({ id: x, label: g.players[x]!.name })), ids.find((x) => x !== caster.id) ?? ids[0]!);
        for (const x of choisir(c, caster.id, `${sourceName} : quelle carte mettre au-dessous de la bibliothèque de ${g.players[pid]!.name} ?`, [...g.players[pid]!.zones.graveyard], 2)) moveCardTo(g, x, "library", "bottom");
      }
    }
  return true;
}

/** Effets de `lecteurs/entretien.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyEntretienEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, sourceName, state } = c;
  const porteurId = c.ability?.sourceId ?? c.source.instanceId;
  // La source, seulement si elle est encore le même objet sur le champ de bataille (400.7).
  const source = (): CardInstance | undefined => {
    const k = g.cards[porteurId];
    return k?.zone === "battlefield" && (c.ability?.sourceMoves === undefined || (k.moves ?? 0) === c.ability.sourceMoves) ? k : undefined;
  };
  const hote = (): CardInstance | undefined => {
    const id = source()?.attachedTo;
    const k = id ? g.cards[id] : undefined;
    return k?.zone === "battlefield" ? k : undefined;
  };
  switch (effect.type) {
    case "commeJoueur":
      for (const p of c.whoOf(effect.who)) {
        const oui = !effect.facultatif || askReplacementChoice(p.id, `${sourceName} : ${effect.facultatif}`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }], "yes") === "yes";
        state.paid = state.optionalDone = oui;
        if (oui) faireCommeJoueur(c, p, effect.effets);
        else log(g, null, `${p.name} refuse (${sourceName}).`);
      }
      return true;
    case "choixDuJoueur":
      for (const p of c.whoOf(effect.who)) {
        const options = [...effect.options.map((o, i) => ({ id: String(i), label: o.label })), ...(effect.passer ? [{ id: "no", label: "Aucun des deux" }] : [])];
        const choix = askReplacementChoice(p.id, `${sourceName} : que choisis-tu ?`, options, "0");
        const pris = choix === "no" ? undefined : effect.options[Number(choix)];
        log(g, null, `${p.name} choisit : ${pris?.label ?? "rien"} (${sourceName}).`);
        // Les cibles de la capacité (Vhati, Liliana of the Dark Realms) servent aux options de son contrôleur.
        if (pris && p.id === caster.id) faireCommeJoueur(c, p, pris.effets, c.targets, c.legal);
        else if (pris) faireCommeJoueur(c, p, pris.effets);
      }
      return true;
    case "degagerAuChoix": {
      const engage = effect.sens === "tap";
      const n = Math.max(0, c.amountOf(effect.nombre));
      const tous = effect.filtre.controller === "you" ? caster.zones.battlefield : g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield);
      // « untaps a land » : choisir un permanent déjà dégagé n'aurait pas d'effet, il n'est pas proposé.
      const bons = new Set(c.allMatching(effect.filtre).map((k) => k.instanceId));
      const candidats = tous.filter((id) => bons.has(id) && !!g.cards[id]!.tapped !== engage);
      const conseil = (id: CardInstanceId) => (engage ? -valeur(c, id) : (g.cards[id]!.controllerId === caster.id ? 50 : 0) + valeur(c, id));
      // Mist of Stagnation : on peut choisir un permanent déjà dégagé plutôt que celui d'un autre joueur : autant dire s'arrêter.
      const libre = !engage && effect.filtre.controller !== "you";
      const ids = choisir(c, caster.id, `${sourceName} : quel permanent ${engage ? "engager" : "dégager"} ?`, candidats, n, { conseil, ...(libre ? { min: 0 } : {}) });
      for (const id of ids) {
        const k = g.cards[id]!;
        if (engage) tapCard(g, editCardOf(g, k));
        else if (k.tapped) untap(g, editCardOf(g, k));
      }
      if (ids.length > 0) log(g, null, `${caster.name} ${engage ? "engage" : "dégage"} ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")} (${sourceName}).`);
      return true;
    }
    case "renvoyerHoteEtAuras": {
      const h = hote();
      if (!h) return true;
      const ids = [h.instanceId, ...Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.attachedTo === h.instanceId && stateOf(g, k).subtypes.includes("Aura")).map((k) => k.instanceId)];
      log(g, null, `${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")} : renvoyé(s) dans la main de leur propriétaire (${sourceName}).`);
      for (const id of ids) moveCardTo(g, id, "hand", "top");
      return true;
    }
    case "hoteBlesseProprietaire": {
      const h = hote();
      if (h) dealDamage(g, cardName(g, h), { kind: "player", id: h.ownerId }, effect.montant, { controllerId: h.controllerId, spell: false, combat: false, colors: stateOf(g, h).colors ?? [], sourceId: h.instanceId });
      return true;
    }
    case "renvoyerPlusFortes":
      for (const p of c.whoOf(effect.who)) {
        const ids = p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!) && creatureStats(g, g.cards[id]!).power > p.zones.hand.length);
        if (ids.length > 0) log(g, null, `${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")} : renvoyé(s) dans la main de leur propriétaire (${sourceName}).`);
        for (const id of ids) moveCardTo(g, id, "hand", "top");
      }
      return true;
    case "marqueursSelonEndurance": {
      const autres = caster.zones.battlefield.filter((id) => id !== porteurId && isCreature(g, g.cards[id]!)).map((id) => ({ id, n: creatureStats(g, g.cards[id]!).toughness }));
      for (const { id, n } of autres) if (n > 0) addCounters(g, g.cards[id]!, effect.kind, n);
      if (autres.length > 0) log(g, null, `${sourceName} : chaque autre créature de ${caster.name} reçoit autant de marqueurs ${counterLabel(effect.kind)} que son endurance.`);
      return true;
    }
    case "detruireUneAuHasard": {
      const ids = effect.cibles.flatMap((i) => (c.legal[i] && c.card(i)?.zone === "battlefield" ? [c.card(i)!.instanceId] : []));
      const [id] = auHasard(c, ids, 1);
      if (id) c.destroy(g.cards[id]!);
      return true;
    }
    case "blesserLaMoinsEndurante": {
      const creatures = Object.values(g.cards).filter((k) => k.zone === "battlefield" && isCreature(g, k));
      const min = Math.min(...creatures.map((k) => creatureStats(g, k).toughness));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle créature à l'endurance la plus faible blesser ?`, creatures.filter((k) => creatureStats(g, k).toughness === min).map((k) => k.instanceId), 1, { conseil: (x) => (g.cards[x]!.controllerId === caster.id ? 0 : 1 + valeur(c, x)) });
      if (id) dealDamage(g, sourceName, { kind: "card", id }, effect.montant, c.damageFrom);
      return true;
    }
    case "hasardDuCimetiere": {
      const [id] = auHasard(c, [...caster.zones.graveyard], 1);
      if (!id) return true;
      const creature = stateOf(g, g.cards[id]!).types.some((t) => /^creature$/i.test(t));
      log(g, null, `${sourceName} : ${cardName(g, g.cards[id]!)} est choisie au hasard et ${creature ? "arrive sur le champ de bataille" : `va dans la main de ${caster.name}`}.`);
      moveCardTo(g, id, creature ? "battlefield" : "hand", "top", creature ? { controllerId: caster.id } : {});
      return true;
    }
    case "transformerAuChoix":
      for (const id of choisir(c, caster.id, `${sourceName} : quel permanent transformer ?`, c.allMatching(effect.filtre).filter((k) => !effect.aussi || hasCreatureType(g, k, effect.aussi)).map((k) => k.instanceId), 100, { min: 0 })) transformPermanent(g, g.cards[id]!);
      return true;
    case "revelerChacun": {
      const joueurs = [...(effect.avecToi ? [caster] : []), ...c.whoOf(effect.who)].filter((p, i, l) => l.indexOf(p) === i);
      const cartes = joueurs.flatMap((p) => (p.zones.library[0] ? [{ p, id: p.zones.library[0] }] : []));
      for (const { p, id } of cartes) {
        addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, p.id, [id]);
        log(g, null, `${p.name} révèle ${cardName(g, g.cards[id]!)} (${sourceName}).`);
      }
      const val = (p: PlayerState) => { const x = cartes.find((k) => k.p === p); return x ? valeur(c, x.id) : 0; };
      if (effect.puis === "creaturesEnJeu") {
        // Game Preserve : toutes, ou aucune ; sans carte révélée, il ne se passe rien.
        if (cartes.length > 0 && cartes.every(({ id }) => stateOf(g, g.cards[id]!).types.some((t) => /^creature$/i.test(t)))) for (const { p, id } of cartes) moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
        return true;
      }
      const pertes = joueurs.map((p) => ({ p, n: effect.puis === "echangePuisMain" ? joueurs.filter((x) => x !== p).reduce((t, x) => t + val(x), 0) : val(p) }));
      for (const { p, n } of pertes) if (n > 0) changeLife(g, p.id, -n);
      for (const { id } of cartes) if (g.cards[id]?.zone === "library") moveCardTo(g, id, "hand", "top");
      return true;
    }
    case "blesserJoueurOuPlaneswalker": {
      const [p] = c.whoOf(effect.who);
      const montant = Math.max(0, c.amountOf(effect.montant));
      if (!p || montant === 0) return true;
      const pw = p.zones.battlefield.filter((id) => stateOf(g, g.cards[id]!).types.some((t) => /^planeswalker$/i.test(t)));
      const choix = pw.length === 0 ? p.id : askReplacementChoice(caster.id, `${sourceName} : à qui infliger ${plural(montant, "blessure")} ?`, [{ id: p.id, label: p.name }, ...pw.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) }))], p.id);
      dealDamage(g, sourceName, choix === p.id ? { kind: "player", id: p.id } : { kind: "card", id: choix }, montant, c.damageFrom);
      return true;
    }
    case "perdentAvecPv": {
      const ids = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && g.players[id]!.life === effect.pv);
      // Tous en même temps (104.4a : si tous perdent, la partie est nulle).
      if (ids.length > 0) applySpellEffects(g, c.source, [{ type: "loseGame", who: { targetsFrom: 0 } }], ids.map((id) => ({ kind: "player" as const, id })), ids.map(() => true));
      return true;
    }
    case "reprendreExilee": {
      const liees = Object.values(g.cards).filter((k) => k.zone === "exile" && k.exiledWith === porteurId && k.ownerId === caster.id && !k.isToken).map((k) => k.instanceId);
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte exilée ${effect.vers === "hand" ? "mettre dans ta main" : "renvoyer sur le champ de bataille"} ?`, liees, 1, { ...(effect.facultatif ? { min: 0 } : {}), conseil: (x) => valeur(c, x) });
      if (!id) return true;
      const k = moveCardTo(g, id, effect.vers, "top", effect.vers === "battlefield" ? { controllerId: caster.id } : {});
      log(g, null, `${cardName(g, k)} ${effect.vers === "hand" ? `va dans la main de ${caster.name}` : "revient sur le champ de bataille"} (${sourceName}).`);
      return true;
    }
    case "cimetiereSurBibliotheque":
      // La première choisie finit le plus bas : chaque carte est posée sur la précédente.
      for (const id of choisir(c, caster.id, `${sourceName} : quelle carte de ton cimetière mettre sur ta bibliothèque (la dernière sera au-dessus) ?`, [...caster.zones.graveyard], Math.min(effect.nombre, caster.zones.graveyard.length), { conseil: (x) => -valeur(c, x), arret: false })) moveCardTo(g, id, "library", "top");
      log(g, null, `${caster.name} remet des cartes de son cimetière sur sa bibliothèque (${sourceName}).`);
      return true;
    case "deplacerMarqueurs": {
      // 122.5 : retiré de l'un et mis sur l'autre, qui doivent être là tous les deux.
      const moi = source();
      const cible = c.legal[effect.target] ? c.card(effect.target) : undefined;
      if (!moi || cible?.zone !== "battlefield") return true;
      const [de, vers] = effect.vers === "source" ? [cible, moi] : [moi, cible];
      const dispo = de.counters[effect.kind] ?? 0;
      if (dispo <= 0) return true;
      const n = effect.vers === "source" ? 1 : Number(askReplacementChoice(caster.id, `${sourceName} : combien de marqueurs ${counterLabel(effect.kind)} déplacer ?`, Array.from({ length: dispo + 1 }, (_, i) => ({ id: String(i), label: String(i) })), String(dispo)));
      if (n <= 0) return true;
      const otes = removeCounters(g, de, effect.kind, n);
      if (otes > 0) addCounters(g, g.cards[vers.instanceId]!, effect.kind, otes);
      log(g, null, `${plural(otes, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} : de ${cardName(g, de)} vers ${cardName(g, vers)}.`);
      return true;
    }
    case "baseDevient": {
      const moi = source();
      if (!moi) return true;
      const pt = { ...(effect.force !== undefined ? { power: c.amountOf(effect.force) } : {}), ...(effect.endurance !== undefined ? { toughness: c.amountOf(effect.endurance) } : {}) };
      addContinuousEffect(g, { layer: "7b", duration: { type: "forever" }, affected: [moi.instanceId], mod: { kind: "basePT", ...pt } });
      log(g, null, `${cardName(g, moi)} : ${pt.power !== undefined ? `force de base ${pt.power}` : ""}${pt.power !== undefined && pt.toughness !== undefined ? ", " : ""}${pt.toughness !== undefined ? `endurance de base ${pt.toughness}` : ""}.`);
      return true;
    }
    case "entretiensEnPlus": {
      const n = Math.max(0, c.amountOf(effect.nombre));
      // 500.10a : rien n'est ajouté au tour d'un autre joueur ; 500.10 : autant de phases de début réduites à leur entretien.
      if (n === 0 || g.turn.activePlayerId !== caster.id) return true;
      g.turn.extraPhases = [...Array<"upkeep">(n).fill("upkeep"), ...(g.turn.extraPhases ?? [])];
      log(g, null, `${g.players[g.turn.activePlayerId]!.name} aura ${plural(n, "étape d'entretien supplémentaire", "étapes d'entretien supplémentaires")}.`);
      return true;
    }
    case "exilerPermanentsOuMain": {
      const n = Math.max(0, c.amountOf(effect.nombre));
      // 101.4 : chacun choisit à son tour, puis tout est exilé en même temps ; les cartes de la main restent cachées jusque-là.
      const choix = c.whoOf(effect.who).map((p) => choisir(c, p.id, `${sourceName} : quel permanent ou quelle carte de ta main exiler ?`, [...p.zones.battlefield, ...p.zones.hand], n, { secret: true, conseil: (id) => -valeur(c, id) - (g.cards[id]!.zone === "hand" ? 0 : 1) }));
      for (const id of choix.flat()) moveCardTo(g, id, "exile", "top");
      if (choix.flat().length > 0) log(g, null, `${sourceName} : ${choix.flat().map((id) => cardName(g, g.cards[id]!)).join(", ")} : exilé(s).`);
      return true;
    }
    case "blesserParTerrainsDegages":
      for (const p of c.whoOf(effect.who)) {
        const n = g.debutTour?.turn === g.turn.number ? (g.debutTour.joueurs[p.id]?.terrainsDegages ?? 0) : 0;
        if (n > 0) dealDamage(g, sourceName, { kind: "player", id: p.id }, n, c.damageFrom);
      }
      return true;
    case "jetonsPartages": {
      // 101.4 : chacun décide à son tour, puis les jetons arrivent.
      const oui = opponentsOf(g, caster.id).filter((p) => askReplacementChoice(p.id, `${sourceName} : ${effect.question}`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }], "yes") === "yes");
      for (const p of oui) faireCommeJoueur(c, p, [effect.effet]);
      for (const _ of oui) faireCommeJoueur(c, caster, [effect.effet]);
      return true;
    }
    case "blesserParMaledictions":
      for (const p of c.whoOf(effect.who)) {
        const n = Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.attachedPlayer === p.id && stateOf(g, k).subtypes.includes("Curse")).length;
        if (n > 0) dealDamage(g, sourceName, { kind: "player", id: p.id }, n, c.damageFrom);
      }
      return true;
    case "exilerSelonMarqueurs": {
      const max = state.countersRemoved ?? 0;
      const ids = c.allMatching(effect.filtre).filter((k) => k.instanceId !== porteurId && objectInfo(g, k).manaValue <= max).map((k) => k.instanceId);
      if (ids.length > 0) log(g, null, `${sourceName} exile ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")}.`);
      for (const id of ids) moveCardTo(g, id, "exile", "top");
      return true;
    }
    case "sacrifierOuSinon":
      for (const p of c.whoOf(effect.who)) {
        const siens = sacrifiables(g, caster.id, p.id, p.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, p.id));
        const [id] = choisir(c, p.id, `${sourceName} : quel permanent sacrifier ?`, siens, 1, { conseil: (x) => -valeur(c, x) });
        if (id) {
          log(g, null, `${p.name} sacrifie ${cardName(g, g.cards[id]!)} (${sourceName}).`);
          sacrificePermanent(g, g.cards[id]!);
        } else {
          log(g, null, `${p.name} n'a rien à sacrifier (${sourceName}).`);
          faireCommeJoueur(c, caster, effect.sinon);
        }
      }
      return true;
    case "dessusSelonAdversaires": {
      const adversaires = opponentsOf(g, caster.id);
      const ordre = [...g.turnOrder.slice(g.turnOrder.indexOf(caster.id)), ...g.turnOrder].flatMap((id, i, l) => (l.indexOf(id) === i ? adversaires.filter((p) => p.id === id) : []));
      const reveler = (): { id: CardInstanceId; n: number } | null => {
        const id = caster.zones.library[0];
        if (!id) return null;
        addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, caster.id, [id]);
        log(g, null, `${caster.name} révèle ${cardName(g, g.cards[id]!)} (${sourceName}).`);
        return { id, n: valeur(c, id) };
      };
      /** 119.4 : on ne paie des points de vie que si l'on en a assez. */
      const accepte = (p: PlayerState, carte: { id: CardInstanceId; n: number }): boolean => {
        if (effect.prix === "vie" && p.life < carte.n) return false;
        const nom = cardName(g, g.cards[carte.id]!);
        const question = effect.prix === "vie" ? `payer ${carte.n} PV pour exiler ${nom} ?` : `envoyer ${nom} au cimetière et recevoir ${plural(carte.n, "blessure")} ?`;
        return askReplacementChoice(p.id, `${sourceName} : ${question}`, [{ id: "yes", label: "Oui" }, { id: "no", label: `Non, ${caster.name} la prend en main` }], carte.n * 4 <= p.life ? "yes" : "no") === "yes";
      };
      const poser = (p: PlayerState | undefined, carte: { id: CardInstanceId; n: number }): void => {
        if (p && effect.prix === "vie" && carte.n > 0) payLife(g, p, carte.n);
        moveCardTo(g, carte.id, p ? effect.vers : "hand", "top");
        log(g, null, p ? `${p.name} ${effect.prix === "vie" ? `paie ${carte.n} PV : la carte est exilée` : "l'envoie au cimetière"} (${sourceName}).` : `La carte va dans la main de ${caster.name} (${sourceName}).`);
        if (p && effect.prix === "blessures" && carte.n > 0) dealDamage(g, sourceName, { kind: "player", id: p.id }, carte.n, c.damageFrom);
      };
      if (effect.chacun) for (const p of ordre) {
        const carte = reveler();
        if (carte) poser(accepte(p, carte) ? p : undefined, carte);
      } else {
        const carte = reveler();
        if (carte) poser(ordre.find((p) => accepte(p, carte)), carte);
      }
      return true;
    }
    case "retirerDeSoi": {
      const moi = source();
      const n = moi ? Math.min(moi.counters[effect.kind] ?? 0, Math.max(0, c.amountOf(effect.nombre))) : 0;
      if (moi && n > 0) {
        removeCounters(g, moi, effect.kind, n);
        log(g, null, `${plural(n, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} : retiré(s) de ${cardName(g, moi)}.`);
      }
      return true;
    }
    case "piocheSelonToxique": {
      const [id] = choisir(c, caster.id, `${sourceName} : quelle créature choisir (tu pioches selon sa valeur de toxicité) ?`, caster.zones.battlefield.filter((x) => isCreature(g, g.cards[x]!)), 1, { conseil: (x) => totalToxic(g, g.cards[x]!) });
      const n = id ? totalToxic(g, g.cards[id]!) : 0;
      if (n > 0) drawCards(g, caster, n);
      return true;
    }
    case "exileesSousTonControle": {
      const ids = Object.values(g.cards).filter((k) => k.zone === "exile" && k.exiledWith === porteurId && !k.isToken && stateOf(g, k).types.some((t) => /^creature$/i.test(t))).map((k) => k.instanceId);
      for (const id of ids) {
        const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        if (k.zone !== "battlefield") continue;
        addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [k.instanceId], mod: { kind: "keywords", keywords: [effect.motCle] } });
        log(g, null, `${cardName(g, k)} arrive sur le champ de bataille sous le contrôle de ${caster.name} (${sourceName}).`);
      }
      return true;
    }
    case "regarderAuHasard":
      for (const p of c.whoOf(effect.who)) {
        const [id] = auHasard(c, [...p.zones.hand], 1);
        if (!id) continue;
        addRevealed(g, g.cards[id]!, [caster.id]);
        announceReveal(g, p.id, [id], [caster.id]);
        log(g, null, `${caster.name} regarde une carte au hasard de la main de ${p.name} (${sourceName}).`);
      }
      return true;
    case "renvoyerAurasDe": {
      const h = c.legal[effect.target] ? c.card(effect.target) : undefined;
      if (h?.zone !== "battlefield") return true;
      const ids = Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.attachedTo === h.instanceId && stateOf(g, k).subtypes.includes("Aura")).map((k) => k.instanceId);
      if (ids.length > 0) log(g, null, `${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")} : renvoyée(s) dans la main de leur propriétaire (${sourceName}).`);
      for (const id of ids) moveCardTo(g, id, "hand", "top");
      return true;
    }
    case "entretienCumulatif": {
      const moi = source();
      if (!moi) return true;
      addCounters(g, moi, "age", 1);
      const n = g.cards[porteurId]?.counters.age ?? 0;
      if (n > 0 && payerParAge(c, effect.cout, n, moi)) return true;
      const reste = source();
      if (reste) {
        log(g, null, `L'entretien cumulatif de ${sourceName} n'est pas payé.`);
        sacrificePermanent(g, reste);
      }
      return true;
    }
    default:
      return false;
  }
}
