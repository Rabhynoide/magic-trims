/**
 * Événements lus en dernier recours (lot 2 des déclencheurs, règle 603.2) : ceux que ni les motifs de `parseTriggerCondition`
 * ni les pièces (`trigger-pieces.ts`) ne disent. Une seule condition, `on: "evenement"`, dont `quoi` décrit l'événement :
 *   - `blessures` : une source (permanent, sort, « a source an opponent controls ») blesse un destinataire (joueur ou permanent filtré) ;
 *   - `marqueurs` : des marqueurs sont mis sur un permanent (ou un groupe), par quelqu'un ou non ;
 *   - `mana` : un permanent est engagé pour du mana ;
 *   - `face` : une créature bloque ou est bloquée par une créature filtrée ;
 *   - `defausse`, `cimetiere`, `meule`, `active`, `attache`, `avecAutres` ;
 *   - `action` : un fait simple d'un joueur ou d'une carte (présager, comploter, choisir des modes, recevoir de l'énergie…).
 * Chaque genre a ici sa lecture, sa vérification (`evenementTient`), son regroupement (`cleDuLot` : 603.2c, « one or more » ou
 * blessures simultanées) et ce que l'effet désigne ensuite (`referentsEvenement` : « that creature », « that player », « that many »).
 */
import { parseConditionActivation } from "./conditions-activation.js";
import { colorsOf } from "./combat.js";
import { filtreDeCarteAuChoix, parsePermanentFilter } from "./effects-filters.js";
import { matchesCardInHand, matchesPermanent, permanentMatches } from "./effects-match.js";
import type { Effect, PermanentFilter } from "./effects-types.js";
import { lireAssaut, lotsDAssaut, type Assaut } from "./evenement-assaut.js";
import { areTeammates, isActivePlayer } from "./modes.js";
import { cardTypeLine, isRingBearer, parseStaticCondition } from "./statics.js";
import { needsBattlefield, parseSubject, precisionsTiennent, type ConditionPieces } from "./trigger-pieces.js";
import { parseCastFilter } from "./triggers-lancer.js";
import { memeNomQue, nomsDeCarte } from "./statics-noms.js";
import type { TriggerCondition, TriggerEvent, Whose } from "./triggers-types.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId, StackAbility, Zone } from "./types.js";
import { NUMBER_WORDS } from "./text.js";
import { sagaChapters } from "./triggers-acces.js";

/** Un objet d'un événement : le filtre et les précisions communes de `trigger-pieces.ts`. */
export type Objet = ConditionPieces & { filter: PermanentFilter };

export type ActionSimple = /** Psychic Battle : un joueur a choisi des cibles pour `cardId` (sort ou capacité de la pile). */ "ciblesChoisies" | "commandantRentre" | "enquete" | "cadeau" | "entretienPaye" | "echoPaye" | "selleUne" | /** 714.2d : la capacité du dernier chapitre d'une Saga (`cardId`) s'est résolue. */ "chapitreFinal" | "presage" | "complote" | "dilemme" | "energie" | "pvPayes" | "melange" | "contre" | "pilote" | "selle" | /** 702.134c : une capacité de mentor se résout (`cardId` : sa source, `autreId` : sa cible). */ "mentore" | /** 701.14 : une créature se bat (un événement par créature). */ "bat" | /** Chira, All In : une défausse, une cible, un mode tirés au hasard, un lancer de pièces ou de dés (un événement par instruction). */ "hasard";

export type Evenement =
  /**
   * Blessures. Source : `objet` (un permanent), `sort` (un sort, ses types éventuels) ou toute source (`par` : son contrôleur ; `couleur`, `couleurChoisie`, `autre`).
   * Destinataire : `joueur`, `enchante` (le joueur ensorcelé), `permanent` (un permanent filtré) ; absents : n'importe lequel.
   * `lot` : une capacité par source (défaut), par destinataire, ou une seule pour toutes les blessures simultanées.
   */
  | {
      ev: "blessures";
      objet?: Objet;
      sort?: string[];
      par?: Whose;
      couleurs?: string[];
      couleurChoisie?: true;
      autre?: true;
      joueur?: Whose;
      enchante?: true;
      permanent?: Objet;
      /** Night Dealings : « to another player ». */
      autreJoueur?: true;
      /** Imodane : « an instant or sorcery spell you control that targets only a single creature deals damage to that creature ». */
      cibleUnique?: true;
      /** Justice : « a red creature or spell » ; Chandra's Phoenix : « a red instant or sorcery spell you control or … a red planeswalker you control ». */
      nature?: "creatureOuSort" | "sortOuPlaneswalker";
      planeswalker?: true;
      bataille?: true;
      combat?: true;
      horsCombat?: true;
      /** Magmatic Galleon : « is dealt excess noncombat damage » (120.4a) : la quantité de l'événement est ce surplus. */
      exces?: true;
      min?: number;
      lot: "source" | "destinataire" | "tout";
    }
  /** « a -1/-1 counter is put on a creature » (`parMarqueur` : une fois par marqueur) ; `lot` : « on one or more Humans you control ». */
  | { ev: "marqueurs"; genre: string; objet: Objet; par?: "you" | /** Bold Plagiarist : un adversaire, sur une créature qu'il contrôle lui-même. */ "adversaireChezLui"; parMarqueur?: true; lot?: true; /** Stalwart Successor, Botanical Brawler : la première fois ce tour que ce permanent en reçoit (de cette sorte). */ premier?: true }
  /** Manabarbs : « a player taps a land for mana » (106.12a). */
  | { ev: "mana"; par: Whose; objet: Objet }
  /** Cockatrice : « ~ blocks or becomes blocked by a non-Wall creature » : `autre` est la créature d'en face ; `lot` : « by one or more … ». */
  | { ev: "face"; attache?: true; /** L'Anneau : « your Ring-bearer becomes blocked by a creature ». */ porteur?: true; /** Righteous Indignation : « a creature blocks a black or red creature » : n'importe quelle créature qui correspond bloque `autre`. */ sujet?: Objet; bloque?: true; bloquee?: true; autre: Objet; lot?: true }
  /** Marauding Mako : « you discard one or more cards » (une fois par action) ; Metrognome : « a spell or ability an opponent controls causes you to discard this card » (`soi`, `cause`). */
  | { ev: "defausse"; par: Whose; carte?: PermanentFilter; lot?: true; soi?: true; cause?: "opponent"; premier?: true }
  /** Compost, Sidisi : des cartes sont mises dans un cimetière (`de` : d'où). `quitte` : « leaves an opponent's graveyard ». */
  | { ev: "cimetiere"; qui: Whose; carte?: PermanentFilter; lot?: true; de?: Zone; quitte?: true; premier?: true }
  /** Zellix : « a player mills one or more creature cards ». */
  | { ev: "meule"; par: Whose; carte?: PermanentFilter }
  /** Runic Armasaur : « an opponent activates an ability of a creature or land that isn't a mana ability » (605.5a : seules celles-là émettent l'événement). */
  | { ev: "active"; par: Whose; source?: PermanentFilter; genre?: "exhaust" | "boast" | "outlast"; soi?: true; /** Haunting Wind : « without {T} in its activation cost ». */ sansEngager?: true; /** Artifact Possession : « of enchanted artifact ». */ hote?: true; /** Neerdiv : « an ability of a card in your graveyard ». */ cimetiere?: true; /** Kai Winn : « of a source with the chosen name ». */ nomChoisi?: true; loyaute?: string; cible?: { creature: true; joueur: true } }
  /** Brood Keeper : « an Aura becomes attached to ~ » ; Siona : « an Aura you control becomes attached to a creature you control ». */
  | { ev: "attache"; aura: Objet; hote: Objet }
  /** Arthur, Marigold Knight : « ~ and at least one other creature attack » ; Merry : « you attack with ~ and another legendary creature ». */
  | { ev: "avecAutres"; attache?: true; min: number; autres: PermanentFilter }
  /** Une déclaration d'attaquants vue comme un tout (`evenement-assaut.ts`). */
  | Assaut
  /** Party Dude : « one or more of your opponents are attacked ». */
  | { ev: "attaques" }
  /** Icewrought Sentry : « you tap an untapped creature an opponent controls » : l'effet d'un de tes sorts ou capacités (ou un coût) l'engage. */
  | { ev: "engage"; objet: Objet; lot?: true }
  /** Karmic Justice : « a spell or ability an opponent controls destroys a noncreature permanent you control » (`par` : le contrôleur du sort ou de la capacité). */
  | { ev: "detruit"; filtre: PermanentFilter; par: Whose }
  /** Blood Hypnotist : « you sacrifice one or more Blood tokens ». */
  | { ev: "sacrifie"; filtre: PermanentFilter; autre?: true }
  /** Warping Wurm, Teferi's Imp : « ~ phases in », « ~ phases out » (702.26, ce n'est pas un changement de zone). */
  | { ev: "phase"; sens: "in" | "out"; objet: Objet }
  /** Ketramose, Stonebinder's Familiar : « one or more cards are put into exile (from graveyards and/or the battlefield) » (`depuis` : zones de départ). Un jeton n'est pas une carte (111.6). */
  | { ev: "exil"; depuis?: Zone[]; /** Ranar : de ta main, ou des permanents exilés par un de tes sorts ou capacités. */ deMaMain?: true; /** Kaya, Spirits' Justice : des créatures que tu contrôles et/ou des cartes de créature de ton cimetière. */ tesCreatures?: true }
  /** Tameshi : « one or more noncreature permanents are returned to hand » ; Dutiful Knowledge Seeker : « one or more cards are put into a library from anywhere ». */
  | { ev: "mouvement"; vers: "hand" | "library"; permanent?: PermanentFilter }
  /** Jokulmorder, Hidden Herd : « you play an Island », « an opponent plays a nonbasic land » (305.1 : joué, pas mis sur le champ de bataille). */
  | { ev: "joue"; par: Whose; terrain: PermanentFilter }
  /** Surrak, Dormant Gomazoa, Leyline of Combustion, Loki : ce qui devient la cible (115.1) ; `lot` : une fois par sort ou capacité (« you and/or at least one permanent you control »). */
  | { ev: "cible"; source: "sort" | "capacite" | /** Professor Hojo : « an activated ability » (602.1). */ "activee" | "tous"; par: Whose; moi?: true; joueur?: true; permanent?: Objet; sortCreature?: true; lot?: true }
  /** Valiant Rescuer : « you cycle another card for the first time each turn ». */
  | { ev: "recycle"; par: Whose; autre?: true; premier?: true }
  /** Skull Skaab, Henry Wu : « a creature you control exploits a nontoken creature ». */
  | { ev: "exploite"; victime: PermanentFilter }
  /** Historian's Boon, Narci, Tom Bombadil : « the final chapter ability of a Saga you control triggers / resolves » (714.2d). */
  | { ev: "chapitreFinal"; quand: "declenche" | "resolu" }
  /** Orcish Mine, Divine Intervention, Veiling Oddity : « the last ore counter is removed from ~ » ; `exil` : « while it's exiled ». */
  | { ev: "dernierMarqueur"; genre: string; exil?: true }
  /** Aboleth Spawn : « a creature entering under an opponent's control causes a triggered ability of that creature to trigger ». */
  | { ev: "capaciteDArrivee"; chez: Whose; /** Firebender Ascension : « a creature you control attacking causes a triggered ability of that creature to trigger ». */ attaque?: true }
  /** Neyith : « one or more creatures you control fight or become blocked ». */
  | { ev: "batOuBloquee"; objet: Objet }
  /** Akim : « you create one or more tokens for the first time each turn ». */
  | { ev: "jetons"; premier: true }
  /** Jaws : « a noncreature artifact is sacrificed or destroyed ». */
  | { ev: "sacrifieOuDetruit"; filtre: PermanentFilter }
  /** Reckless Velocitaur : « ~ saddles a Mount or crews a Vehicle during your main phase » (702.122c, 702.171c). */
  | { ev: "piloteOuSelle"; phasePrincipale?: true }
  /** Captain America : « a creature you control becomes tapped for the first time each turn ». */
  | { ev: "premierEngagement"; objet: Objet }
  | { ev: "action"; action: ActionSimple; par?: Whose; soi?: true; /** Widespread Panic : la cause est le joueur concerné lui-même. */ parSoiMeme?: true; /** « equipped creature … ». */ attache?: true; premier?: true };

type Condition = Extract<TriggerCondition, { on: "evenement" }>;
const evt = (quoi: Evenement, plus: ConditionPieces = {}): TriggerCondition => ({ on: "evenement", quoi, ...plus });

const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const NOMBRES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };

const quiFait = (t: string): Whose => (/^you$/i.test(t) ? "you" : /opponent/i.test(t) ? "opponent" : "any");

/** « a creature », « one or more blocking creatures » : l'objet d'un événement, sur le champ de bataille. */
function objet(texte: string): (Objet & { pluriel?: true }) | null {
  const s = parseSubject(texte);
  if (!s) return null;
  return { ...s.plus, filter: s.enchanted ? { ...s.filter, enchanted: true } : s.filter, ...(s.kind ? { subject: s.kind } : {}), ...(s.another ? { another: true } : {}), ...(s.orSelf ? { orSelf: true } : {}), ...(s.batched ? { pluriel: true as const } : {}) };
}
const sansPluriel = ({ pluriel: _p, ...o }: Objet & { pluriel?: true }): Objet => o;

/** « creature », « black », « nonland », « permanent », « Spirit » (devant « card ») : le filtre d'une carte hors du champ de bataille ; `null` si non lu. */
function filtreCarte(texte: string | undefined): PermanentFilter | undefined | null {
  const t = (texte ?? "").trim();
  if (!t) return undefined;
  if (t.toLowerCase() === "permanent") return { types: [], notTypes: ["instant", "sorcery"] };
  if (/^(?:instant|sorcery|instant or sorcery)$/i.test(t)) return { types: t.toLowerCase().split(" or "), notTypes: [] };
  const f = parsePermanentFilter(/^(?:non)?[a-z]+$/.test(t) && !/^(?:artifact|creature|enchantment|land|planeswalker|battle)$/.test(t) ? `${t} permanent` : t);
  return f && !needsBattlefield(f) && !f.controller ? f : null;
}

/** Lit un événement ; `null` s'il n'est pas connu. `lire` : la lecture ordinaire d'une condition. */
export function lireEvenement(t: string, lire: (t: string) => TriggerCondition | null): TriggerCondition | null {
  let m: RegExpExecArray | null;
  // --- Joueur ensorcelé, autre joueur ---
  if ((m = /^enchanted (?:player|opponent) (casts|copies|draws|loses|discards|sacrifices|gains) (.+)$/i.exec(t))) {
    const c = lire(`a player ${m[1]} ${m[2]}`);
    return c && !c.filter && c.on !== "evenement" ? { ...c, joueurEnchante: true } : null;
  }
  if ((m = /^another player (casts|draws|loses|discards|gains) (.+)$/i.exec(t))) {
    const c = lire(`a player ${m[1]} ${m[2]}`);
    return c && !c.filter && c.on !== "evenement" ? { ...c, autreJoueur: true } : null;
  }
  if ((m = /^the chosen player (casts|draws|loses|discards|gains) (.+)$/i.exec(t))) {
    const c = lire(`a player ${m[1]} ${m[2]}`);
    return c && !c.filter && c.on !== "evenement" ? { ...c, joueurChoisi: true } : null;
  }
  // Deep Gnome Terramancer : mis sur le champ de bataille par un effet, pas joués (305.4).
  if ((m = /^((?:one or more )?lands?) enters? under (an opponent's|your) control without being played$/i.exec(t))) {
    const c = lire(`${m[1]!} ${/^your/i.test(m[2]!) ? "you control" : "an opponent controls"} enter`);
    return c?.on === "enters" ? { ...c, sansEtreJouee: true } : null;
  }
  if (/^you attack enchanted player$/i.test(t)) return { on: "attackPlayer", whose: "you", joueurEnchante: true };
  // Karmic Justice : « a spell or ability an opponent controls destroys a noncreature permanent you control ».
  if ((m = /^a spell or ability (an opponent controls|you control) destroys an? (.+? you control)$/i.exec(t))) {
    const filtre = parsePermanentFilter(m[2]!);
    if (filtre) return evt({ ev: "detruit", filtre, par: /^you/i.test(m[1]!) ? "you" : "opponent" });
  }
  // --- Étapes ---
  if ((m = /^the beginning of enchanted (?:player|opponent)'s (draw|end) step$/i.exec(t))) return { on: "step", step: m[1]!.toLowerCase() as "draw" | "end", whose: "any", enchanted: true };
  if (/^the beginning of the draw step of enchanted creature's controller$/i.test(t)) return { on: "step", step: "draw", whose: "any", attachedController: true };
  // Ranar, Hero of Bretagard : « une ou plusieurs cartes mises en exil de ta main, ou un de tes sorts ou capacités exile des permanents ».
  if (/^one or more cards are put into exile from your hand or a spell or ability you control exiles one or more permanents from the battlefield$/i.test(t)) return evt({ ev: "exil", deMaMain: true });
  // Myth Unbound.
  if (/^your commander is put into the command zone from anywhere$/i.test(t)) return evt({ ev: "action", action: "commandantRentre", par: "you" });
  if (/^the beginning of the end step of enchanted creature's controller$/i.test(t)) return { on: "step", step: "end", whose: "any", attachedController: true };
  if (/^the beginning of each other player's draw step$/i.test(t)) return { on: "step", step: "draw", whose: "any", autreJoueur: true };
  // --- Jetons, vie, pioche, dés ---
  if ((m = /^you create an? ([A-Z][a-z]+) token$/.exec(t))) return lire(`a ${m[1]} token you control enters`);
  if (/^one or more opponents lose life$/i.test(t)) return { on: "lifeLoss", whose: "opponent", batched: true };
  if (/^you gain life for the first time during each of your turns$/i.test(t)) return { on: "lifeGain", whose: "you", nth: 1, theirTurn: true };
  if ((m = /^(you|a player|an opponent) draws? (?:your|their) (second|third|fourth|fifth) card (each turn|in a turn|during their turn)$/i.exec(t))) {
    return { on: "draw", whose: quiFait(m[1]!), nth: { second: 2, third: 3, fourth: 4, fifth: 5 }[m[2]!.toLowerCase()]!, ...(/their turn/i.test(m[3]!) ? { theirTurn: true } : {}) };
  }
  if (/^you draw your first or second card each turn$/i.test(t)) return { on: "draw", whose: "you", nthMax: 2 };
  if (/^you draw your first card during each of your draw steps$/i.test(t)) return { on: "draw", whose: "you", theirTurn: true, premiereDeLEtape: true };
  if ((m = /^you roll a 1 or (\d)$/i.exec(t))) return { on: "diceRolled", whose: "you", min: 1, max: parseInt(m[1]!, 10) };
  // Narcomoeba.
  if (/^~ is put into your graveyard from your library$/i.test(t)) return { on: "toGraveyard", whose: "you", selfOnly: true, fromLibrary: true };
  if ((m = /^enchanted (artifact|land|enchantment|creature|permanent) is put into a graveyard$/i.exec(t))) return lire(`enchanted ${m[1]} is put into a graveyard from the battlefield`);
  if ((m = /^(an? .+?) is put into a player's graveyard from the battlefield$/i.exec(t))) return lire(`${m[1]} is put into a graveyard from the battlefield`);
  // --- Déclencheurs d'état (603.8) ---
  // Force Bubble : « When there are four or more depletion counters on ~, sacrifice it. »
  if ((m = /^there are (\w+) or more ([a-z]+|\+1\/\+1|-1\/-1) counters on ~$/i.exec(t)) && NUMBER_WORDS[m[1]!.toLowerCase()]) return { on: "stateHolds", condition: { kind: "selfCounters", counter: m[2]!.toLowerCase(), min: NUMBER_WORDS[m[1]!.toLowerCase()]! } };
  if ((m = /^~ has no ([a-z]+|\+1\/\+1|-1\/-1) counters on it$/i.exec(t))) return { on: "stateHolds", condition: { kind: "selfCounters", counter: m[1]!.toLowerCase(), max: 0 } };
  // Drop of Honey, Last Laugh, Goblins of the Flarg : « there are no creatures on the battlefield », « you control a Dwarf ».
  if (/^(?:there are no .+ on the battlefield|no .+ are on the battlefield|you control an? .+)$/i.test(t)) {
    const etat = parseStaticCondition(t);
    if (etat?.kind === "count" || (etat?.kind === "not" && etat.cond.kind === "count")) return { on: "stateHolds", condition: etat };
  }
  // Lurking Jackals, Opal Avenger, Veiled Crocodile, Hidden Predators, Phyrexian Devourer : l'état d'un joueur, ou la force de la source.
  if (/^(?:you have|an opponent has) \d+ or less life$|^a player has no cards in hand$|^an opponent controls an? .+ with power \d+ or greater$|^~'s power is \d+ or greater$/i.test(t)) {
    const etat = parseStaticCondition(t);
    if (etat) return { on: "stateHolds", condition: etat };
  }
  // Erayo, Soratami Ascendant : « Whenever the fourth spell of a turn is cast » (tous joueurs confondus).
  // Nullstone Gargoyle : « the first noncreature spell of a turn is cast ».
  if ((m = /^the first (noncreature|creature|artifact|instant|sorcery) spell of a turn is cast$/i.exec(t))) {
    const filtre = parseCastFilter(`a ${m[1]!} spell`);
    return filtre && { on: "cast", whose: "any", ...filtre, rangDuTour: 1 };
  }
  // Sentinel Tower : « an instant or sorcery spell is cast » (« during your turn » : pièce commune).
  if ((m = /^(an? .*spell) is cast$/i.exec(t))) {
    const filtre = parseCastFilter(m[1]!);
    return filtre && { on: "cast", whose: "any", ...filtre };
  }
  if ((m = /^the (second|third|fourth|fifth) spell of a turn is cast$/i.exec(t))) return { on: "cast", whose: "any", types: [], notTypes: [], rangDuTour: { second: 2, third: 3, fourth: 4, fifth: 5 }[m[1]!.toLowerCase()]! };
  // Student of Elements : « When ~ has flying, flip it. »
  if (/^~ has flying$/i.test(t)) {
    const etat = parseConditionActivation(t);
    if (etat) return { on: "stateHolds", condition: etat };
  }
  if (/^you're dealt combat damage$/i.test(t)) return evt({ ev: "blessures", joueur: "you", combat: true, lot: "tout" });
  // Eye of the Storm : « a player casts an instant or sorcery card » (les copies lancées ne sont pas des cartes).
  if ((m = /^((?:a player|you|an opponent) casts? .+) card$/i.exec(t))) {
    const sort = lire(`${m[1]!} spell`);
    return sort?.on === "cast" ? { ...sort, carte: true } : null;
  }
  if (/^a player kicks a spell$/i.test(t)) return lire("a player casts a kicked spell");
  // --- Attaques ---
  // Party Dude : une fois pour toute la déclaration (603.2c).
  if (/^one or more of your opponents are attacked$/i.test(t)) return evt({ ev: "attaques" });
  if ((m = /^(one|two|three|four) or more creatures attack( you)?$/i.exec(t))) return { on: "attack", whose: "any", min: NOMBRES[m[1]!.toLowerCase()]!, ...(m[2] ? { defender: "you", playerOnly: true } : {}) };
  if ((m = /^(~|equipped creature) and at least (one|two|three) (?:other )?(.+?) attack$/i.exec(t))) {
    const autres = parsePermanentFilter(m[3]!.replace(/s$/, ""));
    return autres ? evt({ ev: "avecAutres", ...(m[1] === "~" ? {} : { attache: true }), min: NOMBRES[m[2]!.toLowerCase()]!, autres }) : null;
  }
  if ((m = /^you attack with ~ and another (.+)$/i.exec(t))) {
    const autres = parsePermanentFilter(m[1]!);
    return autres ? evt({ ev: "avecAutres", min: 1, autres }) : null;
  }
  const assaut = lireAssaut(t);
  if (assaut) return evt(assaut);
  if (/^equipped creature attacks the player with the most life or tied for most life$/i.test(t)) return { on: "combat", attacks: true, blocks: false, attached: true, defender: "mostLife" };
  if ((m = /^(.+?) phases (in|out)$/i.exec(t))) {
    const o = objet(m[1]!);
    return o && !o.pluriel ? evt({ ev: "phase", sens: m[2]!.toLowerCase() as "in" | "out", objet: o }) : null;
  }
  return lireFace(t) ?? lireMarqueurs(t) ?? lireMana(t) ?? lireBlessures(t) ?? lireCartes(t) ?? lireActivation(t) ?? lireAttache(t) ?? lireAction(t) ?? lireRares(t);
}

const CARTES = { types: [], notTypes: [] } satisfies PermanentFilter;

/** Les événements rares (exil, retour en main, ciblage, recyclage, derniers marqueurs, premier du tour…). */
function lireRares(t: string): TriggerCondition | null {
  let m: RegExpExecArray | null;
  if (/^~ enlists a creature$/i.test(t)) return { on: "enlisted" };
  if (/^one or more cards are put into exile$/i.test(t)) return evt({ ev: "exil" });
  if (/^one or more creatures you control and\/or creature cards in your graveyard are put into exile$/i.test(t)) return evt({ ev: "exil", tesCreatures: true });
  if (/^one or more cards are put into exile from graveyards and\/or the battlefield$/i.test(t)) return evt({ ev: "exil", depuis: ["graveyard", "battlefield"] });
  if (/^one or more cards are put into a library from anywhere$/i.test(t)) return evt({ ev: "mouvement", vers: "library" });
  if ((m = /^one or more (.*permanents) are returned to hand$/i.exec(t))) {
    const permanent = parsePermanentFilter(m[1]!.replace(/s$/, ""));
    return permanent && !needsBattlefield(permanent) ? evt({ ev: "mouvement", vers: "hand", permanent }) : null;
  }
  if ((m = /^(you|an opponent|a player) plays? an? (Plains|Island|Swamp|Mountain|Forest|(?:non)?basic land)$/i.exec(t))) {
    const terrain = parsePermanentFilter(m[2]!);
    return terrain ? evt({ ev: "joue", par: quiFait(m[1]!), terrain }) : null;
  }
  if ((m = /^one or more (.+) become the target of an activated ability$/i.exec(t))) {
    const o = objet(`one or more ${m[1]!}`);
    return o && !o.subject ? evt({ ev: "cible", source: "activee", par: "any", permanent: sansPluriel(o), lot: true }) : null;
  }
  if (/^a creature entering under an opponent's control causes a triggered ability of that creature to trigger$/i.test(t)) return evt({ ev: "capaciteDArrivee", chez: "opponent" });
  if (/^a creature you control attacking causes a triggered ability of that creature to trigger$/i.test(t)) return evt({ ev: "capaciteDArrivee", chez: "you", attaque: true });
  const parQui = (x: string | undefined): Whose => (!x ? "any" : /^you/i.test(x) ? "you" : "opponent");
  if ((m = /^(.+?) becomes? the target of an? (spell or ability|spell|ability)(?: (you control|an opponent controls))?$/i.exec(t))) {
    const source = /^spell$/i.test(m[2]!) ? "sort" : /^ability$/i.test(m[2]!) ? "capacite" : "tous";
    const commun = { ev: "cible" as const, source: source as "sort" | "capacite" | "tous", par: parQui(m[3]) };
    if (/^you$/i.test(m[1]!)) return evt({ ...commun, moi: true });
    if (/^a player or permanent$/i.test(m[1]!)) return evt({ ...commun, joueur: true, permanent: { filter: CARTES } });
    if (/^you and\/or at least one permanent you control$/i.test(m[1]!)) return evt({ ...commun, moi: true, permanent: { filter: { ...CARTES, controller: "you" } }, lot: true });
    if (/^a creature you control or a creature spell you control$/i.test(m[1]!)) return evt({ ...commun, permanent: { filter: { types: ["creature"], notTypes: [], controller: "you" } }, sortCreature: true });
    return null;
  }
  if ((m = /^you cycle another card( for the first time each turn)?$/i.exec(t))) return evt({ ev: "recycle", par: "you", autre: true, ...(m[1] ? { premier: true } : {}) });
  if ((m = /^a creature you control exploits an? (.*creature)$/i.exec(t))) {
    const victime = parsePermanentFilter(m[1]!);
    return victime && !needsBattlefield(victime) && !victime.controller ? evt({ ev: "exploite", victime }) : null;
  }
  if ((m = /^the final chapter ability of a Saga you control (triggers|resolves)$/i.exec(t))) return evt({ ev: "chapitreFinal", quand: /^t/i.test(m[1]!) ? "declenche" : "resolu" });
  if ((m = /^(?:you remove )?the last ([a-z]+) counter (?:is removed )?from ~( while it's exiled)?$/i.exec(t))) return evt({ ev: "dernierMarqueur", genre: m[1]!.toLowerCase(), ...(m[2] ? { exil: true } : {}) });
  if ((m = /^one or more (.+ you control) fight or become blocked$/i.exec(t))) {
    const o = objet(`one or more ${m[1]!}`);
    return o && !o.subject ? evt({ ev: "batOuBloquee", objet: sansPluriel(o) }) : null;
  }
  if (/^you create one or more tokens for the first time each turn$/i.test(t)) return evt({ ev: "jetons", premier: true });
  if ((m = /^(an? .+?) is sacrificed or destroyed$/i.exec(t))) {
    const o = objet(m[1]!);
    return o && !o.subject && !needsBattlefield(o.filter) ? evt({ ev: "sacrifieOuDetruit", filtre: o.filter }) : null;
  }
  if ((m = /^~ saddles a Mount or crews a Vehicle( during your main phase)?$/i.exec(t))) return evt({ ev: "piloteOuSelle", ...(m[1] ? { phasePrincipale: true } : {}) });
  if ((m = /^(an? .+?) becomes tapped for the first time each turn$/i.exec(t))) {
    const o = objet(m[1]!);
    return o && !o.pluriel && !o.subject ? evt({ ev: "premierEngagement", objet: o }) : null;
  }
  return null;
}

function lireFace(t: string): TriggerCondition | null {
  // « a creature (with deathtouch) blocks (or becomes blocked by) ~ » (Mirror Shield, Extraction Integrant) : la même rencontre, vue de l'autre côté.
  const inverse = /^(an? .+?) (blocks|blocks or becomes blocked by|becomes blocked by) (~|equipped creature|enchanted creature)$/i.exec(t);
  if (inverse) {
    const verbe = { blocks: "becomes blocked by", "becomes blocked by": "blocks" }[inverse[2]!.toLowerCase()] ?? inverse[2]!;
    return lireFace(`${inverse[3]!} ${verbe} ${inverse[1]!}`);
  }
  const m = /^(~|equipped creature|enchanted creature|your ring-bearer|an? .+?) (blocks or becomes blocked by|blocks|becomes blocked by) (.+)$/i.exec(t);
  if (!m) return null;
  // Corrosive Ooze : « an equipped creature » est une créature qui porte un Équipement, pas l'hôte de la source.
  const equipee = /^an equipped creature$/i.test(m[3]!);
  const o = objet(equipee ? "a creature" : m[3]!);
  if (!o || o.subject || o.another) return null;
  if (equipee) o.filter = { ...o.filter, equipped: true };
  const quoi = m[2]!.toLowerCase();
  const sujet = /^an? /i.test(m[1]!) ? objet(m[1]!) : undefined;
  if (sujet === null || sujet?.subject || (sujet && quoi !== "blocks")) return null;
  const qui = sujet ? { sujet: sansPluriel(sujet) } : m[1] === "~" ? {} : /^your/i.test(m[1]!) ? { porteur: true as const } : { attache: true as const };
  return evt({ ev: "face", ...qui, ...(quoi.startsWith("blocks") ? { bloque: true } : {}), ...(quoi.includes("becomes") ? { bloquee: true } : {}), autre: sansPluriel(o), ...(o.pluriel ? { lot: true } : {}) });
}

function lireMarqueurs(t: string): TriggerCondition | null {
  // Stalwart Successor, Botanical Brawler.
  if (/ for the first time each turn$/i.test(t)) {
    const lu = lireMarqueurs(t.replace(/ for the first time each turn$/i, ""));
    return lu?.on === "evenement" && lu.quoi.ev === "marqueurs" && !lu.quoi.parMarqueur ? { ...lu, quoi: { ...lu.quoi, premier: true } } : null;
  }
  if (/^an opponent puts one or more counters on a creature they control$/i.test(t)) return evt({ ev: "marqueurs", genre: "*", objet: { filter: { types: ["creature"], notTypes: [] } }, par: "adversaireChezLui" });
  const G = "(\\+1\\/\\+1|-1\\/-1|(?!more\\b)[a-z]+)";
  const m =
    new RegExp(`^(an?|one or more) (?:${G} )?counters? (?:is|are) put on (.+)$`, "i").exec(t) ??
    new RegExp(`^you put (an?|one or more) (?:${G} )?counters? on (.+)$`, "i").exec(t);
  if (!m) return null;
  // « planeswalkers you control », « one or more Humans you control » : un groupe, une seule fois.
  const texte = /^(?:an?|another|one or more|~)\b|^~/i.test(m[3]!) ? m[3]! : `one or more ${m[3]!}`;
  const o = objet(texte);
  if (!o || o.subject === "attached") return null;
  const un = /^an?$/i.test(m[1]!);
  return evt({ ev: "marqueurs", genre: m[2]?.toLowerCase() ?? "*", objet: sansPluriel(o), ...(/^you put/i.test(t) ? { par: "you" } : {}), ...(un ? { parMarqueur: true } : {}), ...(o.pluriel ? { lot: true } : {}) });
}

function lireMana(t: string): TriggerCondition | null {
  const engage = /^you tap (an|one or more) untapped (.+)$/i.exec(t);
  if (engage) {
    const o = objet(`${/^an$/i.test(engage[1]!) ? "a" : "one or more"} ${engage[2]!}`);
    return o && !o.subject ? evt({ ev: "engage", objet: sansPluriel(o), ...(o.pluriel ? { lot: true } : {}) }) : null;
  }
  const sacrifie = /^you sacrifice one or more (other )?(.+)$/i.exec(t);
  if (sacrifie) {
    const o = objet(`one or more ${sacrifie[2]!}`);
    return o && !needsBattlefield(o.filter) ? evt({ ev: "sacrifie", filtre: o.filter, ...(sacrifie[1] ? { autre: true } : {}) }) : null;
  }
  const m = /^(you|a player|an opponent) taps? (.+) for mana$/i.exec(t) ?? /^()(.+) is tapped for mana$/i.exec(t);
  if (!m) return null;
  // « fortified land » (702.67) : le terrain auquel la Fortification est attachée, comme « enchanted land ».
  const o = objet(m[2]!.replace(/^fortified land$/i, "enchanted land"));
  return o && !o.pluriel ? evt({ ev: "mana", par: m[1] ? quiFait(m[1]) : "any", objet: o }) : null;
}

type Blessures = Extract<Evenement, { ev: "blessures" }>;

function lireBlessures(t: string): TriggerCondition | null {
  let m: RegExpExecArray | null;
  if ((m = /^one or more (?:of your )?opponents are dealt (combat |noncombat )?damage$/i.exec(t))) return evt({ ev: "blessures", joueur: "opponent", ...genreDe(m[1]), lot: "tout" });
  if ((m = /^(you|an opponent|a player) (?:is|are) dealt (\d+) or more (combat |noncombat )?damage by a single source$/i.exec(t))) return evt({ ev: "blessures", joueur: quiFait(m[1]!), min: parseInt(m[2]!, 10), ...genreDe(m[3]), lot: "destinataire" });
  // Magmatic Galleon, Fall of Cair Andros : le permanent blessé au-delà de ce qu'il fallait (120.4a).
  if ((m = /^(.+?) (?:is|are) dealt excess (combat |noncombat )?damage$/i.exec(t))) {
    const touche = lireDestinataire(m[1]!);
    if (!touche?.permanent) return null;
    return evt({ ev: "blessures", permanent: touche.permanent, ...genreDe(m[2]), exces: true, lot: /^one or more /i.test(m[1]!) ? "tout" : "destinataire" });
  }
  // Grievous Wound : une seule fois pour toutes les blessures infligées en même temps.
  if (/^enchanted player is dealt damage$/i.test(t)) return evt({ ev: "blessures", joueur: "any", enchante: true, lot: "tout" });
  if ((m = /^an opponent is dealt damage by an? (white|blue|black|red|green) instant or sorcery spell you control or by an? \1 planeswalker you control$/i.exec(t))) {
    return evt({ ev: "blessures", par: "you", couleurs: [COULEURS[m[1]!.toLowerCase()]!], nature: "sortOuPlaneswalker", joueur: "opponent", lot: "destinataire" });
  }
  if (/^an instant or sorcery spell you control that targets only a single creature deals damage to that creature$/i.test(t)) {
    return evt({ ev: "blessures", sort: ["instant", "sorcery"], par: "you", cibleUnique: true, permanent: { filter: { types: ["creature"], notTypes: [] } }, lot: "destinataire" });
  }
  if ((m = /^an? (white|blue|black|red|green) creature or spell deals damage$/i.exec(t))) return evt({ ev: "blessures", couleurs: [COULEURS[m[1]!.toLowerCase()]!], nature: "creatureOuSort", lot: "source" });
  if (!(m = /^(.+?) deals? (?:(\d+) or more )?(combat |noncombat )?damage(?: to (.+))?$/i.exec(t))) return null;
  const source = lireSource(m[1]!);
  if (!source) return null;
  const { pluriel, ...src } = source;
  const dest = m[4] ? lireDestinataire(m[4]) : { lot: "source" as const };
  if (!dest) return null;
  return evt({ ev: "blessures", ...src, ...dest, ...(m[2] ? { min: parseInt(m[2], 10) } : {}), ...genreDe(m[3]), lot: pluriel ? "tout" : dest.lot });
}

const genreDe = (mot: string | undefined): Pick<Blessures, "combat" | "horsCombat"> => (/^noncombat/i.test(mot ?? "") ? { horsCombat: true } : mot ? { combat: true } : {});

function lireSource(t: string): (Pick<Blessures, "objet" | "sort" | "par" | "couleurs" | "couleurChoisie" | "autre"> & { pluriel?: true }) | null {
  let m: RegExpExecArray | null;
  // « a source (you control) (other than ~) », « a source of the chosen color ».
  if ((m = /^(an?|another) (?:(white|blue|black|red|green)(?: or (white|blue|black|red|green))? )?source( of the chosen color)?( you control| an opponent controls)?( other than ~)?$/i.exec(t))) {
    const couleurs = [m[2], m[3]].filter((c): c is string => !!c).map((c) => COULEURS[c.toLowerCase()]!);
    return { ...(couleurs.length > 0 ? { couleurs } : {}), ...(m[4] ? { couleurChoisie: true } : {}), ...(m[5] ? { par: /you control/i.test(m[5]) ? "you" : "opponent" } : {}), ...(m[6] || /^another$/i.test(m[1]!) ? { autre: true } : {}) };
  }
  // « an instant or sorcery spell you control », « a spell you control ».
  if ((m = /^an? (?:(instant|sorcery|instant or sorcery) )?spell( you control| an opponent controls)?$/i.exec(t))) {
    return { sort: m[1] ? m[1].toLowerCase().split(" or ") : [], ...(m[2] ? { par: /you control/i.test(m[2]) ? "you" : "opponent" } : {}) };
  }
  const o = objet(t);
  if (!o || needsBattlefield(o.filter, true)) return null;
  return { objet: sansPluriel(o), ...(o.pluriel ? { pluriel: true } : {}) };
}

function lireDestinataire(t: string): Pick<Blessures, "joueur" | "enchante" | "autreJoueur" | "permanent" | "planeswalker" | "bataille" | "lot"> | null {
  let m: RegExpExecArray | null;
  if (/^you$/i.test(t)) return { joueur: "you", lot: "source" };
  if (/^another player$/i.test(t)) return { joueur: "any", autreJoueur: true, lot: "destinataire" };
  // Flameblade Angel, Elesh Norn : une fois par source et par destinataire.
  if (/^you or a permanent you control$/i.test(t)) return { joueur: "you", permanent: { filter: { types: [], notTypes: [], controller: "you" } }, lot: "destinataire" };
  // Liliana's Talent.
  if (/^enchanted (?:planeswalker|creature|permanent)$/i.test(t)) return { permanent: { filter: { types: [], notTypes: [] }, subject: "attached" }, lot: "source" };
  if ((m = /^(a player|an opponent|one of your opponents|defending player)$/i.exec(t))) return { joueur: /opponent/i.test(m[1]!) ? "opponent" : "any", lot: "destinataire" };
  if (/^enchanted (?:player|opponent)$/i.test(t)) return { joueur: "any", enchante: true, lot: "destinataire" };
  if (/^one or more of your opponents$/i.test(t)) return { joueur: "opponent", lot: "source" };
  if ((m = /^(a player|an opponent) or (planeswalker|battle)$/i.exec(t))) return { joueur: quiFait(m[1]!), ...(/battle/i.test(m[2]!) ? { bataille: true } : { planeswalker: true }), lot: "destinataire" };
  if ((m = /^(a creature|a permanent) or (player|opponent)$/i.exec(t))) return { joueur: /opponent/i.test(m[2]!) ? "opponent" : "any", permanent: sansPluriel(objet(m[1]!)!), lot: "destinataire" };
  // Vraska the Unseen : « deals combat damage to ~ ».
  if (/^~$/.test(t)) return { permanent: { filter: { types: [], notTypes: [] }, subject: "self" }, lot: "source" };
  const o = objet(t);
  if (!o || o.subject) return null;
  return { permanent: sansPluriel(o), lot: o.pluriel ? "source" : "destinataire" };
}

function lireCartes(t: string): TriggerCondition | null {
  let m: RegExpExecArray | null;
  if (/^you discard ~$/i.test(t)) return evt({ ev: "defausse", par: "you", soi: true });
  if (/^a spell or ability an opponent controls causes you to discard ~$/i.test(t)) return evt({ ev: "defausse", par: "you", soi: true, cause: "opponent" });
  // Spiritual Focus : un déclenchement par carte défaussée (603.2c).
  if (/^a spell or ability an opponent controls causes you to discard a card$/i.test(t)) return evt({ ev: "defausse", par: "you", cause: "opponent" });
  if ((m = /^(you|an opponent|a player) discards? a card with (madness|flashback|cycling|disturb)$/i.exec(t))) return evt({ ev: "defausse", par: quiFait(m[1]!), carte: { types: [], notTypes: [], withKeyword: m[2]!.toLowerCase() } });
  // Shipwreck Sifters : « a Spirit card or a card with disturb » ; Mary Read : « an Island, Pirate, or Vehicle card ».
  if ((m = /^(you|an opponent|a player) discards? an? (.+ or .+?)(?: card)?$/i.exec(t))) {
    const carte = filtreCarte(m[2]) === null || /[A-Z]/.test(m[2]!) ? filtreDeCarteAuChoix(m[2]!) : null;
    if (carte) return evt({ ev: "defausse", par: quiFait(m[1]!), carte });
  }
  if ((m = /^(you|an opponent|a player|one or more players) discards? (one or more|an?) (?:(.+?) )?cards?( for the first time each turn)?$/i.exec(t))) {
    const carte = filtreCarte(m[3]);
    if (carte === null) return null;
    const lot = /^one/i.test(m[2]!);
    return evt({ ev: "defausse", par: quiFait(m[1]!), ...(carte ? { carte } : {}), ...(lot ? { lot: true } : {}), ...(m[4] ? { premier: true } : {}) });
  }
  if ((m = /^(you|an opponent|a player) mills? one or more (?:(.+?) )?cards$/i.exec(t))) {
    const carte = filtreCarte(m[2]);
    return carte === null ? null : evt({ ev: "meule", par: quiFait(m[1]!), ...(carte ? { carte } : {}) });
  }
  if ((m = /^(one or more|an?) (?:(.+?) )?cards? (?:is|are) put into (your|an opponent's|a player's|a) graveyard(?: from (anywhere|your library|your hand|a library))?( for the first time each turn)?$/i.exec(t))) {
    const carte = filtreCarte(m[2]);
    if (carte === null) return null;
    const lot = /^one/i.test(m[1]!);
    if (m[5] && !lot) return null;
    const de = /library/i.test(m[4] ?? "") ? "library" : /hand/i.test(m[4] ?? "") ? "hand" : undefined;
    return evt({ ev: "cimetiere", qui: quiFait(m[3]!.replace(/^your$/i, "you")), ...(carte ? { carte } : {}), ...(lot ? { lot: true } : {}), ...(de ? { de: de as Zone } : {}), ...(m[5] ? { premier: true } : {}) });
  }
  if ((m = /^(one or more|an?) (?:(.+?) )?cards? leaves? (your|an opponent's|a) graveyard$/i.exec(t))) {
    const carte = filtreCarte(m[2]);
    return carte === null ? null : evt({ ev: "cimetiere", quitte: true, qui: quiFait(m[3]!.replace(/^your$/i, "you")), ...(carte ? { carte } : {}), ...(/^one/i.test(m[1]!) ? { lot: true } : {}) });
  }
  return null;
}

function lireActivation(t: string): TriggerCondition | null {
  let m: RegExpExecArray | null;
  if (/^you activate ~'s outlast ability$/i.test(t)) return evt({ ev: "active", par: "you", genre: "outlast", soi: true });
  if ((m = /^(you|a player|an opponent) activates? an? (.+)$/i.exec(t))) {
    const par = quiFait(m[1]!);
    const quoi = m[2]!;
    let n: RegExpExecArray | null;
    if ((n = /^(exhaust|boast) ability(?: that isn't a mana ability)?$/i.exec(quoi))) return evt({ ev: "active", par, genre: n[1]!.toLowerCase() as "exhaust" | "boast" });
    if ((n = /^loyalty ability of an? ([A-Z][a-z]+) planeswalker$/.exec(quoi))) return evt({ ev: "active", par, loyaute: n[1]! });
    if (/^artifact's ability without \{T\} in its activation cost$/i.test(quoi)) return evt({ ev: "active", par, source: { types: ["artifact"], notTypes: [] }, sansEngager: true });
    if (/^ability of enchanted artifact without \{T\} in its activation cost$/i.test(quoi)) return evt({ ev: "active", par, hote: true, sansEngager: true });
    if (/^ability of a card in your graveyard$/i.test(quoi) && par === "you") return evt({ ev: "active", par, cimetiere: true });
    if (/^ability of a source with the chosen name$/i.test(quoi)) return evt({ ev: "active", par, nomChoisi: true });
    if (/^ability that isn't a mana ability$/i.test(quoi)) return evt({ ev: "active", par });
    if (/^ability that targets a creature or player$/i.test(quoi)) return evt({ ev: "active", par, cible: { creature: true, joueur: true } });
    // Elrond, Ceaseless Searblades.
    if ((n = /^ability of an? (creature|[A-Z][a-z]+)$/.exec(quoi))) {
      const source = parsePermanentFilter(n[1]!);
      return source ? evt({ ev: "active", par, source }) : null;
    }
    if ((n = /^ability of an? (.+?)(?: on the battlefield| that isn't a mana ability)$/i.exec(quoi))) {
      const source = parsePermanentFilter(n[1]!);
      return source && !needsBattlefield(source) && !source.controller ? evt({ ev: "active", par, source }) : null;
    }
  }
  return null;
}

function lireAttache(t: string): TriggerCondition | null {
  const m = /^(~|an? .+?) becomes attached to (~|an? .+)$/i.exec(t);
  if (!m) return null;
  const aura = /^an? Aura( you control)?$/i.exec(m[1]!);
  const hote = objet(m[2]!);
  // Enormous Energy Blade : la source, posée sur une créature.
  if (m[1] === "~") {
    const soi = objet("~");
    return soi && hote && !hote.pluriel && m[2] !== "~" ? evt({ ev: "attache", aura: soi, hote }) : null;
  }
  if (!aura || !hote || hote.pluriel) return null;
  return evt({ ev: "attache", aura: { filter: { types: [], notTypes: [], subtype: "Aura", ...(aura[1] ? { controller: "you" } : {}) } }, hote });
}

const ACTIONS: [RegExp, Extract<Evenement, { ev: "action" }>][] = [
  [/^you act at random$/i, { ev: "action", action: "hasard", par: "you" }],
  [/^you foretell a card$/i, { ev: "action", action: "presage", par: "you" }],
  [/^~ becomes plotted$/i, { ev: "action", action: "complote", soi: true }],
  [/^you face a dilemma$/i, { ev: "action", action: "dilemme", par: "you" }],
  [/^you get one or more \{E\}$/i, { ev: "action", action: "energie", par: "you" }],
  [/^you pay life$/i, { ev: "action", action: "pvPayes", par: "you" }],
  [/^an opponent shuffles their library$/i, { ev: "action", action: "melange", par: "opponent" }],
  [/^a spell or ability causes a player to shuffle their library$/i, { ev: "action", action: "melange", par: "any" }],
  [/^a spell or ability causes its controller to shuffle their library$/i, { ev: "action", action: "melange", par: "any", parSoiMeme: true }],
  [/^a creature you control fights$/i, { ev: "action", action: "bat", par: "you" }],
  [/^~ fights$/i, { ev: "action", action: "bat", soi: true }],
  [/^a player chooses one or more targets$/i, { ev: "action", action: "ciblesChoisies" }],
  [/^~ mentors a creature$/i, { ev: "action", action: "mentore", soi: true }],
  [/^(?:equipped|enchanted) creature mentors a creature$/i, { ev: "action", action: "mentore", attache: true }],
  [/^you investigate for the first time each turn$/i, { ev: "action", action: "enquete", par: "you", premier: true }],
  [/^you give a gift$/i, { ev: "action", action: "cadeau", par: "you" }],
  [/^you pay ~'s cumulative upkeep$/i, { ev: "action", action: "entretienPaye", soi: true }],
  [/^~'s cumulative upkeep is paid$/i, { ev: "action", action: "entretienPaye", soi: true }],
  [/^~'s echo cost is paid$/i, { ev: "action", action: "echoPaye", soi: true }],
  [/^~ crews a Vehicle$/i, { ev: "action", action: "pilote", soi: true }],
  [/^~ becomes saddled for the first time each turn$/i, { ev: "action", action: "selle", soi: true, premier: true }],
];

function lireAction(t: string): TriggerCondition | null {
  for (const [re, quoi] of ACTIONS) if (re.test(t)) return evt(quoi);
  // Baral : « a spell or ability you control counters a spell » (`joueur` de l'événement : celui qui contrecarre) ; Multani's Presence : « a spell you've cast is countered ».
  if (/^a spell or ability you control counters a spell$/i.test(t)) return evt({ ev: "action", action: "contre", par: "you" });
  if (/^a spell you've cast is countered$/i.test(t)) return evt({ ev: "action", action: "contre", soi: true });
  return null;
}

// ---------------------------------------------------------------------------------------------
// Vérification

type Source = { instanceId: CardInstanceId; controllerId: PlayerId };

function joueurOk(g: GameState, w: Whose, moi: PlayerId, joueur: PlayerId): boolean {
  if (w === "any") return true;
  if (w === "you") return joueur === moi;
  return joueur !== moi && !areTeammates(g, joueur, moi);
}

/** L'objet sur le champ de bataille ; `vu` : comme il était, s'il est parti avec l'événement (603.10a). */
function objetOk(g: GameState, o: Objet, cardId: CardInstanceId | undefined, source: Source, vu?: CardInstance): boolean {
  if (!cardId) return false;
  if (o.subject === "self") return cardId === source.instanceId;
  if (o.subject === "attached") return g.cards[source.instanceId]?.attachedTo === cardId;
  if (cardId === source.instanceId && o.another && !o.orSelf) return false;
  if (cardId === source.instanceId && o.orSelf) return true;
  const card = vu ?? g.cards[cardId];
  return !!card && precisionsTiennent(g, o, { cardId, controllerId: card.controllerId }, source) && matchesPermanent(g, card, o.filter, source.controllerId);
}

function carteOk(g: GameState, f: PermanentFilter | undefined, id: CardInstanceId): boolean {
  const card = g.cards[id];
  return !!card && (!f || matchesCardInHand(g, card, f, card.ownerId));
}

export function evenementTient(g: GameState, c: Condition, event: TriggerEvent, source: Source): boolean {
  const q = c.quoi;
  const moi = source.controllerId;
  switch (q.ev) {
    case "blessures":
      return event.type === "damageDealt" && blessuresTiennent(g, q, event, source);
    case "marqueurs":
      return event.type === "countersPut" && (q.genre === "*" || event.kind === q.genre) && (!q.par || (q.par === "you" ? event.by === moi : !!event.by && joueurOk(g, "opponent", moi, event.by) && g.cards[event.cardId]?.controllerId === event.by)) && (!q.premier || !!(q.genre === "*" ? event.first : event.premierDuGenre)) && objetOk(g, q.objet, event.cardId, source);
    case "phase":
      return event.type === (q.sens === "in" ? "phasedIn" : "phasedOut") && objetOk(g, q.objet, event.cardId, source);
    case "attaques":
      return event.type === "playerAttacked" && joueurOk(g, "opponent", moi, event.playerId);
    case "assaut":
      return event.type === "attackDeclared" && lotsDAssaut(g, q, event, source).length > 0;
    case "engage":
      return event.type === "tapped" && event.by === moi && objetOk(g, q.objet, event.cardId, source);
    case "sacrifie":
      if (event.type !== "sacrificed" || event.controllerId !== moi || (q.autre && event.cardId === source.instanceId)) return false;
      return permanentMatches({ typeLine: event.typeLine, controllerId: event.controllerId, tapped: false, attacking: false, blocking: false, isToken: event.isToken }, q.filtre, moi);
    case "detruit":
      if (event.type !== "destroyedBy" || !joueurOk(g, q.par, moi, event.by)) return false;
      return permanentMatches({ typeLine: event.typeLine, controllerId: event.controllerId, tapped: false, attacking: false, blocking: false, isToken: event.isToken }, q.filtre, moi);
    case "mana":
      return event.type === "tapped" && !!event.forMana && joueurOk(g, q.par, moi, event.controllerId) && objetOk(g, q.objet, event.cardId, source);
    case "face": {
      if (q.sujet) return event.type === "blocks" && objetOk(g, q.sujet, event.cardId, source) && objetOk(g, q.autre, event.attackerId, source);
      const porteur = q.porteur ? g.cards[g.players[moi]?.ring?.bearer ?? ""] : undefined;
      const moiMeme = q.porteur ? (porteur && porteur.controllerId === moi && isRingBearer(g, porteur) ? porteur.instanceId : undefined) : q.attache ? g.cards[source.instanceId]?.attachedTo : source.instanceId;
      if (!moiMeme) return false;
      if (event.type === "blocks") return !!q.bloque && event.cardId === moiMeme && objetOk(g, q.autre, event.attackerId, source);
      return event.type === "blockedBy" && !!q.bloquee && event.cardId === moiMeme && objetOk(g, q.autre, event.blockerId, source);
    }
    case "defausse":
      if (event.type !== "discarded" || !joueurOk(g, q.par, moi, event.playerId) || (q.premier && event.dejaVu?.includes(genreCarte(q.carte)))) return false;
      if (q.soi && event.cardId !== source.instanceId) return false;
      if (q.cause && (!event.cause || !joueurOk(g, "opponent", moi, event.cause))) return false;
      return carteOk(g, q.carte, event.cardId);
    case "cimetiere":
      if (event.type !== (q.quitte ? "leftGraveyard" : "toGraveyard") || !("playerId" in event) || !("cardId" in event)) return false;
      // Un jeton n'est pas une carte (111.6, 108.2b).
      if (!joueurOk(g, q.qui, moi, event.playerId) || g.cards[event.cardId as CardInstanceId]?.isToken) return false;
      if (q.de && (event.type !== "toGraveyard" || event.from !== q.de)) return false;
      if (q.premier && (event.type !== "toGraveyard" || event.dejaVu?.includes(genreCarte(q.carte)))) return false;
      return carteOk(g, q.carte, event.cardId as CardInstanceId);
    case "meule":
      return event.type === "milled" && joueurOk(g, q.par, moi, event.playerId) && event.cardIds.some((id) => carteOk(g, q.carte, id));
    case "active": {
      if (event.type !== "activated" || !joueurOk(g, q.par, moi, event.playerId)) return false;
      if (q.genre && event.genre !== q.genre) return false;
      if (q.soi && event.sourceId !== source.instanceId) return false;
      if ((q.sansEngager && event.engage) || (q.hote && g.cards[source.instanceId]?.attachedTo !== event.sourceId)) return false;
      if (q.cimetiere && !event.duCimetiere) return false;
      if (q.nomChoisi && !(g.cards[event.sourceId] && nomsDeCarte(g, g.cards[event.sourceId]!).some((n) => memeNomQue(n, g.cards[source.instanceId]?.chosenType)))) return false;
      if (q.loyaute && !(event.loyalty && new RegExp(`\\bPlaneswalker\\b.*—.*\\b${q.loyaute}\\b`).test(event.typeLine))) return false;
      if (q.source && !permanentMatches({ typeLine: event.typeLine, controllerId: event.playerId, tapped: false, attacking: false, blocking: false }, q.source, moi)) return false;
      if (q.cible) {
        const cibles = g.cards[event.cardId]?.targets ?? [];
        if (!cibles.some((x) => (x.kind === "player" ? true : g.cards[x.id]?.zone === "battlefield" && /\bCreature\b/.test(cardTypeLine(g, g.cards[x.id]!))))) return false;
      }
      return true;
    }
    case "attache":
      return event.type === "attache" && objetOk(g, q.aura, event.cardId, source) && objetOk(g, q.hote, event.hostId, source);
    case "avecAutres": {
      if (event.type !== "attackDeclared") return false;
      const moiMeme = q.attache ? g.cards[source.instanceId]?.attachedTo : source.instanceId;
      if (!moiMeme || event.attackers[moiMeme] === undefined) return false;
      return Object.keys(event.attackers).filter((id) => id !== moiMeme && !!g.cards[id] && matchesPermanent(g, g.cards[id]!, q.autres, moi)).length >= q.min;
    }
    case "exil":
      if (q.deMaMain) return event.type === "putIntoExile" && ((event.from === "hand" && event.ownerId === moi && !g.cards[event.cardId]?.isToken) || (event.from === "battlefield" && event.par === moi));
      if (q.tesCreatures) {
        if (event.type !== "putIntoExile") return false;
        const k = g.cards[event.cardId];
        // 603.10a : la créature telle qu'elle était sur le champ de bataille, jeton compris ; une carte de cimetière, telle qu'elle est imprimée.
        if (event.from === "battlefield") return !!k?.lastKnown && k.lastKnown.controllerId === moi && /\bCreature\b/.test(k.lastKnown.typeLine);
        return event.from === "graveyard" && event.ownerId === moi && !!k && /\bCreature\b/.test(g.cardData[k.cardId]?.faces?.[0]?.typeLine ?? g.cardData[k.cardId]?.typeLine ?? "");
      }
      return event.type === "putIntoExile" && !g.cards[event.cardId]?.isToken && (!q.depuis || (!!event.from && q.depuis.includes(event.from)));
    case "mouvement":
      if (event.type !== "mouvement" || event.vers !== q.vers) return false;
      if (q.vers === "library") return !event.isToken;
      return event.de === "battlefield" && permanentMatches({ typeLine: event.typeLine, controllerId: event.controllerId, tapped: false, attacking: false, blocking: false, isToken: event.isToken }, q.permanent ?? CARTES, moi);
    case "joue":
      return event.type === "landPlayed" && !!event.cardId && joueurOk(g, q.par, moi, event.playerId) && objetOk(g, { filter: q.terrain }, event.cardId, source);
    case "cible": {
      if (event.type !== "targeted" || !joueurOk(g, q.par, moi, event.playerId)) return false;
      if (q.source === "activee" ? !g.cards[event.spellId]?.ability?.activated : q.source !== "tous" && !!g.cards[event.spellId]?.ability !== (q.source === "capacite")) return false;
      if (event.targetPlayerId) return !!q.joueur || (!!q.moi && event.targetPlayerId === moi);
      const visee = g.cards[event.cardId];
      if (visee?.zone === "stack") return !!q.sortCreature && visee.controllerId === moi && !visee.ability && /\bCreature\b/.test(cardTypeLine(g, visee));
      return !!q.permanent && objetOk(g, q.permanent, event.cardId, source);
    }
    case "recycle":
      return event.type === "cycled" && joueurOk(g, q.par, moi, event.playerId) && !(q.autre && event.cardId === source.instanceId) && (!q.premier || !!event.premier);
    case "exploite":
      return event.type === "exploits" && g.cards[event.cardId]?.controllerId === moi && !!event.victime && permanentMatches({ typeLine: event.victime.typeLine, controllerId: moi, tapped: false, attacking: false, blocking: false, isToken: event.victime.isToken }, q.victime, moi);
    case "chapitreFinal": {
      if (q.quand === "resolu") return event.type === "action" && event.action === "chapitreFinal" && event.playerId === moi;
      const saga = event.type === "lore" ? g.cards[event.cardId] : undefined;
      if (event.type !== "lore" || saga?.controllerId !== moi) return false;
      const dernier = sagaChapters(g.cardData[saga.cardId], saga.faceIndex);
      return dernier > event.from && dernier <= event.to;
    }
    case "dernierMarqueur": {
      if (event.type !== "countersRemoved" || event.cardId !== source.instanceId || event.kind !== q.genre || event.zone !== (q.exil ? "exile" : "battlefield")) return false;
      const reste = g.cards[event.cardId]?.zone === event.zone ? (g.cards[event.cardId]!.counters[q.genre] ?? 0) : 0;
      return reste === 0;
    }
    case "capaciteDArrivee":
      return event.type === "capaciteDArrivee" && !!event.attaque === !!q.attaque && joueurOk(g, q.chez, moi, event.playerId);
    case "batOuBloquee":
      return ((event.type === "action" && event.action === "bat") || event.type === "blocked") && objetOk(g, q.objet, event.cardId, source);
    case "jetons":
      return event.type === "enters" && !!event.premierJeton && event.controllerId === moi;
    case "sacrifieOuDetruit":
      return (event.type === "sacrificed" || event.type === "destroyedBy") && permanentMatches({ typeLine: event.typeLine, controllerId: event.controllerId, tapped: false, attacking: false, blocking: false, isToken: event.isToken }, q.filtre, moi);
    case "piloteOuSelle":
      if (event.type !== "action" || (event.action !== "pilote" && event.action !== "selleUne") || event.cardId !== source.instanceId) return false;
      return !q.phasePrincipale || (isActivePlayer(g, moi) && (g.turn.step === "main1" || g.turn.step === "main2"));
    case "premierEngagement":
      return event.type === "tapped" && !!event.premier && objetOk(g, q.objet, event.cardId, source);
    case "action":
      if (event.type !== "action" || event.action !== q.action || (q.premier && !event.premier)) return false;
      if (event.saufNom && nomsDeCarte(g, g.cards[source.instanceId]).includes(event.saufNom)) return false;
      if (q.action === "contre" && q.soi) return !!event.cardId && event.lanceur === moi;
      if (q.soi && event.cardId !== source.instanceId) return false;
      if (q.attache && (!event.cardId || event.cardId !== g.cards[source.instanceId]?.attachedTo)) return false;
      if (q.parSoiMeme && event.cause !== event.playerId) return false;
      return !q.par || joueurOk(g, q.par, moi, event.playerId);
  }
}

function blessuresTiennent(g: GameState, q: Blessures, event: Extract<TriggerEvent, { type: "damageDealt" }>, source: Source): boolean {
  if (q.exces && !((event.excess ?? 0) > 0)) return false;
  if ((q.combat && !event.combat) || (q.horsCombat && event.combat) || !(event.amount > 0) || (q.min !== undefined && event.amount < q.min)) return false;
  // --- La source des blessures ---
  if (q.par && !joueurOk(g, q.par, source.controllerId, event.controllerId)) return false;
  if (q.autre && event.cardId === source.instanceId) return false;
  const carte = g.cards[event.cardId];
  if (q.nature && !(q.nature === "creatureOuSort" ? event.sort : event.sort && /\b(?:Instant|Sorcery)\b/.test(carte ? cardTypeLine(g, carte) : ""))) {
    const type = carte?.zone === "battlefield" ? cardTypeLine(g, carte) : (carte?.lastKnown?.typeLine ?? "");
    if (!event.was || !new RegExp(q.nature === "creatureOuSort" ? "\\bCreature\\b" : "\\bPlaneswalker\\b").test(type)) return false;
  }
  if (q.cibleUnique && !event.cibleSeule) return false;
  if (q.couleurs || q.couleurChoisie) {
    const couleurs = carte ? colorsOf(g, carte) : [];
    const voulues = q.couleurs ?? [g.cards[source.instanceId]?.chosenType ?? ""];
    if (!voulues.some((c) => couleurs.includes(c))) return false;
  }
  if (q.sort) {
    if (!event.sort) return false;
    const data = carte && g.cardData[carte.cardId];
    const type = data?.faces?.[carte!.faceIndex]?.typeLine ?? data?.typeLine ?? "";
    if (q.sort.length > 0 && !q.sort.some((x) => new RegExp(`\\b${x}\\b`, "i").test(type))) return false;
  }
  if (q.objet) {
    if (q.objet.subject === "attached") {
      if (!(event.attachments ?? []).some((a) => a.cardId === source.instanceId)) return false;
    } else if (q.objet.subject === "self") {
      if (event.cardId !== source.instanceId) return false;
    } else {
      // Un permanent, vu comme il était s'il est mort des mêmes blessures (603.10a).
      if (!event.was) return false;
      const vu = carte?.zone === "battlefield" ? undefined : ({ ...(carte ?? { instanceId: event.cardId, ownerId: event.controllerId, tapped: false, faceDown: false, counters: {} }), zone: "battlefield", controllerId: event.controllerId, cardId: event.was.dataId, faceIndex: event.was.faceIndex } as CardInstance);
      if (!objetOk(g, q.objet, event.cardId, source, vu)) return false;
    }
  }
  // --- Le destinataire ---
  if (event.playerId) {
    if (q.autreJoueur && event.playerId === source.controllerId) return false;
    if (q.enchante) return g.cards[source.instanceId]?.attachedPlayer === event.playerId;
    if (q.joueur) return joueurOk(g, q.joueur, source.controllerId, event.playerId);
    return !q.permanent;
  }
  if (!event.targetId) return false;
  if (!q.joueur && !q.permanent) return true;
  const cible = g.cards[event.targetId];
  if (!cible) return false;
  const type = cardTypeLine(g, cible);
  if (q.planeswalker && /\bPlaneswalker\b/.test(type)) return true;
  if (q.bataille && /\bBattle\b/.test(type)) return true;
  if (!q.permanent) return false;
  const regle = g.cards[source.instanceId]?.regleDe;
  if (regle && q.permanent.subject === "self") return regle.id === event.targetId && (cible.moves ?? 0) === regle.moves;
  // La créature blessée peut être morte de ces blessures : vue comme elle était (603.10a).
  return objetOk(g, q.permanent, event.targetId, source, cible.zone === "battlefield" ? undefined : ({ ...cible, zone: "battlefield", controllerId: cible.lastKnown?.controllerId ?? cible.controllerId } as CardInstance));
}

/** Les types suivis par `genreCarte` : ceux d'une carte présente, et les autres niés (« nonland »). */
const TYPES_SUIVIS = ["artifact", "creature", "enchantment", "instant", "land", "planeswalker", "sorcery"];

/** « … for the first time each turn » (Rielle) : note sur chaque événement les sortes de cartes déjà vues ce tour, puis ajoute celles de cette action (simultanées, 603.2c). */
export function noterCartesVues(g: GameState, events: TriggerEvent[]): void {
  const suivis = events.filter((e): e is Extract<TriggerEvent, { type: "discarded" | "toGraveyard" }> => e.type === "discarded" || e.type === "toGraveyard");
  if (suivis.length === 0) return;
  const avant = g.turn.cartesVues?.tour === g.turn.number ? g.turn.cartesVues.par : {};
  const apres: Record<string, string[]> = { ...avant };
  for (const e of suivis) {
    const cle = `${e.type}:${e.playerId}`;
    if (avant[cle]) e.dejaVu = avant[cle];
    const carte = g.cards[e.cardId];
    const type = carte ? cardTypeLine(g, carte).toLowerCase() : "";
    apres[cle] = [...new Set([...(apres[cle] ?? []), "toute", ...TYPES_SUIVIS.map((t) => (type.includes(t) ? t : `non-${t}`))])];
  }
  g.turn.cartesVues = { tour: g.turn.number, par: apres };
}

/** « for the first time each turn » : la sorte de cartes suivie dans le tour. */
const genreCarte = (f: PermanentFilter | undefined): string => (!f ? "toute" : f.types[0] ? f.types[0] : f.notTypes[0] ? `non-${f.notTypes[0]}` : "autre");

// ---------------------------------------------------------------------------------------------
// Regroupement et référents

/** Clé des événements simultanés qui ne déclenchent la capacité qu'une fois (603.2c) ; `undefined` : une fois par événement. */
export function cleDuLot(c: TriggerCondition, event: TriggerEvent): string | undefined {
  if (c.on === "tapped" && c.batched) return "engages";
  if (c.on === "countersPut" && c.kind === "*" && event.type === "countersPut") return `marqueurs|${event.cardId}|${event.lot ?? 0}`;
  if (c.on !== "evenement") return undefined;
  const q = c.quoi;
  if (q.ev === "blessures" && event.type === "damageDealt") {
    const lot = event.lot ?? 0;
    if (q.lot === "tout") return `tout|${lot}`;
    return q.lot === "source" ? `${event.cardId}|${lot}` : `${event.cardId}>${event.playerId ?? event.targetId}|${lot}`;
  }
  if (q.ev === "exil" || q.ev === "mouvement" || q.ev === "batOuBloquee" || q.ev === "chapitreFinal") return q.ev;
  if (q.ev === "cible" && q.lot && event.type === "targeted") return `cible|${event.spellId}`;
  if (q.ev === "attaques" || q.ev === "sacrifie" || (q.ev === "engage" && q.lot)) return q.ev;
  // « one or more counters on … » : toutes les sortes mises en même temps, une seule fois par permanent (ou pour tous, « on one or more … »).
  if (q.ev === "marqueurs" && event.type === "countersPut" && (q.lot || (q.genre === "*" && !q.parMarqueur))) return `marqueurs|${q.lot ? "" : event.cardId}|${event.lot ?? 0}`;
  if (q.ev === "face" && q.lot) return "face";
  if ((q.ev === "defausse" || q.ev === "cimetiere") && q.lot && "playerId" in event) return q.ev === "defausse" ? `joueur:${event.playerId}` : "cartes";
  return undefined;
}

/** Combien de fois l'événement déclenche la capacité : « whenever a +1/+1 counter is put on … » une fois par marqueur. */
export function repetitions(c: TriggerCondition, event: TriggerEvent): number {
  return c.on === "evenement" && c.quoi.ev === "marqueurs" && c.quoi.parMarqueur && event.type === "countersPut" ? event.amount : 1;
}

/** L'objet de l'événement qui entre dans le lot (« those creatures »). */
export function objetDuLot(event: TriggerEvent): CardInstanceId | undefined {
  if (event.type === "blockedBy") return event.blockerId;
  if (event.type === "blocks") return event.attackerId;
  if (event.type === "damageDealt") return event.targetId;
  return "cardId" in event ? event.cardId : undefined;
}

/** La quantité de l'événement (« that many », « that much »), additionnée dans un lot. */
export function montantDe(event: TriggerEvent, c?: TriggerCondition): number {
  // « is dealt excess damage, … that excess damage » (120.4a).
  if (event.type === "damageDealt" && c?.on === "evenement" && c.quoi.ev === "blessures" && c.quoi.exces) return event.excess ?? 0;
  // Verrak : « pay that much life again » : les PV payés pour activer la capacité.
  if (event.type === "activated" && event.viePayee) return event.viePayee;
  return "amount" in event && typeof event.amount === "number" ? event.amount : 1;
}

/** Ce que l'effet désigne : « that creature », « that player », « that source's controller », « that many ». */
export function referentsEvenement(g: GameState, c: Condition, event: TriggerEvent, ability: StackAbility, montant: number | undefined): void {
  const q = c.quoi;
  ability.eventAmount = montant ?? montantDe(event);
  const carte = (id: CardInstanceId | undefined, zone?: Zone) => {
    if (!id) {
      delete ability.eventCardId;
      delete ability.eventZone;
      return;
    }
    ability.eventCardId = id;
    if (zone) ability.eventZone = zone;
  };
  if (q.ev === "blessures" && event.type === "damageDealt") {
    // Un permanent blessé précis (« destroy that creature ») ; sinon la source des blessures (« that source »).
    carte(q.permanent && q.lot === "destinataire" ? event.targetId : event.cardId);
    // « a source deals damage to you, … that source's controller » : le contrôleur de la source ; sinon le joueur blessé.
    if (q.joueur === "you" || /\bthat (?:source|creature|permanent)'s controller\b|\bits controller\b/i.test(ability.text)) ability.eventPlayerId = event.controllerId;
    else if (event.playerId) ability.eventPlayerId = event.playerId;
  } else if (q.ev === "detruit" && event.type === "destroyedBy") {
    // Karmic Justice : « that opponent » = le contrôleur du sort ou de la capacité qui a détruit.
    carte(event.cardId, "graveyard");
    ability.eventPlayerId = event.by;
  } else if (q.ev === "mana" && event.type === "tapped") {
    if (event.couleurs) ability.eventCouleurs = [...event.couleurs];
    carte(event.cardId);
    ability.eventPlayerId = event.controllerId;
  } else if (q.ev === "engage" && event.type === "tapped") {
    carte(event.cardId);
  } else if (q.ev === "face" && q.sujet) {
    carte(event.type === "blocks" ? event.cardId : undefined);
  } else if (q.ev === "face") {
    carte(event.type === "blocks" ? event.attackerId : event.type === "blockedBy" ? event.blockerId : undefined);
  } else if (q.ev === "marqueurs" && event.type === "countersPut") {
    carte(event.cardId);
    if (q.par === "adversaireChezLui" && event.by) ability.eventPlayerId = event.by;
  } else if (q.ev === "capaciteDArrivee" && event.type === "capaciteDArrivee") {
    carte(event.cardId);
  } else if ((q.ev === "defausse" || q.ev === "cimetiere") && "cardId" in event) {
    carte(event.cardId as CardInstanceId, q.ev === "cimetiere" && q.quitte ? undefined : "graveyard");
  } else if (q.ev === "phase" && (event.type === "phasedIn" || event.type === "phasedOut")) {
    carte(event.cardId);
  } else if (q.ev === "attache" && event.type === "attache") {
    carte(event.cardId);
    ability.eventHostId = event.hostId;
  } else if (q.ev === "active" && q.sansEngager && event.type === "activated") {
    carte(event.sourceId);
    ability.eventPlayerId = g.cards[event.sourceId]?.controllerId ?? event.playerId;
  } else if (q.ev === "dernierMarqueur") {
    // Orcish Mine : « that land's controller ».
    const hote = event.type === "countersRemoved" ? (g.cards[event.cardId]?.attachedTo ?? g.cards[event.cardId]?.lastKnown?.attachedTo) : undefined;
    if (hote) carte(hote);
  } else if (q.ev === "cible" && event.type === "targeted") {
    carte(event.cardId || undefined);
    ability.eventPlayerId = event.playerId;
  } else if (q.ev === "joue" && event.type === "landPlayed") {
    carte(event.cardId);
    ability.eventPlayerId = event.playerId;
  } else if ((q.ev === "premierEngagement" && event.type === "tapped") || (q.ev === "chapitreFinal" && event.type === "lore")) {
    carte(event.cardId);
  } else if ((q.ev === "piloteOuSelle" || q.ev === "chapitreFinal") && event.type === "action") {
    carte(event.autreId ?? event.cardId);
  } else if (q.ev === "assaut" && q.ensemble && event.type === "attackDeclared") {
    // Zurzoth : « those players » : ceux qu'attaquent les créatures du lot.
    ability.joueursAttaques = [...new Set((ability.batch ?? []).flatMap((id) => event.attackers[id] ?? []))];
  } else if (q.ev === "action" && event.type === "action") {
    carte(event.autreId ?? event.cardId);
    ability.eventPlayerId = event.playerId;
  }
}

// ---------------------------------------------------------------------------------------------
// Garde-fou

/** L'effet lu viserait un autre objet que celui de la phrase : la ligne reste « à la main ». */
export function corpsMalCompris(c: TriggerCondition, effets: Effect[]): boolean {
  // Kitt Kanto : une étape n'a pas de créature d'événement, « that creature » désigne autre chose (la cible de la capacité réflexive).
  if (c.on === "step" && effets.some((e) => e.type === "goad" && "each" in e && e.each?.objets?.includes("event"))) return true;
  if (c.on !== "evenement") return false;
  // Groundchuck & Dirtbag : « Whenever you tap a land for mana, add {G} » est une capacité de mana, qui n'utilise pas la pile (605.4a).
  if (c.quoi.ev === "mana" && effets.some((e) => e.type === "mana" || e.type === "manaAny")) return true;
  // Righteous Indignation : « the blocking creature » est le bloqueur, l'objet de l'événement ; toute autre désignation serait ambiguë.
  if (c.quoi.ev === "face" && c.quoi.sujet && !/^(?:pumpEvent)$/.test(effets[0]?.type ?? "")) return true;
  // Arthur, Marigold Knight : « Return that creature … at end of combat » : celle que l'effet vient de mettre en jeu, pas une créature bloquée.
  return c.quoi.ev !== "face" && effets.some((e) => e.type === "toHandAtEndOfCombat");
}
