// Classement des cartes non « full » par morceau manquant (ce qui bloque encore chaque phrase), trié par gain.
//
//   npx tsx scripts/outils/morceaux/classer.mts                    # préconstruits, cinq grosses familles
//   npx tsx scripts/outils/morceaux/classer.mts --bulk             # cartes Commander du bulk Scryfall (oracle-cache.mts)
//   npx tsx scripts/outils/morceaux/classer.mts --familles quantite-x,tuteur --json /tmp/morceaux.json --exemples 5
//
// Méthode (outillage seulement, rien n'est changé dans le moteur) :
// 1. Chaque carte non « full » donne ses phrases non lues (`cardSupport(...).unknown`), rangées par `classifyGap`.
// 2. Phrase à quantité (« for each Q », « equal to Q », « where X is Q », « the number of Q ») : test par substitution.
//    Q est remplacé par une quantité que le moteur lit à coup sûr (« creature you control ») ; si la phrase devient lue,
//    la quantité est le seul morceau manquant (rangée par genre de quantité, `GENRES_Q`). Sinon la phrase est rangée
//    par les règles `MORCEAUX` (structure autour de la quantité), et Q compte en plus si aucun lecteur de quantité ne le lit.
// 3. Autres phrases des familles visées : première règle de `MORCEAUX` qui correspond (règles par famille, dans l'ordre).
// 4. Phrases des autres familles : morceau « hors familles » (elles bloquent aussi la carte).
// Gain d'un morceau = cartes dont c'est le seul morceau manquant (« seul ») ; « part » = somme de 1 / (morceaux de la carte),
// pour classer les morceaux qui partagent leurs cartes ; « touchées » = toutes les cartes concernées.
// Brique « quantité » unique : cartes dont tous les morceaux sont des quantités (« pour chaque », « égal à », « X, où X est »),
// et parmi elles celles dont chaque quantité est déjà lue par un autre lecteur (`countOf`, `quantityOf`, `parseXValue`, `parseCount`).
import { readFileSync, writeFileSync } from "node:fs";

const root = process.env.ROOT ?? process.cwd();
const { cardSupport } = await import(root + "/packages/core/src/effects.ts");
const { countOf, quantityOf } = await import(root + "/packages/core/src/effects-variable.ts");
const { parseCount, parseXValue } = await import(root + "/packages/core/src/statics.ts");
const { classifyGap } = await import(root + "/packages/core/src/deck/prompt.ts");

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const FAMILLES = new Set((opt("--familles") ?? "quantite-pour-chaque,quantite-egal-a,retour-cimetiere,modif-cout,dessus-bibliotheque").split(","));
const QUANTITES = new Set(["quantite-pour-chaque", "quantite-egal-a", "quantite-x"]);
const NB_EXEMPLES = Number(opt("--exemples") ?? 4);

interface Carte {
  name: string;
  typeLine: string;
  oracleText: string;
  faces?: { name: string; typeLine: string; oracleText: string }[];
}

/** Cartes étudiées : préconstruits de l'appli, ou cartes Commander du bulk Scryfall (`--bulk`). */
async function cartes(): Promise<Carte[]> {
  if (!args.includes("--bulk")) {
    const j = JSON.parse(readFileSync(root + "/packages/app/src/renderer/src/data/precon-oracle.json", "utf8"));
    return Object.entries<{ t: string; o?: string }>(j.cards).map(([name, c]) => ({ name, typeLine: c.t, oracleText: c.o ?? "" }));
  }
  const { oracleCards } = await import(root + "/scripts/photo-moteur/oracle-cache.mts");
  const out: Carte[] = [];
  for (const l of readFileSync(await oracleCards(), "utf8").split("\n")) {
    if (!l) continue;
    const r = JSON.parse(l);
    if (r.legalities?.commander !== "legal" || ["token", "art_series", "emblem"].includes(r.layout)) continue;
    const faces = (r.card_faces ?? []).filter((f: any) => f.oracle_text !== undefined).map((f: any) => ({ name: f.name, typeLine: f.type_line ?? r.type_line, oracleText: f.oracle_text ?? "" }));
    out.push({ name: r.name, typeLine: r.type_line ?? faces[0]?.typeLine ?? "", oracleText: r.oracle_text ?? faces.map((f: any) => f.oracleText).join("\n//\n"), ...(faces.length > 1 ? { faces } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Quantités : test par substitution

/** Mot qui introduit une quantité, et quantité de remplacement que le moteur lit à coup sûr. */
const INTRO_Q: { re: RegExp; forme: "pourChaque" | "egalA" | "x" | "nombre"; rempl: string }[] = [
  { re: /\bfor each /gi, forme: "pourChaque", rempl: "creature you control" },
  { re: /\bwhere X is /gi, forme: "x", rempl: "the number of creatures you control" },
  { re: /\bequal to /gi, forme: "egalA", rempl: "the number of creatures you control" },
  { re: /\bthe number of /gi, forme: "nombre", rempl: "creatures you control" },
];

const estFull = (c: Carte, texte: string) => cardSupport({ name: c.name, typeLine: c.typeLine, oracleText: texte } as any).level === "full";

interface Quantite {
  forme: (typeof INTRO_Q)[number]["forme"];
  q: string;
}

/** Quantité seule en cause : la plus courte Q (sans passer la fin de la phrase) dont le remplacement rend la phrase lue. */
function quantiteSeule(c: Carte, ligne: string): Quantite | null {
  for (const { re, forme, rempl } of INTRO_Q) {
    for (const m of ligne.matchAll(re)) {
      const debut = m.index! + m[0].length;
      const reste = ligne.slice(debut);
      for (let fin = 1; fin <= reste.length; fin++) {
        if (fin < reste.length && !/[\s,.;:"]/.test(reste[fin]!)) continue;
        const q = reste.slice(0, fin);
        if (/[.;:]\s|^[,.]/.test(q)) break;
        if (estFull(c, ligne.slice(0, debut) + rempl + reste.slice(fin))) return { forme, q: q.replace(/[.,;"]+$/, "") };
      }
    }
  }
  return null;
}

/** Quantités présentes dans la phrase (Q jusqu'à la ponctuation ou une préposition de fin), pour le test des lecteurs. */
function quantites(ligne: string): Quantite[] {
  const out: Quantite[] = [];
  for (const { re, forme } of INTRO_Q) {
    if (forme === "nombre") continue;
    for (const m of ligne.matchAll(re)) {
      const q = ligne.slice(m.index! + m[0].length).split(/[.,;:"]|\b(?:until end of turn|to (?:any|each|target|you|defending|that|it|him|her|its|this|the)\b|on (?:it|~|this|each|target|up)\b|among\b|from\b|without\b|rather than\b|for as long\b|unless\b|as this ability\b)/)[0]!.trim();
      // « for each player, … » : distributif (une action par joueur), pas une quantité.
      if (q && !(forme === "pourChaque" && /^(?:opponent|player)s?$/i.test(q))) out.push({ forme, q });
    }
  }
  return out;
}

/** Formes équivalentes d'une quantité : « for each Q » ↔ « the number of Q ». */
function formes(x: Quantite): { pourChaque: string; nombre: string } {
  const sansNombre = x.q.replace(/^the number of /i, "");
  return { pourChaque: sansNombre, nombre: /^the /i.test(x.q) ? x.q : `the number of ${sansNombre}` };
}

/** Quels lecteurs de quantité lisent Q (chacun dans sa forme) ? */
function lecteursQ(x: Quantite): string[] {
  const f = formes(x);
  const lu: string[] = [];
  const essai = (nom: string, fn: () => unknown) => {
    try {
      if (fn()) lu.push(nom);
    } catch {
      /* lecture impossible : non lue */
    }
  };
  essai("countOf", () => countOf(f.pourChaque));
  essai("quantityOf", () => quantityOf(f.nombre, -1) ?? quantityOf(f.nombre, 0));
  essai("parseXValue", () => parseXValue(f.nombre));
  essai("parseCount", () => parseCount(f.pourChaque));
  return lu;
}

/** Lecteur « naturel » de la forme : celui que la phrase utilise. */
const LECTEUR_DE: Record<Quantite["forme"], string[]> = {
  pourChaque: ["countOf"],
  egalA: ["quantityOf"],
  x: ["parseXValue", "quantityOf"],
  nombre: ["quantityOf", "parseXValue"],
};

/** Genre d'une quantité non lue (pour regrouper les morceaux « quantité seule »). */
const GENRES_Q: [string, string, RegExp][] = [
  ["q-this-way", "quantité : objets ou valeurs de l'effet (« … this way »)", /this way/i],
  ["q-de", "quantité : résultat d'un dé (« that result », « the other result »)", /\bresult\b/i],
  ["q-objet", "quantité : valeur d'un objet désigné (« that card's mana value », « its base power », « the sacrificed permanent »)", /(?:'s|\bits|\btheir) (?:base )?(?:power|toughness|mana value)|\b(?:power|toughness|mana value) (?:of|among) (?:the|that)\b|total mana value/i],
  ["q-joueurs", "quantité : joueurs comptés ou décompte chez un autre joueur (« opponent who … », « that player controls »)", /\b(?:opponents?|players?) who\b|\bthat player\b|\btarget player\b|\bthey control\b|\btheir hand\b|\bthose opponents\b|\bchosen player\b|\battacking them\b|\bits controller\b/i],
  ["q-historique", "quantité : historique du tour ou de la partie (« this turn », « this game »)", /this (?:turn|game)|\bhas attacked\b|\bmutated\b/i],
  ["q-mana", "quantité : mana dépensé ou non dépensé (« {S} spent », « unspent mana »)", /\bmana\b|\{S\}/i],
  ["q-couleurs", "quantité : couleurs d'un sort ou d'une carte (« of its colors »)", /\bcolors?\b/i],
  ["q-calcul", "quantité : calcul (« plus », « minus », « the difference », « whichever is greater »)", /\bplus\b|\bminus\b|difference|whichever|\btotal\b/i],
  ["q-filtre", "quantité : filtre de permanents ou de cartes non lu (« artifact and/or enchantment », « Crabs, Oozes, and/or Horrors »)", /./],
];

// ---------------------------------------------------------------------------------------------
// Règles de morceaux (première qui correspond, parmi celles de la famille de la phrase ; « * » = toutes)

const Q = ["quantite-pour-chaque", "quantite-egal-a", "quantite-x"];
const MORCEAUX: { id: string; label: string; familles: string[] | "*"; re: RegExp }[] = [
  // Commun
  { id: "aleatoire", label: "choix « at random » (carte, joueur ou adversaire au hasard)", familles: "*", re: /\bat random\b/i },
  { id: "choix-autre-joueur", label: "choix fait par un autre joueur (« an opponent chooses », « of an opponent's choice », votes)", familles: "*", re: /opponent's choice|(?:that player|each opponent|an opponent|each player) chooses|\bvotes?\b|guesses/i },
  // Coûts
  { id: "cout-gratuit-seuil", label: "lancer gratuitement sous un seuil de valeur de mana (« with mana value X or less », « lesser mana value », « total mana value N or less »)", familles: ["modif-cout"], re: /(?:mana value (?:X|\d+) or less|less than or equal to|lesser mana value|equal or lesser|total mana value|mana value is odd|mana value of \d+ or less)/i },
  { id: "cout-gratuit-n", label: "lancer gratuitement « any number of spells » ou plusieurs cartes exilées", familles: ["modif-cout"], re: /any number of (?:spells|cards|the copies)|play (?:them|cards this way) without paying/i },
  { id: "cout-gratuit-copie", label: "lancer gratuitement une copie (« cast the copy », « copy each card exiled »)", familles: ["modif-cout"], re: /\bcop(?:y|ies)\b[^.]*without paying|cast the cop/i },
  { id: "cout-gratuit-exil", label: "lancer gratuitement une carte exilée, révélée ou d'un autre cimetière (« you may cast it / the exiled card without paying »)", familles: ["modif-cout"], re: /without paying/i },
  { id: "cout-par-cible", label: "coût selon le nombre de cibles (« for each target beyond the first »)", familles: ["modif-cout"], re: /beyond the first/i },
  { id: "cout-cible", label: "réduction ou hausse selon la cible du sort ou de la capacité (« spells that target a creature », « if it targets »)", familles: ["modif-cout"], re: /\btargets?\b/i },
  { id: "cout-activees", label: "coût des capacités activées (équiper, cyclage, boast, capacités d'un type de permanent ou du cimetière)", familles: ["modif-cout"], re: /abilit(?:y|ies)[^.]*cost|costs you pay/i },
  { id: "cout-commandant", label: "coût lié au commandant ou à la zone de commandement (eminence, « for each time it's been cast »)", familles: ["modif-cout"], re: /command zone|your commander/i },
  { id: "cout-prochain", label: "réduction du prochain ou du premier sort (« the next spell you cast this turn », « the first … each turn »)", familles: ["modif-cout"], re: /\b(?:next|first)\b[^.]*\bcosts?\b|\bthis turn cost/i },
  { id: "cout-adversaires", label: "hausse de coût pour les adversaires (« spells your opponents cast cost {1} more »)", familles: ["modif-cout"], re: /opponents (?:cast|activate)[^.]*more/i },
  { id: "cout-filtre", label: "réduction filtrée non lue (face cachée, « with power 4 or greater », condition « if … »)", familles: ["modif-cout"], re: /cost/i },
  // Cimetière
  { id: "gy-ce-tour", label: "cimetière : cartes mises au cimetière ce tour (« put there from the battlefield this turn », « left your graveyard this turn »)", familles: ["retour-cimetiere", ...Q], re: /put there from (?:the battlefield|their library) this turn|put into (?:a|your) graveyards? from the battlefield this turn|(?:left|leaves) your graveyard this turn|graveyard[^.]*this turn/i },
  { id: "gy-this-way", label: "cimetière : cartes de l'effet (« put into a graveyard this way », « revealed this way … into your graveyard »)", familles: ["retour-cimetiere"], re: /this way|the rest into|those cards|that (?:card|pile) into your graveyard|chosen cards/i },
  { id: "gy-soi", label: "cimetière : capacité de la carte depuis le cimetière (« return this card from your graveyard », « if ~ is in your graveyard »)", familles: ["retour-cimetiere"], re: /(?:this card|~|it)(?: is)? (?:in|from) your graveyard|return it to your hand|exile ~ from your graveyard/i },
  { id: "gy-mot-cle", label: "cimetière : mot-clé ou capacité donnés aux cartes du cimetière (unearth, retrace, flashback, « play lands from your graveyard », capacités activées)", familles: ["retour-cimetiere"], re: /\b(?:unearth|retrace|flashback|escape)\b|play [\w ]+ from your graveyard|abilities of (?:all )?[\w ]*cards? in your graveyard/i },
  { id: "gy-main-ou-cimetiere", label: "cimetière : « from your hand or graveyard », « library and/or graveyard »", familles: ["retour-cimetiere"], re: /hand (?:or|and\/or) graveyard|library and\/or graveyard|graveyard and\/or hand/i },
  { id: "gy-autre-joueur", label: "cimetière d'un autre joueur ou de tous (« from graveyards », « target player's graveyard », « each player returns … their graveyard »)", familles: ["retour-cimetiere"], re: /graveyards\b|\b(?:a|an opponent's|that player's|target player's|defending player's|its owner's|their owner's|each opponent's|each|their|a single|target opponent's|that creature's owner's) graveyard|owners' graveyards/i },
  { id: "gy-condition", label: "cimetière : condition ou déclencheur sur le cimetière (« N or more cards in your graveyard », « entered from a graveyard »)", familles: ["retour-cimetiere"], re: /cards? in your graveyard|from a graveyard|in a graveyard|cast from a graveyard/i },
  { id: "gy-cibles-multiples", label: "cimetière : cibles multiples de types différents, filtre non lu (« target X card and up to one target Y card »)", familles: ["retour-cimetiere"], re: /graveyard/i },
  // Dessus de la bibliothèque
  { id: "lib-tete-seule", label: "bibliothèque : phrase de tête seule, la suite non lue est dans une autre phrase (« Reveal the top four cards of your library. »)", familles: ["dessus-bibliotheque"], re: /^(?:[−+]?\d+: |[^—]{0,30} — )?(?:look at|reveal|exile) the top (?:\w+ )?cards? of (?:your|their) library\.?$|^(?:put the rest|exile that card and put the rest)|^flashback/i },
  { id: "lib-autre-joueur", label: "bibliothèque d'un autre joueur ou de chacun (« each opponent's library », « target opponent exiles cards from the top »)", familles: ["dessus-bibliotheque"], re: /(?:each opponent's|each player's|target opponent's|their owners') librar|top card of each|target (?:opponent|player) (?:exiles|reveals|mills)|have target player mill|you and target opponent/i },
  { id: "lib-jusqu-a", label: "bibliothèque : « reveal cards until … » (X cartes, type partagé, carte d'un type choisi)", familles: ["dessus-bibliotheque"], re: /until (?:you|they) (?:reveal|exile)/i },
  { id: "lib-meule-reprise", label: "bibliothèque : meule puis reprise (« mill N … you may put … from among them », « then return … from your graveyard »)", familles: ["dessus-bibliotheque"], re: /\bmill/i },
  { id: "lib-face-cachee", label: "bibliothèque : exil face cachée, piles, « as many times as you choose »", familles: ["dessus-bibliotheque"], re: /face[- ]down|face-up|\bpile\b|as many times/i },
  { id: "lib-top-x", label: "bibliothèque : « top X cards » (quantité variable) et prises « X or less »", familles: ["dessus-bibliotheque"], re: /top X cards|mana value X or less|less than or equal to/i },
  { id: "lib-dessus-carte", label: "bibliothèque : dessus d'une carte révélé (« if it's a … card, put it onto the battlefield, otherwise … », « you may reveal it if »)", familles: ["dessus-bibliotheque"], re: /(?:reveal|look at) the top card/i },
  { id: "lib-prise", label: "bibliothèque : prise parmi les cartes regardées (liste mixte, type partagé, total N or less, « tapped and attacking », suite)", familles: ["dessus-bibliotheque"], re: /./ },
  // Quantités : structure autour de la quantité
  { id: "q-n-importe-combien", label: "« any number of » : nombre libre de cibles ou de choix", familles: Q, re: /\bany number of\b/i },
  { id: "q-par-joueur", label: "« for each opponent / player, … that player » : une cible ou un choix par joueur", familles: Q, re: /\bfor (?:each|any number of) (?:opponent|player)s?\b(?! who)/i },
  { id: "q-joueur-qui", label: "« for each opponent who does / player who chose … » : effet par joueur selon son choix", familles: Q, re: /\bfor each (?:opponent|player) who\b/i },
  { id: "q-objet-controleur", label: "« for each … this way, its controller … » : effet par objet touché, fait par son contrôleur", familles: Q, re: /for each (?:of those|[\w ]+ (?:exiled|destroyed|sacrificed|put into a graveyard|chosen) this way), (?:its|that player|their) /i },
  { id: "q-seuil", label: "filtre à seuil variable (« mana value less than or equal to Q », « power greater than Q », « total power X or less »)", familles: Q, re: /(?:less|greater) than(?: or equal to)?|(?:X|\d+) or less|equal or lesser/i },
  { id: "q-cout-mana", label: "coût d'un mot-clé égal au coût de mana ou payer de la vie à la place (« The madness cost is equal to its mana cost », « pay life equal to … rather than »)", familles: Q, re: /cost is equal to its mana cost|rather than pay/i },
  { id: "q-difference", label: "« the difference » : écart entre joueurs ou valeurs", familles: Q, re: /the difference/i },
  { id: "q-marqueurs", label: "marqueurs en nombre variable (« a number of +1/+1 counters … equal to », « distribute », « double the number », déplacer)", familles: Q, re: /a number of \+1\/\+1|distribute|double the number|\bmove\b|remove any number|counters? among/i },
  { id: "q-de", label: "dé ou pièce (« roll a d6 … equal to the result », « for each flip »)", familles: Q, re: /\broll\b|\bresult\b|\bflips?\b/i },
  { id: "q-kicker-mutation", label: "kicker ou mutation comptés (« for each time ~ was kicked », « times this creature has mutated »)", familles: Q, re: /kicked|mutat/i },
  { id: "q-repartition", label: "blessures réparties (« divided as you choose among … targets »)", familles: Q, re: /divided/i },
  { id: "q-objet-evenement", label: "quantité d'un objet de l'événement ou désigné (« deals damage equal to its power to », « that spell's mana value »)", familles: Q, re: /(?:'s|\bits|\bhis|\bher) (?:power|toughness|mana value)\b/i },
  { id: "q-x-cibles", label: "nombre de cibles variable (« up to X target … », « for each of up to X targets »)", familles: Q, re: /up to X target/i },
  { id: "q-decompte-effet", label: "décompte de l'effet précédent dans une autre structure (Parley « for each nonland card revealed this way », « for each of those tokens », « counters removed this way »)", familles: Q, re: /this way|for each of (?:those|them)\b/i },
  { id: "q-autre-joueur", label: "décompte chez le joueur défenseur ou un autre joueur (« artifact defending player controls », « that player adds {C} for each artifact they control »)", familles: Q, re: /defending player|that player|its controller|their hand|they control/i },
  { id: "q-groupe", label: "bonus variable à un sujet composé ou à un groupe (« ~ and Drakes you control each get +X/+X », « each creature gets +1/+1 for each other creature that shares … »)", familles: Q, re: /\b(?:and [\w ]+ each|each creature) gets?\b|gets? \+X\/|\bshares?\b/i },
  { id: "q-sans-blocage", label: "« assign its combat damage as though it weren't blocked » et autres effets de combat", familles: Q, re: /as though|combat damage/i },
];

function morceauDe(fam: string, ligne: string): { id: string; label: string } {
  for (const r of MORCEAUX) if ((r.familles === "*" || r.familles.includes(fam)) && r.re.test(ligne)) return r;
  return QUANTITES.has(fam) ? { id: "q-autre", label: "quantité lue mais structure de phrase non lue (sujet, déclencheur, effet)" } : { id: `${fam}-autre`, label: `${fam} : autre` };
}

// ---------------------------------------------------------------------------------------------

interface LigneClassee {
  famille: string;
  ligne: string;
  morceaux: string[];
  /** Quantités de la phrase non lues par leur lecteur naturel, et les lecteurs qui les lisent ailleurs. */
  q?: { forme: string; q: string; seule: boolean; ailleurs: string[] }[];
}

const labels = new Map<string, string>();
/** Nom de la carte (et nom court avant la virgule) remplacé par « ~ », comme le fait le moteur avant de lire. */
const tilde = (c: Carte, t: string) => {
  const court = c.name.split(/,| of the | the /)[0]!;
  return t.split(c.name).join("~").split(court.length >= 4 ? court : "\u0000").join("~");
};
const lignesDe = (c: Carte, unknown: string[]): LigneClassee[] =>
  unknown.map((ligne) => {
    const famille = classifyGap(ligne).slug;
    const aQuantite = /\b(?:for each|equal to|where X is|the number of)\b/i.test(ligne);
    // Brique « quantité » : le test par substitution vaut pour toute phrase à quantité, même rangée dans une autre famille.
    const seule = aQuantite && !estFull(c, ligne) ? quantiteSeule(c, ligne) : null;
    if (seule) {
      const genre = GENRES_Q.find(([, , re]) => re.test(seule.q))!;
      labels.set(genre[0], genre[1]);
      const ailleurs = lecteursQ({ ...seule, q: tilde(c, seule.q) }).filter((l) => !LECTEUR_DE[seule.forme].includes(l));
      return { famille, ligne, morceaux: [FAMILLES.has(famille) || QUANTITES.has(famille) ? genre[0] : `hors:${famille}`], q: [{ ...seule, seule: true, ailleurs }] };
    }
    if (!FAMILLES.has(famille)) {
      labels.set(`hors:${famille}`, `hors familles : ${classifyGap(ligne).label}`);
      return { famille, ligne, morceaux: [`hors:${famille}`] };
    }
    const m = morceauDe(famille, ligne);
    labels.set(m.id, m.label);
    const morceaux = [m.id];
    const q: LigneClassee["q"] = [];
    if (aQuantite) {
      // Indication seulement (pas un morceau) : la quantité ne se lit pas non plus hors contexte (« its power » sans cible…).
      for (const x of quantites(tilde(c, ligne))) {
        const lus = lecteursQ(x);
        if (!lus.some((l) => LECTEUR_DE[x.forme].includes(l))) q.push({ ...x, seule: false, ailleurs: lus });
      }
    }
    return { famille, ligne, morceaux, ...(q.length ? { q } : {}) };
  });

const toutes = await cartes();
/** Toutes les cartes non « full » (pour la brique « quantité »), et celles des familles visées (pour le classement). */
const nonFull: { name: string; lignes: LigneClassee[]; morceaux: Set<string> }[] = [];
for (const c of toutes) {
  const s = cardSupport(c as any);
  if (s.level === "full" || s.unknown.length === 0) continue;
  const viseeOuQ = s.unknown.some((u: string) => FAMILLES.has(classifyGap(u).slug) || /\b(?:for each|equal to|where X is|the number of)\b/i.test(u));
  if (!viseeOuQ) continue;
  const lignes = lignesDe(c, s.unknown);
  nonFull.push({ name: c.name, lignes, morceaux: new Set(lignes.flatMap((l) => l.morceaux)) });
}
const etude = nonFull.filter((e) => e.lignes.some((l) => FAMILLES.has(l.famille)));

interface Score {
  id: string;
  seul: number;
  part: number;
  touchees: number;
  exemples: string[];
}
const scores = new Map<string, Score>();
for (const e of etude) {
  for (const id of e.morceaux) {
    const s = scores.get(id) ?? { id, seul: 0, part: 0, touchees: 0, exemples: [] };
    s.touchees++;
    s.part += 1 / e.morceaux.size;
    if (e.morceaux.size === 1) {
      s.seul++;
      if (s.exemples.length < NB_EXEMPLES) s.exemples.push(e.name);
    }
    scores.set(id, s);
  }
}
for (const s of scores.values()) for (const e of etude) if (s.exemples.length < NB_EXEMPLES && e.morceaux.has(s.id) && !s.exemples.includes(e.name)) s.exemples.push(e.name);
const classement = [...scores.values()].filter((s) => !s.id.startsWith("hors:")).sort((a, b) => b.seul - a.seul || b.part - a.part || b.touchees - a.touchees);

// Brique « quantité » unique : sur toutes les cartes non « full », pas seulement celles des familles visées.
const lignesQSeules = nonFull.flatMap((e) => e.lignes.filter((l) => l.q?.some((x) => x.seule)));
const cartesQ = nonFull.filter((e) => e.lignes.every((l) => l.q?.some((x) => x.seule)));
const cartesFusion = cartesQ.filter((e) => e.lignes.every((l) => l.q!.filter((x) => x.seule).every((x) => x.ailleurs.length > 0)));
const parForme = (f: string) => lignesQSeules.filter((l) => l.q!.some((x) => x.seule && x.forme === f)).length;
const cartesQHors = cartesQ.filter((e) => !e.lignes.some((l) => FAMILLES.has(l.famille)));
const indications = etude.flatMap((e) => e.lignes.filter((l) => l.q?.some((x) => !x.seule)));

const fr = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const out: string[] = [];
out.push(`# Morceaux manquants (${args.includes("--bulk") ? "cartes Commander du bulk" : "préconstruits"}, familles : ${[...FAMILLES].join(", ")})`, "");
const parFamille = [...FAMILLES].map((f) => `${f} ${etude.filter((e) => e.lignes.some((l) => l.famille === f)).length}`);
out.push(`${etude.length} cartes non « full » touchées (${parFamille.join(", ")}).`, "");
out.push("| # | Morceau | Seul | Part | Touchées | Exemples |", "|---|---|---|---|---|---|");
classement.forEach((s, i) => out.push(`| ${i + 1} | ${labels.get(s.id) ?? s.id} (\`${s.id}\`) | ${s.seul} | ${fr(s.part)} | ${s.touchees} | ${s.exemples.join(", ")} |`));
const hors = [...scores.values()].filter((s) => s.id.startsWith("hors:")).sort((a, b) => b.touchees - a.touchees);
out.push("", `Phrases d'autres familles sur les mêmes cartes (elles bloquent aussi) : ${hors.slice(0, 8).map((s) => `${s.id.slice(5)} ${s.touchees}`).join(", ")}${hors.length > 8 ? "…" : ""}.`);
out.push("", "## Brique « quantité » unique (« pour chaque », « égal à », « X, où X est »)", "");
out.push(`- Phrases dont la quantité est le seul morceau manquant (test par substitution) : ${lignesQSeules.length} (pour chaque ${parForme("pourChaque")}, égal à ${parForme("egalA")}, où X est ${parForme("x")}, le nombre de ${parForme("nombre")}).`);
out.push(`- Cartes débloquées si toutes ces quantités étaient lues : **${cartesQ.length}**, dont ${cartesQHors.length} hors des familles visées (${cartesQ.slice(0, 12).map((e) => e.name).join(", ")}${cartesQ.length > 12 ? "…" : ""}).`);
out.push(`- Dont cartes dont chaque quantité est déjà lue par un autre lecteur (fusion seule, sans nouveau décompte) : **${cartesFusion.length}**${cartesFusion.length ? ` (${cartesFusion.map((e) => e.name).join(", ")})` : ""}.`);
const genres = GENRES_Q.map(([id, label]) => [label, lignesQSeules.filter((l) => l.q!.some((x) => x.seule && GENRES_Q.find(([, , re]) => re.test(x.q))![0] === id)).length] as const).filter(([, n]) => n > 0);
out.push(`- Genres de quantités à écrire : ${genres.map(([l, n]) => `${l.replace(/^quantité : /, "")} ${n}`).join(" ; ")}.`);
out.push(`- Phrases des familles visées où la quantité ne se lit pas non plus hors contexte, en plus d'un autre morceau (indication, souvent « its power » sans cible) : ${indications.length}.`);
console.log(out.join("\n"));

const json = opt("--json");
if (json) writeFileSync(json, JSON.stringify({ classement: classement.map((s) => ({ ...s, label: labels.get(s.id) })), cartes: etude.map((e) => ({ name: e.name, morceaux: [...e.morceaux], lignes: e.lignes })) }, null, 1));
