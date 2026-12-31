import { basePT } from "../layers.js";
import { isCreature } from "../combat.js";
import { rangsDepuis, type Effect } from "../effects.js";
import type { TokenSpec } from "../effects-types.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { askReplacementChoice } from "../replacement.js";
import { addCounters, askOrderByChoice, cardName, createNamedTokens, currentTypeLine, log, moveCardTo, plural, shuffleLibrary, changeLife } from "../reducer.js";
import { sacrificePermanent } from "../reducer-permanents.js";
import { fouillable } from "../statics.js";
import { cardTypeLine } from "../statics.js";
import type { CardInstance, CardInstanceId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { attachByEffect } from "./modifications.js";

/** Effets de `lecteurs/precons-bibliotheque.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsBibliotheque(c: EffectContext, effect: Effect): boolean {
  const { g, caster, source, ability, sourceName, state, targets, legal } = c;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const sourceId = ability?.sourceId ?? source.instanceId;

  /** Une carte parmi `ids`, ou rien (« may ») ; les cartes d'une zone cachée ne sont montrées qu'à `p`. */
  const choisir = (p: PlayerState, ids: CardInstanceId[], question: string, facultatif: boolean, conseil = ids[0]): CardInstanceId | null => {
    if (ids.length === 0) return null;
    if (ids.length === 1 && !facultatif) return ids[0]!;
    const pick = askReplacementChoice(p.id, `${sourceName} : ${question}`, [...(facultatif ? [{ id: "non", label: "Ne rien prendre" }] : []), ...ids.map((id) => ({ id, cardId: id, label: nom(id) }))], conseil ?? "non", true);
    return pick === "non" ? null : pick;
  };

  const creatures = (p: PlayerState) => p.zones.battlefield.map((id) => g.cards[id]!).filter((k) => isCreature(g, k));

  /** Révéler depuis le dessus jusqu'à `n` cartes qui conviennent. */
  const reveler = (p: PlayerState, n: number, convient: (k: CardInstance) => boolean) => {
    const trouvees: CardInstanceId[] = [];
    const autres: CardInstanceId[] = [];
    for (const id of p.zones.library) {
      if (trouvees.length >= n) break;
      (convient(g.cards[id]!) ? trouvees : autres).push(id);
    }
    const vues = [...trouvees, ...autres];
    if (vues.length > 0) log(g, null, `${p.name} révèle ${vues.map(nom).join(", ")}.`);
    return { trouvees, autres };
  };
  const estCreature = (k: CardInstance) => /\bCreature\b/.test(cardTypeLine(g, k));
  const auFond = (ids: CardInstanceId[], auHasard: boolean, p: PlayerState) => {
    if (auHasard) {
      // Ordre aléatoire : mélange de ces seules cartes, puis posées dessous.
      const melange = [...ids];
      for (let i = melange.length - 1; i > 0; i--) {
        const j = Math.floor((((g.rngState = (Math.imul(g.rngState, 1664525) + 1013904223) >>> 0) / 0x100000000) * (i + 1)));
        [melange[i], melange[j]] = [melange[j]!, melange[i]!];
      }
      ids = melange;
    } else if (ids.length > 1) ids = askOrderByChoice(g, p.id, ids, `${sourceName} : cartes mises au fond de la bibliothèque`);
    for (const id of ids) moveCardTo(g, id, "library", "bottom");
  };

  const jetons = (p: PlayerState, token: TokenSpec, n: number) => {
    const avant = new Set(p.zones.battlefield);
    c.makeTokens(token, [p], n, false);
    return p.zones.battlefield.filter((id) => !avant.has(id));
  };

  if (effect.type !== "preconsBiblio") return false;
  const op = effect.op;
  switch (op.op) {
    case "permanentDansBibliotheque": {
      const k = legal[op.target] ? c.card(op.target) : undefined;
      if (!k || k.zone !== "battlefield") return true;
      const owner = g.players[k.ownerId]!;
      const label = cardName(g, k);
      const place = op.place === "sousX" ? c.x + 1 : op.place;
      const moved = moveCardTo(g, k.instanceId, "library", "top");
      if (moved.zone !== "library") return true;
      const lib = owner.zones.library;
      lib.splice(lib.indexOf(moved.instanceId), 1);
      lib.splice(Math.min(place - 1, lib.length), 0, moved.instanceId);
      log(g, null, `${label} va dans la bibliothèque de ${owner.name}, en position ${Math.min(place, lib.length)} à partir du dessus.`);
      return true;
    }
    case "tuteurEnPlace": {
      const pool = fouillable(g, caster.id, caster.id) ?? [];
      const pick = choisir(caster, pool, "quelle carte chercher ?", true);
      // La carte trouvée sort de la pile le temps du mélange (701.24a), puis s'y remet à sa place.
      const lib = caster.zones.library;
      if (pick) lib.splice(lib.indexOf(pick), 1);
      shuffleLibrary(g, caster);
      if (pick) {
        lib.splice(Math.min(op.place - 1, lib.length), 0, pick);
        log(g, null, `${caster.name} mélange sa bibliothèque puis y remet une carte en position ${op.place} à partir du dessus.`);
      }
      return true;
    }
    case "mainDessusOuDessous": {
      const pris: CardInstanceId[] = [];
      const n = Math.min(op.count, caster.zones.hand.length);
      while (pris.length < n) {
        const reste = caster.zones.hand.filter((id) => !pris.includes(id));
        pris.push(choisir(caster, reste, "quelle carte de ta main remettre dans ta bibliothèque ?", false)!);
      }
      if (pris.length === 0) return true;
      const ou = askReplacementChoice(caster.id, `${sourceName} : les mettre où ?`, [{ id: "dessus", label: "Sur le dessus de la bibliothèque" }, { id: "dessous", label: "Au fond de la bibliothèque" }], "dessous");
      const ordre = pris.length > 1 ? askOrderByChoice(g, caster.id, pris, `${sourceName} : ordre des cartes (la première est la plus haute)`) : pris;
      if (ou === "dessus") for (const id of [...ordre].reverse()) moveCardTo(g, id, "library", "top");
      else for (const id of ordre) moveCardTo(g, id, "library", "bottom");
      log(g, null, `${caster.name} met ${plural(ordre.length, "carte")} de sa main ${ou === "dessus" ? "sur le dessus" : "au fond"} de sa bibliothèque.`);
      return true;
    }
    case "polymorphieDeMasse": {
      let n = op.n;
      if (n === undefined) {
        const exilees = creatures(caster);
        n = 0;
        for (const k of exilees) if (moveCardTo(g, k.instanceId, "exile", "top").zone !== "battlefield") n++;
        log(g, null, `${sourceName} : ${plural(n, "créature")} exilée(s).`);
      }
      const { trouvees, autres } = reveler(caster, n, estCreature);
      for (const id of trouvees) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (autres.length > 0 || n > 0) shuffleLibrary(g, caster);
      return true;
    }
    case "polymorphieRetardee": {
      let n = 0;
      for (const k of creatures(caster)) if (moveCardTo(g, k.instanceId, "exile", "top").zone !== "battlefield") n++;
      log(g, null, `${sourceName} : ${plural(n, "créature")} exilée(s).`);
      if (n > 0)
        (g.delayedTriggers ??= []).push({ text: `At the beginning of the next end step, reveal cards from the top of your library until you reveal ${n} creature cards, put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library.`, sourceId: source.instanceId, controllerId: caster.id, cardId: source.instanceId, step: "end", playerId: caster.id });
      return true;
    }
    case "jetonSiSousType": {
      const re = new RegExp(`\\b${op.sousType}\\b`);
      const controle = caster.zones.battlefield.some((id) => re.test(currentTypeLine(g, g.cards[id]!)));
      const reprise = Object.values(state.moves).some((m) => m.some((x) => x.to === "hand" && re.test(x.typeLine)));
      if (controle || reprise) createNamedTokens(g, caster, op.jeton, 1, false);
      return true;
    }
    case "sacrificeContreJetons": {
      const choisis: CardInstanceId[] = [];
      for (;;) {
        const pool = creatures(caster).filter((k) => !choisis.includes(k.instanceId) && (basePT(g, k).power <= op.max || basePT(g, k).toughness <= op.max)).map((k) => k.instanceId);
        const pick = choisir(caster, pool, `quelle créature sacrifier (${choisis.length} choisie(s)) ?`, true, "non");
        if (!pick) break;
        choisis.push(pick);
      }
      let n = 0;
      for (const id of choisis) if (g.cards[id]?.zone === "battlefield" && sacrificePermanent(g, editCard(g, id))) n++;
      if (n > 0) jetons(caster, op.token, n);
      return true;
    }
    case "jetonsParCartesMortes": {
      const cible = targets[op.target];
      const p = cible?.kind === "player" ? g.players[cible.id] : undefined;
      if (!p || !legal[op.target]) return true;
      const n = p.zones.graveyard.filter((id) => {
        const k = g.cards[id]!;
        return !/\bLand\b/.test(cardTypeLine(g, k)) && k.graveyardCause?.kind === "battlefield" && k.graveyardCause.turn === g.turn.number;
      }).length;
      if (n > 0) createNamedTokens(g, caster, op.jeton, n, !!op.tapped);
      return true;
    }
    case "regarderPayerParCarte": {
      const vues = caster.zones.library.slice(0, op.count);
      const gardees: CardInstanceId[] = [];
      for (const id of vues) {
        // 119.4 : on ne peut payer plus de points de vie qu'on n'en a.
        const peut = caster.life >= op.vie;
        const pick = peut ? askReplacementChoice(caster.id, `${sourceName} : ${nom(id)} : payer ${op.vie} points de vie pour la garder ?`, [{ id: "oui", label: `Payer ${op.vie} PV (dans la main)` }, { id: "non", label: "Au cimetière" }], "non", true) : "non";
        if (pick === "oui") {
          changeLife(g, caster.id, -op.vie);
          gardees.push(id);
        } else moveCardTo(g, id, "graveyard", "top");
      }
      for (const id of gardees) moveCardTo(g, id, "hand", "top");
      log(g, null, `${caster.name} met ${plural(gardees.length, "carte")} dans sa main.`);
      return true;
    }
    case "remplacerParRevelation": {
      const k = legal[op.target] ? c.card(op.target) : undefined;
      if (!k || k.zone !== "battlefield") return true;
      const types = cardTypeLine(g, k).split("—")[0]!.match(/Artifact|Battle|Creature|Enchantment|Instant|Kindred|Land|Planeswalker|Sorcery/g) ?? [];
      const p = op.meme ? caster : g.players[k.controllerId]!;
      const label = cardName(g, k);
      moveCardTo(g, k.instanceId, "library", "bottom");
      log(g, null, `${label} va au fond de la bibliothèque.`);
      const convient = (x: CardInstance) => (op.meme ? types.some((t) => new RegExp(`\\b${t}\\b`).test(cardTypeLine(g, x).split("—")[0]!)) : estCreature(x));
      const { trouvees, autres } = reveler(p, 1, convient);
      for (const id of trouvees) moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
      auFond(autres, !!op.melangeAleatoire, p);
      return true;
    }
    case "retourAttache": {
      const hote = targets[op.hote];
      for (const i of op.cartes) {
        const carte = legal[i] ? c.card(i) : undefined;
        const k = hote?.kind === "card" ? g.cards[hote.id] : undefined;
        if (!carte || carte.zone !== "graveyard") continue;
        const ligne = cardTypeLine(g, carte);
        // 303.4f, 303.4g : une Aura qui ne peut pas l'enchanter reste au cimetière ; un Équipement revient sans s'attacher.
        if (/\bAura\b/.test(ligne)) {
          if (!k || k.zone !== "battlefield" || !isCreature(g, k)) continue;
          const moved = moveCardTo(g, carte.instanceId, "battlefield", "top", { controllerId: caster.id });
          if (!attachByEffect(g, editCardOf(g, moved), { kind: "card", card: k })) moveCardTo(g, moved.instanceId, "graveyard", "top");
        } else {
          const moved = moveCardTo(g, carte.instanceId, "battlefield", "top", { controllerId: caster.id });
          if (k && k.zone === "battlefield") attachByEffect(g, editCardOf(g, moved), { kind: "card", card: k });
        }
      }
      return true;
    }
    case "retourAurasSurCreatures": {
      // 303.4f : chaque Aura choisit sa créature avant qu'aucune n'arrive ; elles arrivent en même temps.
      const auras = caster.zones.graveyard.filter((id) => /\bAura\b/.test(cardTypeLine(g, g.cards[id]!)));
      const hotes = g.turnOrder.flatMap((p) => creatures(g.players[p]!)).map((k) => k.instanceId);
      const choix = auras.map((id) => ({ id, hote: choisir(caster, hotes, `quelle créature ${nom(id)} enchantera-t-elle ?`, true, hotes[0]) }));
      for (const { id, hote } of choix) {
        if (!hote) continue;
        const moved = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        if (!attachByEffect(g, editCardOf(g, moved), { kind: "card", card: g.cards[hote]! })) moveCardTo(g, moved.instanceId, "graveyard", "top");
      }
      return true;
    }
    case "auraSurChaque": {
      for (const tokenId of c.objetsAvant(op.avant)) {
        const hote = g.cards[tokenId];
        if (!hote || hote.zone !== "battlefield") continue;
        const pool = [...caster.zones.hand, ...caster.zones.graveyard].filter((id) => /\bAura\b/.test(cardTypeLine(g, g.cards[id]!)));
        const pick = choisir(caster, pool, `quelle Aura attacher à ${cardName(g, hote)} ?`, true, pool[0]);
        if (!pick) continue;
        const avantZone = g.cards[pick]!.zone;
        const moved = moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id });
        if (!attachByEffect(g, editCardOf(g, moved), { kind: "card", card: hote })) moveCardTo(g, moved.instanceId, avantZone, "top");
      }
      return true;
    }
    case "attacherChacun": {
      const attachements = caster.zones.battlefield.filter((id) => /\b(?:Aura|Equipment)\b/.test(currentTypeLine(g, g.cards[id]!)));
      for (const id of attachements) {
        const k = g.cards[id]!;
        const pool = creatures(caster).filter((h) => h.instanceId !== k.attachedTo && h.instanceId !== id).map((h) => h.instanceId);
        const pick = choisir(caster, pool, `attacher ${cardName(g, k)} à quelle créature ?`, true, "non");
        if (pick) attachByEffect(g, editCardOf(g, k), { kind: "card", card: g.cards[pick]! });
      }
      return true;
    }
    case "jetonAura": {
      for (const i of op.toutes ? rangsDepuis(targets, op.cibles[0]!) : op.cibles) {
        const hote = legal[i] ? c.card(i) : undefined;
        if (!hote || hote.zone !== "battlefield") continue;
        const spec: TokenSpec = { power: "0", toughness: "0", colors: op.couleurs, subtypes: ["Aura"], keywords: [], abilities: op.texte, artifact: false, enchantment: true, notCreature: true, name: op.nom };
        for (const id of jetons(caster, spec, 1)) attachByEffect(g, editCardOf(g, g.cards[id]!), { kind: "card", card: hote });
      }
      return true;
    }
    case "collisionDesMondes": {
      const revelent: PlayerState[] = [];
      for (const pid of g.turnOrder) {
        const p = g.players[pid]!;
        if (p.hasConceded) continue;
        const siennes = Object.values(g.cards).filter((k) => k.ownerId === pid && k.zone === "battlefield" && isCreature(g, k));
        if (siennes.some((k) => !k.isToken)) revelent.push(p);
        for (const k of siennes) moveCardTo(g, k.instanceId, "library", "top");
        shuffleLibrary(g, p);
      }
      for (const p of revelent) {
        const { trouvees, autres } = reveler(p, 1, estCreature);
        for (const id of trouvees) moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
        auFond(autres, true, p);
      }
      return true;
    }
    case "jetonAvecMarqueursAttaches": {
      const ici = g.cards[ability?.eventCardId ?? sourceId] ?? g.cards[sourceId];
      const n = ici ? Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.attachedTo === ici.instanceId && /\b(?:Aura|Equipment)\b/.test(currentTypeLine(g, k)) && cardName(g, k) !== op.saufNom).length : 0;
      for (const id of jetons(caster, op.token, 1)) if (n > 0) addCounters(g, editCard(g, id), op.kind, n);
      return true;
    }
    case "rattrapageTerrains": {
      const terrains = (pid: string) => g.players[pid]!.zones.battlefield.filter((id) => /\bLand\b/.test(currentTypeLine(g, g.cards[id]!))).length;
      const actifs = g.turnOrder.filter((pid) => !g.players[pid]!.hasConceded);
      const max = Math.max(...actifs.map(terrains));
      const choix = actifs.map((pid) => {
        const p = g.players[pid]!;
        const pris: CardInstanceId[] = [];
        const n = max - terrains(pid);
        const pool = (fouillable(g, pid, pid) ?? []).filter((id) => /\bBasic\b.*\bLand\b/.test(cardTypeLine(g, g.cards[id]!)));
        while (pris.length < n) {
          const pick = choisir(p, pool.filter((id) => !pris.includes(id)), `chercher un terrain de base (${pris.length}/${n}) ?`, true);
          if (!pick) break;
          pris.push(pick);
        }
        return { p, pris, cherche: n > 0 };
      });
      for (const { p, pris } of choix) for (const id of pris) moveCardTo(g, id, "battlefield", "top", { controllerId: p.id, tapped: true });
      for (const { p, pris, cherche } of choix)
        if (cherche) {
          shuffleLibrary(g, p);
          log(g, null, `${p.name} met ${plural(pris.length, "terrain")} de base en jeu, engagé(s).`);
        }
      return true;
    }
    case "peutExilerDessus": {
      const id = caster.zones.library[0];
      if (!id) return true;
      const oui = askReplacementChoice(caster.id, `${sourceName} : ${nom(id)} : l'exiler face cachée ?`, [{ id: "oui", label: "Exiler face cachée" }, { id: "non", label: "La laisser sur le dessus" }], "oui", true) === "oui";
      if (oui) {
        const k = editCardOf(g, moveCardTo(g, id, "exile", "top", { faceDown: true }));
        k.exiledWith = sourceId;
        k.revealedTo = [caster.id];
        log(g, null, `${caster.name} exile la carte du dessus face cachée.`);
      }
      return true;
    }
    case "coffreSecret": {
      const cible = targets[op.target];
      const adv = cible?.kind === "player" && legal[op.target] ? g.players[cible.id] : undefined;
      if (!adv) return true;
      const options = Array.from({ length: op.max }, (_, i) => ({ id: String(i + 1), label: String(i + 1) }));
      const mien = askReplacementChoice(caster.id, `${sourceName} : choisis en secret un nombre`, options, "1", true);
      const sien = askReplacementChoice(adv.id, `${sourceName} : choisis en secret un nombre`, options, "2", true);
      log(g, null, `${caster.name} a choisi ${mien}, ${adv.name} a choisi ${sien}.`);
      const soi = g.cards[sourceId];
      if (mien === sien) {
        const liees = g.turnOrder.flatMap((p) => g.players[p]!.zones.exile).filter((id) => g.cards[id]?.exiledWith === sourceId);
        if (soi?.zone === "battlefield") sacrificePermanent(g, editCardOf(g, soi));
        for (const id of liees) moveCardTo(g, id, "hand", "top");
      } else {
        const id = caster.zones.library[0];
        if (id) {
          const k = editCardOf(g, moveCardTo(g, id, "exile", "top", { faceDown: true }));
          k.exiledWith = sourceId;
          k.revealedTo = [caster.id];
          log(g, null, `${caster.name} exile la carte du dessus face cachée.`);
        }
      }
      return true;
    }
    case "degagerEnchantes": {
      for (const k of c.allMatching(op.filter)) editCardOf(g, k).tapped = false;
      log(g, null, `${sourceName} : les permanents enchantés que ${caster.name} contrôle sont dégagés.`);
      return true;
    }
    default:
      return false;
  }
}
