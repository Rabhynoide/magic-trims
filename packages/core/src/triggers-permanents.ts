import type { CastAltKind, ManaSpentCond } from "./effects-types-condition.js";
import { marqueursDeLObjet } from "./objet-de-la-phrase.js";
import { conditionManaDepense } from "./lecteurs/mana-depense.js";
import { rewriteLine, rewriteLineForced } from "./effects-synonyms.js";
import { parseActivatedLine } from "./activated.js";
import { manaOptionsDetailed } from "./mana.js";
import { parsePermanentFilterText, parseSpellEffects, selfToTilde } from "./effects.js";
import { ecrireLeDonneur, marquerLeDonneur } from "./donneur.js";
import { COND_EXTRA, capaciteNommantLEquipement, joinModes, keywordReminderLines, stripAbilityWord, texteDeHantise } from "./text.js";
import { squadCost, offspringCost, parseStaticLine, parseStaticPair, parseStatics, parseStaticCondition } from "./statics.js";
import { type PermanentAbilities, type TriggeredAbility } from "./triggers-lancer.js";
import { V } from "./triggers-variables.js";
import { EXPLOIT, cache, parseTriggerBody, parseWard, simpleKeywordTriggers } from "./triggers-corps.js";
import { corpsMalCompris } from "./triggers-evenements.js";
import { redireCorps } from "./lecteurs/cibles-facultatives.js";
import { relireDeclencheur, siDeTete } from "./triggers-si.js";
import { parseTriggerConditions } from "./triggers-lecture-conditions.js";
import { type TriggerCondition } from "./triggers-types.js";
import { NUMBER_WORDS_AND_DIGITS } from "./triggers-conditions.js";
import { grantedTextsRead } from "./triggers-acces.js";
import { parseTantQue } from "./statics-tant-que.js";
import { lireStatiquesEnDernier, sousCondition } from "./statics-directes.js";
import { remplacementDonne } from "./lecteurs/statiques-manquantes-o1.js";
import { relireSurLHote } from "./hote-evenement.js";
import { coutParAge } from "./lecteurs/entretien.js";
import { RE_SORTIE_DU_CHAMP_DE_BATAILLE } from "./motifs-phrases.js";

/** Capacités (déclenchées, activées, statiques) d'une face de permanent. */
/**
 * « {T}: Add X. ~ deals N damage to you. » (Ancient Tomb, terrains de douleur), « {T}, Pay N life: Add X. », « You lose N life. » :
 * une capacité de mana dont l'effet en plus est appliqué par « engager pour du mana » (`manaOptionsDetailed`, 605.3).
 */
const MANA_SELON_LA_PARTIE = /^\{T\}: Add (?:\{[WUBRGC]\} or )?one mana of (?:the chosen color|any of the exiled card's colors)\.?$/i;

function manaRiderLine(tilde: string): boolean {
  const m = /^\{T\}(?:, Pay \d+ life)?: Add ([^.]+)\.(.*)$/.exec(tilde.trim());
  if (!m) return false;
  const rest = m[2]!
    .replace(/\s*(?:~|This (?:land|artifact|creature)) deals \d+ damage to you\./gi, "")
    .replace(/\s*You lose \d+ life\./gi, "")
    .trim();
  // Sans effet en plus, la lecture ordinaire suit (elle sait déjà écarter les capacités de mana simples).
  if (rest !== "" || m[2]!.trim() === "") return false;
  return manaOptionsDetailed("", m[0]).length > 0;
}


/** L'événement n'a pas d'autre objet que l'Aura ou son hôte : « enchanted creature » peut y être lu comme l'objet de l'événement. */
const hotePossible = (c: TriggerCondition): boolean => c.on === "step" || (c.on === "enters" && c.self && !c.creature) || (c.on === "leaves" && Object.keys(c).length === 1);

/** 719.3b. */
const AFFAIRE_RESOLUE = { kind: "self", state: "solved" } as const;

export function parsePermanentAbilities(oracleText: string, cardName: string, typeLine = ""): PermanentAbilities {
  // La lecture sans réécriture de ligne (vérification d'un synonyme) a sa propre entrée : sinon une lecture réécrite, déjà en cache, ferait croire la ligne lue telle quelle.
  const key = `${V.noLineRewrite ? "brut\u0000" : ""}${cardName}\u0000${typeLine}\u0000${oracleText}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const result: PermanentAbilities = { triggers: [], activated: [], statics: [], unknown: [] };
  const planeswalker = /\bPlaneswalker\b/.test(typeLine);
  // « Equipped creature gets +3/+0 and has trample and "Whenever this creature deals combat damage…, … " » (Vibranium Strike Gauntlets) : la capacité est donnée
  // à la créature (`grantText`, 613.1f) ; la relire aussi comme une capacité de l'équipement la ferait se déclencher deux fois. Seule celle qui nomme l'équipement est lue à part.
  const rawLines = joinModes(oracleText.replace(/ \([^)]*\)(?=[ .,])/g, "")).split("\n").map((l) => marquerLeDonneur(l, cardName)).flatMap((rawOrig) => {
    // Synonymes (effects-synonyms.ts) : « When ~ enters or dies, X » devient deux déclencheurs.
    // Dernier recours : seulement si la ligne n'est pas déjà lue telle quelle (une lecture existante ne change jamais).
    const forced = V.noLineRewrite ? null : rewriteLineForced(rawOrig.trim());
    if (forced) return forced;
    const rewritten = V.noLineRewrite ? [rawOrig] : rewriteLine(rawOrig.trim());
    if (rewritten.length > 1) {
      V.noLineRewrite = true;
      try {
        if (parsePermanentAbilities(rawOrig, cardName, typeLine).unknown.length === 0) return [rawOrig];
        // Gardée seulement si toutes les lignes réécrites sont lues : sinon la ligne reste « non reconnue » telle quelle.
        if (parsePermanentAbilities(rewritten.join("\n"), cardName, typeLine).unknown.length > 0) return [rawOrig];
      } finally {
        V.noLineRewrite = false;
      }
      return rewritten;
    }
    const raw = rawOrig;
    // Gavel of the Righteous : « Equip—Pay {3} or remove a counter from this Equipment. » : le coût se choisit en activant (602.2b), une capacité par coût.
    const equipAuChoix = /^Equip—Pay ((?:\{[^}]+\})+) or ([a-z][^."]+)\.$/.exec(raw.trim());
    if (equipAuChoix) return [`Equip ${equipAuChoix[1]!}`, `Equip—${equipAuChoix[2]!.charAt(0).toUpperCase()}${equipAuChoix[2]!.slice(1)}.`];
    // Animate Dead, Necromancy : « When ~ enters, … . When ~ leaves the battlefield, … » : deux capacités sur une même ligne.
    const twoTriggers = /^((?:When|Whenever) .+\.) (When (?:this [A-Za-z]+|~|[A-Z][\w',-]*(?: [\w',-]+)*) leaves the battlefield, [^"]+)$/.exec(raw.trim());
    if (twoTriggers) return [twoTriggers[1]!, twoTriggers[2]!];
    // Hantise (702.55c) : l'arrivée d'un côté, la mort de la créature hantée (depuis l'exil) de l'autre.
    const hantise = texteDeHantise(raw);
    if (hantise) return [...(/ enters or the creature /i.test(raw) ? [raw.replace(/ or the creature it haunts dies,/i, ",")] : []), hantise];
    const reminder = keywordReminderLines(raw);
    if (reminder) return reminder;
    // Mirrodin Besieged : « As ~ enters, choose Mirran or Phyrexian. • Mirran — … • Phyrexian — … » : une ligne par choix, marquée.
    const choice = /^(As .+? enters, choose [A-Z][A-Za-z]+ or [A-Z][A-Za-z]+\.)\s*(•.+)$/.exec(raw.trim());
    if (choice) {
      const bullets = choice[2]!.split("•").map((b) => b.trim()).filter(Boolean).map((b) => /^([A-Z][A-Za-z]+) — (.+)$/.exec(b));
      // Frontier Siege : le texte d'un choix passe aussi par les synonymes de ligne (« each of your main phases » → deux déclencheurs).
      if (bullets.every((b) => b)) return [choice[1]!, ...bullets.flatMap((b) => (V.noLineRewrite ? [b![2]!] : rewriteLine(b![2]!)).map((l) => `\u0001${b![1]!}\u0001${l}`))];
    }
    // Summoner's Grimoire : une lecture par prédicats dont la capacité donnée n'est pas lue ne compte pas.
    const statiques = parseStatics(raw, cardName);
    const nonLue = /^(?:Equipped|Enchanted) /.test(raw) && statiques.some((s) => s.kind === "attached" && s.grantText && !grantedTextsRead(s.grantText, raw, cardName)) && !parseStaticLine(raw) && !parseTantQue(raw, (x) => parseStaticLine(x));
    return capaciteNommantLEquipement(raw, cardName, statiques.length === 0 || nonLue) ?? [raw];
  });
  const chosenLines = new Map<string, string>();
  for (const rawIn of rawLines) {
    const tag = /^\u0001([^\u0001]+)\u0001(.*)$/.exec(rawIn);
    const raw = tag ? tag[2]! : rawIn;
    let line = raw.replace(/ \([^)]*\)(?=[ .,])/g, "").replace(/\([^)]*\)/g, "").trim();
    if (!line) continue;
    if (tag) chosenLines.set(line, tag[1]!);
    // Infini (702.186b) : « ∞ — At the beginning of your upkeep, … » : la capacité n'existe que tant que ce permanent est exploité (« harnessed », 701.64).
    // Seules les capacités déclenchées sont lues (condition `self harnessed`, vérifiée au déclenchement et à la résolution) ; le reste reste non lu.
    const infini = /^∞\s*[—–-]\s*(.+)$/.exec(line);
    if (infini) {
      const interne = parsePermanentAbilities(infini[1]!, cardName, typeLine);
      if (interne.unknown.length > 0 || interne.activated.length > 0 || interne.statics.length > 0 || interne.triggers.length === 0) result.unknown.push(line);
      else for (const t of interne.triggers) result.triggers.push({ ...t, text: line, si: [...(t.si ?? []), { de: "etat", cond: { kind: "self", state: "harnessed" } }] });
      continue;
    }
    // Affaire (719.3a) : « To solve — C » = « At the beginning of your end step, if C and this Case is not solved, this Case becomes solved. »
    const aResoudre = /^To solve\s*[—–-]\s*(.+?)\.?$/i.exec(line);
    if (aResoudre) {
      const cond = parseStaticCondition(aResoudre[1]!.charAt(0).toLowerCase() + aResoudre[1]!.slice(1));
      if (!cond) result.unknown.push(line);
      else result.triggers.push({
        text: line, condition: { on: "step", step: "end", whose: "you" }, ifUntapped: false, optional: false,
        effects: { targets: [], effects: [{ type: "preconsLot5e", op: { op: "resoudreLAffaire" } }], unknown: [] },
        si: [{ de: "etat", cond }, { de: "etat", cond: { kind: "not", cond: AFFAIRE_RESOLUE } }],
      });
      continue;
    }
    // « Solved — X » (719.3c, 702.169) : la capacité ne vaut que si l'Affaire est résolue ; les statiques sont lues par `parseStatics`.
    const resolue = /^Solved\s*[—–-]\s*(.+)$/i.exec(line);
    if (resolue) {
      const interne = parsePermanentAbilities(resolue[1]!, cardName, typeLine);
      const statiques = interne.statics.length > 0 ? sousCondition(interne.statics, AFFAIRE_RESOLUE) : [];
      if (interne.unknown.length > 0 || !statiques || interne.triggers.length + interne.activated.length + statiques.length === 0) result.unknown.push(line);
      else {
        for (const t of interne.triggers) result.triggers.push({ ...t, text: line, si: [...(t.si ?? []), { de: "etat", cond: AFFAIRE_RESOLUE }] });
        for (const a of interne.activated) result.activated.push({ ...a, text: line, activateIf: a.activateIf ? { kind: "all", conds: [AFFAIRE_RESOLUE, a.activateIf] } : AFFAIRE_RESOLUE });
        result.statics.push(...statiques);
      }
      continue;
    }
    // Bill Potts : un sort ou une capacité qui ne vise que lui : une seule capacité à deux événements, donc une seule limite par tour.
    const sortOuCapacite = /^(Whenever you cast an? [^,.]+? that targets only [^,.]+?) or activate an ability that targets only [^,.]+?, copy that spell or ability\.( You may choose new targets for the copy\.)?( This ability triggers only once each turn\.)?$/i.exec(line);
    if (sortOuCapacite) {
      const [, sort, cibles = "", limite = ""] = sortOuCapacite;
      const lus = [parsePermanentAbilities(`${sort}, copy that spell.${cibles}${limite}`, cardName, typeLine), parsePermanentAbilities(`Whenever you activate an ability that targets only ~, copy that ability.${cibles}${limite}`, cardName, typeLine)];
      if (lus.every((r) => r.unknown.length === 0 && r.triggers.length === 1)) {
        const limiteAvec = result.triggers.length;
        for (const r of lus) result.triggers.push({ ...r.triggers[0]!, text: line, limiteAvec });
      } else result.unknown.push(line);
      continue;
    }
    // Mots-clés simples (Prowess, Exalted, Bushido, Flanking, Soulshift, Storm, Écho), seuls ou dans une liste (« Flying, prowess »).
    {
      // « Recover—Pay half your life, rounded up. » : un coût écrit avec une virgule, pas une liste de mots-clés.
      const parts = /^recover\b/i.test(line) ? [line] : line.split(/,\s*/);
      const rest: string[] = [];
      let found = false;
      for (const part of parts) {
        const kw = simpleKeywordTriggers(part);
        if (kw) {
          found = true;
          result.triggers.push(...kw);
        } else rest.push(part);
      }
      if (found) {
        if (rest.length === 0) continue;
        line = rest.join(", ");
      }
    }
    let tilde = selfToTilde(line, cardName).trim();
    // Mot de capacité (« Inspired — … », « Landfall — … ») : sans effet de jeu.
    // Khârn : « Berzerker — ~ attacks … », « The Betrayer — If damage would be dealt … ».
    // « Revolt — » reste : la lecture de Narnam Renegade (statics.ts) s'appuie dessus.
    tilde = stripAbilityWord(tilde);
    // Un nom au pluriel (« Aang and Katara enter or attack », « The Duras Sisters die ») : le verbe s'accorde ; les motifs sont au singulier.
    tilde = tilde.replace(/^(When|Whenever) ~ (enter|attack|die|block|become|deal|leave)(?: or (attack|block|die|become))?(?= |,)/, (_t, w: string, a: string, b?: string) => `${w} ~ ${a}s${b ? ` or ${b}s` : ""}`);
    // Épuiser (701.43) : « You may exert this creature as it attacks » (choisi en déclarant les attaquants, `declareAttackers`) ;
    // « When you do, … » devient une capacité déclenchée « Whenever ~ is exerted » (701.43c : une créature épuisée ne se dégage pas
    // lors de la prochaine étape de dégagement de son contrôleur).
    {
      const exert = /^(?:if ~ hasn't been exerted this turn, )?you may exert (?:~|it|him|her) as (?:it|he|she) attacks\.?(?: when you do, (.+))?$/i.exec(tilde);
      if (exert && !exert[1]) continue;
      if (exert) tilde = `Whenever ~ is exerted, ${exert[1]!.replace(/^(?:it|he|she) /i, "~ ").replace(/ (?:it|he|she) (gets|gains|can't|deals)/gi, " ~ $1")}`;
    }
    // Enrôlement (702.154a) : « When you do, this creature gets +X/+0 until end of turn, where X is the tapped creature's power. »
    if (/^enlist$/i.test(line)) {
      result.triggers.push({ text: "Enlist", condition: { on: "enlisted" }, effects: { targets: [], effects: [{ type: "pumpSelf", power: 0, toughness: 0, x: { amount: "event", power: true, toughness: false } }], unknown: [] }, ifUntapped: false, optional: false });
      continue;
    }
    // Vorace (Ravenous) : les marqueurs sont un statique (`statics-lecture.ts`) ; « If X is 5 or more, draw a card when it enters » est ce déclencheur.
    if (/^ravenous$/i.test(line)) tilde = "When ~ enters, if X is 5 or more, draw a card.";
    if (/^exploit$/i.test(line)) {
      result.triggers.push(EXPLOIT);
      continue;
    }
    // Escouade (702.157a) : « When this creature enters, if its squad cost was paid, create a token that's a copy of it for each time its squad cost was paid. »
    // Les paiements sont comptés comme ceux d'un multikicker (`kickCount`) ; un jeton copie n'a rien payé et ne déclenche pas (603.4).
    if (squadCost(line)) {
      result.triggers.push({ text: line, condition: { on: "enters", self: true, another: false, creature: false, whose: "you" }, effects: { targets: [], effects: [{ type: "copySelf", count: { q: { kicks: true } } }], unknown: [] }, ifUntapped: false, optional: false, ifKicked: true });
      continue;
    }
    // Rejeton (702.175a) : « When this creature enters, if its offspring cost was paid, create a 1/1 token that's a copy of it. »
    if (offspringCost(line)) {
      result.triggers.push({ text: line, condition: { on: "enters", self: true, another: false, creature: false, whose: "you" }, effects: { targets: [], effects: [{ type: "copySelf", except: { power: "1", toughness: "1" } }], unknown: [] }, ifUntapped: false, optional: false, ifKicked: true });
      continue;
    }
    // Âme liée (702.95a) : « When this creature enters, if it's unpaired, you may pair it with another unpaired creature you control » et
    // « Whenever another creature you control enters, if this creature is unpaired, you may pair it with that creature ».
    // Breathkeeper Seraph : « Flying, soulbond » (dans une liste de mots-clés, les autres sont lus ailleurs).
    if (/^(?:[a-z ]+, )*soulbond$/i.test(line.replace(/\s*\(.*\)\s*$/, "").trim())) {
      result.triggers.push(
        { text: "Soulbond", condition: { on: "enters", self: true, another: false, creature: false, whose: "you" }, effects: { targets: [], effects: [{ type: "soulbondPair" }], unknown: [] }, ifUntapped: false, optional: false, ifState: { soulbond: "self" } },
        { text: "Soulbond", condition: { on: "enters", self: false, another: true, creature: true, whose: "you" }, effects: { targets: [], effects: [{ type: "soulbondPair", event: true }], unknown: [] }, ifUntapped: false, optional: false, ifState: { soulbond: "event" } },
      );
      continue;
    }
    // Partenaire avec (702.124j) : « When this creature enters, target player may put [le partenaire] into their hand from their library, then shuffle. »
    const partnerWith = /^Partner with ([^.(]+?)\.?(?: \(.*\))?$/.exec(line.trim());
    if (partnerWith) {
      const partner = partnerWith[1]!.trim();
      result.triggers.push({
        text: line,
        condition: { on: "enters", self: true, another: false, creature: false, whose: "you" },
        effects: {
          targets: [{ label: "joueur", player: true }],
          effects: [
            { type: "search", types: [], to: "hand", reveal: true, who: { target: 0 }, names: [partner] },
            { type: "shuffle", who: { target: 0 } },
          ],
          unknown: [],
        },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Victime et réplique (702.153a, 702.56a) : « When you cast this spell, if a casualty / replicate cost was paid for it, copy it
    // [for each time its replicate cost was paid]. If the spell has any targets, you may choose new targets for the copies. »
    // Conspiration (702.78a) : « When you cast this spell, if its conspire cost was paid, copy it. »
    // Ian Chesterton : « Replicate » seul, donné au sort (`spellGrants`, coût égal au coût de mana).
    if (/^(?:casualty (?:\d+|x)|replicate(?: (?:\{[^}]+\})+|\s*[—–-]\s*tap an untapped [^.]+\.?)?|conspire)$/i.test(line)) {
      const paid = /^casualty/i.test(line) ? ("casualty" as const) : /^conspire/i.test(line) ? ("conspire" as const) : ("replicate" as const);
      result.triggers.push({
        text: paid === "casualty" ? "Casualty" : paid === "conspire" ? "Conspire" : "Replicate",
        condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true, paid },
        effects: { targets: [], effects: [{ type: "copySpell", newTargets: true, ...(paid === "replicate" ? { perReplicate: true } : {}) }], unknown: [] },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Plumb the Forbidden : « When you do, copy this spell for each creature sacrificed this way » (603.12).
    if (/^as an additional cost to cast (?:~|this spell), you may sacrifice one or more creatures\. when you do, copy (?:~|this spell) for each creature sacrificed this way\.?$/i.test(line)) {
      result.triggers.push({
        text: line,
        condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true, paid: "replicate" },
        effects: { targets: [], effects: [{ type: "copySpell", perReplicate: true }], unknown: [] },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Cascade (une fois par mot) : se déclenche quand on lance le sort.
    if (/^cascade(?:, cascade)*$/i.test(line)) {
      for (const _ of line.split(",")) {
        result.triggers.push({
          text: "Cascade",
          condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true },
          effects: { targets: [], effects: [{ type: "cascade" }], unknown: [] },
          ifUntapped: false,
          optional: false,
        });
      }
      continue;
    }
    // Garde (ward) : « Vigilance, ward {2} », « Ward—Pay 3 life. » : contrer le sort ou la capacité
    // d'un adversaire qui cible ce permanent, sauf si son contrôleur paie le coût.
    const parts = parseWard(line) ? [line] : line.split(/,\s*/);
    const wards = parts.map(parseWard);
    if (wards.some(Boolean)) {
      for (const [i, unless] of wards.entries()) {
        if (!unless) continue;
        const part = parts[i]!;
        result.triggers.push({
          text: `Ward ${unless.waterbend ? `— Waterbend ${unless.mana}` : unless.blight ? `— Blight ${unless.blight}` : unless.evidence ? `— Collect evidence ${unless.evidence}` : unless.mana ? (unless.life ? `${unless.mana}, pay ${unless.life} life` : unless.mana) : (unless.life ? `— Pay ${unless.life} life` : unless.permanent ? `— ${part.trim().replace(/^ward\s*[—-]\s*/i, "").replace(/\.$/, "")}` : unless.discardTypes ? `— ${part.trim().replace(/^ward\s*[—-]\s*/i, "").replace(/\.$/, "")}` : "— Discard a card")}`,
          condition: { on: "targeted", garde: true },
          effects: { targets: [], effects: [{ type: "counterTriggering" }], unknown: [] },
          ifUntapped: false,
          optional: false,
          unless,
        });
      }
      continue;
    }
    // Extort (702.101) : « Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life. »
    // Chaque exemplaire du mot-clé est une capacité distincte.
    if (/^extort$/i.test(line)) {
      result.triggers.push({
        text: "Extort",
        condition: { on: "cast", whose: "you", types: [], notTypes: [] },
        effects: { targets: [], effects: [{ type: "life", who: "opponents", amount: -1 }, { type: "life", who: "you", amount: "lost" }], unknown: [] },
        ifUntapped: false,
        optional: true,
        payMana: "{W/B}",
      });
      continue;
    }
    // Résurrection (undying, 702.93a) et persistance (persist, 702.79a) : capacités déclenchées définies par leur texte de rappel.
    // Chaque exemplaire du mot-clé est une capacité distincte (702.93b, 702.79b).
    const undying = /^(undying|persist)$/i.exec(line);
    if (undying) {
      const kind = undying[1]!.toLowerCase() === "undying" ? "+1/+1" : "-1/-1";
      const reminder = `When ${cardName} dies, if it had no ${kind} counters on it, return it to the battlefield under its owner's control with a ${kind} counter on it.`;
      const trigger = parsePermanentAbilities(reminder, cardName, typeLine).triggers[0];
      if (trigger) {
        result.triggers.push({ ...trigger, text: undying[1]!.charAt(0).toUpperCase() + undying[1]!.slice(1).toLowerCase() });
        continue;
      }
    }
    // Fabricate N : accepter = N marqueurs +1/+1, refuser = N jetons Servo.
    const fabricate = /^Fabricate (\d+)$/i.exec(line);
    if (fabricate) {
      result.triggers.push({
        text: `Fabricate ${fabricate[1]} (accepter : ${fabricate[1]} marqueurs +1/+1 ; refuser : ${fabricate[1]} jetons Servo)`,
        condition: { on: "enters", self: true, another: false, creature: false, whose: "you" },
        effects: { targets: [], effects: [{ type: "fabricate", count: parseInt(fabricate[1]!, 10) }], unknown: [] },
        ifUntapped: false,
        optional: true,
      });
      continue;
    }
    // Cadeau d'un permanent (702.174b) : une capacité d'arrivée, qui donne le cadeau promis en le lançant.
    const cadeau = /^Gift (?:a card|a tapped Fish|a Food|a Treasure|an extra turn|an Octopus)$/i.test(line) && !/\b(?:Instant|Sorcery)\b/.test(typeLine ?? "") ? parseSpellEffects(line, cardName) : null;
    if (cadeau) {
      const { gift: _, ...effects } = cadeau;
      result.triggers.push({ text: line, condition: { on: "enters", self: true, another: false, creature: false, whose: "you" }, effects, ifUntapped: false, optional: false });
      continue;
    }
    // Myriade : une copie qui attaque chacun des autres adversaires.
    if (/^Myriad$/i.test(line)) {
      result.triggers.push({
        text: "Myriad",
        condition: { on: "combat", attacks: true, blocks: false },
        effects: { targets: [], effects: [{ type: "myriad" }], unknown: [] },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Ulamog, the Defiler : « ~ has annihilator X, where X is the number of +1/+1 counters on it » : annihilateur dont X se lit sur la source.
    const annihilatorX = /^~ has annihilator X, where X is the number of (\+1\/\+1|-1\/-1|[a-z]+) counters on it\.?$/i.exec(tilde);
    if (annihilatorX) {
      result.triggers.push({
        text: line,
        condition: { on: "combat", attacks: true, blocks: false },
        effects: { targets: [], effects: [{ type: "defenderSacrifices", count: 0, countOf: { q: { counters: annihilatorX[1]!.toLowerCase() } } }], unknown: [] },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Annihilateur N : le joueur défenseur sacrifie N permanents.
    // Hideous Taskmaster : « Trample, haste, annihilator 1 » (liste de mots-clés : l'annihilateur y est une capacité déclenchée, 702.86a).
    const annihilator = /^Annihilator (\d+)$/i.exec(line) ?? /^(?:[a-z]+(?: [a-z]+)?, )+(?:and )?annihilator (\d+)$/i.exec(line);
    if (annihilator) {
      result.triggers.push({
        text: line,
        condition: { on: "combat", attacks: true, blocks: false },
        effects: { targets: [], effects: [{ type: "defenderSacrifices", count: parseInt(annihilator[1]!, 10) }], unknown: [] },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Entretien cumulatif : un marqueur d'âge, puis payer autant de fois le coût ou sacrifier.
    const cumulative = /^Cumulative upkeep(?: |—)(?:((?:\{[^}]+\})+)|Pay (\d+) life|(Flip a coin))\.?$/i.exec(line);
    if (cumulative) {
      result.triggers.push({
        text: line,
        condition: { on: "step", step: "upkeep", whose: "you" },
        effects: { targets: [], effects: [{ type: "sacrificeSelf" }], unknown: [] },
        ifUntapped: false,
        optional: false,
        unless: { payer: "you", perAge: true, ...(cumulative[1] ? { mana: cumulative[1] } : cumulative[3] ? { pieces: 1 } : { life: parseInt(cumulative[2]!, 10) }) },
      });
      continue;
    }
    const autreCout = /^Cumulative upkeep(?: |—)(.+)$/i.exec(tilde);
    // « {W} or {U} » (Jötun Owl Keeper) : un symbole hybride, choisi à chaque paiement (702.24a).
    const auChoix = autreCout && /^\{([WUBRG])\} or \{([WUBRG])\}\.?$/.exec(autreCout[1]!);
    const parAge = autreCout && !auChoix ? coutParAge(autreCout[1]!) : null;
    if (auChoix || parAge) {
      result.triggers.push({
        text: line,
        condition: { on: "step", step: "upkeep", whose: "you" },
        effects: { targets: [], effects: [parAge ? { type: "entretienCumulatif", cout: parAge } : { type: "sacrificeSelf" }], unknown: [] },
        ifUntapped: false,
        optional: false,
        ...(auChoix ? { unless: { payer: "you", perAge: true, mana: `{${auChoix[1]!}/${auChoix[2]!}}` } } : {}),
      });
      continue;
    }
    // Chapitres d'une saga : « I — … », « II, III — … ».
    const chapter = /^((?:I{1,3}|IV|V|VI)(?:, (?:I{1,3}|IV|V|VI))*) — (.+)$/.exec(tilde);
    if (chapter && /\bSaga\b/.test(typeLine)) {
      const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
      const chapters = chapter[1]!.split(/,\s*/).map((r) => ROMAN[r]!);
      // Nom de chapitre sans effet de jeu (« IV — Mega Flare — … », Summon: Bahamut), comme un mot de capacité (207.2c).
      const body = chapter[2]!.replace(/^(?!Choose\b)[A-Z][\w'-]*(?: [A-Za-z][\w'-]*){0,3} — /, "");
      const parsed = parseTriggerBody(body);
      if (!parsed || parsed.effects.unknown.length > 0 || (parsed.effects.effects.length === 0 && !parsed.effects.modes)) {
        result.unknown.push(line);
        continue;
      }
      result.triggers.push({
        text: line,
        condition: { on: "chapter", chapters },
        effects: parsed.effects,
        ifUntapped: false,
        optional: parsed.optional,
        ...(parsed.payMana ? { payMana: parsed.payMana } : {}),
        ...(parsed.payMax !== undefined ? { payMax: parsed.payMax } : {}),
        ...(parsed.payLife ? { payLife: parsed.payLife } : {}),
        ...(parsed.unless ? { unless: parsed.unless } : {}),
      });
      continue;
    }
    // « When there are nine or more … counters on ~, exile it » : une règle d'état, lue comme un effet statique.
    const stateRule = /^When there are |^At the beginning of your upkeep, look at the top card of your library\. If it's a creature card of the chosen type|^Whenever enchanted \w+ is tapped for mana, its controller adds an additional/i.test(tilde) ? parseStaticLine(tilde) : null;
    if (stateRule) {
      result.statics.push(stateRule);
      continue;
    }
    // Cosima : s'exiler à l'entretien, puis compter des marqueurs « voyage » à chaque terrain jusqu'au retour (l'état « exilée » vit sur la carte).
    if (/^At the beginning of your upkeep, you may exile ~\. If you do, it gains "Whenever a land you control enters, if ~ is exiled, you may put a voyage counter on it\. If you don't, return ~ to the battlefield with X \+1\/\+1 counters on it and draw X cards, where X is the number of voyage counters on it\."$/.test(tilde)) {
      result.triggers.push({
        text: line,
        condition: { on: "step", step: "upkeep", whose: "you" },
        effects: { targets: [], effects: [{ type: "voyageStart" }], unknown: [] },
        ifUntapped: false,
        optional: true,
      });
      result.triggers.push({
        text: `${line} (terrain)`,
        condition: { on: "enters", self: false, another: false, creature: false, land: true, whose: "you" },
        effects: { targets: [], effects: [{ type: "voyage" }], unknown: [] },
        ifUntapped: false,
        optional: true,
        exiledOnly: true,
      });
      continue;
    }
    // Chira, All In : la liste d'actions au hasard contient des virgules.
    const hasard = tilde.replace(/^Whenever you discard one or more cards at random, select one or more targets at random, choose one or more modes at random, flip one or more coins, or roll one or more dice, /i, "Whenever you act at random, ");
    // Sram : la liste « an Aura, Equipment, or Vehicle spell » contient des virgules : la condition va jusqu'à « spell, ».
    // April O'Neil : « a Mutant, Ninja, or Turtle you control enters, … » : la liste de sous-types contient des virgules.
    // Waste Not : « discards a noncreature, nonland card, » : la virgule fait partie de la condition.
    // River Song : « Whenever an opponent scries, surveils, or searches their library, … » (la liste de verbes contient des virgules).
    // Harsh Mentor : « Whenever an opponent activates an ability of an artifact, creature, or land on the battlefield, if it isn't a mana ability, … ».
    const m = /^(Whenever) ((?:you|an opponent|a player) activates? an ability of an? [a-z]+, [a-z]+, or [a-z]+(?: on the battlefield| that isn't a mana ability)),(?: if it isn't a mana ability,)? (.+)$/.exec(tilde) ?? /^(Whenever) ((?:you|an opponent|a player) scr(?:y|ies), surveils?, or searche?s? (?:their|your) library), (.+)$/.exec(tilde) ?? /^(When|Whenever) ((?:you|an opponent|a player) (?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?, (?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?,? or (?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?), (.+)$/.exec(tilde) ?? /^(When|Whenever) (you cast .+? spell with mana value \d+(?:, \d+)*,? or \d+), (.+)$/.exec(tilde) ?? /^(When|Whenever) ((?:you cast|an opponent casts|a player casts) (?:(?!, (?:for each|copy) )[^.])+? spell), (.+)$/.exec(tilde) ?? /^(When|Whenever) (.+? discards? an? non\w+(?:, non\w+)+ card), (.+)$/.exec(tilde) ?? /^(When|Whenever) ((?:an?|another|you put (?:an?|one or more) (?:\S+ )?counters? on an?) [A-Z][a-z]+(?:, [A-Z][a-z]+)+,? or [A-Z][a-z]+(?:(?: you control| an opponent controls)? (?:enters(?: the battlefield)?|attacks|dies)| you control(?=, ))), (.+)$/.exec(tilde) ?? /^(When|Whenever|At) (.+?), (.+)$/.exec(hasard);
    // « Whenever ~ enters or attacks » : deux capacités déclenchées au même effet.
    const both = m && /^~ enters or (?:attacks|transforms into ~|becomes monstrous)$/i.test(m[2]!) ? parseTriggerBody(m[3]!.replace(/^it deals\b(?! \d+ damage divided)/i, "~ deals")) : null;
    if (both && both.effects.unknown.length === 0 && both.effects.effects.length > 0) {
      const second: TriggerCondition = /transforms/i.test(m![2]!) ? { on: "transformed" } : /monstrous/i.test(m![2]!) ? { on: "monstrous" } : { on: "combat", attacks: true, blocks: false };
      for (const condition of [{ on: "enters", self: true, another: false, creature: false, whose: "you" }, second] as TriggerCondition[]) {
        result.triggers.push({ text: line, condition, effects: both.effects, ifUntapped: false, optional: both.optional });
      }
      continue;
    }
    if (m) {
      // Witch's Cottage : « When this land enters untapped » = arrive, et la source n'est pas engagée.
      const entersUntappedCond = /^~ enters untapped$/i.test(m[2]!);
      let conditions = parseTriggerConditions(entersUntappedCond ? "~ enters" : m[2]!);
      let condition = conditions?.[0] ?? null;
      // Vampiric Embrace : « a creature dealt damage by enchanted creature this turn dies, put a +1/+1 counter on that creature » : la créature enchantée, pas la morte.
      // Bloodfeather Phoenix : « return this card from your graveyard to the battlefield. It gains haste » : la carte revenue, pas l'objet de l'événement.
      let body = (condition?.blesseePar === "attached" ? m[3]!.replace(/^(put an? \S+ counter on) that creature\b/i, "$1 enchanted creature") : m[3]!)
        .replace(/(return ~ from your graveyard to the battlefield(?: tapped)?\. )It gains\b/i, "$1~ gains")
        // Sword of the Meek : « , then attach it to that creature » = revenir attachée à elle.
        .replace(/(return (?:~|this card) from your graveyard to the battlefield), then attach it to that creature\b/i, "$1 attached to that creature");
      let oncePerTurn = false;
      if (/\s*This ability triggers only once each turn\.?$/i.test(body)) {
        oncePerTurn = true;
        body = body.replace(/\s*This ability triggers only once each turn\.?$/i, "");
      }
      const uneSeuleFois = /\s*This ability triggers only once\.?$/i.test(body);
      if (uneSeuleFois) body = body.replace(/\s*This ability triggers only once\.?$/i, "");
      let onceIfDone = false;
      // Priority Boarding : la limite est dite au milieu (« you may reveal … . Do this only once each turn. Whenever you reveal … »).
      body = body.replace(/^(you may [^.]+\.) (Do this only once each turn)\. (Whenever .+)$/i, "$1 $3 $2.");
      // Sauf si l'effet le lit déjà lui-même (Cosmic Crucible : « copy it … Do this only once each turn »).
      if (/\s*Do this only once each turn\.?$/i.test(body) && (parseTriggerBody(body)?.effects.unknown.length ?? 1) > 0) {
        onceIfDone = true;
        body = body.replace(/\s*Do this only once each turn\.?$/i, "");
      }
      let ifUntapped = entersUntappedCond;
      let ifTapped = false;
      let onlyIf: TriggeredAbility["onlyIf"];
      // Loups-garous d'Innistrad : « if no spells were cast last turn », « if a player cast two or more spells last turn ».
      const lastTurn = /^if (no spells were cast|a player cast two or more spells) last turn, (.+)$/i.exec(body);
      if (lastTurn) {
        onlyIf = /^no/i.test(lastTurn[1]!) ? "noSpellsLastTurn" : "twoSpellsLastTurn";
        body = lastTurn[2]!;
      }
      // I Bask in Your Silent Awe : aucun adversaire n'a lancé de sort depuis la fin du dernier tour du contrôleur.
      const silent = /^if no opponent cast a spell since your last turn ended, (.+)$/i.exec(body);
      if (silent) {
        onlyIf = "opponentsSilent";
        body = silent[1]!;
      }
      // Keeper of the Accord : « if that player controls more creatures / lands than you » (le joueur de l'étape).
      const thatMore = /^if that player controls more (creatures|lands) than you, (.+)$/i.exec(body);
      // Cartographer's Hawk : « deals combat damage to a player who controls more lands than you » (le joueur blessé).
      if (thatMore && (condition?.on === "step" || condition?.on === "enters" || (condition?.on === "combatDamage" && condition.player))) {
        onlyIf = /creatures/i.test(thatMore[1]!) ? "eventPlayerMoreCreatures" : "eventPlayerMoreLands";
        body = thatMore[2]!;
      }
      const moreLands = /^if an opponent controls more lands than you, (.+)$/i.exec(body);
      if (moreLands) {
        onlyIf = "opponentMoreLands";
        body = moreLands[1]!;
      }
      // Linvala, the Preserver : « if an opponent has more life than you », « if an opponent controls more creatures than you ».
      const moreLife = /^if an opponent has more life than you, (.+)$/i.exec(body);
      if (moreLife) {
        onlyIf = "opponentMoreLife";
        body = moreLife[1]!;
      }
      const moreCreatures = /^if an opponent controls more creatures than you, (.+)$/i.exec(body);
      if (moreCreatures) {
        onlyIf = "opponentMoreCreatures";
        body = moreCreatures[1]!;
      }
      // Monarque : « if there is no monarch » (M'Baku, The Spear of Bashenga), « if that player is the monarch » (M'Baku).
      const noMonarch = /^if there is no monarch, (.+)$/i.exec(body);
      if (noMonarch) {
        onlyIf = "noMonarch";
        body = noMonarch[1]!;
      }
      // Knights of the Black Rose : « if you were the monarch as the turn began » (724 : le monarque au début du tour).
      const wasMonarch = /^if you were the monarch as the turn began, (.+)$/i.exec(body);
      if (wasMonarch) {
        onlyIf = "wasMonarchAtStart";
        body = wasMonarch[1]!;
      }
      // Lieutenant : « if you control your commander ».
      const lieutenant = /^if you control your commander, (.+)$/i.exec(body);
      if (lieutenant) {
        onlyIf = "controlsCommander";
        body = lieutenant[1]!;
      }
      // Twinblade Assassins : « if a creature died this turn ».
      const creatureDied = /^if a creature died this turn, (.+)$/i.exec(body);
      if (creatureDied) {
        onlyIf = "creatureDied";
        body = creatureDied[1]!;
      }
      // Padeem : « if you control the artifact with the greatest mana value or tied for the greatest mana value ».
      const greatest = /^if you control the artifact with the greatest mana value or tied for the greatest mana value, (.+)$/i.exec(body);
      if (greatest) {
        onlyIf = "greatestArtifact";
        body = greatest[1]!;
      }
      // Rings of Brighthearth : « if it isn't a mana ability » : les capacités de mana ne passent pas par la pile et n'émettent pas l'événement (605.3).
      const notMana = /^if it isn't a mana ability, (.+)$/i.exec(body);
      if (notMana && condition?.on === "activated") body = notMana[1]!;
      // Jocasta : « if this card is in your graveyard, you may return it … » : la capacité fonctionne depuis le cimetière (fromGraveyard).
      // Firemane Angel : « if ~ is in your graveyard or on the battlefield, you may gain 1 life » : fonctionne depuis les deux zones.
      const inGraveyardOrBattlefield = /^if ~ is in your graveyard or on the battlefield, (.+)$/i.exec(body);
      if (inGraveyardOrBattlefield) body = inGraveyardOrBattlefield[1]!;
      const inGraveyard = /^if ~ is in your graveyard, (.+)$/i.exec(body);
      // Infesting Radroach : « if this creature is in your graveyard, you may return it to your hand » : « it » est la source, et la capacité fonctionne depuis le cimetière.
      if (inGraveyard) body = inGraveyard[1]!.replace(/^(you may )?return it to your hand(\.?)$/i, "$1return ~ from your graveyard to your hand$2")
        // Gigapede, Pyrewild Shaman : « you may pay {3}. If you do, return this card to your hand » : même zone, coût d'abord.
        .replace(/\breturn (?:this card|~) to your hand(\.?)$/i, "return ~ from your graveyard to your hand$1")
        // Pyre Zombie, Master of Death : « … If you do, return it to your hand » ; Ichorid : « … return this card to the battlefield ».
        .replace(/(\bIf you do, )return it to your hand(\.?)$/i, "$1return ~ from your graveyard to your hand$2")
        .replace(/\breturn ~ to the battlefield\b/i, "return ~ from your graveyard to the battlefield");

      const fromGraveyardBody = !!inGraveyard && /return ~ from your graveyard to (?:your hand|the battlefield)\.?$/i.test(body);
      // Aerial Surveyor : « if defending player controls more lands than you ».
      const defenderLands = /^if defending player controls more lands than you, (.+)$/i.exec(body);
      if (defenderLands && condition?.on === "combat") {
        onlyIf = "defenderMoreLands";
        body = defenderLands[1]!;
      }
      // Robber of the Rich : « if defending player has more cards in hand than you ».
      const defenderHand = /^if defending player has more cards in hand than you, (.+)$/i.exec(body);
      if (defenderHand && condition?.on === "combat") {
        onlyIf = "defenderMoreHand";
        body = defenderHand[1]!;
      }
      // Kazuul : « if you're the defending player » (le joueur attaqué par la créature de l'événement, 506.2).
      const defenderYou = /^if you're the defending player, (.+)$/i.exec(body);
      if (defenderYou && ((condition?.on === "combat" && condition.attacks) || condition?.on === "unblocked")) {
        onlyIf = "defenderYou";
        body = defenderYou[1]!;
      }
      const defenderMonarch = /^if that player is the monarch, (.+)$/i.exec(body);
      if (defenderMonarch && condition?.on === "combat" && condition.defender) {
        onlyIf = "defenderMonarch";
        body = defenderMonarch[1]!;
      }
      // Guardian Project : « if it doesn't have the same name as another creature you control or a creature card in your graveyard ».
      const unique = /^if it doesn't have the same name as another creature you control or a creature card in your graveyard, (.+)$/i.exec(body);
      if (unique && condition?.on === "enters") {
        onlyIf = "uniqueName";
        body = unique[1]!;
      }
      // Tataru Taru : « Whenever an opponent draws a card, if it isn't that player's turn, … » (le joueur qui pioche n'est pas le joueur actif).
      const notTheirTurn = /^if it(?: isn't|'s not) (?:that player's|their) turn, (.+)$/i.exec(body);
      if (notTheirTurn && condition?.on === "draw") {
        condition = { ...condition, notTheirTurn: true };
        conditions = [condition, ...(conditions?.slice(1) ?? [])];
        body = notTheirTurn[1]!;
      }
      // Norn's Decree : « Whenever a player attacks, if one or more players being attacked are poisoned, the attacking player draws a card. » (603.4 : au déclenchement et à la résolution, parmi les joueurs attaqués).
      let joueursAttaquesEmpoisonnes = false;
      const poisonedDefenders = /^if one or more players being attacked are poisoned, (.+)$/i.exec(body);
      if (poisonedDefenders && condition?.on === "attack") {
        joueursAttaquesEmpoisonnes = true;
        body = poisonedDefenders[1]!;
      }
      // Bloodchief Ascension : conditions « intervening if » sur la vie perdue ou les marqueurs de la source.
      let ifState: TriggeredAbility["ifState"] = joueursAttaquesEmpoisonnes ? { attackedPoisoned: true } : undefined;
      const lostLife = /^if an opponent lost (\w+) or more life this turn, (.+)$/i.exec(body);
      if (lostLife && NUMBER_WORDS_AND_DIGITS(lostLife[1]!) !== undefined) {
        ifState = { opponentLostLife: NUMBER_WORDS_AND_DIGITS(lostLife[1]!)! };
        body = lostLife[2]!;
      }
      // Mister Fantastic & co : « if you've cast a noncreature spell this turn, … » (vérifié au déclenchement et à la résolution, 603.4).
      const castNon = /^if you've cast a noncreature spell this turn, (.+)$/i.exec(body);
      if (castNon) {
        ifState = { ...ifState, castNoncreature: true };
        body = castNon[1]!;
      }
      // Ancient Cellarspawn : « Whenever you cast a spell, if the amount of mana spent to cast it was less than its mana value, … equal to the difference. »
      const underpaid = /^if the amount of mana spent to cast it was less than its mana value, (.+)$/i.exec(body);
      if (underpaid && condition?.on === "cast") {
        ifState = { ...ifState, castUnderpaid: true };
        body = underpaid[1]!.replace(/^~ deal /, "~ deals ").replace(/\bequal to the difference\b/i, "equal to that spell's mana value minus the mana spent to cast it");
      }
      // Liberator, Urza's Battlethopter : « Whenever you cast a spell, if the amount of mana spent to cast that spell is greater than ~'s power, … »
      // Incrément (702.191a) : « … greater than this creature's power or toughness » (l'une ou l'autre).
      const overPower = /^if the amount of mana spent to cast that spell is greater than ~'s power( or toughness)?, (.+)$/i.exec(body);
      if (overPower && condition?.on === "cast") {
        ifState = { ...ifState, castSpentOverPower: overPower[1] ? "ouEndurance" : true };
        body = overPower[2]!;
      }
      const castBoth = /^if you've cast both a creature spell and a noncreature spell this turn, (.+)$/i.exec(body);
      if (castBoth) {
        ifState = { ...ifState, castNoncreature: true, castBoth: true };
        body = castBoth[1]!;
      }
      // Animate Dead, Necromancy : « When ~ enters, if it's on the battlefield, … » (la source est encore sur le champ de bataille, 603.4).
      const stillHere = /^if it's on the battlefield, (.+)$/i.exec(body);
      if (stillHere && condition?.on === "enters" && condition.self) {
        ifState = { ...ifState, selfOnBattlefield: true };
        body = stillHere[1]!;
      }
      // Animate Dead : « When ~ leaves the battlefield, that creature's controller sacrifices it » : la créature mise sur le champ de bataille par ~ (607.2a).
      if (condition?.on === "leaves" && RE_SORTIE_DU_CHAMP_DE_BATAILLE.test(m[2]!) && /^that creature's controller sacrifices it$/i.test(body.replace(/\.$/, ""))) body = "the controller of the creature put onto the battlefield with ~ sacrifices it.";
      const attackedWith = /^if ~ and at least (\w+) other creatures attacked this combat, (.+)$/i.exec(body);
      if (attackedWith && NUMBER_WORDS_AND_DIGITS(attackedWith[1]!) !== undefined) {
        ifState = { ...ifState, selfAttackedWith: NUMBER_WORDS_AND_DIGITS(attackedWith[1]!)! };
        body = attackedWith[2]!;
      }
      // Avengers Assemble! : « if you attacked with a Hero this turn or a Hero entered the battlefield under your control this turn, … ».
      const heroTurn = /^if you attacked with an? ([A-Z][a-z]+) this turn or an? ([A-Z][a-z]+) entered the battlefield under your control this turn, (.+)$/.exec(body);
      if (heroTurn) {
        ifState = { ...ifState, heroTurn: { attacked: heroTurn[1]!, entered: heroTurn[2]! } };
        body = heroTurn[3]!;
      }
      // Délire, seuil… : « if there are four or more card types among cards in your graveyard, … » (les conditions des « as long as », lues par `parseStaticCondition`).
      const stateIf = /^if (an opponent is the monarch|it's the first combat phase of (?:the|your) turn|it's your main phase|an? land entered the battlefield under your control this turn.*?|an? creature entered the battlefield under (?:your|an opponent's) control this turn|you control \w+ or more [A-Za-z]+ with different names|a creature card was put into your graveyard from anywhere this turn|(?:there (?:are|is) |you descended|you control no |you(?:'ve| have)? (?:gained|attacked|cast|drawn|the city's|completed)|you didn't activate a loyalty |you're |you have (?!\d+ or more life)|an opponent (?:has \w+ or more \w+|is poison)|an? creature died|(?:another|an?) [A-Z][a-z]+ died under |you control \w+ or more lands with different |you control three or more creatures with different |you control a creature with power greater than its |a permanent left the battlefield |a card is exiled with|\w+ or more players have lost|\w+ or more creatures died under |you've been dealt \w+ or more damage |you drew a card last |\w+ or more cards were put into your graveyard |they cast \w+ or more spells |that player has less than half their starting life|the number of .+? is greater than the number of ).+?), (.+)$/i.exec(body);
      const stateCond = stateIf ? parseStaticCondition(stateIf[1]!) : null;
      if (stateIf && stateCond && (stateCond.kind !== "self" || ["firstCombatPhase", "firstCombatPhaseYourTurn", "yourMainPhase"].includes(stateCond.state)) && stateCond.kind !== "targets") {
        ifState = { ...ifState, condition: stateCond };
        body = stateIf[2]!;
        // Zimone, All-Questioning : « … you control a prime number of lands, …, then put that many +1/+1 counters on it » : « that many » = ce nombre.
        const prime = /\byou control a prime number of (.+)$/i.exec(stateIf[1]!);
        if (prime) body = body.replace(/\bput that many (\+1\/\+1) counters on it\b/i, `put a number of $1 counters on it equal to the number of ${prime[1]!} you control`);
        // River Song's Diary : « if there are four or more cards exiled with this artifact, choose one of them at random » : « them » = ces cartes.
        if (/\bcards exiled with (?:it|~|this \w+)$/i.test(stateIf[1]!)) body = body.replace(/^choose one of them at random\b/i, "choose a card exiled with ~ at random");
      }
      // Carpet of Flowers : « if you haven't added mana with this ability this turn, … » (603.4).
      const noManaYet = /^if you haven't added mana with this ability this turn, (.+)$/i.exec(body);
      if (noManaYet) {
        ifState = { ...ifState, noManaAddedThisTurn: true };
        body = noManaYet[1]!;
      }
      // Wakka, Devoted Guardian : « if a counter was put on ~ this turn, … » (603.4).
      const counterThisTurn = /^if a counter was put on ~ this turn, (.+)$/i.exec(body);
      if (counterThisTurn) {
        ifState = { ...ifState, selfCounterThisTurn: true };
        body = counterThisTurn[1]!;
      }
      // The Ozolith : « if ~ has counters on it, … » (603.4 : vérifié au déclenchement et à la résolution).
      const selfHasCounters = /^if ~ has (?:one or more )?counters on it, (.+)$/i.exec(body);
      if (selfHasCounters) {
        ifState = { ...ifState, condition: { kind: "selfCounters", counter: "*", min: 1 } };
        body = selfHasCounters[1]!;
      }
      // Young Hero Role : « if its toughness is 3 or less, … » (la source du déclencheur).
      const selfStat = /^if its (power|toughness) is (\w+) or (less|greater), (.+)$/i.exec(body);
      if (selfStat && NUMBER_WORDS_AND_DIGITS(selfStat[2]!) !== undefined && !!condition) {
        const n = NUMBER_WORDS_AND_DIGITS(selfStat[2]!)!;
        ifState = { ...ifState, selfStat: { stat: selfStat[1]!.toLowerCase() as "power" | "toughness", ...(selfStat[3]!.toLowerCase() === "less" ? { max: n } : { min: n }) } };
        body = selfStat[4]!;
      }
      // Captain Marvel, Apex Avenger : « if it's not a Kree, … ».
      const notKind = /^if it's not an? ([A-Z][a-z]+), (.+)$/.exec(body);
      if (notKind && condition?.on === "countersPut") {
        ifState = { ...ifState, eventNotSubtype: notKind[1]! };
        body = notKind[2]!;
      }
      // Jason Bright : « if its power was different from its base power » (force en partant ≠ force de base, dernière information connue).
      let ifPowerChanged = false;
      const powerChanged = /^if its power was different from its base power, (.+)$/i.exec(body);
      if (powerChanged && condition?.on === "dies") {
        ifPowerChanged = true;
        body = powerChanged[1]!;
      }
      let ifDiedNotSubtype: string | undefined;
      if (notKind && condition?.on === "dies" && condition.self) {
        ifDiedNotSubtype = notKind[1]!;
        body = notKind[2]!;
      }
      // Wilhelt : « Whenever another Zombie you control dies, if it didn't have decayed, … » : mots-clés de la dernière information connue (603.10a), comme « a creature without flying dies ».
      const didntHave = /^if it didn't have ([a-z ]+), (.+)$/i.exec(body);
      if (didntHave && condition?.on === "dies" && !condition.self && !condition.keyword) {
        condition = { ...condition, keyword: { keywords: [didntHave[1]!.toLowerCase()], without: true } };
        conditions = [condition, ...(conditions?.slice(1) ?? [])];
        body = didntHave[2]!;
      }
      // Renommée (702.112a) : « if it isn't renowned ».
      const notRenowned = /^if (?:it|~) isn't renowned, (.+)$/i.exec(body);
      if (notRenowned) {
        ifState = { ...ifState, notRenowned: true };
        body = notRenowned[1]!;
      }
      // Vitesse maximale (702.179f) : la capacité n'existe qu'à la vitesse 4.
      const speed4 = /^if your speed is 4, (.+)$/i.exec(body);
      if (speed4) {
        ifState = { ...ifState, maxSpeed: true };
        body = speed4[1]!;
      }
      // Évolution : « if that creature has greater power or toughness than ~ ».
      const evolve = /^if that creature has greater power or toughness than ~, (.+)$/i.exec(body);
      if (evolve) {
        ifState = { ...ifState, evolve: true };
        body = evolve[1]!;
      }
      const selfCounters = /^if (?:~|this (?:creature|enchantment|artifact|permanent)) has (\w+) or more (\+1\/\+1|-1\/-1|\w+) counters on it, (.+)$/i.exec(body);
      if (selfCounters && NUMBER_WORDS_AND_DIGITS(selfCounters[1]!) !== undefined) {
        ifState = { ...ifState, selfCounters: { kind: selfCounters[2]!.toLowerCase(), atLeast: NUMBER_WORDS_AND_DIGITS(selfCounters[1]!)! } };
        // Ingenious Prodigy : « if ~ has one or more +1/+1 counters on it, you may remove a +1/+1 counter from it » : « it » est ~.
        body = selfCounters[3]!.replace(/\b(counters? from) it\b/i, "$1 ~");
      }
      // Purestrain Genestealer : « you may remove a +1/+1 counter from it. If you do, search … » : retirer un marqueur exige d'en avoir un
      // (même garde qu'Ingenious Prodigy, au déclenchement et à la résolution), « it » est ~.
      const removeThenDo = /^(you may remove (?:a|one) (\+1\/\+1|-1\/-1|[a-z]+) counter from) it\. (if you do, .+)$/i.exec(body);
      if (removeThenDo) {
        ifState = { ...ifState, selfCounters: { kind: removeThenDo[2]!.toLowerCase(), atLeast: 1 } };
        body = `${removeThenDo[1]!} ~. ${removeThenDo[3]!}`;
      }
      // Gatewatch Beacon : « if this artifact has loyalty counters on it, … » (au moins un).
      // Disparition (702.63a-b) : « if this permanent has a time counter on it, remove a time counter from it » (au moins un, au déclenchement et à la résolution, 603.4).
      const anyCounters = /^if ~ has (?:an? )?(\+1\/\+1|-1\/-1|[a-z]+) counters? on it, (.+)$/i.exec(body);
      if (anyCounters) {
        ifState = { ...ifState, selfCounters: { kind: anyCounters[1]!.toLowerCase(), atLeast: 1 } };
        body = anyCounters[2]!.replace(/\b(counters? from) it\b/i, "$1 ~");
      }
      // Woolly Razorback : « Whenever ~ blocks, remove an ice counter from it » : « it » est ~, le seul objet de l'événement.
      if (condition && (("self" in condition && condition.self) || (condition.on === "combat" && /^whenever ~ (?:attacks|blocks|attacks or blocks),/i.test(tilde)))) body = body.replace(/^(remove an? \S+ counter from) it(?=\.?$)/i, "$1 ~");
      // Force Bubble : « When there are four or more depletion counters on ~, sacrifice it » : « it » est aussi ~.
      // Mazemind Tome : « exile it. If you do, … », Homarid : « remove all tide counters from it » : de même (pas d'objet d'événement).
      if (condition?.on === "stateHolds" && condition.condition.kind === "selfCounters") body = body.replace(/^sacrifice it(?=\.?$)/i, "sacrifice ~").replace(/^exile it(?=\.)/i, "exile ~").replace(/^(remove all \S+ counters from) it(?=\.?$)/i, "$1 ~");
      // Fusion (701.42, 603.4) : « if you both own and control ~ and a creature named Bruna, …, exile them, then meld them » :
      // condition d'intervention, vérifiée aussi au déclenchement (l'effet `meld` la revérifie à la résolution).
      const meldIf = /^if you both own and control ~ and (?:a|an) (creature|land|artifact) named (.+?), exile them, then meld them into /i.exec(body);
      if (meldIf) ifState = { ...ifState, meld: { partner: meldIf[2]!, partnerType: meldIf[1]!.toLowerCase() } };
      // Cartes « Enduring » : « When ~ dies, if it was a creature, … » : seule une créature meurt dans le moteur (700.4, événement `dies`), la condition est donc remplie.
      const wasCreature = /^if it was a creature, (.+)$/i.exec(body);
      if (wasCreature && condition?.on === "dies" && condition.self) body = wasCreature[1]!;
      // Salt Road Ambushers : « Whenever another permanent you control is turned face up, if it's a creature, … » (le permanent retourné est celui de l'événement).
      const turnedCreature = /^if it's a creature, (.+)$/i.exec(body);
      if (turnedCreature && condition?.on === "turnedFaceUp" && !condition.self) {
        condition = { ...condition, creature: true };
        conditions = [condition, ...(conditions?.slice(1) ?? [])];
        body = turnedCreature[1]!;
      }
      // Résurrection, persistance : « When ~ dies, if it had no +1/+1 counters on it, … » (dernière information connue de la créature).
      let ifNoCounters: string | undefined;
      const hadNo = /^if it had no (\+1\/\+1|-1\/-1) counters on it, (.+)$/i.exec(body);
      if (hadNo && condition?.on === "dies" && condition.self) {
        ifNoCounters = hadNo[1]!;
        body = hadNo[2]!;
      }
      let ifHadCounters = false;
      let ifHadCounterKind: string | undefined;
      const hadSome = /^if it had (?:one or more |an? )?(?:(\+1\/\+1|-1\/-1|(?!no )[a-z]+) )?counters? on it, (.+)$/i.exec(body);
      if (hadSome && (condition?.on === "dies" || condition?.on === "leaves")) {
        ifHadCounters = true;
        // Slurrk, Reyhan : « if it had a +1/+1 counter on it » (marqueurs de cette sorte, dernière information connue, 603.10a).
        if (hadSome[1]) ifHadCounterKind = hadSome[1].toLowerCase();
        body = hadSome[2]!;
        // Reyhan : « put that many +1/+1 counters on target creature » : autant de marqueurs de cette sorte qu'en avait la créature.
        if (ifHadCounterKind) body = body.replace(new RegExp(`\\bput that many ${ifHadCounterKind.replace(/[+/]/g, (c) => `\\${c}`)} counters on `, "i"), `put its ${ifHadCounterKind} counters on `);
      }
      // Cass, Hand of Vengeance : « if it was enchanted or equipped » (Auras ou Équipements attachés en mourant, dernière information connue).
      let ifWasAttached = false;
      const wasAttached = /^if it was enchanted or equipped, (.+)$/i.exec(body);
      if (wasAttached && condition?.on === "dies") {
        ifWasAttached = true;
        body = wasAttached[1]!;
      }
      // Kicker (702.33d) : « When ~ enters, if it was kicked, … ».
      let ifKicked = false;
      let ifKickedWith: string | undefined;
      let ifKickedTimes: number | undefined;
      const wasKicked = /^if (?:it|~|he|she|this spell) was kicked(?: with its ((?:\{[^}]+\})+) kicker| (twice))?, (.+)$/i.exec(body);
      if (wasKicked && (condition?.on === "enters" || condition?.on === "cast") && condition.self) {
        ifKicked = true;
        if (wasKicked[1]) ifKickedWith = wasKicked[1].toUpperCase();
        if (wasKicked[2]) ifKickedTimes = 2;
        body = wasKicked[3]!;
      }
      // Vitu-Ghazi Inspector, Orator of Ojutai : « When ~ enters, if evidence was collected, … » (603.4) ; la condition reste aussi sur l'effet (`ifExtra`), revérifiée à la résolution.
      const ifExtra = condition?.on === "enters" && condition.self && new RegExp(`^if ${COND_EXTRA}, `, "i").test(body);
      // Incarnations (Deceit, Emptiness, Vibrance) : « if {B}{B} was spent to cast it, … » (intervening if, 603.4).
      let ifManaSpent: string | undefined;
      const manaWasSpent = /^if ((?:\{[WUBRGC]\})+) was spent to cast (?:it|~|this (?:spell|creature|permanent|artifact))(?:,| and) (.+)$/i.exec(body);
      if (manaWasSpent && condition?.on === "enters" && condition.self) {
        ifManaSpent = [...manaWasSpent[1]!.matchAll(/\{(.)\}/g)].map((x) => x[1]!.toUpperCase()).join("");
        body = manaWasSpent[2]!;
      }
      // Smaug, Mastermind Plum, Marut, Hired Hexblade : « if mana from a Treasure was spent to cast it, … » (intervening if, 603.4).
      let ifManaSpentCond: ManaSpentCond | undefined;
      const originSpent = /^if (.+? (?:was|were|wasn't|was not) spent to cast (?:it|this creature|that spell)), (.+)$/i.exec(body);
      if (originSpent && (condition?.on === "cast" || (condition?.on === "enters" && condition.self))) {
        const cond = conditionManaDepense(originSpent[1]!) ?? conditionManaDepense(originSpent[1]!.replace(/ (?:it|this creature)$/i, " ~"));
        if (cond?.from) {
          ifManaSpentCond = { from: cond.from, ...(cond.min ? { min: cond.min } : {}) };
          body = originSpent[2]!;
        } else if (cond && !cond.of && (cond.symbols || cond.colors) && (cond.not || condition?.on === "cast")) {
          // Wumpus Aberration, Drowner of Truth, Sahagin : le même contrôle sur le mana dépensé (le sort de l'événement, ou la source).
          ifManaSpentCond = cond;
          body = originSpent[2]!;
        }
      }
      // Plaxmanta, Court Hussar (cycle des Hussards) : « sacrifice it unless {W} was spent to cast it » : la capacité n'a d'effet que si ce mana n'a pas été dépensé
      // (la dépense est connue dès l'arrivée : la capacité ne se déclenche pas sinon, sans autre différence avec un contrôle à la résolution).
      let ifManaNotSpent: string | undefined;
      const manaNotSpent = /^sacrifice (?:it|~|this creature) unless ((?:\{[WUBRGC]\})+) was spent to cast (?:it|~|this creature)\.?$/i.exec(body);
      if (manaNotSpent && condition?.on === "enters" && condition.self) {
        ifManaNotSpent = [...manaNotSpent[1]!.matchAll(/\{(.)\}/g)].map((x) => x[1]!.toUpperCase()).join("");
        body = "sacrifice ~";
      }
      // Boromir, Warden of the Tower : « if no mana was spent to cast it, … » (le sort de l'événement, intervening if 603.4).
      let ifEventNoMana = false;
      const noManaSpent = /^if no mana was spent to cast (?:it|that spell), (.+)$/i.exec(body);
      if (noManaSpent && condition?.on === "cast") {
        ifEventNoMana = true;
        body = noManaSpent[1]!;
      }
      // Boreal Outrider : « if {S} of any of that spell's colors was spent to cast it, … » (intervening if, 603.4).
      let ifEventSnowColor = false;
      const snowColor = /^if \{S\} of any of that spell's colors was spent to cast it, (.+)$/i.exec(body);
      if (snowColor && condition?.on === "cast") {
        ifEventSnowColor = true;
        body = snowColor[1]!;
      }
      let ifCastAlt: CastAltKind | undefined;
      // Rocket-Powered Goblin Glider : « When this Equipment enters, if it was cast from your graveyard, … » (603.4).
      let ifCastFromGraveyard = false;
      const duCimetiere = /^if (?:it|he|she) was cast from your graveyard, (.+)$/i.exec(body);
      if (duCimetiere && condition?.on === "enters" && condition.self) {
        ifCastFromGraveyard = true;
        body = duCimetiere[1]!;
      }
      const altPaid = /^if (?:its|his|her|their) (surge|spectacle|blitz|dash|prowl|sneak|mayhem|freerunning|web-slinging|madness) cost was paid, (.+)$/i.exec(body) ?? /^if (?:it was|he was|she was|they were) cast using (web-slinging|mayhem|sneak|freerunning), (.+)$/i.exec(body);
      if (altPaid && condition?.on === "enters" && condition.self) {
        ifCastAlt = altPaid[1]!.toLowerCase() as "surge";
        body = altPaid[2]!;
      }
      const wasCast = /^if (?:(?:it|he|she) was cast|you cast (?:it|him|her)), (.+)$/i.exec(body);
      if (wasCast && condition?.on === "enters") {
        condition.ifCast = true;
        body = wasCast[1]!;
      }
      // Ornery Dilophosaur : « if you control a creature with power 4 or greater, … » (le corps garde la condition : elle est revérifiée à la résolution).
      let ifControls: TriggeredAbility["ifControls"];
      const controls = /^if you control (an?|another) (?!commander\b)(.+?), /i.exec(body);
      if (controls && !/ or more /i.test(controls[2]!)) {
        const base = parsePermanentFilterText(controls[2]!);
        if (base) ifControls = { filter: { ...base, controller: "you" }, atLeast: 1, ...(/^another$/i.test(controls[1]!) ? { another: true } : {}) };
      }
      const untapped = /^if ~ is untapped, (.+)$/i.exec(body);
      if (untapped) {
        ifUntapped = true;
        body = untapped[1]!;
      }
      const tappedSelf = /^if ~ is tapped, (.+)$/i.exec(body);
      if (tappedSelf) {
        ifTapped = true;
        body = tappedSelf[1]!.replace(/^it deals\b/i, "~ deals");
      }
      // « Whenever ~ attacks, put a +1/+1 counter on it » : « it » est la source elle-même.
      // Heroic : « Whenever you cast a spell that targets ~, put a +1/+1 counter on it » : « it » est encore la source.
      // Apex Altisaur : « Whenever ~ is dealt damage, it fights up to one target creature you don't control » : la source se bat.
      if (/^~ /.test(m[2]!) || /\bthat targets ~$/.test(m[2]!)) body = body.replace(/^put (an? [^ ]+ counter) on it\b/i, "put $1 on ~").replace(/^it deals\b(?! \d+ damage divided)/i, "~ deals").replace(/^it fights\b/i, "~ fights").replace(/\bIt can't be blocked this turn/, "~ can't be blocked this turn");
      // Aradesh, the Founder : « if it enlisted a creature this combat, the creature that attacked gains … ».
      const enlistedIf = /^if it enlisted a creature this combat, (.+)$/i.exec(body);
      if (enlistedIf && condition?.on === "combat" && condition.attacks) {
        condition = { ...condition, enlisted: true };
        conditions = [condition, ...(conditions?.slice(1) ?? [])];
        body = enlistedIf[1]!.replace(/^the creature that attacked\b/i, "that creature");
      }
      // ED-E, Lonesome Eyebot : « Whenever you attack, if … quest counters on ~, put a quest counter on it » : « it » est la source (aucun objet d'événement).
      if (/^you attack$/i.test(m[2]!)) body = body.replace(/\bput (an? [^ ]+ counter) on it\b/i, "put $1 on ~");
      // MacCready, Lamplight Mayor : « Whenever a creature … attacks you, its controller loses 2 life » : « its » est la créature de l'événement.
      if (/^an? (?!opponent\b|player\b)[^,]*\battacks you\b/i.test(m[2]!)) body = body.replace(/^its controller\b/i, "attacking player");
      // Bonecrusher Giant : « Whenever ~ becomes the target of a spell, ~ deals 2 damage to that spell's controller » : le joueur de l'événement.
      if (/becomes the target of a spell\b/i.test(m[2]!)) body = body.replace(/\bthat spell's controller\b/gi, "that player");
      // Tar Pit Warrior, Mardu Blazebringer : « When ~ becomes the target of a spell, sacrifice it » : « it » est la source (si le corps ne parle d'aucun autre objet).
      if (/^~ /.test(m[2]!) && !/\b(?:create|target|return|exile|put|gain control|copy)\b/i.test(body.replace(/ unless .*$/i, ""))) body = body.replace(/\bsacrifice it\b(?! at the beginning)/gi, "sacrifice ~");
      // Overclocked Electromancer : « if that creature was dealt excess damage this turn, you get X {E}, where X is that excess damage » (120.4a).
      const excessIf = /^if that creature was dealt excess damage this turn, (.+)$/i.exec(body);
      if (excessIf && condition?.on === "dealsDamage" && condition.to === "creature") {
        condition = { ...condition, excess: true };
        conditions = conditions?.map((c) => (c.on === "dealsDamage" ? { ...c, excess: true } : c)) ?? null;
        body = excessIf[1]!.replace(/\bX (\{E\}|damage|life|cards?)(.*?), where X is that excess damage/i, "that many $1$2");
      }
      let parsed = parseTriggerBody(body);
      // Loamcrafter Faun, Swashbuckler Extraordinaire : « you may discard one or more … . When you do, up to that many target … ».
      const redit = condition && parsed && parsed.effects.unknown.length > 0 ? redireCorps(body) : null;
      if (redit) {
        const relu = parseTriggerBody(redit);
        if (relu && relu.effects.unknown.length === 0) [body, parsed] = [redit, relu];
      }
      // Spined Sliver : « Whenever a Sliver becomes blocked, that Sliver gets … » : le type nommé par l'événement désigne sa créature.
      if (condition && parsed && parsed.effects.unknown.length > 0) {
        const genre = /^(?:an?|another) ([A-Z][a-z]+)\b/.exec(m[2]!)?.[1];
        const nomme = genre && condition.filter?.subtype === genre && body.replace(new RegExp(`\\bthat ${genre}\\b`, "g"), "that creature");
        if (nomme && nomme !== body) {
          body = nomme;
          parsed = parseTriggerBody(body);
        }
      }
      if (condition && (!parsed || parsed.effects.unknown.length > 0) && hotePossible(condition) && !/^if /i.test(body)) {
        // Fatal Attraction : « When ~ enters, it deals 2 damage to enchanted creature » : « it » est l'Aura.
        parsed = relireSurLHote(condition.on === "enters" ? body.replace(/^it (?=deals? )/i, "~ ") : body, (texte) => parseTriggerBody(texte)) ?? parsed;
      }
      if (parsed) marqueursDeLObjet(m[2]!, body, parsed.effects);
      if (!condition || !parsed || parsed.effects.unknown.length > 0 || (parsed.effects.effects.length === 0 && !parsed.effects.modes)) {
        const relus = V.noLineRewrite ? null : relireDeclencheur(tilde, (texte) => parsePermanentAbilities(texte, cardName, typeLine));
        if (relus) result.triggers.push(...relus.map((t) => ({ ...t, text: line })));
        else result.unknown.push(line);
        continue;
      }
      // Kolodin : « Whenever a Vehicle you control enters, it becomes an artifact creature … » : « it » est l'objet arrivé, pas la source.
      if (/^it becomes\b/i.test(body) && conditions?.every((c) => c.on === "enters" && !c.self)) {
        parsed.effects.effects = parsed.effects.effects.map((e) => (e.type === "animate" && e.self ? { ...e, self: undefined, event: true } : e));
      }
      // Relentless Dead : « you may pay {X}. If you do, return target … with mana value X » : la cible est choisie avant que X soit payé (603.3d) ;
      // la légalité dépendrait d'un X encore inconnu : non géré plutôt que faux.
      if (/\{X\}/.test(parsed.payMana ?? "") && parsed.effects.targets.some((t) => t.permanent?.threshold?.amount === "X" || t.graveyard?.threshold?.amount === "X" || t.spell?.threshold?.amount === "X" || t.maxX)) {
        result.unknown.push(line);
        continue;
      }
      // Puca's Covenant : « a creature … dies, … with mana value less than or equal to the number of counters on that creature » : les marqueurs
      // de l'objet de l'événement, pas ceux de la source : non géré plutôt que faux.
      if (/\bon that (?:creature|permanent)\b/i.test(line) && conditions!.some((c) => "self" in c && !c.self) && parsed.effects.targets.some((t) => /"selfCounters"/.test(JSON.stringify(t.graveyard?.threshold ?? t.permanent?.threshold ?? "")))) {
        result.unknown.push(line);
        continue;
      }
      // Effets dont l'objet désigné n'est pas celui que la phrase nomme avec ces événements, ou capacité de mana déclenchée (605.1b) : non géré plutôt que faux.
      if (conditions!.some((c) => corpsMalCompris(c, parsed.effects.effects))) {
        const relus = V.noLineRewrite ? null : relireDeclencheur(tilde, (texte) => parsePermanentAbilities(texte, cardName, typeLine));
        if (relus) result.triggers.push(...relus.map((t) => ({ ...t, text: line })));
        else result.unknown.push(line);
        continue;
      }
      // Lingering Death, Slow Motion : « that player sacrifices that creature », Soul Tithe : « sacrifices it » : le permanent enchanté ; Gorbag : « a Goblin or Orc you control deals combat damage to a player, you may sacrifice it ».
      if ((condition.on === "step" && condition.attachedController && /\bsacrifices (?:that creature|it)\b/i.test(body)) || (condition.on === "combatDamage" && condition.filter && !condition.subject && /\bsacrifice it\b/i.test(body))) {
        parsed.effects.effects = parsed.effects.effects.map((e) => (e.type === "sacrificeSelf" ? { type: "sacrificeEvent" as const, ...(e.ifPaid !== undefined ? { ifPaid: e.ifPaid } : {}), ...(condition.on === "step" ? { by: "event" as const } : {}) } : e));
      }
      // Rage Forger, Extra Arms, Hawkeye's Bow : « a creature …, that creature / it deals 1 damage » : elle est la source des blessures, pas le permanent (119.7).
      if (/^(?:an?|another|enchanted|equipped) (?!opponent\b|player\b|spell\b|ability\b|source\b)/i.test(m[2]!) && /^(?:you may (?:pay [^.]+\. If you do, )?(?:have )?)?(?:it|that creature|enchanted creature|equipped creature) deals? /i.test(body)) {
        const [premier, ...suite] = parsed.effects.effects;
        if (premier?.type === "damage" || (premier?.type === "damageGroup" && premier.permanents.length === 0)) parsed.effects.effects = [{ ...premier, fromEvent: true }, ...suite];
      }
      // 702.100d : la créature « évolue » quand sa capacité d'évolution met des marqueurs +1/+1 sur elle (« Whenever this creature evolves »).
      // Watchful Radstag : « Whenever this creature evolves, create a token that's a copy of it » : « it » est la source.
      if (condition.on === "evolves") parsed.effects.effects = parsed.effects.effects.map((e) => (e.type === "copyEventCard" && !e.except && !e.haste ? { type: "copySelf" as const } : e));
      if (ifState?.evolve) parsed.effects.effects = parsed.effects.effects.map((e) => (e.type === "counterSelf" && e.kind === "+1/+1" && e.count > 0 ? { ...e, evolve: true } : e));
      // « Whenever equipped creature attacks, … it gets +X/+X » : « it » est la créature qui attaque, pas la source.
      // Asari Captain : « a Samurai or Warrior you control attacks alone, it gets +1/+0 … for each … ».
      // Berserk Murlodont, General Marhault Elsdragon : « … becomes blocked, it gets +1/+1 … for each creature blocking it » ; Angelic Exaltation : « a creature you control attacks alone, it gets +X/+X … ».
      const autreCreature =
        (condition.on === "combat" && (condition.attached || (condition.filter && condition.subject !== "self" && conditions!.length === 1))) ||
        (condition.on === "becomesBlocked" && conditions!.length === 1 && (!!condition.whose || (!!condition.filter && condition.subject !== "self"))) ||
        (condition.on === "attack" && conditions!.length === 1 && !!condition.alone);
      if (autreCreature && /\b(?:it|that creature) gets\b/i.test(body)) {
        const vuDe = <T,>(x: T): T => (JSON.stringify(x ?? null).includes('"blockingSelf"') ? (JSON.parse(JSON.stringify(x).replace('"blockingSelf":true', '"blockingSelf":true,"evenement":true')) as T) : x);
        parsed.effects.effects = parsed.effects.effects.map((e) => (e.type === "pumpSelf" || e.type === "pumpEvent" ? { ...e, type: "pumpEvent" as const, ...(e.x ? { x: vuDe(e.x) } : {}) } : e)) as typeof parsed.effects.effects;
      }
      // 603.4 : « At …, if Y, Z » dont le corps garde la condition (« if you control five or more Deserts », « if you have fewer than seven cards in hand ») :
      // sans Y, la capacité ne se déclenche pas ; les effets la revérifient aussi à la résolution.
      const siDuCorps = ifControls ? undefined : /^if ([^,."]+), /i.exec(body)?.[1];
      for (const each of conditions!) result.triggers.push({
        text: line,
        condition: each,
        // Long Feng : « another creature you control or a land you control is put into … » : deux descriptions du même événement, une seule capacité (603.2c).
        ...(conditions!.length > 1 && conditions!.every((c) => c.on === conditions![0]!.on && !!c.filter) ? { variante: true as const } : {}),
        effects: parsed.effects,
        ifUntapped,
        ...(ifTapped ? { ifTapped } : {}),
        optional: parsed.optional,
        ...(parsed.payMana ? { payMana: parsed.payMana } : {}),
        ...(parsed.payMax !== undefined ? { payMax: parsed.payMax } : {}),
        ...(parsed.payLife ? { payLife: parsed.payLife } : {}),
        ...(parsed.unless ? { unless: parsed.unless } : {}),
        ...(oncePerTurn ? { oncePerTurn } : {}),
        ...(uneSeuleFois ? { uneSeuleFois } : {}),
        ...(onceIfDone ? { onceIfDone } : {}),
        ...(onlyIf ? { onlyIf } : {}),
        // Journey to Eternity : l'Aura revient du cimetière, mais sa capacité se déclenche sur le champ de bataille (« When enchanted creature dies »).
        ...(parsed.effects.effects.some((e) => (e.type === "returnSelfToBattlefield" && !e.underYou) || (e.type === "returnSelf" && !e.anyZone) || (e.type === "returnSelfAttached" && e.fromGraveyard) || e.type === "lancerSourceDuCimetiere" || (e.type === "preconsLot4" && e.op.op === "relancerCeTour") || (condition?.on === "enters" && !condition.self && e.type === "delayedObject" && e.of === "self" && /^return ~ from your graveyard\b/i.test(e.text))) || (condition?.on === "toGraveyard" && condition.selfOnly) || fromGraveyardBody || parsed.effects.effects.some((e) => e.type === "mayPayCost" && e.cost.exileSelfFromGraveyard) ? { fromGraveyard: true } : {}),
        ...(inGraveyardOrBattlefield ? { fromGraveyard: true, alsoOnBattlefield: true } : {}),
        ...(ifControls ? { ifControls } : {}),
        ...(ifState ? { ifState } : {}),
        ...siDeTete(siDuCorps, m[2]!, each),
        ...(ifNoCounters ? { ifNoCounters } : {}),
        ...(ifDiedNotSubtype ? { ifDiedNotSubtype } : {}),
        ...(ifPowerChanged ? { ifPowerChanged } : {}),
        ...(ifHadCounters ? { ifHadCounters } : {}),
        ...(ifHadCounterKind ? { ifHadCounterKind } : {}),
        ...(ifWasAttached ? { ifWasAttached } : {}),
        ...(ifKicked ? { ifKicked } : {}),
        ...(ifExtra ? { ifExtra } : {}),
        ...(ifKickedWith ? { ifKickedWith } : {}),
        ...(ifKickedTimes ? { ifKickedTimes } : {}),
        ...(ifCastAlt ? { ifCastAlt } : {}),
        ...(ifCastFromGraveyard ? { ifCastFromGraveyard } : {}),
        ...(ifManaSpent ? { ifManaSpent } : {}),
        ...(ifManaSpentCond ? { ifManaSpentCond } : {}),
        ...(ifManaNotSpent ? { ifManaNotSpent } : {}),
        ...(ifEventNoMana ? { ifEventNoMana } : {}),
        ...(ifEventSnowColor ? { ifEventSnowColor } : {}),
      });
      continue;
    }
    // Valentin, Dean of the Vein : « If a nontoken creature an opponent controls would die, exile it instead. When you do, you may pay {2}. If you do, … » :
    // le remplacement (614.1a) et la capacité réflexe (603.12) qui se déclenche chaque fois qu'il exile ainsi une carte.
    const replaceReflexive = /^(if .+? would die, exile it instead)\. When you do, (.+)$/i.exec(tilde);
    if (replaceReflexive) {
      const st = parseStaticLine(replaceReflexive[1]!);
      const sub = parsePermanentAbilities(`Whenever ~ exiles a card this way, ${replaceReflexive[2]!}`, cardName, typeLine);
      if (st?.kind === "graveyardReplace" && sub.triggers.length === 1 && sub.unknown.length === 0 && sub.statics.length === 0 && sub.triggers[0]!.effects.unknown.length === 0) {
        result.statics.push(st);
        result.triggers.push({ ...sub.triggers[0]!, text: line });
        continue;
      }
    }
    // Valley Rannet : « Mountaincycling {2}, forestcycling {2} » : plusieurs recyclages sur une ligne, une capacité chacun (702.29e).
    const cyclings = /^(?:(?:Basic land|[A-Za-z]+)cycling (?:\{[^}]+\})+, )+(?:Basic land|[A-Za-z]+)cycling (?:\{[^}]+\})+$/i.test(tilde) ? tilde.split(", ").map((p) => parseActivatedLine(p.charAt(0).toUpperCase() + p.slice(1), false)) : [];
    if (cyclings.length > 0 && cyclings.every((a) => a)) {
      for (const a of cyclings) result.activated.push({ ...a!, text: line });
      continue;
    }
    // Pearl Shard : « {3}, {T} or {W}, {T}: … » : l'un des deux coûts au choix, une capacité chacun.
    const deuxCouts = /^((?:\{[^}]+\})+, \{T\}) or ((?:\{[^}]+\})+, \{T\}): (.+)$/i.exec(tilde);
    if (deuxCouts) {
      const lues = [deuxCouts[1]!, deuxCouts[2]!].map((cout) => parseActivatedLine(`${cout}: ${deuxCouts[3]!}`, planeswalker));
      if (lues.every((a) => a && a.effects.unknown.length === 0)) {
        for (const a of lues) result.activated.push({ ...a!, text: line });
        continue;
      }
    }
    // Fourrager (701.61a) : exiler trois cartes de son cimetière ou sacrifier un Aliment, une capacité pour chacun (Thornvault Forager).
    const fourrager = /^((?:\{[^}]+\}(?:, )?)*)forage: (.+)$/i.exec(tilde);
    if (fourrager) {
      const lues = ["Exile three cards from your graveyard", "Sacrifice a Food"].map((cout) => parseActivatedLine(`${fourrager[1]!}${cout}: ${fourrager[2]!}`, planeswalker));
      if (lues.every((a) => a && a.effects.unknown.length === 0)) {
        for (const a of lues) result.activated.push({ ...a!, text: line });
        continue;
      }
    }
    // Un « : » entre guillemets (Imprisoned in the Moon : « … land with "{T}: Add {C}" … ») n'est pas le coût d'une capacité activée.
    const quote = tilde.indexOf('"');
    const activated = quote >= 0 && tilde.indexOf(":") > quote ? null : parseActivatedLine(tilde, planeswalker);
    if (activated) {
      // Les capacités de mana « {T}: Add … » sans autre coût passent par « engager pour du mana ».
      // Avec un effet sur le contrôleur que lit `manaOptionsDetailed` (« ~ deals N damage to you », « You lose N life » : Ancient Tomb,
      // terrains de douleur), aussi : c'est une capacité de mana (605.1a), sans la pile (605.3b), même si la phrase « Add {B} or {R} » n'est pas lue ici.
      if (manaRiderLine(tilde)) continue;
      if (activated.mana && activated.effects.effects.length > 0 && activated.effects.effects.every((e) => e.type === "mana" || e.type === "manaAny" || e.type === "manaPer" || e.type === "manaCombo") && /^\{T\}$/i.test(activated.costText.trim()) && manaOptionsDetailed("", tilde).length > 0 && !activated.effects.effects.some((e) => e.type === "manaPer" || (e.type === "manaCombo" && typeof e.count !== "number" && e.count !== "X"))) {
        continue;
      }
      // « {T}: Add one mana of the chosen color. » (Coldsteel Heart, Chrome Mox) : proposé en engageant la carte (`cardManaDetailed`), pas une seconde fois ici.
      if (MANA_SELON_LA_PARTIE.test(tilde)) activated.effects = { targets: [], effects: [], unknown: [tilde.slice(tilde.indexOf(":") + 1).trim()] };
      result.activated.push({ ...activated, text: activated.texteDonne ? activated.text : line });
      continue;
    }
    const pair = parseStaticPair(tilde);
    if (pair) {
      result.statics.push(...pair);
      continue;
    }
    let stat = remplacementDonne(tilde, (x) => parseStaticLine(x)) ?? parseStaticLine(tilde);
    // Une capacité donnée entre guillemets doit être lue, et ne pas nommer la source (« ~ » y désigne le permanent qui la reçoit) ;
    // sinon, la lecture d'avant (sans les guillemets) reste.
    if (stat && "grantText" in stat && stat.grantText && !grantedTextsRead(stat.grantText, line, cardName)) {
      stat = parseStaticLine(tilde, { noQuoted: true });
      // La lecture de repli (« Creatures you control have "Whenever …" ») garde elle aussi le texte donné : s'il n'est pas lu,
      // la ligne n'est pas gérée (sinon la carte est comptée « full » à tort : Kira, Nadu, Mesmeric Sliver…).
      if (stat && "grantText" in stat && stat.grantText && !grantedTextsRead(stat.grantText, line, cardName)) stat = null;
    }
    // Windcrag Siege : le doubleur d'une option choisie en arrivant (« • Mardu — … ») ne compte que si cette option a été choisie.
    if (stat?.kind === "triggerDoubler" && chosenLines.has(line)) stat = { ...stat, onlyChosen: chosenLines.get(line)! };
    if (stat) result.statics.push(stat);
    else {
      // « … as long as … » coupé en sujet, prédicats et condition (`statics-tant-que.ts`), les capacités données lues.
      // Puis « Enchanted … is / has / loses … » coupé en prédicats (`statics-hote.ts`).
      const lus = lireStatiquesEnDernier(tilde, (x) => parseStaticLine(x));
      if (lus?.every((s) => !("grantText" in s) || !s.grantText || grantedTextsRead(s.grantText, line, cardName))) result.statics.push(...lus);
    }
  }
  for (const t of result.triggers) {
    const option = chosenLines.get(t.text);
    if (option) t.onlyChosen = option;
  }
  // Siège (310.12b) : capacité inhérente « When the last defense counter is removed from this permanent, exile it.
  // If you do, you may cast it transformed without paying its mana cost. »
  if (/\bBattle\b/.test(typeLine) && /\bSiege\b/.test(typeLine)) {
    result.triggers.push({
      text: "When the last defense counter is removed from this permanent, exile it. If you do, you may cast it transformed without paying its mana cost.",
      condition: { on: "defeated" },
      effects: { targets: [], effects: [{ type: "siegeDefeated" }], unknown: [] },
      ifUntapped: false,
      optional: false,
    });
  }
  // Dinosaurs on a Spaceship : la capacité ne fonctionne qu'en exil.
  for (const t of result.triggers) if (t.condition.on === "countersRemoved" && t.condition.exiled) t.exiledOnly = true;
  for (const t of result.triggers) if (t.condition.on === "evenement" && t.condition.quoi.ev === "dernierMarqueur" && t.condition.quoi.exil) t.exiledOnly = true;
  // Curse of the Cabal : « if this card is suspended » : la capacité ne fonctionne qu'en exil.
  for (const t of result.triggers) if (t.si?.some((c) => c.de === "etat" && c.cond.kind === "selfSuspended")) t.exiledOnly = true;
  result.unknown = result.unknown.map((l) => ecrireLeDonneur(l, cardName));
  cache.set(key, result);
  return result;
}
