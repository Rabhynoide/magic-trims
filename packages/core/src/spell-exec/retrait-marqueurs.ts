import { counterLabel } from "../counters.js";
import { addCounters, cardName, log, opponentsOf, plural, removeCounters } from "../reducer.js";
import { askReplacementChoice } from "../replacement.js";
import type { Effect } from "../effects-types.js";
import type { CardInstance, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { isSuspended } from "../statics.js";

/** Les marqueurs dont on se débarrasse volontiers (conseil par défaut, suivi par le bot). */
const GENANTS = new Set(["-1/-1", "-0/-1", "-1/-0", "-2/-2", "stun", "poison", "rad", "slumber", "paralyzation"]);

/** Un objet ou un joueur qui porte des marqueurs. */
interface Porteur {
  nom: () => string;
  ami: boolean;
  sortes: () => string[];
  combien: (k: string) => number;
  retirer: (k: string, n: number) => number;
  mettre: (k: string) => number;
}

/** Brique « remove … counters from … » (122.1). Retourne faux si l'effet n'est pas de cette famille. */
export function applyRetraitMarqueursEffect(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "retirerMarqueurs") return false;
  const { g, caster, ability, sourceName, self, state, targets, legal, card, allMatching } = c;
  const { de, sorte } = effect;

  const objet = (x: CardInstance): Porteur => {
    const id = x.instanceId;
    const ici = () => g.cards[id]!;
    return {
      nom: () => cardName(g, ici()),
      ami: x.controllerId === caster.id,
      sortes: () => Object.keys(ici().counters).filter((k) => (ici().counters[k] ?? 0) > 0),
      combien: (k) => ici().counters[k] ?? 0,
      retirer: (k, n) => removeCounters(g, ici(), k, n),
      mettre: (k) => addCounters(g, ici(), k, 1),
    };
  };
  const joueur = (p: PlayerState): Porteur => {
    const combien = (k: string) => (k === "poison" ? p.poison : (p.counters[k] ?? 0));
    return {
      nom: () => p.name,
      ami: !opponentsOf(g, caster.id).some((o) => o.id === p.id),
      sortes: () => ["poison", ...Object.keys(p.counters)].filter((k) => combien(k) > 0),
      combien,
      retirer: (k, n) => {
        const r = Math.min(n, combien(k));
        if (k === "poison") p.poison -= r;
        else p.counters[k] = combien(k) - r;
        return r;
      },
      mettre: () => 0,
    };
  };

  const porteurs: Porteur[] = [];
  if (de === "source" || de === "event" || de === "hote") {
    const x = de === "source" ? self : de === "event" ? (ability?.eventCardId ? g.cards[ability.eventCardId] : self) : self?.attachedTo ? g.cards[self.attachedTo] : undefined;
    if (x?.zone === "battlefield") porteurs.push(objet(x));
  } else if ("cible" in de) {
    const t = targets[de.cible];
    if (legal[de.cible] && t?.kind === "player") porteurs.push(joueur(g.players[t.id]!));
    else {
      const x = card(de.cible);
      if (x && (x.zone === "battlefield" || (x.zone === "exile" && isSuspended(g, x)))) porteurs.push(objet(x));
    }
  } else if ("groupe" in de) {
    const soi = ability?.sourceId ?? c.source.instanceId;
    for (const x of allMatching(de.groupe)) if (!(de.autres && x.instanceId === soi) && (!de.deLEvenement || x.controllerId === ability?.eventPlayerId)) porteurs.push(objet(x));
  } else for (const x of allMatching(de.parmi)) porteurs.push(objet(x));

  const sortesDe = (p: Porteur) => p.sortes().filter((k) => !sorte || k === sorte);
  let total = 0;
  const bilan = (p: Porteur, retires: Map<string, number>) => {
    if (retires.size === 0) return;
    log(g, null, `${p.nom()} perd ${[...retires].map(([k, n]) => plural(n, `marqueur ${counterLabel(k)}`, `marqueurs ${counterLabel(k)}`)).join(", ")}.`);
  };

  if (effect.ouMettre) {
    for (const p of porteurs)
      for (const k of effect.chaqueSorte ? p.sortes() : [sorte!]) {
        const retirable = !effect.sansRetirer && p.combien(k) > 0;
        const garder = p.ami !== GENANTS.has(k);
        const choix = retirable ? askReplacementChoice(caster.id, `${sourceName} : marqueur ${counterLabel(k)} sur ${p.nom()}`, [{ id: "mettre", label: "En mettre un" }, { id: "retirer", label: "En retirer un" }], garder ? "mettre" : "retirer") : "mettre";
        if (choix === "retirer") {
          total += p.retirer(k, 1);
          bilan(p, new Map([[k, 1]]));
        } else if (p.mettre(k) > 0) log(g, null, `${p.nom()} reçoit un marqueur ${counterLabel(k)}.`);
      }
    state.countersRemoved = total;
    state.paid = state.optionalDone = total > 0;
    return true;
  }

  const disponibles = () => porteurs.reduce((n, p) => n + sortesDe(p).reduce((t, k) => t + p.combien(k), 0), 0);
  const voulu = effect.nombre === "tous" ? Number.MAX_SAFE_INTEGER : Math.max(0, c.amountOf(effect.nombre) * (effect.fois ?? 1));
  if (effect.exact && disponibles() < voulu) {
    state.countersRemoved = 0;
    state.paid = state.optionalDone = false;
    return true;
  }
  /** Un marqueur à la fois parmi ces porteurs : on demande seulement s'il y a un vrai choix (ou la possibilité de s'arrêter). */
  const unParUn = (liste: Porteur[]) => {
    const retires = new Map<Porteur, Map<string, number>>();
    const max = Math.min(voulu, liste.reduce((n, p) => n + sortesDe(p).reduce((t, k) => t + p.combien(k), 0), 0));
    let fait = 0;
    const prendre = (p: Porteur, k: string, n: number): number => {
      const r = p.retirer(k, n);
      if (r > 0) retires.set(p, (retires.get(p) ?? new Map<string, number>()).set(k, (retires.get(p)?.get(k) ?? 0) + r));
      return r;
    };
    while (fait < max) {
      const choix = liste.flatMap((p, i) => sortesDe(p).map((k) => ({ p, k, id: `${i}|${k}` })));
      if (choix.length === 0) break;
      const seul = choix.length === 1 ? choix[0]! : null;
      if (seul) {
        // Une seule sorte sur un seul objet : combien ?
        const reste = Math.min(max - fait, seul.p.combien(seul.k));
        const utile = seul.p.ami === GENANTS.has(seul.k);
        const n = effect.jusqua ? Number(askReplacementChoice(caster.id, `${sourceName} : combien de marqueurs ${counterLabel(seul.k)} retirer de ${seul.p.nom()} ?`, Array.from({ length: reste + 1 }, (_, i) => ({ id: String(i), label: String(i) })), utile ? String(reste) : "0")) : reste;
        fait += prendre(seul.p, seul.k, n);
        break;
      }
      const conseil = choix.find((x) => x.p.ami === GENANTS.has(x.k));
      const id = askReplacementChoice(
        caster.id,
        `${sourceName} : marqueur à retirer${effect.nombre === "tous" ? "" : ` (${fait + 1} sur ${max})`}`,
        [...choix.map((x) => ({ id: x.id, label: `${x.p.nom()} : marqueur ${counterLabel(x.k)} (${x.p.combien(x.k)})` })), ...(effect.jusqua ? [{ id: "fin", label: "C'est tout" }] : [])],
        conseil?.id ?? (effect.jusqua ? "fin" : choix[0]!.id),
      );
      const pris = choix.find((x) => x.id === id);
      if (!pris) break;
      const r = prendre(pris.p, pris.k, 1);
      if (r === 0) break;
      fait += r;
    }
    for (const [p, r] of retires) bilan(p, r);
    return fait;
  };
  if (typeof de === "object" && "parmi" in de) total = unParUn(porteurs);
  else if (effect.nombre === "tous" && !effect.jusqua)
    for (const p of porteurs) {
      const retires = new Map<string, number>();
      for (const k of sortesDe(p)) {
        const r = p.retirer(k, p.combien(k));
        if (r > 0) retires.set(k, r);
        total += r;
      }
      bilan(p, retires);
    }
  else for (const p of porteurs) total += unParUn([p]);
  state.countersRemoved = total;
  // « If you do » : l'action demandée a été faite (118.12) ; un retrait libre ou « all » : au moins un marqueur.
  const fait = total > 0 && (effect.nombre === "tous" || !!effect.jusqua || total >= voulu);
  state.paid = state.optionalDone = fait;
  return true;
}
