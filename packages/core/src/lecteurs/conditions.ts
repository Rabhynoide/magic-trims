/**
 * Conditions en tête de phrase
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « if you control … », coûts alternatifs conditionnels, maîtrise des sorts, cadeau, kicker, « if you do », monarque, initiative, coût {X}.
 * Effets produits : `damage`, `damageUnpreventableTurn`, `payEnergy`, `grantEscape`, `grantFlashback`, `grantJumpStart`, `tapUntappedX`, `takeControl`, `fromGraveyard`, `grantAll`, `counterAll`, `revealedDamagesOpponents`.
 */
import { conditionDeCetteFacon } from "./de-cette-facon.js";
import { amount, COLORS, parsePermanentFilter } from "../effects-filters.js";
import { knownKeyword } from "../effects-support.js";
import { type Effect, type SacrificeEtait, graveyardLabel, parseGraveyardTarget } from "../effects-types.js";
import { quantityOf, thisWayOf } from "../effects-variable.js";
import { keywordList, NUMBER_WORDS, NUM } from "../text.js";
import { offsetTargets } from "../effects-match.js";
import type { Lecture } from "./contexte.js";
import { parseSpellEffects } from "../effects.js";
import { giftEffect } from "./outils.js";
import { parseStaticCondition } from "../statics.js";

/** « there are seven or more cards in your graveyard », « … four or more card types among cards in your graveyard » (délire), « … five or more mana values among cards in your graveyard ». */
function parseGraveyardCond(text: string): NonNullable<Effect["ifGraveyard"]> | null {
  const m = /^there are (\w+) or more (?:(?:([a-z]+(?: and\/or [a-z]+)?) )?cards|(card types|mana values) among cards) in your graveyard$/i.exec(text);
  const n = m ? amount(m[1]!) : undefined;
  if (!m || typeof n !== "number") return null;
  if (m[3]) return { types: [], atLeast: n, distinct: m[3].toLowerCase() === "card types" ? "cardTypes" : "manaValues" };
  const kinds = m[2] ? m[2].toLowerCase().split(" and/or ") : [];
  return { types: kinds, atLeast: n, ...(kinds.length > 1 ? { anyOf: true } : {}) };
}

/** « a Human », « an artifact », « legendary », « red », « suspected » : ce qu'était l'objet sacrifié (`ifSacrificed`) ; `null` si non compris (« a commander »). */
function sacrificeEtait(text: string): SacrificeEtait | null {
  const nom = /^an? ([A-Z][a-z]+|artifact|creature|land|enchantment|planeswalker)$/.exec(text.trim());
  if (nom) return { type: nom[1]!.charAt(0).toUpperCase() + nom[1]!.slice(1) };
  const mot = text.trim().toLowerCase();
  if (mot === "an outlaw") return { parmi: ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"] };
  if (mot === "legendary" || mot === "suspected") return { [mot]: true };
  return COLORS[mot] ? { color: COLORS[mot] } : null;
}

/** Conditions en tête de phrase : « if you control … », coûts alternatifs conditionnels, maîtrise des sorts, cadeau, kicker, « if you do », monarque, initiative, coût {X}. */
export function lireConditions(c: Lecture): boolean {
  const { options, result, target, sentences, followUps } = c;
  let { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  let cond: ReturnType<typeof parseStaticCondition> = null;
  // Fabled Passage : « Then if you control four or more lands, untap that land. » (la terre qui vient d'arriver).
  if ((m = /^(?:then )?if you control (\w+) or more lands,? untap that land$/i.exec(s))) {
    const last = [...result.effects].reverse().find((e) => e.type === "search");
    const n = NUMBER_WORDS[m[1]!.toLowerCase()];
    if (last && last.type === "search" && last.to === "battlefield" && n !== undefined) {
      last.untapIfLands = n;
      return true;
    }
  }
  // W'Kabi : « if you control an artifact with mana value 4 or greater, create … ».
  // Snuff Out : « If you control a Swamp, you may pay 4 life rather than pay ~'s mana cost. »
  if ((m = /^if you control an? (.+?), you may pay (\d+) life rather than pay ~'s mana cost$/i.exec(s))) {
    const filter = parsePermanentFilter(`${m[1]!} you control`);
    if (filter) {
      result.alternativeCost = "{0}";
      result.alternativeLife = parseInt(m[2]!, 10);
      result.alternativeIfControls = { ...filter, controller: "you" };
      return true;
    }
  }
  // Legates (« If an opponent controls an Island and you control a Mountain, you may cast this spell without paying its mana cost. »),
  // Patrician's Scorn (« If you've cast another white spell this turn, … ») : coût alternatif gratuit sous une condition (118.9).
  if ((m = /^if (.+?), you may cast (?:~|this (?:spell|creature|permanent)) without paying its mana cost$/i.exec(s)) && !/\bcommander\b/i.test(m[1]!) && (cond = parseStaticCondition(m[1]!))) {
    result.alternativeCost = "{0}";
    result.alternativeIfCond = cond;
    return true;
  }
  // Invigorate : « If you control a Forest, rather than pay ~'s mana cost, you may have an opponent gain 3 life. »
  // Reverent Silence, Skyshroud Cutter : « If you control a Forest, rather than pay this spell's mana cost, you may have each other player gain 6 life. » (tous les autres joueurs).
  if ((m = /^if you control an? (.+?), rather than pay (?:~'s|this spell's) mana cost, you may have each other player gain (\d+) life$/i.exec(s)) && parsePermanentFilter(`${m[1]!} you control`)) {
    result.alternativeCost = "{0}";
    result.alternativeOthersLife = parseInt(m[2]!, 10);
    result.alternativeIfControls = { ...parsePermanentFilter(`${m[1]!} you control`)!, controller: "you" };
    return true;
  }
  if ((m = /^if you control an? (.+?), rather than pay ~'s mana cost, you may have an opponent gain (\d+) life$/i.exec(s)) && parsePermanentFilter(`${m[1]!} you control`)) {
    result.alternativeCost = "{0}";
    result.alternativeOpponentLife = parseInt(m[2]!, 10);
    result.alternativeIfControls = { ...parsePermanentFilter(`${m[1]!} you control`)!, controller: "you" };
    return true;
  }
  // Force of Will : « You may pay 1 life and exile a blue card from your hand rather than pay ~'s mana cost. » (les deux à la fois, 118.9).
  if ((m = /^you may pay (\d+) life and exile an? (white|blue|black|red|green) card from your hand rather than pay ~'s mana cost$/i.exec(s))) {
    result.alternativeCost = "{0}";
    result.alternativeLife = parseInt(m[1]!, 10);
    result.alternativeExileColor = COLORS[m[2]!.toLowerCase()]!;
    return true;
  }
  // Sephara, Sky's Blade : « You may pay {W} and tap four untapped creatures you control with flying rather than pay this spell's mana cost. » (coût alternatif : mana et engagement, 118.9).
  if ((m = /^you may pay ((?:\{[^}]+\})+) and tap (two|three|four|five|\d+) untapped (.+?) you control( with .+?)? rather than pay (?:~'s|this spell's) mana cost$/i.exec(s)) && typeof amount(m[2]!) === "number" && parsePermanentFilter(`${m[3]!} you control${m[4] ?? ""}`)) {
    result.alternativeCost = m[1]!;
    result.alternativeTap = { filter: { ...parsePermanentFilter(`${m[3]!} you control${m[4] ?? ""}`)!, controller: "you" }, count: amount(m[2]!) as number };
    return true;
  }
  // Flare of Fortitude : « You may sacrifice a nontoken white creature rather than pay ~'s mana cost. »
  if ((m = /^you may sacrifice an? (.+?) rather than pay ~'s mana cost$/i.exec(s)) && parsePermanentFilter(`${m[1]!} you control`)) {
    result.alternativeCost = "{0}";
    result.alternativeSacrifice = { ...parsePermanentFilter(`${m[1]!} you control`)!, controller: "you" };
    return true;
  }
  // Force of Vigor : « If it's not your turn, you may exile a green card from your hand rather than pay ~'s mana cost. »
  if ((m = /^(if it's not your turn, )?you may exile an? (white|blue|black|red|green) card from your hand rather than pay ~'s mana cost$/i.exec(s))) {
    result.alternativeCost = "{0}";
    result.alternativeExileColor = COLORS[m[2]!.toLowerCase()]!;
    if (m[1]) result.alternativeNotYourTurn = true;
    return true;
  }
  // Vohar : « If you discarded an instant or sorcery card this way, … » se lit comme « If an instant or sorcery card was discarded this way, … ».
  // Fanatic of the Harrowing : « If you discarded a card this way, … » : une carte défaussée par le joueur lui-même (`controlled`), pas par un autre joueur de la même phrase.
  const siMoi = /^if you (discarded|exiled|sacrificed|milled) (?:(?:an?|one or more) )?(?!another\b)(.+?) this way, /i.exec(s);
  // Ardyn, the Usurper : « If you exiled a card this way, create a token that's a copy of that card » reste lu par `copies.ts`.
  if (siMoi && !(/^(?:exiled|milled)$/i.test(siMoi[1]!) && /^cards?$/i.test(siMoi[2]!))) s = c.s = s.replace(siMoi[0], `If a ${siMoi[2]!} was ${siMoi[1]!} this way, `);
  const lePropre = !!siMoi && s.startsWith("If a ") && /^(?:discarded|sacrificed)$/i.test(siMoi[1]!);
  // Demonic Covenant : « If two cards that share all their card types were milled this way, … ».
  if ((m = /^if two cards that share all their card types were (milled) this way, (.+)$/i.exec(s))) {
    c.pendingThisWay = { from: result.effects.length, way: { to: "graveyard", from: "library", sharedTypes: true } };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Dire-Strain Rampage : « If a land was destroyed this way, its controller may search their library for up to two basic land cards, put them onto the
  // battlefield tapped, then shuffle. Otherwise, its controller may search … » : la recherche entière (mélange compris) dépend de la destruction.
  if ((m = /^(?:if (an? [a-z]+) was destroyed this way|(otherwise)), (its controller may search their library for .+)$/i.exec(s)) && result.targets.at(-1)?.permanent) {
    const avant = m[2] ? result.effects.at(-1)?.ifThisWay : undefined;
    const way = m[2] ? avant?.destroyed && !avant.aucune && { ...avant, aucune: true as const } : thisWayOf(`${m[1]!.replace(/^an? /i, "")} destroyed this way`);
    const melange = !/\bshuffles?$/i.test(s) && /^(?:then )?shuffles?\.?$/i.test(c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "");
    const lu = way && parseSpellEffects(`Destroy target permanent. ${m[3]!.charAt(0).toUpperCase()}${m[3]!.slice(1)}${melange ? ", then shuffle" : ""}.`, c.cardName);
    if (lu && lu.unknown.length === 0 && lu.targets.length === 1 && lu.effects.length > 1) {
      if (melange) c.followUps.push(/^(?:then )?shuffles?$/i);
      result.effects.push(...lu.effects.slice(1).map((e) => ({ ...offsetTargets(e, result.targets.length - 1), ifThisWay: way })));
      return true;
    }
  }
  // Kaervek's Purge, The Black Arrow, Play with Fire : « If that creature dies / a Dragon is dealt damage / a player is dealt damage this way, … ».
  if (conditionDeCetteFacon(c)) s = c.s;
  // Orbital Plunge : « If excess damage was dealt this way, … » (120.10), après des blessures ou un combat de la même résolution.
  if ((m = /^if excess damage was dealt(?: to (?:that (?:creature|permanent|planeswalker)|a permanent|(a creature)))? this way, (.+)$/i.exec(s)) && result.effects.some((e) => /^(?:damage|bite|fight)/.test(e.type)) && !/\b(?:instead|that (?:many|much))\b/i.test(m[2]!)) {
    c.pendingExces = { from: result.effects.length };
    // Vikya : une cible quelconque : l'excès ne compte que sur une créature.
    if (m[1] && result.targets.length > 0) c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, filtre: { types: ["creature"], notTypes: [] } } };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Boomerang Basics : « Return target nonland permanent to its owner's hand. If you controlled that permanent, draw a card. »
  if ((m = /^if you controlled that (?:creature|permanent|artifact|enchantment|land), (.+)$/i.exec(s)) && result.targets.at(-1)?.permanent && !/\binstead\b/i.test(m[1]!)) {
    c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, controlee: true } };
    s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
  }
  // Hedge Whisperer : « If a land card was milled this way, … », « If a creature card is exiled this way, … ».
  // Arid Archway : « If another Desert was returned this way, surveil 1. » (un sous-type seul : « Desert card » ; `other` : une carte autre que la source).
  if ((m = /^if (a|an|another|one or more) (.+?) (?:is|was|are|were) (exiled|destroyed|sacrificed|discarded|milled|returned)( from (?:their|your|its owner's) (?:hand|graveyard|library))? this way, (.+)$/i.exec(s))) {
    const noun = /^[A-Z][a-z]+$/.test(m[2]!) && !/^(?:Creature|Artifact|Enchantment|Land|Planeswalker|Instant|Sorcery|Legendary|Token|Card)$/.test(m[2]!) ? `${m[2]!} card` : m[2]!;
    const way = thisWayOf(`${noun} ${m[3]!}${m[4] ?? ""} this way`);
    if (way) {
      if (/^another$/i.test(m[1]!)) way.other = true;
      if (lePropre) way.controlled = true;
      c.pendingThisWay = { from: result.effects.length, way };
      s = c.s = m[5]!.charAt(0).toUpperCase() + m[5]!.slice(1);
      // Grist, the Hunger Tide : « If an Insect card was milled this way, put a loyalty counter on ~ and repeat this process. » (toute la capacité, sans cible).
      const again = /^(.+) and repeat this process$/i.exec(s);
      if (again && result.effects.length > 0 && result.targets.length === 0) {
        const inner = parseSpellEffects(`${again[1]!}.`, c.cardName);
        if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0) {
          result.effects.push(...inner.effects, { type: "repeatProcess", from: 0 });
          return true;
        }
      }
    }
  }
  // Demonlord Belzenlok : « If the card's mana value is 4 or greater, repeat this process. » : le processus (l'exil jusqu'à une carte, `revealUntil`) reprend
  // si la carte mise dans la main a cette valeur de mana ou plus.
  if ((m = /^if (?:the|that) card's mana value is (\d+) or greater, repeat this process$/i.exec(s))) {
    const from = result.effects.map((e) => e.type).lastIndexOf("revealUntil");
    if (from >= 0) {
      result.effects.push({ type: "repeatProcess", from, ifThisWay: { to: "hand", minManaValue: parseInt(m[1]!, 10) } });
      return true;
    }
  }
  // Dwynen's Elite : « if you control another Elf, create … » (sans compter la source).
  if ((m = /^if you control (an?|another) (?!commander\b)(.+?), (.+)$/i.exec(s)) && !/ or more /i.test(m[2]!)) {
    const base = parsePermanentFilter(m[2]!);
    const filter = base && !base.controller ? { ...base, controller: "you" as const } : null;
    if (filter) {
      const cond = { filter, atLeast: 1, ...(/^another$/i.test(m[1]!) ? { another: true } : {}) };
      c.pendingIf = { from: result.effects.length, cond };
      s = c.s = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
      // Entish Restoration : « If you control a creature with power 4 or greater, instead … » : la phrase précédente n'a lieu que sans ce permanent (608.2e).
      const instead = /^instead,? (.+)$/i.exec(s);
      if (instead) {
        s = c.s = instead[1]!.charAt(0).toUpperCase() + instead[1]!.slice(1);
        // « …, then shuffle » est lu comme une phrase à part : la phrase remplacée commence alors une phrase plus tôt.
        const from = result.effects.slice(c.previousStart, c.sentenceStart).every((e) => e.type === "shuffle") ? c.beforePreviousStart : c.previousStart;
        for (const e of result.effects.slice(from, c.sentenceStart)) if (!e.ifControls) e.ifControls = { ...cond, not: true };
      }
    }
  }
  // Hakbal : « you may put a land card from your hand onto the battlefield. If you don't, draw a card. »
  if ((m = /^if you don't, (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "putFromHand") {
    const suite = c.readAlone(m[1]!);
    if (suite && suite.targets.length === 0) {
      result.effects.push(...suite.effects.map((e) => ({ ...e, ifThisWay: { from: "hand" as const, to: "battlefield" as const, aucune: true as const } })));
      return true;
    }
  }
  // Pest Rescuer : « If you don't control a Pest creature token, create … » : l'effet n'a lieu que si le joueur ne contrôle aucun permanent de ce genre (`not`, 603.4 pour la version déclenchée).
  if ((m = /^if you don't control (?:an?|any) (?!commander\b)(.+?), (.+)$/i.exec(s)) && !/ or more /i.test(m[1]!)) {
    const base = parsePermanentFilter(m[1]!);
    const filter = base && !base.controller ? { ...base, controller: "you" as const } : null;
    if (filter) {
      c.pendingIf = { from: result.effects.length, cond: { filter, atLeast: 1, not: true } };
      s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
  }
  // My Followers Ascend : « If you control no creatures, instead create a 4/4 … token » : l'effet n'a lieu que sans ce genre de permanent ; avec « instead »,
  // la phrase précédente n'a lieu que si l'on en contrôle un (608.2e).
  if ((m = /^if you control no (.+?), (.+)$/i.exec(s))) {
    const base = parsePermanentFilter(m[1]!.replace(/s$/i, ""));
    const filter = base && !base.controller ? { ...base, controller: "you" as const } : null;
    if (filter) {
      const cond = { filter, atLeast: 1 };
      c.pendingIf = { from: result.effects.length, cond: { ...cond, not: true } };
      s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
      const instead = /^instead,? (.+)$/i.exec(s);
      if (instead) {
        s = c.s = instead[1]!.charAt(0).toUpperCase() + instead[1]!.slice(1);
        for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) if (!e.ifControls) e.ifControls = cond;
      }
    }
  }
  // Seuil (Far Wanderings) : « If there are seven or more cards in your graveyard, instead search … » : la phrase précédente n'a lieu que sans le seuil.
  // Maîtrise des sorts (Animist's Awakening) : « Spell mastery — If there are two or more instant and/or sorcery cards in your graveyard, … ».
  s = c.s = s.replace(/^(?:spell mastery|threshold|delirium|metalcraft|hellbent|ferocious) — (?=(?:if|then if) there are )/i, "");
  // Seuil, délire, maîtrise des sorts, mots de capacité devant le corps : « Threshold — Add {B}{B}{B}{B}{B} instead if there are seven or more cards in your graveyard. »
  s = c.s = s.replace(/^(?:spell mastery|threshold|delirium) — (?=.+ (?:instead )?(?:if|unless) there are (?:\w+ or more|no) )/i, "");
  // Cimetière en fin de phrase : « ~ deals 5 damage instead if there are seven or more cards in your graveyard » (Thermal Blast, Cabal Ritual, Grizzly Fate) = « If …, instead ~ deals 5 damage ».
  // « ~ deals 5 damage to each creature without flying if there are seven or more cards in your graveyard » (Swirling Sandstorm) = « If …, ~ deals 5 damage … ».
  if ((m = /^(.+?),? (instead )?if (there are (?:\w+ or more|no) (?:[a-z]+(?: and\/or [a-z]+)? cards|cards|card types|mana values) (?:among cards )?in your graveyard)$/i.exec(s)) && !/\b(?:if|unless)\b/i.test(m[1]!)) {
    s = c.s = `If ${m[3]!}, ${m[2] ? "instead " : ""}${m[1]!.charAt(0).toLowerCase()}${m[1]!.slice(1)}`;
  }
  // « Draw a card, then discard a card unless there are five or more mana values among cards in your graveyard » : l'effet n'a pas lieu quand le seuil est atteint.
  if ((m = /^(.+?),? unless (there are (?:\w+ or more) (?:[a-z]+(?: and\/or [a-z]+)? cards|cards|card types|mana values) (?:among cards )?in your graveyard)$/i.exec(s))) {
    const cond = parseGraveyardCond(m[2]!);
    if (cond) {
      c.pendingGraveyard = { from: result.effects.length, cond: { ...cond, not: true } };
      s = c.s = m[1]!.replace(/^then /i, "").replace(/^./, (ch) => ch.toUpperCase());
    }
  }
  // Search for Azcanta : « Then if you have seven or more cards in your graveyard, … ».
  // Oversold Cemetery : « if you have four or more creature cards in your graveyard, … ».
  s = c.s = s.replace(/^(?:then )?if you have (\w+) or more ((?:[a-z]+(?: and\/or [a-z]+)? )?)cards in your graveyard, /i, "If there are $1 or more $2cards in your graveyard, ");
  if ((m = /^if (there are (?:\w+) or more (?:(?:[a-z]+(?: and\/or [a-z]+)? )?cards|card types|mana values) (?:among cards )?in your graveyard), (.+)$/i.exec(s)) && parseGraveyardCond(m[1]!)) {
    const cond = parseGraveyardCond(m[1]!)!;
    c.pendingGraveyard = { from: result.effects.length, cond };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    const instead = /^instead,? (.+)$/i.exec(s) ?? /^(.+?),? instead$/i.exec(s);
    if (instead) {
      s = c.s = instead[1]!.charAt(0).toUpperCase() + instead[1]!.slice(1);
      const from = result.effects.slice(c.previousStart, c.sentenceStart).every((e) => e.type === "shuffle") ? c.beforePreviousStart : c.previousStart;
      for (const e of result.effects.slice(from, c.sentenceStart)) if (!e.ifGraveyard) e.ifGraveyard = { ...cond, not: true };
    }
  }
  // « If you control eight or more lands, draw a card. »
  if ((m = /^if you control (\w+) or more (.+?), (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(`${m[2]!} you control`);
    const n = amount(m[1]!);
    if (filter && typeof n === "number" && Number.isInteger(n)) {
      const cond = { filter, atLeast: n };
      c.pendingIf = { from: result.effects.length, cond };
      s = c.s = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
      // Desert Warfare : « if you control five or more Deserts, create that many … tokens » : « that many » = le nombre de ces permanents.
      const many = /^create that many (.+) tokens$/i.exec(s);
      if (many) s = c.s = `Create a ${many[1]!} token for each ${m[2]!.replace(/s$/, "")} you control`;
      // Zimone, Quandrix Prodigy : « Draw a card. If you control eight or more lands, draw two cards instead. » : la phrase d'avant n'a lieu que sinon (608.2e).
      if (/ instead$/i.test(s) && c.previousStart < c.sentenceStart) {
        s = c.s = s.replace(/ instead$/i, "");
        for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) if (!e.ifControls) e.ifControls = { ...cond, not: true };
      }
    }
  }
  // 615.12 : « The damage can't be prevented. » (Combust, Pinpoint Avalanche) porte sur les blessures de la phrase d'avant ;
  // « Damage can't be prevented this turn. » (Flaring Pain, Unstable Footing) vaut pour toutes les blessures du tour.
  if (/^(?:the|that) damage can't be prevented$/i.test(s) && result.effects.at(-1)?.type === "damage") {
    (result.effects.at(-1) as Extract<Effect, { type: "damage" }>).unpreventable = true;
    return true;
  }
  if (/^the ["“]legend rule["”] doesn't apply to permanents you control this turn$/i.test(s)) {
    result.effects.push({ type: "sansRegleLegendesTour" });
    return true;
  }
  if (/^damage can't be prevented this turn$/i.test(s)) {
    result.effects.push({ type: "damageUnpreventableTurn" });
    return true;
  }
  if (/^if you control a commander, you may cast ~ without paying its mana cost$/i.test(s)) {
    result.alternativeCost = "{0}";
    result.alternativeIf = "commander";
    return true;
  }
  // Déferlement, spectacle : « If ~'s surge cost was paid, … » ; « … instead … » : la phrase précédente n'a lieu que sans ce coût.
  if ((m = /^if (?:~'s|this spell's|this creature's|its|his|her|their) (surge|spectacle|blitz|dash|prowl|emerge|sneak|mayhem|freerunning|web-slinging) cost was paid( this turn)?, (.+)$/i.exec(s))) {
    const kind = m[1]!.toLowerCase() as "surge";
    const ceTour = !!m[2];
    c.pendingCastAlt = { from: result.effects.length, kind, ...(ceTour ? { ceTour } : {}) };
    s = c.s = m[3]!;
    const instead = /^instead (.+)$/i.exec(s) ?? /^(.+) instead$/i.exec(s);
    if (instead) {
      s = c.s = instead[1]!;
      for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) {
        e.ifCastAlt = { not: kind };
        if (ceTour) e.ifCastAltThisTurn = true;
      }
      // Karai : « return target creature card … to your hand. If …, instead return that card to the battlefield » : la même carte ciblée.
      const retour = result.effects.at(-1);
      if (retour?.type === "fromGraveyard" && /^return (?:that card|it) to the battlefield$/i.test(s)) {
        result.effects.push({ type: "fromGraveyard", target: retour.target, to: "battlefield" });
        return true;
      }
    }
    // The Last Ronin's Technique : « Create three … tokens. If …, they enter tapped and attacking » : les mêmes jetons, engagés et attaquants dans ce cas seulement.
    const jetons = result.effects.at(-1);
    if (jetons?.type === "token" && /^they enter tapped and attacking$/i.test(s)) {
      const { ifCastAlt: _condition, ...memes } = jetons;
      jetons.ifCastAlt = { not: kind };
      result.effects.push({ ...memes, tapped: true, attacking: true, ifCastAlt: kind });
      return true;
    }
    s = c.s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Cadeau (702.174a, d-i) : « Gift a card », « Gift a tapped Fish »… : le joueur choisi en lançant le sort reçoit le cadeau, avant les autres effets (702.174j).
  if ((m = /^gift (a card|a tapped fish|a food|a treasure|an extra turn|an octopus)$/i.exec(s))) {
    result.gift = true;
    result.effects.push({ ...giftEffect(m[1]!.toLowerCase()), ifGift: true });
    return true;
  }
  // Énergie (107.14) : « you may pay {E}{E} », « you may pay eight {E} », « you may pay an amount of {E} equal to that permanent's mana value », « you may pay one or more {E} ».
  if ((m = new RegExp(`^(?:then )?you may pay (?:((?:\\{E\\})+)|${NUM} \\{E\\}|an amount of \\{E\\} equal to (.+)|(one or more|any amount of) \\{E\\})$`, "i").exec(s))) {
    const n = m[1] ? m[1].length / 3 : m[2] ? amount(m[2]) : m[3] ? quantityOf(m[3], result.targets.length - 1) : "any";
    if (n !== null && n !== "X") {
      result.effects.push({ type: "payEnergy", amount: m[4] ? "any" : n });
      return true;
    }
  }
  // Jolted Awake : « Choose up to one target artifact or creature card in your graveyard. »
  if ((m = /^choose (up to one )target (.+? cards?) in your graveyard$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[2]!} from your graveyard`);
    if (filter) {
      target({ label: graveyardLabel(filter), graveyard: filter, ...(m[1] ? { upTo: true } : {}) });
      return true;
    }
  }
  // Victimize : « Choose two target creature cards in your graveyard. Sacrifice a creature. If you do, return the chosen cards to the battlefield tapped. »
  // Exactement deux cibles distinctes (115.3 : pas de « up to ») ; elles sont gardées pour « the chosen cards ».
  if ((m = /^choose (two|three|four|five) target (.+?) cards in your graveyard$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[2]!} card from your graveyard`);
    const n = NUMBER_WORDS[m[1]!.toLowerCase()];
    if (filter && n) {
      c.chosenGroup = Array.from({ length: n }, () => target({ label: graveyardLabel(filter), graveyard: filter, distinct: true }));
      return true;
    }
  }
  // Desdemona : « target creature card in your graveyard that's an artifact or that has mana value 3 or less gains escape until end
  // of turn. The escape cost is equal to its mana cost plus exile two other cards from your graveyard. »
  if ((m = /^target (.+? card) in your graveyard(?: that's an? ([a-z]+) or that has mana value (\d+) or less)? gains escape until end of turn$/i.exec(s))) {
    const next = sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "";
    const cost = new RegExp(`^the escape cost is equal to its mana cost plus exile (\\w+) other cards from your graveyard\\.?$`, "i").exec(next);
    const filter = parseGraveyardTarget(`target ${m[1]!} from your graveyard`);
    const n = cost ? (NUMBER_WORDS[cost[1]!.toLowerCase()] ?? null) : null;
    if (filter && n !== null) {
      if (m[2]) filter.typeOrMaxMv = { type: m[2]!.toLowerCase(), maxManaValue: parseInt(m[3]!, 10) };
      result.effects.push({ type: "grantEscape", target: target({ label: graveyardLabel(filter), graveyard: filter }), exile: n });
      followUps.push(/^the escape cost is equal to its mana cost plus exile \w+ other cards from your graveyard$/i);
      return true;
    }
  }
  // The Grim Captain's Locker : « Until end of turn, each creature card in your graveyard gains "Escape—{3}{B}, Exile four other cards from your graveyard." »
  if ((m = /^until end of turn, each (creature|artifact|enchantment|land|planeswalker|permanent|nonland) cards? in your graveyard gains "Escape\s*[—–-]\s*((?:\{[^}]+\})+), exile (\w+) other cards from your graveyard\.?"$/i.exec(s))) {
    const n = NUMBER_WORDS[m[3]!.toLowerCase()];
    if (n) {
      result.effects.push({ type: "grantEscapeAll", types: m[1]!.toLowerCase() === "nonland" ? ["nonland"] : m[1]!.toLowerCase() === "permanent" ? ["permanent"] : [m[1]!.toLowerCase()], mana: m[2]!, exile: n });
      return true;
    }
  }
  // Past in Flames, Will of the Jeskai : « Each instant and sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost. »
  if ((m = /^each (instant and sorcery|instant|sorcery) card in your graveyard gains flashback until end of turn$/i.exec(s))) {
    const next = sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "";
    if (/^the flashback cost is equal to its mana cost\.?$/i.test(next)) {
      result.effects.push({ type: "grantFlashbackAll", types: m[1]!.toLowerCase().split(" and ") });
      followUps.push(/^the flashback cost is equal to its mana cost$/i);
      return true;
    }
  }
  // Snapcaster Mage : « target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost. »
  if ((m = /^target (.+? card) in your graveyard gains flashback until end of turn$/i.exec(s))) {
    const next = sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "";
    const filter = parseGraveyardTarget(`target ${m[1]!} from your graveyard`);
    if (filter && /^the flashback cost is equal to its mana cost\.?$/i.test(next)) {
      result.effects.push({ type: "grantFlashback", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
      followUps.push(/^the flashback cost is equal to its mana cost$/i);
      return true;
    }
  }
  // Filigree Racer : « target instant or sorcery card in your graveyard gains jump-start until end of turn ».
  if ((m = /^target (.+? card) in your graveyard gains jump-start until end of turn$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!} from your graveyard`);
    if (filter) {
      result.effects.push({ type: "grantJumpStart", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
      return true;
    }
  }
  // Augusta, Dean of Order : « then tap any number of (untapped) creatures you control » (même choix que Myr Battlesphere, sans suite « If you do »).
  if ((m = /^(?:then )?tap any number of (?:untapped )?(.+?) you control$/i.exec(s))) {
    const filter = parsePermanentFilter(`untapped ${m[1]!} you control`);
    if (filter) {
      result.effects.push({ type: "tapUntappedX", filter });
      return true;
    }
  }
  // Myr Battlesphere : « you may tap X untapped Myr you control ».
  if ((m = /^you may tap X untapped (.+?) you control$/i.exec(s))) {
    const filter = parsePermanentFilter(`untapped ${m[1]!} you control`);
    if (filter) {
      result.effects.push({ type: "tapUntappedX", filter });
      return true;
    }
  }
  // Noosegraf Mob, Dawn of a New Age : « remove a +1/+1 counter from ~. If you do, … » : la suite n'a lieu que si un marqueur a été retiré (118.12).
  const retire = result.effects.at(-1);
  if (/^if you do, /i.test(s) && retire?.type === "counterSelf" && retire.count === -1) result.effects.splice(-1, 1, { type: "retirerMarqueurs", de: "source", nombre: 1, sorte: retire.kind });
  // « If you do, … », « If you pay, … » après « you may pay … {E} » ou « you may tap X … ».
  // Cartographer's Hawk : « Return it to its owner's hand. If you do, … » (seulement si la créature est revenue en main).
  // Formidable Speaker : « you may discard a card. If you do, search your library … » (seulement si une carte a été défaussée).
  if ((m = /^if you (?:do|pay), (.+)$/i.exec(s)) && (result.effects.some((e) => e.type === "payEnergy" || e.type === "tapUntappedX") || result.effects.at(-1)?.type === "mayPayCost" || result.effects.at(-1)?.type === "retirerMarqueurs" || result.effects.at(-1)?.type === "mayPayMana" || result.effects.at(-1)?.type === "eventCardToHand" || (result.effects.at(-1)?.type === "exileSelfPermanent" && /^(?:you gain \d+ life|return it to the battlefield under its owner's control)\.?$/i.test(m[1]!)) || (["exileGraveyardCard", "graveyardPick", "exileToGraveyard", "exileEventCard"].includes(result.effects.at(-1)?.type ?? "") && !/\bcopy of\b/i.test(m[1]!) && !(result.effects.at(-1)?.type === "exileEventCard" && /\b(?:play|cast)\b/i.test(m[1]!))) || (result.effects.at(-1)?.type === "bounceOwnChoose" && !!(result.effects.at(-1) as { optional?: boolean }).optional) || (result.effects.at(-1)?.type === "discardChoose" && /^(?:search your library\b|return ~ from your graveyard to your hand$|put an? \+1\/\+1 counter on (?:~|him|her)$|each opponent discards a card$)/i.test(m[1]!)) || (result.effects.at(-1)?.type === "blinkSelf" && (result.effects.at(-1) as { transformed?: boolean }).transformed))) {
    c.pendingPaid = result.effects.length;
    // Scarlet Spider, Kaine : « If you do, put a +1/+1 counter on him » : la source (seul un objet non nommé serait « it »).
    const paye = result.effects.at(-1);
    s = c.s = (m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1)).replace(/^(Put an? \+1\/\+1 counter on) (?:him|her)$/, "$1 ~");
    // Madame Null : « put that many +1/+1 counters on it » : autant que de points de vie payés.
    if (paye?.type === "mayPayCost" && paye.cost.lifeOf !== undefined) s = c.s = s.replace(/^Put that many (\+1\/\+1|-1\/-1|[a-z]+) counters on (.+)$/i, "Put a number of $1 counters on $2 equal to the amount of life paid this way");
  }
  // Gutsplitter Gang : « you may blight 2. If you don't, you lose 3 life. »
  if ((m = /^if you don't, (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "mayPayCost") {
    const inner = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, c.cardName);
    if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0) {
      result.effects.push(...inner.effects.map((e) => ({ ...e, ifPaid: false })));
      return true;
    }
  }
  // Giant Opportunity : « You may sacrifice two Foods. If you do, … Otherwise, create three Food tokens. » (seulement si le coût facultatif n'a pas été payé).
  if ((m = /^otherwise, (.+)$/i.exec(s)) && result.effects.some((e) => e.type === "mayPayCost") && result.effects.at(-1)?.ifPaid) {
    const inner = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, c.cardName);
    if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0) {
      result.effects.push(...inner.effects.map((e) => ({ ...e, ifPaid: false })));
      return true;
    }
  }
  // Springheart Nantuko : « If you do, create a token that's a copy of that creature. If you didn't create a token this way, create … » : seulement si le
  // paiement facultatif n'a pas eu lieu (le jeton copie est créé dès que le coût est payé, même d'après la dernière information connue, 608.2h).
  if ((m = /^if you didn't create a token this way, (.+)$/i.exec(s)) && result.effects.some((e) => e.type === "mayPayMana") && result.effects.at(-1)?.ifPaid && result.effects.at(-1)?.type === "copyEquipped") {
    const inner = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, c.cardName);
    if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0) {
      result.effects.push(...inner.effects.map((e) => ({ ...e, ifPaid: false })));
      return true;
    }
  }
  // Tevesh Szat, Doom of Fools : « … then draw another card if the sacrificed permanent was a commander » (suite d'un sacrifice facultatif).
  if ((m = /^(?:then )?draw (another|an additional) card if the sacrificed (?:permanent|creature) was a commander$/i.exec(s)) && result.effects.some((e) => e.type === "mayPayCost")) {
    result.effects.push({ type: "draw", who: "you", count: 1, ifPaid: true, ifSacrificedCommander: true } as Effect);
    return true;
  }
  // Après « you may pay … {E} » : « gain control of it » (Confiscation Coup), « return it from your graveyard to the battlefield » (Jolted Awake) : la dernière cible.
  if (c.pendingPaid !== null && /^gain control of (?:it|that permanent)$/i.test(s) && result.targets.at(-1)?.permanent) {
    result.effects.push({ type: "takeControl", target: result.targets.length - 1, duration: "forever" });
    return true;
  }
  if (c.pendingPaid !== null && /^return it from your graveyard to the battlefield$/i.test(s) && result.targets.at(-1)?.graveyard) {
    result.effects.push({ type: "fromGraveyard", target: result.targets.length - 1, to: "battlefield" });
    return true;
  }
  // Localized Destruction : « each creature you control with power equal to the amount of {E} paid this way gains indestructible until end of turn ».
  if ((m = /^each creature you control with power equal to (.+?) gains ([a-z ]+) until end of turn$/i.exec(s))) {
    const q = quantityOf(m[1]!, result.targets.length - 1);
    const keywords = keywordList(m[2]!);
    if (q !== null && keywords.length > 0) {
      result.effects.push({ type: "grantAll", filter: { types: ["creature"], notTypes: [], controller: "you" }, keywords, powerEquals: q });
      return true;
    }
  }
  // « If the gift was promised, … » (702.174k) ; « … instead » : la phrase précédente n'a lieu que sans cadeau. « If the gift wasn't promised, … ».
  if ((m = /^if the gift (was|wasn't|was not) promised, (.+)$/i.exec(s))) {
    const not = m[1]!.toLowerCase() !== "was";
    c.pendingGift = { from: result.effects.length, not };
    s = c.s = m[2]!;
    const instead = /^instead,? (.+)$/i.exec(s) ?? /^(.+?),? instead$/i.exec(s);
    if (instead && !not) {
      s = c.s = instead[1]!;
      for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) e.ifGift = false;
    }
    s = c.s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Grow from the Ashes : « search your library for two basic land cards, put them onto the battlefield » : 701.23b, rien n'oblige à trouver
  // une carte dans une zone cachée : « two » se lit comme « up to two ».
  if ((m = /^search your library for (two|three) (basic land cards, put them onto the battlefield(?: tapped)?)$/i.exec(s))) s = c.s = `Search your library for up to ${m[1]!.toLowerCase()} ${m[2]!}`;
  // Monarque (724), initiative (725), donjon terminé (309.7), bénédiction de la cité (702.131, Ocelot Pride) : « If you're the monarch, … », « Then if you have the initiative, … instead ».
  if ((m = /^(?:then )?if you(?:'re| are) (not )?the monarch, (.+)$/i.exec(s)) || (m = /^(?:then )?if you (don't )?have the initiative, (.+)$/i.exec(s)) || (m = /^(?:then )?if you(?:'ve| have) (not )?completed a dungeon, (.+)$/i.exec(s)) || (m = /^(?:then )?if you (don't )?have (?:the city's blessing|an enduring story), (.+)$/i.exec(s))) {
    const which = /monarch/i.test(s) ? "monarch" : /initiative/i.test(s) ? "initiative" : /^(?:then )?if you (?:don't )?have the city's blessing/i.test(s) ? "citysBlessing" : /enduring story/i.test(s) ? "enduringStory" : "completedDungeon";
    const not = !!m[1];
    // Rilsa Rael : « that creature also gets +5/+0 » : « also » ne change rien (la phrase précédente a déjà la même cible).
    let body = m[2]!.replace(/^(that creature|it) also (?=gets? |gains? |has |have )/i, "$1 ");
    const instead = /^instead,? (?:only )?(.+)$/i.exec(body) ?? /^(.+?),? instead$/i.exec(body);
    if (instead) {
      body = instead[1]!;
      if (!not) for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) e.ifDesignation = { which, not: true };
    }
    c.pendingDesignation = { from: result.effects.length, cond: { which, ...(not ? { not: true } : {}) } };
    s = c.s = body.charAt(0).toUpperCase() + body.slice(1);
  }
  // Suffixe : « Draw another card if you've completed a dungeon », « … if you're the monarch ».
  if ((m = /^(.+?),? if you(?:'ve| have) completed a dungeon$/i.exec(s)) || (m = /^(.+?),? if you(?:'re| are) the monarch$/i.exec(s))) {
    c.pendingDesignation = { from: result.effects.length, cond: { which: /monarch/i.test(s) ? "monarch" : "completedDungeon" } };
    s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
  }
  // Regal Sliver : « Slivers you control get +1/+1 until end of turn if you're the monarch. Otherwise, you become the monarch. » (608.2c : la phrase précédente avait la condition).
  if ((m = /^otherwise, (.+)$/i.exec(s))) {
    const before = result.effects.slice(c.previousStart, c.sentenceStart).find((e) => e.ifDesignation && !e.ifDesignation.not)?.ifDesignation;
    if (before) {
      c.pendingDesignation = { from: result.effects.length, cond: { which: before.which, not: true } };
      s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
  }
  // Klothys, God of Destiny : « If it was a land card, add {R} or {G}. Otherwise, you gain 2 life … » (la carte visée par la phrase d'avant).
  if ((m = /^otherwise, (.+)$/i.exec(s))) {
    const avant = result.effects.slice(c.previousStart, c.sentenceStart);
    const cond2 = avant[0]?.ifTargetIs;
    if (cond2?.cardType && !cond2.not && result.targets[cond2.target]?.graveyard && avant.every((e) => e.ifTargetIs === cond2)) {
      // Misfortune Teller : « If it was a creature card, … If it was a land card, … Otherwise, … » : aucun des types nommés avant.
      const types = [...new Set(result.effects.flatMap((e) => (e.ifTargetIs?.target === cond2.target && e.ifTargetIs.cardType && !e.ifTargetIs.not ? [e.ifTargetIs.cardType] : [])))];
      c.pendingTargetIs = { from: result.effects.length, cond: { ...cond2, cardType: types.length > 1 ? `(?:${types.join("|")})` : types[0]!, not: true } };
      s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
  }
  // Ascendant Spirit : « If this creature is a Warrior, put a flying counter on it and it becomes a Spirit Warrior Angel with base power and toughness 4/4. »
  // (sous-type de la source vérifié à la résolution ; « it » = la source : la suite est lue comme un texte à part).
  if ((m = /^[Ii]f ~ is an? ([A-Z][a-z]+), (.+)$/.exec(s)) && (cond = parseStaticCondition(`~ is a ${m[1]!}`))) {
    const body = m[2]!.replace(/ on it and it /i, " on ~. ~ ").replace(/^it /i, "~ ");
    const rest = parseSpellEffects(`${body.charAt(0).toUpperCase()}${body.slice(1)}.`, c.cardName);
    if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
      for (const e of rest.effects) e.ifCond = cond;
      result.effects.push(...rest.effects);
      return true;
    }
  }
  // Dragon Whelp : « If this ability has been activated four or more times this turn, sacrifice ~ at the beginning of the next end step. »
  if ((m = /^if this ability has been activated (\w+) or more times this turn, (.+)$/i.exec(s)) && NUMBER_WORDS[m[1]!.toLowerCase()]) {
    const rest = parseSpellEffects(`${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1)}.`, c.cardName);
    if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
      for (const e of rest.effects) e.ifActivations = NUMBER_WORDS[m[1]!.toLowerCase()]!;
      result.effects.push(...rest.effects);
      return true;
    }
  }
  // Claim Jumper : « Then if an opponent controls more lands than you, repeat this process once. » : la recherche précédente est refaite une fois, si la condition tient encore (vérifiée à la résolution, `ifCond`).
  if (/^then if an opponent controls more lands than you, repeat this process once$/i.test(s) && result.effects.at(-1)?.type === "search" && (cond = parseStaticCondition("an opponent controls more lands than you"))) {
    result.effects.push({ ...result.effects.at(-1)!, ifCond: cond } as Effect);
    return true;
  }
  // Sigarda's Splendor : « Draw a card if your life total is greater than or equal to the last noted life total for this enchantment. » (suffixe, vérifié à la résolution).
  if ((m = /^(.+?),? if (your life total is .+ the last noted life total for .+)$/i.exec(s)) && (cond = parseStaticCondition(m[2]!))) {
    c.pendingCond = { from: result.effects.length, cond };
    s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
  }
  // Battle Angels of Tyr : « Draw a card if that player has more cards in hand than each other player. » (le joueur blessé, comparé à tous les autres).
  if ((m = /^(?:then )?(.+?),? if that player (has more (life|cards in hand) than|controls more (lands) than) each other player$/i.exec(s))) {
    const stat = (m[3] ?? m[4])!.toLowerCase() === "life" ? "life" : m[3] ? "hand" : "lands";
    const inner = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, c.cardName);
    if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0) {
      result.effects.push(...inner.effects.map((e) => ({ ...e, ifEventPlayerMost: stat }) as Effect));
      return true;
    }
  }
  // Sigarda's Splendor : « Then note your life total. »
  if (/^(?:then )?note your life total$/i.test(s)) {
    result.effects.push({ type: "noteLife" });
    return true;
  }
  // Beza, the Bounding Spring : « Create a Treasure token if an opponent controls more lands than you. » (suffixe : un adversaire a plus de terrains, de PV, de cartes en main…).
  if ((m = /^(.+?),? if (an opponent (?:controls|has) more .+? than you)$/i.exec(s)) && (cond = parseStaticCondition(m[2]!))) {
    c.pendingCond = { from: result.effects.length, cond };
    s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
  }
  // Emeritus of Truce : « Then if an opponent controls more creatures than you, ~ becomes prepared. » (condition en tête, vérifiée à la résolution, `ifCond`).
  if ((m = /^(?:then )?if (an opponent (?:controls|has) more .+? than you), (.+)$/i.exec(s)) && (cond = parseStaticCondition(m[1]!))) {
    // « ~ becomes prepared » est lu par un lecteur placé avant celui-ci (compteurs-reflexes) : l'effet est donc posé ici avec sa condition.
    if (/^(?:~|it) becomes prepared$/i.test(m[2]!)) {
      result.effects.push({ type: "becomePrepared", ifCond: cond });
      return true;
    }
    c.pendingCond = { from: result.effects.length, cond };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Sab-Sunen : « Then if it has an odd number of counters on it, draw two cards. » (la source, vérifiée à la résolution, `ifCond`).
  if ((m = /^(?:then )?if (?:it|~) has an? (?:odd|even) number of counters on (?:it|~), (.+)$/i.exec(s)) && (cond = parseStaticCondition(s.replace(/^(?:then )?if /i, "").replace(/,.*$/, "")))) {
    c.pendingCond = { from: result.effects.length, cond };
    s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
  }
  // Chalice of Life : « Then if you have at least 10 life more than your starting life total, transform ~. » (vérifié à la résolution, `ifCond`).
  if ((m = /^(?:then )?if (you have at least \d+ life more than your starting life total), (.+)$/i.exec(s)) && (cond = parseStaticCondition(m[1]!))) {
    c.pendingCond = { from: result.effects.length, cond };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Cloud, Ex-SOLDIER : « Then if ~ has power 7 or greater, create two Treasure tokens. » (la force de la source à la résolution, `ifCond`).
  // Jor Kadeen : « Then if ~'s power is 4 or greater, draw a card. »
  if ((m = /^(?:then )?if ~(?: has power|'s power is) (\d+) or greater, (.+)$/i.exec(s))) {
    c.pendingCond = { from: result.effects.length, cond: { kind: "selfPower", min: parseInt(m[1]!, 10) } };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Coveted Prize, Cecily : « If you have a full party, you may cast a spell … without paying its mana cost. » : condition de `parseStaticCondition`, vérifiée à la résolution (`ifCond`) ; le lancer est lu par `lancer-gratuit.ts`.
  if ((m = /^(?:then )?if (.+?), (you may (?:cast|play(?! the exiled card)) .+ without paying (?:its|their) mana costs?)$/i.exec(s)) && !/^(?:it's|that|the exiled|they're)\b/i.test(m[1]!) && (cond = parseStaticCondition(m[1]!))) {
    c.pendingCond = { from: result.effects.length, cond };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Dose of Dawnglow : « Then if it isn't your main phase, blight 2. » (vérifié à la résolution, `ifCond`).
  if ((m = /^(?:then )?if (it isn't your main phase), (.+)$/i.exec(s)) && (cond = parseStaticCondition(m[1]!))) {
    const inner = parseSpellEffects(`${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1)}.`, c.cardName);
    if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0) {
      result.effects.push(...inner.effects.map((e) => ({ ...e, ifCond: cond! })));
      return true;
    }
  }
  // « If the sacrificed creature was a Human, … », « … if the sacrificed creature was red » : l'objet sacrifié pour le coût, tel qu'il était (608.2h).
  // « … instead » (Nasty End, Agency Coroner) : la phrase d'avant n'a lieu que sinon.
  if ((m = /^if the sacrificed (?:creature|permanent|artifact) was ((?:an? )?[A-Za-z]+), (.+)$/i.exec(s)) || (m = /^(.+) if the sacrificed (?:creature|permanent|artifact) was ((?:an? )?[A-Za-z]+)$/i.exec(s))) {
    const tete = /^if /i.test(s);
    const was = sacrificeEtait(tete ? m[1]! : m[2]!);
    const corps = (tete ? m[2]! : m[1]!).replace(/,? instead$/i, "");
    const instead = / instead$/i.test(s);
    // Minsc & Boo : « When you do, … X damage …, where X is that creature's power. If the sacrificed creature was a Hamster, draw X cards. » : la suite appartient à la capacité réflexe, avec le même X.
    const reflexe = result.effects.at(-1);
    if (was && reflexe?.type === "reflexive") {
      const premier = reflexe.effects.effects.at(-1);
      const suite = /^draw X cards$/i.test(corps) && !instead && premier?.type === "damage" && typeof premier.amount === "object" ? premier.amount : null;
      if (!suite) return false;
      reflexe.effects.effects.push({ type: "draw", who: "you", count: suite, ifSacrificed: was });
      return true;
    }
    const inner = was && !(instead && c.previousStart >= c.sentenceStart) ? parseSpellEffects(`${corps.charAt(0).toUpperCase()}${corps.slice(1)}.`, c.cardName) : null;
    if (was && inner && inner.unknown.length === 0 && inner.effects.length > 0 && Object.keys(inner).length === 3 && (inner.targets.length === 0 || result.targets.length === 0)) {
      if (instead) for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) e.ifSacrificed = { ...was, not: true };
      result.targets.push(...inner.targets);
      result.effects.push(...inner.effects.map((e) => ({ ...e, ifSacrificed: was })));
      return true;
    }
  }
  // Spawn of Mayhem : « Then if you have 10 or less life, put a +1/+1 counter on this creature. » (vérifié à la résolution, `ifCond`).
  // Faith's Shield : « Fateful hour — If you have 5 or less life, instead you and each permanent you control gain protection … » : la phrase d'avant n'a lieu que sinon (608.2e).
  if ((m = /^(?:fateful hour — )?(?:then )?if (you have \w+ or (?:less|more) life), (?!you win the game)(.+)$/i.exec(s)) && (cond = parseStaticCondition(m[1]!))) {
    c.pendingCond = { from: result.effects.length, cond };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    const instead = /^instead,? (.+)$/i.exec(s) ?? /^(.+?),? instead$/i.exec(s);
    if (instead && c.previousStart < c.sentenceStart) {
      s = c.s = instead[1]!.charAt(0).toUpperCase() + instead[1]!.slice(1);
      for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) if (!e.ifCond) e.ifCond = { kind: "not", cond };
    }
  }
  // Amped Raptor : « Then if you cast it from your hand, … » (le permanent source a été lancé depuis la main).
  if ((m = /^(?:then )?if (?:you cast (?:it|~) from your hand|(?:~|this spell) was cast from your hand), (.+)$/i.exec(s))) {
    c.pendingFromHand = result.effects.length;
    s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
  }
  // Delayed Blast Fireball : « If this spell was cast from exile, it deals 5 damage to … instead. » : la phrase d'avant n'a lieu que si le sort
  // n'a pas été lancé depuis l'exil (608.2e, condition niée), la nouvelle seulement s'il l'a été.
  if ((m = /^(?:then )?if (?:~|this spell|it) was cast from exile, (.+)$/i.exec(s))) {
    c.pendingFromExile = result.effects.length;
    s = c.s = m[1]!;
    const instead = /^instead (.+)$/i.exec(s) ?? /^(.+?),? instead$/i.exec(s);
    if (instead) {
      s = c.s = instead[1]!;
      for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) e.ifCastFromExile = false;
    }
    s = c.s = s.replace(/^it\b/i, "~");
    s = c.s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Ruthless Negotiation, Moment of Glory, Esper Origins : « If ~ was cast from a graveyard, (also) … » : seulement si le sort a été lancé depuis le cimetière (flashback, escape…).
  if ((m = /^(?:then )?if (?:~|this spell|it) was cast from a graveyard, (?:also )?(.+)$/i.exec(s)) && !/\bcopy ~/i.test(m[1]!)) {
    c.pendingFromGraveyard = result.effects.length;
    s = c.s = m[1]!.replace(/^it\b/i, "~");
    // Increasing Ambition : « If this spell was cast from a graveyard, instead search your library for two cards … » : la phrase d'avant n'a lieu que sinon (608.2e).
    const autrement = /^instead (.+)$/i.exec(s) ?? /^(.+?),? instead$/i.exec(s);
    if (autrement) {
      s = c.s = autrement[1]!;
      for (const e of result.effects.slice(c.previousStart, c.sentenceStart)) e.ifCastFromGraveyard = false;
    }
    s = c.s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Addendum : « If you cast this spell during your main phase, … » (Unbreakable Formation).
  if ((m = /^(?:addendum — )?if you cast ~ during your main phase, (.+)$/i.exec(s))) {
    c.pendingMainPhase = result.effects.length;
    s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    // Might of Old Krosa : « If you cast this spell during your main phase, that creature gets +4/+4 until end of turn instead » :
    // la phrase d'avant n'a lieu que sinon (608.2e).
    const instead = /^(.+?),? instead$/i.exec(s);
    if (instead && c.previousStart < c.sentenceStart) {
      s = c.s = instead[1]!;
      c.pendingMainPhaseInstead = { from: c.previousStart, to: c.sentenceStart };
    }
  }
  // « … put a +1/+1 counter on each of those creatures and they gain vigilance until end of turn » : les créatures de l'effet précédent.
  const previous = result.effects.at(-1);
  if (
    previous?.type === "grantAll" &&
    (m = /^put a \+1\/\+1 counter on each of those (?:creatures|permanents)(?: and they gain (.+?) until end of turn)?$/i.exec(s)) &&
    keywordList(m[1] ?? "").every(knownKeyword)
  ) {
    result.effects.push({ type: "counterAll", filter: previous.filter, kind: "+1/+1", count: 1 });
    if (m[1]) result.effects.push({ type: "grantAll", filter: previous.filter, keywords: keywordList(m[1]) });
    return true;
  }
  // Blasphemous Edict : « You may pay {B} rather than pay ~'s mana cost if there are thirteen or more creatures on the battlefield. »
  if ((m = new RegExp(`^you may pay ((?:\\{[^}]+\\})+) rather than pay ~'s mana cost if there are ${NUM} or more ([a-z ]+) on the battlefield$`, "i").exec(s)) && typeof amount(m[2]!) === "number" && parsePermanentFilter(m[3]!)) {
    result.alternativeCost = m[1]!;
    result.alternativeIfOnBattlefield = { filter: parsePermanentFilter(m[3]!)!, atLeast: amount(m[2]!) as number };
    return true;
  }
  if ((m = /^you may pay ((?:\{[^}]+\})+) rather than pay ~'s mana cost$/i.exec(s))) {
    result.alternativeCost = m[1]!;
    return true;
  }
  // « If the {1}{B} cost was paid, an opponent draws a card. » : seulement quand le coût alternatif est payé.
  if ((m = /^if the ((?:\{[^}]+\})+) cost was paid, (.+)$/i.exec(s))) {
    if (!options.alternative) return true;
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  if ((m = /^if that creature is an? ([A-Z][a-z]+), it deals damage equal to its power to each opponent$/i.exec(s)) && result.effects.at(-1)?.type === "revealUntil") {
    result.effects.push({ type: "revealedDamagesOpponents", subtype: m[1]! });
    return true;
  }
  // Springbloom Druid : « You may sacrifice a land. If you do, search … » (le « may » est porté par la capacité).
  // Ingenious Prodigy : « you may remove a +1/+1 counter from it. If you do, draw a card. » (la condition « if ~ has one or more +1/+1 counters »
  // du déclencheur, revérifiée à la résolution, garantit le retrait).
  const prevEffect = result.effects.at(-1);
  // Marit Lage's Slumber : « sacrifice ~. If you do, create … » (« abandon this scheme. If you do, … » de même, 701.33) : la suite n'a lieu que si ~ a bien été sacrifiée (`ifPaid`, posé par `sacrificeSelf`).
  if ((m = /^if you do, (.+)$/i.exec(s)) && (prevEffect?.type === "sacrificeSelf" || prevEffect?.type === "abandonScheme")) {
    const rest = c.readAlone(m[1]!);
    if (rest && rest.targets.length === 0) {
      for (const e of rest.effects) result.effects.push({ ...e, ifPaid: true });
      return true;
    }
  }
  // Victimize : les cartes choisies reviennent ensemble, seulement si une créature a bien été sacrifiée (`ifPaid`).
  if ((m = /^if you do, return the chosen cards to the battlefield( tapped)?$/i.exec(s)) && prevEffect?.type === "sacrifice" && c.chosenGroup.length > 0) {
    for (const t of c.chosenGroup) result.effects.push({ type: "fromGraveyard", target: t, to: "battlefield", ...(m[1] ? { tapped: true } : {}), ifPaid: true });
    return true;
  }
  if ((m = /^if you do, (.+)$/i.exec(s)) && (prevEffect?.type === "sacrifice" || prevEffect?.type === "life" || (prevEffect?.type === "counterSelf" && prevEffect.count < 0))) {
    s = c.s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
  }
  return false;
}
