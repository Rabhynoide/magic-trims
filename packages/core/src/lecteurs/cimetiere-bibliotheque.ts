/**
 * Cimetière et dessus de la bibliothèque
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : lancer ou jouer depuis le cimetière, retour de cartes, Living Death, regarder les N cartes du dessus et en garder.
 * Effets produits : `reanimateEachPlayer`, `returnRandomFromGraveyard`, `castFromGraveyardAlone`, `fromGraveyard`, `castFromGraveyardTurn`, `playFromGraveyard`, `graveyardPlayable`, `destroyAll`, `sacrificeReturn`, `searchSharingType`, `returnCards`, `draw`, `life`, `flashGrant`, `delayedDestroyTarget`, `pumpTarget`, `livingDeath`, `graveyardToBottom`, `token`, `digPicks`, `takeMilled`, `digTop`, `lookSplit`, `revealLandRestGraveyard`, `randomSacrificeLoop`, `graveyardCastTurn`.
 */
import { lisibleAvantEffets } from "../effects-quantities.js";
import { quantityOf } from "../effects-variable.js";
import { amount, CARD_TYPE_LIST, cardTypeList, escapeRe, parseDigPicks, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { parseCopyExcept, parseToken } from "../effects-helpers.js";
import { type Amount, type Effect, type GraveyardFilter, graveyardLabel, parseGraveyardTarget } from "../effects-types.js";
import { parseFlashClasses, parseGraveyardReplace } from "../statics.js";
import { OPPONENT_UNTARGETABLE, NUM } from "../text.js";
import type { Lecture } from "./contexte.js";
import { RE_METTRE_CETTE_CARTE_SUR_LE_CHAMP } from "../motifs-phrases.js";

/** Cimetière et dessus de la bibliothèque : lancer ou jouer depuis le cimetière, retour de cartes, Living Death, regarder les N cartes du dessus et en garder. */
export function lireCimetiereBibliotheque(c: Lecture): boolean {
  const { result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  let dig: RegExpExecArray | null;
  let picked: ReturnType<typeof parseDigPicks>;
  // Silent Gravestone : « Exile this artifact and all cards from all graveyards. » (la source part d'abord, puis le reste lu à part).
  if ((m = /^exile (?:~|this (?:artifact|creature|enchantment|permanent)) and (all .+)$/i.exec(s))) {
    const reste = c.readAlone(`Exile ${m[1]!}`);
    if (reste && reste.targets.length === 0) {
      result.effects.push({ type: "exileSelfPermanent" }, ...reste.effects);
      return true;
    }
  }
  // Soulquake : « Return all creatures on the battlefield and all creature cards in graveyards to their owners' hands. », Shadows' Verdict, Decree of Annihilation :
  // « Exile all artifacts, creatures, and lands from the battlefield, all cards from all graveyards, and all cards from all hands. », Worldfire : « Exile all cards from all hands and graveyards. »
  // Plusieurs morceaux lus chacun à part (aucune cible), dans l'ordre de la phrase.
  {
    const morceaux: string[] | null =
      (m = /^(exile|return) (all .+?) (?:on|from) the battlefield and (all .+? cards?) (?:in|from) (?:all )?graveyards( to their owners' hands)?$/i.exec(s))
        ? [`${m[1]!} ${m[2]!}${m[4] ?? ""}`, `${m[1]!} ${m[3]!} from all graveyards${m[4] ?? ""}`]
        : (m = /^exile (all .+?) from the battlefield, (all cards from all graveyards), and (all cards from all hands)$/i.exec(s))
          ? [`Exile ${m[1]!}`, `Exile ${m[2]!}`, `Exile ${m[3]!}`]
          : /^exile all cards from all hands and graveyards$/i.test(s)
            ? ["Exile all cards from all hands", "Exile all cards from all graveyards"]
            : null;
    if (morceaux) {
      const lus = morceaux.map((x) => c.readAlone(x));
      if (lus.every((r) => r && r.targets.length === 0)) {
        for (const r of lus) result.effects.push(...r!.effects);
        return true;
      }
    }
  }
  // King Narfi's Betrayal : « Each player mills four cards. Then you may exile a creature or planeswalker card from each graveyard. »
  // (choix à la résolution, au plus une carte par cimetière ; liée à la source pour « cards exiled with this Saga », 607.2a).
  if ((m = /^(?:then )?(you may )?exile an? ((?:creature|artifact|enchantment|land|planeswalker|instant|sorcery)(?:(?:,| or|, or) (?:creature|artifact|enchantment|land|planeswalker|instant|sorcery))*) card from each graveyard$/i.exec(s))) {
    result.effects.push({ type: "exileFromEachGraveyardChoose", types: m[2]!.toLowerCase().split(/,? or |, /).filter(Boolean), ...(m[1] ? {} : { toutes: true as const }) });
    return true;
  }
  // Shadow Kin : « Each player mills three cards. You may exile a creature card from among the cards milled this way. If you do, this creature
  // becomes a copy of that card, except it has this ability. » (707.2 : valeurs copiables de la carte exilée ; 707.9b : l'exception fait partie de la copie).
  if ((m = new RegExp(`^you may exile an? ${CARD_TYPE_LIST} card from among the cards milled this way$`, "i").exec(s)) && result.effects.at(-1)?.type === "mill") {
    const next = sentences[sentences.indexOf(sentence) + 1]?.trim().replace(/\.$/, "") ?? "";
    const copy = /^if you do, (?:~|this creature) becomes a copy of that card(?:, except (.+))?$/i.exec(next);
    const except = copy?.[1] ? parseCopyExcept(copy[1]) : {};
    if (copy && except) {
      result.effects.push({ type: "exileMilledBecomeCopy", types: cardTypeList(m[1]!), ...(copy[1] ? { except } : {}) });
      followUps.push(new RegExp(`^${escapeRe(next)}$`, "i"));
      return true;
    }
  }
  // King Narfi's Betrayal : « Until end of turn, you may cast spells from among cards exiled with this Saga, and you may spend mana as though it were mana of any color to cast those spells. »
  if ((m = /^until end of turn, you may cast spells from among cards exiled with (?:~|this [a-z]+)(, and you may spend mana as though it were mana of any color to cast those spells)?$/i.exec(s))) {
    result.effects.push({ type: "castExiledWithThisTurn", ...(m[1] ? { anyColor: true } : {}) });
    return true;
  }
  if ((m = /^choose (target .+ card in your graveyard)$/i.exec(s)) &&
    parseGraveyardTarget(m[1]!) &&
    /^if you haven't cast a spell this turn, you may cast that card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
    /^if you do, you can't cast additional spells this turn\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
    // Conduit of Worlds : la carte se lance (en payant son coût) si aucun sort n'a été lancé ce tour, et ce sera le seul.
    const filter = parseGraveyardTarget(m[1]!)!;
    result.effects.push({ type: "castFromGraveyardAlone", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
    followUps.push(/^if you haven't cast a spell this turn, you may cast that card$/i, /^if you do, you can't cast additional spells this turn$/i);
    return true;
  }
  if ((m = /^choose (target .+ card in your graveyard that was put there from anywhere this turn)$/i.exec(s)) &&
    parseGraveyardTarget(m[1]!) &&
    /^return it to your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const filter = parseGraveyardTarget(m[1]!)!;
    result.effects.push({ type: "fromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter }), to: "hand" });
    followUps.push(/^return it to your hand$/i);
    return true;
  }
  // Continue? : « Choose up to four target creature cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield. »
  // (cibles choisies au lancement, 601.2c ; celles qui ne sont plus légales à la résolution sont ignorées, 608.2b).
  if ((m = /^choose up to (one|two|three|four|five|six|seven) target (.+?) cards? in your graveyard( that (?:was|were) put there from (?:anywhere|the battlefield) this turn)?$/i.exec(s)) &&
    /^return (?:them|those cards|that card|it) to the battlefield\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const filter = parseGraveyardTarget(`target ${m[2]!} card in your graveyard${(m[3] ?? "").replace(/\bwere\b/i, "was")}`);
    const n = amount(m[1]!);
    if (filter && typeof n === "number") {
      result.effects.push({ type: "graveyardCards", first: target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, max: n }), to: "battlefield" });
      followUps.push(/^return (?:them|those cards|that card|it) to the battlefield$/i);
      return true;
    }
  }
  // Forgotten Cellar : « you may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn,
  // exile it instead » ; Yawgmoth's Will : « Until end of turn, you may play lands and cast spells from your graveyard. » (permission du joueur, tout le tour).
  if ((m = /^(until end of turn, )?you may (play lands and )?cast spells from your graveyard( this turn)?(?:, and (if .+))?$/i.exec(s)) && !!m[1] !== !!m[3]) {
    const gr = m[4] ? parseGraveyardReplace(m[4]) : null;
    if (!m[4] || (gr?.turn && !gr.rep.self && !gr.rep.damagedBy)) {
      result.effects.push({ type: "graveyardCastTurn", lands: !!m[2] });
      if (gr) result.effects.push({ type: "graveyardReplaceTurn", rep: gr.rep });
      return true;
    }
  }
  // Turn the Earth : « Choose up to three target cards in graveyards. The owners of those cards shuffle them into their libraries. »
  // (cartes de n'importe quels cimetières ; chaque propriétaire mélange les siennes dans sa bibliothèque, 608.2b pour les cibles devenues illégales).
  if ((m = /^choose (?:up to (one|two|three|four|five|six|seven)|any number of) target ((?:.+? )?cards?) in graveyards$/i.exec(s)) &&
    /^(?:the owners of (?:those cards|them)|their owners) shuffle them into their libraries\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const filter = parseGraveyardTarget(`target ${m[2]!.replace(/cards\b/i, "card")} from a graveyard`);
    const n = m[1] ? amount(m[1]) : undefined;
    if (filter && (n === undefined || typeof n === "number")) {
      result.effects.push({ type: "graveyardCards", first: target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, ...(typeof n === "number" ? { max: n } : {}) }), to: "library" });
      followUps.push(/^(?:the owners of (?:those cards|them)|their owners) shuffle them into their libraries$/i);
      return true;
    }
  }
  // Moira, Urborg Haunt : « Return to the battlefield target creature card in your graveyard that was put there from the battlefield this turn. » (ordre des mots inversé).
  if ((m = /^return to the battlefield (target .+ card in your graveyard(?: that was put there from (?:anywhere|the battlefield) this turn)?)$/i.exec(s)) && parseGraveyardTarget(m[1]!)) {
    const filter = parseGraveyardTarget(m[1]!)!;
    result.effects.push({ type: "fromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter }), to: "battlefield" });
    return true;
  }
  // Ghost of Ramirez DePietro : « choose up to one target card in a graveyard that was discarded or put there from a library this turn. Put that card into its owner's hand. »
  if ((m = /^choose (up to one )?(target (?:.+ )?card in a graveyard that was discarded or put there from a library this turn)$/i.exec(s)) &&
    parseGraveyardTarget(m[2]!) &&
    /^put that card into its owner's hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const filter = parseGraveyardTarget(m[2]!)!;
    result.effects.push({ type: "fromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter, ...(m[1] ? { upTo: true } : {}) }), to: "hand" });
    followUps.push(/^put that card into its owner's hand$/i);
    return true;
  }
  if ((m = /^choose (target .+ card in your graveyard)$/i.exec(s)) &&
    parseGraveyardTarget(m[1]!) &&
    /^you may cast that card this turn\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const filter = parseGraveyardTarget(m[1]!)!;
    result.effects.push({ type: "castFromGraveyardTurn", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
    followUps.push(/^you may cast that card this turn$/i);
    return true;
  }
  // Jorn, God of Winter (Kaldring) : « You may play target snow permanent card from your graveyard this turn. If you do, it enters tapped. »
  if ((m = /^you may play (target (?:\w+ )*card from your graveyard) this turn$/i.exec(s)) && parseGraveyardTarget(m[1]!)) {
    const filter = parseGraveyardTarget(m[1]!)!;
    const tapped = /^if you do, it enters tapped\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    result.effects.push({ type: "playFromGraveyardTurn", target: target({ label: graveyardLabel(filter), graveyard: filter }), ...(tapped ? { tapped: true } : {}) });
    if (tapped) followUps.push(/^if you do, it enters tapped$/i);
    return true;
  }
  if ((m = /^you may play (target \w+ card from your graveyard) without paying its mana cost$/i.exec(s)) && parseGraveyardTarget(m[1]!)) {
    const filter = parseGraveyardTarget(m[1]!)!;
    result.effects.push({ type: "playFromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
    return true;
  }
  if ((m = /^until end of turn, each (legendary )?((?:creature|artifact|enchantment|land|planeswalker|instant|sorcery) )?card in your graveyard gains "you may (play|cast) ~ from your graveyard\.?"$/i.exec(s))) {
    const filter: GraveyardFilter = { types: m[2] ? [m[2].trim().toLowerCase()] : [], whose: "you", ...(m[1] ? { legendary: true } : {}) };
    result.effects.push({ type: "graveyardPlayable", filter, lands: m[3]!.toLowerCase() === "play" });
    return true;
  }
  if (/^put a \+1\/\+1 counter on ~ for each permanent destroyed this way$/i.test(s) && result.effects.at(-1)?.type === "destroyAll") {
    (result.effects.at(-1) as Extract<Effect, { type: "destroyAll" }>).countersOnSelf = true;
    return true;
  }
  if (/^you may sacrifice a creature$/i.test(s) &&
    (m = new RegExp(`^if you do, return that card to the battlefield under its owner's control with ${NUM} \\+1/\\+1 counters on it( and you become the monarch)?\\.?$`, "i").exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
    result.effects.push({ type: "sacrificeReturn", counters: amount(m[1]!) as number, monarch: !!m[2] });
    followUps.push(/^if you do, return that card to the battlefield under its owner's control with .+$/i);
    return true;
  }
  if (/^search your library for a creature card that shares a creature type with the sacrificed creature and has mana value equal to 1 plus that creature's mana value$/i.test(s)) {
    result.effects.push({ type: "searchSharingType", mvPlus: 1 });
    followUps.push(RE_METTRE_CETTE_CARTE_SUR_LE_CHAMP, /^shuffle$/i);
    return true;
  }
  if (/^choose a creature type$/i.test(s) && result.effects.length === 0) {
    // Haunting Voyage : le type est choisi en lançant le sort (`chosenType`). Dans une capacité (Selfless Safewright), il l'est à la résolution.
    if (c.cardName === "~") result.effects.push({ type: "choixType" });
    return true;
  }
  // Ghouls' Night Out : « For each player, choose a creature card in that player's graveyard. Put those cards onto the battlefield under your control.
  // They're black Zombies in addition to their other colors and types and they gain decayed. »
  if (
    (m = /^for each player, choose an? ((?:creature|artifact|enchantment|land|planeswalker)(?: or (?:creature|artifact|enchantment|land|planeswalker))*) card in that player's graveyard$/i.exec(s)) &&
    /^put those cards onto the battlefield under your control\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
  ) {
    const rest = /^they're (white|blue|black|red|green) ([A-Z][a-z]+?)s? in addition to their other colors and types and they gain (decayed|haste|flying|menace)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 2] ?? "");
    const color = rest ? { white: "W", blue: "U", black: "B", red: "R", green: "G" }[rest[1]!.toLowerCase() as "white"] : undefined;
    result.effects.push({ type: "reanimateEachPlayer", types: m[1]!.toLowerCase().split(" or "), colors: color ? [color] : [], creatureTypes: rest ? [rest[2]!] : [], keywords: rest ? [rest[3]!.toLowerCase()] : [] });
    followUps.push(/^put those cards onto the battlefield under your control$/i);
    if (rest) followUps.push(/^they're .+ in addition to their other colors and types and they gain (?:decayed|haste|flying|menace)$/i);
    return true;
  }
  // Tomb Tyrant : « Return a Zombie creature card at random from your graveyard to the battlefield. »
  if ((m = /^return an? (.+?) card at random from your graveyard to (the battlefield|your hand)$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!} card from your graveyard`);
    if (filter && filter.whose === "you") {
      result.effects.push({ type: "returnRandomFromGraveyard", filter, to: m[2]!.toLowerCase() === "your hand" ? "hand" : "battlefield" });
      return true;
    }
  }
  // Port of Karfell : « Mill four cards, then return a creature card from your graveyard to the battlefield tapped. » (choisie à la résolution).
  if ((m = /^(?:then )?return a creature card from your graveyard to the battlefield( tapped)?$/i.exec(s))) {
    result.effects.push({ type: "returnCards", count: 1, required: true, ...(m[1] ? { tapped: true } : {}) });
    return true;
  }
  // Bloodline Bidding : « Return all creature cards of the chosen type from your graveyard to the battlefield. » (le type est choisi en lançant le sort).
  if (/^return all creature cards of the chosen type from your graveyard to the battlefield$/i.test(s)) {
    result.effects.push({ type: "returnCards", count: 0, chosenType: true, all: true });
    return true;
  }
  if ((m = new RegExp(`^return (up to )?${NUM} creature cards of that type from your graveyard to the battlefield$`, "i").exec(s))) {
    result.effects.push({ type: "returnCards", count: amount(m[2]!) as number, chosenType: true });
    if (/^if (?:this spell|~) was foretold, return all creature cards of that type from your graveyard to the battlefield instead\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).allIfForetold = true;
      followUps.push(/^if (?:this spell|~) was foretold, return all creature cards of that type from your graveyard to the battlefield instead$/i);
    }
    return true;
  }
  if (/^target player draws X cards and loses X life, where X is the number of creatures they control of the chosen type$/i.test(s)) {
    // Pact of the Serpent : le type est choisi en lançant le sort.
    const t = target({ label: "joueur", player: true });
    const x = { q: { chosenTypeOf: t } } as const;
    result.effects.push({ type: "draw", who: { target: t }, count: x }, { type: "life", who: { target: t }, amount: { ...x, negative: true } });
    return true;
  }
  if ((m = /^you may cast (.+?) this turn as though they had flash$/i.exec(s)) && parseFlashClasses(m[1]!)) {
    // Alchemist's Refuge, Winding Canyons, Complete the Circuit : tous les sorts (ou ceux de cette catégorie) ce tour.
    result.effects.push({ type: "flashGrant", classes: parseFlashClasses(m[1]!)!, next: false });
    return true;
  }
  if (/^the next spell of the chosen type you cast this turn can be cast as though it had flash$/i.test(s)) {
    // Progenitor's Icon : le type de créature choisi en arrivant.
    result.effects.push({ type: "flashGrant", classes: [], next: true, chosenType: true });
    return true;
  }
  if ((m = /^the next (?:(.+?) )?spell you cast this turn can be cast as though it had flash$/i.exec(s)) && parseFlashClasses(m[1] ?? "")) {
    // Savage Summoning : le prochain sort de cette catégorie seulement.
    result.effects.push({ type: "flashGrant", classes: parseFlashClasses(m[1] ?? "")!, next: true });
    return true;
  }
  if (/^at the beginning of the next end step, destroy that creature if it attacked this turn$/i.test(s) && result.targets.length > 0) {
    result.effects.push({ type: "delayedDestroyTarget", target: result.targets.length - 1, ifAttacked: true });
    return true;
  }
  if ((m = /^(?:that creature|it) can't be the target of spells or abilities your opponents control this turn$/i.exec(s)) && result.targets.length > 0) {
    result.effects.push({ type: "pumpTarget", target: result.targets.length - 1, power: 0, toughness: 0, keywords: [OPPONENT_UNTARGETABLE] });
    return true;
  }
  if ((m = /^target (.+?) can't be the target of spells or abilities your opponents control this turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    // Vines of Vastwood : seuls le lanceur et ses coéquipiers peuvent encore la cibler (« your opponents » : ceux du lanceur).
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "pumpTarget", target: target({ label: permanentLabel(filter), permanent: filter }), power: 0, toughness: 0, keywords: [OPPONENT_UNTARGETABLE] });
    return true;
  }
  if (/^return up to X target artifact and\/or non-Aura enchantment cards each with mana value X or less from your graveyard to the battlefield$/i.test(s)) {
    // Dance of the Manse : les cartes sont choisies à la résolution.
    result.effects.push({ type: "returnCards", count: "X", permanents: true, upTo: true });
    return true;
  }
  if (/^if X is 6 or more, those permanents are 4\/4 creatures in addition to their other types$/i.test(s) && result.effects.at(-1)?.type === "returnCards") {
    (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).bigX = true;
    return true;
  }
  if (/^return X target creature cards from your graveyard to the battlefield$/i.test(s) && /^sacrifice those creatures at the beginning of the next end step\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    // Wake the Dead : les X cartes sont choisies à la résolution (sans la suite, elles sont ciblées : `cibles-en-nombre.ts`).
    result.effects.push({ type: "returnCards", count: "X" });
    return true;
  }
  if (/^sacrifice those creatures at the beginning of the next end step$/i.test(s) && result.effects.at(-1)?.type === "returnCards") {
    (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).sacrificeAtEnd = true;
    return true;
  }
  // Gwenom, Remorseless : « Until end of turn, you may look at the top card of your library any time and you may play cards from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost. »
  if (/^until end of turn, you may look at the top card of your library any time and you may play cards from the top of your library$/i.test(s)) {
    result.effects.push({ type: "playTopThisTurn" });
    followUps.push(/^if you cast a spell this way, pay life equal to its mana value rather than pay its mana cost$/i);
    if (/^if you cast a spell this way, pay life equal to its mana value rather than pay its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) (result.effects.at(-1) as Extract<Effect, { type: "playTopThisTurn" }>).lifeForMv = true;
    return true;
  }
  if (/^each player exiles all creature cards from their graveyard$/i.test(s)) {
    result.effects.push({ type: "livingDeath" });
    followUps.push(/^sacrifices all creatures they control$/i, /^puts all cards they exiled this way onto the battlefield$/i);
    return true;
  }
  if ((m = /^(up to one )?target player puts all the cards from their graveyard on the bottom of their library in a random order$/i.exec(s))) {
    result.effects.push({ type: "graveyardToBottom", who: { target: target({ label: "joueur", player: true, ...(m[1] ? { upTo: true } : {}) }) } });
    return true;
  }
  if ((m = /^its controller creates (.+)$/i.exec(s)) && parseToken(m[1]!.replace(/^an? /i, "")) && result.targets.length > 0) {
    result.effects.push({ type: "token", count: 1, token: parseToken(m[1]!.replace(/^an? /i, ""))!, tapped: false, who: { controllerOf: result.targets.length - 1 } });
    return true;
  }
  // Gishath : « reveal that many cards from the top of your library » (le nombre de l'événement) puis les prises.
  if (/^reveal that many cards from the top of your library$/i.test(s) && (picked = parseDigPicks(sentences.slice(sentences.indexOf(sentence) + 1)))) {
    result.effects.push({ type: "digPicks", count: 0, countEvent: true, reveal: true, picks: picked.picks, rest: picked.rest, ...(picked.randomOrder ? { randomOrder: true } : {}) });
    for (const used of sentences.slice(sentences.indexOf(sentence) + 1, sentences.indexOf(sentence) + 1 + picked.used)) {
      followUps.push(new RegExp(`^${escapeRe(used.replace(/\.$/, ""))}$`, "i"));
    }
    return true;
  }
  // Atraxa, Grand Unifier : « Reveal the top ten cards of your library. For each card type, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order. »
  if ((m = new RegExp(`^reveal the top ${NUM} cards of your library$`, "i").exec(s)) && typeof amount(m[1]!) === "number" &&
    /^for each card type, you may put a card of that type from among the revealed cards into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
    /^put the rest on the bottom of your library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
    result.effects.push({ type: "revealPerType", count: amount(m[1]!) as number, allTypes: true });
    followUps.push(/^for each card type, you may put a card of that type from among the revealed cards into your hand$/i, /^put the rest on the bottom of your library in a random order$/i);
    return true;
  }
  // Comet, Stellar Pup : « return a card with mana value 2 or less from your graveyard to your hand » (choix à la résolution, pas une cible).
  // Blood on the Snow : « Then return a creature or planeswalker card with mana value X or less from your graveyard to the battlefield, where X is the amount of {S} spent to cast this spell. »
  if ((m = /^(?:then )?return an? ((?:[a-z]+ )*card) with mana value X or less from your graveyard to the battlefield, where X is (the amount of \{S\} spent to cast (?:this spell|~))$/i.exec(s)) && parseGraveyardTarget(`target ${m[1]!} from your graveyard`) && quantityOf(m[2]!, -1)) {
    result.effects.push({ type: "graveyardCardChoice", filter: parseGraveyardTarget(`target ${m[1]!} from your graveyard`)!, to: "battlefield", maxMv: quantityOf(m[2]!, -1)! });
    return true;
  }
  if ((m = /^return an? ((?:[a-z]+ )*card(?: with mana value \d+ or less)?) from your graveyard to your hand$/i.exec(s)) && parseGraveyardTarget(`target ${m[1]!} from your graveyard`)) {
    result.effects.push({ type: "graveyardCardChoice", filter: parseGraveyardTarget(`target ${m[1]!} from your graveyard`)!, to: "hand" });
    return true;
  }
  // Glacial Revelation : « Reveal the top six cards of your library. You may put any number of snow permanent cards from among them into your hand. Put the rest into your graveyard. »
  if ((m = new RegExp(`^(look at|reveal) the top ${NUM} cards of your library$`, "i").exec(s)) && typeof amount(m[2]!) === "number" &&
    /^you may put any number of snow permanent cards from among them into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
    /^put the rest into your graveyard\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
    result.effects.push({ type: "digTop", count: amount(m[2]!) as number, take: "any", reveal: /^reveal/i.test(m[1]!), rest: "graveyard", snowPermanent: true });
    followUps.push(/^you may put any number of snow permanent cards from among them into your hand$/i, /^put the rest into your graveyard$/i);
    return true;
  }
  // Muzzio, Necrosynthesis, Industrial Advancement : « look at the top X cards of your library, where X is [quantité] » : la phrase sans la quantité, puis le nombre.
  if ((m = /^((?:then )?(?:look at|reveal) the top X cards of your library), where X is (.+)$/i.exec(s)) && !/^the number of (?:\w+ counters on ~|[a-z ]+? you control)$/i.test(m[2]!)) {
    const sacrifie = /^that creature's (power|toughness|mana value)$/i.exec(m[2]!);
    const coutPaye = result.effects.at(-1);
    const q: Amount | null = sacrifie && coutPaye?.type === "mayPayCost" && coutPaye.cost.sacrifice ? quantityOf(`the sacrificed creature's ${sacrifie[1]!}`, -1) : result.targets.length === 0 ? quantityOf(m[2]!.replace(/\bthis (?:artifact|creature|enchantment)$/i, "~"), -1) : null;
    const avant = result.effects.length;
    if (q && lisibleAvantEffets(q)) {
      const entier = c.s;
      c.s = m[1]!;
      if (lireCimetiereBibliotheque(c)) {
        const lu = result.effects[avant];
        if (result.effects.length === avant + 1 && ((lu?.type === "digPicks" && lu.countX) || (lu?.type === "digTop" && lu.countAmount === "X"))) {
          if (lu.type === "digPicks") delete lu.countX;
          lu.countAmount = q;
          return true;
        }
        result.effects.splice(avant);
      }
      c.s = entier;
    }
  }
  if ((m = new RegExp(`^(?:then )?(look at|reveal) the top ${NUM} cards of your library(?:, where x is the number of (\\w+) counters on ~|, where x is the number of ([a-z ]+? you control))?$`, "i").exec(s)) &&
    (typeof amount(m[2]!) === "number" || amount(m[2]!) === "X") && (!m[4] || !!(parsePermanentFilter(m[4]!) ?? parsePermanentFilter(m[4]!.replace(/s you control$/, " you control")))) &&
    (picked = parseDigPicks(sentences.slice(sentences.indexOf(sentence) + 1), !!m[4]))) {
    // Ingenious Smith, Wakanda Forever! : des prises facultatives d'un type donné, le reste dessous ou au cimetière.
    // Wilfred Mott : « look at the top X cards of your library, where X is the number of time counters on ~ ».
    const digX = amount(m[2]!) === "X" && !m[3] && !m[4];
    const countPermanents = m[4] ? (parsePermanentFilter(m[4]) ?? parsePermanentFilter(m[4].replace(/s you control$/, " you control"))) ?? undefined : undefined;
    result.effects.push({ type: "digPicks", count: m[3] || m[4] || digX ? 0 : (amount(m[2]!) as number), ...(m[3] ? { countersOnSelf: m[3].toLowerCase() } : {}), ...(countPermanents ? { countPermanents } : {}), ...(digX ? { countX: true } : {}), reveal: /^reveal/i.test(m[1]!), picks: picked.picks, rest: picked.rest, ...(picked.randomOrder ? { randomOrder: true } : {}) });
    for (const used of sentences.slice(sentences.indexOf(sentence) + 1, sentences.indexOf(sentence) + 1 + picked.used)) {
      followUps.push(new RegExp(`^${escapeRe(used.replace(/\.$/, ""))}$`, "i"));
    }
    return true;
  }
  // Birthing Ritual : « look at the top seven cards of your library. Then you may sacrifice a creature. If you do, you may put a creature card with mana value X or less from among those cards onto the battlefield, where X is 1 plus the sacrificed creature's mana value. Put the rest on the bottom of your library in a random order. »
  if ((m = new RegExp(`^look at the top ${NUM} cards of your library$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    const [sac, pose, reste] = [1, 2, 3].map((k) => (sentences[sentences.indexOf(sentence) + k] ?? "").replace(/\.$/, ""));
    const ms = /^(?:then )?you may sacrifice an? (.+)$/i.exec(sac!);
    const mp = /^if you do, you may put an? (creature|artifact|permanent) card with mana value X or less from among (?:those cards|them) onto the battlefield, where X is (\d+) plus the sacrificed (?:creature|artifact|permanent)'s mana value$/i.exec(pose!);
    const filtre = ms ? parsePermanentFilter(ms[1]!) : undefined;
    if (filtre && mp && /^put the rest on the bottom of your library in (a random|any) order$/i.test(reste!)) {
      result.effects.push({ type: "digPicks", count: amount(m[1]!) as number, reveal: false, picks: [{ types: [mp[1]!.toLowerCase()], to: "battlefield" }], rest: "bottom", ...(/random/i.test(reste!) ? { randomOrder: true } : {}), sacrifice: { filter: filtre, mvPlus: parseInt(mp[2]!, 10) } });
      for (const used of [sac!, pose!, reste!]) followUps.push(new RegExp(`^${escapeRe(used)}$`, "i"));
      return true;
    }
  }
  // Mole Module : « You may put a permanent card from among them onto the battlefield » ; Transwarp Hub : « up to two artifact cards from among them into your hand » ;
  // Szarekh : « an artifact creature card or Vehicle card from among the cards milled this way » ; Leyline Dowser : « an instant or sorcery card milled this way ».
  const meule = result.effects.at(-1);
  if (meule?.type === "mill" && meule.who === "you" && typeof meule.count === "number" &&
    (m = /^you may put (an?|up to two|up to three) (.+?) cards? (?:from among (?:them|the milled cards|the cards milled this way)|milled this way) (into your hand|onto the battlefield)( tapped)?$/i.exec(s))) {
    const kinds = m[2]!.split(/,? and\/or (?:an? )?|,? or (?:an? )?|, (?:an? )?/i).map((k) => k.replace(/ card$/i, "").trim());
    const WORDS = /^(?:artifact|creature|enchantment|land|instant|sorcery|planeswalker|permanent|battle|legendary|nonland|noncreature|basic)$/;
    if (kinds.every((k) => k.split(" ").every((w) => WORDS.test(w) || /^[A-Z][a-z]+$/.test(w)))) {
      const max = /two/i.test(m[1]!) ? 2 : /three/i.test(m[1]!) ? 3 : 1;
      result.effects.push({ type: "takeMilled", types: kinds.map((k) => k.toLowerCase()), ...(/battlefield/i.test(m[3]!) ? { to: "battlefield" as const } : {}), ...(m[4] ? { tapped: true } : {}), ...(max > 1 ? { max } : {}) });
      return true;
    }
  }
  if ((m = /^(?:then )?you put an? ([a-z]+) card from among the milled cards onto the battlefield under your control$/i.exec(s)) && meule?.type === "mill" && meule.who === "all" && typeof meule.count === "number" &&
    /^(?:artifact|creature|enchantment|land|planeswalker|permanent|nonland)$/i.test(m[1]!)) {
    result.effects.push({ type: "takeMilled", types: [m[1]!.toLowerCase()], to: "battlefield", fromAll: true });
    return true;
  }
  if ((m = new RegExp(`^you may put an? ${CARD_TYPE_LIST} card from among the milled cards into your hand$`, "i").exec(s)) &&
    result.effects.at(-1)?.type === "mill") {
    // T'Chaka : « mill three cards, then you may put an artifact or land card from among the milled cards into your hand ».
    result.effects.push({ type: "takeMilled", types: cardTypeList(m[1]!) });
    return true;
  }
  // Gathering Stone : « Look at the top card of your library. If it's a card of the chosen type, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it into your graveyard. »
  // Frost Augur, Scrying Sheets : « Look at the top card of your library. If it's a snow card (If that card is snow), you may reveal it and put it into your hand. »
  if (/^look at the top card of your library$/i.test(s) &&
    /^if (?:it's a snow card|that card is snow), you may reveal it and put it into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "lookTopChosen", mayGraveyard: false, snow: true });
    followUps.push(/^if (?:it's a snow card|that card is snow), you may reveal it and put it into your hand$/i);
    return true;
  }
  if (/^look at the top card of your library$/i.test(s) &&
    /^if it's a card of the chosen type, you may reveal it and put it into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const next = sentences[sentences.indexOf(sentence) + 2] ?? "";
    const gy = /^if you don't put the card into your hand, you may put it into your graveyard\.?$/i.test(next);
    result.effects.push({ type: "lookTopChosen", mayGraveyard: gy });
    followUps.push(/^if it's a card of the chosen type, you may reveal it and put it into your hand$/i);
    if (gy) followUps.push(/^if you don't put the card into your hand, you may put it into your graveyard$/i);
    return true;
  }
  // Icon of Ancestry : « Look at the top three cards of your library. You may reveal a creature card of the chosen type from among them and put it into your hand. Put the rest on the bottom of your library in a random order. »
  if ((m = new RegExp(`^look at the top ${NUM} cards of your library$`, "i").exec(s)) && typeof amount(m[1]!) === "number" &&
    /^you may reveal a creature card of the chosen type from among them and put it into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
    /^put the rest on the bottom of your library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
    result.effects.push({ type: "digTop", count: amount(m[1]!) as number, take: 1, reveal: false, rest: "bottom", randomOrder: true, chosenCreatureType: true, optional: true, annoncer: true });
    followUps.push(/^you may reveal a creature card of the chosen type from among them and put it into your hand$/i, /^put the rest on the bottom of your library in a random order$/i);
    return true;
  }
  if ((m = new RegExp(`^(look at|reveal) the top ${NUM} cards of your library$`, "i").exec(s)) &&
    (dig = new RegExp(`^put (${NUM}|any number) of (them|those cards|legendary cards from among them) into your hand and (?:the rest|the other) (on the bottom of your library(?: in (?:any|a random) order)?|on top of your library in any order|into your graveyard)\\.?$`, "i").exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
    // Stock Up, Dihada −3 : regarder les N cartes du dessus, en prendre quelques-unes, le reste dessous ou au cimetière.
    const count = amount(m[2]!);
    const take = /^any number$/i.test(dig[1]!) ? "any" : amount(dig[1]!);
    if ((typeof count !== "number" && count !== "X") || (take !== "any" && typeof take !== "number")) {
      result.unknown.push(sentence);
      return true;
    }
    // (NUM a sa propre parenthèse : dig[2])
    const rest = /graveyard/i.test(dig[4]!) ? "graveyard" : /^on top/i.test(dig[4]!) ? "top" : "bottom";
    result.effects.push({ type: "digTop", count: count === "X" ? 0 : count, ...(count === "X" ? { countAmount: count } : {}), take, reveal: /^reveal/i.test(m[1]!), rest, ...(/legendary/i.test(dig[3]!) ? { legendary: true } : {}), ...(/random/i.test(dig[4]!) ? { randomOrder: true } : {}) });
    followUps.push(/^put (?:.+) into your hand and (?:the rest|the other) (?:on the bottom of your library(?: in (?:any|a random) order)?|on top of your library in any order|into your graveyard)$/i);
    return true;
  }
  if ((m = /^look at the top (three|\d+) cards of your library$/i.exec(s)) &&
    /^put one of them into your hand, put one of them on the bottom of your library, and exile one of them\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    // Expressive Iteration : une carte en main, une dessous, une exilée.
    result.effects.push({ type: "lookSplit", count: amount(m[1]!) as number });
    followUps.push(/^put one of them into your hand, put one of them on the bottom of your library, and exile one of them$/i);
    return true;
  }
  if ((m = /^if there is an? (instant|sorcery|creature|land|artifact|enchantment) card and an? (instant|sorcery|creature|land|artifact|enchantment) card in your graveyard, instead put two of them into your hand and the rest on the bottom of your library in any order$/i.exec(s)) &&
    result.effects.at(-1)?.type === "digTop") {
    (result.effects.at(-1) as Extract<Effect, { type: "digTop" }>).takeIf = { types: [m[1]!.toLowerCase(), m[2]!.toLowerCase()], take: 2 };
    return true;
  }
  if (/^create a treasure token for each card put into your graveyard this way$/i.test(s) && result.effects.at(-1)?.type === "digTop") {
    (result.effects.at(-1) as Extract<Effect, { type: "digTop" }>).treasurePerRest = true;
    return true;
  }
  if ((m = new RegExp(`^reveal the top ${NUM} cards of your library$`, "i").exec(s)) && /^put a land card from among them onto the battlefield and the rest into your graveyard\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "revealLandRestGraveyard", count: amount(m[1]!) as number });
    followUps.push(/^put a land card from among them onto the battlefield and the rest into your graveyard$/i);
    return true;
  }
  if (/^target opponent chooses a permanent they control at random and sacrifices it$/i.test(s)) {
    result.effects.push({ type: "randomSacrificeLoop", player: target({ label: "adversaire", player: true, opponent: true }) });
    followUps.push(/^if a nonland permanent is sacrificed this way, repeat this process$/i);
    return true;
  }
  return false;
}
