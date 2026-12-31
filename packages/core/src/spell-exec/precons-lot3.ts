import { addContinuousEffect, capacitesActiveesDeCarte, motsClesImprimes } from "../layers.js";
import { creatureStats, isCreature, objectInfo } from "../combat.js";
import type { Effect } from "../effects.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { askReplacementChoice } from "../replacement.js";
import { addRevealed, announceReveal } from "../reducer-instances.js";
import { addCounters, addDelayedAction, applySpellEffects, cardName, changeLife, creatureDamage, currentTypeLine, drawCards, grantAbilityText, grantKeywords, log, moveCardTo, opponentsOf, phaseOut, plural, untap } from "../reducer.js";
import { noterAttaque } from "../reducer-divers.js";
import { ajouterCombatDegage } from "../reducer-etapes.js";
import { shuffleInPlace } from "../rng.js";
import { attacheInterdite, cardTypeLine } from "../statics.js";
import { nomDansUnTexte } from "../text.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { attachByEffect, enchanter, peutEnchanter } from "./modifications.js";

const COMBAT = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"];
const PERMANENT = /\b(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)\b/;

/** Effets de `lecteurs/precons-lot3.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot3(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot3") return false;
  const { g, caster, source, ability, sourceName, targets, legal, state } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const porteur = ability?.sourceId ?? source.instanceId;
  /** La source, si elle est encore le même objet sur le champ de bataille (400.7). */
  const soi = (): CardInstance | undefined => (g.cards[porteur]?.zone === "battlefield" && (ability?.sourceMoves === undefined || ability.sourceMoves === (g.cards[porteur]!.moves ?? 0)) ? g.cards[porteur] : undefined);
  const creatures = (): CardInstance[] => c.allMatching({ types: ["creature"], notTypes: [] });
  const jusquauBout = { duration: { type: "endOfTurn" as const } };
  const pourToujours = { duration: { type: "forever" as const } };
  const oui = (p: PlayerState, question: string, conseil = "oui") => askReplacementChoice(p.id, `${sourceName} : ${question}`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], conseil) === "oui";
  const auHasard = <T,>(liste: T[]): T => liste[Math.floor(((g.rngState = (Math.imul(g.rngState, 1664525) + 1013904223) >>> 0) / 0x100000000) * liste.length)]!;
  /** `p` choisit autant de cartes qu'il veut parmi celles que `restantes` propose encore ; `conseil` : celle que le bot prend (aucune : il s'arrête). */
  const autantQuIlVeut = (p: PlayerState, question: string, restantes: (prises: CardInstanceId[]) => CardInstanceId[], conseil: (id: CardInstanceId) => boolean, secret = false): CardInstanceId[] => {
    const prises: CardInstanceId[] = [];
    for (;;) {
      const reste = restantes(prises).filter((id) => !prises.includes(id));
      if (reste.length === 0) return prises;
      const pick = askReplacementChoice(p.id, `${sourceName} : ${question}`, [{ id: "non", label: "Terminer" }, ...reste.map((id) => ({ id, cardId: id, label: nom(id) }))], reste.find(conseil) ?? "non", secret);
      if (pick === "non") return prises;
      prises.push(pick);
    }
  };
  const cartesVisees = (): CardInstance[] => targets.flatMap((t, i) => (legal[i] && t.kind === "card" && g.cards[t.id] ? [g.cards[t.id]!] : []));
  const attaquant = (): PlayerState | undefined => g.players[g.turn.activePlayerId];
  const estCarteDeCreature = (id: CardInstanceId) => /\bCreature\b/.test(cardTypeLine(g, g.cards[id]!));
  const dessousAuHasard = (ids: CardInstanceId[]) => {
    const melange = [...ids];
    g.rngState = shuffleInPlace(melange, g.rngState);
    for (const id of melange) moveCardTo(g, id, "library", "bottom");
  };
  /** Le dessus de la bibliothèque de `p` jusqu'à une carte de créature : les cartes vues, et celle trouvée. */
  const jusquaUneCreature = (p: PlayerState): { vues: CardInstanceId[]; trouvee?: CardInstanceId } => {
    const rang = p.zones.library.findIndex(estCarteDeCreature);
    const vues = p.zones.library.slice(0, rang < 0 ? p.zones.library.length : rang + 1);
    return { vues, ...(rang < 0 ? {} : { trouvee: vues.at(-1)! }) };
  };
  const reveler = (p: PlayerState, vues: CardInstanceId[]) => {
    if (vues.length === 0) return;
    for (const id of vues) addRevealed(g, g.cards[id]!, g.turnOrder);
    announceReveal(g, p.id, vues);
    log(g, null, `${p.name} révèle ${vues.map(nom).join(", ")}.`);
  };
  /** Assimiler une carte : sur le champ de bataille sous ton contrôle avec un marqueur +1/+1 ; créature-artefact Borg, sans ses autres types de créature. */
  const assimiler = (id: CardInstanceId) => {
    const avant = editCard(g, id);
    avant.enterExtraCounters = [...(avant.enterExtraCounters ?? []), { kind: "+1/+1", n: 1 }];
    const la = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
    if (la.zone !== "battlefield") return;
    addContinuousEffect(g, { layer: 4, ...pourToujours, affected: [la.instanceId], mod: { kind: "addCardTypes", types: ["Artifact", "Creature"] } });
    addContinuousEffect(g, { layer: 4, ...pourToujours, affected: [la.instanceId], mod: { kind: "addSubtypes", subtypes: ["Borg"], replaceCreatureTypes: true } });
    editCard(g, la.instanceId).assimilePar = { source: porteur, moves: ability?.sourceMoves ?? g.cards[porteur]?.moves ?? 0, objet: g.cards[la.instanceId]!.moves ?? 0 };
    log(g, null, `${caster.name} assimile ${nom(la.instanceId)} (${sourceName}).`);
  };

  switch (op.op) {
    case "exilerAvecMarqueur": {
      const convient = (id: CardInstanceId) => op.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(cardTypeLine(g, g.cards[id]!)));
      const ids = [...caster.zones.hand, ...caster.zones.graveyard].filter(convient);
      if (ids.length === 0) return true;
      const activable = (id: CardInstanceId) => capacitesActiveesDeCarte(g.cardData[g.cards[id]!.cardId]!, "~").length > 0;
      const conseil = ids.find((id) => g.cards[id]!.zone === "graveyard" && activable(id)) ?? ids.find(activable) ?? "non";
      const pick = askReplacementChoice(caster.id, `${sourceName} : quelle carte exiler avec un marqueur ${op.marqueur} ?`, [{ id: "non", label: "Aucune" }, ...ids.map((id) => ({ id, cardId: id, label: `${nom(id)} (${g.cards[id]!.zone === "hand" ? "main" : "cimetière"})` }))], conseil, true);
      if (pick === "non") return true;
      const exilee = moveCardTo(g, pick, "exile", "top");
      if (exilee.zone !== "exile") return true;
      addCounters(g, editCardOf(g, exilee), op.marqueur, 1);
      log(g, null, `${caster.name} exile ${nom(exilee.instanceId)} avec un marqueur ${op.marqueur}.`);
      return true;
    }
    case "marqueurEnExil": {
      const t = op.target !== undefined ? targets[op.target] : undefined;
      const id = op.target !== undefined ? (legal[op.target] && t?.kind === "card" ? t.id : undefined) : ability?.eventCardId;
      const k = id ? g.cards[id] : undefined;
      if (k?.zone === "exile") addCounters(g, editCardOf(g, k), op.marqueur, 1);
      return true;
    }
    case "retirerMarqueurEnExil": {
      const p = c.eventPlayer;
      if (!p) return true;
      const ids = Object.values(g.cards).filter((k) => k.zone === "exile" && k.ownerId === p.id && (k.counters[op.marqueur] ?? 0) > 0).map((k) => k.instanceId);
      if (ids.length === 0) return true;
      const pick = askReplacementChoice(caster.id, `${sourceName} : retirer un marqueur ${op.marqueur} de quelle carte ?`, [{ id: "non", label: "Aucune" }, ...ids.map((id) => ({ id, cardId: id, label: nom(id) }))], ids[0]!);
      if (pick === "non") return true;
      const k = editCard(g, pick);
      k.counters[op.marqueur] = (k.counters[op.marqueur] ?? 1) - 1;
      if (k.counters[op.marqueur]! <= 0) delete k.counters[op.marqueur];
      log(g, null, `${caster.name} retire un marqueur ${op.marqueur} de ${nom(pick)}.`);
      applySpellEffects(g, source, op.suite, [], []);
      return true;
    }
    case "transformerCreatures": {
      const p = c.player(op.target);
      const affected = p ? creatures().filter((k) => k.controllerId === p.id).map((k) => k.instanceId) : [];
      if (affected.length === 0) return true;
      addContinuousEffect(g, { layer: 4, ...jusquauBout, affected, mod: { kind: "addSubtypes", subtypes: [op.sousType], replaceCreatureTypes: true } });
      addContinuousEffect(g, { layer: 5, ...jusquauBout, affected, mod: { kind: "setColors", colors: [op.couleur] } });
      addContinuousEffect(g, { layer: 6, ...jusquauBout, affected, mod: { kind: "loseAllAbilities" } });
      addContinuousEffect(g, { layer: "7b", ...jusquauBout, affected, mod: { kind: "basePT", power: op.power, toughness: op.toughness } });
      log(g, null, `Les créatures de ${p!.name} deviennent des ${op.sousType} ${op.power}/${op.toughness} sans capacité jusqu'à la fin du tour.`);
      return true;
    }
    case "unSeulBloqueur": {
      if (!g.combat) return true;
      g.combat.unSeulBloqueur = [...new Set([...(g.combat.unSeulBloqueur ?? []), ...opponentsOf(g, caster.id).map((p) => p.id)])];
      log(g, null, `${sourceName} : chaque adversaire de ${caster.name} ne peut bloquer qu'avec une seule créature à ce combat.`);
      return true;
    }
    case "renvoyerFinDuCombat": {
      for (const id of new Set(Object.values(state.moves).flat().filter((m) => m.to === "battlefield").map((m) => m.cardId))) {
        if (g.cards[id]?.zone !== "battlefield") continue;
        (g.delayedTriggers ??= []).push({ text: "At end of combat, return it to its owner's hand.", sourceId: id, controllerId: caster.id, cardId: id, step: "endCombat", playerId: g.turn.activePlayerId, zone: "battlefield" });
        log(g, null, `${nom(id)} retournera dans la main de son propriétaire à la fin du combat.`);
      }
      return true;
    }
    case "echangerForces": {
      const a = soi();
      const b = legal[op.target] ? c.card(op.target) : undefined;
      // 701.12a : un échange a lieu en entier ou pas du tout.
      if (!a || !b || b.zone !== "battlefield" || !isCreature(g, a) || !isCreature(g, b)) return true;
      const [fa, fb] = [creatureStats(g, a).power, creatureStats(g, b).power];
      addContinuousEffect(g, { layer: "7b", duration: { type: "endOfCombat" }, affected: [a.instanceId], mod: { kind: "basePT", power: fb } });
      addContinuousEffect(g, { layer: "7b", duration: { type: "endOfCombat" }, affected: [b.instanceId], mod: { kind: "basePT", power: fa } });
      log(g, null, `Les forces de ${nom(a.instanceId)} et de ${nom(b.instanceId)} sont échangées jusqu'à la fin du combat.`);
      return true;
    }
    case "emprunterSansAttaquer": {
      const p = c.player(op.target);
      if (!p) return true;
      for (const k of creatures().filter((x) => x.controllerId === p.id)) editCard(g, k.instanceId).sacrificeInterdit = { turn: g.turn.number, par: caster.id };
      (g.interdictionsAttaque ??= []).push({ turn: g.turn.number, source: sourceName, attaquant: caster.id, joueur: p.id });
      log(g, null, `${caster.name} ne peut ni attaquer ${p.name}, ni sacrifier ces créatures ce tour-ci.`);
      return true;
    }
    case "finDuCombat": {
      // 724.2g : hors d'une phase de combat, rien ne se passe.
      if (!COMBAT.includes(g.turn.step)) return true;
      if (op.siVoulu && !oui(caster, "terminer la phase de combat ?")) return true;
      // 724.2a : les capacités déclenchées qui n'étaient pas encore sur la pile cessent d'exister ; le reste suit la résolution (`terminerLeCombat`).
      delete g.events;
      delete g.declencheursEnAttente;
      g.finDuCombat = true;
      return true;
    }
    case "combatApresPrincipale": {
      const faites = g.turn.principales ?? 0;
      const enPrincipale = g.turn.step === "main1" || g.turn.step === "main2";
      const phases: ("combat" | "main")[] = ["combat", "main"];
      if (faites > 2 || (faites === 2 && !enPrincipale)) {
        log(g, null, `${sourceName} : la deuxième phase principale est déjà passée.`);
        return true;
      }
      const ajout = { phases, source: porteur, controllerId: caster.id };
      if (faites === 2) ajouterCombatDegage(g, ajout);
      else (g.turn.apresDeuxiemePrincipale ??= []).push(ajout);
      log(g, null, "Après la deuxième phase principale de ce tour : une phase de combat puis une phase principale supplémentaires.");
      return true;
    }
    case "choisirDirection": {
      const k = soi();
      if (!k) return true;
      const pick = askReplacementChoice(caster.id, `${sourceName} : gauche ou droite ?`, [{ id: "left", label: "Gauche" }, { id: "right", label: "Droite" }], k.directionChoisie ?? "left");
      editCardOf(g, k).directionChoisie = pick === "right" ? "right" : "left";
      log(g, null, `${caster.name} choisit ${pick === "right" ? "la droite" : "la gauche"} (${sourceName}).`);
      return true;
    }
    case "jetonsContreChacun": {
      for (const p of c.whoOf("opponents")) {
        const deja = new Set(caster.zones.battlefield);
        c.makeTokens(op.token, [caster], op.n, false, { gainsHaste: {} });
        for (const id of caster.zones.battlefield) if (!deja.has(id)) (g.forcedPlayerAttacks ??= []).push({ creatureId: id, defender: p.id, turn: g.turn.number });
      }
      return true;
    }
    case "attaquesDuProchainTour": {
      const p = c.player(op.target);
      if (!p) return true;
      (g.attaquesDuProchainTour ??= []).push({ playerId: p.id, cree: g.turn.number });
      log(g, null, `Pendant le prochain tour de ${p.name}, chacune de ses créatures attaque si elle le peut.`);
      return true;
    }
    case "donnerActivees": {
      const k = legal[op.target] ? c.card(op.target) : undefined;
      const data = k ? g.cardData[k.cardId] : undefined;
      if (!k || !data) return true;
      for (const h of c.allMatching(op.filtre)) {
        const textes = capacitesActiveesDeCarte(data, g.cardData[h.cardId]?.name ?? "~", k.faceIndex);
        if (textes.length === 0) continue;
        for (const t of textes) grantAbilityText(g, h, t);
        const e = editCard(g, h.instanceId);
        const avant = e.manaPourCapacites?.turn === g.turn.number && e.manaPourCapacites.couleur === op.couleur ? e.manaPourCapacites.textes : [];
        e.manaPourCapacites = { turn: g.turn.number, couleur: op.couleur, textes: [...avant, ...textes.map((t) => t.trim())] };
        log(g, null, `${nom(h.instanceId)} gagne les capacités activées de ${nom(k.instanceId)} jusqu'à la fin du tour.`);
      }
      return true;
    }
    case "attaquerAuHasard": {
      const advs = opponentsOf(g, caster.id).filter((p) => !p.hasConceded);
      const k = soi();
      if (advs.length === 0) return true;
      const p = auHasard(advs);
      log(g, null, `${sourceName} : ${p.name} est choisi(e) au hasard.`);
      if (k) (g.forcedPlayerAttacks ??= []).push({ creatureId: k.instanceId, defender: p.id, turn: g.turn.number, combat: g.turn.combats ?? 0 });
      return true;
    }
    case "perteParTypesDuLot": {
      const ids = ability?.batch ?? (ability?.eventCardId ? [ability.eventCardId] : []);
      const types = new Set(ids.flatMap((id) => (g.cards[id] ? cardTypeLine(g, g.cards[id]!).split(/—|\/\//)[0]!.match(/\b(?:Artifact|Battle|Creature|Enchantment|Instant|Kindred|Land|Planeswalker|Sorcery)\b/g) ?? [] : [])));
      if (types.size > 0) for (const p of c.whoOf("opponents")) changeLife(g, p.id, -types.size);
      return true;
    }
    case "jetonPourLAttaquant": {
      const p = attaquant();
      const vise = c.eventPlayer;
      if (p && vise) c.makeTokens(op.token, [p], 1, true, { attacking: true, defender: vise.id });
      return true;
    }
    case "reanimerTotal": {
      const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
      const pool = caster.zones.graveyard.filter((id) => op.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(cardTypeLine(g, g.cards[id]!)))).sort((a, b) => mv(b) - mv(a));
      const prises = autantQuIlVeut(caster, `quelle carte ramener du cimetière (valeur de mana totale ${op.max} au plus) ?`, (deja) => pool.filter((id) => mv(id) + deja.reduce((n, x) => n + mv(x), 0) <= op.max), () => true);
      for (const id of prises) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (prises.length > 0) log(g, null, `${prises.map(nom).join(", ")} : ${prises.length > 1 ? "retours" : "retour"} sur le champ de bataille (${sourceName}).`);
      return true;
    }
    case "rechoisirAttaque": {
      const k = soi();
      const vise = k ? g.combat?.attackers[k.instanceId] : undefined;
      if (!k || !vise) return true;
      const choix = opponentsOf(g, k.controllerId).filter((p) => !p.hasConceded);
      const objet = g.combat?.attackTargets?.[k.instanceId];
      const pick = askReplacementChoice(caster.id, `${sourceName} : quel joueur attaque-t-elle maintenant ?`, [{ id: "non", label: objet ? `Ne rien changer (${nom(objet)})` : `Ne rien changer (${g.players[vise]!.name})` }, ...choix.filter((p) => p.id !== vise || objet).map((p) => ({ id: p.id, label: p.name }))], choix.find((p) => p.id !== caster.id)?.id ?? "non");
      if (pick === "non") return true;
      noterAttaque(g, k.instanceId, { id: pick, joueur: pick });
      log(g, caster.id, `${nom(k.instanceId)} attaque maintenant ${g.players[pick]!.name}.`);
      return true;
    }
    case "inverserCibles": {
      targets.forEach((t, i) => {
        if (legal[i] && t.kind === "card") applySpellEffects(g, source, [{ type: "switchPT", target: i }], targets, legal);
      });
      return true;
    }
    case "pariteSansBlocage": {
      const paire = (k: CardInstance) => objectInfo(g, k).manaValue % 2 === 0;
      const adverses = creatures().filter((k) => opponentsOf(g, caster.id).some((p) => p.id === k.controllerId) && !k.tapped);
      const conseil = adverses.filter(paire).length * 2 >= adverses.length ? "even" : "odd";
      const pick = askReplacementChoice(caster.id, `${sourceName} : pair ou impair ?`, [{ id: "odd", label: "Impair" }, { id: "even", label: "Pair (zéro compris)" }], conseil);
      (g.pariteSansBlocage ??= []).push({ turn: g.turn.number, paire: pick === "even" });
      log(g, null, `${caster.name} choisit ${pick === "even" ? "pair" : "impair"} : ces créatures ne peuvent pas bloquer ce tour-ci (${sourceName}).`);
      return true;
    }
    case "adaptationSelective": {
      const vues = caster.zones.library.slice(0, op.n);
      reveler(caster, vues);
      const choisies = new Set<CardInstanceId>();
      for (const mot of op.motsCles) {
        const ids = vues.filter((id) => motsClesImprimes(g.cardData[g.cards[id]!.cardId]).some((k) => k.toLowerCase() === mot));
        if (ids.length === 0) continue;
        choisies.add(ids.length === 1 ? ids[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte choisir pour « ${mot} » ?`, ids.map((id) => ({ id, cardId: id, label: nom(id) })), ids.find((id) => !choisies.has(id)) ?? ids[0]!));
      }
      const permanents = [...choisies].filter((id) => PERMANENT.test(cardTypeLine(g, g.cards[id]!)));
      const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
      const pose = permanents.length === 0 ? undefined : permanents.length === 1 ? permanents[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte mettre sur le champ de bataille ?`, permanents.map((id) => ({ id, cardId: id, label: nom(id) })), [...permanents].sort((a, b) => mv(b) - mv(a))[0]!);
      if (pose) moveCardTo(g, pose, "battlefield", "top", { controllerId: caster.id });
      for (const id of vues) if (id !== pose) moveCardTo(g, id, choisies.has(id) ? "hand" : "graveyard", "top");
      return true;
    }
    case "autreAttaquantePlusFaible": {
      const t = targets[op.target];
      const visee = t?.kind === "card" ? g.cards[t.id] : undefined;
      const force = visee?.zone === "battlefield" ? creatureStats(g, visee).power : c.statsAtStart[op.target]?.power;
      if (force === undefined || !g.combat) return true;
      const ids = Object.keys(g.combat.attackers).filter((id) => t?.kind === "card" && id !== t.id && g.cards[id]?.zone === "battlefield" && creatureStats(g, g.cards[id]!).power < force);
      if (ids.length === 0) return true;
      const pick = ids.length === 1 ? ids[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle autre créature attaquante gagne la capacité ?`, ids.map((id) => ({ id, cardId: id, label: nom(id) })), [...ids].sort((a, b) => creatureStats(g, g.cards[b]!).power - creatureStats(g, g.cards[a]!).power)[0]!);
      grantKeywords(g, g.cards[pick]!, [op.motCle]);
      return true;
    }
    case "horsPhaseAuChoix": {
      const ids = cartesVisees().filter((k) => k.zone === "battlefield").map((k) => k.instanceId);
      const prises = autantQuIlVeut(caster, "quelle créature mettre hors phase ?", () => ids, () => false);
      if (prises.length > 0) phaseOut(g, prises.map((id) => g.cards[id]!));
      return true;
    }
    case "confierCreature": {
      const p = c.player(op.joueur);
      const t = targets[op.carte];
      if (!p || !legal[op.carte] || t?.kind !== "card" || g.cards[t.id]?.zone !== "graveyard") return true;
      const la = moveCardTo(g, t.id, "battlefield", "top", { controllerId: p.id });
      if (la.zone !== "battlefield") return true;
      log(g, null, `${p.name} met ${nom(la.instanceId)} sur le champ de bataille sous son contrôle.`);
      addContinuousEffect(g, { layer: 6, ...pourToujours, affected: [la.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
      const k = editCard(g, la.instanceId);
      k.goadedBy = [...new Set([...(k.goadedBy ?? []), caster.id])];
      log(g, null, `${nom(la.instanceId)} est provoqué(e) par ${caster.name}.`);
      addDelayedAction(g, { action: "exile", cardIds: [la.instanceId], controllerId: caster.id, player: "any", sourceId: porteur });
      return true;
    }
    case "avecLAttaquant": {
      const p = attaquant();
      const duo = [caster, ...(p && p.id !== caster.id ? [p] : [])];
      for (const x of duo) drawCards(g, x, op.pioche);
      for (const x of duo) changeLife(g, x.id, -op.perte);
      return true;
    }
    case "donnerContreLanceur": {
      // Le lanceur est désigné par son nom dans la capacité donnée (lu par `triggers-lecture-conditions.ts`) : elle reste lisible sur la pile.
      const joueur = nomDansUnTexte(caster.name);
      const ids = c.allMatching(op.filtre).map((k) => k.instanceId);
      if (ids.length > 0) addContinuousEffect(g, { layer: 6, ...jusquauBout, affected: ids, mod: { kind: "ability", text: `When this permanent deals damage to player «${joueur}», ${op.texte}` } });
      log(g, null, `Jusqu'à la fin du tour, un permanent d'un adversaire qui blesse ${caster.name} sera sacrifié (${sourceName}).`);
      return true;
    }
    case "perteDuControleur": {
      const p = g.cards[porteur]?.controllerId ?? source.controllerId;
      changeLife(g, p, -op.n);
      return true;
    }
    case "animerTerrainsPoses": {
      if (!source.kicked) return true;
      const ids = [...new Set(Object.values(state.moves).flat().filter((m) => m.to === "battlefield").map((m) => m.cardId))].filter((id) => g.cards[id]?.zone === "battlefield");
      if (ids.length === 0) return true;
      for (const id of ids) untap(g, editCard(g, id));
      addContinuousEffect(g, { layer: 4, ...pourToujours, affected: ids, mod: { kind: "addCardTypes", types: ["Creature"] } });
      addContinuousEffect(g, { layer: 5, ...pourToujours, affected: ids, mod: { kind: "setColors", colors: [op.couleur] } });
      addContinuousEffect(g, { layer: 6, ...pourToujours, affected: ids, mod: { kind: "keywords", keywords: [op.motCle] } });
      addContinuousEffect(g, { layer: "7b", ...pourToujours, affected: ids, mod: { kind: "basePT", power: op.power, toughness: op.toughness } });
      log(g, null, `${ids.map(nom).join(" et ")} : ${plural(ids.length, "créature")} ${op.power}/${op.toughness}, toujours ${ids.length > 1 ? "des terrains" : "un terrain"}.`);
      return true;
    }
    case "forcesDifferentes": {
      const toutes = creatures();
      const force = (id: CardInstanceId) => creatureStats(g, g.cards[id]!).power;
      const prises = autantQuIlVeut(caster, "quelle créature ajouter (forces différentes) ?", (deja) => {
        const forces = new Set(deja.map(force));
        return toutes.map((k) => k.instanceId).filter((id) => !forces.has(force(id)));
      }, (id) => g.cards[id]!.controllerId === caster.id && force(id) > 0);
      if (prises.length > 0) addContinuousEffect(g, { layer: 6, ...jusquauBout, affected: prises, mod: { kind: "keywords", keywords: [op.motCle] } });
      return true;
    }
    case "protectionContreJoueur": {
      const t = targets[op.target];
      if (t?.kind !== "player" || !legal[op.target]) return true;
      const planeswalkers = caster.zones.battlefield.filter((id) => /\bPlaneswalker\b/.test(currentTypeLine(g, g.cards[id]!)));
      caster.untilNextTurn = { ...(caster.untilNextTurn ?? {}), protectionDe: [...(caster.untilNextTurn?.protectionDe ?? []), { joueur: t.id, planeswalkers }] };
      log(g, null, `${caster.name} et ses planeswalkers ont la protection contre ${g.players[t.id]!.name} jusqu'à son prochain tour.`);
      return true;
    }
    case "ripostes": {
      const k = soi();
      if (!k) return true;
      const coups = [...new Set(cartesVisees().filter((x) => x.zone === "battlefield" && isCreature(g, x)).map((x) => x.instanceId))].map((id) => ({ id, force: Math.max(0, creatureStats(g, g.cards[id]!).power) }));
      for (const { id, force } of coups) creatureDamage(g, g.cards[id]!, { kind: "card", id: k.instanceId }, force);
      return true;
    }
    case "interdireAttaque": {
      const p = c.eventPlayer;
      if (op.sousType && !p) return true;
      (g.interdictionsAttaque ??= []).push({
        turn: g.turn.number,
        source: sourceName,
        ...(op.ceCombat ? { combat: g.turn.combats ?? 0 } : {}),
        ...(op.sousType ? { attaquant: p!.id, permanents: { controleur: caster.id, sousType: op.sousType } } : {}),
      });
      log(g, null, op.sousType ? `${sourceName} : les créatures de ${p!.name} ne peuvent pas attaquer les ${op.sousType} de ${caster.name} ce tour-ci.` : `${sourceName} : les créatures ne peuvent pas attaquer à ce combat.`);
      return true;
    }
    case "mutationDuChaos": {
      const visees = cartesVisees().filter((k) => k.zone === "battlefield").map((k) => ({ id: k.instanceId, joueur: k.controllerId }));
      const exilees = visees.filter(({ id }) => moveCardTo(g, id, "exile", "top").zone === "exile");
      const ordre = (p: PlayerId) => c.whoOf("all").findIndex((x) => x.id === p);
      for (const { joueur } of exilees.sort((a, b) => ordre(a.joueur) - ordre(b.joueur))) {
        const p = g.players[joueur]!;
        const { vues, trouvee } = jusquaUneCreature(p);
        reveler(p, vues);
        if (trouvee) moveCardTo(g, trouvee, "battlefield", "top", { controllerId: p.id });
        dessousAuHasard(vues.filter((id) => id !== trouvee));
      }
      return true;
    }
    case "inverserOrdre": {
      g.turnOrder = [...g.turnOrder].reverse();
      if (g.ordreInverse) delete g.ordreInverse;
      else g.ordreInverse = true;
      log(g, null, `L'ordre du tour est inversé : ${g.turnOrder.filter((id) => !g.players[id]!.hasConceded).map((id) => g.players[id]!.name).join(", ")} (${sourceName}).`);
      return true;
    }
    case "assimilerCarte": {
      if (op.de === "exilee") {
        const ids = Object.values(g.cards).filter((k) => k.zone === "exile" && k.exiledWith === porteur && estCarteDeCreature(k.instanceId)).map((k) => k.instanceId);
        if (ids.length > 0) assimiler(ids.length === 1 ? ids[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte assimiler ?`, ids.map((id) => ({ id, cardId: id, label: nom(id) })), meilleure(ids)));
      } else if (op.de === "cibles") {
        for (const k of cartesVisees().filter((x) => x.zone === "graveyard")) assimiler(k.instanceId);
      } else if (op.de === "dessus") {
        const p = c.player(0);
        if (!p) return true;
        const { vues, trouvee } = jusquaUneCreature(p);
        const exilees = vues.map((id) => moveCardTo(g, id, "exile", "top").instanceId);
        if (exilees.length > 0) log(g, null, `${p.name} exile ${exilees.map(nom).join(", ")} du dessus de sa bibliothèque.`);
        if (trouvee && g.cards[trouvee]?.zone === "exile") assimiler(trouvee);
        dessousAuHasard(exilees.filter((id) => id !== trouvee && g.cards[id]?.zone === "exile"));
      } else {
        const parJoueur = c.whoOf("opponents").map((p) => ({ p, ...jusquaUneCreature(p) }));
        for (const { p, vues } of parJoueur) reveler(p, vues);
        const ids = parJoueur.flatMap((x) => x.trouvee ?? []);
        const pick = ids.length === 0 ? undefined : ids.length === 1 ? ids[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte assimiler ?`, ids.map((id) => ({ id, cardId: id, label: nom(id) })), meilleure(ids));
        if (pick) assimiler(pick);
        for (const { vues } of parJoueur) dessousAuHasard(vues.filter((id) => id !== pick));
      }
      return true;
    }
    case "attacherAuras": {
      const k = soi();
      if (!k) return true;
      const enJeu = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => /\bAura\b/.test(currentTypeLine(g, g.cards[id]!)) && g.cards[id]!.attachedTo !== k.instanceId && peutEnchanter(g, g.cards[id]!, k, g.cards[id]!.controllerId));
      const aMoi = (id: CardInstanceId) => g.cards[id]!.controllerId === caster.id;
      const deplacees = autantQuIlVeut(caster, `quelle Aura attacher à ${nom(k.instanceId)} ?`, () => enJeu, aMoi);
      const ailleurs = [...caster.zones.graveyard, ...caster.zones.hand].filter((id) => /\bAura\b/.test(cardTypeLine(g, g.cards[id]!)) && peutEnchanter(g, g.cards[id]!, k, caster.id) && !attacheInterdite(g, k, g.cards[id]!));
      const posees = autantQuIlVeut(caster, `quelle Aura mettre sur le champ de bataille attachée à ${nom(k.instanceId)} ?`, () => ailleurs, () => true, true);
      for (const id of deplacees) attachByEffect(g, g.cards[id]!, { kind: "card", card: g.cards[k.instanceId]! });
      for (const id of posees) {
        const la = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        if (la.zone === "battlefield") enchanter(g, la, g.cards[k.instanceId]!);
      }
      return true;
    }
    case "prochainePrincipale":
      (g.delayedTriggers ??= []).push({ text: `At the beginning of your precombat main phase, ${op.texte}`, sourceId: porteur, controllerId: caster.id, cardId: porteur, step: "main", playerId: g.turn.activePlayerId, ceTour: g.turn.number });
      return true;
    case "joueurAuHasard": {
      const p = auHasard(g.turnOrder.map((id) => g.players[id]!).filter((x) => !x.hasConceded));
      log(g, null, `${sourceName} : ${p.name} est choisi(e) au hasard.`);
      if (ability) ability.eventPlayerId = p.id;
      applySpellEffects(g, source, [{ type: "reflexive", effects: op.suite }], [], []);
      return true;
    }
  }

  function meilleure(ids: CardInstanceId[]): CardInstanceId {
    return [...ids].sort((a, b) => (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0))[0]!;
  }
}
