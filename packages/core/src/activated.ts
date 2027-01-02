/**
 * Capacités activées des permanents (« {2}{B}, {T}, Sacrifice this artifact:
 * … », « Equip {2} », « −2: … » des planeswalkers), lues dans le texte Oracle.
 *
 * Le moteur paie le coût (mana, engagement, points de vie, sacrifice,
 * loyauté), met la capacité sur la pile et applique les effets qu'il
 * reconnaît à la résolution ; le reste est rappelé dans le journal. Une
 * capacité de mana (« Add … ») se résout tout de suite, sans la pile.
 */
import { reecrireCout, remettreModes, sacrificeAuChoix } from "./lecteurs/activees.js";
import { type EnsembleDeCout, lireListeASacrifier } from "./couts-ensembles.js";
import { lireRestrictions, type QuandActiver } from "./restrictions-activation.js";
import { lireCapaciteDuDonneur, nommeLeDonneur } from "./donneur.js";
import { relireSurLHote } from "./hote-evenement.js";
import { NUMBER_WORDS } from "./text.js";
import { counterKey } from "./counters.js";
import { parseCount, parseXValue, parseStaticCondition, type CountSpec, type StaticCondition } from "./statics.js";
import { filtreAttacheASource, parsePermanentFilterText, parseSpellEffects, permanentLabel, type Amount, type GraveyardFilter, type PermanentFilter, type SpellEffects } from "./effects.js";
import { parseGraveyardTarget, type ResolutionCost } from "./effects-types.js";
import { COLORS, filtreDeCarteAuChoix } from "./effects-filters.js";
import { quantityOf } from "./effects-variable.js";
import { RE_DEFAUSSER_SA_MAIN } from "./motifs-phrases.js";

export interface ActivationCost {
  /** Coût de mana (« {2}{B}{B} »), vide s'il n'y en a pas. */
  mana: string;
  tap: boolean;
  /** Maîtrise de l'eau (701.67) : « Waterbend {5} » : la part du coût de mana (déjà comprise dans `mana`) dont le générique peut se payer en engageant des artefacts et créatures (`tap` de l'action). */
  waterbend?: string;
  /** Sting-Slinger (701.68a) : « Blight 1 » : N marqueurs -1/-1 sur une créature que tu contrôles (`blight` de l'action). */
  blight?: number;
  /** Forensic Researcher (701.59a) : « Collect evidence 3 » : exiler de son cimetière des cartes de valeur de mana totale N ou plus (`exile` de l'action). */
  evidence?: number;
  /** Points de vie à payer. */
  life: number;
  /** Synth Eradicator : « Pay {E}{E}{E} » (marqueurs d'énergie du joueur). */
  energy?: number;
  /** Sphinx of the Revelation : « Pay X {E} » : X marqueurs d'énergie, X choisi à l'activation. */
  energyX?: boolean;
  /** War Room : « Pay life equal to the number of colors in your commanders' color identity » (903.4). */
  lifeCommanderColors?: boolean;
  /** Murderous Betrayal : « Pay half your life, rounded up » (107.1a). */
  lifeHalf?: "up" | "down";
  sacrificeSelf: boolean;
  /** Arena of Glory : « Exert this land » (la source ne se dégage pas à la prochaine étape de dégagement de son contrôleur, 701.43). */
  exert?: boolean;
  /** Défausser la carte (recyclage). */
  discardSelf?: boolean;
  /** Exiler la carte, de son cimetière (encore) ou du champ de bataille (Plaza of Heroes). */
  exileSelf?: boolean;
  /** Timestream Navigator : « Put this creature on the bottom of its owner's library » (coût : la source quitte le champ de bataille). */
  libraryBottomSelf?: boolean;
  /**
   * Fabrication (702.167a) : les matériaux à exiler parmi ses permanents (autres que la source) et les cartes de son cimetière.
   * `exact` : exactement `count` ; sinon `count` ou plus. `types` : un de ces types ; `subtype` : ce sous-type.
   */
  craft?: { count: number; exact: boolean; types: string[]; subtype?: string; label: string };
  /** « Exile this card from your graveyard » (T'Chaka) : la capacité s'active depuis le cimetière. */
  fromGraveyard?: boolean;
  /** « Exile this card from your hand » (Elvish Spirit Guide) : la capacité s'active depuis la main. */
  fromHand?: boolean;
  /** Prévision (702.57) : « Reveal this card from your hand » : la carte est révélée et reste en main. */
  revealSelf?: boolean;
  /** Des cartes de son cimetière à exiler (Kethis : « Exile two legendary cards from your graveyard »), choisies à l'activation. */
  /** Void Attendant : « Put a card an opponent owns from exile into that player's graveyard » (la carte est choisie à l'activation, `exile` de l'action). */
  exileToGraveyard?: boolean;
  /** Shelob : « Put a creature card exiled with ~ into its owner's graveyard » (carte liée à la source, 607.2a). */
  lieeAuCimetiere?: { types: string[] };
  exileFromGraveyard?: { count: number; filter: GraveyardFilter; /** Night Soil : « from a single graveyard ». */ memeCimetiere?: true; /** Battlefield Scrounger : ces cartes vont au-dessous de la bibliothèque, pas en exil. */ sousBibliotheque?: true; /** Ludevic : « Exile X creature cards from your graveyard » (autant que le X payé). */ countX?: boolean; /** Corpseweft : « Exile one or more … » : au moins une carte (Painbringer : « any number of », zéro permis). */ min1?: boolean };
  /** Ludevic : « X can't be 0. » */
  xMin?: number;
  /** Elite Arcanist : « X is the mana value of the exiled card » (la carte liée à la source), Voodoo Doll : « X is the number of pin counters on ~ » : X n'est pas choisi, le texte le fixe (107.3). */
  xDe?: "exilee" | Amount;
  /** Krumar Initiate : « Pay X life » (le X de la capacité). */
  lifeX?: boolean;
  /** Martyr of Sands : « Reveal X white cards from your hand » : des cartes de sa main du filtre, choisies à l'activation (`reveal` de l'action), seulement montrées. */
  revealCards?: { filter: PermanentFilter };
  /** Chthonian Nightmare : « Return this enchantment to its owner's hand » : la source retourne en main pour payer le coût. */
  returnSelf?: boolean;
  /** Un autre permanent à sacrifier (« Sacrifice a creature »), choisi à l'activation. */
  sacrifice?: PermanentFilter;
  /** Combien de permanents du filtre `sacrifice` (« Sacrifice two artifacts », Metalwork Colossus) ; 1 si absent. */
  sacrificeCount?: number;
  /** Sphinx's Herald, Transmutation Font : les permanents sacrifiés forment un ensemble (un de chaque, noms différents). */
  sacrificeEnsemble?: EnsembleDeCout;
  /** Sphinx of the Chimes, Ormos, Key to the Side-Door : les cartes défaussées ont le même nom, des noms différents, ou celui d'un de tes permanents. */
  discardEnsemble?: EnsembleDeCout;
  /** Radiant Lotus : « Sacrifice one or more artifacts » : le joueur choisit combien (au moins un) ; leur nombre devient le X de la capacité (« for each artifact sacrificed this way »). */
  sacrificeAny?: boolean;
  /** Baba Lysaga : « Sacrifice up to three permanents » : avec `sacrificeAny`, le nombre maximal. */
  sacrificeMax?: number;
  /** Chatterfang : « Sacrifice X Squirrels » : X permanents du filtre (107.3a : X est choisi en activant la capacité, zéro permis). */
  sacrificeX?: boolean;
  /** « Sacrifice another creature », « four other artifact creatures » : la source n'est pas parmi les permanents choisis. Sans lui, elle peut l'être (« Sacrifice ten nonland permanents », Bolas's Citadel). */
  sacrificeOther?: boolean;
  /** Elite Headhunter : « Sacrifice another creature or an artifact » : la source ne peut être sacrifiée que si elle remplit ce filtre (celui sans « another »). */
  sacrificeSoi?: PermanentFilter;
  /** « Exile this Vehicle and four other artifact creatures… » (Mechtitan Core) : les permanents choisis (`sacrifice`) sont exilés, pas sacrifiés, et liés à la source. */
  sacrificeExile?: boolean;
  /** « Return a Forest you control to its owner's hand » (Quirion Ranger) : le permanent choisi (`sacrifice`) retourne dans la main de son propriétaire au lieu d'être sacrifié. */
  sacrificeReturn?: boolean;
  /** « {Q} » (107.6) : le permanent doit être engagé, et il se dégage pour payer le coût (Pili-Pala ; Umbral Mantle : la créature équipée, qui a la capacité). */
  untapSelf?: boolean;
  /** Sunforger : « Unattach this Equipment » : la source doit être attachée, elle se détache pour payer le coût. */
  unattachSelf?: boolean;
  /**
   * Blazing Torch, Heartseeker, Fishing Pole, Hankyu : capacité donnée à la créature équipée, payée avec l'Équipement qui la donne (`donneur.ts`, 201.5a) : le
   * sacrifier, le détacher, l'exiler, l'engager ou en retirer tous les marqueurs de cette sorte (leur nombre est le X de la capacité).
   */
  donneur?: { id: string; sacrifie?: true; detache?: true; exile?: true; engage?: true; marqueurs?: string };
  /** « Discard a card » : des cartes de sa main à défausser, choisies à l'activation (Trading Post). */
  discardCards?: number;
  /** Penance, Leashling : « Put a card from your hand on top of your library » : les cartes choisies (`discardCards`) vont sur la bibliothèque au lieu d'être défaussées. */
  discardToTop?: boolean;
  /** Cadaverous Bloom : « Exile a card from your hand » : les cartes choisies (`discardCards`) sont exilées au lieu d'être défaussées. */
  discardToExile?: boolean;
  /** « Discard a card with mana value X » : la carte défaussée doit avoir la valeur de mana X choisie. */
  discardMvX?: true;
  /** Millikin : « Mill a card » : N cartes du dessus de la bibliothèque au cimetière (118.3 : il en faut autant). */
  mill?: number;
  /** Clay Golem : « {6}, Roll a d8: … where X is the result » : le résultat du dé lancé en payant le coût. */
  de?: number;
  /** Seasoned Tactician : « Exile the top four cards of your library » (il en faut autant, 118.3). */
  exileTopLibrary?: number;
  /** Alms : « Exile the top card of your graveyard » ; Necratog : « the top creature card » (404.2 : l'ordre du cimetière compte). */
  exileTopGraveyard?: { type?: string };
  /** « Discard an Elf card » (Lys Alana Scarblade) : seules les cartes de la main de ce type de créature conviennent. */
  discardSubtype?: string;
  /** « Discard a creature card » (Fauna Shaman) : seules les cartes de la main de ce type de carte conviennent. */
  discardType?: string;
  /** « Discard a nonblack card » (Krovikan Sorcerer), « Discard a historic card » (Sanctum Spirit), « Discard a legendary card » : la carte de la main doit correspondre au filtre. */
  discardFilter?: PermanentFilter;
  /** Grandeur : « Discard another card named ~ » : une carte du même nom que la source. */
  discardSameName?: true;
  /** « Discard a card at random » (Ogre Shaman, Amok) : les cartes sont tirées au hasard dans la main au paiement, sans choix. */
  discardRandom?: boolean;
  /** « Discard your hand » (Null Brooch, Slate of Ancestry) : toute la main est défaussée au paiement. */
  discardHand?: boolean;
  /**
   * « Tap four untapped creatures you control » (Nullmage Shepherd, Voice of the Woods) : engager d'autres permanents
   * dégagés du filtre, choisis à l'activation (le mal d'invocation n'empêche pas de les engager).
   */
  tapOthers?: { count: number; filter: PermanentFilter; /** Halo Fountain : « Untap two tapped creatures you control » (le coût dégage au lieu d'engager). */ untap?: boolean; /** Aryel : « Tap X untapped Knights you control ». */ countX?: boolean; /** Kumena : « Tap another untapped Merfolk you control ». */ another?: boolean };
  /** « Discard X cards » (Gix) : autant de cartes de sa main que l'on veut ; X = leur nombre. */
  discardX?: boolean;
  /** Loyauté ajoutée (+1) ou retirée (−2) d'un planeswalker. */
  loyalty?: number;
  /** Chandra, Awakened Inferno : « −X » : X choisi à l'activation (`x` de l'action), retiré de la loyauté ; il devient le X de la capacité. */
  loyaltyX?: boolean;
  /** « Remove a charge counter from this Vehicle » (Reckoner Bankbuster) : retirer des marqueurs de la source. */
  /** Stalking Leonin : « Reveal the player you chose ». */
  revealSecretPlayer?: boolean;
  /** Barrenton Medic : « Put a -1/-1 counter on this creature: Untap this creature. » (coût : poser des marqueurs sur la source). */
  putCounter?: { kind: string; count: number };
  /**
   * Tekuthal : « Remove three counters from among other artifacts, creatures, and planeswalkers you control » ; O'aka : « Remove a counter from a nonland
   * permanent you control » : des marqueurs de ses permanents du filtre (`kind` : d'une seule sorte), choisis à l'activation (`counters` de l'action, un par marqueur).
   */
  removeCountersAmong?: { /** Ion Storm : « a +1/+1 counter or a charge counter » : l'une de ces sortes. */ kinds?: string[]; /** Ooze Flux : « Remove one or more … » : au moins un marqueur. */ min1?: boolean; count: number; filter: PermanentFilter; kind?: string; other?: boolean; /** Hovel Hurler : « Remove a counter from this creature » : de la source seulement. */ soi?: boolean; /** Retribution of the Ancients : « Remove X +1/+1 counters from among creatures you control ». */ countX?: boolean; /** Moxite Refinery : « from an artifact or creature you control » : tous du même permanent. */ single?: boolean };
  removeCounter?: { /** Simic Manipulator : « Remove one or more … counters from ~ » : au moins un. */ min1?: boolean; /** Torture Chamber, Essence Bottle : « Remove all pain counters from ~ » : tous, leur nombre est le X de la capacité (« removed this way »). */ all?: boolean; kind: string; count: number; /** « Remove any number of storage counters » / « Remove X … » : le joueur choisit le nombre retiré (`x` de l'action) ; il devient le X de la capacité (« removed this way »). */ any?: boolean };
  /** Équipage (« Crew 3 ») : engager d'autres créatures dégagées de force totale au moins égale, choisies à l'activation. */
  crew?: number;
  /** Station : engager une seule autre créature (sa force donne les marqueurs de charge). */
  station?: boolean;
  /** « This ability costs {1} less to activate for each legendary creature you control » (Otawara). */
  reduction?: { amount: number; /** Belt of Giant Strength : « where X is the power of the creature it targets » (601.2f : la cible est déjà choisie). */ forceDeLaCible?: true; per?: PermanentFilter; /** Mariposa Military Base : « for each rad counter you have » (marqueurs du joueur). */ perPlayerCounter?: string; /** Exploding Barrel : « for each pressure counter on this artifact », Pteramander : « for each instant and sorcery card in your graveyard » (décompte de statique, la source pour référence). */ count?: CountSpec; /** Loreseeker's Stone : « This ability costs {1} more to activate for each card in your hand » : le coût augmente (601.2f). */ more?: boolean; /** Esquire of the King : « costs {2} less to activate if you control a legendary creature » : une seule fois, si la condition tient (lue du côté de la source). */ cond?: StaticCondition };
  /** Arm-Mounted Anchor : « This ability costs {2} less to activate if you have one or fewer cards in hand. » */
  handReduction?: { amount: number; maxCards: number };
}

export interface ActivatedAbility {
  /** Texte de la capacité, tel qu'imprimé. */
  text: string;
  /** Capacité donnée qui nomme l'objet qui la donne (`donneur.ts`) : son texte avec la marque de cet objet, celui à relire. */
  texteDonne?: string;
  /** Blazing Torch : l'effet parle de l'objet qui donne la capacité : il en est la source à la résolution. */
  effetDuDonneur?: true;
  /** Texte du coût (avant « : »). */
  costText: string;
  cost: ActivationCost;
  effects: SpellEffects;
  /** D'où on l'active : le champ de bataille, le cimetière (« Return this card from your graveyard… ») ou la main (recyclage). */
  zone: "battlefield" | "graveyard" | "hand" | /** Greater Gargadon : « Activate only if this card is suspended » (702.62b). */ "exile" | /** Derevi : « Put ~ onto the battlefield from the command zone » (113.6b). */ "command";
  /** Commander ninjutsu (702.49d) : aussi depuis la zone de commandement. */
  commandZone?: boolean;
  /** Seulement à la vitesse d'un rituel (équipement, loyauté, « Activate only as a sorcery »). */
  sorcery: boolean;
  /** Stalking Leonin : « Activate only once. » (une seule fois tant que le permanent reste sur le champ de bataille). */
  onlyOnce?: boolean;
  /** Une fois par tour (« Activate only once each turn », loyauté). */
  oncePerTurn: boolean;
  /** « Activate no more than twice each turn. » (Pit Imp) : nombre maximal d'activations par tour. */
  maxPerTurn?: number;
  /** Capacité de mana : elle n'utilise pas la pile. */
  mana: boolean;
  /** Équiper. */
  equip: boolean;
  /** « Activate only during your turn. » */
  ownTurn?: boolean;
  /** « You can't activate this ability during combat. » */
  notInCombat?: boolean;
  /** Najeela : « Activate only during combat » (toute étape de la phase de combat, 506.1). */
  onlyCombat?: boolean;
  /** Lion's Eye Diamond : « Activate only as an instant » : une capacité de mana qui demande quand même la priorité (jamais pendant qu'on paie un coût). */
  instantOnly?: boolean;
  /** « Activate only during your turn, before attackers are declared. » (Loyal Retainers) */
  beforeAttackers?: boolean;
  /** « Activate only if you control your commander. » (T'Chaka) */
  ifCommander?: boolean;
  /** « Activate only during your upkeep. » (Scourglass) */
  onlyUpkeep?: boolean;
  /** Angus Mackenzie : « Activate only before the combat damage step. » (de n'importe quel tour) */
  beforeCombatDamage?: boolean;
  /** Power-up (Immortus) : à n'activer qu'une fois par permanent ; le coût baisse de son coût de mana s'il est arrivé ce tour. */
  powerUp?: boolean;
  /** Épuisement (702.177a) : « Exhaust — cost: effect » : chaque capacité d'épuisement ne s'active qu'une seule fois. */
  exhaust?: boolean;
  /** Action spéciale (116.2c) : « You may pay {W} to end this effect » (Licides), Leonin Arbiter : payée puis appliquée tout de suite, sans pile ni réponse. */
  speciale?: true;
  /** « Activate only if you have the city's blessing. » (Arch of Orazca) */
  ifBlessing?: boolean;
  /** « Max speed — … » (702.179f) : seulement si la vitesse de son contrôleur est 4. */
  maxSpeed?: boolean;
  /** Reconfigurer : « Activate only if this permanent is attached to a creature » (702.151a). */
  ifAttached?: boolean;
  /** Fanfaronnade (702.142a) : seulement si cette créature a attaqué ce tour (une fois par tour). */
  boast?: boolean;
  /** « Any player may activate this ability » (Flailing Ogre, Saproling Cluster…) : tout joueur peut l'activer, pas seulement le contrôleur de la source ; il la contrôle alors (602.2). */
  anyPlayer?: boolean;
  /** Capricopian : « Only the player ~ is attacking may activate this ability and only during the declare attackers step » (avec `anyPlayer`). */
  joueurAttaque?: true;
  /** « Only your opponents may activate this ability » (avec `anyPlayer`) : pas le contrôleur de la source ni son équipe. */
  onlyOpponents?: true;
  /** « … but only during their draw step » (Well of Knowledge) : seulement pendant l'étape de pioche du joueur qui active. */
  onlyDraw?: boolean;
  /** « … but only during their turn before the end step » (Mana Cache) : avant l'étape de fin du tour. */
  beforeEndStep?: boolean;
  /** « Activate only if you control three or more artifacts. » (Inventors' Fair, Spire of Industry) */
  ifControls?: { filter: PermanentFilter; atLeast: number };
  /** « Activate only if there are four or more card types among cards in your graveyard » (Balustrade Wurm), « if you have no cards in hand » (Ragamuffyn) : toute condition lue par `parseStaticCondition`, vérifiée à l'activation (602.5b). */
  activateIf?: StaticCondition;
  /** « Activate only during the declare attackers step and only if you've been attacked this step » : étapes et tour, comme « Cast ~ only … » (`restrictions-activation.ts`). */
  quand?: QuandActiver;
  /** Skyblade's Boon : « Activate only if ~ is on the battlefield or in your graveyard ». */
  aussiCimetiere?: true;
}

/**
 * Le X d'une capacité dont le coût compte des objets, des points de vie ou des marqueurs (« Tap X untapped Knights you control », « Exile X cards from your graveyard ») :
 * il est choisi en activant la capacité (107.3a, 602.2b), avec ou sans {X} dans le coût de mana.
 */
export function coutEnX(cost: ActivationCost): boolean {
  return !!(cost.sacrificeX || cost.tapOthers?.countX || cost.exileFromGraveyard?.countX || cost.removeCountersAmong?.countX || cost.revealCards || cost.lifeX || cost.discardX || cost.discardMvX || cost.energyX || cost.removeCounter?.any);
}

/** Lit un coût (« {2}, {T}, Sacrifice ~ », « Pay 1 life », « −2 ») ; `null` s'il n'est pas compris. */
function parseActivationCost(text: string): ActivationCost | null {
  const cost: ActivationCost = { mana: "", tap: false, life: 0, sacrificeSelf: false };
  if (/^[−-]X$/.test(text.trim())) return { ...cost, loyalty: 0, loyaltyX: true };
  const loyalty = /^([+−-])?(\d+)$/.exec(text.trim());
  if (loyalty) {
    const n = parseInt(loyalty[2]!, 10);
    cost.loyalty = loyalty[1] === "+" ? n : loyalty[1] ? -n : 0;
    return cost;
  }
  // Zombie Assassin : « Exile two cards from your graveyard and ~ » : deux coûts.
  text = text.replace(/\b(exile (?:an?|two|three|four|five|\d+) (?:[a-z]+ )?cards? from your graveyard) and ~/i, "$1, Exile ~").replace(/\bpay half your life, rounded (up|down)\b/i, "Pay half your life rounded $1");
  // Le filtre peut contenir des virgules (« artifacts, creatures, and planeswalkers ») : la partie est lue avant le découpage.
  const among = /(?:^|,\s*)remove (x|one or more|a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:([\w+/-]+) )?counters? from (among )?(other |another )?(?:an? )?(.+?) you control$/i.exec(text.trim());
  if (among) {
    const countX = /^(?:x|one or more)$/i.test(among[1]!);
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const filter = parsePermanentFilterText(`${among[5]!} you control`);
    if (!filter) return null;
    cost.removeCountersAmong = { count: countX ? 0 : words[among[1]!.toLowerCase()] ?? parseInt(among[1]!, 10), filter: { ...filter, controller: "you" }, ...(among[2] ? { kind: counterKey(among[2]) } : {}), ...(among[4] ? { other: true } : {}), ...(countX ? { countX, ...(among[3] ? {} : { single: true }), ...(/^one/i.test(among[1]!) ? { min1: true } : {}) } : {}) };
    text = text.trim().slice(0, among.index);
    if (!text.trim()) return cost;
  }
  // Greater Gargadon : « Sacrifice an artifact, creature, or land » : une liste de types, pas trois coûts.
  text = text.replace(/\b(sacrifice an? [a-z]+), ([a-z]+), or ([a-z]+)\b/i, "$1 or $2 or $3");
  // Sphinx's Herald, Urborg Panther : « Sacrifice a white creature, a blue creature, and a black creature » (les virgules séparent les objets, pas les coûts).
  const liste = /(^|, )sacrifice (an? [^,]+, (?:an? [^,]+, )*and (?:an? [^,]+|~))$/i.exec(text);
  const ensemble = liste && lireListeASacrifier(liste[2]!);
  if (ensemble) {
    const { chacun, soi } = ensemble;
    cost.sacrifice = { types: [], notTypes: [], anyOf: chacun.map(({ controller: _c, ...f }) => f), controller: "you" };
    cost.sacrificeCount = chacun.length;
    cost.sacrificeEnsemble = { chacun };
    if (soi) cost.sacrificeSelf = true;
    text = text.slice(0, liste.index);
    if (text === "") return cost;
  }
  for (const raw of text.split(/,\s*/)) {
    const part = raw.trim();
    let m: RegExpExecArray | null;
    if (/^\{T\}$/i.test(part)) cost.tap = true;
    else if (/^(\{[0-9WUBRGCSX/P]+\})+$/i.test(part)) cost.mana += part;
    else if ((m = /^waterbend ((?:\{[^}]+\})+)$/i.exec(part))) {
      cost.waterbend = m[1]!;
      cost.mana += m[1]!;
    }
    else if ((m = /^blight (\d+)$/i.exec(part))) cost.blight = parseInt(m[1]!, 10);
    else if ((m = /^collect evidence (\d+)$/i.exec(part))) cost.evidence = parseInt(m[1]!, 10);
    else if ((m = /^pay ((?:\{E\})+)$/i.exec(part))) cost.energy = (cost.energy ?? 0) + m[1]!.length / 3;
    // Roil Cartographer : « Pay six {E} » ; Sphinx of the Revelation : « Pay X {E} » (X choisi à l'activation).
    else if ((m = /^pay (x|one|two|three|four|five|six|seven|eight|nine|ten|\d+) \{E\}$/i.exec(part))) {
      if (/^x$/i.test(m[1]!)) cost.energyX = true;
      else cost.energy = (cost.energy ?? 0) + (NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10));
    }
    else if ((m = /^pay (\d+) life$/i.exec(part))) cost.life += parseInt(m[1]!, 10);
    else if (/^pay x life$/i.test(part)) cost.lifeX = true;
    else if ((m = /^pay half your life rounded (up|down)$/i.exec(part))) cost.lifeHalf = m[1]!.toLowerCase() as "up" | "down";
    else if (/^return ~ to its owner's hand$/i.test(part)) cost.returnSelf = true;
    // Martyr of Frost : « Reveal X blue cards from your hand ».
    else if ((m = /^reveal x (white|blue|black|red|green) cards from your hand$/i.exec(part))) cost.revealCards = { filter: { types: [], notTypes: [], colors: [COLORS[m[1]!.toLowerCase()]!] } };
    // Metalworker, Rosheen : « Reveal any number of artifact cards in your hand » (au début de la capacité, ramenée en coût par `parseActivatedLine`).
    else if ((m = /^reveal (?:x|any number of) (.+?) cards?( with .+?)? from your hand$/i.exec(part))) {
      const filter = parsePermanentFilterText(`${m[1]!}${m[2] ?? ""}`);
      if (!filter) return null;
      cost.revealCards = { filter: { ...filter, controller: undefined } };
    }
    else if (/^pay life equal to the number of colors in your commanders' color identity$/i.test(part)) cost.lifeCommanderColors = true;
    else if (/^sacrifice ~$/i.test(part)) cost.sacrificeSelf = true;
    // Mount Doom : « Sacrifice Mount Doom and a legendary artifact » (la source et un autre permanent).
    else if ((m = /^sacrifice ~ and an? (.+?)(?: you control)?$/i.exec(part)) && parsePermanentFilterText(`${m[1]!} you control`)) {
      cost.sacrificeSelf = true;
      cost.sacrificeOther = true;
      cost.sacrifice = { ...parsePermanentFilterText(`${m[1]!} you control`)!, controller: "you" };
    }
    else if (/^put ~ on the bottom of its owner's library$/i.test(part)) cost.libraryBottomSelf = true;
    // Daniels : depuis le cimetière.
    else if (/^put ~ from your graveyard on the bottom of your library$/i.test(part)) {
      cost.libraryBottomSelf = true;
      cost.fromGraveyard = true;
    }
    else if (/^exert ~$/i.test(part)) cost.exert = true;
    // Stalking Leonin : « Reveal the player you chose » (le joueur choisi en secret ; une seule fois).
    else if (/^reveal the player you chose$/i.test(part)) cost.revealSecretPlayer = true;
    // Plaza of Heroes : « {3}, {T}, Exile this land: … ».
    else if (/^exile ~$/i.test(part)) cost.exileSelf = true;
    // Mechtitan Core : « Exile this Vehicle and four other artifact creatures and/or Vehicles you control ».
    else if ((m = /^exile ~ and (one|two|three|four|five) other (.+?)( and\/or Vehicles)? you control$/i.exec(part))) {
      const filter = parsePermanentFilterText(`${m[2]!.replace(/ creatures$/, " creature")} you control`) ?? null;
      if (!filter) return null;
      cost.exileSelf = true;
      cost.sacrificeExile = true;
      cost.sacrificeOther = true;
      cost.sacrifice = { ...filter, controller: "you", ...(m[3] ? { orVehicle: true } : {}) };
      cost.sacrificeCount = { one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]!.toLowerCase()]!;
    }
    // Food Chain : « Exile a creature you control » : comme un sacrifice, mais le permanent choisi est exilé (`sacrificeExile`).
    else if ((m = /^exile (a|an|another) (.+?) you control(?: face up)?$/i.exec(part)) && !/\bcards?\b/i.test(m[2]!)) {
      const filter = parsePermanentFilterText(`${m[2]!} you control`) ?? null;
      if (!filter) return null;
      cost.sacrificeExile = true;
      cost.sacrifice = { ...filter, controller: "you" };
      if (/^another$/i.test(m[1]!)) cost.sacrificeOther = true;
    }
    // Quirion Ranger, Wirewood Symbiote : « Return a Forest you control to its owner's hand ».
    // Multani, Yavimaya's Avatar : « Return two lands you control to their owner's hand ».
    else if ((m = /^return (a|an|two|three) (.+?) you control to (?:its|their) owner's hand$/i.exec(part))) {
      const n = { a: 1, an: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!;
      const filter = parsePermanentFilterText(n > 1 ? m[2]!.replace(/s$/, "") : m[2]!);
      if (!filter) return null;
      cost.sacrifice = { ...filter, controller: "you" };
      cost.sacrificeReturn = true;
      if (n > 1) cost.sacrificeCount = n;
    }
    else if (/^\{Q\}$/.test(part)) cost.untapSelf = true;
    else if (/^unattach (?:~|this equipment)$/i.test(part)) cost.unattachSelf = true;
    else if (/^exile ~ from your graveyard$/i.test(part)) {
      cost.exileSelf = true;
      cost.fromGraveyard = true;
    }
    else if (/^put a card an opponent owns from exile into that player's graveyard$/i.test(part)) cost.exileToGraveyard = true;
    else if ((m = /^put an? (?:(creature|artifact|enchantment|land|planeswalker|instant|sorcery) )?card exiled with (?:~|this [a-z]+) into its owner's graveyard$/i.exec(part))) cost.lieeAuCimetiere = { types: m[1] ? [m[1].toLowerCase()] : [] };
    else if (/^discard (?:this card|~)$/i.test(part)) cost.discardSelf = true;
    // Elvish Spirit Guide : « Exile this card from your hand: Add {G}. »
    else if (/^exile (?:this card|~) from your hand$/i.test(part)) {
      cost.exileSelf = true;
      cost.fromHand = true;
    }
    else if (/^reveal (?:this card|this creature|~) from your hand$/i.test(part)) {
      cost.revealSelf = true;
      cost.fromHand = true;
    }
    // « Exile two legendary cards from your graveyard » (Kethis), « Exile another creature card from your graveyard » (Gallia), « Exile an instant or sorcery card … » (Postmortem Professor), « Exile seven other cards … » (Bone Dragon) : la source n'est jamais choisie.
    else if ((m = /^exile (x|any number of|one or more) (?:(creature|artifact|instant|sorcery|land|enchantment) )?cards from your graveyard$/i.exec(part))) {
      cost.exileFromGraveyard = { count: 0, filter: { types: m[2] ? [m[2].toLowerCase()] : [], whose: "you" }, countX: true, ...(/^one/i.test(m[1]!) ? { min1: true } : {}) };
    }
    else if ((m = /^exile (?:(a|an|one|two|three|four|five|six|seven|eight|\d+) (?:other )?|another )(legendary )?((?:creature|artifact|enchantment|land|planeswalker|instant|sorcery)(?: or (?:creature|artifact|enchantment|land|planeswalker|instant|sorcery))* )?cards? from your graveyard$/i.exec(part))) {
      const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
      const count = m[1] ? (words[m[1].toLowerCase()] ?? parseInt(m[1], 10)) : 1;
      const filter: GraveyardFilter = { types: m[3] ? m[3].trim().toLowerCase().split(" or ") : [], whose: "you", ...(m[2] ? { legendary: true } : {}) };
      cost.exileFromGraveyard = { count, filter };
    }
    // Night Soil : le cimetière de n'importe quel joueur, le même pour toutes.
    else if ((m = /^exile (two|three|four) ((?:creature|artifact|enchantment|land|instant|sorcery) )?cards from a single graveyard$/i.exec(part))) {
      cost.exileFromGraveyard = { count: NUMBER_WORDS[m[1]!.toLowerCase()]!, filter: { types: m[2] ? [m[2].trim().toLowerCase()] : [], whose: "any" }, memeCimetiere: true };
    }
    // « Exile an Elf card from your graveyard » (Scarred Vinebreeder), « exile two creature cards from your graveyard » (Skywarp Skaab) : tout filtre de carte de cimetière lu par `parseGraveyardTarget`.
    else if ((m = /^exile (a|an|one|two|three|four|five|six|seven|eight|\d+|another) (?:other )?(.+?) cards?( with mana value X)? from your graveyard$/i.exec(part)) && parseGraveyardTarget(`target ${m[2]!.replace(/^(?:a|an) /i, "")} card${m[3] ?? ""} from your graveyard`)) {
      const words: Record<string, number> = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
      cost.exileFromGraveyard = { count: words[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10), filter: parseGraveyardTarget(`target ${m[2]!} card${m[3] ?? ""} from your graveyard`)! };
    }
    // Battlefield Scrounger : « Put three cards from your graveyard on the bottom of your library » (choisies comme une exile, puis rangées dans l'ordre voulu, 401.4).
    else if ((m = /^put (a|two|three|four|five) cards? from your graveyard on the bottom of your library$/i.exec(part))) {
      cost.exileFromGraveyard = { count: m[1]!.toLowerCase() === "a" ? 1 : NUMBER_WORDS[m[1]!.toLowerCase()]!, filter: { types: [], whose: "you" }, sousBibliotheque: true };
    }
    // Barrenton Medic : « Put a -1/-1 counter on ~ » en coût.
    else if ((m = /^put (a|an|one|two|three) ([\w+/-]+) counters? on ~$/i.exec(part))) {
      cost.putCounter = { kind: counterKey(m[2]!), count: { a: 1, an: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]! };
    }
    // Khalni Heart Expedition : « Remove three quest counters from this enchantment and sacrifice it ».
    // Trenzalore Clocktower : « Remove twelve time counters from ~ and exile it ».
    else if ((m = /^remove (a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+) ([\w+/-]+) counters? from ~( and (sacrifice|exile) (?:it|~))?$/i.exec(part))) {
      cost.removeCounter = { kind: counterKey(m[2]!), count: { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) };
      if (m[3] && /sacrifice/i.test(m[4]!)) cost.sacrificeSelf = true;
      if (m[3] && /exile/i.test(m[4]!)) cost.exileSelf = true;
    }
    // Fountain of Cho, Blue Mana Battery : « Remove any number of storage counters from ~ » ; Saltcrusted Steppe : « Remove X storage counters from ~ ».
    // Torture Chamber, Essence Bottle, Geometric Nexus : « Remove all pain counters from this artifact » (leur nombre : « the number of pain counters removed this way »).
    else if ((m = /^remove all ([\w+/-]+) counters from ~( and (sacrifice|exile) (?:it|~))?$/i.exec(part))) {
      cost.removeCounter = { kind: counterKey(m[1]!), count: 0, all: true };
      if (m[2] && /sacrifice/i.test(m[3]!)) cost.sacrificeSelf = true;
      if (m[2] && /exile/i.test(m[3]!)) cost.exileSelf = true;
    }
    else if ((m = /^remove (any number of|x|one or more) ([\w+/-]+) counters? from ~( and (sacrifice|exile) (?:it|~))?$/i.exec(part))) {
      cost.removeCounter = { kind: counterKey(m[2]!), count: 0, any: true, ...(/^one/i.test(m[1]!) ? { min1: true } : {}) };
      // Hourglass of the Lost : « Remove X time counters from this artifact and exile it ».
      if (m[3] && /sacrifice/i.test(m[4]!)) cost.sacrificeSelf = true;
      if (m[3] && /exile/i.test(m[4]!)) cost.exileSelf = true;
    }
    // Hovel Hurler, Burdened Stoneback : « Remove a counter from this creature » (n'importe quelle sorte, choisie à l'activation) ; Reaping Willow : « Remove two counters … ».
    // Ion Storm : « Remove a +1/+1 counter or a charge counter from a permanent you control ».
    else if (!cost.removeCountersAmong && (m = /^remove a (\+1\/\+1|-1\/-1|[a-z]+) counter or an? (\+1\/\+1|-1\/-1|[a-z]+) counter from an? (.+?) you control$/i.exec(part)) && parsePermanentFilterText(m[3]!)) {
      cost.removeCountersAmong = { count: 1, filter: { ...parsePermanentFilterText(m[3]!)!, controller: "you" }, kinds: [counterKey(m[1]!), counterKey(m[2]!)] };
    }
    else if (!cost.removeCountersAmong && (m = /^remove (a|one|two|three|four|five|x|one or more) counters? from ~$/i.exec(part))) {
      const mot = m[1]!.toLowerCase();
      const countX = /^(?:x|one or more)$/.test(mot);
      cost.removeCountersAmong = { count: countX ? 0 : NUMBER_WORDS[mot]!, filter: { types: [], notTypes: [] }, soi: true, ...(countX ? { countX, single: true, ...(mot === "x" ? {} : { min1: true }) } : {}) };
    }
    else if (/^discard x cards$/i.test(part)) cost.discardX = true;
    else if (RE_DEFAUSSER_SA_MAIN.test(part)) cost.discardHand = true;
    // Ogre Shaman, Greel : « Discard a card at random », « Discard two cards at random ».
    else if ((m = /^discard (a|one|two|three|four) cards? at random$/i.exec(part))) {
      cost.discardCards = { a: 1, one: 1, two: 2, three: 3, four: 4 }[m[1]!.toLowerCase()]!;
      cost.discardRandom = true;
    }
    else if ((m = /^discard (a|one|two|three) cards?$/i.exec(part))) cost.discardCards = { a: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!;
    else if (/^put a card from your hand on top of your library$/i.test(part)) {
      cost.discardCards = 1;
      cost.discardToTop = true;
    }
    else if ((m = /^exile (a|two|three) cards? from your hand$/i.exec(part))) {
      cost.discardCards = { a: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!;
      cost.discardToExile = true;
    }
    // Jhoira of the Ghitu.
    else if (/^exile a nonland card from your hand$/i.test(part)) {
      cost.discardCards = 1;
      cost.discardToExile = true;
      cost.discardFilter = { types: [], notTypes: ["land"] };
    }
    // Kozilek, the Great Distortion ; Knollspine Invocation : X est la valeur de mana de la carte défaussée (107.3a : annoncé d'abord).
    else if (/^discard a card with mana value X$/i.test(part)) {
      cost.discardCards = 1;
      cost.discardMvX = true;
    }
    else if ((m = /^roll a d(\d+)$/i.exec(part))) cost.de = parseInt(m[1]!, 10);
    else if ((m = /^mill (a|two|three|four|five|six) cards?$/i.exec(part))) cost.mill = m[1]!.toLowerCase() === "a" ? 1 : NUMBER_WORDS[m[1]!.toLowerCase()]!;
    else if ((m = /^exile the top (?:(two|three|four|five|six|seven|eight|nine|ten) cards|card) of your library$/i.exec(part))) cost.exileTopLibrary = m[1] ? NUMBER_WORDS[m[1].toLowerCase()]! : 1;
    else if ((m = /^exile the top (creature )?card of your graveyard$/i.exec(part))) cost.exileTopGraveyard = m[1] ? { type: "creature" } : {};
    // Lys Alana Scarblade : « Discard an Elf card ».
    else if ((m = /^discard an? ([A-Za-z]+) card$/i.exec(part)) && /^[A-Z]/.test(part.replace(/^discard an? /i, ""))) {
      cost.discardCards = 1;
      cost.discardSubtype = m[1]!;
    }
    // Fauna Shaman : « Discard a creature card ».
    else if ((m = /^discard an? (creature|land|artifact|enchantment|instant|sorcery|planeswalker) card$/i.exec(part))) {
      cost.discardCards = 1;
      cost.discardType = m[1]!.toLowerCase();
    }
    // Krovikan Sorcerer (« a nonblack card »), Sanctum Spirit (« a historic card »), Solitary Cell (« a legendary card »), Bullseye (« a nonland card »).
    else if ((m = /^discard an? (non)?(white|blue|black|red|green|colorless|land|historic|legendary) card$/i.exec(part))) {
      const w = m[2]!.toLowerCase();
      const neg = !!m[1];
      const filter: PermanentFilter = { types: [], notTypes: [] };
      if (w === "land") { if (!neg) return null; filter.notTypes = ["land"]; }
      else if (w === "historic" || w === "legendary") { if (neg) return null; filter[w] = true; }
      else if (w === "colorless") { if (neg) return null; filter.colorless = true; }
      else if (neg) filter.notColors = [COLORS[w]!];
      else filter.colors = [COLORS[w]!];
      cost.discardCards = 1;
      cost.discardFilter = filter;
    }
    // Slumbering Tora (« a Spirit or Arcane card »), Sanctum of Shattered Heights (« a land card or Shrine card »), Chandra's Regulator (« a Mountain card or a red card »).
    else if ((m = /^discard an? (.+ or .+) card$/i.exec(part)) && filtreDeCarteAuChoix(m[1]!)) {
      cost.discardCards = 1;
      cost.discardFilter = filtreDeCarteAuChoix(m[1]!)!;
    }
    // Psychic Overload : « Discard two artifact cards ».
    else if ((m = /^discard (two|three) (artifact|creature|enchantment|instant|land|sorcery) cards$/i.exec(part))) {
      cost.discardCards = NUMBER_WORDS[m[1]!.toLowerCase()]!;
      cost.discardFilter = { types: [m[2]!.toLowerCase()], notTypes: [] };
    }
    // Ormos, Sphinx of the Chimes, Key to the Side-Door (201.2).
    else if ((m = /^discard (two|three) (nonland )?cards with (different names|the same name)$/i.exec(part))) {
      cost.discardCards = NUMBER_WORDS[m[1]!.toLowerCase()]!;
      if (m[2]) cost.discardFilter = { types: [], notTypes: ["land"] };
      cost.discardEnsemble = { noms: /^different/i.test(m[3]!) ? "tous-differents" : "le-meme" };
    }
    else if (/^discard a legendary card with the same name as a legendary permanent you control$/i.test(part)) {
      cost.discardCards = 1;
      cost.discardFilter = { types: [], notTypes: [], legendary: true };
      cost.discardEnsemble = { noms: { de: { types: [], notTypes: [], legendary: true, controller: "you" } } };
    }
    // Transmutation Font : « Sacrifice three artifact tokens with different names ».
    else if ((m = /^sacrifice (two|three|four|five) (.+?)s with different names$/i.exec(part))) {
      const filter = parsePermanentFilterText(m[2]!);
      if (!filter) return null;
      cost.sacrifice = { ...filter, controller: "you" };
      cost.sacrificeCount = NUMBER_WORDS[m[1]!.toLowerCase()]!;
      cost.sacrificeEnsemble = { noms: "tous-differents" };
    }
    // Templar Knight : « Tap five untapped attacking creatures you control named ~ ».
    else if ((m = /^tap (two|three|four|five) untapped (.+? you control) named (~|[A-Z].+)$/i.exec(part))) {
      const filter = parsePermanentFilterText(m[2]!);
      if (!filter) return null;
      cost.tapOthers = { count: NUMBER_WORDS[m[1]!.toLowerCase()]!, filter: { ...filter, named: m[3]!, degage: true, controller: "you" } };
    }
    // Grandeur (207.2c) : « Discard another card named Korlash, Heir to Blackblade ».
    else if (/^discard another card named ~$/i.test(part)) {
      cost.discardCards = 1;
      cost.discardSameName = true;
    }
    // Aryel : « Tap X untapped Knights you control ».
    else if ((m = /^tap x untapped (.+?) you control$/i.exec(part))) {
      const filter = parsePermanentFilterText(`${m[1]!} you control`);
      if (!filter) return null;
      cost.tapOthers = { count: 0, countX: true, filter: { ...filter, controller: "you", state: "untapped" } };
    }
    // Chatterfang : « Sacrifice X Squirrels » ; Champion of Stray Souls : « Sacrifice X other creatures ».
    else if ((m = /^sacrifice x (other )?(.+)$/i.exec(part))) {
      const filter = parsePermanentFilterText(m[2]!.replace(/s$/, "")) ?? parsePermanentFilterText(m[2]!);
      if (!filter) return null;
      cost.sacrifice = { ...filter, controller: "you" };
      cost.sacrificeX = true;
      if (m[1]) cost.sacrificeOther = true;
    }
    // « Tap five untapped Elves you control », « Tap an untapped creature you control ».
    else if ((m = /^tap (an?|two|three|four|five|six|seven|eight|nine|ten|\d+) untapped (.+?) you control$/i.exec(part))) {
      const words: Record<string, number> = { a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      const filter = parsePermanentFilterText(`${m[2]!} you control`);
      if (!filter) return null;
      cost.tapOthers = { count: words[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10), filter: { ...filter, controller: "you", state: "untapped" } };
    }
    // Betrothed of Fire : « Sacrifice enchanted creature » ; Earthlore : « Tap enchanted land » (l'hôte de l'Aura, dégagé et contrôlé par celui qui paie).
    else if ((m = /^(sacrifice|tap) enchanted (creature|land|artifact|permanent)$/i.exec(part))) {
      const hote: PermanentFilter = { types: /^permanent$/i.test(m[2]!) ? [] : [m[2]!.toLowerCase()], notTypes: [], controller: "you", objets: ["hote"] };
      if (/^sacrifice$/i.test(m[1]!)) cost.sacrifice = hote;
      else cost.tapOthers = { count: 1, filter: { ...hote, state: "untapped" } };
    }
    // Kumena, Sure-Footed Infiltrator : « Tap another untapped Merfolk you control » (la source n'en fait pas partie).
    else if ((m = /^tap (?:another|(two|three|four) other) untapped (.+?) you control$/i.exec(part))) {
      const filter = parsePermanentFilterText(`${m[2]!} you control`);
      if (!filter) return null;
      cost.tapOthers = { count: m[1] ? NUMBER_WORDS[m[1].toLowerCase()]! : 1, another: true, filter: { ...filter, controller: "you", state: "untapped" } };
    }
    // Halo Fountain : « Untap a tapped creature you control », « Untap fifteen tapped creatures you control ».
    else if ((m = /^untap (an?|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|\d+) tapped (.+?) you control$/i.exec(part))) {
      const filter = parsePermanentFilterText(`${m[2]!} you control`);
      if (!filter) return null;
      const w = m[1]!.toLowerCase();
      cost.tapOthers = { count: w === "a" || w === "an" ? 1 : ({ eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 } as Record<string, number>)[w] ?? NUMBER_WORDS[w] ?? parseInt(w, 10), untap: true, filter: { ...filter, controller: "you", state: "tapped" } };
    }
    else if ((m = /^sacrifice (a|an|another) (.+)$/i.exec(part))) {
      const auChoix = sacrificeAuChoix(part);
      if (auChoix) {
        cost.sacrifice = auChoix.filtre;
        cost.sacrificeSoi = auChoix.soi;
        continue;
      }
      const filter = filtreAttacheASource(m[2]!) ?? parsePermanentFilterText(m[2]!);
      if (!filter) return null;
      cost.sacrifice = { ...filter, controller: "you" };
      if (/^another$/i.test(m[1]!)) cost.sacrificeOther = true;
    } else if ((m = /^sacrifice one or more (.+)$/i.exec(part))) {
      const filter = parsePermanentFilterText(m[1]!.replace(/s$/, "")) ?? parsePermanentFilterText(m[1]!);
      if (!filter) return null;
      cost.sacrifice = { ...filter, controller: "you" };
      cost.sacrificeAny = true;
    } else if ((m = /^sacrifice up to (two|three|four|five) (.+)$/i.exec(part))) {
      // Baba Lysaga : « Sacrifice up to three permanents » : zéro ne donnerait rien, le coût en demande donc au moins un ici.
      const filter = parsePermanentFilterText(m[2]!.replace(/s$/, ""));
      if (!filter) return null;
      cost.sacrifice = { ...filter, controller: "you" };
      cost.sacrificeAny = true;
      cost.sacrificeMax = NUMBER_WORDS[m[1]!.toLowerCase()]!;
    } else if ((m = /^sacrifice (two|three|four|five|six|seven|eight|nine|ten|thirteen) (other )?(.+)$/i.exec(part))) {
      // Metalwork Colossus : « Sacrifice two artifacts » ; Eldrazi Ravager : « Sacrifice two Eldrazi » (pluriel invariable) ; Falkenrath Forebear : « Sacrifice two Blood tokens ».
      // Voldaren Pariah : « Sacrifice three other creatures » (la source n'en fait pas partie).
      // « two Blood tokens » : le sous-type, en jeton.
      const jetons = /^([A-Z][a-z]+) tokens$/.exec(m[3]!);
      const lu = jetons ? parsePermanentFilterText(jetons[1]!) : parsePermanentFilterText(m[3]!.replace(/s$/, "")) ?? parsePermanentFilterText(m[3]!);
      if (!lu) return null;
      const filter = jetons ? { ...lu, token: true } : lu;
      cost.sacrifice = { ...filter, controller: "you" };
      if (m[2]) cost.sacrificeOther = true;
      cost.sacrificeCount = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, thirteen: 13 }[m[1]!.toLowerCase()]!;
    } else return null;
  }
  return cost;
}

/**
 * 603.12 / 608.2c : le coût d'un « you may <coût>. When you do, … » payé pendant la résolution (`mayPayCost`) : « tap two untapped creatures you control »,
 * « sacrifice another creature », « exile two cards from your graveyard », « discard a creature card », « remove two oil counters from it », « pay 2 life »,
 * « pay {E}{E} », « tap him », reliés par « and ». `null` si une partie n'est pas comprise ou demande du mana (payé autrement, `payMana` des déclencheurs).
 */
export function resolutionCostOf(text: string): ResolutionCost | null {
  const t = text.trim().replace(/\.$/, "");
  // Waterbending Lesson (701.67a) : « waterbend {2} », seul coût en mana payé ici.
  const eau = /^waterbend ((?:\{\d+\})+)$/i.exec(t);
  if (eau) return { text: t, waterbend: eau[1]! };
  if (/\{(?!E\})[^}]+\}/.test(t)) return null;
  const parts = t.split(/,? and |, /i).map((p) => p.trim().replace(/ from (?:it|him|her|this creature|this artifact|this permanent)$/i, " from ~"));
  const out: ResolutionCost = { text: t };
  for (const part of parts) {
    if (/^tap (?:~|it|him|her|this creature)$/i.test(part)) {
      out.tapSelf = true;
      continue;
    }
    // Ugin's Binding : « exile ~ from your graveyard » (la source, qui doit être dans le cimetière).
    if (/^exile (?:~|this card) from your graveyard$/i.test(part)) {
      out.exileSelfFromGraveyard = true;
      continue;
    }
    // 701.68a, 701.59a, 701.4a : « blight 2 », « collect evidence 4 », « behold a Dragon ».
    const motCle = /^(?:blight (\d+)|collect evidence (\d+)|behold an? ([A-Z][a-z]+))$/i.exec(part);
    if (motCle) {
      if (motCle[1]) out.blight = parseInt(motCle[1], 10);
      if (motCle[2]) out.evidence = parseInt(motCle[2], 10);
      if (motCle[3]) out.behold = motCle[3];
      continue;
    }
    // Sanctuary Warden : « remove a counter from a creature or planeswalker you control » (un marqueur de n'importe quelle sorte, sur le permanent choisi).
    // Dyadrine : « remove a +1/+1 counter from each of two creatures you control » ; Mister Hyde.
    const parmi = /^remove an? (?:([+-]\d\/[+-]\d|[a-z]+) )?counter from (?:an?|each of (two|three)) (.+? you control)$/i.exec(part);
    if (parmi) {
      const filter = parsePermanentFilterText(parmi[2] ? parmi[3]!.replace(/s (you control)$/i, " $1") : parmi[3]!);
      if (!filter || out.removeCounterFrom) return null;
      out.removeCounterFrom = { filter: { ...filter, controller: "you" }, ...(parmi[1] ? { kind: counterKey(parmi[1]) } : {}), ...(parmi[2] ? { count: NUMBER_WORDS[parmi[2].toLowerCase()]! } : {}) };
      continue;
    }
    // Meanders Guide : « tap another untapped Merfolk you control » (la source n'est jamais choisie).
    const another = /^tap another untapped (.+? you control)$/i.exec(part);
    if (another) {
      const filter = parsePermanentFilterText(another[1]!);
      if (!filter || out.tapOthers) return null;
      out.tapOthers = { count: 1, another: true, filter: { ...filter, controller: "you", state: "untapped" } };
      continue;
    }
    const c = parseActivationCost(part.charAt(0).toUpperCase() + part.slice(1));
    if (!c || c.lifeHalf || c.discardSameName || c.discardEnsemble || c.sacrificeSoi || c.sacrificeEnsemble || c.mana || c.tap || c.loyalty !== undefined || c.loyaltyX || c.sacrificeSelf || c.exert || c.exileSelf || c.discardSelf || c.libraryBottomSelf || c.fromGraveyard || c.fromHand || c.craft || c.crew !== undefined || c.station || c.untapSelf || c.unattachSelf || c.energyX || c.lifeCommanderColors || c.revealSecretPlayer || c.discardRandom || c.discardToTop || c.discardToExile || c.lieeAuCimetiere || c.mill || c.exileTopLibrary || c.exileTopGraveyard || c.discardHand || c.discardX || c.sacrificeExile || c.sacrificeReturn || c.sacrificeAny || c.sacrificeX || c.lifeX || c.returnSelf || c.revealCards || c.tapOthers?.countX || c.removeCountersAmong?.countX || c.exileFromGraveyard?.countX || c.removeCounter?.any || (c.removeCountersAmong && !c.removeCountersAmong.soi)) return null;
    // Biting-Palm Ninja, Leatherhead : « remove a counter from it » (n'importe quelle sorte).
    if (c.removeCountersAmong) {
      if (out.removeCounter) return null;
      out.removeCounter = { count: c.removeCountersAmong.count };
    }
    if (c.life) out.life = (out.life ?? 0) + c.life;
    if (c.energy) out.energy = (out.energy ?? 0) + c.energy;
    if (c.sacrifice) {
      if (out.sacrifice) return null;
      out.sacrifice = { filter: c.sacrifice, count: c.sacrificeCount ?? 1, ...(c.sacrificeOther ? { another: true } : {}) };
    }
    if (c.tapOthers) {
      if (out.tapOthers) return null;
      out.tapOthers = c.tapOthers;
    }
    if (c.exileFromGraveyard) {
      if (out.exileFromGraveyard || c.exileFromGraveyard.memeCimetiere) return null;
      out.exileFromGraveyard = { filter: c.exileFromGraveyard.filter, count: c.exileFromGraveyard.count, ...(c.exileFromGraveyard.sousBibliotheque ? { sousBibliotheque: true as const } : {}) };
    }
    if (c.discardCards) {
      if (out.discard) return null;
      out.discard = { count: c.discardCards, ...(c.discardType ? { type: c.discardType } : {}), ...(c.discardSubtype ? { subtype: c.discardSubtype } : {}), ...(c.discardFilter ? { filter: c.discardFilter } : {}) };
    }
    if (c.removeCounter) {
      if (out.removeCounter) return null;
      out.removeCounter = { kind: c.removeCounter.kind, count: c.removeCounter.count, ...(c.removeCounter.all ? { all: true as const } : {}) };
    }
  }
  return Object.keys(out).length > 1 ? out : null;
}

/**
 * Lit une ligne de capacité activée (le nom de la carte déjà remplacé par
 * « ~ »). `null` si la ligne n'en est pas une ou si son coût n'est pas compris.
 */
export function parseActivatedLine(line: string, isPlaneswalker: boolean): ActivatedAbility | null {
  if (nommeLeDonneur(line)) return lireCapaciteDuDonneur(line, (l) => parseActivatedLine(l, isPlaneswalker));
  // Licide devenu Aura, Leonin Arbiter : une action spéciale (116.2c), écrite « {W}: End this effect. » par `auraDeLicide` et `expandKeywordReminders`.
  const speciale = /^((?:\{[^}]+\})+): (End this effect|Ignore this effect until end of turn)\.$/.exec(line);
  if (speciale) {
    const fin = speciale[2]!.startsWith("End");
    return {
      text: line,
      costText: speciale[1]!,
      cost: { mana: speciale[1]!, tap: false, life: 0, sacrificeSelf: false },
      effects: { targets: [], effects: [{ type: fin ? "finDeLAura" : "ignorerInterditRecherche" }], unknown: [] },
      zone: "battlefield",
      sorcery: false,
      oncePerTurn: false,
      mana: false,
      equip: false,
      speciale: true,
      ...(fin ? {} : { anyPlayer: true }),
    };
  }
  // Metalworker, Sacellum Godspeaker : « {T}: Reveal any number of artifact cards in your hand. Add … for each card revealed this way. » : la révélation devient un coût (X cartes) ; seulement pour une capacité de mana (les Seers lisent la révélation comme un effet : `revealHandChoose`).
  const revele = /^((?:\{[^}]+\}(?:, )?)+): (Reveal any number of [^.]+? cards?(?: with [^.]+?)? (?:in|from) your hand)\. (Add .+)$/.exec(line);
  if (revele) {
    const inner = parseActivatedLine(`${revele[1]!}, ${revele[2]!.replace(/ in your hand$/, " from your hand")}: ${revele[3]!}`, isPlaneswalker);
    return inner ? { ...inner, text: line } : null;
  }
  // Power-up — {5}{U}{U}: … (Immortus) : « Activate each power-up ability only once. Reduce the cost by his mana cost if he entered this turn. »
  const exhaust = /^Exhaust\s*(?:—|-)\s*(.+)$/i.exec(line);
  if (exhaust) {
    const inner = parseActivatedLine(exhaust[1]!, false);
    return inner ? { ...inner, text: line, exhaust: true } : null;
  }
  // Vitesse maximale (702.179f) : « Max speed — cost: effect » ne s'active que si la vitesse de son contrôleur est 4.
  const maxSpeed = /^Max speed\s*(?:—|-)\s*(.+)$/i.exec(line);
  if (maxSpeed) {
    const inner = parseActivatedLine(maxSpeed[1]!, false);
    return inner ? { ...inner, text: line, maxSpeed: true } : null;
  }
  // Fanfaronnade (702.142a) : « Boast — cost: effect » ne s'active que si la créature a attaqué ce tour, et une fois par tour.
  const boast = /^Boast\s*(?:—|-)\s*(.+)$/i.exec(line);
  if (boast) {
    const inner = parseActivatedLine(boast[1]!, false);
    return inner ? { ...inner, text: line, boast: true, oncePerTurn: true } : null;
  }
  // Prévision (702.57a) : « Forecast — cost, Reveal this card from your hand: effect » : pendant son entretien, une fois par tour, depuis la main.
  const prevision = /^Forecast\s*(?:—|-)\s*(.+)$/i.exec(line);
  if (prevision) {
    const inner = parseActivatedLine(prevision[1]!, false);
    return inner?.cost.revealSelf ? { ...inner, text: line, oncePerTurn: true, ownTurn: true, onlyUpkeep: true } : null;
  }
  // Leather Armor, Luxurious Locomotive : « Equip {0}. Activate only once each turn. », « Crew 1. Activate only once each turn. » (602.5b).
  const motCleUneFois = /^((?:Equip|Crew|Saddle|Reconfigure)\b[^:"]*)\. Activate only once each turn\.?$/i.exec(line);
  if (motCleUneFois) {
    const inner = parseActivatedLine(motCleUneFois[1]!, false);
    return inner ? { ...inner, text: line, oncePerTurn: true } : null;
  }
  // Dark Knight's Greatsword : « Chaosbringer — Equip—Pay 3 life. » (mot de saveur, 207.2d).
  const equipNomme = /^[A-Z][A-Za-z' -]*? — (Equip\b.+)$/.exec(line);
  if (equipNomme) {
    const inner = parseActivatedLine(equipNomme[1]!, false);
    return inner ? { ...inner, text: line } : null;
  }
  const powerUp = /^Power-up\s*(?:—|-)\s*(.+)$/i.exec(line);
  if (powerUp) {
    const inner = parseActivatedLine(powerUp[1]!, false);
    return inner ? { ...inner, text: line, powerUp: true } : null;
  }
  // Mot de capacité sans effet de jeu (207.2c) : « Search the Room — {5}{U}: … » (Arcane Investigator).
  const flavor = /^(?!Power-up\b|Exhaust\b|Max speed\b)[A-Z][A-Za-z' -]*? — ((?:\{[^}]+\})+(?:, [^:]+)?: .+)$/.exec(line);
  if (flavor) {
    const inner = parseActivatedLine(flavor[1]!, isPlaneswalker);
    return inner ? { ...inner, text: line } : null;
  }
  // Battlefield Scrounger : « Threshold — Put three cards from your graveyard on the bottom of your library: … » (coût sans mana, 207.2c).
  const seuil = /^Threshold — ([^:"]+: .+)$/.exec(line);
  if (seuil) {
    const inner = parseActivatedLine(seuil[1]!, isPlaneswalker);
    return inner ? { ...inner, text: line } : null;
  }
  // « Cycling {3} » : depuis la main, défausser la carte pour piocher.
  const cycling = /^Cycling (\{[^}]+\}(?:\{[^}]+\})*)$/i.exec(line);
  if (cycling) {
    return {
      text: line,
      costText: cycling[1]!,
      cost: { mana: cycling[1]!.replace(/\{0\}/g, ""), tap: false, life: 0, sacrificeSelf: false, discardSelf: true },
      effects: { targets: [], effects: [{ type: "draw", who: "you", count: 1 }], unknown: [] },
      zone: "hand",
      sorcery: false,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // Recyclage de type (702.29e) : « Basic landcycling {2} », « Islandcycling {2} », « Slivercycling {3} » = « {coût}, Discard this card: Search your
  // library for a [type] card, reveal it, put it into your hand, then shuffle. » (lu par le tuteur ordinaire).
  // Street Wraith : « Cycling—Pay 2 life. » (702.29a : le coût est de payer des points de vie).
  const recycleVie = /^Cycling\s*—\s*Pay (\d+) life\.?$/i.exec(line);
  if (recycleVie) {
    return {
      text: line,
      costText: `Pay ${recycleVie[1]!} life`,
      cost: { mana: "", tap: false, life: parseInt(recycleVie[1]!, 10), sacrificeSelf: false, discardSelf: true },
      effects: { targets: [], effects: [{ type: "draw", who: "you", count: 1 }], unknown: [] },
      zone: "hand",
      sorcery: false,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  const typecycling = /^(Basic land|Artifact land|[A-Z][a-z]+)cycling ((?:\{[^}]+\})+)$/.exec(line);
  if (typecycling) {
    const kind = /^(?:basic|artifact) land$/i.test(typecycling[1]!) || typecycling[1] === "Land" ? typecycling[1]!.toLowerCase() : typecycling[1]!;
    const effects = parseSpellEffects(`Search your library for ${/^[aeiou]/i.test(kind) ? "an" : "a"} ${kind} card, reveal it, put it into your hand, then shuffle.`, "");
    if (effects.unknown.length === 0 && effects.effects.length > 0) {
      return {
        text: line,
        costText: typecycling[2]!,
        cost: { mana: typecycling[2]!.replace(/\{0\}/g, ""), tap: false, life: 0, sacrificeSelf: false, discardSelf: true },
        effects,
        zone: "hand",
        sorcery: false,
        oncePerTurn: false,
        mana: false,
        equip: false,
      };
    }
  }
  // Ninjutsu (702.49a) : depuis la main (ou la zone de commandement), renvoyer un attaquant non bloqué ; la carte arrive engagée et attaquante.
  const ninjutsu = /^(Commander )?Ninjutsu ((?:\{[^}]+\})+)$/i.exec(line);
  if (ninjutsu) {
    return {
      text: line,
      costText: `${ninjutsu[2]!}, Return an unblocked attacker you control to hand`,
      cost: { mana: ninjutsu[2]!, tap: false, life: 0, sacrificeSelf: false, sacrifice: { types: ["creature"], notTypes: [], controller: "you", state: "unblocked" }, sacrificeReturn: true },
      effects: { targets: [], effects: [{ type: "ninjutsu" }], unknown: [] },
      zone: "hand",
      ...(ninjutsu[1] ? { commandZone: true } : {}),
      sorcery: false,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // « Encore {6}{B}{B} » : depuis le cimetière, une copie par adversaire.
  const encore = /^Encore ((?:\{[^}]+\})+)$/i.exec(line);
  if (encore) {
    return {
      text: line,
      costText: encore[1]!,
      cost: { mana: encore[1]!, tap: false, life: 0, sacrificeSelf: false, exileSelf: true },
      effects: { targets: [], effects: [{ type: "encore" }], unknown: [] },
      zone: "graveyard",
      sorcery: true,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // Classe : « {1}{U}: Level 2 » (à la vitesse d'un rituel).
  const level = /^((?:\{[^}]+\})+): Level (\d+)$/i.exec(line);
  if (level) {
    return {
      text: line,
      costText: level[1]!,
      cost: { mana: level[1]!, tap: false, life: 0, sacrificeSelf: false },
      effects: { targets: [], effects: [{ type: "classLevel", level: parseInt(level[2]!, 10) }], unknown: [] },
      zone: "battlefield",
      sorcery: true,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // Fabrication (702.167a) : « Craft with artifact {3}{B} » : « {3}{B}, Exile this artifact, Exile an artifact you control or an
  // artifact card from your graveyard: Return this card to the battlefield transformed under its owner's control. Activate only as a sorcery. »
  const craft = /^Craft with (.+?) ((?:\{[^}]+\})+)$/i.exec(line);
  if (craft) {
    const materials = craftMaterials(craft[1]!);
    if (!materials) return null;
    return {
      text: line,
      costText: craft[2]!,
      cost: { mana: craft[2]!, tap: false, life: 0, sacrificeSelf: false, exileSelf: true, craft: materials },
      effects: { targets: [], effects: [{ type: "craftReturn" }], unknown: [] },
      zone: "battlefield",
      sorcery: true,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // Station (vaisseaux) : « Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. »
  if (/^Station$/i.test(line)) {
    return {
      text: line,
      costText: line,
      cost: { mana: "", tap: false, life: 0, sacrificeSelf: false, crew: 0, station: true },
      effects: { targets: [], effects: [{ type: "station" }], unknown: [] },
      zone: "battlefield",
      sorcery: true,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // Seller (702.171a) : « Saddle N » : engager d'autres créatures de force totale N ou plus, comme rituel ; la Monture devient sellée.
  const saddle = /^Saddle (\d+)$/i.exec(line);
  if (saddle) {
    return {
      text: line,
      costText: line,
      cost: { mana: "", tap: false, life: 0, sacrificeSelf: false, crew: parseInt(saddle[1]!, 10) },
      effects: { targets: [], effects: [{ type: "saddled" }], unknown: [] },
      zone: "battlefield",
      sorcery: true,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // « Crew 3 » : le Véhicule devient une créature-artefact jusqu'à la fin du tour.
  const crew = /^Crew (\d+)$/i.exec(line);
  if (crew) {
    return {
      text: line,
      costText: line,
      cost: { mana: "", tap: false, life: 0, sacrificeSelf: false, crew: parseInt(crew[1]!, 10) },
      effects: { targets: [], effects: [{ type: "crewed" }], unknown: [] },
      zone: "battlefield",
      sorcery: false,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // « Equip {2} », et l'équipement restreint : « Equip Shaman, Warlock, or Wizard {1} », « Equip legendary creature {3} ».
  // « Equip—{2}, Pay 2 life. » (My Precious) : des PV en plus du mana (`cost.life`).
  const equip = /^Equip(?: ([^{—]+?))?(?: |—)(\{[^}]+\}(?:\{[^}]+\})*)(?:, Pay (\d+) life)?(?:\. (This ability costs [^.]+))?\.?$/i.exec(line);
  if (equip) {
    const restriction = equip[1] ? equipFilter(equip[1]) : { types: ["creature"], notTypes: [], controller: "you" as const };
    if (!restriction) return null;
    // Arm-Mounted Anchor : « costs {2} less to activate if you have one or fewer cards in hand » ; Plate Armor, Crown of Gondor : les autres modifications du coût de la capacité.
    const main = equip[4] ? /^This ability costs \{(\d+)\} less to activate if you have (one or fewer|no) cards in hand$/i.exec(equip[4]) : null;
    const soi = equip[4] && !main ? lireModifCoutSoi(` ${equip[4]}.`) : undefined;
    if (equip[4] && !main && !soi) return null;
    return {
      text: line,
      costText: equip[3] ? `${equip[2]!}, Pay ${equip[3]} life` : equip[2]!,
      cost: { mana: equip[2]!.replace(/\{0\}/g, ""), tap: false, life: equip[3] ? parseInt(equip[3], 10) : 0, sacrificeSelf: false, ...(main ? { handReduction: { amount: parseInt(main[1]!, 10), maxCards: /^no/i.test(main[2]!) ? 0 : 1 } } : {}), ...(soi ? { reduction: soi.reduction } : {}) },
      effects: {
        targets: [{ label: permanentLabel(restriction), permanent: restriction }],
        effects: [{ type: "attach", target: 0 }],
        unknown: [],
      },
      zone: "battlefield",
      sorcery: true,
      oncePerTurn: false,
      mana: false,
      equip: true,
    };
  }
  // Fortification (702.67a) : « Fortify {3} » : attachée à un terrain que tu contrôles, en rythme de rituel.
  const fortify = /^Fortify (\{[^}]+\}(?:\{[^}]+\})*)\.?$/i.exec(line);
  if (fortify) {
    const terrain = { types: ["land"], notTypes: [], controller: "you" as const };
    return {
      text: line,
      costText: fortify[1]!,
      cost: { mana: fortify[1]!.replace(/\{0\}/g, ""), tap: false, life: 0, sacrificeSelf: false },
      effects: { targets: [{ label: permanentLabel(terrain), permanent: terrain }], effects: [{ type: "attach", target: 0 }], unknown: [] },
      zone: "battlefield",
      sorcery: true,
      oncePerTurn: false,
      mana: false,
      equip: false,
    };
  }
  // Nightmare Lash, Dissection Tools, Inventor's Axe : « Equip—Pay 3 life », « Equip—Sacrifice a creature », « Equip—Pay {E}{E} » (702.6a : tout coût d'activation).
  const equipCout = /^Equip(?: ([^{—]+?))?—([^:".]+)\.?$/i.exec(line);
  if (equipCout) {
    const restriction = equipCout[1] ? equipFilter(equipCout[1]) : { types: ["creature"], notTypes: [], controller: "you" as const };
    const cout = parseActivationCost(equipCout[2]!.trim());
    if (!restriction || !cout || cout.loyalty !== undefined) return null;
    return {
      text: line,
      costText: equipCout[2]!.trim(),
      cost: cout,
      effects: { targets: [{ label: permanentLabel(restriction), permanent: restriction }], effects: [{ type: "attach", target: 0 }], unknown: [] },
      zone: "battlefield",
      sorcery: true,
      oncePerTurn: false,
      mana: false,
      equip: true,
    };
  }
  // « Coût : effet ». Le coût ne contient pas de guillemets (sinon c'est une capacité donnée à une autre carte).
  // Un mot de capacité (« Channel — », « Bloodrush — ») est retiré : il n'a pas d'effet sur les règles.
  const m = /^(?:(?:Channel|Bloodrush) — )?([^:"]+): (.+)$/.exec(line);
  if (!m) return null;
  const costText = m[1]!.trim();
  if (/^(When|Whenever|At|As|If)\b/i.test(costText)) return null;
  const redit = reecrireCout(costText);
  const cost = parseActivationCost(costText) ?? (redit ? parseActivationCost(redit) : null);
  if (!cost) return null;
  if (cost.loyalty !== undefined && !isPlaneswalker) return null;
  let body = remettreModes(m[2]!.trim());
  let sorcery = cost.loyalty !== undefined;
  let oncePerTurn = cost.loyalty !== undefined;
  // « Any player may activate this ability [but only as a sorcery / during their turn / during their draw step / during any upkeep step] » : en fin de capacité.
  let anyPlayer = false;
  let anyPlayerOwnTurn = false;
  let anyPlayerDraw = false;
  let anyPlayerBeforeEnd = false;
  let anyPlayerUpkeep = false;
  const any = /\s*Any player may activate this ability(?: but only (as a sorcery|during their turn|during their draw step|during any upkeep step|during their turn before the end step))?\.?$/i.exec(body);
  // Capricopian : seul le joueur attaqué par la source, et seulement pendant l'étape de déclaration des attaquants.
  let joueurAttaque = false;
  const attaque = /\s*Only the player ~ is attacking may activate this ability and only during the declare attackers step\.?$/i.exec(body);
  if (attaque) {
    anyPlayer = true;
    joueurAttaque = true;
    body = body.slice(0, attaque.index);
  }
  // Soul Ransom, Detention Vortex : « Only your opponents may activate this ability [and only as a sorcery] » : « your » est le contrôleur de la source (113.8).
  let onlyOpponents = false;
  const adverse = /\s*Only your opponents may activate this ability(?: and only (as a sorcery))?\.?$/i.exec(body);
  if (adverse) {
    anyPlayer = true;
    onlyOpponents = true;
    if (adverse[1]) sorcery = true;
    body = body.slice(0, adverse.index);
  }
  if (any) {
    anyPlayer = true;
    const w = (any[1] ?? "").toLowerCase();
    if (w === "as a sorcery") sorcery = true;
    else if (w === "during their turn") anyPlayerOwnTurn = true;
    else if (w === "during their draw step") { anyPlayerOwnTurn = true; anyPlayerDraw = true; }
    else if (w === "during any upkeep step") anyPlayerUpkeep = true;
    else if (w) { anyPlayerOwnTurn = true; anyPlayerBeforeEnd = true; }
    body = body.slice(0, any.index);
  }
  let ifAttached = false;
  if (/\s*Activate only if (?:~|this permanent) is attached to a creature and only as a sorcery\.?$/i.test(body)) {
    ifAttached = true;
    sorcery = true;
    body = body.replace(/\s*Activate only if (?:~|this permanent) is attached to a creature and only as a sorcery\.?$/i, "");
  }
  // Thought Shucker : « Activate only if there are seven or more cards in your graveyard and only once. » ; Battlefield Scrounger : « Activate only once each turn and only if … » : deux restrictions lues l'une après l'autre.
  body = body.replace(/(\s*)Activate only if (.+?) and only once(?: each turn)?\.?$/i, (all, sp: string, cond: string) => `${sp}Activate only if ${cond}. Activate only once${/each turn/i.test(all) ? " each turn" : ""}.`).replace(/(\s*)Activate only once each turn and only if (.+?)\.?$/i, "$1Activate only if $2. Activate only once each turn.");
  // Gaea's Touch : « Activate only as a sorcery and only once each turn. »
  if (/\s*Activate only as a sorcery and only once each turn\.?$/i.test(body)) {
    sorcery = true;
    oncePerTurn = true;
    body = body.replace(/\s*Activate only as a sorcery and only once each turn\.?$/i, "");
  }
  // Gogo : « This ability can't be copied and X can't be 0. » : la première moitié est relue en copiant (`peutEtreCopie`, sur le texte de la capacité).
  body = body.replace(/\s*(?:~|This ability) can't be copied and (X can't be 0\.)$/i, " $1");
  // Marath : la même interdiction dans chaque mode vaut pour l'activation (le X est annoncé une fois, 601.2b).
  if (/^Choose [^.•]+ — •/i.test(body) && body.split("•").slice(1).every((mode) => /\bX can't be 0\.\s*$/i.test(mode))) {
    cost.xMin = 1;
    body = body.replace(/\s*X can't be 0\./gi, "");
  }
  // Lair of the Hydra : « X can't be 0. » aussi en fin de capacité.
  if (/\s*X can't be 0\.(?=\s*(?:Activate only (?:as a sorcery|during your turn)\.?)?$)/i.test(body)) {
    cost.xMin = 1;
    body = body.replace(/\s*X can't be 0\./i, "");
  }
  // Wizard's Spellbook : la restriction est écrite avant la table du dé.
  body = body.replace(/ (Activate only as a sorcery\.)( 1—.+)$/i, "$2 $1").replace(/ (Activate only if [^.]+\.)( 1—.+)$/i, "$2. $1");
  // Skinshifter, Triassic Egg : « Choose one. Activate only once each turn. • … • … » : la restriction est écrite avant les modes.
  body = body.replace(/^(Choose (?:one|two|one or both|one or more))\. (Activate only [^.•]+\.) (•.+)$/i, "$1 — $3 $2");
  if (/\s*Activate only as a sorcery\.?$/i.test(body)) {
    sorcery = true;
    body = body.replace(/\s*Activate only as a sorcery\.?$/i, "");
  }
  // Instill Energy : « Activate only during your turn and only once each turn. »
  let ownTurnAndOnce = false;
  if (/\s*Activate only during your turn and only once each turn\.?$/i.test(body)) {
    ownTurnAndOnce = true;
    oncePerTurn = true;
    body = body.replace(/\s*Activate only during your turn and only once each turn\.?$/i, "");
  }
  let maxPerTurn: number | undefined;
  const limit = /\s*Activate no more than (once|twice|(\w+) times) each turn\.?$/i.exec(body);
  if (limit) {
    maxPerTurn = /^once$/i.test(limit[1]!) ? 1 : /^twice$/i.test(limit[1]!) ? 2 : NUMBER_WORDS[limit[2]!.toLowerCase()];
    if (maxPerTurn === undefined) return null;
    body = body.replace(limit[0], "");
  }
  // Stalking Leonin : « Activate only once. » (une seule fois tant que le permanent reste, comme power-up).
  let onlyOnce = false;
  if (/\s*Activate only once\.?$/i.test(body)) {
    onlyOnce = true;
    body = body.replace(/\s*Activate only once\.?$/i, "");
  }
  if (/\s*Activate only once each turn\.?$/i.test(body)) {
    oncePerTurn = true;
    body = body.replace(/\s*Activate only once each turn\.?$/i, "");
  }
  // Elite Arcanist, Prototype Portal, Voodoo Doll : la valeur de X est donnée par le texte.
  const xFixe = /\{X\}/.test(cost.mana) ? /\s*X is ((?:the|twice) [^.]+)\.?$/i.exec(body) : null;
  if (xFixe) {
    const xDe = /^the mana value of (?:the exiled card|that card)$/i.test(xFixe[1]!) && /\bthe exiled card\b/i.test(body) ? ("exilee" as const) : quantityOf(xFixe[1]!, -1);
    if (xDe !== null) {
      cost.xDe = xDe;
      body = body.slice(0, xFixe.index);
    }
  }
  // Exploding Barrel : « … for each pressure counter on this artifact. Activate only as a sorcery. » (la restriction suivante est gardée).
  const soi = lireModifCoutSoi(body);
  if (soi === null) return null;
  if (soi) {
    cost.reduction = soi.reduction;
    body = soi.corps;
  }
  let ownTurn = ownTurnAndOnce || anyPlayerOwnTurn;
  let beforeAttackers = false;
  if (/\s*Activate only during your turn, before attackers are declared\.?$/i.test(body)) {
    ownTurn = true;
    beforeAttackers = true;
    body = body.replace(/\s*Activate only during your turn, before attackers are declared\.?$/i, "");
  }
  let beforeCombatDamage = false;
  if (/\s*Activate only before the combat damage step\.?$/i.test(body)) {
    beforeCombatDamage = true;
    body = body.replace(/\s*Activate only before the combat damage step\.?$/i, "");
  }
  let onlyUpkeep = anyPlayerUpkeep;
  // Ashen Ghoul : « Activate only during your upkeep and only if … » : deux restrictions.
  body = body.replace(/(\s*)Activate only during your upkeep and only if (.+?)\.?$/i, "$1Activate only if $2. Activate only during your upkeep.");
  if (/\s*Activate only during your upkeep\.?$/i.test(body)) {
    ownTurn = true;
    onlyUpkeep = true;
    body = body.replace(/\s*Activate only during your upkeep\.?$/i, "");
  }
  let ifControls: ActivatedAbility["ifControls"];
  const ctl = /\s*Activate only if you control (?:(\w+) or more |an? )([^.]+?)\.?$/i.exec(body);
  if (ctl && !/your commander/i.test(ctl[2]!)) {
    const filter = parsePermanentFilterText(`${ctl[2]!} you control`);
    const n = ctl[1] ? NUMBER_WORDS[ctl[1].toLowerCase()] ?? parseInt(ctl[1], 10) : 1;
    if (filter && Number.isInteger(n)) {
      ifControls = { filter, atLeast: n };
      body = body.slice(0, ctl.index);
    }
  }
  let ifBlessing = false;
  if (/\s*Activate only if you have the city's blessing\.?$/i.test(body)) {
    ifBlessing = true;
    body = body.replace(/\s*Activate only if you have the city's blessing\.?$/i, "");
  }
  let ifCommander = false;
  if (/\s*Activate only if you control your commander\.?$/i.test(body)) {
    ifCommander = true;
    body = body.replace(/\s*Activate only if you control your commander\.?$/i, "");
  }
  if (/\s*Activate only during your turn\.?$/i.test(body)) {
    ownTurn = true;
    body = body.replace(/\s*Activate only during your turn\.?$/i, "");
  }
  let notInCombat = false;
  if (/\s*You can't activate this ability during combat\.?$/i.test(body)) {
    notInCombat = true;
    body = body.replace(/\s*You can't activate this ability during combat\.?$/i, "");
  }
  let onlyCombat = false;
  let instantOnly = false;
  // Najeela, Jade Statue : « Activate only during combat [and only if <condition>] » ; Lion's Eye Diamond : « Activate only as an instant ».
  body = body
    .replace(/\s*Activate only during combat(?: and only (if [^.]+))?\.?$/i, (_, si?: string) => {
      onlyCombat = true;
      return si ? ` Activate only ${si}.` : "";
    })
    .replace(/\s*Activate only as an instant\.?$/i, () => {
      instantOnly = true;
      return "";
    });
  // « Activate only if <condition> [and only as a sorcery / once each turn] », « Activate only as a sorcery / during your turn and only if <condition> » : la condition est lue par `parseStaticCondition` (dernier recours, après les restrictions connues).
  let activateIf: StaticCondition | undefined;
  {
    const gen = /\s*Activate only (?:(as a sorcery|during your turn|during your upkeep) and only )?if (.+?)(?: and only (as a sorcery|during your turn|once each turn))?\.?$/i.exec(body);
    // Kitsa, Otterball Elite : « Activate only if ~'s power is 3 or greater » (force de la source à l'activation).
    const selfPower = gen ? /^(?:~|this creature)'s power is (\d+) or greater$/i.exec(gen[2]!.trim()) : null;
    const cond = gen ? (selfPower ? { kind: "selfPower" as const, min: parseInt(selfPower[1]!, 10) } : parseStaticCondition(gen[2]!)) : null;
    if (gen && cond) {
      activateIf = cond;
      for (const w of [gen[1], gen[3]]) {
        if (!w) continue;
        if (/sorcery/i.test(w)) sorcery = true;
        else if (/your turn/i.test(w)) ownTurn = true;
        else if (/upkeep/i.test(w)) onlyUpkeep = true;
        else if (/once/i.test(w)) oncePerTurn = true;
      }
      body = body.slice(0, gen.index);
    }
  }
  const reste = lireRestrictions(body);
  if (reste) {
    body = reste.corps;
    sorcery ||= !!reste.sorcery;
    oncePerTurn ||= !!reste.oncePerTurn;
    onlyOnce ||= !!reste.onlyOnce;
    if (reste.condition) activateIf = activateIf ? { kind: "all", conds: [activateIf, reste.condition] } : reste.condition;
  }
  // Skarrgan Skybreaker : « {1}, Sacrifice this creature: It deals damage equal to its power to any target » (« it » est la source sacrifiée, sa force en dernière information connue).
  // Painbringer, Corpseweft : « Exile any number of cards from your graveyard: … the number of cards exiled this way » : le nombre de cartes exilées en coût est le X de la capacité.
  // Metalworker, Sacellum Godspeaker : « Reveal any number of … cards from your hand. Add … for each card revealed this way » : de même, le nombre de cartes révélées en coût.
  const corps = cost.exileFromGraveyard?.countX ? body.replace(/\b(?:the number of )?cards? exiled this way\b/gi, "the amount of cost paid")
    : cost.removeCounter?.min1 ? body.replace(/^Add that much \{([WUBRGC])\}/i, "Add X {$1}") : cost.revealCards ? body.replace(/\b(?:the number of )?cards? revealed this way\b/gi, "the amount of cost paid")
    // Rust Harvester : « Put a +1/+1 counter on this creature, then it deals damage equal to its power » : « it » est la source, pas la carte exilée en coût.
    : body.replace(/(\bcounters? on (?:~|this (?:creature|permanent)), then )it (?=deals damage equal to its (?:power|toughness)\b)/i, "$1~ ");
  let effects = parseSpellEffects(cost.sacrificeSelf ? corps.replace(/^(?:[^—]+ — )?It deals damage equal to its (power|toughness) /i, "~ deals damage equal to its $1 ") : corps, "~");
  // « Regenerate enchanted creature », « Return enchanted creature to its owner's hand » : l'hôte lu comme l'objet de l'événement.
  // Goblin Skycutter, Fire Nation Turret, The Filigree Sylex : « Sacrifice ~: It deals … » : au début du corps, « it » est la source.
  if (effects.unknown.length > 0 && /^(?:It|He|She) (?:deals|gains|gets) /.test(corps)) {
    const relu = parseSpellEffects(corps.replace(/^(?:It|He|She) /, "~ "), "~");
    if (relu.unknown.length === 0) effects = relu;
  }
  // Primordial Mist : « Exile a face-down permanent you control face up: You may play that card this turn. » (la carte exilée en coût).
  if (cost.sacrificeExile && cost.sacrifice?.faceDown && /^you may play that card this turn\.?$/i.test(body.trim())) effects = { targets: [], effects: [{ type: "playExiledThisTurn", costExiled: true }], unknown: [] };
  if (effects.unknown.length > 0) effects = relireSurLHote(corps, (texte) => ({ effects: parseSpellEffects(texte, "~") }))?.effects ?? effects;
  // The Guardian of Forever : « Sacrifice another nontoken creature: Return that card … » : la carte sacrifiée pour le coût (`coutCartes`) ; ailleurs, une capacité activée n'a pas de carte d'événement.
  if (effects.effects.some((e) => e.type === "eventCardToHandAtEnd" && e.toBattlefield)) {
    effects.effects = effects.effects.filter((e) => !(e.type === "eventCardToHandAtEnd" && e.toBattlefield));
    if (cost.sacrifice && !cost.sacrificeExile && effects.effects.length === 0 && /^return that card to the battlefield under its owner's control at the beginning of the next end step\.?$/i.test(body.trim())) effects.effects = [{ type: "preconsLot5d", op: { op: "sacrifieeRevientALaFin" } }];
    else effects.unknown.push(body);
  }
  // Canalisation (« Discard this card ») : depuis la main.
  const zone = cost.discardSelf || cost.fromHand || effects.effects.some((e) => e.type === "putSelfFromHand" || e.type === "arriverDeLaMainAttaquante") ? (effects.effects.some((e) => e.type === "putSelfFromHand" && e.from === "command") ? "command" : "hand") : cost.fromGraveyard || effects.effects.some((e) => (e.type === "returnSelf" && !e.anyZone) || e.type === "returnSelfToBattlefield" || (e.type === "duCimetiereVersBibliotheque" && !e.melange)) ? "graveyard" : "battlefield";
  const zoneLue = reste?.zone ?? (effects.effects.some((e) => e.type === "returnSelfToBattlefield" && e.depuisExil) ? "exile" as const : undefined) ?? (activateIf?.kind === "selfSuspended" ? "exile" : undefined) ?? zone;
  // Capacité de mana (605.1a) : elle peut ajouter du mana, n'a pas de cible et n'est pas une capacité de loyauté. Un effet en plus
  // (Ancient Tomb : « This land deals 2 damage to you ») ne change rien : la capacité ne passe pas par la pile (605.3b) et tout s'applique à l'activation.
  const manaKind = (e: { type: string }) => e.type === "mana" || e.type === "manaAny" || e.type === "manaPer" || e.type === "manaCombo" || e.type === "doubleMana" || e.type === "manaDeLaCarteDuCout" || e.type === "manaDesMonocolores" || e.type === "manaValeurSacrifiee";
  // Une phrase « Add … mana » que le moteur ne lit pas (Exotic Orchard, Fellwar Stone, terrains Thriving : « any color that a land an opponent controls
  // could produce », « the chosen color ») reste une capacité de mana : elle s'engage par la voie du mana (`cardManaDetailed`), jamais par la pile.
  const manaText = effects.effects.length === 0 && /^(?:[^.]*\. )?(?:for each color among permanents you control, )?add (?:\{[^}]+\}|(?:one|two|three|an amount of|that much|x)\b[^.]*\bmana\b)/i.test(body.trim());
  const mana = (effects.effects.some(manaKind) || manaText) && effects.targets.length === 0 && cost.loyalty === undefined && !/\btarget\b/i.test(body);
  return { text: line, costText, cost, effects, zone: zoneLue, sorcery, oncePerTurn, ...(maxPerTurn ? { maxPerTurn } : {}), mana, equip: false, ...(reste?.quand ? { quand: reste.quand } : {}), ...(reste?.aussiCimetiere ? { aussiCimetiere: true as const } : {}), ...(ownTurn ? { ownTurn } : {}), ...(notInCombat ? { notInCombat } : {}), ...(onlyCombat ? { onlyCombat } : {}), ...(instantOnly ? { instantOnly } : {}), ...(beforeAttackers ? { beforeAttackers } : {}), ...(ifCommander ? { ifCommander } : {}), ...(ifBlessing ? { ifBlessing } : {}), ...(ifAttached ? { ifAttached } : {}), ...(onlyUpkeep ? { onlyUpkeep } : {}), ...(beforeCombatDamage ? { beforeCombatDamage } : {}), ...(ifControls ? { ifControls } : {}), ...(activateIf ? { activateIf } : {}), ...(onlyOnce ? { onlyOnce } : {}), ...(anyPlayer ? { anyPlayer } : {}), ...(onlyOpponents ? { onlyOpponents: true as const } : {}), ...(joueurAttaque ? { joueurAttaque: true as const } : {}), ...(anyPlayerDraw ? { onlyDraw: true } : {}), ...(anyPlayerBeforeEnd ? { beforeEndStep: true } : {}) };
}

/**
 * La créature qu'on peut équiper : « Shaman, Warlock, or Wizard » (l'un de ces
 * types de créature), « legendary creature »… ; `null` si ce n'est pas compris.
 */
/** Les matériaux d'une fabrication : « artifact », « two creatures », « one or more Dinosaurs », « Island ». */
function craftMaterials(text: string): NonNullable<ActivationCost["craft"]> | null {
  const m = /^(?:(one or more|\w+(?: or more)?) )?([A-Za-z]+?)s?$/.exec(text.trim());
  if (!m) return null;
  let count = 1;
  let exact = true;
  if (m[1]) {
    const words = m[1].replace(/ or more$/, "");
    const n = NUMBER_WORDS[words.toLowerCase()];
    if (n === undefined) return null;
    count = n;
    exact = !/ or more$/.test(m[1]);
  }
  const word = m[2]!;
  const TYPES: Record<string, string> = { artifact: "artifact", creature: "creature", land: "land", enchantment: "enchantment" };
  const LABELS: Record<string, string> = { artifact: "artefact", creature: "créature", land: "terrain", enchantment: "enchantement" };
  const type = TYPES[word.toLowerCase()];
  if (!type && !/^[A-Z]/.test(word)) return null;
  const what = type ? LABELS[type]! : word;
  const label = `${exact ? count : `${count} ou plus`} × ${what}`;
  return type ? { count, exact, types: [type], label } : { count, exact, types: [], subtype: word, label };
}

function equipFilter(text: string): PermanentFilter | null {
  const t = text.trim();
  // Commander's Plate, Unstable Molecule Suit.
  if (/^commander$/i.test(t)) return { types: ["creature"], notTypes: [], controller: "you", commander: true };
  const words = t.replace(/,? or /g, ",").split(/,\s*/).map((w) => w.trim()).filter(Boolean);
  if (words.length > 0 && words.every((w) => /^[A-Z][a-z]+(?:-[a-z]+)?$/.test(w)) && !/^(Legendary|Creature|Artifact)$/.test(words[0]!)) {
    return words.length === 1
      ? { types: ["creature"], notTypes: [], controller: "you", subtype: words[0]! }
      : { types: ["creature"], notTypes: [], controller: "you", anySubtype: words };
  }
  const filter = parsePermanentFilterText(`${t} you control`);
  if (!filter || filter.types.join() !== "creature") return null;
  return filter;
}

/** Retire d'un coût les symboles d'un autre coût de mana : le générique baisse du générique, chaque symbole coloré en retire un (601.2f). */
/**
 * « This ability costs {1} less to activate for each … » (Otawara), « … {1} more … for each card in your hand » (Loreseeker's Stone),
 * « … {X} less to activate, where X is … » (Baru), « … {2} less to activate if … » (Esquire of the King) : la modification du coût de la capacité elle-même (601.2f).
 * `undefined` : aucune ; `null` : une phrase de ce genre qu'on ne sait pas lire ; sinon la modification et le texte sans elle (la restriction qui suit est gardée).
 */
export function lireModifCoutSoi(body: string): { reduction: NonNullable<ActivationCost["reduction"]>; corps: string } | null | undefined {
  const m = /\s*This ability costs (\{\d+\}|\{X\}) (less|more) to activate(?:,? (for each|where X is|if) ([^.]+)| (during your turn))?\.?(\s*Activate only (?:as a sorcery|once each turn)\.?)?$/i.exec(body);
  if (!m) return undefined;
  const corps = body.slice(0, m.index) + (m[6] ?? "");
  const more = /^more$/i.test(m[2]!) ? { more: true } : {};
  const fixe = /^\{X\}$/i.test(m[1]!) ? null : parseInt(m[1]!.slice(1, -1), 10);
  const mot = m[3]?.toLowerCase();
  // Hylda's Crown of Winter : « This ability costs {1} less to activate during your turn. »
  if (m[5] && fixe !== null) return { reduction: { amount: fixe, cond: { kind: "self", state: "yourTurn" }, ...more }, corps };
  const q = m[4];
  if (mot === "if") {
    const cond = q ? parseStaticCondition(q) : null;
    return cond && fixe !== null ? { reduction: { amount: fixe, cond, ...more }, corps } : undefined;
  }
  if (mot === "where x is") {
    if (fixe === null && q && /^the power of the creature it targets$/i.test(q)) return { reduction: { amount: 1, forceDeLaCible: true, ...more }, corps };
    const count = q ? parseXValue(q) ?? parseCount(q) : null;
    return count && fixe === null ? { reduction: { amount: 1, count, ...more }, corps } : undefined;
  }
  if (mot === "for each" && fixe !== null && q) {
    const perCounter = /^(rad|poison|experience|energy) counter you have$/i.exec(q);
    if (perCounter) return { reduction: { amount: fixe, perPlayerCounter: perCounter[1]!.toLowerCase(), ...more }, corps };
    const per = parsePermanentFilterText(q);
    const count = per ? null : parseCount(q);
    if (!per && !count) return null;
    return { reduction: { amount: fixe, ...(per ? { per } : { count: count! }), ...more }, corps };
  }
  return null;
}

export function subtractManaCost(cost: string, reduction: string): string {
  let out = cost;
  const generic = [...reduction.matchAll(/\{(\d+)\}/g)].reduce((n, m) => n + parseInt(m[1]!, 10), 0);
  for (const sym of reduction.match(/\{[^0-9}][^}]*\}/g) ?? []) if (out.includes(sym)) out = out.replace(sym, "");
  return reduceGenericCost(out, generic);
}

/** Le coût de mana après réduction (« {3}{U} » moins 2 → « {1}{U} ») : seul le générique baisse. */
export function reduceGenericCost(mana: string, by: number): string {
  if (by <= 0) return mana;
  let left = by;
  return mana.replace(/\{(\d+)\}/g, (_, n: string) => {
    const keep = Math.max(0, parseInt(n, 10) - left);
    left -= parseInt(n, 10) - keep;
    return keep > 0 ? `{${keep}}` : "";
  });
}
