import type { Effect } from "../effects.js";
import { editCardOf } from "../etat-copie.js";
import { counterLabel } from "../counters.js";
import { matchesCardInHand } from "../effects.js";
import { addCounters, addRevealed, announceReveal, cardName, discardCards, log, moveCardTo } from "../reducer.js";
import type { CardInstanceId } from "../types.js";
import { payerEnsemble } from "./cout-resolution.js";
import { nextTimestamp } from "../layers.js";
import { applySpellEffects } from "../reducer-effets.js";
import { auraDeLicide } from "../reducer-sorts.js";
import { askReplacementChoice } from "../replacement.js";
import { attachByEffect } from "./modifications.js";
import { emitUnattached } from "../reducer-instances.js";
import type { EffectContext } from "./context.js";
import { auHasard } from "./defausse.js";

const COULEURS_FR: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };

/** Paiements proposés à la résolution et leurs suites (`lecteurs/peut-payer.ts`). Faux si l'effet n'est pas de cette famille. */
export function applyPeutPayerEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, state } = c;
  const moi = ability ? g.cards[ability.sourceId] : undefined;
  switch (effect.type) {
    case "devientAura": {
      const t = targets[effect.target];
      const hote = legal[effect.target] && t?.kind === "card" ? g.cards[t.id] : undefined;
      // Le Licide parti, ou déjà une Aura (capacité activée deux fois en réponse) : la capacité « perdue » ne fait plus rien.
      if (moi?.zone !== "battlefield" || moi.originalCardId || moi.isToken || moi.faceDown || !hote) return true;
      const aura = editCardOf(g, moi);
      aura.originalCardId = aura.cardId;
      aura.cardId = auraDeLicide(g, aura.cardId, effect.cout);
      aura.timestamp = nextTimestamp(g);
      log(g, null, `${cardName(g, aura)} devient une Aura.`);
      // Sans hôte valable (protection), elle reste détachée et va au cimetière (704.5m).
      attachByEffect(g, aura, { kind: "card", card: hote });
      return true;
    }
    case "finDeLAura": {
      if (moi?.zone !== "battlefield" || !moi.originalCardId) return true;
      const k = editCardOf(g, moi);
      const avant = k.attachedTo;
      k.cardId = k.originalCardId!;
      delete k.originalCardId;
      delete k.attachedTo;
      emitUnattached(g, k, avant);
      log(g, null, `${cardName(g, k)} redevient une créature.`);
      return true;
    }
    case "ignorerInterditRecherche": {
      if (!moi) return true;
      const deja = caster.ignoreInterditRecherche?.turn === g.turn.number ? caster.ignoreInterditRecherche.sources : [];
      caster.ignoreInterditRecherche = { turn: g.turn.number, sources: [...deja, moi.instanceId] };
      log(g, null, `${caster.name} ignore l'interdiction de chercher de ${cardName(g, moi)} jusqu'à la fin du tour.`);
      return true;
    }
    case "choixCouleur": {
      const couleur = askReplacementChoice(caster.id, `${sourceName} : quelle couleur ?`, Object.keys(effect.parCouleur).map((k) => ({ id: k, label: COULEURS_FR[k]!.charAt(0).toUpperCase() + COULEURS_FR[k]!.slice(1) })), couleurConseillee(c, Object.keys(effect.parCouleur)));
      log(g, null, `${caster.name} choisit la couleur ${COULEURS_FR[couleur]} (${sourceName}).`);
      applySpellEffects(g, source, effect.parCouleur[couleur]!, targets, legal);
      return true;
    }
    case "unirLesForces":
      state.nombrePaye = payerEnsemble(c);
      return true;
    case "defausserFiltre": {
      for (const p of c.whoOf(effect.who)) {
        for (const id of p.zones.hand) addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, p.id, p.zones.hand, g.turnOrder, `Main de ${p.name}`);
        const couleurs = effect.couleursSacrifiee ? (state.sacrificedStats ?? source.sacrificedStats)?.colors ?? [] : undefined;
        const mv = effect.valeur === undefined ? undefined : c.amountOf(effect.valeur);
        let jetees = p.zones.hand.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filtre, p.id) && (mv === undefined || valeur(c, id) === mv) && (!couleurs || (g.cardData[g.cards[id]!.cardId]?.colors ?? []).some((k) => couleurs.includes(k))));
        if (effect.hasard !== undefined) jetees = auHasard(c, jetees, effect.hasard);
        log(g, null, `${p.name} révèle sa main et défausse ${jetees.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"}.`);
        discardCards(g, jetees);
      }
      return true;
    }
    case "revelerEtDefausser": {
      const p = c.whoOf(effect.who)[0];
      if (!p) return true;
      const nombre = Math.min(p.zones.hand.length, Math.max(0, c.amountOf(effect.nombre)));
      const montrees: CardInstanceId[] = effect.hasardPuis ? auHasard(c, p.zones.hand, nombre) : [];
      const choisir = (joueur: string, question: string, ids: CardInstanceId[], pire: boolean) => {
        const tri = [...ids].sort((a, b) => (valeur(c, a) - valeur(c, b)) * (pire ? 1 : -1));
        return ids.length === 1 ? ids[0]! : askReplacementChoice(joueur, `${sourceName} : ${question}`, ids.map((id) => ({ id, label: cardName(g, g.cards[id]!) })), tri[0]!);
      };
      // La main entière révélée : aucun choix à faire.
      while (montrees.length < nombre) montrees.push(choisir(p.id, `quelle carte révéler ? (${montrees.length + 1} sur ${nombre})`, p.zones.hand.filter((id) => !montrees.includes(id)), true));
      if (montrees.length === 0) return true;
      for (const id of montrees) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, p.id, montrees, g.turnOrder, `Cartes révélées par ${p.name}`);
      const jetees: CardInstanceId[] = effect.hasardPuis ? montrees.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.hasardPuis!, p.id)) : [];
      const aChoisir = effect.hasardPuis ? 0 : Math.min(montrees.length, effect.choisies ?? 1);
      while (jetees.length < aChoisir) jetees.push(choisir(caster.id, `quelle carte ${p.name} défausse-t-il ?${aChoisir > 1 ? ` (${jetees.length + 1} sur ${aChoisir})` : ""}`, montrees.filter((id) => !jetees.includes(id)), false));
      log(g, null, `${p.name} révèle ${montrees.map((id) => cardName(g, g.cards[id]!)).join(", ")} et défausse ${jetees.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"}.`);
      discardCards(g, jetees);
      return true;
    }
    case "prochainSortEnPv":
      caster.prochainSortEnPv = { turn: g.turn.number, sourceId: ability?.sourceId ?? source.instanceId };
      log(g, null, `${caster.name} pourra payer en points de vie son prochain sort de ce tour (${sourceName}).`);
      return true;
    case "revenirDeLExilLie": {
      const liees = Object.values(g.cards).filter((k) => k.zone === "exile" && k.exiledWith === (ability?.sourceId ?? source.instanceId) && !k.isToken);
      if (liees.length === 0) return true;
      const conseil = [...liees].sort((a, b) => valeur(c, b.instanceId) - valeur(c, a.instanceId))[0]!.instanceId;
      const id = liees.length === 1 ? liees[0]!.instanceId : askReplacementChoice(caster.id, `${sourceName} : quelle carte exilée renvoyer sur le champ de bataille ?`, liees.map((k) => ({ id: k.instanceId, label: cardName(g, k) })), conseil);
      const revenue = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${cardName(g, revenue)} revient sur le champ de bataille sous le contrôle de ${caster.name}.`);
      return true;
    }
    case "marqueurAuChoix": {
      const porteur = effect.sur === "event" ? (ability?.eventCardId ? g.cards[ability.eventCardId] : undefined) : moi?.attachedTo ? g.cards[moi.attachedTo] : undefined;
      if (porteur?.zone !== "battlefield") return true;
      const genre = askReplacementChoice(caster.id, `${sourceName} : quel marqueur mettre sur ${cardName(g, porteur)} ?`, effect.genres.map((k) => ({ id: k, label: `Marqueur ${counterLabel(k)}` })), effect.genres[0]!);
      if (addCounters(g, porteur, genre, 1) > 0) log(g, null, `${cardName(g, porteur)} reçoit un marqueur ${counterLabel(genre)}.`);
      return true;
    }
  }
  return false;
}

/** Conseil : la valeur d'une carte (sa valeur de mana). */
const valeur = (c: EffectContext, id: CardInstanceId): number => c.g.cardData[c.g.cards[id]!.cardId]?.manaValue ?? 0;

/** Conseil (bot) : la couleur la plus fréquente sur le champ de bataille chez ses adversaires. */
function couleurConseillee(c: EffectContext, couleurs: string[]): string {
  const adverses = c.whoOf("opponents").flatMap((p) => p.zones.battlefield.map((id) => c.g.cards[id]!));
  const n = (k: string) => adverses.filter((x) => c.g.cardData[x.cardId]?.colors.includes(k as never)).length;
  return [...couleurs].sort((a, b) => n(b) - n(a))[0]!;
}
