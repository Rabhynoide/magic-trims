/**
 * Phrases reformulées et conditions de tête
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : réécritures de la phrase (Jolrael, Lisette), choix du méchant, pile ou face, clash, votes, lignes de table de dé et phrases de suite attendues.
 * Effets produits : `token`, `discardChoose`, `copySelfOrLandType`, `villainousChoice`, `exileTop`, `takeControlChosen`, `shuffleOwnCreature`, `faceDownBattlefield`, `turnFaceDown`, `exileGraveyard`, `mill`, `goadChosenName`, `chaosEnsues`, `preventDamage`, `counterTarget`, `reflectPrevented`, `damage`.
 */
import { parseActivatedLine } from "../activated.js";
import { flashbackCompose, kickerInfo } from "../statics.js";
import type { CardData } from "../types.js";
import { amount, escapeRe, HARMLESS, parsePermanentFilter, playerTarget } from "../effects-filters.js";
import { parseToken } from "../effects-helpers.js";
import { parsePumpSentence } from "../effects-pump.js";
import type { Effect, TargetSpec, VillainFacing } from "../effects-types.js";
import { parseSpellEffects } from "../effects.js";
import { parseStaticLine } from "../statics.js";
import { lireStatiquesEnDernier } from "../statics-directes.js";
import { NUMBER_WORDS, NUM } from "../text.js";
import { lireRaccord } from "../raccord.js";
import type { Lecture } from "./contexte.js";
import { villainFacing, villainOptions } from "./outils.js";

/** Phrases reformulées et conditions de tête : réécritures de la phrase (Jolrael, Lisette), choix du méchant, pile ou face, clash, votes, lignes de table de dé et phrases de suite attendues. */
export function lireTete(c: Lecture): boolean {
  const { cardName, result, target, chosenSource, sentences, followUps } = c;
  let { s } = c;
  const { sentence } = c;
  let um: RegExpExecArray | null;
  // Jolrael : « Until end of turn, creatures you control have base power and toughness X/X, where X is … » : l'ordre habituel.
  {
    const jm = /^until end of turn, ((?:target )?[a-z ]+?) (have|has) base power and toughness (\d+|X)\/(\d+|X)(, where X is .+)?$/i.exec(s);
    if (jm) s = c.s = `${jm[1]!} ${jm[2]!} base power and toughness ${jm[3]!}/${jm[4]!} until end of turn${jm[5] ?? ""}`;
  }
  // Lisette, Dean of the Root : « put a +1/+1 counter on each creature you control and those creatures gain trample until end of turn » : deux effets
  // sur le même groupe (fixé à la résolution, 611.2c).
  {
    const lm = /^((?:if you do, )?put an? (?:\+1\/\+1|[a-z]+) counter on each (.+?)) and (?:those creatures|they) gain ([a-z ,]+?) until end of turn$/i.exec(s);
    if (lm && /creatures?/i.test(lm[2]!)) {
      const kw = lm[3]!;
      const group = lm[2]!.replace(/^creature\b/i, "creatures");
      const sub = parseSpellEffects(`${lm[1]!.replace(/^if you do, /i, "")}. ${group.charAt(0).toUpperCase()}${group.slice(1)} gain ${kw} until end of turn.`, cardName);
      if (sub.unknown.length === 0 && sub.targets.length === 0 && sub.effects.length === 2) {
        const ifPaid = /^if you do, /i.test(lm[1]!) && result.effects.some((e) => e.type === "payEnergy");
        for (const e of sub.effects) result.effects.push(ifPaid ? ({ ...(e as object), ifPaid: true } as Effect) : e);
        return true;
      }
    }
  }
  // Entrapment Maneuver : « Target player sacrifices an attacking creature of their choice. You create X 1/1 white Soldier creature tokens, where X is that creature's toughness. »
  {
    const em = /^(?:you )?create X (.+? tokens?), where X is that creature's (power|toughness)$/i.exec(s);
    const prevSac = result.effects.at(-1);
    if (em && prevSac?.type === "sacrificeMany" && prevSac.count === 1 && parseToken(em[1]!)) {
      result.effects.push({ type: "token", count: { q: { sacrificed: em[2]!.toLowerCase() as "power" | "toughness" } }, token: parseToken(em[1]!)!, tapped: false });
      return true;
    }
  }
  // Conformer Shuriken : « If that creature has greater power than ~, put a number of +1/+1 counters on ~ equal to the difference. » (la cible précédente ;
  // la différence vaut 0 si sa force n'est pas supérieure : aucun marqueur).
  if (/^if that creature has greater power than (?:~|this creature), put a number of \+1\/\+1 counters on (?:~|this creature) equal to the difference$/i.test(s) && result.targets.at(-1)?.permanent) {
    result.effects.push({ type: "counterSelf", kind: "+1/+1", count: 1, times: { q: { powerDifference: result.targets.length - 1 } } });
    return true;
  }
  // Aradesh, the Founder : « If that creature's power is 4 or greater, draw a card. » (la créature de l'événement, sans cible).
  {
    const ep = /^if that creature's power is (\d+) or greater, (.+)$/i.exec(s);
    if (ep && result.targets.length === 0) {
      const sub = parseSpellEffects(`${ep[2]!.charAt(0).toUpperCase()}${ep[2]!.slice(1)}.`, cardName);
      if (sub.unknown.length === 0 && sub.targets.length === 0 && sub.effects.length > 0) {
        for (const e of sub.effects) result.effects.push({ ...e, ifEventPower: { min: parseInt(ep[1]!, 10) } });
        return true;
      }
    }
    // Anax, Hardened in the Forge : « create a 1/1 … token …. If the creature had power 4 or greater, create two of those tokens instead. » (608.2e).
    const plus = /^if (?:the|that) creature had power (\d+) or greater, create (\w+) of those tokens instead$/i.exec(s);
    const jeton = result.effects.at(-1);
    const nombre = plus ? amount(plus[2]!) : undefined;
    if (plus && jeton?.type === "token" && result.effects.length === 1 && result.targets.length === 0 && typeof nombre === "number" && !Number.isNaN(nombre)) {
      const min = parseInt(plus[1]!, 10);
      result.effects.push({ ...jeton, count: nombre, ifEventPower: { min } });
      jeton.ifEventPower = { min, not: true };
      return true;
    }
  }
  // Treebeard, Nykthos Paragon : « put that many +1/+1 counters on target Halfling or Treefolk / each creature you control » (autant que de PV gagnés, `eventAmount`) :
  // la phrase est lue avec « three », puis la quantité est remplacée par celle de l'événement.
  {
    const cm = /^put that many (\+1\/\+1|-1\/-1|\w+) counters on ((?:target|each) .+)$/i.exec(s);
    if (cm && result.targets.length === 0 && result.effects.length === 0) {
      const sub = parseSpellEffects(`Put three ${cm[1]!} counters on ${cm[2]!}.`, cardName);
      const e = sub.effects[0];
      if (sub.unknown.length === 0 && sub.effects.length === 1 && e && (e.type === "counterTarget" || e.type === "counterAll")) {
        for (const t of sub.targets) result.targets.push(t);
        result.effects.push(e.type === "counterTarget" ? { ...e, x: "event" } : { ...e, count: "event" });
        return true;
      }
    }
  }
  // Zaffai, Reject Imperfection, Sound the Trumpets : « If that spell's mana value is 5 or greater / was 3 or less, … » (le sort de l'événement, sans cible ; valeur relevée dans l'historique de lancers).
  {
    const sv = /^if that spell(?:'s mana value (?:is|was)| has mana value) (\d+) or (greater|more|less), (.+)$/i.exec(s);
    // Prismari Pianist : « … create three of those tokens instead » : autant de jetons de la phrase d'avant, qui n'a lieu que sinon.
    const autant = sv && /greater|more/i.test(sv[2]!) ? /^create (\w+) of those tokens instead$/i.exec(sv[3]!) : null;
    const jetons = result.effects.at(-1);
    if (sv && autant && jetons?.type === "token" && typeof amount(autant[1]!) === "number" && !Number.isNaN(amount(autant[1]!))) {
      const n = parseInt(sv[1]!, 10);
      result.effects.push({ ...jetons, count: amount(autant[1]!), ifEventSpellMv: { min: n } });
      jetons.ifEventSpellMv = { max: n - 1 };
      return true;
    }
    if (sv && result.targets.length === 0) {
      const sub = parseSpellEffects(`${sv[3]!.charAt(0).toUpperCase()}${sv[3]!.slice(1)}.`, cardName);
      if (sub.unknown.length === 0 && sub.targets.length === 0 && sub.effects.length > 0) {
        const n = parseInt(sv[1]!, 10);
        for (const e of sub.effects) result.effects.push({ ...e, ifEventSpellMv: /less/i.test(sv[2]!) ? { max: n } : { min: n } });
        return true;
      }
    }
  }
  // Andúril, Flame of the West : « If that creature is legendary, instead create two of those tokens that are tapped and attacking. »
  // (la créature de l'événement) : les jetons de la phrase d'avant ne sont créés que sinon (608.2e) ; ceux-ci attaquent (508.4).
  {
    const lg = /^if that creature is legendary, instead create (\w+) of those tokens(?: that are)? (tapped and attacking|tapped)$/i.exec(s);
    const prev = result.effects.at(-1);
    const n = lg ? amount(lg[1]!) : undefined;
    if (lg && prev?.type === "token" && c.previousStart === result.effects.length - 1 && result.targets.length === 0 && typeof n === "number" && Number.isInteger(n)) {
      if (!prev.ifEventLegendary) prev.ifEventLegendary = { not: true };
      const { ifEventLegendary: _l, ...base } = prev;
      result.effects.push({ ...base, count: n, tapped: true, ...(/attacking/i.test(lg[2]!) ? { attacking: true } : {}), ifEventLegendary: {} });
      return true;
    }
  }
  // Ukkima, Stalking Shadow : « it deals X damage to target player and you gain X life, where X is its power » (la créature de l'événement, dernières informations connues : 608.2h).
  if ((um = /^(?:it|~) deals (?:X damage to|damage equal to its (?:power|toughness) to) (target player|target opponent) and you gain (?:X life, where X is|life equal to) its (power|toughness)$/i.exec(s)) && result.targets.length === 0) {
    const stat = um[2]!.toLowerCase() as "power" | "toughness";
    const t = target(playerTarget(um[1]!));
    result.effects.push({ type: "damage", target: t, amount: { q: { stat, of: "event" } }, fromEvent: true }, { type: "life", who: "you", amount: { q: { stat, of: "event" } } });
    return true;
  }
  // Bladegriff Prototype : « destroy target nonland permanent of that player's choice that one of your opponents controls » (le joueur blessé choisit la cible).
  if (/^destroy target nonland permanent of that player's choice that one of your opponents controls$/i.test(s) && result.targets.length === 0) {
    const t = target({ label: "permanent non-terrain d'un adversaire (au choix du joueur blessé)", permanent: { types: [], notTypes: ["land"], controller: "opponent" }, chosenByEvent: true });
    result.effects.push({ type: "destroy", target: t });
    return true;
  }
  // Lukka, Wayward Bonder : « If a creature card was discarded this way, draw two cards instead. »
  const lukka = new RegExp(`^if an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker|nonland) card was discarded this way, draw ${NUM} cards instead$`, "i").exec(s);
  if (lukka && result.effects.at(-1)?.type === "discardChoose" && (result.effects.at(-1) as Extract<Effect, { type: "discardChoose" }>).thenDraw) {
    (result.effects.at(-1) as Extract<Effect, { type: "discardChoose" }>).thenDrawIfType = { type: lukka[1]!.toLowerCase(), count: amount(lukka[2]!) as number };
    return true;
  }
  // Lightning Runner : « If you pay, untap …, and after this phase, there is an additional combat phase » : la seconde moitié dépend aussi du paiement.
  if (/^after this phase, there is /i.test(s) && result.effects.at(-1)?.ifPaid && !c.group) c.pendingPaid = result.effects.length;
  // The Flood of Mars : « If it's a creature, it becomes a copy of this creature. If it's a land, it becomes an Island in addition to its other types. »
  if (/^if it's a creature, it becomes a copy of ~$/i.test(s) && result.targets.at(-1)?.permanent && /^if it's a land, it becomes an? ([A-Z][a-z]+) in addition to its other types\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    const sub = /^if it's a land, it becomes an? ([A-Z][a-z]+) in addition/i.exec(sentences[sentences.indexOf(sentence) + 1]!.trim())![1]!;
    result.effects.push({ type: "copySelfOrLandType", target: result.targets.length - 1, landSubtype: sub });
    followUps.push(/^if it's a land, it becomes an? [a-z]+ in addition to its other types$/i);
    return true;
  }
  // Choix scélérat (701.55) : « Each opponent faces a villainous choice — A, or B. » Chaque option est lue seule ; ses effets portent `villain`.
  {
    // « Each opponent faces a villainous choice — Each artifact creature … » : pas un mot de capacité (retiré à tort par `stripAbilityWord`).
    const v = /^(?:then )?(.*?)\s*\bfaces? a villainous choice — (.+)$/i.exec(/\bvillainous choice — /i.test(s) ? s : sentence.replace(/\.$/, ""));
    const facing = v ? villainFacing(v[1]!) : null;
    if (v && facing) {
      const options = villainOptions(v[2]!, cardName);
      if (options) {
        const index = result.effects.length;
        const f: VillainFacing = facing === "previousOwner" ? { ownerOf: result.targets.length - 1 } : facing === "target" ? { target: target(playerTarget(v[1]!.replace(/^then /i, "")) as TargetSpec) } : facing === "mostLife" ? (c.pendingMostLife ? "mostLife" : "event") : facing;
        if (facing !== "previousOwner" || result.targets.length > 0) {
          c.pendingMostLife = false;
          result.effects.push({ type: "villainousChoice", facing: f, labels: [options[0].text, options[1].text] });
          for (const [k, o] of options.entries())
            for (const e of o.effects) {
              const w = e as { who?: unknown };
              if (w.who === "event") w.who = { villain: index, option: k };
              else e.villain = { index, option: k };
              result.effects.push(e);
            }
          return true;
        }
      }
    }
    // Ingest (702.115a) : « that player exiles the top card of their library ».
    const mx = new RegExp(`^(?:that player|they) exiles? the top (?:${NUM} cards|(card)) of their library$`, "i").exec(s);
    if (mx && (mx[2] || typeof amount(mx[1]!) === "number")) {
      result.effects.push({ type: "exileTop", who: "event", count: mx[2] ? 1 : (amount(mx[1]!) as number) });
      return true;
    }
    if (/^gain control of a creature of your choice that player controls until end of turn$/i.test(s.replace(/^you /i, ""))) {
      result.effects.push({ type: "takeControlChosen", who: "event" });
      return true;
    }
    if (/^if you gain control of a creature this way, tap it, and it's attacking that player$/i.test(s) && result.effects.at(-1)?.type === "takeControlChosen") {
      (result.effects.at(-1) as Extract<Effect, { type: "takeControlChosen" }>).attacking = true;
      return true;
    }
    if (/^(?:they|that player) shuffles? another creature they own into their library$/i.test(s)) {
      result.effects.push({ type: "shuffleOwnCreature", who: "event" });
      return true;
    }
    let mf: RegExpExecArray | null;
    // Face cachée (708) : Missy, The Cyber-Controller, Cybership, Death in Heaven, Cyber Conversion.
    if ((mf = /^return it to the battlefield under your control face down( and tapped)?$/i.exec(s))) {
      result.effects.push({ type: "faceDownBattlefield", from: "event", ...(mf[1] ? { tapped: true } : {}) });
      return true;
    }
    if (/^put all creature cards milled this way onto the battlefield face down under your control$/i.test(s) && result.effects.at(-1)?.type === "mill") {
      result.effects.push({ type: "faceDownBattlefield", from: "milledThisWay" });
      return true;
    }
    if (/^put all creature cards exiled with (?:~|this (?:enchantment|saga|artifact|creature)) onto the battlefield face down under your control$/i.test(s)) {
      result.effects.push({ type: "faceDownBattlefield", from: "exiledWith" });
      return true;
    }
    if ((mf = new RegExp(`^put the top ${NUM} cards? of that player's library onto the battlefield face down under your control$`, "i").exec(s)) && typeof amount(mf[1]!) === "number") {
      result.effects.push({ type: "faceDownBattlefield", from: { top: amount(mf[1]!) as number } });
      return true;
    }
    if (/^turn target creature face down$/i.test(s)) {
      result.effects.push({ type: "turnFaceDown", target: target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }) });
      return true;
    }
    // « It's a 2/2 Cyberman artifact creature. » / « They're 2/2 Cyberman artifact creatures. » après une mise face cachée.
    {
      const last = result.effects.at(-1);
      const fd = /^(?:it's an?|they're) (\d+)\/(\d+) ((?:[A-Z][a-z]+ )*)(artifact )?creatures?$/.exec(s.charAt(0).toLowerCase() + s.slice(1));
      if (fd && (last?.type === "faceDownBattlefield" || last?.type === "turnFaceDown")) {
        last.as = { types: fd[4] ? ["Artifact"] : [], subtypes: fd[3]!.trim().split(/\s+/).filter(Boolean), power: parseInt(fd[1]!, 10), toughness: parseInt(fd[2]!, 10) };
        return true;
      }
    }
    // Death in Heaven : « Target player mills two cards, then exiles their graveyard » : le même joueur.
    if (/^exiles their graveyard$/i.test(s) && result.effects.at(-1)?.type === "mill") {
      result.effects.push({ type: "exileGraveyard", who: (result.effects.at(-1) as Extract<Effect, { type: "mill" }>).who });
      return true;
    }
    if (/^choose a creature card name$/i.test(s) && /^goad all creatures with a name chosen for (?:~|this enchantment|this saga)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "goadChosenName" });
      followUps.push(/^goad all creatures with a name chosen for (?:~|this enchantment|this saga)$/i);
      return true;
    }
    if (/^chaos ensues$/i.test(s)) {
      result.effects.push({ type: "chaosEnsues" });
      return true;
    }
    // Your Inescapable Doom : « If two or more players are tied for highest life total, you choose one. » : rappel de l'égalité, déjà tranchée
    // par le contrôleur à la résolution (`mostLifeOpponent`).
    if (/^if two or more players are tied for (?:the )?(?:most life|highest life total), you choose one$/i.test(s) && JSON.stringify(result.effects).includes('"mostLifeOpponent"')) return true;
    // The Master, Gallifrey's End : « choose an opponent with the most life among your opponents. That player faces a villainous choice … ».
    if (/^choose an opponent with the (?:most life|highest life total) among your opponents$/i.test(s)) {
      // The Mighty Will Fall : « … That player loses 7 life. » : la phrase suivante, lue avec ce joueur pour sujet (`mostLifeOpponent`).
      const next = sentences[sentences.indexOf(sentence) + 1]?.trim().replace(/\.$/, "") ?? "";
      const rest = /^that (?:player|opponent) (?!faces? )(.+)$/i.exec(next);
      if (rest) {
        const sub = parseSpellEffects(`The opponent with the most life among your opponents ${rest[1]!}.`, cardName);
        if (sub.unknown.length === 0 && sub.targets.length === 0 && sub.effects.length > 0) {
          result.effects.push(...sub.effects);
          followUps.push(new RegExp(`^${escapeRe(next)}$`, "i"));
          return true;
        }
      }
      c.pendingMostLife = true;
      return true;
    }
  }
  // Goblin Traprunner : « Flip three coins. » ; Fiery Gambit : « Flip a coin until you lose a flip or choose to stop flipping. »
  if ((um = /^flip (\w+) coins$/i.exec(s)) && NUMBER_WORDS[um[1]!.toLowerCase()] !== undefined) {
    result.effects.push({ type: "flipCoins", count: NUMBER_WORDS[um[1]!.toLowerCase()]! });
    return true;
  }
  if (/^flip a coin until you lose a flip or choose to stop flipping$/i.test(s)) {
    result.effects.push({ type: "flipCoinsUntilLose" });
    return true;
  }
  if (/^if you lose a flip, (?:~|this spell) has no effect$/i.test(s)) {
    result.effects.push({ type: "noEffectIfFlipLost" });
    return true;
  }
  {
    const wins = /^if you win (\w+) or more flips, (.+)$/i.exec(s);
    const n = wins ? NUMBER_WORDS[wins[1]!.toLowerCase()] ?? (/^\d+$/.test(wins[1]!) ? parseInt(wins[1]!, 10) : undefined) : undefined;
    if (wins && n !== undefined && result.effects.some((e) => e.type === "flipCoinsUntilLose")) {
      c.pendingFlip = { from: result.effects.length, result: "win", minWins: n };
      s = c.s = wins[2]!.charAt(0).toUpperCase() + wins[2]!.slice(1);
    }
  }
  // Rakdos, the Showstopper : « Flip a coin for each creature that isn't a Demon, Devil, or Imp. Destroy each creature whose coin comes up tails. »
  if ((um = /^flip a coin for each (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(um[1]!);
    if (filter) {
      result.effects.push({ type: "flipCoinEach", filter });
      return true;
    }
  }
  if (/^destroy each (?:creature|permanent) whose coin comes up tails$/i.test(s) && result.effects.at(-1)?.type === "flipCoinEach") {
    result.effects.push({ type: "destroyCoinTails" });
    return true;
  }
  // Pile ou face (705) : « If you win the flip, … » / « If you lose the flip, … ».
  const flipIf = /^if (?:you|they|that player) (win|lose)s? the flip, (.+)$/i.exec(s);
  if (flipIf && result.effects.some((e) => e.type === "flipCoin")) {
    c.pendingFlip = { from: result.effects.length, result: flipIf[1]!.toLowerCase() as "win" | "lose" };
    s = c.s = flipIf[2]!.charAt(0).toUpperCase() + flipIf[2]!.slice(1);
  }
  // Affrontement : « If you win, … » / « Otherwise, … » (l'affrontement précède dans le même texte).
  const clashIf = /^(?:if you win|(otherwise)), (.+)$/i.exec(s);
  if (clashIf && result.effects.some((e) => e.type === "clash")) {
    c.pendingClash = { from: result.effects.length, result: clashIf[1] ? "lose" : "win" };
    s = c.s = clashIf[2]!.charAt(0).toUpperCase() + clashIf[2]!.slice(1);
  }
  // Run for Your Life : « One or two target creatures each gain haste … They can't be blocked this turn except by creatures with haste » :
  // « They » reprend les cibles (créatures) de la phrase d'avant ; un bonus par cible.
  {
    const they = /^they (get [+-]\d+\/[+-]\d+.*|gain .+ until end of turn|can't be blocked this turn except by creatures with .+|can't block this turn)$/i.exec(s);
    const prevTargets = they && !c.group ? [...new Set(result.effects.slice(c.previousStart, c.sentenceStart).map((e) => (e as { target?: unknown }).target).filter((t): t is number => typeof t === "number"))] : [];
    if (they && prevTargets.length > 1 && prevTargets.every((t) => result.targets[t]?.permanent?.types.includes("creature"))) {
      const one = `Target creature ${they[1]!.replace(/^get /i, "gets ").replace(/^gain /i, "gains ")}`;
      const per = prevTargets.map((t) => parsePumpSentence(one, () => t, () => t));
      if (per.every((e) => e && e.length > 0)) {
        for (const e of per) result.effects.push(...e!);
        return true;
      }
    }
  }
  // 615.5 : suite d'une prévention lue à la phrase d'avant (« You gain life equal to the damage prevented this way », « For each 1 damage
  // prevented this way, put a +1/+1 counter on that creature », « If damage [from a red source] is prevented this way, ~ deals that much damage to … »).
  {
    const prevention = result.effects.at(-1)?.type === "preventDamage" && c.sentenceStart === result.effects.length ? (result.effects.at(-1) as Extract<Effect, { type: "preventDamage" }>) : null;
    let mm: RegExpExecArray | null;
    if (prevention && !c.group) {
      if (/^you gain life equal to the damage prevented this way$/i.test(s)) {
        c.pendingPrevented = { from: result.effects.length, prevention };
        s = c.s = "You gain that much life";
      } else if (/^exile cards from the top of your library equal to the damage prevented this way$/i.test(s)) {
        // Bone Mask : autant de cartes que de blessures prévenues.
        c.pendingPrevented = { from: result.effects.length, prevention };
        s = c.s = "Exile that many cards from the top of your library";
      } else if ((mm = /^for each 1 damage prevented this way, put an? (\S+) counter on that (?:creature|permanent)$/i.exec(s)) && prevention.to?.target !== undefined) {
        prevention.then = [...(prevention.then ?? []), { type: "counterTarget", target: prevention.to.target, kind: mm[1]!, count: 1, x: "event" }];
        return true;
      } else if ((mm = /^for each 1 damage prevented this way, create an? (.+?) token( with .+)?$/i.exec(s)) || (mm = /^create an? (.+?) token( with .+?)? for each 1 damage prevented this way$/i.exec(s))) {
        // Inkshield : « For each 1 damage prevented this way, create a 2/1 … Inkling creature token with flying » = autant de jetons que de blessures prévenues.
        c.pendingPrevented = { from: result.effects.length, prevention };
        s = c.s = `Create that many ${mm[1]!} tokens${mm[2] ?? ""}`;
      } else if ((mm = /^if damage from an? (creature|noncreature) source is prevented this way, ~ deals that much damage to (that creature|the source's controller)$/i.exec(s)) && (mm[1]!.toLowerCase() === "creature") === /^that creature$/i.test(mm[2]!)) {
        // Comeuppance : la source créature reçoit les blessures prévenues ; une autre source : son contrôleur.
        const prev = prevention.then?.find((e) => e.type === "reflectPrevented") as Extract<Effect, { type: "reflectPrevented" }> | undefined;
        const key = mm[1]!.toLowerCase() === "creature" ? "toCreature" : "toController";
        if (prev) prev[key] = true;
        else prevention.then = [...(prevention.then ?? []), { type: "reflectPrevented", [key]: true }];
        return true;
      } else if ((mm = /^when(?:ever)? damage(?: from an? (.+?) source)? is prevented this way(?: this turn)?, (.+)$/i.exec(s))) {
        // 603.7, 615.13 : New Way Forward, Samite Ministration : la suite est une capacité déclenchée, mise sur la pile avec les blessures prévenues.
        const from_ = mm[1] ? chosenSource(`a ${mm[1]} source of your choice`) : undefined;
        const hit = /^~ deals that much damage to that source's controller(?: and (.+))?$/i.exec(mm[2]!);
        const rest = hit ? hit[1] : mm[2]!;
        const read = rest ? c.readAlone(rest) : { effects: [], targets: [] };
        if (from_ !== null && read && result.targets.length === 0) {
          prevention.then = [...(prevention.then ?? []), { type: "reflexive", effects: { targets: read.targets, effects: [...(hit ? [{ type: "damage" as const, target: "event" as const, amount: "event" as const }] : []), ...read.effects], unknown: [] } }];
          if (from_) prevention.thenFrom = from_;
          return true;
        }
      } else if ((mm = /^if damage(?: from an? (.+?) source)? is prevented this way, (.+)$/i.exec(s))) {
        const from_ = mm[1] ? chosenSource(`a ${mm[1]} source of your choice`) : undefined;
        if (from_ !== null) {
          const body = mm[2]!;
          if (/^(?:~|this creature) deals that much damage to (?:that|the) source's controller$/i.test(body)) {
            prevention.then = [...(prevention.then ?? []), { type: "damage", target: "event", amount: "event" }];
            if (from_) prevention.thenFrom = from_;
            return true;
          }
          c.pendingPrevented = { from: result.effects.length, prevention, ...(from_ ? { from_ } : {}) };
          s = c.s = body.charAt(0).toUpperCase() + body.slice(1);
        }
      }
    }
  }
  // Vote : « If grace gets more votes, … », « If condemnation gets more votes or the vote is tied, … », « For each sprout vote, … ».
  if (result.effects.some((e) => e.type === "vote")) {
    const options = result.effects.flatMap((e) => (e.type === "vote" ? e.options : []));
    const voteIf = /^if (.+?) gets more votes( or the vote is tied)?, (.+)$/i.exec(s);
    const before = /^for each (.+?) vote, (.+)$/i.exec(s);
    const after = /^(.+) for each (.+?) vote$/i.exec(s);
    const each = before ? { option: before[1]!, inner: before[2]! } : after ? { option: after[2]!, inner: after[1]! } : null;
    if (voteIf && options.includes(voteIf[1]!.toLowerCase())) {
      c.pendingVote = { from: result.effects.length, option: voteIf[1]!.toLowerCase(), tie: !!voteIf[2] };
      s = c.s = voteIf[3]!.charAt(0).toUpperCase() + voteIf[3]!.slice(1);
    } else if (each && !/^(?:choose a permanent owned by the voter|the voter chooses|each opponent (?:sacrifices|discards)|~ deals \d+ damage to that player) /i.test(`${each.inner} `)) {
      const { option, inner } = each;
      if (options.includes(option.toLowerCase())) {
        c.pendingPerVote = { from: result.effects.length, option: option.toLowerCase(), sentence };
        s = c.s = inner.charAt(0).toUpperCase() + inner.slice(1);
      }
    }
  }
  // Table de dé (706.2) : « 1—9 | Effet. » (tiret long ou court).
  // « 15+ | … » (706.3a) : le résultat N ou plus.
  const row = /^(\d+)(?:\s*[—–-]\s*(\d+)|(\+))? \| (.+)$/.exec(s);
  // Comet, Stellar Pup : « 1 or 2 — … », « 3 — … », « 4 or 5 — … » (lignes de capacité de loyauté liées au dé).
  const rowDash = /^(\d+)(?: or (\d+))? — (.+)$/.exec(s);
  if (c.rollRow?.seule && !c.group) c.rollRow = null;
  // Dissatisfied Customer : « If the result is 3 or less, you lose that much life. » (706.4 : pas de table, la condition ne porte que sur cette phrase).
  const siResultat = /^if the result is (\d+)( or less| or higher| or greater)?, (.+)$/i.exec(s);
  if (siResultat && result.effects.some((e) => e.type === "rollDie")) {
    const n = parseInt(siResultat[1]!, 10);
    c.rollRow = { from: result.effects.length, min: siResultat[2] && /less/i.test(siResultat[2]) ? Number.MIN_SAFE_INTEGER : n, max: siResultat[2] && !/less/i.test(siResultat[2]) ? Number.MAX_SAFE_INTEGER : n, seule: true };
    s = c.s = siResultat[3]!
      .replace(/^(you lose|you gain) that much life$/i, "$1 X life, where X is the result")
      .replace(/^~ deals that much damage to (.+)$/i, "~ deals X damage to $1, where X is the result")
      .replace(/^scry a number of cards equal to the result$/i, "Scry X, where X is the result");
  } else if (!row && rowDash && result.effects.some((e) => e.type === "rollDie")) {
    c.rollRow = { from: result.effects.length, min: parseInt(rowDash[1]!, 10), max: parseInt(rowDash[2] ?? rowDash[1]!, 10) };
    s = c.s = rowDash[3]!;
  } else if (row && result.effects.some((e) => e.type === "rollDie")) {
    c.rollRow = { from: result.effects.length, min: parseInt(row[1]!, 10), max: row[3] ? Number.MAX_SAFE_INTEGER : parseInt(row[2] ?? row[1]!, 10) };
    s = c.s = row[4]!;
  } else if (c.rollRow && !c.rollRow.seule) c.rollRow.from = result.effects.length;
  // Terror, Wrath of God, Damn : « It can't be regenerated » / « They can't be regenerated » / « A creature destroyed this way can't be regenerated » (701.19c) : marque la destruction qui précède.
  if (/^(?:it|they|that creature|those creatures|an? creatures? destroyed this way|creatures destroyed this way) can't be regenerated\.?$/i.test(sentence)) {
    const last = result.effects.at(-1);
    if (last?.type === "destroy" || last?.type === "destroyAll" || last?.type === "destroySelf" || last?.type === "detruireExtreme" || last?.type === "destroyEvent" || (last?.type === "removeAttached" && last.action === "destroy")) {
      last.noRegen = true;
      return true;
    }
  }
  // Prévision d'un éphémère ou d'un rituel (702.57) : une capacité activée de la main, lue par `parseActivatedLine`, pas un effet du sort.
  if (/^forecast — /i.test(s) && parseActivatedLine(sentence.replace(/\.$/, "."), false)?.effects.unknown.length === 0) return true;
  // Decree of Pain : « When you cycle this card, … » est une capacité déclenchée du cimetière (702.29d), lue à part : pas un effet du sort.
  if (/^when you cycle (?:this card|~)(?=[ ,])/i.test(s)) return true;
  // Curse of the Cabal : « At the beginning of each player's upkeep, if this card is suspended, … » est une capacité déclenchée qui fonctionne en exil, lue à part (ses deux phrases).
  if (/^at the beginning of (?:each player's|your) upkeep, if (?:this card|~) is suspended\b/i.test(s) || /^if the player does, put (?:a|one|two|three) time counters? on (?:this card|~)\.?$/i.test(s)) return true;
  // Veil of Secrecy : « Splice onto Arcane—Return a blue creature you control to its owner's hand. » (`raccord.ts`, payé par `castSpell`).
  if (HARMLESS.some((re) => re.test(sentence)) || lireRaccord(sentence)) return true;
  // Kicker à coût composé (Bog Down, Dwarven Landslide) : payé par `castSpell`, rien à exécuter.
  // Dread Return, Deep Analysis : « Flashback—Sacrifice three creatures. », « Flashback—{1}{U}, Pay 3 life. », de même.
  if (/^flashback\s*[—–-]/i.test(sentence) && flashbackCompose(sentence)) return true;
  if (/^kicker\s*[—–-]/i.test(sentence) && kickerInfo({ oracleText: sentence } as CardData)) return true;
  // « This spell costs {1} less to cast for each creature on the battlefield » : appliqué en le lançant (selfCostReduction).
  {
    // Fated Clash : « if a creature is attacking and a creature is blocking », lue en dernier recours.
    const k = parseStaticLine(sentence)?.kind ?? (/^you may cast /i.test(sentence) ? lireStatiquesEnDernier(sentence.replace(/\.$/, ""), parseStaticLine)?.[0]?.kind : undefined);
    if (k === "selfCost" || k === "striveCost" || k === "selfFlash" || k === "castWhen") return true;
  }
  const followUp = followUps.findIndex((re) => re.test(s));
  if (followUp >= 0) {
    followUps.splice(followUp, 1);
    return true;
  }
  return false;
}
