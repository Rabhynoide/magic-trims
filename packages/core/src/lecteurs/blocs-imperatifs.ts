/**
 * Phrases qu'une seule carte (ou presque) des decks préconstruits porte : le corps entier d'un sort, d'une capacité activée ou déclenchée, essayé après toutes les
 * autres lectures de `parseSpellEffects` (une lecture existante ne change donc jamais). Exécution : `spell-exec/blocs-imperatifs.ts` et `-suite.ts`.
 *
 * Chaque entrée de `BLOCS` reconnaît le texte entier et rend ses effets : les morceaux déjà connus passent par `lire` (tous les lecteurs), le reste est un effet propre.
 * Un texte redit dans une tournure connue rend simplement `lire(…)`.
 */
import { parsePermanentFilter, playerTarget } from "../effects-filters.js";
import { offsetTargets } from "../effects-match.js";
import { type Effect, parseGraveyardTarget, type SpellEffects, type TargetSpec } from "../effects-types.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";

type Lire = (texte: string) => SpellEffects;
/** Une lecture complète, ou rien. */
type Lu = (texte: string) => SpellEffects | null;

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const point = (t: string): string => (/[.")]$/.test(t) ? t : `${t}.`);
const n = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? parseInt(mot, 10);

const bloc = (effects: Effect | Effect[], targets: TargetSpec[] = []): SpellEffects => ({ targets, effects: Array.isArray(effects) ? effects : [effects], unknown: [] });

/** Des lectures à la suite l'une de l'autre ; les cibles de chacune prennent leur rang après celles d'avant. `null` si l'une n'est pas lue. */
function suite(...lus: (SpellEffects | null)[]): SpellEffects | null {
  const r = bloc([]);
  for (const lu of lus) {
    if (!lu) return null;
    const rang = r.targets.length;
    r.effects.push(...lu.effects.map((e) => (rang > 0 && lu.targets.length > 0 ? offsetTargets(e, rang) : e)));
    r.targets.push(...lu.targets);
  }
  return r;
}

const cimetiereDe = (nom: string): TargetSpec["graveyard"] => parseGraveyardTarget(`target ${nom} from a graveyard`) ?? undefined;

const BLOCS: [RegExp, (m: RegExpExecArray, lire: Lu) => SpellEffects | null][] = [
  // Master Warcraft, Berserker's Frenzy, Odric.
  [/^(You choose which creatures attack this turn\.\s+)?You choose which creatures block this (turn|combat) and how those creatures block\.$/i, (m) => bloc([{ type: "choisirLesCombats", ...(m[1] ? { attaques: true as const } : {}), blocages: "tous", ...(m[2]!.toLowerCase() === "combat" ? { ceCombat: true as const } : {}) }])],
  // Brutal Hordechief.
  [/^Creatures your opponents control block this turn if able, and you choose how those creatures block\.$/i, () => bloc([{ type: "choisirLesCombats", blocages: "adversaires", obliges: true }])],
  // Berserker's Frenzy.
  [/^Choose any number of creatures\. They block this turn if able\.$/i, () => bloc([{ type: "obligerABloquer" }])],
  // Berserker's Frenzy : un seul des deux dés compte (706.6), puis la table des résultats (706.3a).
  [/^Roll two d(\d+) and ignore the lower roll\.\s+(\d+)—(\d+) \| (.+?)\s+(\d+)—(\d+) \| (.+)$/is, (m, lire) => {
    const [bas, haut] = [lireOuBloc(m[4]!, lire), lireOuBloc(m[7]!, lire)];
    if (!bas || !haut || bas.targets.length + haut.targets.length > 0) return null;
    const si = (lu: SpellEffects, min: string, max: string): Effect[] => lu.effects.map((e) => ({ ...e, ifRoll: { min: parseInt(min, 10), max: parseInt(max, 10) } }));
    return bloc([{ type: "rollDie", sides: parseInt(m[1]!, 10), count: 2, garder: "max" }, ...si(bas, m[2]!, m[3]!), ...si(haut, m[5]!, m[6]!)]);
  }],
  // Havengul Lich : autorisation pour ce tour (307.1 : le moment ne change pas), puis capacité retardée liée à cette carte (603.7c).
  [/^You may cast target creature card in a graveyard this turn\. When you cast it this turn, (~ gains all activated abilities of that card until end of turn\.)$/i, (m) => {
    const graveyard = cimetiereDe("creature card");
    return graveyard ? bloc([{ type: "castFromGraveyardTurn", target: 0 }, { type: "delayedTrigger", text: `When you cast a spell, ${m[1]!}`, once: true, target: 0 }], [{ label: "carte de créature d'un cimetière", graveyard }]) : null;
  }],
  [/^~ gains all activated abilities of that card until end of turn\.$/i, () => bloc([{ type: "gagnerActiveesDeLEvenement" }])],
  // --- Même sens, dit autrement ---
  // Genesis Wave.
  [/^(Reveal the top X cards of your library\. You may put any number of .+? onto the battlefield)\. Then put all cards revealed this way that weren't put onto the battlefield into your graveyard\.$/i, (m, lire) => lire(`${m[1]!}. Put the rest into your graveyard.`)],
  // Wave of Vitriol : chaque recherche mélange déjà la bibliothèque fouillée (701.23e).
  [/^(.+ may search their library for .+)\. Then each player who searched their library this way shuffles\.$/is, (m, lire) => lire(`${m[1]!}.`)],
  // Telling Time.
  [/^Look at the top three cards of your library\. Put one of those cards into your hand, one on top of your library, and one on the bottom of your library\.$/i, () => bloc([{ type: "topLook", who: "you", count: 3, how: "look" }, { type: "topTake", max: 1, to: "hand" }, { type: "topTake", max: 1, to: "top" }, { type: "topRest", to: "bottom" }])],
  // Search for Glory.
  [/^Search your library for a (snow permanent) card, a (legendary) card, or an? (Saga) card, (reveal it, put it into your hand, then shuffle\..*)$/is, (m, lire) => {
    const lu = lire(`Search your library for a legendary card or a Saga card, ${m[4]!}`);
    const cherche = lu?.effects.find((e) => e.type === "topSearch");
    if (!lu || cherche?.type !== "topSearch") return null;
    const lot = cherche.lots[0]!;
    lot.filtre = [{ mots: ["snow", "permanent"] }, ...(lot.filtre ?? [])];
    return lu;
  }],
  // Finale of Revelation : « instead » ne change que ce qui s'ajoute à la pioche de X cartes (701.13, 608.2c : le mélange vient avant la pioche).
  [/^Draw X cards\. If X is (\d+) or more, instead shuffle your graveyard into your library, draw X cards, untap up to (\w+) lands, and you have no maximum hand size for the rest of the game\.(?:\s+(Exile ~\.))?$/i, (m, lire) => {
    const avant = lire("Shuffle your graveyard into your library.");
    const apres = lire(`Untap up to ${m[2]!} lands. You have no maximum hand size for the rest of the game.`);
    if (!avant || !apres) return null;
    const si = (e: Effect): Effect => ({ ...e, ifXAtLeast: parseInt(m[1]!, 10) });
    return suite(bloc(avant.effects.map(si)), lire("Draw X cards."), bloc(apres.effects.map(si)), m[3] ? lire(m[3]) : bloc([]));
  }],
  // Temporal Tribulation : un terrain aussi.
  [/^Exile two target permanents you control\. (Return those cards to the battlefield under their owner's control at the beginning of the next end step\.)$/i, (m, lire) => {
    const lu = lire(`Exile two target nonland permanents you control. ${m[1]!}`);
    return lu && { ...lu, targets: lu.targets.map((t) => ({ ...t, label: "permanent que tu contrôles", permanent: { ...t.permanent!, notTypes: [] } })) };
  }],
  // Smoldering Stagecoach.
  [/^the next (\w+) spell and the next (\w+) spell you cast this turn each have (\w+)\.$/i, (m, lire) => lire(`The next ${m[1]!} spell you cast this turn has ${m[3]!}. The next ${m[2]!} spell you cast this turn has ${m[3]!}.`)],
  // Sudden Spoiling : les deux effets, sur les mêmes créatures.
  [/^Until end of turn, creatures (target (?:player|opponent)) controls? lose all abilities and have base power and toughness (\d+)\/(\d+)\.$/i, (m, lire) => {
    const lu = lire(`Creatures ${m[1]!} controls have base power and toughness ${m[2]!}/${m[3]!} until end of turn.`);
    return lu && { ...lu, effects: [{ type: "loseAllAbilities", filter: { types: ["creature"], notTypes: [] }, ofTarget: 0 }, ...lu.effects] };
  }],
  // Arvinox : l'exil du dessous ; la permission est celle du dessus (déjà lue).
  [/^exile the bottom card of each opponent's library face down\. (For as long as those cards remain exiled, .+)$/i, (m, lire) => {
    const lu = lire(`Exile the top card of each opponent's library face down. ${m[1]!}`);
    return lu && { ...lu, effects: lu.effects.map((e) => (e.type === "exileTop" ? { ...e, dessous: true as const } : e)) };
  }],
  // Cut Short.
  [/^Destroy target planeswalker that was activated this turn or tapped creature\.$/i, () => bloc({ type: "destroy", target: 0 }, [{ label: "planeswalker activé ce tour ou créature engagée", permanent: { types: [], notTypes: [], anyOf: [{ types: ["planeswalker"], notTypes: [], activeCeTour: true }, { types: ["creature"], notTypes: [], state: "tapped" }] } }])],
  // Suffer the Past.
  [/^Exile X target cards from target player's graveyard\. For each card exiled this way, that player loses 1 life and you gain 1 life\.$/i, () => {
    const parCarte = (signe: 1 | -1) => ({ q: { thisWay: { from: "graveyard" as const, to: "exile" as const } }, times: signe });
    return bloc(
      [{ type: "graveyardCards", first: 1, to: "exile" }, { type: "life", who: { target: 0 }, amount: parCarte(-1) }, { type: "life", who: "you", amount: parCarte(1) }] as Effect[],
      [playerTarget("target player"), { label: "carte de son cimetière", graveyard: { types: [], whose: "any" }, distinct: true, ofPlayer: 0, anyNumber: true, maxX: true, exactX: true }],
    );
  }],
  // Comet Storm (702.33c) : autant d'autres cibles que de paiements du kicker, pas plus.
  [/^Choose any target, then choose another target for each time ~ was kicked\. (~ deals X damage to) each of them\.$/i, (m, lire) => {
    const lu = lire(`${m[1]!} any target.`);
    const t = lu?.targets[0];
    return lu && t ? { ...lu, targets: [t, { ...t, distinct: true, anyNumber: true, maxKicks: true, exactX: true }], effects: [...lu.effects, { type: "blesserEtCompter", premier: 1, montant: "X", effets: [] }] } : null;
  }],
  // --- Choix de plusieurs joueurs ---
  [/^that player draws a card\. If the player is your opponent and has (\w+) or more cards in hand, (~ deals \d+ damage to that player\.)$/i, (m, lire) => {
    const [pioche, puis] = [lire("That player draws a card."), lire(cap(m[2]!))];
    return pioche && puis ? { ...pioche, effects: [...pioche.effects, { type: "siMainAdverse", min: n(m[1]!), effets: puis.effects }] } : null;
  }],
  [/^Each player chooses any number of creatures they control with total power (\d+) or less, then sacrifices all other creatures they control\.$/i, (m) => bloc({ type: "garderForceTotale", max: parseInt(m[1]!, 10) })],
  [/^Each player chooses a party from among creatures they control, then sacrifices the rest\.$/i, () => bloc({ type: "garderUnGroupe" })],
  [/^Shuffle your library\. As many times as you choose, you may exile the top card of your library\. If the total mana value of the cards exiled this way is (\d+) or less, you may cast any number of spells from among those cards without paying their mana costs\.$/i, (m, lire) => suite(lire("Shuffle your library."), bloc({ type: "exilerTantQueVoulu", plafond: parseInt(m[1]!, 10) }))],
  [/^(return target card from your graveyard to your hand), then choose an opponent\. That player returns a card from their graveyard to their hand\.$/i, (m, lire) => suite(lire(cap(point(m[1]!))), bloc({ type: "avecUnAdversaire", fait: "reprendEnMain" }))],
  [/^Choose an opponent\. You and that player each sacrifice a creature\. Each player who sacrificed a creature this way draws (\w+) cards\.\s+Choose an opponent\. Return a creature card from your graveyard to the battlefield, then that player returns a creature card from their graveyard to the battlefield\.$/i, (m) => bloc([{ type: "avecUnAdversaire", fait: "sacrifierPuisPiocher", nombre: n(m[1]!) }, { type: "avecUnAdversaire", fait: "ranimer" }])],
  [/^Each opponent chooses an? (?:(\w+) )?card in their graveyard\. Put those cards onto the battlefield under your control\.$/i, (m) => bloc({ type: "prendreDesCimetieres", types: m[1] ? [m[1]] : [] })],
  [/^choose a creature card in an opponent's graveyard, then that player chooses a creature card in your graveyard\. You may return those cards to the battlefield under their owners' control\.$/i, () => bloc({ type: "ranimerCroise" })],
  [/^starting with you, each player may choose an? (.+?) you don't control\. Destroy each permanent chosen this way\.$/i, (m) => {
    const filtre = parsePermanentFilter(m[1]!);
    return filtre && bloc({ type: "choisirPuisDetruire", dAbord: "toi", peut: true, filtre });
  }],
  [/^Starting with the next opponent in turn order, each player chooses an? (.+?) you don't control\. Destroy the chosen \w+\.$/i, (m) => {
    const filtre = parsePermanentFilter(m[1]!);
    return filtre && bloc({ type: "choisirPuisDetruire", dAbord: "suivant", filtre });
  }],
  [/^you and defending player each discard a card or sacrifice a permanent\. You draw a card for each land card put into a graveyard this way\.$/i, () => bloc({ type: "defausserOuSacrifier" })],
  [/^for each opponent, choose a creature with the greatest power among creatures that player controls\. Destroy those creatures\.$/i, () => bloc({ type: "detruireLesPlusFortes" })],
  [/^each player who controls the most lands sacrifices (\w+) lands of their choice\.$/i, (m) => bloc({ type: "plusDeTerrainsSacrifie", nombre: n(m[1]!) })],
  [/^Redistribute any number of players' life totals\.$/i, () => bloc({ type: "redistribuerLesVies" })],
  [/^Count the number of cards in your library\. Your life total becomes that number\.$/i, () => bloc({ type: "vieSelonBibliotheque" })],
  [/^Each player shuffles all permanents they own into their library, then reveals that many cards from the top of their library\. Each player puts all artifact, creature, and land cards revealed this way onto the battlefield, then does the same for enchantment cards, then puts all cards revealed this way that weren't put onto the battlefield on the bottom of their library\.$/i, () => bloc({ type: "refaireLeMonde" })],
  [/^Untap all creatures you control and all creatures target opponent controls\. You and that opponent each gain control of all creatures the other controls until end of turn\. Those creatures gain haste until end of turn\.$/i, () => bloc({ type: "echangerLesCreatures", target: 0 }, [playerTarget("target opponent")])],
  [/^Each player other than target player (creates .+)$/i, (m, lire) => {
    const lu = lire(`You ${m[1]!.replace(/^creates/i, "create")}`) ?? lire(cap(m[1]!.replace(/^creates/i, "create")));
    return lu && lu.targets.length === 0 ? bloc({ type: "lesAutresFont", saufCible: 0, effets: lu.effects }, [playerTarget("target player")]) : null;
  }],
  // --- Bibliothèque et cimetière ---
  [/^(.+? damage to any target\.) Put up to X land cards from your hand and\/or graveyard onto the battlefield tapped\.$/i, (m, lire) => suite(lire(m[1]!), bloc({ type: "poserTerrainsDepuis", max: "X" }))],
  [/^(Destroy target .+?\.) If that permanent is destroyed this way, its controller exiles cards from the top of their library until they exile a nonland card, then they may cast that card without paying its mana cost\.$/i, (m, lire) => suite(lire(m[1]!), bloc({ type: "exilePuisLanceControleur", target: 0 }))],
  [/^put one of them onto the battlefield\.$/i, () => bloc({ type: "poserUneDeLEvenement", types: ["Creature"] })],
  [/^reveal the top card of your library\. If it's a creature card, you gain life equal to that card's toughness, lose life equal to its power, then put it into your hand\.$/i, () => bloc({ type: "revelerVieEtPerte" })],
  [/^For each permanent type, return up to one card of that type from your graveyard to the battlefield\. You lose (\d+) life for each card returned this way\.\s+(Exile ~\.)$/i, (m, lire) => suite(bloc({ type: "ranimerParType", perte: parseInt(m[1]!, 10) }), lire(m[2]!))],
  [/^choose a player at random\. That player exiles an instant or sorcery card from their graveyard\. Copy that card\. You may cast the copy without paying its mana cost\.$/i, () => bloc({ type: "copierDUnCimetiereAuHasard" })],
  [/^Reveal the top (\w+) cards of your library\. Put up to (\w+) noncreature artifact cards with total mana value less than or equal to the sacrificed artifact's mana value from among them onto the battlefield and the rest on the bottom of your library in a random order\.$/i, (m) => bloc({ type: "poserArtefactsDuDessus", nombre: n(m[1]!), max: n(m[2]!) })],
  [/^exile it and the top (\w+) cards of your library in a face-down pile\. If you do, shuffle that pile and put it back on top of your library\.$/i, (m) => bloc({ type: "melangerAvecLeDessus", nombre: n(m[1]!) })],
  [/^choose an opponent who controls more lands than you\. Search your library for a number of (\w+) cards equal to the difference, reveal those cards, put one of them onto the battlefield tapped and the rest into your hand, then shuffle\.$/i, (m) => bloc({ type: "chercherLEcart", sousType: m[1]! })],
  [/^Choose up to three target permanent cards in graveyards that were put there from the battlefield this turn\. Return them to the battlefield tapped under their owners' control\. You draw a card for each opponent who controls one or more of those permanents\.$/i, () => {
    const graveyard = cimetiereDe("permanent card");
    return graveyard ? bloc({ type: "revenirEtPiocher", premier: 0 }, [{ label: "carte de permanent mise au cimetière depuis le champ de bataille ce tour", graveyard: { ...graveyard, whose: "any", fromBattlefieldThisTurn: true }, distinct: true, anyNumber: true, max: 3 }]) : null;
  }],
  [/^Each player reveals the top card of their library\. For each creature card revealed this way, create a token that's a copy of that card, except it's 1\/1, it's a Spirit in addition to its other types, and it has flying\. If no creature cards were revealed this way, (return ~ to its owner's hand\.)$/i, (m, lire) => {
    const sinon = lire(cap(m[1]!));
    return sinon && bloc({ type: "copierLesRevelees", sinon: sinon.effects });
  }],
  [/^(?:you may )?search your library for any number of land cards, exile them, then shuffle\. If you do, ~ has base power and base toughness each equal to the number of cards exiled this way\.$/i, () => bloc([{ type: "topSearch", who: "you", zones: ["library"], may: true, lots: [{ filtre: [{ mots: ["land"] }], max: "any" }] }, { type: "topTake", hits: true, max: "all", to: "exile" }, { type: "topShuffle" }, { type: "tailleSelonExilees" }] as Effect[])],
  [/^return any number of target Aura and\/or Equipment cards from your graveyard to the battlefield attached to enchanted creature\.$/i, () => {
    const graveyard = parseGraveyardTarget("target Aura or Equipment card from your graveyard");
    return graveyard && bloc({ type: "revenirAttachees", premier: 0 }, [{ label: "Aura ou Équipement de ton cimetière", graveyard, distinct: true, anyNumber: true }]);
  }],
  // --- Énergie, blessures, jetons ---
  [/^you may pay (?:one or more|any amount of) \{E\}\. If you do, (.+), where X is the amount of \{E\} paid this way\.$/i, (m, lire) => {
    const jeton = /\ban X\/X\b/.test(m[1]!);
    const lu = lire(cap(point(m[1]!.replace(/\ban X\/X\b/, "a 3/2"))));
    const effets = lu?.effects.map((e): Effect => (jeton && e.type === "token" ? { ...e, token: { ...e.token, power: "X", toughness: "X" } } : e));
    return lu && effets && lu.targets.length === 0 ? bloc({ type: "payerEnergiePuis", effets }) : null;
  }],
  [/^target enchantment deals damage equal to its mana value to its controller unless that player sacrifices it\.$/i, (_m, lire) => {
    const lu = lire("Destroy target enchantment.");
    return lu && { ...lu, effects: [{ type: "blesseSaufSacrifice", target: 0 }] };
  }],
  [/^untap up to X lands, where X is the greatest power among (?:those creatures|attacking creatures you control)\.$/i, () => bloc({ type: "degagerTerrainsParForce" })],
  [/^Choose a color\. (Target (?:opponent|player)) exiles the top X cards of their library\. For each card of the chosen color exiled this way, create an? (.+? creature token.*)$/i, (m, lire) => {
    const lu = lire(`Create X ${m[2]!.replace(/creature token/i, "creature tokens")}`);
    return lu && bloc({ type: "exilerDessusSelonCouleur", target: 0, nombre: "X", effets: lu.effects }, [playerTarget(m[1]!.toLowerCase())]);
  }],
  [/^(Create an X\/X .+?, where X is the amount of mana spent to cast ~\.) Then for each opponent with (\w+) or more poison counters, you create another one of those tokens\.$/i, (m, lire) => {
    const lu = lire(m[1]!);
    return lu && { ...lu, effects: [...lu.effects, { type: "parAdversaireEmpoisonne", seuil: n(m[2]!), effets: structuredClone(lu.effects) }] };
  }],
  [/^Choose any number of target opponents\. (Create X .+?), where X is the number of creatures those opponents control\.$/i, (m, lire) => {
    const lu = lire(point(m[1]!));
    return lu && bloc({ type: "jetonsParCreaturesDes", premier: 0, effets: lu.effects }, [{ ...playerTarget("target opponent"), distinct: true, anyNumber: true }]);
  }],
  // Goldwardens' Gambit ; Nahiri, the Lithomancer (« attach … to it »).
  [/^(Create .+? creature tokens?\..*?)(?: For each of those tokens, you may attach an Equipment you control to it| You may attach an Equipment you control to it)\.$/i, (m, lire) => suite(lire(m[1]!), bloc({ type: "equiperLesJetons" }))],
  [/^(Gain control of target Equipment), then (create .+? token) and attach that Equipment to it\.$/i, (m, lire) => suite(lire(point(m[1]!)), lire(cap(point(m[2]!))), bloc({ type: "attacherCibleAuJeton", target: 0 }))],
  [/^target (opponent|player) discards a card for each time (?:it|~) was kicked\.$/i, (m) => bloc({ type: "defausserParKick", target: 0 }, [playerTarget(`target ${m[1]!}`)])],
  [/^distribute X \+1\/\+1 counters among (?:it|~) and any number of commanders\.$/i, () => bloc({ type: "repartirSurCommandants" })],
  [/^For each opponent, choose up to one target artifact or enchantment that player controls\. For each permanent chosen this way, its controller may exile it\. Then if one or more of the chosen permanents are still on the battlefield, you search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle\.$/i, (_m, lire) => {
    const lu = lire("For each opponent, destroy up to one target artifact or enchantment that player controls.");
    return lu && { ...lu, effects: [{ type: "exilerOuTerrains", premier: 0 }] };
  }],
  [/^For each opponent, choose up to one target creature that player controls\. ~ deals X damage to each of those creatures\. You (create .+?) for each creature dealt damage this way\.$/i, (m, lire) => {
    const [vises, jeton] = [lire("For each opponent, destroy up to one target creature that player controls."), lire(cap(point(m[1]!)))];
    return vises && jeton && { ...vises, effects: [{ type: "blesserEtCompter", premier: 0, montant: "X", effets: jeton.effects }] };
  }],
  // Hit the Mother Lode : approximation, les Trésors arrivent avant que la carte découverte soit lancée ou prise en main.
  [/^(Discover (\d+)\.) If the discovered card's mana value is less than \2, create a number of tapped Treasure tokens equal to the difference\.$/i, (m, lire) => suite(lire(m[1]!), bloc({ type: "tresorsSelonDecouverte", plafond: parseInt(m[2]!, 10) }))],
  [/^Roll the planar die\.$/i, () => bloc({ type: "lancerDePlanaire" })],
  // --- Attaques imposées, arrivées marquées, liens entre deux objets ---
  // Temporal Tribulation : l'autre ordre des mots.
  [/^Exile (two|three) target (.+? you control)\. Return those cards to the battlefield under their owner's control at the beginning of the next end step\.$/i, (m, lire) => {
    const lu = lire(`Exile up to ${m[1]!} target ${m[2]!}. Return those cards to the battlefield under their owner's control at the beginning of the next end step.`);
    const permanent = lu?.targets[0]?.permanent;
    return lu && permanent ? { ...lu, targets: Array.from({ length: n(m[1]!) }, () => ({ label: lu.targets[0]!.label, permanent, distinct: true })) } : null;
  }],
  // Heroic Return.
  [/^(Return target creature card from your graveyard to the battlefield)\. If an? ([A-Z][a-z]+) enters this way, it enters with (\w+) additional \+1\/\+1 counters? on it\.$/i, (m, lire) => {
    const lu = lire(`${m[1]!}.`);
    return lu && { ...lu, effects: [{ type: "arriveraMarquee", target: 0, sousType: m[2]!, n: n(m[3]!) }, ...lu.effects] };
  }],
  // Territorial Hellkite.
  [/^choose an opponent at random that ~ didn't attack during your last combat\. ~ attacks that player this combat if able\. If you can't choose an opponent this way, tap ~\.$/i, () => bloc({ type: "attaquerUnNouveau" })],
  // Trench Behemoth.
  [/^(target creature(?: an opponent controls)?) attacks during its controller's next combat phase if able\.$/i, (m, lire) => {
    const lu = lire(`Tap ${m[1]!}.`);
    return lu && { ...lu, effects: [{ type: "forcerProchainCombat", target: 0 }] };
  }],
  // Moraug.
  [/^(?:if it's your main phase, )?there's an additional combat phase after this phase\. At the beginning of that combat, untap all creatures you control\.$/i, () => bloc({ type: "extraPhases", phases: ["combat"], during: "main", onlyIf: "yourMainPhase", degage: true })],
  // Kodama of the East Tree.
  [/^you may put a permanent card with equal or lesser mana value from your hand onto the battlefield\.$/i, () => bloc({ type: "poserSelonLEvenement" })],
  // Phenomenon Investigators.
  [/^you may return an? (.+? you (?:own|control)) to (?:your|its owner's) hand\. If you do, (.+)$/is, (m, lire) => {
    const filtre = parsePermanentFilter(m[1]!);
    const lu = lire(cap(m[2]!));
    return filtre && lu && lu.targets.length === 0 ? bloc({ type: "renvoyerPuis", filtre, effets: lu.effects }) : null;
  }],
  // Mirkwood Trapper.
  [/^that player chooses an attacking creature\. It gets \+(\d+)\/\+(\d+) until end of turn\.$/i, (m) => bloc({ type: "attaquantChoisi", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) })],
  // Assault Suit.
  [/^you may have that player gain control of equipped creature until end of turn\. If you do, untap it\.$/i, () => bloc({ type: "preterEquipee" })],
  // Curse of Bounty.
  [/^(untap all nonland permanents you control)\. Each opponent attacking that player untaps all nonland permanents they control\.$/i, (m, lire) => lire(cap(`${m[1]!}. Each opponent attacking that player does the same.`))],
  // Spinal Embrace : « its toughness » est celle qu'elle avait en étant sacrifiée (608.2h).
  [/^Untap (target .+?) and gain control of it\. It gains haste until end of turn\. (At the beginning of the next end step, sacrifice it)\. If you do, (you gain life equal to its toughness)\.$/i, (m, lire) => {
    const lu = lire(`Untap ${m[1]!}. Gain control of it. It gains haste until end of turn. ${m[2]!}.`);
    return lu && { ...lu, effects: lu.effects.map((e) => (e.type === "delayedObject" ? { ...e, text: `sacrifice ~. ${m[3]!.replace(/^you/i, "You").replace(/its toughness$/i, "the sacrificed creature's toughness")}` } : e)) };
  }],
  // Calix, Destiny's Hand.
  [/^Exile (target .+?) until (target .+? you control) leaves the battlefield\.$/i, (m, lire) => {
    const lu = lire(`Exile ${m[1]!} until ~ leaves the battlefield.`);
    const lien = lire(`Tap ${m[2]!}.`)?.targets[0];
    return lu && lien ? { ...lu, targets: [...lu.targets, lien], effects: lu.effects.map((e) => (e.type === "exile" ? { ...e, jusquaCible: 1 } : e)) } : null;
  }],
  // Struggle for Project Purity.
  [/^that player gets twice that many (rad) counters\.$/i, (m) => bloc({ type: "playerCounters", who: "event", kind: m[1]!.toLowerCase(), count: { q: { eventAmount: true }, times: 2 } })],
  // Ride the Avalanche : la capacité retardée choisit sa cible en se déclenchant (603.3d, 603.7).
  [/^(The next spell you cast this turn can be cast as though it had flash\.) When you next cast a spell this turn, (.+)$/i, (m, lire) => suite(lire(m[1]!), lire(cap(m[2]!)) && bloc({ type: "castTriggerThisTurn", once: true, types: [], text: `Whenever you cast a spell, ${m[2]!}` }))],
  // Timothar, Baron of Bats (le jeton) ; Diabolic Servitude.
  [/^sacrifice (?:~|it) and return the exiled card to the battlefield tapped\.$/i, () => bloc([{ type: "sacrificeSelf" }, { type: "rendreExilees" }])],
  [/^exile the creature put onto the battlefield with ~\.$/i, () => bloc({ type: "exilerPosees" })],
  // Nahiri, the Lithomancer.
  [/^Create a (?:colorless )?Equipment artifact token named ([^.]+)\. It has indestructible, "([^"]+?)[,.]?" and (equip \{\d+\})\.$/i, (m) => bloc({ type: "customArtifactToken", name: m[1]!, count: 1, subtype: "Equipment", text: `Indestructible\n${point(m[2]!)}\n${cap(m[3]!)}` })],
  // Realmbreaker, the Invasion Tree : la carte choisie à la résolution, dans le cimetière de la cible.
  [/^(Target opponent mills (?:three|two|four) cards)\. Put a (land) card from their graveyard onto the battlefield tapped under your control\. It gains "If (?:this (?:land|permanent)|~) would leave the battlefield, exile it instead of putting it anywhere else\."\.?$/i, (m, lire) => {
    const lu = lire(`${m[1]!}.`);
    return lu && { ...lu, effects: [...lu.effects, { type: "graveyardPick", filter: { types: [m[2]!.toLowerCase()], whose: "any" }, from: { target: 0 }, own: false, count: 1, to: "battlefield", tapped: true, yourControl: true, exileSiPart: true }] };
  }],
  // --- Capacités retardées ---
  [/^(those creatures gain .+? until end of turn), then draw a card\. Whenever either of those creatures (deals combat damage to a player) this combat, (.+)$/i, (m, lire) => suite(lire(cap(point(m[1]!))), lire("Draw a card."), retarde(`Whenever a creature ${m[2]!}, ${m[3]!}`))],
  [/^(target creature gains .+? until end of turn)\. Whenever that creature (deals combat damage to a player) this combat, (.+)$/i, (m, lire) => {
    const lu = lire(cap(point(m[1]!)));
    return lu && { ...lu, effects: [...lu.effects, { type: "quandBlesseCeCombat", target: 0, texte: `Whenever a creature ${m[2]!}, ${m[3]!}` }] };
  }],
  // Dragonhawk, Fate's Tempest.
  [/^(exile the top X cards of your library, .+? You may play those cards until your next end step\.) (At the beginning of) your next end step, (~ deals \d+ damage to each opponent for each of those cards that are still exiled\.)$/i, (m, lire) => suite(lire(cap(m[1]!)), bloc({ type: "retarderAvecExilees", texte: `${m[2]!} your end step, ${m[3]!}` }))],
  [/^~ deals (\d+) damage to each opponent for each of those cards that are still exiled\.$/i, (m) => bloc({ type: "blesserParExilee", montant: parseInt(m[1]!, 10) })],
  // Nihiloor : la créature engagée est l'objet de l'événement de la capacité réflexe, l'adversaire son joueur.
  [/^for each opponent, tap up to one untapped creature you control\. When you do, (gain control of target creature that player controls with power less than or equal to )the tapped creature's( power for as long as you control ~\.)$/i, (m, lire) => {
    const reflexe = lire(cap(`${m[1]!}event's${m[2]!}`));
    return reflexe && bloc({ type: "engagerParAdversaire", reflexe });
  }],
  // Cmdr. Troi, Outgoing Empath.
  [/^Target opponent whose turn it is may cast a spell from their hand without paying its mana cost\. If they do, you copy that spell\. You may choose new targets for the copy\. If they don't, you draw a card\.$/i, () =>
    bloc({ type: "lanceDeSaMainEtCopie", target: 0, sinon: 1 }, [{ ...playerTarget("target opponent"), label: "adversaire dont c'est le tour", joueurSi: "sonTour" }])],
  // Tahngarth, First Mate (le « you may » est la décision de la capacité facultative).
  [/^have that opponent gain control of ~ until end of combat\. If you do, choose a player or planeswalker that opponent is attacking\. ~ is attacking that player or planeswalker\.$/i, () => bloc({ type: "rejoindreLAttaque" })],
  // Finale of Promise.
  [/^You may cast up to one target instant card and\/or up to one target sorcery card from your graveyard each with mana value X or less without paying their mana costs\. If a spell cast this way would be put into your graveyard, exile it instead\. If X is (\d+) or more, copy each of those spells twice\. You may choose new targets for the copies\.$/i, (m, lire) => {
    const cible = (type: string) => lire(`Return up to one target ${type} card with mana value X or less from your graveyard to your hand.`)?.targets ?? [];
    const targets = [...cible("instant"), ...cible("sorcery")];
    return targets.length === 2 ? bloc({ type: "lancerViseesEtCopier", premier: 0, siX: parseInt(m[1]!, 10), fois: 2 }, targets) : null;
  }],
];

const retarde = (texte: string): SpellEffects => bloc({ type: "quandBlesseCeCombat", texte });

/** Sans le nom de la capacité ou le mot d'ambiance (207.2c, 207.2d) : « Corrupted — … », « Praesidium Protectiva — … ». */
const sansMot = (t: string): string => t.replace(/^(?!Strive|Gift|Visit|Boast)[A-Z][A-Za-z' -]{2,30} — (?=[A-Za-z])/, "");

function unBloc(corps: string, lire: Lu): SpellEffects | null {
  for (const [re, faire] of BLOCS) {
    const m = re.exec(corps);
    const lu = m && faire(m, lire);
    if (lu) return lu;
  }
  return null;
}

/** Un morceau de texte (issue d'une table de dés) : une lecture connue, sinon l'une de ces phrases. */
const lireOuBloc = (texte: string, lire: Lu): SpellEffects | null => lire(texte) ?? unBloc(texte, lire);

/** Le texte entier d'un sort ou d'une capacité, quand il est l'une de ces phrases ; `null` sinon. */
export function lireBlocImperatif(oracleText: string, cardName: string, relire: Lire): SpellEffects | null {
  if (/•/.test(oracleText)) return null;
  const texte = cap(selfToTilde(oracleText, cardName).trim());
  const lire: Lu = (t) => {
    const lu = relire(t);
    return lu.unknown.length === 0 && !lu.modes && lu.effects.length > 0 ? structuredClone(lu) : null;
  };
  const essayer = (corps: string): SpellEffects | null => unBloc(corps, lire);
  const entier = essayer(sansMot(texte));
  if (entier || !/\n/.test(texte)) return entier;
  // Les lignes de mots-clés et de coût (« Flashback {5}{U} », « Convoke », « Strive — … ») se lisent à part et gardent leur sens ; le corps est la suite des autres.
  const corps: string[] = [];
  const entete: string[] = [];
  for (const ligne of texte.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const seule = relire(ligne);
    (seule.unknown.length === 0 && seule.effects.length === 0 && seule.targets.length === 0 && !seule.modes ? entete : corps).push(ligne);
  }
  if (corps.length === 0 || entete.length === 0) return null;
  const lu = essayer(cap(sansMot(corps.join("\n"))));
  return lu && { ...structuredClone(relire(entete.join("\n"))), ...lu };
}
