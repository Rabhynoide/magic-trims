import type { DamageRedirectSpec } from "./damage-redirect.js";
/** Types des effets : cibles, filtres, quantités, `Effect` et `SpellEffects`. */
import type { CountSpec, GraveyardReplace, SpellClass, StaticCondition } from "./statics.js";
import { amount } from "./effects-filters.js";
import type { PlayerId } from "./types.js";
import type { DamageModify } from "./damage-modify.js";

/** Une cible choisie au lancement : une carte (champ de bataille ou pile) ou un joueur. */
export type Target = { kind: "card"; id: string } | { kind: "player"; id: PlayerId };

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
  /** « target creature that crewed it this turn » (Mindlink Mech) : parmi celles qui ont piloté la source ce tour. */
  crewedIt?: boolean;
  /** Mister Fantastic : « target triggered ability you control » (une capacité déclenchée sur la pile, qu'on contrôle). */
  triggeredAbility?: boolean;
  /** Stifle, Disallow : « target activated ability », « target triggered ability » (sur la pile, de n'importe quel joueur). */
  stackAbility?: { activated?: boolean; triggered?: boolean; /** Lithoform Engine : « ability you control ». */ youControl?: boolean };
  /** Misdirection : « target spell with a single target » (115.7). */
  singleTarget?: boolean;
  /** Wyll's Reversal : « target spell or ability with one or more targets ». */
  withTargets?: boolean;
  /** Siren Stormtamer : « target spell or ability that targets you or a creature you control » (une des cibles est le lanceur ou une de ses créatures). */
  targetsYours?: boolean;
  /** Radiant Performer : « target spell or ability that targets only a single permanent or player » (une seule cible, permanent ou joueur). */
  onlyPermanentOrPlayer?: boolean;
  /** « up to one target » : la cible peut être omise. */
  upTo?: boolean;
  /** « up to two target … » : un même objet ne peut pas être choisi deux fois pour un même mot « target » (115.3). Les cibles marquées `distinct` doivent être différentes. */
  distinct?: boolean;
  /** « another target » : pas le permanent source de la capacité. */
  another?: boolean;
  /** Power Pack : « target instant or sorcery card from your graveyard chosen at random » : la cible est tirée au hasard, sans choix du joueur. */
  random?: boolean;
  /** Clockspinning : « target permanent or suspended card » : une carte suspendue en exil peut aussi être ciblée (702.62b). */
  suspended?: boolean;
  /** Time Reaper : « target face-up card they own in exile » : une carte face visible en exil, possédée par le joueur de l'événement. */
  exiledOfEvent?: boolean;
  /** Void Attendant : « a card an opponent owns from exile » (carte face visible en exil appartenant à un adversaire de celui qui choisit). */
  exiledOfOpponent?: boolean;
  /** Bladegriff Prototype : « target … of that player's choice » : le joueur de l'événement (le joueur blessé) choisit la cible, pas le contrôleur de la capacité (601.2c). */
  chosenByEvent?: boolean;
  /** Bronzebeak Foragers : « target card with mana value X exiled with this creature » (carte en exil liée à la source, `exiledWith`) ; `manaValueX` : de valeur de mana égale au X payé. */
  exiledWithSource?: { manaValueX?: boolean };
  /** « for each opponent, … up to one target … that player controls » : un exemplaire de cette cible par adversaire (une cible par adversaire au plus). */
  perOpponent?: boolean;
  /** « For each player, choose target … that player controls » (Guff Rewrites History) : un exemplaire par joueur, vous compris (une cible au plus par joueur). */
  perPlayer?: boolean;
  /** Avec `perPlayer` sans « up to one » : chaque joueur qui contrôle un permanent valide doit en avoir un ciblé (601.2c). */
  eachRequired?: boolean;
  /** « any number of target … » (115.1, 601.2c) : de zéro à autant de cibles qu'il y a d'objets légaux, choisies en mettant sur la pile ; la dernière spécification de la liste (les cibles de l'effet sont celles à partir de son indice). */
  anyNumber?: boolean;
  /** V.A.T.S. : « any number of target creatures with equal toughness » (contrainte sur l'ensemble des cibles, 601.2c). */
  sameToughness?: boolean;
  /** Rampaging Yao Guai : « any number of target artifacts and/or enchantments with total mana value X or less » (X : le X de la source). */
  totalMvAtMostX?: boolean;
  /** Avec `anyNumber` : au plus ce nombre de cibles (« up to four target cards »). */
  max?: number;
  /** Avec `anyNumber` : au plus X cibles, X choisi au lancement (Silkguard : « each of up to X target creatures you control »). */
  maxX?: boolean;
  /** Avec `maxX` : exactement X cibles (Curse of the Swine : « Exile X target creatures », 601.2c). */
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
  /** « … that player controls » : un permanent du joueur de l'événement (le joueur attaqué, pour The Spear of Bashenga). */
  eventPlayer?: boolean;
}

/** Une cible « pour chaque adversaire » devient autant de cibles facultatives que d'adversaires (voir `perOpponent`). */
export function expandTargetSpecs(specs: TargetSpec[], opponents: number, anySlots = 30): TargetSpec[] {
  return specs.flatMap((s) =>
    s.perOpponent || s.perPlayer
      ? Array.from({ length: Math.max(1, opponents + (s.perPlayer ? 1 : 0)) }, () => s)
      : s.anyNumber
        ? // « Any number of target » : autant d'emplacements facultatifs et distincts que d'objets qui pourraient être visés.
          Array.from({ length: Math.max(1, s.repeatable && s.maxX ? Math.max(anySlots, 40) : Math.min(s.max ?? anySlots, anySlots)) }, () => ({ ...s, upTo: true, distinct: !s.repeatable }))
        : [s],
  );
}

/**
 * Choix groupé de plusieurs cibles (ou cartes à payer) dans une même liste : à partir de la cible n° `i`,
 * les emplacements consécutifs identiques (au « up to » près) et marqués `distinct` viennent d'un même
 * mot « target » ou d'un même coût (« up to six target cards », « exile six cards from your graveyard ») :
 * le joueur les choisit d'un coup, des objets tous différents (115.3), entre `min` et `count`.
 * Les emplacements facultatifs doivent finir le groupe, et un groupe incomplet n'est permis que s'il finit
 * la liste (les emplacements suivants gardent leur rang). `null` : un seul emplacement à choisir.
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
  if (required < run.length && end < specs.length) return null;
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

/** Un coût payé pendant la résolution (`mayPayCost`), lu par `resolutionCostOf` (activated.ts) : seulement des parties sans mana. */
export interface ResolutionCost {
  /** Texte du coût, pour le journal et la question (« sacrifier une créature »). */
  text: string;
  /** Engager la source (« you may tap him »). */
  tapSelf?: boolean;
  life?: number;
  energy?: number;
  sacrifice?: { filter: PermanentFilter; count: number; another?: boolean };
  /** « tap two untapped creatures you control » : d'autres permanents dégagés à engager. */
  tapOthers?: { filter: PermanentFilter; count: number };
  exileFromGraveyard?: { filter: GraveyardFilter; count: number };
  /** Ugin's Binding : « you may exile this card from your graveyard. When you do, … » : la source elle-même, depuis le cimetière. */
  exileSelfFromGraveyard?: boolean;
  discard?: { count: number; type?: string; subtype?: string; filter?: PermanentFilter };
  /** Marqueurs retirés de la source (« remove two oil counters from it »). */
  removeCounter?: { kind: string; count: number };
}

export interface GraveyardFilter {
  /** Au moins un de ces types (vide : n'importe quelle carte). */
  types: string[];
  maxManaValue?: number;
  /** « your graveyard », « a graveyard » ou « an opponent's graveyard » (Scavenging Ooze : carte appartenant à un adversaire). */
  whose: "you" | "any" | "opponent";
  /** « another target creature card » : pas la source de la capacité. */
  another?: boolean;
  /** « target Elemental card » : un type de créature. */
  subtype?: string;
  /** « legendary card » (Kethis). */
  legendary?: boolean;
  /** « snow permanent card » (Jorn) : supertype neige. */
  snow?: boolean;
  /** « nonlegendary creature card », « multicolored card », « monocolored », « colorless » (couleurs de la carte). */
  notLegendary?: boolean;
  multicolored?: boolean;
  monocolored?: boolean;
  colorless?: boolean;
  /** « creature card with power 4 or greater » : force imprimée (carte dans un cimetière). */
  minPower?: number;
  maxPower?: number;
  minToughness?: number;
  maxToughness?: number;
  /** Winter Soldier : « mana value less than or equal to ~'s power » (la force de la source de la capacité). */
  maxManaValueSelfPower?: boolean;
  /** Liliana, Defiant Necromancer : « with mana value X » (le X payé pour la capacité, 107.3m). */
  manaValueX?: boolean;
  /** Night Nurse : « that was put there from anywhere this turn » (arrivée dans le cimetière ce tour-ci). */
  putThisTurn?: boolean;
  /** Ghost of Ramirez DePietro : « that was discarded or put there from a library this turn ». */
  discardedOrMilledThisTurn?: boolean;
  /** The Master, Transcendent : « that was milled this turn » (meulée ce tour-ci, 701.17). */
  milledThisTurn?: boolean;
  /** « permanent card » / « nonland permanent card » : seulement pour le libellé (les types sont déjà développés). */
  permanent?: "any" | "nonland";
  /** « noncreature, nonland card » (Warden of the Eye) : aucun de ces types. */
  notTypes?: string[];
  /** « Aura or Equipment card » (Brotherhood Outcast) : au moins un de ces sous-types. */
  subtypes?: string[];
  /** From the Rubble : « creature card of the chosen type » (le type de créature choisi par la source en arrivant). */
  ofChosenType?: boolean;
  /** Desdemona : « that's an artifact or that has mana value 3 or less » (l'un ou l'autre). */
  typeOrMaxMv?: { type: string; maxManaValue: number };
}

/** « carte de créature (valeur de mana 3 ou moins) de ton cimetière ». */
export function graveyardLabel(f: GraveyardFilter): string {
  const FR: Record<string, string> = { creature: "créature", artifact: "artefact", enchantment: "enchantement", land: "terrain", planeswalker: "planeswalker", instant: "éphémère", sorcery: "rituel", vehicle: "Véhicule" };
  const type = f.subtype ? (f.types.length === 1 ? ` de ${FR[f.types[0]!] ?? f.types[0]} ${f.subtype}` : ` ${f.subtype}`) : f.subtypes ? ` ${f.subtypes.join(" ou ")}` : f.permanent ? ` de permanent${f.permanent === "nonland" ? " non-terrain" : ""}` : f.types.length > 0 ? ` de ${f.types.map((t) => FR[t] ?? t).join(" ou ")}` : "";
  const mv = f.maxManaValue !== undefined ? ` (valeur de mana ${f.maxManaValue} ou moins)` : f.manaValueX ? " (valeur de mana X)" : "";
  const not = f.notTypes && f.notTypes.length > 0 ? ` non-${f.notTypes.map((t) => FR[t] ?? t).join(" ni ")}` : "";
  return `carte${f.legendary ? " légendaire" : ""}${f.snow ? " de neige" : ""}${type}${f.ofChosenType ? " du type choisi" : ""}${not}${mv} ${f.whose === "you" ? "de ton cimetière" : f.whose === "opponent" ? "du cimetière d'un adversaire" : "d'un cimetière"}${f.milledThisTurn ? " meulée ce tour" : ""}`;
}

/** « another target creature card with mana value 3 or less from your graveyard » ; `null` si non compris. */
export function parseGraveyardTarget(text: string): GraveyardFilter | null {
  // From the Rubble : « target creature card of the chosen type from your graveyard » : le type choisi se lit sur la source à la résolution.
  if (/ card of the chosen type (?:from|in) /.test(text)) {
    const inner = parseGraveyardTargetBase(text.replace(" card of the chosen type", " card"));
    return inner ? { ...inner, ofChosenType: true } : null;
  }
  return parseGraveyardTargetBase(text);
}

function parseGraveyardTargetBase(text: string): GraveyardFilter | null {
  // Soulshift : « target Spirit card with mana value 3 or less from your graveyard ».
  // Admiral Brass, Unsinkable : « target Pirate creature card from your graveyard » (sous-type et type de carte à la fois).
  const sub = /^(another )?target ([A-Z][a-z]+(?: or [A-Z][a-z]+)*)( creature| artifact)? card(?: with mana value (\d+) or less)? from (your|a) graveyard$/.exec(text.trim());
  if (sub && !sub[2]!.split(" or ").some((w) => /^(Creature|Artifact|Enchantment|Land|Planeswalker|Instant|Sorcery|Permanent)$/.test(w))) {
    const names = sub[2]!.split(" or ");
    return { types: sub[3] ? [sub[3].trim()] : [], ...(names.length > 1 ? { subtypes: names } : { subtype: names[0]! }), whose: sub[5]!.toLowerCase() === "your" ? "you" : "any", ...(sub[1] ? { another: true } : {}), ...(sub[4] ? { maxManaValue: parseInt(sub[4], 10) } : {}) };
  }
  // Loyal Retainers : « legendary creature card » ; Ancestral Communion : « permanent card » ; Conduit of Worlds : « nonland permanent card in your graveyard ».
  const T = "creature|artifact|enchantment|land|planeswalker|instant|sorcery|permanent|vehicle";
  // « instant, sorcery, or creature card » → « instant or sorcery or creature card » ; « noncreature, nonland card » : types exclus.
  const notTypes: string[] = [];
  text = text
    .replace(new RegExp(`\\b(${T})(?:, or|,| and/or) (?=(?:${T})\\b)`, "gi"), "$1 or ")
    .replace(/\bnon(creature|artifact|enchantment|planeswalker)(?:,|,? and)? /gi, (_, t: string) => (notTypes.push(t.toLowerCase()), ""));
  const m = new RegExp(`^(another )?target (legendary |nonlegendary |multicolored |monocolored |colorless |snow )?(nonland )?((?:${T})(?: or (?:${T}))* )?card(?: with mana value (\\d+) or less| with mana value less than or equal to (~'s power)| with mana value (X))?(?: with (power|toughness) (\\d+) or (greater|less))? (?:from|in) (your|a|an opponent's) graveyard( that was put there from anywhere this turn| that was discarded or put there from a library this turn| that was milled this turn)?$`, "i").exec(text.trim());
  if (!m) return null;
  let types = (m[4] ?? "").trim().toLowerCase().split(/ or /).filter(Boolean);
  const permanent = types.includes("permanent");
  if (permanent) types = [...new Set(types.flatMap((t) => (t === "permanent" ? PERMANENT_TYPES : [t])))];
  if (m[3]) types = types.filter((t) => t !== "land");
  if (m[3] && types.length === 0) notTypes.push("land");
  return {
    types,
    ...(notTypes.length > 0 ? { notTypes } : {}),
    ...(m[5] ? { maxManaValue: parseInt(m[5], 10) } : {}),
    ...(m[6] ? { maxManaValueSelfPower: true } : {}),
    ...(m[12] && /anywhere/.test(m[12]) ? { putThisTurn: true } : {}),
    ...(m[12] && /discarded/.test(m[12]) ? { discardedOrMilledThisTurn: true } : {}),
    ...(m[12] && /milled/.test(m[12]) ? { milledThisTurn: true } : {}),
    whose: m[11]!.toLowerCase() === "your" ? "you" : m[11]!.toLowerCase() === "a" ? "any" : "opponent",
    ...(m[1] ? { another: true } : {}),
    ...(m[2] ? { [{ legendary: "legendary", nonlegendary: "notLegendary", multicolored: "multicolored", monocolored: "monocolored", colorless: "colorless", snow: "snow" }[m[2].trim().toLowerCase()]!]: true } : {}),
    ...(m[7] ? { manaValueX: true } : {}),
    ...(m[8] ? { [`${m[10] === "greater" ? "min" : "max"}${m[8]!.toLowerCase() === "power" ? "Power" : "Toughness"}`]: parseInt(m[9]!, 10) } : {}),
    ...(permanent ? { permanent: m[3] ? "nonland" : "any" } : {}),
  } as GraveyardFilter;
}

const PERMANENT_TYPES = ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"];

export interface PermanentFilter {
  /** Au moins un de ces types (vide : n'importe quel permanent). */
  types: string[];
  /** Aucun de ces types. */
  notTypes: string[];
  /** Tous ces types en plus (« artifact creature » : types [artifact], alsoTypes [creature]). */
  alsoTypes?: string[];
  controller?: "you" | "notYou";
  /** Coveted Falcon : « permanent you own but don't control » (le propriétaire est le lanceur). */
  owner?: "you";
  /** `attackingOrBlocking` : « target attacking or blocking creature » (Eiganjo, Seat of the Empire). */
  state?: "attacking" | "blocking" | "attackingOrBlocking" | "tapped" | "untapped" | "unblocked";
  /** « with total power and toughness 5 or less » (Cut Down). */
  maxTotalPT?: number;
  /** Un sous-type (« Enchant Forest »). */
  subtype?: string;
  /** L'un de ces sous-types (« Equip Shaman, Warlock, or Wizard »). */
  anySubtype?: string[];
  /** « non-Elf creature » : pas de ce sous-type (Ruthless Winnower). */
  notSubtype?: string;
  /** Whelming Wave : « except for Krakens, Leviathans, Octopuses, and Serpents » (aucun de ces sous-types). */
  notSubtypes?: string[];
  /** « legendary creature » : seulement les permanents légendaires. */
  legendary?: boolean;
  /** « artifact creatures and/or Vehicles » (Mechtitan Core) : un permanent qui correspond, ou un Véhicule (en plus du filtre). */
  orVehicle?: boolean;
  /** « nonblack » : aucune de ces couleurs. */
  notColors?: string[];
  /** « green creature » (Natural Order) : au moins une de ces couleurs. */
  colors?: string[];
  /** « with mana value 4 or greater » (W'Kabi), « … 3 or less ». */
  minManaValue?: number;
  /** Anticausal Vestige : « mana value less than or equal to the number of lands you control » (compté à la résolution). */
  maxManaValueLands?: boolean;
  maxManaValue?: number;
  /** Kinetic Ooze : « with mana value X or less » (`max`) ; Entrancing Melody : « with mana value X » (`eq`) : le X du sort ou de la capacité (vérifié pour une cible). */
  manaValueX?: "max" | "eq";
  /** « creature with power 4 or greater » (Ornery Dilophosaur). */
  minPower?: number;
  maxPower?: number;
  /** Mentor (702.134a) : « with lesser power » : force inférieure à celle de la source (vérifié pour une cible). */
  lesserPowerThanSource?: boolean;
  /** The Master, Mesmerist : « with power less than or equal to ~'s power » (force de la source, au moment de cibler et de résoudre). */
  powerAtMostSource?: boolean;
  /** « with toughness 4 or greater » (Valorous Stance). */
  minToughness?: number;
  maxToughness?: number;
  /** « creature with flying » (Jagged-Scar Archers) : a ce mot-clé (en minuscules). */
  withKeyword?: string;
  /** « creature without flying » (Thunder Dragon) : n'a pas ce mot-clé (en minuscules). */
  withoutKeyword?: string;
  /** « creature with flying or reach » : a l'un de ces mots-clés (en minuscules). */
  withAnyKeyword?: string[];
  /** « creature with flying and haste » : a tous ces mots-clés (en minuscules). */
  withAllKeywords?: string[];
  /** « multicolored permanent » (700.6 : au moins deux couleurs), « monocolored » (exactement une), « colorless » (aucune). */
  multicolored?: boolean;
  monocolored?: boolean;
  colorless?: boolean;
  /** « permanent that's one or more colors » (Ugin) : au moins une couleur (105.2). */
  colored?: boolean;
  /** « historic permanent » (700.6) : artefact, légendaire ou Saga. */
  historic?: boolean;
  /** « basic land » : supertype « Basic ». */
  basic?: boolean;
  /** « snow land », « snow permanent » : supertype « Snow » (205.4a) ; « nonsnow creature » passe par `notTypes: ["snow"]`. */
  snow?: boolean;
  /** « nontoken Elf » : seulement les cartes ; `token` : seulement les jetons. */
  nontoken?: boolean;
  token?: boolean;
  /** The Wasp : « creature defending player controls » : contrôlée par le joueur que la source attaque. */
  defendingPlayer?: boolean;
  /** Modifiée (700.9) : a un marqueur, est équipée, ou est enchantée par une Aura de son contrôleur (Iron Man, Araña). */
  modified?: boolean;
  /** « that was dealt damage this turn » (Fatal Blow, Stingblade Assassin) : a reçu des blessures ce tour (`CardInstance.lastDamagedTurn`). */
  damagedThisTurn?: boolean;
  /** Admiral Beckett Brass : « controlled by a player who was dealt combat damage by three or more Pirates this turn » (`PlayerState.combatDamagedBy`). */
  controllerCombatDamagedBy?: { subtype: string; min: number };
  /** Forge of Heroes : « target commander that entered this turn » (un commandant ; arrivé sur le champ de bataille ce tour). */
  commander?: boolean;
  enteredThisTurn?: boolean;
  /** The Fifth Doctor : « creature you control that didn't attack or enter this turn » (ni déclarée attaquante, 508.1, ni arrivée ce tour). */
  quietThisTurn?: boolean;
  /** « creatures that attacked this turn » (Waves of Aggression) : déclarées attaquantes ce tour (`attackedTurn`). */
  attackedThisTurn?: boolean;
  /** The Curse of Fenric : « creature named Fenric » (nom actuel, après les couches). */
  named?: string;
  /** Nelly Borca, Hot Pursuit : « suspected creatures », « goaded creature », « goaded and/or suspected creatures » (701.15, 701.60). */
  status?: "goaded" | "suspected" | "goadedOrSuspected";
  /** Winds of Rath : « creatures that aren't enchanted » (`false`) : aucune Aura attachée. */
  enchanted?: boolean;
  /** Soul Snare, Stalking Leonin : « creature that's attacking you (or a planeswalker you control) » (du point de vue du contrôleur de l'effet). */
  attackingYou?: "you" | "youOrPlaneswalker" | "opponent";
  /** Otherworldly Escort : « creature that dealt damage to you this turn » (`CardInstance.dealtDamageTo`). */
  dealtDamageToYou?: boolean;
  /** « with no counters on them » (Damning Verdict) : `none` ; « with a counter on it » : `any`. */
  counters?: "none" | "any";
  /** Hauntwoods Shrieker : « target face-down permanent » (`true`) ; Whisperwood Elemental : « face-up » (`false`). */
  faceDown?: boolean;
  /** « without a +1/+1 counter on it » (Wave Goodbye) : pas de marqueur de ce genre. */
  withoutCounter?: string;
  /** « with a +1/+1 counter on it » : au moins un marqueur de ce genre. */
  withCounter?: string;
  /** « that aren't of the chosen type » (Raise the Palisade) : exclut / exige le type choisi à la résolution. */
  chosenType?: "is" | "isNot";
  /**
   * Union de filtres aux adjectifs différents : « enchantment, tapped artifact, or tapped creature » (Nahiri, the Harbinger),
   * « legendary creature and planeswalker you control » (Mobilized District). Le permanent correspond à l'un d'eux ;
   * `types` est l'union de leurs types, le contrôleur du filtre parent s'applique à chacun.
   */
  anyOf?: PermanentFilter[];
}

/** Condition entre les deux permanents échangés, vérifiée à la résolution. */
export type ExchangeRelation = "differentPlayers" | "sharePermanentType" | "shareCardType" | "lesserManaValue";

export interface SpellFilter {
  types: string[];
  notTypes: string[];
  /** Spell Queller : « spell with mana value 4 or less » (valeur de mana sur la pile, X compris, 202.3e). */
  maxManaValue?: number;
  /** Tale's End : « legendary spell ». */
  legendary?: boolean;
  /** Consign to Memory : « colorless spell ». */
  colorless?: boolean;
  /** Null Elemental Blast : « multicolored spell » (deux couleurs ou plus). */
  multicolored?: boolean;
  /** « monocolored spell » (une seule couleur). */
  monocolored?: boolean;
  /** Lithoform Engine : « target instant or sorcery spell you control ». */
  youControl?: boolean;
  /** Smirking Spelljacker : « target spell an opponent controls » (le contrôleur du sort est un adversaire du contrôleur de la capacité). */
  opponentControls?: boolean;
}

/** Ce qu'on compte chez chaque joueur : ses permanents (« they control ») ou ses cartes dans une zone (« in their graveyard »). */
/** `lifeFraction` : Dire Fleet Ravager, « a third of their life, rounded up » (107.1a) : ⌈vie / n⌉ (0 si la vie est négative). */
export type PlayerCount = { permanents: PermanentFilter } | { cards: "hand" | "graveyard" | "library"; types?: string[] } | { lifeFraction: number; /** « rounded down » (107.1a) au lieu de « rounded up ». */ down?: boolean };

/** Un nombre : fixe, ou X (choisi au lancement). */
/**
 * Un nombre : fixe, X (choisi au lancement), ou « that much » d'une capacité
 * déclenchée (la quantité de l'événement : PV gagnés ou perdus).
 */
export type Amount =
  | number
  | "X"
  | "-X"
  | "event"
  | "-event"
  | "dealt"
  | "hand"
  /** Castle Locthwain : « you lose life equal to the number of cards in your hand ». */
  | "-hand"
  | "given"
  | "devotion"
  | "-devotion"
  | "lost"
  | "-lostThisTurn"
  /** « for each creature you control » ; `all` : « for each creature on the battlefield » (tous les joueurs). */
  | { perPermanent: PermanentFilter; all?: boolean; times?: number; negative?: boolean }
  /**
   * Quantité propre à chaque joueur touché (Stronghold Discipline : « each player loses 1 life for each creature they control »,
   * Nature's Resurgence : « … for each creature card in their graveyard ») : évaluée séparément pour chacun.
   */
  | { perPlayer: PlayerCount; times?: number; negative?: boolean }
  /** « equal to its power », « equal to the greatest toughness among creatures you control »… */
  /** `plus` : Eldritch Evolution, « 2 plus the sacrificed creature's mana value ». */
  | { q: Quantity; times?: number; negative?: boolean; plus?: number; /** Hydroid Krasis : « half X, round down » (`down`) ; The Goose Mother : « half X …, rounded up » (`up`) (107.1a). */ half?: "down" | "up" };

/**
 * Une quantité lue sur le jeu à la résolution : la force ou l'endurance d'une
 * cible (`of` : son numéro, valeur au moment où le sort commence à se résoudre)
 * ou de la source de la capacité (`"self"`), ou la plus grande parmi des permanents.
 */
export type Quantity =
  /** `of` : une cible (son numéro), la source (`"self"`) ou la créature de l'événement déclencheur (`"event"` : « its toughness »). */
  | { stat: "power" | "toughness"; of: number | "self" | "event" }
  /** Ulamog, the Defiler : « the top half of their library, rounded up » (les cartes de la bibliothèque du joueur ciblé, n° de cible). */
  | { libraryOf: number }
  /** Aura Mutation : « where X is that enchantment's mana value » : la valeur de mana de la cible (`of`), lue au début de la résolution (avant qu'elle ne quitte le champ de bataille). */
  | { manaValueOf: number }
  /** Skemfar Shadowsage : « the greatest number of creatures you control that have a creature type in common ». */
  | { commonType: true }
  /** Windfall : « the greatest number of cards a player discarded this way » (le plus grand nombre de cartes défaussées par un joueur, par l'effet précédent). */
  | { mostDiscarded: true }
  /** Shared Animosity : « each other attacking creature that shares a creature type with it » (la créature de l'événement). */
  | { sharedTypeAttackers: true }
  /** Groupe (700.8) : « the number of creatures in your party » (au plus un Clerc, un Voleur, un Guerrier et un Magicien, chaque créature n'en remplissant qu'un). */
  | { party: true }
  /** The Master of Keys : « mill twice X cards » (le X payé, multiplié par `times`). */
  | { xPaid: true }
  /** Commander's Insight : « X cards plus an additional card for each time they've cast a commander from the command zone this game » (joueur visé `of`, X en plus si `plusX`). */
  | { commanderCasts: number | "you"; plusX?: boolean }
  /** Localized Destruction, Aether Refinery : « the amount of {E} paid this way » (effet `payEnergy` précédent). */
  | { energyPaid: true }
  /** Graven Lore, Blessing of Frost : « the amount of {S} spent to cast ~ » (le mana de source neige dépensé pour lancer le sort, 107.4h). */
  | { snowSpent: true }
  /** Coalition Relic : « for each charge counter removed this way » (retirés par l'effet, pas par un coût). */
  | { countersRemoved: true }
  /** Combustible Gearhulk : « the total mana value of those cards » (les cartes meulées par l'effet précédent). */
  | { milledMv: true }
  /** Satya : « its mana value » (l'objet de la capacité retardée ou de l'événement, 707.2 : une copie a la valeur de mana de l'original). */
  | { eventManaValue: true }
  /** Myr Battlesphere : le X de « tap X untapped Myr you control » (permanents engagés ainsi). */
  | { tappedThisWay: true }
  /** Razorfield Ripper : « the amount of {E} you have » (marqueurs du contrôleur, à la résolution). */
  | { playerCounter: string }
  /** Vault 12 : « the total number of rad counters among players » (tous les joueurs encore en jeu). */
  | { playerCounterTotal: string }
  /** Fraying Sanity : « the number of cards put into their graveyard from anywhere this turn » (le joueur enchanté par l'Aura source). */
  | { toGraveyardThisTurnOfEnchanted: true }
  /** Nykthos : « your devotion to that color » (la couleur choisie en activant la capacité). */
  | { devotionToChosen: true }
  /** Voice of Many : « each opponent who controls fewer creatures than you » (leur nombre). */
  | { opponentsFewerCreatures: true }
  /** Tyranid Invasion : « the number of opponents you have » (adversaires encore en jeu). */
  | { opponentsCount: true }
  /** Oreskos Explorer : « the number of players who control more lands than you ». */
  | { playersMoreLands: true }
  /** Jace, Mirror Mage : la valeur de mana de la carte piochée et révélée par l'effet précédent (`drawReveal`). */
  | { revealedDrawnMv: true }
  | { greatest: "power" | "toughness" | "manaValue"; filter: PermanentFilter }
  /** Greater Good : « the sacrificed creature's power » (la créature sacrifiée pour le coût) ; Eldritch Evolution : sa valeur de mana. */
  | { sacrificed: "power" | "toughness" | "manaValue" }
  /** Luck Bobblehead : « for each even result » (dés lancés par l'effet précédent). */
  | { evenDice: true }
  /** Royal Talon Fighter Jet : « the number of +1/+1 counters on it » (la source). */
  | { counters: string }
  /** Multikicker (702.33c) : « for each time it was kicked » : le nombre de fois que le kicker de la source a été payé (0 sinon). */
  | { kicks: true }
  /** Dilemme du conseil : le nombre de votes pour une option (Orchard Elemental : « for each sprout vote »). */
  | { votes: string }
  /** Pact of the Serpent : « the number of creatures they control of the chosen type » (`chosenTypeOf` : numéro de la cible joueur). */
  | { chosenTypeOf: number }
  /** Crystal : « the number of colors that spell is » ; Shark Typhoon : « that spell's mana value » (le sort de l'événement « cast »). */
  | { eventSpell: "colors" | "manaValue" | "underpaid" }
  /** Immortus : « for each card you've drawn this turn ». */
  | { drawnThisTurn: true }
  /** Modular (702.43a) : « its +1/+1 counters » : les marqueurs qu'avait la créature morte (dernière information connue). */
  | { eventCounters: string }
  /** Transcendence : « for each 1 life you lost » (la quantité de l'événement déclencheur). */
  | { eventAmount: true }
  /** Jeska's Will : « for each card in target opponent's hand » (n° de la cible joueur). */
  | { handOf: number }
  /** Kaya, Orzhov Usurper : « the number of cards that player owns in exile » (les cartes exilées dont le joueur ciblé (n° de cible) est le propriétaire). */
  | { exileOf: number }
  /** Sycorax Commander : « the number of cards in their hand » (le joueur de l'événement). */
  | { eventHand: true }
  /** Ensnared by the Mara : « the total mana value of those exiled cards » (cartes exilées par l'effet précédent ; celles du joueur de l'événement s'il y en a un). */
  | { exiledMv: true }
  /** Sandstone Oracle : « the difference » entre la main du joueur choisi (n° de cible) et la sienne, si elle est plus grande (0 sinon). */
  | { handDifference: number }
  /** First Family : « the number of colors among permanents you control and spells you've cast this turn ». */
  | { colorsAmong: "permanentsAndSpells" }
  /** Flame On! : « the number of noncreature, nonland cards in your graveyard » (cartes de ces types, aucun des types exclus). */
  | { graveyard: { types: string[]; notTypes: string[] } }
  /** Rampage-like : « for each creature blocking it [beyond the first] » (Elvish Berserker, Hunding Gjornersen) : les bloqueurs de la source. */
  | { blockingSelf: true; beyondFirst?: boolean }
  /**
   * « for each card exiled this way », « the number of creatures destroyed this way », « card discarded this way » : les cartes
   * déplacées par l'effet précédent de la même résolution (le plus récent qui en a déplacé), avec leur zone de départ / d'arrivée et leur type.
   */
  | { thisWay: ThisWay }
  /** Décompte des effets statiques (`parseCount` de statics.ts), réutilisé par les effets : domaine (Gaea's Might), « other creature you control », « opponent you have »… */
  | { count: CountSpec };

/** Les cartes déplacées « this way » : zones (départ, arrivée) et types (« creature card », « nonland card »). */
export interface ThisWay {
  from?: "battlefield" | "hand" | "library" | "graveyard";
  to?: "exile" | "graveyard" | "hand" | "library" | "battlefield";
  types?: string[];
  /** « an instant or sorcery card » : au moins un de ces types (en plus de `types`). */
  anyTypes?: string[];
  notTypes?: string[];
}

/** Qui subit l'effet : « you », une cible, ou le joueur de l'événement déclencheur (« that player », « they »). */
/** `defending` : « defending player » (le joueur qu'attaque la source : Afflict). */
/** `gift` : l'adversaire choisi en promettant le cadeau du sort (702.174a). */
export type Who = "you" | "opponents" | "all" | "event" | "defending" | /** Le joueur attaquant (joueur actif, 506.2). */ "attacking" | /** Le propriétaire de la source (Yes Man). */ "owner" | /** Fraying Sanity : le joueur enchanté par l'Aura source (« enchanted player »). */ "enchanted" | "gift" | { target: number } | { controllerOf: number } | VillainWho;
/** Choix scélérat (701.55) : les joueurs qui, face au choix de l'effet `villain`, ont pris l'option `option` (0 ou 1), une fois par choix fait. */
/** « It's a 2/2 Cyberman artifact creature » : ce qu'est le permanent face cachée (708.2a). */
export type FaceDownAs = { types: string[]; subtypes: string[]; power: number; toughness: number; /** Yedora : « It's a Forest land » (pas une créature). */ notCreature?: boolean };
export type VillainWho = { villain: number; option: number };
/** Qui fait face à un choix scélérat : un `Who`, le propriétaire d'une cible (This Is How It Ends), les adversaires qui ont perdu au moins N PV ce tour (Davros), l'adversaire qui a le plus de PV (The Master, Gallifrey's End), ou le contrôleur de chaque cible (Hunted by The Family). */
export type VillainFacing = Who | { ownerOf: number } | { lostLifeAtLeast: number } | "mostLife" | { controllersOf: number[] };

/** « If you control eight or more lands, draw a card » : l'effet n'a lieu que si la condition tient à la résolution. */
export type Effect = EffectBase & {
  /** `another` : « if you control another Elf » (Dwynen's Elite), sans compter la source. */
  ifControls?: { filter: PermanentFilter; atLeast: number; another?: boolean; /** La phrase remplacée par « If you control …, instead … » : seulement sans ce permanent. */ not?: boolean };
  /** « if there are fifteen or more artifact cards in your graveyard » (Mirrodin Besieged). */
  ifGraveyard?: { types: string[]; atLeast: number; /** Maîtrise des sorts : « instant and/or sorcery cards » : l'un ou l'autre type. */ anyOf?: boolean; /** La phrase remplacée par « If there are … in your graveyard, instead … » (seuil) : seulement sans le seuil. */ not?: boolean };
  /** Reckoner Bankbuster : « if there are no charge counters on this Vehicle, … » (la source n'a plus de marqueurs de ce genre). */
  ifSelfNoCounters?: string;
  /** Treasure Map : « Then if there are three or more landmark counters on it, … » (la source a au moins autant de marqueurs de ce genre). */
  /** Ordeal of Nylea : `event` : « if it has three or more +1/+1 counters on it » (la créature de l'événement déclencheur, après le marqueur posé). */
  ifSelfCounters?: { kind: string; atLeast: number; event?: boolean };
  /** Azor's Gateway : « If cards with five or more different mana values are exiled with ~, … » (cartes liées à la source, 607.2a). */
  ifExiledWithDistinctMv?: number;
  /** Chandra, Fire of Kaladesh : « If ~ has dealt 3 or more damage this turn, … » (la source, ce tour, le même objet). */
  ifSelfDealtAtLeast?: number;
  /** Rescue : « If it was an artifact, … » : la cible (déjà retournée en main) avait ce type de carte. */
  ifTargetType?: { target: number; type: string };
  /** « If a land card was milled this way, … » (Hedge Whisperer) : au moins une carte de ce genre a été déplacée par un effet précédent. */
  ifThisWay?: ThisWay;
  /** Daredevil : « If that card is a Hero card, … » : l'une des cartes exilées par l'effet précédent a ce sous-type. */
  ifExiledSubtype?: string;
  /** Addendum : seulement si le sort a été lancé pendant une phase principale de son contrôleur. */
  ifMainPhase?: boolean;
  /** Vines of Vastwood : « If ~ was kicked, … » (le sort a été lancé avec son kicker). */
  ifKicked?: boolean;
  /** Plusieurs kickers (702.33b) : « If ~ was kicked with its {2}{R} kicker, … » : ce coût-là a été payé. */
  ifKickedWith?: string;
  /** « if it was kicked twice » (Archangel of Wrath) : le kicker a été payé au moins autant de fois. */
  ifKickedTimes?: number;
  /** « If you win the flip, … » / « If you lose the flip, … » (705) : selon le dernier tirage à pile ou face du sort. */
  ifFlip?: "win" | "lose";
  /** Table de dé (706.2) : « 1—9 | … » : seulement si le dernier jet est dans l'intervalle. */
  ifRoll?: { min: number; max: number };
  /** Luck Bobblehead : « If you rolled 6 exactly seven times » (résultats des dés lancés par cet effet). */
  ifDiceFace?: { face: number; times: number };
  /** Mr. House : « If you rolled 6 or higher » (le résultat du dé de l'événement déclencheur). */
  ifEventAmount?: { min: number };
  /** Affrontement : « If you win, … » / « Otherwise, … » après « Clash with an opponent » (Lash Out). */
  ifClash?: "win" | "lose";
  /** Volonté du conseil : « If grace gets more votes, … » ; `tie` : « … or the vote is tied » (Magister of Worth). */
  ifVote?: { option: string; tie?: boolean };
  /** Choix scélérat (701.55a) : l'effet fait partie de l'option `option` du choix d'indice `index` ; il a lieu une fois pour chaque joueur qui l'a prise (« that player » = ce joueur). */
  villain?: { index: number; option: number };
  /** « If ~ was kicked, … instead » : l'effet remplacé ne se produit que si le sort n'a pas été lancé avec son kicker. */
  ifNotKicked?: boolean;
  /** Cadeau (702.174k) : « If the gift was promised, … » (Wear Down) ; le don lui-même (« Gift a card ») le porte aussi. */
  ifGift?: boolean;
  /** « If you do, … » / « If you pay, … » après « you may pay … {E} » (effet `payEnergy`) : seulement s'il a payé. */
  ifPaid?: boolean;
  /** Tevesh Szat, Doom of Fools : « then draw another card if the sacrificed permanent was a commander » (le permanent sacrifié par le coût facultatif). */
  ifSacrificedCommander?: boolean;
  /** Zimone, Mystery Unraveler : « if this is the first time this ability has resolved this turn » (`true`) ; « Otherwise, … » (`false`). */
  ifFirstResolution?: boolean;
  /** Satya : « sacrifice that token unless you pay … {E} » : seulement s'il n'a pas payé (`payEnergy` qui précède). */
  ifNotPaid?: boolean;
  /** Amped Raptor : « if you cast it from your hand, … » (la source, permanent ou sort, a été lancée depuis la main). */
  ifCastFromHand?: boolean;
  /** « If the gift wasn't promised, … », ou la phrase remplacée par « If the gift was promised, instead … » (Into the Flood Maw). */
  ifNotGift?: boolean;
  /** « If ~'s surge cost was paid, … » (Crush of Tentacles) : le sort (ou le permanent source) a été lancé pour ce coût. */
  ifCastAlt?: "dash" | "blitz" | "spectacle" | "surge" | "prowl" | "emerge";
  /** « … instead » après une phrase précédente : celle-ci n'a lieu que sans ce coût (Rix Maadi Reveler). */
  ifNotCastAlt?: "dash" | "blitz" | "spectacle" | "surge" | "prowl" | "emerge";
  /** « If X is 5 or more, … » (Martial Coup). */
  ifXAtLeast?: number;
  /** Veil of Summer : « Draw a card if an opponent has cast a blue or black spell this turn » (couleurs en lettres). */
  ifOpponentCast?: { colors: string[] };
  /** Return Upon the Tide : « If it's an Elf, … » : la cible (par son numéro) a ce sous-type. */
  ifTargetIs?: { target: number; subtype?: string; /** General's Enforcer : « If it was a creature card » (type imprimé de la carte visée). */ cardType?: string; /** Yavimaya Bloomsage : « Then if that creature has power 7 or greater » (permanent visé, encore sur le champ de bataille). */ minPower?: number; /** Hadana's Climb : « Then if that creature has three or more +1/+1 counters on it ». */ minCounters?: { kind: string; atLeast: number } };
  /** Cours (Court of Grace) : « If you're the monarch, … » (724), « if you have the initiative » (725), « if you've completed a dungeon » (309.7) ; `not` : « If you're not the monarch, … » et la phrase remplacée par un « … instead ». */
  ifDesignation?: { which: "monarch" | "initiative" | "completedDungeon"; not?: boolean };
  /** « … if an opponent was dealt 7 or more damage this turn » (Spinerock Knoll) : condition lue par `parseStaticCondition`, vérifiée à la résolution. */
  ifCond?: StaticCondition;
  /** Lily Bowen : « … if its power is 16 or less » (`max`) / « Otherwise, … » (`over`) : la force de la source de la capacité à la résolution. */
  ifSelfPower?: { max?: number; over?: number };
  /** Marcus, Mutant Mayor : « draw a card if that creature has a +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it » : la créature de l'événement a (ou non, `not`) un marqueur de ce genre à la résolution. */
  ifEventHasCounter?: { kind: string; not?: boolean };
  /** Vexing Radgull : « that player gets two rad counters if they don't have any rad counters. Otherwise, proliferate » : le joueur de l'événement n'a aucun marqueur de radiation (`none`) ou en a (`some`), vérifié à la résolution. */
  ifEventPlayerRad?: "none" | "some";
  /** Aradesh, the Founder : « If that creature's power is 4 or greater, … » (la créature de l'événement, à la résolution). */
  ifEventPower?: number;
};

type EffectBase =
  | { type: "draw"; who: Who; count: Amount }
  /** Arcane Denial : « may draw up to two cards » : chaque joueur choisit combien piocher, de 0 à `max`. */
  | { type: "drawUpTo"; who: Who; max: number }
  /**
   * Arcane Denial : « Its controller may draw up to two cards at the beginning of the next turn's upkeep » : capacité retardée (603.7)
   * qui se déclenche à l'entretien du tour suivant ; `body` est lu comme une capacité déclenchée, « that player » = le joueur `who`.
   */
  /** Teferi, Hero of Dominaria +1 : « At the beginning of the next end step, … » (capacité retardée du lanceur, 603.7 ; `body` se lit comme une capacité d'étape de fin). */
  | { type: "delayedNextEnd"; body: string }
  /** Karn Liberated −14 : « Restart the game, leaving in exile all non-Aura permanent cards exiled with ~. Then put those cards onto the battlefield under your control. » (727). */
  | { type: "restartGame"; putOnBattlefield: boolean }
  | { type: "delayedNextUpkeep"; who: Who; body: string; /** « At the beginning of your next upkeep » (pactes) : le prochain entretien du lanceur, pas celui du tour suivant. */ yours?: boolean }
  /**
   * Animate Dead : « Return enchanted creature card to the battlefield under your control and attach ~ to it » (`target` absent : la carte
   * enchantée au cimetière) ; Necromancy : « it becomes an Aura with "enchant creature put onto the battlefield with ~." Put target creature
   * card from a graveyard onto the battlefield under your control and attach ~ to it » (`becomeAura`). L'Aura n'enchante plus que cette créature.
   */
  | { type: "reanimateAttach"; target?: number; becomeAura?: boolean; /** Dance of the Dead : « Put enchanted creature card onto the battlefield tapped under your control ». */ tapped?: boolean }
  /** Animate Dead : « When ~ leaves the battlefield, that creature's controller sacrifices it » (la créature mise sur le champ de bataille par ~). */
  | { type: "sacrificeReanimated" }
  /**
   * Demonic Consultation : « Choose a card name. Exile the top six cards of your library, then reveal cards from the top of your library until
   * you reveal a card with the chosen name. Put that card into your hand and exile all other cards revealed this way. » (nom choisi à la résolution).
   */
  | { type: "namedRevealUntil"; exileFirst: number }
  /**
   * Tainted Pact : « Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled
   * this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first. »
   */
  | { type: "exileUntilKeepOrPair" }
  /** Mana Drain : « At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value » (603.7, première ou seconde phase principale). */
  /** Plasm Capture : « At the beginning of your next first main phase, add X mana in any combination of colors » (`anyColors` : `mana` est ignoré). */
  | { type: "delayedManaNextMain"; mana: string; amount: Amount; anyColors?: boolean }
  | { type: "destroy"; target: number; /** V.A.T.S. : « Destroy the chosen creatures » (toutes les cibles à partir de cet indice). */ fromIndex?: boolean }
  /** `countersOnSelf` : Bane of Progress, un marqueur +1/+1 sur la source par permanent détruit. */
  | { type: "destroyAll"; filter: PermanentFilter; /** Ajani Vengeant : « all lands target player controls » (numéro de la cible joueur). */ player?: number; countersOnSelf?: boolean; exceptCreated?: boolean; /** The Nipton Lottery : « destroy all other creatures » (sauf le permanent tiré au hasard). */ exceptChosen?: boolean; /** The Moment : « with mana value less than or equal to the number of time counters on ~ » (compté à la résolution). */ maxMvCounters?: string; /** Steel Hellkite : « with mana value X ». */ manaValueX?: boolean; /** « whose controller was dealt combat damage by this creature this turn ». */ controllerDamagedBySelf?: "combat" | "any" }
  /** « you may exile it » : la carte de l'événement (morte) quitte le cimetière pour l'exil. */
  | { type: "exileEventCard" }
  /** No Mercy : « Whenever a creature deals damage to you, destroy it. » (la créature de l'événement). */
  /** `ifAttacked` : Berserk, « destroy that creature if it attacked this turn ». */
  | { type: "destroyEvent"; ifAttacked?: boolean; /** Ohran Viper, Thicket Basilisk : « destroy that creature at end of combat » (capacité retardée, 603.7). */ atEndOfCombat?: boolean }
  /** Grafted Exoskeleton : « sacrifice that permanent » (le permanent de l'événement, s'il est encore là et qu'on le contrôle). */
  | { type: "sacrificeEvent" }
  /** Berserk : « At the beginning of the next end step, destroy that creature if it attacked this turn. » (capacité retardée, 603.7). */
  | { type: "delayedDestroyTarget"; target: number; ifAttacked: boolean }
  /** Serpent's Soul-Jar : jusqu'à la fin du tour, lancer un sort de ce type parmi les cartes exilées avec la source. */
  | { type: "castExiledWith"; types: string[] }
  /** Hideaway N (702.75a) : regarder les N cartes du dessus, en exiler une face cachée (liée à la source), le reste dessous dans un ordre aléatoire. */
  | { type: "hideaway"; count: number }
  /** « You may play the exiled card without paying its mana cost » : la carte cachée par la source (702.75b). */
  | { type: "playHideaway" }
  /** Dauthi Voidwalker : « Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost. » (choix à la résolution). */
  | { type: "playChosenExiledFree"; counter: string }
  /** Cavalier of Gales : « shuffle it into its owner's library ». */
  | { type: "shuffleEventCard" }
  /** Cavalier of Gales : mettre N cartes de sa main sur le dessus de sa bibliothèque. */
  /** « discard three cards » : les cartes de sa main sont choisies à la résolution. */
  /** `unlessType` : « discard two cards unless you discard an artifact card » (Tezzeret) : une seule carte de ce type suffit. */
  /** `optional` : « you may discard a card » lu comme action (apprendre, 701.48 : sans réserve en Commander, on peut défausser puis piocher, ou ne rien faire). */
  /**
   * « Target player discards a card », « Each opponent discards two cards », « that player discards a card at random » :
   * chaque joueur concerné choisit dans sa main (701.9b), sauf au hasard.
   */
  | { type: "discardPlayers"; who: Who; count: number; random?: boolean; /** Karn Liberated : « exiles a card from their hand » (exil choisi par le joueur, pas une défausse) ; `orPermanent` : Nicol Bolas, « … or a permanent they control ». */ exile?: boolean; orPermanent?: boolean; /** Plaguecrafter : « Each player who can't discards a card » : seulement les joueurs qui n'avaient aucun permanent à sacrifier pour le `sacrificeMany` précédent. */ ifCantSacrifice?: boolean }
  /** Marqueurs de joueur : « each opponent gets two rad counters » (Nuka-Cola Vending Machine, radiation). */
  /** « The Ring tempts you » (701.54) : le joueur choisit une créature qu'il contrôle comme porteur de l'Anneau. */
  | { type: "ringTempts" }
  /** « Transform this creature » (701.28) : la source se transforme (Bloodline Keeper, Huntmaster of the Fells). */
  | { type: "transformSelf"; /** Search for Azcanta : « you may transform ~ » (choix demandé à la résolution). */ optional?: boolean }
  /** « It becomes night » / « it becomes day » (726.2). */
  | { type: "setDayNight"; to: "day" | "night" }
  /** Redirect, Misdirection : le lanceur choisit de nouvelles cibles pour le sort ciblé (115.7). */
  | { type: "changeTargets"; target: number; /** Spellskite : une des cibles devient la source. */ toSelf?: boolean; /** « change the target » : la cible doit changer si possible (115.7a). */ mustChange?: boolean }
  /** « Venture into the dungeon » (701.49) ; `undercity` : « venture into Undercity » (725.2). */
  | { type: "venture"; undercity?: boolean }
  /** « You take the initiative » (725.2). */
  | { type: "takeInitiative"; who: Who }
  /** Radiation (725.? / 702 « rad counters ») : au début de la phase principale précombat, meuler autant de cartes que de marqueurs rad ; chaque carte non-terrain fait perdre 1 PV et retire un marqueur. */
  | { type: "radiation" }
  /** Capacité retardée sur plusieurs objets (603.7) : « At the beginning of the end step, exile / sacrifice / return those objects ». */
  | { type: "delayedBatch"; action: "exile" | "sacrifice" | "returnHand" | "returnBattlefield" | "phaseOut"; tapped?: boolean; extraCounters?: boolean; /** Vanish into Memory : « If you do, discard cards equal to that creature's toughness » (endurance une fois revenue). */ discardToughness?: boolean }
  /** Vitesse (702.179) : « increase your speed by 1 » (jusqu'à 4). */
  | { type: "increaseSpeed" }
  /** L'Anneau (niveau 3) : « that creature's controller sacrifices it at end of combat » (la créature de l'événement). */
  | { type: "sacrificeEventAtEndOfCombat" }
  /** Mardu Blazebringer : « When ~ attacks or blocks, sacrifice it at end of combat » (la source). */
  | { type: "sacrificeSelfAtEndOfCombat" }
  | { type: "playerCounters"; who: Who; kind: string; count: Amount; /** Survivor's Med Kit : « loses all rad counters » (tous les marqueurs de ce type sont retirés). */ loseAll?: true }
  /**
   * « you may pay {E}{E} », « you may pay eight {E} », « you may pay an amount of {E} equal to that permanent's mana value », « you may pay one or more {E} »
   * (`amount: "any"`) : payé à la résolution (choix demandé avant) ; les effets suivants marqués `ifPaid` n'ont lieu que s'il a payé (« If you do », « If you pay »).
   */
  | { type: "payEnergy"; amount: Amount | "any" }
  /** Myr Battlesphere : « you may tap X untapped Myr you control » : X choisi à la résolution (les permanents engagés) ; « If you do » suit (`ifPaid`). */
  | { type: "tapUntappedX"; filter: PermanentFilter }
  /** Myr Battlesphere : « deals X damage to the player or planeswalker it's attacking » (la source attaque ; 506.3). */
  | { type: "damageAttacked"; amount: Amount }
  /** Filigree Racer : « target instant or sorcery card in your graveyard gains jump-start until end of turn » (702.133a). */
  | { type: "grantJumpStart"; target: number }
  /** Desdemona : « … gains escape until end of turn. The escape cost is equal to its mana cost plus exile N other cards from your graveyard » (702.138). */
  | { type: "grantEscape"; target: number; exile: number }
  /** The Grim Captain's Locker : « Until end of turn, each creature card in your graveyard gains "Escape—{3}{B}, Exile four other cards from your graveyard." » (702.138). */
  | { type: "grantEscapeAll"; types: string[]; mana: string; exile: number }
  | { type: "discardChoose"; count: number; /** Illuminate History : « Discard any number of cards » (`count` vaut 99, au plus la main). */ anyNumber?: boolean; drawFirst?: Amount; unlessType?: string; /** Wonderscape Sage : rien à défausser si le terrain du coût avait un type de terrain non de base (`sacrificedNonbasicLandType`). */ unlessCostNonbasicLand?: true; thenDraw?: number; /** Fable of the Mirror-Breaker : « draw that many cards » (autant que de cartes défaussées). */ thenDrawThatMany?: boolean; optional?: boolean; learn?: boolean; /** Azor's Gateway : « exile a card from your hand » : exilée au lieu d'être défaussée, liée à la source (`exiledWith`). */ exileLinked?: boolean; /** Lukka : « If a creature card was discarded this way, draw two cards instead. » */ thenDrawIfType?: { type: string; count: number } }
  /** Heart-Shaped Herb : on peut sacrifier une créature, qui revient sous le contrôle de son propriétaire avec des marqueurs ; on devient le monarque. */
  | { type: "sacrificeReturn"; counters: number; monarch: boolean }
  /** Spirit-Sister's Call : « Choose target permanent card in your graveyard. You may sacrifice a permanent that shares a card type with the chosen card. If you do, return the chosen card … to the battlefield » (`exileIfLeaves` : « it gains "If this permanent would leave the battlefield, exile it instead…" »). */
  | { type: "sacrificeSharedReturn"; target: number; exileIfLeaves: boolean }
  | { type: "handToTop"; count: number; drawFirst?: number }
  /** Sylvan Library : choisir des cartes de la main piochées ce tour (après avoir pioché `drawFirst` cartes). */
  | { type: "chooseDrawn"; count: number; drawFirst?: number }
  /** Pour chaque carte choisie par l'effet précédent : payer `life` PV pour la garder, sinon la remettre sur le dessus. */
  | { type: "payLifeOrTop"; life: number }
  /** Incandescent Soulstoke : une carte de sa main sur le champ de bataille (au choix), célérité, sacrifiée à la fin du tour. */
  /** Incandescent Soulstoke (`subtype`), Growth Spiral (`land`, pioche d'abord `drawFirst` cartes). */
  /** Last March of the Ents (`any` : autant de créatures que voulu), Shadowfax (`lesserPower` : force inférieure à la source, `attacking` : engagée et attaquante). */
  | {
      type: "putFromHand";
      subtype?: string;
      land?: boolean;
      drawFirst?: Amount;
      haste: boolean;
      sacrificeAtEnd: boolean;
      any?: boolean;
      /** Tooth and Nail : « up to two creature cards » (au plus ce nombre de cartes de créature). */
      upTo?: number;
      lesserPower?: boolean;
      attacking?: boolean;
      /** Elvish Pioneer, Curzon Dax, Goblin Lackey : « a basic land card », « a creature card with mana value 3 or less », « a Goblin permanent card » de sa main (filtre sur la carte). */
      filter?: PermanentFilter;
      /** « … from your hand onto the battlefield tapped » (Elvish Pioneer, Terrain Generator). */
      tapped?: boolean;
      /** Paladin Elizabeth Taggerdy : « with mana value X or less …, where X is ~'s power » (force de la source au moment du choix). */
      maxMvSelfPower?: boolean;
      /** Zara, Renegade Recruiter : « look at defending player's hand. You may put a creature card from it onto the battlefield under your control tapped and attacking … » (carte de la main du joueur attaqué). */
      fromDefenderHand?: boolean;
      /** Zara : « Return that creature to its owner's hand at the beginning of the next end step. » */
      returnAtEnd?: boolean;
      /** The First Tyrannic War : « If its mana cost contains {X}, it enters with a number of +1/+1 counters on it equal to … » (614.1c, `ifManaCostX` : seulement si le coût de mana de la carte contient {X}). */
      counters?: { kind: string; count: Amount; ifManaCostX?: boolean };
    }
  /** Storm Fleet Negotiator : « Parley — each player reveals the top card of their library. For each nonland card revealed this way, you create a Map token. Then each player draws a card. » */
  | { type: "parleyMaps" }
  /** Explore : « You may play an additional land this turn. » */
  | { type: "extraLand"; count: number }
  /**
   * Haunting Voyage, Wake the Dead : des cartes de créature de son cimetière, choisies à la résolution,
   * du type choisi en lançant (`chosenType`), toutes si le sort a été présagé (`allIfForetold`).
   */
  /** Pyre of Heroes : une créature de la bibliothèque qui partage un type avec la créature sacrifiée, de valeur de mana +1. */
  | { type: "searchSharingType"; mvPlus: number }
  /** Descendants' Fury : sacrifier une des créatures qui ont infligé des blessures, révéler jusqu'à une créature de même type. */
  | { type: "sacrificeOneReveal" }
  /** `permanents` : cartes d'artefact et/ou d'enchantement non-Aura de valeur de mana X ou moins (Dance of the Manse) ;
   *  `upTo` : « jusqu'à X » (aucun minimum) ; `bigX` : si X vaut 6 ou plus, elles sont aussi des créatures 4/4. */
  | { type: "returnCards"; count: number | "X"; /** Port of Karfell : « return a creature card from your graveyard to the battlefield tapped » (choix obligatoire s'il y en a un, arrive engagée). */ required?: boolean; tapped?: boolean; chosenType?: boolean; allIfForetold?: boolean; sacrificeAtEnd?: boolean; permanents?: boolean; upTo?: boolean; bigX?: boolean }
  /** Horde of Notions : la carte ciblée du cimetière se joue gratuitement ce tour-ci. */
  /**
   * Replicating Ring : « create eight colorless snow artifact tokens named Replicated Ring with "{T}: Add one mana of any color." » :
   * un jeton d'artefact (non créature) défini par son nom et son texte ; `snow` : supertype neige.
   */
  | { type: "customArtifactToken"; name: string; count: Amount; text: string; snow?: boolean }
  | { type: "playFromGraveyard"; target: number }
  /** Jorn (Kaldring) : « You may play target snow permanent card from your graveyard this turn. If you do, it enters tapped » (permission jusqu'à la fin du tour, coût normal ; `tapped` : arrive engagé). */
  | { type: "playFromGraveyardTurn"; target: number; tapped?: boolean }
  /** Emry : « Choose target artifact card in your graveyard. You may cast that card this turn. » (en payant, aux timings normaux). */
  | { type: "castFromGraveyardTurn"; target: number; /** Jace, Telepath Unbound : « If that spell would be put into your graveyard, exile it instead. » */ exileInstead?: boolean }
  /** Conduit of Worlds : lancer la carte ciblée de son cimetière si aucun sort n'a été lancé ce tour ; plus aucun sort ensuite. */
  | { type: "castFromGraveyardAlone"; target: number }
  /**
   * Torrential Gearhulk, Goblin Dark-Dwellers : « you may cast target instant card from your graveyard without paying its mana cost » (lancé
   * pendant la résolution, 608.2g) ; `exileInstead` : « If that spell would be put into a graveyard, exile it instead » (614.1a).
   */
  | { type: "castGraveyardFree"; target: number; exileInstead?: boolean; /** Diluvian Primordial : « for each opponent, … up to one target … from that player's graveyard » : toutes les cibles à partir de `target`, lancées l'une après l'autre. */ each?: boolean }
  /** 614.1a jusqu'à la fin du tour : « If a creature an opponent controls would die this turn, exile it instead » (Malicious Eclipse, Malicious Malfunction). */
  | { type: "graveyardReplaceTurn"; rep: GraveyardReplace }
  /** Gather Specimens : « If a creature would enter the battlefield under an opponent's control this turn, it enters under your control instead. » (614.1c, 616.1b) */
  | { type: "enterControlTurn" }
  /** 614.11 « The next time you would draw a card this turn, X instead » (Words of Worship) : `effects` à la place de la prochaine pioche du lanceur ce tour. */
  | { type: "drawShield"; effects: Effect[]; label: string }
  /**
   * Kethis : « Until end of turn, each legendary card in your graveyard gains "You may play this card from your graveyard." »
   * Les cartes du filtre présentes au cimetière à la résolution peuvent être jouées (`lands`) ou lancées depuis le cimetière ce tour-ci.
   */
  | { type: "graveyardPlayable"; filter: GraveyardFilter; lands: boolean }
  /** Living Death. */
  | { type: "livingDeath" }
  /** Endurance : le joueur met son cimetière au-dessous de sa bibliothèque, dans un ordre aléatoire. */
  | { type: "graveyardToBottom"; who: Who }
  /** Clear the Mind, Struggle // Survive, Feldon's Cane : « target player shuffles their graveyard into their library ». */
  | { type: "shuffleGraveyard"; who: Who }
  /** Decompose, Dwell on the Past, Footbottom Feast : toutes les cartes de cimetière visées à partir de l'indice `first` (autant que voulu, `TargetSpec.anyNumber`) partent au même endroit. */
  /** Overseer of Vault 76 : « you may remove three quest counters from among permanents you control » (payé à la résolution ; `state.paid` si retirés). */
  | { type: "removeCountersAmong"; kind: string; count: number; optional?: boolean }
  | { type: "graveyardCards"; first: number; to: "exile" | "library" | "libraryTop" | "libraryBottom" | "hand" | /** Marshal's Anthem : sous le contrôle du lanceur. */ "battlefield" }
  /** Cavalier of Dawn : le contrôleur de la cible (détruite) crée un jeton. */
  | { type: "tokenForController"; target: number; token: TokenSpec }
  /** Cavalier of Thorns : révéler N cartes, un terrain sur le champ de bataille, le reste au cimetière. */
  | { type: "revealLandRestGraveyard"; count: number }
  /** Tyrant of Discord : l'adversaire sacrifie un permanent au hasard, et recommence tant que c'est un non-terrain. */
  | { type: "randomSacrificeLoop"; player: number }
  /** `returnAtEnd` : revient sous le contrôle de son propriétaire au début de sa prochaine étape de fin. */
  /** `untilMonarch` : Palace Jailer, l'exil dure jusqu'à ce qu'un adversaire du lanceur devienne le monarque. */
  /** `untilLeaves` : « until ~ leaves the battlefield » (Mysterious Limousine) : la carte revient quand la source part. */
  | { type: "moveCounterSelfToTarget"; kind: string; target: number }
  | { type: "sacrificeOrDamage"; target: number; damage: number }
  | { type: "exile"; target: number; /** Stalking Leonin : « if it's controlled by the chosen player » (l'adversaire choisi en secret par la source). */ ifSecretPlayer?: boolean; returnAtEnd?: boolean; untilMonarch?: boolean; untilLeaves?: boolean; withSource?: boolean }
  /**
   * Prévention de blessures jusqu'à la fin du tour (615) : « Prevent all combat damage that would be dealt this turn » (Darkness),
   * « … to you [and planeswalkers you control] this turn » (Take the Bait), « … by non-Elf creatures » (Galadhrim Ambush), « … by creatures your opponents control ».
   */
  /**
   * Prévention jusqu'à la fin du tour (615) : « Prevent all combat damage that would be dealt this turn », « Prevent the next 1 damage that would be dealt to any target this turn »
   * (Barrenton Medic), « Prevent all damage that would be dealt to creatures you control this turn », « … by nongreen creatures », « … to and dealt by target creature ».
   * `to` : les destinataires (une seule clause suffit) ; `by` : la source. `next` : les N prochaines blessures seulement. `both` : « to and dealt by » (deux préventions).
   * `once` (615.8) : « The next time a source of your choice would deal damage to you this turn, prevent that damage » (Circle of Protection: Red) : seulement la prochaine fois.
   * `then` (615.5) : la suite, juste après chaque prévention, « that much » valant les blessures prévenues et « that source's controller » le contrôleur de leur source
   * (Acolyte's Reward, Deflecting Palm, Test of Faith) ; `thenFrom` : seulement si la source a ces propriétés (« If damage from a red source is prevented this way », Honorable Passage).
   */
  /** « Prevent the next N damage that would be dealt this turn to any number of targets, divided as you choose » (Embolden) : un emplacement par blessure à partir de `from` (comme `damageDivided`, 601.2d). */
  | { type: "preventDivided"; from: number; amount: Amount }
  | { type: "preventDamage"; /** « Until your next turn, prevent … » (Dovin, Hand of Control) : jusqu'au début du prochain tour du contrôleur au lieu de la fin du tour. */ untilNextTurn?: boolean; combat?: boolean; noncombat?: boolean; /** « the next X damage » : X payé (Temper, Vengeful Archon). */ next?: number | "X"; both?: boolean; once?: boolean; to?: PreventTo; by?: PreventBy; then?: Effect[]; thenFrom?: ChosenSource }
  /**
   * Capacité retardée sur les objets de l'effet précédent (603.7) : « Exile them at the beginning of the next end step »,
   * « Return that card to the battlefield under its owner's control at the beginning of the next end step » (Flickerwisp, Chandra).
   * `anyPlayer` : la prochaine étape de fin de n'importe quel joueur ; sinon celle de son contrôleur.
   */
  /** `of` : la source (Deathknell Kami) ou la cible d'un effet précédent (Krovikan Elementalist) ; sans `of`, les objets créés par l'effet précédent. */
  | { type: "delayedAtEnd"; action: "exile" | "sacrifice" | "returnBattlefield" | "returnHand" | "phaseOut"; tapped?: boolean; of?: "self" | { target: number } | { targetsFrom: number }; /** Semester's End : « Each of them enters with an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker. » */ extraCounters?: boolean; /** Lukka : « Exile it at the beginning of your next upkeep. » */ atUpkeep?: boolean; /** Vanish into Memory : « If you do, discard cards equal to that creature's toughness » (après le retour). */ discardToughness?: boolean; /** Satya : « sacrifice that token unless you pay an amount of {E} equal to its mana value ». */ unlessEnergyMv?: boolean }
  /** Mechtitan : le jeton rend les cartes exilées avec la Véhicule qui l'a créé (lien `exileLink`), sauf cette Véhicule, engagées. */
  | { type: "returnLinkedExile" }
  /** « return each other card exiled with ~ to the battlefield under its owner's control », seulement si l'exil précédent a eu lieu. */
  | { type: "returnExiledWith" }
  /** Admonition Angel : « return all cards exiled with it to the battlefield under their owners' control » ; Trove Warden : « put each permanent card exiled with it onto the battlefield … » (`permanentsOnly`). */
  | { type: "returnAllExiledWith"; permanentsOnly?: boolean }
  /** « you become the monarch », « target opponent becomes the monarch » (règle 724). */
  | { type: "monarch"; who: "you" | { target: number } }
  /** The Eternal Wanderer −4 : chaque joueur garde la créature choisie et sacrifie les autres. */
  /** The Eternal Wanderer : une créature par joueur ; Tragic Arrogance : un artefact, une créature, un enchantement et un planeswalker par joueur (`types`), puis on sacrifie tous les autres permanents non-terrain (`allNonland`). */
  | { type: "keepOnePerPlayer"; types?: string[]; allNonland?: boolean }
  /** Alicia Masters : chaque joueur reprend le contrôle des créatures dont il est propriétaire. */
  | { type: "returnControlAll" }
  /** Ultimate Nullification : le sort lui-même va au fond de la bibliothèque de son propriétaire au lieu du cimetière. */
  | { type: "selfToLibraryBottom" }
  | { type: "exileAll"; filter: PermanentFilter; /** Everything Comes to Dust : sauf les créatures qui partagent un type de créature avec une créature qui a convoqué le sort. */ exceptConvokedTypes?: boolean; /** Autres groupes exilés en même temps (« …, all artifacts, and all enchantments »). */ also?: PermanentFilter[] }
  /** Mise hors phase (règle 702.26) : « target creature phases out », « All permanents you control phase out ». */
  /** Renegade Silent : « This creature phases out. » (la source de la capacité, 702.26). */
  | { type: "phaseOutSelf" }
  /** Weeping Angel : « this creature isn't a creature until end of turn » (couche 4). */
  | { type: "selfNotCreatureTurn" }
  /** The Toymaker's Trap : un nombre de 1 à `max` choisi en secret (jamais deux fois le même), deviné par un adversaire. */
  | { type: "secretNumberGuess"; max: number }
  /** Don't Blink : jusqu'à la fin du tour, les créatures qui arriveraient depuis l'exil (ou lancées depuis l'exil) sont mélangées dans la bibliothèque. */
  | { type: "enterFromExileShuffleTurn" }
  /** The Flood of Mars : la cible devient une copie de la source si c'est une créature, gagne ce sous-type de terrain si c'est un terrain (pour toujours). */
  | { type: "copySelfOrLandType"; target: number; landSubtype: string }
  /** Time Reaper : « put target face-up card they own in exile on the bottom of their library. If you do, you gain 3 life. » */
  | { type: "exiledToBottom"; target: number; gainLife?: number }
  /** Descendants' Path : « reveal the top card of your library. If it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost. If you don't cast it, put it on the bottom of your library. » */
  | { type: "revealTopCastSharingType" }
  /** Bronzebeak Foragers : « put target card … exiled with this creature into its owner's graveyard » (la carte exilée et liée à la source). */
  | { type: "exiledToGraveyard"; target: number }
  /** Vislor Turlough : un adversaire choisi en prend le contrôle (ou non : « you may ») ; provoquée tant qu'il la contrôle. */
  | { type: "donateSelfGoaded" }
  | { type: "phaseOut"; target: number; /** « any number of target » : tous les objets visés à partir de cet indice. */ fromIndex?: boolean; /** « until ~ leaves the battlefield » (The Moment) ; `tapped` : « can't phase in for as long as ~ remains tapped » (The Pandorica). */ until?: "leaves" | "tapped" }
  | { type: "phaseOutAll"; filter: PermanentFilter; until?: "leaves"; /** Out of Time : « Put a time counter on ~ for each creature that phased out this way ». */ countersPerPhased?: string }
  /** Ripples of Potential : « Proliferate, then choose any number of permanents you control that had a counter put on them this way. Those permanents phase out. » (parmi ceux qui prolifèrent). */
  | { type: "phaseOutProliferated" }
  /** Teferi's Protection : « Until your next turn, your life total can't change and you gain protection from everything. » */
  | { type: "playerUntilNextTurn"; lifeCantChange: boolean; protection: boolean; protectionFromOpponents?: boolean; /** Cone of Cold : « Until your next turn, creatures your opponents control enter tapped » (614.1c, remplacement). */ opponentsCreaturesEnterTapped?: boolean }
  /** `fromIndex` : Vronos, « For each opponent, return up to one target nonland permanent that player controls to its owner's hand » (toutes les cibles à partir de `target`). */
  | { type: "bounce"; target: number; fromIndex?: boolean }
  /** « Return each nonland permanent you don't control to its owner's hand » (Cyclonic Rift surchargé). */
  | { type: "bounceAll"; filter: PermanentFilter; /** Aethersquall Ancient : « all other creatures » (sauf la source). */ exceptSelf?: boolean; /** River's Rebuke : « all nonland permanents target player controls » (numéro de la cible joueur). */ player?: number; /** Zimone's Hypothesis : « with power of the chosen quality » (indice de l'effet `chooseParity`). */ parityOf?: number }
  /** Echoing Truth : « Return target nonland permanent and all other permanents with the same name as that permanent to their owners' hands » ;
   * Mists of Lórien : « … and each other nonland permanent with the same mana value as that permanent … » (comparés à la résolution, 608.2h). */
  /** Hubris : « Return target creature and all Auras attached to it to their owners' hands » ; Orzhov Charm : « … all Auras you control attached to it … » ;
   * Word of Undoing : « … all white Auras you own attached to it … ». */
  | { type: "bounceWithAuras"; target: number; auras: PermanentFilter }
  | { type: "bounceWithSame"; target: number; same: "name" | "manaValue"; filter: PermanentFilter }
  /** Zimone's Hypothesis : « Then choose odd or even. » (choix à la résolution ; zéro est pair). */
  | { type: "chooseParity" }
  /** Animist's Awakening : « untap those lands » (les terrains mis sur le champ de bataille par l'effet précédent). */
  | { type: "untapThisWay" }
  /** Oversimplify : « Each player creates a 0/0 … token and puts a number of +1/+1 counters on it equal to the total power of creatures they controlled that were exiled this way. » */
  | { type: "eachPlayerTokenExiledPower"; token: TokenSpec; kind: string }
  /** Nexus Mentality : « Move all counters from target nonland permanent you control onto another target nonland permanent you control. » (122.5 : retirés puis mis). */
  | { type: "moveAllCounters"; from: number; to: number }
  /** Nesting Grounds : « Move a counter from target permanent you control onto a second target permanent » (le genre de marqueur est choisi à la résolution s'il y en a plusieurs ; `kind` : genre imposé). */
  | { type: "moveCounter"; from: number; to: number; kind?: string }
  /** Nexus Mentality : « Remove all counters from target nonland permanent you control. » (le nombre retiré sert à « for each counter removed this way »). */
  | { type: "removeAllCounters"; target: number }
  /** Zimone's Hypothesis : « You may put a +1/+1 counter on a creature. » (sans ciblage : le permanent est choisi à la résolution ; `optional` : « you may »). */
  | { type: "counterChosen"; filter: PermanentFilter; kind: string; count: number; optional?: boolean }
  /** Golgari Rot Farm (karoo) : « return a land you control to its owner's hand » (choix obligatoire, la source comprise). */
  | { type: "bounceOwnChoose"; filter: PermanentFilter; /** Kefnet the Mindful : « you may return a land you control… » (le joueur peut n'en choisir aucun). */ optional?: true; /** Dust Elemental : « return three creatures you control » ; `upTo` : « up to two lands » (Kazandu Stomper). */ count?: number; upTo?: true; /** Yarok's Wavecrasher : « return another creature you control » (pas la source). */ other?: true }
  /** `eventCard` : la créature de l'événement (« deals damage … to that creature », Storm). */
  /** `unpreventable` (615.12) : « The damage can't be prevented » (Combust). */
  | { type: "damage"; target: number | "event" | "you" | "eventCard" | /** Ghyrson Starn : « that permanent or player » (le destinataire des blessures de l'événement). */ "eventRecipient"; amount: Amount; unpreventable?: boolean; /** Warstorm Surge : « it deals damage … » : la créature de l'événement est la source des blessures. */ fromEvent?: boolean; /** Craig Boone : « unless that creature's controller has ~ deal that much damage to them » : ce joueur choisit de subir les blessures à la place. */ orController?: boolean }
  /** 615.12 : « Damage can't be prevented this turn » (Flaring Pain, Unstable Footing). */
  | { type: "damageUnpreventableTurn" }
  /** Chandra's Outrage, Melt Terrain : « ~ deals 2 damage to that creature's controller » (le contrôleur de la cible `target`, même si elle a quitté le champ de bataille). */
  /**
   * Blessures réparties (601.2d) : Fire Covenant, Electrolyze : « ~ deals X damage divided as you choose among any number of target creatures ».
   * Chaque emplacement de cible à partir de `from` vaut 1 blessure (le même objet peut revenir) ; au plus `amount` blessures sont infligées.
   */
  | { type: "damageDivided"; from: number; amount: Amount; /** Shatterskull Smashing : « If X is 6 or more, ~ deals twice X damage divided as you choose among them instead » (chaque emplacement vaut 2 blessures). */ doubleIfXAtLeast?: number }
  | { type: "damageControllerOf"; target: number; amount: Amount }
  /** Repentance, Solar Blaze : « target creature deals damage to itself equal to its power » (`target`), « each (tapped) creature deals damage to itself equal to its power » (`each`) ; la créature est la source (contact mortel, lien de vie). */
  | { type: "damageSelf"; target?: number; each?: PermanentFilter }
  /** Heat of Battle, Dingus Staff : « ~ deals N damage to that creature's controller » (la créature de l'événement, sans cible). */
  /** Rakdos Charm : « Each creature deals 1 damage to its controller » (chaque créature est la source de ses propres blessures, 120.3). */
  | { type: "damageEachCreatureToController"; amount: Amount }
  | { type: "damageEventController"; amount: Amount; /** Vengeful Ancestor : « it deals 1 damage to its controller » : la créature de l'événement est la source. */ fromEvent?: boolean }
  /** `otherOpponents` : les adversaires sauf le joueur de l'événement (Human Torch : « each other opponent »). */
  /**
   * « ~ deals 3 damage to each creature without flying and each player », « … to each other creature »,
   * « … to each opponent and each creature and planeswalker they control » : les blessures sont infligées en même temps (120.2)
   * à chaque permanent qui correspond à l'un des `permanents` et à chaque joueur de `players`. `other` : pas la source.
   */
  /** Âme liée (702.95) : apparier la source avec une autre créature non appariée qu'on contrôle (`event` : celle qui vient d'arriver). */
  | { type: "soulbondPair"; event?: boolean }
  /** Killer : « ~ deals 3 damage to target creature and each other creature that shares a creature type with it » (en même temps, 120.2). */
  | { type: "damageSharedType"; target: number; amount: Amount }
  /** Balefire Dragon : « it deals that much damage to each creature that player controls » (les créatures du joueur de l'événement, une blessure chacune). */
  | { type: "damageEventPlayerCreatures"; amount: Amount }
  | { type: "damageGroup"; amount: Amount; permanents: PermanentFilter[]; players?: "all" | "opponents"; other?: boolean; /** Anger of the Gods : « If a creature dealt damage this way would die this turn, exile it instead » (614.1a). */ exileIfDies?: boolean }
  | { type: "damageEach"; who: "opponents" | "otherOpponents" | "players" | "creatures" | "yourOtherCreatures"; amount: Amount }
  | { type: "life"; who: Who; amount: Amount }
  /** Reality Shift : « its controller manifests the top card of their library » (face cachée, 2/2). */
  | { type: "manifest"; who: Who; /** Orochi Soul-Reaver, Thieving Amalgam : « manifest the top card of that player's library » (bibliothèque de ce joueur ; la créature reste sous le contrôle de `who`). */ libraryOf?: Who; /** Masquer (701.58) : comme manifester, avec la garde {2}. */ cloak?: boolean; /** Scroll of Fate : « a card from your hand » (au lieu du dessus de la bibliothèque). */ fromHand?: boolean }
  /** Manifester la terreur (701.62) : regarder les deux cartes du dessus, en manifester une, l'autre au cimetière (Twist Reality). */
  | { type: "manifestDread" }
  /** Cosima : s'exiler pour voyager (`voyage` à 0). */
  | { type: "voyageStart" }
  /** Cosima, terrain arrivé pendant le voyage : accepter = un marqueur voyage ; refuser = retour avec X marqueurs +1/+1 et X cartes. */
  | { type: "voyage" }
  /** Tezzeret : « You get an emblem with "…" » (une carte « Emblem » en zone de commandement, ses capacités se lisent comme celles d'un permanent). */
  /**
   * `who` : Chandra, Awakened Inferno, « Each opponent gets an emblem with "…" » (chaque joueur reçoit le sien et le contrôle).
   * `untilYourNextTurn` : Jace, Architect of Thought, « Until your next turn, whenever … » : capacité déclenchée retardée à durée (603.7),
   * portée par un objet de la zone de commandement qui disparaît au début du prochain tour du lanceur (`expiresTurnOf`).
   */
  | { type: "emblem"; text: string; /** `dealtThisWay` : Chandra, Roaring Flame, « Each player dealt damage this way gets an emblem with "…" ». */ who?: "opponents" | "dealtThisWay"; untilYourNextTurn?: boolean }
  /** `attacking` : « tapped and attacking » (même défenseur que la source) ; `exileEndOfCombat` : « Exile that token at end of combat » (Kari Zev). */
  /** `sizeX` : « create an X/X … token, where X is that spell's mana value » (Shark Typhoon) : valeur de X lue à la résolution. */
  | { type: "token"; count: Amount; token: TokenSpec; tapped: boolean; /** The War Games : « The tokens are goaded for as long as this Saga remains on the battlefield ». */ goadWhileSource?: boolean; sizeX?: Amount; forOpponents?: boolean; /** « each player creates … », « target player creates … » : les joueurs concernés (sinon le lanceur). */ who?: Who; attacking?: boolean; /** Soaring Lightbringer : « tapped and attacking that player » (le joueur de l'événement). */ attackingEvent?: boolean; exileEndOfCombat?: boolean; /** Sokenzan : « They gain haste until end of turn. » */ hasteEOT?: boolean; /** Skyclave Apparition : « the exiled card's owner creates an X/X … token, where X is the mana value of the exiled card » (607.2a : cartes exilées par la source). */ exiledOwner?: boolean }
  /** `unlessPay` : « unless its controller pays {3} » (Malevolent Hermit) : son contrôleur peut payer pour éviter la contre. */
  /** `instead` : « If that spell is countered this way, exile it instead of putting it into its owner's graveyard » (614), ou sur le dessus de la bibliothèque. */
  /** `unlessPayPer` : montant variable (Oppressive Will : « {1} for each card in your hand » ; Spell Rupture : « {X}, where X is the greatest power … ») : `each` mana génériques par unité de `amount`, en plus de `unlessPay`. */
  /** Reverse the Polarity : « Counter all other spells. » (sorts seulement, pas les capacités ; le sort qui résout n'est pas compté). */
  | { type: "counterAllSpells" }
  | { type: "counter"; target: number; unlessPay?: string; unlessPayPer?: { amount: Amount; each: number }; instead?: "exile" | "libraryTop" }
  /** Retirer un sort de la pile sans le contrecarrer : « exile target spell » (Ashiok's Erasure), « return target spell to its owner's hand » (Take It Back). */
  | { type: "spellToZone"; target: number; to: "exile" | "hand"; /** Smirking Spelljacker : « exile target spell … » : la carte exilée est liée à la source (« exiled with it », 607.2a). */ linked?: boolean }
  /** Garde : contrer le sort ou la capacité qui a déclenché la capacité (« counter that spell or ability »). */
  | { type: "counterTriggering" }
  /** `persist` : le mana reste jusqu'à la fin du tour (Colossal Plow). */
  /** `restrict` : Castle Garenbrig, « Spend this mana only to cast creature spells or activate abilities of creatures » (mana réservé, voir `ManaRestriction`). */
  | { type: "mana"; mana: string[]; persist?: boolean; restrict?: { subtype: string; abilities: boolean } }
  /** Marqueurs sur la source de la capacité (« put a +1/+1 counter on ~ »). */
  /** `times` : multiplicateur (Orchard Elemental : « two +1/+1 counters … for each sprout vote »). */
  /** Forgotten Ancient : « move any number of +1/+1 counters from ~ onto other creatures » : le contrôleur attribue chaque marqueur, un par un (`distributeKey`), ou s'arrête. */
  | { type: "moveCountersFromSelf"; kind: string }
  /** Hydra's Growth : « put a +1/+1 counter on enchanted creature », « double the number of +1/+1 counters on enchanted creature » (le permanent auquel la source est attachée). */
  /** 722.3a : « ~ becomes prepared » (Striding Shotcaller, Yavimaya Bloomsage) : désignation « préparé », copie du sort préparé en exil (722.3c). */
  | { type: "becomePrepared" }
  | { type: "counterAttached"; kind: string; count: number; double?: boolean }
  | { type: "counterSelf"; kind: string; count: number; times?: Amount; /** Fading (702.32a) : « If you can't, sacrifice it. » */ orSacrifice?: boolean; /** Coalition Relic : « remove all charge counters from ~ » (le nombre retiré est noté). */ all?: boolean; /** Évolution (702.100d) : des marqueurs mis ainsi font « évoluer » la source (événement `evolves`). */ evolve?: boolean }
  /** Beseech the Mirror : « if this spell was bargained, you may cast the exiled card without paying its mana cost if its mana value is 4 or less ». */
  | { type: "castExiledFree"; maxMv: number }
  /** Rishkar's Expertise : « You may cast a spell with mana value 5 or less from your hand without paying its mana cost. » (`drawFirst` : la pioche qui précède). */
  /**
   * `maxMv` absent : toute valeur de mana ; `subtype` : West Coast Expansion, « a Hero spell » ; `ifX` : « If X is 5 or more, … »
   * (rien à lancer si X est plus petit).
   */
  /** Everybody Lives! : « Players gain hexproof until end of turn », « Players can't lose life this turn and players can't lose the game or win the game this turn ». */
  | { type: "playersTurnShield"; hexproof?: boolean; cantLoseLife?: boolean; cantLoseGame?: boolean; cantWinGame?: boolean }
  /** Extract Brain : « Target opponent chooses X cards from their hand. Look at those cards. » (le joueur visé choisit, le lanceur les regarde ; `castFromHandFree.fromChosen` suit). */
  | { type: "opponentChoosesHand"; who: Who; count: Amount }
  | { type: "castFromHandFree"; /** Extract Brain : seulement parmi les cartes choisies par l'effet `opponentChoosesHand` précédent. */ fromChosen?: boolean; /** Silent-Blade Oni : « look at that player's hand. You may cast a spell from among those cards » (main vue seulement par le lanceur, tout sort non-terrain si `types` est absent). */ lookOnly?: boolean; /** Mindclaw Shaman : « You may cast an instant or sorcery spell from among those cards without paying its mana cost » (la main révélée de ce joueur ; `types` : types acceptés). */ revealedOf?: Who; types?: string[]; maxMv?: number; subtype?: string; ifX?: number; drawFirst?: Amount; /** The Face of Boe : un sort avec la suspension, pour son coût de suspension (au lieu de gratuit). */ suspendCost?: boolean }
  /** Beseech the Mirror : « put the exiled card into your hand if it wasn't cast this way ». */
  | { type: "exiledToHandUnlessCast" }
  /** Sower of Discord : « the other chosen player also loses that much life » (le joueur blessé est celui de l'événement). */
  | { type: "otherChosenLoses" }
  /** Amass (701.47) : « amass Orcs 1 » (Orcish Bowmasters) : une Armée reçoit N marqueurs +1/+1 et devient du sous-type donné. */
  | { type: "amass"; subtype: string; count: number }
  /** Enquêter (701.16) : créer un jeton Indice, autant de fois que `count` (Tireless Tracker, « investigate twice ») ; `who` : le joueur qui enquête (« its controller investigates »). */
  | { type: "investigate"; count: Amount; who?: Who }
  /**
   * Explorer (701.44) : révéler le dessus ; un terrain va en main, sinon la créature reçoit un marqueur +1/+1 et son contrôleur peut mettre la carte au cimetière.
   * `on` : « ~ explores » (la source), « it explores » (la créature de l'événement, à défaut la source), ou une cible (Enter the Unknown).
   */
  | { type: "explore"; on: "self" | "event" | { target: number } }
  /** Ascension d'un sort (702.131a) : à la résolution, dix permanents ou plus → bénédiction de la cité (Secrets of the Golden City). */
  | { type: "ascend" }
  /** Détenir (701.35) : jusqu'au prochain tour du contrôleur, le permanent ne peut ni attaquer, ni bloquer, ni activer ses capacités (Azorius Arrester). */
  | { type: "detain"; target: number }
  /** Koma, Cosmos Serpent : « Its activated abilities can't be activated this turn » (capacités de mana comprises, jusqu'à la fin du tour). */
  | { type: "noActivationsTurn"; target: number }
  /** Zimone, Mystery Unraveler : « you may turn a permanent you control face up » (choisi à la résolution, 701.40g pour un éphémère / rituel). */
  | { type: "turnFaceUpChoose"; optional: boolean }
  /** Hauntwoods Shrieker : « Reveal target face-down permanent. If it's a creature card, you may turn it face up. » */
  | { type: "revealFaceDown"; target: number; mayTurnUpIfCreature: boolean }
  /** Brine Elemental : « each opponent skips their next untap step ». */
  | { type: "skipNextUntap"; who: Who }
  /** Conniver (701.50) : piocher, défausser ; si la carte défaussée n'est pas un terrain, marqueur +1/+1 sur la créature (Raffine's Silencer). */
  | { type: "connive"; on: "self" | "event" | { target: number } | /** Lethal Scheme : « Each creature that convoked ~ connives » (701.50c, l'une après l'autre). */ "convokers" }
  /** Découvrir N (701.57) : exiler jusqu'à une carte non-terrain de valeur de mana N ou moins, la lancer gratuitement ou la prendre en main (Hit the Mother Lode). `who` : « that player discovers ». */
  | { type: "discover"; count: Amount; who?: Who }
  /** Suspecter (701.60) : menace et ne peut pas bloquer (Frantic Scapegoat). `on` : la source, la créature de l'événement, une cible ou la créature enchantée. */
  | { type: "suspect"; on: "self" | "event" | "enchanted" | { target: number }; /** Hot Pursuit : « As long as ~ remains on the battlefield, that creature is also goaded ». */ goadWhileSource?: boolean }
  /** Pile ou face (705) : le contrôleur tire ; « if you win the flip » / « if you lose the flip » lisent le résultat (Chaotic Strike). */
  | { type: "flipCoin" }
  /**
   * Affronter un adversaire choisi (Lash Out) : chacun révèle la carte du dessus de sa bibliothèque, puis choisit de la laisser
   * dessus ou de la mettre dessous ; on gagne si sa valeur de mana est plus grande. `optional` : « you may clash ».
   */
  | { type: "clash"; optional?: boolean }
  /** Vote (701.38) : « starting with you, each player votes for grace or condemnation » ; chacun vote à son tour (Magister of Worth). */
  | {
      type: "vote";
      options: string[];
      /** Conseil secret (Mob Verdict), Prisoner's Dilemma : les votes sont exprimés en secret, puis révélés ensemble. */
      secret?: boolean;
      /** « votes for another player » : les options sont les autres joueurs. */
      forPlayer?: boolean;
      /** Prisoner's Dilemma : « each opponent secretly chooses » (un choix, pas un vote : pas de vote supplémentaire, 701.38d). */
      voters?: "opponents";
      /** Vault 11 : « votes for up to one creature » (les options sont les créatures sur le champ de bataille, ou aucune). */
      forCreature?: boolean;
    }
  /** Vault 11 : « If no creature got votes, each player draws a card. Otherwise, destroy each creature with the most votes or tied for most votes. » */
  | { type: "voteCreatureOutcome" }
  /**
   * Blessures selon les votes (Mob Verdict : « For each vote an opponent received, ~ deals 2 damage to that player and each creature that player controls ») ;
   * Prisoner's Dilemma : `unanimous` (« If each opponent chose silence, ~ deals 4 damage to each of them »), `otherwise` (« … to each opponent who chose silence »).
   */
  /** Stalking Leonin : « secretly choose an opponent » (gardé sur le permanent source, caché aux autres joueurs). */
  | { type: "chooseSecretOpponent" }
  | { type: "voteDamage"; perVote?: { amount: number; creatures: boolean }; unanimous?: Record<string, number>; otherwise?: { option: string; amount: number } }
  /**
   * Choix scélérat (701.55) : « Each opponent faces a villainous choice — A, or B » (Davros, The Dalek Emperor). Chaque joueur concerné choisit
   * une option, dans l'ordre APNAP (701.55d) ; les effets qui suivent portent `villain` (ou un `Who` `{ villain }`) et n'ont lieu que pour qui les a pris.
   * `labels` : le texte anglais de chaque option (montré traduit par l'interface).
   */
  /** « chaos ensues » (701.31 / 901.9b) : les capacités « Whenever chaos ensues » du plan actif (Planechase) ; sans plan, rien. */
  | { type: "chaosEnsues" }
  /** Day of the Moon : « Choose a creature card name, then goad all creatures with a name chosen for this enchantment » (noms gardés sur la source). */
  | { type: "goadChosenName" }
  /**
   * Mettre des cartes sur le champ de bataille face cachée sous son contrôle (708) : la carte de l'événement (Missy : « return it … face down and
   * tapped »), les cartes de créature meulées par l'effet précédent (The Cyber-Controller), les N du dessus de la bibliothèque du joueur de l'événement
   * (Cybership), les cartes de créature exilées avec la source (Death in Heaven). `as` : « They're 2/2 Cyberman artifact creatures ».
   */
  | { type: "faceDownBattlefield"; from: "event" | "milledThisWay" | "exiledWith" | { top: number }; tapped?: boolean; as?: FaceDownAs }
  /** Cyber Conversion : « Turn target creature face down. It's a 2/2 Cyberman artifact creature. » (701.? : retourner face cachée). */
  | { type: "turnFaceDown"; target: number; as?: FaceDownAs }
  /** This Is How It Ends : « they shuffle another creature they own into their library » : chaque joueur concerné choisit une créature qu'il possède. */
  | { type: "shuffleOwnCreature"; who: Who }
  | { type: "villainousChoice"; facing: VillainFacing; labels: [string, string]; /** Combustible Gearhulk : « target opponent may have you A. If the player doesn't, B » : un choix à deux options qui n'est pas un choix scélérat (pas de 701.55c). */ notVillainous?: boolean }
  /**
   * Deux tas (Fact or Fiction, Steam Augury) : révéler les N cartes du dessus ; `separator` les sépare en deux tas, l'autre joueur
   * choisit ; le tas choisi va dans la main, l'autre au cimetière ou au-dessous de la bibliothèque. Un adversaire choisi par le contrôleur.
   */
  /** Liliana of the Veil −6 : le lanceur sépare en deux tas les permanents du joueur ciblé, qui sacrifie le tas de son choix. */
  | { type: "separatePermanentsSacrifice"; target: number }
  /** Karn, Scion of Urza : « Reveal the top two cards of your library. An opponent chooses one of them. Put that card into your hand and exile the other with a silver counter on it. » */
  | { type: "revealOpponentPicks"; count: Amount; counter: string }
  /** Karn, Scion of Urza : « Put a card you own with a silver counter on it from exile into your hand. » (le joueur choisit parmi ses cartes exilées qui portent ce marqueur). */
  | { type: "exileCounterToHand"; counter: string }
  | { type: "twoPiles"; count: Amount; separator: "opponent" | "you"; rest: "graveyard" | "bottom" }
  /** Lancer un dé à N faces (706) : « roll a d20 » ; les lignes de table « 1—9 | … » lisent le résultat (Lae'zel's Acrobatics). */
  | { type: "rollDie"; sides: number; /** Wyll's Reversal : « and add the greatest power among creatures you control » (modificateur, 706.2). */ add?: Amount; /** Luck Bobblehead : « Roll X six-sided dice ». */ count?: Amount; /** Mr. House : « plus an additional six-sided die for each mana from Treasures spent to activate this ability ». */ plusTreasureMana?: boolean }
  /** Delina : « You may roll again » (706.3c) : relancer le même dé, avec les mêmes modificateurs, et relire la table. */
  | { type: "rollAgain"; optional?: boolean }
  /** Tevesh Szat, Doom of Fools −10 : « Put all commanders from the command zone onto the battlefield under your control. » (903.3). */
  | { type: "commandersFromCommandZone" }
  /**
   * Karn, the Great Creator −2 : « You may reveal an artifact card you own from outside the game or choose a face-up artifact card you own in exile.
   * Put that card into your hand. » : seulement la carte en exil (Commander n'a pas de réserve, 400.11a, 903.11).
   */
  | { type: "ownExiledToHand"; types: string[] }
  /**
   * Grist, the Hunger Tide : « …, then mill a card. If an Insect card was milled this way, put a loyalty counter on ~ and repeat this process. » :
   * reprend la résolution à l'effet `from` (le « processus » : ici toute la capacité) tant que sa condition tient (`ifThisWay`).
   */
  | { type: "repeatProcess"; from: number }
  /**
   * Calamity, Galloping Inferno : « choose a nonlegendary creature that saddled it this turn and create a tapped and attacking token that's a copy of it.
   * Sacrifice that token at the beginning of the next end step. Repeat this process once. » (`times` : 2).
   */
  | { type: "copySaddler"; times: number }
  /**
   * Radiant Performer : « Copy that spell or ability for each other permanent or player the spell or ability could target.
   * Each copy targets a different one of those permanents and players. »
   */
  | { type: "copyForEachOtherTarget"; target: number }
  /** Peupler (701.30) : créer un jeton copie d'un jeton de créature que l'on contrôle, choisi à la résolution (Rootborn Defenses). */
  | { type: "populate" }
  /** Renforcer N (701.39) : N marqueurs +1/+1 sur la créature d'endurance la plus faible que l'on contrôle (choix en cas d'égalité) (Cached Defenses). */
  | { type: "bolster"; count: Amount }
  /** Adapter N (701.46) : N marqueurs +1/+1 sur la source si elle n'a aucun marqueur +1/+1 (Zegana, Utopian Speaker). */
  | { type: "adapt"; count: number }
  /** Endurer N (701.63) : N marqueurs +1/+1 sur le permanent, ou un jeton Esprit blanc N/N (choix ; jeton seulement s'il n'est plus sur le champ de bataille). `who` : « ~ » (la source) ou « it » (la carte de l'événement). */
  | { type: "endure"; count: Amount; on: "self" | "event" }
  /** Échanger les totaux de vie (701.12, 119.7) : deux joueurs (Soul Conduit, « two target players exchange life totals ») ; `a`/`b` : index de cible, `you` pour le contrôleur. */
  | { type: "exchangeLife"; a: number | "you"; b: number }
  /** Le total de vie devient N (119.5 : gain ou perte de la différence) : Blessed Wind, « target player's life total becomes 20 ». */
  | { type: "setLife"; who: Who; value: Amount }
  /** Mana d'une couleur au choix (« Add one mana of any color »), choisie à l'activation. */
  | { type: "manaAny"; count: number | "greatestPower"; /** Opal Palace : « any color in your commander's color identity » (903.4). */ identity?: boolean }
  /** Opal Palace, Study Hall : « If/When you spend this mana to cast your commander, … » : le mana ajouté porte cet effet. */
  | { type: "manaRider"; rider: "commanderCounters" | "commanderScry" | "creatureHaste" | "creatureCounter" }
  /** « Add {G} for each Elf you control », « Add an amount of {G} equal to ~'s power » ; `mana: "any"` : n mana de la couleur choisie. */
  /** `restrict` : « Spend this mana only to cast noncreature spells » (Immortus) : mot de type, éventuellement « Noncreature ». */
  | { type: "manaPer"; mana: string; amount: Amount; /** Tanuki Transplanter : « Until end of turn, you don't lose this mana as steps and phases end ». */ persist?: boolean; restrict?: string; /** Elementalist's Palette : « Spend this mana only on costs that contain {X} ». */ xOnly?: boolean }
  /** « Add four mana in any combination of colors » (Baxter Building), « Add X mana in any combination of {U} and/or {R} » (Vivi) : le joueur choisit chaque mana (`GameState.pendingMana`). */
  | { type: "manaCombo"; count: Amount; allowed: string[]; /** Photon : « add that much mana of any one color » : tout le mana est de la même couleur. */ sameColor?: boolean; /** Photon : « you don't lose this mana as steps and phases end ». */ persist?: boolean; /** Ashling, Rimebound : « Spend this mana only to cast spells with mana value 4 or greater ». */ restrictMinMv?: number; /** Interplanar Beacon : « two mana of different colors ». */ distinct?: boolean; /** « Spend this mana only to cast planeswalker spells » : type de sort permis (comme manaPer.restrict). */ restrict?: string }
  /**
   * « Return ~ from your graveyard to your hand. » ; `anyZone` : « Return ~ to its owner's hand » (Research the Deep : le sort en
   * cours de résolution ; Ringskipper : la carte au cimetière ; un permanent sur le champ de bataille).
   */
  | { type: "returnSelf"; anyZone?: boolean }
  /** Suspension (702.62a) : « remove a time counter from ~ » (à l'entretien, si la carte est suspendue). */
  | { type: "suspendTick" }
  /** Suspension : « cast ~ without paying its mana cost » quand le dernier marqueur de temps est retiré. */
  | { type: "suspendCast" }
  /** Folie (702.35a) : la carte défaussée en exil peut être lancée pour son coût de folie, sinon elle va au cimetière. */
  | { type: "madnessCast" }
  /** Ninjutsu (702.49a) : la carte arrive de la main (ou de la zone de commandement) engagée et attaquante, comme l'attaquant renvoyé. */
  | { type: "ninjutsu" }
  /** Miracle (702.94a) : lancer la carte révélée pour son coût de miracle, pendant la résolution. */
  | { type: "miracleCast" }
  /** Deathmist Raptor : « return this card from your graveyard to the battlefield face up or face down » (`faceChoice` : le contrôleur choisit la face). */
  /** `haste` : « It gains haste » ; `exileIfLeaves` : « If it would leave the battlefield, exile it instead… » (Unearth 702.84a). */
  /** Talon Gates of Madara : « {4}: Put this card from your hand onto the battlefield. » (capacité activée depuis la main, 113.6b ; ce n'est pas jouer un terrain, 305.1). */
  | { type: "putSelfFromHand" }
  /** Kozilek's Command : « Target player scries X » (701.22) : c'est le joueur visé qui range les cartes du dessus, une question (secrète) par carte, pendant la résolution. */
  | { type: "scryPlayer"; who: Who; count: Amount }
  | { type: "returnSelfToBattlefield"; faceChoice: boolean; /** Retrofitted Transmogrant : « with two +1/+1 counters on it ». */ counters?: { kind: string; n: number }; haste?: boolean; exileIfLeaves?: boolean; /** Jocasta : « tapped and attacking ». */ tapped?: boolean; attacking?: boolean; /** Journey to Eternity : « return this card to the battlefield transformed under your control » (712.14a ; sous le contrôle du contrôleur de la capacité). */ transformed?: boolean; underYou?: boolean }
  /** « ~ gets +1/+1 until end of turn. » */
  /** `keywords` : « ~ can't be blocked this turn » (pseudo-mot-clé « can't be blocked »). */
  /** `x` : « ~ gets +1/+0 until end of turn for each creature you control », « ~ gets +X/+X …, where X is … » (quantité lue à la résolution). */
  | { type: "pumpSelf"; power: number; toughness: number; keywords?: string[]; /** « loses flying until end of turn » (Downdraft). */ lose?: string[]; x?: { amount: Amount; power: boolean; toughness: boolean } }
  /** Havoc Eater : provoque une créature par adversaire, puis des marqueurs selon leur force totale. */
  /** `each` : « goad each creature target player controls » (Maestros Confluence ; `player` : la cible joueur) ou « goad all creatures you don't control » (Disrupt Decorum). */
  | { type: "goad"; targets: number[]; countersFromPower?: boolean; each?: PermanentFilter; player?: number; /** Sontaran General : « for each opponent, goad up to one target creature that player controls » : toutes les cibles à partir de `targets[0]`. */ fromIndex?: boolean; /** « each creature that had (a double strike) counter(s) put on it this way » : genre du marqueur, `*` pour tous. */ thisWayCounter?: string }
  /** Myriade : une copie engagée et attaquante pour chaque autre adversaire, exilée à la fin du combat. */
  | { type: "myriad" }
  /** Fabricate N : N marqueurs +1/+1 sur la source (la capacité a été acceptée) ou N jetons Servo (refusée). */
  | { type: "fabricate"; count: number }
  /** Encore : un jeton copie par adversaire, avec la célérité, sacrifié à la fin du tour. */
  | { type: "encore" }
  /** Cascade : exiler jusqu'à une carte non-terrain de plus petite valeur de mana, lançable gratuitement. */
  /**
   * Cascade ; Jodah : `legendary` (une carte légendaire non-terrain), `ofEvent` (de plus petite valeur
   * de mana que le sort de l'événement, et non que la source).
   */
  | { type: "cascade"; legendary?: boolean; ofEvent?: boolean }
  /**
   * Stock Up, Dihada −3 : regarder (ou révéler) les N cartes du dessus, en prendre `take` (« any » : autant
   * qu'on veut) parmi celles qui sont légendaires si `legendary`, le reste dessous ou au cimetière ;
   * `treasurePerRest` : un Trésor par carte mise au cimetière ainsi.
   */
  /** Flow State : « If there is an instant card and a sorcery card in your graveyard, instead put two of them into your hand » (`takeIf` : types présents au cimetière, nombre de cartes prises alors). */
  | { type: "digTop"; count: number; take: number | "any"; legendary?: boolean; /** Glacial Revelation : « any number of snow permanent cards from among them » (cartes de permanent au supertype neige). */ snowPermanent?: boolean; /** Icon of Ancestry : « You may reveal a creature card of the chosen type from among them » (seulement une carte de créature du type choisi par la source ; `optional` : on peut ne rien prendre). */ chosenCreatureType?: boolean; optional?: boolean; reveal: boolean; /** `top` : Diabolic Vision, « the rest on top of your library in any order ». */ rest: "bottom" | "graveyard" | "top"; /** « in a random order » (sinon le propriétaire range les cartes, 401.4). */ randomOrder?: boolean; treasurePerRest?: boolean; takeIf?: { types: string[]; take: number } }
  /** Gathering Stone : « look at the top card of your library. If it's a card of the chosen type, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it into your graveyard. » (type choisi par la source) */
  | { type: "lookTopChosen"; mayGraveyard: boolean; /** Frost Augur, Scrying Sheets : « If it's a snow card » (supertype neige) au lieu du type choisi. */ snow?: boolean }
  /** Jace, the Mind Sculptor +2 : regarder la carte du dessus de la bibliothèque d'un joueur ; le lanceur peut la mettre dessous (seul lui la voit). */
  | { type: "lookTopMayBottom"; who: Who }
  /** Jace, the Mind Sculptor −12 : exiler toute la bibliothèque d'un joueur, puis il mélange sa main dans sa bibliothèque (vide). */
  | { type: "exileLibraryShuffleHand"; who: Who }
  /** Expressive Iteration : regarder les N cartes du dessus ; une en main, une dessous, le reste exilé (suivi de `playExiledThisTurn`). */
  | { type: "lookSplit"; count: number }
  /**
   * Siphon Insight, Gonti, Thief of Sanity : regarder les N cartes du dessus de la bibliothèque d'un joueur (`who` : cible ou joueur de l'événement),
   * en exiler une (face cachée si `faceDown` : seul celui qui l'exile la voit), le reste dessous (`randomOrder`) ou au cimetière ; suivi de `playExiledFree`.
   */
  | { type: "lookTopExileOne"; who: Who; count: number; faceDown: boolean; rest: "bottom" | "graveyard"; randomOrder?: boolean }
  /** « You may play the exiled card this turn » / « You may play them this turn » : les cartes exilées par l'effet précédent, jouables ce tour. */
  /** `castOnly` : Ragavan, « Until end of turn, you may cast that card » (les terrains ne se jouent pas). */
  | { type: "playExiledThisTurn"; /** Chandra, Hope's Beacon : « you may cast an instant or sorcery spell from among those exiled cards » (seules les cartes de ces types sont concernées). */ onlyTypes?: string[]; /** Reckless Impulse : « Until the end of your next turn, you may play those cards. » */ untilNextTurnEnd?: boolean; castOnly?: boolean; /** Grenzo : « you may spend mana as though it were mana of any color to cast that spell ». */ anyColor?: boolean; /** Dire Fleet Daredevil : « mana of any type can be spent to cast that spell » (aussi {C}). */ anyType?: boolean; /** Dire Fleet Daredevil : « If that spell would be put into a graveyard, exile it instead » (614.1a). */ exileInstead?: boolean }
  /** Etali : exiler la carte du dessus de chaque bibliothèque, ses sorts se lancent gratuitement (pendant cette étape). */
  | { type: "exileTopEachCastFree" }
  /** Gix : exiler les N cartes du dessus de la bibliothèque d'un joueur ; les phrases suivantes parlent de « cartes exilées ainsi ». */
  /** `faceDown` : Necropotence, « Exile the top card of your library face down » (seul son propriétaire la voit). */
  /** `linked` : Scarlet Witch, « exile them face down » : les cartes restent liées à la source (« cards exiled with ~ »). */
  /** Chandra, Legacy of Fire : « Remove a loyalty counter from each of any number of permanents you control. » (choix à la résolution ; « that many » suit). */
  /**
   * Guff Rewrites History : « Those permanents' owners shuffle them into their libraries. Each player who controlled one of those permanents exiles cards
   * from the top of their library until they exile a nonland card, then puts the rest on the bottom of their library in a random order. Each player may
   * cast the nonland card they exiled without paying its mana cost. » (les cibles à partir de `target`).
   */
  | { type: "shuffleTargetsExileUntil"; target: number; castFree: boolean }
  /** Jace, Mirror Mage : « Draw a card and reveal it. » (la carte piochée est notée pour « that card's mana value »). */
  | { type: "drawReveal" }
  /** Teyo, Geometric Tactician : « Choose left or right. Until your next turn, each player may attack only the nearest opponent in the last chosen direction … ». */
  | { type: "chooseAttackDirection" }
  | { type: "removeCounterEach"; kind: string; filter: PermanentFilter }
  | { type: "exileTop"; who: Who; count: Amount; faceDown?: boolean; linked?: boolean }
  /** Scarlet Witch : « you may cast a Hero or noncreature spell from among cards exiled with ~ without paying its mana cost » (`types` : l'un ou l'autre). */
  /** Alchemist's Refuge : « You may cast spells this turn as though they had flash » ; `next` : Savage Summoning, « The next creature spell you cast this turn … » (`classes` vide = tous les sorts). */
  | { type: "flashGrant"; classes: SpellClass[]; next: boolean; /** Progenitor's Icon : « The next spell of the chosen type you cast this turn » : le type de créature choisi par la source, lu à la résolution. */ chosenType?: boolean }
  | { type: "castExiledWithFree"; types: string[]; /** Nombre de cartes du dessus de la bibliothèque exilées face cachée (et liées à la source) juste avant le choix. */ exileFirst?: number }
  /**
   * Necropotence : « Put that card into your hand at the beginning of your next end step. » Crée une capacité déclenchée retardée (603.7)
   * pour les cartes exilées par l'effet précédent ; elle met la carte de l'événement dans la main de son propriétaire (`eventCardToHand`).
   */
  | { type: "delayedToHand" }
  /** Chrome Mox : « Imprint — … you may exile a nonartifact, nonland card from your hand » : la carte exilée est liée à la source (`imprinted`). */
  | { type: "imprint"; notTypes: string[]; /** Ugin's Labyrinth : « a colorless card with mana value 7 or greater » (carte sans couleur, valeur de mana minimale). */ colorless?: boolean; minManaValue?: number }
  /** Corps de la capacité retardée de Necropotence : « put that card into your hand » (la carte de l'événement, tant qu'elle est exilée). */
  | { type: "eventCardToHand"; /** Undying Beast : « put it on top of its owner's library » (au lieu de la main). */ libraryTop?: true }
  /** The Locust God : « return it to its owner's hand at the beginning of the next end step » (capacité retardée sur la carte de l'événement là où elle est) ; `optional` : « you may » (Tiana). */
  | { type: "eventCardToHandAtEnd"; optional?: true }
  /** Windscouter : « When ~ attacks or blocks, return it to its owner's hand at end of combat » ; Wall of Tears : « return that creature … » (la créature de l'événement) ;
   * Scrappy Bruiser : après une cible, cette cible (603.7 : capacité retardée au début de l'étape de fin de combat, 511.2). */
  | { type: "toHandAtEndOfCombat"; of?: { target: number }; /** Wall of Tears : « blocks a creature, return that creature » : la créature bloquée par la source de l'événement. */ blocked?: true }
  /** Gix : « You may play lands and cast spells from among cards exiled this way without paying their mana costs » (sans limite de durée). */
  /** `paid` : Praetor's Grasp, « You may play that card for as long as it remains exiled » (en payant son coût). */
  /** Nashi, Moon Sage's Scion : « Until end of turn, you may play one of those cards. If you cast a spell this way, pay life equal to its mana value rather than paying its mana cost. » (une seule des cartes exilées ; `castPermission.oneOf`). */
  | { type: "playOneExiledPayLife" }
  | { type: "playExiledFree"; lands: boolean; landsOnly?: boolean; paid?: boolean; /** Hostage Taker : « mana of any type can be spent to cast that spell ». */ anyType?: boolean; /** Brainstealer Dragon, Cunning Rhetoric : « you may spend mana as though it were mana of any color to cast it ». */ anyColor?: boolean; /** Narset, Enlightened Master : « Until end of turn, you may cast noncreature spells from among those cards … » : ce tour seulement, et seulement ces sorts. */ thisTurn?: boolean; notTypes?: string[]; /** Unstable Amulet : « until you exile another card with this artifact » : la carte exilée avant par la même source perd la permission. */ untilNextExile?: boolean }
  /** Annihilateur : le joueur que la créature attaque sacrifie des permanents de son choix. */
  /** `countOf` : Ulamog, the Defiler, « annihilator X, where X is the number of +1/+1 counters on it » (lu à la résolution, sur la source). */
  | { type: "defenderSacrifices"; count: number; countOf?: Amount }
  /**
   * Ingenious Smith, Wakanda Forever! : regarder (ou révéler) les N cartes du dessus, puis pour chaque
   * prise (facultative, une carte au plus) en mettre une du type demandé en main ou sur le champ de
   * bataille (avec un marqueur éventuel), le reste dessous ou au cimetière.
   */
  | { type: "digPicks"; count: number; /** Gishath : « reveal that many cards » (le nombre de l'événement, ici les blessures de combat infligées). */ countEvent?: boolean; /** Animist's Awakening : « Reveal the top X cards » (le X du sort). */ countX?: boolean; /** Wilfred Mott : le nombre de cartes est celui des marqueurs de ce genre sur la source, à la résolution. */ countersOnSelf?: string; reveal: boolean; picks: DigPick[]; rest: "bottom" | "graveyard"; /** « in a random order » (sinon le propriétaire range les cartes, 401.4). */ randomOrder?: boolean }
  /**
   * Roots of Wisdom : rendre en main une carte de son cimetière (cartes meulées juste avant comprises) d'un des
   * types ou sous-types donnés ; `orDraw` : « If you can't, draw a card. »
   */
  /** Tyvar : « you may return a creature card with mana value 2 or less from your graveyard to the battlefield » (`to`, `maxMv`, `optional`). */
  | { type: "returnChoose"; kinds: { type?: string; subtype?: string }[]; orDraw?: boolean; to?: "hand" | "battlefield"; maxMv?: number; optional?: boolean }
  /** T'Chaka : après une meule, une carte du type demandé parmi les cartes meulées peut aller en main. */
  | { type: "takeMilled"; types: string[] }
  /**
   * Risen Reef : la carte du dessus, sur le champ de bataille engagée si c'est un terrain (au choix), sinon en main ;
   * `permanent` (N'Yami-Class Mother Ship) : n'importe quelle carte de permanent, sur le champ de bataille dégagée.
   */
  /** `stays` : sinon la carte reste sur la bibliothèque (Raiders' Karve), au lieu d'aller en main (Risen Reef). */
  | { type: "topLandOrHand"; permanent?: boolean; stays?: boolean }
  /** Cream of the Crop : regarder les X cartes du dessus (X : force de la créature arrivée), en garder une dessus, le reste dessous. */
  | { type: "lookTopKeepOne" }
  /** Selvala : le contrôleur de la créature arrivée pioche si sa force est la plus grande. */
  | { type: "drawIfGreatestPower" }
  /** « Put a +1/+1 counter on target Elemental you control. » */
  /** `x` : « Put X +1/+1 counters on target creature, where X is … » (Flame On!) : lu à la résolution. */
  | { type: "counterTarget"; target: number; kind: string; count: number; x?: Amount; /** The Night of the Doctor : « Put your choice of a first strike, vigilance, or lifelink counter on it » (choix à la résolution, `kind` recommandé). */ choiceKinds?: string[]; /** Silkguard : « on each of up to X target creatures » : chaque cible à partir de `target`. */ each?: boolean }
  /** Nova Flame : « It deals damage equal to its power to each other creature » (la créature ciblée `source` inflige, après les marqueurs). */
  | { type: "biteAll"; source: number }
  /** Find // Finality : « You may put two +1/+1 counters on a creature you control » : la créature est choisie à la résolution (pas une cible). */
  | { type: "counterChoose"; filter: PermanentFilter; kind: string; count: number; optional?: boolean }
  /** « Put a +1/+1 counter on each Plant creature you control. » */
  /** `player` : « each creature target player controls » (Collective Effort) : numéro de la cible joueur. */
  | { type: "counterAll"; filter: PermanentFilter; kind: string; count: number; player?: number; other?: boolean }
  /** Seize the Day : « Untap target creature. » */
  /** Twiddle, Puppet Strings : « You may tap or untap target creature » : le joueur choisit à la résolution (engager, dégager, ou rien). */
  | { type: "tapOrUntap"; target: number }
  /** Teferi, Who Slows the Sunset : « Untap the chosen permanents you control. Tap the chosen permanents you don't control. » (les cibles facultatives choisies). */
  | { type: "untapTapChosen"; targets: number[] }
  | { type: "untapTarget"; target: number; /** Avec une cible `anyNumber` : toutes les cibles à partir de `target` (Colossal Heroics : « Untap those creatures »). */ each?: boolean }
  /** « Untap all lands you control. », « Tap all creatures your opponents control. » : tous les permanents du filtre (un marqueur d'étourdissement retenu à la place d'un dégagement, 122.1g). */
  /** `player` : Naya Charm, « Tap all creatures target player controls » (n° de la cible joueur). */
  | { type: "tapAll"; filter: PermanentFilter; player?: number; /** Shrieking Mogg : « tap all other creatures » (sauf la source). */ exceptSelf?: boolean }
  | { type: "untapAll"; filter: PermanentFilter; player?: number; exceptSelf?: boolean }
  /** Numa, Joraga Chieftain : « distribute X +1/+1 counters among any number of target Elves » (X payé : `xValue` de la capacité). Répartition équitable entre les cartes choisies. */
  | { type: "distributeCounters"; filter: PermanentFilter; kind: string }
  /**
   * Blessing of Frost : « Distribute X +1/+1 counters among any number of creatures you control, where X is the amount of {S} spent to cast ~ » :
   * pas de cible (601.2d ne s'applique pas) ; à la résolution, le contrôleur attribue chaque marqueur, un par un, à l'un de ses permanents du filtre.
   */
  | { type: "distributeAmong"; filter: PermanentFilter; kind: string; amount: Amount }
  /**
   * 601.2d : « Distribute X +1/+1 counters among any number of target creatures you control » (Grove's Bounty), « distribute three +1/+1 counters
   * among one, two, or three target creatures » : un emplacement de cible par marqueur, à partir de `from` (comme `damageDivided`).
   */
  | { type: "countersDivided"; from: number; amount: Amount; kind: string }
  /** The Thing : « double the number of each kind of counter on any number of target permanents you control » (cibles choisies à la résolution, comme Numa). */
  | {
      type: "doubleCounters";
      /** Première cible (toutes les suivantes avec `anyNumber`, sinon celle-ci seulement : `single`). Absente : `on`. */
      target?: number;
      single?: boolean;
      /** Tanazir Quandrix, Primordial Hydra : « double the number of +1/+1 counters » (une seule sorte ; absente : chaque sorte). */
      kind?: string;
      /** Primordial Hydra : « on ~ » (`self`) ; Fractal Harness : « on it » (la créature de l'événement, `event`). */
      on?: "self" | "event";
    }
  /**
   * 603.12 / 608.2c : « you may <coût>. When you do, … » (Kitt Kanto, Grist −2, Kishla Trawlers) : un coût facultatif (non de mana) payé pendant
   * la résolution ; le joueur choisit alors s'il le paie et les objets qui le paient. La capacité réflexe qui suit (`afterCost`) n'existe que s'il l'a été.
   */
  | { type: "mayPayCost"; cost: ResolutionCost }
  /** Capacité réflexe (603.12) : « When you do, … » met une nouvelle capacité sur la pile ; ses cibles sont choisies à ce moment-là. */
  | { type: "reflexive"; effects: SpellEffects; afterCost?: boolean; /** Vraska, Golgari Queen : « You may sacrifice another permanent. If you do, you gain 1 life and draw a card. » : pas de capacité réflexe (603.12), la suite s'applique tout de suite si le coût a été payé. */ inline?: boolean; /** Dream Eater : « When you do, you may … » (le contrôleur choisit à la résolution). */ optional?: true; /** Nyssa of Traken : « When you sacrifice one or more artifacts this way, … that many … » : seulement si l'effet précédent en a sacrifié ; leur nombre devient celui de l'événement. */ sacrificedThisWay?: boolean; /** Narset of the Ancient Way : « When you discard a nonland card this way, … » : seulement si une carte défaussée par l'effet précédent n'a aucun de ces types ; elle devient la carte de l'événement (« that card »). */ ifDiscarded?: { notTypes: string[] } }
  /** « Target creature gets +2/+2 and gains haste until end of turn. » */
  /** `untilNextTurn` : « until your next turn » (Dihada) au lieu de la fin du tour. */
  /** `x` : « gets +X/+X, where X is … » (Bast) : X s'ajoute à la force et/ou à l'endurance, lu à la résolution. */
  /** `each` : « any number of target creatures each get +1/+1 … » (Desperate Stand) : toutes les cibles à partir de `target` (spécification `anyNumber`). */
  | { type: "pumpTarget"; target: number; power: number; toughness: number; keywords: string[]; /** « loses flying until end of turn » (Downdraft). */ lose?: string[]; untilNextTurn?: boolean; x?: { amount: Amount; power: boolean; toughness: boolean }; each?: boolean }
  /** « Creatures you control gain lifelink until end of turn. » */
  /** « Legendary creatures you control get +1/+0 and gain indestructible until end of turn. » ; `others` : sauf la source. */
  /** `power`/`toughness` : un nombre, ou X (Toxic Deluge : « All creatures get -X/-X »). */
  /** `untap` : « … get +1/+1 until end of turn. Untap those creatures. » (Jeskai Ascendancy). */
  | { type: "grantAll"; filter: PermanentFilter; keywords: string[]; /** Linvala, Shield of Sea Gate : « Choose hexproof or indestructible. Creatures you control gain that ability » : le contrôleur choisit à la résolution (`keywords` est alors rempli par le choix). */ chooseKeyword?: string[]; /** « loses flying until end of turn ». */ lose?: string[]; power?: number | "X" | "-X"; toughness?: number | "X" | "-X"; others?: boolean; untilNextTurn?: boolean; xFrom?: Amount; untap?: boolean; sameDefender?: boolean; /** « Creatures target player controls get -1/-1 until end of turn » (Marsh Casualties) : le numéro de la cible joueur. */ ofTarget?: number; /** Localized Destruction : « each creature you control with power equal to the amount of {E} paid this way » (force comparée à la résolution). */ powerEquals?: Amount }
  /** Équiper : attache la source à la cible. */
  | { type: "attach"; target: number }
  /** Reconfigurer (702.151a) : « Unattach this permanent » (Lizard Blades). */
  | { type: "unattachSelf" }
  /** Seller (702.171a) : la Monture devient sellée jusqu'à la fin du tour. */
  | { type: "saddled" }
  /** Station : des marqueurs de charge égaux à la force de la créature engagée. */
  | { type: "station" }
  /** Fabrication (702.167a) : la carte exilée revient sur le champ de bataille transformée. */
  | { type: "craftReturn" }
  /** Fusion (701.42) : la source et la carte nommée, possédées et contrôlées par le lanceur, sont exilées puis fusionnées (Gisela et Bruna). */
  | { type: "meld"; partner: string; partnerType: string; into: string }
  /** Hammer of Nazahn : « attach that Equipment to target creature you control » (l'équipement de l'événement). */
  | { type: "attachEventTo"; target: number }
  /** Thieving Skydiver : « If that artifact is an Equipment, attach it to ~ » (l'Équipement visé s'attache à la source). */
  | { type: "attachTargetToSelf"; target: number }
  /** Hero's Blade : « attach ~ to it » (la créature de l'événement). */
  | { type: "attachEvent" }
  /** « Sacrifice a creature » (au choix du contrôleur, à la résolution). */
  | { type: "sacrifice"; filter: PermanentFilter; another?: boolean; orElse?: Effect[] }
  /**
   * Tergrid's Shadow, Ruthless Winnower : chaque joueur concerné (`who` : « each player », « that player »)
   * sacrifie `count` permanents du filtre, choisis par lui-même.
   */
  /** All Is Dust : « Each player sacrifices all permanents they control that are one or more colors » (aucun choix : tous les permanents qui conviennent, 701.21). */
  /** Selective Obliteration : « Each player chooses a color. Then exile each permanent unless it's colorless or it's only the color its controller chose. » (chaque joueur choisit à la résolution, dans l'ordre du tour). */
  | { type: "chooseColorExileOthers" }
  | { type: "sacrificeAll"; who: Who; filter: PermanentFilter }
  | { type: "sacrificeMany"; who: Who; count: number; filter: PermanentFilter; /** Legate Lanius : « a tenth of the creatures they control, rounded up » : `count` vaut ⌈n / fraction⌉ pour chaque joueur. */ fraction?: number }
  /**
   * Cataclysm : chaque joueur concerné choisit dans `groups` ce qu'il garde parmi ses permanents de la réserve `pool`
   * (un artefact, une créature, un enchantement et un terrain ; six terrains ; jusqu'à deux créatures…), puis sacrifie le reste de `pool`.
   * `upTo` : « up to two creatures » (garder moins est permis).
   */
  /**
   * Agitator Ant, Orzhov Advokist : « each player may put two +1/+1 counters on a creature they control » ; Promise of Loyalty :
   * « Each player puts a vow counter on a creature they control and sacrifices the rest » (`sacrificeRest`). Chaque joueur choisit, APNAP.
   */
  | { type: "eachPutCounter"; who: Who; kind: string; count: number; optional: boolean; sacrificeRest?: boolean }
  /** Orzhov Advokist : « If a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn ». */
  | { type: "banAttackThisWay"; /** The Second Doctor : « Each opponent who does can't attack you or permanents you control during their next turn » : les adversaires qui ont pioché avec l'effet précédent (`drawUpTo`). */ fromDrew?: boolean }
  /** Promise of Loyalty, Immortal Obligation : « Each of those creatures can't attack you or planeswalkers you control for as long as it has a vow counter on it ». */
  | { type: "cantAttackYouWhileCounter"; kind: string; /** Immortal Obligation : aussi provoquée par vous, et ne peut pas bloquer vos créatures. */ goaded?: boolean; cantBlockYours?: boolean }
  | { type: "sacrificeKeep"; who: Who; pool: PermanentFilter; groups: { filter: PermanentFilter; count: number; upTo?: boolean }[] }
  /** Rhys the Exiled : « Regenerate ~ » (bouclier de régénération jusqu'à la fin du tour). */
  /** `target` : Ezuri, « Regenerate another target Elf » (le bouclier va sur la cible). */
  | { type: "regenerate"; target?: number }
  /** « tap ~ ». */
  | { type: "tapSelf" }
  /** « Tap target creature » (Dispatch). */
  | { type: "tap"; target: number; /** Avec une cible `anyNumber` : toutes les cibles à partir de `target` (Nyssa of Traken). */ each?: boolean }
  /** Trial of a Time Lord : « the owner of each card exiled with this Saga puts that card on the bottom of their library » (401.4 : chaque propriétaire range les siennes). */
  | { type: "exiledWithToBottom" }
  /** Champion of the Path : « When this creature leaves the battlefield, return the exiled card to its owner's hand » (la carte exilée comme coût, liée à la source par `exiledWith`). */
  | { type: "returnExiledToHand" }
  /** The Caves of Androzani : « For each non-Saga permanent, choose a counter on it. You may put an additional counter of that kind on that permanent. » (un choix par permanent qui a des marqueurs, à la résolution). */
  /** Ichormoon Gauntlet : « Choose a counter on target permanent. Put an additional counter of that kind on that permanent. » (obligatoire : le joueur choisit la sorte parmi celles de la cible). */
  | { type: "extraCounterKindTarget"; target: number }
  | { type: "extraCounterKindEach"; filter: PermanentFilter }
  /** Nyssa of Traken : « sacrifice any number of artifacts » (choix à la résolution ; le nombre sacrifié est noté pour « this way »). */
  | { type: "sacrificeAny"; filter: PermanentFilter }
  | { type: "untapSelf"; /** « untap it » : la créature de l'événement du déclencheur (sinon la source). */ event?: boolean }
  /**
   * « Tap target creature. It doesn't untap during its controller's next untap step. » (Ojutai's Breath) : `on` désigne la cible
   * déjà choisie, la source (« it » d'un déclencheur de la carte), le permanent de l'événement (« that creature » : Labyrinth Minotaur),
   * ou `filter` tous les permanents du filtre (« Lands you control don't untap during your next untap step »).
   * `steps` : « next two untap steps » (Telekinesis). `hold` : « for as long as you control ~ » (Icefall Regent) ou « …~ remains tapped » (Amber Prison).
   */
  | { type: "noUntap"; on: { target: number } | "self" | "event" | { filter: PermanentFilter; /** Icebreaker Kraken : « artifacts and creatures target opponent controls don't untap … » (n° de la cible joueur : seulement les permanents de ce joueur). */ player?: number }; steps?: number; hold?: "control" | "tapped"; /** Kashi-Tribe Warriors : « tap that creature and it doesn't untap… » (engage d'abord). */ tap?: boolean }
  /** Instill Energy : « Untap enchanted creature » (la créature à laquelle la source est attachée). */
  | { type: "untapAttached" }
  /** Waterknot : « tap enchanted creature » (le permanent auquel la source est attachée). */
  | { type: "tapAttached" }
  /** Renfort (702.165a, Saiba Cryptomancer) : si la cible n'est pas la source, elle gagne jusqu'à la fin du tour les capacités imprimées après « Backup N ». */
  | { type: "backupGrant"; target: number }
  /** Malédictions de Commander 2017 : « Each opponent attacking that player does the same » : les effets précédents, pour le joueur attaquant s'il est un adversaire. */
  | { type: "attackerDoesSame"; effects: Effect[] }
  /** Comeuppance (suite de prévention, 615.5) : la source créature reçoit les blessures prévenues (`toCreature`), sinon son contrôleur (`toController`). */
  | { type: "reflectPrevented"; toCreature?: boolean; toController?: boolean }
  /** Labyrinth of Skophos : « Remove target attacking or blocking creature from combat » (506.4). */
  | { type: "removeFromCombat"; target: number }
  /** Redemption Arc : « Exile enchanted creature », « Destroy enchanted creature » (le permanent auquel la source est attachée). */
  | { type: "removeAttached"; action: "exile" | "destroy" }
  /** Umbral Mantle : « equipped creature gets +2/+2 until end of turn » (la créature à laquelle la source est attachée). */
  | { type: "pumpAttached"; power: number; toughness: number }
  /** Équipage (« Crew N ») : le Véhicule devient une créature-artefact jusqu'à la fin du tour. */
  | { type: "crewed" }
  /**
   * « Target noncreature artifact you control becomes an artifact creature » (Katsumasa, Tezzeret, Mech Hangar) ;
   * sans `target`, tous les permanents du `filter` (« Vehicles you control become artifact creatures »,
   * Armed and Armored ; « each noncreature artifact you control becomes a 4/4 artifact creature », Cyberdrive Awakener).
   * `power` / `toughness` : force et endurance de base ; `unlessVehicle` : seulement s'il n'est pas un Véhicule.
   * `forever` : sans « until end of turn » (Tezzeret −2).
   */
  /**
   * « This artifact becomes a copy of target artifact, creature, enchantment, or land until end of turn » (Mirage Mirror) ;
   * `except` : « except it's 4/3, it's a Vehicle artifact in addition to its other types, and it has flying » (Mindlink Mech).
   */
  /**
   * Artificer Class : « reveal cards from the top of your library until you reveal an artifact card. Put that card into your hand
   * and the rest on the bottom of your library in a random order. » (`not` : « a nonland card »).
   */
  | {
      type: "revealUntil";
      types: string[];
      /** Time Lord Regeneration : « a Time Lord creature card » : ce type de créature en plus de `types`. */
      subtype?: string;
      /** An Unearthly Child : « a Doctor card, a card with doctor's companion, or a Vehicle card » : l'un de ces sous-types, ou un texte qui a ce mot-clé (`types` ignoré). */
      anyOf?: { subtypes: string[]; keyword?: string };
      not?: boolean;
      /** `cast` : Plargg, Dean of Chaos, « You may cast that card without paying its mana cost » (depuis la bibliothèque, 608.2g ; sinon dessous avec le reste). */
      to: "hand" | "battlefield" | "exile" | "cast";
      /** « a nonland card with mana value 3 or greater » (Sibylline Soothsayer). */
      minMv?: number;
      /** Plargg : « a nonlegendary, nonland card with mana value 3 or less » (`types` vide : toute carte qui n'a aucun de ces types). */
      maxMv?: number;
      notTypes?: string[];
      /** « Exile cards from the top of your library until … » : les autres cartes exilées y restent (The Tenth Doctor). */
      restExile?: boolean;
      /** « Put three time counters on it » / « Exile that card with three time counters on it ». */
      timeCounters?: number;
      /** « If it doesn't have suspend, it gains suspend. » */
      gainSuspend?: boolean;
      /** The Day of the Doctor : « You may play that card for as long as this Saga remains on the battlefield. » */
      playWhileSource?: boolean;
      /** Ensnared by the Mara : « They exile cards from the top of their library until they exile a nonland card » (la bibliothèque du joueur de l'événement). */
      libraryOf?: "event" | { controllerOf: number };
      /** Wild Magic Surge : « a permanent card that shares a card type with that permanent » (le permanent ciblé `sharesTypeWith`, au moment de la résolution ; `types` ignoré). */
      sharesTypeWith?: number;
      /** Aspiring Champion : « then shuffle the rest into your library » (au lieu de les mettre dessous dans un ordre aléatoire). */
      shuffleRest?: boolean;
      /** Open the Way : « until you reveal X land cards. Put those land cards onto the battlefield tapped » (nombre de cartes à trouver ; arrivée engagée). */
      count?: Amount;
      tapped?: boolean;
    }
  /** Armed and Armored : « Choose a Dwarf you control. Attach any number of Equipment you control to it. » (tous les Équipements sont attachés). */
  | { type: "attachAllEquipment"; target: number }
  /** Aspiring Champion : « If that creature is a Demon, it deals damage equal to its power to each opponent. » (la créature mise sur le champ de bataille par `revealUntil`). */
  | { type: "revealedDamagesOpponents"; subtype: string }
  /** Classe : « {1}{U}: Level 2 » — monte la Classe au niveau suivant. */
  | { type: "classLevel"; level: number }
  /** Nanogene Conversion : « Each other creature becomes a copy of that creature until end of turn, except it isn't legendary. » */
  | {
      type: "othersBecomeCopy";
      target: number;
      except?: CopyExcept;
      /** Brudiclad : « you may choose a token you control » : le modèle est choisi à la résolution (pas une cible), parmi ce filtre ; `target` est ignoré. */
      chosen?: PermanentFilter;
      /** Brudiclad : « each other token you control » (sinon : chaque autre créature). */
      others?: PermanentFilter;
      /** Sans « until end of turn » : la copie dure (611.2). */
      forever?: boolean;
    }
  /** Valki, God of Lies : « Choose a creature card exiled with ~ with mana value X. ~ becomes a copy of that card. » (choix à la résolution, pour toujours). */
  | { type: "becomeCopyExiledWith"; types: string[]; mvX?: boolean }
  | { type: "becomeCopy"; target: number; /** Saheeli, Sublime Artificer : « Target artifact you control becomes a copy of another target … » : la cible qui devient la copie (sinon la source). */ who?: number; except?: CopyExcept; /** Thespian's Stage : sans « until end of turn », la copie dure (611.2). */ forever?: boolean; /** Zygon Infiltrator : « for as long as that creature remains tapped ». */ whileTapped?: boolean }
  /** Twisted Image : « Switch target creature's power and toughness until end of turn. » (couche 7d) */
  /** 701.10b : « double target creature's power and toughness until end of turn » (Nylea's Colossus) ou « double the power and toughness of each creature you control » (Unnatural Growth, Zopandrel) : +X/+Y, X et Y lus à la résolution. */
  | { type: "doublePt"; target?: number; filter?: PermanentFilter }
  | { type: "switchPT"; target?: number; /** Aeromoeba : « Switch this creature's power and toughness » (la source). */ self?: boolean; /** Reverse the Polarity : « Switch each creature's power and toughness until end of turn » (les créatures présentes à la résolution, 611.2c). */ filter?: PermanentFilter }
  /**
   * `self` : la source elle-même (Inkmoth Nexus : « This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect
   * until end of turn. It's still a land. ») ; `types`, `subtypes`, `colors` : ce qu'il devient ; `replaceCreatureTypes` : Scale Up,
   * « becomes a green Wurm with base power and toughness 6/4 » (le nouveau type de créature remplace les autres, 205.1b).
   * `ptX` / `ptFrom` : Obuun, « becomes an X/X … where X is Obuun's power » (X fixé à la résolution, 608.2h).
   */
  | { type: "animate"; target?: number; filter?: PermanentFilter; self?: boolean; power?: number; toughness?: number; /** The Curse of Fenric : « … legendary Horror creature named Fenric ». */ name?: string; legendary?: boolean; unlessVehicle?: boolean; keywords: string[]; forever?: boolean; types?: string[]; subtypes?: string[]; replaceCreatureTypes?: boolean; colors?: string[]; ptX?: true; ptFrom?: Amount; /** Zur : « has base power and base toughness each equal to its mana value » (valeur fixée à la résolution, 608.2h). */ ptMv?: true; /** Hunted by The Family : « becomes a 1/1 white Human creature and loses all abilities » (types remplacés, 205.1a ; capacités perdues). */ setTypes?: boolean; loseAbilities?: boolean; /** Sparkshaper Visionary : « they become … » : toutes les cibles à partir de `target` (spécification `anyNumber`). */ each?: boolean; /** Vronos : « and gains … "This creature can't be blocked." » : capacités données (couche 6, même durée). */ abilities?: string[]; /** Wrenn and Realmbreaker, Karn, the Great Creator : « until your next turn ». */ untilNextTurn?: boolean }
  /** Jinxed Choker : « deals damage to you equal to the number of charge counters on it ». */
  | { type: "selfCounterDamage"; kind: string }
  /** Comet, Stellar Pup : « ~ deals damage equal to the number of loyalty counters on him to a creature or player » (le lanceur choisit à la résolution, sans cible). */
  | { type: "selfCounterDamageChoice"; kind: string }
  /** Comet, Stellar Pup : « you may activate ~'s loyalty ability two more times this turn » (606.3). */
  | { type: "extraLoyaltySelf"; count: number }
  /** « Return a card with mana value 2 or less from your graveyard to your hand » (Comet) : une carte du cimetière du lanceur, choisie à la résolution (sans cible). */
  | { type: "graveyardCardChoice"; filter: GraveyardFilter; to: "hand" | "battlefield"; /** Blood on the Snow : « with mana value X or less …, where X is the amount of {S} spent to cast this spell » (remplace `filter.maxManaValue`, lu à la résolution). */ maxMv?: Amount }
  /** « it gets +2/+0 until end of turn » : la créature de l'événement (Crown of Doom). */
  /**
   * 613.4b, couche 7b, jusqu'à la fin du tour. Quandrix Charm : « Target creature has base power and toughness 5/5 » ; Biomass Mutation :
   * « Creatures you control have base power and toughness X/X » ; Tanazir Quandrix : « … become equal to ~'s power and toughness »
   * (`fromSource`, valeurs lues à la résolution, 608.2h ; `exceptSelf` : « other creatures »).
   */
  | { type: "setBasePT"; /** Belligerent Yearling : « this creature's base power become equal to that creature's power » (la source seule, sa force de base seulement ; avec `toughness`, Eldrazi Mimic : la force et l'endurance). */ selfPowerOnly?: boolean; target?: number; filter?: PermanentFilter; exceptSelf?: boolean; power?: Amount; toughness?: Amount; fromSource?: boolean; /** Admiral Brass, Unsinkable : « It has base power and toughness 4/4. » sans durée : pour toujours (611.2a). */ forever?: boolean; /** Mass Diminish, Will Kenrith : « until your next turn ». */ untilNextTurn?: boolean; /** Mass Diminish : « creatures target player controls » (numéro de la cible joueur). */ ofTarget?: number }
  /** Warkite Marauder : « target creature … loses all abilities … until end of turn » (couche 6, 613.1f ; effet stocké, 611.2c). */
  | { type: "loseAllAbilities"; target: number; /** Will Kenrith : « until your next turn ». */ untilNextTurn?: boolean }
  | { type: "pumpEvent"; power: number; toughness: number; keywords?: string[]; lose?: string[]; /** Razorfield Ripper : « it gets +X/+X until end of turn, where X is … ». */ x?: { amount: Amount; power: boolean; toughness: boolean } }
  /** Frontier Warmonger : « those creatures gain menace until end of turn » : les créatures de l'événement regroupé (`ability.batch`). */
  | { type: "pumpBatch"; power: number; toughness: number; keywords: string[] }
  /** Vrestin, Menoptra Leader : « put a +1/+1 counter on each of them » : chaque créature du lot de l'événement (`ability.batch`). */
  | { type: "counterBatch"; kind: string; count: number }
  /** « put a +1/+1 counter on it » : la créature de l'événement (The Great Henge). */
  /** Lily Bowen : « remove all but one +1/+1 counter from it, then you gain 1 life for each +1/+1 counter removed this way » (la source). */
  | { type: "removeCountersKeepGain"; kind: string; keep: number; gain: number }
  | { type: "counterEvent"; kind: string; count: number; /** The Master of Keys : « put X +1/+1 counters on it » (multiplie `count`). */ times?: Amount; /** She-Hulk : « for each creature blocking it » (multiplie par le nombre de bloqueurs). */ perBlocker?: boolean }
  /** Odric, Lunarch Marshal : chaque mot-clé qu'a une de vos créatures est donné à toutes jusqu'à la fin du tour. */
  | { type: "shareKeywords"; keywords: string[] }
  /** « Target opponent gains control of target permanent you control » ; `permanent` : une cible, ou la source. */
  /** `player` : une cible, ou le joueur de l'événement (Coveted Jewel : « that player … gains control of ~ »). */
  /**
   * `fromIndex` : Coveted Falcon, « gains control of any number of target permanents you control » (toutes les cibles à partir
   * de `permanent`) ; `drawPer` : « Draw a card for each one they gained control of this way ».
   */
  | { type: "gainControl"; permanent: number | "self"; player: number | "event"; fromIndex?: boolean; drawPer?: boolean }
  /** Exchange of Words : « choose two target creatures. For as long as … remains on the battlefield, exchange the text boxes of those creatures » (612.5). */
  | { type: "exchangeText"; a: number; b: number }
  /** New Blood : « change the text of that creature by replacing all instances of one creature type with Vampire » (612.2), le type est choisi à la résolution. */
  | { type: "replaceCreatureType"; target: number; to: string }
  /** « Exchange control of target land you control and target land an opponent controls. » */
  /**
   * Aminatou, the Fateshifter −6 : le contrôleur choisit gauche ou droite ; chaque joueur prend le contrôle des permanents `filter`
   * du joueur suivant dans ce sens (`exceptSelf` : sauf la source). Gauche = sens du tour.
   */
  | { type: "rotateControl"; filter: PermanentFilter; exceptSelf?: boolean }
  | { type: "exchangeControl"; a: number; b: number; relation?: ExchangeRelation }
  /** Gilded Drake : « exchange control of ~ and up to one target creature an opponent controls » (la source et la cible `b`, 701.12b) ;
   *  `sacrificeIfNot` : « If you don't or can't make an exchange, sacrifice ~ » (aucune cible, cible illégale, source partie ou même contrôleur). */
  | { type: "exchangeControlSelf"; b: number; sacrificeIfNot?: true }
  /**
   * « Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn. »
   * (une cible) ou « Gain control of all nonland permanents until end of turn. Untap them. They gain haste… » (un filtre).
   */
  /**
   * Midnight Crusader Shuttle : « you gain control of a creature of your choice that player controls until end of turn » (`who` : le joueur visé) ;
   * `attacking` : « If you gain control of a creature this way, tap it, and it's attacking that player » (508.4 : elle n'a pas été déclarée attaquante).
   */
  | { type: "takeControlChosen"; who: Who; attacking?: boolean }
  /** The Nipton Lottery : « Choose a creature at random » (le permanent tiré devient « that creature » pour la suite). */
  | { type: "chooseRandomPermanent"; filter: PermanentFilter }
  | { type: "takeControl"; target?: number; filter?: PermanentFilter; /** The Nipton Lottery : le permanent tiré par `chooseRandomPermanent`. */ chosen?: boolean; untilEndOfTurn?: boolean; untap?: boolean; haste?: boolean; /** Hideous Taskmaster : « They gain trample, haste, and annihilator 1 until end of turn ». */ keywords?: string[]; /** « for each opponent, … up to one target … » : toutes les cibles à partir de `target`. */ fromIndex?: boolean; /** Kellogg : « for as long as you control ~ » (611.2b). */ whileControlSource?: boolean }
  /** Chaos Warp : le propriétaire mélange le permanent dans sa bibliothèque ; `revealPermanent` : puis révèle et met en jeu un permanent. */
  | { type: "shuffleIntoLibrary"; target: number; revealPermanent?: boolean }
  /** Condemn : « Put target attacking creature on the bottom of its owner's library » ; Griptide : « on top of ». */
  /** `position` numérique : Teferi, Hero of Dominaria −3, « third from the top » (index 2 depuis le dessus). */
  | { type: "permanentToLibrary"; target: number; position: "top" | "bottom" | number }
  /** Aminatou's Augury : « You may put a land card from among them onto the battlefield » (parmi les cartes exilées juste avant). */
  /** Oblivion Sower : « then you may put any number of land cards that player owns from exile onto the battlefield under your control » (`any` : autant de cartes qu'on veut, parmi celles exilées du joueur visé par `exileTop`). */
  | { type: "putExiledLand"; types: string[]; any?: boolean }
  /** Aminatou's Augury : « Until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards without paying its mana cost. » */
  | { type: "castExiledPerType" }
  /** Sensei's Divining Top : « put this artifact on top of its owner's library » (le permanent source de la capacité). */
  | { type: "selfToLibrary"; position: "top" | "bottom" }
  /** Terminus : « Put all creatures on the bottom of their owners' libraries » (chaque propriétaire range ses cartes, 401.4). */
  | { type: "allToLibrary"; filter: PermanentFilter; position: "top" | "bottom" }
  /** Ashling : « create a token that's a copy of it » (la carte sacrifiée), avec la célérité et un sacrifice à la fin du tour. */
  /** Ratadrabik : `except` (« except it's not legendary and it's a 2/2 black Zombie… »). */
  | { type: "copyEventCard"; haste?: boolean; endStepUnless?: string; sacrificeAtEnd?: boolean; except?: CopyExcept }
  /** Paradox Haze : « that player gets an additional upkeep step after this step ». */
  | { type: "extraUpkeep" }
  /** Time Warp : « target player takes an extra turn after this one » (500.7). */
  | { type: "extraTurn"; who: Who; /** Time Stretch : « two extra turns ». */ count?: number }
  /** Mindslaver : « you control target player during that player's next turn » (722) */
  | { type: "controlPlayerTurn"; target: number }
  /** Emrakul, the Promised End : « After that turn, that player takes an extra turn » (suite de l'effet précédent). */
  | { type: "controlThenExtraTurn" }
  /** Aggravated Assault : « after this main phase, there is an additional combat phase followed by an additional main phase » (500.8). */
  | { type: "extraPhases"; phases: ("combat" | "main" | "beginning")[]; during: "main" | "combat" | "any"; /** Tifa, Overpowering Attack : « If it's the first combat phase of the turn / your main phase, there is… » (condition de cette phrase seule). */ onlyIf?: "firstCombat" | "firstCombatYourTurn" | "yourMainPhase"; /** Great Train Heist : « If it's your combat phase » : seulement pendant la phase de combat de son propre tour. */ yourTurn?: boolean }
  /** Wedding Ring : « target opponent creates a token that's a copy of it ». */
  /** Perplexing Chimera : « exchange control of ~ and that spell » (le sort de l'événement) ; `newTargets` : « you may choose new targets for the spell ». */
  | { type: "exchangeWithEventSpell"; newTargets?: boolean }
  /** Fractured Identity : « Each player other than its controller creates a token that's a copy of it. » (le permanent exilé juste avant). */
  | { type: "copyExiledForOthers" }
  | { type: "copyToken"; player: number }
  /** Approach of the Second Sun. */
  | { type: "approach"; position: number; life: number }
  /** Modify Memory : « If you control neither creature, draw three cards. » */
  | { type: "drawIfNeither"; a: number; b: number; count: number }
  /** « If you have 40 or more life, you win the game. » */
  | { type: "winIf"; life?: number; handExactly?: number; /** Gallifrey Stands : « Then if you control thirteen or more Doctors, you win the game » (la condition est portée par `ifControls`). */ always?: boolean }
  /** Nicol Bolas, Dragon-God −8 : chaque adversaire qui ne contrôle aucun permanent correspondant perd la partie. */
  | { type: "opponentsLoseUnlessControl"; filter: PermanentFilter }
  /** `who` : « that player loses the game » (Summon: Primal Odin : le joueur blessé) ; sinon le contrôleur. */
  | { type: "loseGame"; who?: Who }
  /** « target opponent loses the game » (Mirrodin Besieged). */
  | { type: "targetLoses"; target: number }
  /** « You lose life equal to that permanent's mana value. » (valeur de mana de la cible n° `target`) */
  | { type: "loseLifeManaValue"; target: number }
  /** Peer into the Abyss : piocher la moitié de sa bibliothèque et perdre la moitié de ses PV (arrondi au supérieur). */
  | { type: "halfLibraryHalfLife"; who: Who }
  /** Teferi's Puzzle Box : mettre sa main au-dessous de sa bibliothèque, puis piocher autant de cartes. */
  | { type: "wheelHand"; who: Who }
  /** Veil of Summer : « Spells you control can't be countered this turn. » */
  | { type: "spellsUncounterable" }
  /** Praetor's Counsel : « You have no maximum hand size for the rest of the game » (`game`) ; Enter the Infinite : « … until your next turn » (`nextTurn`). */
  | { type: "noMaxHandSize"; duration: "game" | "nextTurn" }
  /** Veil of Summer : « You and permanents you control gain hexproof from blue and from black until end of turn. » */
  | { type: "hexproofFromColors"; colors: string[] }
  /** 702.11d : « You gain hexproof until end of turn » (Surge of Salvation : « You and permanents you control gain hexproof until end of turn », suivi d'un `grantAll`). */
  | { type: "playerHexproof" }
  /** Immortus : « Each player shuffles their hand and graveyard into their library » (la pioche suit, comme effet à part). */
  | { type: "shuffleHandGraveyard"; who: Who }
  /** « Return that card to the battlefield under your control » : la carte de l'événement (morte ou exilée). */
  /** `counters` : « with a +1/+1 counter on it » (Résurrection : Vorapede ; persistance : Glen Elendra Archmage). */
  | { type: "returnEventCard"; tapped: boolean; owner: boolean; /** Yedora : « face down » ; `faceDownAs` : « It's a Forest land. » (708.2a). */ faceDown?: boolean; faceDownAs?: FaceDownAs; counters?: { kind: string; count: number }; /** Ojer Pakpatiq : la carte revient transformée (face arrière, 712.14a). */ transformed?: boolean; /** Cartes « Enduring » : « It's an enchantment. » (seulement ce type de carte, couche 4, pour toujours). */ setTypes?: string[]; /** Otherworldly Escort : « It's a Spirit Detective. » (types de créature remplacés, pour toujours). */ setCreatureTypes?: string[]; /** Harold and Bob : « It's an Aura enchantment with enchant Forest you control and "Enchanted Forest has '…'". ~ loses all other abilities. » : revient en Aura attachée à un permanent du filtre, qui reçoit `grant` tant que l'Aura le reste. */ asAura?: { enchant: PermanentFilter; grant: string } }
  /** Ojer Pakpatiq : « Whenever you cast an instant spell from your hand, it gains rebound » : le sort de l'événement a le rebond (702.88). */
  | { type: "grantReboundEvent" }
  /**
   * Gift of Immortality : « Return this card to the battlefield attached to that creature at the beginning of the next end step. »
   * (`delayReturnSelfAttached` programme la capacité retardée, `returnSelfAttached` la résout : l'Aura revient depuis le cimetière, attachée à la créature revenue).
   */
  | { type: "delayReturnSelfAttached" }
  /** Captain Marvel, Apex Avenger : « put the same number and kind of counters on ~ » (ceux de l'événement). */
  | { type: "counterSelfEvent" }
  /** Boreal Outrider : « that creature enters with an additional +1/+1 counter on it » (le sort de l'événement, 614.1c). */
  | { type: "eventSpellEntersCounter"; kind: string; count: number }
  | { type: "returnSelfAttached" }
  /** « Until end of turn, that creature gains "When this creature dies, …" » : une capacité déclenchée donnée. */
  | { type: "grantTrigger"; target: number; text: string }
  /** Overlord of the Hauntwoods : « create a tapped colorless land token named Everywhere that is every basic land type ». */
  | { type: "landToken"; name: string; subtypes: string[]; tapped: boolean; count: number }
  /** Whisperwood Elemental : « Until end of turn, face-up nontoken creatures you control gain "When this creature dies, …" » (groupe fixé à la résolution, 611.2c). */
  | { type: "grantTriggerAll"; filter: PermanentFilter; text: string }
  /** Heroic Sacrifice : « Until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead » (`target` : la créature choisie). */
  | { type: "redirectDamageTo"; target: number; /** Gideon's Sacrifice : « you and permanents you control » (au lieu des créatures). */ permanents?: boolean }
  /** 614.9 : redirection jusqu'à la fin du tour (en-Kor, Kor Chant, Beacon of Destiny, Harm's Way…) : `damage-redirect.ts`, appliquée par `routeDamage`. */
  | { type: "redirectDamage"; spec: DamageRedirectSpec }
  /** Heroic Sacrifice : « put its counters on up to one target creature you control » (les marqueurs que portait la créature morte, dernière information connue). */
  | { type: "counterEventTo"; target: number }
  /** Improvisation Capstone : « Exile cards from the top of your library until you exile cards with total mana value 4 or greater. » */
  | { type: "exileUntilTotalMv"; mv: number }
  /** Improvisation Capstone : « You may cast any number of spells from among them without paying their mana costs. » (les cartes exilées par l'effet précédent) */
  /** Villainous Wealth : « … spells with mana value X or less … » (`maxMvX`, le X du sort). Mind's Dilation : une seule carte exilée, « if it's a nonland card, you may cast it ». */
  | { type: "castAmongExiled"; maxMvX?: boolean }
  /**
   * Dazzling Sphinx, Chaos Wand, Stolen Goods : « [that player / target opponent] exiles cards from the top of their library until they exile an instant or sorcery card
   * [a nonland card] ». `castFree` : « You may cast that card without paying its mana cost » pendant la résolution (608.2g) ; `bottomRest` : « Then … puts the exiled cards that
   * weren't cast this way on the bottom of their library in a random order ». Sinon, les cartes restent exilées et la dernière (« that card ») est la carte exilée par l'effet.
   */
  | { type: "exileUntil"; who: Who; /** Types acceptés (« instant or sorcery ») ; vide : toute carte non-terrain. */ types: string[]; castFree?: boolean; bottomRest?: boolean }
  /** Chiffrement (702.99a) : « its controller may cast a copy of the encoded card without paying its mana cost » (les cartes chiffrées sur la source, une copie à la fois, au choix). */
  | { type: "castCopyEncoded" }
  /** Improvisation Capstone (paradigme) : « you may cast a copy of that card without paying its mana cost » (la carte exilée de l'événement). */
  | { type: "castCopyEventCard" }
  /**
   * Mysterious Stranger : « for each graveyard …, exile target instant or sorcery card from that graveyard. If two or more cards are exiled
   * this way, choose one of them at random and copy it. You may cast the copy without paying its mana cost. » (cibles à partir de `first`).
   */
  | { type: "exileGraveyardTargetsCopyRandom"; first: number; min: number }
  /** Hurkyl : « reveal the top five cards of your library. For each card type among noncreature spells you've cast this turn, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order. » */
  | { type: "revealPerType"; count: number; /** Atraxa, Grand Unifier : « For each card type » (les huit types de carte, 205.2a), pas seulement ceux des sorts non-créatures lancés. */ allTypes?: boolean }
  /** Power Pack : « exile target … card from your graveyard chosen at random ». */
  | { type: "exileGraveyardCard"; target: number }
  /** King Narfi's Betrayal : « you may exile a creature or planeswalker card from each graveyard » (choix à la résolution, au plus une par cimetière, liée à la source). */
  | { type: "exileFromEachGraveyardChoose"; types: string[] }
  /** King Narfi's Betrayal : « Until end of turn, you may cast spells from among cards exiled with this Saga » (607.2a). */
  | { type: "castExiledWithThisTurn"; anyColor?: boolean }
  /** Lightning Helix-like : « If that creature would die this turn, exile it instead. » (remplacement 614, la cible de l'effet précédent). */
  | { type: "exileIfDies"; target: number; /** « a creature dealt damage this way » : seulement si cette cible a reçu des blessures de l'objet. */ ifDealt?: boolean }
  /** 614.1a jusqu'à la fin du tour : « If a source you control would deal damage this turn, it deals double that damage instead » (Insult, Goblin Goliath, The Flame of Keld III). */
  | { type: "damageModifyTurn"; mod: DamageModify }
  /** Power Pack : « At the beginning of your next upkeep, you may cast that card without paying its mana cost » (la carte exilée par l'effet précédent) ; `exileInstead` : « If that spell would be put into your graveyard, exile it instead ». */
  | { type: "delayedCastExiled"; target: number; exileInstead?: boolean }
  /**
   * Capacité déclenchée retardée jusqu'à la fin du tour (603.7c) : « When that creature dies this turn, create a 1/1 … » (Blessed Defiance :
   * `target` = la créature ciblée, une seule fois), « Whenever a creature dies this turn, you gain 1 life » (Death Frenzy : à chaque fois).
   * `text` : la capacité lue comme une capacité déclenchée (« Whenever a creature dies, … »).
   */
  | { type: "delayedTrigger"; text: string; target?: number; /** Tamiyo, Field Researcher : « whenever either of those creatures deals combat damage » : plusieurs cibles, la capacité ne vaut que pour celles qui sont encore légales. */ targets?: number[]; /** « Until your next turn, whenever … » : valable jusqu'au début du prochain tour du lanceur (603.7c) au lieu de la fin de ce tour. */ untilNextTurn?: boolean; once: boolean; /** Nuka-Nuke Launcher : la capacité dure jusqu'à la fin du prochain tour de ce joueur (« defending player's next turn ») ; seuls ses événements comptent. */ untilTurnOf?: "defending"; /** Great Train Heist : « deals combat damage to that player this turn » : seulement les événements qui touchent ce joueur ciblé (indice de la cible). */ targetPlayer?: number }
  /**
   * Malcolm, Alluring Scoundrel : « you may cast the discarded card without paying its mana cost » (`from: "discarded"` : la carte défaussée par l'effet précédent, restée au cimetière) ;
   * Rona, Herald of Invasion : « If it's a land card, you may put it onto the battlefield under your control. Otherwise, you may cast it without paying its mana cost. » (`from: "exiled"`, `landToBattlefield` : la carte exilée par l'effet précédent).
   */
  | { type: "castLastFree"; from: "discarded" | "exiled"; landToBattlefield?: boolean }
  /** Rona : « that source's controller exiles a card from their hand at random » (`who` : ce joueur) ; la carte exilée devient « it » pour la phrase suivante. */
  | { type: "exileHandRandom"; who: Who }
  /** Power Pack : le corps de la capacité retardée : « you may cast that card without paying its mana cost » (la carte de l'événement, restée en exil). */
  | { type: "castEventCardFree"; exileInstead?: boolean }
  /** Ensnared by the Mara : « then you may cast that card without paying its mana cost » (la carte exilée par l'effet précédent, pendant la résolution, 608.2g). */
  | {
      /**
       * The Seventh Doctor : « choose a card in your hand. Defending player guesses whether that card's mana value is greater than the number
       * of artifacts you control. If they guessed wrong, you may cast it without paying its mana cost. If you don't cast a spell this way, … »
       */
      type: "guessHandCard";
      count: PermanentFilter;
      ifNotCast: Effect[];
    }
  | {
      type: "castThatExiledFree";
      /** Amped Raptor : « by paying an amount of {E} equal to its mana value rather than paying its mana cost ». */ energyForMv?: boolean;
      /** Bismuth Mindrender : « by paying life equal to the spell's mana value rather than paying its mana cost » (118.9, `castPermission.lifeForMv`). */ lifeForMv?: boolean;
      /** Chandra, Torch of Defiance : « You may cast that card » (pendant la résolution, 608.2g, en payant ses coûts). */
      paying?: boolean;
      /** « If you don't, Chandra deals 2 damage to each opponent » : effets appliqués si le joueur renonce à lancer la carte (ou ne peut pas). */
      ifNotCast?: Effect[];
    }
  /** Human Torch : « until end of turn, whenever he deals combat damage to an opponent, … » : la capacité est donnée à la source jusqu'à la fin du tour. */
  | { type: "grantTriggerSelf"; text: string; /** Summon: Primal Odin : « This creature gains "Whenever …" » sans durée (pour toujours, 611.2a). */ forever?: boolean }
  /** « Until end of turn, whenever a player taps a Swamp for mana, that player adds an additional {B}. » */
  | { type: "manaBonus"; subtype: string; mana: string }
  /** Une carte d'un cimetière va sur le champ de bataille (sous le contrôle du lanceur) ou dans la main de son propriétaire. */
  /** `finality` : avec un marqueur de finalité (s'il devait aller au cimetière, il est exilé à la place). */
  /** `libraryBottom` : Bow of Nylea, « on the bottom of your library in any order » (dans l'ordre des cibles choisies). */
  | { type: "fromGraveyard"; target: number; to: "battlefield" | "hand" | "libraryTop" | "libraryBottom"; /** The Master, Transcendent : « It's a green Mutant with base power and toughness 3/3. (It loses its other colors and creature types.) » : couleurs (couche 5), types de créature (couche 4) et F/E de base (7b) du permanent arrivé, sans fin. */ becomes?: { colors?: string[]; creatureTypes?: string[]; power?: number; toughness?: number }; /** « …to the battlefield tapped » (Grave Betrayal…). */ tapped?: boolean; /** Winter Soldier : « If a Hero enters this way, it enters with an additional +1/+1 counter ». */ extraCounter?: { subtype: string; kind: string }; finality?: boolean; haste?: boolean; exileIfLeaves?: boolean; /** Yore-Tiller Nephilim : « tapped and attacking ». */ attacking?: boolean; /** Evil Reawakened : « with two additional +1/+1 counters on it ». */ counters?: { kind: string; n: number }; /** « under your control » (carte d'un autre cimetière) ; sinon la carte arrive sous le contrôle de son propriétaire (110.2). */ yourControl?: boolean; /** Emeria Shepherd : « If that land is a Plains, you may return that … card to the battlefield instead » (sous-type du permanent de l'événement). */ battlefieldIfEvent?: string }
  /** Replenish, Rise of the Dark Realms : « Return all enchantment cards from your graveyard to the battlefield » / « Put all creature cards from all graveyards onto the battlefield under your control » (aucun choix, aucune cible). */
  | { type: "graveyardAll"; filter: GraveyardFilter; to: "battlefield" | "hand"; tapped?: boolean; yourControl?: boolean; /** Hourglass of the Lost : « with mana value X » (le X payé). */ manaValueX?: boolean }
  /** « Search your library for a land card, put it into your hand » : le lanceur choisit dans la fenêtre de choix. */
  /**
   * `types` : au moins un de ces types ou sous-types (« Forest or Island ») ; `basic` : terrain de base ;
   * `count` : « up to two » ; `split` : Cultivate (la première carte sur le champ de bataille engagée, les autres en main).
   * `legendary` : carte légendaire ; `mv` : valeur de mana bornée (« with mana value less than ~'s power », « 3 or less »).
   */
  /**
   * `to` : où va la carte trouvée. `libraryTop` : Vampiric Tutor, « then shuffle and put that card on top » (le mélange est compris) ;
   * `graveyard` : Entomb ; `exile` : Beseech the Mirror / Praetor's Grasp (face cachée : seul le lanceur la voit, `exiledThisWay`).
   * `libraryOf` : la bibliothèque d'un joueur ciblé (Praetor's Grasp : « Search target opponent's library »).
   * `colors` : « green creature card » (Natural Order, Green Sun's Zenith) ; `alsoGraveyard` : Finale of Devastation,
   * « Search your library and/or graveyard » (la carte peut aussi venir du cimetière du lanceur).
   */
  | { type: "search"; /** Imperial Recruiter : « a creature card with power 2 or less » (force ou endurance imprimée de la carte dans la bibliothèque). */ stat?: { stat: "power" | "toughness"; cmp: "le" | "ge"; n: number }; /** Nahiri, the Harbinger : « It gains haste. » (la carte mise sur le champ de bataille). */ haste?: boolean; types: string[]; to: "hand" | "battlefield" | "libraryTop" | "graveyard" | "exile"; libraryOf?: number; /** Extract : « exile it » (face visible, sans « face down »). */ faceUp?: boolean; /** Bribery : « put that card onto the battlefield under your control » (carte d'une bibliothèque adverse). */ yourControl?: boolean; reveal: boolean; who?: Who; tapped?: boolean; basic?: boolean; count?: number; countAmount?: Amount; split?: boolean; sameLandType?: boolean; legendary?: boolean; /** Into the North : « a snow land card » (supertype neige). */ snow?: boolean; mv?: { cmp: "lt" | "le" | "eq" | "ge"; amount: Amount; /** Transmutation : « the same mana value as this card » (la carte source, où qu'elle soit). */ ofSource?: boolean }; untapIfLands?: number; colors?: string[]; /** Eye of Ugin, Conduit of Ruin : « a colorless creature card » (carte sans couleur). */ colorless?: boolean; alsoGraveyard?: boolean; /** Ashiok's Forerunner : « a card named X » (ou « X or Y »). */ names?: string[]; /** Circuitous Route : « basic land cards and/or Gate cards » (types acceptés en plus, sans « de base »). */ orTypes?: string[]; /** The World Tree : « any number of God cards ». */ anyNumber?: boolean; /** Archdruid's Charm : « Put it onto the battlefield tapped if it's a land card. Otherwise, put it into your hand. » (un terrain trouvé arrive engagé). */ landToBattlefieldTapped?: boolean; /** The Five Doctors : « If ~ was kicked, put those cards onto the battlefield instead of putting them into your hand. » */ kickedTo?: "battlefield" }
  /**
   * Jace, Architect of Thought : « For each player, search that player's library for a nonland card and exile it, then that player shuffles. »
   * Le contrôleur cherche dans chaque bibliothèque (une carte au plus, 701.19b), dans l'ordre du tour. `castFree` : « You may cast those cards
   * without paying their mana costs » (pendant la résolution, 608.2g, une carte à la fois).
   */
  /** Gideon Jura : « During target opponent's next turn, creatures that player controls attack ~ if able. » */
  /** Ravener : « target creature attacks target opponent this turn if able » (`creature` / `player` : numéros des cibles). */
  | { type: "forceAttackPlayer"; creature: number; player: number }
  | { type: "forceAttackSelf"; target: number; /** Gideon, Battle-Forged : « Up to one target creature an opponent controls attacks ~ during its controller's next turn if able » (la cible est la créature). */ creature?: boolean }
  /** The Chain Veil : « For each planeswalker you control, you may activate one of its loyalty abilities once this turn as though none … had been activated » (606.3). */
  | { type: "extraLoyaltyEach" }
  | { type: "searchEachExile"; types: string[]; castFree?: boolean }
  /** Field of Ruin : « Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles. » (chacun choisit dans sa bibliothèque). */
  | { type: "searchEachBasic"; tapped?: boolean }
  /** `ifLibrarySearched` : Finale of Devastation, « If you search your library this way, shuffle » (pas de mélange si la carte vient du cimetière). */
  | { type: "shuffle"; who?: Who; ifLibrarySearched?: boolean }
  /** « Target opponent reveals their hand. » */
  | { type: "revealHand"; who: Who }
  /**
   * Valki, God of Lies : « For each opponent, exile a creature card they revealed this way until ~ leaves the battlefield. » (après `revealHand` ;
   * le contrôleur choisit une carte par adversaire, liée à la source, qui retourne dans la main quand la source part, 610.3).
   */
  | { type: "exileRevealedEach"; types: string[] }
  /** « You choose a creature or planeswalker card from it. That player discards that card. » */
  /** `filter` : « You choose a noncreature, nonland card from it » (Duress), « a nonland card from it with mana value 3 or less » (Inquisition of Kozilek). */
  | { type: "chooseDiscard"; who: Who; types: string[]; filter?: PermanentFilter }
  | { type: "discardHand"; who: Who }
  /** Dark Deal : « Each player discards all the cards in their hand, then draws that many cards minus one » : chacun défausse, puis chacun pioche autant moins `minus`. */
  | { type: "discardHandDraw"; who: Who; minus: number }
  /**
   * Ad Nauseam : « Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value.
   * You may repeat this process any number of times. » Se joue pendant la résolution, avec une question « répéter ? » à chaque tour.
   */
  | { type: "revealTopLoseLifeRepeat" }
  /** Nicol Bolas, the Arisen : « Exile all but the bottom card of target player's library. » */
  | { type: "exileAllButBottom"; target: number }
  /** Nissa, Sage Animist : « Reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, put it into your hand. » */
  | { type: "revealTopSort"; types: string[]; match: "battlefield" | "hand" | "graveyard"; otherwise: "battlefield" | "hand" | "graveyard" | "libraryTop" }
  /**
   * Torment of Hailfire : « Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland
   * permanent of their choice or discards a card. » Chaque adversaire choisit à chaque tour (perdre les PV, sacrifier ou défausser).
   */
  | { type: "lifeUnlessSacrificeOrDiscard"; life: number; repeatX: boolean }
  /** « Sacrifice ~. » */
  | { type: "sacrificeSelf"; thenDamage?: number; /** Uro : « sacrifice it unless it escaped » (702.138c). */ unlessEscaped?: boolean }
  /** Siège vaincu (310.12b) : il est exilé, puis son contrôleur peut le lancer transformé sans payer son coût. */
  | { type: "siegeDefeated" }
  /** « Flip a coin. If you lose the flip, ~ deals 3 damage to you. » */
  | { type: "coinFlipDamage"; amount: number }
  /** « Shuffle ~ and your graveyard into their owner's library. » */
  | { type: "shuffleSelfAndGraveyard" }
  | { type: "exileGraveyards" }
  /** Bojuka Bog : « exile target player's graveyard » (le cimetière d'un joueur ciblé). */
  | { type: "exileGraveyard"; who: Who }
  /** « Each opponent mills cards equal to the number of cards in their hand. » */
  | { type: "mill"; who: Who; count: Amount | "theirHand" }
  /** « Untap up to three lands. » (les terrains engagés du lanceur, choisis d'office) */
  | { type: "untapLands"; count: number }
  /** White Plume Adventurer : « Untap a creature you control. » (aucune cible : le contrôleur choisit à la résolution, 608.2d). */
  | { type: "untapChosen"; filter: PermanentFilter }
  /** Jeton prédéfini : Treasure, Food, Clue, Blood, Vibranium. */
  | { type: "namedToken"; name: string; count: Amount; tapped: boolean; who?: Who; /** Tireless Provisioner : « create a Food token or a Treasure token » (le joueur choisit à la résolution). */ orName?: string; /** The Third Doctor : « create your choice of a Clue token, a Food token, or a Treasure token ». */ orNames?: string[] }
  /**
   * Rôles (111.10j-r, 303.7) : « Create a Wicked Role token attached to up to one target creature you control » (Witch's Mark).
   * `host` : l'hôte du jeton Aura : une cible (indice), « it / that creature » (la créature de l'événement, sinon la source : Cursed Courtier),
   * ou chaque permanent correspondant au filtre (Asinine Antics : « For each creature your opponents control, … attached to that creature »).
   */
  | { type: "roleToken"; role: string; host: { target: number } | "it" | { each: PermanentFilter }; /** The Rani : jeton Aura nommé (« named Mark of the Rani »), ses couleurs et son texte (pas un Rôle). */ custom?: { colors: string[]; text: string } }
  /** « Create a token that's a copy of target Elemental you control. » */
  /** Valakut Awakening : « Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one. » */
  | { type: "handToBottomDraw"; plus: number }
  /** Rhys the Redeemed : « For each creature token you control, create a token that's a copy of that creature. » */
  | { type: "copyEach"; filter: PermanentFilter }
  | { type: "copyTarget"; target: number; except?: CopyExcept; /** Satya : « create a tapped and attacking token that's a copy of … » (508.4 : sans être déclaré attaquant). */ attacking?: boolean; /** Romana II : « create a tapped token that's a copy of … ». */ tapped?: boolean }
  /** Council of Reeds : « create a token that's a copy of ~ » (copie de la source, même si elle a quitté le champ de bataille : dernières informations connues, 608.2h). */
  | { type: "copySelf"; except?: CopyExcept; /** Escouade (702.157a) : « for each time its squad cost was paid ». */ count?: Amount }
  /** « It fights target creature » : chacune inflige à l'autre des blessures égales à sa force. */
  | { type: "fight"; a: number; b: number }
  /** Brash Taunter : « ~ fights another target creature » : la source (permanent de la capacité, ou le sort lui-même s'il est sur le champ) se bat. */
  | { type: "fightSelf"; b: number }
  /**
   * Rabid Bite : « Target creature you control deals damage equal to its power to target creature you don't control. »
   * (pas de riposte, contrairement à `fight`). `trampleExcess` (Ram Through) : si `a` a le piétinement, le surplus va au contrôleur de `b`.
   */
  /** Missy : « Each artifact creature you control deals 1 damage to that opponent » : chaque créature est la source de ses blessures (`to` : le joueur de l'événement ou une cible joueur). */
  /** `eventCreature` : Sarkhan the Masterless, « each Dragon you control deals 1 damage to that creature » (la créature de l'événement). */
  | { type: "eachDealsDamage"; filter: PermanentFilter; amount: number; to: "event" | "eventCreature" | number }
  /** Garruk Relentless : « That creature deals damage equal to its power to him. » (la cible `a` blesse la source). */
  | { type: "biteSelf"; a: number }
  | { type: "bite"; a: number; b: number; trampleExcess?: boolean; /** Punishing Punch : « twice its power ». */ times?: number }
  /** Tangle Angler : « Target creature blocks ~ this turn if able » (règle 509.1c). */
  | { type: "forceBlock"; target: number }
  /**
   * Prolifération (701.27) : le contrôleur choisit autant de permanents et/ou de joueurs qu'il veut parmi ceux qui ont un marqueur,
   * puis chacun reçoit un marqueur de plus de chaque type déjà présent (Bloom Hulk, Contagion Clasp).
   */
  /** 701.27. Expansion Algorithm : « Proliferate X times » (`times`, un choix par prolifération). */
  | { type: "proliferate"; times?: Amount }
  /**
   * Voyage dans le temps (701.56a) : pour chaque permanent que l'on contrôle avec un marqueur de temps et chaque carte suspendue que l'on possède,
   * en mettre ou en retirer un, au choix (Time Beetle, All of History, All at Once). Une action par effet (« three times » : trois effets).
   */
  | { type: "timeTravel" }
  /** Rory Williams : « exile it with three time counters on it. It gains suspend. » (le sort lancé, encore sur la pile). */
  | { type: "exileEventSpell"; timeCounters: number; gainSuspend?: boolean }
  /** Clockspinning : « Choose a counter on target permanent or suspended card. Remove that counter … or put another of those counters on it. » */
  | { type: "counterTweak"; target: number }
  /** Amy Pond : « choose a suspended card you own and remove that many time counters from it ». */
  | { type: "removeTimeSuspended"; amount: Amount }
  /** « Exile ~ » dans la capacité d'un permanent : la source est exilée si elle est encore sur le champ de bataille. */
  | { type: "exileSelfPermanent" }
  /**
   * The Day of the Doctor IV : « Choose up to three Doctors. You may exile all other creatures. If you do, this Saga deals 13 damage to you. »
   * Choix des créatures gardées (`subtype`, `max`), puis oui / non ; `damage` : blessures infligées au contrôleur si l'exil a lieu.
   */
  | { type: "chooseKeepExileOthers"; subtype: string; max: number; damage: number }
  /**
   * Cartes exilées par l'effet précédent (`exiledThisWay`) : des marqueurs de temps (`count` ou leur valeur de mana), et la suspension
   * (Ecstatic Beauty : « Put four time counters on each of those cards that has suspend » ; The Parting of the Ways : « For each nonland card
   * exiled this way, put a number of time counters on that card equal to its mana value. If it doesn't have suspend, it gains suspend. »).
   */
  | { type: "timeCountersExiled"; count: number | "mv"; onlySuspend?: boolean; nonland?: boolean; gainSuspend?: boolean }
  /**
   * The Wedding of River Song, The Eleventh Doctor : « you may exile a [nonland] card from your hand with a number of time counters on it
   * equal to its mana value » ; `who` : « Then target opponent does the same » ; `gainSuspend` : « Cards exiled this way that don't have suspend gain suspend ».
   */
  | { type: "exileFromHandTime"; nonland?: boolean; who: "you" | { target: number }; gainSuspend?: boolean }
  /** Pistus Strike, Fynn : « Its controller gets a poison counter », « that player gets two poison counters ». */
  | { type: "poison"; who: Who; count: number }
  /** Fight for the Throne : « When that creature dies this turn, if you control your commander, you become the monarch. » */
  | { type: "monarchIfDies"; target: number; ifCommander: boolean }
  /** King Solomon's Frogs : « for each opponent, exile up to one target permanent that player controls with mana value 3 or greater. For each permanent exiled this way, its controller draws a card. » */
  | { type: "exileTargets"; first: number; draw: boolean; /** Curse of the Swine : « For each creature exiled this way, its controller creates a 2/2 green Boar creature token. » */ tokenForController?: TokenSpec; /** The Parting of the Ways : « destroy up to one target … » par adversaire. */ destroy?: boolean; /** Grasp of Fate : « … until ~ leaves the battlefield » (610.3). */ untilLeaves?: boolean }
  /** Kimoyo Beads : « Exile ~, then return it to the battlefield under its owner's control. » */
  | { type: "blinkSelf"; /** « …, then return her to the battlefield transformed under her owner's control » (Liliana, Heretical Healer : 712.14a, face arrière ; « If you do » suit, `ifPaid`). */ transformed?: boolean }
  /** « Monstrosity 1 » : si elle n'est pas monstrueuse, N marqueurs +1/+1 et elle le devient. */
  | { type: "monstrosity"; count: number }
  /** Helm of the Host : « create a token that's a copy of equipped creature, except the token isn't legendary. That token gains haste. » */
  | { type: "copyEquipped"; nonLegendary: boolean; haste?: boolean }
  /**
   * « copy it » / « copy this spell » dans une capacité « When you cast this spell » : copies du sort source sur la pile.
   * `perCommanderCast` : une copie par lancement de votre commandant depuis la zone de commandement (Hatut Zeraze) ;
   * `newTargets` : « You may choose new targets for the copy ».
   */
  /** `once` : « Do this only once each turn » (Cosmic Crucible : une seule copie par tour). */
  /** `perSpellCast` : Tempête (702.40), une copie par sort lancé avant celui-ci ce tour-ci. */
 | { type: "copySpell"; /** Repeated Reverberation : « copy that spell twice ». */ times?: number; /** Démonstration (702.144a) : « choose an opponent to also copy it » : la copie de cet adversaire (choisi, numéro de la cible). */ forPlayer?: number; /** Démonstration (702.144a) : « If you do, choose an opponent to also copy it » : l'adversaire est choisi à la résolution, après la première copie. */ chooseOpponent?: boolean; perCommanderCast?: boolean; perSpellCast?: boolean; /** Réplique (702.56a) : une copie par paiement du coût de réplique. */ perReplicate?: boolean; newTargets?: boolean; once?: boolean; /** Storm of Saruman : « copy it, except the copy isn't legendary » (707.9). */ except?: CopyExcept }
  /** Feather : une copie du sort de l'événement pour chacune des X créatures choisies (X payé), chaque copie ciblant l'une d'elles. */
  | { type: "copyEventSpellPerCreature" }
  /** Sevinne's Reclamation : « If this spell was cast from a graveyard, you may copy this spell and may choose a new target for the copy. » (pendant sa résolution, 707.10). */
  | { type: "copyThisSpell"; ifCastFromGraveyard?: boolean; optional?: boolean; newTargets?: boolean }
  /** Mister Fantastic : « Copy target triggered ability you control twice. You may choose new targets for the copies. » */
  | { type: "copyTriggered"; target: number; times: number; newTargets?: boolean }
  /** Rampage N (702.23a) : +N/+N jusqu'à la fin du tour pour chaque créature qui la bloque au-delà de la première. */
  | { type: "rampage"; n: number }
  /** Renommée (702.112a) : « … and it becomes renowned ». */
  | { type: "becomeRenowned" }
  /** Greffe (702.58a) : « move a +1/+1 counter from ~ onto that creature ». */
  | { type: "moveCounterToEvent"; kind: string }
  /** Rings of Brighthearth : « copy that ability » (la capacité activée de l'événement). */
  /** Unbound Flourishing : « double the value of X » (le X du sort de l'événement, encore sur la pile). */
  | { type: "doubleEventX" }
  /** Channel : « Until end of turn, any time you could activate a mana ability, you may pay 1 life. If you do, add {C}. » */
  | { type: "lifeForMana" }
  | { type: "copyEventAbility"; newTargets?: boolean; /** « copy that ability twice » (Repeated Reverberation). */ times?: number }
  /**
   * Capacité retardée « la prochaine fois / jusqu'à la fin du tour » qui copie (603.7) : Jaya's Phoenix (`texts` : une capacité de loyauté), Repeated
   * Reverberation (deux textes liés : le premier qui se déclenche retire l'autre), Leori (`chooseType` : un type de planeswalker choisi à la résolution, `repeat`).
   */
  | { type: "delayedCopyTriggers"; texts: string[]; repeat?: boolean; chooseType?: boolean; /** Ce qui sera copié, pour le journal (« le prochain sort ou la prochaine capacité à {X} »). */ label?: string }
  /** Twincast, Lithoform Engine : « Copy target instant or sorcery spell [you control]. You may choose new targets for the copy. » (707.10) */
  /** Ulalek, Fused Atrocity : « copy all spells you control, then copy all other activated and triggered abilities you control » (707.10 : les objets copiés sont ceux de la pile à la résolution ; `abilities` : puis les capacités, sauf celle qui se résout). */
  /**
   * Benthic Anomaly : « for each opponent, choose a creature that player controls. Create a token that's a copy of one of those creatures, except its power
   * is equal to the total power of those creatures, its toughness is equal to the total toughness of those creatures, and it's a colorless Eldrazi creature. »
   * Choix à la résolution (pas des cibles) ; `totalPT` : force et endurance de la copie = totaux des créatures choisies (707.9b).
   */
  | { type: "tokenCopyOfChosenEach"; filter: PermanentFilter; totalPT?: boolean; except?: CopyExcept }
  | { type: "copyAllOnStack"; abilities: boolean; newTargets?: boolean }
  | { type: "copyStackSpell"; target: number; times: number; newTargets?: boolean }
  /** Galvanic Iteration : « When you next cast an instant or sorcery spell this turn, copy that spell » (capacité retardée, 603.7). */
  | { type: "delayedCopyCast"; types: string[]; newTargets?: boolean }
  /** Idris (Empreinte) : « exile another artifact you control until ~ leaves the battlefield » (choisi à la résolution, sans cible). */
  | { type: "exileChosenOwn"; filter: PermanentFilter; another?: boolean; untilLeaves?: boolean; /** Abdel Adrian : « exile any number of other nonland permanents you control » (`"any"`) ou « up to N » : de 0 à N permanents au lieu d'un seul obligatoire. */ upTo?: number | "any" }
  /** TARDIS : « the next spell you cast this turn has cascade » (capacité retardée « quand tu lances ton prochain sort », comme une cascade). */
  | { type: "nextSpellCascade" }
  /** Glimpse of Nature : « Whenever you cast a creature spell this turn, draw a card » (capacité retardée qui se répète jusqu'à la fin du tour). */
  | { type: "castTriggerThisTurn"; types: string[]; text: string }
  /** « ~ deals 2 damage to each creature target player controls. » */
  | { type: "damageCreaturesOf"; target: number; amount: Amount }
  /** « Put a shield counter on a creature you control. » (choisie à la résolution) */
  | { type: "shieldCounter" }
  /** « Scry 2 » : le contrôleur range les cartes du dessus avant le reste de la résolution (seulement en premier effet). */
  /** `shuffleEventFirst` : Cavalier of Gales, la carte morte est d'abord mélangée dans la bibliothèque. */
  | {
      type: "scry";
      count: number;
      /** Oath of Jace : « scry X, where X is the number of planeswalkers you control » (compté au moment du regard). */
      countOf?: Amount;
      shuffleEventFirst?: boolean;
      ifForetold?: boolean;
      /** Ponder : « Look at the top three cards of your library, then put them back in any order » (rien au-dessous). */
      topOnly?: boolean;
      /** Ponder : « You may shuffle. » (choisi en rangeant les cartes). */
      mayShuffle?: boolean;
      /** Surveillance (701.25, Consider : « Surveil 1. ») : les cartes écartées vont au cimetière au lieu du dessous de la bibliothèque. */
      surveil?: boolean;
      /** Price of Fame : « Destroy target creature. Surveil 2. » : la surveillance vient après les autres effets (la résolution attend le choix à la fin). */
      after?: boolean;
      /** Thassa's Oracle : « Put up to one of them on top of your library and the rest on the bottom of your library in a random order » (une carte au plus au-dessus, le dessous mélangé au hasard). */
      keepOne?: boolean;
    }
  /** Thassa's Oracle : « If X is greater than or equal to the number of cards in your library, you win the game » (X relu à la résolution, 104.2a). */
  | { type: "winIfLibraryAtMost"; amount: Amount };

export interface TokenSpec {
  power: string;
  toughness: string;
  colors: string[];
  subtypes: string[];
  /** Mots-clés du jeton (« with flying »). */
  keywords: string[];
  /** Capacités entre guillemets (« with "This token crews Vehicles as though its power were 2 greater." »). */
  abilities?: string[];
  artifact: boolean;
  /** Staff of Titania : « 1/1 green Forest Dryad land creature token » (jeton terrain-créature : ses sous-types de terrain lui donnent le mana). */
  land?: boolean;
  /** Tunnel Surveyor : « 1/1 white Glimmer enchantment creature token ». */
  enchantment?: boolean;
  /** Jeton nommé (« create Ragavan, a legendary 2/1 red Monkey creature token »). */
  name?: string;
  legendary?: boolean;
  /** « that's all colors » (Mechtitan) : les cinq couleurs. */
  allColors?: boolean;
  /** « When that token leaves the battlefield, return all cards exiled with this Vehicle… » : le jeton garde le lien vers sa source (`exileLink`). */
  linkExile?: boolean;
  /** Ugin, the Ineffable : « Exile the top card of your library face down … Create a 2/2 … token. When that token leaves the battlefield, put the exiled card into your hand. » : la carte exilée par l'effet précédent est liée au jeton (`exiledWith`). */
  linkExiledCard?: boolean;
}

/** Les destinataires d'une prévention : toi, tes planeswalkers, tous les joueurs, des créatures, la source elle-même, ou la cible numéro `target`. */
export interface PreventTo {
  /** Mutational Advantage : « to those permanents » : les permanents touchés par l'effet de groupe précédent (`grantAll`), fixés à la résolution. */
  thoseGranted?: boolean;
  you?: boolean;
  planeswalkers?: boolean;
  players?: boolean;
  creatures?: PermanentFilter;
  self?: boolean;
  target?: number;
}
/** Les propriétés d'une source choisie (609.7b, 615.9 : revérifiées au moment des blessures) : une de ces couleurs, un de ces types. */
export interface ChosenSource {
  colors?: string[];
  types?: string[];
}
/** La source des blessures prévenues : certaines créatures (sauf un sous-type, adverses, filtre), la source elle-même ou la cible numéro `target`. */
export interface PreventBy {
  /** Comeuppance : « by sources you don't control ». */
  notYours?: boolean;
  creatures?: { notType?: string; opponents?: boolean; filter?: PermanentFilter };
  /** 609.7 : « a [red] source of your choice », « an artifact source of your choice », « a creature of your choice » : choisie à la résolution parmi les objets qui ont ces propriétés. */
  chosen?: ChosenSource;
  /** Surge of Salvation : « black and/or red sources » (au moins une de ces couleurs, vérifiée au moment des blessures). */
  colors?: string[];
  /** « sources of the color of your choice » (Prismatic Strands, Avacyn) : la couleur est choisie à la résolution (608.2d). */
  colorOfChoice?: boolean;
  self?: boolean;
  target?: number;
}

/**
 * Un coût supplémentaire de sort (601.2b) autre que le sacrifice ou l'engagement d'un seul permanent : « exile a creature card from your graveyard »
 * (Makeshift Mauler), « discard two cards », « return a land you control to its owner's hand » (Deprive), « pay 2 life », « sacrifice two creatures »,
 * « tap two untapped creatures you control », « reveal a Dinosaur card from your hand ». `orMana` : « … or pay {2} » (le joueur choisit l'un ou l'autre).
 */
export type AdditionalCost = (
  | { kind: "exileGraveyard"; count: number; types?: string[] }
  | { kind: "discard"; count: number; random?: boolean; land?: boolean }
  | { kind: "bounce"; filter: PermanentFilter }
  | { kind: "sacrificeMany"; count: number; filter: PermanentFilter }
  | { kind: "tapMany"; count: number; filter: PermanentFilter }
  | { kind: "payLife"; amount: number }
  | { kind: "reveal"; subtype: string }
  /** Champion of the Path (701.4a) : « behold an Elemental and exile it » : une carte de la main ou un permanent que tu contrôles de ce type, exilé(e) (lié(e) au sort par `exiledWith`). */
  | { kind: "beholdExile"; subtype: string }
) & { orMana?: string };

export interface SpellEffects {
  /** Gilded Drake : « This ability still resolves if its target becomes illegal. » (exception à 608.2b : la capacité se résout même sans cible légale). */
  resolvesIfTargetIllegal?: boolean;
  /** Open the Way : « X can't be greater than the number of players in the game. » (vérifié au lancement, 601.2b). */
  maxXPlayers?: boolean;
  /** Cadeau (702.174) : « Gift a … » ; le lanceur peut promettre un cadeau à un adversaire (coût supplémentaire facultatif). */
  gift?: boolean;
  /** Coûts supplémentaires autres que le sacrifice, l'engagement ou la défausse d'une seule carte (voir `AdditionalCost`). */
  additionalCosts?: AdditionalCost[];
  targets: TargetSpec[];
  /** Coût supplémentaire : sacrifier un permanent (« As an additional cost to cast this spell, sacrifice a creature »). */
  sacrifice?: PermanentFilter;
  /** Coût supplémentaire : engager un permanent dégagé (New Blood : « tap an untapped Vampire you control »). */
  tapCost?: PermanentFilter;
  /** Coût alternatif (« You may pay {1}{B} rather than pay this spell's mana cost »). */
  alternativeCost?: string;
  /** Le coût alternatif est une surcharge : « target » devient « each » (Cyclonic Rift). */
  overload?: boolean;
  /** Éveil N (702.113a) : `alternativeCost` est le coût d'éveil ; le sort lancé ainsi anime un terrain avec N marqueurs +1/+1. */
  awaken?: number;
  /** Le coût alternatif n'est permis que si l'on contrôle un commandant (Flawless Maneuver : « {0} »). */
  alternativeIf?: "commander";
  /** Snuff Out : « If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost » (coût alternatif en PV, sous condition). */
  alternativeLife?: number;
  alternativeIfControls?: PermanentFilter;
  /** Blasphemous Edict : « You may pay {B} rather than pay this spell's mana cost if there are thirteen or more creatures on the battlefield » (tous les joueurs). */
  alternativeIfOnBattlefield?: { filter: PermanentFilter; atLeast: number };
  /** Invigorate : « you may have an opponent gain 3 life » (coût alternatif : un adversaire choisi par le lanceur gagne ces PV). */
  alternativeOpponentLife?: number;
  /** Force of Vigor : « you may exile a green card from your hand rather than pay ~'s mana cost » (couleur exigée, en lettre). */
  alternativeExileColor?: string;
  /** Force of Vigor : « If it's not your turn, … » (coût alternatif seulement hors de son tour). */
  alternativeNotYourTurn?: boolean;
  /** Coût supplémentaire : payer X PV (Toxic Deluge), X choisi en lançant le sort. */
  payLifeX?: boolean;
  /** Thrill of Possibility : « As an additional cost to cast this spell, discard a card. » (payé par `castSpell`, `discardCost`). */
  discardCost?: boolean;
  /**
   * « Choose one or more — • … » : les modes. Sans cible, ils sont choisis à la résolution ;
   * si un mode a des cibles (`targets`, numérotées dans le mode), ils sont choisis en lançant le sort.
   */
  /** `maxWithCommander` : le maximum si le lanceur contrôle un commandant (Akroma's Will). */
  /** `cost` : le coût supplémentaire d'un mode de Spree (« + {2} — … »), payé en lançant le sort. */
  /** Escalade (702.120) : coût payé pour chaque mode choisi au-delà du premier ; `mana` (« Escalate {1} ») ou `tap` (« Escalate—Tap an untapped creature you control »). */
  escalate?: { mana?: string; tap?: PermanentFilter };
  modes?: { min: number; max: number; maxWithCommander?: number; /** « choose one that hasn't been chosen » (Kimoyo Beads) */ exclusive?: boolean; /** Parapet Thrasher : « that hasn't been chosen this turn » (la liste des modes pris repart à zéro chaque tour). */ exclusiveThisTurn?: boolean; /** Planewide Celebration : « You may choose the same mode more than once » (le nombre de modes est exact). */ repeat?: boolean; /** Doomsday Confluence : « Choose X » (exactement X modes, X payé en lançant le sort). */ countX?: boolean; /** Cult of Skaro : « choose one at random » (le mode est tiré au hasard). */ random?: boolean; /** Jinxed Choker : « put a counter on ~ or remove one from it » : pas un sort modal (700.2), le choix se fait à la résolution (608.2d). */ atResolution?: boolean; /** Intrication (702.42) : coût payé pour choisir tous les modes à la place d'un seul (« Entwine {2} »). */ entwine?: string; list: { label: string; effects: Effect[]; targets?: TargetSpec[]; cost?: string }[] };
  effects: Effect[];
  /** Paradigme (Improvisation Capstone) : le sort est exilé en se résolvant ; la première fois, on pourra en lancer une copie au début de chacune de ses premières phases principales. */
  paradigm?: boolean;
  /** « Exile ~. » : le sort va en exil et non au cimetière en se résolvant. */
  exileSelf?: boolean;
  /** « Exile ~ with three time counters on it » (Arc Blade, Inspiring Refrain) : le sort s'exile avec ces marqueurs et sa suspension (702.62) le relance. */
  exileSelfCounters?: { kind: string; n: number };
  /** Green Sun's Zenith : « Shuffle ~ into its owner's library. » (le sort va dans la bibliothèque, mélangée, en se résolvant). */
  shuffleSelf?: boolean;
  /** Phrases que le moteur ne sait pas appliquer. */
  unknown: string[];
}

/** Une prise parmi les cartes regardées : les types acceptés (« legendary creature », « permanent »…), et où elle va. */
export interface DigPick {
  types: string[];
  /** `cast` : « You may cast a spell from among them without paying its mana cost » (Aetherworks Marvel), pendant la résolution (608.2g). */
  to: "hand" | "battlefield" | "cast";
  tapped?: boolean;
  /** « with an indestructible counter on it » */
  counter?: string;
  /** Sylvan Messenger : « Put all Elf cards revealed this way into your hand » (pas de choix, toutes les cartes du type). */
  all?: boolean;
  /** « with mana value 3 or less » (Wilfred Mott). */
  maxMv?: number;
  /** Gishath : « any number of Dinosaur creature cards from among them » (un sous-type de créature, autant de cartes que l'on veut). */
  subtype?: string;
  any?: boolean;
}

/** Ce qu'une copie a de différent (« except it's not legendary and it's a 2/2 black Zombie… »). */
export interface CopyExcept {
  /** Altered Ego : « except it enters with X additional +1/+1 counters on it » (sorte du marqueur ; X du sort). */
  extraX?: string;
  nonLegendary?: boolean;
  power?: string;
  toughness?: string;
  /** Couleurs en plus (« black » → B). */
  colors?: string[];
  /** Types de carte en plus (« an artifact »). */
  types?: string[];
  /** Sous-types en plus (« Zombie »). */
  subtypes?: string[];
  haste?: boolean;
  /** « it has flying » : mots-clés en plus (minuscules). */
  keywords?: string[];
  /** Embaumement : « it's white » (les couleurs remplacées). */
  setColors?: string[];
  /** Embaumement, éternisation : « it has no mana cost » (valeur de mana 0). */
  noManaCost?: boolean;
  /** Mercurial Pretender : « except it has "{2}{U}{U}: Return this creature to its owner's hand." » : capacités en plus, lignes du texte Oracle. */
  abilities?: string[];
  /** Benthic Anomaly : « it's a colorless Eldrazi creature » : types de carte remplacés (205.1a ; les supertypes restent). */
  setTypes?: string[];
  /** The Eleventh Hour : « except it's a legendary Alien named Prisoner Zero » : légendaire, sous-types remplacés, nouveau nom. */
  legendary?: boolean;
  setSubtypes?: string[];
  name?: string;
  /** Flesh Duplicate : « except it has vanishing 3 if that creature doesn't have vanishing ». */
  vanishingIfNone?: number;
  /** Thespian's Stage : « except it has this ability » (le texte est ajouté à `abilities` par la lecture de la capacité). */
  thisAbility?: boolean;
  /** Spark Double : « it enters with an additional +1/+1 counter on it if it's a creature, it enters with an additional loyalty counter on it if it's a planeswalker ». */
  extraCounters?: boolean;
  /** Jace, Mirror Mage : « its starting loyalty is 1 » (707.9b : une valeur copiable modifiée). */
  startingLoyalty?: string;
  /** Moritte of the Frost : « it's legendary and snow in addition to its other types » : supertypes ajoutés (en plus de `legendary`). */
  supertypes?: string[];
  /** Moritte of the Frost : « if it's a creature, it enters with two additional +1/+1 counters on it and has changeling » (seulement si la copie est une créature). */
  ifCreature?: { counters?: number; keywords?: string[] };
}
