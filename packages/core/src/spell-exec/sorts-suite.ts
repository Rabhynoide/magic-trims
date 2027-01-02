import type { Effect } from "../effects-types.js";
import { isLegalTarget, matchesCardInHand, matchesPermanent } from "../effects.js";
import { emptyPool, NOM_DU_MANA } from "../mana.js";
import { areTeammates } from "../modes.js";
import { statiquesActifs } from "../remplacements-actifs.js";
import { faireCommeJoueur } from "./entretien.js";
import { shuffleLibrary } from "../reducer-instances.js";
import { askOrderByChoice, cardName, changeLife, log, moveCardTo, opponentsOf, plural, sacrificePermanent, tapCard, untap } from "../reducer.js";
import { withZoneBatch } from "../reducer-effets.js";
import { askReplacementChoice } from "../replacement.js";
import { startingLifeOf } from "../statics-conditions.js";
import type { CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import { debutDesCibles, type EffectContext } from "./context.js";

/** Effets de `lecteurs/sorts-suite.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applySortsSuiteEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, source, sourceName, targets, legal, player, debut, state } = c;
  const mv = (id: CardInstanceId): number => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  /** Les joueurs encore en jeu, dans l'ordre du tour (101.4). */
  const aLaRonde = (depuis: PlayerId = g.turn.activePlayerId): PlayerState[] => {
    const i = Math.max(0, g.turnOrder.indexOf(depuis));
    return [...g.turnOrder.slice(i), ...g.turnOrder.slice(0, i)].map((id) => g.players[id]!).filter((p) => !p.hasConceded && !p.lostReason);
  };
  const oui = (p: PlayerState, question: string): boolean => askReplacementChoice(p.id, `${sourceName} : ${question}`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "oui") === "oui";
  switch (effect.type) {
    case "choisirEnCible": {
      while (targets.length < effect.target) {
        targets.push({ kind: "player", id: "" });
        legal.push(false);
      }
      legal[effect.target] = false;
      targets[effect.target] = { kind: "player", id: "" };
      const [qui] = effect.qui === undefined ? [caster] : c.whoOf(effect.qui);
      if (!qui) return true;
      if (effect.zone === "joueur") {
        const adversaires = opponentsOf(g, qui.id);
        const premier = adversaires[0];
        if (!premier) return true;
        const id = adversaires.length === 1 ? premier.id : askReplacementChoice(qui.id, `${sourceName} : quel adversaire choisir ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), premier.id);
        targets[effect.target] = { kind: "player", id };
        legal[effect.target] = true;
        log(g, null, `${qui.name} choisit ${g.players[id]!.name} (${sourceName}).`);
        return true;
      }
      const ids =
        effect.zone === "graveyard"
          ? qui.zones.graveyard.filter((id) => isLegalTarget(g, { label: "carte", graveyard: effect.carte!, choice: true }, { kind: "card", id }, qui.id, source.instanceId))
          : Object.values(g.cards).filter((o) => o.zone === "battlefield" && o.controllerId === qui.id && matchesPermanent(g, o, effect.filtre, qui.id)).map((o) => o.instanceId);
      const tien = qui.id === caster.id;
      const [pris] = choisir(c, qui.id, `${sourceName} : que choisir ?`, ids, 1, { conseil: (id) => (tien ? mv(id) : -mv(id)) });
      if (!pris) return true;
      targets[effect.target] = { kind: "card", id: pris };
      legal[effect.target] = true;
      // 608.2h : ce qu'il est maintenant, pour la suite (« equal to its power », « its controller »).
      const lu = debutDesCibles(g, [targets[effect.target]!], [true]);
      for (const k of ["infos", "valeurs", "lignes", "stats", "controleurs", "proprietaires", "blessees", "jetons"] as const) (debut[k] as unknown[])[effect.target] = lu[k][0];
      log(g, null, `${qui.name} choisit ${cardName(g, g.cards[pris]!)} (${sourceName}).`);
      return true;
    }
    case "echangerZones": {
      // 701.12 : les deux ensembles sont relevés avant l'échange.
      const [a, b] = effect.zones;
      const [deA, deB] = [[...caster.zones[a]], [...caster.zones[b]]];
      withZoneBatch(g, () => {
        for (const id of deA) moveCardTo(g, id, b, "top");
        for (const id of deB) moveCardTo(g, id, a, "top");
      });
      log(g, null, `${caster.name} échange ${a === "hand" ? "sa main" : "son cimetière"} et ${b === "library" ? "sa bibliothèque" : "son cimetière"} (${sourceName}).`);
      return true;
    }
    case "viderZones": {
      for (const p of c.whoOf(effect.who)) {
        const cartes = effect.zones.flatMap((z) => p.zones[z]).filter((id) => !effect.filtre || matchesCardInHand(g, g.cards[id]!, effect.filtre, caster.id));
        withZoneBatch(g, () => {
          for (const id of cartes) if (moveCardTo(g, id, "exile", "top").zone === "exile") state.exiledThisWay.push(id);
        });
        if (cartes.length > 0) log(g, null, `${cartes.length} carte(s) de ${p.name} sont exilées (${sourceName}).`);
      }
      return true;
    }
    case "perdreMarqueurs": {
      for (const p of c.whoOf(effect.who)) {
        p.poison = 0;
        p.counters = {};
        log(g, null, `${p.name} perd tous ses marqueurs (${sourceName}).`);
      }
      return true;
    }
    case "rendreLesSiens":
    case "chacunRend": {
      let partent: CardInstanceId[];
      if (effect.type === "rendreLesSiens") {
        const p = player(effect.target);
        partent = !p ? [] : Object.values(g.cards).filter((o) => o.zone === "battlefield" && o.ownerId === p.id && matchesPermanent(g, o, effect.filtre, caster.id)).map((o) => o.instanceId);
      } else {
        partent = c.whoOf(effect.who).flatMap((p) =>
          choisir(c, p.id, `${sourceName} : que renvoyer en main ?`, Object.values(g.cards).filter((o) => o.zone === "battlefield" && o.controllerId === p.id && matchesPermanent(g, o, effect.filtre, p.id)).map((o) => o.instanceId), 1, { conseil: (id) => -mv(id) }),
        );
      }
      withZoneBatch(g, () => {
        for (const id of partent) {
          const nom = cardName(g, g.cards[id]!);
          moveCardTo(g, id, "hand", "top");
          log(g, null, `${nom} retourne dans la main de son propriétaire.`);
        }
      });
      return true;
    }
    case "commandantsAuBercail": {
      const p = player(effect.target);
      if (!p) return true;
      const partent = Object.values(g.cards).filter((o) => o.zone === "battlefield" && o.isCommander && o.controllerId === p.id);
      withZoneBatch(g, () => {
        for (const o of partent) {
          const nom = cardName(g, o);
          moveCardTo(g, o.instanceId, "command", "top");
          log(g, null, `${nom} retourne dans la zone de commandement (${sourceName}).`);
        }
      });
      return true;
    }
    case "totalDeVie": {
      const vivants = Object.values(g.players).filter((p) => !p.hasConceded && !p.lostReason);
      const plusBas = Math.min(...vivants.map((p) => p.life));
      for (const p of c.whoOf(effect.who)) {
        const vers = effect.vers === "depart" ? startingLifeOf(g, p.id) : plusBas;
        if (p.life === vers) continue;
        changeLife(g, p.id, vers - p.life);
        log(g, null, `Le total de vie de ${p.name} devient ${g.players[p.id]!.life} (${sourceName}).`);
      }
      return true;
    }
    case "fateseal": {
      const adversaires = opponentsOf(g, caster.id);
      const premier = adversaires[0];
      if (!premier) return true;
      const id = adversaires.length === 1 ? premier.id : askReplacementChoice(caster.id, `${sourceName} : la bibliothèque de quel adversaire regarder ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), premier.id);
      const vues = g.players[id]!.zones.library.slice(0, effect.nombre);
      const dessous = choisir(c, caster.id, `${sourceName} : quelles cartes mettre au-dessous de la bibliothèque de ${g.players[id]!.name} ?`, vues, vues.length, { min: 0, secret: true, conseil: mv });
      const biblio = g.players[id]!.zones.library;
      const reste = biblio.filter((x) => !dessous.includes(x));
      biblio.splice(0, biblio.length, ...reste, ...dessous);
      const ordre = askOrderByChoice(g, caster.id, vues.filter((x) => !dessous.includes(x)), `${sourceName} : bibliothèque de ${g.players[id]!.name}`);
      biblio.splice(0, ordre.length, ...ordre);
      log(g, null, `${caster.name} regarde ${vues.length} carte(s) du dessus de la bibliothèque de ${g.players[id]!.name} et en met ${dessous.length} au-dessous.`);
      return true;
    }
    case "peutFaireMelanger": {
      const p = player(effect.target);
      if (!p || !oui(caster, `faire mélanger la bibliothèque de ${p.name} ?`)) return true;
      shuffleLibrary(g, p);
      log(g, null, `${p.name} mélange sa bibliothèque (${sourceName}).`);
      return true;
    }
    case "offreTentante": {
      // 608.2e, 101.4 : tous répondent dans l'ordre du tour, puis ceux qui ont accepté agissent.
      const partants = aLaRonde().filter((p) => p.id !== caster.id && !areTeammates(g, p.id, caster.id) && oui(p, effect.question));
      for (const p of partants) {
        log(g, null, `${p.name} accepte l'offre (${sourceName}).`);
        faireCommeJoueur(c, p, effect.accepte, targets, legal);
      }
      for (const _ of partants) faireCommeJoueur(c, caster, effect.retour, targets, legal);
      return true;
    }
    case "amisEtEnnemis": {
      const choix = aLaRonde().map((p) => {
        const defaut = p.id === caster.id || areTeammates(g, p.id, caster.id) ? "ami" : "ennemi";
        const camp = askReplacementChoice(caster.id, `${sourceName} : ${p.name}, ami ou ennemi ?`, [{ id: "ami", label: "Ami" }, { id: "ennemi", label: "Ennemi" }], defaut);
        log(g, null, `${p.name} : ${camp} (${sourceName}).`);
        return { p, camp };
      });
      for (const { p, camp } of choix) if (camp === "ami") faireCommeJoueur(c, p, effect.ami);
      for (const { p, camp } of choix) if (camp !== "ami") faireCommeJoueur(c, p, effect.ennemi);
      return true;
    }
    case "poserTourATour": {
      const ordre = [caster, ...aLaRonde(caster.id).filter((p) => p.id !== caster.id)];
      for (let passes = 0, i = 0; passes < ordre.length; i++) {
        const p = ordre[i % ordre.length]!;
        const main = p.zones.hand.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filtre, p.id));
        const [pris] = main.length > 0 ? choisir(c, p.id, `${sourceName} : quelle carte mettre sur le champ de bataille ?`, main, 1, { min: 0, secret: true, conseil: (id) => mv(id) + 1 }) : [];
        // Une carte qui ne peut pas y aller reste en main : ce joueur n'a rien mis (évite de recommencer sans fin).
        if (!pris || moveCardTo(g, pris, "battlefield", "top", { controllerId: p.id }).zone !== "battlefield") {
          passes++;
          continue;
        }
        passes = 0;
        log(g, null, `${p.name} met ${cardName(g, g.cards[pris]!)} sur le champ de bataille (${sourceName}).`);
      }
      return true;
    }
    case "partirEtRevenir": {
      const partent = effect.targets.flatMap((i) => (legal[i] && targets[i]?.kind === "card" && g.cards[targets[i]!.id]?.zone === "battlefield" ? [targets[i]!.id] : []));
      const exiles: CardInstanceId[] = [];
      withZoneBatch(g, () => {
        for (const id of partent) if (moveCardTo(g, id, "exile", "top").zone === "exile") exiles.push(id);
      });
      withZoneBatch(g, () => {
        for (const id of exiles) {
          const o = g.cards[id];
          if (o?.zone !== "exile") continue;
          moveCardTo(g, id, "battlefield", "top", { controllerId: effect.sousTon ? caster.id : o.ownerId });
          log(g, null, `${cardName(g, g.cards[id]!)} part en exil puis revient sur le champ de bataille (${sourceName}).`);
        }
      });
      return true;
    }
    case "horsPartie":
      log(g, null, `${caster.name} n'a pas de carte à l'extérieur de la partie (${sourceName}).`);
      return true;
    case "viderReserve":
      for (const p of c.whoOf(effect.who)) {
        // Kruphix, Horizon Stone : « If you would lose unspent mana, that mana becomes colorless instead ».
        const perdu = Object.values(p.manaPool).reduce((n, v) => n + v, 0);
        const devient = perdu > 0 ? statiquesActifs(g, p.id, "manaDevientIncolore")[0] : undefined;
        const garde = devient ? perdu : 0;
        p.manaPool = { ...emptyPool(), [devient?.s.couleur ?? "C"]: garde };
        delete p.manaPersist;
        delete p.manaCombat;
        delete p.snowMana;
        delete p.originMana;
        if (perdu > 0) log(g, null, devient ? `${p.name} garde ${perdu} mana, devenu ${devient.s.couleur ? NOM_DU_MANA[devient.s.couleur] : "incolore"}.` : `${p.name} perd ${perdu} mana inutilisé (${sourceName}).`);
      }
      return true;
    case "inverserEngagement": {
      const tous = Object.values(g.cards).filter((o) => o.zone === "battlefield" && matchesPermanent(g, o, effect.filtre, caster.id));
      const engages = new Set(tous.filter((o) => o.tapped).map((o) => o.instanceId));
      for (const o of tous) (engages.has(o.instanceId) ? untap : tapCard)(g, o);
      log(g, null, `${plural(engages.size, "créature se dégage", "créatures se dégagent")}, ${plural(tous.length - engages.size, "créature s'engage", "créatures s'engagent")} (${sourceName}).`);
      return true;
    }
    case "repeter": {
      const fois = Math.max(0, c.amountOf(effect.nombre));
      const proprietaire = effect.proprietaireDe === undefined ? undefined : legal[effect.proprietaireDe] ? debut.proprietaires[effect.proprietaireDe] : null;
      const qui = proprietaire === undefined ? caster : proprietaire === null ? undefined : g.players[proprietaire];
      if (qui && !qui.hasConceded) for (let i = 0; i < fois; i++) faireCommeJoueur(c, qui, effect.effets);
      return true;
    }
    case "uneDesCibles": {
      while (targets.length < effect.target + 2) {
        targets.push({ kind: "player", id: "" });
        legal.push(false);
      }
      const rangs = Array.from({ length: effect.nombre }, (_, i) => effect.parmi + i).filter((i) => legal[i] && targets[i]?.kind === "card" && g.cards[targets[i]!.id]?.zone === "battlefield");
      const ids = rangs.map((i) => targets[i]!.id);
      const qui = effect.par === "toi" ? caster : ids[0] ? g.players[g.cards[ids[0]]!.controllerId] : undefined;
      legal[effect.target] = legal[effect.target + 1] = false;
      if (!qui) return true;
      // Une seule cible encore légale : c'est elle la choisie, et il n'y a pas d'« autre ».
      const [pris] = ids.length === 1 ? ids : choisir(c, qui.id, `${sourceName} : laquelle choisir ?`, ids, 1, { conseil: (id) => (qui.id === caster.id ? mv(id) : -mv(id)) });
      const ordre = [pris!, ...ids.filter((id) => id !== pris)];
      ordre.forEach((id, k) => {
        const [de, vers] = [rangs[ids.indexOf(id)]!, effect.target + k];
        targets[vers] = { ...targets[de]! };
        legal[vers] = true;
        for (const cle of ["infos", "valeurs", "lignes", "stats", "controleurs", "proprietaires", "blessees", "jetons"] as const) (debut[cle] as unknown[])[vers] = debut[cle][de];
      });
      log(g, null, `${qui.name} choisit ${cardName(g, g.cards[pris!]!)} (${sourceName}).`);
      if (effect.sacrifiee) sacrificePermanent(g, g.cards[pris!]!);
      return true;
    }
    default:
      return false;
  }
}
