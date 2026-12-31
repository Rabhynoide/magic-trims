import { joueurDeLEvenement } from "./joueur-evenement.js";
import { areTeammates } from "./modes.js";
import { matchesPermanent, permanentLabel, type Effect } from "./effects.js";
import { halve } from "./effects-match.js";
import { isCreature } from "./combat.js";
import { type PlayerState } from "./types.js";
import { NO_CREATURE_VOTE, NO_EXTRA_VOTE, VILLAIN_OPTIONS, WORD_OPTION, apnapRank, clashBottomKey, clashOpponentKey, clashResultKey, confirmKey, copyPerCreatureOptions, objetsDuVote, discardPlayerKey, sacrificeKey, sacrificeOrder, villainExtraTimes, villainFacingKey, villainFacingPlayers, villainKey, voteKey, voteOptionsFor, voteParticipants } from "./reducer-effets.js";
import { atBottomRoom, cardName, defendingPlayerOf, drawFirstCount, log, plural, ventureOptions } from "./reducer-divers.js";
import { addRevealed, announceReveal } from "./reducer-instances.js";
import { moveCardTo } from "./reducer-zones.js";
import { opponentsOf } from "./reducer-degats.js";
import { secretNumberKey } from "./reducer-permanents.js";
import { PROLIFERATE_PLAYER } from "./reducer-cibles.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : choix qui passent par les joueurs : aventure, anneau, défausses, noms, nombre secret, don, choix scélérat, vote, affrontement.
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixJoueurs(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, effects, targets, legal, controller } = c;
  // Vote (701.38) : chacun vote à son tour, en partant du contrôleur ; les votes sont publics.
  // S'aventurer (701.49) : choisir le donjon (s'il y en a plusieurs) ou la salle suivante (s'il y a un embranchement).
  if (effect.type === "venture") {
    if (card.choices?.[index]) return false;
    const options = ventureOptions(controller, effect.undercity);
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options.map((o) => `${WORD_OPTION}${o}`) };
      return false;
    }
    card.cardChoice = { index, options: options.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: controller.dungeon && !atBottomRoom(controller) ? `Choisis la salle suivante de ${controller.dungeon.name}` : "Choisis le donjon où entrer", kind: "venture" };
    return true;
  }
  // L'Anneau (701.54a) : le joueur choisit une créature qu'il contrôle comme porteur (il peut garder le même).
  if (effect.type === "ringTempts") {
    if (card.choices?.[index]) return false;
    const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: "L'Anneau te tente : choisis ton porteur de l'Anneau" };
    return true;
  }
  // « Target player discards a card » : chaque joueur concerné choisit dans sa main, dans l'ordre APNAP (101.4).
  if (effect.type === "discardPlayers") {
    if (card.choices?.[index] || effect.random) return false;
    const w = effect.who;
    const players =
      w === "you" ? [controller]
      : w === "opponents" ? opponentsOf(g, controller.id)
      : w === "all" ? g.turnOrder.map((id) => g.players[id]!)
      : w === "event" ? [g.players[joueurDeLEvenement(g, card, effects) ?? ""]].filter((p) => !!p)
      : typeof w === "object" && "target" in w && legal[w.target] && targets[w.target]?.kind === "player" ? [g.players[targets[w.target]!.id]!]
      // Sonic Shrieker : « they discard a card » : les effets d'avant ont eu lieu, la résolution en pause sait qui a été blessé (608.2c).
      : w === "dealtThisWay" ? (card.pause?.etat.playersDealt ?? []).map((id) => g.players[id]!)
      // Cabal Conditioning : « any number of target players each discard … ».
      : typeof w === "object" && "targetsFrom" in w ? sacrificeOrder(g, w, controller, undefined, targets, legal).map(({ player }) => player)
      // Archenemy : « each of your other opponents » (sauf le joueur ciblé).
      : typeof w === "object" && "opponentsExcept" in w ? opponentsOf(g, controller.id).filter((p) => !(targets[w.opponentsExcept]?.kind === "player" && p.id === targets[w.opponentsExcept]!.id))
      // Blightning (« That player or that planeswalker's controller discards »), Desecrated Earth (« Its controller »), The Haunt of Hightower (« defending player »).
      : w === "defending" || (typeof w === "object" && ("controllerOf" in w || "villain" in w)) ? sacrificeOrder(g, w, controller, undefined, targets, legal, card).map(({ player }) => player)
      : [];
    // Plaguecrafter : seuls ceux qui n'avaient rien à sacrifier (les choix de sacrifice sont déjà faits, rien n'est encore sacrifié).
    const sac = effect.ifCantSacrifice ? effects[index - 1] : undefined;
    const asked = players.filter((p) => p && !p.hasConceded && !(sac?.type === "sacrificeMany" && p.zones.battlefield.some((id) => matchesPermanent(g, g.cards[id]!, sac.filter, p.id)))).sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
    let waiting = false;
    for (const [seat, p] of asked.entries()) {
      const key = discardPlayerKey(index, seat);
      const count = effect.moitie ? halve(p.zones.hand.length, effect.moitie) : effect.downTo === undefined ? (effect.countAmount !== undefined ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, card)) : effect.count) : Math.max(0, p.zones.hand.length - effect.downTo);
      if (card.choices?.[key]) continue;
      if (count === 0) {
        card.choices = { ...(card.choices ?? {}), [key]: [] };
        continue;
      }
      // Pas plus de cartes en main que demandé : toute la main, sans choix.
      if (p.zones.hand.length <= count && !effect.orPermanent) {
        card.choices = { ...(card.choices ?? {}), [key]: [...p.zones.hand] };
        continue;
      }
      const options = effect.orPermanent ? [...p.zones.hand, ...p.zones.battlefield] : [...p.zones.hand];
      if (options.length <= count) {
        card.choices = { ...(card.choices ?? {}), [key]: options };
        continue;
      }
      card.cardChoice = { index: key, options, min: count, max: count, label: effect.exile ? `${p.name}, choisis ${plural(count, "carte")} de ta main${effect.orPermanent ? " ou un permanent que tu contrôles" : ""} à exiler` : `${p.name}, choisis ${plural(count, "carte")} de ta main à défausser`, playerId: p.id };
      waiting = true;
      break;
    }
    if (waiting) return true;
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  // Demonic Consultation : nommer une carte (608.2 ; les noms des cartes de la partie : un nom absent de la bibliothèque fait tout exiler, comme n'importe quel autre).
  if (effect.type === "namedRevealUntil" || effect.type === "nommerCarte") {
    if (card.choices?.[index]) return false;
    const names = [...new Set(Object.values(g.cardData).filter((d) => !d.id.startsWith("token:")).flatMap((d) => (d.faces?.length ? d.faces.map((f) => f.name) : [d.name])))].sort();
    card.cardChoice = { index, options: names.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis un nom de carte" };
    return true;
  }
  // Slaughter Games, Lost Legacy, Infinite Obliteration… : nommer une carte parmi celles de la partie, selon le filtre du texte (« nonland », « creature »…).
  if ((effect.type === "exileNamedAll" && "choose" in effect.name) || (effect.type === "interdire" && effect.nommer)) {
    if (card.choices?.[index]) return false;
    const kind = effect.type === "interdire" ? effect.nommer : (effect.name as { choose: string }).choose;
    const names = [...new Set(Object.values(g.cardData).filter((d) => {
      if (d.id.startsWith("token:")) return false;
      const tl = d.faces?.[0]?.typeLine ?? d.typeLine;
      if (kind === "tous") return true;
      if (kind === "creature") return /\bCreature\b/.test(tl);
      if (kind === "notBasicLand") return !/\bBasic\b.*\bLand\b/.test(tl);
      if (kind === "nonartifactNonland") return !/\bLand\b/.test(tl) && !/\bArtifact\b/.test(tl);
      return !/\bLand\b/.test(tl);
    }).map((d) => d.faces?.[0]?.name ?? d.name))].sort();
    card.cardChoice = { index, options: names.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis un nom de carte" };
    return true;
  }
  // Day of the Moon : nommer une carte de créature (les noms des cartes de créature de la partie ; un autre nom ne changerait rien).
  if (effect.type === "goadChosenName") {
    if (card.choices?.[index]) return false;
    const names = [...new Set(Object.values(g.cardData).filter((d) => !d.id.startsWith("token:") && /\bCreature\b/.test(d.faces?.[0]?.typeLine ?? d.typeLine)).map((d) => d.faces?.[0]?.name ?? d.name))].sort();
    if (names.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options: names.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis un nom de carte de créature" };
    return true;
  }
  // Feather : les X autres créatures que le sort de l'événement pourrait cibler (X payé avec le déclencheur).
  if (effect.type === "copyEventSpellPerCreature") {
    if (card.choices?.[index]) return false;
    const options = copyPerCreatureOptions(g, card);
    const n = Math.min(card.xValue ?? 0, options.length);
    if (n === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: n, max: n, label: `Choisis ${plural(n, "créature", "créatures")} : une copie du sort pour chacune`, playerId: controller.id };
    return true;
  }
  // Myr Battlesphere : les permanents à engager (X), choisis au début de la résolution ; aucun : rien n'est payé.
  if (effect.type === "tapUntappedX") {
    if (card.choices?.[index]) return false;
    const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: `Engager des permanents (${permanentLabel(effect.filter)}) : X = leur nombre ; aucun pour ne pas le faire`, playerId: controller.id };
    return true;
  }
  // Sevinne's Reclamation : « you may copy this spell » (seulement s'il a été lancé depuis un cimetière).
  if (effect.type === "copyThisSpell") {
    if (effect.who || card.choices?.[confirmKey(index)] || !effect.optional || card.ability || (effect.ifCastFromGraveyard && !card.castFromGraveyard)) return false;
    card.cardChoice = { index: confirmKey(index), options: [card.instanceId], min: 0, max: 1, label: `Copier ${cardName(g, card)}${effect.newTargets ? " (tu pourras choisir une nouvelle cible pour la copie)" : ""} ?`, confirm: true, playerId: controller.id };
    return true;
  }
  // Stalking Leonin : « secretly choose an opponent » (le choix n'est montré qu'à son contrôleur).
  if (effect.type === "chooseSecretOpponent") {
    const key = voteKey(index, 0);
    if (card.choices?.[key]) return false;
    const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
    card.secretVotes = true;
    if (foes.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [key]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
      return false;
    }
    card.cardChoice = { index: key, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis un adversaire en secret" };
    return true;
  }
  // The Toymaker's Trap : le nombre secret (caché aux autres joueurs, `viewFor`), l'adversaire qui devine, puis sa réponse.
  if (effect.type === "secretNumberGuess") {
    const trap = card.ability ? g.cards[card.ability.sourceId] : undefined;
    const left = Array.from({ length: effect.max }, (_, i) => i + 1).filter((n) => !(trap?.chosenNumbers ?? []).includes(n));
    const secret = secretNumberKey(index, 0);
    if (!card.choices?.[secret]) {
      if (left.length <= 1) card.choices = { ...(card.choices ?? {}), [secret]: left.map((n) => `${WORD_OPTION}${n}`) };
      else {
        card.cardChoice = { index: secret, options: left.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis en secret un nombre" };
        return true;
      }
    }
    if (card.choices![secret]!.length === 0) return false;
    const foeKey = secretNumberKey(index, 1);
    const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
    if (!card.choices?.[foeKey]) {
      if (foes.length <= 1) card.choices = { ...(card.choices ?? {}), [foeKey]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
      else {
        card.cardChoice = { index: foeKey, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis l'adversaire qui devine le nombre" };
        return true;
      }
    }
    const foe = card.choices![foeKey]![0]?.slice(PROLIFERATE_PLAYER.length);
    const guessKey = secretNumberKey(index, 2);
    if (foe && !card.choices?.[guessKey]) {
      card.cardChoice = { index: guessKey, options: Array.from({ length: effect.max }, (_, i) => `${WORD_OPTION}${i + 1}`), min: 1, max: 1, label: `Devine le nombre choisi en secret par ${controller.name}`, playerId: foe };
      return true;
    }
    return false;
  }
  // Vislor Turlough : l'adversaire qui en prend le contrôle (sans question s'il n'y en a qu'un).
  if (effect.type === "donateSelfGoaded") {
    if (card.choices?.[index]) return false;
    const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
    if (foes.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
      return false;
    }
    card.cardChoice = { index, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis l'adversaire qui en prend le contrôle" };
    return true;
  }
  // Midnight Crusader Shuttle : le contrôleur choisit une créature de chaque joueur concerné.
  if (effect.type === "takeControlChosen") {
    const eventPlayer = g.players[joueurDeLEvenement(g, card, effects) ?? ""];
    for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
      const key = sacrificeKey(index, seat);
      if (card.choices?.[key]) continue;
      const options = p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [key]: options };
        continue;
      }
      card.cardChoice = { index: key, options, min: 1, max: 1, label: `Choisis une créature de ${p.name} dont tu prends le contrôle jusqu'à la fin du tour` };
      return true;
    }
    return false;
  }
  // This Is How It Ends : chaque joueur concerné choisit une créature qu'il possède à mélanger dans sa bibliothèque.
  if (effect.type === "shuffleOwnCreature") {
    const eventPlayer = g.players[joueurDeLEvenement(g, card, effects) ?? ""];
    for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
      const key = sacrificeKey(index, seat);
      if (card.choices?.[key]) continue;
      // « another creature » : pas la créature ciblée par le sort (déjà mélangée à la résolution).
      const targeted = new Set(targets.flatMap((t, i) => (legal[i] && t.kind === "card" ? [t.id] : [])));
      const options = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => g.cards[id]!.ownerId === p.id && !targeted.has(id) && isCreature(g, g.cards[id]!));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [key]: options };
        continue;
      }
      card.cardChoice = { index: key, options, min: 1, max: 1, label: `${p.name}, choisis une créature que tu possèdes à mélanger dans ta bibliothèque`, playerId: p.id };
      return true;
    }
    return false;
  }
  // Choix scélérat (701.55) : chaque joueur concerné choisit une option, dans l'ordre APNAP (701.55d), autant de fois qu'il y fait face (701.55c).
  if (effect.type === "villainousChoice") {
    if (card.choices?.[index]) return false;
    if (!card.choices?.[villainFacingKey(index)]) {
      const facing = villainFacingPlayers(g, card, effect.facing, controller, targets, legal, index);
      if (facing === "wait") return true;
      card.choices = { ...(card.choices ?? {}), [villainFacingKey(index)]: facing.flatMap((p) => Array.from({ length: 1 + (effect.notVillainous ? 0 : villainExtraTimes(g, p.id)) }, () => p.id)) };
    }
    const facing = card.choices![villainFacingKey(index)]!;
    let waiting = false;
    for (const [seat, id] of facing.entries()) {
      const key = villainKey(index, seat);
      if (card.choices?.[key]) continue;
      const p = g.players[id];
      if (!p || p.hasConceded) {
        card.choices = { ...(card.choices ?? {}), [key]: [] };
        continue;
      }
      card.cardChoice = { index: key, options: VILLAIN_OPTIONS.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: effect.selfOrOthers ? `${p.name}, choix de ${cardName(g, card)} : toi seul (Option 1, « self ») ou les autres adversaires (Option 2, « others »)` : effect.notVillainous ? `${p.name}, choix de ${cardName(g, card)} : la première option du texte de la carte, ou la seconde (« If the player doesn't »)` : `${p.name}, choix scélérat de ${cardName(g, card)} : la première ou la seconde option du texte de la carte`, playerId: p.id };
      waiting = true;
      break;
    }
    if (waiting) return true;
    for (const [seat, id] of facing.entries()) {
      const said = card.choices?.[villainKey(index, seat)]?.[0];
      if (said) log(g, null, `${g.players[id]!.name} choisit ${said.slice(WORD_OPTION.length).toLowerCase()} du ${effect.notVillainous ? "choix" : "choix scélérat"} de ${cardName(g, card)}.`);
    }
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  if (effect.type === "vote") {
    if (card.choices?.[index]) return false;
    const voters = voteParticipants(g, controller.id, effect);
    for (const [seat, { joueur: p, extra, facultatif }] of voters.entries()) {
      const key = voteKey(index, seat);
      if (card.choices?.[key]) continue;
      // Les votes déjà exprimés sont publics (701.38) : l'interface en montre le décompte ; un vote secret ne montre rien avant la révélation.
      const votes = effect.secret
        ? []
        : voters.flatMap(({ joueur: v }, s) => {
            const said = card.choices?.[voteKey(index, s)]?.[0];
            return said ? [{ name: v.name, option: said.startsWith(WORD_OPTION) ? said.slice(WORD_OPTION.length) : said }] : [];
          });
      if (effect.secret) card.secretVotes = true;
      const vote = `vote${effect.secret ? " secret" : ""}${extra ? " supplémentaire" : ""}`;
      if (effect.objets) {
        const ids = objetsDuVote(g, effect.objets, controller.id);
        const rien = facultatif ? NO_EXTRA_VOTE : effect.objets.facultatif ? NO_CREATURE_VOTE : null;
        // 101.3 : aucun objet possible, pas de vote.
        if (ids.length === 0 && !effect.objets.facultatif) break;
        card.cardChoice = { index: key, options: [...ids, ...(rien ? [`${WORD_OPTION}${rien}`] : [])], min: 1, max: 1, label: `${p.name}, ${vote} : ${effect.objets.label}${effect.objets.facultatif ? " (ou aucune)" : ""}`, playerId: p.id, kind: "vote", votes };
        return true;
      }
      const options = voteOptionsFor(g, effect, p);
      card.cardChoice = { index: key, options: [...options, ...(facultatif ? [NO_EXTRA_VOTE] : [])].map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: `${p.name}, ${effect.voters === "opponents" ? "choix secret" : vote} : ${options.join(" ou ")}`, playerId: p.id, kind: "vote", votes };
      return true;
    }
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  if (effect.type === "clash") {
    if (card.choices?.[index]) return false;
    // Les effets qui précèdent et touchent la bibliothèque (Research the Deep : « Draw a card. Clash… ») ont lieu avant la révélation.
    const finish = (result: string[]) => {
      card.choices = { ...(card.choices ?? {}), [index]: [], [clashResultKey(index)]: result };
    };
    const contre = effect.avec ? defendingPlayerOf(g, card, controller.id) : undefined;
    const opps = opponentsOf(g, controller.id).filter((p) => !p.hasConceded && (!effect.avec || p.id === contre));
    const oppKey = clashOpponentKey(index);
    if (!card.choices?.[oppKey]) {
      if (opps.length === 0) {
        finish([]);
        return false;
      }
      if (opps.length > 1 || effect.optional) {
        card.cardChoice = {
          index: oppKey,
          options: opps.map((p) => `${PROLIFERATE_PLAYER}${p.id}`),
          min: effect.optional ? 0 : 1,
          max: 1,
          label: effect.optional ? "Tu peux affronter un adversaire : choisis-le (ou aucun)" : "Choisis l'adversaire à affronter",
        };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [oppKey]: [`${PROLIFERATE_PLAYER}${opps[0]!.id}`] };
    }
    const opp = g.players[card.choices![oppKey]![0]?.slice(PROLIFERATE_PLAYER.length) ?? ""];
    if (!opp) {
      finish([]); // « you may clash » : refusé
      return false;
    }
    const clashers = [controller, opp].sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
    if (!card.choices?.[clashResultKey(index)]) {
      const mv = (p: PlayerState) => {
        const top = p.zones.library[0];
        return top ? (g.cardData[g.cards[top]!.cardId]?.manaValue ?? 0) : -1;
      };
      for (const p of clashers) {
        const top = p.zones.library[0];
        if (top) addRevealed(g, g.cards[top]!, g.turnOrder);
        if (top) announceReveal(g, p.id, [top]);
        log(g, null, top ? `${p.name} révèle ${cardName(g, g.cards[top]!)} (valeur de mana ${mv(p)}).` : `${p.name} n'a pas de carte à révéler.`);
      }
      const won = mv(controller) > mv(opp);
      log(g, null, `${controller.name} ${won ? "gagne" : "ne gagne pas"} l'affrontement contre ${opp.name}.`);
      card.choices = { ...(card.choices ?? {}), [clashResultKey(index)]: [won ? "win" : "lose", opp.id, mv(opp) > mv(controller) ? "win" : "lose"] };
    }
    for (const [seat, p] of clashers.entries()) {
      const key = clashBottomKey(index, seat);
      if (card.choices?.[key]) continue;
      const top = p.zones.library[0];
      if (!top) {
        card.choices = { ...(card.choices ?? {}), [key]: [] };
        continue;
      }
      card.cardChoice = { index: key, options: [top], min: 0, max: 1, label: `Mettre ${cardName(g, g.cards[top]!)} au-dessous de ta bibliothèque ? (sinon elle reste dessus)`, playerId: p.id, confirm: true };
      return true;
    }
    // Toutes les réponses sont données : les cartes choisies vont dessous en même temps.
    for (const [seat, p] of clashers.entries()) {
      const top = p.zones.library[0];
      if (top && card.choices![clashBottomKey(index, seat)]!.includes(top)) {
        moveCardTo(g, top, "library", "bottom");
        log(g, null, `${p.name} met la carte révélée au-dessous de sa bibliothèque.`);
      }
    }
    card.choices = { ...card.choices, [index]: [] };
    return false;
  }
  return undefined;
}
