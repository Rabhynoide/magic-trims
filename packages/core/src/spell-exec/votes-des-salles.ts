import type { Effect, Who } from "../effects.js";
import { matchesPermanent, typeLineMatches } from "../effects.js";
import { editCard } from "../etat-copie.js";
import { askReplacementChoice } from "../replacement.js";
import { addContinuousEffect } from "../layers.js";
import { addCounters, cardName, changeDoor, currentTypeLine, discardCards, drawCards, emit, giveControl, log, moveCardTo, opponentsOf, planeswalk, plural, roomBase, sacrificePermanent, shuffleLibrary, tapCard } from "../reducer.js";
import { nextRandom } from "../rng.js";
import { sacrifiables } from "../statics.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { isCreature } from "../combat.js";
import { CANT_ATTACK_ONLY_PLAYER } from "../text.js";
import type { EffectContext } from "./context.js";

const COULEUR_FR: Record<string, string> = { white: "blanc", blue: "bleu", black: "noir", red: "rouge", green: "vert" };
const RIEN = "none";

/** Votes (701.38), dés (706) et portes de Salle (709.5). Retourne faux si l'effet n'est pas de cette famille. */
export function applyVotesDesSallesEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, sourceName, state, ability, card, legal, whoOf, amountOf, destroy } = c;
  const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const parValeur = (ids: CardInstanceId[]) => [...ids].sort((a, b) => mv(b) - mv(a));
  const option = (id: CardInstanceId) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) });

  /** Un joueur choisit jusqu'à `max` cartes ou permanents, un à un ; `libre` : il peut s'arrêter avant. `reste` : ce qui se choisit encore. */
  const choisir = (p: PlayerState, max: number, reste: (pris: CardInstanceId[]) => CardInstanceId[], libre: boolean, quoi: string, secret = false, pire = false): CardInstanceId[] => {
    const pris: CardInstanceId[] = [];
    while (pris.length < max) {
      const ids = parValeur(reste(pris).filter((id) => !pris.includes(id)));
      if (ids.length === 0) break;
      const conseil = pire ? ids[ids.length - 1]! : ids[0]!;
      const id = ids.length <= max - pris.length && !libre ? conseil : askReplacementChoice(p.id, `${sourceName} : ${quoi}${max > 1 && Number.isFinite(max) ? ` (${pris.length + 1} sur ${max})` : ""} ?`, [...ids.map(option), ...(libre ? [{ id: RIEN, label: pris.length > 0 ? "Terminer" : "Aucune" }] : [])], conseil, secret);
      if (id === RIEN) break;
      pris.push(id);
    }
    return pris;
  };
  /** 101.4 : chacun choisit dans l'ordre APNAP, puis tout a lieu en même temps. */
  const chacun = (who: Who, choix: (p: PlayerState) => CardInstanceId[]) => whoOf(who).map((p) => ({ p, ids: choix(p) }));

  switch (effect.type) {
    case "porteDeSalle": {
      let salle: CardInstance | undefined;
      const utiles = (x: CardInstance) => ([0, 1] as const).filter((d) => effect.verrouiller || !x.unlocked?.[d]);
      if (effect.target !== undefined) salle = legal[effect.target] ? card(effect.target) : undefined;
      else {
        const ids = caster.zones.battlefield.filter((id) => !g.cards[id]!.faceDown && roomBase(g, g.cards[id]!) && utiles(g.cards[id]!).length > 0);
        const id = ids.length <= 1 ? ids[0] : askReplacementChoice(caster.id, `${sourceName} : de quelle Salle déverrouiller une porte ?`, ids.map(option), ids[0]!);
        salle = id ? g.cards[id] : undefined;
      }
      if (!salle || salle.zone !== "battlefield" || salle.faceDown) break;
      const base = g.cardData[roomBase(g, salle) ?? ""];
      const portes = utiles(salle);
      if (!base || portes.length === 0) break;
      const ouverte = (d: 0 | 1) => !!salle!.unlocked?.[d];
      const nom = (d: 0 | 1) => base.faces![d]!.name;
      const conseil = portes.find((d) => !ouverte(d)) ?? portes[0]!;
      const choix = portes.length === 1 ? conseil : (Number(askReplacementChoice(caster.id, `${sourceName} : quelle porte ?`, portes.map((d) => ({ id: String(d), label: `${ouverte(d) ? "Verrouiller" : "Déverrouiller"} ${nom(d)}` })), String(conseil))) as 0 | 1);
      const ouvrir = !ouverte(choix);
      log(g, null, `${caster.name} ${ouvrir ? "déverrouille" : "verrouille"} ${nom(choix)} (${sourceName}).`);
      changeDoor(g, salle, choix, ouvrir, caster.id);
      break;
    }
    case "objetsVotes": {
      const votes = Object.entries(state.votes ?? {});
      const best = Math.max(0, ...votes.map(([, n]) => n));
      if (best === 0) break;
      const zone = effect.action === "hand" ? "graveyard" : "battlefield";
      for (const [id, n] of effect.quoi === "max" ? votes.filter(([, k]) => k === best) : votes) {
        const x = g.cards[id];
        if (!x || x.zone !== zone) continue;
        const nom = cardName(g, x);
        if (effect.action === "destroy") destroy(x);
        else if (effect.action === "stunTap") {
          addCounters(g, x, "stun", n);
          tapCard(g, g.cards[id]!);
          log(g, null, `${nom} reçoit ${plural(n, "marqueur étourdissement", "marqueurs étourdissement")} et est engagé(e).`);
        } else {
          moveCardTo(g, id, effect.action, "top");
          log(g, null, effect.action === "exile" ? `${nom} est exilé(e).` : `${nom} retourne dans la main de ${g.players[x.ownerId]!.name}.`);
        }
      }
      break;
    }
    case "piocheParVoteRecu":
      for (const p of whoOf("all")) {
        const n = state.votes?.[p.id] ?? 0;
        if (n > 0) drawCards(g, p, n);
      }
      break;
    case "protectionVotee": {
      const moi = g.cards[ability?.sourceId ?? source.instanceId];
      const best = Math.max(0, ...Object.values(state.votes ?? {}));
      if (!moi || moi.zone !== "battlefield" || best === 0) break;
      for (const [couleur, n] of Object.entries(state.votes!)) {
        if (n !== best) continue;
        // Sans durée (611.2a) : tant que ce permanent reste sur le champ de bataille.
        addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [moi.instanceId], mod: { kind: "keywords", keywords: [`protection from ${couleur}`] } });
        log(g, null, `${cardName(g, moi)} acquiert la protection contre le ${COULEUR_FR[couleur] ?? couleur}.`);
      }
      break;
    }
    case "prendreAuxVotants": {
      if (effect.choisiesParEux) {
        // Chaque votant, dans l'ordre du tour à partir du joueur actif (101.4), une créature qu'il contrôle par vote ; la même peut revenir.
        const choisies = whoOf("all").flatMap((p) =>
          (state.voteBy?.[p.id] ?? []).filter((v) => v === effect.option).flatMap(() => {
            const ids = parValeur(p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!))).reverse();
            if (ids.length === 0) return [];
            const id = ids.length === 1 ? ids[0]! : askReplacementChoice(p.id, `${sourceName} : quelle créature donner à ${caster.name} ?`, ids.map(option), p.id === caster.id ? ids.at(-1)! : ids[0]!);
            log(g, null, `${p.name} choisit ${cardName(g, g.cards[id]!)} (${sourceName}).`);
            return [id];
          }),
        );
        for (const id of new Set(choisies)) {
          const x = editCard(g, id);
          if (x.controllerId !== caster.id) log(g, null, `${caster.name} acquiert le contrôle de ${cardName(g, x)}.`);
          giveControl(g, x, caster.id);
          // « They gain "This creature can't attack its owner." » : sans durée (611.2a), le joueur seul, pas ses planeswalkers.
          addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [id], mod: { kind: "keywords", keywords: [`${CANT_ATTACK_ONLY_PLAYER}${x.ownerId.toLowerCase()}`] } });
        }
        break;
      }
      const pris: CardInstanceId[] = [];
      for (const [votant, choix] of Object.entries(state.voteBy ?? {})) {
        for (const _ of choix.filter((v) => v === effect.option)) {
          const ids = parValeur(Object.values(g.cards).filter((x) => x.zone === "battlefield" && x.ownerId === votant && !pris.includes(x.instanceId)).map((x) => x.instanceId));
          if (ids.length === 0) continue;
          pris.push(ids.length === 1 ? ids[0]! : askReplacementChoice(caster.id, `${sourceName} : quel permanent appartenant à ${g.players[votant]!.name} prendre ?`, ids.map(option), ids[0]!));
        }
      }
      for (const id of pris) {
        const x = g.cards[id];
        if (!x || x.zone !== "battlefield") continue;
        log(g, null, `${caster.name} acquiert le contrôle de ${cardName(g, x)}.`);
        giveControl(g, x, caster.id);
      }
      break;
    }
    case "adversaireAuHasard": {
      const adversaires = opponentsOf(g, caster.id);
      if (adversaires.length === 0) break;
      const r = nextRandom(g.rngState);
      g.rngState = r.state;
      c.eventPlayer = adversaires[Math.floor(r.value * adversaires.length)];
      log(g, null, `${c.eventPlayer!.name} est choisi au hasard (${sourceName}).`);
      break;
    }
    case "regardDeChacun":
      for (const p of whoOf(effect.who)) {
        const haut = p.zones.library.slice(0, effect.count);
        if (haut.length === 0 || askReplacementChoice(p.id, `${sourceName} : regard ${effect.count} ?`, [{ id: "yes", label: "Regarder" }, { id: "no", label: "Ne pas regarder" }], "yes") !== "yes") continue;
        // 701.22a : n'importe quel nombre dessous, le reste dessus, chacun dans l'ordre voulu.
        const dessous = haut.filter((id) => askReplacementChoice(p.id, `${sourceName} : où mettre ${cardName(g, g.cards[id]!)} ?`, [{ id: "top", label: "Dessus", cardId: id }, { id: "bottom", label: "Dessous", cardId: id }], "top", true) === "bottom");
        const ordre = (ids: CardInstanceId[], ou: string) => {
          const reste = [...ids];
          const out: CardInstanceId[] = [];
          while (reste.length > 1) {
            const id = askReplacementChoice(p.id, `${sourceName} : quelle carte mettre en premier ${ou} ?`, reste.map(option), reste[0]!, true);
            out.push(...reste.splice(reste.indexOf(id), 1));
          }
          return [...out, ...reste];
        };
        const dessus = ordre(haut.filter((id) => !dessous.includes(id)), "(la plus haute)");
        const joueur = g.players[p.id]!;
        joueur.zones.library = [...dessus, ...joueur.zones.library.filter((id) => !haut.includes(id)), ...ordre(dessous, "sous la bibliothèque")];
        log(g, null, `${p.name} regarde ${plural(haut.length, "carte", "cartes")} : ${dessous.length} au-dessous.`);
        emit(g, { type: "scried", playerId: p.id, amount: haut.length });
      }
      break;
    case "sacrificeNombre": {
      const n = Math.max(0, amountOf(effect.count));
      if (n === 0) break;
      const siens = chacun(effect.who, (p) => choisir(p, n, () => sacrifiables(g, caster.id, p.id, p.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, p.id)), false, "quel permanent sacrifier", false, true));
      for (const { p, ids } of siens) {
        for (const id of ids) {
          const x = g.cards[id];
          if (!x || x.zone !== "battlefield") continue;
          const nom = cardName(g, x);
          if (sacrificePermanent(g, x)) log(g, null, `${p.name} sacrifie ${nom}.`);
        }
      }
      break;
    }
    case "sacrificeEnsemble": {
      const candidats = effect.filtres.map((f) => caster.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, f, caster.id)));
      const carte = effect.defausse ? (caster.zones.hand.length > 0 ? choisir(caster, 1, () => caster.zones.hand, false, "quelle carte défausser", true, true) : []) : [];
      const pris: CardInstanceId[] = [];
      for (const [i, ids] of candidats.entries()) {
        const libres = ids.filter((id) => !pris.includes(id));
        // Le joueur choisit parmi les permanents qui laissent sacrifier le plus possible pour les sortes suivantes.
        const score = (id: CardInstanceId) => plusGrandAppariement(candidats.slice(i + 1), [...pris, id]);
        const meilleur = Math.max(-1, ...libres.map(score));
        // Se passer de cette sorte n'est jamais meilleur : un permanent donné ici en remplace au plus un plus loin.
        const [id] = choisir(caster, 1, () => libres.filter((x) => score(x) === meilleur), false, "quel permanent sacrifier", false, true);
        if (id) pris.push(id);
      }
      for (const id of pris) {
        const x = g.cards[id];
        if (!x || x.zone !== "battlefield") continue;
        log(g, null, `${caster.name} sacrifie ${cardName(g, x)}.`);
        sacrificePermanent(g, x);
      }
      if (carte.length > 0) {
        log(g, null, `${caster.name} défausse ${cardName(g, g.cards[carte[0]!]!)}.`);
        discardCards(g, carte);
      }
      break;
    }
    case "defausseNombre": {
      const n = Math.max(0, amountOf(effect.count));
      if (n === 0) break;
      const siens = chacun(effect.who, (p) => (p.zones.hand.length <= n ? [...p.zones.hand] : choisir(p, n, () => p.zones.hand, false, "quelle carte défausser", true, true)));
      for (const { p, ids } of siens) {
        if (ids.length === 0) continue;
        const noms = ids.map((id) => cardName(g, g.cards[id]!));
        discardCards(g, ids);
        log(g, null, `${p.name} défausse ${noms.join(", ")}.`);
      }
      break;
    }
    case "reprendreCartes": {
      const n = effect.count === "any" ? Number.POSITIVE_INFINITY : Math.max(0, amountOf(effect.count));
      const plafond = effect.mvTotale !== undefined ? amountOf(effect.mvTotale) : undefined;
      if (n === 0) break;
      const siens = chacun(effect.who, (p) =>
        choisir(p, n, (pris) => p.zones.graveyard.filter((id) => id !== source.instanceId && (!effect.types || typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types)) && (plafond === undefined || pris.reduce((t, x) => t + mv(x), 0) + mv(id) <= plafond)), effect.count === "any" || !!effect.auPlus, "quelle carte de ton cimetière reprendre en main"),
      );
      for (const { p, ids } of siens) {
        if (ids.length === 0) continue;
        log(g, null, `${p.name} reprend en main ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")}.`);
        for (const id of ids) moveCardTo(g, id, "hand", "top");
      }
      break;
    }
    case "poserPermanents": {
      const n = Math.max(0, amountOf(effect.count));
      if (n === 0) break;
      const estPermanent = (id: CardInstanceId) => !/\b(?:Instant|Sorcery)\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      const siens = chacun(effect.who, (p) => choisir(p, n, () => p.zones.hand.filter(estPermanent), true, "quel permanent de ta main mettre sur le champ de bataille", true));
      for (const { p, ids } of siens) for (const id of ids) poser(c, id, p.id);
      break;
    }
    case "revelerJusquaNombre": {
      const n = Math.max(0, amountOf(effect.count));
      if (n === 0) break;
      const vues: CardInstanceId[] = [];
      const trouvees: CardInstanceId[] = [];
      for (const id of caster.zones.library) {
        if (trouvees.length >= n) break;
        vues.push(id);
        if (typeLineMatches(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "", [effect.mot])) trouvees.push(id);
      }
      log(g, null, `${caster.name} révèle ${vues.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"}.`);
      for (const id of trouvees) poser(c, id, caster.id);
      shuffleLibrary(g, g.players[caster.id]!);
      break;
    }
    case "reanimerAvecMarqueurs": {
      const [id] = choisir(caster, 1, () => caster.zones.graveyard.filter((x) => typeLineMatches(currentTypeLine(g, g.cards[x]!), [effect.mot])), false, "quelle carte de ton cimetière remettre sur le champ de bataille");
      const n = Math.max(0, amountOf(effect.count));
      if (!id) break;
      poser(c, id, caster.id);
      // 614.1c : elle arrive avec ses marqueurs (posés avant tout déclencheur et toute action d'état).
      const x = g.cards[id];
      if (n > 0 && x?.zone === "battlefield") {
        addCounters(g, x, effect.kind, n);
        log(g, null, `${cardName(g, g.cards[id]!)} arrive avec ${plural(n, `marqueur ${effect.kind}`, `marqueurs ${effect.kind}`)}.`);
      }
      break;
    }
    case "marqueurPorteur": {
      const x = caster.ring?.bearer ? g.cards[caster.ring.bearer] : undefined;
      if (!x || x.zone !== "battlefield" || x.controllerId !== caster.id) break;
      const nom = cardName(g, x);
      if (addCounters(g, x, effect.kind, effect.count) > 0) log(g, null, `${nom} reçoit ${plural(effect.count, `marqueur ${effect.kind}`, `marqueurs ${effect.kind}`)}.`);
      break;
    }
    case "exilerCeSort":
      if (!ability && source.zone === "stack") editCard(g, source.instanceId).exileIfLeaves = true;
      break;
    case "changerDePlan":
      if (g.settings.planechase && g.planarDeck.length + g.plane.length > 0) planeswalk(g, caster);
      break;
    default:
      return false;
  }
  return true;
}

/** Nombre de sortes qui peuvent encore recevoir chacune un permanent différent, hors de ceux déjà pris. */
function plusGrandAppariement(sortes: CardInstanceId[][], pris: CardInstanceId[]): number {
  const [premiere, ...suite] = sortes;
  if (!premiere) return 0;
  const libres = premiere.filter((id) => !pris.includes(id));
  let best = plusGrandAppariement(suite, pris);
  for (const id of libres) {
    if (best === sortes.length) break;
    best = Math.max(best, 1 + plusGrandAppariement(suite, [...pris, id]));
  }
  return best;
}

/** Met une carte sur le champ de bataille sous le contrôle d'un joueur. */
function poser(c: EffectContext, id: CardInstanceId, playerId: PlayerId): void {
  const { g } = c;
  if (!g.cards[id]) return;
  moveCardTo(g, id, "battlefield", "top", { controllerId: playerId });
  c.noteObject(id);
  log(g, null, `${g.players[playerId]!.name} met ${cardName(g, g.cards[id]!)} sur le champ de bataille.`);
}
