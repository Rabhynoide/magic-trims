/**
 * Blessures
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « deals N damage to … », blessures réparties, à chaque créature ou joueur, au contrôleur, blessures égales à une quantité.
 * Effets produits : `damageCreaturesOf`, `damageGroup`, `damage`, `damageSelf`, `countersDivided`, `damageDivided`, `life`.
 */
import { amount, NUM, parsePermanentFilter, permanentLabel, playerTarget, quantiteDeSeuil } from "../effects-filters.js";
import { quantityOf } from "../effects-variable.js";
import { damageTarget, parseDamageGroup } from "../effects-helpers.js";
import type { Amount, Effect, PermanentFilter, Who } from "../effects-types.js";
import { NUMBER_WORDS } from "../text.js";
import type { DamageRecipient, Lecture } from "./contexte.js";

/** « each [nonartifact, tapped] creature » d'un joueur désigné : rien à filtrer pour « creature » seul ; `null` si le groupe n'est pas fait de créatures. */
function creatureFilter(text: string): { filter?: PermanentFilter } | null {
  if (/^creature$/i.test(text)) return {};
  const filter = /\bcreature\b/i.test(text) ? parsePermanentFilter(text) : null;
  return filter && !filter.controller ? { filter } : null;
}

/** Blessures : « deals N damage to … », blessures réparties, à chaque créature ou joueur, au contrôleur, blessures égales à une quantité. */
export function lireDegats(c: Lecture): boolean {
  const { result, target, damageRecipients, eachOfTargets, dividedTargets } = c;
  let { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  if ((m = new RegExp(`^~ deals ${NUM} damage to each creature target player controls$`, "i").exec(s))) {
    result.effects.push({ type: "damageCreaturesOf", target: target({ label: "joueur", player: true }), amount: amount(m[1]!) });
    return true;
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to each (.+?) (target (?:player|opponent)) controls$`, "i").exec(s))) {
    // Simoon : « each creature target opponent controls » ; Rowan Kenrith : « each tapped creature target player controls ».
    const filter = creatureFilter(m[2]!);
    if (filter) {
      result.effects.push({ type: "damageCreaturesOf", target: target(playerTarget(m[3]!)), amount: amount(m[1]!), ...filter });
      return true;
    }
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (target (?:player|opponent) or planeswalker) and (?:${NUM} damage to )?each (.+?) that player or that planeswalker's controller controls$`, "i").exec(s)) && damageTarget(m[2]!)) {
    // Flame Wave, Which of You Burns Brightest? ; Chandra's Fury : « 4 damage to … and 1 damage to each creature … ».
    const filter = creatureFilter(m[4]!);
    if (filter) {
      const idx = target(damageTarget(m[2]!)!);
      result.effects.push({ type: "damage", target: idx, amount: amount(m[1]!) }, { type: "damageCreaturesOf", target: idx, amount: amount(m[3] ?? m[1]!), ...filter });
      return true;
    }
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (.+?) and ${NUM} damage to each (.+?) (target (?:player|opponent)) controls$`, "i").exec(s)) && damageTarget(m[2]!)) {
    // Seismic Wave : « 2 damage to any target and 1 damage to each nonartifact creature target opponent controls ».
    const filter = creatureFilter(m[4]!);
    if (filter) {
      result.effects.push({ type: "damage", target: target(damageTarget(m[2]!)!), amount: amount(m[1]!) }, { type: "damageCreaturesOf", target: target(playerTarget(m[5]!)), amount: amount(m[3]!), ...filter });
      return true;
    }
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to each (.+?)$`, "i").exec(s)) && parseDamageGroup(m[2]!)) {
    // Blessures de zone (120.2 : infligées en même temps). « … and you gain 2 life » : découpage en propositions.
    const group = parseDamageGroup(m[2]!)!;
    result.effects.push({ type: "damageGroup", amount: amount(m[1]!), ...group });
    return true;
  }
  if ((m = new RegExp(`^~ deals ${NUM} damage to each (opponent|player|creature)$`, "i").exec(s))) {
    const w = m[2]!.toLowerCase();
    result.effects.push({ type: "damageGroup", amount: amount(m[1]!), permanents: w === "creature" ? [{ types: ["creature"], notTypes: [] }] : [], ...(w === "creature" ? {} : { players: w === "opponent" ? "opponents" : "all" }) });
    return true;
  }
  if ((m = /^(?:~|it) deals that much damage to target (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    // Questing Beast : « it deals that much damage to target planeswalker that player controls » (le joueur blessé, autant que les blessures de l'événement).
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "damage", target: target({ label: permanentLabel(filter), permanent: filter, eventPlayer: true }), amount: "event" });
    return true;
  }
  // Psionic Entity, Goblin Bangchuckers, Sunflare Shaman : « ~ deals 3 damage to itself », « ~ deals X damage to itself, where X is … ».
  if ((m = new RegExp(`^~ deals ${NUM} damage to (?:itself|himself|herself)(?:, where X is (.+))?$`, "i").exec(s)) && /^x$/i.test(m[1]!) === !!m[2]) {
    const n = m[2] ? quantityOf(m[2], -1) : amount(m[1]!);
    if (n !== null) {
      result.effects.push({ type: "damageSelf", self: n });
      return true;
    }
  }
  if (/^target creature deals damage to itself equal to its power$/i.test(s)) {
    // Repentance, Justice Strike : la créature ciblée est la source de ses propres blessures.
    result.effects.push({ type: "damageSelf", target: target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }) });
    return true;
  }
  if ((m = /^each ((?:tapped |untapped )?creature) deals damage to itself equal to its power$/i.exec(s))) {
    // Solar Blaze, Wave of Reckoning, The Akroan War : toutes en même temps (120.2).
    result.effects.push({ type: "damageSelf", each: parsePermanentFilter(m[1]!)! });
    return true;
  }
  if (((c.pendingKicked !== null && c.pendingKicked === result.effects.length) || (c.pendingDesignation && c.pendingDesignation.from === result.effects.length) || (c.pendingGraveyard && c.pendingGraveyard.from === result.effects.length)) &&
    (m = new RegExp(`^(?:~|it|this \\w+) deals ${NUM} damage(?: to that (?:creature|permanent|player))?$`, "i").exec(s)) &&
    result.effects.slice(c.previousStart, c.sentenceStart).some((e) => e.type === "damage" && (typeof e.target === "number" || e.target === "you"))) {
    // Burst Lightning, Roil Eruption : « If ~ was kicked, it deals 4 damage instead » ; Thermal Blast, Fiery Impulse (seuil, maîtrise des sorts) : « ~ deals 5 damage instead » : mêmes victimes que la phrase remplacée.
    const old = result.effects.slice(c.previousStart, c.sentenceStart).find((e) => e.type === "damage")! as Extract<Effect, { type: "damage" }>;
    result.effects.push({ type: "damage", target: old.target, amount: amount(m[1]!) });
    return true;
  }
  if ((m = new RegExp(`^each creature deals ${NUM} damage to its controller$`, "i").exec(s))) {
    result.effects.push({ type: "damageEachCreatureToController", amount: amount(m[1]!) });
    return true;
  }
  if ((m = new RegExp(`^it deals ${NUM} damage to its controller$`, "i").exec(s)) && result.targets.length === 0 && result.effects.length === 0) {
    // Vengeful Ancestor : « Whenever a goaded creature attacks, it deals 1 damage to its controller » : la créature de l'événement blesse son contrôleur.
    result.effects.push({ type: "damageGroup", amount: amount(m[1]!), permanents: [], players: "eventController", fromEvent: true });
    return true;
  }
  // Hellrider, Raid Bombardment, Scorch Spitter, Fathom Fleet Swordjack : « ~ deals N damage to the player or planeswalker it's attacking » (la créature de l'événement attaque, 506.3).
  if ((m = new RegExp(`^(?:~|it) deals (?:${NUM} damage|damage equal to (the number of .+?)) to the player or planeswalker (?:it's|that creature is|it is) attacking$|^(?:~|it) deals damage to the player or planeswalker (?:it's|that creature is|it is) attacking equal to (the number of .+)$`, "i").exec(s)) && result.targets.length === 0 && result.effects.length === 0) {
    const n = m[1] ? amount(m[1]) : m[2] || m[3] ? quantityOf((m[2] ?? m[3])!, -1) : null;
    if (n !== null && n !== undefined) {
      result.effects.push({ type: "damageAttacked", amount: n as Amount, attackerFromEvent: true });
      return true;
    }
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to that (?:creature|permanent|land|artifact|enchantment|planeswalker)'s controller$`, "i").exec(s)) && result.targets.length === 0) {
    // Heat of Battle, Dingus Staff, Lust for War : le contrôleur de la créature de l'événement (dernière information connue si elle a quitté le champ de bataille).
    result.effects.push({ type: "damageGroup", amount: amount(m[1]!), permanents: [], players: "eventController" });
    return true;
  }
  if ((m = /^(?:~|it) deals damage to (target (?:player|opponent)) equal to the number of cards in (?:that player's|their) hand$/i.exec(s))) {
    // Runeflare Trap, Sudden Impact, Gaze of Adamaro : les cartes de la main du joueur visé, comptées à la résolution.
    const idx = target(damageTarget(m[1]!)!);
    result.effects.push({ type: "damage", target: idx, amount: { q: { handOf: idx } } });
    return true;
  }
  if ((m = /^(?:~|it) deals damage to (target (?:player|opponent)) equal to the number of cards that player owns in exile and you gain that much life$/i.exec(s))) {
    // Kaya, Orzhov Usurper : les cartes exilées que possède le joueur visé ; tu gagnes autant de PV que de blessures réellement infligées (« that much », 120.3).
    const idx = target(damageTarget(m[1]!)!);
    result.effects.push({ type: "damage", target: idx, amount: { q: { exileOf: idx } } }, { type: "life", who: "you", amount: "dealt" });
    return true;
  }
  // Ghyrson Starn : « ~ deals 2 damage to that permanent or player » (le destinataire des blessures de l'événement).
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to that permanent or player$`, "i").exec(s)) && result.targets.length === 0) {
    result.effects.push({ type: "damage", target: "eventRecipient", amount: amount(m[1]!) });
    return true;
  }
  // Assembled Alphas : « this creature deals 3 damage to that creature and 3 damage to that creature's controller » ; Bellowing Fiend : « … to that creature's controller and 3 damage to you »
  // (la créature de l'événement et son contrôleur ou toi, dans l'ordre du texte).
  if ((m = new RegExp(`^~ deals ${NUM} damage to that creature and ${NUM} damage to (that creature's controller|you)$`, "i").exec(s)) && result.targets.length === 0 && result.effects.length === 0) {
    result.effects.push({ type: "damage", target: "eventCard", amount: amount(m[1]!) });
    result.effects.push(/^you$/i.test(m[3]!) ? { type: "damage", target: "you", amount: amount(m[2]!) } : { type: "damageGroup", amount: amount(m[2]!), permanents: [], players: "eventController" });
    return true;
  }
  if ((m = new RegExp(`^~ deals ${NUM} damage to that creature's controller and ${NUM} damage to you$`, "i").exec(s)) && result.targets.length === 0 && result.effects.length === 0) {
    result.effects.push({ type: "damageGroup", amount: amount(m[1]!), permanents: [], players: "eventController" }, { type: "damage", target: "you", amount: amount(m[2]!) });
    return true;
  }
  if (((m = new RegExp(`^(?:~|it) deals ${NUM} damage to that creature$`, "i").exec(s)) || (m = new RegExp(`^~ deals ${NUM} damage to it$`, "i").exec(s))) && result.targets.length === 0) {
    // Somberwald Vigilante, Inferno Elemental : « ~ deals 1 damage to that creature » (la créature de l'événement) ; Powerstone Minefield : « this enchantment deals 2 damage to it ».
    result.effects.push({ type: "damage", target: "eventCard", amount: amount(m[1]!) });
    return true;
  }
  if ((m = new RegExp(`^(?:then )?~ deals ${NUM} damage to that creature$`, "i").exec(s)) && result.targets.at(-1)?.permanent && result.effects.length > 0) {
    // Embrose, Dean of Shadow : « Put a +1/+1 counter on another target creature, then Embrose deals 2 damage to that creature » (la dernière cible).
    result.effects.push({ type: "damage", target: result.targets.length - 1, amount: amount(m[1]!) });
    return true;
  }
  if ((m = /^it deals that much damage to any target that isn't an? ([a-z]+)$/i.exec(s)) && result.targets.length === 0) {
    // Wrathful Raptors : « Whenever a Dinosaur you control is dealt damage, it deals that much damage to any target that isn't a Dinosaur » : la créature blessée inflige les blessures (sa source), sur un joueur ou un permanent qui n'a pas ce sous-type.
    const sub = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
    result.effects.push({ type: "damage", target: target({ label: `n'importe quelle cible, sauf ${sub}`, player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [], notSubtype: sub } }), amount: "event", fromEvent: true });
    return true;
  }
  if ((m = /^(?:~|it) deals that much damage to (each player|each opponent|that player|that opponent|that (?:creature|permanent)'s controller|its controller|you)$/i.exec(s)) && result.targets.length === 0) {
    // Coalhauler Swine, Repercussion, Ingenious Artillerist, Leeches : autant que les blessures (ou les PV, cartes défaussées…) de l'événement, au joueur ou au groupe visé par la phrase.
    const w = m[1]!.toLowerCase();
    const players: Who = w === "each player" ? "all" : w === "each opponent" ? "opponents" : /^that (?:player|opponent)$/.test(w) ? "event" : w === "you" ? "you" : "eventController";
    result.effects.push({ type: "damageGroup", amount: "event", permanents: [], players });
    return true;
  }
  if ((m = /^(?:~|it) deals that much damage to (any (?:other )?target|target .+)$/i.exec(s)) && damageTarget(m[1]!.replace(/^any other/i, "any"))) {
    // Boros Reckoner : « it deals that much damage to any target » (autant que les blessures subies, `eventAmount`).
    result.effects.push({ type: "damage", target: target({ ...damageTarget(m[1]!.replace(/^any other/i, "any"))!, ...(/^any other/i.test(m[1]!) ? { another: true } : {}) }), amount: "event" });
    return true;
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (.+?) and ${NUM} damage to (.+)$`, "i").exec(s)) && damageRecipients(m[2]!, m[4]!)) {
    // Lunge : « ~ deals 2 damage to target creature and 2 damage to target player or planeswalker. », Chandra's Outrage : « … and 2 damage to that creature's controller. »,
    // Psionic Blast : « … to any target and 2 damage to you. », Boulder Dash : « … to any target and 2 damage to any other target. »
    const parts = damageRecipients(m[2]!, m[4]!)!;
    let first = -1;
    ([[m[1]!, parts[0]], [m[3]!, parts[1]]] as [string, DamageRecipient][]).forEach(([n, r], i) => {
      const amt = amount(n);
      if (r.you) result.effects.push({ type: "damage", target: "you", amount: amt });
      else if (r.controllerOfPrev) result.effects.push({ type: "damageGroup", amount: amt, permanents: [], players: { controllerOf: first } });
      else {
        const idx = target(r.spec!);
        if (i === 0) first = idx;
        result.effects.push({ type: "damage", target: idx, amount: amt });
      }
    });
    return true;
  }
  if ((m = new RegExp(`^(?:~|it) (?:also )?deals ${NUM} damage to (?:that|the|its) (?:creature|permanent|land|spell|planeswalker|artifact|player or planeswalker)'s controller$`, "i").exec(s)) && result.targets.length > 0 && (result.targets.at(-1)!.permanent || result.targets.at(-1)!.spell)) {
    // Melt Terrain, Ionize : « ~ deals 2 damage to that land's controller. » (la dernière cible lue).
    result.effects.push({ type: "damageGroup", amount: amount(m[1]!), permanents: [], players: { controllerOf: result.targets.length - 1 } });
    return true;
  }
  // Blessing of Frost : « Distribute X +1/+1 counters among any number of creatures you control, where X is the amount of {S} spent to cast ~. » (aucune cible : attribués à la résolution)
  if ((m = /^distribute X (\+1\/\+1|-1\/-1) counters among any number of ((?:[a-z]+ )?creatures you control), where X is (the amount of \{S\} spent to cast (?:this spell|~))$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const x = quantityOf(m[3]!, -1);
    if (x) {
      result.effects.push({ type: "distributeAmong", filter: parsePermanentFilter(m[2]!)!, kind: m[1]!, amount: x });
      return true;
    }
  }
  // Living Inferno, Orca, Polukranos : « ~ deals damage equal to its power divided as you choose among any number of target creatures » = « ~ deals X damage divided … , where X is ~'s power » (601.2d).
  if ((m = /^(~|it) deals damage equal to (its|~'s|this creature's) (power|toughness) divided as you choose (among any number of .+)$/i.exec(s))) {
    s = c.s = `~ deals X damage divided as you choose ${m[4]!}, where X is ~'s ${m[3]!}`;
  }
  // Living Inferno, Polukranos : « Each of those creatures deals damage equal to its power to ~. » (toutes les créatures visées, en même temps).
  if (/^each of those creatures deals damage equal to its power to (?:~|this creature|it)$/i.test(s) && result.effects.at(-1)?.type === "damageDivided") {
    result.effects.push({ type: "biteSelf", a: (result.effects.at(-1) as Extract<Effect, { type: "damageDivided" }>).from, each: true });
    return true;
  }
  // Ureni, Undergrowth, Yannik : « ~ deals X damage divided as you choose among any number of target …, where X is Q [as you cast ~] », « Distribute X +1/+1 counters among any number of target …, where X is Q » :
  // le total est la quantité Q ; le nombre d'emplacements (au plus Q cibles) est fixé en choisissant les cibles (601.2c-d, `maxOf`). Approximation : Q est relue à la résolution (ecarts.md).
  if ((m = /^(?:undergrowth — )?(?:(?:~|it) deals X damage|distribute X (\+1\/\+1|-1\/-1) counters) (?:divided as you choose )?among (any number of .+?), where X is (.+?)(?: as you (?:cast|activate) (?:~|this (?:spell|ability)))?$/i.exec(s)) && (!!m[1] === /^(?:undergrowth — )?distribute/i.test(s))) {
    const q = quantityOf(m[3]!, -1);
    const d = q && quantiteDeSeuil(q) ? dividedTargets("X", m[2]!) : null;
    if (q && d) {
      const from = result.targets.length;
      target({ ...d.spec, anyNumber: true, repeatable: true, maxOf: q });
      result.effects.push(m[1] ? { type: "countersDivided", from, amount: q, kind: m[1] } : { type: "damageDivided", from, amount: q });
      return true;
    }
  }
  if ((m = new RegExp(`^distribute ${NUM} (\\+1/\\+1|-1/-1) counters among (.+)$`, "i").exec(s)) && dividedTargets(amount(m[1]!), m[3]!)) {
    // Grove's Bounty : « Distribute X +1/+1 counters among any number of target creatures you control. » (601.2d, un emplacement par marqueur ; au plus X).
    const d = dividedTargets(amount(m[1]!), m[3]!)!;
    const from = result.targets.length;
    const isX = amount(m[1]!) === "X";
    for (let i = 0; i < d.slots; i++) target(d.anyNumber ? { ...d.spec, anyNumber: true, repeatable: true, ...(isX ? { maxX: true } : {}) } : d.spec);
    result.effects.push({ type: "countersDivided", from, amount: amount(m[1]!), kind: m[2]! });
    return true;
  }
  if ((m = /^(?:~|it) deals X damage divided as you choose among up to (two|three) (target .+)$/i.exec(s)) &&
    damageTarget(m[2]!.replace(/ and\/or /g, " or ").replace(/\b(creature|planeswalker|player|permanent)s\b/g, "$1"))) {
    // Shatterskull Smashing : X blessures réparties entre au plus deux objets ; « If X is 6 or more, ~ deals twice X damage divided … instead ».
    const spec = damageTarget(m[2]!.replace(/ and\/or /g, " or ").replace(/\b(creature|planeswalker|player|permanent)s\b/g, "$1"))!;
    const from = result.targets.length;
    target({ ...spec, anyNumber: true, repeatable: true, maxX: true, maxDistinct: NUMBER_WORDS[m[1]!.toLowerCase()] ?? 2 });
    result.effects.push({ type: "damageDivided", from, amount: "X" });
    return true;
  }
  if (/^if X is (\w+) or more, ~ deals twice X damage divided as you choose among them instead$/i.test(s) && result.effects.at(-1)?.type === "damageDivided") {
    const n = amount(/^if X is (\w+)/i.exec(s)![1]!);
    if (typeof n === "number") (result.effects.at(-1) as Extract<Effect, { type: "damageDivided" }>).doubleIfXAtLeast = n;
    else result.unknown.push(sentence);
    return true;
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage divided as you choose among (.+)$`, "i").exec(s)) && dividedTargets(amount(m[1]!), m[2]!)) {
    // Fire Covenant, Electrolyze, Arc Lightning : blessures réparties (601.2d), un emplacement de cible par blessure.
    const d = dividedTargets(amount(m[1]!), m[2]!)!;
    const from = result.targets.length;
    for (let i = 0; i < d.slots; i++) target(d.anyNumber ? { ...d.spec, anyNumber: true, repeatable: true } : d.spec);
    result.effects.push({ type: "damageDivided", from, amount: amount(m[1]!) });
    return true;
  }
  // Tri-Sentinel, Act of Vengeance : « for each opponent, ~ deals 3 damage to up to one target creature that player controls » (une cible par adversaire, 601.2c).
  if ((m = new RegExp(`^for each opponent, ~ deals ${NUM} damage to up to one target (.+?) that player controls$`, "i").exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter = { ...parsePermanentFilter(m[2]!)!, controller: "opponent" as const };
    result.effects.push({ type: "damage", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true }), amount: amount(m[1]!), fromIndex: true });
    return true;
  }
  // Drakuseth, Maw of Flames : « ~ deals 4 damage to any target and 3 damage to each of up to two other targets. » : une première cible, puis
  // N cibles de plus, différentes de la première et entre elles (115.3).
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (any target|target .+?) and ${NUM} damage to each of (up to )?${NUM} other (targets|target .+)$`, "i").exec(s)) && damageTarget(m[2]!) && eachOfTargets(m[5]!, m[6]!)) {
    const firstSpec = damageTarget(m[2]!)!;
    const specs = eachOfTargets(m[5]!, m[6]!)!;
    result.effects.push({ type: "damage", target: target(firstSpec), amount: amount(m[1]!) });
    for (let i = 0; i < specs.count; i++) {
      result.effects.push({ type: "damage", target: target({ ...specs.spec, distinct: true, otherThanPrevious: true, ...(m[4] ? { upTo: true } : {}) }), amount: amount(m[3]!) });
    }
    return true;
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to each of (up to )?(${NUM}) (?:other )?(targets|target .+)$`, "i").exec(s)) && eachOfTargets(m[3]!, m[5]!)) {
    // Meteor Blast (sans X), Cast into the Fire : « ~ deals 2 damage to each of up to three target creatures. » : autant de cibles distinctes.
    const specs = eachOfTargets(m[3]!, m[5]!)!;
    for (let i = 0; i < specs.count; i++) {
      result.effects.push({ type: "damage", target: target({ ...specs.spec, distinct: true, ...(m[2] ? { upTo: true } : {}) }), amount: amount(m[1]!) });
    }
    return true;
  }
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (.+?)$`, "i").exec(s))) {
    // Eiganjo (canalisation) : « It deals 4 damage to target attacking or blocking creature » (« it » : la carte défaussée).
    const spec = damageTarget(m[2]!);
    if (!spec) {
      // Firestorm : « ~ deals X damage to each of X targets » : lu par `cibles-en-nombre.ts`.
      if (/\bX targets?\b/i.test(m[2]!)) return false;
      result.unknown.push(sentence);
      return true;
    }
    // Dread Presence : « ~ deals 2 damage to any target and you gain 2 life » : découpage en propositions.
    result.effects.push({ type: "damage", target: target(spec), amount: amount(m[1]!) });
    return true;
  }
  if ((m = new RegExp(`^(?:you )?lose ${NUM} life$`, "i").exec(s))) {
    const n = amount(m[1]!);
    result.effects.push({ type: "life", who: "you", amount: n === "X" ? "-X" : -(n as number) });
    return true;
  }
  return false;
}
