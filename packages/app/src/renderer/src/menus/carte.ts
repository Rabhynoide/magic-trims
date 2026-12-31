import { comptesDeJoueurs, expandTargetSpecs, type TargetSpec, type CardView, type GameView, type PlayerId, type VisibleCardView } from "@magic-trims/core";
import { ALT_KEYWORD_FR, discardedThisTurn, hasPlainMayhem, exilePermissionHolds, foretellCostFor, miracleCostFor, unlockCost, mayStayTapped, plotCost, faceUpCost, suspendInfo, stateFromView, landsFromGraveyard, topPlayOption, graveyardPlayOption } from "@magic-trims/core";
import { cardData, cardName } from "../cards";
import { ui, type MenuItem } from "../ui-store";
import { extraCostLabel, act } from "./commun";
import { abilityItems } from "./capacites";
import { manaItems, graveyardCastItems, playItems } from "./jouer";

/** Menu d'une carte, selon sa zone et qui la regarde. */
/** Nombre d'emplacements de cibles pour « any number of target » : autant que d'objets qui pourraient être visés. */
export function targetSlots(view: GameView): number {
  return Object.values(view.players).reduce((n, p) => n + p.zones.battlefield.length, 0) + view.stack.length + Object.keys(view.players).length;
}

/** Les emplacements de cibles à proposer (« for each opponent » : un par adversaire, sans les coéquipiers ; « for each player » : un par joueur). */
export function emplacementsVue(view: GameView, specs: TargetSpec[], playerId: PlayerId = view.viewerId): TargetSpec[] {
  const { adversaires, joueurs } = comptesDeJoueurs(view, playerId);
  return expandTargetSpecs(specs, adversaires, targetSlots(view), joueurs);
}

/** Ce que demande une permission de jouer hors de la main : « Sacrifier un(e) créature », « {3}{R} », « 3 marqueurs à retirer ». */
function prixDePermission(option: Pick<NonNullable<ReturnType<typeof graveyardPlayOption>>, "extra" | "mana" | "taxe" | "marqueurs" | "vie"> | undefined): string {
  if (!option) return "";
  const parts = [
    ...(option.mana ? [option.mana === "{0}" ? "sans payer son coût de mana" : `pour ${option.mana}`] : []),
    ...(option.vie ? ["en payant sa valeur de mana en points de vie"] : []),
    ...(option.taxe ? [`{${option.taxe}} de plus`] : []),
    ...(option.extra ?? []).map(extraCostLabel),
    ...(option.marqueurs ? [`retirer ${option.marqueurs} marqueur(s) parmi tes créatures`] : []),
  ];
  return parts.length > 0 ? ` : ${parts.join(", ")}` : "";
}

export function cardMenu(view: GameView, card: CardView): MenuItem[] {
  const id = card.instanceId;
  if (!id) return [];
  const me = view.viewerId;
  const items: MenuItem[] = [];
  const zone = card.zone;

  const activated = abilityItems(view, card);
  if (activated.length > 0) items.push(...activated, { separator: true, label: "" });

  if (zone === "battlefield") {
    const data = cardData(view, card);
    // Morph, mégamorphe : retourner sa créature face cachée en payant le coût (action spéciale).
    const morph = card.faceDown && card.controllerId === me && data ? faceUpCost(data, card as VisibleCardView) : null;
    if (morph) {
      items.push(
        {
          label: `Retourner face visible pour ${morph.cost}${morph.mega ? " (mégamorphe : +1/+1)" : ""}`,
          onClick: async () => {
            let choice: string | undefined;
            if (morph.discard || morph.reveal) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: morph.discard ? "carte de ta main à défausser" : "carte de ta main à révéler", hand: true, choice: true }]);
              if (!chosen) return;
              choice = chosen[0]!.id;
            }
            void act({ type: "turnFaceUp", cardId: id, ...(choice ? { choice } : {}) });
          },
        },
        { separator: true, label: "" },
      );
    }
    if (!card.tapped) items.push(...manaItems(view, card));
    // Salles (709.5e) : déverrouiller une porte verrouillée en payant son coût de mana (en vitesse de rituel).
    if (zone === "battlefield" && card.controllerId === me) {
      const state = stateFromView(view);
      const inst = state.cards[id];
      for (const door of [0, 1] as const) {
        const price = inst ? unlockCost(state, inst, door) : null;
        if (price) items.push({ label: `Déverrouiller la porte ${door === 0 ? "gauche" : "droite"} (${price.cost}${price.reduction > 0 ? `, {${price.reduction}} de moins` : ""})`, onClick: () => void act({ type: "unlockDoor", cardId: id, door }) });
      }
      // 502.3 (The Pandorica) : « You may choose not to untap ~ during your untap step » : choix gardé jusqu'à ce qu'on le change.
      if (inst && mayStayTapped(state, inst)) {
        const keep = !!(card as VisibleCardView).stayTapped;
        items.push({ label: keep ? "Dégager normalement à l'étape de dégagement" : "Ne pas dégager à l'étape de dégagement", onClick: () => void act({ type: "stayTapped", cardId: id, keep: !keep }) });
      }
    }
    items.push({ separator: true, label: "" });
  }

  if ((zone === "hand" || (zone === "command" && (card as VisibleCardView).isCommander)) && card.ownerId === me) {
    const play = playItems(view, card);
    if (play.length > 0) items.push(...play, { separator: true, label: "" });
  }

  // Bolas's Citadel, Realmwalker : jouer ou lancer la carte du dessus de sa bibliothèque.
  if (zone === "library" && card.ownerId === me && !card.hidden && id) {
    const state = stateFromView(view);
    const instance = state.cards[id];
    const option = instance ? topPlayOption(state, instance, me) : null;
    if (option) {
      // Bolas's Citadel et Realmwalker à la fois : le joueur choisit de payer en mana ou en PV (601.3).
      const ways = [...(option.mana ? [false] : []), ...(option.lifeForMv ? [true] : [])];
      const play = ways.flatMap((life) =>
        playItems(view, card, life && option.mana).filter((item) => !item.separator).map((item) => ({ ...item, label: `${item.label} (dessus de la bibliothèque${life ? ", en PV" : ""}${prixDePermission(option.prix)})` })),
      );
      if (play.length > 0) items.push(...play, { separator: true, label: "" });
    }
  }

  // Rebond, cascade : un sort exilé qu'on peut lancer sans payer son coût.
  // Etali : la permission peut appartenir à un autre joueur que le propriétaire.
  if ((zone === "exile" || zone === "graveyard") && !card.hidden) {
    const state = stateFromView(view);
    const instance = id ? state.cards[id] : undefined;
    if (instance && (instance.castPermission?.caster ?? instance.ownerId) === me && exilePermissionHolds(state, instance)) {
      const permission = instance.castPermission!;
      const how = permission.free ? "gratuit" : permission.energyForMv ? "en payant sa valeur de mana en {E}" : permission.foretell ? `pour ${permission.foretell}` : "";
      // Aventure (715.3d), sort préparé : la permission ne vaut que pour une face (depuis l'exil, la créature seulement).
      const play = playItems(view, card, undefined, permission.castFace).map((item) =>
        item.separator ? item : { ...item, label: permission.foretell ? `Lancer ${cardName(view, card)} présagé ${permission.foretell}` : `${item.label} (${permission.reason}${how ? `, ${how}` : ""})` },
      );
      // Les variantes (kicker, victime, conspiration donnée par Rassilon…) restent proposées, sauf pour un sort présagé (un seul coût).
      const kept = permission.foretell ? play.slice(0, 1) : play.filter((item) => !item.separator);
      if (kept.length > 0) items.push(...kept, { separator: true, label: "" });
    } else if (zone === "exile" && instance) {
      // Nightveil Specter, Squee, the Immortal : une carte exilée que son texte ou un permanent laisse jouer.
      const option = graveyardPlayOption(state, instance, me);
      const play = option ? playItems(view, card).filter((item) => !item.separator).map((item) => ({ ...item, label: `${item.label} (depuis l'exil${prixDePermission(option)}${option.sansLimite || option.self ? "" : ", une fois par tour"})` })) : [];
      if (play.length > 0) items.push(...play, { separator: true, label: "" });
    } else if (zone === "graveyard" && instance && instance.ownerId === me && /\bLand\b/.test(cardData(view, card)?.typeLine ?? "") && landsFromGraveyard(state, me)) {
      // Conduit of Worlds : jouer un terrain depuis son cimetière.
      const play = playItems(view, card).filter((item) => !item.separator).map((item) => ({ ...item, label: `${item.label} (depuis le cimetière)` }));
      if (play.length > 0) items.push(...play, { separator: true, label: "" });
    } else if (zone === "graveyard" && instance) {
      // The Eighth Doctor : un terrain ou un sort de permanent historique, une fois pendant chacun de ses tours ; Coram : depuis n'importe quel cimetière.
      const option = graveyardPlayOption(state, instance, me);
      const play = option ? playItems(view, card).filter((item) => !item.separator).map((item) => ({ ...item, label: `${item.label} (depuis le cimetière${prixDePermission(option)}${option.freeTypes || option.sansLimite || option.self ? "" : ", une fois par tour"})` })) : [];
      if (play.length > 0) items.push(...play, { separator: true, label: "" });
    }
  }

  // Rétrospective, perturbation, échappée : lancer sa carte depuis son cimetière.
  if (zone === "graveyard" && card.ownerId === me && !card.hidden) {
    const gy = graveyardCastItems(view, card);
    if (gy.length > 0) items.push(...gy, { separator: true, label: "" });
  }

  // Chaos (mayhem) : sa carte défaussée ce tour ; Ninja Teen : ses créatures avec sournoiserie (sneak).
  if (zone === "graveyard" && card.ownerId === me && !card.hidden) {
    const state = stateFromView(view);
    const instance = state.cards[id];
    const data = cardData(view, card);
    // Oscorp Industries (702.187c) : « Mayhem » sans coût, le terrain se joue depuis le cimetière.
    const terrain = instance && hasPlainMayhem(data) && discardedThisTurn(state, instance, me);
    const play = terrain
      ? playItems(view, card).filter((item) => !item.separator).map((item) => ({ ...item, label: `${item.label} (${ALT_KEYWORD_FR.mayhem}, depuis le cimetière)` }))
      : playItems(view, card, undefined, undefined, true);
    if (play.length > 0) items.push(...play, { separator: true, label: "" });
  }

  // Présage : {2} pendant son tour, la carte part en exil face cachée.
  const foretell = zone === "hand" && card.ownerId === me ? foretellCostFor(stateFromView(view), me, cardData(view, card)) : null;
  if (foretell) {
    items.push({ label: `Présager pour {2} (à lancer plus tard pour ${foretell})`, onClick: () => void act({ type: "foretell", cardId: id }) }, { separator: true, label: "" });
  }

  // Miracle : révéler la première carte piochée ce tour pour la lancer à son coût de miracle.
  const miracle = view.players[me]?.miracleOffer;
  if (zone === "hand" && miracle && miracle.cardId === id && miracle.turn === view.turn.number) {
    const st = stateFromView(view);
    const inst = st.cards[id];
    items.push({ label: `Révéler ${cardName(view, card)} (miracle ${(inst ? miracleCostFor(st, inst) : null) ?? ""})`, onClick: () => void act({ type: "revealMiracle", cardId: id }) }, { separator: true, label: "" });
  }

  // Complot : action spéciale en rythme de rituel, la carte part en exil face visible.
  const plot = zone === "hand" && card.ownerId === me ? plotCost(cardData(view, card)) : null;
  if (plot) {
    items.push({ label: `Comploter pour ${plot} (à lancer gratuitement lors d'un prochain tour)`, onClick: () => void act({ type: "plot", cardId: id }) }, { separator: true, label: "" });
  }

  // Suspension : action spéciale, la carte part en exil avec des marqueurs de temps.
  const suspend = zone === "hand" && card.ownerId === me ? suspendInfo(cardData(view, card)) : null;
  if (suspend) {
    const suspendre = async () => {
      if (!suspend.x) return act({ type: "suspend", cardId: id });
      const x = await ui.askNumber("Suspendre : combien de marqueurs de temps (X, au moins 1) ?", 1, 1);
      if (x) await act({ type: "suspend", cardId: id, x });
    };
    items.push({ label: suspend.x ? `Suspendre pour ${suspend.cost} (X marqueurs de temps)` : `Suspendre pour ${suspend.cost} (${suspend.count} marqueur${suspend.count > 1 ? "s" : ""} de temps)`, onClick: () => void suspendre() }, { separator: true, label: "" });
  }

  if (zone === "hand" && card.ownerId === me) {
    items.push(
      { label: "Révéler à tous", onClick: () => void act({ type: "revealCards", cardIds: [id], to: "all" }) },
      { separator: true, label: "" },
    );
  }

  return items;
}

/** Menu de la bibliothèque d'un joueur (le sien seulement). */
/**
 * Menu de la pile « Bibliothèque » : quand la carte du dessus est visible de son propriétaire (Realmwalker, Bolas's Citadel,
 * Verge Rangers…) et jouable depuis le dessus, on propose de la jouer ou de la lancer, puis les actions de la bibliothèque.
 */
export function libraryTopItems(view: GameView, ownerId: PlayerId): MenuItem[] {
  const library = libraryMenu(view, ownerId);
  if (ownerId !== view.viewerId) return library;
  const top = view.players[ownerId]?.zones.library[0];
  if (!top || top.hidden) return library;
  const play = cardMenu(view, top).filter((item) => item.label.includes("dessus de la bibliothèque"));
  return play.length > 0 ? [...play, { separator: true, label: "" }, ...library] : library;
}

export function libraryMenu(view: GameView, ownerId: PlayerId): MenuItem[] {
  if (ownerId !== view.viewerId) return [];
  const infoItems: MenuItem[] = [
    {
      label: "Regarder les X cartes du dessus…",
      onClick: async () => {
        const n = await ui.askNumber("Combien de cartes regarder ?", 1);
        if (n) void act({ type: "lookAtLibraryTop", count: n });
      },
    },
    { label: "Révéler la carte du dessus", onClick: () => void act({ type: "revealLibraryTop", count: 1 }) },
  ];
  return infoItems;
}
