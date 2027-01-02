import { creatureStats, isCreature } from "./combat.js";
import { counterLabel } from "./counters.js";
import { KEYWORD_HELP } from "./effects-support.js";
import { matchesPermanent } from "./effects-match.js";
import { editCardOf } from "./etat-copie.js";
import { addContinuousEffect } from "./layers.js";
import type { ActionEnArrivant } from "./lecteurs/arrivee-statique.js";
import { cardName, log, plural, setDayNight } from "./reducer-divers.js";
import { opponentsOf } from "./reducer-degats.js";
import { announceReveal } from "./reducer-instances.js";
import { currentTypeLine } from "./reducer-mana.js";
import { copiable, removeCounters } from "./reducer-marqueurs.js";
import { payLife, sacrificePermanent } from "./reducer-permanents.js";
import { discardCards, millTop, moveCardTo } from "./reducer-zones.js";
import { applySpellEffects } from "./reducer-effets.js";
import { askReplacementChoice } from "./replacement.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";

const FIN = "stop";
const MOTS: Record<string, string> = { war: "guerre", peace: "paix" };
/** Le mot choisi, en français s'il est connu (« war » → « guerre »). */
export const motChoisi = (mot: string, majuscule = false): string => {
  const fr = MOTS[mot] ?? mot;
  return majuscule ? fr.charAt(0).toUpperCase() + fr.slice(1) : fr;
};

/**
 * « As ~ enters, … » (614.12) : fait avant que `card` ne change de zone. Rend ce qui ne vaut qu'une fois la carte arrivée (sa forme), à appeler alors.
 * Les marqueurs passent par `enterExtraCounters` (ils arrivent avec elle, 614.1c), l'arrivée engagée par `entersTappedOnce`.
 */
export function enArrivant(g: GameState, card: CardInstance, action: ActionEnArrivant, who: PlayerId, from: string): ((arrive: CardInstance) => void) | undefined {
  const nom = cardName(g, card);
  const p = g.players[who]!;
  const marqueurs = (kind: string, n: number): void => {
    if (n > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind, n }];
  };
  const oui = (question: string, conseil: "yes" | "no", secret = false): boolean => askReplacementChoice(who, `${nom} : ${question}`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }], conseil, secret) === "yes";
  const siens = (): CardInstance[] => p.zones.battlefield.filter((id) => id !== card.instanceId).map((id) => g.cards[id]!);
  const mv = (id: CardInstanceId): number => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  /** Une carte de ce sous-type en main ; `demander` : facultatif. */
  const reveler = (type: string): boolean => {
    const enMain = p.zones.hand.filter((id) => id !== card.instanceId && new RegExp(`\\b${type}\\b`).test(currentTypeLine(g, g.cards[id]!)));
    if (enMain.length === 0) return false;
    const pris = askReplacementChoice(who, `${nom} : révéler une carte ${type} de ta main ?`, [...enMain.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), { id: FIN, label: "Ne rien révéler" }], enMain[0]!, true);
    if (pris === FIN) return false;
    announceReveal(g, who, [pris], g.turnOrder, nom);
    log(g, who, `${p.name} révèle ${cardName(g, g.cards[pris]!)} (${nom}).`);
    return true;
  };
  const controle = (type: string): boolean => siens().some((k) => new RegExp(`\\b${type}\\b`).test(currentTypeLine(g, k)));
  switch (action.a) {
    case "jour":
      if (!g.dayNight) setDayNight(g, "day");
      return undefined;
    case "sacrifier": {
      const possibles = siens().filter((k) => matchesPermanent(g, k, action.filtre, who)).map((k) => k.instanceId);
      const pris: CardInstanceId[] = action.tous ? possibles : [];
      while (!action.tous && pris.length < possibles.length) {
        const reste = possibles.filter((id) => !pris.includes(id));
        const choix = askReplacementChoice(who, `${nom} : quel permanent sacrifier (${pris.length} choisi${pris.length > 1 ? "s" : ""}) ?`, [{ id: FIN, label: pris.length === 0 ? "Aucun" : "C'est tout" }, ...reste.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) }))], FIN);
        if (choix === FIN) break;
        pris.push(choix);
      }
      let force = 0;
      let endurance = 0;
      let n = 0;
      for (const id of pris) {
        const k = g.cards[id]!;
        const stats = isCreature(g, k) ? creatureStats(g, k) : undefined;
        const quoi = cardName(g, k);
        if (!sacrificePermanent(g, k)) continue;
        n++;
        force += stats?.power ?? 0;
        endurance += stats?.toughness ?? 0;
        log(g, who, `${p.name} sacrifie ${quoi} (${nom}).`);
      }
      marqueurs("+1/+1", n * (action.fois ?? 0));
      if (!action.forces) return undefined;
      return (arrive) => {
        addContinuousEffect(g, { layer: "7b", duration: { type: "forever" }, affected: [arrive.instanceId], mod: { kind: "basePT", power: force, toughness: endurance } });
      };
    }
    case "defausserMain": {
      const main = p.zones.hand.filter((id) => id !== card.instanceId);
      if (main.length > 0) log(g, who, `${p.name} se défausse de sa main (${plural(main.length, "carte")}, ${nom}).`);
      discardCards(g, main);
      return undefined;
    }
    case "meuler": {
      const n = from === "stack" ? (action.parKick ? action.n * (card.kickCount ?? 0) : card.kicked ? action.n : 0) : 0;
      let meulees = 0;
      while (meulees < n && millTop(g, g.players[who]!)) meulees++;
      if (meulees > 0) log(g, who, `${p.name} meule ${plural(meulees, "carte")} (${nom}).`);
      return undefined;
    }
    case "renvoyer": {
      const possibles = siens().filter((k) => matchesPermanent(g, k, action.filtre, who)).map((k) => k.instanceId);
      if (possibles.length === 0) return undefined;
      const pris = askReplacementChoice(who, `${nom} : quel permanent renvoyer dans la main de son propriétaire ?`, [{ id: FIN, label: "Aucun" }, ...possibles.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) }))], FIN);
      if (pris === FIN) return undefined;
      const quoi = cardName(g, g.cards[pris]!);
      moveCardTo(g, pris, "hand", "top");
      log(g, who, `${quoi} retourne dans la main de son propriétaire (${nom}).`);
      marqueurs("+1/+1", action.marqueurs);
      return undefined;
    }
    case "exilerDuCimetiere": {
      const cimetieres = action.tous ? g.turnOrder.flatMap((x) => g.players[x]!.zones.graveyard) : p.zones.graveyard;
      const choisies: CardInstanceId[] = [];
      if (action.jusquaX) {
        for (let n = card.xValue ?? 0; n > 0; n--) {
          const reste = cimetieres.filter((id) => id !== card.instanceId && !choisies.includes(id) && action.types.some((t) => new RegExp(`\\b${t}\\b`).test(currentTypeLine(g, g.cards[id]!))));
          if (reste.length === 0) break;
          const pris = askReplacementChoice(who, `${nom} : quelle carte exiler de ton cimetière ? (encore ${n} au plus)`, [...reste.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), { id: FIN, label: "Ne plus en exiler" }], [...reste].sort((a, b) => mv(b) - mv(a))[0]!);
          if (pris === FIN) break;
          choisies.push(pris);
        }
        let exilees = 0;
        for (const id of choisies) {
          const quoi = cardName(g, g.cards[id]!);
          const exilee = moveCardTo(g, id, "exile", "top");
          if (exilee.zone !== "exile") continue;
          exilee.exiledWith = card.instanceId;
          exilees++;
          log(g, who, `${p.name} exile ${quoi} de son cimetière (${nom}).`);
        }
        marqueurs("+1/+1", exilees * action.jusquaX.marqueurs);
        return undefined;
      }
      const possibles = cimetieres.filter((id) => id !== card.instanceId && action.types.some((t) => new RegExp(`\\b${t}\\b`).test(currentTypeLine(g, g.cards[id]!))));
      if (possibles.length === 0) return undefined;
      const pris = askReplacementChoice(who, `${nom} : quelle carte exiler ${action.tous ? "d'un cimetière" : "de ton cimetière"} ?`, possibles.map((id) => ({ id, cardId: id, label: `${cardName(g, g.cards[id]!)}${action.tous ? ` (${g.players[g.cards[id]!.ownerId]!.name})` : ""}` })), [...possibles].sort((a, b) => mv(b) - mv(a))[0]!);
      const quoi = cardName(g, g.cards[pris]!);
      const exilee = moveCardTo(g, pris, "exile", "top");
      if (exilee.zone === "exile") exilee.exiledWith = card.instanceId;
      log(g, who, `${p.name} exile ${quoi} ${action.tous ? "d'un cimetière" : "de son cimetière"} (${nom}).`);
      return undefined;
    }
    case "choisirModele": {
      const creatures = Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.instanceId !== card.instanceId && isCreature(g, k)).map((k) => k.instanceId);
      if (creatures.length === 0) return undefined;
      const pris = askReplacementChoice(who, `${nom} : quelle créature copier ?`, creatures.map((id) => ({ id, cardId: id, label: `${cardName(g, g.cards[id]!)} (${g.players[g.cards[id]!.controllerId]!.name})` })), [...creatures].sort((a, b) => mv(b) - mv(a))[0]!);
      const valeurs = copiable(g, g.cards[pris]!);
      log(g, who, `${p.name} choisit ${cardName(g, g.cards[pris]!)} (${nom}).`);
      return (arrive) => {
        editCardOf(g, arrive).copieChoisie = { dataId: valeurs.dataId, faceIndex: valeurs.faceIndex };
      };
    }
    case "retirerChoisis": {
      let total = 0;
      for (const id of Object.values(g.players).flatMap((x) => x.zones.battlefield)) {
        const k = g.cards[id]!;
        if (!/\b(?:Artifact|Creature|Enchantment)\b/.test(currentTypeLine(g, k))) continue;
        // « remove all counters from any number of … » : le choix porte sur le permanent, qui perd alors tous ses marqueurs.
        const portes = Object.entries(k.counters).filter(([, n]) => n > 0);
        if (portes.length === 0 || !oui(`retirer tous les marqueurs de ${cardName(g, k)} (${portes.map(([genre, n]) => `${n} « ${genre} »`).join(", ")}) ?`, k.controllerId === who ? "no" : "yes")) continue;
        for (const [genre, n] of portes) total += removeCounters(g, k, genre, n);
      }
      if (total > 0) log(g, who, `${p.name} retire ${plural(total, "marqueur")} (${nom}).`);
      marqueurs("+1/+1", total * action.fois);
      return undefined;
    }
    case "reveler":
      if (controle(action.type) || reveler(action.type)) marqueurs("+1/+1", action.marqueurs);
      return undefined;
    case "contempler": {
      // 701.4a : choisir un permanent de ce type qu'on contrôle, ou révéler une carte de ce type de sa main.
      const vu = siens().find((k) => new RegExp(`\\b${action.type}\\b`).test(currentTypeLine(g, k)));
      if (vu) log(g, who, `${p.name} contemple ${cardName(g, vu)} (${nom}).`);
      if (!vu && !reveler(action.type)) card.entersTappedOnce = true;
      return undefined;
    }
    case "traiter": {
      const exilees = (): CardInstanceId[] => opponentsOf(g, who).flatMap((o) => Object.values(g.cards).filter((k) => k.zone === "exile" && k.ownerId === o.id && !k.isToken).map((k) => k.instanceId));
      if (exilees().length < action.n || !oui(`mettre ${plural(action.n, "carte exilée", "cartes exilées")} de tes adversaires dans leur cimetière ?`, "yes")) return undefined;
      const pris: CardInstanceId[] = [];
      while (pris.length < action.n) {
        const reste = exilees().filter((id) => !pris.includes(id)).sort((a, b) => mv(a) - mv(b));
        pris.push(askReplacementChoice(who, `${nom} : quelle carte exilée (${pris.length + 1} sur ${action.n}) ?`, reste.map((id) => ({ id, cardId: id, label: `${g.cards[id]!.faceDown ? "Carte face cachée" : cardName(g, g.cards[id]!)} (${g.players[g.cards[id]!.ownerId]!.name})` })), reste[0]!));
      }
      for (const id of pris) moveCardTo(g, id, "graveyard", "top");
      log(g, who, `${p.name} met ${plural(pris.length, "carte exilée", "cartes exilées")} dans le cimetière de leur propriétaire (${nom}).`);
      marqueurs("+1/+1", action.marqueurs);
      return undefined;
    }
    case "adversaire": {
      const adversaires = opponentsOf(g, who);
      if (adversaires.length === 0) return undefined;
      const compte = (id: PlayerId): number => g.players[id]!.zones.battlefield.filter((x) => matchesPermanent(g, g.cards[x]!, { types: action.types, notTypes: [] }, id)).length;
      const conseil = [...adversaires].sort((a, b) => (compte(a.id) - compte(b.id)) * (action.marqueur.startsWith("-") ? 1 : -1))[0]!.id;
      const choisi = adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(who, `${nom} : quel adversaire ?`, adversaires.map((o) => ({ id: o.id, label: `${o.name} (${compte(o.id)})` })), conseil);
      log(g, who, `${p.name} choisit ${g.players[choisi]!.name} (${nom}).`);
      marqueurs(action.marqueur, compte(choisi));
      return undefined;
    }
    case "marqueursAuChoix": {
      const reste = [...action.parmi];
      for (let i = 0; i < action.n && reste.length > 0; i++) {
        const pris = askReplacementChoice(who, `${nom} : quel marqueur (${i + 1} sur ${action.n}) ?`, reste.map((k) => ({ id: k, label: counterLabel(k) })), reste[0]!);
        reste.splice(reste.indexOf(pris), 1);
        marqueurs(pris, 1);
      }
      return undefined;
    }
    case "forme": {
      const libelle = (f: (typeof action.formes)[number]): string => `${f.power}/${f.toughness}${[...f.motsCles.map((k) => KEYWORD_HELP[k.charAt(0).toUpperCase() + k.slice(1)]?.name.toLowerCase() ?? k), ...f.sousTypes].map((x) => `, ${x}`).join("")}`;
      const f = action.formes[Number(askReplacementChoice(who, `${nom} : sous quelle forme arrive-t-elle ?`, action.formes.map((x, i) => ({ id: String(i), label: libelle(x) })), "0"))]!;
      return (arrive) => {
        const effet = { duration: { type: "forever" as const }, affected: [arrive.instanceId] };
        addContinuousEffect(g, { layer: "7b", ...effet, mod: { kind: "basePT", power: f.power, toughness: f.toughness } });
        if (f.motsCles.length > 0) addContinuousEffect(g, { layer: 6, ...effet, mod: { kind: "keywords", keywords: f.motsCles } });
        if (f.types.length > 0) addContinuousEffect(g, { layer: 4, ...effet, mod: { kind: "addCardTypes", types: f.types } });
        if (f.sousTypes.length > 0) addContinuousEffect(g, { layer: 4, ...effet, mod: { kind: "addSubtypes", subtypes: f.sousTypes } });
        log(g, who, `${nom} arrive en ${libelle(f)}.`);
      };
    }
    case "retirerMarqueurs": {
      let n = 0;
      for (const id of g.turnOrder.flatMap((j) => [...g.players[j]!.zones.battlefield])) {
        if (id === card.instanceId) continue;
        for (const [kind, k] of Object.entries(g.cards[id]!.counters)) {
          if (k <= 0) continue;
          removeCounters(g, editCardOf(g, g.cards[id]!), kind, k);
          n += k;
        }
      }
      if (n > 0) log(g, who, `${nom} retire ${plural(n, "marqueur")} de tous les permanents.`);
      marqueurs("+1/+1", n);
      return undefined;
    }
    case "payerVie": {
      const max = Math.max(0, p.life);
      const conseil = String(Math.min(5, Math.max(0, max - 10)));
      const n = parseInt(askReplacementChoice(who, `${nom} : combien de PV payer ?`, Array.from({ length: max + 1 }, (_, i) => ({ id: String(i), label: `${i} PV` })), conseil), 10);
      if (n > 0) payLife(g, p, n);
      log(g, who, `${p.name} paie ${n} PV (${nom}).`);
      return (arrive) => {
        editCardOf(g, arrive).viePayeeEnArrivant = n;
      };
    }
    case "chacunChoisit": {
      // 101.4 : le joueur actif d'abord, puis dans l'ordre du tour ; chacun connaît les choix précédents.
      const debut = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
      const joueurs = [...g.turnOrder.slice(debut), ...g.turnOrder.slice(0, debut)].filter((id) => !g.players[id]!.hasConceded);
      const choix: Record<PlayerId, string> = {};
      for (const id of joueurs) {
        const deja = Object.entries(choix).map(([qui, mot]) => `${g.players[qui]!.name} : ${motChoisi(mot)}`).join(", ");
        choix[id] = askReplacementChoice(id, `${nom} : ${motChoisi(action.parmi[0])} ou ${motChoisi(action.parmi[1])} ?${deja ? ` (${deja})` : ""}`, action.parmi.map((mot) => ({ id: mot, label: motChoisi(mot, true) })), action.parmi[0]);
        log(g, id, `${g.players[id]!.name} choisit ${motChoisi(choix[id]!)} (${nom}).`);
      }
      return (arrive) => {
        editCardOf(g, arrive).choixDesJoueurs = choix;
      };
    }
    case "faceCachee":
      for (const id of g.turnOrder.flatMap((j) => [...g.players[j]!.zones.battlefield])) {
        const k = g.cards[id]!;
        if (id === card.instanceId || k.isToken || !isCreature(g, k)) continue;
        applySpellEffects(g, editCardOf(g, card), [{ type: "turnFaceDown", target: 0 }], [{ kind: "card", id }], [true]);
      }
      return undefined;
  }
}
