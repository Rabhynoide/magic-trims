import { matchesPermanent, permanentLabel, type Effect, typeLineMatches } from "./effects.js";
import { typeLineHasCreatureType } from "./statics.js";
import { creatureStats, isCreature } from "./combat.js";
import { type CardInstance, type CardInstanceId, type Zone } from "./types.js";
import { askBottomOrder, digPickKey, digSacrificeKey, digPickLabel, digPicksCount, digSeenKey, digTake, keepKey, noncreatureSpellTypes, restWhere, typeFr, viewLabel } from "./reducer-effets.js";
import { currentTypeLine } from "./reducer-mana.js";
import { cardName, plural } from "./reducer-divers.js";
import { addRevealed, announceReveal } from "./reducer-instances.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/** Cartes regardées en nombre lu sur la créature sacrifiée par le coût facultatif juste avant (« If you do »). */
const sacrificeAvant = (effect: Extract<Effect, { type: "digPicks" }>, effects: Effect[], index: number): boolean =>
  !!effect.ifPaid && typeof effect.countAmount === "object" && "q" in effect.countAmount && "sacrificed" in effect.countAmount.q && effects.slice(0, index).some((e) => e.type === "mayPayCost");

/** Les cartes que l'effet `i` de cette résolution, déjà appliqué, a mises dans la zone `to` (« from among the milled cards »). */
const deplacees = (card: CardInstance, i: number, to: Zone): CardInstanceId[] => (card.pause?.etat.moves[i] ?? []).filter((m) => m.to === to).map((m) => m.cardId);

/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : regarder le dessus de la bibliothèque, piocher parmi les cartes vues, peupler, renforcer, endurer, amasser, cacher.
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixBibliotheque(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, effects, targets, legal, controller } = c;
  // Risen Reef : un terrain du dessus peut aller sur le champ de bataille (sinon en main).
  if (effect.type === "topLandOrHand") {
    const top = controller.zones.library[0];
    const data = top ? g.cardData[g.cards[top]!.cardId] : undefined;
    if (!top) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    addRevealed(g, g.cards[top]!, [controller.id]);
    if (!typeLineMatches(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "", [effect.permanent ? "permanent" : "land"])) {
      if (card.choices?.[index]) return false;
      card.cardChoice = { index, options: [], min: 0, max: 0, shown: [top], label: `${data?.name ?? "La carte du dessus"} ne peut pas être mise sur le champ de bataille : ${effect.stays ? "elle reste sur ta bibliothèque" : "elle va dans ta main"}` };
      return true;
    }
    card.cardChoice = {
      index,
      options: [top],
      min: 0,
      max: 1,
      label: effect.permanent
        ? `Choisis ${data?.name ?? "la carte"} pour la mettre sur le champ de bataille (sinon elle va dans ta main)`
        : `Choisis ${data?.name ?? "le terrain"} pour le mettre sur le champ de bataille engagé (sinon il ${effect.stays ? "reste sur ta bibliothèque" : "va dans ta main"})`,
    };
    return true;
  }
  // Gathering Stone : la carte du dessus, si elle est du type choisi, peut aller en main ; sinon (ou si on la laisse) au cimetière.
  if (effect.type === "lookTopChosen") {
    if (card.choices?.[index]) return false;
    const topId = controller.zones.library[0];
    const top = topId ? g.cards[topId] : undefined;
    if (!top) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    addRevealed(g, top, [controller.id]);
    const chosen = card.chosenType ?? g.cards[card.ability?.sourceId ?? ""]?.chosenType;
    const data = g.cardData[top.cardId];
    const matches = effect.snow ? /\bSnow\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "") : !!chosen && typeLineHasCreatureType(currentTypeLine(g, top), data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "", chosen);
    const handKey = digPickKey(index, 0);
    const gyKey = digPickKey(index, 1);
    const name = cardName(g, top);
    if (matches && !card.choices?.[handKey]) {
      card.cardChoice = { index: handKey, options: [top.instanceId], min: 0, max: 1, shown: [top.instanceId], label: `Révéler ${name} et la mettre dans ta main ?`, confirm: true };
      return true;
    }
    const toHand = card.choices?.[handKey] ?? [];
    if (toHand.length === 0 && effect.mayGraveyard && !card.choices?.[gyKey]) {
      card.cardChoice = { index: gyKey, options: [top.instanceId], min: 0, max: 1, shown: [top.instanceId], label: `Mettre ${name} dans ton cimetière ?`, confirm: true };
      return true;
    }
    card.choices = { ...(card.choices ?? {}), [index]: [top.instanceId] };
    return false;
  }
  // Stock Up, Dihada −3 : les cartes à prendre parmi celles du dessus.
  if (effect.type === "digTop") {
    const looked = controller.zones.library.slice(0, digPicksCount(g, card, effect));
    for (const id of looked) addRevealed(g, g.cards[id]!, effect.reveal ? g.turnOrder : [controller.id]);
    if (effect.reveal) announceReveal(g, controller.id, looked);
    // Icon of Ancestry : seules les cartes de créature du type choisi par la source (la capacité garde le type de sa source).
    const chosen = effect.chosenCreatureType ? (card.chosenType ?? g.cards[card.ability?.sourceId ?? ""]?.chosenType) : undefined;
    const options = effect.chosenCreatureType
      ? looked.filter((id) => {
          const d = g.cardData[g.cards[id]!.cardId];
          return !!chosen && /\bCreature\b/.test(currentTypeLine(g, g.cards[id]!)) && typeLineHasCreatureType(currentTypeLine(g, g.cards[id]!), d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", chosen);
        })
      : effect.legendary ? looked.filter((id) => /\bLegendary\b/.test(currentTypeLine(g, g.cards[id]!)))
      : effect.snowPermanent ? looked.filter((id) => /\bSnow\b/.test(currentTypeLine(g, g.cards[id]!)) && /\b(?:Artifact|Creature|Enchantment|Land|Planeswalker|Battle)\b/.test(currentTypeLine(g, g.cards[id]!)))
      : looked;
    const take = digTake(g, controller, effect);
    const max = take === "any" ? options.length : Math.min(take, options.length);
    const min = take === "any" || effect.optional ? 0 : max;
    if (options.length === 0 && looked.length > 0) {
      card.cardChoice = { index, options: [], min: 0, max: 0, shown: looked, label: viewLabel(effect.legendary ? "légendaire" : effect.snowPermanent ? "permanent de neige" : "à prendre", effect.rest) };
      return true;
    }
    if (options.length === 0 || (min === options.length && max === options.length)) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      if (askBottomOrder(g, card, effect, index, controller)) return true;
      return false;
    }
    const what = effect.legendary ? "carte(s) légendaire(s)" : effect.snowPermanent ? "carte(s) de permanent de neige" : plural(max, "carte");
    const rest = restWhere(effect.rest);
    card.cardChoice = { index, options, min, max, shown: looked, label: take === "any" ? `Choisis les ${what} à mettre dans ta main (le reste va ${rest})` : `Choisis ${what} à mettre dans ta main (le reste va ${rest})` };
    return true;
  }
  // Hurkyl : cinq cartes révélées ; pour chaque type de sort non-créature lancé ce tour, une carte de ce type peut aller en main.
  if (effect.type === "revealPerType") {
    const looked = controller.zones.library.slice(0, effect.count);
    for (const id of looked) addRevealed(g, g.cards[id]!, g.turnOrder);
    announceReveal(g, controller.id, looked);
    const types = effect.allTypes ? ["artifact", "battle", "creature", "enchantment", "instant", "land", "planeswalker", "sorcery"] : noncreatureSpellTypes(controller, g.turn.number);
    const taken = new Set<CardInstanceId>();
    for (const [ti, type] of types.entries()) {
      const key = keepKey(index, ti);
      if (card.choices?.[key]) {
        for (const id of card.choices[key]!) taken.add(id);
        continue;
      }
      const options = looked.filter((id) => !taken.has(id) && typeLineMatches(currentTypeLine(g, g.cards[id]!), [type]));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [key]: [] };
        continue;
      }
      card.cardChoice = { index: key, options, min: 0, max: 1, shown: looked, label: `Tu peux mettre une carte de type ${typeFr(type)} (parmi les cartes révélées) dans ta main` };
      return true;
    }
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  // Expressive Iteration : une carte en main, puis une dessous ; la dernière est exilée.
  if (effect.type === "lookSplit") {
    const looked = controller.zones.library.slice(0, effect.count);
    for (const id of looked) addRevealed(g, g.cards[id]!, [controller.id]);
    const handKey = digPickKey(index, 0);
    const bottomKey = digPickKey(index, 1);
    const handPick = card.choices?.[handKey];
    if (!handPick) {
      if (looked.length <= 1) card.choices = { ...(card.choices ?? {}), [handKey]: looked };
      else {
        card.cardChoice = { index: handKey, options: looked, min: 1, max: 1, shown: looked, label: "Choisis la carte à mettre dans ta main" };
        return true;
      }
    }
    if (!card.choices?.[bottomKey]) {
      const left = looked.filter((id) => !(card.choices?.[handKey] ?? []).includes(id));
      if (left.length <= 1) card.choices = { ...(card.choices ?? {}), [bottomKey]: left.slice(0, 1) };
      else {
        card.cardChoice = { index: bottomKey, options: left, min: 1, max: 1, shown: looked, label: "Choisis la carte à mettre au-dessous de ta bibliothèque (l'autre est exilée)" };
        return true;
      }
    }
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  // Brudiclad : « you may choose a token you control » : choisi à la résolution, après les effets qui précèdent (le jeton créé juste avant compte).
  if (effect.type === "othersBecomeCopy" && effect.chosen) {
    if (card.choices?.[index]) return false;
    const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.chosen!, controller.id));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un permanent (${permanentLabel(effect.chosen)}) : chaque autre ${permanentLabel(effect.others ?? { types: ["creature"], notTypes: [] })} en devient une copie` };
    return true;
  }
  // Ingenious Smith, Wakanda Forever! : chaque prise est un choix facultatif d'une carte parmi celles du dessus.
  if (effect.type === "digPicks") {
    // Wilfred Mott : « put a time counter on ~. Then look at the top X cards … » : le marqueur est posé avant de regarder.
    // Industrial Advancement : « you may sacrifice a creature. If you do, look at the top X cards …, where X is that creature's mana value » : le sacrifice
    // d'abord (608.2c), puis les cartes regardées ; rien si aucun sacrifice.
    if (sacrificeAvant(effect, effects, index)) {
      if (!card.ability?.sacrificedStats) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
    }
    const looked = controller.zones.library.slice(0, digPicksCount(g, card, effect));
    for (const id of looked) addRevealed(g, g.cards[id]!, effect.reveal ? g.turnOrder : [controller.id]);
    // Birthing Ritual : les cartes regardées, puis le sacrifice facultatif ; la valeur de mana permise en dépend.
    let mvMax: number | undefined;
    if (effect.sacrifice) {
      const mv = (id: string) => (g.cards[id]!.faceDown ? 0 : (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0));
      const cle = digSacrificeKey(index);
      if (!card.choices?.[cle]) {
        const candidates = looked.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.picks[0]!.types));
        // Une amélioration : une carte de valeur de mana supérieure à celle de la créature, dans la limite.
        const utile = (id: string) => candidates.some((c2) => mv(c2) > mv(id) && mv(c2) <= mv(id) + effect.sacrifice!.mvPlus);
        const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.sacrifice!.filter, controller.id)).sort((a, b) => Number(utile(b)) - Number(utile(a)) || mv(a) - mv(b));
        if (options.length === 0) card.choices = { ...(card.choices ?? {}), [cle]: [] };
        else {
          card.cardChoice = { index: cle, options, shown: looked, min: 0, max: 1, ...(utile(options[0]!) ? {} : { botRien: true }), label: `${cardName(g, card)} : tu peux sacrifier une créature (les cartes en grisé sont celles regardées)` };
          return true;
        }
      }
      const sacrifiee = card.choices![cle]![0];
      // Sans sacrifice, rien n'est pris : aucune valeur de mana n'est permise.
      mvMax = sacrifiee ? mv(sacrifiee) + effect.sacrifice.mvPlus : -1;
    }
    let asked = false;
    const seenKey = digSeenKey(index);
    // Les cartes ont déjà été montrées avec le choix du sacrifice : pas de seconde fenêtre.
    if (effect.sacrifice) card.choices = { ...(card.choices ?? {}), [seenKey]: [] };
    for (const [k, pick] of effect.picks.entries()) {
      const key = digPickKey(index, k);
      if (card.choices?.[key]) continue;
      const taken = effect.picks.slice(0, k).flatMap((_, j) => card.choices?.[digPickKey(index, j)] ?? []);
      const options = looked.filter((id) => !taken.includes(id) && (pick.to === "cast" ? !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)) : typeLineMatches(currentTypeLine(g, g.cards[id]!), pick.types)) && (pick.maxMv === undefined || (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) <= pick.maxMv) && (!pick.subtype || typeLineHasCreatureType(currentTypeLine(g, g.cards[id]!), g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", pick.subtype)) && (!pick.subtypes || pick.subtypes.some((sub) => typeLineHasCreatureType(currentTypeLine(g, g.cards[id]!), g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", sub))) && (!pick.anyOf || pick.anyOf.some((e) => (/^[A-Z]/.test(e) ? typeLineHasCreatureType(currentTypeLine(g, g.cards[id]!), g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", e) : typeLineMatches(currentTypeLine(g, g.cards[id]!), [e])))) && (!pick.colorless || (g.cardData[g.cards[id]!.cardId]?.colors ?? []).length === 0) && (pick.minPower === undefined || parseInt(g.cardData[g.cards[id]!.cardId]?.power ?? "0", 10) >= pick.minPower) && (mvMax === undefined || (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) <= mvMax));
      if (mvMax !== undefined) options.sort((a, b) => (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0));
      if (options.length === 0 || pick.all) {
        card.choices = { ...(card.choices ?? {}), [key]: pick.all ? options : [] };
        continue;
      }
      card.choices = { ...(card.choices ?? {}), [seenKey]: [] };
      card.cardChoice = { index: key, options, min: 0, max: pick.any ? options.length : 1, shown: looked, label: digPickLabel(pick, effect.rest) };
      asked = true;
      break;
    }
    if (asked) return true;
    // Aucune carte à prendre : on montre quand même les cartes regardées.
    if (looked.length > 0 && !card.choices?.[seenKey] && effect.picks.every((_, j) => (card.choices?.[digPickKey(index, j)] ?? []).length === 0)) {
      card.cardChoice = { index: seenKey, options: [], min: 0, max: 0, shown: looked, label: viewLabel("", effect.rest) };
      return true;
    }
    card.choices = { ...(card.choices ?? {}), [index]: effect.picks.flatMap((_, j) => card.choices?.[digPickKey(index, j)] ?? []) };
    if (askBottomOrder(g, card, effect, index, controller)) return true;
    return false;
  }
  // Roots of Wisdom : une carte du cimetière d'un des types demandés.
  if (effect.type === "returnChoose") {
    const options = controller.zones.graveyard.filter((id) => {
      const data = g.cardData[g.cards[id]!.cardId];
      const line = data?.typeLine ?? "";
      if (effect.maxMv !== undefined && (data?.manaValue ?? 0) > effect.maxMv) return false;
      return effect.kinds.length === 0 || effect.kinds.some((k) => (k.type ? typeLineMatches(line, [k.type]) : typeLineHasCreatureType(line, data?.oracleText ?? "", k.subtype!)));
    });
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    for (const id of options) addRevealed(g, g.cards[id]!, g.turnOrder);
    if (effect.any) {
      card.cardChoice = { index, options, min: 0, max: options.length, label: `Choisis autant de cartes que tu veux, deux à deux de ${effect.any === "names" ? "noms" : "valeurs de mana"} différent${effect.any === "names" ? "s" : "es"}`, ...(effect.any === "names" ? { differentNames: true } : { differentManaValues: true }) };
      return true;
    }
    card.cardChoice = { index, options, min: effect.optional ? 0 : 1, max: 1, label: `${effect.optional ? "Tu peux choisir" : "Choisis"} la carte (${effect.kinds.map((k) => (k.type ? typeFr(k.type) : k.subtype)).join(" ou ")}${effect.maxMv !== undefined ? `, valeur de mana ${effect.maxMv} ou moins` : ""}) à ${effect.to === "battlefield" ? "mettre sur le champ de bataille" : "reprendre en main"}` };
    return true;
  }
  // T'Chaka : les cartes meulées par l'effet précédent ; une du bon type peut revenir en main.
  // Aminatou's Augury : un terrain parmi les cartes que l'effet précédent a exilées du dessus de la bibliothèque.
  if (effect.type === "putExiledLand") {
    // Oblivion Sower : les cartes exilées de la bibliothèque du joueur visé (« that player owns »).
    const top = deplacees(card, index - 1, "exile").filter((id) => g.cards[id]?.zone === "exile");
    const options = top.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: effect.any ? options.length : 1, shown: top, label: `Tu peux choisir une carte (${effect.types.map(typeFr).join(" ou ")}) parmi celles exilées, à mettre sur le champ de bataille` };
    return true;
  }
  // King Narfi's Betrayal : après « Each player mills four cards », au plus une carte du type demandé par cimetière (une fois les cartes meulées).
  if (effect.type === "exileFromEachGraveyardChoose") {
    const options: CardInstanceId[] = [];
    for (const pid of g.turnOrder) {
      const p = g.players[pid]!;
      if (p.hasConceded) continue;
      options.push(...p.zones.graveyard.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types)));
    }
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    const owners = new Set(options.map((id) => g.cards[id]!.ownerId));
    card.cardChoice = { index, options, min: effect.toutes ? owners.size : 0, max: owners.size, perPlayer: true, label: `${effect.toutes ? "Exile" : "Tu peux exiler"} une carte (${effect.types.map(typeFr).join(" ou ")}) de chaque cimetière (cartes meulées comprises)` };
    return true;
  }
  // Shadow Kin : après « Each player mills three cards », au plus une carte du type demandé parmi les cartes meulées.
  if (effect.type === "exileMilledBecomeCopy") {
    const options = deplacees(card, index - 1, "graveyard").filter((id) => g.cards[id]?.zone === "graveyard" && typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux exiler une carte (${effect.types.map(typeFr).join(" ou ")}) parmi celles meulées : ta créature en deviendra une copie` };
    return true;
  }
  if (effect.type === "takeMilled") {
    const milled = deplacees(card, index - 1, "graveyard").filter((id) => g.cards[id]?.zone === "graveyard" && (effect.fromAll || g.cards[id]!.ownerId === controller.id));
    const options = milled.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    const max = Math.min(options.length, effect.max ?? 1);
    if (effect.fromAll) {
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis une carte (${effect.types.map(typeFr).join(" ou ")}) parmi celles meulées, à mettre sur le champ de bataille sous ton contrôle` };
      return true;
    }
    card.cardChoice = { index, options, min: 0, max, label: `Tu peux choisir ${max > 1 ? `jusqu'à ${max} cartes` : "une carte"} (${effect.types.map(typeFr).join(" ou ")}) parmi celles meulées à ${effect.to === "battlefield" ? "mettre sur le champ de bataille" : "remettre dans ta main"}` };
    return true;
  }
  // Peupler (701.30) : le jeton de créature à copier.
  if (effect.type === "populate") {
    const options = controller.zones.battlefield.filter((id) => g.cards[id]!.isToken && isCreature(g, g.cards[id]!));
    if (options.length < 2) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis le jeton de créature à copier (peupler)" };
    return true;
  }
  // Renforcer (701.39) : en cas d'égalité d'endurance, le joueur choisit la créature.
  if (effect.type === "bolster") {
    const creatures = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
    const least = Math.min(...creatures.map((id) => creatureStats(g, g.cards[id]!).toughness));
    const options = creatures.filter((id) => creatureStats(g, g.cards[id]!).toughness === least);
    if (options.length < 2) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis la créature d'endurance la plus faible qui reçoit les marqueurs (renforcer)` };
    return true;
  }
  // Endurer (701.63) : marqueurs sur le permanent (s'il est encore là) ou jeton Esprit.
  if (effect.type === "endure") {
    const on = effect.on === "self" ? (card.ability ? g.cards[card.ability.sourceId] : card) : card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    if (!on || on.zone !== "battlefield") {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options: [on.instanceId], min: 0, max: 1, label: `Mettre les marqueurs +1/+1 sur ${cardName(g, on)} ? (sinon, un jeton Esprit blanc)`, confirm: true };
    return true;
  }
  // Amass : s'il y a plusieurs Armées, on choisit laquelle reçoit les marqueurs.
  if (effect.type === "amass" && effect.who === undefined) {
    const armies = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!) && /\bArmy\b/.test(currentTypeLine(g, g.cards[id]!)));
    if (armies.length < 2) {
      card.choices = { ...(card.choices ?? {}), [index]: armies };
      return false;
    }
    card.cardChoice = { index, options: armies, min: 1, max: 1, label: "Choisis l'Armée qui reçoit les marqueurs +1/+1 (amass)" };
    return true;
  }
  // Hideaway (702.75a) : parmi les N cartes du dessus, on en choisit une à exiler face cachée.
  if (effect.type === "hideaway") {
    const options = controller.zones.library.slice(0, effect.count);
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    for (const id of options) addRevealed(g, g.cards[id]!, [controller.id]);
    card.cardChoice = { index, options, min: 1, max: 1, label: `Hideaway ${effect.count} : choisis la carte à exiler face cachée (les autres vont dessous dans un ordre aléatoire)` };
    return true;
  }
  // Cream of the Crop : une des X cartes du dessus reste dessus.
  if (effect.type === "lookTopKeepOne") {
    const entered = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    const x = entered && entered.zone === "battlefield" ? Math.max(0, creatureStats(g, entered).power) : 0;
    const options = controller.zones.library.slice(0, x);
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    for (const id of options) addRevealed(g, g.cards[id]!, [controller.id]);
    card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la carte à garder sur le dessus de ta bibliothèque (les autres vont dessous)" };
    return true;
  }
  return undefined;
}
