/**
 * Synonymes : tournures Oracle équivalentes, ramenées à la forme que les motifs savent lire.
 * C'est la première brique du vocabulaire d'une grammaire : chaque motif futur n'a plus qu'une forme à prévoir.
 *
 * Deux niveaux, chacun une table simple (id, exemple de carte, réécriture) :
 * - `LINE_SYNONYMS` : une ligne devient une ou plusieurs lignes (« When ~ enters or dies, X » → deux déclencheurs) ;
 *   appliquée avant la lecture des capacités d'une carte permanente (`parsePermanentAbilities`) ;
 * - `SENTENCE_SYNONYMS` : une phrase est réécrite (« one or two target creatures » → « up to two target creatures ») ;
 *   essayée en dernier recours par `parseSpellEffects`, sur une phrase qu'aucun motif ne lit : une lecture existante ne change jamais.
 *
 * Règle d'ajout : un exemple Oracle exact, un test dans `synonyms.test.ts`, puis mesure sur toutes les cartes (scripts/photo-moteur) :
 * zéro baisse de niveau. Une réécriture qui fait régresser une carte est retirée.
 */

/** Évènements d'un déclencheur « When X <évènement> or <évènement>, … » (603.2 : chaque évènement déclenche la capacité séparément). */
const EVENT = "enters|dies|attacks|blocks|leaves the battlefield|becomes tapped|becomes blocked|is put into a graveyard from the battlefield|is turned face up|becomes the target of a spell or ability|becomes the target of a spell";

interface Synonym {
  id: string;
  /** Carte d'exemple (Oracle exact de la ligne ou de la phrase). */
  example: string;
  from: RegExp;
  to: string;
  /** Appliquée même si la ligne d'origine semble déjà lue (une lecture qui abandonne silencieusement la fin de la phrase : « gets +2/+2 and … »). */
  force?: boolean;
}

export const LINE_SYNONYMS: Synonym[] = [
  {
    // « it » est la créature de l'événement (ici la créature équipée), pas un type de créature.
    id: "elle-et-un-type-de-creature",
    example: "Whenever equipped creature attacks or blocks, it and Zombies you control gain deathtouch until end of turn.",
    from: /^(Whenever [^,."]+, )it and ([A-Z][a-z]+s) you control gain ([a-z ]+) until end of turn\.?$/,
    to: "$1it gains $3 until end of turn. $2 you control gain $3 until end of turn.",
    force: true,
  },
  // --- Équipements ---
  {
    // 301.5a : « it » est la créature équipée (sacrifiée par son contrôleur seulement, 701.21a).
    id: "sacrifier-la-creature-equipee",
    example: "At the beginning of your end step, if equipped creature didn't deal combat damage to a creature this turn, sacrifice it.",
    from: /^(At the beginning of your [a-z ]+, if equipped creature [^,]+, sacrifice )it\.?$/i,
    to: "$1equipped creature.",
    force: true,
  },
  {
    id: "jusqua-la-fin-du-tour-devant",
    example: "{2}: Until end of turn, equipped creature gets +X/+0, where X is the number of times this ability has resolved this turn.",
    from: /^(\{[^:"]+: )Until end of turn, equipped creature gets (\+X\/\+[X0]), where X is ([^."]+)\.?$/i,
    to: "$1Equipped creature gets $2 until end of turn, where X is $3.",
    force: true,
  },
  {
    id: "creatures-equipees-et-equipements",
    example: "{B}, {T}, Sacrifice this artifact: Each equipped creature and Equipment you control gains deathtouch until end of turn.",
    from: /^([^"]+: )Each equipped creature and Equipment you control gains ([a-z ]+) until end of turn\.?$/i,
    to: "$1Each equipped creature you control gains $2 until end of turn. Equipment you control gain $2 until end of turn.",
    force: true,
  },
  {
    // 608.2c : « instead » remplace le bonus entier, une capacité statique par cas.
    id: "bonus-de-l-hote-selon-son-type",
    example: "Equipped creature gets +1/+1. If it's a Warrior, it gets +2/+1 instead.",
    from: /^Equipped creature gets ([+-]\d+\/[+-]\d+)\. If it's (an? [A-Z][a-z]+), it gets ([+-]\d+\/[+-]\d+) instead\.?$/,
    to: "Equipped creature gets $3 as long as it's $2. Otherwise, it gets $1.",
    force: true,
  },
  {
    id: "a-ton-tour-sinon",
    example: "Equipped creature has deathtouch during your turn. Otherwise, it has reach.",
    from: /^(Equipped|Enchanted) creature has ([a-z ]+) during your turn\. Otherwise, it has ([a-z ]+)\.?$/i,
    to: "During your turn, $1 creature has $2.\nAs long as it's not your turn, $1 creature has $3.",
    force: true,
  },
  {
    id: "capacite-chacune-selon-ce-que-tu-controles",
    example: "Equipped creature has lifelink if you control a Cleric, deathtouch if you control a Rogue, haste if you control a Warrior, and flying if you control a Wizard.",
    from: /^Equipped creature has ([a-z ]+) if you control (an? [A-Z][a-z]+), ([a-z ]+) if you control (an? [A-Z][a-z]+), ([a-z ]+) if you control (an? [A-Z][a-z]+), and ([a-z ]+) if you control (an? [A-Z][a-z]+)\.?$/,
    to: "Equipped creature has $1 as long as you control $2.\nEquipped creature has $3 as long as you control $4.\nEquipped creature has $5 as long as you control $6.\nEquipped creature has $7 as long as you control $8.",
    force: true,
  },
  {
    id: "bonus-et-defense-talismanique-degagee",
    example: 'Equipped creature gets +0/+1 and has "This creature has hexproof as long as it\'s untapped."',
    from: /^Equipped creature gets ([+-]\d+\/[+-]\d+) and has "(?:This creature|~) has ([a-z ]+) as long as it's (untapped|tapped)\."$/i,
    to: "Equipped creature gets $1.\nEquipped creature has $2 as long as it's $3.",
    force: true,
  },
  {
    // « The creature » : celle de l'événement, qui n'est autre que l'hôte.
    id: "la-creature-qui-attaque-gagne",
    example: "Whenever equipped creature attacks, you may return a land you control to its owner's hand. If you do, the creature gets +2/+2 until end of turn.",
    from: /^(Whenever equipped creature attacks, .+\bIf you do, )the creature (gets [+-]\d+\/[+-]\d+ until end of turn\.?)$/i,
    to: "$1equipped creature $2",
    force: true,
  },
  {
    id: "ce-joueur-se-defausse-et-tu-degages",
    example: "Whenever equipped creature deals combat damage to a player, that player discards a card and you untap all lands you control.",
    from: /^(Whenever [^,]+, that player discards a card) and you untap (all [^,.]+ you control)\.?$/i,
    to: "$1. Untap $2.",
    force: true,
  },
  {
    id: "gagne-des-points-et-tu-peux",
    example: "Whenever equipped creature deals combat damage to a player, you gain 3 life and you may return up to one target creature card from your graveyard to your hand.",
    from: /^(Whenever [^,]+, you gain \d+ life) and you may return up to one target ([^.]+)\.?$/i,
    to: "$1. You may return up to one target $2.",
    force: true,
  },
  // Communal Brewing : « put an ingredient counter on this enchantment, then put an ingredient counter on it for each … » : « it » est la source, pas la cible d'avant.
  { id: "encore-un-marqueur-sur-elle", force: true, example: "When this enchantment enters, any number of target opponents each draw a card. Put an ingredient counter on this enchantment, then put an ingredient counter on it for each card drawn this way.", from: /^(.*\bput an? (\w+) counter on (this \w+|~), then put an? \2 counter on) it\b/i, to: "$1 $3" },
  {
    // Astral Drift : deux capacités (la carte recyclée depuis la main, puis le permanent qui voit les autres).
    id: "recycler-celle-ci-ou-une-autre",
    example: "Whenever you cycle this card or cycle another card while this enchantment is on the battlefield, draw a card.",
    from: /^Whenever you cycle (?:~|this card) or cycle another card while (?:~|this (?:enchantment|creature|artifact|permanent)) is on the battlefield, (.+)$/i,
    to: "When you cycle ~, $1\nWhenever you cycle another card, $1",
  },
  {
    // Aloy, Shriekwood Devourer : « them », « those creatures » : les attaquants du lot, encore au combat à la résolution (506.4).
    id: "force-des-attaquants-du-lot",
    example: "Whenever one or more artifact creatures you control attack, discover X, where X is the greatest power among them.",
    from: /^((?:[^—"]+ — )?Whenever one or more ([^,"]+) you control attack, [^"]*where X is )the greatest power among (?:them|those creatures)\b/i,
    to: "$1the greatest power among attacking $2 you control",
    force: true,
  },
  {
    id: "force-des-attaquants-que-tu-declares",
    example: "Whenever you attack with one or more creatures, you gain X life, where X is the greatest power among those creatures.",
    from: /^((?:[^,—"]+ — )?Whenever you attack with one or more ([^,"]+), [^"]*where X is )the greatest power among (?:them|those creatures)\b/i,
    to: "$1the greatest power among attacking $2 you control",
    force: true,
  },
  {
    id: "valeur-au-plus-leur-force-totale",
    example: "Whenever one or more Phyrexians you control attack, return target artifact card from your graveyard to the battlefield if its mana value is less than or equal to their total power.",
    from: /^((?:[^,—"]+ — )?Whenever one or more ([^,"]+) you control attack, [^"]*if its mana value is less than or equal to )their total power\b/i,
    to: "$1the total power of attacking $2 you control",
    force: true,
  },
  {
    id: "force-totale-des-attaquants-que-tu-declares",
    example: "Whenever you attack with one or more Wraiths, exile the top X cards of your library, where X is their total power. You may play those cards this turn.",
    from: /^((?:[^,—"]+ — )?Whenever you attack with one or more ([^,"]+), [^"]*where X is )their total power\b/i,
    to: "$1the total power of attacking $2 you control",
    force: true,
  },
  {
    // Clockwork Steed : un déclencheur d'étape (« At end of combat, … ») n'a pas d'objet d'événement : « it » est la source (603.2).
    id: "etape-la-source-pronom",
    example: "At end of combat, if this creature attacked or blocked this combat, remove a +1/+0 counter from it.",
    from: /^(At (?:end of combat|the beginning of [^,"]+?), (?:if [^,"]+, )?(?:remove|put) (?:an?|one|two|three|\d+) (?:[+-]\d+\/[+-]\d+|[a-z]+) counters? (?:from|on)) it\.$/i,
    to: "$1 ~.",
    force: true,
  },
  {
    // Razorkin Needlehead : « them » désigne le joueur de l'événement, comme « that player » (603.2).
    id: "blessures-a-eux-evenement",
    example: "Whenever an opponent draws a card, this creature deals 1 damage to them.",
    from: /^(Whenever (?:an opponent|a player) [^,."]+, (?:~|this creature|this permanent) deals (?:\d+|X) damage to) them\.$/i,
    to: "$1 that player.",
    force: true,
  },
  {
    // Lulu, Stern Guardian : « …, choose target creature attacking you. Put a stun counter on that creature. » = « …, put a stun counter on target creature attacking you. » (la cible choisie à l'avance, 601.2c).
    id: "choisir-cible-puis-marqueur",
    example: "Whenever an opponent attacks you, choose target creature attacking you. Put a stun counter on that creature.",
    from: /^(.+?), choose (target [^.,"]+)\. (Put an? [^.,"]+? counters? on) that (?:creature|permanent)\.$/i,
    to: "$1, $3 $2.",
    force: true,
  },
  {
    // Turncoat Kunoichi : « choose target creature an opponent controls. Exile that creature until ~ leaves the battlefield. … instead exile the chosen creature. » = « exile target creature … until … ».
    id: "choisir-cible-puis-exiler",
    example: "When this creature enters, choose target creature an opponent controls. Exile that creature until this creature leaves the battlefield. If this creature's sneak cost was paid, instead exile the chosen creature.",
    from: /^(When [^,."]+ enters), choose (target [^.,"]+)\. Exile that creature until (~|this creature) leaves the battlefield\.( If (?:~|this creature)'s \w+ cost was paid, instead exile) the chosen creature\.$/i,
    to: "$1, exile $2 until $3 leaves the battlefield.$4 that creature.",
    force: true,
  },
  {
    // Un déclencheur d'arrivée sans cible : « its mana value » est celle du permanent arrivé (603.2, l'objet de l'événement).
    id: "arrivee-sa-valeur-de-mana",
    example: "Whenever a nonland permanent an opponent owns enters the battlefield under your control, they lose life equal to its mana value.",
    from: /^(Whenever an? [^,."]+? enters(?: the battlefield)?(?: under your control)?, (?:they|its owner|its controller|that player) loses? life equal to) its mana value\.$/i,
    to: "$1 that permanent's mana value.",
    force: true,
  },
  {
    // « If you cast a spell this way, you may spend mana as though it were mana of any color to cast it » : la permission précédente, pour ces sorts (609.4b).
    id: "jouer-exile-mana-toute-couleur",
    example: "At the beginning of your end step, exile the top card of each opponent's library. You may play those cards for as long as they remain exiled. If you cast a spell this way, you may spend mana as though it were mana of any color to cast it.",
    from: /^(.+\bYou may play (?:those cards|that card|them) for as long as (?:they remain|it remains) exiled)\. If you cast a spell this way, you may spend mana as though it were mana of any color to cast (?:it|that spell)\.$/i,
    to: "$1, and you may spend mana as though it were mana of any color to cast those spells.",
    force: true,
  },
  {
    // La composition de l'attaque ne change pas entre le déclenchement et la résolution : la condition « if » devient celle du déclencheur.
    id: "attaque-deux-creatures-ou-plus",
    example: "Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you and/or planeswalkers you control, draw a card.",
    from: /^Whenever (an opponent|a player) attacks with creatures, if (two|three|four|five) or more of those creatures are attacking (you and\/or planeswalkers you control|you), (.+)$/i,
    to: "Whenever $1 attacks $3 with $2 or more creatures, $4",
    force: true,
  },
  {
    // Chancellor of the Annex : « counter it unless that player pays » après un lancer de sort = le sort de l'événement.
    id: "contre-le-sort-sauf-paiement",
    example: "Whenever an opponent casts a spell, counter it unless that player pays {1}.",
    from: /^(Whenever an? [^,]*?casts? an? [^,]*?spell, counter) it( unless that player pays .+)$/i,
    to: "$1 that spell$2",
    force: true,
  },
  {
    // Portcullis : « two or more other creatures » (autres que la créature entrée, déjà sur le champ de bataille) = au moins trois créatures ; l'ancien texte « Return that card … when this artifact leaves the battlefield » = « until this artifact leaves the battlefield » (610.3).
    id: "exile-jusqua-depart-de-la-source",
    example: "Whenever a creature enters, if there are two or more other creatures on the battlefield, exile that creature. Return that card to the battlefield under its owner's control when this artifact leaves the battlefield.",
    from: /^(Whenever a creature enters, if there are) two or more other (creatures on the battlefield, exile that creature)\. Return that card to the battlefield under its owner's control when this (artifact|permanent|enchantment|creature) leaves the battlefield\.$/i,
    to: "$1 three or more $2 until this $3 leaves the battlefield.",
    force: true,
  },
  {
    // Les créatures qui attaquent forment le lot de l'événement : « each of those creatures » = chaque créature attaquante (508.1, relue à la résolution).
    id: "attaque-chacune-de-ces-creatures",
    example: "Whenever one or more creatures attack, this enchantment deals damage to each of those creatures equal to the number of attacking creatures.",
    from: /^(Whenever one or more creatures attack, .+? deals damage) to each of those creatures( equal to the number of attacking creatures)\.$/i,
    to: "$1 to each attacking creature$2.",
    force: true,
  },
  {
    // « a player who controls more lands than you » : la condition porte sur le joueur blessé (603.4, revérifiée à la résolution).
    id: "blesse-joueur-plus-de-terrains",
    example: "When this creature deals combat damage to a player who controls more lands than you, return it to its owner's hand.",
    from: /^(When(?:ever)? .+? deals combat damage to a player) who controls more (lands|creatures) than you, (.+)$/i,
    to: "$1, if that player controls more $2 than you, $3",
    force: true,
  },
  {
    // Frontier Siege (Khans) : « At the beginning of each of your main phases, add {G}{G} » : chaque phase principale (505.1), avant et après le combat.
    id: "chacune-de-tes-phases-principales",
    example: "At the beginning of each of your main phases, add {G}{G}.",
    from: /^((?:[A-Z][\w' ]+ — )?)At the beginning of each of your main phases, (.+)$/,
    to: "$1At the beginning of your precombat main phase, $2\n$1At the beginning of your postcombat main phase, $2",
  },
  {
    // Giggling Skitterspike : « Whenever this creature attacks, blocks, or becomes the target of a spell, … » : trois déclencheurs (603.2).
    id: "declencheur-trois-evenements",
    example: "Whenever this creature attacks, blocks, or becomes the target of a spell, it deals damage equal to its power to each opponent.",
    from: new RegExp(`^((?:When|Whenever) [^,]+?) (${EVENT}), (${EVENT}),? or (${EVENT}), (.+)$`, "i"),
    to: "$1 $2, $5\n$1 $3, $5\n$1 $4, $5",
  },
  {
    id: "declencheur-deux-evenements",
    example: "When this creature enters or dies, surveil 1.",
    from: new RegExp(`^((?:When|Whenever) [^,]+?) (${EVENT}) or (${EVENT}), (.+)$`, "i"),
    to: "$1 $2, $4\n$1 $3, $4",
  },
  {
    // Klaw, Master of Sound : « You may play it for as long as it remains exiled. Mana of any type can be spent to cast a spell this way. » = une seule phrase
    // (« …, and mana of any type can be spent to cast that spell » : la permission de jeu porte la règle de dépense, 609.4b).
    id: "mana-de-tout-type-ainsi",
    example: "Whenever this creature deals combat damage to a player, look at the top card of that player's library, then exile it face down. You may play it for as long as it remains exiled. Mana of any type can be spent to cast a spell this way.",
    from: /^(.+\. You may play (?:it|that card) for as long as it remains exiled)\. Mana of any type can be spent to cast a spell this way\.$/i,
    to: "$1, and mana of any type can be spent to cast that spell.",
    force: true,
  },
  {
    // Keranos, Primitive Etchings : la révélation (statique) et chaque « Whenever you reveal … this way » (déclencheur) sont des capacités distinctes (113.2).
    id: "premiere-carte-revelee",
    example: "Reveal the first card you draw each turn. Whenever you reveal a creature card this way, draw a card.",
    from: /^((?:You may reveal|Reveal) the first card you draw [^.]+\.) (Whenever you reveal [^.]+ this way, [^.]+\.)(?: (Whenever you reveal [^.]+ this way, .+))?$/,
    to: "$1\n$2\n$3",
    force: true,
  },
  {
    // Prosper, Tome-Bound, Klaw : « Whenever you play a card from exile, X » : jouer = lancer un sort ou jouer un terrain (601, 305.1) : deux déclencheurs.
    id: "jouer-depuis-l-exil",
    example: "Whenever you play a card from exile, create a Treasure token.",
    from: /^((?:[A-Z][\w' ]+ — )?)Whenever you play a card from exile, (.+)$/,
    to: "$1Whenever you cast a spell from exile, $2\n$1Whenever you play a land from exile, $2",
  },
  {
    // Sephiroth, One-Winged Angel : « you may sacrifice any number of other creatures. If you do, draw that many cards » = « sacrifice any number of other creatures, then draw that many cards » (zéro sacrifice : rien à piocher).
    id: "sacrifier-n-importe-combien-puis-piocher",
    example: "Whenever this creature attacks, you may sacrifice any number of other creatures. If you do, draw that many cards.",
    from: /^(.+?), you may sacrifice any number of ((?:other )?[^.,]+?)\. If you do, draw that many cards\.?$/i,
    to: "$1, sacrifice any number of $2, then draw that many cards.",
    force: true,
  },
  {
    // Frenzied Fugue : « When this Aura enters and at the beginning of your upkeep, X » : deux déclencheurs (603.2).
    id: "arrivee-et-entretien",
    example: "When this Aura enters and at the beginning of your upkeep, gain control of enchanted permanent until end of turn.",
    from: /^When (~|this (?:Aura|creature|enchantment|artifact|permanent)) enters(?: the battlefield)? and at the beginning of (your upkeep|each upkeep|your end step|each end step), (.+)$/i,
    to: "When $1 enters, $3\nAt the beginning of $2, $3",
  },
  {
    // Scrap Trawler : « Whenever ~ dies or another artifact you control is put into a graveyard from the battlefield, X » : deux sujets, deux évènements,
    // un déclencheur pour chacun (603.2 ; « another » exclut la source, l'événement ne peut pas déclencher les deux).
    id: "declencheur-deux-sujets",
    example: "Whenever ~ dies or another artifact you control is put into a graveyard from the battlefield, draw a card.",
    from: new RegExp(`^((?:When|Whenever) (?:~|this creature)) (dies) or (another [^,]+?) (is put into a graveyard from the battlefield), (.+)$`, "i"),
    to: "$1 $2, $5\nWhenever $3 $4, $5",
  },
  {
    // Unbound Flourishing : deux évènements (lancer un sort, activer une capacité), chacun avec sa condition sur {X} : deux déclencheurs (603.2).
    id: "sort-ou-capacite-avec-x",
    example: "Whenever you cast an instant or sorcery spell or activate an ability, if that spell's mana cost or that ability's activation cost contains {X}, copy that spell or ability. You may choose new targets for the copy.",
    from: /^Whenever you cast (an instant or sorcery spell) or activate an ability, if that spell's mana cost or that ability's activation cost contains \{X\}, copy that spell or ability\.(.*)$/i,
    to: "Whenever you cast $1 with {X} in its mana cost, copy that spell.$2\nWhenever you activate an ability with {X} in its activation cost, copy that ability.$2",
  },
  {
    // Unbound Flourishing : « a permanent spell with a mana cost that contains {X} » = « with {X} in its mana cost ».
    id: "cout-de-mana-contient-x",
    example: "Whenever you cast a permanent spell with a mana cost that contains {X}, double the value of X.",
    from: /^(Whenever you cast an? [^,]+? spell) with a mana cost that contains \{X\}, (.+)$/i,
    to: "$1 with {X} in its mana cost, $2",
    force: true,
  },
  {
    id: "aura-ne-se-degage-pas",
    example: "Enchanted creature gets +2/+2 and doesn't untap during its controller's untap step.",
    from: /^((?:Enchanted|Equipped) \w+) (.+?) and doesn't untap during its controller's untap step\.?$/i,
    to: "$1 $2.\n$1 doesn't untap during its controller's untap step.",
    force: true,
  },
];

export const SENTENCE_SYNONYMS: Synonym[] = [
  // 111.10d : le jeton prédéfini Walker est une créature.
  { id: "jeton-walker", example: "Create a Walker token.", from: /\bcreate (an?|\w+) (tapped )?Walker (tokens?)\b/gi, to: "create $1 $22/2 black Zombie creature $3 named Walker" },
  { id: "pendant-leur-prochain-tour", example: "You control target opponent during their next turn.", from: /^you control target (opponent|player) during their next turn\.?$/i, to: "You control target $1 during that player's next turn." },
  // Elspeth Conquers Death : le genre du marqueur est choisi à la résolution (608.2d).
  { id: "un-marqueur-ou-un-autre", example: "Return target creature card from your graveyard to the battlefield. Put a +1/+1 counter or a loyalty counter on it.", from: /^put (an?) (\S+) counter or an? (\S+) counter on (.+)$/i, to: "Put your choice of $1 $2 or $3 counter on $4" },
  // « another » : une pioche de plus, après celle d'avant.
  { id: "encore-une-carte", example: "Draw another card if you've completed a dungeon.", from: /\bdraw another card\b/i, to: "draw a card" },
  { id: "chacune-sauf-elle", example: "Put a +1/+1 counter on each creature you control other than this creature.", from: /\beach creature you control other than (?:~|this creature)(?=\.?$)/i, to: "each other creature you control" },
  {
    // Venomous Vines : « target enchanted permanent » : un permanent qui porte une Aura, pas l'hôte de la source.
    id: "cible-enchantee",
    example: "Destroy target enchanted permanent.",
    from: /\btarget enchanted (creature|permanent)\b(?! or\b)/i,
    to: "target $1 that's enchanted",
  },
  {
    // Arahbo, Roar of the World : le bonus et les mots-clés dans l'autre ordre, en deux phrases (X est calculé d'abord, comme dans le texte).
    id: "gagne-et-bonus-evenement",
    example: "Whenever another Cat you control attacks, you may pay {1}{G}{W}. If you do, it gains trample and gets +X/+X until end of turn, where X is its power.",
    from: /^(it|that creature) gains ([a-z ,]+?),? and gets ([+-][X\d]+\/[+-][X\d]+) until end of turn(, where X is [^.]+)?\.?$/i,
    to: "$1 gets $3 until end of turn$4. $1 gains $2 until end of turn.",
  },
  {
    // Ovika, Enigma Goliath : « the mana value of that spell » = « that spell's mana value ».
    id: "valeur-de-mana-de-ce-sort",
    example: "Whenever you cast a noncreature spell, create X 1/1 red Phyrexian Goblin creature tokens, where X is the mana value of that spell.",
    from: /\bthe mana value of that spell\b/i,
    to: "that spell's mana value",
  },
  { id: "contrer-sort-ou-capacite", example: "Counter target spell or ability.", from: /^counter target spell or ability(?=\.?$)/i, to: "Counter target spell, activated ability, or triggered ability" },
  // Llanowar Greenwidow : « It gains "If this permanent would leave the battlefield, exile it instead of putting it anywhere else." » = le remplacement de l'éternisation.
  { id: "gagne-exil-au-depart", example: "Return this card from your graveyard to the battlefield tapped. It gains \"If this permanent would leave the battlefield, exile it instead of putting it anywhere else.\"", from: /^it gains "if (?:this permanent|~|it) would leave the battlefield, exile it instead of putting it anywhere else\.?"$/i, to: "If it would leave the battlefield, exile it instead of putting it anywhere else." },
  // Psionic Ritual, Renegade Bull : « Exile target … card from … and copy it. » = deux phrases ; Shiko : « Copy it, then you may cast the copy » ; Mizzix's Mastery : « For each card exiled this way, copy it, and you may cast the copy ».
  { id: "exiler-et-copier", example: "Exile target instant or sorcery card from a graveyard and copy it. You may cast the copy without paying its mana cost.", from: /^(exile .+? card .*?graveyard|choose an? .+? card from among them) and copy (it|them)(\.?)$/i, to: "$1. Copy $2$3" },
  { id: "copier-puis-lancer", example: "Exile target nonland card from your graveyard. Copy it, then you may cast the copy without paying its mana cost.", from: /^(?:for each card exiled this way, )?copy (?:it|that card),? (?:then|and) you may cast the copy\b/i, to: "Copy it. You may cast the copy" },
  // Selvala, Explorer Returned : « For each nonland card revealed this way, add {G} and you gain 1 life » = un mana et un gain de vie par carte.
  { id: "pour-chaque-ajouter-et-gagner", example: "For each nonland card revealed this way, add {G} and you gain 1 life.", from: /^for each ([^,.]+? revealed this way), add (\{[WUBRGC]\}) and you gain (\d+) life(\.?)$/i, to: "Add $2 for each $1. You gain $3 life for each $1$4" },
  // Spelltwine : « Exile target … card from your graveyard and target … card from an opponent's graveyard. » = deux exils.
  { id: "exiler-deux-cimetieres", example: "Exile target instant or sorcery card from your graveyard and target instant or sorcery card from an opponent's graveyard.", from: /^exile (target [^,.]+? card from your graveyard) and (target [^,.]+? card from an opponent's graveyard)(\.?)$/i, to: "Exile $1. Exile $2$3" },
  // Chorus of Might : la durée en tête, un bonus par objet compté puis un mot-clé = deux phrases sur la même cible.
  { id: "jusqu-a-la-fin-du-tour-bonus-par", example: "Until end of turn, target creature gets +1/+1 for each creature you control and gains trample.", from: /^Until end of turn, (target creature) gets (\+\d+\/\+\d+) for each ([^,.]+?) and gains (trample|reach|flying|vigilance|haste|lifelink|deathtouch|menace)\.?$/i, to: "$1 gets $2 until end of turn for each $3. It gains $4 until end of turn." },
  // Pay Tribute to Me : « …, each opponent sacrifices another creature of their choice » (après un premier sacrifice) = un sacrifice de plus.
  { id: "sacrifie-un-autre-de-son-choix", example: "If you control six or more lands, each opponent sacrifices another creature of their choice.", from: /\b(each (?:opponent|player) sacrifices) another (creature|land|permanent) of their choice(\.?)$/i, to: "$1 a $2 of their choice$3" },
  // Scrap Trawler : « return to your hand target artifact card in your graveyard with lesser mana value » = « return target … card with lesser mana value from your graveyard to your hand ».
  { id: "main-cible-du-cimetiere", example: "Return to your hand target artifact card in your graveyard with lesser mana value.", from: /^return to your hand (target [^.,]+? card) in your graveyard( with lesser mana value)?(\.?)$/i, to: "Return $1$2 from your graveyard to your hand$3" },
  // Agadeem's Awakening : « Return from your graveyard to the battlefield any number of target creature cards … » = « Return any number of target creature cards … from your graveyard to the battlefield ».
  { id: "du-cimetiere-au-champ-cibles", example: "Return from your graveyard to the battlefield any number of target creature cards that each have a different mana value X or less.", from: /^return from your graveyard to the (battlefield) ((?:any number of|up to \w+|\w+) target [^.]+?)(\.?)$/i, to: "Return $2 from your graveyard to the $1$3" },
  // Squirming Emergence : « Return to the battlefield target nonland permanent card in your graveyard with mana value … » = « Return target … card with mana value … from your graveyard to the battlefield ».
  { id: "champ-cible-du-cimetiere", example: "Return to the battlefield target nonland permanent card in your graveyard with mana value less than or equal to the number of permanent cards in your graveyard.", from: /^(?:Fathomless descent — )?return to the battlefield (target [^.,]+? card) in your graveyard( with [^.,]+?)?(\.?)$/i, to: "Return $1$2 from your graveyard to the battlefield$3" },
  // Blood Money : « For each nontoken creature destroyed this way, you create a tapped Treasure token. » = « Create a tapped Treasure token for each … ».
  // Kaya, Orzhov Usurper : « You gain 2 life if at least one creature card was exiled this way » = « If a creature card was exiled this way, you gain 2 life ».
  { id: "si-au-moins-une-carte-ainsi", example: "You gain 2 life if at least one creature card was exiled this way.", from: /^(.+?) if at least one (.+? (?:was|were|is|are) (?:exiled|destroyed|sacrificed|discarded|milled)(?: from (?:their|your|its owner's) (?:hand|graveyard|library))? this way)\.?$/i, to: "If one or more $2, $1" },
  // Temur Battle Rage : « That creature also gains trample until end of turn if you control … » = « If you control …, that creature gains trample until end of turn ».
  { id: "gagne-aussi-si-tu-controles", example: "Target creature gains double strike until end of turn. That creature also gains trample until end of turn if you control a creature with power 4 or greater.", from: /^(?:[A-Z][a-z]+ — )?((?:that creature|it) (?:also )?(?:gains|gets) [^,.;"]+? until end of turn) (if you control [^,.;"]+?)(\.?)$/i, to: "$2, $1$3" },
  // Blitzball Stadium : « Until end of turn, target creature gains "…" and it can't be blocked this turn. » = deux phrases sur la même cible.
  { id: "gagne-capacite-et-imblocable", example: "Until end of turn, target creature gains \"Whenever this creature deals combat damage to a player, draw a card\" and it can't be blocked this turn.", from: /^(until end of turn, target [^"]+? gains "[^"]+")(?:,)? and (?:it|that creature) (can't be blocked this turn)(\.?)$/i, to: "$1. It $2$3" },
  // Soul-Shackled Zombie : « If at least one creature card was exiled this way, each opponent loses 2 life … » = « If a creature card was exiled this way, … ».
  { id: "si-au-moins-une-carte-ainsi-en-tete", example: "If at least one creature card was exiled this way, each opponent loses 2 life and you gain 2 life.", from: /^If at least one (.+? (?:was|were|is|are) (?:exiled|destroyed|sacrificed|discarded)(?: from (?:their|your|its owner's) (?:hand|graveyard|library))? this way), (.+)$/i, to: "If one or more $1, $2" },
  // Forget : « … draws as many cards as they discarded this way » = « … draws a card for each card discarded this way ».
  { id: "autant-de-cartes-que-defaussees", example: "Target player discards two cards, then draws as many cards as they discarded this way.", from: /^((?:[^.]*?,? then )?)(draws?) as many cards as (?:they|you) discarded this way(\.?)$/i, to: "$1$2 cards equal to the number of cards discarded this way$3" },
  // Rite of Ascension : « create a tapped and attacking 2/1 … token with haste » = « create a 2/1 … token with haste that's tapped and attacking ».
  { id: "jeton-engage-attaquant-en-tete", example: "Create a tapped and attacking 2/1 red Klingon Warrior creature token with haste.", from: /^(create) an? tapped and attacking ([^".]+? creature token(?: with [a-z, ]+)?)(\.?)$/i, to: "$1 a $2 that's tapped and attacking$3" },
  // Ezuri's Predation : « For each creature your opponents control, create a 4/4 … token. » = « Create a 4/4 … token for each creature your opponents control. »
  { id: "pour-chaque-permanent-creer", example: "For each creature your opponents control, create a 4/4 green Phyrexian Beast creature token.", from: /^For each ((?:[a-z-]+ )*(?:creature|permanent|land|artifact|enchantment)s? (?:your opponents|an opponent|you) controls?), (?:you )?create (.+?)(\.?)$/i, to: "create $2 for each $1$3" },
  { id: "pour-chaque-creer", example: "For each nontoken creature destroyed this way, you create a tapped Treasure token.", from: /^For each ((?:[a-z-]+ )*(?:creature|permanent|card)s? \w+ this way), (?:you )?create (.+?)(\.?)$/i, to: "create $2 for each $1$3" },
  // Bladecoil Serpent : « for each {U}{U} spent to cast it, draw a card » = « draw a card for each {U}{U} spent to cast it » (mana dépensé : 107.4).
  { id: "pour-chaque-mana-depense", example: "for each {U}{U} spent to cast it, draw a card.", from: /^for each ((?:\{[WUBRG]\})+|\{S\}|colors? of mana|mana) spent to cast (it|~|this (?:spell|creature)), (.+?)(\.?)$/i, to: "$3 for each $1 spent to cast $2$4" },
  // Distant Melody : « Choose a creature type. Draw a card for each permanent you control of that type. » : le type choisi en lançant le sort.
  { id: "de-ce-type-choisi", example: "Draw a card for each permanent you control of that type.", from: /\b(you control|you own) of that type\b/gi, to: "$1 of the chosen type" },
  // Sly Instigator : « Until your next turn, target creature an opponent controls can't be blocked. » : la durée en tête, sur des objets ciblés (611.2a).
  // Mass Diminish : « Until your next turn, creatures target player controls have base power and toughness 1/1. » ; Will Kenrith : « Until your next turn, up to two target creatures each have … ».
  { id: "jusqu-a-ton-prochain-tour-en-tete", example: "Until your next turn, target creature an opponent controls can't be blocked.", from: /^until your next turn, ((?!whenever\b)[^,]*\btarget\b[^,]+?)(\.?)$/i, to: "$1 until your next turn$2" },
  // 701.10d : doubler le total de points de vie d'un joueur, c'est lui en faire gagner autant qu'il en a (Live Long and Prosper, Enduring Angel, Beacon of Immortality).
  { id: "doubler-ses-pv", example: "Double your life total.", from: /^double your life total(\.?)$/i, to: "You gain life equal to your life total$1" },
  { id: "doubler-pv-cible", example: "Double target player's life total.", from: /^double target player's life total(\.?)$/i, to: "Target player gains life equal to their life total$1" },
  // Massacre Girl : « each creature other than Massacre Girl gets -1/-1 until end of turn » = « each other creature » (la source exclue).
  { id: "chaque-autre-que-soi", example: "Each creature other than this creature gets -1/-1 until end of turn.", from: /\beach (creature|permanent) other than (?:~|this creature)(?= )/gi, to: "each other $1" },
  // Priest of Forgotten Gods : « You add {B}{B} and draw a card. » (« You » en trop dans l'Oracle) = « Add {B}{B} and draw a card. »
  { id: "you-add-mana", example: "You add {B}{B} and draw a card.", from: /^You add (?=\{)/, to: "Add " },
  // Disa the Restless : le jeton Tarmogoyf (*/1+* vert Lhurgoyf ; sa force et son endurance sont définies partout par sa capacité, 604.3 : la base 0/1 n'est jamais vue).
  { id: "jeton-tarmogoyf", example: "Create a Tarmogoyf token.", from: /\bcreate a Tarmogoyf token\b/i, to: "create a 0/1 green Lhurgoyf creature token named Tarmogoyf with \"This creature's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1.\"" },
  // Ginger, Queen of Sweets : le jeton Gingerbrute, défini en toutes lettres (1/1 incolore Food Golem, célérité, ne peut être bloqué que par des créatures avec célérité, Food).
  { id: "jeton-gingerbrute", example: "Create a Gingerbrute token.", from: /\bcreate a Gingerbrute token\b/i, to: "create a 1/1 colorless Food Golem artifact creature token named Gingerbrute with haste and \"{1}: This creature can't be blocked this turn except by creatures with haste\" and \"{2}, {T}, Sacrifice this creature: You gain 3 life.\"" },
  // Alharu, Solemn Ritualist : « put a +1/+1 counter on each of up to two other target creatures » = « … on up to two other target creatures » (un marqueur sur chaque cible).
  { id: "chacune-de-jusqu-a-cibles", example: "Put a +1/+1 counter on each of up to two other target creatures.", from: /\bon each of (up to \w+ (?:other )?target )/gi, to: "on $1" },
  { id: "un-ou-deux", example: "Tap one or two target creatures.", from: /\bone or two\b/gi, to: "up to two" },
  { id: "ce-montant", example: "Whenever a source you control deals noncombat damage to an opponent, this creature deals that amount of damage to target creature that player controls.", from: /\bthat amount of damage\b/gi, to: "that much damage" },
  { id: "cette-carte", example: "When enchanted creature dies, return that card to its owner's hand.", from: /\bthat card\b/gi, to: "it" },
  { id: "ces-cartes", example: "Exile the top two cards of your library. You may play those cards this turn.", from: /\bthose cards\b/gi, to: "them" },
  { id: "cette-creature", example: "Put a +1/+1 counter on target creature you control. Then that creature fights target creature you don't control.", from: /\bthat creature\b/gi, to: "it" },
  {
    id: "jusqu-a-une-cible-autre-que-soi",
    example: "Exile up to one target nonland permanent other than this creature.",
    from: /\bup to one target ([a-z -]+?) other than ~/gi,
    to: "up to one other target $1",
  },
  { id: "cible-autre-que-soi", example: "Whenever a land you control enters, you may exile target nonland permanent other than this creature.", from: /\btarget ([a-z -]+?) other than ~/gi, to: "another target $1" },
  { id: "sacrifier-autre-que-soi", example: "Sacrifice a creature other than ~.", from: /\b(sacrifice) an? ([a-z ]+) other than ~/gi, to: "$1 another $2" },
  { id: "tous-sauf-soi", example: "Destroy all creatures except for ~.", from: /\b(destroy|exile|return|tap) all (creatures) (?:except for|other than) ~/gi, to: "$1 all other $2" },
  { id: "chacun-de-vos-adversaires", example: "Destroy all Dalek creatures and each of your opponents loses life equal to the total power of Daleks that died this turn.", from: /\beach of your opponents\b/gi, to: "each opponent" },
  // Le déclencheur « one or more Pirates … deal damage to your opponents » se déclenche une fois par adversaire blessé (603.2c) : « for each opponent dealt damage » vaut donc 1 par capacité.
  { id: "pour-chaque-adversaire-blesse", example: "Whenever one or more Pirates you control deal damage to your opponents, you create a Treasure token for each opponent dealt damage.", from: / for each opponent dealt damage\b/gi, to: "" },
  { id: "vous-creez", example: "That player faces a villainous choice — They lose 4 life, or you create a token that's a copy of that card.", from: /^you create\b/i, to: "create" },
  { id: "vous-retournez", example: "Each opponent sacrifices a creature of their choice and you return up to one target creature card from your graveyard to your hand.", from: /(^|\band )you return\b/gi, to: "$1return" },
  // Legolas's Quick Reflexes : « Untap target creature. Until end of turn, it gains reach, hexproof, and "…" » = « It gains … until end of turn » (le pronom reprend la cible précédente).
  { id: "jusqua-la-fin-il-gagne", example: "Untap target creature. Until end of turn, it gains reach, hexproof, and \"Whenever this creature becomes tapped, it deals damage equal to its power to up to one target creature.\"", from: /^until end of turn, (it|that creature|they|those creatures) (gains?) (.+?)(\.?)$/i, to: "$1 $2 $3 until end of turn$4" },
  { id: "vous-regardez", example: "Target creature gets +2/+0 until end of turn and you scry 1.", from: /(^|\band )you scry\b/gi, to: "$1scry" },
  { id: "vous-pouvez-jusqu-a-un", example: "If you cast this spell during your main phase, you may exile up to one other target artifact or enchantment.", from: /(^|, )you may (destroy|exile|tap|untap|return) up to one\b/gi, to: "$1$2 up to one" },
  { id: "pour-chaque-adversaire-creez", example: "For each opponent, you create a 1/1 white Human Soldier creature token.", from: /^for each opponent, (?:you )?create (a|an|one) ([^.,"]+? token(?: with "[^"]*")?)(\.?)$/i, to: "create $1 $2 for each opponent you have$3" },
  { id: "jeton-engage-attaquant", example: "Whenever this creature attacks, create a tapped and attacking 1/1 red Warrior creature token.", from: /\bcreate (a|an|one) tapped and attacking ([^.,"]+? token)\b/gi, to: "create $1 $2 that's tapped and attacking" },
  { id: "jetons-engages-attaquants", example: "Create two tapped and attacking 1/1 red Goblin creature tokens.", from: /\bcreate (two|three|four|five|x|\d+) tapped and attacking ([^.,"]+? tokens)\b/gi, to: "create $1 $2 that are tapped and attacking" },
  // Jace's Ruse : « Return up to two target creatures to their owner's hand. » (Oracle au singulier quand un seul joueur possède tout) = « owners' hands ».
  { id: "main-de-leur-proprietaire", example: "Return up to two target creatures to their owner's hand.", from: /\bto their owner's hand\b/gi, to: "to their owners' hands" },
  // Dawn's Truce : « If the gift was promised, permanents you control also gain indestructible until end of turn. » : « also » ne change pas la lecture.
  { id: "aussi-gagnent", example: "If the gift was promised, permanents you control also gain indestructible until end of turn.", from: /\b(permanents|creatures) you control also (gain|have)\b/gi, to: "$1 you control $2" },
  // Blessing of Belzenlok : « If it's legendary, it also gains lifelink » ; « that creature also gets +2/+2 » : « also » ne change pas la lecture.
  { id: "aussi-lui", example: "Target creature gets +1/+1 until end of turn. If it's legendary, it also gains lifelink until end of turn.", from: /\b(that creature|it|those creatures|they) also (?=gets? |gains? )/gi, to: "$1 " },
  // Maester Seymour : « put a number of +1/+1 counters equal to ~'s power on another target creature you control » = « put X +1/+1 counters on …, where X is ~'s power ».
  { id: "un-nombre-de-marqueurs-egal", example: "Put a number of +1/+1 counters equal to ~'s power on another target creature you control.", from: /^put a number of (\+1\/\+1|-1\/-1|[a-z]+) counters equal to (.+?) on (.+?)(\.?)$/i, to: "Put X $1 counters on $3, where X is $2$4" },
  // Scourge of Fleets : « with toughness X or less …, where X is the number of Islands you control » = seuil variable du filtre (`threshold`).
  {
    id: "seuil-x-ou-moins-ou-x-est",
    example: "Return each creature your opponents control with toughness X or less to its owner's hand, where X is the number of Islands you control.",
    from: /^((?:(?!\bX\b).)*?\bwith (?:mana value|power|toughness)) X or (less|greater)((?:(?!\bX\b).)*?), where X is ((?:(?!\bX\b).)+?)(\.?)$/i,
    to: "$1 $2 than or equal to $4$3$5",
  },
  { id: "melanger", example: "{2}, {T}: Shuffle your library.", from: /\bshuffle your library\b/gi, to: "shuffle" },
  // Soul's Grace : « equal to target creature's power » = choisir la cible, puis lire sa force.
  { id: "gain-valeur-de-la-cible", example: "You gain life equal to target creature's power.", from: /^You gain life equal to (target creature)'s (power|toughness|mana value)\.?$/i, to: "Choose $1. You gain life equal to that creature's $2." },
  { id: "faire-combattre-la-source", example: "When this creature enters, you may have this creature fight another target creature.", from: /^((?:you may )?)have (?:this creature|~) fight (another target .+)$/i, to: "$1~ fights $2" },
  // Sozin's Comet, Fire Nation Palace : « gains firebending N » = la capacité déclenchée que ce mot-clé représente (702.189a).
  ...["un", "deux", "trois", "quatre", "cinq"].map((mot, i) => ({ mot, n: i + 1 })).map(({ mot, n }): Synonym => ({ id: `firebending-donne-${mot}`, example: `Target creature gains firebending ${n} until end of turn.`, from: new RegExp(`\\bgains? firebending ${n} until end of turn\\b`, "g"), to: `gains "Whenever this creature attacks, add ${"{R}".repeat(n)}. This mana lasts until end of combat." until end of turn` })),
  // Leonardo's Technique : « one or two target creature cards each with mana value 3 or less » = « … cards with mana value 3 or less ».
  { id: "cartes-chacune-de-valeur", example: "Return two target creature cards each with mana value 3 or less from your graveyard to the battlefield.", from: /\b(target (?:[a-z]+ )?cards) each (with mana value \d+ or (?:less|greater))\b/gi, to: "$1 $2" },
  // Activées « activate only … » : tours de phrase isolés, ramenés à des phrases déjà lues.
  { id: "soi-et-une-autre-cible-en-main", example: "Return ~ and another target creature to their owners' hands.", from: /^return ~ and another target ([^,.]+?) to their owners?'s? hands?\.?$/i, to: "Return ~ to its owner's hand. Return another target $1 to its owner's hand." },
  { id: "encore-un-terrain-du-type", example: "~ becomes a 3/3 Elemental creature until end of turn. It's still a Cave land.", from: /^it's still an? (?:Cave|Desert|Gate|Locus|Lair|Sphere|Town) land\.?$/i, to: "It's still a land." },
  { id: "prendre-l-initiative-et", example: "You take the initiative, gain 3 life, draw a card, and create a Treasure token.", from: /^you take the initiative, gain (\d+) life, draw a card, and create ([^,.]+)\.?$/i, to: "You take the initiative. You gain $1 life. Draw a card. Create $2." },
  { id: "autre-que-la-creature-engagee", example: "Target creature other than the creature tapped this way gets +2/+1 until end of turn.", from: /\bother than the creature tapped this way\b/i, to: "other than enchanted creature" },
  { id: "force-et-endurance-de-base-deviennent", example: "~'s base power and toughness become 7/9.", from: /^~'s base power and toughness become (\d+\/\d+)( until end of turn)?\.?$/i, to: "~ has base power and toughness $1$2." },
  // Shadrix Silverquill : « Target player puts a +1/+1 counter on each creature they control. »
  { id: "joueur-cible-marqueur-sur-les-siennes", example: "Target player puts a +1/+1 counter on each creature they control.", from: /^target player puts (an? \S+ counter) on each creature they control\.?$/i, to: "Put $1 on each creature target player controls." },
];

/** Les lignes qui remplacent `line` (une seule si aucun synonyme ne s'applique). */
export function rewriteLine(line: string): string[] {
  for (const s of LINE_SYNONYMS) {
    if (s.from.test(line)) return line.replace(s.from, s.to).split("\n");
  }
  return [line];
}

/** Les lignes d'un synonyme `force`, ou `null` : la lecture d'origine perdait la fin de la ligne sans la signaler. */
export function rewriteLineForced(line: string): string[] | null {
  const s = LINE_SYNONYMS.find((x) => x.force && x.from.test(line));
  return s ? line.replace(s.from, s.to).split("\n").filter(Boolean) : null;
}

/** La phrase réécrite, ou `null` si aucun synonyme ne s'applique. */
export function rewriteSentence(sentence: string): string | null {
  let out = sentence;
  for (const s of SENTENCE_SYNONYMS) out = out.replace(s.from, s.to);
  return out === sentence ? null : out;
}
