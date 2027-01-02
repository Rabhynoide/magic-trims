import { suiteImmediate } from "./statics-remplacements.js";
import { type DamageModify, type DamagePrevent } from "./damage-modify.js";
import { type DamageRedirectSpec } from "./damage-redirect.js";
import { type DrawReplace, type LifeGainReplace } from "./life-draw-replace.js";
import { ALL_MUST_BLOCK, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, MUST_BE_BLOCKED, MUST_BE_BLOCKED_BY_ONE } from "./text.js";
import type { CopyExcept, Effect, PermanentFilter } from "./effects-types.js";
import type { ResolutionCost } from "./effects-types-cibles.js";
import type { FormeEnPlus } from "./forme-en-plus.js";
import type { AdditionalCost } from "./effects-types-sorts.js";
import type { Target } from "./effects-types-cibles.js";
import type { EtatDeCible, ManaSpentCond } from "./effects-types-condition.js";
import type { ManaOrigin } from "./mana.js";
import type { CardInstance, FaitDuTour, GameState, PlayerId, Zone } from "./types.js";
import { type SpellClass } from "./statics-filtres.js";
import type { Interdit } from "./interdictions.js";
import type { QuiInterdit } from "./statics-interdits.js";

/** « Creatures can't attack you » : aucune limite de force (statique `cantAttackYou`). */
export const CANT_ATTACK_YOU_ANY = 1_000_000;

/**
 * Lecture et test des filtres de permanents (« creatures you control »), branchés par `effects-match.ts` au chargement : ce module ne doit pas
 * importer les fichiers `effects-*` (cycle d'import à l'évaluation).
 */
export const filterHooks: { /** « it targets a blue spell » : ce que `parse` ne dit pas (`EtatDeCible`), et sa vérification sur une cible. */ decrireCible?: (texte: string) => EtatDeCible | null; cibleRepond?: (g: GameState, etat: EtatDeCible, t: Target, casterId: PlayerId, sourceId: string) => boolean; parseSpell?: (text: string) => { effects: unknown[]; targets: unknown[]; unknown: unknown[] }; parseExcept?: (text: string) => CopyExcept | null; parseExtraCost?: (text: string) => AdditionalCost | null; parse?: (text: string) => PermanentFilter | null; /** « unless you sacrifice a land » : les coûts sans mana d'une phrase « unless », alternatives comprises. */ lireCouts?: (text: string) => ResolutionCost[] | null; formeEnPlus?: (text: string, libre?: boolean) => FormeEnPlus | null; match?: (g: GameState, card: CardInstance, filter: PermanentFilter, controllerId: PlayerId) => boolean; /** Tsabo's Web : le permanent a une capacité activée qui n'est pas de mana. */ nonManaActivated?: (g: GameState, card: CardInstance) => boolean } = {};

export function installFilterHooks(hooks: typeof filterHooks): void {
  Object.assign(filterHooks, hooks);
}

export const parseCopyExceptHook = (text: string): CopyExcept | null => filterHooks.parseExcept?.(text) ?? null;

export const parsePermanentFilter = (text: string): PermanentFilter | null => filterHooks.parse?.(text) ?? null;

export const matchesPermanent = (g: GameState, card: CardInstance, filter: PermanentFilter, controllerId: PlayerId): boolean => filterHooks.match?.(g, card, filter, controllerId) ?? false;


/**
 * Un remplacement de mise au cimetière (614.1a, 614.6) : quel objet (soi, un permanent qui correspond au filtre, une carte de n'importe où),
 * d'où (`zone`), et où il va à la place. Appliqué par `moveCardTo` dans la file 616.1.
 */
export interface GraveyardReplace {
  /** Le permanent (ou la carte) qui porte l'effet. */
  self?: boolean;
  /** Un permanent qui correspond au filtre, du point de vue du contrôleur de l'effet (« a creature an opponent controls »). */
  filter?: PermanentFilter;
  /** « a card or token / an instant or sorcery card … from anywhere » (Rest in Peace, Dryad Militant). */
  cards?: { types?: string[]; tokens?: boolean; owner?: "you" | "opponents" | /** Wheel of Sun and Moon : « enchanted player's graveyard ». */ "enchanted"; /** Valgavoth : « a card you didn't control » (pas un permanent ni un sort que contrôlait le contrôleur de l'effet). */ notControlled?: boolean; /** Abandoned Sarcophagus : « a card that has a cycling ability … and it wasn't cycled » (702.29 ; recyclages de type compris). */ nonRecyclee?: true };
  /** Kumano : « dealt damage by ~ / enchanted creature this turn » ; `tesSources` : « dealt damage this turn by a source you controlled » (Etching of Kumano). */
  damagedBy?: "self" | "attached" | "tesSources";
  /** Ce qui arrive en plus, juste après (Kalitas, Ravenous Slime, Ugin's Nexus : « instead exile it and … ») ; « that creature » est la carte de l'événement. */
  then?: import("./effects-types.js").Effect[];
  /** Anafenza : « or a creature card not on the battlefield would be put into an opponent's graveyard » : l'autre événement remplacé. */
  ou?: GraveyardReplace;
  /** Anafenza : seulement une carte qui n'est pas sur le champ de bataille. */
  horsChamp?: true;
  /** « would die » : seulement une créature qui va du champ de bataille au cimetière (700.4). */
  dies?: boolean;
  /** « from anywhere » ; sinon seulement depuis le champ de bataille. */
  anywhere?: boolean;
  /** Pulmonic Sliver : « you may put it … instead » : le contrôleur du permanent choisit. */
  facultatif?: true;
  /** Pulmonic Sliver : la capacité est donnée à ce groupe (« All Slivers have "If this permanent would be put into a graveyard, …" »). */
  groupe?: PermFilter;
  to: "exile" | "libraryTop" | "libraryBottom" | "libraryShuffle" | "hand";
  /** Dauthi Voidwalker : « instead exile it with a void counter on it » (le marqueur est mis sur la carte exilée, 122.1). */
  counter?: string;
  /** The Darkness Crystal : « instead exile it and you gain 2 life » (le contrôleur de l'effet gagne ces points de vie quand le remplacement s'applique). */
  gainLife?: number;
}


const GY_DEST: Record<string, GraveyardReplace["to"]> = {
  "exile it": "exile",
  "exile that card": "exile",
  "put it on top of its owner's library": "libraryTop",
  "put it on the bottom of its owner's library": "libraryBottom",
  "reveal ~ and shuffle it into its owner's library": "libraryShuffle",
  "shuffle it into its owner's library": "libraryShuffle",
  "return it to its owner's hand": "hand",
};


/** « If X would die [this turn], exile it instead », « If X would be put into a graveyard [from anywhere], … instead » ; `turn` : « this turn ». */
export function parseGraveyardReplace(sentence: string): { rep: GraveyardReplace; turn: boolean } | null {
  // Pulmonic Sliver : « …, you may put it on top of its owner's library instead. »
  const peut = /^(if (?:~|this creature|this permanent) would be put into a graveyard,) you may (put it on top of its owner's library instead)\.?$/i.exec(sentence.trim());
  if (peut) {
    const base = parseGraveyardReplace(`${peut[1]!} ${peut[2]!}`);
    return base && { ...base, rep: { ...base.rep, facultatif: true } };
  }
  // Ravenloft Adventurer : « instead exile it and put a hit counter on it » = « instead exile it with a hit counter on it ».
  let s = sentence.trim().replace(/\.$/, "").replace(/, instead exile it and put (an? [a-z]+ counter on it)$/i, ", instead exile it with $1");
  // Wheel of Sun and Moon : « If a card would be put into enchanted player's graveyard from anywhere, instead that card is revealed and put on the bottom of that player's library. »
  if (/^if a card would be put into enchanted player's graveyard from anywhere, instead that card is revealed and put on the bottom of that player's library$/i.test(s)) return { rep: { cards: { owner: "enchanted" }, anywhere: true, to: "libraryBottom" }, turn: false };
  // Anafenza : deux événements remplacés, « If A would die or a creature card not on the battlefield would be put into an opponent's graveyard, exile that card instead ».
  const deux = /^if (.+? would die) or (an? [a-z]+ card) not on the battlefield (would be put into (?:your|an opponent's|a) graveyard), (exile that card) instead$/i.exec(s);
  if (deux) {
    const a = parseGraveyardReplace(`If ${deux[1]!}, ${deux[4]!} instead`);
    const b = parseGraveyardReplace(`If ${deux[2]!} ${deux[3]!} from anywhere, ${deux[4]!} instead`);
    return a && b && !a.turn ? { rep: { ...a.rep, ou: { ...b.rep, horsChamp: true } }, turn: false } : null;
  }
  // Kalitas, Ravenous Slime, Ugin's Nexus : « …, instead exile it and <la suite> » (le gain de vie de The Darkness Crystal est lu plus bas).
  const suite = /^(.+), instead exile (?:it|that card) and (?!you gain \d+ life$)(.+)$/i.exec(s);
  if (suite) {
    const base = parseGraveyardReplace(`${suite[1]!}, exile it instead`);
    const then = base && !base.turn ? suiteImmediate(suite[2]!) : null;
    return base && then ? { rep: { ...base.rep, then }, turn: false } : null;
  }
  // Abandoned Sarcophagus : « If a card that has a cycling ability would be put into your graveyard from anywhere and it wasn't cycled, exile it instead. »
  const nonRecyclee = /^if a card that has a cycling ability (would be put into .+?) and it wasn't cycled, (.+)$/i.exec(s);
  if (nonRecyclee) {
    const base = parseGraveyardReplace(`If a card ${nonRecyclee[1]!}, ${nonRecyclee[2]!}`);
    return base?.rep.cards ? { ...base, rep: { ...base.rep, cards: { ...base.rep.cards, nonRecyclee: true } } } : null;
  }
  // Etching of Kumano : « If a creature dealt damage this turn by a source you controlled would die, exile it instead. »
  const tesSources = /^if an? (.+?) dealt damage this turn by a source you controlled (would die, .+)$/i.exec(s);
  if (tesSources) {
    const base = parseGraveyardReplace(`If a ${tesSources[1]!} ${tesSources[2]!}`);
    return base ? { ...base, rep: { ...base.rep, damagedBy: "tesSources" } } : null;
  }
  // Dauthi Voidwalker : « …, instead exile it with a void counter on it » = « …, exile it instead » plus un marqueur sur la carte exilée.
  let counter: string | undefined;
  // Draugr Necromancer : « …, exile that card with an ice counter on it instead » (même chose, « instead » à la fin).
  const withCounter = /^(.+), instead exile it with an? ([a-z]+) counter on it$/i.exec(s) ?? /^(.+), exile (?:it|that card) with an? ([a-z]+) counter on it instead$/i.exec(s);
  if (withCounter) {
    s = `${withCounter[1]!}, exile it instead`;
    counter = withCounter[2]!.toLowerCase();
  }
  // The Darkness Crystal : « …, instead exile it and you gain 2 life » = « …, exile it instead » plus un gain de vie.
  let gainLife: number | undefined;
  const withGain = /^(.+), instead exile it and you gain (\d+) life$/i.exec(s);
  if (withGain) {
    s = `${withGain[1]!}, exile it instead`;
    gainLife = parseInt(withGain[2]!, 10);
  }
  const dest = Object.keys(GY_DEST).join("|").replace(/\+/g, "\\+");
  let m = new RegExp(`^if (.+?) would die( this turn)?, (${dest}) instead$`, "i").exec(s);
  let dies = false;
  let anywhere = false;
  let owner: "you" | "opponents" | undefined;
  let subject: string;
  let turn: boolean;
  let to: GraveyardReplace["to"];
  if (m) {
    dies = true;
    subject = m[1]!;
    turn = !!m[2];
    to = GY_DEST[m[3]!.toLowerCase()]!;
  } else {
    m = new RegExp(`^if (.+?) would be put into (a|your|an opponent's) graveyard( from anywhere| from the battlefield)?( this turn)?, (${dest}) instead$`, "i").exec(s);
    if (!m) return null;
    subject = m[1]!;
    owner = m[2]!.toLowerCase() === "your" ? "you" : m[2]!.toLowerCase() === "a" ? undefined : "opponents";
    anywhere = /anywhere/i.test(m[3] ?? "");
    turn = !!m[4];
    to = GY_DEST[m[5]!.toLowerCase()]!;
  }
  const base = { ...(dies ? { dies: true } : {}), ...(anywhere ? { anywhere: true } : {}), to, ...(counter ? { counter } : {}), ...(gainLife ? { gainLife } : {}) };
  if (/^(?:~|this creature|this permanent|this artifact|this enchantment)$/i.test(subject)) return owner ? null : { rep: { self: true, ...base }, turn };
  let k: RegExpExecArray | null;
  if ((k = /^an? (.+?) dealt damage by (~|this creature|enchanted creature|equipped creature) this turn$/i.exec(subject))) {
    const filter = parsePermanentFilter(k[1]!);
    if (!filter || owner || anywhere) return null;
    return { rep: { filter, damagedBy: /^(?:enchanted|equipped)/i.test(k[2]!) ? "attached" : "self", ...base }, turn };
  }
  // Valgavoth, Terror Eater : « If a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead. »
  if (/^a card you didn't control$/i.test(subject)) {
    if (dies || !anywhere) return null;
    return { rep: { cards: { notControlled: true, ...(owner ? { owner } : {}) }, ...base }, turn };
  }
  // « a card or token », « a card », « an instant or sorcery card » : des cartes de n'importe où (`from anywhere` exigé, sauf « a card »).
  if ((k = /^an? (card or token|card|((?:instant|sorcery|creature|artifact|enchantment|land|planeswalker)(?: or (?:instant|sorcery|creature|artifact|enchantment|land|planeswalker))*) card)$/i.exec(subject))) {
    if (dies || !anywhere) return null;
    const types = k[2] ? k[2].toLowerCase().split(" or ") : undefined;
    return { rep: { cards: { ...(types ? { types } : {}), ...(/token/i.test(k[1]!) ? { tokens: true } : {}), ...(owner ? { owner } : {}) }, ...base }, turn };
  }
  if ((k = /^an? (.+)$/i.exec(subject)) && !anywhere && !owner) {
    const filter = parsePermanentFilter(k[1]!);
    if (filter) return { rep: { filter, ...base }, turn };
  }
  return null;
}


/** « If you cast a spell this way, … » : ce que la permission ajoute au sort lancé, ou au permanent qu'il devient. */
/** Une sorte de sort (ou de terrain) qu'une permission laisse jouer : toutes ces qualités à la fois. */
export interface SortPermis {
  types?: string[];
  sans?: string[];
  sousType?: string;
  permanent?: true;
  historique?: true;
  incolore?: true;
  mvMin?: number;
  mvMax?: number;
  /** « with mana value less than or equal to the number of … ». */
  mvMaxCompte?: CountSpec;
  /** Errant and Giada : « spells with flash or flying » (minuscules). */
  motCle?: string;
  /** Abandoned Sarcophagus : « spells that have a cycling ability » (702.29e : recyclages de type compris). */
  recyclage?: true;
}

export interface AvecPermission {
  /** Elsha : « you may cast it as though it had flash ». */
  flash?: true;
  /** Edgar, Master Machinist : « that artifact enters tapped ». */
  engage?: true;
  /** Leonardo, Overflow Submatrix : « that creature enters with a finality counter on it » ; Mikey & Don : un marqueur +1/+1 de plus, pour une créature. */
  marqueur?: string;
  /** Thundermane Dragon : « it gains haste until end of turn ». */
  celerite?: true;
  /** Galea : « When you cast an Equipment spell this way, it gains "…" » : la capacité donnée, pour ce sous-type. */
  capacite?: { sousType: string; texte: string };
  /** Noctis : « by paying 3 life in addition to paying their other costs » (601.2f). */
  vie?: number;
}

export type StaticAbility =
  | import("./statics-remplacements.js").StatiqueRemplacement
  /** Ascension (702.131b) : dix permanents ou plus → bénédiction de la cité (vérifiée avec les actions d'état). */
  | { kind: "ascend" }
  /** Storied (Le Hobbit) : « If you control three or more artifacts, legendaries, and/or Sagas, you have an enduring story for the rest of the game. » */
  | { kind: "storied" }
  /** Sigarda's Splendor : « As this enchantment enters, note your life total. » */
  | { kind: "noteLifeOnEnter" }
  /** Absolute Virtue : « You have protection from each of your opponents » ; Serra's Emissary : « You … have protection from the chosen card type » (702.16). */
  | { kind: "joueurProtege"; contre: "adversaires" | "typeChoisi" }
  /** Burakos, Party Leader : « ~ is also a Cleric, Rogue, Warrior, and Wizard » : ajoutés à la ligne de type dans toutes les zones (`RE_TYPES_AUSSI`, 604.3). */
  | { kind: "typesAussi" }
  /** Ichor Elixir : « If you would roll one or more planar dice, instead roll that many planar dice plus one and ignore one » (`de-planaire.ts`). */
  | { kind: "dePlanaireEnPlus" }
  /** « You have no maximum hand size. » */
  | { kind: "noMaxHandSize"; /** Nerd Rage : donné à la créature enchantée : son contrôleur en profite. */ hote?: true }
  /** Library of Leng : une carte défaussée par un effet (pas un coût) peut aller sur le dessus de la bibliothèque au lieu du cimetière. */
  | { kind: "discardToLibraryTop" }
  /** Loxodon Smiter, Dodecapod (614.1a) : défaussée à cause d'un sort ou d'une capacité d'un adversaire, cette carte arrive sur le champ de bataille au lieu d'aller au cimetière. */
  | { kind: "defausseeArrive"; marqueurs?: { genre: string; nombre: number } }
  /** Nephalia Academy : la carte défaussée à cause d'un adversaire peut être révélée et mise sur le dessus de la bibliothèque. */
  | { kind: "defausseeSurBibliotheque" }
  /** River Song : « You draw cards from the bottom of your library rather than the top » (121.2 modifié). */
  | { kind: "drawFromBottom" }
  /** Archon of Coronation : « As long as you're the monarch, damage doesn't cause you to lose life » (les blessures restent infligées, 120.3a remplacé). */
  | { kind: "damageNoLifeLoss"; monarch?: boolean }
  /** The Valeyard : « If an opponent would face a villainous choice, they face that choice an additional time » (701.55c). */
  | { kind: "villainExtra" }
  /** The Valeyard, Brago's Representative : « While voting, you may vote an additional time » (701.38d). */
  | { kind: "extraVote"; /** Brago's Representative : « you get an additional vote » (obligatoire). */ oblige?: true }
  /** Thought Nibbler : « Your maximum hand size is reduced by two », Locust Miser : « Each opponent's … », Null Profusion : « Your maximum hand size is two ». */
  | { kind: "maxHandSize"; who: "you" | "opponents"; delta?: number; set?: number }
  /** « Your opponents can't gain life. » */
  | { kind: "opponentsCantGainLife" }
  /** Sunspine Lynx : « Players can't gain life. » (tous les joueurs, dont son contrôleur). */
  | { kind: "playersCantGainLife" }
  /** Angel of Jubilation : « Players can't pay life or sacrifice creatures to cast spells or activate abilities. » (118.3 : un coût impossible à payer). */
  | { kind: "cantPayCosts"; life: boolean; sacrificeCreatures: boolean; /** Yasharn : ni sacrifier un permanent non-terrain. */ sacrificeNonland?: true }
  /** Sunspine Lynx : « Damage can't be prevented. » (615.12, toute blessure). */
  | { kind: "allDamageUnpreventable"; /** Frenzied Baloth : « Combat damage can't be prevented. » (seulement les blessures de combat, de toutes les créatures). */ combat?: boolean }
  /** Narset, Parter of Veils : « Each opponent can't draw more than one card each turn. » */
  | { kind: "opponentsDrawOne"; /** Spirit of the Labyrinth : chaque joueur, contrôleur compris. */ tous?: true }
  /** Platinum Emperion : « Your life total can't change. » (ni gain, ni perte, ni paiement de PV). */
  | { kind: "pvFiges" }
  /** Transcendence : « You don't lose the game for having 0 or less life. » (704.5a ne s'applique plus à vous). */
  | { kind: "noLoseAtZeroLife"; /** Pact Weapon : seulement tant que la source est attachée à une créature. */ attache?: true }
  /** Platinum Angel, Herald of Eternal Dawn : « You can't lose the game and your opponents can't win the game. » (104.3b, 104.2b). */
  | { kind: "gameShield"; lose?: boolean; opponentsCantWin?: boolean; /** Abyssal Persecutor : « You can't win the game and your opponents can't lose the game. » */ persecuteur?: true }
  /** Trouble in Pairs : « If an opponent would begin an extra turn, that player skips that turn instead. » (614.10) */
  | { kind: "opponentsSkipExtraTurns" }
  /** Ugin's Nexus, Gerrard's Hourglass Pendant : « If a player would begin an extra turn, that player skips that turn instead. » */
  | { kind: "allSkipExtraTurns" }
  /** Solemnity : « Players can't get counters. » */
  | { kind: "playersNoCounters" }
  /** Solemnity : « Counters can't be put on artifacts, creatures, enchantments, or lands. » */
  | { kind: "noCountersOn"; types: string[] }
  /** Bloodletter of Aclazotz : « If an opponent would lose life during your turn, they lose twice that much life instead. » (614.1) */
  | { kind: "opponentsLoseDoubleLife" }
  /** Wyll, Blade of Frontiers, Barbarian Class : « If you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll » (614.1a). */
  | { kind: "extraDie" }
  /** Xenosquirrels, Night Shift of the Living Dead : « After you roll a die, you may remove a +1/+1 counter from ~ / pay 1 life. If you do, increase or decrease the result by 1 » (706.2a ; `des.ts`). */
  | { kind: "modifieDe"; marqueur?: string; pv?: number; uneFois?: true }
  /** Edgar, King of Figaro : « The first time you flip one or more coins each turn, those coins come up heads and you win those flips » (705.3). */
  | { kind: "piecesGagnees" }
  /** Molten Sentry : « As ~ enters, flip a coin. If the coin comes up heads, it enters as a 5/2 creature with haste. If it comes up tails, … » (614.1c, 705.2). */
  | { kind: "arriveeTiree"; pile: FormeTiree; face: FormeTiree }
  /** Krark's Thumb : « If you would flip a coin, instead flip two coins and ignore one » (614.1a ; `pile-ou-face.ts`). */
  | { kind: "extraCoin" }
  /** Captive Audience : « This enchantment enters under the control of an opponent of your choice » (614.1c, 616.1b : remplacement d'arrivée sur soi). */
  | { kind: "entersUnderOpponent" }
  /** Opposition Agent : vous contrôlez vos adversaires pendant leurs recherches ; ils exilent les cartes trouvées (jouables par vous, mana de toute couleur). */
  | { kind: "searchHijack" }
  /** Mindlock Orb, Stranglehold : « Players / Your opponents can't search libraries. » */
  | { kind: "cantSearch"; who: "all" | "opponents" }
  /** Ashiok, Dream Render : « Spells and abilities your opponents control can't cause their controller to search their library. » */
  | { kind: "cantSearchCaused" }
  /** Twinning Staff : « If you would copy a spell one or more times, instead copy it that many times plus an additional time. » (614.1a) */
  | { kind: "copieEnPlus" }
  /** Aven Mindcensor : « If an opponent would search a library, that player searches the top four cards of that library instead » (701.23f). */
  | { kind: "searchOnlyTop"; count: number }
  /**
   * « This creature can't block. », « ~ can't attack or block » (appliqué par le combat). `unless` : Bast, « ~ can't
   * attack or block unless you control three or more creatures ». Sans `attack` ni `block` : une phrase sans effet
   * (« This effect reduces only the amount of colored mana you pay »).
   */
  | { kind: "combatDuty"; duty: typeof ALL_MUST_BLOCK | typeof MUST_BE_BLOCKED | typeof MUST_BE_BLOCKED_BY_ONE | typeof BLOCKS_EACH_COMBAT | typeof ATTACKS_EACH_COMBAT }
  /**
   * Defiler of Faith : « As an additional cost to cast white permanent spells, you may pay 2 life. Those spells cost {W} less to cast if you paid life this way.
   * This effect reduces only the amount of white mana you pay. » (601.2b, 601.2f) : coût supplémentaire facultatif de PV, réduction de mana coloré seulement.
   */
  | { kind: "optionalLifeCost"; color: string; life: number }
  /**
   * Chorus of the Conclave : « As an additional cost to cast creature spells, you may pay any amount of mana. If you do, that creature enters with that many
   * additional +1/+1 counters on it. » (601.2b, 614.12).
   */
  | { kind: "manaEnPlusCreature" }
  /** Khârn the Betrayer : « If damage would be dealt to ~, prevent that damage and an opponent of your choice gains control of it. » */
  | { kind: "preventSelfGiveControl" }
  /** Khârn the Betrayer : « ~ attacks or blocks each combat if able » (508.1d et 509.1c). */
  | { kind: "attacksOrBlocks" }
  | {
      kind: "restriction";
      attack?: boolean;
      block?: boolean;
      unless?: { count: CountSpec; min: number };
      /** Déchaîner (702.98) : « as long as it has a +1/+1 counter on it ». */
      whileCounter?: string;
      /** Steelclad Serpent : « ~ can't attack unless you control another artifact » (permis seulement si la condition est remplie). */
      unlessCond?: StaticCondition;
      /** Veteran Brawlers : « ~ can't block if you control an untapped land » (interdit seulement si la condition est remplie). */
      ifCond?: StaticCondition;
      /** Mogg Toady : « can't attack unless you control more creatures than defending player » (blocage : « attacking player »). */
      unlessMoreCreatures?: boolean;
    }
  /** Toxique N (702.164) : marqueurs poison en plus pour un joueur blessé au combat. */
  | { kind: "toxic"; n: number }
  /** 722.3a : « This creature enters prepared. » (Adventurous Eater) : il arrive avec la désignation « préparé » (copie du sort préparé en exil, 722.3c). */
  | { kind: "entersPrepared" }
  /** 103.6, Chancellor of the Annex : « You may reveal this card from your opening hand. If you do, when each opponent casts their first spell of the game, counter that spell unless that player pays {1}. » */
  | { kind: "openingHandReveal"; unlessMana: string }
  /** Chancellor of the Forge, Devourer of Destiny (103.6) : « If you do, at the beginning of the first / your first upkeep, … ». */
  | { kind: "openingHandUpkeep"; corps: string; tien?: true }
  /** 103.6a, Leyline of Sanctity : « If this card is in your opening hand, you may begin the game with it on the battlefield. » */
  | { kind: "openingHandBattlefield"; /** Gemstone Caverns : « and you're not the starting player ». */ notStarting?: boolean; /** « with a luck counter on it ». */ counter?: string; /** « If you do, exile a card from your hand. » */ exileFromHand?: boolean }
  /**
   * « ~ can't be blocked. » ; `by` : seulement par certaines créatures (« can't be blocked by creatures with power 2
   * or less »).
   */
  /** Spider-Woman : « Artifacts and creatures your opponents control enter tapped » (l'un ou l'autre des filtres). */
  | { kind: "othersEnterTapped"; filters: PermFilter[]; /** Archelos : « As long as ~ is tapped, … ». */ when?: StaticCondition }
  /** Oath of Gideon : « Each planeswalker you control enters with an additional loyalty counter on it » (614.1c, `others` : « Each other … »). */
  /** Shadow the Hedgehog : « Each spell you cast has split second if mana from an artifact was spent to cast it » (702.61a ; `origin` : la sorte de source dont le mana a payé le sort). */
  | { kind: "spellsHaveSplitSecond"; origin: ManaOrigin }
  /** « As ~ enters, … », « it becomes day as ~ enters » (614.12) : fait par `en-arrivant.ts`. */
  | { kind: "enArrivant"; action: import("./lecteurs/arrivee-statique.js").ActionEnArrivant }
  /** Horizon Explorer, Gond Gate : « Lands you control enter untapped » (614.1d). */
  | { kind: "othersEnterUntapped"; filter: PermFilter; when?: StaticCondition }
  /** Hundred-Battle Veteran, Undead Sprinter : « You may cast this card from your graveyard [if …]. If you do, it enters with … » (601.3b). */
  /** « You may cast this card from your graveyard / from exile … » : `zones` (le cimetière si absent), `extra` (« by exiling four other cards … in addition »), `mana` (« by paying {3}{R} … rather than »), `plusCher` (« if you pay {1} more to cast it for each … »). */
  | { kind: "lancableDuCimetiere"; si?: StaticCondition; zones?: ("graveyard" | "exile")[]; extra?: AdditionalCost[]; mana?: string; plusCher?: CountSpec }
  /** Permission de jouer hors de la main (`lecteurs/permissions-de-jouer.ts`) : `terrains` / `sorts` : une de ces sortes (absent : aucun). */
  | {
      kind: "permissionDeJouer";
      zone: "dessus" | "cimetiere" | "exilAvec";
      terrains?: SortPermis[];
      sorts?: SortPermis[];
      quand?: "tonTour" | "unParTour" | "unParTonTour";
      /** Ian Malcolm : « during each player's turn, that player may … ». */
      chacun?: true;
      /** Kagha, Banon : cartes arrivées au cimetière ce tour. */
      arrivee?: "bibliotheque" | "pasDuChamp" | /** Eye of Duskmantle : mises au cimetière en surveillant ce tour. */ "surveillee";
      /** Eye of Duskmantle : « you pay life equal to its mana value rather than paying its mana cost » (118.9). */
      vie?: true;
      /** Coram : « cards in graveyards », celles de tous les joueurs. */
      tousLesCimetieres?: true;
      /** Coram : « a land and a spell » : un usage du tour pour chacun. */
      parSorte?: true;
      /** « cards you own / they don't own exiled with ~ ». */
      possede?: "toi" | "autre";
      /** Shared Fate : « cards they exiled with ~ » : seulement celles que ce joueur a exilées, même face cachée. */
      parExileur?: true;
      when?: StaticCondition;
      extra?: AdditionalCost[];
      /** Falco Spara, Dawnhand Dissident : marqueurs retirés parmi ses créatures. */
      marqueurs?: number;
      exileSpell?: true;
      avec?: AvecPermission;
      toutMana?: "type" | "couleur";
      /** Share the Spoils : « When they do, exile the top card of their library. » */
      puisExiler?: true;
      /** Maralen : exilée ce tour, et le coût de mana remplacé (« without paying its mana cost »). */
      exileeCeTour?: true;
      mana?: string;
      /** Cemetery Illuminator. */
      partageTypeExile?: true;
    }
  | { kind: "othersEnterWithCounters"; /** Twins of Discord : « has bloodthirst 2 » (702.54a) : seulement si un adversaire du contrôleur de l'arrivant a été blessé ce tour. */ soifDeSang?: true; /** Ce que doit être l'arrivant, en plus du filtre : sa valeur de mana (Thunderous Velocipede), une Aventure (Mysterious Pathlighter), pas lancé depuis la main du contrôleur (Venser). */ arrivant?: { minValeur?: number; maxValeur?: number; aventure?: true; pasDeTaMain?: true }; /** Dearly Departed : « As long as ~ is in your graveyard, … ». */ duCimetiere?: true; /** Arlinn : « a Wolf or a Werewolf » : pas ceux que l'autre statique de la ligne compte déjà. */ sauf?: PermFilter; /** Vampire Socialite : « As long as an opponent lost life this turn, … ». */ when?: StaticCondition; filter: PermFilter; counter: string; count: number; /** Gorma : « for each creature that died under your control this turn » : `count` fois ce décompte (pour le contrôleur de la source). */ per?: CountSpec; /** Kalain, Coin of Mastery : `count` fois le mana de cette sorte de source dépensé pour lancer le permanent qui arrive. */ originSpent?: ManaOrigin }
  /** Susan Foreman : « If you would planeswalk, instead look at the top two cards of your planar deck, put one on the bottom of your planar deck and the other on top, then planeswalk. » (901.8 / 614). */
  | { kind: "planeswalkLook"; count: number }
  /** Displaced Dinosaurs : « As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition to its other types. » (614.12, effet sans fin). */
  | { kind: "othersEnterAs"; filter: PermFilter; /** Absentes : seulement les types de créature en plus (Master Biomancer). */ power?: number; toughness?: number; subtypes: string[] }
  | {
      kind: "cantBeBlocked";
      by?: { stat: "power" | "toughness"; cmp: "le" | "ge"; n: number } | { stat: "power"; cmp: "gtSelf" | "ltSelf" } | { match: BlockerMatch; except?: boolean };
      /** Dream Prowler, June : « as long as … » (la capacité ne joue que si la condition est remplie). */
      when?: StaticCondition;
      /** Bouncing Beebles : « as long as defending player controls an artifact » (le joueur défenseur contrôle un tel permanent). */
      defenderControls?: PermFilter;
      /** Ayesha Tanaka : au moins N de ces permanents (par défaut, un). */
      defenderMin?: number;
      /** Nightkin Ambusher : « as long as defending player has a rad counter » (le joueur défenseur a au moins un marqueur de ce genre). */
      defenderCounter?: string;
      /** Hooded Horror : « as long as defending player controls the most creatures or is tied for the most ». */
      defenderMostCreatures?: boolean;
      /** Graxiplon : « unless defending player controls three or more creatures that share a creature type » : le nombre à atteindre. */
      unlessDefenderShares?: number;
    }
  /**
   * « ~ can't block creatures with power 4 or greater », « ~ can't block Humans », « Cowards can't block Warriors » (509.1b) :
   * le bloqueur ne peut pas bloquer l'attaquant décrit. `subject` : d'autres créatures que la source (« Cowards »).
   */
  | { kind: "cantBlockMatch"; match?: BlockerMatch; power?: { cmp: "ge" | "le" | "gtSelf"; n: number }; subject?: PermFilter; /** Heat Wave : « Blue creatures can't block creatures you control » (seulement les attaquants du contrôleur de la source). */ yours?: boolean }
  /** Grand Melee, Angler Turtle : « All creatures attack each combat if able. », « Creatures your opponents control attack each combat if able. » */
  | { kind: "groupDuty"; duty: typeof BLOCKS_EACH_COMBAT | typeof ATTACKS_EACH_COMBAT; filter: PermFilter; /** Kardur, Doomscourge : « … and attack a player other than you if able » : comme une créature provoquée par le contrôleur de la source (701.15). */ goad?: boolean }
  /**
   * Bedlam, Kulrath Knight, Midnight Pathlighter : « Creatures can't block », « Creatures you control can't be blocked except by legendary creatures » :
   * des restrictions de combat (`restrictions-combat.ts`, CANT_ATTACK, CANT_BLOCK…) sur les créatures de l'un des groupes, lues au combat et non par
   * les couches (elles peuvent donc dépendre de la force : Tetsuko Umezawa). `seuil` : Ensnaring Bridge (« power greater than the number of cards in
   * your hand ») ; `contre` : seulement face à la source (Kraken of the Straits) ; `when` : tant que la condition tient (Karsus Depthguard).
   */
  | { kind: "groupRestriction"; filters: PermFilter[]; keywords: string[]; when?: StaticCondition; /** Tanglewalker : « as long as defending player controls an artifact land » (le joueur attaqué par la créature touchée). */ defenderControls?: PermFilter; seuil?: { stat: "power" | "toughness"; cmp: "gt" | "lt"; count: CountSpec }; contre?: "source"; /** Thieves' Tools : la créature équipée ou enchantée (`filters` vide), `when` lue sur elle (« as long as its power is 3 or less »). */ hote?: true }
  /** Undertow : « Creatures with islandwalk can be blocked as though they didn't have islandwalk. » (702.14c), pour tous les joueurs. */
  | { kind: "ignoreLandwalk"; walk: string }
  /** Moat : « Creatures without flying can't attack. », Evil Eye : « Non-Eye creatures you control can't attack. » */
  | { kind: "groupCantAttack"; filter: PermFilter }
  /** Loyal Pegasus : « ~ can't block alone » (509.1b : une autre créature doit aussi bloquer). */
  | { kind: "blockAlone" }
  /** Fear-like : « ~ can't be blocked except by three or more creatures » (509.1b : il faut au moins N bloqueurs). */
  | { kind: "minBlockers"; n: number; /** Tromokratis : toutes les créatures que contrôle le joueur défenseur. */ toutes?: boolean }
  /** « ~ can't be blocked by more than one creature » (509.1b) : au plus N bloqueurs. */
  /** Kemba's Legion : « can block an additional creature each combat for each Equipment attached to this creature » : N attaquants de plus par objet compté. */
  | { kind: "extraBlocks"; n: number; per: CountSpec }
  | { kind: "maxBlockers"; n: number; /** Yuan Shao : « Each creature you control can't be blocked by more than one creature » : les créatures concernées (par défaut, la source). */ subject?: PermFilter }
  /** Moat-like : « ~ can block only creatures with flying » (509.1b). */
  | { kind: "blocksOnly"; match: BlockerMatch }
  /** « ~ can't attack alone » (508.1c) : une autre créature doit aussi attaquer. */
  /** « This creature can only attack alone » (Master of Cruelties, 508.1c) : si elle attaque, aucune autre créature n'attaque. */
  | { kind: "onlyAttackAlone" }
  | { kind: "attackAlone"; /** Scarred Puma : « … unless a black or green creature also attacks » : l'une des autres attaquantes est l'une de celles-ci. */ avec?: PermFilter[]; /** Pipsqueak : « … unless he has a +1/+1 counter on him ». */ unlessCond?: StaticCondition; /** « can't attack or block alone » : vaut aussi pour le blocage. */ block?: boolean }
  /**
   * « ~ can't attack unless defending player controls an Island » / « … if defending player controls an untapped land » (508.1c) :
   * `unless` : permis seulement si le joueur défenseur contrôle un tel permanent ; sinon : interdit si c'est le cas.
   */
  | { kind: "attackDefender"; filter: PermFilter; /** « an enchantment or an enchanted permanent » : l'un ou l'autre. */ ou?: PermFilter; unless: boolean }
  /**
   * Chained Throatseeker : « ~ can't attack unless defending player is poisoned » ; Crown-Hunter Hireling : « … is the monarch » ;
   * Vantress Gargoyle : « … has seven or more cards in their graveyard » (508.1c : permis seulement si l'état du joueur défenseur tient).
   */
  | { kind: "attackDefenderState"; state: "poisoned" | "monarch" | "graveyard"; min?: number }
  /**
   * Queen Mother Ramonda : « As long as you're the monarch, creatures with power 2 or less can't attack you. »
   * (`monarch`) ; Champion of Lambholt : `cmp` « less than ~'s power ».
   */
  | { kind: "cantAttackYou"; /** « … or planeswalkers you control ». */ planeswalkers?: true; /** Elephant Grass : « Black creatures can't attack you » (seules les créatures qui correspondent). */ filter?: PermFilter; /** `CANT_ATTACK_YOU_ANY` : toute force (« creatures can't attack you »). */ maxPower: number; monarch?: boolean; /** Bow to My Command : « Creatures the chosen player controls can't attack you or planeswalkers you control » (`chosenPlayers` de la source). */ chosenPlayer?: boolean }
  /** Port Razer : « This creature can't attack a player it has already attacked this turn. » (508.1b). */
  | { kind: "cantAttackAgain" }
  /** Rite of the Raging Storm : « Creatures named Lightning Rager can't attack you or planeswalkers you control ». */
  | { kind: "cantAttackYouNamed"; name: string }
  /** Sandwurm Convergence : « Creatures with flying can't attack you or planeswalkers you control ». */
  | { kind: "cantAttackYouWith"; keyword: string }
  /** Champion of Lambholt : « Creatures with power less than this creature's power can't block creatures you control. » */
  | { kind: "cantBlockYoursWeaker" }
  /** « Black creature spells you cast cost {1} less to cast. » */
  /**
   * `chosenType` : seulement le type choisi en arrivant (Herald's Horn, Cloud Key) ; `everyone` : les sorts de tous
   * les joueurs (Urza's Incubator) ; `colored` : réduit le mana coloré (Morophon : {W}{U}{B}{R}{G}).
   */
  /**
   * `legendary` : sorts légendaires (Kethis) ; `subtypes` : l'un de ces sous-types (« Dragon spells », « Aura and Equipment
   * spells ») ; `colorless` : sorts incolores ; `opponents` : les sorts des adversaires. Un `amount` négatif augmente le
   * coût (« Noncreature spells cost {1} more to cast »).
   */
  | {
      kind: "costReduction";
      /** Mycosynth Golem : « Artifact creature spells » : tous ces types à la fois. */
      tousTypes?: string[];
      nonlegendary?: boolean;
      /** Disruptor Flute : « Spells with the chosen name » (`chosenType` de la source). */
      nomChoisi?: true;
      /** Locket of Yesterdays : autant de fois que de cartes du nom de ce sort dans ton cimetière. */
      parNomAuCimetiere?: true;
      /** Curse of Silence : « … enchanted player casts ». */
      enchante?: true;
      /** The Ur-Dragon : vaut aussi depuis la zone de commandement ; « other » : jamais pour la source elle-même. */
      eminence?: true;
      amount: number;
      colors: string[];
      types: string[];
      notTypes: string[];
      chosenType?: boolean;
      everyone?: boolean;
      opponents?: boolean;
      colored?: string;
      /** Réduction colorée sans « This effect reduces only the amount of colored mana you pay » : réduit le générique à défaut (118.7b). */
      coloredToGeneric?: boolean;
      anyColor?: boolean;
      perCounter?: string;
      /** Hamza, Magnus the Red, Mizzix : « {1} less to cast for each … » ; Ezzaroot Channeler : « {X} less to cast, where X is … » (décompte du contrôleur de la source). */
      per?: CountSpec;
      /** Rakdos, Lord of Riots : « {1} less for each 1 life your opponents have lost this turn » (total des PV perdus ce tour par les adversaires du contrôleur). */
      perOpponentLifeLost?: boolean;
      legendary?: boolean;
      subtypes?: string[];
      colorless?: boolean;
      /** It That Heralds the End : « … spells you cast with mana value 7 or greater cost {1} less » (X compris, 202.3e). */
      minManaValue?: number;
      /** Goreclaw : « Creature spells you cast with power 4 or greater cost {2} less to cast » (force du sort de créature). */
      minPower?: number;
      /** « The first artifact spell you cast each turn costs {1} less » (Artificer Class) : seulement tant que le joueur n'a lancé aucun sort de ce genre ce tour. */
      firstEachTurn?: boolean;
      /** Damping Sphere : « for each other spell that player has cast this turn ». */
      parSortLance?: true;
      /** Dualcast : « The second spell you cast each turn costs {2} less to cast » (2 : le deuxième, 3 : le troisième). */
      nthEachTurn?: number;
      /** Zimone, Infinite Analyst : « The first spell you cast with {X} in its mana cost each turn » : seulement un sort avec {X} dans son coût de mana. */
      withX?: boolean;
      /** « Spells you cast from your graveyard » / « from anywhere other than your hand » : zone d'origine du sort. */
      fromZone?: "graveyard" | "notHand" | "exile" | "graveyardOrExile";
      /** Gonti, Canny Acquisitor : « Spells you cast but don't own » : le lanceur n'est pas le propriétaire de la carte. */
      notOwned?: boolean;
      /** « During your turn, … » / « During turns other than yours, … ». */
      turn?: "yours" | "others";
      /** « Creature spells with flying you cast » : mot-clé du sort. */
      keyword?: string;
      /** Kasmina, Enigmatic Mentor : « Spells your opponents cast that target a creature or planeswalker you control » : le sort doit viser un permanent de ces types contrôlé par le contrôleur de la source. */
      targetsYours?: string[];
      /** Pursued Whale, Elderwood Scion : « spells … that target this creature » : le sort doit viser la source. */
      targetsSource?: boolean;
      /** Strong Back : le sort doit viser le permanent enchanté par la source. */
      targetsHost?: true;
      /** Gran-Gran, Racers' Scoreboard, Centaur Omenreader : « … cost {1} less to cast as long as … » : la condition, lue du côté de la source. */
      when?: StaticCondition;
      /** Dream Chisel : « Face-down creature spells you cast » : seulement un sort lancé face cachée (702.37c). */
      faceDown?: boolean;
      /** Urza's Filter : « Multicolored spells » : un sort d'au moins deux couleurs. */
      multicolored?: boolean;
      /** Les Leech de Planar Chaos : « Black spells you cast cost {B} more to cast » : mana coloré en plus (601.2f), en plus du générique (`amount`). */
      extraColored?: string;
      /** Terror of the Peaks : « Spells your opponents cast that target this creature cost an additional 3 life to cast » : PV payés en plus du coût (601.2f). */
      extraLife?: number;
      /** Mistform Warchief : « Creature spells you cast that share a creature type with this creature » : un type de créature en commun avec la source. */
      sharesTypeWithSource?: boolean;
      /** Semblance Anvil : « … that share a card type with the exiled card » (empreinte) : un type de carte en commun avec la carte exilée par la source. */
      sharesTypeWithImprint?: boolean;
      /** Killian, Ink Duelist ; Esior, Wardwing Familiar : « Spells you cast that target a creature » : une des cibles du sort correspond au filtre (vu du contrôleur de la source). */
      targetsFilter?: PermanentFilter;
      /** Jubilant Skybonder : le montant compte une fois par permanent ciblé qui passe `targetsFilter`. */
      parCible?: true;
    }
  /**
   * Le coût du sort lui-même, appliqué en le lançant : « This spell costs {1} less to cast for each creature on the
   * battlefield » (`per`), « costs {X} less to cast, where X is the greatest power among creatures you control » (`x`).
   * `amount` négatif : le sort coûte plus.
   */
  | { kind: "selfCost"; amount: number; per?: CountSpec; x?: CountSpec; /** « This spell costs {2} less to cast if a creature died this turn » : seulement si la condition est remplie (lancer le sort). */ when?: StaticCondition; /** Johann's Stopgap, Ice Out : « costs {2} less to cast if it's bargained » : seulement si un permanent est sacrifié en coût supplémentaire (702.166). */ bargained?: boolean; /** Ertai's Scorn, Khalni Hydra : « costs {U} less to cast » : réduit un mana coloré (118.7), `amount` vaut 0. */ colored?: string; /** Visions of Dominance : « costs {X} less to cast this way » (rétrospective) : seulement depuis le cimetière. */ duCimetiere?: true; /** Valiant Changeling : réduction maximale. */ plafond?: number }
  /** Strive (Hour of Need, Launch the Fleet) : « ~ costs {2}{R} more to cast for each target beyond the first » (mana ajouté au coût, une fois par cible au-delà de la première). */
  | { kind: "striveCost"; cost: string }
  /** Doc Aurlock : « Plotting cards from your hand costs {2} less » (coût générique de l'action spéciale complot, 702.170a). */
  | { kind: "plotCostReduction"; amount: number }
  /** « As ~ enters, choose a creature type » (ou un type de carte : Cloud Key). */
  /** Sower of Discord : « As ~ enters, choose two players » (`chosenPlayers` de la source). */
  /** `opponents` : parmi les adversaires seulement ; `onSet` : Bow to My Command, « As you set this scheme in motion, choose an opponent ». */
  | { kind: "choosePlayers"; count: number; opponents?: boolean; onSet?: boolean }
  | { kind: "chooseType"; what: "creature" | "card" | "color" | "option" | "name"; /** Les noms permis (« a nonland card name »). */ genre?: import("./statics-noms.js").GenreDeNom; /** Sorcerous Spyglass : « look at an opponent's hand, then choose … ». */ regarde?: true; /** `option` : « choose Mirran or Phyrexian » (Mirrodin Besieged). */ options?: string[]; /** « enters with your choice of a reach counter or a vigilance counter » (Flycatcher Giraffid) : l'option choisie est le marqueur posé en arrivant. */ counterOption?: boolean }
  /** Utopia Sprawl, Fertile Ground : le terrain enchanté produit un mana de plus (de la couleur choisie, ou au choix). */
  | { kind: "auraManaBonus"; color: "chosen" | "any" | "W" | "U" | "B" | "R" | "G"; /** Overgrowth : « an additional {G}{G} » (nombre de mana ajoutés, 1 par défaut). */ count?: number }
  /** Instill Energy : « Enchanted creature can attack as though it had haste » (elle n'a pas la célérité : ses capacités avec {T} restent soumises au mal d'invocation, règle 702.10). */
  | { kind: "attackAsHaste"; /** Frenzied Saddlebrute : toute créature, mais seulement contre les adversaires du contrôleur et leurs planeswalkers. */ contreTesAdversaires?: true }
  /** Herald's Horn : à l'entretien, la carte du dessus en main si c'est une créature du type choisi. */
  | { kind: "heraldsHorn" }
  /**
   * « Equipped creature has haste and shroud. », « Enchanted creature gets +2/+2. »
   * `perCount` : le bonus est multiplié par ce nombre (« gets +1/+1 for each artifact you control »).
   */
  | { kind: "attached"; /** Spreading Seas : « is an Island » : ces types de terrain remplacent les siens, il perd les capacités de son texte (305.7) ; « loses all land types and abilities » : liste vide ; `choisi` : le type choisi en arrivant. */ terrains?: string[] | "choisi"; /** Song of the Dryads, One with the Stars : ces types de carte remplacent les siens ; ses sous-types qui n'y correspondent pas disparaissent, ses supertypes restent (205.1a, 205.1b). */ remplaceTypes?: string[]; /** Shimmerwilds Growth : « is the chosen color » (couche 5). */ couleurChoisie?: true; /** Runed Stalactite : « is every creature type ». */ everyCreatureType?: boolean; /** Psychic Paper : le nom et le type de créature de l'hôte sont ceux choisis (`chosenNameType` de l'Équipement). */ chosenNameType?: boolean; keywords: string[]; power: number; toughness: number; /** Cursed Role : « Enchanted creature has base power and toughness 1/1 » (couche 7b). */ basePT?: { power: number; toughness: number }; /** Aettir and Priwen : « has base power and toughness X/X, where X is your life total » : recompté sans cesse (couche 7b). */ basePTCompte?: CountSpec; /** Tezzeret's Touch : types de carte ajoutés (« is a creature … in addition to its other types », couche 4). */ addCardTypes?: string[]; /** Stasis Field : « … and loses all other abilities » (couche 6, avant les capacités données). */ loseAll?: boolean; perCount?: CountSpec; /** Raven Wings : types de créature ajoutés (« is a Bird in addition to its other types »). */ addTypes?: string[]; /** De-evolve : « is a Salamander » : `addTypes` remplace ses types de créature (205.1a). */ remplaceTypesCreature?: true; /** Born to Drive : seulement tant que le permanent enchanté est une créature. */ ifCreature?: boolean; /** Combat Research : « As long as enchanted creature is legendary, … » (supertype ou sous-type de l'hôte). */ ifHost?: { supertype?: string; subtype?: string; /** Ace's Baseball Bat : « As long as equipped creature is attacking, … ». */ attacking?: boolean; /** Javelin of Lightning : « During your turn, equipped creature … » (tour du contrôleur de la source). */ yourTurn?: boolean; /** « as long as it's black », « … an enchantment ». */ color?: string; type?: string; /** Caduceus, Abzan Runemark : « as long as you … » : un état de la partie, vu du contrôleur de la source. */ cond?: StaticCondition; /** « Otherwise, … » : la condition niée. */ not?: boolean; /** « as long as it's a Human or an Angel », « … untapped » (`statics-tant-que.ts`) : l'hôte, dans l'état des couches précédentes, correspond à l'un des filtres de chaque groupe. */ filtres?: { filtres: PermFilter[]; not?: true }[]; /** « as long as its controller controls another creature », « … two or more Equipment are attached to it » : une condition vue de l'hôte. */ condHote?: StaticCondition }; /** Rune of Might : « it has "Equipped creature gets +1/+1 …" » : l'effet va à la créature équipée par l'Équipement enchanté. */ viaEquipement?: true; /** « This effect doesn't remove this Aura » (`self`) / « … doesn't remove Auras » (`auras`), 702.16n. */ keepsAttached?: "self" | "auras"; /** Starforged Sword : « … and loses flying » (couche 6). */ lose?: string[]; /** Ghostly Touch, Squirrel Nest : capacités données entre guillemets, en texte (couche 6). */ grantText?: string[] } & StatiqueEnPlus
  /**
   * Seigneurs : « Creatures you control get +1/+1. », « Other Zombies you control have vigilance. »,
   * « Legendary creatures you control get +X/+X, where X is… » (Jodah). Le bonus s'applique aux
   * permanents qui correspondent à l'un des `filters` ; `player` : mots-clés donnés au contrôleur
   * (Shalai : « You, planeswalkers you control, and other creatures you control have hexproof. »).
   */
  | { kind: "anthem"; /** Dancer's Chakrams : capacité donnée à l'hôte : ses filtres se lisent depuis lui (« you », « other »). */ parHote?: true; /** Wonder : « As long as this card is in your graveyard and … » (ne fonctionne que depuis le cimetière de son propriétaire). */ fromGraveyard?: boolean; filters: PermFilter[]; keywords: string[]; power: number; toughness: number; perCount?: CountSpec; player?: string[]; /** Matt Murdock (ward), Danny Pink (capacité déclenchée donnée) : capacités données, en texte (couche 6). */ grantText?: string[]; /** Kasmina, Enigma Sage : « has the loyalty abilities of ~ » : les capacités de loyauté de la source sont données (couche 6). */ loyautesDeSource?: true; condition?: { count: CountSpec; min: number }; /** « as long as … » autre qu'un nombre de permanents. */ when?: StaticCondition; /** Don Andres, the Renegade : « …, and is a Pirate in addition to its other types » (couche 4). */ addTypes?: string[] } & StatiqueEnPlus & { /** « The same is true for creature spells you control » (`permanent` : « permanent spells »). */ sortsAussi?: "creature" | "permanent" }
  /** Krosan Beast, Mire Kavu : « ~ gets +7/+7 as long as there are seven or more cards in your graveyard », « ~ has first strike as long as it's attacking ». */
  /** Inquisitive Glimmer : « Unlock costs you pay cost {1} less. » (709.5e, réduction du générique). */
  | { kind: "unlockReduction"; amount: number }
  /** Fear of Sleep Paralysis : « Stun counters can't be removed from permanents your opponents control. » */
  | { kind: "countersLocked"; counter: string; whose: "opponents" | "you" | "all" }
  | { kind: "conditionalSelf"; /** « as long as it's a Wall », « … modified » : la source, dans l'état des couches précédentes, correspond à l'un des filtres de chaque groupe. */ siSoi?: { filtres: PermFilter[]; not?: true }[]; /** Sardian Cliffstomper : « gets +X/+0, where X is … ». */ perCount?: CountSpec; /** Snowmelt Stag, Doc Ock : « has base power and toughness 5/2 » (couche 7b). */ basePT?: { power: number; toughness: number }; /** Undercover Skrull : « is all creature types ». */ everyCreatureType?: boolean; condition: StaticCondition; power: number; toughness: number; keywords: string[]; /** Seuil : « As long as there are seven or more cards in your graveyard, this creature has "When this creature enters, …" » : capacités données entre guillemets (couche 6). */ grantText?: string[]; /** Possessed Aven : « As long as there are seven or more cards in your graveyard, this creature gets +1/+1, is black, and has … » (couche 5 : devient de cette couleur). */ colors?: string[]; /** Theros : « As long as your devotion … is less than five, ~ isn't a creature. » (couche 4). */ notCreature?: boolean; /** Arixmethes : « As long as ~ has a slumber counter on it, it's a land. » (couche 4 : un terrain, plus une créature). */ asLand?: boolean; /** Skyknight Squire : « …, it has flying and is a Knight in addition to its other types » (couche 4 : types de créature en plus). */ addTypes?: string[]; /** « he's a 3/4 Ninja creature » (sans « in addition », 205.1a) : les types de carte et les sous-types sont remplacés (couche 4) ; les marqueurs restent. */ setTypes?: { types: string[]; subtypes: string[]; /** Goddric : « is a Dragon » : seuls les types de créature changent (205.1a). */ typesDeCreature?: true } } & StatiqueEnPlus
  /** Kotori : « Vehicles you control have crew 2 » (le Véhicule garde le meilleur de ses coûts d'équipage). */
  /**
   * Modifie le coût des capacités activées (601.2f) : Heartstone « Activated abilities of creatures cost {1} less to activate », Suppression Field « … cost {2} more … unless they're mana abilities »,
   * Fluctuator « Cycling abilities you activate cost {2} less », Eidolon of Obstruction « Loyalty abilities of planeswalkers your opponents control cost {1} more », Baru-like « {X} less, where X is … ».
   * `keyword` : seulement ce genre de capacité ; `activator` : qui l'active (tous par défaut) ; `source` : le permanent (ou la carte du cimetière) qui la porte ;
   * `minOne` : « This effect can't reduce the mana in that cost to less than one mana » ; une capacité de mana n'est jamais touchée.
   */
  /** Diligent Farmhand : « effects from spells named X count it as a card named X » (dans un cimetière). */
  | { kind: "compteeCommeNommee"; named: string }
  | { kind: "abilityCostMod"; amount: number; /** Professor Hojo : seulement la première capacité du tour activée par ce joueur qui cible une créature qu'il contrôle. */ premiereSurMaCreature?: true; /** « of sources with the chosen name ». */ nomChoisi?: true; more?: boolean; keyword?: "equip" | "boast" | "cycling" | "ninjutsu" | "powerUp" | "exhaust" | "loyalty"; activator?: "you" | "opponents"; source?: PermFilter; sourceZone?: "graveyard"; enchanted?: boolean; per?: CountSpec; minOne?: boolean; turn?: "yours"; when?: StaticCondition; /** « Equip abilities you activate that target this creature » (Dwarven Mauler), « … that target enchanted creature », « … that target a Merfolk you control » (Kopala) : une cible de la capacité doit correspondre. */ targeting?: { filter?: PermanentFilter; source?: boolean; enchanted?: boolean } }
  /** Tezzeret : « The first activated ability of an artifact you activate each turn costs {2} less to activate. » */
  | { kind: "abilityCostReduction"; type: string; amount: number; /** Forensic Gadgeteer : « Activated abilities of artifacts you control cost {1} less to activate. This effect can't reduce the mana in that cost to less than one mana. » : chaque activation, jamais sous un mana. */ each?: boolean }
  /**
   * Coûts et moment de l'équipement (702.6) : Fighter Class « Equip abilities you activate cost {2} less » (`reduce`), Bruenor Battlehammer / Forge Anew
   * « you may pay {0} rather than pay the equip cost of the first equip ability you activate » (`firstFree`, `yourTurnOnly`), Forge Anew « During your turn,
   * you may activate equip abilities any time you could cast an instant » (`instant`).
   */
  | { kind: "equipCost"; when?: StaticCondition; reduce?: number; firstFree?: boolean; yourTurnOnly?: boolean; instant?: boolean; /** Leonin Shikari : `instant` vaut aussi hors de ton tour. */ anyTurn?: true }
  /** « Improvise » : les artefacts engagés paient {1} chacun en lançant ce sort. */
  | { kind: "improvise" }
  | { kind: "grantCrew"; filter: PermFilter; crew: number }
  /** Jeton Pilote : « This token crews Vehicles as though its power were 2 greater ». */
  | { kind: "crewBonus"; amount: number; /** « saddles Mounts and crews Vehicles » : le bonus vaut aussi pour seller (702.171a). */ saddle?: boolean }
  /** « ~'s power and toughness are each equal to the number of cards in your hand. » */
  /** `only` : seulement la force (Dragon Man : « ~'s power is equal to … »), sinon force et endurance. */
  | { kind: "ptEquals"; count: CountSpec; /** « ~'s power is equal to … » (Sharpshooter Elf), « ~'s toughness is equal to … » (Treefolk Seedlings) : l'autre est imprimée. */ only?: "power" | "toughness"; /** Pyrogoyf : « … and its toughness is equal to that number plus 1 » (la force vaut le décompte, l'endurance le décompte + N). */ toughnessPlus?: number }
  /** Faeburrow Elder, Sisay : « ~ gets +1/+1 for each color among (other legendary) permanents you control ». */
  | { kind: "selfPump"; power: number; toughness: number; count: CountSpec }
  /** Yarok (`entering`), Twinflame Travelers (`subtype`) : les capacités déclenchées se déclenchent une fois de plus. */
  /** Torpor Orb, Doorkeeper Thrull, Elesh Norn (`adversaires` : seulement les capacités de leurs permanents), Hushbringer (`morts`) : ces arrivées ne font rien se déclencher (`types` vide : tout permanent). */
  | { kind: "declencheursMuets"; types: string[]; morts?: true; adversaires?: true }
  | { kind: "triggerDoubler"; /** Veyran, Krang, Dr. Beverly Crusher, Wulfgar : ce qui fait se déclencher la capacité. */ evenement?: "ephemereOuRituel" | "pioche" | "gainDeVie" | "taCreatureAttaque" | /** Panoptic Projektor. */ "retourne"; /** Wayta : « a creature you control being dealt damage ». */ taCreatureBlessee?: true; /** Gandalf the White : l'arrivée ou le départ d'un tel permanent. */ entreOuPart?: PermFilter[]; /** Delney, Splinter, Sanctum of All : la source correspond à l'un de ces filtres. */ source?: PermFilter[]; /** Wizard's Staff : « a triggered ability of equipped creature ». */ hote?: true; /** Cloud, Midgar Mercenary : « a triggered ability of ~ or an Equipment attached to it ». */ soiEtEquipements?: true; /** Bifur : « As long as you have an enduring story, … ». */ when?: StaticCondition; /** Hama Pashar : les capacités de salle des donjons de son contrôleur (309.4c). */ roomAbilities?: boolean; /** Roaming Throne : « another creature you control of the chosen type » (type choisi en arrivant, `chosenType`). */ chosenCreatureType?: boolean; entering?: boolean; /** Panharmonicon : seuls les permanents de ces types qui arrivent comptent (« an artifact or creature entering »). */ enteringTypes?: string[]; /** Traveling Chocobo : « a land or Bird you control entering ». */ enteringYours?: boolean; subtype?: string; /** Harmonic Prodigy : « a Shaman or another Wizard » ; `other` exclut le permanent lui-même. */ subtypes?: { subtype: string; other: boolean }[]; legendaryCreature?: boolean; /** Felix Five-Boots : « a creature you control dealing combat damage to a player causes … to trigger ». */ combatDamageToPlayer?: boolean; /** Echoes of Eternity : la source est un sort incolore ou un autre permanent incolore de son contrôleur. */ colorlessSpellOrOther?: boolean; /** Teysa Karlov : « a creature dying causes a triggered ability of a permanent you control to trigger ». */ dying?: boolean; /** Isshin : « a creature attacking causes a triggered ability of a permanent you control to trigger » (n'importe quel attaquant ; déclarations d'attaque seulement). */ attacking?: boolean; /** Windcrag Siege : seulement si cette option a été choisie en arrivant (`chosenType`). */ onlyChosen?: string }
  /** Hooded Hydra, Crowd-Control Warden, Gift of Doom : « As ~ is turned face up, … » (`en-se-retournant.ts`). */
  /** Clara Oswald : « If ~ is your commander, choose a color before the game begins. ~ is the chosen color. » (`couleur-du-commandant.ts`). */
  | { kind: "couleurDuCommandant" }
  /** 702.158 : « Space sculptor » (Space Beleren). */
  | { kind: "sculpteurDEspace" }
  /** K'rrik : « For each {B} in a cost, you may pay 2 life rather than pay that mana » (`noir-en-vie.ts`). */
  | { kind: "noirEnVie" }
  | { kind: "enSeRetournant"; marqueurs?: { sorte: string; n: number; par?: CountSpec }; attacher?: true }
  /** « Players have no maximum hand size. » */
  | { kind: "noMaxHandSizeAll" }
  /** « This Vehicle enters with X +1/+1 counters on it » : `count` est un nombre ou « X » (la valeur payée). */
  | { kind: "entersWithCounters"; /** Neverwinter Hydra : le total de X dés à ce nombre de faces (`count: "X"`). */ des?: number; /** Freestrider Commando : la condition `manaSpent` tient aussi si le permanent n'a pas été lancé. */ ouPasLance?: true; /** Ben Reilly : « If ~ was cast using web-slinging » : ce coût alternatif a été payé. */ ifCastAlt?: "sneak" | "mayhem" | "freerunning" | "web-slinging"; /** Adamant : « If at least three red mana was spent to cast this spell, this creature enters with … » (601.2h). */ manaSpent?: ManaSpentCond; /** « enters tapped with three stun counters » (Sleep-Cursed Faerie) : le permanent arrive aussi engagé. */ tapped?: boolean; /** Plusieurs kickers (702.33b, Anavolver) : « If ~ was kicked with its {1}{U} kicker, … » (avec `condition: "kicked"`). */ kickedWith?: string; /** « … and with flying » : mots-clés qu'il a en arrivant, tant qu'il reste sur le champ de bataille. */ keywords?: string[]; /** « … and with "Pay 3 life: Regenerate this creature." » : capacités citées qu'il a en arrivant. */ abilities?: string[]; /** Apocalypse Hydra : « If X is 5 or more ». */ xAuMoins?: number; /** Vodalian Mindsinger : « two +1/+1 counters on it for each time it was kicked » : marqueurs par paiement (`count: "kicks"`). */ each?: number; /** `sunburst` : marqueurs +1/+1 si le permanent arrive en tant que créature, sinon marqueurs charge (702.44a). */ counter: string; /** `colorsSpent` : un par couleur de mana dépensée pour le lancer (sunburst 702.44, converge). */ count: number | "X" | "kicks" | /** Ancient Imperiosaur : par créature qui a convoqué le sort. */ "convoques" | /** Murktide Regent : par carte d'éphémère ou de rituel exilée par la fouille. */ "fouillees" | "colorsSpent" | "returnedMv"; /** Raid : « … if you attacked this turn » (condition lue à l'arrivée, 614.1c). */ when?: StaticCondition; /** « for each creature card in your graveyard » (Golgari Grave-Troll) : `count` × ce décompte, lu au moment où le permanent arrive (614.1c). */ per?: CountSpec; /** `kicked` : « If ~ was kicked, it enters with… » ; `revolt` : « Revolt — … if a permanent left the battlefield under your control this turn ». */ condition?: "kicked" | "extraPaid" | "revolt" | "bloodthirst" | "escaped" | "chosen" | "riot" | "castFromHand" | /** Epochrasite : « if you didn't cast it from your hand ». */ "pasDeLaMain" | /** Polukranos : la phrase remplacée par « It escapes with … instead ». */ "pasEchappe" | /** « You may cast this card from your graveyard. If you do, it enters with … ». */ "lanceDuCimetiere" }
  /** Underworld Breach : « Each nonland card in your graveyard has escape » (`count` : cartes à exiler en plus du coût). */
  /** Underworld Breach (« nonland »), The Master of Keys (« enchantment ») : `type` = le type des cartes du cimetière concernées. */
  | { kind: "grantEscape"; count: number; type: string }
  /**
   * Coût alternatif donné par un permanent (118.9) : Omniscience (« cast spells from your hand without paying their mana costs »),
   * One with the Multiverse (« Once during each of your turns, … from your hand or the top of your library without paying its mana cost »),
   * Demon of Fate's Design (« Once during each of your turns, … an enchantment spell by paying life equal to its mana value »).
   */
  | { kind: "castAltGrant"; /** `mana` : Fist of Suns, Jodah (« pay {W}{U}{B}{R}{G} rather than pay the mana cost ») ; `energy` : Nissa, Worldsoul Speaker. */ cost: "free" | "lifeForMv" | "mana" | "energy"; /** Le mana du coût `mana` ; absent : du générique égal à la valeur de mana du sort (Kentaro). */ mana?: string; /** Le nombre de {E} du coût `energy`. */ energy?: number; zones: ("hand" | "top" | "exile")[] | "any"; spellTypes?: string[]; /** Rooftop Storm : « Zombie creature spells you cast » (sous-type du sort). */ spellSubtype?: string; /** Zaffai, Vision, Omnipresence, Aluren : une de ces sortes. */ sorts?: SortPermis[]; /** Aluren : « any player may cast … ». */ chacun?: true; /** Aluren : « and as though they had flash » (seulement à ce coût). */ flash?: true; oncePerTurn?: boolean; /** « Once each turn » (As Foretold) : aussi pendant le tour des autres. */ anyTurn?: boolean; /** « with mana value X or less, where X is the number of time counters on ~ ». */ maxMvCounters?: string; /** Darksteel Monolith : « … for a colorless spell you cast from your hand » (le sort n'a aucune couleur). */ colorless?: boolean }
  /**
   * « You may pay {0} rather than pay the <mot-clé> cost … » (118.9) : Gavi (`premier` : la première carte recyclée chaque tour), New Perspectives (`when`),
   * Advancing the Spirit (`premier`, `tonTour`), Thick-Skinned Goblin (écho). Demandé au joueur au moment de payer (`coutZeroPermis`).
   */
  | { kind: "coutZero"; motCle: "cycling" | "powerUp" | "echo"; premier?: true; tonTour?: true; when?: StaticCondition }
  /** Barbara Wright : « Sagas you control have read ahead. » (702.155 : le chapitre de départ est choisi en lançant la Saga). */
  | { kind: "sagasReadAhead" }
  /** Jo Grant : « Each historic card in your hand has cycling {2}{W}. » : capacité donnée aux cartes de la main du contrôleur (`handGrantedAbilities`). */
  | { kind: "handGrant"; text: string; historic?: boolean; types?: string[] }
  /** Young Deathclaws : « Each creature card in your graveyard has scavenge. The scavenge cost is equal to its mana cost. » (702.97 : capacité donnée aux cartes du cimetière du contrôleur). */
  | { kind: "graveyardScavenge"; types: string[] }
  /** Sliver Gravemother : « Each Sliver creature card in your graveyard has encore {X}, where X is its mana value. » (702.141). */
  /** Wire Surgeons : « Each artifact creature card in your graveyard has encore » (`artefact`, au coût de mana de la carte). */
  | { kind: "graveyardEncore"; subtype?: string; artefact?: boolean }
  /** Solemn Doomguide : exhumation (702.84) donnée aux cartes de créature du cimetière de ces types. */
  | { kind: "graveyardUnearth"; cost: string; subtypes: string[] }
  /** Falkenrath Gorger : folie (702.35) donnée aux cartes de créature de ce type qui ne sont pas sur le champ de bataille (coût : leur coût de mana). */
  | { kind: "madnessGrant"; subtype: string }
  /** Lier, Disciple of the Drowned : « Each instant and sorcery card in your graveyard has flashback. The flashback cost is equal to that card's mana cost. » ;
   *  Return the Past : « During your turn, … » (`yourTurn`). Rétrospective (702.34a) donnée aux cartes du cimetière du contrôleur (`grantedFlashbackCost`). */
  | { kind: "graveyardFlashback"; types: string[]; yourTurn?: boolean }
  /** Six : « During your turn, nonland permanent cards in your graveyard have retrace » (702.81). */
  | { kind: "graveyardRetrace"; what: "nonland permanent" | "permanent" | "nonland" | "sousTypes"; /** Deeproot Historian : « Merfolk and Druid cards ». */ sousTypes?: string[]; yourTurn?: boolean }
  /** Aminatou, Veil Piercer : « Each enchantment card in your hand has miracle. Its miracle cost is equal to its mana cost reduced by {4}. » */
  | { kind: "grantMiracle"; type: string; reduce: number; /** Molecule Man : « have miracle {0} ». */ mana?: string }
  /** Ezio Auditore : « Assassin spells you cast have freerunning {B}{B} » ; Green Goblin : « Each nonland card in your graveyard has mayhem » (`cost` absent : son coût de mana). Lu par `altKeywordCosts`. */
  | { kind: "grantAltKeyword"; keyword: "sneak" | "mayhem" | "freerunning" | "web-slinging"; cost?: string; type?: string; subtype?: string; colored?: boolean; graveyard?: boolean }
  /** Ninja Teen : « You may cast creature spells from your graveyard using their sneak abilities. » */
  | { kind: "graveyardAltKeyword"; keyword: "sneak" | "mayhem" | "freerunning" | "web-slinging"; type: string }
  /** Ashad, Rassilon : « The first nonlegendary artifact spell you cast each turn has casualty 2 », « Each noncreature spell you cast from exile has conspire » (lu par `grantedSpellKeywords`). */
  | { kind: "grantSpellKeyword"; keyword: string; types: string[]; notTypes: string[]; /** The First Sliver, We Ride at Dawn : l'une de ces catégories de sorts. */ classes?: import("./statics-filtres.js").SpellClass[]; /** « Artifact creature spells » : tous ces types à la fois. */ tousTypes?: string[]; /** Flamekin Herald : « Commander spells you cast ». */ commandant?: true; /** The Twelfth Doctor : « from anywhere other than your hand ». */ pasDeLaMain?: true; /** Threefold Signal : « exactly three colors ». */ nombreDeCouleurs?: number; /** Rain of Riches : « that mana from a Treasure was spent to cast » (601.2h, vérifié une fois le coût payé). */ origine?: ManaOrigin; /** Abaddon : « During your turn, … ». */ tonTour?: true; /** Abaddon : « with mana value X or less, where X is … ». */ plafond?: CountSpec; nonlegendary?: boolean; fromExile?: boolean; firstEachTurn?: boolean; /** Peri Brown : « The first historic spell you cast each turn has convoke » (artefact, légendaire ou Saga, 700.6). */ historic?: boolean; /** Ian Chesterton : « Each Saga spell you cast has replicate » (sous-type du sort). */ subtype?: string; /** Zhulodok : « Colorless spells you cast from your hand with mana value 7 or greater » : le sort n'a aucune couleur. */ colorless?: boolean; /** Valeur de mana minimale du sort (X compris). */ minManaValue?: number; /** Seulement un sort lancé depuis la main. */ fromHand?: boolean }
  /** Samut, Radiant Scrollwielder, Cast Through Time : « Instant and sorcery spells you control have split second / lifelink / rebound » : tant que le sort est sur la pile (copies comprises). */
  | { kind: "sortsControlesOnt"; classes: import("./statics-filtres.js").SpellClass[]; motCle: "split second" | "lifelink" | "deathtouch" | "rebound" }
  /** Mariposa Military Base : « You may have this land enter tapped. If you do, you get two rad counters. » (le joueur choisit en jouant le terrain). */
  | { kind: "entersTappedForRad"; count: number }
  /** « This land enters tapped. » */
  | {
      kind: "entersTapped";
      /** Sodden Verdure : dégagé si l'on contrôle au moins ce nombre de terrains de base. */
      unlessBasics?: number;
      /** Flamekin Village, Primal Beyond : dégagé si l'on révèle une carte de ce type depuis sa main. */
      unlessReveal?: string;
      /** Overgrown Tomb : dégagé si l'on paie ce nombre de points de vie. */
      unlessLife?: number;
      /** Port Town : dégagé si l'on révèle un terrain d'un de ces types (Plains, Island). */
      unlessRevealLand?: string[];
      /** Bountiful Promenade : dégagé si l'on a au moins ce nombre d'adversaires. */
      unlessOpponents?: number;
      /** Arena of Glory, Luxury Suite… : dégagé si les adversaires contrôlent au moins ce nombre de terrains. */
      unlessOpponentLands?: number;
      /** Abandoned Campground : « unless a player has 13 or less life » : dégagé si un joueur encore en jeu a au plus ce nombre de points de vie. */
      unlessAnyLifeAtMost?: number;
      /** Dragonskull Summit : dégagé si l'on contrôle un terrain d'un de ces types (Swamp, Mountain) ; Temple of the Dragon Queen : ou, à défaut, si l'on révèle (`unlessReveal`). */
      unlessControl?: string[];
      /** Rivendell, The Shire : « enters tapped unless you control a legendary creature » : dégagé si la condition tient à l'arrivée (briques de `parseStaticCondition`). */
      unlessCond?: StaticCondition;
      /** Blackcleave Cliffs : dégagé si l'on contrôle au plus ce nombre d'autres terrains. */
      unlessLandsAtMost?: number;
      /** Deserted Beach : dégagé si l'on contrôle au moins ce nombre d'autres terrains. */
      unlessLandsAtLeast?: number;
      /** Witch's Cottage : dégagé si l'on contrôle au moins `atLeast` autres permanents de ce type de terrain (« three or more other Swamps »). */
      unlessOthersOfType?: { type: string; atLeast: number };
    }
  /**
   * Mox Diamond : « If this artifact would enter, you may discard a land card instead. If you do, put this artifact onto the battlefield.
   * If you don't, put it into its owner's graveyard. » Lake of the Dead : « … sacrifice a Swamp instead … » (614.12 : remplacement à l'arrivée).
   * Scorched Ruins, Lotus Vale : « sacrifice two untapped lands instead » (`count`, `untapped`) ; Soldevi Excavations : « an untapped Island ».
   */
  | { kind: "entersInstead"; optional: boolean; pay: { discard: string } | { sacrifice: string; count?: number; untapped?: boolean } }
  /** Aesi, Azusa : « You may play an additional land on each of your turns. » */
  /** `everyone` : Rites of Flourishing, « Each player may play an additional land on each of their turns. » */
  | { kind: "extraLandPlays"; count: number; everyone?: boolean; /** Thranduil's Company : « As long as you control another Elf, … ». */ when?: StaticCondition }
  /**
   * « ~ doesn't untap during your untap step » (Traxos : `entersTapped`, « enters tapped and doesn't untap… ») ;
   * `attached` : « Enchanted creature doesn't untap during its controller's untap step » (Claustrophobia).
   */
  | { kind: "doesntUntap"; entersTapped?: boolean; attached?: boolean; /** Fall from Favor : « … unless that player is the monarch » (le contrôleur du permanent). */ unlessControllerMonarch?: boolean; /** Veldt : « …doesn't untap during your untap step if it has a depletion counter on it ». */ when?: StaticCondition }
  /** Winter Orb : « As long as this artifact is untapped, players can't untap more than one land during their untap steps » (`what`), 502.3 : le joueur choisit lequel. */
  | { kind: "untapOnlyOne"; /** Les permanents limités (Smoke : les créatures ; Winter Moon : les terrains non de base). */ filter: PermFilter; max: number; /** Mungha Wurm : seulement le contrôleur de la source. */ you?: true; /** « As long as ~ is untapped » : la source doit être dégagée. */ sourceUntapped?: boolean }
  /** Meekstone, Hokori, Intruder Alarm : « Creatures with power 4 or greater don't untap during their controllers' untap steps » (tous les permanents du filtre, quel que soit leur contrôleur). */
  /** `chosenPlayer` : Imprison This Insolent Wretch, « Permanents the chosen player controls don't untap during their untap step » (`chosenPlayers` de la source). */
  | { kind: "noUntapGroup"; filter: PermFilter; chosenPlayer?: boolean }
  /** « Untap all creatures you control during each other player's untap step » (Drumbellower, Unwinding Clock). */
  | { kind: "untapEachOtherTurn"; filter: PermFilter; /** Quest for Renewal : « As long as there are four or more quest counters on … ». */ when?: StaticCondition; /** I Know All, I See All : « during each opponent's untap step » (pas celle d'un coéquipier). */ opponentsOnly?: boolean }
  /** « Creatures can't attack you unless their controller pays {2} for each creature… » (X : nombre d'enchantements). */
  /**
   * Ghostly Prison, Propaganda : taxe par créature attaquante. `scope` : ce qui est protégé (`player` : « attack you », `both` : « you or planeswalkers
   * you control », `planeswalkers` : Onakke Oathkeeper) ; `mana` : symboles payés par créature en plus du générique (Norn's Annex : « {W/P} »).
   */
  | {
      kind: "attackTax";
      /** `enchantments` : enchantements du défenseur (Propaganda) ; `domain` : types de terrain de base parmi ses terrains (Collective Restraint) ; `counters` : marqueurs sur l'attaquant (Nils). */
      amount: number | "enchantments" | "domain" | "counters";
      scope?: "player" | "both" | "planeswalkers";
      mana?: string;
      /** Sivitri, Heat Wave : la taxe se paie en points de vie (par créature) au lieu de mana. */
      life?: number;
      /** Elephant Grass, Nils : seules les créatures qui correspondent paient (filtre sur l'attaquant, évalué depuis la source). */
      filter?: PermFilter;
      /** Archangel of Tithes : « As long as this creature is untapped » (condition sur la source). */
      when?: StaticCondition;
    }
  /**
   * Archangel of Tithes, Heat Wave : « creatures can't block unless their controller pays … for each blocking creature » (509.1c), taxe par bloqueur.
   * `filter` : les bloqueurs taxés ; `yours` : seulement les attaquants du contrôleur de la source (Heat Wave) ; `when` : condition sur la source.
   */
  | { kind: "blockTax"; amount: number; mana?: string; life?: number; filter?: PermFilter; yours?: boolean; when?: StaticCondition }
  /**
   * Qal Sisma Behemoth, Phyrexian Marauder, Myr Prototype, Brainwash, Cowed by Wisdom : « ~ / enchanted creature can't attack (or block) unless you pay … » :
   * taxe payée à la déclaration (508.1h, 509.1d). `on` : la créature elle-même ou la créature enchantée ; `per` : une fois par marqueur +1/+1 sur la créature,
   * ou par carte dans la main du contrôleur de la source.
   */
  /**
   * `parCompte` : « {1} for each Cleric on the battlefield » (Whipgrass Entangler) ; `cout` : un coût sans mana (« unless you sacrifice a land », Exalted Dragon ;
   * « return an enchantment you control », Floodtide Serpent) ; `on: "all"` avec `filter` : Reclamation, « Black creatures can't attack unless their controller sacrifices a land … for each » ;
   * `contre` : Hipparion, « can't block creatures with power 3 or greater unless you pay {1} » ; `on: "bloquerHote"` : Awesome Presence, ce que paie chaque bloqueur de la créature enchantée.
   */
  | { kind: "combatTax"; on: "self" | "enchanted" | "all" | "bloquerHote"; attack?: boolean; block?: boolean; amount: number; per?: "plusCounters" | "hand"; parCompte?: CountSpec; cout?: ResolutionCost; filter?: PermFilter; contre?: PermFilter }
  /** Voice of Victory : « Your opponents can't cast spells during your turn. » (le tour du contrôleur de la source). */
  /** Grand Abolisher : « During your turn, your opponents can't cast spells or activate abilities of artifacts, creatures, or enchantments » (`abilitiesOf` : ces types de permanent, mana comprises). */
  | { kind: "opponentsCantCastOnYourTurn"; abilitiesOf?: string[]; /** Conqueror's Flail : « As long as ~ is attached to a creature, … ». */ when?: StaticCondition }
  /** Ethersworn Canonist : « Each player who has cast a nonartifact spell this turn can't cast additional nonartifact spells. » */
  | { kind: "oneNonartifactSpellPerTurn" }
  /** Angelic Arbiter : « Each opponent who cast a spell this turn can't attack with creatures. » / « Each opponent who attacked with a creature this turn can't cast spells. » */
  | { kind: "cantAfterDoing"; who: "opponents" | "all"; did: "cast" | "attack"; cant: "cast" | "attack" }
  /** Nevermore : « Spells with the chosen name can't be cast. » (`chosenType` de la source : le nom choisi en arrivant). */
  | { kind: "cantCastChosenName" }
  /** Phyrexian Revoker : « Activated abilities of sources with the chosen name can't be activated. » */
  | { kind: "cantActivateChosenName"; /** Pithing Needle : « unless they're mana abilities ». */ saufMana?: true }
  /** Damping Engine : « A player who controls more permanents than each other player can't play lands or cast artifact, creature, or enchantment spells. That player may sacrifice a permanent of their choice for that player to ignore this effect until end of turn. » */
  | { kind: "cantWhileMostPermanents"; land: boolean; spells: string[]; sacrificeToIgnore: boolean }
  /** Ce que des joueurs ne peuvent pas faire (`interdictions.ts`, lu et jugé par `statics-interdits.ts`) : Rule of Law, Drannith Magistrate, Basandra, Damping Matrix… */
  | { kind: "interdit"; qui: QuiInterdit; quoi: Interdit[]; pendant?: "combat"; when?: StaticCondition }
  /** « You can't cast creature spells. » */
  | { kind: "cantCast"; types: string[] }
  | { kind: "cantPlayLands" }
  /** Grafdigger's Cage, Weathered Runestone, Soulless Jailer : « Creature cards in graveyards and libraries can't enter the battlefield. » (`types` vide : toute carte de permanent ; `notTypes` : « nonland »). */
  | { kind: "noEnterFrom"; zones: ("graveyard" | "library")[]; types: string[]; notTypes: string[] }
  /** Grafdigger's Cage : « Players can't cast spells from graveyards or libraries. » ; Soulless Jailer : « Players can't cast noncreature spells from graveyards or exile. » */
  | { kind: "noCastFrom"; zones: ("graveyard" | "library" | "exile")[]; types: string[]; notTypes: string[] }
  /** Enhanced Surveillance : « You may look at an additional two cards each time you surveil. » */
  | { kind: "surveilExtra"; count: number }
  /** Conduit of Worlds : « You may play lands from your graveyard. » */
  | { kind: "landsFromGraveyard" }
  /** « You may cast artifact spells as though they had flash » (Shimmer Myr) ; `historic` : artefacts, légendaires, sagas (Raff Capashen). */
  /** « You may cast Spirit spells as though they had flash », « Any player may cast creature spells … » : `classes` = plusieurs catégories de sorts (l'une suffit), `everyone` = tout joueur, `when` = « As long as … ». */
  | { kind: "flashFor"; /** The Blue Spirit, Radagast : seulement le premier sort de ce genre que le joueur lance ce tour. */ premierDuTour?: true; classes?: SpellClass[]; everyone?: boolean; when?: StaticCondition; types: string[]; historic?: boolean; /** Quicksilver : « as long as ~ is tapped ». */ whileTapped?: boolean; /** Captain Mar-Vell : « as long as an opponent has cast a spell this turn ». */ afterOpponentCast?: boolean; /** Final-Word Phantom : pendant l'étape de fin d'un adversaire. */ finTourAdverse?: true }
  /** « You may cast this spell as though it had flash [if you pay {2} more to cast it | if <condition> | if X is 3 or less] » : agit depuis la main (Asinine Antics, Hungering Yeti, Silver Scrutiny). */
  | { kind: "selfFlash"; extraCost?: string; /** Tegwyll's Scouring : « by tapping three untapped creatures you control with flying » (coût supplémentaire, 601.2f). */ engager?: { filter: PermanentFilter; count: number }; /** Quantum Reduction : « if it's cast using teamwork » (le coût supplémentaire facultatif est payé). */ ifExtra?: true; when?: StaticCondition; maxX?: number; /** Spider Climb, Lightning Reflexes : lancé hors vitesse de rituel, le permanent est sacrifié au prochain nettoyage. */ sacrificeOffTiming?: boolean }
  /** « Cast this spell only during combat / the declare blockers step on an opponent's turn / if you've cast another spell this turn » (Angelic Favor, Defiant Stand, Illusory Angel) : agit depuis la main. */
  | { kind: "castWhen"; steps?: string[]; turn?: "you" | "opponent"; attacked?: boolean; when?: StaticCondition; label: string }
  /** « Each opponent can cast spells only any time they could cast a sorcery » (Teferi, Mage of Zhalfir), « Players can cast spells only during their own turns » (Dosan). */
  | { kind: "castTiming"; who: "opponents" | "players"; mode: "sorcery" | "ownTurn" }
  /** « You can't cast more than one spell each turn. » ; `opponents` : « Each opponent can't cast more than one spell each turn. » (I Bask in Your Silent Awe). */
  | { kind: "oneSpellPerTurn"; opponents?: boolean; /** Phyrexian Censor : « non-Phyrexian spell » : les sorts de ce sous-type ne comptent pas. */ sauf?: string }
  /** « If a source would deal damage to you, it deals double that damage to you instead. » (`self` : à ce permanent) */
  | { kind: "doubleDamage"; self: boolean }
  /** « Prevent all damage that would be dealt to you. » ; `counter` : Nine Lives (un marqueur à la place). */
  | { kind: "preventToYou"; counter?: string; /** « During your turn, … » / « As long as … , … » (615, condition vérifiée aux blessures). */ when?: StaticCondition }
  /** Gisela, Blade of Goldnight : « If a source would deal damage to you or a permanent you control, prevent half that damage, rounded up » (615). */
  | { kind: "preventHalfToYours" }
  /** Fleecemane Lion : « As long as ~ is monstrous, it has hexproof and indestructible. » */
  | { kind: "monstrousKeywords"; keywords: string[] }
  /** Heart-Shaped Herb : « If a source an opponent controls would deal damage to you, prevent 1 of that damage. » */
  | { kind: "preventSome"; amount: number }
  /** Panther Habit : « If equipped creature would be dealt damage, prevent that damage and put that many +1/+1 counters on it. » */
  | { kind: "damageToCounters"; /** Anti-Venom : les blessures infligées au permanent lui-même (sinon à la créature équipée). */ self?: true }
  /** Undead Alchemist : « If a Zombie you control would deal combat damage to a player, instead that player mills that many cards. » (614.1a : les blessures ne sont pas infligées ; ce n'est pas une prévention, 615.12 ne l'empêche pas). */
  | { kind: "combatDamageToMill"; filter: PermanentFilter }
  /** Divine Visitation : les jetons de créature que vous créez sont remplacés par ce jeton (texte de la forme « 4/4 white Angel creature tokens with flying and vigilance »). */
  | { kind: "tokenReplace"; token: string; /** Holo-Engineer (`any` : tous les jetons), Draconic Visitor (`artifact`) ; sinon les jetons de créature. */ of?: "any" | "artifact" | /** Fisher's Talent : les jetons de ce sous-type. */ "sousType"; sousType?: string }
  /** Skullbriar : ses marqueurs restent quand la carte change de zone, sauf vers une main ou une bibliothèque (122.2). */
  | { kind: "gardeSesMarqueurs" }
  /** Jinnie Fay, Jetmir's Second : « If you would create one or more tokens, you may instead create that many <A> or that many <B>. » (614.1a, remplacement facultatif : le joueur choisit). */
  | { kind: "tokenSubstitute"; tokens: string[]; /** Flitwing : « you may create that many Clue tokens instead ». */ nomme?: string; /** Moonlit Meditation, Mirrormind Crown (`hote` : le permanent attaché), Esix : « … that many tokens that are copies of … ». */ copie?: "hote" | "autreCreature"; /** « The first time you would create one or more tokens each turn / during each of your turns ». */ premiere?: "tour" | "tonTour" }
  /** Academy Manufactor : « If you would create a Clue, Food, or Treasure token, instead create one of each. » */
  | { kind: "tokenUnDeChaque"; noms: string[] }
  /** Parallel Lives, Doubling Season : « it creates twice that many of those tokens instead » (616). */
  | { kind: "manaGarde"; /** Leyline Tyrant : « You don't lose unspent red mana as steps and phases end » (106.4). */ couleur: "W" | "U" | "B" | "R" | "G" }
  /** Galactus : attaque à chaque combat un des adversaires qui ont le plus de PV, `sauf` si cette condition tient (508.1d). */
  | { kind: "attaqueLePlusRiche"; sauf?: StaticCondition }
  /** Duplicant : force, endurance et types de créature de la dernière carte de créature exilée avec lui ; il garde aussi ce type. */
  | { kind: "empreinteCreature"; garde: string }
  /** Everlasting Torment : « All damage is dealt as though its source had wither » (702.80). */
  | { kind: "toutFletrit" }
  /** Weathered Sentinels : peut attaquer, malgré la défense, les joueurs qui ont attaqué son contrôleur pendant leur dernier tour. */
  | { kind: "attaqueMalgreDefense" }
  | { kind: "tokenDouble"; /** Primal Vigor : les jetons de tous les joueurs. */ tousJoueurs?: true; /** Ojer Taq : « three times that many ». */ fois?: number; /** Seulement les jetons de créature. */ of?: "creature" }
  /**
   * Worldwalker Helm, Stridehangar Automaton, Xorn : « If you would create one or more <genre> tokens, instead create those tokens plus an additional
   * <jeton> » (614.1a). `of` : le genre des jetons créés qui déclenche l'effet (`artifact`, `creature`, ou un nom de jeton prédéfini : « Treasure ») ;
   * `named` : le jeton en plus est un jeton prédéfini (111.10, « Map »), sinon `token` se lit par `parseToken`.
   */
  | { kind: "tokenExtra"; of: string; token: string; named?: boolean; /** Chatterfang : « those tokens plus that many <jeton> » : autant de jetons en plus que de jetons créés (`of` vaut « any »). */ perToken?: true }
  /** Tekuthal, Inquiry Dominus : « If you would proliferate, proliferate twice instead. » (614.1a ; deux Tekuthal : quatre fois). */
  | { kind: "proliferateTwice" }
  /** Laboratory Maniac : « If you would draw a card while your library has no cards in it, you win the game instead. » */
  | { kind: "drawEmptyWins" }
  /** Notion Thief : les pioches d'un adversaire (sauf la première de son étape de pioche) deviennent les vôtres. */
  | { kind: "stealDraws" }
  /** 614.1a gain de vie remplacé (Rhox Faithmender, Angel of Vitality, Tainted Remedy, Sulfuric Vortex, Lich), appliqué par `changeLife`. */
  | { kind: "lifeGainReplace"; rep: LifeGainReplace; when?: StaticCondition }
  /** Strong, the Brutish Thespian : « You gain life rather than lose life from radiation » (614.1a : remplace la perte de PV de la radiation de son contrôleur). */
  | { kind: "radiationGains" }
  /** 614.11 pioche remplacée (Thought Reflection, Alhammarret's Archive, Obstinate Familiar, Blood Scrivener), appliquée par `drawReplacement`. */
  | { kind: "drawReplace"; rep: DrawReplace; when?: StaticCondition }
  /**
   * Hardened Scales (« that many plus one »), Corpsejack Menace, Doubling Season (« twice that many ») : les marqueurs mis
   * sur un permanent que vous contrôlez (`plusOne` : +1 ; sinon ×2). `counter` : seulement cette sorte ; `creature` : seulement une créature.
   */
  | { kind: "counterModify"; /** Primal Vigor : les permanents de tous les joueurs. */ tousJoueurs?: true; /** Doubling Season : « if an effect would put … » : ni les coûts de loyauté, ni le marqueur de savoir de chaque tour. */ effectOnly?: true; counter?: string; creature: boolean; plusOne: boolean; /** Ozolith : « an artifact or creature you control » : l'un de ces types. */ anyTypes?: string[]; /** Benevolent Hydra : « another creature you control » : pas la source. */ other?: boolean }
  /**
   * Vorinclex, Monstrous Raider : « If you would put one or more counters on a permanent or player, put twice that many … instead » (`actor` « you », `half` faux) ;
   * « If an opponent would put …, they put half that many … instead, rounded down » (`actor` « opponents », `half`). Remplacement selon le joueur qui met
   * les marqueurs (614.1a), sur tout permanent ou joueur.
   */
  | { kind: "counterActorModify"; actor: "you" | "opponents"; half: boolean }
  /** Aether Refinery (« twice that many {E} »), Izzet Generatorium (« that many plus one {E} ») : l'énergie que reçoit le contrôleur (614.1a). */
  | { kind: "energyModify"; plusOne: boolean; /** Winding Constrictor : « If you would get one or more counters, you get that many plus one of each of those kinds of counters instead » : toute sorte de marqueur de joueur (poison compris). */ allKinds?: boolean }
  /** « Prevent all combat damage that would be dealt to and dealt by creatures you control. » */
  | { kind: "preventCombatCreatures" }
  /** « Prevent all combat damage that would be dealt to this creature » (Guard Gomazoa), « … to and dealt by this creature » (Fog Bank), « Prevent all damage that would be dealt to ~ » (Sevinne). */
  | { kind: "preventDamage"; /** Préventions conditionnelles (« As long as … , prevent … », « During your turn, … ») : vérifiées au moment des blessures. */ when?: StaticCondition; /** Weeping Angel : seulement les blessures infligées à une créature, mélangée ensuite dans la bibliothèque de son propriétaire. */ toCreatures?: boolean; shuffleTarget?: boolean; combat?: boolean; noncombat?: boolean; toSelf?: boolean; bySelf?: boolean; /** Champion Lancer : « … to this creature by creatures » (seulement les blessures des créatures). */ fromCreatures?: boolean; /** Phantom Nantuko : « … prevent that damage. Remove a +1/+1 counter from this creature. » */ removeCounter?: string; /** Bloatfly Swarm : la suite de la prévention (615.5), exécutée juste après les blessures, le nombre prévenu étant « that many ». */ then?: Effect[] }
  /**
   * Crystal Barricade, Emmara Tandris, Iroas, The Wanderer, Blessed Sanctuary : « Prevent all noncombat damage that would be dealt to other creatures you control »,
   * « … to creature tokens you control », « … to attacking creatures you control », « … to you and other permanents you control ».
   */
  | { kind: "preventDamageGroup"; when?: StaticCondition; filter: PermanentFilter; you?: boolean; others?: boolean; combat?: boolean; noncombat?: boolean; /** Temple Altisaur : « prevent all but 1 of that damage » (615 : il reste au plus ce nombre de blessures). */ allBut?: number; /** Djeru, With Eyes Open : « prevent 1 of that damage » (615.7 : ce nombre de blessures en moins). */ amount?: number }
  /** Defang, Sandskin : « Prevent all combat damage that would be dealt to and dealt by enchanted creature » (`to` : reçues, `by` : infligées). */
  | { kind: "preventDamageAttached"; when?: StaticCondition; /** Armament of Nyx (« Otherwise ») : seulement si l'hôte n'est pas de ce type. */ saufHoteType?: string; to?: boolean; by?: boolean; combat?: boolean }
  /** Questing Beast : « Combat damage that would be dealt by creatures you control can't be prevented. » (615.12) */
  | { kind: "combatDamageUnpreventable" }
  /**
   * Thorn Elemental : « You may have ~ assign its combat damage as though it weren't blocked » (sans `filter` : la source elle-même) ;
   * Zilortha, Apex of Ikoria : « For each non-Human creature you control, you may have that creature assign … » (`filter`). Le joueur attaquant
   * choisit à la répartition des blessures (510.1) : toutes les blessures au joueur ou permanent attaqué, comme sans blocage.
   */
  | { kind: "assignAsUnblocked"; filter?: PermanentFilter; /** Ruxa : « for each creature you control with no abilities ». */ groupe?: PermFilter; /** Indomitable Might : « enchanted creature's controller may have it … ». */ hote?: true; /** Siege Behemoth : « as long as ~ is attacking, for each creature you control, … ». */ siAttaque?: true }
  /** 615.12 Excruciator : « Damage that would be dealt by this creature can't be prevented. » */
  | { kind: "selfDamageUnpreventable" }
  /** « If an instant or sorcery source you control would deal damage…, it deals that much damage plus 2… » */
  | { kind: "spellDamageBonus"; amount: number }
  /** Artist's Talent : blessures non liées au combat infligées par une source que tu contrôles à un adversaire ou à son permanent, plus N. */
  | { kind: "noncombatDamageBonus"; amount: number }
  /** Thor : « If another source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 1 instead » (combat compris). */
  | { kind: "otherSourceDamageBonus"; amount: number }
  /**
   * 614.1a modification de blessures (Furnace of Rath, Torbran, Fiery Emancipation, Lashknife Barrier, Divine Presence…) : source, destinataire,
   * opération (`damage-modify.ts`). `when` : Anthem of Rakdos (« As long as you have no cards in hand »), Far Fortune (« as long as your speed is 4 »).
   */
  | { kind: "damageModify"; mod: DamageModify; when?: StaticCondition }
  /**
   * 614.9 redirection (Pariah, Empyrial Archangel, Palisade Giant, Treacherous Link, Weathered Bodyguards…) : `damage-redirect.ts`,
   * appliquée par `routeDamage` (`reducer.ts`) via `activeDamageRedirects`. `when` : « As long as this creature is untapped ».
   */
  | { kind: "damageRedirect"; spec: DamageRedirectSpec; when?: StaticCondition }
  /**
   * 615 prévention statique générale (Vigor, Swans of Bryn Argoll, Phyrexian Hydra, Sphere of Law, Prismatic Ward…) : `damage-modify.ts`. `then` : la suite
   * (615.5), « that many » = les blessures, `times` fois ; `always` : elle a lieu même si les blessures ne peuvent pas être prévenues (615.12).
   */
  | { kind: "damagePrevent"; spec: DamagePrevent; when?: StaticCondition; then?: Effect[]; always?: true; times?: number }
  /** « When there are nine or more incarnation counters on ~, exile it. » */
  | { kind: "exileAtCounters"; counter: string; count: number }
  /**
   * Olag, Ludevic's Hubris : « As this creature transforms into ~, it becomes a copy of a creature card exiled with it, except … » (614.1c,
   * appliqué par `transformPermanent`) ; `counters` : « Put a number of +1/+1 counters on ~ equal to the number of creature cards exiled with it ».
   */
  | { kind: "transformCopyExiled"; except: CopyExcept; counters?: string }
  /** Tibalt, Cosmic Impostor : « As ~ enters, you get an emblem with "…" » (614.1c : sans pile ; l'emblème est lié à cet objet, `exileLink`). */
  | { kind: "enterEmblem"; text: string }
  /** Sephiroth, Fabled SOLDIER : « Super Nova — As this creature transforms into ~, you get an emblem with "…" » (614.1c, 701.28). */
  | { kind: "transformEmblem"; text: string }
  /** Altar of the Pantheon : « Your devotion to each color and each combination of colors is increased by one. » (700.5). */
  | { kind: "devotionBonus"; amount: number }
  /** Emblème de Tibalt : « You may play cards exiled with ~, and you may spend mana as though it were mana of any color to cast those spells. » */
  /** Valgavoth, Terror Eater : « During your turn, you may play cards exiled with ~. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost » (`yourTurn`, `lifeForMv` ; source sur le champ de bataille, 607.2a). */
  | { kind: "playExiledLinked"; anyColor: boolean; yourTurn?: boolean; lifeForMv?: boolean; /** Theater of Horrors : « if an opponent lost life this turn ». */ cond?: StaticCondition; /** Rona : « you may cast spells from among … » : pas de terrain. */ castOnly?: boolean; /** Kheru Mind-Eater : les cartes exilées face cachée se regardent et se jouent (406.3). */ faceDown?: boolean }
  /** Draugr Necromancer : « You may cast spells from among cards in exile your opponents own with ice counters on them[, and you may spend mana from snow sources as though it were mana of any color to cast those spells] » (tant que la source est sur le champ de bataille). */
  /** Haldan, Avid Arcanist : « You may play lands and cast noncreature spells from among cards you exiled that have fetch counters on them, and you may spend mana as though it were mana of any color … » (`exiledByYou` : exilées par un sort ou une capacité de ce joueur, quel que soit leur propriétaire). */
  | { kind: "castExiledCounter"; counter: string; snowAnyColor: boolean; exiledByYou?: true; lands?: true; nonCreature?: true; anyColor?: true }
  | { kind: "playerShroud" }
  /** Thrun, Breaker of Silence : « can't be the target of nongreen spells your opponents control or abilities from nongreen sources your opponents control » (couleur permise : `color`). */
  | { kind: "targetOnlyByColor"; color: string }
  /** Tajuru Preserver : « Spells and abilities your opponents control can't cause you to sacrifice permanents. » (le joueur qui contrôle la source). */
  | { kind: "noOpponentSacrifice" }
  /** Dennick, Pious Apparition : « Cards in graveyards can't be the targets of spells or abilities. » */
  | { kind: "graveyardUntargetable" }
  | { kind: "skipDraw" }
  /** Stasis « Players skip their untap steps », Eon Hub (entretien), Gibbering Descent « Skip your upkeep step if you have no cards in hand » (500.11, 614.10). */
  | { kind: "sauteEtape"; etape: "untap" | "upkeep"; tous?: true; when?: StaticCondition }
  /** « Creatures you control can't attack. » */
  | { kind: "creaturesCantAttack" }
  /** « No more than one creature can attack (block) each combat. » */
  | { kind: "maxOne"; attack: boolean }
  /** Judoon Enforcers, Crawlspace : « No more than one (two) creature(s) can attack you each combat. » (le contrôleur, pas ses planeswalkers). */
  | { kind: "maxAttacksYou"; count: number; /** Mirri : « As long as ~ is tapped, … ». */ when?: StaticCondition }
  /** True-Name Nemesis : « protection from the chosen player » (`chosenPlayers` de la source, 702.16). */
  | { kind: "protectionJoueurChoisi" }
  /** Xantcha : « can't attack its owner or planeswalkers its owner controls » (508.1c). */
  | { kind: "pasAttaquerProprietaire" }
  /** Seeker of Slaanesh : « Each opponent must attack with at least one creature each combat if able » (508.1d). */
  | { kind: "adversairesDoiventAttaquer" }
  /** Manascape Refractor : le coût des capacités activées de la source se paie avec du mana de toute couleur (609.4b). */
  | { kind: "activationsToutesCouleurs"; /** Agatha's Soul Cauldron : les capacités des créatures que tu contrôles. */ tesCreatures?: true; /** Quicksilver Elemental : seulement ce mana. */ de?: string }
  /** Mycosynth Lattice : toutes les cartes hors du champ de bataille et tous les sorts sont incolores (`colorsOf`). */
  | { kind: "toutIncolore" }
  /** Nowhere to Run, Glaring Spotlight, Detection Tower : ce que contrôlent les adversaires se cible comme sans défense talismanique (702.11), par tous ou par ce joueur seul ; `sansGarde` : leurs gardes ne se déclenchent pas. */
  | { kind: "malgreTalisman"; joueurs?: true; parTous?: true; sansGarde?: true }
  /** Phyrexian Unlife : « As long as you have 0 or less life, all damage is dealt to you as though its source had infect » (702.90). */
  | { kind: "infectSansPv" }
  /** Masako the Humorless : « Tapped creatures you control can block as though they were untapped » (509.1a). */
  | { kind: "bloqueEngagee" }
  /** Deification : des blessures ne retirent jamais le dernier marqueur de loyauté d'un de tes planeswalkers du type choisi, tant que tu contrôles une créature. */
  | { kind: "dernierLoyaute" }
  /** Guile : un sort que contrecarrerait un de tes sorts ou capacités est exilé à la place, et tu peux le jouer sans payer son coût de mana. */
  | { kind: "contreExile" }
  /** Zur's Weirding : « Players play with their hands revealed. » (`view.ts`). */
  | { kind: "mainsRevelees"; /** Telepathy : seulement les mains des adversaires de son contrôleur. */ adversaires?: true }
  /** Sanctum Lurker : ses planeswalkers à 0 de loyauté restent sur le champ de bataille (704.5i). */
  | { kind: "loyauteNulleGardee" }
  /** Overwhelming Splendor : le joueur enchanté n'active que des capacités de mana et de loyauté. */
  | { kind: "enchanteSansActivees" }
  /** Mystic Barrier : chacun n'attaque que l'adversaire le plus proche dans la direction choisie (`directionChoisie` de la source). */
  | { kind: "attaqueDansLaDirection" }
  /** Pramikon, Emissary of Grudges, Seal of the Guildpact : « As ~ enters, choose left or right / secretly choose an opponent / choose two colors » (`choix-d-arrivee.ts`). */
  /** Metamorphic Alteration, Dinosaur Headdress (`enAttachant` : le choix se fait à chaque attachement) : l'hôte est une copie de ce qui a été choisi. */
  | { kind: "hoteCopieChoisie"; enAttachant?: true }
  | { kind: "choixDArrivee"; choix: "sens" | "adversaireSecret" | "deuxCouleurs" }
  /** Seal of the Guildpact : chacun de tes sorts coûte ce montant de moins par couleur choisie (`couleursChoisies`) qu'il a. */
  | { kind: "moinsCherParCouleurChoisie"; montant: number }
  /** Henzie : tes sorts de créature d'au moins cette valeur de mana ont le blitz, au prix de leur coût de mana. */
  | { kind: "donneBlitz"; minMv: number }
  /** Henzie : les coûts de blitz que tu paies baissent de ce montant par lancement d'un de tes commandants depuis la zone de commandement. */
  | { kind: "blitzMoinsCher"; montant: number }
  /** Idris : « ~ has all activated and triggered abilities of the exiled card and gets +X/+X, where X is the exiled card's mana value » (couches 6 et 7c). */
  /** Cairn Wanderer, Rayami, Eater of Virtue, Escaped Shapeshifter : « As long as a … card with flying …, ~ has flying. The same is true for … » : les mots-clés imprimés de ces cartes (ceux, actuels, des créatures adverses). `hote` : donnés à la créature équipée. */
  | { kind: "motsClesDe"; de: { zone: "exileAvecElle" | "cimetieres" | "exil" | "adversaires" | /** Soulflayer : les cartes exilées par sa fouille (702.66). */ "fouillees"; marqueur?: string }; motsCles: string[]; hote?: true }
  | { kind: "imprintAbilities"; /** Necrotic Ooze, Trazyn, Skill Borrower : les capacités activées des cartes d'un cimetière ou du dessus de la bibliothèque. */ activees?: ActiveesPretees; /** Hazel's Brewmaster : données à ces permanents, pas à la source. */ pour?: PermFilter; /** Mairsil : « activate each of those abilities only once each turn ». */ uneFoisParTour?: true; /** Steward of the Harvest : données à toutes tes créatures, pas à la source. */ tesCreatures?: true; when?: StaticCondition; ptMv?: boolean; /** Nicol Bolas, Dragon-God : « ~ has all loyalty abilities of all other planeswalkers on the battlefield » (couche 6) au lieu de celles de la carte exilée. */ loyaltyOfOthers?: boolean }
  /** Psychic Paper : « As this Equipment becomes attached to a creature, choose a creature card name and a creature type. » */
  | { kind: "chooseNameTypeOnAttach" }
  /** « As this Equipment becomes attached to a creature, choose a color » : la couleur est rechoisie à chaque attachement. */
  | { kind: "chooseColorOnAttach" }
  /** « Auras attached to permanents you control have umbra armor » (702.89). */
  | { kind: "umbraAuras" }
  /** Runed Halo : « You have protection from the chosen card name » (702.16 : ni ciblé, ni blessé, ni enchanté par un objet de ce nom). */
  | { kind: "protectionDuNom" }
  /** 502.3 : « You may choose not to untap ~ during your untap step » (The Pandorica, Rubinia Soulsinger). */
  | { kind: "mayStayTapped" }
  /** Oath of Teferi : « You may activate the loyalty abilities of planeswalkers you control twice each turn rather than only once » (606.3). */
  | { kind: "loyaltyTwice" }
  /** The Wandering Emperor (`ifEntered` : « as long as ~ entered this turn, you may activate her loyalty abilities any time you could cast an instant ») ; emblème de Teferi, Temporal Archmage (`all` : tous tes planeswalkers, au tour de n'importe quel joueur). */
  /** Carth the Lion : « Planeswalkers' loyalty abilities you activate cost an additional [+1] to activate » : marqueurs de loyauté mis en plus à chaque activation (606.4). */
  | { kind: "loyaltyExtraCost"; amount: number }
  | { kind: "loyaltyAtInstant"; ifEntered?: boolean; all?: boolean; /** Teferi, Master of Time : seulement ce planeswalker, au tour de n'importe quel joueur. */ self?: boolean }
  /**
   * « No more than one creature can attack ~ each combat. » : les attaques se déclarent contre des
   * joueurs dans ce moteur, la limite est donc toujours respectée.
   */
  | { kind: "attackLimitSelf" }
  /** Ashling : « Elemental permanent spells you cast from your hand gain evoke {4} as you cast them. » */
  | { kind: "grantEvoke"; subtype: string; mana: string }
  /**
   * Darksteel Mutation, Witness Protection : la créature enchantée perd ses capacités et devient
   * autre chose (types, force et endurance de base, mots-clés, couleurs, nom).
   */
  /** « The "legend rule" doesn't apply to permanents (tokens) you control » (Sakashima, Cadric). */
  /** Benevolent Geist : « Noncreature spells you control can't be countered. » */
  | { kind: "uncounterable"; noncreature: boolean; /** « Creature spells can't be countered » (Gaea's Herald), « Creature spells you control with power 5 or greater … », « Spells with flash you cast … » : ces catégories, leur force, leur valeur de mana ou leur flash. */ classes?: SpellClass[]; forceMin?: number; mvMin?: number; flash?: true; /** Spider-Punk : les capacités non plus. */ capacites?: true; /** Rhythm of the Wild : « Creature spells you control can't be countered ». */ creature?: boolean; /** Allosaurus Shepherd : « Green spells you control can't be countered ». */ color?: string; /** Lier, Disciple of the Drowned : « Spells can't be countered » (les sorts de tous les joueurs). */ all?: boolean; /** Destiny Spinner : « Creature and enchantment spells you control … » (le sort a au moins un de ces types). */ types?: string[] }
/** Thousand-Year Elixir, Tyvar : « You may activate abilities of creatures you control as though those creatures had haste. » (302.6 : ne vaut pas pour attaquer) */
  | { kind: "abilitiesAsHaste"; /** Dynaheir : « other creatures you control ». */ autres?: true }
  /** Hithlain Rope. */
  | { kind: "insacrifiable" }
  /** Myth Unbound : {1} de moins sur la taxe de commandant par lancement précédent. */
  | { kind: "commanderTaxLess" }
  /** Ranar : « The first card you foretell each turn costs {0} to foretell. » */
  | { kind: "foretellPremierGratuit" }
  /** Realmwalker, Bolas's Citadel : « You may look at the top card of your library any time. » (601.? / 400.? : la carte du dessus est visible de son propriétaire) */
  | { kind: "lookTop" }
  /** Primitive Etchings, Keranos, God-Eternal Kefnet : « Reveal the first card you draw each turn » ; `facultatif` : « You may reveal … as you draw it » ; `tonTour` : « on each of your turns ». */
  | { kind: "revelePremiere"; facultatif?: true; tonTour?: true }
  /** Oracle of Mul Daya : « Play with the top card of your library revealed. » (visible de tous les joueurs). */
  | { kind: "topRevealed"; /** Lantern of Insight : le dessus de chaque bibliothèque est révélé. */ tous?: true }
  /** Bohn, Beguiling Balladeer : « Each nonland card in your hand without foretell has foretell. Its foretell cost is equal to its mana cost reduced by {2}. » */
  | { kind: "grantForetell"; reduction: number }
  /**
   * Bolas's Citadel : « You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life
   * equal to its mana value rather than pay its mana cost. » ; Realmwalker : « You may cast creature spells of the chosen type
   * from the top of your library. » (`chosenType`, sans terrains).
   */
  /** One with the Multiverse : « You may play lands and cast spells … » ; Verge Rangers : terrains seulement (`noSpells`), sous condition (`when`) ; « cast creature spells » : `spellTypes`. */
  | { kind: "playFromTop"; lands: boolean; /** Galea, Mikey & Don : « cast Aura and Equipment spells » : un de ces sous-types. */ sousTypes?: string[]; /** Thundermane Dragon : « creature spells with power 4 or greater » (force imprimée). */ minPower?: number; /** Elsha, Galea, Thundermane Dragon : ce que gagne le sort lancé ainsi. */ avec?: AvecPermission; chosenType?: boolean; /** Traveling Chocobo : « cast Bird spells » (ce type de créature). */ spellSubtype?: string; lifeForMv?: boolean; noSpells?: boolean; spellTypes?: string[]; when?: StaticCondition; /** The Fourth Doctor : « a historic land or … a historic spell » (700.6). */ historic?: boolean; /** « Once each turn » (`turn`) / « Once during each of your turns » (`yourTurn`) : une fois par tour et par permanent (`altGrantTurn`). */ once?: "turn" | "yourTurn"; /** Assemble the Players : « a creature spell with power 2 or less » (force imprimée du sort). */ maxPower?: number; /** « When you do, create a Food token. » : capacité réflexe (603.12) mise sur la pile après le jeu. */ whenYouDo?: string }
  /** The Eighth Doctor : « Once during each of your turns, you may play a historic land or cast a historic permanent spell from your graveyard. If you do, it gains "If this permanent would leave the battlefield, exile it instead…" » */
  | { kind: "playFromGraveyard"; /** « During your turn, you may cast … » (Leonardo, Sewer Samurai) : sans limite de nombre, pendant ton tour. */ tonTour?: true; /** Leonardo, Sewer Samurai : « creature spells with power or toughness 1 or less » (valeurs imprimées). */ maxForceOuEndurance?: number; avec?: AvecPermission; historic: boolean; permanentOnly: boolean; once: "turn" | "yourTurn" | /** Haakon : sans limite. */ "always"; exileIfLeaves: boolean; /** Muldrotha : « you may play a land and cast a permanent spell of each permanent type from your graveyard » : une fois par type de permanent (`graveyardTypesUsed` de la source), pas une fois par tour. */ perType?: boolean; /** Raul, Trouble Shooter : « cast a spell from among cards in your graveyard that were milled this turn » (sorts seulement, cartes meulées ce tour). */ milledThisTurn?: boolean; /** Gisa and Geralf : « cast a Zombie creature spell from your graveyard » (types de carte et sous-type du sort ; aucun terrain). */ spellTypes?: string[]; spellSubtype?: string; /** Lurrus of the Dream-Den : « a permanent spell with mana value 2 or less » (valeur de mana de la carte). */ maxManaValue?: number; /** Kess, Dissident Mage : « an instant or sorcery spell » : un seul des `spellTypes` suffit. */ spellTypesAny?: boolean; /** Kess : « If a spell cast this way would be put into your graveyard, exile it instead » (614.1a). */ exileSpell?: boolean; /** Serra Paragon : « play a land from your graveyard or cast a permanent spell with mana value 3 or less » (le terrain n'a pas de limite de valeur de mana, 305.1). */ orLand?: boolean; /** Serra Paragon : « If you do, it gains "…" » : la capacité donnée au permanent joué ainsi. */ gift?: string }
  /** Benevolent Geist : « If ~ would be put into a graveyard from anywhere, exile it instead. » (614.1, remplacement de soi-même) */
  | { kind: "exileInsteadOfGraveyard" }
  /** 614.1a / 614.6 « would die / would be put into a graveyard … instead » (Possessed Skaab, Vren, Rest in Peace, Darksteel Colossus, Kumano) : `graveyard-replace`. */
  | { kind: "graveyardReplace"; rep: GraveyardReplace }
  | { kind: "noteExiledMv" }
  | { kind: "noLegendRule"; /** Sliver Gravemother : « … doesn't apply to Slivers you control » (type de créature). */ subtype?: string; /** Mirror Gallery : « The "legend rule" doesn't apply » (à aucun joueur). */ tous?: true; tokensOnly: boolean; creaturesOnly?: boolean }
  /** The Master, Multiplied : « Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control. » */
  | { kind: "triggersSpareTokens" }
  /**
   * Clone, Sakashima : « You may have ~ enter as a copy of any creature on the battlefield » ;
   * `yours` : « another creature you control » ; `keepOthers` : « except it has ~'s other abilities ».
   */
  /** `opponents` : une créature d'un adversaire (Imposter Mech) ; `vehicleCrew` : « except it's a Vehicle artifact with crew 3 and it loses all other card types ». */
  /**
   * `filter` : ce qui peut être copié (Phyrexian Metamorph : « any artifact or creature on the battlefield », Copy Artifact, Vesuva), évalué pour le contrôleur de la source ;
   * `except` : « except it's a Pirate in addition to its other types and it has "…" » ; `tapped` : « enter tapped as a copy » (Vesuva).
   */
  | { kind: "enterAsCopy"; yours: boolean; keepOthers: boolean; /** Vesuvan Shapeshifter : le même choix quand il est retourné face visible, et la copie dure jusqu'à ce qu'il soit retourné face cachée. */ jusquaFaceCachee?: true; /** Cursed Mirror : « As ~ enters, you may have it become a copy of … until end of turn » : redevient elle-même au nettoyage (514.2). */ untilEndOfTurn?: boolean; opponents?: boolean; vehicleCrew?: number; filter?: PermanentFilter; except?: CopyExcept; tapped?: boolean; /** The Master, Formed Anew : « a creature card in exile with a takeover counter on it » (une carte exilée, pas un permanent). */ exileCounter?: string; /** Body Double : « any creature card in a graveyard » (`own` : « your graveyard » ; `mortCeTour` : « put there from the battlefield this turn »). */ cimetiere?: { type: string; own?: true; mortCeTour?: true; /** The Fourteenth Doctor : « that was put there from your library this turn ». */ deBibliotheque?: true }; /** The Mimeoplasm : « you may exile two creature cards from graveyards. If you do, it enters as a copy of one of those cards with … +1/+1 counters … equal to the power of the other card ». */ graveyardPair?: boolean; /** Protean Raider : « Raid — If you attacked this turn, you may have ~ enter as a copy of … » : sans cette condition, aucun choix de copie. */ when?: StaticCondition; /** Superior Spider-Man : « When you do, exile that card » (la carte copiée, exilée une fois la copie faite). */ exileCopied?: true; /** Undercover Operative (marqueur de bouclier si on contrôle la créature copiée), Dominion Saboteur (les mêmes marqueurs que le permanent copié), Hulking Metamorph (sa propre force et endurance imprimées). */ extra?: { /** Vizier of Many Faces : « except if ~ was embalmed, the token has no mana cost, it's white, and it's a Zombie in addition to its other types ». */ embaume?: true; shieldIfControl?: true; copyCounters?: true; /** Wall of Stolen Identity : « When you do, tap the copied creature and it doesn't untap … ». */ gelerCopie?: true; ptDeSoi?: true; /** Vesuvan Doppelganger : « except it doesn't copy that creature's color » : la couleur imprimée de la source. */ couleurDeSoi?: true; /** The Fourteenth Doctor : « If you do, it gains haste until end of turn ». */ celerite?: true } }
  /**
   * Essence of the Wild : « Creatures you control enter as a copy of this creature » ; Infinite Reflection : « Nontoken creatures you
   * control enter as a copy of enchanted creature » (614.1c, appliqué en premier parmi les remplacements d'arrivée hors contrôle : 616.1c).
   */
  | { kind: "othersEnterAsCopy"; of: "self" | "enchanted"; nontoken: boolean }
  /**
   * Effet continu des couches 4 à 7b sur un groupe de permanents (613.1d, 613.4b) :
   * « Lands you control are every basic land type in addition to their other types » (Dryad of the Ilysian Grove),
   * « Nonbasic lands are Mountains » (Blood Moon), « Non-Archon creatures have base power and toughness 3/3 »,
   * « All creatures lose all abilities and have base power and toughness 1/1 ».
   * `addSubtypes` : sous-types ajoutés (« chosen » : le type choisi par la source ; « basicLandTypes » : les cinq) ;
   * `setSubtypes` : sous-types fixés (un terrain qui devient un type de terrain de base perd ses capacités, 305.7).
   */
  | { kind: "layered"; filters: PermFilter[]; /** Curse of Conformity : « … and lose all creature types » (couche 4). */ perdTypesDeCreature?: true; /** Maskwood Nexus : « are every creature type » (couche 4, comme un Changelin ; vaut aussi pour les sorts de créature lancés). */ everyCreatureType?: boolean; /** Conspiracy : les types ajoutés remplacent les types de créature. */ remplaceTypesCreature?: boolean; /** Arcane Adaptation : « The same is true for creature spells you control … ». */ sortsAussi?: boolean; /** Dune Chanter : « Lands you control and land cards you own that aren't on the battlefield are … » (`ligneHorsChamp`). */ cartesDeTerrainAussi?: true; addTypes?: string[]; addSubtypes?: string[] | "chosen" | "basicLandTypes"; setSubtypes?: string[]; basePT?: { power: number; toughness: number } | "manaValue"; /** Maha, Its Feathers Night : « have base toughness 1 » (couche 7b, l'autre valeur ne change pas). */ basePartielle?: { power?: number; toughness?: number }; loseAbilities?: boolean; /** Toxicrene : « All lands have "{T}: Add one mana of any color" and lose all other abilities » (capacités données par la couche 6, après la perte). */ grantText?: string[]; /** Starfield of Nyx : « As long as you control five or more enchantments, … ». */ when?: StaticCondition; /** Archetypes : « Creatures your opponents control lose deathtouch and can't have or gain deathtouch » (couche 6 ; `forbid` : aucun effet ne le redonne). */ loseKeywords?: string[]; forbid?: boolean; /** Secret Arcade : « … and permanent spells you control are enchantments … » (les sorts de permanent sur la pile aussi). */ spellsToo?: boolean }
  /** Control Magic : « You control enchanted creature. » (couche 2, 613.1b). */
  | { kind: "controlAttached"; /** Fealty to the Realm : le monarque, pas le contrôleur de l'Aura. */ monarch?: boolean }
  | { kind: "becomes"; typeLine: string; power: string; toughness: string; keywords: string[]; colors?: string[]; name?: string; /** Lignify : seuls les types de créature changent, les autres types restent. */ keepTypes?: boolean; /** Swift Reconfiguration : un Véhicule (ses capacités et ses caractéristiques restent) avec cet équipage. */ vehicleCrew?: number; /** Imprisoned in the Moon : capacités données (couche 6, après la perte des autres). */ grantText?: string[] };


/** « … in addition to its other colors and types » (`forme-en-plus.ts`) : ce que l'effet ajoute aux couches 4, 5 et 7b, en plus des sous-types (`addTypes`). */
export interface StatiqueEnPlus {
  /** Types de carte ajoutés (couche 4). */
  addCardTypes?: string[];
  /** Nylea's Presence : les cinq types de terrain de base (305.6). */
  tousTerrains?: true;
  legendary?: true;
  /** Glittering Frost : « Enchanted land is snow » : supertypes ajoutés (couche 4). */
  addSupertypes?: string[];
  /** Melting : « are no longer snow » : supertypes retirés (couche 4). */
  retireSupertypes?: string[];
  /** Shifting Sky : « are the chosen color » : la couleur choisie par la source (`chosenType`) remplace les leurs (couche 5). */
  couleurChoisie?: true;
  /** Couleurs ajoutées (105.3), ou qui remplacent les siennes (couche 5). */
  addColors?: string[];
  setColors?: string[];
  basePT?: { power: number; toughness: number };
  loseAll?: boolean;
}

/** Quelles créatures un bloqueur doit être : le filtre (couleur, type…) ET, s'il y en a, l'un des mots-clés (« creatures with flying or reach »). */
export interface BlockerMatch {
  filter?: PermFilter;
  /** Mots-clés de combat, capitalisés comme `hasKeyword` (« Flying », « Reach »). */
  keywords?: string[];
  /** Doorman, Elven Riders : « creatures with power 2 or less and/or Walls » : ou l'un de ces autres groupes. */
  ou?: BlockerMatch[];
  /** Tadeas : « creatures with greater power » (que la créature qui porte la restriction). */
  plusForte?: true;
}


/** Quels permanents un effet statique touche ou compte (« other legendary creatures you control »). */
export interface PermFilter {
  /** « suspected Skeletons » (701.60). */
  suspecte?: true;
  /** « a permanent with mana value 4 or greater » (Ascendant Packleader) : valeur de mana au moins égale. */
  valeurMin?: number;
  /** Types de carte exigés, tous à la fois (« artifact creatures ») ; vide : tout permanent. */
  types: string[];
  /** Types de carte exclus (« nonland permanents »). */
  notTypes?: string[];
  /** Pas la source elle-même. */
  others?: boolean;
  /** La source seulement (Sylvan Advocate : « this creature and land creatures you control get +2/+2 »). */
  self?: boolean;
  /** Âme liée (702.95) : la source et sa créature appariée, tant qu'elles le sont. */
  paired?: boolean;
  legendary?: boolean;
  nonlegendary?: boolean;
  token?: boolean;
  nontoken?: boolean;
  commander?: boolean;
  /** « Attacking Elves you control » : seulement les créatures qui attaquent. */
  attacking?: boolean;
  /** Blast-Furnace Hellkite : « creatures attacking your opponents » : attaquants qui attaquent un adversaire de la source (un joueur, pas un planeswalker ni une bataille). */
  attackingOpponents?: boolean;
  /** Throatseeker : « unblocked attacking Ninjas » (509.1h : attaquant non bloqué, une fois les blocages déclarés). */
  unblocked?: boolean;
  /** Márton Stromgald : « blocking creature other than ~ » : seulement les créatures qui bloquent. */
  blocking?: boolean;
  /** Rowdy Research : « creatures that attacked this turn » (déclarées attaquantes ce tour, 508.1). */
  attackedThisTurn?: boolean;
  /** Deathleaper : « creatures you control that entered this turn » (arrivées ce tour sur le champ de bataille). */
  enteredThisTurn?: boolean;
  /** Comme dans les filtres d'effets : pas volé depuis son arrivée. */
  enteredUnder?: boolean;
  /** Saryth : « Other tapped creatures you control » / « Other untapped creatures you control ». */
  tapped?: boolean;
  untapped?: boolean;
  /** Ce type de créature (ou de permanent : « Equipment »). */
  subtype?: string;
  /** Hors-la-loi (700.12) : l'un de ces types de créature. */
  anySubtype?: string[];
  /** Kor Castigator : « Eldrazi Scions » : ce second type de créature aussi. */
  aussiSousType?: string;
  /** « Enchanted creatures you control » / « Equipped creatures you control » : au moins une Aura / un Équipement attaché. */
  enchanted?: boolean;
  /** Eriette of the Charmed Apple : « enchanted by an Aura you control » : l'une de ces Auras est contrôlée par le contrôleur de la source. */
  enchantedByYou?: true;
  /** Giant Turtle, Halls of Mist : « that attacked during their controller's last turn » (le dernier tour terminé de son contrôleur). */
  attaqueAuDernierTour?: true;
  equipped?: boolean;
  /** Combadge : « with a Communicator attached to it » : un permanent attaché de ce sous-type. */
  porte?: string;
  /** Le type choisi en arrivant par la source. */
  chosenType?: boolean;
  /** Caged Sun, Hall of Triumph : la couleur choisie en arrivant par la source (`chosenType` de la source). */
  chosenColor?: boolean;
  /** Petrified Hamlet : « Lands with the chosen name » (`chosenType` de la source). */
  nomChoisi?: true;
  /** L'une de ces couleurs. */
  colors?: string[];
  /** Elephant Grass : « Nonblack creatures » : aucune de ces couleurs. */
  notColors?: string[];
  /** « creature and/or Vehicle » (Born to Drive) : ce sous-type convient aussi, sans le type exigé. */
  orSubtype?: string;
  /** « a Ring-bearer » : le porteur de l'Anneau d'un joueur (701.54e). */
  ringBearer?: true;
  /** « Nonbasic lands » : sans le supertype de base. */
  nonbasic?: boolean;
  /** « snow permanents », « nonsnow creatures » : supertype Snow (205.4a). */
  snow?: boolean;
  nonsnow?: boolean;
  /** Hagra Mauling : « basic lands ». */
  basic?: boolean;
  /** « Non-Archon creatures » : sans ce type de créature. */
  notSubtype?: string;
  /** « creature you control with a +1/+1 counter on it » (Hamza) : au moins un marqueur de ce genre. */
  withCounter?: string;
  /** Arcus Acolyte : « each other creature you control without a +1/+1 counter on it ». */
  sansMarqueur?: string;
  /** Thunderclap Wyvern : « creatures you control with flying » : porte l'un de ces mots-clés (`without` : n'en porte aucun). */
  withKeyword?: { keywords: string[]; without?: boolean };
  /** Maze Glider : « multicolored creatures you control » (105.2) : au moins deux couleurs. */
  multicolored?: boolean;
  /** Vannifar, Evolved Enigma : « colorless creature you control » (105.2c) : aucune couleur. */
  colorless?: boolean;
  /** Secret Plans : « Face-down creatures you control » (`true`) ; Whisperwood Elemental : « face-up » (`false`). */
  faceDown?: boolean;
  /** Goblin Mutant : « creature with power 3 or greater » : force (ou endurance) actuelle au moins / au plus N. */
  stat?: { stat: "power" | "toughness"; cmp: "ge" | "le"; n: number };
  /** Lovestruck Beast : « a 1/1 creature » (force et endurance exactes). */
  exactPT?: { power: number; toughness: number };
  /** Wave Goodbye, Damning Verdict : sans marqueur (`none`), avec un marqueur quelconque (`any`). */
  counters?: "none" | "any";
  /** Bothersome Quasit : créature provoquée (701.15). */
  goaded?: boolean;
  /** Nephilim Epochal : « monocolored creatures » (105.2) : exactement une couleur. */
  monocolored?: boolean;
  /** Matt Murdock, Iron Man : permanent modifié (700.9). */
  modified?: boolean;
  /** Folk Hero : « Commander creatures you own » : appartient au contrôleur de la source (propriétaire, pas contrôleur). */
  owned?: boolean;
  /** Don Andres, the Renegade : « creature you control but don't own » : son propriétaire n'est pas le contrôleur de la source. */
  notOwned?: boolean;
  /** Banish to Another Universe : « historic permanents » (700.6 : artefact, légendaire ou Saga). */
  historic?: boolean;
  /** Azure Fleet Admiral : « creatures the monarch controls » (le monarque, 724). */
  monarchControls?: boolean;
  /** Archangel of Strife : « creatures controlled by players who chose war » (`choixDesJoueurs` de la source). */
  joueurAChoisi?: string;
  /** « artifact and/or enchantment you control », « Squirrels, Bats, Lizards, and Rats » : au moins un de ces groupes (en plus des autres critères). */
  anyOf?: PermFilter[];
  /** Strata Scythe : « land … with the same name as the exiled card » : une carte exilée par la source (607.2a). */
  nomExile?: true;
  /** Timberpack Wolf : « creature you control named ~ » (`~` : le nom de la source, 201.2). */
  named?: string;
  /** Sword of the Squeak : « with base power or toughness 1 » (208.4b : couches 7a et 7b). */
  basePTIs?: number;
  /** Zinnia, Bess : « with base power 1 », « with base power and toughness 1/1 » (208.4b). */
  base?: { power: number; toughness?: number };
  /** Mocking Doppelganger : « with the same name as ~ » (201.2 ; face cachée : aucun nom, 708.2). */
  memeNomQueLaSource?: true;
  /** Baeloth : « with power less than ~'s power ». */
  forceSousLaSource?: true;
  /** Sage's Reverie : « Aura you control that's attached to a creature ». */
  attachedToCreature?: boolean;
  /** Tsabo's Web : « land with an activated ability that isn't a mana ability » (602.1 : au moins une capacité activée qui n'est pas de mana). */
  withNonManaActivated?: boolean;
  /** Hero of the Dunes : « creatures you control with mana value 3 or less » (202.3). */
  valeur?: { cmp: "ge" | "le"; n: number };
  /** Void Winnower : « creatures with even mana values » (0 est pair). */
  valeurPaire?: true;
  /** Favor of the Mighty : « with the greatest mana value » : aucune autre créature n'a une valeur de mana plus grande. */
  plusGrandeValeur?: true;
  /** Boarded Window : « creatures attacking you » (`source` : le contrôleur de la source) ; Triarch Stalker : « attacking the last chosen player » (`choisi`). */
  attaque?: "source" | "choisi" | /** Curse of Hospitality : « creatures attacking enchanted player ». */ "enchante";
  /** Muraganda Petroglyphs : « creatures with no abilities » : ni imprimée, ni reçue (une créature face cachée aussi). */
  sansCapacite?: true;
  /** Mutagen Connoisseur : « transformed permanent you control » (701.27) : sa face arrière est visible. */
  transforme?: true;
  /** À qui sont les permanents (par rapport au contrôleur de la source). */
  whose: "you" | "opponents" | "all" | /** Khorvath Brightflame : « Knights your team controls » (810.1 : ce joueur et ses coéquipiers). */ "equipe" | /** Curse of Death's Hold : « creatures enchanted player controls » : le joueur que la source enchante (303.4). */ "enchante";
}


/** D'où viennent des capacités activées prêtées (`imprintAbilities`). */
export interface ActiveesPretees {
  zone: "cimetieres" | "tonCimetiere" | "dessus" | "exileAvecElle" | /** Drana and Linvala : les créatures des adversaires. */ "creaturesAdverses" | /** Manascape Refractor : les terrains du champ de bataille. */ "terrains" | /** Rex, Mairsil : les cartes en exil qui portent `marqueur`. */ "exilMarque";
  type?: string;
  marqueur?: string;
  /** « cards you own ». */
  aToi?: true;
}

/** Le genre des cartes comptées dans une zone (`CountSpec` « cards »). */
export interface CardCount {
  /** Tous ces types (« artifact creature »). */
  types?: string[];
  /** L'un de ces types (« instant and sorcery cards »). */
  anyTypes?: string[];
  /** Avec `anyTypes` : « … and/or have an Adventure » (715). */
  orAdventure?: boolean;
  notTypes?: string[];
  subtype?: string;
  /** Lettre de la couleur (Crypt of Agadeem : « black creature card »). */
  color?: string;
  /** « cards named ~ » (`~` : le nom de la source). */
  named?: string;
  /** Slime Against Humanity : « that are Oozes or are named ~ » (avec `subtype` : l'un ou l'autre). */
  ouNommee?: true;
  /** Zenith Flare : « with a cycling ability ». */
  cycling?: boolean;
  /** Pas la source elle-même. */
  other?: boolean;
}

/** Un nombre lu dans le texte : « for each … », « where X is the number of … ». */
export type CountSpec =
  /**
   * Cartes d'une ou plusieurs zones (`statics-decomptes.ts`, comme les genres suivants) : « instant and sorcery cards in all graveyards », « cards you own in exile »,
   * « cards in all players' hands ». `measure` : la somme ou le maximum d'une valeur au lieu du nombre.
   */
  | { kind: "cards"; zones: ("graveyard" | "exile" | "hand" | "library")[]; whose: "you" | "opponents" | "all"; card: CardCount; measure?: "totalMv" | "greatestMv" | "distinctMv" | "totalPower" | "greatestPower" }
  /** Prophet of the Scarab : « … or …, whichever is greater ». */
  | { kind: "max"; parts: CountSpec[] }
  /** Viseling : « the number of cards in their hand minus 4 » (peut être négatif, 107.1b). */
  | { kind: "minus"; a: CountSpec; b: CountSpec }
  /** Elturel Survivors, Death's Approach : un décompte chez le joueur défenseur (« lands defending player controls ») ou chez le contrôleur de l'objet enchanté (« its controller's graveyard »). */
  | { kind: "chez"; joueur: "defenseur" | "controleurHote"; de: CountSpec }
  /** Golden-Tail Trainer, Hedron Matrix : une valeur de la source (« ~'s power ») ou de l'objet auquel elle est attachée (« equipped creature's power »). */
  | { kind: "valeurDe"; objet: "source" | "hote" | /** Drach'Nyen, Phyrexian Ingester : la carte exilée par la source (607.2a). */ "exilee"; stat: "power" | "toughness" | "manaValue" }
  /** Kinbinding, Ellyn Harbreeze : les permanents arrivés sous votre contrôle ce tour, partis depuis ou non (journal du tour). */
  | { kind: "arrivesCeTour"; filtre: PermanentFilter }
  /** Omnath, Locus of Mana : « for each unspent green mana you have ». */
  | { kind: "manaVertEnReserve" }
  /** Ozai : « unspent mana » de toutes sortes. */
  | { kind: "manaEnReserve" }
  /** Shadow of Mortality : la différence entre ton total de PV de départ et ton total actuel (0 si tu en as plus). */
  | { kind: "vieSousDepart" }
  /** Tam : « planeswalker types among planeswalkers you control » (205.3j). */
  | { kind: "typesPlaneswalker"; filter: PermFilter }
  /** Odric, Blood-Cursed : « abilities from among flying, … found among creatures you control ». */
  | { kind: "motsClesParmi"; mots: string[]; filter: PermFilter }
  /** Chandra's Incinerator : « noncombat damage dealt to your opponents this turn ». */
  | { kind: "blessuresHorsCombat" }
  /** « half your life total, rounded up » (107.1a). */
  | { kind: "half"; of: CountSpec; up?: boolean }
  /** « your speed » (702.179). */
  | { kind: "speed" }
  /** « the highest life total among all players », « the greatest number of creatures a player controls » (`filter` lu « you control »). */
  | { kind: "most"; stat: "life" | "hand" | "drawn" | "permanents"; opponents?: boolean; filter?: PermFilter }
  /** Neheb : « 1 life your opponents have lost this turn ». */
  | { kind: "lifeLostBy"; whose: "opponents" | "all" }
  /** Historique du tour du contrôleur (`all` : de tous les joueurs) : cartes défaussées, permanents sacrifiés, créatures non-jetons arrivées, attaquants déclarés, blessures reçues. */
  | { kind: "turnCount"; what: "discarded" | "sacrificed" | "sacrificedTypes" | "nontokenCreaturesEntered" | "handOrLibraryToGraveyard" | "attackedWith" | "damageTaken" | /** The Mycotyrant (700.11). */ "descended"; all?: boolean; /** Notorious Throng : le total de vos adversaires. */ adversaires?: true }
  /** Kurbis : « the amount of mana spent to cast it ». */
  | { kind: "manaSpentOnSelf"; /** Clay Champion : « for each {G}{G} spent to cast it » (combien de fois ces symboles sont couverts). */ symbols?: string }
  /** Sorts lancés ce tour, filtrés (« other instant and sorcery spell you've cast this turn », « spell your opponents have cast this turn ») ; `others` : sauf la source. */
  | { kind: "spellsCast"; whose: "you" | "opponents" | "all"; others?: boolean; types?: string[]; notTypes?: string[]; notFromHand?: boolean; totalMv?: boolean; /** Rootha : la plus grande valeur de mana. */ greatestMv?: true }
  /** Vren, the Relentless : « creatures that were exiled under your opponents' control this turn ». */
  | { kind: "exilesCeTour"; filtre: PermanentFilter }
  /** Lunar Insight : « different mana value among nonland permanents you control ». */
  | { kind: "distinctManaValues"; filter: PermFilter }
  /** Perrie : « different kinds of counters among permanents you control ». */
  | { kind: "counterKinds"; filter: PermFilter }
  /** Loot : « card types among other nonland permanents you control ». */
  | { kind: "typesAmong"; filter: PermFilter }
  /** Saavik : « creature types among non-Borg creatures you control » (205.3m ; un Changelin les a tous). */
  | { kind: "typesCreatureParmi"; filter: PermFilter }
  /** Littjara Kinseekers : le plus grand nombre de ces créatures qui ont un même type (« three or more creatures that share a creature type »). */
  | { kind: "memeType"; filter: PermFilter }
  /** Endless Atlas : « three or more lands with the same name » (le plus grand nombre de ces permanents qui portent un même nom). */
  | { kind: "memeNom"; filter: PermFilter }
  /** Coat of Arms : « for each other creature on the battlefield that shares a creature type with it » (« it » : la créature touchée ; évalué dans la couche 7c). */
  | { kind: "partageurs"; filter: PermFilter }
  /** Moraug : « for each time it has attacked this turn » (par créature). */
  | { kind: "foisAttaque" }
  /** Diligent Zookeeper : « for each of its creature types, to a maximum of 10 » (ceux de la créature touchée). */
  | { kind: "typesDeLObjet"; max: number }
  /** Chroma : « red mana symbols in the mana costs of permanents you control » (sans ce qui ne modifie que la dévotion). */
  | { kind: "manaSymbols"; color: string; in: "permanents" | "graveyard" }
  /** « opponent who controls fewer creatures than you », « players who control at least two more lands than you », « opponent who has less life than you ». */
  | { kind: "playersCompared"; opponents?: boolean; stat: "life" | "hand" | "permanents"; filter?: PermFilter; cmp: "more" | "fewer"; by?: number }
  /** Summon: Yojimbo : « opponents who control a creature with power 4 or greater ». */
  | { kind: "playersControlling"; opponents?: boolean; filter: PermFilter }
  /** Estinien : « opponents who were dealt combat damage by ~ or a Dragon this turn ». */
  | { kind: "opponentsCombatDamagedBy"; orSubtype: string }
  /** Pack Attack : « players being attacked ». */
  | { kind: "playersAttacked" }
  /** Master's Councillors : « graveyard with seven or more cards in it ». */
  | { kind: "graveyardsAtLeast"; min: number }
  /** Knight of New Alara : « +1/+1 for each of its colors » : les couleurs de chaque permanent touché (lu par la couche 7c, comme `ownCounters`). */
  | { kind: "ownColors" }
  /** The Swarmlord : « for each time you've cast your commander from the command zone this game » (total, tous vos commandants). */
  | { kind: "commanderCasts" }
  /** Ulamog, the Defiler : « the greatest mana value among cards in exile » (toutes les cartes exilées, de tous les joueurs). */
  | { kind: "greatestExileMv" }
  | { kind: "permanents"; filter: PermFilter }
  /** Omnath : le mana non dépensé de la réserve du contrôleur. */
  | { kind: "manaFlottant" }
  /** « color among permanents you control » */
  | { kind: "colors"; filter: PermFilter }
  /** « cards in your hand » */
  | { kind: "hand" }
  /** « (creature) cards in your graveyard » */
  | { kind: "graveyard"; types: string[]; /** `single` : Swimmer in Nightmares, « ten or more cards in a single graveyard » (le plus rempli des cimetières). */ whose: "you" | "all" | "single" | /** Sewer Nemesis : le joueur choisi par la source (0 s'il n'y en a pas). */ "chosen"; subtype?: string; /** « instant and sorcery cards » : l'un ou l'autre des types (au lieu de tous). */ anyOf?: boolean; /** « noncreature, nonland cards » : aucun de ces types. */ notTypes?: string[]; /** Boneyard Mycodrax : « other creature cards in your graveyard » (la source elle-même exclue). */ other?: boolean }
  /** Oskar : « different mana value among cards in your graveyard » ; Eris : « … among instant and sorcery cards in your graveyard » (`types` : l'un de ces types). */
  | { kind: "graveyardManaValues"; types?: string[] }
  /** Niko Defies Destiny : « foretold card you own in exile » (702.143d : présagée et encore en exil). */
  | { kind: "presagees" }
  /** Sentry Bot : « creature attacking you » (créatures qui attaquent le contrôleur lui-même). */
  | { kind: "attackingYou" }
  /** Cavern-Hoard Dragon : « the greatest number of artifacts an opponent controls » (le plus grand nombre chez un même adversaire). */
  | { kind: "opponentMostPermanents"; filter: PermFilter }
  /** Domaine : « basic land type among lands you control ». */
  | { kind: "domain" }
  /** Avatar of Growth : « opponent you have » (adversaires encore dans la partie). */
  | { kind: "joueurs" }
  | { kind: "opponents"; /** Glissa's Retriever : « opponents who have three or more poison counters ». */ poisonAtLeast?: number; /** Rose, Cutthroat Raider : « opponent you attacked » (ce tour, attaqué lui-même et non un de ses planeswalkers). */ attacked?: boolean; /** Melee : « opponent you attacked with a creature this combat » (joueurs attaqués eux-mêmes par ses créatures pendant le combat en cours). */ attackedThisCombat?: boolean; /** Anya : « opponent whose life total is less than half their starting life total ». */ belowHalfStarting?: boolean; /** Smuggler's Share : « opponent who drew two or more cards this turn ». */ drewAtLeast?: number; /** « … who had two or more lands enter the battlefield under their control this turn ». */ landsAtLeast?: number }
  /** « the number of Elves you control plus the number of Elf cards in your graveyard » (Abomination of Llanowar) */
  | { kind: "sum"; parts: CountSpec[] }
  /** « the greatest power among creatures you control », « the total power of creatures you control » */
  | { kind: "power"; filter: PermFilter; total: boolean; /** Ghalta the Immovable : « the greatest toughness among creatures you control ». */ toughness?: boolean }
  /** « cards exiled with it » (Unlicensed Hearse) */
  | { kind: "exiledWith"; /** Negative Zone Portal : « creature cards exiled with ~ ». */ type?: string }
  /** Centaur of Attention : « the greatest number of stored results on it of the same value » (706.8). */
  | { kind: "desGardesPareils" }
  /** « the total mana value of noncreature artifacts you control » (Metalwork Colossus) */
  | { kind: "manaValue"; filter: PermFilter }
  /** Dragon Man : « the greatest mana value among noncreature permanents you control and noncreature cards in your graveyard ». */
  | { kind: "greatestManaValue"; permanents: PermFilter; /** Absent : seuls les permanents comptent (Sunderflock : « the greatest mana value among Elementals you control »). */ graveyardNotTypes?: string[] }
  /** Délire : « N or more card types among cards in your graveyard » : le nombre de types de cartes différents dans votre cimetière (205.2a). */
  /** Bell Borca : « the greatest number noted for it this turn » (valeur de mana des cartes exilées pendant qu'il est sur le champ de bataille). */
  | { kind: "notedExileMv" }
  | { kind: "graveyardTypes"; /** Pyrogoyf, Tarmogoyf : « among cards in all graveyards ». */ all?: boolean; /** Nighthawk Scavenger : « among cards in your opponents' graveyards ». */ opponents?: boolean }
  /** Nighthawk Scavenger : « 1 plus the number of … » (constante d'une somme). */
  | { kind: "fixed"; n: number }
  /** Door of Destinies : « for each charge counter on this artifact » (marqueur en minuscules, comme dans `counters`). */
  | { kind: "selfCounters"; counter: string }
  /** Blitzball Stadium : « for each kind of counter on it » : le nombre de genres de marqueurs différents sur la source. */
  | { kind: "selfCounterKinds" }
  /** Toxrill : « -1/-1 for each slime counter on them » : les marqueurs de chaque permanent touché (lu par couche 7c, pas par `countValue`). */
  | { kind: "ownCounters"; counter: string }
  /** Groupe (700.8) : « creature in your party » (au plus un Clerc, un Voleur, un Guerrier et un Magicien). */
  | { kind: "party" }
  /** Misty Salon : « the number of unlocked doors among Rooms you control » ; `noms` : « different names among unlocked doors of Rooms you control » (Promising Stairs). */
  | { kind: "portesOuvertes"; noms?: true }
  /** Hot Pursuit : « two or more players have lost the game ». */
  | { kind: "playersLost" }
  /** Marqueurs d'un joueur : « experience counter you have » (Kelsien), « poison counter your opponents have » (Vishgraz). */
  | { kind: "playerCounters"; counter: string; whose: "you" | "opponents" }
  /** « the amount of life you gained this turn », « 1 life you gained this turn » (Licia). */
  | { kind: "lifeGainedThisTurn" }
  /** « the amount of life you lost this turn », « the life you've lost this turn » (Greven, Mortarion). */
  | { kind: "lifeLostThisTurn" }
  /** Blaster Hulk : « {E} you've paid or lost this turn ». */
  | { kind: "energySpentThisTurn" }
  /** « your life total ». */
  | { kind: "lifeTotal" }
  /** You Will Know True Suffering : « your commander's mana value » (903.3e : où qu'il soit ; avec deux commandants, la plus grande). */
  | { kind: "commanderManaValue"; /** Stinging Study : seulement sur le champ de bataille ou dans la zone de commandement. */ visible?: boolean; /** « a commander » sans « greatest » : le joueur choisit lequel. */ choose?: boolean }
  /** Mortal Flesh Is Weak : « the lowest life total among your opponents » (`highest` : « the highest … »). */
  | { kind: "opponentLife"; which: "lowest" | "highest" }
  /** Dévotion (700.5) : « your devotion to black », « … to black and red » (symboles de mana des permanents que vous contrôlez). */
  | { kind: "devotion"; colors: string[] }
  /** « differently named lands you control » (Field of the Dead, Myriad Landscape). */
  | { kind: "namedLands" }
  /** Impact Resonance : « the greatest amount of damage dealt by a source to a permanent or player this turn ». */
  | { kind: "plusGrandesBlessures" }
  /** Liliana's Contract : « four or more Demons with different names » (noms distincts parmi les permanents du filtre). */
  | { kind: "namedPermanents"; filter: PermFilter }
  /** « card you've drawn this turn » (Inspired Fire). */
  | { kind: "drawnThisTurn" }
  /**
   * « Aura attached to it », « Equipment attached to it », « Aura and Equipment attached to it » : les permanents attachés
   * à la créature que la source enchante ou équipe (Strong Back, Golem-Skin Gauntlets), sinon à la source elle-même (Kor Spiritdancer).
   */
  | { kind: "attached"; subtypes: string[] }
  /** Adversaires qui ont perdu des PV ce tour, ou à qui des blessures ont été infligées ce tour. */
  | { kind: "opponentsHurt"; how: "lostLife" | "dealtDamage" }
  /** « creature that died this turn », « … under your control this turn », « Zubera that died this turn ». */
  | { kind: "diedThisTurn"; whose?: "you" | "opponents"; subtype?: string; /** « the total power of Daleks that died this turn » : la somme des forces au lieu du nombre. */ totalPower?: boolean; /** Gadrak : « nontoken creature that died this turn ». */ nontoken?: boolean; /** Fresh Meat : « creature put into your graveyard from the battlefield this turn » (cartes possédées, et non contrôlées). */ owned?: boolean }
  /** Aetherflux Reservoir, Volcanic Torrent : « spell you've cast this turn » (sorts lancés ce tour par le contrôleur, celui-ci compris). */
  | { kind: "spellsCastThisTurn"; /** Impending Flux : seulement les sorts lancés d'ailleurs que de la main. */ notFromHand?: boolean }
  /** Golden Ratio : « different power among creatures you control » (forces distinctes parmi les permanents du filtre). */
  | { kind: "distinctPowers"; filter: PermFilter }
  /** Strefan : « player who lost life this turn » ; Vivien's Stampede : « player who was dealt combat damage this turn » ; Tymna : « opponents that were dealt combat damage this turn ». */
  | { kind: "playersHurt"; how: "lostLife" | "combatDamage"; /** Seulement les adversaires. */ opponents?: boolean }
  /** Wight of Precinct Six : « creature card in your opponents' graveyards ». */
  | { kind: "opponentsGraveyards"; types: string[] }
  /** Wolfcaller's Howl : « your opponents with four or more cards in hand ». */
  | { kind: "opponentsHandAtLeast"; min: number }
  /** Rose Tyler : « suspended card you own » (702.62b). */
  | { kind: "suspended" }
  /** Kate Stewart : « time counters among permanents you control ». */
  | { kind: "countersAmong"; counter: string; filter: PermFilter }
  /** Lumbering Megasloth : « each counter among players and permanents » (tous les marqueurs, de tous les genres, sur les joueurs et sur les permanents). */
  | { kind: "countersEverywhere" };


/** Conditions de `statics-conditions-tour.ts` : faits du tour (`GameState.journalTour`), sorts lancés, comparaisons, état de la source. */
export type ConditionTour =
  /**
   * Nombre de faits du tour : « two or more nonland permanents entered the battlefield under your control this turn » (`arrive`),
   * « a permanent you controlled left the battlefield this turn » (`part`, `vers` : la zone d'arrivée), « a card left your graveyard » (`cimetiere`),
   * « you sacrificed a Food » (`sacrifie`), « you put a counter on a creature » (`marqueur`)… `autre` : « another » (pas la source).
   */
  | { kind: "journal"; fait: FaitDuTour["k"]; filtre?: PermanentFilter; qui?: "you" | "opponent"; proprietaire?: "you"; vers?: Zone; autre?: true; /** Le genre du marqueur, ou le résultat du dé. */ genre?: string; /** « on ~ » : la source elle-même. */ source?: true; /** Churning Reservoir : le permanent parti portait un marqueur de ce genre. */ avecMarqueur?: string; /** Fairgrounds Trumpeter : le contrôleur du permanent marqué. */ chez?: "you"; /** Intermediate Chirography : le permanent parti était modifié. */ modifie?: true; /** Summoning Trap, Cobra Trap : l'auteur du fait (le sort contré, le permanent détruit) est un adversaire. */ par?: "opponent"; min?: number; max?: number }
  /** « you've cast three or more instant and sorcery spells this turn », « you haven't cast a spell from your hand this turn », « an opponent cast a blue and/or black spell this turn ». */
  | { kind: "sortsLances"; /** « another … spell » : pas le sort de la source. */ autre?: true; qui: "you" | "opponent"; types?: string[]; deLaMain?: true; minMv?: number; couleurs?: string[]; min?: number; max?: number; /** Ertai's Scorn : « an opponent cast two or more spells » : un seul adversaire doit atteindre le seuil. */ parJoueur?: true }
  /** Land Grant : « you have no land cards in hand » (sous un `not`) : une carte de ce type dans la main du contrôleur. */
  | { kind: "handHas"; cardType: string }
  /** Meute (Battle Cry Goblin) : « you attacked with creatures with total power 6 or greater this combat ». */
  | { kind: "forceAttaque"; min: number }
  /** « you have more life than an opponent », « you have more cards in hand than each opponent », « you have the most life or are tied for most life ». */
  | { kind: "plusQue"; stat: "life" | "hand"; que: "opponent" | "eachOpponent" | "tied" }
  /** Nether Spirit : seule carte de créature du cimetière ; Ashen Ghoul : N cartes de créature ou plus au-dessus d'elle. */
  /** Wild Dogs, Sokenzan Renegade, Wild Mammoth : « a player has more life than each other player » (un seul joueur en tête). */
  | { kind: "enTete"; de: "vie" | "main" | PermanentFilter }
  /** Might Makes Right : « you control each creature on the battlefield with the greatest power ». */
  | { kind: "plusFortes" }
  | { kind: "cimetiereSource"; seule?: true; auDessus?: number }
  /** « ~ is renowned », « ~ isn't suspected », « ~ dealt damage to an opponent this turn », « ~ isn't a creature ». */
  | { kind: "etatSource"; etat: /** Skyway Robber : elle s'est échappée (702.138b). */ "echappee" | "renowned" | "suspected" | "monstrous" | "blesseAdversaire" | "creature" | /** Progenitor Mimic : « if ~ isn't a token ». */ "token" | /** Les enchantements endormis (Hidden, Opal, Veiled) : « if ~ is an enchantment ». */ "enchantment" }
  /** « enchanted creature's power is 4 or greater », « enchanted permanent is tapped » : le permanent auquel la source est attachée. */
  | { kind: "hote"; filtre: PermanentFilter };

/** Conditions de `statics-conditions-en-plus.ts` : état de la source ou d'un permanent, dessus de la bibliothèque, couleur la plus commune. */
export type ConditionEnPlus =
  /** Les Djinns d'Invasion : « green is the most common color among all permanents or is tied for most common ». */
  | { kind: "couleurCommune"; color: string }
  /** « the top card of your library is a creature card » (regardée par le jeu, sans être révélée : 401). */
  | { kind: "dessus"; card: CardCount }
  /** Keen-Eyed Curator : « four or more card types among cards exiled with ~ ». */
  | { kind: "typesExiles"; min: number }
  /** « you control a creature with three or more level counters on it » (`*` : des marqueurs de tous genres). */
  | { kind: "avecMarqueurs"; filter: PermFilter; counter: string; min: number }
  /** Oculus Whelp : « you control a transformed permanent ». */
  | { kind: "transforme" }
  /** Angrath, the Flame-Chained : « it has mana value 3 or less » (la source elle-même). */
  | { kind: "soiValeurDeMana"; min?: number; max?: number }
  /** Bride's Gown : « an Equipment named X is attached to a creature you control ». */
  | { kind: "attacheA"; named: string }
  /** Sift Through Sands : « you've cast a spell named A and a spell named B this turn ». */
  | { kind: "lanceNomme"; noms: string[] }
  /** « an opponent was dealt noncombat damage this turn ». */
  | { kind: "blessuresHorsCombat" }
  /** Deepway Navigator : « you attacked with three or more Merfolk this turn ». */
  | { kind: "attaquantsDuTour"; subtype: string; min: number }
  /** Kianne : « ~'s power is even » (zéro est pair). */
  | { kind: "forceParite"; paire: boolean }
  /** The Tarrasque : « it was cast ». */
  | { kind: "lance" }
  /** Ruric Thar : « they haven't dealt combat damage yet » (depuis son arrivée). */
  | { kind: "sansBlessureDeCombat" }
  /** Rampaging Cyclops : « two or more creatures are blocking it ». */
  | { kind: "bloquee"; min: number }
  /** Sting : « it's blocking or blocked by a Goblin or Orc ». */
  | { kind: "faceA"; face: string[] };

/** Conditions de `conditions-activation.ts` : « Activate only if … » (602.5b). */
export type ConditionFinDeTour =
  /** « ~ wasn't kicked », « ~ was dealt damage this turn », « ~ regenerated this turn ». */
  | { kind: "sourceCeTour"; quoi: "kicke" | "blessee" | "regeneree" | /** See the Truth : le sort a été lancé d'ailleurs que de la main (une copie n'est pas lancée). */ "horsMain" | /** Starnheim Unleashed (702.143). */ "presagee" }
  /** Bane's Contingency : le sort ciblé (première cible) cible un commandant que tu contrôles. */
  | { kind: "cibleViseTonCommandant" }
  /** Wolverine : « ~ dealt damage to another creature this turn » ; Thirsting Axe : le permanent auquel la source est attachée. */
  | { kind: "aBlesse"; qui: "soi" | "hote"; combat?: true; autre?: true }
  /** Dragon Cultist : une même source que vous contrôliez a infligé au moins N blessures ce tour. */
  | { kind: "sourceABlesse"; min: number }
  /** Rith, Liberated Primeval : une créature ou un planeswalker adverse a reçu des blessures en excès (120.10). */
  | { kind: "excesAdverse" }
  /** Ludevic : « a player other than you lost life this turn ». */
  | { kind: "autrePerteDeVie" }
  /** « you've cast a spell from a graveyard this turn ». */
  | { kind: "sortDepuis"; zone: "graveyard" | "exile" }
  /** Spider-Man 2099, Visions of Phyrexia : terrain joué ou sort lancé d'ailleurs que de la main, ou depuis cette zone. */
  | { kind: "jouee"; horsMain?: true; depuis?: "exile" }
  /** Dimir Strandcatcher : cartes mises dans votre cimetière ce tour, sans celles qui venaient du champ de bataille. */
  | { kind: "cimetiereHorsJeu"; min: number }
  /** Sothera : « a player controls no creatures ». */
  | { kind: "joueurSans"; filtre: PermanentFilter }
  /** Quicksilver Fountain : « all lands on the battlefield are Islands ». */
  | { kind: "terrainsTous"; sousType: string }
  /** High Score : vous contrôlez une créature dont aucune autre ne dépasse la force. */
  | { kind: "laPlusForte" };

/** Conditions de `conditions-entretien.ts` (« At the beginning of … upkeep, if … »). */
export type ConditionEntretien =
  /** « if you lost life last turn » : la condition « this turn », vue à la fin du tour précédent (`GameState.tourPasse`). */
  | { kind: "tourPrecedent"; cond: StaticCondition }
  /** Marchesa, Resolute Monarch : aucune blessure de combat depuis votre dernier tour. */
  | { kind: "sansBlessureDepuis" }
  /** « more lands than each other player ». */
  | { kind: "seulEnTete"; filtre: PermanentFilter }
  /** Avenge : « a player attacked you during their last turn » (`PlayerState.attaquesDernierTour`). */
  | { kind: "attaqueDernierTour" }
  /** « ~ is prepared ». */
  | { kind: "preparee" }
  /** Abzan Beastmaster : aucune créature n'a plus d'endurance que l'une des vôtres. */
  | { kind: "laPlusEndurante" }
  /** Mask of Intolerance : types de terrain de base parmi vos terrains. */
  | { kind: "typesDeBase"; min: number }
  /** Happily Ever After : types de carte parmi vos permanents et les cartes de votre cimetière. */
  | { kind: "typesEnTout"; min: number }
  /** Tovolar : « three or more Wolves and/or Werewolves ». */
  | { kind: "nombreControle"; filtre: PermanentFilter; min: number }
  | { kind: "bibliothequeVide" }
  /** Mindstorm Crown (`GameState.debutTour`). */
  | { kind: "mainVideAuDebut" }
  /** Wiitigo, Shape of the Wiitigo : depuis votre dernier entretien. */
  | { kind: "combatDepuisEntretien"; qui: "soi" | "hote"; quoi: "attaqueOuBloque" | "bloqueOuEteBloquee" }
  /** Artificer's Hex : l'Équipement enchanté est attaché à une créature. */
  | { kind: "hoteAttache" };

export type ConditionActivation =
  /** Arcum's Sleigh : « defending player controls a snow land » (802.2a) ; Groundling Pouncer : « an opponent controls a creature with flying » ; `aucun` : « controls no … ». */
  | { kind: "autreControle"; qui: "defenseur" | "adversaire"; filtre: PermanentFilter; aucun?: true }
  /** Blitzball : « an opponent was dealt combat damage by a legendary creature this turn ». */
  | { kind: "blesseParLegendaire"; /** Lost Monarch : « a player was dealt combat damage by a Zombie this turn » (n'importe quel joueur, une source de ce sous-type). */ sousType?: string }
  /** Matzalantli : « four or more permanent types among cards in your graveyard » (110.4). */
  | { kind: "typesPermanentsCimetiere"; min: number }
  /** Nemesis Phoenix : « you're attacking two or more opponents ». */
  | { kind: "adversairesAttaques"; min: number }
  /** Sea Troll : « ~ blocked or was blocked by a blue creature this turn » (couleur au moment du blocage). */
  | { kind: "aCroise"; couleur: string }
  /** Cavernous Maw : « the number of other Caves you control plus the number of Cave cards in your graveyard is three or greater ». */
  | { kind: "sousTypeEtCimetiere"; subtype: string; autre?: true; min: number }
  /** Surge Engine : « ~ is blue », « ~ doesn't have defender » (capacités activées seulement). */
  | { kind: "soi"; filtre: PermanentFilter }
  /** Rocket Launcher : « you've controlled ~ continuously since the beginning of your most recent turn ». */
  | { kind: "controleContinu" };

/**
 * Condition d'un effet statique : « as long as … » (Krosan Beast, Mire Kavu, Vedalken Infiltrator).
 * `min` / `max` : bornes (incluses) du nombre compté ; `player` : « you have 30 or more life », « an opponent has no cards in hand »
 * (un adversaire suffit) ; `self` : « it's attacking », « it's untapped ».
 */
export type StaticCondition =
  | ConditionTour
  | ConditionEnPlus
  | ConditionActivation
  | ConditionFinDeTour
  | ConditionEntretien
  /** « you don't control another Dinosaur », « no Zombies are on the battlefield » : la condition niée. */
  | { kind: "not"; cond: StaticCondition }
  | { kind: "count"; count: CountSpec; min?: number; max?: number; /** Zimone, All-Questioning : « you control a prime number of lands ». */ prime?: boolean }
  | { kind: "player"; whose: "you" | "opponent" | /** « that player », « they » d'un déclencheur au tour d'un adversaire : le joueur actif. */ "active" | /** Because I Have Willed It : « if they cast four or more spells this turn » (l'équipe dont c'est le tour, ensemble ; sans tour partagé, le joueur actif). */ "activeTeam" | /** « a player has one or fewer cards in hand » (un joueur suffit) ; « each player has 10 or less life ». */ "someone" | "everyone"; stat: "life" | /** « you have 200 or more cards in your library » ; « at least 10 life more than your starting life total ». */ "library" | "lifeAboveStart" | /** Sigarda's Splendor : l'écart avec le total de PV noté sur la source. */ "lifeAboveNoted" | "hand" | "graveyard" | "castThisTurn" | "drawnThisTurn" | "speed" | "lifeGainedThisTurn" | "attackedThisTurn" | "permanentLeftThisTurn" | "attackersThisTurn" | "belowHalfStartingLife" | /** Game Over : « less than or equal to half their starting life total ». */ "atMostHalfStartingLife" | "energySpentThisTurn" | "loyaltyActivatedThisTurn" | "landsEnteredThisTurn" | "creaturesEnteredThisTurn" | "descendedThisTurn" | "creatureCardsToGraveyardThisTurn" | "damageTakenThisTurn" | "combatDamageTakenThisTurn" | "playerCounter" | "lifeLostThisTurn" | "colorNoncombatDamageThisTurn" | /** Mine Is the Only Truth : « you drew a card last turn ». */ "drewLastTurn" | /** I Know All, I See All : cartes mises dans le cimetière ce tour, de n'importe où. */ "cardsToGraveyardThisTurn"; /** Avec `playerCounter` : « three or more poison counters » (Corrupted), « N experience counters ». */ counter?: string; /** Avec `colorNoncombatDamageThisTurn` : la couleur des sources (Temple of Power : « red sources you controlled »). */ color?: string; min?: number; max?: number }
  /** Starting Town : « it's your first, second, or third turn of the game » : pendant l'un des `max` premiers tours du contrôleur. */
  | { kind: "premiersTours"; max: number }
  /** « if A and B » : toutes les conditions (Zimone, All-Questioning). */
  | { kind: "all"; conds: StaticCondition[] }
  /** « if you gained or lost life this turn » (Starseer Mentor) : au moins une des conditions. */
  | { kind: "any"; conds: StaticCondition[] }
  | { kind: "self"; state: /** Affaire résolue (719.3b). */ "solved" | /** Summon: Brynhildr : « you put a lore counter on ~ this turn ». */ "savoirCeTour" | /** « during extra turns » (500.7). */ "tourSupplementaire" | /** Erg Raiders : « it came under your control this turn » (302.6). */ "controleCeTour" | /** Tribut (702.104b). */ "tributPaye" | /** Karakyk Guardian : « it hasn't dealt damage yet » (depuis son arrivée). */ "noDamageDealtYet" | /** 509.1h : « if ~ is blocked » (Cinder Crawler) ; bloqueuse (Guildsworn Prowler, sa dernière information connue) ; bloquée ou bloqueuse pendant ce tour (Fyndhorn Druid, Inferno Hellion). */ /** Tombstone Stairwell : « if this enchantment is on the battlefield » (la source y est encore à la résolution, 603.4). */ "onBattlefield" | /** The Soul Stone : « ∞ — … » (702.186b) : la source est exploitée (701.64). */ "harnessed" | "blocked" | "blocking" | "blockedThisTurn" | "didBlockThisTurn" | "attachedToCreature" | "attacking" | "attackingAlone" | "untapped" | "tapped" | "enteredThisTurn" | "notInCombat" | "enchanted" | "equipped" | "ringBearer" | "yourTurn" | /** Moonrager's Slash : « it's night » / « it's day » (702.145). */ "night" | "day" | /** Closing Statement : « during your end step ». */ "yourEndStep" | "opponentTurn" | /** « it's the first combat phase of the turn » (Karlach, Tifa) ; `yourTurn` : « … of your turn ». */ "firstCombatPhase" | "firstCombatPhaseYourTurn" | /** « it's your main phase » (Moraug, Overpowering Attack). */ "yourMainPhase" | /** Dose of Dawnglow. */ "notYourMainPhase" | /** Imminence : son coût d'imminence a été payé. */ "impendingPaid" | /** Agent Frank Horrigan : « as long as it attacked this turn » (déclarée attaquante ce tour). */ "attackedThisTurn" | /** Clockwork Steed : « if this creature attacked or blocked this combat » (a été attaquante ou bloqueuse dans le combat en cours, même retirée du combat depuis, 506.4). */ "attackedOrBlockedThisCombat" | /** Kjeldoran Home Guard : « if this creature attacked this combat ». */ "attackedThisCombat" | /** Ian the Reckless : « if it's modified » (700.9). */ "modified" }
  /** « it has a +1/+1 counter on it », « it has three or more oil counters on it » (marqueur en minuscules, comme dans `counters`). */
  | { kind: "selfCounters"; counter: string; min?: number; max?: number; /** Sab-Sunen : nombre total de marqueurs (`counter: "*"`) impair ou pair. */ parity?: "odd" | "even" }
  /** « you have the city's blessing » (702.131), « you're the monarch » (724). */
  /** Spirit of Resistance : « you control a permanent of each color » (105.2 : les cinq couleurs parmi tes permanents). */
  | { kind: "controlsEachColor" }
  | { kind: "designation"; which: "citysBlessing" | "monarch" | "completedDungeon" | "initiative" | "opponentMonarch" | "enduringStory"; /** Acererak : « Tomb of Annihilation » : ce donjon-là. */ donjon?: string }
  /** « a creature died this turn » (Purple Worm, Diregraf Rebirth) : une créature est morte pendant le tour en cours. */
  | { kind: "creatureDied" }
  /** Coven (Augur of Autumn) : « you control three or more creatures with different powers ». */
  | { kind: "coven" }
  /** « you've cast another spell this turn », « another green spell » (Illusory Angel, Talara's Battalion) : un autre sort lancé ce tour par ce joueur (de cette couleur). */
  | { kind: "castOther"; color?: string }
  /** « if it targets a tapped creature » (Fate of the Sun-Cryst) : une des cibles choisies en lançant le sort correspond au filtre. */
  | { kind: "targets"; /** Not of This World : « a spell or ability that targets » un tel permanent. */ viseParmi?: PermanentFilter; /** Wayta : « it targets two creatures you control » : au moins autant de cibles. */ nombre?: number; filter?: PermanentFilter; /** Ce que `filter` ne dit pas : un sort, une carte de cimetière, un de plusieurs états. */ etat?: EtatDeCible }
  /** Verge Rangers : « an opponent controls more lands than you » (un adversaire suffit). */
  | { kind: "opponentControlsMore"; filter: PermFilter; /** Isolated Watchtower : « at least two more lands than you » (écart minimal ; 1 par défaut). */ by?: number }
  /** Beza, the Bounding Spring : « an opponent has more life than you », « an opponent has more cards in hand than you » (un adversaire suffit). */
  | { kind: "opponentHasMore"; stat: "life" | "hand" }
  /** Frodo : « the Ring has tempted you two or more times this game ». */
  | { kind: "anneauTente"; min: number }
  /** Hagra Mauling : « an opponent controls no basic lands » (un adversaire suffit ; le filtre est lu « you control » et compté chez chaque adversaire). */
  | { kind: "opponentControlsNo"; filter: PermFilter }
  /** Kitsa, Otterball Elite : « Activate only if ~'s power is 3 or greater » (lue seulement pour une capacité activée, 602.5b : pas dans un statique de la source, qui dépendrait de sa propre force). */
  | { kind: "selfPower"; min: number; max?: number }
  /** Curse of the Cabal : « if ~ is suspended » (702.62 : en exil, avec la suspension et au moins un marqueur de temps). */
  | { kind: "selfSuspended" }
  /** Ascendant Spirit : « If this creature is a Warrior » (sous-type de créature actuel de la source, changelin compris). */
  | { kind: "selfSubtype"; subtype: string }
  /** Baird, Argivian Recruiter : « you control a creature with power greater than its base power » (208.4 ; couches 7a-7b contre le total). */
  | { kind: "controlsPowerAboveBase" }
  /** « During any turn you attacked with a Rogue / a token / a commander / this creature » (Robber of the Rich, Neyali, Neriv, Goblin Researcher). */
  | { kind: "attackedWith"; what: "token" | "commander" | "self" | { subtype: string } }
  /** ED-E, Lonesome Eyebot : « the number of attacking creatures is greater than the number of quest counters on ~ ». */
  | { kind: "compare"; a: CountSpec; b: CountSpec };

/** La forme qu'une pièce donne à une créature qui arrive (`arriveeTiree`) : force et endurance de base, mots-clés. */
export interface FormeTiree {
  power: number;
  toughness: number;
  keywords: string[];
}
