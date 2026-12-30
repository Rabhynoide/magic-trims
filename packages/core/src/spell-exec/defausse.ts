import { matchesCardInHand, type Effect } from "../effects.js";
import type { PermanentFilter } from "../effects-types.js";
import { editCardOf } from "../etat-copie.js";
import { addCounters, addRevealed, announceReveal, cardName, discardCards, drawCards, emit, log, moveCardTo, plural } from "../reducer.js";
import { nextRandom } from "../rng.js";
import { askReplacementChoice } from "../replacement.js";
import type { CardInstanceId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext, MoveRecord } from "./context.js";

const COULEURS: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };

/** Tire `n` cartes au hasard parmi celles-ci. */
export function auHasard(c: EffectContext, ids: CardInstanceId[], n: number): CardInstanceId[] {
  const reste = [...ids];
  const tirees: CardInstanceId[] = [];
  while (tirees.length < n && reste.length > 0) {
    const r = nextRandom(c.g.rngState);
    c.g.rngState = r.state;
    tirees.push(reste.splice(Math.floor(r.value * reste.length), 1)[0]!);
  }
  return tirees;
}

const valeur = (c: EffectContext, id: CardInstanceId): number => c.g.cardData[c.g.cards[id]!.cardId]?.manaValue ?? 0;
const convient = (c: EffectContext, p: PlayerState, id: CardInstanceId, filtre?: PermanentFilter): boolean => !filtre || matchesCardInHand(c.g, c.g.cards[id]!, filtre, p.id);

/** Toutes ces cartes sont défaussées en même temps, chacune par son propriétaire (101.4). */
function defausser(c: EffectContext, choix: { p: PlayerState; ids: CardInstanceId[] }[], hasard = false): void {
  const { g, state } = c;
  for (const { p, ids } of choix) {
    if (ids.length === 0) continue;
    const noms = ids.map((id) => cardName(g, g.cards[id]!)).join(", ");
    discardCards(g, ids);
    log(g, null, `${p.name} défausse ${noms}${hasard ? " (au hasard)" : ""}.`);
    if (hasard) emit(g, { type: "action", action: "hasard", playerId: p.id });
  }
  state.discardedThisWay = choix.flatMap((x) => x.ids);
}

/** Les cartes défaussées pendant cette résolution, ou pour le coût (`moves[-1]`), de la plus récente à la plus ancienne phrase. */
export function defausseesDeCetteFacon(c: EffectContext, filtre?: PermanentFilter): MoveRecord[] {
  return Object.values(c.state.moves)
    .flat()
    // Une carte partie cachée dans la bibliothèque n'a plus de caractéristiques connues (701.9c).
    .filter((m) => m.discarded && (!filtre || (m.typeLine !== "" && !!c.g.cards[m.cardId] && matchesCardInHand(c.g, c.g.cards[m.cardId]!, filtre, c.caster.id))));
}

/** Effets de `lecteurs/defausse.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyDefausseEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, sourceName, state } = c;
  switch (effect.type) {
    case "peutDefausser": {
      const total = typeof effect.nombre === "string" && (effect.nombre === "main" || effect.nombre === "tout") ? null : Math.max(0, c.amountOf(effect.nombre));
      const choix: { p: PlayerState; ids: CardInstanceId[]; fait: boolean }[] = [];
      for (const p of c.whoOf(effect.who)) {
        const main = p.zones.hand.filter((id) => convient(c, p, id, effect.filtre));
        // Conseil (bot) : les cartes les moins chères ; rien quand le choix est libre et sans contrepartie connue.
        const conseil = (id: CardInstanceId) => -valeur(c, id);
        if (effect.nombre === "main") {
          const oui = askReplacementChoice(p.id, `${sourceName} : défausser toute ta main (${plural(main.length, "carte")}) ?`, [{ id: "yes", label: "Défausser ma main" }, { id: "no", label: "Garder ma main" }], main.length < 3 ? "yes" : "no");
          choix.push({ p, ids: oui === "yes" ? main : [], fait: oui === "yes" });
          continue;
        }
        const max = total ?? main.length;
        if (effect.hasard && total === null) {
          // Rites of Initiation : le joueur annonce combien, puis le hasard désigne lesquelles.
          const n = Number(askReplacementChoice(p.id, `${sourceName} : combien de cartes défausser au hasard ?`, Array.from({ length: main.length + 1 }, (_, k) => ({ id: String(k), label: plural(k, "carte") })), "0"));
          choix.push({ p, ids: auHasard(c, main, n), fait: n > 0 });
          continue;
        }
        if (effect.jusqua || effect.nombre === "tout") {
          const ids = choisir(c, p.id, `${sourceName} : quelle carte défausser ?`, main, Math.min(max, main.length), { min: 0, secret: true, conseil, arret: effect.piocheAutant === undefined });
          choix.push({ p, ids, fait: ids.length > 0 });
          continue;
        }
        // 118.3 : « may discard two cards » : toutes, ou aucune.
        const possible = main.length >= max && max > 0;
        const oui = possible && askReplacementChoice(p.id, `${sourceName} : défausser ${plural(max, "carte")}${effect.hasard ? " au hasard" : ""} ?`, [{ id: "yes", label: "Défausser" }, { id: "no", label: "Ne pas défausser" }], "yes") === "yes";
        if (!oui) log(g, null, `${p.name} ne défausse pas (${sourceName}).`);
        choix.push({ p, ids: !oui ? [] : effect.hasard ? auHasard(c, main, max) : choisir(c, p.id, `${sourceName} : quelle carte défausser ?`, main, max, { secret: true, conseil }), fait: oui });
      }
      defausser(c, choix, !!effect.hasard);
      state.paid = state.optionalDone = choix.some((x) => x.fait);
      if (effect.nombre === "main") state.mainsJetees = choix.filter((x) => x.fait).map((x) => x.p.id);
      for (const { p, ids, fait } of choix) {
        if (effect.piocheAutant !== undefined && ids.length + effect.piocheAutant > 0) drawCards(g, p, ids.length + effect.piocheAutant);
        if (effect.pioche !== undefined && fait) drawCards(g, p, Math.max(0, c.amountOf(effect.pioche, p)));
      }
      return true;
    }
    case "garderEnMain": {
      const choix = c.whoOf(effect.who).map((p) => {
        const garde: CardInstanceId[] = [];
        if (effect.parCouleur) {
          // Noxious Vapors : une même carte multicolore peut être choisie pour plusieurs couleurs.
          for (const [k, mot] of Object.entries(COULEURS)) garde.push(...choisir(c, p.id, `${sourceName} : quelle carte ${mot} garder ?`, p.zones.hand.filter((id) => g.cardData[g.cards[id]!.cardId]?.colors.includes(k as never)), 1, { conseil: (id) => valeur(c, id) }));
          return { p, ids: p.zones.hand.filter((id) => !garde.includes(id) && convient(c, p, id, { types: [], notTypes: ["land"] })) };
        }
        const n = Math.min(p.zones.hand.length, Math.max(0, c.amountOf(effect.nombre)));
        garde.push(...choisir(c, p.id, `${sourceName} : quelle carte garder en main ?`, [...p.zones.hand], n, { secret: true, conseil: (id) => valeur(c, id) }));
        return { p, ids: p.zones.hand.filter((id) => !garde.includes(id)) };
      });
      defausser(c, choix);
      state.paid = choix.some((x) => x.ids.length > 0);
      return true;
    }
    case "choisirDansLaMain": {
      const par = effect.par ? c.whoOf(effect.par)[0] : caster;
      if (!par) return true;
      const choix = c.whoOf(effect.who).map((p) => {
        const pris: CardInstanceId[] = [];
        for (const un of effect.choix) {
          const plafond = un.valeurMax === undefined ? Infinity : c.amountOf(un.valeurMax);
          const ids = p.zones.hand.filter((id) => !pris.includes(id) && valeur(c, id) <= plafond && convient(c, p, id, un.filtre));
          pris.push(...choisir(c, par.id, `${sourceName} : quelle carte ${p.id === par.id ? "défausser" : `${p.name} défausse-t-il/elle`} ?`, ids, Math.min(ids.length, Math.max(0, c.amountOf(un.nombre))), { ...(effect.facultatif ? { min: 0 } : {}), conseil: (id) => valeur(c, id) }));
        }
        return { p, ids: pris };
      });
      defausser(c, choix);
      state.paid = state.optionalDone = choix.some((x) => x.ids.length > 0);
      return true;
    }
    case "defausserPiochees": {
      // Les cartes piochées par l'effet d'avant et encore en main (une pioche remplacée n'en fait pas partie).
      const piochees: CardInstanceId[] = [];
      for (let i = state.current - 1; i >= 0 && piochees.length === 0; i--) piochees.push(...(state.moves[i] ?? []).filter((m) => m.from === "library" && m.to === "hand" && m.controllerId === caster.id && g.cards[m.cardId]?.zone === "hand").map((m) => m.cardId));
      if (effect.saufTerrain) {
        for (const id of piochees) addRevealed(g, g.cards[id]!, g.turnOrder);
        if (piochees.length > 0) announceReveal(g, caster.id, piochees);
        const ids = piochees.filter((id) => convient(c, caster, id, { types: [], notTypes: ["land"] }));
        defausser(c, [{ p: caster, ids }]);
        return true;
      }
      defausser(c, [{ p: caster, ids: choisir(c, caster.id, `${sourceName} : laquelle de ces cartes défausser ?`, piochees, Math.min(piochees.length, effect.nombre), { conseil: (id) => -valeur(c, id) }) }]);
      return true;
    }
    case "deplacerDefaussees": {
      const ids = [...new Set(defausseesDeCetteFacon(c, effect.filtre).map((m) => m.cardId))].filter((id) => g.cards[id]?.zone === "graveyard");
      const prises = effect.max === undefined ? ids : choisir(c, caster.id, `${sourceName} : quelle carte défaussée ${effect.vers === "battlefield" ? "mettre sur le champ de bataille" : effect.vers === "hand" ? "reprendre en main" : "exiler"} ?`, ids, Math.min(ids.length, effect.max), { ...(effect.facultatif ? { min: 0 } : {}), conseil: (id) => valeur(c, id) });
      for (const id of prises) {
        const arrivee = moveCardTo(g, id, effect.vers, "top", effect.vers === "battlefield" ? { controllerId: caster.id, ...(effect.engagee ? { tapped: true } : {}) } : {});
        if (arrivee.zone !== effect.vers) continue;
        log(g, null, `${cardName(g, arrivee)} ${effect.vers === "battlefield" ? `arrive sur le champ de bataille sous le contrôle de ${caster.name}` : effect.vers === "hand" ? "revient dans la main de son propriétaire" : "est exilée"} (${sourceName}).`);
        if (effect.vers === "exile") {
          editCardOf(g, arrivee).exiledWith = c.ability?.sourceId ?? c.source.instanceId;
          state.exiledThisWay.push(id);
          if (effect.marqueur) addCounters(g, g.cards[id]!, effect.marqueur, 1);
        }
      }
      state.paid = state.optionalDone = prises.length > 0;
      return true;
    }
    case "exileesEnMain": {
      const porteur = c.ability?.sourceId ?? c.source.instanceId;
      const liees = Object.values(g.cards).filter((k) => k.zone === "exile" && k.exiledWith === porteur && !k.isToken);
      for (const k of liees) moveCardTo(g, k.instanceId, effect.vers, "top");
      // Valakut Exploration : « then ~ deals that much damage ».
      if (effect.vers === "graveyard") c.state.sacrificedCount = liees.length;
      if (liees.length > 0) log(g, null, `${plural(liees.length, "carte exilée", "cartes exilées")} avec ${sourceName} : ${effect.vers === "hand" ? "dans la main de leur propriétaire" : "au cimetière de leur propriétaire"}.`);
      return true;
    }
    default:
      return false;
  }
}
