import { de } from "../../francais";
import { useEffect, useState } from "react";
import { blockedBy, mayExert, hasEnlist, type CardView, type GameView, type VisibleCardView } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { ManaText } from "../../components/ManaText";
import { cardName } from "../../cards";
import { session } from "../../session";
import { ui } from "../../ui-store";
import { act, opponents, attackableCards, pendingBlockers, sameSide, findCard } from "./utils";

export interface CombatUi {
  mode: "attack" | "block" | null;
  target: string | null;
  setTarget: (key: string) => void;
  attackPlan: Record<string, string>;
  /** Bloqueur → attaquants à bloquer (plusieurs si un effet le permet : `blockLimit`). */
  blockPlan: Record<string, string[]>;
  blocker: string | null;
  clear: () => void;
  unblock: (blockerId: string, attackerId: string) => void;
  /** Props à ajouter à une carte du champ de bataille : étiquette de combat et sélection. */
  cardProps: (card: CardView) => Partial<Parameters<typeof Card>[0]>;
}

/** Combien d'attaquants cette créature peut bloquer (509.1a), d'après le moteur. */
function blockLimitOf(view: GameView, id: string): number {
  const card = findCard(view, id);
  return card && !card.hidden ? (card.blockLimit ?? 1) : 1;
}

/** Préparation des attaques et des blocages avant de les déclarer. */
export function useCombatUi(view: GameView, isActive: boolean): CombatUi {
  const me = view.viewerId;
  const combat = view.combat;
  const mode: CombatUi["mode"] =
    combat && view.turn.step === "declareAttackers" && !combat.attackersDeclared && isActive
      ? "attack"
      : pendingBlockers(view).includes(me)
        ? "block"
        : null;
  const [target, setTarget] = useState<string | null>(null);
  const [attackPlan, setAttackPlan] = useState<Record<string, string>>({});
  const [blockPlan, setBlockPlan] = useState<Record<string, string[]>>({});
  const [blocker, setBlocker] = useState<string | null>(null);
  const clear = () => {
    setAttackPlan({});
    setBlockPlan({});
    setBlocker(null);
  };
  useEffect(clear, [view.turn.number, view.turn.step]);
  const foes = opponents(view);
  const walkers = mode === "attack" ? attackableCards(view) : [];
  const currentTarget = target && (foes.includes(target) || walkers.some((w) => w.key === target)) ? target : (foes[0] ?? null);
  const planLabel = (key: string) => (key.startsWith("perm:") ? name(key.slice(5)) : view.players[key]!.name);
  const name = (id: string) => {
    const card = findCard(view, id);
    return card ? cardName(view, card) : "?";
  };

  const cardProps = (card: CardView): Partial<Parameters<typeof Card>[0]> => {
    const id = card.instanceId;
    if (!id || card.zone !== "battlefield") return {};
    const props: Partial<Parameters<typeof Card>[0]> = {};
    // Étiquettes : ce qui est déclaré, sinon ce qui est prévu.
    if (combat?.attackers[id]) {
      const permanent = combat.attackTargets?.[id];
      props.combat = { kind: "attacking", label: `attaque ${permanent ? name(permanent) : view.players[combat.attackers[id]]!.name}` };
    }
    else if (combat?.blockers[id]) props.combat = { kind: "blocking", label: `bloque ${blockedBy(combat, id).map(name).join(" et ")}` };
    else if (attackPlan[id]) props.combat = { kind: "attacking", label: `→ ${planLabel(attackPlan[id]!)}` };
    else if (blockPlan[id]) props.combat = { kind: "blocking", label: `bloquera ${blockPlan[id]!.map(name).join(" et ")}` };

    const mine = card.controllerId === me || (mode === "attack" && sameSide(view, card.controllerId, me));
    // Le moteur dit quelles créatures peuvent attaquer (mal d'invocation, défenseur, effets) : les autres ne sont pas sélectionnables.
    if (mode === "attack" && mine && !card.tapped && !card.hidden && card.canAttack === false) {
      props.onSelect = () =>
        session.toast(
          card.summoningSick ? `${cardName(view, card)} vient d'arriver : mal d'invocation, elle ne peut pas attaquer ce tour.` : `${cardName(view, card)} ne peut pas attaquer.`,
          "info",
        );
    } else if (mode === "attack" && mine && !card.tapped) {
      props.selected = Boolean(attackPlan[id]);
      props.onSelect = () =>
        setAttackPlan((plan) => {
          const next = { ...plan };
          // Un clic sur une créature déjà prévue contre la cible courante l'annule ;
          // sinon elle part (ou repart) vers la cible courante.
          if (next[id] && next[id] === currentTarget) delete next[id];
          else if (currentTarget) next[id] = currentTarget;
          else delete next[id];
          return next;
        });
    }
    if (mode === "block") {
      if (card.controllerId === me && !card.tapped) {
        props.selected = blocker === id;
        props.onSelect = () => {
          // Une créature qui peut encore bloquer reste choisie : un nouveau clic la libère sans toucher à ce qui est prévu.
          if (blockPlan[id] && blocker !== id) {
            setBlockPlan((plan) => {
              const next = { ...plan };
              delete next[id];
              return next;
            });
          } else setBlocker((b) => (b === id ? null : id));
        };
      } else if (combat?.attackers[id] && sameSide(view, combat.attackers[id], me)) {
        // Seuls les attaquants qui visent mon camp peuvent être bloqués par moi.
        props.onSelect = () => {
          if (!blocker) return session.toast("Choisis d'abord une de tes créatures, puis l'attaquant à bloquer.", "info");
          const planned = blockPlan[blocker] ?? [];
          const next = planned.includes(id) ? planned.filter((a) => a !== id) : [...planned, id];
          setBlockPlan(({ [blocker]: _old, ...plan }) => (next.length > 0 ? { ...plan, [blocker]: next } : plan));
          if (next.length >= blockLimitOf(view, blocker)) setBlocker(null);
        };
      }
    }
    return props;
  };

  return {
    mode,
    target: currentTarget,
    setTarget,
    attackPlan,
    blockPlan,
    blocker,
    clear,
    unblock: (blockerId, attackerId) =>
      setBlockPlan(({ [blockerId]: old = [], ...plan }) => {
        const left = old.filter((a) => a !== attackerId);
        return left.length > 0 ? { ...plan, [blockerId]: left } : plan;
      }),
    cardProps,
  };
}

export function CombatPanel(props: { view: GameView; isActive: boolean; combat: CombatUi }) {
  const { view, combat: ui } = props;
  const combat = view.combat;
  // Épuiser (701.43) : les attaquants prévus que le joueur choisit d'épuiser (« You may exert this creature as it attacks »).
  const [exerted, setExerted] = useState<Record<string, boolean>>({});
  // Enrôlement (702.154) : pour un attaquant avec « Enlist », la créature dégagée qui n'attaque pas à engager.
  const [enlisted, setEnlisted] = useState<Record<string, string>>({});
  // Norn's Annex (107.4f) : combien de symboles {W/P} des taxes d'attaque le joueur paie avec 2 PV (les autres en mana s'il en a).
  const [phyrexianLife, setPhyrexianLife] = useState(0);
  const name = (id: string) => {
    const card = findCard(view, id);
    return card ? cardName(view, card) : "?";
  };
  if (ui.mode === "attack") {
    const planned = Object.entries(ui.attackPlan);
    const defenderOf = (key: string) => (key.startsWith("perm:") ? attackableCards(view).find((w) => w.key === key)?.defender : key);
    const phyrexianTotal = planned.reduce((n, [, key]) => n + (view.attackTaxPhyrexian?.[defenderOf(key) ?? ""] ?? 0), 0);
    return (
      <div className="combat-panel">
        <span className="combat-title">Attaque</span>
        <span className="attack-targets" role="radiogroup" aria-label="Cible de l'attaque">
          {opponents(view).map((id) => {
            const count = planned.filter(([, d]) => d === id).length;
            return (
              <button
                key={id}
                role="radio"
                aria-checked={ui.target === id}
                className={`attack-target${ui.target === id ? " active" : ""}`}
                onClick={() => ui.setTarget(id)}
              >
                {view.players[id]!.name}
                {count > 0 && <span className="attack-target-count">{count}</span>}
              </button>
            );
          })}
          {attackableCards(view).map((w) => {
            const count = planned.filter(([, d]) => d === w.key).length;
            return (
              <button
                key={w.key}
                role="radio"
                aria-checked={ui.target === w.key}
                className={`attack-target${ui.target === w.key ? " active" : ""}`}
                title={`Attaquer ${w.name} (${view.players[w.defender]!.name})`}
                onClick={() => ui.setTarget(w.key)}
              >
                {w.name}
                {count > 0 && <span className="attack-target-count">{count}</span>}
              </button>
            );
          })}
        </span>
        <span className="hint">
          {opponents(view).length > 1 || attackableCards(view).length > 0
            ? `Clique sur tes créatures pour qu'elles attaquent ${ui.target ? (ui.target.startsWith("perm:") ? attackableCards(view).find((w) => w.key === ui.target)?.name : view.players[ui.target]!.name) : "la cible choisie"}. Change de cible (joueur, planeswalker, bataille) pour envoyer les suivantes ailleurs.`
            : "Clique sur tes créatures pour les faire attaquer."}
        </span>
        {planned
          .filter(([cardId]) => {
            const card = findCard(view, cardId);
            return !!card && !card.hidden && !card.faceDown && mayExert(view.cardData[card.cardId], card.faceIndex);
          })
          .map(([cardId]) => (
            <label key={`exert-${cardId}`} className="attack-exert">
              <input type="checkbox" checked={!!exerted[cardId]} onChange={(e) => setExerted((x) => ({ ...x, [cardId]: e.target.checked }))} />
              Épuiser {name(cardId)}
            </label>
          ))}
        {planned
          .filter(([cardId]) => {
            const card = findCard(view, cardId);
            return !!card && !card.hidden && !card.faceDown && hasEnlist(view.cardData[card.cardId], card.faceIndex);
          })
          .map(([cardId]) => {
            const candidates = view.players[view.viewerId]!.zones.battlefield.filter((c): c is VisibleCardView => {
              if (c.hidden || c.faceDown || c.tapped || c.instanceId === cardId || planned.some(([p]) => p === c.instanceId)) return false;
              const d = view.cardData[c.cardId];
              return /\bCreature\b/.test(d?.faces?.[c.faceIndex]?.typeLine ?? d?.typeLine ?? "");
            });
            return (
              <label key={`enlist-${cardId}`} className="attack-exert">
                Enrôler pour {name(cardId)} :{" "}
                <select value={enlisted[cardId] ?? ""} onChange={(e) => setEnlisted((x) => ({ ...x, [cardId]: e.target.value }))}>
                  <option value="">personne</option>
                  {candidates.map((c) => (
                    <option key={c.instanceId} value={c.instanceId}>
                      {cardName(view, c)}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        {phyrexianTotal > 0 && (
          <label className="attack-exert">
            Taxe d'attaque : {phyrexianTotal} symbole{phyrexianTotal > 1 ? "s" : ""} <ManaText text="{W/P}" /> payé{phyrexianTotal > 1 ? "s" : ""} en PV (2 PV chacun) :{" "}
            <select value={Math.min(phyrexianLife, phyrexianTotal)} onChange={(e) => setPhyrexianLife(Number(e.target.value))}>
              {Array.from({ length: phyrexianTotal + 1 }, (_, n) => (
                <option key={n} value={n}>
                  {n === 0 ? "aucun (mana si possible)" : n}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className="primary"
          data-raccourci="ok"
          disabled={planned.length === 0}
          onClick={() =>
            void act({
              type: "declareAttackers",
              ...(phyrexianTotal > 0 && phyrexianLife > 0 ? { phyrexianLife: Math.min(phyrexianLife, phyrexianTotal) } : {}),
              attackers: planned.map(([cardId, key]) => {
                const exert = { ...(exerted[cardId] ? { exert: true } : {}), ...(enlisted[cardId] && planned.every(([p]) => p !== enlisted[cardId]) ? { enlist: enlisted[cardId] } : {}) };
                if (!key.startsWith("perm:")) return { cardId, defender: key, ...exert };
                const w = attackableCards(view).find((x) => x.key === key)!;
                return { cardId, defender: w.defender, permanent: w.permanent, ...exert };
              }),
            })
          }
        >
          Attaquer ({planned.length})
        </button>
        <button onClick={() => void act({ type: "declareAttackers", attackers: [] })}>Pas d'attaque</button>
      </div>
    );
  }
  if (ui.mode === "block") {
    const planned = Object.entries(ui.blockPlan).flatMap(([b, list]) => list.map((a) => [b, a] as const));
    const more = ui.blocker ? blockLimitOf(view, ui.blocker) - (ui.blockPlan[ui.blocker]?.length ?? 0) : 0;
    return (
      <div className="combat-panel">
        <span className="combat-title">Blocage</span>
        <span className="hint">
          {ui.blocker
            ? `Clique sur l'attaquant que ${name(ui.blocker)} doit bloquer.${more > 1 || ui.blockPlan[ui.blocker] ? ` Elle peut en bloquer encore ${more} ; reclique sur elle quand tu as fini.` : ""}`
            : "Clique sur une de tes créatures, puis sur l'attaquant à bloquer."}
        </span>
        <span className="assignments">
          {planned.map(([b, a]) => (
            <span key={`${b}>${a}`} className="assignment" data-testid="blocage-prevu">
              {name(b)} bloque {name(a)}{" "}
              <button className="link small" onClick={() => ui.unblock(b, a)} aria-label="Retirer">
                ×
              </button>
            </span>
          ))}
        </span>
        <button
          className="primary"
          data-raccourci="ok"
          disabled={planned.length === 0}
          onClick={() =>
            void act({ type: "declareBlockers", blocks: planned.map(([cardId, attackerId]) => ({ cardId, attackerId })) })
          }
        >
          Bloquer ({planned.length})
        </button>
        <button onClick={() => void act({ type: "declareBlockers", blocks: [] })}>Pas de blocage</button>
      </div>
    );
  }
  const waiting = pendingBlockers(view);
  if (combat && waiting.length > 0) {
    return (
      <div className="combat-panel">
        <span className="combat-title">Combat</span>
        <span className="hint">En attente des bloqueurs {de(waiting.map((id) => view.players[id]!.name).join(", "))}.</span>
      </div>
    );
  }
  return null;
}

/**
 * Répartition des blessures d'un attaquant bloqué par plusieurs créatures (ou piétinant), ou d'un bloqueur de plusieurs attaquants, règle 510.1c-d :
 * à l'étape des blessures, le moteur propose une répartition, son contrôleur la modifie puis la valide.
 */
export function DamageSplitPanel(props: { view: GameView }) {
  const { view } = props;
  const split = view.combat?.damageSplit;
  const pending = view.combat?.damagePending ?? [];
  // 510.1 : le joueur attaquant répartit pour ses attaquants, puis le contrôleur d'un bloqueur de plusieurs attaquants pour celui-ci.
  const attacks = (id: string) => Boolean(view.combat?.attackers[id]);
  // Regroupement (702.22j-k) : l'autre camp peut répartir ces blessures.
  const autre = (id: string) => view.combat?.damageAssigners?.[id];
  const aMoi = (id: string) => {
    const joueur = autre(id) ?? (attacks(id) ? view.turn.activePlayerId : undefined);
    if (joueur === undefined) return findCard(view, id)?.controllerId === view.viewerId;
    return joueur === view.viewerId || (joueur === view.turn.activePlayerId && sameSide(view, joueur, view.viewerId));
  };
  const mine = split && view.turn.step === "combatDamage"
    ? pending.filter((id) => split[id] && aMoi(id)).map((id) => [id, split[id]!] as const)
    : [];
  const [edits, setEdits] = useState<Record<string, { blockers: Record<string, number>; defender: number }>>({});
  const key = JSON.stringify(split ?? {});
  useEffect(() => setEdits({}), [key]);
  if (mine.length === 0) return null;
  const name = (id: string) => {
    const card = findCard(view, id);
    return card ? cardName(view, card) : "?";
  };
  return (
    <div className="combat-panel damage-split">
      <span className="combat-title">Répartition des blessures</span>
      {mine.map(([attackerId, proposed]) => {
        const cur = edits[attackerId] ?? proposed;
        const total = Object.values(cur.blockers).reduce((a, b) => a + b, 0) + cur.defender;
        const attackerCard = findCard(view, attackerId) as VisibleCardView | undefined;
        const trample = attacks(attackerId) && (autre(attackerId) === undefined || Boolean(proposed.asUnblocked)) && (cur.defender > 0 || Boolean(proposed.asUnblocked) || Boolean(attackerCard && view.cardData[attackerCard.cardId]?.keywords.includes("Trample")));
        const set = (next: { blockers: Record<string, number>; defender: number }) => setEdits((e) => ({ ...e, [attackerId]: next }));
        return (
          <span key={attackerId} className="assignment" data-testid="repartition">
            {name(attackerId)}{attacks(attackerId) ? "" : " (bloqueur)"} :{" "}
            {Object.entries(cur.blockers).map(([b, n]) => (
              <label key={b}>
                {name(b)}{" "}
                <input type="number" min={0} value={n} style={{ width: 48 }} onChange={(e) => set({ ...cur, blockers: { ...cur.blockers, [b]: Math.max(0, Math.floor(Number(e.target.value) || 0)) } })} />{" "}
              </label>
            ))}
            {trample && (
              <label>
                cible attaquée{" "}
                <input type="number" min={0} value={cur.defender} style={{ width: 48 }} onChange={(e) => set({ ...cur, defender: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />{" "}
              </label>
            )}
            {proposed.asUnblocked && (
              <button onClick={() => set({ blockers: Object.fromEntries(Object.keys(cur.blockers).map((b) => [b, 0])), defender: total })}>Comme si elle n'était pas bloquée</button>
            )}{" "}
            <button data-raccourci="ok" onClick={() => void act({ type: "assignCombatDamage", attackerId, blockers: cur.blockers, defender: cur.defender })}>Valider ({total})</button>
          </span>
        );
      })}
    </div>
  );
}
