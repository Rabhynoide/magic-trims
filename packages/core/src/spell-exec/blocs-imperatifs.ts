/**
 * Phrases à une seule carte des decks préconstruits (`lecteurs/blocs-imperatifs.ts`), première partie : choix de plusieurs joueurs, zones et totaux de vie.
 * Les choix passent par `choisir` et `askReplacementChoice` (l'action est rejouée après chaque réponse) ; plusieurs départs simultanés, par `withZoneBatch`.
 */
import { creatureStats, isCreature } from "../combat.js";
import { lancerLeDePlanaire } from "../de-planaire.js";
import type { Effect } from "../effects-types.js";
import { matchesPermanent } from "../effects-match.js";
import { addCounters, addRevealed, announceReveal, cardName, changeLife, drawCards, log, moveCardTo, opponentsOf, plural, sacrificePermanent, shuffleLibrary } from "../reducer.js";
import { withZoneBatch } from "../reducer-effets.js";
import { discardCard } from "../reducer-zones.js";
import { askReplacementChoice } from "../replacement.js";
import { hasCreatureType, sacrifiables, stateOf } from "../statics.js";
import type { CardInstanceId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { auHasard } from "./defausse.js";
import { lancerCopies, lancerGratuit } from "./lancer-gratuit.js";

export const valeurDe = (c: EffectContext, id: CardInstanceId): number => {
  const k = c.g.cards[id];
  return !k || k.faceDown ? 0 : (c.g.cardData[k.cardId]?.manaValue ?? 0);
};

/** La ligne de type imprimée (face avant) d'une carte hors du champ de bataille. */
export const typeImprime = (c: EffectContext, id: CardInstanceId): string => {
  const d = c.g.cardData[c.g.cards[id]!.cardId];
  return d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
};

export const noms = (c: EffectContext, ids: CardInstanceId[]): string => ids.map((id) => cardName(c.g, c.g.cards[id]!)).join(", ");

/** Un joueur choisi par `par` parmi ceux-ci (sans question s'il n'y en a qu'un). */
export function choisirJoueur(par: PlayerState, joueurs: PlayerState[], question: string, conseil = joueurs[0]): PlayerState | undefined {
  if (joueurs.length < 2) return joueurs[0];
  const id = askReplacementChoice(par.id, question, joueurs.map((p) => ({ id: p.id, label: p.name })), conseil!.id);
  return joueurs.find((p) => p.id === id);
}

export function applyBlocsImperatifsEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, state, targets, legal } = c;
  const porteur = ability?.sourceId ?? source.instanceId;
  const tousLesJoueurs = c.whoOf("all");
  const auDefenseur = (): PlayerState | undefined => c.whoOf("defending")[0];
  const creaturesDe = (p: PlayerState): CardInstanceId[] => p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
  const creaturesAuCimetiere = (p: PlayerState): CardInstanceId[] => p.zones.graveyard.filter((id) => /\bCreature\b/.test(typeImprime(c, id)));
  /** Sacrifiés en même temps, chacun par son contrôleur (un sacrifice interdit ne se fait pas). */
  const sacrifier = (lots: Map<PlayerState, CardInstanceId[]>): void => {
    withZoneBatch(g, () => {
      for (const [p, ids] of lots) {
        const permis = sacrifiables(g, caster.id, p.id, ids);
        if (permis.length > 0) log(g, null, `${p.name} sacrifie ${noms(c, permis)} (${sourceName}).`);
        for (const id of permis) if (g.cards[id]?.zone === "battlefield") sacrificePermanent(g, g.cards[id]!);
      }
    });
  };
  const arriver = (id: CardInstanceId, maitre: PlayerState, tapped = false): boolean => {
    const la = moveCardTo(g, id, "battlefield", "top", { controllerId: maitre.id, ...(tapped ? { tapped: true } : {}) });
    if (la.zone !== "battlefield") return false;
    c.noteObject(la.instanceId);
    log(g, null, `${cardName(g, la)} arrive sur le champ de bataille sous le contrôle de ${maitre.name} (${sourceName}).`);
    return true;
  };

  switch (effect.type) {
    case "garderForceTotale": {
      const lots = new Map<PlayerState, CardInstanceId[]>();
      for (const p of tousLesJoueurs) {
        const siennes = creaturesDe(p);
        const force = (id: CardInstanceId) => creatureStats(g, g.cards[id]!).power;
        const gardees: CardInstanceId[] = [];
        for (;;) {
          const total = gardees.reduce((n, id) => n + force(id), 0);
          const possibles = siennes.filter((id) => !gardees.includes(id) && total + force(id) <= effect.max).sort((a, b) => force(b) - force(a));
          if (possibles.length === 0) break;
          const pris = askReplacementChoice(p.id, `${sourceName} : quelle créature garder ? (force totale ${total}, ${effect.max} au plus)`, [...possibles.map((id) => ({ id, cardId: id, label: `${cardName(g, g.cards[id]!)} (force ${force(id)})` })), { id: "fin", label: "C'est tout" }], possibles[0]!);
          if (pris === "fin") break;
          gardees.push(pris);
        }
        if (gardees.length > 0) log(g, null, `${p.name} garde ${noms(c, gardees)} (${sourceName}).`);
        lots.set(p, siennes.filter((id) => !gardees.includes(id)));
      }
      sacrifier(lots);
      return true;
    }
    case "garderUnGroupe": {
      const lots = new Map<PlayerState, CardInstanceId[]>();
      for (const p of tousLesJoueurs) {
        const gardees: CardInstanceId[] = [];
        for (const [type, nom] of [["Cleric", "Clerc"], ["Rogue", "Gredin"], ["Warrior", "Guerrier"], ["Wizard", "Sorcier"]] as const) {
          const possibles = creaturesDe(p).filter((id) => !gardees.includes(id) && hasCreatureType(g, g.cards[id]!, type));
          gardees.push(...choisir(c, p.id, `${sourceName} : quel ${nom} garder dans ton groupe ?`, possibles, 1, { min: 0, conseil: (id) => valeurDe(c, id) }));
        }
        if (gardees.length > 0) log(g, null, `${p.name} garde ${noms(c, gardees)} (${sourceName}).`);
        lots.set(p, creaturesDe(p).filter((id) => !gardees.includes(id)));
      }
      sacrifier(lots);
      return true;
    }
    case "exilerTantQueVoulu": {
      const exilees: CardInstanceId[] = [];
      const total = () => exilees.reduce((n, id) => n + valeurDe(c, id), 0);
      while (caster.zones.library.length > 0) {
        const t = total();
        const encore = askReplacementChoice(caster.id, `${sourceName} : exiler la carte du dessus de ta bibliothèque ? (valeur totale ${t}, ${effect.plafond} au plus pour lancer)`, [{ id: "oui", label: "Exiler" }, { id: "non", label: "S'arrêter" }], t <= effect.plafond - 5 ? "oui" : "non");
        if (encore !== "oui") break;
        const id = moveCardTo(g, caster.zones.library[0]!, "exile", "top").instanceId;
        exilees.push(id);
        log(g, null, `${caster.name} exile ${cardName(g, g.cards[id]!)} (valeur totale ${total()}).`);
      }
      state.exiledThisWay = exilees;
      delete state.revealHits;
      if (exilees.length === 0) return true;
      if (total() <= effect.plafond) lancerGratuit(c, { type: "castFree", from: "thisWay", any: true, filter: {} });
      else log(g, null, `${sourceName} : la valeur totale dépasse ${effect.plafond}, aucun sort n'est lancé.`);
      return true;
    }
    case "avecUnAdversaire": {
      const adversaires = opponentsOf(g, caster.id);
      const lui = choisirJoueur(caster, adversaires, `${sourceName} : quel adversaire choisir ?`);
      if (!lui) return true;
      log(g, null, `${caster.name} choisit ${lui.name} (${sourceName}).`);
      const deux = tousLesJoueurs.filter((p) => p.id === caster.id || p.id === lui.id);
      if (effect.fait === "reprendEnMain") {
        const [id] = choisir(c, lui.id, `${sourceName} : quelle carte de ton cimetière reprendre en main ?`, lui.zones.graveyard, 1, { conseil: (x) => valeurDe(c, x) });
        if (id) {
          log(g, null, `${lui.name} reprend ${noms(c, [id])} en main (${sourceName}).`);
          moveCardTo(g, id, "hand", "top");
        }
      } else if (effect.fait === "sacrifierPuisPiocher") {
        const lots = new Map<PlayerState, CardInstanceId[]>();
        for (const p of deux) lots.set(p, choisir(c, p.id, `${sourceName} : quelle créature sacrifier ?`, sacrifiables(g, caster.id, p.id, creaturesDe(p)), 1, { conseil: (x) => (g.cards[x]!.isToken ? 100 : 0) - valeurDe(c, x) }));
        sacrifier(lots);
        for (const p of deux) if (lots.get(p)!.length > 0) drawCards(g, p, effect.nombre ?? 1);
      } else {
        // « you return …, then that player returns … » : l'un après l'autre.
        for (const p of [caster, lui]) {
          const [id] = choisir(c, p.id, `${sourceName} : quelle créature de ton cimetière mettre sur le champ de bataille ?`, creaturesAuCimetiere(p), 1, { conseil: (x) => valeurDe(c, x) });
          if (id) arriver(id, p);
        }
      }
      return true;
    }
    case "prendreDesCimetieres": {
      const choisies: CardInstanceId[] = [];
      for (const p of c.whoOf("opponents")) {
        const possibles = p.zones.graveyard.filter((id) => effect.types.length === 0 || effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeImprime(c, id))));
        const pris = choisir(c, p.id, `${sourceName} : quelle carte de ton cimetière ${caster.name} prend-il ?`, possibles, 1, { conseil: (x) => -valeurDe(c, x) });
        if (pris.length > 0) log(g, null, `${p.name} choisit ${noms(c, pris)} (${sourceName}).`);
        choisies.push(...pris);
      }
      withZoneBatch(g, () => {
        for (const id of choisies) arriver(id, caster);
      });
      return true;
    }
    case "ranimerCroise": {
      const autres = opponentsOf(g, caster.id);
      const [une] = choisir(c, caster.id, `${sourceName} : quelle créature du cimetière d'un adversaire ?`, autres.flatMap(creaturesAuCimetiere), 1, { conseil: (x) => -valeurDe(c, x) });
      // Aucune carte à choisir chez un adversaire : il n'y a pas de « that player » pour choisir dans le tien (608.2d).
      const lui = une && g.players[g.cards[une]!.ownerId];
      if (!une || !lui) return true;
      log(g, null, `${caster.name} choisit ${noms(c, [une])} (${sourceName}).`);
      const [deux] = choisir(c, lui.id, `${sourceName} : quelle créature du cimetière de ${caster.name} ?`, creaturesAuCimetiere(caster), 1, { conseil: (x) => -valeurDe(c, x) });
      if (deux) log(g, null, `${lui.name} choisit ${noms(c, [deux])} (${sourceName}).`);
      const ids = deux ? [une, deux] : [une];
      if (askReplacementChoice(caster.id, `${sourceName} : renvoyer ${noms(c, ids)} sur le champ de bataille ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], deux && valeurDe(c, deux) >= valeurDe(c, une) ? "oui" : "non") !== "oui") return true;
      withZoneBatch(g, () => {
        for (const id of ids) arriver(id, g.players[g.cards[id]!.ownerId]!);
      });
      return true;
    }
    case "choisirPuisDetruire": {
      const depart = g.turnOrder.indexOf(caster.id);
      const ordre = [...g.turnOrder.slice(depart), ...g.turnOrder.slice(0, depart)].map((id) => g.players[id]!).filter((p) => !p.hasConceded);
      if (effect.dAbord === "suivant") ordre.push(ordre.shift()!);
      const choisis = new Set<CardInstanceId>();
      for (const p of ordre) {
        const possibles = Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.controllerId !== caster.id && matchesPermanent(g, k, effect.filtre, caster.id)).map((k) => k.instanceId);
        const pris = choisir(c, p.id, `${sourceName} : quel permanent choisir (il sera détruit) ?`, possibles, 1, { ...(effect.peut ? { min: 0 } : {}), conseil: (x) => (g.cards[x]!.controllerId === p.id ? -100 : 0) + (choisis.has(x) ? -50 : 0) + valeurDe(c, x) });
        if (pris.length > 0) log(g, null, `${p.name} choisit ${noms(c, pris)} (${sourceName}).`);
        for (const id of pris) choisis.add(id);
      }
      withZoneBatch(g, () => {
        for (const id of choisis) if (g.cards[id]?.zone === "battlefield") c.destroy(g.cards[id]!);
      });
      return true;
    }
    case "defausserOuSacrifier": {
      const defenseur = auDefenseur();
      const choix: { p: PlayerState; id: CardInstanceId }[] = [];
      for (const p of tousLesJoueurs.filter((x) => x.id === caster.id || x.id === defenseur?.id)) {
        const permanents = sacrifiables(g, caster.id, p.id, p.zones.battlefield);
        const ids = [...p.zones.hand, ...permanents];
        if (ids.length === 0) continue;
        const terrain = (x: CardInstanceId) => /\bLand\b/.test(typeImprime(c, x));
        const conseil = [...ids].sort((a, b) => note(b) - note(a))[0]!;
        function note(x: CardInstanceId): number {
          return (g.cards[x]!.isToken ? 20 : 0) - valeurDe(c, x) + (terrain(x) ? (p.id === caster.id ? 10 : -10) : 0) + (g.cards[x]!.zone === "hand" ? 5 : 0);
        }
        const id = askReplacementChoice(p.id, `${sourceName} : défausser une carte ou sacrifier un permanent ?`, ids.map((x) => ({ id: x, cardId: x, label: `${g.cards[x]!.zone === "hand" ? "Défausser" : "Sacrifier"} ${cardName(g, g.cards[x]!)}` })), conseil, true);
        choix.push({ p, id });
      }
      const terrains: CardInstanceId[] = [];
      withZoneBatch(g, () => {
        for (const { p, id } of choix) {
          const terrain = !g.cards[id]!.isToken && /\bLand\b/.test(typeImprime(c, id));
          const enMain = g.cards[id]!.zone === "hand";
          log(g, null, `${p.name} ${enMain ? "défausse" : "sacrifie"} ${noms(c, [id])} (${sourceName}).`);
          const la = enMain ? discardCard(g, id) : (sacrificePermanent(g, g.cards[id]!), id);
          if (terrain && g.cards[la ?? id]?.zone === "graveyard") terrains.push(id);
        }
      });
      if (terrains.length > 0) drawCards(g, caster, terrains.length);
      return true;
    }
    case "poserTerrainsDepuis": {
      const max = Math.max(0, c.amountOf(effect.max));
      const possibles = [...caster.zones.hand, ...caster.zones.graveyard].filter((id) => /\bLand\b/.test(typeImprime(c, id)));
      const pris = choisir(c, caster.id, `${sourceName} : quel terrain de ta main ou de ton cimetière mettre sur le champ de bataille ?`, possibles, max, { min: 0, secret: true });
      withZoneBatch(g, () => {
        for (const id of pris) arriver(id, caster, true);
      });
      return true;
    }
    case "exilePuisLanceControleur": {
      const id = targets[effect.target]?.id;
      const p = c.debut.controleurs[effect.target] ? g.players[c.debut.controleurs[effect.target]!] : undefined;
      if (!id || !p || !Object.values(state.moves).some((l) => l.some((m) => m.cardId === id && m.destroyed))) return true;
      const exilees: CardInstanceId[] = [];
      let trouvee: CardInstanceId | undefined;
      while (p.zones.library.length > 0 && !trouvee) {
        const k = moveCardTo(g, p.zones.library[0]!, "exile", "top").instanceId;
        exilees.push(k);
        if (!/\bLand\b/.test(typeImprime(c, k))) trouvee = k;
      }
      if (exilees.length > 0) log(g, null, `${p.name} exile ${noms(c, exilees)} (${sourceName}).`);
      if (!trouvee) return true;
      state.exiledThisWay = [trouvee];
      delete state.revealHits;
      lancerGratuit({ ...c, caster: p } as EffectContext, { type: "castFree", from: "thisWay", filter: {} });
      return true;
    }
    case "poserUneDeLEvenement": {
      const ids = (ability?.batch ?? (ability?.eventCardId ? [ability.eventCardId] : [])).filter((id) => g.cards[id]?.zone === "graveyard" && effect.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(typeImprime(c, id))));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte mettre sur le champ de bataille ?`, ids, 1, { conseil: (x) => valeurDe(c, x) });
      if (id) arriver(id, caster);
      return true;
    }
    case "revelerVieEtPerte": {
      const id = caster.zones.library[0];
      if (!id) return true;
      addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, caster.id, [id]);
      log(g, null, `${caster.name} révèle ${noms(c, [id])} (${sourceName}).`);
      if (!/\bCreature\b/.test(typeImprime(c, id))) return true;
      const { power, toughness } = creatureStats(g, g.cards[id]!);
      if (toughness > 0) changeLife(g, caster.id, toughness);
      if (power > 0) changeLife(g, caster.id, -power);
      moveCardTo(g, id, "hand", "top");
      log(g, null, `${cardName(g, g.cards[id]!)} va dans la main de ${caster.name}.`);
      return true;
    }
    case "ranimerParType": {
      const pris: CardInstanceId[] = [];
      for (const [type, nom] of [["Artifact", "d'artefact"], ["Battle", "de bataille"], ["Creature", "de créature"], ["Enchantment", "d'enchantement"], ["Land", "de terrain"], ["Planeswalker", "de planeswalker"]] as const) {
        const possibles = caster.zones.graveyard.filter((id) => !pris.includes(id) && new RegExp(`\\b${type}\\b`).test(typeImprime(c, id)));
        pris.push(...choisir(c, caster.id, `${sourceName} : quelle carte ${nom} renvoyer sur le champ de bataille ?`, possibles, 1, { min: 0, conseil: (x) => valeurDe(c, x) }));
      }
      let revenues = 0;
      withZoneBatch(g, () => {
        for (const id of pris) if (arriver(id, caster)) revenues++;
      });
      if (revenues > 0) changeLife(g, caster.id, -effect.perte * revenues);
      return true;
    }
    case "copierDUnCimetiereAuHasard": {
      const joueurs = tousLesJoueurs.map((p) => p.id);
      const [hasard] = auHasard(c, joueurs, 1);
      const p = hasard ? g.players[hasard] : undefined;
      if (!p) return true;
      log(g, null, `${sourceName} : ${p.name} est choisi(e) au hasard.`);
      const [id] = choisir(c, p.id, `${sourceName} : quelle carte d'éphémère ou de rituel exiler de ton cimetière ?`, p.zones.graveyard.filter((x) => /\b(?:Instant|Sorcery)\b/.test(typeImprime(c, x))), 1, { conseil: (x) => (p.id === caster.id ? 1 : -1) * valeurDe(c, x) });
      if (!id) return true;
      log(g, null, `${p.name} exile ${noms(c, [id])} de son cimetière.`);
      if (moveCardTo(g, id, "exile", "top").zone !== "exile") return true;
      state.exiledThisWay = [id];
      delete state.revealHits;
      lancerCopies(c, { type: "castCopies", from: "thisWay" });
      return true;
    }
    case "melangerAvecLeDessus": {
      const moi = g.cards[porteur];
      if (moi?.zone !== "graveyard" || (ability?.eventCardMoves !== undefined && moi.moves !== undefined && moi.moves !== ability.eventCardMoves)) return true;
      const pile = [porteur, ...caster.zones.library.slice(0, effect.nombre)];
      withZoneBatch(g, () => {
        for (const id of pile) moveCardTo(g, id, "exile", "top", id === porteur ? {} : { faceDown: true });
      });
      const ids = auHasard(c, pile.filter((id) => g.cards[id]?.zone === "exile"), pile.length);
      for (const id of ids) moveCardTo(g, id, "library", "top");
      log(g, null, `${sourceName} et ${plural(ids.length - 1, "carte")} du dessus sont mélangées, puis remises au-dessus de la bibliothèque de ${caster.name}.`);
      return true;
    }
    case "redistribuerLesVies": {
      const joueurs = tousLesJoueurs;
      const reste = joueurs.map((p) => p.life);
      const nouveaux: number[] = [];
      for (const p of [...joueurs].sort((a, b) => (a.id === caster.id ? -1 : b.id === caster.id ? 1 : 0))) {
        const options = [...new Set(reste)].sort((a, b) => a - b);
        const conseil = p.id === caster.id ? options.at(-1)! : options[0]!;
        const n = options.length === 1 ? options[0]! : parseInt(askReplacementChoice(caster.id, `${sourceName} : quel total de points de vie pour ${p.name} ? (${p.life} maintenant)`, options.map((v) => ({ id: String(v), label: `${v} PV${v === p.life ? " (inchangé)" : ""}` })), String(conseil)), 10);
        reste.splice(reste.indexOf(n), 1);
        nouveaux[joueurs.indexOf(p)] = n;
      }
      // 119.7 : chacun gagne ou perd la différence.
      const ecarts = joueurs.map((p, i) => nouveaux[i]! - p.life);
      joueurs.forEach((p, i) => {
        if (ecarts[i] !== 0) changeLife(g, p.id, ecarts[i]!);
      });
      log(g, null, `${sourceName} : ${joueurs.map((p) => `${p.name} ${p.life} PV`).join(", ")}.`);
      return true;
    }
    case "vieSelonBibliotheque": {
      const n = caster.zones.library.length;
      if (n !== caster.life) changeLife(g, caster.id, n - caster.life);
      log(g, null, `Le total de points de vie de ${caster.name} devient ${n} (${sourceName}).`);
      return true;
    }
    case "detruireLesPlusFortes": {
      const choisies: CardInstanceId[] = [];
      for (const p of c.whoOf("opponents")) {
        const force = (id: CardInstanceId) => creatureStats(g, g.cards[id]!).power;
        const max = Math.max(...creaturesDe(p).map(force));
        choisies.push(...choisir(c, caster.id, `${sourceName} : quelle créature de ${p.name} détruire ?`, creaturesDe(p).filter((id) => force(id) === max), 1, { conseil: (x) => valeurDe(c, x) }));
      }
      withZoneBatch(g, () => {
        for (const id of choisies) c.destroy(g.cards[id]!);
      });
      return true;
    }
    case "plusDeTerrainsSacrifie": {
      const terrains = (p: PlayerState) => p.zones.battlefield.filter((id) => stateOf(g, g.cards[id]!).types.includes("Land"));
      const max = Math.max(...tousLesJoueurs.map((p) => terrains(p).length));
      const lots = new Map<PlayerState, CardInstanceId[]>();
      if (max > 0) for (const p of tousLesJoueurs.filter((x) => terrains(x).length === max)) lots.set(p, choisir(c, p.id, `${sourceName} : quel terrain sacrifier ?`, sacrifiables(g, caster.id, p.id, terrains(p)), effect.nombre, { conseil: (x) => (g.cards[x]!.tapped ? 1 : 0) + (/\bBasic\b/.test(typeImprime(c, x)) ? 1 : 0) }));
      sacrifier(lots);
      return true;
    }
    case "refaireLeMonde": {
      const joueurs = tousLesJoueurs;
      const possedes = new Map(joueurs.map((p) => [p, Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.ownerId === p.id).map((k) => k.instanceId)]));
      const nombres = new Map([...possedes].map(([p, ids]) => [p, ids.length]));
      withZoneBatch(g, () => {
        for (const ids of possedes.values()) for (const id of ids) if (g.cards[id]?.zone === "battlefield") moveCardTo(g, id, "library", "top");
      });
      const revelees = new Map<PlayerState, CardInstanceId[]>();
      for (const p of joueurs) shuffleLibrary(g, p);
      for (const p of joueurs) {
        const ids = p.zones.library.slice(0, nombres.get(p));
        for (const id of ids) addRevealed(g, g.cards[id]!, g.turnOrder);
        if (ids.length > 0) announceReveal(g, p.id, ids);
        log(g, null, `${p.name} mélange ses permanents et révèle ${ids.length > 0 ? noms(c, ids) : "aucune carte"} (${sourceName}).`);
        revelees.set(p, ids);
      }
      const poser = (type: RegExp): void => {
        withZoneBatch(g, () => {
          for (const p of joueurs) for (const id of revelees.get(p)!) if (g.cards[id]?.zone === "library" && type.test(typeImprime(c, id))) moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
        });
      };
      poser(/\b(?:Artifact|Creature|Land)\b/);
      poser(/\bEnchantment\b/);
      for (const p of joueurs) for (const id of revelees.get(p)!) if (g.cards[id]?.zone === "library") moveCardTo(g, id, "library", "bottom");
      return true;
    }
    case "repartirSurCommandants": {
      const x = c.x || (g.cards[porteur]?.xValue ?? 0);
      const moi = g.cards[porteur];
      const possibles = [...(moi?.zone === "battlefield" ? [porteur] : []), ...Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.isCommander && k.instanceId !== porteur).map((k) => k.instanceId)];
      if (possibles.length === 0) return true;
      const mis = new Map<CardInstanceId, number>();
      let reste = x;
      possibles.forEach((id, i) => {
        // Le dernier reçoit ce qui reste ; la source peut tout garder.
        const n = i === possibles.length - 1 ? reste : reste === 0 ? 0 : parseInt(askReplacementChoice(caster.id, `${sourceName} : combien de marqueurs +1/+1 sur ${cardName(g, g.cards[id]!)} ? (${reste} à répartir)`, Array.from({ length: reste + 1 }, (_, k) => ({ id: String(reste - k), label: plural(reste - k, "marqueur") })), String(g.cards[id]!.controllerId === caster.id ? reste : 0)), 10);
        if (n > 0) mis.set(id, n);
        reste -= n;
      });
      for (const [id, n] of mis) {
        const p = addCounters(g, g.cards[id]!, "+1/+1", n);
        log(g, null, `${cardName(g, g.cards[id]!)} reçoit ${plural(p, "marqueur")} +1/+1.`);
      }
      return true;
    }
    case "defausserParKick": {
      const p = legal[effect.target] ? c.player(effect.target) : undefined;
      const n = Math.min(p?.zones.hand.length ?? 0, g.cards[porteur]?.kickCount ?? 0);
      if (!p || n === 0) return true;
      const ids = choisir(c, p.id, `${sourceName} : quelle carte défausser ?`, p.zones.hand, n, { secret: true, conseil: (x) => -valeurDe(c, x) });
      log(g, null, `${p.name} défausse ${noms(c, ids)} (${sourceName}).`);
      withZoneBatch(g, () => {
        for (const id of ids) discardCard(g, id);
      });
      return true;
    }
    case "lancerDePlanaire":
      lancerLeDePlanaire(g, caster);
      return true;
    default:
      return false;
  }
}
