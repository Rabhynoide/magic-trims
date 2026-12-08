import type { CardView, GameView, PlayerId, Target, VisibleCardView, Zone } from "@magic-trims/core";
import {
  CARD_COUNTER_KINDS,
  CHOOSABLE_CARD_TYPES,
  CREATURE_TYPES,
  counterLabel,
  expandTargetSpecs,
  abilitiesOf,
  abilitiesWithLayers,
  formatMana,
  hasX,
  parseSpellEffects,
  auraTarget,
  evokeOptions,
  chooseTypeOf,
  chooseOptionsOf,
  entersUntappedChoice,
  exilePermissionHolds,
  foretellCostFor,
  miracleCostFor,
  unlockCost,
  mayStayTapped,
  grantedAltCosts,
  spliceCost,
  aftermathFace,
  plotCost,
  kickerInfo,
  parsePermanentFilterText,
  printedAdditionalCost,
  flashbackCost,
  graveyardCounterCost,
  disturbCost,
  escapeGranted,
  escapeCost,
  keywordAltCost,
  mutateTarget,
  casualtyPower,
  hasReadAhead,
  grantedSpellKeywords,
  faceUpCost,
  morphInfo,
  suspendInfo,
  flattenModes,
  giftEffects,
  modesAtCast,
  modesMax,
  mostCommonCreatureType,
  stateFromView,
  commanderColors,
  suggestPayment,
  sagaChapters,
  crewCost,
  crewPower,
  graveyardLabel,
  landsFromGraveyard,
  topPlayOption,
  graveyardPlayOption,
  permanentLabel,
  type ActivationCost,
  type CardData,
  type GameAction,
  type ManaSource,
  type ManaType,
  type AdditionalCost,
  type PermanentFilter,
  type TargetSpec,
} from "@magic-trims/core";
import { cardData, cardManaOptions, cardName, creaturePT, translateOracleLine } from "./cards";
import { session } from "./session";
import { storage } from "./storage";
import { ui, type MenuItem } from "./ui-store";

/** Types de carte à défausser pour un coût (Fauna Shaman), en français. */
const DISCARD_TYPES_FR: Record<string, string> = { creature: "créature", land: "terrain", artifact: "artefact", enchantment: "enchantement", instant: "éphémère", sorcery: "rituel", planeswalker: "planeswalker" };

const act = session.act.bind(session);

function moveItems(view: GameView, card: CardView, from: Zone): MenuItem[] {
  const id = card.instanceId!;
  // Avec les règles, poser une carte de sa main ou de sa zone de commandement
  // sans la jouer est un effet : on le dit, et on force le déplacement.
  const effect =
    view.settings.enforceRules !== false && (from === "hand" || from === "command");
  const to = (
    label: string,
    zone: Zone,
    extra: { position?: "top" | "bottom"; faceDown?: boolean } = {},
  ): MenuItem => {
    const forced = effect && (zone === "battlefield" || zone === "stack");
    return {
      label: forced ? `${label} (effet, sans payer)` : label,
      disabled: from === zone && zone !== "library",
      onClick: () => void act({ type: "moveCard", cardId: id, to: zone, ...extra, ...(forced ? { force: true } : {}) }),
    };
  };
  return [
    to("Sur le champ de bataille", "battlefield"),
    to("Sur la pile", "stack"),
    to("En main", "hand"),
    to("Au cimetière", "graveyard"),
    to("En exil", "exile"),
    to("En exil face cachée", "exile", { faceDown: true }),
    to("Dessus de la bibliothèque", "library", { position: "top" }),
    to("Dessous de la bibliothèque", "library", { position: "bottom" }),
    ...(!card.hidden && (card as VisibleCardView).isCommander ? [to("Zone de commandement", "command")] : []),
  ];
}

const CARD_TYPE_FR: Record<string, string> = { artifact: "Artefact", creature: "Créature", enchantment: "Enchantement", instant: "Éphémère", sorcery: "Rituel" };

async function askCounter(cardId: string) {
  const kind = await ui.askChoice("Type de marqueur", CARD_COUNTER_KINDS.map((k) => ({ value: k, label: counterLabel(k) })), "charge");
  if (!kind) return;
  const n = await ui.askNumber(`Nombre de marqueurs ${counterLabel(kind)}`, 1);
  if (n) void act({ type: "adjustCardCounter", cardId, kind, delta: n });
}

/** Menu d'une carte, selon sa zone et qui la regarde. */
/** Nombre d'emplacements de cibles pour « any number of target » : autant que d'objets qui pourraient être visés. */
export function targetSlots(view: GameView): number {
  return Object.values(view.players).reduce((n, p) => n + p.zones.battlefield.length, 0) + view.stack.length + Object.keys(view.players).length;
}

export function cardMenu(view: GameView, card: CardView): MenuItem[] {
  const id = card.instanceId;
  if (!id) return [];
  const me = view.viewerId;
  const items: MenuItem[] = [];
  const zone = card.zone;
  // Jeu manuel désactivé (tous les decks sont gérés à 100 %) : plus d'action « à la main ».
  const auto = Boolean(view.settings.autoOnly);

  const activated = abilityItems(view, card);
  if (activated.length > 0) items.push(...activated, { separator: true, label: "" });

  if (zone === "battlefield") {
    const data = cardData(view, card);
    // Morph, mégamorphe : retourner sa créature face cachée en payant le coût (action spéciale).
    const morph = card.faceDown && card.controllerId === me && view.settings.enforceRules && data ? faceUpCost(data, card as VisibleCardView) : null;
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
      if (inst && view.settings.enforceRules && mayStayTapped(state, inst)) {
        const keep = !!(card as VisibleCardView).stayTapped;
        items.push({ label: keep ? "Dégager normalement à l'étape de dégagement" : "Ne pas dégager à l'étape de dégagement", onClick: () => void act({ type: "stayTapped", cardId: id, keep: !keep }) });
      }
    }
    if (!auto && creaturePT(view, card)) {
      items.push({
        label: "Bonus jusqu'à la fin du tour…",
        onClick: async () => {
          const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
          const pairs: { value: string }[] = [];
          for (let p = -5; p <= 5; p++) for (let t = -5; t <= 5; t++) pairs.push({ value: `${signed(p)}/${signed(t)}` });
          const value = await ui.askChoice("Bonus jusqu'à la fin du tour", pairs, "+1/+1");
          const m = value?.match(/^([+-]?\d+)\/([+-]?\d+)$/);
          if (!m) return;
          void act({ type: "boostCreature", cardId: id, power: Number(m[1]), toughness: Number(m[2]) });
        },
      });
    }
    if (!auto) items.push(
      {
        label: card.tapped ? "Dégager" : "Engager",
        onClick: () => void act({ type: "setTapped", cardIds: [id], tapped: !card.tapped }),
      },
      {
        label: card.faceDown ? "Retourner face visible" : "Retourner face cachée",
        onClick: () => void act({ type: "setFaceDown", cardId: id, faceDown: !card.faceDown }),
      },
    );
    if (!auto && (data?.faces?.length ?? 0) > 1) {
      items.push({ label: "Transformer", onClick: () => void act({ type: "transform", cardId: id }) });
    }
    if (!auto) items.push(
      { separator: true, label: "" },
      {
        label: "Ajouter un marqueur +1/+1",
        onClick: () => void act({ type: "adjustCardCounter", cardId: id, kind: "+1/+1", delta: 1 }),
      },
      {
        label: "Retirer un marqueur +1/+1",
        disabled: !card.counters["+1/+1"],
        onClick: () => void act({ type: "adjustCardCounter", cardId: id, kind: "+1/+1", delta: -1 }),
      },
      {
        label: "Ajouter un marqueur loyauté",
        onClick: () => void act({ type: "adjustCardCounter", cardId: id, kind: "loyalty", delta: 1 }),
      },
      {
        label: "Retirer un marqueur loyauté",
        disabled: !card.counters["loyalty"],
        onClick: () => void act({ type: "adjustCardCounter", cardId: id, kind: "loyalty", delta: -1 }),
      },
      { label: "Autre marqueur…", onClick: () => void askCounter(id) },
      ...Object.keys(card.counters)
        .filter((k) => k !== "+1/+1" && k !== "loyalty")
        .map((k) => ({
          label: `Retirer un marqueur ${counterLabel(k)}`,
          onClick: () => void act({ type: "adjustCardCounter", cardId: id, kind: k, delta: -1 }),
        })),
      { separator: true, label: "" },
    );
    if (!auto && card.attachedTo) {
      items.push({ label: "Détacher", onClick: () => void act({ type: "attach", cardId: id, targetId: null }) });
    }
    for (const pid of auto ? [] : view.turnOrder) {
      if (pid !== card.controllerId) {
        items.push({
          label: `Donner le contrôle à ${view.players[pid]!.name}`,
          onClick: () => void act({ type: "changeControl", cardId: id, controllerId: pid }),
        });
      }
    }
    items.push({ separator: true, label: "" });
  }

  if ((zone === "hand" || (zone === "command" && (card as VisibleCardView).isCommander)) && card.ownerId === me) {
    const play = playItems(view, card);
    if (play.length > 0) items.push(...play, { separator: true, label: "" });
  }

  // Bolas's Citadel, Realmwalker : jouer ou lancer la carte du dessus de sa bibliothèque.
  if (zone === "library" && card.ownerId === me && !card.hidden && view.settings.enforceRules && id) {
    const state = stateFromView(view);
    const instance = state.cards[id];
    const option = instance ? topPlayOption(state, instance, me) : null;
    if (option) {
      // Bolas's Citadel et Realmwalker à la fois : le joueur choisit de payer en mana ou en PV (601.3).
      const ways = [...(option.mana ? [false] : []), ...(option.lifeForMv ? [true] : [])];
      const play = ways.flatMap((life) =>
        playItems(view, card, life && option.mana).filter((item) => !item.separator).map((item) => ({ ...item, label: `${item.label} (dessus de la bibliothèque${life ? ", en PV" : ""})` })),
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
    } else if (zone === "graveyard" && instance && instance.ownerId === me && view.settings.enforceRules && /\bLand\b/.test(cardData(view, card)?.typeLine ?? "") && landsFromGraveyard(state, me)) {
      // Conduit of Worlds : jouer un terrain depuis son cimetière.
      const play = playItems(view, card).filter((item) => !item.separator).map((item) => ({ ...item, label: `${item.label} (depuis le cimetière)` }));
      if (play.length > 0) items.push(...play, { separator: true, label: "" });
    } else if (zone === "graveyard" && instance && instance.ownerId === me && view.settings.enforceRules) {
      // The Eighth Doctor : un terrain ou un sort de permanent historique, une fois pendant chacun de ses tours.
      const option = graveyardPlayOption(state, instance, me);
      const play = option ? playItems(view, card).filter((item) => !item.separator).map((item) => ({ ...item, label: `${item.label} (depuis le cimetière, une fois par tour)` })) : [];
      if (play.length > 0) items.push(...play, { separator: true, label: "" });
    }
  }

  // Rétrospective, perturbation, échappée : lancer sa carte depuis son cimetière.
  if (zone === "graveyard" && card.ownerId === me && !card.hidden && view.settings.enforceRules) {
    const gy = graveyardCastItems(view, card);
    if (gy.length > 0) items.push(...gy, { separator: true, label: "" });
  }

  // Présage : {2} pendant son tour, la carte part en exil face cachée.
  const foretell = zone === "hand" && card.ownerId === me && view.settings.enforceRules ? foretellCostFor(stateFromView(view), me, cardData(view, card)) : null;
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
  const plot = zone === "hand" && card.ownerId === me && view.settings.enforceRules ? plotCost(cardData(view, card)) : null;
  if (plot) {
    items.push({ label: `Comploter pour ${plot} (à lancer gratuitement lors d'un prochain tour)`, onClick: () => void act({ type: "plot", cardId: id }) }, { separator: true, label: "" });
  }

  // Suspension : action spéciale, la carte part en exil avec des marqueurs de temps.
  const suspend = zone === "hand" && card.ownerId === me && view.settings.enforceRules ? suspendInfo(cardData(view, card)) : null;
  if (suspend) {
    items.push({ label: `Suspendre pour ${suspend.cost} (${suspend.count} marqueur${suspend.count > 1 ? "s" : ""} de temps)`, onClick: () => void act({ type: "suspend", cardId: id }) }, { separator: true, label: "" });
  }

  if (zone === "hand" && card.ownerId === me) {
    items.push(
      ...(auto
        ? []
        : [
            {
              label: "Jouer face cachée",
              onClick: () => void act({ type: "moveCard", cardId: id, to: "battlefield", faceDown: true, force: true }),
            },
          ]),
      { label: "Révéler à tous", onClick: () => void act({ type: "revealCards", cardIds: [id], to: "all" }) },
      { separator: true, label: "" },
    );
  }

  if (!auto) items.push(...moveItems(view, card, zone));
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
  const manual = !view.settings.autoOnly;
  const manualItems: MenuItem[] = [
    { label: "Piocher une carte", onClick: () => void act({ type: "draw", count: 1 }) },
    {
      label: "Piocher X cartes…",
      onClick: async () => {
        const n = await ui.askNumber("Combien de cartes piocher ?", 2);
        if (n) void act({ type: "draw", count: n });
      },
    },
    { label: "Mélanger", onClick: () => void act({ type: "shuffleLibrary" }) },
    { separator: true, label: "" },
  ];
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
  if (!manual) return infoItems;
  return [
    ...manualItems,
    ...infoItems,
    {
      label: "Meuler X cartes…",
      onClick: async () => {
        const n = await ui.askNumber("Combien de cartes meuler ?", 1);
        if (n) void act({ type: "moveTopOfLibrary", count: n, to: "graveyard" });
      },
    },
    {
      label: "Exiler la carte du dessus",
      onClick: () => void act({ type: "moveTopOfLibrary", count: 1, to: "exile" }),
    },
    {
      label: "Exiler la carte du dessus face cachée",
      onClick: () => void act({ type: "moveTopOfLibrary", count: 1, to: "exile", faceDown: true }),
    },
  ];
}

/**
 * Équipage : demande les créatures à engager, une par une, jusqu'à une force
 * totale d'au moins `needed`. `null` si le joueur annule.
 */
async function chooseCrew(view: GameView, sourceName: string, sourceId: string, printed: number): Promise<string[] | null> {
  const chosen: string[] = [];
  // Kotori (« Vehicles you control have crew 2 ») : le coût d'équipage peut être plus bas que celui imprimé.
  const state = stateFromView(view);
  const vehicle = state.cards[sourceId];
  const needed = vehicle ? crewCost(state, vehicle, printed) : printed;
  let power = 0;
  const all = Object.values(view.players).flatMap((p) => p.zones.battlefield);
  while (power < needed) {
    const filter: PermanentFilter = { types: ["creature"], notTypes: [], controller: "you", state: "untapped" };
    const picked = await ui.chooseTargets(sourceName, sourceId, [{ label: `créature pour piloter (force ${power}/${needed})`, permanent: filter, choice: true }]);
    const id = picked?.[0]?.id;
    if (!id) return null;
    if (chosen.includes(id)) continue;
    const card = all.find((c) => c.instanceId === id);
    chosen.push(id);
    const instance = state.cards[id];
    power += card ? (instance ? crewPower(state, instance, creaturePT(view, card)?.power ?? 0) : Math.max(0, creaturePT(view, card)?.power ?? 0)) : 0;
  }
  return chosen;
}

/** Demande le permanent à sacrifier pour un coût. `null` si le joueur annule. */
async function chooseSacrifice(sourceName: string, sourceId: string, filter: PermanentFilter, verb = "sacrifier"): Promise<string | null> {
  const chosen = await ui.chooseTargets(sourceName, sourceId, [{ label: `${permanentLabel(filter)} à ${verb}`, permanent: filter, choice: true }]);
  return chosen?.[0]?.id ?? null;
}

const COLOR_CHOICES: ManaType[] = ["W", "U", "B", "R", "G"];

/** Un coût supplémentaire de sort, en français. */
function extraCostLabel(cost: AdditionalCost): string {
  const n = (k: number, one: string, many: string) => (k > 1 ? `${k} ${many}` : `un(e) ${one}`);
  switch (cost.kind) {
    case "exileGraveyard":
      return `Exiler ${n(cost.count, "carte", "cartes")} de ton cimetière`;
    case "discard":
      return `Défausser ${cost.count > 1 ? `${cost.count} cartes` : "une carte"}${cost.random ? " au hasard" : ""}`;
    case "bounce":
      return `Renvoyer en main un(e) ${permanentLabel(cost.filter).replace(/ que tu contrôles$/, "")}`;
    case "sacrificeMany":
      return `Sacrifier ${cost.count > 1 ? `${cost.count} ×` : "un(e)"} ${permanentLabel(cost.filter).replace(/ que tu contrôles$/, "")}`;
    case "tapMany":
      return `Engager ${cost.count > 1 ? `${cost.count} ×` : "un(e)"} ${permanentLabel(cost.filter).replace(/ que tu contrôles$/, "").replace(/ dégagé\(e\)$/, "")}`;
    case "payLife":
      return `Payer ${cost.amount} PV`;
    case "reveal":
      return `Révéler une carte ${cost.subtype} de ta main`;
  }
}

/** Ce qu'il faut choisir pour payer un coût supplémentaire (rien pour les PV ou une défausse au hasard). */
function extraCostSpec(cost: AdditionalCost): TargetSpec | null {
  switch (cost.kind) {
    case "exileGraveyard":
      return { label: "carte de ton cimetière à exiler", graveyard: { types: cost.types ?? [], whose: "you" }, choice: true };
    case "discard":
      return cost.random ? null : { label: "carte de ta main à défausser", hand: true, choice: true };
    case "reveal":
      return { label: `carte ${cost.subtype} de ta main à révéler`, hand: true, choice: true };
    case "bounce":
    case "sacrificeMany":
    case "tapMany":
      return { label: `${permanentLabel(cost.filter)}`, permanent: cost.filter, choice: true };
    case "payLife":
      return null;
  }
}

/** Le coût d'une capacité en français : « {2}{B}, engager, 1 PV, sacrifier ». */
function costLabel(cost: ActivationCost): string {
  const parts = [
    cost.loyalty !== undefined ? `${cost.loyalty > 0 ? "+" : cost.loyalty < 0 ? "−" : ""}${Math.abs(cost.loyalty)} loyauté` : "",
    cost.mana,
    cost.tap ? "engager" : "",
    cost.life > 0 ? `${cost.life} PV` : "",
    cost.sacrificeSelf ? "la sacrifier" : "",
    cost.exileSelf ? (cost.fromGraveyard ? "l'exiler du cimetière" : "l'exiler") : "",
    cost.discardSelf ? "la défausser" : "",
    cost.sacrifice ? `${cost.sacrificeReturn ? "renvoyer en main" : cost.sacrificeExile ? "exiler" : "sacrifier"} ${(cost.sacrificeCount ?? 1) > 1 ? `${cost.sacrificeCount} ×` : "un(e)"} ${permanentLabel(cost.sacrifice).replace(/ que tu contrôles$/, "")}` : "",
    cost.exileFromGraveyard ? `exiler ${cost.exileFromGraveyard.count} × ${graveyardLabel(cost.exileFromGraveyard.filter)}` : "",
    cost.crew !== undefined ? `engager des créatures de force totale ${cost.crew}` : "",
    cost.discardX ? "défausser X cartes" : "",
    cost.discardHand ? "défausser sa main" : "",
    cost.discardCards && cost.discardRandom ? `défausser ${cost.discardCards > 1 ? `${cost.discardCards} cartes` : "une carte"} au hasard` : cost.discardCards ? (cost.discardCards > 1 ? `défausser ${cost.discardCards} cartes` : `défausser une carte${cost.discardSubtype ? ` ${cost.discardSubtype}` : cost.discardType ? ` ${DISCARD_TYPES_FR[cost.discardType] ?? cost.discardType}` : ""}`) : "",
    cost.tapOthers ? `engager ${cost.tapOthers.count} × ${permanentLabel(cost.tapOthers.filter).replace(/ que tu contrôles$/, "").replace(/ dégagé\(e\)$/, "")}` : "",
  ].filter(Boolean);
  return parts.join(", ") || "gratuit";
}

/**
 * « Activer » : une entrée par capacité activée que le moteur sait payer (de
 * mes permanents, ou de mes cartes au cimetière pour celles qui s'y activent).
 */
export function abilityItems(view: GameView, card: CardView): MenuItem[] {
  const id = card.instanceId;
  if (!id || card.hidden || card.faceDown || !view.settings.enforceRules) return [];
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
        const chosen = await chooseSacrifice(name, id, ability.cost.sacrifice, ability.cost.sacrificeReturn ? "renvoyer en main" : ability.cost.sacrificeExile ? "exiler" : "sacrifier");
        if (!chosen) return;
        sacrifice = chosen;
        // Metalwork Colossus : « Sacrifice two artifacts », un par un.
        while (sacrifices.length + 1 < (ability.cost.sacrificeCount ?? 1)) {
          const more = await chooseSacrifice(name, id, ability.cost.sacrifice, ability.cost.sacrificeReturn ? "renvoyer en main" : ability.cost.sacrificeExile ? "exiler" : "sacrifier");
          if (!more) return;
          if (more !== sacrifice && !sacrifices.includes(more)) sacrifices.push(more);
        }
      }
      // Kethis : les cartes du cimetière à exiler, une par une.
      let exile: string[] | undefined;
      if (ability.cost.exileFromGraveyard) {
        const { count, filter } = ability.cost.exileFromGraveyard;
        const specs = Array.from({ length: count }, (_, i) => ({ label: `${graveyardLabel(filter)} à exiler (${i + 1}/${count})`, graveyard: filter, choice: true }));
        const chosen = await ui.chooseTargets(name, id, specs);
        if (!chosen) return;
        exile = chosen.map((t) => t.id);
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
      // Trading Post : les cartes de la main à défausser, une par une.
      let discard: string[] | undefined;
      if (ability.cost.discardCards && !ability.cost.discardRandom) {
        const n = ability.cost.discardCards;
        const specs = Array.from({ length: n }, (_, i) => ({ label: `carte${ability.cost.discardSubtype ? ` ${ability.cost.discardSubtype}` : ability.cost.discardType ? ` ${DISCARD_TYPES_FR[ability.cost.discardType] ?? ability.cost.discardType}` : ability.cost.discardFilter ? ` ${permanentLabel(ability.cost.discardFilter)}` : ""} de ta main à défausser (${i + 1}/${n})`, hand: true, choice: true }));
        const chosen = await ui.chooseTargets(name, id, specs);
        if (!chosen) return;
        discard = chosen.map((t) => t.id);
      }
      // Nullmage Shepherd, Voice of the Woods : les permanents dégagés à engager, un par un.
      let tap: string[] | undefined;
      if (ability.cost.tapOthers) {
        const { count, filter } = ability.cost.tapOthers;
        const specs = Array.from({ length: count }, (_, i) => ({ label: `${permanentLabel(filter).replace(/ que tu contrôles$/, "")} à engager (${i + 1}/${count})`, permanent: filter, choice: true }));
        const chosen = await ui.chooseTargets(name, id, specs);
        if (!chosen) return;
        tap = chosen.map((t) => t.id);
      }
      // Gix : « Discard X cards » : on choisit combien, puis lesquelles.
      if (ability.cost.discardX) {
        const hand = view.players[view.viewerId]?.zones.hand.length ?? 0;
        const n = await ui.askNumber(`Combien de cartes défausser (X, de 0 à ${hand}) ?`, 1);
        if (n === null || n === undefined || n < 0 || n > hand) return;
        if (n > 0) {
          const specs = Array.from({ length: n }, (_, i) => ({ label: `carte de ta main à défausser (${i + 1}/${n})`, hand: true, choice: true }));
          const chosen = await ui.chooseTargets(name, id, specs);
          if (!chosen) return;
          discard = chosen.map((t) => t.id);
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

/**
 * Règles 601.2g-h : propose au joueur de choisir les sources de mana qu'il engage (proposition automatique
 * modifiable). `undefined` : paiement laissé au moteur ; `null` : annulé.
 */
async function chooseManaSources(view: GameView, title: string, action: GameAction, excludeId?: string): Promise<ManaSource[] | undefined | null> {
  if (!view.settings.enforceRules || !storage.getManualMana()) return undefined;
  const plan = suggestPayment(stateFromView(view), view.viewerId, action);
  // Rien à engager (la réserve suffit) ou action refusée (le moteur dira pourquoi) : pas de choix à faire.
  if (!plan || plan.sources.length === 0) return undefined;
  const sources = (view.players[view.viewerId]?.zones.battlefield ?? [])
    .filter((c) => !c.hidden && !c.tapped && c.instanceId && c.instanceId !== excludeId)
    .map((c) => ({ cardId: c.instanceId!, name: cardName(view, c), options: cardManaOptions(view, c) }))
    .filter((s) => s.options.length > 0);
  const picked = await ui.chooseManaSources({ title, cost: plan.cost, sources, initial: plan.sources });
  if (picked === null) return null;
  return picked.length > 0 ? picked : undefined;
}

/** « Engager pour {G} », un choix par sorte de mana que la carte peut produire. */
export function manaItems(view: GameView, card: CardView): MenuItem[] {
  const id = card.instanceId;
  if (!id) return [];
  const options = cardManaOptions(view, card);
  return options.map((mana, i) => ({
    label: `Engager pour ${formatMana(mana)}`,
    onClick: () => void act({ type: "tapForMana", cardId: id, ...(options.length > 1 ? { choice: i } : {}) }),
  }));
}

/** Rétrospective (flashback), perturbation (disturb) et échappée (escape) : lancer la carte depuis le cimetière. */
function graveyardCastItems(view: GameView, card: CardView): MenuItem[] {
  const id = card.instanceId;
  const data = cardData(view, card);
  if (!id || !data) return [];
  const state = stateFromView(view);
  const name = cardName(view, card);
  const cast = (kind: "flashback" | "disturb" | "escape" | "discard" | "aftermath" | "counters", face: number, n = 0) => async () => {
    const faceData = data.faces?.[face] ?? data;
    const parsed = /\b(Instant|Sorcery)\b/.test(faceData.typeLine) ? parseSpellEffects(faceData.oracleText, name) : null;
    let targets: Target[] | undefined;
    if (parsed && parsed.targets.length > 0) {
      const chosen = await ui.chooseTargets(name, id, expandTargetSpecs(parsed.targets, Object.values(view.players).filter((p) => p.id !== view.viewerId && !p.hasConceded).length, targetSlots(view)));
      if (!chosen) return;
      targets = chosen;
    }
    let escapeExile: string[] | undefined;
    if (kind === "escape") {
      escapeExile = [];
      while (escapeExile.length < n) {
        const chosen = await ui.chooseTargets(name, id, [{ label: `autre carte de ton cimetière à exiler (${escapeExile.length + 1}/${n})`, graveyard: { types: [], whose: "you" }, choice: true }]);
        if (!chosen) return;
        if (chosen[0]!.id !== id && !escapeExile.includes(chosen[0]!.id)) escapeExile.push(chosen[0]!.id);
      }
    }
    // Dragon Man : la carte de la main défaussée en coût supplémentaire.
    let discardCost: string | undefined;
    if (kind === "discard") {
      const chosen = await ui.chooseTargets(name, id, [{ label: "carte de ta main à défausser", hand: true, choice: true }]);
      if (!chosen) return;
      discardCost = chosen[0]!.id;
    }
    const action: GameAction = { type: "castSpell", cardId: id, graveyardCast: kind, ...(targets ? { targets } : {}), ...(escapeExile ? { escapeExile } : {}), ...(discardCost ? { discardCost } : {}) };
    const payWith = await chooseManaSources(view, `Payer ${name}`, action, id);
    if (payWith === null) return;
    void act(payWith ? { ...action, payWith } : action);
  };
  const items: MenuItem[] = [];
  const flashback = flashbackCost(data, 0);
  if (flashback) items.push({ label: `Lancer ${name} en rétrospective ${flashback}`, onClick: cast("flashback", 0) });
  const after = aftermathFace(data);
  if (after !== null) items.push({ label: `Lancer ${data.faces![after]!.name} depuis le cimetière (après-coup) ${data.faces![after]!.manaCost ?? ""}`, onClick: cast("aftermath", after) });
  const disturb = disturbCost(data);
  if (disturb) items.push({ label: `Lancer ${name} en perturbation ${disturb}`, onClick: cast("disturb", 1) });
  const gyText = data.faces?.[0]?.oracleText ?? data.oracleText;
  if (/^You may cast this card from your graveyard by discarding a card in addition to paying its other costs\.?$/im.test(gyText)) {
    items.push({ label: `Lancer ${name} depuis le cimetière (défausser une carte)`, onClick: cast("discard", 0) });
  } else if (/^Jump-start\b/m.test(gyText) || (!card.hidden && card.jumpStartTurn === view.turn.number)) {
    items.push({ label: `Lancer ${name} avec saut (jump-start : défausser une carte)`, onClick: cast("discard", 0) });
  } else if (/^Retrace\b/m.test(gyText)) {
    items.push({ label: `Lancer ${name} avec retracer (défausser une carte de terrain)`, onClick: cast("discard", 0) });
  }
  // Quilled Greatwurm : depuis le cimetière en retirant des marqueurs parmi ses créatures (choisis au lancement).
  const counterCost = graveyardCounterCost(data);
  if (counterCost) items.push({ label: `Lancer ${name} depuis le cimetière (retirer ${counterCost} marqueurs parmi tes créatures)`, onClick: cast("counters", 0) });
  const printedEscape = escapeCost(data, 0);
  const escape = printedEscape ? null : escapeGranted(state, view.viewerId, data.faces?.[0]?.typeLine ?? data.typeLine);
  if (printedEscape) items.push({ label: `Lancer ${name} avec échappée (${printedEscape.mana} et ${printedEscape.n} autres cartes exilées)`, onClick: cast("escape", 0, printedEscape.n) });
  if (escape && !/\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine)) {
    items.push({ label: `Lancer ${name} avec échappée (${data.faces?.[0]?.manaCost ?? data.manaCost} et ${escape} autres cartes exilées)`, onClick: cast("escape", 0, escape) });
  }
  return items;
}

/**
 * Jouer la carte avec les règles : « Jouer » pour un terrain, « Lancer » pour
 * un sort (une entrée par face jouable d'une carte scindée ou modale).
 */
export function playItems(view: GameView, card: CardView, topPayLife?: boolean, onlyFace?: number): MenuItem[] {
  const id = card.instanceId;
  const data = cardData(view, card);
  if (!id || !data) return [];
  const faces = data.faces && data.faces.length > 1 ? data.faces : null;
  // Nom affiché dans la langue du client si la traduction est connue (anglais en repli).
  const entries: { face: number | undefined; name: string; typeLine: string; manaCost: string; fuse?: true }[] = (faces ?? [{ name: data.name, typeLine: data.typeLine, manaCost: data.manaCost }]).map((f, i) => ({
    face: faces ? i : undefined,
    name: (faces ? data.localized?.faces?.[i]?.name : data.localized?.name) ?? f.name,
    typeLine: f.typeLine ?? data.typeLine,
    manaCost: f.manaCost || (faces ? "" : data.manaCost),
  }));
  // Fusion (702.102) : depuis la main, une entrée de plus pour lancer les deux moitiés ensemble (coût total).
  const inHand = view.players[view.viewerId]?.zones.hand.some((c) => c.instanceId === id) ?? false;
  if (faces && faces.length === 2 && inHand && faces.every((f) => /^Fuse\b/m.test(f.oracleText ?? ""))) {
    entries.push({ face: undefined, name: data.name, typeLine: faces[0]!.typeLine ?? data.typeLine, manaCost: faces.map((f) => f.manaCost ?? "").join(""), fuse: true });
  }
  // Les dos des cartes à transformer ne se lancent pas : seulement les faces avec un coût, ou des terrains.
  return entries
    .filter((f, i) => i === 0 || f.manaCost || /\bLand\b/.test(f.typeLine))
    .filter((f) => onlyFace === undefined || (f.face ?? 0) === onlyFace)
    .flatMap((f): MenuItem[] => {
      const face = f.fuse ? { fuse: true as const } : f.face !== undefined ? { face: f.face } : {};
      // « As ~ enters, choose a creature type » : demandé en jouant la carte.
      const askType = async (): Promise<string | null | undefined> => {
        const what = view.settings.enforceRules ? chooseTypeOf(data, f.face ?? 0) : null;
        if (!what) return undefined;
        if (what === "option") {
          const options = chooseOptionsOf(data, f.face ?? 0) ?? [];
          return ui.askChoice("Choix à l'arrivée", options.map((o) => ({ value: o })), options[0]);
        }
        if (what === "color") {
          // Terrains « Thriving » : « choose a color other than red » (seules les couleurs permises sont proposées).
          const allowed = chooseOptionsOf(data, f.face ?? 0);
          const colors = [{ value: "W", label: "Blanc" }, { value: "U", label: "Bleu" }, { value: "B", label: "Noir" }, { value: "R", label: "Rouge" }, { value: "G", label: "Vert" }].filter((c) => !allowed || allowed.includes(c.value));
          return ui.askChoice("Couleur choisie", colors, colors.some((c) => c.value === "G") ? "G" : colors[0]!.value);
        }
        if (what === "card") return ui.askChoice("Type de carte choisi", CHOOSABLE_CARD_TYPES.map((t) => ({ value: t, label: CARD_TYPE_FR[t] ?? t })), "creature");
        return ui.askChoice("Type de créature choisi", CREATURE_TYPES.map((t) => ({ value: t })), mostCommonCreatureType(stateFromView(view), view.viewerId));
      };
      if (/\bLand\b/.test(f.typeLine)) {
        const play = (untap: boolean) => async () => {
          const chosenType = await askType();
          if (chosenType === null) return;
          void act({ type: "playLand", cardId: id, ...face, ...(chosenType ? { chosenType } : {}), ...(untap ? { untap } : {}) });
        };
        // « You may reveal an Elemental card / pay 2 life. If you don't, it enters tapped. »
        const state = view.settings.enforceRules ? stateFromView(view) : null;
        const instance = state?.cards[id];
        const offer = state && instance ? entersUntappedChoice(state, view.viewerId, instance, f.face ?? 0) : null;
        if (offer) {
          const how = offer.life ? `payer ${offer.life} PV` : `révéler une carte ${offer.reveal}`;
          return [
            { label: `Jouer ${f.name} dégagé (${how})`, disabled: !offer.possible, onClick: play(true) },
            { label: `Jouer ${f.name} engagé`, onClick: play(false) },
          ];
        }
        return [{ label: `Jouer ${f.name}`, onClick: play(false) }];
      }
      // Victime et conspiration : imprimées ou données par un permanent (Ashad, the Lone Cyberman ; Rassilon, the War President).
      const grantState = view.settings.enforceRules ? stateFromView(view) : null;
      const grantCard = grantState?.cards[id];
      const history = grantState?.players[view.viewerId]?.castHistory;
      const spellGrants = grantState && grantCard ? grantedSpellKeywords(grantState, view.viewerId, f.typeLine, grantCard.zone, history?.turn === grantState.turn.number ? history.spells : []) : [];
      const grantedCasualty = spellGrants.map((k) => /^Casualty (\d+)$/.exec(k)).find(Boolean);
      const casualtyN = view.settings.enforceRules ? (casualtyPower(data, f.face ?? 0) ?? (grantedCasualty ? parseInt(grantedCasualty[1]!, 10) : null)) : null;
      const cast = (alternative: boolean, evoke?: true | "granted", exileColor?: string, kicked?: boolean | "multi" | "casualty" | "conspire" | number[], castAlt?: "dash" | "blitz" | "spectacle" | "surge" | "mutate" | "prototype" | "emerge" | "prowl" | "bestow" | "warp" | "impending", promise?: boolean, grantedAlt?: "free" | "life") => async () => {
          let x: number | undefined;
          // Kicker {X} (Verdeloth) : X se choisit aussi quand seul le kicker en contient un.
          const kickX = kicked === true && hasX(kickerInfo(data, f.face ?? 0)?.mana ?? "");
          if (hasX(f.manaCost) || kickX) {
            const value = await ui.ask("Valeur de X", "1", "number");
            if (value === null) return;
            x = Math.max(0, Math.floor(Number(value) || 0));
          }
          // Les cibles des effets que le moteur applique (quand l'hôte fait respecter les règles).
          const faceData = faces ? faces[f.face ?? 0] : data;
          // Raccord (splice onto Arcane) : les cartes de la main dont le texte s'ajoute au sort.
          const splice: string[] = [];
          let spellText = f.fuse
            ? faces!.map((h) => (h.oracleText ?? "").split("\n").filter((l) => !/^Fuse\b/i.test(l)).join("\n").replaceAll(h.name, data.name)).join("\n")
            : (faceData?.oracleText ?? data.oracleText);
          if (view.settings.enforceRules && /\bArcane\b/.test(f.typeLine)) {
            const hand = view.players[view.viewerId]?.zones.hand ?? [];
            for (const c of hand) {
              const d = c.instanceId && c.instanceId !== id ? cardData(view, c) : undefined;
              const cost = spliceCost(d);
              if (!d || !cost || !c.instanceId) continue;
              if (!confirm(`Raccorder ${cardName(view, c)} (${cost}) à ${f.name} ?`)) continue;
              splice.push(c.instanceId);
              spellText += "\n" + d.oracleText.split("\n").filter((l) => !/^Splice onto Arcane\b/i.test(l)).join("\n").replaceAll(d.name, f.name);
            }
          }
          const parsed =
            view.settings.enforceRules && /\b(Instant|Sorcery)\b/.test(f.typeLine)
              ? parseSpellEffects(spellText, f.name, { alternative })
              : null;
          // Toxic Deluge : X PV payés en coût supplémentaire.
          if (parsed?.payLifeX && x === undefined) {
            const value = await ui.ask("Valeur de X (PV à payer)", "1", "number");
            if (value === null) return;
            x = Math.max(0, Math.floor(Number(value) || 0));
          }
          // Modes avec des cibles (Ashling's Command), un coût (Spree) ou un commandant (Akroma's Will) : choisis d'abord, leurs cibles suivent.
          let modes: number[] | undefined;
          if (parsed?.modes && modesAtCast(parsed)) {
            const withCommander = view.players[view.viewerId]?.zones.battlefield.some((c) => !c.hidden && c.isCommander) ?? false;
            const picked = await ui.chooseModes(`Modes de ${f.name}`, parsed.modes.list.map((m) => m.label), parsed.modes.min, modesMax(parsed.modes, withCommander), parsed.modes.repeat);
            if (!picked) return;
            modes = picked;
          }
          // Cadeau (702.174) : l'adversaire à qui il est promis ; les cibles de « If the gift was promised » ne se choisissent que dans ce cas.
          let gift: string | undefined;
          if (promise) {
            const foes = Object.values(view.players).filter((p) => p.id !== view.viewerId && !p.hasConceded);
            if (foes.length === 1) gift = foes[0]!.id;
            else if (foes.length > 1) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: "adversaire à qui promettre le cadeau", player: true, opponent: true, choice: true }]);
              if (!chosen) return;
              gift = chosen[0]!.id;
            }
          }
          const flat = parsed && modes ? flattenModes(parsed, modes) : parsed;
          const effects = flat ? giftEffects(flat, gift !== undefined) : flat;
          // Coût supplémentaire : la créature à sacrifier (Village Rites…).
          let sacrifice: string | undefined;
          if (effects?.sacrifice) {
            const chosen = await chooseSacrifice(cardName(view, card), id, effects.sacrifice);
            if (!chosen) return;
            sacrifice = chosen;
          }
          // Kicker (702.33) : combien de fois (multikicker), et le permanent à sacrifier ou à engager pour un kicker autre qu'en mana.
          const kickInfo = kicked && kicked !== "casualty" && kicked !== "conspire" && !Array.isArray(kicked) ? (kickerInfo(data, f.face ?? 0) ?? (spellGrants.includes("Replicate") && f.manaCost ? { mana: f.manaCost, multi: true, replicate: true } : null)) : null;
          // Victime (casualty N) : la créature de force N ou plus à sacrifier (le sort est copié).
          let casualty: string | undefined;
          if (kicked === "casualty") {
            const chosen = await chooseSacrifice(cardName(view, card), id, { types: ["creature"], notTypes: [], controller: "you", minPower: casualtyN ?? 0 });
            if (!chosen) return;
            casualty = chosen;
          }
          let kickCount: number | undefined;
          if (kicked === "multi") {
            const value = await ui.ask(kickInfo?.squad ? "Combien de fois payer l'escouade ?" : "Combien de fois payer le multikicker ?", "1", "number");
            if (value === null) return;
            kickCount = Math.max(1, Math.floor(Number(value) || 1));
          }
          if (kickInfo?.sacrifice && !effects?.sacrifice) {
            const filter = parsePermanentFilterText(kickInfo.sacrifice);
            if (!filter) return;
            const chosen = await chooseSacrifice(cardName(view, card), id, { ...filter, controller: "you" });
            if (!chosen) return;
            sacrifice = chosen;
          }
          // Coût supplémentaire : le permanent dégagé à engager (New Blood, Kicker—Tap an untapped Vampire you control).
          let tapCost: string | undefined;
          const tapFilter = effects?.tapCost ?? (kickInfo?.tap && !kickInfo.replicate ? parsePermanentFilterText(kickInfo.tap) : null);
          // Réplique « Tap an untapped Dalek you control » (Exterminate!) : un permanent différent à engager par paiement.
          const replicateTap: string[] = [];
          const replicateFilter = kickInfo?.replicate && kickInfo.tap ? parsePermanentFilterText(kickInfo.tap) : null;
          if (replicateFilter) {
            while (replicateTap.length < (kickCount ?? 1)) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: `${permanentLabel(replicateFilter)} dégagé(e) à engager (${replicateTap.length + 1}/${kickCount ?? 1})`, permanent: { ...replicateFilter, controller: "you", state: "untapped" }, choice: true }]);
              if (!chosen) return;
              if (!replicateTap.includes(chosen[0]!.id)) replicateTap.push(chosen[0]!.id);
            }
          }
          // Escouade à coût en cartes (702.157a) : les cartes de la main à défausser ou du cimetière à exiler, pour chaque paiement.
          const squadCards: string[] = [];
          const squadPer = kickInfo?.squad ? (kickInfo.discard ?? kickInfo.exileGraveyard ?? 0) : 0;
          while (squadCards.length < squadPer * (kickCount ?? 1)) {
            const total = squadPer * (kickCount ?? 1);
            const chosen = await ui.chooseTargets(cardName(view, card), id, [kickInfo?.discard ? { label: `carte de ta main à défausser (escouade, ${squadCards.length + 1}/${total})`, hand: true, choice: true } : { label: `carte de ton cimetière à exiler (escouade, ${squadCards.length + 1}/${total})`, graveyard: { types: [], whose: "you" }, choice: true }]);
            if (!chosen) return;
            if (chosen[0]!.id !== id && !squadCards.includes(chosen[0]!.id)) squadCards.push(chosen[0]!.id);
          }
          // Conspiration (702.78a) : deux créatures dégagées que l'on contrôle qui partagent une couleur avec le sort.
          const conspire: string[] = [];
          if (kicked === "conspire") {
            while (conspire.length < 2) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: `créature de sa couleur à engager pour la conspiration (${conspire.length + 1}/2)`, permanent: { types: ["creature"], notTypes: [], controller: "you", state: "untapped" }, choice: true }]);
              if (!chosen) return;
              if (!conspire.includes(chosen[0]!.id)) conspire.push(chosen[0]!.id);
            }
          }
          if (tapFilter) {
            const chosen = await chooseSacrifice(cardName(view, card), id, { ...tapFilter, controller: "you" }, "engager");
            if (!chosen) return;
            tapCost = chosen;
          }
          // Coûts supplémentaires (Makeshift Mauler, Deprive, Spark Harvest…) : les cartes à choisir pour chacun, ou « or pay {N} » à la place.
          const extraCosts: { cards?: string[]; mana?: boolean }[] = [];
          for (const cost of effects?.additionalCosts ?? printedAdditionalCost(spellText)?.additional ?? []) {
            const label = extraCostLabel(cost);
            if (cost.orMana) {
              const pick = await ui.chooseModes(`${f.name} : coût supplémentaire`, [label, `Payer ${cost.orMana} à la place`], 1, 1);
              if (!pick) return;
              if (pick[0] === 1) {
                extraCosts.push({ mana: true });
                continue;
              }
            }
            const spec = extraCostSpec(cost);
            const times = cost.kind === "exileGraveyard" || cost.kind === "sacrificeMany" || cost.kind === "tapMany" || (cost.kind === "discard" && !cost.random) ? cost.count : cost.kind === "bounce" || cost.kind === "reveal" ? 1 : 0;
            const cards: string[] = [];
            while (spec && cards.length < times) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ ...spec, label: `${spec.label} (${cards.length + 1}/${times})` }]);
              if (!chosen) return;
              if (chosen[0]!.id !== id && !cards.includes(chosen[0]!.id)) cards.push(chosen[0]!.id);
            }
            extraCosts.push({ cards });
          }
          // Escalade (702.120) : une créature dégagée à engager par mode choisi au-delà du premier.
          const escalateTap: string[] = [];
          if (parsed?.escalate?.tap && modes && modes.length > 1) {
            const need = modes.length - 1;
            while (escalateTap.length < need) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: `${permanentLabel(parsed.escalate.tap)} dégagé(e) à engager (${escalateTap.length + 1}/${need})`, permanent: { ...parsed.escalate.tap, state: "untapped" }, choice: true }]);
              if (!chosen) return;
              if (!escalateTap.includes(chosen[0]!.id)) escalateTap.push(chosen[0]!.id);
            }
          }
          let targets: Target[] | undefined;
          if (effects && effects.targets.length > 0) {
            const chosen = await ui.chooseTargets(cardName(view, card), id, expandTargetSpecs(effects.targets, Object.values(view.players).filter((p) => p.id !== view.viewerId && !p.hasConceded).length, targetSlots(view)));
            if (!chosen) return;
            targets = chosen;
          }
          // Évocation « Exile a green card from your hand » : la carte à exiler.
          let evokeExile: string | undefined;
          if (exileColor) {
            const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: "carte de ta main à exiler (de la bonne couleur)", hand: true, choice: true }]);
            if (!chosen) return;
            evokeExile = chosen[0]!.id;
          }
          // Invigorate : l'adversaire qui gagne les PV du coût alternatif.
          let lifeOpponent: string | undefined;
          if (alternative && effects?.alternativeOpponentLife) {
            const foes = Object.values(view.players).filter((p) => p.id !== view.viewerId && !p.hasConceded);
            if (foes.length > 1) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: `adversaire qui gagne ${effects.alternativeOpponentLife} PV`, player: true, opponent: true, choice: true }]);
              if (!chosen) return;
              lifeOpponent = chosen[0]!.id;
            }
          }
          const chosenType = await askType();
          if (chosenType === null) return;
          // Bataille : son contrôleur choisit l'adversaire qui la protège.
          let protector: string | undefined;
          if (view.settings.enforceRules && /\bBattle\b/.test(f.typeLine)) {
            const foes = Object.values(view.players).filter((p) => p.id !== view.viewerId && !p.hasConceded);
            if (foes.length === 1) protector = foes[0]!.id;
            else if (foes.length > 1) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: "adversaire qui protège la bataille", player: true, opponent: true, choice: true }]);
              if (!chosen) return;
              protector = chosen[0]!.id;
            }
          }
          // Saga avec lecture anticipée : le chapitre de départ.
          let chapter: number | undefined;
          const chapters = view.settings.enforceRules ? sagaChapters(data, f.face ?? 0) : 0;
          if (chapters > 0 && (grantState ? hasReadAhead(grantState, view.viewerId, faceData?.oracleText ?? data.oracleText) : /\bRead ahead\b/i.test(faceData?.oracleText ?? data.oracleText))) {
            const value = await ui.ask(`Lecture anticipée : chapitre de départ (1 à ${chapters})`, "1", "number");
            if (value === null) return;
            chapter = Math.max(1, Math.min(chapters, Math.floor(Number(value) || 1)));
          }
          // Improvise : les artefacts engagés pour payer le coût générique.
          const improvise: string[] = [];
          if (view.settings.enforceRules && /^Improvise\b/m.test(faceData?.oracleText ?? data.oracleText)) {
            const mine = view.players[view.viewerId]?.zones.battlefield.filter((c) => !c.hidden && !c.tapped && /\bArtifact\b/.test((cardData(view, c)?.typeLine ?? ""))).length ?? 0;
            if (mine > 0) {
              const value = await ui.ask(`Improvise : combien d'artefacts engager (0 à ${mine}) ?`, "0", "number");
              if (value === null) return;
              const n = Math.max(0, Math.min(mine, Math.floor(Number(value) || 0)));
              while (improvise.length < n) {
                const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: `artefact à engager (${improvise.length + 1}/${n})`, permanent: { types: ["artifact"], notTypes: [], controller: "you", state: "untapped" }, choice: true }]);
                if (!chosen) return;
                if (!improvise.includes(chosen[0]!.id)) improvise.push(chosen[0]!.id);
              }
            }
          }
          // Fouille (delve) : les cartes de son cimetière exilées pour payer {1} chacune.
          const delve: string[] = [];
          if (view.settings.enforceRules && /^Delve\b/m.test(faceData?.oracleText ?? data.oracleText)) {
            const mine = (view.players[view.viewerId]?.zones.graveyard ?? []).filter((c) => c.instanceId !== id).length;
            if (mine > 0) {
              const value = await ui.ask(`Fouille : combien de cartes de ton cimetière exiler (0 à ${mine}) ?`, "0", "number");
              if (value === null) return;
              const n = Math.max(0, Math.min(mine, Math.floor(Number(value) || 0)));
              while (delve.length < n) {
                const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: `carte de ton cimetière à exiler (${delve.length + 1}/${n})`, graveyard: { types: [], whose: "you" }, choice: true }]);
                if (!chosen) return;
                if (chosen[0]!.id !== id && !delve.includes(chosen[0]!.id)) delve.push(chosen[0]!.id);
              }
            }
          }
          // Convoke : les créatures engagées pour payer {1} ou un mana de leur couleur.
          const convoke: string[] = [];
          if (view.settings.enforceRules && (/^Convoke\b/m.test(faceData?.oracleText ?? data.oracleText) || spellGrants.includes("Convoke"))) {
            const mine = view.players[view.viewerId]?.zones.battlefield.filter((c) => !c.hidden && !c.tapped && /\bCreature\b/.test(cardData(view, c)?.typeLine ?? "")).length ?? 0;
            if (mine > 0) {
              const value = await ui.ask(`Convoke : combien de créatures engager (0 à ${mine}) ?`, "0", "number");
              if (value === null) return;
              const n = Math.max(0, Math.min(mine, Math.floor(Number(value) || 0)));
              while (convoke.length < n) {
                const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: `créature à engager (${convoke.length + 1}/${n})`, permanent: { types: ["creature"], notTypes: [], controller: "you", state: "untapped" }, choice: true }]);
                if (!chosen) return;
                if (!convoke.includes(chosen[0]!.id)) convoke.push(chosen[0]!.id);
              }
            }
          }
          // Une aura : ce qu'elle va enchanter.
          const aura = view.settings.enforceRules && !effects ? auraTarget(f.typeLine, faceData?.oracleText ?? data.oracleText) : null;
          if (aura?.permanent || aura?.player || aura?.graveyard) {
            const chosen = await ui.chooseTargets(cardName(view, card), id, [aura]);
            if (!chosen) return;
            targets = chosen;
          }
          // Aide (assist) : la part payée par le joueur qui l'a proposée.
          let assist: { playerId: string; amount: number } | undefined;
          const offer = view.players[view.viewerId]?.assistOffer;
          if (offer && offer.turn === view.turn.number && /^Assist\b/m.test(faceData?.oracleText ?? data.oracleText)) {
            const value = await ui.ask(`Aide de ${view.players[offer.from]?.name} : combien de mana générique lui faire payer (0 à ${offer.amount}) ?`, String(offer.amount), "number");
            if (value === null) return;
            const n = Math.max(0, Math.min(offer.amount, Math.floor(Number(value) || 0)));
            if (n > 0) assist = { playerId: offer.from, amount: n };
          }
          // Émergence : la créature à sacrifier (le coût baisse de sa valeur de mana).
          if (castAlt === "emerge") {
            const chosen = await chooseSacrifice(cardName(view, card), id, { types: ["creature"], notTypes: [], controller: "you" });
            if (!chosen) return;
            sacrifice = chosen;
          }
          // Grâce : la créature à enchanter.
          if (castAlt === "bestow") {
            const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: "créature à enchanter", permanent: { types: ["creature"], notTypes: [] } }]);
            if (!chosen) return;
            targets = chosen;
          }
          // Mutation : la créature non-Humain (qu'on possède) sur laquelle muter.
          if (castAlt === "mutate") {
            const chosen = await ui.chooseTargets(cardName(view, card), id, [mutateTarget()]);
            if (!chosen) return;
            targets = chosen;
          }
          const castAction: GameAction = {
            type: "castSpell",
            cardId: id,
            ...face,
            ...(x !== undefined ? { x } : {}),
            ...(targets ? { targets } : {}),
            ...(sacrifice ? { sacrifice } : {}),
            ...(tapCost ? { tapCost } : {}),
            ...(extraCosts.length > 0 ? { extraCosts } : {}),
            ...(escalateTap.length > 0 ? { escalateTap } : {}),
            ...(alternative ? { alternative } : {}),
            ...(castAlt ? { castAlt } : {}),
            ...(assist ? { assist } : {}),
            ...(splice.length > 0 ? { splice } : {}),
            ...(chapter !== undefined ? { chapter } : {}),
            ...(evoke ? { evoke } : {}),
            ...(kicked && kicked !== "casualty" && kicked !== "conspire" && !Array.isArray(kicked) ? { kicked: true } : {}),
            ...(replicateTap.length > 0 ? { replicateTap } : {}),
            ...(squadCards.length > 0 ? { squadCards } : {}),
            ...(conspire.length > 0 ? { conspire } : {}),
            ...(Array.isArray(kicked) ? { kickers: kicked } : {}),
            ...(casualty ? { casualty } : {}),
            ...(kickCount ? { kickCount } : {}),
            ...(gift ? { gift } : {}),
            ...(evokeExile ? { evokeExile } : {}),
            ...(lifeOpponent ? { lifeOpponent } : {}),
            ...(topPayLife ? { topPayLife } : {}),
            ...(grantedAlt ? { grantedAlt } : {}),
            ...(chosenType ? { chosenType } : {}),
            ...(protector ? { protector } : {}),
            ...(modes ? { modes } : {}),
            ...(improvise.length > 0 ? { improvise } : {}),
            ...(delve.length > 0 ? { delve } : {}),
            ...(convoke.length > 0 ? { convoke } : {}),
          };
          const payWith = await chooseManaSources(view, `Payer ${f.name}`, castAction, id);
          if (payWith === null) return;
          void act(payWith ? { ...castAction, payWith } : castAction);
      };
      if (f.fuse) return [{ label: `Lancer ${f.name} fusionnée ${f.manaCost}`, onClick: cast(false) }];
      const items: MenuItem[] = [{ label: `Lancer ${f.name}${f.manaCost ? ` ${f.manaCost}` : ""}`, onClick: cast(false) }];
      // Coût alternatif (Baleful Mastery) : une seconde entrée.
      const faceText = (faces ? faces[f.face ?? 0]?.oracleText : data.oracleText) ?? "";
      const altEffects = view.settings.enforceRules && /\b(Instant|Sorcery)\b/.test(f.typeLine) ? parseSpellEffects(faceText, f.name) : undefined;
      const alt = altEffects?.alternativeCost;
      if (alt && altEffects?.alternativeIf === "commander") items.push({ label: `Lancer ${f.name} sans payer son coût (si tu contrôles un commandant)`, onClick: cast(true) });
      // Surcharge (Cyclonic Rift) : « target » devient « each », sans cible à choisir.
      else if (alt && altEffects?.overload) items.push({ label: `Lancer ${f.name} avec surcharge ${alt}`, onClick: cast(true) });
      // Éveil (Planar Outburst) : le terrain ciblé devient une créature 0/0 avec N marqueurs +1/+1.
      else if (alt && altEffects?.awaken) items.push({ label: `Lancer ${f.name} avec éveil ${altEffects.awaken} ${alt}`, onClick: cast(true) });
      // Snuff Out : 4 PV à la place du coût de mana, si l'on contrôle un Marais.
      else if (alt && altEffects?.alternativeLife) items.push({ label: `Lancer ${f.name} en payant ${altEffects.alternativeLife} PV (coût alternatif)`, onClick: cast(true) });
      // Invigorate : un adversaire gagne des PV à la place du coût de mana.
      else if (alt && altEffects?.alternativeOpponentLife) items.push({ label: `Lancer ${f.name} en faisant gagner ${altEffects.alternativeOpponentLife} PV à un adversaire (coût alternatif)`, onClick: cast(true) });
      // Force of Vigor : exiler une carte de la couleur demandée de sa main à la place du coût de mana.
      else if (alt && altEffects?.alternativeExileColor) items.push({ label: `Lancer ${f.name} en exilant une carte de ta main (coût alternatif)`, onClick: cast(true, undefined, altEffects.alternativeExileColor) });
      else if (alt) items.push({ label: `Lancer ${f.name} pour ${alt} (coût alternatif)`, onClick: cast(true) });
      // Omniscience, One with the Multiverse, Demon of Fate's Design : coût alternatif donné par un permanent.
      if (view.settings.enforceRules && !topPayLife) {
        const state = stateFromView(view);
        const instance = state.cards[id];
        for (const grant of instance ? grantedAltCosts(state, view.viewerId, instance, f.typeLine) : []) {
          const by = cardName(view, grant.source as unknown as CardView);
          if (grant.cost === "free") items.push({ label: `Lancer ${f.name} sans payer son coût de mana (${by})`, onClick: cast(false, undefined, undefined, undefined, undefined, undefined, "free") });
          else items.push({ label: `Lancer ${f.name} en payant des PV égaux à sa valeur de mana (${by})`, onClick: cast(false, undefined, undefined, undefined, undefined, undefined, "life") });
        }
      }
      // Kicker : le coût supplémentaire facultatif, payé en lançant le sort.
      // Ian Chesterton : réplique donnée, de coût égal au coût de mana du sort.
      const kicker = view.settings.enforceRules ? (kickerInfo(data, f.face ?? 0) ?? (spellGrants.includes("Replicate") && f.manaCost ? { mana: f.manaCost, multi: true, replicate: true } : null)) : null;
      if (casualtyN !== null) items.push({ label: `Lancer ${f.name} avec victime ${casualtyN} (sacrifier une créature pour le copier)`, onClick: cast(false, undefined, undefined, "casualty") });
      // Conspiration (702.78a) : imprimée ou donnée (Rassilon, the War President).
      if (view.settings.enforceRules && (/^Conspire\b/m.test(data.faces?.[f.face ?? 0]?.oracleText ?? data.oracleText) || spellGrants.includes("Conspire"))) {
        items.push({ label: `Lancer ${f.name} avec conspiration (engager deux créatures de sa couleur pour le copier)`, onClick: cast(false, undefined, undefined, "conspire") });
      }
      if (kicker?.replicate) items.push({ label: `Lancer ${f.name} avec réplique ${kicker.mana ?? `(engager un ${kicker.tap ?? "permanent"} par paiement)`} (une copie par paiement)`, onClick: cast(false, undefined, undefined, "multi") });
      else if (kicker?.squad) items.push({ label: `Lancer ${f.name} avec escouade ${[kicker.mana, kicker.discard ? `défausser ${kicker.discard} carte(s)` : "", kicker.exileGraveyard ? `exiler ${kicker.exileGraveyard} cartes de ton cimetière` : ""].filter(Boolean).join(", ")} (un jeton copie par paiement)`, onClick: cast(false, undefined, undefined, "multi") });
      else if (kicker?.multi) items.push({ label: `Lancer ${f.name} avec multikicker ${kicker.mana} (autant de fois que voulu)`, onClick: cast(false, undefined, undefined, "multi") });
      else if (kicker?.buyback) items.push({ label: `Lancer ${f.name} avec rachat ${kicker.mana}`, onClick: cast(false, undefined, undefined, true) });
      // Plusieurs kickers (702.33b) : l'un, l'autre ou les deux.
      else if (kicker?.options) {
        kicker.options.forEach((cost, i) => items.push({ label: `Lancer ${f.name} avec kicker ${cost}`, onClick: cast(false, undefined, undefined, [i]) }));
        items.push({ label: `Lancer ${f.name} avec les deux kickers (${kicker.options.join(" et ")})`, onClick: cast(false, undefined, undefined, kicker.options.map((_, i) => i)) });
      } else if (kicker?.mana) items.push({ label: `Lancer ${f.name} avec kicker ${kicker.mana}`, onClick: cast(false, undefined, undefined, true) });
      else if (kicker?.sacrifice) items.push({ label: `Lancer ${f.name} avec kicker (sacrifier un(e) ${kicker.sacrifice})`, onClick: cast(false, undefined, undefined, true) });
      else if (kicker?.tap) items.push({ label: `Lancer ${f.name} avec kicker (engager un(e) ${kicker.tap} dégagé(e))`, onClick: cast(false, undefined, undefined, true) });
      // Cadeau (702.174) : promis à un adversaire en lançant le sort.
      const giftLine = view.settings.enforceRules ? /^Gift (an? [^(\n]+?)\s*(?:\(|$)/m.exec(faceText) : null;
      if (giftLine) items.push({ label: `Lancer ${f.name} en promettant un cadeau (${giftLabel(giftLine[1]!)})`, onClick: cast(false, undefined, undefined, undefined, undefined, true) });
      // Précipitation, blitz, spectacle, déferlement : coûts alternatifs de mot-clé.
      if (view.settings.enforceRules) {
        const words = { dash: "précipitation (dash)", blitz: "blitz", spectacle: "spectacle", surge: "déferlement (surge)", mutate: "mutation", prototype: "prototype", emerge: "émergence (emerge)", prowl: "rôder (prowl)", bestow: "grâce (bestow)", warp: "distorsion (warp)", impending: "imminence (impending)" } as const;
        for (const kind of ["dash", "blitz", "spectacle", "surge", "mutate", "prototype", "emerge", "prowl", "bestow", "warp", "impending"] as const) {
          const cost = keywordAltCost(data, f.face ?? 0, kind);
          if (cost) items.push({ label: `Lancer ${f.name} avec ${words[kind]} ${cost}`, onClick: cast(false, undefined, undefined, undefined, kind) });
        }
      }
      // Morph, mégamorphe : lancée face cachée pour {3}.
      if (view.settings.enforceRules && card.zone === "hand" && morphInfo(data, f.face ?? 0)) {
        items.push({ label: `Lancer ${f.name} face cachée pour {3} (${morphInfo(data, f.face ?? 0)!.disguise ? "déguisement" : morphInfo(data, f.face ?? 0)!.mega ? "mégamorphe" : "morph"})`, onClick: () => void act({ type: "castMorph", cardId: id }) });
      }
      // Évocation : la sienne, et celle que donne Ashling (sacrifiée en arrivant).
      if (view.settings.enforceRules && card.zone === "hand") {
        const evoke = evokeOptions(stateFromView(view), view.viewerId, data, f.face ?? 0, true);
        const label = (c: { mana: string; exileColor?: string }) => (c.exileColor ? "en exilant une carte de ta main" : `pour ${c.mana}`);
        if (evoke.printed) items.push({ label: `Évoquer ${f.name} ${label(evoke.printed)}`, onClick: cast(false, true, evoke.printed.exileColor) });
        if (evoke.granted && evoke.granted.mana !== evoke.printed?.mana) {
          items.push({ label: `Évoquer ${f.name} pour ${evoke.granted.mana} (donné par un autre permanent)`, onClick: cast(false, "granted") });
        }
      }
      return items;
    });
}

/** Le cadeau promis (702.174d-i), en français. */
function giftLabel(kind: string): string {
  const k = kind.trim().toLowerCase();
  return k === "a card" ? "une carte" : k === "a tapped fish" ? "un Poisson engagé" : k === "a food" ? "un jeton Nourriture" : k === "a treasure" ? "un Trésor" : k === "an extra turn" ? "un tour supplémentaire" : k === "an octopus" ? "un Poulpe 8/8" : kind;
}
