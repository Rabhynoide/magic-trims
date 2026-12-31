import { characteristics, withLayerScope } from "./layers.js";
import { blocagesDelegues } from "./combat-choisi.js";
import { motChoisi } from "./en-arrivant.js";
import { cardEffects, type CardEffectInfo } from "./card-effects.js";
import { keywordBadges, type KeywordBadge } from "./keyword-badges.js";
import { nomDuSecteur, type Secteur } from "./secteurs.js";

export { withLayerScope };
import { blockLimit, canAttack, creatureStats, isCreature } from "./combat.js";
import { attackTaxFor, cardTypeLine, handGrantedAbilities, morphInfo, noLoseAtZeroLife } from "./statics.js";
import { buildRecap, type GameRecap } from "./recap.js";
import { areTeammates, evaluateOutcome, type Outcome } from "./modes.js";
import { activeTurnControl, controlledToAct } from "./clock.js";
import { MANA_LABELS, type ManaType } from "./mana.js";
import { canSee, cardName, handSizeDiscards, trueCardName } from "./reducer.js";
import {
  HIDDEN_ORDERED_ZONES,
  PLAYER_ZONES,
  type CardData,
  type CardInstance,
  type CardInstanceId,
  type GameState,
  type LogEntry,
  type PlayerId,
  type PlayerState,
  type PlayerZone,
  type ReplacementOption,
} from "./types.js";

/** Une carte que le joueur voit. */
export interface VisibleCardView extends CardInstance {
  hidden: false;
  /** Ce que les couches (613) changent aux capacités et au nom d'un permanent : capacités imprimées perdues, capacités activées gagnées, nom. */
  /** Effets qui modifient ce permanent en ce moment (temporaires ou conférés), avec source et durée. */
  effects?: CardEffectInfo[];
  /** Capacités à mot-clé qu'a la créature en ce moment (icônes de la table). */
  keywords?: KeywordBadge[];
  layered?: { noPrinted: boolean; abilities: string[]; textBox?: string[]; name?: string; typeLine?: string };
  /** Pendant la déclaration des attaquants : la créature du joueur actif peut-elle attaquer (mal d'invocation, défenseur, effets) ? */
  canAttack?: boolean;
  /** Pendant la déclaration des bloqueurs : combien d'attaquants cette créature peut bloquer, si c'est plus d'un (« can block an additional creature »). */
  blockLimit?: number;
}

const effetDeSecteur = (s: Secteur): CardEffectInfo => ({ temporary: false, kind: "other", badge: nomDuSecteur(s), label: `Secteur ${nomDuSecteur(s).toLowerCase()}`, duration: "tant qu'un sculpteur d'espace est sur le champ de bataille" });

/** Une carte dont le joueur ne connaît pas l'identité. */
interface HiddenCardView {
  hidden: true;
  /** `null` dans une bibliothèque : on ne doit pas pouvoir suivre une carte cachée. */
  instanceId: CardInstanceId | null;
  ownerId: PlayerId;
  controllerId: PlayerId;
  zone: CardInstance["zone"];
  tapped: boolean;
  faceDown: boolean;
  counters: Record<string, number>;
  attachedTo?: CardInstanceId;
  damage?: number;
  /** Créature face cachée sur le champ de bataille : sa force et son endurance sont publiques (2/2 de base, 708.2). */
  faceDownStats?: { power: number; toughness: number };
  /** Face cachée par déguisement : la parade {2} est publique (702.168), donc on l'affiche comme la carte de rappel « Une créature mystérieuse ». */
  disguise?: true;
  /** Créature face cachée : son secteur (Space Beleren). */
  effects?: CardEffectInfo[];
  /** Créature face cachée : les capacités que des effets lui donnent sont publiques. */
  keywords?: KeywordBadge[];
}

export type CardView = VisibleCardView | HiddenCardView;

export interface PlayerView extends Omit<PlayerState, "zones"> {
  zones: Record<PlayerZone, CardView[]>;
  /** Cartes à défausser au nettoyage pour revenir à la taille maximale de main. */
  handSizeDiscards?: number;
}

/**
 * Ce qu'un joueur a le droit de voir de la partie. C'est ce que le serveur
 * envoie à chaque client : jamais l'état complet.
 */
export interface GameView {
  id: string;
  version: number;
  viewerId: PlayerId;
  /** Vue d'un spectateur (`SPECTATOR_ID`) : seulement ce que tout le monde voit, aucune action possible. */
  spectator?: true;
  /** Tour contrôlé par un autre joueur (722) ; `viewingAs` : le contrôleur voit la partie comme le joueur contrôlé (`viewerId` vaut alors ce joueur). */
  /** Pendant qu'il joue pour un joueur contrôlé (722), la propre main du contrôleur (`players[viewerId]` est alors celle du joueur contrôlé). */
  ownHand?: CardView[];
  turnControl?: { controllerId: PlayerId; controlledId: PlayerId; viewingAs?: PlayerId };
  settings: GameState["settings"];
  turnOrder: PlayerId[];
  teams: PlayerId[][];
  archenemyId?: PlayerId;
  /** Le monarque, s'il y en a un. */
  monarch?: PlayerId;
  /** Impact Resonance : les blessures du tour par source et destinataire (publiques), pour savoir combien de cibles proposer. */
  blessuresParPaire?: GameState["blessuresParPaire"];
  /** Dernière révélation publique à ce joueur (#366) : cartes montrées, avec le joueur qui les révèle. */
  reveal?: { seq: number; playerId: PlayerId; label?: string; cards: VisibleCardView[] };
  /** L'initiative (725). */
  initiative?: PlayerId;
  /** Jour ou nuit (726). */
  dayNight?: "day" | "night";
  turn: GameState["turn"];
  priority: GameState["priority"];
  combat: GameState["combat"];
  players: Record<PlayerId, PlayerView>;
  stack: CardView[];
  /** Joueurs qui doivent encore ordonner leurs capacités déclenchées simultanées (règle 603.3b). */
  triggerOrder?: GameState["triggerOrder"];
  commanderChoices?: GameState["commanderChoices"];
  /** `castFirst` : cartes de la file que le même joueur peut lancer avant celle proposée (608.2g, Jace, Architect of Thought −8). */
  pendingCast?: GameState["pendingCast"] & { castFirst?: CardInstanceId[] };
  /** Psychic Paper : un joueur doit choisir un nom et un type de créature. */
  nameTypeChoice?: GameState["nameTypeChoice"];
  /** Règle 704.5j : légendes de même nom, le joueur choisit laquelle garder. */
  legendChoices?: GameState["legendChoices"];
  pendingMana?: GameState["pendingMana"];
  /** Règle 616.1 : le joueur concerné choisit quel effet de remplacement appliquer en premier. */
  replacementChoice?: Pick<NonNullable<GameState["replacementChoice"]>, "playerId" | "what" | "recommended" | "kind"> & {
    /** `card` : la carte que l'option désigne, pour l'afficher en image (seulement si le joueur qui regarde peut la voir). */
    options: (ReplacementOption & { card?: VisibleCardView })[];
  };
  /** Déclaration des attaquants du joueur qui regarde : par défenseur, le nombre de symboles phyrexians de la taxe d'attaque par créature (Norn's Annex : {W/P}, 107.4f). */
  attackTaxPhyrexian?: Record<PlayerId, number>;
  /** Master Warcraft, Brutal Hordechief : défenseur → le joueur qui déclare ses bloqueurs à sa place. */
  blocagesDelegues?: Record<PlayerId, PlayerId>;
  /** Variante Planechase. */
  planarDeck: CardView[];
  plane: CardView[];
  /** Joueurs éliminés et vainqueurs éventuels. */
  outcome: Outcome;
  /** Récapitulatif de fin de partie (éliminations, blessures, plus gros tour, carte MVP), seulement quand la partie a un vainqueur. */
  recap?: GameRecap;
  /** Données des seules cartes visibles par ce joueur. */
  cardData: Record<string, CardData>;
  log: LogEntry[];
}

/**
 * La vue d'un joueur. Les caractéristiques des permanents (couches 613) ne dépendent pas du joueur : pour plusieurs
 * vues d'un même état, les appeler dans un seul `withLayerScope(g, …)` les calcule une seule fois.
 */
export function viewFor(g: GameState, viewerId: PlayerId): GameView {
  // Tour contrôlé (722) : quand c'est à lui de jouer pour le joueur contrôlé, le contrôleur voit la partie de son point de vue
  // (sa main, ses choix) ; le moteur transmet ses actions au joueur contrôlé. `controlledView` dit à l'interface de qui il s'agit.
  const control = activeTurnControl(g);
  const acting = control && viewerId === control.controllerId ? controlledToAct(g) : null;
  const view = withLayerScope(g, () => buildView(g, acting ?? viewerId));
  if (control) view.turnControl = { ...control, ...(acting ? { viewingAs: acting } : {}) };
  // 722 : le contrôleur garde la vue de sa propre main pendant qu'il joue celle du joueur contrôlé.
  if (acting) {
    const own = withLayerScope(g, () => buildView(g, viewerId));
    view.ownHand = own.players[viewerId]?.zones.hand ?? [];
    Object.assign(view.cardData, own.cardData);
  }
  return view;
}

function buildView(g: GameState, viewerId: PlayerId): GameView {
  const cardData: Record<string, CardData> = {};

  const viewCard = (id: CardInstanceId): CardView => {
    const card = g.cards[id]!;
    if (canSee(g, card, viewerId)) {
      const data = g.cardData[card.cardId];
      if (data) cardData[data.id] = data;
      // Salles, prototype, grâce : la carte d'origine (déverrouiller une porte lit ses deux moitiés).
      const original = card.originalCardId ? g.cardData[card.originalCardId] : undefined;
      if (original) cardData[original.id] = original;
      const salle = data?.salle && !card.faceDown ? g.cardData[data.salle] : undefined;
      if (salle) cardData[salle.id] = salle;
      const view: VisibleCardView = { ...structuredClone(card), hidden: false };
      // Une résolution interrompue garde des informations internes (cartes regardées, retenues par « this way »).
      delete view.pause;
      // The Toymaker's Trap : le nombre choisi en secret (`secretNumberKey(i, 0)`) n'est connu que de son contrôleur.
      if (view.choices && card.controllerId !== viewerId) {
        for (const k of Object.keys(view.choices)) if (Number(k) <= -55000 && Number(k) > -56000 && -Number(k) % 10 === 0) delete view.choices[Number(k)];
      }
      // Stalking Leonin : l'adversaire choisi en secret ; conseil secret : les votes exprimés avant la révélation.
      if (card.controllerId !== viewerId && !card.secretRevealed) delete view.secretPlayer;
      if (view.choices && card.secretVotes) {
        for (const k of Object.keys(view.choices)) if (Number(k) <= -25000 && Number(k) > -26000) delete view.choices[Number(k)];
      }
      // Jo Grant : capacités données aux cartes de la main (recyclage).
      if (card.zone === "hand") {
        const given = handGrantedAbilities(g, card);
        if (given.length > 0) view.layered = { noPrinted: false, abilities: given };
      }
      if (card.zone === "battlefield" && !card.faceDown) {
        const st = characteristics(g, card);
        const printedLine = data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
        const typeLine = cardTypeLine(g, card);
        if (st.noPrinted || st.abilities.length > 0 || st.textBox || st.name || typeLine !== printedLine) {
          view.layered = { noPrinted: st.noPrinted, abilities: [...st.abilities], ...(st.textBox ? { textBox: [...st.textBox] } : {}), ...(st.name ? { name: st.name } : {}), ...(typeLine !== printedLine ? { typeLine } : {}) };
        }
      }
      if (card.zone === "battlefield" && isCreature(g, card)) {
        const keywords = keywordBadges(g, card);
        if (keywords.length > 0) view.keywords = keywords;
      }
      const effects = cardEffects(g, card);
      // Stalking Leonin : son contrôleur voit l'adversaire choisi en secret ; tout le monde le voit une fois révélé.
      if (card.zone === "battlefield" && card.secretPlayer && (card.controllerId === viewerId || card.secretRevealed)) {
        const who = g.players[card.secretPlayer]?.name ?? "?";
        effects.push({ temporary: false, kind: "other", badge: who, label: card.secretRevealed ? `Joueur choisi (révélé) : ${who}` : `Joueur choisi en secret : ${who}`, duration: "tant que ce permanent reste sur le champ de bataille" });
      }
      // Joueur choisi ouvertement par une machination (Bow to My Command) ou un permanent (Sower of Discord).
      if (card.chosenPlayers?.length && (card.zone === "battlefield" || card.zone === "command")) {
        const who = card.chosenPlayers.map((id) => g.players[id]?.name ?? "?").join(", ");
        effects.push({ temporary: false, kind: "other", badge: who, label: `Joueur choisi : ${who}`, duration: card.zone === "command" ? "tant que cette machination est face visible" : "tant que ce permanent reste sur le champ de bataille" });
      }
      if (card.couleursChoisies?.length && card.zone === "battlefield") {
        const couleurs = card.couleursChoisies.map((c) => MANA_LABELS[c as ManaType]).join(", ");
        effects.push({ temporary: false, kind: "other", badge: "Couleurs", label: `Couleurs choisies : ${couleurs}`, duration: "tant que ce permanent reste sur le champ de bataille" });
      }
      if (card.directionChoisie && card.zone === "battlefield") {
        effects.push({ temporary: false, kind: "other", badge: card.directionChoisie === "left" ? "Gauche" : "Droite", label: `Direction choisie : ${card.directionChoisie === "left" ? "gauche" : "droite"}`, duration: "tant que ce permanent reste sur le champ de bataille" });
      }
      // Archangel of Strife : ce que chaque joueur a choisi pendant son arrivée.
      if (card.choixDesJoueurs && card.zone === "battlefield") {
        const choix = Object.entries(card.choixDesJoueurs).map(([id, mot]) => `${g.players[id]?.name ?? "?"} (${motChoisi(mot)})`).join(", ");
        effects.push({ temporary: false, kind: "other", badge: "Choix", label: `Choix des joueurs : ${choix}`, duration: "tant que ce permanent reste sur le champ de bataille" });
      }
      if (card.secteur && card.zone === "battlefield") effects.push(effetDeSecteur(card.secteur));
      if (effects.length > 0) view.effects = effects;
      // L'interface ne propose comme attaquants que les créatures qui le peuvent (information publique : mal d'invocation, défenseur…).
      if (g.turn.step === "declareAttackers" && card.zone === "battlefield" && isCreature(g, card) && (card.controllerId === g.turn.activePlayerId || areTeammates(g, card.controllerId, g.turn.activePlayerId))) {
        view.canAttack = canAttack(g, card);
      }
      // Borné au nombre d'attaquants (« any number of creatures » n'a pas de limite, et l'infini ne passe pas en JSON).
      if (g.turn.step === "declareBlockers" && g.combat && card.zone === "battlefield" && !g.combat.attackers[card.instanceId] && isCreature(g, card)) {
        const limit = Math.min(blockLimit(g, card), Object.keys(g.combat.attackers).length);
        if (limit > 1) view.blockLimit = limit;
      }
      return view;
    }
    const hidden: HiddenCardView = {
      hidden: true,
      instanceId: HIDDEN_ORDERED_ZONES.has(card.zone) ? null : card.instanceId,
      ownerId: card.ownerId,
      controllerId: card.controllerId,
      zone: card.zone,
      tapped: card.tapped,
      faceDown: card.faceDown,
      counters: { ...card.counters },
    };
    if (card.damage) hidden.damage = card.damage;
    if (card.faceDown && card.zone === "battlefield" && isCreature(g, card)) {
      const keywords = keywordBadges(g, card);
      if (keywords.length > 0) hidden.keywords = keywords;
    }
    if (card.faceDown && card.zone === "battlefield") {
      hidden.faceDownStats = creatureStats(g, card);
      // Déguisement et dissimulation (701.58) : la face cachée a la défense talismanique {2}.
      if (card.manifested === "cloak" || morphInfo(g.cardData[card.cardId], card.faceIndex)?.disguise) hidden.disguise = true;
    }
    if (card.attachedTo) hidden.attachedTo = card.attachedTo;
    // Space Beleren : le secteur d'une créature face cachée est public (702.158).
    if (card.secteur && card.zone === "battlefield") hidden.effects = [effetDeSecteur(card.secteur)];
    return hidden;
  };

  const players: Record<PlayerId, PlayerView> = {};
  for (const id of g.turnOrder) {
    const { zones, ...rest } = g.players[id]!;
    const viewZones = {} as Record<PlayerZone, CardView[]>;
    for (const zone of PLAYER_ZONES) viewZones[zone] = (zones[zone] ?? []).map(viewCard);
    players[id] = { ...structuredClone(rest), zones: viewZones };
    // Miracle : seul le joueur sait qu'il peut révéler sa première carte piochée (information cachée).
    if (id !== viewerId) delete players[id].miracleOffer;
    // Arrêts et passage automatique : réglages privés, seule la vue de leur propriétaire les reçoit.
    if (id !== viewerId) {
      delete players[id].priorityStops;
      delete players[id].autoPass;
    }
    const discards = handSizeDiscards(g, id);
    if (discards > 0) players[id].handSizeDiscards = discards;
  }

  const view: GameView = {
    id: g.id,
    version: g.version,
    viewerId,
    settings: { ...g.settings },
    turnOrder: [...g.turnOrder],
    teams: g.teams.map((t) => [...t]),
    turn: { ...g.turn },
    priority: g.priority ? structuredClone(g.priority) : null,
    combat: g.combat ? structuredClone(g.combat) : null,
    players,
    stack: g.stack.map(viewCard),
    planarDeck: g.planarDeck.map(viewCard),
    plane: g.plane.map(viewCard),
    outcome: evaluateOutcome(g, (id) => noLoseAtZeroLife(g, id)),
    cardData,
    log: g.log.map((e) => ({ ...e })),
  };
  if (view.outcome.winners) {
    const recap = buildRecap(g, view.outcome.eliminated);
    if (recap) view.recap = recap;
  }
  if (g.archenemyId) view.archenemyId = g.archenemyId;
  if (g.monarch) view.monarch = g.monarch;
  if (g.blessuresParPaire?.turn === g.turn.number) view.blessuresParPaire = structuredClone(g.blessuresParPaire);
  if (g.reveal && g.reveal.to.includes(viewerId)) {
    for (const c of g.reveal.cards) {
      const data = g.cardData[c.cardId];
      if (data) cardData[data.id] = data;
    }
    view.reveal = { seq: g.reveal.seq, playerId: g.reveal.playerId, ...(g.reveal.label ? { label: g.reveal.label } : {}), cards: g.reveal.cards.map((c) => ({ ...structuredClone(c), hidden: false as const })) };
  }
  if (g.turn.step === "declareAttackers" && g.combat && !g.combat.attackersDeclared && g.turn.activePlayerId === viewerId) {
    const tax: Record<PlayerId, number> = {};
    for (const id of g.turnOrder) {
      if (id === viewerId) continue;
      const n = attackTaxFor(g, id).mana.match(/\{[WUBRG]\/P\}/g)?.length ?? 0;
      if (n > 0) tax[id] = n;
    }
    if (Object.keys(tax).length > 0) view.attackTaxPhyrexian = tax;
  }
  const delegues = blocagesDelegues(g);
  if (delegues) view.blocagesDelegues = delegues;
  if (g.initiative) view.initiative = g.initiative;
  if (g.dayNight) view.dayNight = g.dayNight;
  // 603.3 : l'ordre se choisit après le lancer en attente (#626).
  if (g.triggerOrder?.length && !g.pendingCast) view.triggerOrder = structuredClone(g.triggerOrder);
  if (g.pendingCast) {
    const pending = g.pendingCast;
    const castFirst = (pending.queue ?? []).filter((id) => (g.cards[id]?.castPermission?.caster ?? pending.playerId) === pending.playerId);
    view.pendingCast = { ...pending, ...(castFirst.length > 0 ? { castFirst } : {}) };
  }
  if (g.nameTypeChoice) view.nameTypeChoice = { ...g.nameTypeChoice };
  // Pendant un lancer en attente, le choix de zone de commandement attend la fin de la résolution (903.9a, #875).
  if (g.commanderChoices?.length && !g.pendingCast) view.commanderChoices = structuredClone(g.commanderChoices);
  if (g.legendChoices?.length) view.legendChoices = structuredClone(g.legendChoices);
  if (g.pendingMana) view.pendingMana = structuredClone(g.pendingMana);
  // L'image de la carte qu'une option désigne : une carte que ce joueur voit, ou une carte de sa main ou de sa bibliothèque que l'effet lui fait regarder pour choisir.
  const withOptionCard = (o: ReplacementOption, chooserId: PlayerId): ReplacementOption & { card?: VisibleCardView } => {
    const option = { ...o };
    const card = g.cards[o.cardId ?? o.id];
    if (!card) return option;
    const looked = viewerId === chooserId && card.ownerId === viewerId && (card.zone === "library" || card.zone === "hand");
    if (!canSee(g, card, viewerId) && !looked) return option;
    if (card.zone === "battlefield" && card.faceDown && card.controllerId !== viewerId) return option;
    const data = g.cardData[card.cardId];
    if (data) cardData[data.id] = data;
    // Son contrôleur connaît la face cachée (708.5) : le libellé public « une créature face cachée » redevient son nom pour lui.
    if (card.faceDown && option.label === cardName(g, card) && option.label !== trueCardName(g, card)) option.label = `${trueCardName(g, card)} (face cachée)`;
    return { ...option, card: { ...structuredClone(card), hidden: false } };
  };
  if (g.replacementChoice) {
    const { playerId, what, options, recommended, kind, secret } = g.replacementChoice;
    // Options privées (cartes regardées) : les autres joueurs savent seulement qu'un choix est en cours.
    const hidden = secret && viewerId !== playerId;
    view.replacementChoice = {
      playerId,
      what: hidden ? `${g.players[playerId]!.name} choisit parmi des cartes cachées.` : what,
      options: hidden ? options.map((o, i) => ({ id: o.id, label: `Option ${i + 1}` })) : options.map((o) => withOptionCard(o, playerId)),
      recommended,
      ...(kind ? { kind } : {}),
    };
  }
  return view;
}

const stateCache = new WeakMap<GameView, GameState>();

/**
 * Une partie minimale reconstruite depuis une vue, pour que l'interface
 * puisse appeler les fonctions du moteur qui ne font que lire (force et
 * endurance, mots-clés donnés par un équipement…). Les cartes cachées y sont
 * des cartes face cachée sans données.
 */
export function stateFromView(view: GameView): GameState {
  const cached = stateCache.get(view);
  if (cached) return cached;
  const cards: Record<CardInstanceId, CardInstance> = {};
  let hidden = 0;
  const add = (c: CardView): CardInstanceId => {
    const id = c.instanceId ?? `hidden-${hidden++}`;
    cards[id] = c.hidden
      ? { ...c, instanceId: id, cardId: "", faceIndex: 0, isToken: false, isCommander: false, revealedTo: [], faceDown: true }
      : (c as CardInstance);
    return id;
  };
  const players: Record<PlayerId, PlayerState> = {};
  for (const [pid, p] of Object.entries(view.players)) {
    const zones = Object.fromEntries(PLAYER_ZONES.map((z) => [z, (p.zones[z] ?? []).map(add)])) as Record<PlayerZone, CardInstanceId[]>;
    players[pid] = { ...p, zones };
  }
  const g = {
    ...view,
    players,
    cards,
    stack: view.stack.map(add),
    planarDeck: view.planarDeck.map(add),
    plane: view.plane.map(add),
    rngState: 0,
  } as unknown as GameState;
  stateCache.set(view, g);
  return g;
}
