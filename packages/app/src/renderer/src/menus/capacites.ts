import { type CardView, type GameView, type VisibleCardView } from "@magic-trims/core";
import { counterLabel, expandTargetSpecs, abilitiesWithLayers, formatMana, stateFromView, commanderColors, graveyardLabel, matchesPermanent, permanentLabel, type GameAction, type ManaType } from "@magic-trims/core";
import { cardData, cardName, translateOracleLine } from "../cards";
import { storage } from "../storage";
import { ui, type MenuItem } from "../ui-store";
import { DISCARD_TYPES_FR, act, chooseCrew, chooseSacrifice, COLOR_CHOICES, costLabel } from "./commun";
import { targetSlots } from "./carte";
import { chooseManaSources } from "./jouer";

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
        ? card.zone === "battlefield" && card.controllerId === view.viewerId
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
      : `Activer (${cost}) : ${short.length > 60 ? `${short.slice(0, 57)}…` : short}`;
    const activate = async (color?: ManaType) => {
      let sacrifice: string | undefined;
      const sacrifices: string[] = [];
      if (ability.cost.sacrifice) {
        const verb = ability.cost.sacrificeReturn ? "renvoyer en main" : ability.cost.sacrificeExile ? "exiler" : "sacrifier";
        // Metalwork Colossus : « Sacrifice two artifacts », choisis d'un coup.
        const count = ability.cost.sacrificeCount ?? 1;
        const chosen = ability.cost.sacrificeAny ? await ui.chooseCards(name, id, { label: `${permanentLabel(ability.cost.sacrifice)} à ${verb} (au moins un)`, permanent: ability.cost.sacrifice, choice: true }, 1, 99) : count > 1 ? await ui.chooseCards(name, id, { label: `${permanentLabel(ability.cost.sacrifice)} à ${verb}`, permanent: ability.cost.sacrifice, choice: true }, count, count) : await chooseSacrifice(name, id, ability.cost.sacrifice, verb).then((c) => (c ? [c] : null));
        if (!chosen) return;
        sacrifice = chosen[0];
        sacrifices.push(...chosen.slice(1));
      }
      // Kethis : les cartes du cimetière à exiler, cochées dans une seule fenêtre.
      let exile: string[] | undefined;
      if (ability.cost.exileFromGraveyard) {
        const { count, filter } = ability.cost.exileFromGraveyard;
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
        const chosen = await ui.chooseCards(name, id, { label: `carte${ability.cost.discardSubtype ? ` ${ability.cost.discardSubtype}` : ability.cost.discardType ? ` ${DISCARD_TYPES_FR[ability.cost.discardType] ?? ability.cost.discardType}` : ability.cost.discardFilter ? ` ${permanentLabel(ability.cost.discardFilter)}` : ""} de ta main à défausser`, hand: true, choice: true }, n, n);
        if (!chosen) return;
        discard = chosen;
      }
      // Nullmage Shepherd, Voice of the Woods : les permanents dégagés à engager.
      let tap: string[] | undefined;
      if (ability.cost.tapOthers) {
        const { count, filter } = ability.cost.tapOthers;
        const chosen = await ui.chooseCards(name, id, { label: `${permanentLabel(filter).replace(/ que tu contrôles$/, "")} à engager`, permanent: filter, choice: true, allowSource: !ability.cost.tap }, count, count);
        if (!chosen) return;
        tap = chosen;
      }
      // Gix : « Discard X cards » : on choisit combien, puis lesquelles.
      if (ability.cost.discardX) {
        const hand = view.players[view.viewerId]?.zones.hand.length ?? 0;
        const n = await ui.askNumber(`Combien de cartes défausser (X, de 0 à ${hand}) ?`, 1);
        if (n === null || n === undefined || n < 0 || n > hand) return;
        if (n > 0) {
          const chosen = await ui.chooseCards(name, id, { label: "carte de ta main à défausser", hand: true, choice: true }, n, n);
          if (!chosen) return;
          discard = chosen;
        } else discard = [];
      }
      // Fountain of Cho : « Remove any number of storage counters » : on choisit combien (X de la capacité).
      let removed: number | undefined;
      if (ability.cost.removeCounter?.any) {
        const have = card.counters[ability.cost.removeCounter.kind] ?? 0;
        const n = await ui.askNumber(`Combien de marqueurs ${counterLabel(ability.cost.removeCounter.kind)} retirer (de 0 à ${have}) ?`, have);
        if (n === null || n === undefined || n < 0 || n > have) return;
        removed = n;
      }
      // Tekuthal, O'aka : « Remove three counters from among other artifacts, creatures, and planeswalkers you control » : une ligne par marqueur, cochées d'un coup.
      let counters: { id: string; kind: string }[] | undefined;
      if (ability.cost.removeCountersAmong) {
        const need = ability.cost.removeCountersAmong;
        const state = stateFromView(view);
        const pool = (view.players[view.viewerId]?.zones.battlefield ?? [])
          .filter((c): c is VisibleCardView => !c.hidden && !!c.instanceId && !(need.other && c.instanceId === id) && !!state.cards[c.instanceId] && matchesPermanent(state, state.cards[c.instanceId]!, need.filter, view.viewerId))
          .flatMap((c) => Object.entries(c.counters ?? {}).filter(([k, n]) => n > 0 && (!need.kind || k === need.kind)).flatMap(([k, n]) => Array.from({ length: n }, (_, i) => ({ id: c.instanceId, kind: k, label: `${cardName(view, c)} : marqueur ${counterLabel(k)}${n > 1 ? ` (${i + 1}/${n})` : ""}` }))));
        const picked = await ui.chooseModes(`${name} : choisis ${need.count} marqueur${need.count > 1 ? "s" : ""} à retirer`, pool.map((p) => p.label), need.count, need.count);
        if (!picked) return;
        counters = picked.map((i) => ({ id: pool[i]!.id, kind: pool[i]!.kind }));
      }
      // Chandra, Awakened Inferno : « −X » : on choisit X (pas plus que la loyauté du planeswalker).
      if (ability.cost.loyaltyX) {
        const have = card.counters["loyalty"] ?? 0;
        const n = await ui.askNumber(`Combien de marqueurs de loyauté retirer (X, de 0 à ${have}) ?`, have);
        if (n === null || n === undefined || n < 0 || n > have) return;
        removed = n;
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
      if (ability.effects.targets.length > 0) {
        const chosen = await ui.chooseTargets(name, id, expandTargetSpecs(ability.effects.targets, Object.values(view.players).filter((p) => p.id !== view.viewerId && !p.hasConceded).length, targetSlots(view)));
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
        ...(discard ? { discard } : {}),
        ...(color ? { color } : {}),
        ...(removed !== undefined ? { x: removed } : {}),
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
