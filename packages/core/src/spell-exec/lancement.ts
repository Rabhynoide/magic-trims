import type { Effect } from "../effects-types.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { applySpellEffects, askOrderByChoice, cardName, dealDamage, log, moveCardTo, opponentsOf, plural, addRevealed, retargetSlotsToSelf } from "../reducer.js";
import { withDamageEvent } from "../reducer-effets.js";
import { objectInfo } from "../combat.js";
import { shuffleInPlace } from "../rng.js";
import type { CardInstance, CardInstanceId } from "../types.js";
import { remplacerCible } from "../effects-types-cibles.js";
import { copiable } from "../reducer-marqueurs.js";
import { KEYWORD_HELP } from "../effects.js";
import { askReplacementChoice } from "../replacement.js";
import { attachByEffect } from "./modifications.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { creerJetonsCopies } from "./jetons-copies.js";
import { resolvingStack } from "./lancer-jouer.js";

const TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"];
const typesDe = (ligne: string): string[] => TYPES.filter((t) => new RegExp(`\\b${t}\\b`).test(ligne));

/** Effets de `lecteurs/lancement.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyLancementEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, self, state } = c;
  /** Le sort de l'événement, s'il est encore sur la pile. */
  const sort = (): CardInstance | undefined => {
    const k = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
    return k?.zone === "stack" && !k.ability ? k : undefined;
  };
  /** Sa valeur de mana et ses types : au lancement s'il a quitté la pile (608.2h). */
  const record = () => Object.values(g.players).flatMap((p) => p.castHistory?.spells ?? []).find((r) => r.cardId === ability?.eventCardId);
  const typesDuSort = (): string[] => typesDe(record()?.typeLine ?? faceDe(ability?.eventCardId));
  const faceDe = (id: CardInstanceId | undefined): string => {
    const k = id ? g.cards[id] : undefined;
    const d = k && g.cardData[k.cardId];
    return d?.faces?.[k!.faceIndex]?.typeLine ?? d?.typeLine ?? "";
  };
  const carteEnBibliotheque = (id: CardInstanceId): { types: string[]; mv: number } => {
    const d = g.cardData[g.cards[id]!.cardId];
    // 709.4, 712.8a : une carte double hors de la pile : sa valeur de mana entière, les types de sa face avant (des deux moitiés d'une carte partagée).
    return { types: typesDe(d?.typeLine.split(" // ")[0] ?? ""), mv: d?.manaValue ?? 0 };
  };
  const valeurDuSort = (): number | undefined => {
    const s = sort();
    return record()?.manaValue ?? (s ? objectInfo(g, s).manaValue : undefined);
  };
  /** Exile les cartes du dessus jusqu'à la première qui convient. */
  const exilerJusqua = (joueur: string, convient: (types: string[]) => boolean): { trouvee?: CardInstanceId; autres: CardInstanceId[] } => {
    const autres: CardInstanceId[] = [];
    const lib = g.players[joueur]!.zones.library;
    for (let n = lib.length; n > 0; n--) {
      const id = g.players[joueur]!.zones.library[0]!;
      const { types } = carteEnBibliotheque(id);
      const k = moveCardTo(g, id, "exile", "top");
      if (k.zone === "exile") addRevealed(g, k, g.turnOrder);
      if (k.zone === "exile" && convient(types)) return { trouvee: id, autres };
      autres.push(id);
    }
    return { autres };
  };
  switch (effect.type) {
    case "donnerAuSort": {
      const s = sort();
      const cibles = [...(s ? [s] : []), ...(effect.copies ? g.stack.map((id) => g.cards[id]!).filter((k) => k && (state.copiesDuSort ?? []).includes(k.instanceId)) : [])];
      for (const k of cibles) {
        const e = editCardOf(g, k);
        e.spellGrants = [...new Set([...(e.spellGrants ?? []), ...effect.mots])];
        log(g, null, `${cardName(g, k)} gagne ${effect.mots.map((m) => KEYWORD_HELP[m.split(" ")[0]!]?.name.toLowerCase() ?? m.toLowerCase()).join(" et ")}.`);
      }
      return true;
    }
    case "reciblerLeSort": {
      let s = sort();
      if (!s?.targets?.length) return true;
      if (effect.hote) {
        const hote = self?.zone === "battlefield" && self.attachedTo ? g.cards[self.attachedTo] : undefined;
        const [place] = hote ? retargetSlotsToSelf(g, s, hote) : [];
        if (!hote || place === undefined) return true;
        s = editCardOf(g, s);
        s.targets![place] = remplacerCible(s.targets![place], { kind: "card", id: hote.instanceId });
        log(g, null, `La cible de ${cardName(g, s)} devient ${cardName(g, hote)}.`);
        return true;
      }
      s = editCardOf(g, s);
      s.newTargets = true;
      s.retargetBy = caster.id;
      log(g, null, `${caster.name} peut choisir de nouvelles cibles pour ${cardName(g, s)}.`);
      return true;
    }
    case "comparerLeDessus": {
      const joueurs = effect.adversaires ? opponentsOf(g, caster.id) : [caster];
      const vues = joueurs.flatMap((p) => p.zones.library.slice(0, 1));
      for (const id of vues) {
        addRevealed(g, g.cards[id]!, g.turnOrder);
        log(g, null, `${g.players[g.cards[id]!.ownerId]!.name} révèle ${cardName(g, g.cards[id]!)} (${sourceName}).`);
      }
      const mv = valeurDuSort();
      const siens = typesDuSort();
      const oui = vues.some((id) => {
        const k = carteEnBibliotheque(id);
        return effect.sur === "valeur" ? k.mv === mv : k.types.some((t) => siens.includes(t));
      });
      const suite = oui ? effect.alors : effect.sinon;
      if (suite) applySpellEffects(g, source, suite, targets, legal);
      return true;
    }
    case "preterLeDessus": {
      const joueur = c.eventPlayer;
      const id = caster.zones.library[0];
      if (!joueur || joueur.hasConceded || !id || carteEnBibliotheque(id).types.includes("Land")) return true;
      editCard(g, id).castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: joueur.id, fromLibrary: true };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: id, playerId: joueur.id, declined: "stay" };
      log(g, null, `${joueur.name} peut lancer ${cardName(g, g.cards[id]!)} sans payer son coût de mana (${sourceName}).`);
      return true;
    }
    case "exilerEnSeResolvant": {
      // 614.1a : noté sur le sort ; appliqué par `finishSpell` s'il se résout (contrecarré, il va au cimetière).
      const s = sort();
      if (!s || s.spellCopy) return true;
      const marque = editCardOf(g, s);
      marque.exileOnResolveWith = ability?.sourceId ?? source.instanceId;
      marque.exileOnResolvePuis = { joueur: caster.id, ...(effect.complot ? { complot: true } : {}), ...(effect.marqueurs ? { marqueurs: effect.marqueurs } : {}), ...(effect.suspension ? { suspension: true } : {}) };
      log(g, null, `${cardName(g, s)} sera exilé(e) en se résolvant (${sourceName}).`);
      return true;
    }
    case "tempeteDeSorts": {
      const joueur = c.eventPlayer;
      if (!joueur) return true;
      const types = typesDuSort();
      const s = sort();
      const exilees: CardInstanceId[] = [];
      if (s) {
        const nom = cardName(g, s);
        const copie = s.spellCopy;
        const k = moveCardTo(g, s.instanceId, "exile", "top");
        if (k.zone === "exile" && !copie) exilees.push(k.instanceId);
        log(g, null, `${joueur.name} exile ${nom} (${sourceName}).`);
      }
      const { trouvee, autres } = exilerJusqua(joueur.id, (t) => t.some((x) => types.includes(x)));
      log(g, null, `${sourceName} : ${joueur.name} exile ${plural(autres.length + (trouvee ? 1 : 0), "carte")} du dessus de sa bibliothèque${trouvee ? `, jusqu'à ${cardName(g, g.cards[trouvee]!)}` : ""}.`);
      const dessous = [...exilees, ...autres].filter((id) => g.cards[id]?.zone === "exile");
      const lancable = trouvee && !carteEnBibliotheque(trouvee).types.includes("Land");
      if (trouvee && !lancable) dessous.push(trouvee);
      g.rngState = shuffleInPlace(dessous, g.rngState);
      for (const id of dessous) moveCardTo(g, id, "library", "bottom");
      if (!trouvee || !lancable) return true;
      editCard(g, trouvee).castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, caster: joueur.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: trouvee, playerId: joueur.id, declined: "bottom", randomBottom: dessous };
      return true;
    }
    case "exilerEtBlesserSelonEcart": {
      const mv = valeurDuSort() ?? 0;
      const s = sort();
      if (s) {
        log(g, null, `${cardName(g, s)} est exilé(e) (${sourceName}).`);
        moveCardTo(g, s.instanceId, "exile", "top");
      }
      const { trouvee, autres } = exilerJusqua(caster.id, (t) => !t.includes("Land"));
      log(g, null, `${sourceName} : ${caster.name} exile ${plural(autres.length + (trouvee ? 1 : 0), "carte")} du dessus de sa bibliothèque${trouvee ? `, jusqu'à ${cardName(g, g.cards[trouvee]!)}` : ""}.`);
      if (!trouvee) return true;
      const ecart = Math.abs(mv - carteEnBibliotheque(trouvee).mv);
      if (ecart > 0) withDamageEvent(g, () => { for (const p of opponentsOf(g, caster.id)) state.dealt += dealDamage(g, sourceName, { kind: "player", id: p.id }, ecart, c.damageFrom); });
      editCard(g, trouvee).castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: trouvee, playerId: caster.id, declined: "stay" };
      return true;
    }
    case "attacherSourceAuJeton": {
      const equipement = ability ? g.cards[ability.sourceId] : self;
      if (equipement?.zone !== "battlefield" || (ability?.sourceMoves !== undefined && (equipement.moves ?? 0) !== ability.sourceMoves)) return true;
      const jetons = state.lastObjects.map((id) => g.cards[id]).filter((k): k is CardInstance => k?.zone === "battlefield" && !!k.isToken);
      if (jetons.length === 0) return true;
      const pris = askReplacementChoice(caster.id, `${sourceName} : attacher cet Équipement au jeton ?`, [...jetons.map((k) => ({ id: k.instanceId, cardId: k.instanceId, label: `Attacher à ${cardName(g, k)}` })), { id: "non", label: "Ne pas l'attacher" }], jetons[0]!.instanceId);
      if (pris !== "non") attachByEffect(g, equipement, { kind: "card", card: g.cards[pris]! });
      return true;
    }
    case "exilerSaMain": {
      const main = [...caster.zones.hand];
      for (const id of main) moveCardTo(g, id, "exile", "top");
      log(g, null, `${caster.name} exile sa main (${plural(main.length, "carte")}, ${sourceName}).`);
      return true;
    }
    case "copierUneCibleDuSort": {
      const s = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const vises = [...new Set((s?.targets ?? []).flatMap((t) => (t.kind === "card" && t.id !== ability?.sourceId ? [t.id] : [])))].filter((id) => g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === caster.id);
      const [id] = choisir(c, caster.id, `${sourceName} : quel permanent copier ?`, vises, 1);
      if (id && !g.cards[id]!.faceDown) creerJetonsCopies(c, copiable(g, g.cards[id]!), {});
      return true;
    }
    default:
      return false;
  }
}
