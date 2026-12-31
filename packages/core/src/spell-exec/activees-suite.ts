import { colorsOf, isCreature, objectInfo } from "../combat.js";
import type { Effect } from "../effects-types.js";
import { matchesCardInHand, matchesPermanent } from "../effects-match.js";
import { editCard } from "../etat-copie.js";
import { addContinuousEffect } from "../layers.js";
import type { ManaType } from "../mana.js";
import { addCounters, addRevealed, announceReveal, applySpellEffects, cardName, currentTypeLine, drawCards, log, moveCardTo, opponentsOf, plural } from "../reducer.js";
import { blessuresDuTour, changeLife, givePoison } from "../reducer-degats.js";
import { arriverAttaquante, askOrderByChoice, setDayNight } from "../reducer-divers.js";
import { shuffleLibrary } from "../reducer-instances.js";
import { counterLabel } from "../counters.js";
import { removeCounters } from "../reducer-marqueurs.js";
import { playerCounterCount, sacrificePermanent } from "../reducer-permanents.js";
import { apnapRank } from "../reducer-effets.js";
import { discardCards, millTop } from "../reducer-zones.js";
import { askReplacementChoice } from "../replacement.js";
import { shuffleInPlace } from "../rng.js";
import { countersForbiddenOn, hasSuspend, playersCantGetCounters, sharesCreatureType, staticConditionHolds } from "../statics.js";
import type { CardData, CardInstance, CardInstanceId, CarteDuCout, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { faireCommeJoueur } from "./entretien.js";
import { cartesLiees } from "./lancer-gratuit.js";
import { attachByEffect, enchanter, peutEnchanter } from "./modifications.js";

const NOMS_COULEURS: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };
const OUI_NON = (oui: string, non: string) => [{ id: "oui", label: oui }, { id: "non", label: non }];
const RE_TYPES = /\b(?:Artifact|Battle|Creature|Enchantment|Instant|Kindred|Tribal|Land|Planeswalker|Sorcery)\b/g;

/** Effets de `lecteurs/activees-suite.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyActiveesSuiteEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, card, self, state } = c;
  const sourceId = ability?.sourceId ?? source.instanceId;
  const donnees = (k: CardInstance): CardData | undefined => g.cardData[k.cardId];
  const valeur = (id: CardInstanceId): number => (g.cards[id]!.faceDown ? 0 : (donnees(g.cards[id]!)?.manaValue ?? 0));
  const cout = (...comment: CarteDuCout["comment"][]): CarteDuCout[] => (ability?.coutCartes ?? []).filter((k) => comment.includes(k.comment));
  const apnap = (joueurs: PlayerState[]): PlayerState[] => [...joueurs].sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
  const enJeu = (): CardInstance[] => g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).map((id) => g.cards[id]!);
  const suite = (effets: Effect[]): void => applySpellEffects(g, source, effets, targets, legal);
  /** Un nombre de cartes prises au hasard (la réserve aléatoire de la partie, rejouable). */
  const auHasard = (ids: CardInstanceId[], n: number): CardInstanceId[] => {
    const l = [...ids];
    g.rngState = shuffleInPlace(l, g.rngState);
    return l.slice(0, n);
  };
  const demander = (joueur: PlayerState, question: string, oui: string, non: string, conseil: boolean): boolean => askReplacementChoice(joueur.id, `${sourceName} : ${question}`, OUI_NON(oui, non), conseil ? "oui" : "non") === "oui";
  const nomsDe = (ids: CardInstanceId[]): string => ids.map((id) => cardName(g, g.cards[id]!)).join(", ");
  const exiler = (ids: CardInstanceId[]): void => {
    for (const id of ids) moveCardTo(g, id, "exile", "top");
  };

  switch (effect.type) {
    case "siCible": {
      const k = card(effect.target);
      if (!k) return true;
      const paye = cout("defaussee", "exilee", "rangee")[0];
      const carteDuCout = paye && g.cardData[paye.dataId];
      // Un sort sur la pile : le X choisi compte (202.3e).
      const mv = objectInfo(g, k).manaValue;
      const nom = (d: CardData | undefined, face: number): string[] => (d ? [d.faces?.[face]?.name ?? d.name] : []);
      const tenue = ((): boolean => {
        switch (effect.relation) {
          case "memeValeurQueLeCout":
            return !!carteDuCout && (carteDuCout.manaValue ?? 0) === mv;
          case "memeNomQueLeCout":
            return !!carteDuCout && !k.faceDown && nom(donnees(k), k.faceIndex).some((n) => n === carteDuCout.name || carteDuCout.faces?.some((f) => f.name === n));
          case "partageUnTypeAvecLeCout": {
            const types = new Set<string>(paye?.typeLine.match(RE_TYPES) ?? []);
            return (currentTypeLine(g, k).match(RE_TYPES) ?? []).some((t) => types.has(t));
          }
          case "valeurDeLaReserve":
            return mv === Object.values(caster.manaPool).reduce((n, x) => n + x, 0);
          case "possedeeParToi":
            return k.ownerId === caster.id;
          case "couleurLaPlusCommune": {
            const compte = Object.keys(NOMS_COULEURS).map((couleur) => ({ couleur, n: enJeu().filter((x) => colorsOf(g, x).includes(couleur)).length }));
            const max = Math.max(...compte.map((x) => x.n));
            return max > 0 && colorsOf(g, k).some((x) => compte.some((y) => y.couleur === x && y.n === max));
          }
        }
      })();
      if (tenue) suite(effect.effets);
      else if (effect.relation !== "possedeeParToi") log(g, null, `${sourceName} : ${cardName(g, k)} ne remplit pas la condition, rien ne se passe.`);
      return true;
    }
    case "detruirePairOuImpair": {
      const autres = enJeu().filter((k) => k.instanceId !== sourceId && isCreature(g, k));
      const interet = (pair: boolean): number => autres.filter((k) => (valeur(k.instanceId) % 2 === 0) === pair).reduce((n, k) => n + (k.controllerId === caster.id ? -1 : 1) * (1 + valeur(k.instanceId)), 0);
      const pair = askReplacementChoice(caster.id, `${sourceName} : pair ou impair ?`, [{ id: "pair", label: "Pair (zéro compris)" }, { id: "impair", label: "Impair" }], interet(true) >= interet(false) ? "pair" : "impair") === "pair";
      log(g, null, `${caster.name} choisit ${pair ? "pair" : "impair"} (${sourceName}).`);
      const ids = autres.filter((k) => (valeur(k.instanceId) % 2 === 0) === pair).map((k) => k.instanceId);
      if (ids.length > 0) suite([{ type: "destroyAll", filter: { types: [], notTypes: [], ids } }]);
      return true;
    }
    case "faitParVise": {
      const id = targets[effect.target]?.kind === "player" ? c.player(effect.target)?.id : legal[effect.target] ? c.debut.controleurs[effect.target] : undefined;
      const joueur = id ? g.players[id] : undefined;
      if (joueur && !joueur.hasConceded) faireCommeJoueur(c, joueur, effect.effets);
      return true;
    }
    case "faireSacrifier": {
      const k = card(effect.target);
      if (k?.zone !== "battlefield") return true;
      const nom = cardName(g, k);
      const qui = g.players[k.controllerId]!.name;
      if (sacrificePermanent(g, k)) log(g, null, `${qui} sacrifie ${nom} (${sourceName}).`);
      return true;
    }
    case "faitParProprietaire": {
      const joueur = g.players[(g.cards[sourceId] ?? source).ownerId];
      if (joueur && !joueur.hasConceded) faireCommeJoueur(c, joueur, effect.effets);
      return true;
    }
    case "exileeAuHasardEnMain": {
      const [id] = auHasard(cartesLiees(g, sourceId, ability?.sourceMoves).map((k) => k.instanceId), 1);
      if (!id) return true;
      log(g, null, `${cardName(g, g.cards[id]!)}, prise au hasard, va dans la main de son propriétaire (${sourceName}).`);
      moveCardTo(g, id, "hand", "top");
      return true;
    }
    case "blesserForceDetruite": {
      const force = (state.moves[state.current - 1] ?? []).filter((m) => m.destroyed).reduce((n, m) => n + m.info.power, 0);
      if (force > 0) suite([{ type: "damage", target: effect.target, amount: force }]);
      return true;
    }
    case "garderAuCimetiere": {
      // Chacun choisit dans l'ordre du tour, puis tout part en même temps (101.4).
      const parties = apnap(opponentsOf(g, caster.id).filter((p) => !p.hasConceded)).flatMap((p) => {
        const gardees = choisir(c, p.id, `${sourceName} : quelles cartes gardes-tu dans ton cimetière ?`, [...p.zones.graveyard], effect.nombre, { conseil: valeur });
        return p.zones.graveyard.filter((id) => !gardees.includes(id));
      });
      if (parties.length > 0) log(g, null, `Exilées des cimetières : ${nomsDe(parties)} (${sourceName}).`);
      exiler(parties);
      return true;
    }
    case "revelerDessusDeChacun": {
      const joueurs = apnap(g.turnOrder.map((p) => g.players[p]!).filter((p) => !p.hasConceded));
      const dessus = joueurs.flatMap((p) => p.zones.library.slice(0, 1));
      for (const p of joueurs) {
        const id = p.zones.library[0];
        if (!id) continue;
        addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, p.id, [id]);
        log(g, null, `${p.name} révèle ${cardName(g, g.cards[id]!)}.`);
      }
      if (dessus.length > 0 && demander(caster, `mettre les cartes révélées au cimetière ? (${nomsDe(dessus)})`, "Les mettre dans les cimetières", "Chaque joueur pioche une carte", false)) for (const id of dessus) moveCardTo(g, id, "graveyard", "top");
      else for (const p of joueurs) drawCards(g, p, 1);
      return true;
    }
    case "dessusPayerPourMeuler": {
      const joueur = c.player(effect.target);
      const id = joueur?.zones.library[0];
      if (!joueur || !id) return true;
      addRevealed(g, g.cards[id]!, [caster.id]);
      log(g, null, `${caster.name} regarde la carte du dessus de la bibliothèque de ${joueur.name} (${sourceName}).`);
      if (/\bLand\b/.test(donnees(g.cards[id]!)?.typeLine ?? "") || caster.life < effect.pv) return true;
      if (askReplacementChoice(caster.id, `${sourceName} : payer ${effect.pv} points de vie pour mettre ${cardName(g, g.cards[id]!)} au cimetière ?`, OUI_NON(`Payer ${effect.pv} points de vie`, "La laisser"), joueur.id === caster.id ? "non" : "oui", true) !== "oui") return true;
      if (changeLife(g, caster.id, -effect.pv) === 0) return true;
      log(g, null, `${caster.name} paie ${effect.pv} points de vie : ${cardName(g, g.cards[id]!)} va dans le cimetière de ${joueur.name}.`);
      moveCardTo(g, id, "graveyard", "top");
      return true;
    }
    case "meulerParAdversaire": {
      for (const p of apnap(opponentsOf(g, caster.id).filter((x) => !x.hasConceded))) {
        const meulee = millTop(g, caster);
        if (!meulee) continue;
        const nom = cardName(g, meulee);
        log(g, null, `${caster.name} meule ${nom} (${sourceName}).`);
        if (p.life >= effect.pv && demander(p, `payer ${effect.pv} points de vie pour que ${nom} ne revienne pas dans la main de ${caster.name} ?`, `Payer ${effect.pv} points de vie`, "Ne pas payer", p.life > 10 && !/\bLand\b/.test(donnees(meulee)?.typeLine ?? "")) && changeLife(g, p.id, -effect.pv) !== 0) {
          log(g, null, `${p.name} paie ${effect.pv} points de vie.`);
          continue;
        }
        if (g.cards[meulee.instanceId]?.zone !== "graveyard") continue;
        moveCardTo(g, meulee.instanceId, "hand", "top");
        log(g, null, `${nom} revient dans la main de ${caster.name}.`);
      }
      return true;
    }
    case "dessusExilAuHasard": {
      const vues = caster.zones.library.slice(0, effect.regarder);
      for (const id of vues) addRevealed(g, g.cards[id]!, [caster.id]);
      const parties = auHasard(vues, effect.exiler);
      if (parties.length > 0) log(g, null, `${caster.name} regarde ${plural(vues.length, "carte")} et exile au hasard ${nomsDe(parties)} (${sourceName}).`);
      exiler(parties);
      const reste = vues.filter((id) => !parties.includes(id));
      const ordre = reste.length > 1 ? askOrderByChoice(g, caster.id, reste, `${sourceName} : cartes remises sur la bibliothèque, la première au-dessus`) : reste;
      const biblio = caster.zones.library;
      biblio.splice(0, reste.length, ...ordre);
      return true;
    }
    case "dessusDuCimetiereAuChoix": {
      const adversaire = c.player(effect.target);
      // 404.2 : la dernière arrivée est au-dessus du cimetière.
      const deux = caster.zones.graveyard.slice(-2);
      if (!adversaire || deux.length === 0) return true;
      const [exilee] = choisir(c, adversaire.id, `${sourceName} : quelle carte exiler ? L'autre va dans la main de ${caster.name}.`, deux, 1, { conseil: valeur });
      const autre = deux.find((id) => id !== exilee);
      log(g, null, `${adversaire.name} choisit d'exiler ${nomsDe([exilee!])}${autre ? ` ; ${nomsDe([autre])} va dans la main de ${caster.name}` : ""}.`);
      exiler([exilee!]);
      if (autre) moveCardTo(g, autre, "hand", "top");
      return true;
    }
    case "melangerMainPuisPiocher": {
      const main = [...caster.zones.hand];
      const prises = choisir(c, caster.id, `${sourceName} : cartes à mélanger dans ta bibliothèque`, main, main.length, { min: 0, secret: true, conseil: (id) => -valeur(id), arret: true });
      for (const id of prises) moveCardTo(g, id, "library", "top");
      shuffleLibrary(g, caster);
      log(g, null, `${caster.name} mélange ${plural(prises.length, "carte")} de sa main dans sa bibliothèque (${sourceName}).`);
      if (prises.length > 0) drawCards(g, caster, prises.length);
      return true;
    }
    case "defausseCroisee": {
      const lui = c.player(effect.target);
      if (!lui) return true;
      for (const [qui, choix] of [[caster, lui], [lui, caster]] as const) {
        if (qui.zones.hand.length === 0) continue;
        announceReveal(g, qui.id, [...qui.zones.hand]);
        const [id] = choisir(c, choix.id, `${sourceName} : quelle carte ${qui.name} défausse ?`, [...qui.zones.hand], 1, { conseil: valeur });
        if (id) log(g, null, `${choix.name} choisit ${nomsDe([id])} : ${qui.name} la défausse.`);
        if (id) discardCards(g, [id]);
      }
      return true;
    }
    case "manaDeLaCarteDuCout": {
      const k = cout("meulee")[0];
      const d = k && g.cardData[k.dataId];
      const produit: string[] = [];
      for (const [, symbole] of (d?.faces?.[0]?.manaCost || d?.manaCost || "").matchAll(/\{([^}]+)\}/g)) {
        // Un symbole hybride est de ses deux couleurs : une au choix (106.8 pour la même question).
        const couleurs = symbole!.toUpperCase().split("/").filter((x) => NOMS_COULEURS[x]);
        if (couleurs.length > 0) produit.push(couleurs.length === 1 ? couleurs[0]! : askReplacementChoice(caster.id, `${sourceName} : quel mana pour {${symbole!}} ?`, couleurs.map((x) => ({ id: x, label: `1 mana ${NOMS_COULEURS[x]!}` })), couleurs[0]!));
      }
      for (const m of produit) caster.manaPool[m as ManaType] += 1;
      if (produit.length > 0) log(g, null, `${caster.name} ajoute ${produit.map((m) => `{${m}}`).join("")} (${sourceName}).`);
      return true;
    }
    case "manaDesMonocolores": {
      const couleurs = new Set(caster.zones.battlefield.map((id) => colorsOf(g, g.cards[id]!)).filter((l) => l.length === 1).map((l) => l[0]!));
      for (const m of couleurs) caster.manaPool[m as ManaType] += 1;
      if (couleurs.size > 0) log(g, null, `${caster.name} ajoute ${[...couleurs].map((m) => `{${m}}`).join("")} (${sourceName}).`);
      return true;
    }
    case "manaValeurSacrifiee": {
      const n = ability?.sacrificedStats?.manaValue ?? 0;
      caster.manaPool[effect.couleur as ManaType] += n;
      if (n > 0) log(g, null, `${caster.name} ajoute ${`{${effect.couleur}}`.repeat(n)} (${sourceName}).`);
      return true;
    }
    case "prendreCouleurDuMana": {
      const couleur = ability?.color;
      if (self?.zone !== "battlefield" || !couleur || !NOMS_COULEURS[couleur]) return true;
      suite([{ type: "changerCouleur", soi: true, colors: [couleur] }]);
      return true;
    }
    case "tourParPaquet": {
      const n = Math.floor(c.x / effect.de);
      if (n > 0) suite([{ type: "extraTurn", who: "you", count: n }]);
      return true;
    }
    case "retirerPuisBlesserTout": {
      if (self?.zone !== "battlefield") return true;
      const n = removeCounters(g, self, effect.marqueur, self.counters[effect.marqueur] ?? 0);
      if (n === 0) return true;
      log(g, null, `${plural(n, `marqueur ${counterLabel(effect.marqueur)}`, `marqueurs ${counterLabel(effect.marqueur)}`)} retirés de ${cardName(g, self)}.`);
      suite([{ type: "damageGroup", amount: n, permanents: [{ types: ["creature"], notTypes: [] }], players: "all" }]);
      return true;
    }
    case "blesserDuDejaSubi": {
      const visee = card(effect.target);
      const n = visee ? blessuresDuTour(g, visee) : 0;
      if (n > 0) suite([{ type: "damage", target: effect.target, amount: n }]);
      return true;
    }
    case "blesserPlusGrandeMeulee": {
      const meulees = Object.entries(state.moves).filter(([i]) => Number(i) < state.current).flatMap(([, l]) => l).filter((m) => m.from === "library");
      const n = Math.max(0, ...meulees.map((m) => m.info.manaValue));
      if (n > 0) suite([{ type: "damage", target: effect.target, amount: n }]);
      return true;
    }
    case "marquerPuisSi": {
      const total = (): number => enJeu().filter((k) => isCreature(g, k)).reduce((n, k) => n + (k.counters[effect.marqueur] ?? 0), 0);
      const avant = total();
      suite(effect.marquer);
      if (total() - avant >= effect.seuil) suite(effect.effets);
      return true;
    }
    case "defenseSelonProtecteur": {
      const k = card(effect.target);
      if (k?.zone !== "battlefield") return true;
      const adverse = !!k.protectorId && opponentsOf(g, caster.id).some((p) => p.id === k.protectorId);
      suite([adverse ? { type: "removeCounterTarget", target: effect.target, kind: "defense", count: 1 } : { type: "counterTarget", target: effect.target, kind: "defense", count: 1 }]);
      return true;
    }
    case "basculerJourNuit":
      setDayNight(g, g.dayNight === "night" ? "day" : "night");
      return true;
    case "suspendreLaCarteDuCout": {
      const k = cout("exilee")[0];
      const carte = k && g.cards[k.id];
      if (carte?.zone !== "exile") return true;
      addCounters(g, carte, "time", effect.nombre);
      const posee = editCard(g, carte.instanceId);
      if (!hasSuspend(g, posee)) posee.gainsSuspend = true;
      log(g, null, `${cardName(g, posee)} reçoit ${plural(effect.nombre, "marqueur de temps", "marqueurs de temps")} et est suspendue (${sourceName}).`);
      return true;
    }
    case "repeterSiCondition": {
      suite(effect.effets);
      if (!staticConditionHolds(g, effect.cond, { ...(g.cards[sourceId] ?? source), controllerId: caster.id })) return true;
      log(g, null, `${caster.name} répète le processus (${sourceName}).`);
      faireCommeJoueur(c, caster, effect.effets, targets, legal);
      return true;
    }
    case "uneExileeEtLeReste": {
      const liees = cartesLiees(g, sourceId, ability?.sourceMoves).map((k) => k.instanceId);
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte de créature revient sur le champ de bataille ?`, liees.filter((x) => /\bCreature\b/.test(donnees(g.cards[x]!)?.typeLine ?? "")), 1, { conseil: valeur });
      if (id) {
        log(g, null, `${cardName(g, g.cards[id]!)} revient sur le champ de bataille sous le contrôle de ${caster.name} (${sourceName}).`);
        moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      }
      for (const x of liees) if (x !== id) moveCardTo(g, x, "hand", "top");
      return true;
    }
    case "duCimetiereSurLeDessus": {
      const [id] = choisir(c, caster.id, `${sourceName} : mettre une carte de ton cimetière sur ta bibliothèque ?`, caster.zones.graveyard.filter((x) => matchesCardInHand(g, g.cards[x]!, effect.filtre, caster.id)), 1, { min: 0, conseil: valeur });
      if (!id) return true;
      log(g, null, `${caster.name} met ${cardName(g, g.cards[id]!)} sur sa bibliothèque (${sourceName}).`);
      moveCardTo(g, id, "library", "top");
      return true;
    }
    case "renvoyerLesSiens": {
      const lui = c.player(effect.target);
      if (!lui) return true;
      for (const filtre of effect.filtres) {
        const ids = lui.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, filtre, lui.id));
        const [id] = choisir(c, lui.id, `${sourceName} : quel permanent renvoies-tu dans la main de son propriétaire ?`, ids, 1, { conseil: (x) => -valeur(x) });
        if (!id) continue;
        log(g, null, `${lui.name} renvoie ${cardName(g, g.cards[id]!)} en main (${sourceName}).`);
        moveCardTo(g, id, "hand", "top");
      }
      return true;
    }
    case "melangerLesSiens": {
      const lui = c.player(effect.target);
      if (!lui) return true;
      const ids = lui.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, lui.id));
      if (ids.length === 0) return true;
      const proprietaires = new Set(ids.map((id) => g.cards[id]!.ownerId));
      log(g, null, `${lui.name} mélange ${nomsDe(ids)} dans la bibliothèque de leur propriétaire (${sourceName}).`);
      for (const id of ids) if (g.cards[id]?.zone === "battlefield") moveCardTo(g, id, "library", "top");
      for (const p of proprietaires) shuffleLibrary(g, g.players[p]!);
      return true;
    }
    case "auraDeLaMainOuExil": {
      const hote = g.cards[sourceId];
      if (hote?.zone !== "battlefield") return true;
      const auras = caster.zones.hand.filter((id) => /\bAura\b/.test(donnees(g.cards[id]!)?.typeLine ?? "") && valeur(id) <= c.x && peutEnchanter(g, g.cards[id]!, hote, caster.id));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle Aura de ta main attacher ? Sans Aura, la créature est exilée.`, auras, 1, { min: 0, secret: true, conseil: valeur });
      if (!id) {
        log(g, null, `${cardName(g, hote)} est exilé(e).`);
        exiler([sourceId]);
        return true;
      }
      const posee = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (posee.zone === "battlefield") enchanter(g, posee, g.cards[sourceId]!);
      log(g, null, `${caster.name} met ${cardName(g, posee)} sur le champ de bataille, attachée à ${cardName(g, hote)}.`);
      return true;
    }
    case "auHasardDuCimetiere": {
      const lui = c.player(effect.target);
      if (!lui) return true;
      const [id] = auHasard(lui.zones.graveyard.filter((x) => matchesCardInHand(g, g.cards[x]!, effect.filtre, caster.id)), 1);
      if (!id) return true;
      log(g, null, `${cardName(g, g.cards[id]!)}, prise au hasard dans le cimetière de ${lui.name}, arrive sous le contrôle de ${caster.name} (${sourceName}).`);
      moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      return true;
    }
    case "sacrifierParMarqueur": {
      const lui = c.player(effect.target);
      const n = (ability?.sourceCounters ?? g.cards[sourceId]?.counters ?? {})[effect.marqueur] ?? 0;
      if (!lui || n === 0) return true;
      const ids = choisir(c, lui.id, `${sourceName} : quels permanents sacrifies-tu ?`, [...lui.zones.battlefield], n, { conseil: (id) => -valeur(id) - (/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)) ? 1 : 0) });
      if (ids.length > 0) log(g, null, `${lui.name} sacrifie ${nomsDe(ids)} (${sourceName}).`);
      for (const id of ids) if (g.cards[id]?.zone === "battlefield") sacrificePermanent(g, g.cards[id]!);
      return true;
    }
    case "encoreUnMarqueur": {
      const k = card(effect.target);
      const lui = c.player(effect.target);
      const sortes = Object.entries(k?.counters ?? { ...lui?.counters, ...(lui && lui.poison > 0 ? { poison: lui.poison } : {}) }).filter(([, n]) => n > 0).map(([s]) => s);
      if (sortes.length === 0 || (k && k.zone !== "battlefield")) return true;
      const sorte = sortes.length === 1 ? sortes[0]! : askReplacementChoice(caster.id, `${sourceName} : un marqueur de plus, de quelle sorte ?`, sortes.map((id) => ({ id, label: counterLabel(id) })), sortes[0]!);
      if (k) addCounters(g, k, sorte, 1);
      else if (lui && !playersCantGetCounters(g)) {
        if (sorte === "poison") givePoison(g, lui.id, 1);
        else lui.counters[sorte] = (lui.counters[sorte] ?? 0) + playerCounterCount(g, lui, sorte, 1);
      }
      log(g, null, `${k ? cardName(g, k) : lui!.name} reçoit un marqueur ${counterLabel(sorte)} de plus (${sourceName}).`);
      return true;
    }
    case "passerDesMarqueurs": {
      const de = card(effect.de);
      const vers = effect.vers === "source" ? self : card(effect.vers);
      // 122.5 : rien ne bouge si l'un des deux n'est plus là, si c'est le même objet, ou si l'arrivée ne peut pas recevoir de marqueurs.
      if (de?.zone !== "battlefield" || vers?.zone !== "battlefield" || de.instanceId === vers.instanceId) return true;
      let total = 0;
      for (const [sorte, n] of Object.entries(de.counters)) {
        if (n <= 0 || (effect.sorte && sorte !== effect.sorte) || countersForbiddenOn(g, vers, sorte)) continue;
        const k = effect.sorte
          ? Math.min(n, effect.nombre ?? n)
          : Number(askReplacementChoice(caster.id, `${sourceName} : combien de marqueurs ${counterLabel(sorte)} passent de ${cardName(g, de)} à ${cardName(g, vers)} ?`, Array.from({ length: n + 1 }, (_, i) => ({ id: String(n - i), label: String(n - i) })), String(n)));
        if (k === 0) continue;
        removeCounters(g, g.cards[de.instanceId]!, sorte, k);
        addCounters(g, g.cards[vers.instanceId]!, sorte, k);
        total += k;
      }
      if (total === 0) return true;
      log(g, null, `${plural(total, "marqueur passe", "marqueurs passent")} de ${cardName(g, de)} à ${cardName(g, vers)} (${sourceName}).`);
      if (effect.ensuite) applySpellEffects(g, { ...source, xValue: total }, effect.ensuite, targets, legal);
      return true;
    }
    case "attacherUnEquipement": {
      const hote = effect.a === "source" ? g.cards[sourceId] : g.cards[state.lastObjects.at(-1) ?? ""];
      if (hote?.zone !== "battlefield") return true;
      const ids = caster.zones.battlefield.filter((id) => id !== hote.instanceId && /\bEquipment\b/.test(currentTypeLine(g, g.cards[id]!)) && g.cards[id]!.attachedTo !== hote.instanceId);
      const [id] = choisir(c, caster.id, `${sourceName} : quel Équipement attacher à ${cardName(g, hote)} ?`, ids, 1, { min: 0, conseil: (x) => (g.cards[x]!.attachedTo ? 0 : 50) + valeur(x) });
      if (id && attachByEffect(g, g.cards[id]!, { kind: "card", card: hote })) log(g, null, `${cardName(g, g.cards[id]!)} est attaché à ${cardName(g, hote)} (${sourceName}).`);
      return true;
    }
    case "blesserSansVitesseMax": {
      const ids = g.turnOrder.filter((p) => !g.players[p]!.hasConceded && (g.players[p]!.speed ?? 0) < 4);
      applySpellEffects(g, source, ids.map((_, i): Effect => ({ type: "damage", target: i, amount: effect.nombre })), ids.map((id) => ({ kind: "player" as const, id })), ids.map(() => true));
      return true;
    }
    case "echangerMainEtBibliotheque": {
      const main = [...caster.zones.hand];
      const biblio = [...caster.zones.library];
      for (const id of biblio) moveCardTo(g, id, "hand", "top");
      for (const id of main) moveCardTo(g, id, "library", "top");
      shuffleLibrary(g, caster);
      log(g, null, `${caster.name} échange sa main et sa bibliothèque, puis mélange (${sourceName}).`);
      return true;
    }
    case "arriverDeLaMainAttaquante": {
      if (g.cards[sourceId]?.zone !== "hand") return true;
      const entree = moveCardTo(g, sourceId, "battlefield", "top", { controllerId: caster.id, tapped: true });
      const attaque = arriverAttaquante(g, entree);
      log(g, null, `${caster.name} met ${cardName(g, entree)} sur le champ de bataille, engagé(e)${attaque ? " et attaquant(e)" : ""} (${sourceName}).`);
      return true;
    }
    case "poserSelonLesEngagees": {
      const texte = (d: CardData | undefined, face: number, typeLine: string) => ({ typeLine, oracleText: d?.faces?.[face]?.oracleText ?? d?.oracleText ?? "" });
      const engagees = cout("engagee").map((k) => texte(g.cardData[k.dataId], k.faceIndex, k.typeLine));
      const ids = caster.zones.hand.filter((id) => {
        const d = donnees(g.cards[id]!);
        const moi = texte(d, 0, d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "");
        return /\bCreature\b/.test(moi.typeLine) && engagees.every((k) => sharesCreatureType(moi, k));
      });
      const [id] = choisir(c, caster.id, `${sourceName} : quelle créature de ta main mettre sur le champ de bataille ?`, ids, 1, { min: 0, secret: true, conseil: valeur });
      if (!id) return true;
      const entree = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${caster.name} met ${cardName(g, entree)} sur le champ de bataille (${sourceName}).`);
      return true;
    }
    case "doublerMesMarqueurs": {
      if (playersCantGetCounters(g)) return true;
      if (caster.poison > 0) givePoison(g, caster.id, caster.poison);
      for (const [sorte, n] of Object.entries(caster.counters)) if (n > 0) caster.counters[sorte] = n + playerCounterCount(g, caster, sorte, n);
      log(g, null, `${caster.name} double ses marqueurs de chaque sorte (${sourceName}).`);
      return true;
    }
    case "obligerAAttaquerToi": {
      const k = card(effect.target);
      if (k?.zone !== "battlefield") return true;
      (g.forcedPlayerAttacks ??= []).push({ creatureId: k.instanceId, defender: caster.id, turn: g.turn.number });
      log(g, null, `${cardName(g, k)} doit attaquer ${caster.name} ce tour-ci si possible (${sourceName}).`);
      return true;
    }
    case "selonLaCarteDuCout": {
      const k = cout("defaussee", "exilee")[0];
      const carte = k && g.cards[k.id];
      suite(carte && matchesCardInHand(g, carte, effect.filtre, caster.id) ? effect.oui : effect.non);
      return true;
    }
    case "selonTypesSacrifies": {
      const types = new Set(cout("sacrifiee").flatMap((k) => (k.typeLine.match(RE_TYPES) ?? []).map((x) => (x === "Tribal" ? "Kindred" : x))));
      if (types.size >= effect.nombre) suite(effect.effets);
      else log(g, null, `${sourceName} : ${plural(types.size, "type de carte", "types de carte")} parmi les permanents sacrifiés, rien ne se passe.`);
      return true;
    }
    case "blesserSymbolesDuCout": {
      const k = cout("sacrifiee")[0];
      const d = k && g.cardData[k.dataId];
      const n = [...(d?.faces?.[k!.faceIndex]?.manaCost || d?.manaCost || "").matchAll(/\{([^}]+)\}/g)].filter((x) => x[1]!.toUpperCase().split("/").includes(effect.couleur)).length;
      if (n > 0) suite([{ type: "damage", target: effect.target, amount: n }]);
      return true;
    }
    case "animerLesSiens": {
      const lui = c.player(effect.target);
      const ids = lui?.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, lui.id)) ?? [];
      if (ids.length > 0) suite([{ type: "animate", filter: { types: [], notTypes: [], ids }, power: effect.force, toughness: effect.endurance, keywords: [] }]);
      return true;
    }
    case "jouerLesLiees": {
      const liees = cartesLiees(g, sourceId, ability?.sourceMoves).map((k) => k.instanceId);
      const ids = effect.une ? choisir(c, caster.id, `${sourceName} : quelle carte peux-tu jouer ce tour ?`, liees, 1, { conseil: valeur }) : liees.filter((id) => g.cards[id]!.ownerId === caster.id);
      for (const id of ids) editCard(g, id).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, lands: true };
      if (ids.length > 0) log(g, null, `${caster.name} peut jouer ce tour-ci ${effect.une ? nomsDe(ids) : plural(ids.length, "carte exilée", "cartes exilées")} (${sourceName}).`);
      return true;
    }
    case "controleurSacrifieEtPioche": {
      const k = g.cards[sourceId];
      const lui = k && g.players[k.controllerId];
      if (k?.zone !== "battlefield" || !lui) return true;
      if (sacrificePermanent(g, k)) log(g, null, `${lui.name} sacrifie ${sourceName}.`);
      drawCards(g, lui, effect.nombre);
      return true;
    }
    case "perdMotsClesFixes": {
      // 611.2c : un effet d'une capacité qui change des caractéristiques ne touche que les objets présents à la résolution.
      const ids = enJeu().filter((k) => matchesPermanent(g, k, effect.filtre, caster.id)).map((k) => k.instanceId);
      if (ids.length > 0) addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: ids, mod: { kind: "loseKeywords", keywords: effect.motsCles, interdits: true } });
      log(g, null, `${plural(ids.length, "permanent perd", "permanents perdent")} ces capacités jusqu'à la fin du tour (${sourceName}).`);
      return true;
    }
    case "facultatif": {
      if (demander(caster, effect.question, "Oui", "Non", true)) suite(effect.effets);
      return true;
    }
    case "dessousAuCimetiere": {
      const lui = c.player(effect.target);
      const id = lui?.zones.library.at(-1);
      if (!lui || !id) return true;
      const estCreature = /\bCreature\b/.test(donnees(g.cards[id]!)?.typeLine ?? "");
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${lui.name} met la dernière carte de sa bibliothèque dans son cimetière : ${cardName(g, g.cards[id]!)} (${sourceName}).`);
      if (estCreature) suite(effect.siCreature);
      return true;
    }
    case "blesserMoitieDeX": {
      // La moitié arrondie à l'inférieur à la cible, l'autre au joueur, en même temps.
      suite([{ type: "damage", target: effect.target, amount: Math.floor(c.x / 2) }, { type: "damage", target: "you", amount: Math.ceil(c.x / 2) }]);
      return true;
    }
    default:
      return false;
  }
}
