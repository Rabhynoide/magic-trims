import type { PlayerId } from "./types.js";
import type { Amount } from "./effects-types-quantites.js";
import { type GraveyardFilter, type PermanentFilter, type SpellFilter } from "./effects-types-filtres.js";

/** Une cible choisie au lancement : une carte (champ de bataille ou pile) ou un joueur. */
/**
 * Une cible choisie. `slot` : le rang de l'emplacement (« target ») qu'elle remplit, présent seulement quand un « up to one target »
 * placé avant a été laissé vide (601.2c) : sans lui, la cible n° `i` de la liste remplit l'emplacement n° `i`. Quand un « any number of
 * target » est suivi d'un autre « target » (`rangsFiables` faux), plusieurs cibles peuvent avoir le même `slot` : le rang de leur mot « target ».
 * `mot` : seulement pendant une résolution, le mot « target » de chaque cible d'une telle liste (`ciblesParRang`, `depuis`).
 */
export type Target = ({ kind: "card"; id: string } | { kind: "player"; id: PlayerId }) & { slot?: number; mot?: number };


/** Ce qu'une cible doit être. */
export interface TargetSpec {
  /** Texte à afficher (« créature », « n'importe quelle cible »…). */
  label: string;
  /** Une carte sur le champ de bataille correspondant au filtre peut être choisie. */
  permanent?: PermanentFilter;
  /** La source de la capacité peut elle-même être choisie (coût « engager N permanents » sans {T} : 302.6). */
  allowSource?: boolean;
  /** Un sort sur la pile correspondant au filtre peut être choisi. */
  spell?: SpellFilter;
  /** Un joueur peut être choisi. */
  player?: boolean;
  /** Splinter : « you and another target player » : un autre joueur que le lanceur. */
  autreQueToi?: true;
  /** Seulement un adversaire du lanceur. */
  opponent?: boolean;
  /** Un choix (sacrifice…) et non une cible : le linceul et la défense talismanique ne comptent pas. */
  choice?: boolean;
  /** Une carte de sa propre main (choix d'une défausse). */
  hand?: boolean;
  /** Une carte dans un cimetière (« target creature card from your graveyard »). */
  graveyard?: GraveyardFilter;
  /** « target player other than ~'s owner » (Crown of Doom). */
  notOwner?: boolean;
  /** The Lord of Pain : « another target player » : pas le joueur de l'événement (celui qui a lancé le sort). */
  saufEvenement?: true;
  /** « target player who was dealt combat damage by ~ this turn » (Hope of Ghirapur). */
  blesseParSource?: true;
  /** « target creature that crewed it this turn » (Mindlink Mech) : parmi celles qui ont piloté la source ce tour. */
  crewedIt?: boolean;
  /** Mister Fantastic : « target triggered ability you control » (une capacité déclenchée sur la pile, qu'on contrôle). */
  triggeredAbility?: boolean;
  /** Stifle, Disallow : « target activated ability », « target triggered ability » (sur la pile, de n'importe quel joueur). */
  stackAbility?: { activated?: boolean; triggered?: boolean; /** Verdant Command : seulement une capacité de loyauté. */ loyalty?: boolean; /** Lithoform Engine : « ability you control ». */ youControl?: boolean; /** Nimble Obstructionist : « ability you don't control ». */ pasLaTienne?: true; /** Green Slime : « from an artifact or enchantment source » : la source de la capacité a l'un de ces types (minuscules). */ sourceTypes?: string[]; /** Abstruse Archaic : « from a colorless source ». */ sourceIncolore?: true; /** The Peregrine Dynamo : « from another legendary source that's not a commander ». */ sourceLegendaire?: true };
  /** Misdirection : « target spell with a single target » (115.7). */
  singleTarget?: boolean;
  /** Wyll's Reversal : « target spell or ability with one or more targets ». */
  withTargets?: boolean;
  /** Siren Stormtamer : « target spell or ability that targets you or a creature you control » (une des cibles est le lanceur ou une de ses créatures). */
  targetsYours?: boolean;
  /** Dawn Charm : « target spell that targets you » (l'une des cibles est le joueur qui contre). */
  targetsYouPlayer?: boolean;
  /** Keep Safe : « target spell that targets a permanent you control » (l'une des cibles est un permanent du lanceur sur le champ de bataille). */
  targetsYourPermanent?: boolean;
  /** Diplomatic Escort, Hydromorph Guardian : « target spell that targets a creature you control » (l'une des cibles est un permanent de ce filtre) ; `source` : « that targets this creature » (Mistfolk). */
  viseParmi?: PermanentFilter | "source";
  /** Outwit, Hindering Light : « target spell that targets a player / you or a permanent you control » : ou l'une des cibles est un joueur, ou toi (115.9c). */
  viseJoueur?: "tous" | "toi";
  /** Rix Maadi Guildmage : « target player who lost life this turn » ; Wicked Akuba : « dealt damage by ~ this turn ». */
  joueurSi?: "aPerduDesPv" | "blesseParSource" | /** Cmdr. Troi : « target opponent whose turn it is ». */ "sonTour";
  /** Keeper of the Mind : « target opponent who has at least two more cards in hand than you do as you activate this ability » : `serment` comparé à toi, d'au moins cet écart, en activant seulement. */
  sermentDeToi?: number;
  /** Radiant Performer : « target spell or ability that targets only a single permanent or player » (une seule cible, permanent ou joueur). */
  onlyPermanentOrPlayer?: boolean;
  /** Reunion of the House : « any number of target creature cards with total power 10 or less » (force totale des cibles de cette spécification). */
  maxTotalPower?: number;
  /** Patch Up : « with total mana value 3 or less » (valeur de mana totale des cibles de cette spécification). */
  maxTotalManaValue?: number;
  /** Capacité réflexe : X est le résultat du dé (« total mana value X or less », « up to X target … »), fixé quand elle se déclenche (603.12). */
  duResultat?: "valeur" | "nombre";
  /** Behold the Sinister Six! : « with different names ». */
  differentNames?: boolean;
  /** Agadeem's Awakening : « any number of target creature cards that each have a different mana value » : valeurs de mana deux à deux différentes. */
  differentManaValues?: boolean;
  /** Return from Extinction : « two target creature cards that share a creature type ». */
  shareCreatureType?: boolean;
  /** Run Away Together : « two target creatures controlled by different players » : contrôleurs deux à deux différents (601.2c), revérifiés à la résolution (608.2b). */
  differentControllers?: boolean;
  /** Mutiny, Breaking of the Fellowship : « another target creature that player controls » : un seul contrôleur pour toutes ces cibles. */
  memeControleurs?: true;
  /** Balor : « Each mode must target a different player » : les joueurs visés par les modes choisis sont deux à deux différents (700.2). */
  differentPlayers?: boolean;
  /** « up to one target » : la cible peut être omise. */
  upTo?: boolean;
  /** « up to two target … » : un même objet ne peut pas être choisi deux fois pour un même mot « target » (115.3). Les cibles marquées `distinct` doivent être différentes. */
  distinct?: boolean;
  /** « another target » : pas le permanent source de la capacité ; s'il y a une cible plus tôt dans le même texte, pas non plus l'un des objets déjà choisis pour elle (115.3). */
  another?: boolean;
  /** « … deals damage to another target creature » après une première cible : différente des cibles choisies avant, sans exclure la source (115.3). */
  otherThanPrevious?: boolean;
  /** Power Pack : « target instant or sorcery card from your graveyard chosen at random » : la cible est tirée au hasard, sans choix du joueur. */
  random?: boolean;
  /** Clockspinning : « target permanent or suspended card » : une carte suspendue en exil peut aussi être ciblée (702.62b). */
  suspended?: boolean;
  /** Time Reaper : « target face-up card they own in exile » : une carte face visible en exil, possédée par le joueur de l'événement. */
  exiledOfEvent?: boolean;
  /** Void Attendant : « a card an opponent owns from exile » (carte face visible en exil appartenant à un adversaire de celui qui choisit). */
  exiledOfOpponent?: boolean;
  /** Pull from Eternity : « target face-up exiled card » (toute carte face visible en exil). */
  exiledFaceUp?: boolean;
  /** The Animus : avec `exiledFaceUp`, seulement une carte de ce type avec ce marqueur (122.1). */
  exileeMarquee?: { marqueur: string; type: string };
  /** Espers to Magicite : avec `exiledFaceUp`, seulement une de ces cartes (« exiled this way »), avec leurs `moves` (400.7). */
  exileesAinsi?: Record<string, number>;
  /** Runic Repetition : avec `exiledFaceUp`, seulement une carte avec le flashback que le lanceur possède. */
  exiledFlashbackOwned?: boolean;
  /** Bladegriff Prototype : « target … of that player's choice » : le joueur de l'événement (le joueur blessé) choisit la cible, pas le contrôleur de la capacité (601.2c). */
  chosenByEvent?: boolean;
  /** Curse of Inertia : « that attacking player » est le joueur de l'événement (choix de la cible et effet), pas le joueur attaqué. */
  choisieParAttaquant?: true;
  /** Karplusan Minotaur : « any target of an opponent's choice » : le contrôleur désigne l'adversaire, qui choisit la cible. */
  parAdversaire?: true;
  /** Volcanic Offering : avec `parAdversaire`, l'adversaire est désigné pour cette cible-là (le même ou un autre), et peut viser tout ce que le lanceur pourrait viser. */
  adversaireAuChoix?: true;
  /** Mogg Assassin : avec `parAdversaire`, « that opponent » : celui qui contrôle la cible de ce rang. */
  parControleurDe?: number;
  /** Bronzebeak Foragers : « target card with mana value X exiled with this creature » (carte en exil liée à la source, `exiledWith`) ; `manaValueX` : de valeur de mana égale au X payé. */
  exiledWithSource?: { /** Jester's Scepter : les cartes exilées face cachée sont aussi permises (coût). */ faceCachee?: true; manaValueX?: boolean; /** The Darkness Crystal : « target creature card exiled with ~ » (types imprimés de la carte). */ types?: string[] };
  /** « for each opponent, … up to one target … that player controls » : un exemplaire de cette cible par adversaire (une cible par adversaire au plus). */
  perOpponent?: boolean;
  /** « For each player, choose target … that player controls » (Guff Rewrites History) : un exemplaire par joueur, vous compris (une cible au plus par joueur). */
  perPlayer?: boolean;
  /** Avec `perPlayer` (ou `perOpponent`, Blatant Thievery) sans « up to one » : chaque joueur qui contrôle un permanent valide doit en avoir un ciblé (601.2c). */
  eachRequired?: boolean;
  /** « any number of target … » (115.1, 601.2c) : de zéro à autant de cibles qu'il y a d'objets légaux, choisies en mettant sur la pile ; la dernière spécification de la liste (les cibles de l'effet sont celles à partir de son indice). */
  anyNumber?: boolean;
  /** Avec `anyNumber` : une cible au moins (« one or more target creatures », 601.2c). */
  auMoinsUne?: true;
  /** V.A.T.S. : « any number of target creatures with equal toughness » (contrainte sur l'ensemble des cibles, 601.2c). */
  sameToughness?: boolean;
  /** Rampaging Yao Guai : « any number of target artifacts and/or enchantments with total mana value X or less » (X : le X de la source). */
  totalMvAtMostX?: boolean;
  /** Avec `anyNumber` : au plus ce nombre de cibles (« up to four target cards »). */
  max?: number;
  /** Avec `anyNumber` : au plus X cibles, X choisi au lancement (Silkguard : « each of up to X target creatures you control »). */
  maxX?: boolean;
  /** Rot Hulk, Reap : « up to X target …, where X is Q » : au plus cette quantité, évaluée quand on choisit les cibles (601.2c, 603.3d) ; les `Amount` de `quantiteDeSeuil`. */
  maxOf?: Amount;
  /** Avec `maxX` ou `maxOf` : exactement X cibles (Curse of the Swine : « Exile X target creatures », 601.2c). */
  exactX?: boolean;
  /** Avec `anyNumber` : au plus autant de cibles que le nombre de l'événement, fixé en mettant la capacité réflexe sur la pile (Nyssa of Traken : « tap up to that many target creatures »). */
  maxEvent?: boolean;
  /** Avec `anyNumber` : au plus autant de cibles que de paiements du kicker de la source (Marshal's Anthem : « up to X target …, where X is the number of times ~ was kicked »), fixé en mettant la capacité sur la pile. */
  maxKicks?: boolean;
  /** The Wise Mothman : « up to X target creatures, where X is the number of nonland cards milled this way » (X = le nombre de l'événement du déclencheur, fixé quand la capacité va sur la pile). */
  maxEventAmount?: boolean;
  /** Decompose : « from a single graveyard » : toutes les cartes visées sont dans le même cimetière. */
  singleGraveyard?: boolean;
  /** Dwell on the Past : « target player shuffles up to four target cards from their graveyard » : les cartes sont dans le cimetière du joueur visé par cette cible (indice). */
  ofPlayer?: number;
  /** Avec `anyNumber` : le même objet peut revenir (blessures réparties, Fire Covenant : chaque emplacement vaut 1 blessure, 601.2d). */
  repeatable?: boolean;
  /** Shatterskull Smashing : « divided as you choose among up to two target … » : au plus ce nombre d'objets différents parmi les emplacements. */
  maxDistinct?: number;
  /** « … that player controls » : un permanent du joueur de l'événement (le joueur attaqué, pour The Spear of Bashenga) ; « from that player's graveyard » : une carte de son cimetière (Wrexial). */
  eventPlayer?: boolean;
  /** Delirium : « that player » est l'adversaire dont c'est le tour. */
  duJoueurActif?: true;
  /** Culling Scales : aucun permanent de ce genre sur le champ de bataille n'a une valeur de mana plus petite. */
  plusPetiteValeur?: true;
  /** Drown in the Loch : valeur de mana au plus égale au nombre de cartes du cimetière de son contrôleur. */
  mvAuPlusCimetiere?: true;
  /** Les serments (Oath of Druids…) : un adversaire du joueur de l'événement qui a plus que lui de points de vie, de cartes en main, de permanents de ce filtre, ou moins de cartes de créature au cimetière. */
  serment?: "vie" | "main" | "moinsDeCreaturesAuCimetiere" | PermanentFilter;
  /** Dans une liste développée par `expandTargetSpecs` où un mot « target » en vaut plusieurs sans être le dernier : le rang de ce mot dans la liste d'origine. */
  mot?: number;
}


/** Une cible « pour chaque adversaire » devient autant de cibles facultatives que d'adversaires (voir `perOpponent`), une cible « pour chaque joueur » autant que de joueurs (`players`, coéquipiers compris). */
/** 603.3d : le nombre de cibles d'une capacité (« X target … », « up to X target … ») fixé en la mettant sur la pile, par rang de spécification (`Ability.nombresDeCibles`). */
export function fixerNombresDeCibles(specs: TargetSpec[], nombres: Record<number, number> | undefined): TargetSpec[] {
  if (!nombres) return specs;
  return specs.flatMap((s, i) => {
    const n = nombres[i];
    if (n === undefined) return [s];
    const { maxX: _x, maxOf: _o, exactX, ...spec } = s;
    if (n === 0) return [];
    if (!exactX) return [{ ...spec, max: n }];
    const { anyNumber: _a, ...une } = spec;
    return Array.from({ length: n }, () => ({ ...une, distinct: true }));
  });
}

export function expandTargetSpecs(specs: TargetSpec[], opponents: number, anySlots = 30, players = opponents + 1): TargetSpec[] {
  const fiables = rangsFiables(specs);
  return specs.map((s, mot) => (fiables || s.mot !== undefined ? s : { ...s, mot })).flatMap((s) =>
    s.perOpponent || s.perPlayer
      ? Array.from({ length: Math.max(1, s.perPlayer ? players : opponents) }, () => s)
      : s.anyNumber
        ? // « Any number of target » : autant d'emplacements facultatifs et distincts que d'objets qui pourraient être visés.
          Array.from({ length: Math.max(1, s.repeatable && s.max !== undefined ? s.max : s.repeatable && (s.maxX || s.maxOf !== undefined) ? Math.max(anySlots, 40) : Math.min(s.max ?? anySlots, anySlots)) }, (_, i) => ({ ...s, upTo: !(s.auMoinsUne && i === 0), distinct: !s.repeatable }))
        : [s],
  );
}


/**
 * Choix groupé de plusieurs cibles (ou cartes à payer) dans une même liste : à partir de la cible n° `i`,
 * les emplacements consécutifs identiques (au « up to » près) et marqués `distinct` viennent d'un même
 * mot « target » ou d'un même coût (« up to six target cards », « exile six cards from your graveyard ») :
 * le joueur les choisit d'un coup, des objets tous différents (115.3), entre `min` et `count`.
 * Les emplacements facultatifs doivent finir le groupe ; un « any number of » incomplet n'est permis que s'il finit la liste ou si ses emplacements disent leur `mot`.
 * `null` : un seul emplacement à choisir.
 */
export function targetGroup(specs: TargetSpec[], i: number): { count: number; min: number } | null {
  const first = specs[i];
  if (!first?.distinct) return null;
  const key = (s: TargetSpec) => JSON.stringify({ ...s, upTo: undefined });
  let end = i + 1;
  while (end < specs.length && key(specs[end]!) === key(first)) end++;
  const run = specs.slice(i, end);
  const min = run.findIndex((s) => s.upTo);
  const required = min === -1 ? run.length : min;
  if (run.slice(required).some((s) => !s.upTo)) return null;
  if (required < run.length && end < specs.length && estMultiple(first) && first.mot === undefined) return null;
  return run.length > 1 ? { count: run.length, min: required } : null;
}


/** Les emplacements d'un choix de `min` à `max` objets différents de même nature (coûts : fouille, cartes à exiler…). */
export function multiTargetSpecs(spec: TargetSpec, min: number, max: number): TargetSpec[] {
  return Array.from({ length: max }, (_, i) => ({ ...spec, distinct: true, ...(i >= min ? { upTo: true } : {}) }));
}


/** La spécification de la cible n° `i` : la dernière « pour chaque adversaire » vaut pour toutes les suivantes. */
export function specAt(specs: TargetSpec[], i: number): TargetSpec | undefined {
  const last = specs[specs.length - 1];
  return specs[i] ?? (last?.perOpponent || last?.perPlayer || last?.anyNumber ? last : undefined);
}


/** Un emplacement qui en vaut plusieurs (« any number of target », « for each opponent ») une fois développé par `expandTargetSpecs`. */
const estMultiple = (s: TargetSpec): boolean => !!(s.anyNumber || s.perOpponent || s.perPlayer);
const estFacultatif = (s: TargetSpec): boolean => !!(s.upTo || s.anyNumber);
/** Deux emplacements issus d'un même mot « target » ont la même clé (au « up to » près). */
const cleEmplacement = (s: TargetSpec): string => JSON.stringify({ ...s, upTo: undefined });

/** Le rang de l'emplacement rempli par la cible n° `i` de la liste. */
export function rangCible(targets: Target[], i: number): number {
  return targets[i]?.slot ?? i;
}

/** La cible choisie pour l'emplacement de ce rang (`undefined` : laissé vide). */
export function cibleAuRang(targets: Target[], rang: number): Target | undefined {
  return targets.find((_, i) => rangCible(targets, i) === rang);
}

/** Copie des cibles choisies, `slot` gardé seulement là où il dit autre chose que la place dans la liste. */
export function rangerCibles(targets: Target[]): Target[] {
  return targets.map(({ slot, ...t }, i) => (slot !== undefined && slot !== i ? { ...t, slot } : t) as Target);
}

/** Remplace la cible n° `i` par un autre objet, sans changer l'emplacement qu'elle remplit. */
export function remplacerCible(ancienne: Target | undefined, nouvelle: Target): Target {
  return { kind: nouvelle.kind, id: nouvelle.id, ...(ancienne?.slot !== undefined ? { slot: ancienne.slot } : {}) } as Target;
}

/** La cible `t`, choisie en position `position` de la liste pour l'emplacement n° `rang` des spécifications : dit son emplacement (`slot`) seulement quand la position ne suffit pas. */
export function placerCible(specs: TargetSpec[], rang: number, position: number, t: Target): Target {
  const slot = specs[rang]?.mot ?? rang;
  return slot === position ? t : ({ ...t, slot } as Target);
}

/** Pendant le choix des cibles : celles déjà choisies qui comptent pour l'emplacement n° `rang` (115.3 : pas deux fois le même objet pour un même mot « target »). */
export function choisiesPourMot(specs: TargetSpec[], rang: number, chosen: Target[]): Target[] {
  const mot = specs[rang]?.mot;
  return mot === undefined ? chosen : chosen.filter((_, i) => rangCible(chosen, i) === mot);
}

/**
 * Pour la résolution : une cible par rang d'emplacement (les effets désignent leurs cibles par ce rang). Un emplacement laissé vide
 * avant une cible choisie reçoit une cible qui ne désigne aucun objet, jamais légale : l'effet qui la concerne ne fait rien (608.2b).
 * Quand un « any number of target » n'est pas le dernier « target », ses cibles suivantes vont à la fin de la liste et chacune dit son
 * `mot` : un effet « à partir de » ne prend que les siennes (`depuis`).
 */
export function ciblesParRang(targets: Target[], legal: boolean[], specs: TargetSpec[]): { targets: Target[]; legal: boolean[] } {
  const parMot = targets.length > 0 && !rangsFiables(specs);
  if (!parMot && targets.every((t) => t.slot === undefined)) return { targets, legal };
  const length = parMot ? specs.length : rangCible(targets, targets.length - 1) + 1;
  const places = Array.from({ length }, (_, rang) => targets.findIndex((_, i) => rangCible(targets, i) === rang));
  const vide: Target = { kind: "player", id: "" };
  if (!parMot) return { targets: places.map((i) => targets[i] ?? vide), legal: places.map((i) => legal[i] ?? false) };
  const suites = targets.map((_, i) => i).filter((i) => !places.includes(i));
  return {
    targets: [...places.map((i, mot) => ({ ...(targets[i] ?? vide), mot })), ...suites.map((i) => ({ ...targets[i]!, mot: rangCible(targets, i) }))],
    legal: [...places, ...suites].map((i) => legal[i] ?? false),
  };
}

/** Pendant la résolution : la cible n° `i` fait-elle partie de celles d'un effet « à partir de » la cible n° `premier` (« any number of target creatures ») ? */
export function depuis(targets: Target[], i: number, premier: number): boolean {
  const mot = targets[premier]?.mot;
  return mot === undefined ? i >= premier : targets[i]?.mot === mot;
}

/** Pendant la résolution : les rangs des cibles d'un effet « à partir de » la cible n° `premier` (sans l'emplacement resté vide d'un mot sans cible). */
export function rangsDepuis(targets: Target[], premier: number): number[] {
  return targets.flatMap((t, i) => (depuis(targets, i, premier) && !(t.mot !== undefined && t.id === "") ? [i] : []));
}

/** Le rang d'un emplacement a-t-il le même sens avant et après `expandTargetSpecs` ? Oui si seul le dernier « target » en vaut plusieurs. */
export function rangsFiables(specs: TargetSpec[]): boolean {
  const premier = specs.findIndex(estMultiple);
  return premier < 0 || specs.slice(premier).every((s) => cleEmplacement(s) === cleEmplacement(specs[premier]!));
}

/** Au choix des cibles : la cible n° `i` compte-t-elle pour la spécification n° `rang` (et ses emplacements développés) ? */
export function cibleDuMot(specs: TargetSpec[], targets: Target[], i: number, rang: number): boolean {
  const r = rangCible(targets, i);
  return rangsFiables(specs) ? r >= rang : r === rang;
}

/** 601.2c : les emplacements choisis conviennent-ils : dans l'ordre, sans trou à une cible obligatoire ? `null` : aucune cible n'a de `slot`, seul leur nombre compte. */
export function rangsValides(specs: TargetSpec[], capacity: number, targets: Target[]): boolean | null {
  const rangs = targets.map((_, i) => rangCible(targets, i));
  if (!rangsFiables(specs)) {
    // Le rang est celui du mot « target » : plusieurs cibles de suite pour un « any number of target » (au plus `max`), une seule pour les autres.
    return (
      targets.length <= capacity &&
      rangs.every((r, i) => Number.isInteger(r) && r >= 0 && r < specs.length && r >= (rangs[i - 1] ?? 0)) &&
      specs.every((s, r) => {
        const n = rangs.filter((x) => x === r).length;
        return n >= (estFacultatif(s) ? 0 : 1) && n <= (estMultiple(s) ? (s.max ?? capacity) : 1);
      })
    );
  }
  if (targets.every((t) => t.slot === undefined)) return null;
  return rangs.every((r, i) => Number.isInteger(r) && r < capacity && r > (rangs[i - 1] ?? -1)) && specs.every((s, r) => estFacultatif(s) || rangs.includes(r));
}

/**
 * Laisser vide l'emplacement n° `i` d'une liste développée (« up to one target ») : le rang du suivant à proposer. Les emplacements d'un même
 * « up to N target » ou « any number of target » se sautent ensemble. `null` : il est obligatoire.
 */
export function apresSaut(specs: TargetSpec[], i: number): number | null {
  const spec = specs[i];
  if (!spec || !estFacultatif(spec)) return null;
  let end = i + 1;
  if (spec.distinct || estMultiple(spec)) while (end < specs.length && estFacultatif(specs[end]!) && cleEmplacement(specs[end]!) === cleEmplacement(spec)) end++;
  return end;
}


/** Un coût payé pendant la résolution (`mayPayCost`), lu par `resolutionCostOf` (activated.ts) : seulement des parties sans mana. */
export interface ResolutionCost {
  /** Texte du coût, pour le journal et la question (« sacrifier une créature »). */
  text: string;
  /** Engager la source (« you may tap him »). */
  tapSelf?: boolean;
  life?: number;
  /** Madame Null, Power Broker : « pay life equal to its power » : quantité lue au paiement (`life` est alors ignoré). */
  lifeOf?: Amount;
  energy?: number;
  sacrifice?: { filter: PermanentFilter; count: number; another?: boolean };
  /** « tap two untapped creatures you control » : d'autres permanents dégagés à engager. */
  tapOthers?: { filter: PermanentFilter; count: number; another?: boolean };
  exileFromGraveyard?: { filter: GraveyardFilter; count: number; /** Gurzigost : « put two cards from your graveyard on the bottom of your library » : sous la bibliothèque, pas en exil. */ sousBibliotheque?: true };
  /** Ugin's Binding : « you may exile this card from your graveyard. When you do, … » : la source elle-même, depuis le cimetière. */
  exileSelfFromGraveyard?: boolean;
  discard?: { count: number; type?: string; subtype?: string; filter?: PermanentFilter };
  // --- Coûts des phrases « … unless … » (`lecteurs/a-moins-que.ts`, 118.12a) ---
  /** Extravagant Spirit : « {1} for each card in your hand » : ce mana autant de fois que la quantité, lue au paiement, en plus de `mana` ; `{X}, where X is …` : `symbole` {1}. */
  manaPar?: { quantite: Amount; symbole: string };
  /** Pendrell Flux : « unless you pay its mana cost » : la source ou l'objet de l'événement ; sans coût de mana, impossible à payer (118.6). */
  manaDe?: "source" | "event";
  /** Molten Influence : « unless its controller has ~ deal 4 damage to them » : la source blesse celui qui paie. */
  blessures?: Amount;
  /** Tragic Lesson, Bull Elephant : « return two Forests you control to their owner's hand » ; Wormfang Drake : « exile a creature you control other than ~ ». */
  permanentsVers?: { filter: PermanentFilter; count: number; another?: boolean; vers: "hand" | "exile" };
  /** Harvest Wurm : « return a basic land card from your graveyard to your hand » ; Anurid Scavenger : « put a card from your graveyard on the bottom of your library ». */
  cimetiereVers?: { filter: GraveyardFilter; vers: "hand" | "libraryBottom" };
  /** Grip of Amnesia : « exiles all cards from their graveyard » ; Perplex : « discards their hand » (payable même sans carte). */
  exilerCimetiere?: true;
  defausserMain?: true;
  /** Tainted Specter : « put a card from their hand on top of their library ». */
  mainSurBibliotheque?: true;
  /** Enchanter's Bane : « unless that player sacrifices it » : la cible (son numéro), le permanent enchanté (`hote`) ou la source, si celui qui paie le contrôle. */
  /** « another creature » dit d'un autre objet que la source : la créature enchantée (Unnatural Hunger) ou la cible (Torment of Venom). */
  sacrifierAutreQue?: number | "hote";
  sacrifierObjet?: number | "hote" | "source";
  /** Phyrexian Dreadnought : « sacrifice any number of creatures with total power 12 or greater ». */
  sacrifierForce?: { filter: PermanentFilter; min: number };
  /** Marqueurs retirés de la source (« remove two oil counters from it »). */
  /** `kind` absent : n'importe quelle sorte, au choix (« remove a counter from it ») ; `all` : tous (Sarulf). */
  removeCounter?: { kind?: string; count: number; all?: true };
  /** Sanctuary Warden : « you may remove a counter from a creature or planeswalker you control » : un marqueur de la sorte au choix, sur un permanent du filtre. */
  /** `kind` : cette sorte seulement ; `count` : un marqueur de chacun de N permanents (Dyadrine : « from each of two creatures you control »). */
  /** Forsaken City : « exile a card from your hand » ; Priest of the Wakening Sun : « reveal a Dinosaur card from your hand ». */
  exilerDeLaMain?: { filter?: PermanentFilter };
  revelerDeLaMain?: { filter?: PermanentFilter };
  /** Entrails Feaster : « exile a creature card from a graveyard » (n'importe lequel). */
  exilerDUnCimetiere?: { filter?: PermanentFilter };
  removeCounterFrom?: { filter: PermanentFilter; kind?: string; count?: number };
  /** Sourbread Auntie (701.68a) : « you may blight 2 » : marqueurs -1/-1 sur une créature que tu contrôles. */
  blight?: number;
  /** Waterbending Lesson (701.67a) : « you may waterbend {2} » : du mana, ou des artefacts et créatures engagés pour le générique. */
  waterbend?: string;
  /** Chain Lightning : « that player … may pay {R}{R} » : du mana, payé pendant la résolution. */
  mana?: string;
  /** Le mana `mana` payé autant de fois que voulu, au moins `min` : « any number of times » (Intrepid Adversary), « up to three times » (Tranquil Frillback), {X} ({1}, X fois). */
  fois?: { min: 0 | 1; max?: number };
  /** « you may pay one or more {E} » : au moins un marqueur, au choix ; le nombre est X pour la suite. */
  energieAuChoix?: true;
  /** Necrodominance : « pay any amount of life ». */
  vieAuChoix?: true;
  /** Izoni (701.59a) : « you may collect evidence 4 » : exiler de son cimetière des cartes de valeur de mana totale N ou plus. */
  evidence?: number;
  /** Sarkhan, Dragon Ascendant (701.4a) : « you may behold a Dragon » : révéler une carte de ce type de sa main ou choisir un permanent de ce type. */
  behold?: string;
}
