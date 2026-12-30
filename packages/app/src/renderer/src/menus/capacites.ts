import { type CardView, type GameView, type VisibleCardView } from "@magic-trims/core";
import { ciblesDeLActivateur, filtreASacrifier, libelleEnsemble, filtreCimetiereX, counterLabel, coutEnX, hasX, abilitiesWithLayers, formatMana, stateFromView, commanderColors, graveyardLabel, matchesPermanent, permanentLabel, type PermanentFilter, type ActivationCost, type GameAction, type ManaType } from "@magic-trims/core";
import { cardData, cardName, translateOracleLine } from "../cards";
import { ui, type MenuItem } from "../ui-store";
import { DISCARD_TYPES_FR, act, chooseCrew, chooseMaitriseEau, chooseSacrifice, COLOR_CHOICES, costLabel, extraCostSpec } from "./commun";
import { emplacementsVue } from "./carte";
import { chooseManaSources } from "./jouer";

/** Le plus grand X que le coût permet (objets, PV ou marqueurs disponibles) ; `undefined` si seul le mana le borne (le moteur refusera un X trop grand). */
function maximumX(view: GameView, card: VisibleCardView, cost: ActivationCost): number | undefined {
  const me = view.players[view.viewerId];
  if (!me) return undefined;
  const state = stateFromView(view);
  const mine = me.zones.battlefield.filter((c): c is VisibleCardView => !c.hidden && !!c.instanceId && !!state.cards[c.instanceId]);
  const count = (filter: PermanentFilter, withSource: boolean) => mine.filter((c) => (withSource || c.instanceId !== card.instanceId) && matchesPermanent(state, state.cards[c.instanceId]!, filter, view.viewerId)).length;
  const limits: number[] = [];
  if (cost.sacrificeX && cost.sacrifice) limits.push(count(cost.sacrifice, !cost.sacrificeOther && !cost.sacrificeSelf));
  if (cost.tapOthers?.countX) limits.push(count(cost.tapOthers.filter, !cost.tap));
  if (cost.exileFromGraveyard?.countX) limits.push(me.zones.graveyard.length);
  if (cost.discardX || cost.revealCards) limits.push(me.zones.hand.length);
  if (cost.discardMvX) limits.push(Math.max(0, ...me.zones.hand.map((c) => (c.hidden ? 0 : (state.cardData[c.cardId]?.manaValue ?? 0)))));
  if (cost.lifeX) limits.push(Math.max(0, me.life));
  if (cost.energyX) limits.push(me.counters.energy ?? 0);
  if (cost.removeCounter?.any) limits.push(card.counters[cost.removeCounter.kind] ?? 0);
  if (cost.removeCountersAmong?.countX) {
    const { filter, kind, kinds, other, single, soi } = cost.removeCountersAmong;
    const each = mine.filter((c) => (!soi || c.instanceId === card.instanceId) && !(other && c.instanceId === card.instanceId) && matchesPermanent(state, state.cards[c.instanceId]!, filter, view.viewerId)).map((c) => Object.entries(c.counters ?? {}).reduce((n, [k, v]) => n + ((!kind || k === kind) && (!kinds || kinds.includes(k)) ? v : 0), 0));
    limits.push(single ? Math.max(0, ...each) : each.reduce((a, b) => a + b, 0));
  }
  return limits.length > 0 ? Math.min(...limits) : undefined;
}

/**
 * « Activer » : une entrée par capacité activée que le moteur sait payer (de
 * mes permanents, ou de mes cartes au cimetière pour celles qui s'y activent).
 */
export function abilityItems(view: GameView, card: CardView): MenuItem[] {
  const id = card.instanceId;
  if (!id || card.hidden || card.faceDown) return [];
  const data = cardData(view, card);
  if (!data) return [];
  const faceIndex = (card as VisibleCardView).faceIndex ?? 0;
  const name = cardName(view, card);
  const items: MenuItem[] = [];
  abilitiesWithLayers(data, faceIndex, (card as VisibleCardView).layered).activated.forEach((ability, index) => {
    const mine =
      ability.zone === "battlefield"
        ? (card.zone === "battlefield" && (ability.onlyOpponents ? card.controllerId !== view.viewerId : card.controllerId === view.viewerId || !!ability.anyPlayer)) || (!!ability.aussiCimetiere && card.zone === "graveyard" && card.ownerId === view.viewerId)
        : (card.zone === ability.zone || (ability.commandZone && card.zone === "command")) && card.ownerId === view.viewerId;
    if (!mine) return;
    const effect = translateOracleLine(data, faceIndex, ability.text);
    const short = effect.slice(effect.indexOf(":") + 1).trim();
    const cost = costLabel(ability.cost);
    const label = ability.cost.crew !== undefined
      ? ability.cost.station
        ? "Station (engager une créature)"
        : ability.effects.effects[0]?.type === "saddled"
        ? `Seller ${ability.cost.crew}`
        : `Équipage ${ability.cost.crew} (piloter)`
      : ability.equip
      ? `Équiper${ability.effects.targets[0]?.permanent?.anySubtype || ability.effects.targets[0]?.permanent?.subtype || ability.effects.targets[0]?.permanent?.legendary ? ` (${ability.effects.targets[0]!.label.replace(/ que tu contrôles$/, "")})` : ""} ${ability.cost.mana || "{0}"}`
      : `Activer (${cost}) : ${short.length > 60 ? `${short.slice(0, 57)}…` : short}${ability.anyPlayer && card.controllerId !== view.viewerId ? " (capacité activable par tous)" : ""}`;
    const activate = async (color?: ManaType) => {
      // « {X}, {T}: … », « Tap X untapped Knights you control » : X est annoncé d'abord (107.3a, 602.2b), puis les objets du coût.
      let x: number | undefined;
      if ((hasX(ability.cost.mana) && ability.cost.xDe === undefined) || coutEnX(ability.cost)) {
        const min = ability.cost.xMin ?? 0;
        const max = maximumX(view, card as VisibleCardView, ability.cost);
        const n = await ui.askNumber(`${name} : valeur de X (${max === undefined ? `au moins ${min}` : `de ${min} à ${max}`}) ?`, ability.cost.removeCounter?.any ? max : Math.min(1, max ?? 1), min, max);
        if (n === null || (max !== undefined && n > max)) return;
        x = n;
      }
      let sacrifice: string | undefined;
      const sacrifices: string[] = [];
      if (ability.cost.sacrifice) {
        const etat = stateFromView(view);
        const permanent = etat.cards[id] ? filtreASacrifier(etat, etat.cards[id]!, ability.cost, view.viewerId)! : ability.cost.sacrifice;
        const verb = ability.cost.sacrificeReturn ? "renvoyer en main" : ability.cost.sacrificeExile ? "exiler" : "sacrifier";
        // Metalwork Colossus : « Sacrifice two artifacts », choisis d'un coup.
        const count = ability.cost.sacrificeX ? x ?? 0 : ability.cost.sacrificeCount ?? 1;
        const chosen = ability.cost.sacrificeAny ? await ui.chooseCards(name, id, { label: `${permanentLabel(ability.cost.sacrifice)} à ${verb} (${ability.cost.sacrificeMax ? `de un à ${ability.cost.sacrificeMax}` : "au moins un"})`, permanent, choice: true }, 1, ability.cost.sacrificeMax ?? 99) : count > 1 || ability.cost.sacrificeX ? await ui.chooseCards(name, id, { label: `${permanentLabel(ability.cost.sacrifice)} à ${verb}${ability.cost.sacrificeEnsemble ? ` (${libelleEnsemble(ability.cost.sacrificeEnsemble)})` : ""}`, permanent, choice: true }, count, count) : await chooseSacrifice(name, id, permanent, verb).then((c) => (c ? [c] : null));
        if (!chosen) return;
        sacrifice = chosen[0];
        sacrifices.push(...chosen.slice(1));
      }
      // Kethis : les cartes du cimetière à exiler, cochées dans une seule fenêtre.
      let exile: string[] | undefined;
      if (ability.cost.exileFromGraveyard) {
        const { countX } = ability.cost.exileFromGraveyard;
        const filter = filtreCimetiereX(ability.cost.exileFromGraveyard.filter, x ?? 0);
        const count = countX ? x ?? 0 : ability.cost.exileFromGraveyard.count;
        const chosen = await ui.chooseCards(name, id, { label: `${graveyardLabel(filter)} à exiler`, graveyard: filter, choice: true }, count, count);
        if (!chosen) return;
        exile = chosen;
      }
      // Void Attendant : une carte d'un adversaire en exil, à mettre dans son cimetière.
      if (ability.cost.exileToGraveyard) {
        const chosen = await ui.chooseCards(name, id, { label: "carte d'un adversaire en exil", exiledOfOpponent: true, choice: true }, 1, 1);
        if (!chosen) return;
        exile = chosen;
      }
      // Shelob : une carte exilée avec la source, à mettre dans le cimetière de son propriétaire.
      if (ability.cost.lieeAuCimetiere) {
        const { types } = ability.cost.lieeAuCimetiere;
        const chosen = await ui.chooseCards(name, id, { label: types.includes("creature") ? "carte de créature exilée avec cette source" : "carte exilée avec cette source", exiledWithSource: { faceCachee: true, ...(types.length > 0 ? { types } : {}) }, choice: true }, 1, 1);
        if (!chosen) return;
        exile = chosen;
      }
      // Fabrication : les matériaux, parmi mes autres permanents et les cartes de mon cimetière.
      if (ability.cost.craft) {
        const need = ability.cost.craft;
        const me = view.players[view.viewerId]!;
        const fits = (c: CardView) => {
          if (c.hidden || !c.instanceId || c.instanceId === id) return false;
          const d = view.cardData[c.cardId];
          const typeLine = (c.zone === "battlefield" ? c.layered?.typeLine : undefined) ?? d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
          const [types, subs] = typeLine.split("—");
          return need.subtype ? new RegExp(`\\b${need.subtype}\\b`).test(subs ?? "") : need.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(types ?? ""));
        };
        const options = [...me.zones.battlefield, ...me.zones.graveyard].filter(fits) as VisibleCardView[];
        const labels = options.map((c) => `${cardName(view, c)} (${c.zone === "battlefield" ? "champ de bataille" : "cimetière"})`);
        const picked = await ui.chooseModes(`Fabriquer ${name} : ${need.label} à exiler`, labels, need.count, need.exact ? need.count : options.length);
        if (!picked) return;
        exile = picked.map((i) => options[i]!.instanceId);
      }
      // Trading Post : les cartes de la main à défausser.
      let discard: string[] | undefined;
      if (ability.cost.discardCards && !ability.cost.discardRandom) {
        const n = ability.cost.discardCards;
        const chosen = await ui.chooseCards(name, id, { label: `carte${ability.cost.discardSubtype ? ` ${ability.cost.discardSubtype}` : ability.cost.discardType ? ` ${DISCARD_TYPES_FR[ability.cost.discardType] ?? ability.cost.discardType}` : ability.cost.discardFilter ? ` ${permanentLabel(ability.cost.discardFilter)}` : ability.cost.discardSameName ? ` nommée ${name}` : ""}${ability.cost.discardEnsemble ? ` ${libelleEnsemble(ability.cost.discardEnsemble)}` : ""} de ta main à ${ability.cost.discardToTop ? "mettre sur ta bibliothèque" : "défausser"}`, hand: true, choice: true }, n, n);
        if (!chosen) return;
        discard = chosen;
      }
      // Nullmage Shepherd, Voice of the Woods : les permanents dégagés à engager.
      let tap: string[] | undefined;
      if (ability.cost.tapOthers) {
        const { filter, countX } = ability.cost.tapOthers;
        const count = countX ? x ?? 0 : ability.cost.tapOthers.count;
        const chosen = await ui.chooseCards(name, id, { label: `${permanentLabel(filter).replace(/ que tu contrôles$/, "")} à ${ability.cost.tapOthers.untap ? "dégager" : "engager"}`, permanent: filter, choice: true, allowSource: !ability.cost.tap && !ability.cost.tapOthers.another }, count, count);
        if (!chosen) return;
        tap = chosen;
      }
      // Maîtrise de l'eau (701.67) : les artefacts et créatures engagés pour une partie du mana, facultatifs.
      if (ability.cost.waterbend) {
        const chosen = await chooseMaitriseEau(view, name, id, ability.cost.waterbend, x, ability.cost.tap ? id : undefined);
        if (!chosen) return;
        tap = chosen;
      }
      // Preuves (701.59) : les cartes du cimetière, dont le moteur vérifie le total.
      if (ability.cost.evidence) {
        const chosen = await ui.chooseCards(name, id, extraCostSpec({ kind: "collectEvidence", count: ability.cost.evidence })!, 1, 99);
        if (!chosen) return;
        exile = chosen;
      }
      // Flétrir (701.68) : la créature qui reçoit les marqueurs -1/-1.
      let blight: string | undefined;
      if (ability.cost.blight) {
        const chosen = await ui.chooseCards(name, id, extraCostSpec({ kind: "blight", count: ability.cost.blight })!, 1, 1);
        if (!chosen) return;
        blight = chosen[0];
      }
      // Gix : « Discard X cards ».
      if (ability.cost.discardX) {
        const chosen = await ui.chooseCards(name, id, { label: "carte de ta main à défausser", hand: true, choice: true }, x ?? 0, x ?? 0);
        if (!chosen) return;
        discard = chosen;
      }
      // Martyr of Sands : « Reveal X white cards from your hand ».
      let reveal: string[] | undefined;
      if (ability.cost.revealCards) {
        const chosen = await ui.chooseCards(name, id, { label: `carte de ta main à révéler (${permanentLabel(ability.cost.revealCards.filter)})`, hand: true, choice: true }, x ?? 0, x ?? 0);
        if (!chosen) return;
        reveal = chosen;
      }
      // Tekuthal, O'aka : « Remove three counters from among other artifacts, creatures, and planeswalkers you control » : une ligne par marqueur, cochées d'un coup.
      let counters: { id: string; kind: string }[] | undefined;
      if (ability.cost.removeCountersAmong) {
        const need = { ...ability.cost.removeCountersAmong, ...(ability.cost.removeCountersAmong.countX ? { count: x ?? 0 } : {}) };
        const state = stateFromView(view);
        const pool = (view.players[view.viewerId]?.zones.battlefield ?? [])
          .filter((c): c is VisibleCardView => !c.hidden && !!c.instanceId && (!need.soi || c.instanceId === id) && !(need.other && c.instanceId === id) && !!state.cards[c.instanceId] && matchesPermanent(state, state.cards[c.instanceId]!, need.filter, view.viewerId))
          .flatMap((c) => Object.entries(c.counters ?? {}).filter(([k, n]) => n > 0 && (!need.kind || k === need.kind) && (!need.kinds || need.kinds.includes(k))).flatMap(([k, n]) => Array.from({ length: n }, (_, i) => ({ id: c.instanceId, kind: k, label: `${cardName(view, c)} : marqueur ${counterLabel(k)}${n > 1 ? ` (${i + 1}/${n})` : ""}` }))));
        const picked = need.count === 0 ? [] : await ui.chooseModes(`${name} : choisis ${need.count} marqueur${need.count > 1 ? "s" : ""} à retirer`, pool.map((p) => p.label), need.count, need.count);
        if (!picked) return;
        counters = picked.map((i) => ({ id: pool[i]!.id, kind: pool[i]!.kind }));
      }
      // Chandra, Awakened Inferno : « −X » : on choisit X (pas plus que la loyauté du planeswalker).
      if (ability.cost.loyaltyX) {
        const have = card.counters["loyalty"] ?? 0;
        const n = await ui.askNumber(`Combien de marqueurs de loyauté retirer (X, de 0 à ${have}) ?`, have, 0, have);
        if (n === null || n === undefined || n < 0 || n > have) return;
        x = n;
      }
      let crew: string[] | undefined;
      if (ability.cost.station) {
        // Station : une autre créature dégagée que l'on contrôle ; sa force donne les marqueurs de charge.
        const picked = await ui.chooseTargets(name, id, [{ label: "créature à engager (station)", permanent: { types: ["creature"], notTypes: [], controller: "you", state: "untapped" }, another: true, choice: true }]);
        if (!picked?.[0]) return;
        crew = [picked[0].id];
      } else if (ability.cost.crew !== undefined) {
        const chosen = await chooseCrew(view, name, id, ability.cost.crew);
        if (!chosen) return;
        crew = chosen;
      }
      let targets;
      if (ciblesDeLActivateur(ability.effects.targets).length > 0) {
        const chosen = await ui.chooseTargets(name, id, emplacementsVue(view, ciblesDeLActivateur(ability.effects.targets)));
        if (!chosen) return;
        targets = chosen;
      }
      const activateAction: GameAction = {
        type: "activateAbility",
        cardId: id,
        index,
        ...(targets ? { targets } : {}),
        ...(sacrifice ? { sacrifice } : {}),
        ...(sacrifices.length > 0 ? { sacrifices } : {}),
        ...(exile ? { exile } : {}),
        ...(crew ? { crew } : {}),
        ...(tap ? { tap } : {}),
        ...(blight ? { blight } : {}),
        ...(discard ? { discard } : {}),
        ...(reveal ? { reveal } : {}),
        ...(color ? { color } : {}),
        ...(x !== undefined ? { x } : {}),
        ...(counters ? { counters } : {}),
      };
      const payWith = await chooseManaSources(view, `Payer ${name}`, activateAction, ability.cost.tap ? id : undefined);
      if (payWith === null) return;
      void act(payWith ? { ...activateAction, payWith } : activateAction);
    };
    if (ability.effects.effects.some((e) => e.type === "manaAny" || (e.type === "manaPer" && e.mana === "any"))) {
      // Opal Palace : seulement les couleurs de l'identité du commandant (903.4).
      const identity = ability.effects.effects.some((e) => e.type === "manaAny" && e.identity) ? commanderColors(stateFromView(view), view.viewerId) : null;
      for (const color of COLOR_CHOICES.filter((c) => !identity || identity.includes(c))) {
        items.push({ label: `Activer (${cost}) : ajouter ${formatMana([color])}`, disabled: card.tapped && ability.cost.tap, onClick: () => void activate(color) });
      }
    } else items.push({ label, disabled: card.tapped && ability.cost.tap, onClick: () => void activate() });
  });
  return items;
}
