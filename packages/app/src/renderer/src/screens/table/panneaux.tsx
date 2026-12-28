import { de } from "../../francais";
import { useEffect, useState } from "react";
import { modesMax, parseSpellEffects, stackTrigger, counterLabel, type GameView, type VisibleCardView, type Zone } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { Modal } from "../../components/Modal";
import { ManaText } from "../../components/ManaText";
import { cardName, abilityText, abilitySourceName } from "../../cards";
import { storage } from "../../storage";
import { ui, useUi } from "../../ui-store";
import { act, findCard } from "./utils";

/**
 * Regard (« Scry 2 ») : je range les cartes du dessus de ma bibliothèque,
 * au-dessus (dans l'ordre choisi) ou au-dessous ; les autres voient que j'y réfléchis.
 */
export function ScryPanel(props: { view: GameView }) {
  const { view } = props;
  const scrying = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.scry && !c.scry.done));
  const mine = scrying?.controllerId === view.viewerId;
  const looked = mine ? view.players[view.viewerId]!.zones.library.slice(0, scrying!.scry!.count) : [];
  const ids = looked.map((c) => c.instanceId ?? "").join(",");
  const [top, setTop] = useState<string[]>([]);
  const [bottom, setBottom] = useState<string[]>([]);
  const keepOneInit = !!scrying?.scry?.keepOne;
  useEffect(() => {
    const all = ids ? ids.split(",") : [];
    // Thassa's Oracle : au départ, la première carte au-dessus et les autres au-dessous.
    setTop(keepOneInit ? all.slice(0, 1) : all);
    setBottom(keepOneInit ? all.slice(1) : []);
  }, [ids, keepOneInit]);
  if (!scrying) return null;
  const name = cardName(view, scrying);
  if (!mine) {
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[scrying.controllerId]?.name} range les cartes de {scrying.scry!.surveil ? "sa surveillance" : "son regard"} (<strong>{name}</strong>).
        </span>
      </div>
    );
  }
  const byId = new Map(looked.map((c) => [c.instanceId ?? "", c]));
  // Ponder : tout revient au-dessus, dans l'ordre choisi ; mélanger ensuite si on veut.
  const topOnly = !!scrying.scry!.topOnly;
  // Surveillance : les cartes écartées vont au cimetière au lieu du dessous.
  const surveil = !!scrying.scry!.surveil;
  // Thassa's Oracle : une carte au plus reste au-dessus, les autres vont dessous dans un ordre aléatoire.
  const keepOne = !!scrying.scry!.keepOne;
  const move = (id: string, to: "top" | "bottom") => {
    setTop((t) => (to === "top" ? [...t.filter((x) => x !== id), id] : t.filter((x) => x !== id)));
    setBottom((b) => (to === "bottom" ? [...b.filter((x) => x !== id), id] : b.filter((x) => x !== id)));
  };
  const shift = (list: string[], set: (l: string[]) => void, i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j]!, next[i]!];
    set(next);
  };
  const row = (list: string[], set: (l: string[]) => void, where: "top" | "bottom") =>
    list.map((id, i) => {
      const card = byId.get(id);
      if (!card) return null;
      return (
        <div key={id} className="scry-card">
          <Card view={view} card={card} size="medium" />
          <div className="scry-buttons">
            <button onClick={() => shift(list, set, i, -1)} disabled={i === 0} aria-label="Plus haut">
              ◀
            </button>
            {!topOnly && <button disabled={keepOne && where === "bottom" && top.length >= 1} onClick={() => move(id, where === "top" ? "bottom" : "top")}>{where === "top" ? (surveil ? "Cimetière" : "Dessous") : "Dessus"}</button>}
            <button onClick={() => shift(list, set, i, 1)} disabled={i === list.length - 1} aria-label="Plus bas">
              ▶
            </button>
          </div>
        </div>
      );
    });
  return (
    <Modal title={topOnly ? `Dessus de la bibliothèque (${name})` : `${surveil ? "Surveillance" : "Regard"} ${scrying.scry!.count} (${name})`} onClose={() => {}} peek wide>
      <p className="hint">
        {topOnly
          ? "Remets les cartes au-dessus de ta bibliothèque dans l'ordre de ton choix. À gauche, la carte la plus haute."
          : keepOne
            ? "Garde au plus une carte au-dessus de ta bibliothèque ; les autres iront au-dessous dans un ordre aléatoire."
            : surveil
            ? "Garde chaque carte au-dessus de ta bibliothèque ou mets-la dans ton cimetière. À gauche, la carte la plus haute."
            : "Range chaque carte au-dessus ou au-dessous de ta bibliothèque. À gauche, la carte la plus haute."}
      </p>
      <h3>Au-dessus</h3>
      <div className="zone-grid">{top.length > 0 ? row(top, setTop, "top") : <p className="hint">Aucune carte.</p>}</div>
      {!topOnly && (
        <>
          <h3>{surveil ? "Au cimetière" : "Au-dessous"}</h3>
          <div className="zone-grid">{bottom.length > 0 ? row(bottom, setBottom, "bottom") : <p className="hint">Aucune carte.</p>}</div>
        </>
      )}
      <div className="row">
        <button className="primary" data-raccourci="ok" onClick={() => void act({ type: "scry", cardId: scrying.instanceId!, top, bottom })}>
          Valider
        </button>
        {scrying.scry!.mayShuffle && (
          <button onClick={() => void act({ type: "scry", cardId: scrying.instanceId!, top, bottom, shuffle: true })}>Valider et mélanger</button>
        )}
      </div>
    </Modal>
  );
}

/**
 * Règle 603.3b : plusieurs capacités déclenchées en même temps chez moi : je choisis l'ordre
 * (glisser ou flèches). La première de la liste se résout en premier, donc se met sur la pile en dernier.
 */
export function TriggerOrderPanel(props: { view: GameView }) {
  const { view } = props;
  const mine = view.triggerOrder?.find((o) => o.playerId === view.viewerId);
  const key = mine?.ids.join(",") ?? "";
  const [order, setOrder] = useState<string[]>(mine?.ids ?? []);
  const [dragged, setDragged] = useState<number | null>(null);
  useEffect(() => setOrder(mine?.ids ?? []), [key]);
  const others = (view.triggerOrder ?? []).filter((o) => o.playerId !== view.viewerId);
  const banner = others.length > 0 && (
    <div className="targeting-banner" role="status">
      <span>{others.map((o) => view.players[o.playerId]?.name).join(", ")} choisit l'ordre de ses capacités déclenchées.</span>
    </div>
  );
  if (!mine) return <>{banner}</>;
  const label = (id: string) => {
    const c = view.stack.find((x) => !x.hidden && x.instanceId === id) as VisibleCardView | undefined;
    return { name: c ? abilitySourceName(view, c) : "?", text: c ? abilityText(view, c) : "" };
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    setOrder(next);
  };
  return (
    <>
      {banner}
      <Modal title="Ordre de tes capacités déclenchées" onClose={() => {}} peek>
        <p className="hint">
          Plusieurs de tes capacités se déclenchent en même temps. Choisis leur ordre de résolution : la première de la liste se résout en
          premier (elle est donc mise sur la pile en dernier). Glisse les lignes ou utilise les flèches.
        </p>
        <ol className="trigger-order-list">
          {order.map((id, i) => {
            const l = label(id);
            return (
              <li
                key={id}
                className={`trigger-order-item${dragged === i ? " dragging" : ""}`}
                draggable
                onDragStart={() => setDragged(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragged !== null) move(dragged, i);
                  setDragged(null);
                }}
                onDragEnd={() => setDragged(null)}
              >
                <span className="trigger-order-rank">{i + 1}</span>
                <span className="trigger-order-text">
                  <strong>{l.name}</strong> : <ManaText text={l.text} />
                </span>
                <button type="button" aria-label="Monter" disabled={i === 0} onClick={() => move(i, i - 1)}>
                  ▲
                </button>
                <button type="button" aria-label="Descendre" disabled={i === order.length - 1} onClick={() => move(i, i + 1)}>
                  ▼
                </button>
              </li>
            );
          })}
        </ol>
        <div className="row">
          <button className="primary" data-raccourci="ok" onClick={() => void act({ type: "orderTriggers", ids: order })}>
            Valider
          </button>
        </div>
      </Modal>
    </>
  );
}

/** Libellé d'une option montrée avec sa carte : le nom anglais du moteur y est remplacé par le nom dans la langue du client. */
function replacementLabel(view: GameView, card: VisibleCardView, label: string): string {
  const english = view.cardData[card.cardId];
  const local = cardName(view, card);
  const names = [english?.faces?.[card.faceIndex]?.name, english?.name].filter((n): n is string => Boolean(n));
  for (const n of names) if (label.includes(n)) return label.replace(n, local);
  return label;
}

/** Règle 616.1 : plusieurs effets de remplacement s'appliquent au même événement : le joueur concerné choisit lequel passe en premier. */
export function ReplacementChoicePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.replacementChoice;
  if (!pending) return null;
  if (pending.playerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[pending.playerId]?.name} {pending.kind === "choice" ? "décide" : "choisit l'ordre des effets de remplacement"} ({pending.what}).
        </span>
      </div>
    );
  }
  const choose = (optionId: string) => void act({ type: "chooseReplacement", optionId });
  // Les options qui désignent une carte s'affichent en image (langue du client), avec leur libellé en dessous ; les autres restent des boutons.
  const withCard = pending.options.filter((o) => o.card);
  const plain = pending.options.filter((o) => !o.card);
  return (
    <Modal title="Effets de remplacement" onClose={() => {}} wide={withCard.length > 0} peek>
      <p>
        {pending.kind === "choice" ? (
          <>
            Effet de remplacement : <strong>{pending.what}</strong>. Choisis (règle 614.12).
          </>
        ) : (
          <>
            Plusieurs effets s'appliquent : <strong>{pending.what}</strong>. Choisis celui qui s'applique en premier (règle 616.1).
          </>
        )}
      </p>
      {withCard.length > 0 && (
        <div className="zone-grid" data-testid="replacement-cards">
          {withCard.map((o) => (
            <div key={o.id} className="scry-card">
              <Card view={view} card={o.card!} size="medium" onSelect={() => choose(o.id)} />
              <button className={o.id === pending.recommended ? "primary" : ""} onClick={() => choose(o.id)}>
                {replacementLabel(view, o.card!, o.label)}
              </button>
            </div>
          ))}
        </div>
      )}
      {plain.length > 0 && (
        <div className="row">
          {plain.map((o) => (
            <button key={o.id} className={o.id === pending.recommended ? "primary" : ""} onClick={() => choose(o.id)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** « Add four mana in any combination of colors » : je répartis les mana entre les couleurs permises. */
export function ManaChoicePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.pendingMana;
  const [picked, setPicked] = useState<string[]>([]);
  if (!pending) return null;
  if (pending.playerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>{view.players[pending.playerId]?.name} choisit les couleurs de son mana ({pending.sourceName}).</span>
      </div>
    );
  }
  const done = picked.length === pending.count;
  return (
    <Modal title={pending.sourceName} onClose={() => {}} peek>
      <p>
        Choisis la couleur de chaque mana ({picked.length}/{pending.count}) : <ManaText text={picked.map((m) => `{${m}}`).join("")} />
      </p>
      <div className="row">
        {pending.allowed.map((m) => (
          <button key={m} disabled={done} onClick={() => setPicked(pending.sameColor ? Array(pending.count).fill(m) : [...picked, m])}>
            <ManaText text={`{${m}}`} />
          </button>
        ))}
        <button onClick={() => setPicked([])} disabled={picked.length === 0}>
          Effacer
        </button>
        <button
          className="primary"
          data-raccourci="ok"
          disabled={!done}
          onClick={() => {
            void act({ type: "chooseMana", mana: picked as never });
            setPicked([]);
          }}
        >
          Valider
        </button>
      </div>
    </Modal>
  );
}

/** Règle 704.5j : je contrôle plusieurs légendes de même nom : je choisis celle que je garde. */
export function LegendRulePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.legendChoices ?? [];
  const mine = pending.find((c) => c.playerId === view.viewerId);
  if (!mine) {
    if (pending.length === 0) return null;
    return (
      <div className="targeting-banner" role="status">
        <span>{[...new Set(pending.map((c) => view.players[c.playerId]?.name))].join(", ")} choisit quelle légende garder (règle des légendes).</span>
      </div>
    );
  }
  return (
    <Modal title="Règle des légendes" onClose={() => {}} peek>
      <p>
        Tu contrôles plusieurs exemplaires de <strong>{mine.name}</strong>. Choisis celui que tu gardes : les autres vont au cimetière.
      </p>
      <div className="row">
        {mine.ids.map((id, i) => {
          const card = findCard(view, id) as VisibleCardView | undefined;
          const counters = card && !card.hidden ? Object.entries(card.counters ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${counterLabel(k)}`).join(", ") : "";
          return (
            <button key={id} className={i === mine.ids.length - 1 ? "primary" : ""} onClick={() => void act({ type: "keepLegend", cardId: id })}>
              Garder {i === 0 ? "le plus ancien" : i === mine.ids.length - 1 ? "le plus récent" : `le n° ${i + 1}`}
              {counters ? ` (${counters})` : ""}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

/** Règles 903.9a-b : mon commandant est au cimetière, en exil, en main ou en bibliothèque : je peux le mettre en zone de commandement. */
export function CommanderZonePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.commanderChoices ?? [];
  const mine = pending.find((c) => c.ownerId === view.viewerId);
  if (!mine) {
    if (pending.length === 0) return null;
    return (
      <div className="targeting-banner" role="status">
        <span>{pending.map((c) => view.players[c.ownerId]?.name).join(", ")} choisit si son commandant va dans la zone de commandement.</span>
      </div>
    );
  }
  const where: Record<string, string> = { graveyard: "au cimetière", exile: "en exil", hand: "en main", library: "dans ta bibliothèque" };
  const card = Object.values(view.players[mine.ownerId]!.zones).flat().find((c) => c.instanceId === mine.cardId);
  const name = card && !card.hidden ? cardName(view, card) : "Ton commandant";
  const place = where[mine.zone] ?? "hors du jeu";
  return (
    <Modal title="Ton commandant" onClose={() => {}} peek>
      <p>
        <strong>{name}</strong> est {place}. Tu peux le mettre dans la zone de commandement.
      </p>
      <div className="row">
        <button className="primary" onClick={() => void act({ type: "commanderZone", cardId: mine.cardId, accept: true })}>
          Zone de commandement
        </button>
        <button onClick={() => void act({ type: "commanderZone", cardId: mine.cardId, accept: false })}>Le laisser {place}</button>
      </div>
    </Modal>
  );
}

/** Un sort ou une capacité modale attend mes modes : une case à cocher par mode. */
export function ModesPanel(props: { view: GameView }) {
  const { view } = props;
  const choosing = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.modes && !c.modes.chosen));
  const [picked, setPicked] = useState<number[]>([]);
  const key = choosing?.instanceId ?? "";
  useEffect(() => setPicked([]), [key]);
  if (!choosing) return null;
  const name = cardName(view, choosing);
  if (choosing.controllerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[choosing.controllerId]?.name} choisit les modes de <strong>{name}</strong>.
        </span>
      </div>
    );
  }
  const data = view.cardData[choosing.cardId];
  const ability = choosing.ability;
  const effects = ability
    ? stackTrigger(data, ability)?.effects
    : data
      ? parseSpellEffects(data.faces?.[choosing.faceIndex]?.oracleText ?? data.oracleText, data.faces?.[choosing.faceIndex]?.name ?? data.name)
      : undefined;
  const spec = effects?.modes;
  if (!spec) return null;
  // Akroma's Will : les deux modes si je contrôle un commandant.
  // Doomsday Confluence : « Choose X » : exactement X modes (X payé en le lançant).
  const maxTexte = spec.countX ? (choosing.xValue ?? 0) : modesMax(spec, view.players[view.viewerId]?.zones.battlefield.some((c) => !c.hidden && c.isCommander) ?? false);
  // Balor : « Each mode must target a different player » : jamais plus de modes que de joueurs encore en jeu à viser.
  const parJoueur = spec.list.flatMap((m) => m.targets ?? []).filter((t) => t.differentPlayers);
  const visables = Object.values(view.players).filter((p) => !p.hasConceded && !(parJoueur.every((t) => t.opponent) && p.id === view.viewerId)).length;
  const max = parJoueur.length > 0 ? Math.max(1, Math.min(maxTexte, visables)) : maxTexte;
  const min = spec.countX ? max : Math.max(1, spec.min);
  const ok = picked.length >= min && picked.length <= max;
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : max === 1 ? [i] : p.length < max ? [...p, i] : p));
  // Planewide Celebration : le même mode peut être choisi plusieurs fois.
  const count = (i: number) => picked.filter((x) => x === i).length;
  const add = (i: number) => setPicked((p) => (p.length < max ? [...p, i] : p));
  const remove = (i: number) => setPicked((p) => (p.includes(i) ? [...p.slice(0, p.lastIndexOf(i)), ...p.slice(p.lastIndexOf(i) + 1)] : p));
  return (
    <Modal title={`Modes ${de(ability?.sourceName ?? name)}`} onClose={() => {}} peek>
      <p className="hint">{min === max ? `Choisis ${min} mode${min > 1 ? "s" : ""}${spec.repeat ? " (le même mode peut être choisi plusieurs fois)" : ""}.` : `Choisis de ${min} à ${max} modes.`}{parJoueur.length > 0 ? " Chaque mode vise un joueur différent." : ""}</p>
      <div className="modes-list">
        {spec.list.map((mode, i) =>
          spec.repeat ? (
            <div key={i} className="mode-option">
              <button onClick={() => remove(i)} disabled={count(i) === 0}>−</button>
              <strong>{count(i)}</strong>
              <button onClick={() => add(i)} disabled={picked.length >= max}>+</button>
              <span>{mode.label}</span>
            </div>
          ) : (
            <label key={i} className="mode-option">
              <input type={max === 1 ? "radio" : "checkbox"} checked={picked.includes(i)} onChange={() => toggle(i)} />
              <span>{mode.label}</span>
            </label>
          ),
        )}
      </div>
      <div className="row">
        <button className="primary" data-raccourci="ok" disabled={!ok} onClick={() => void act({ type: "chooseModes", cardId: choosing.instanceId!, modes: picked })}>
          Valider
        </button>
      </div>
    </Modal>
  );
}

/** Les modes d'un sort qu'on lance, avant ses cibles (Ashling's Command). */
export function ModesPrompt() {
  const { modes } = useUi();
  const [picked, setPicked] = useState<number[]>([]);
  useEffect(() => setPicked([]), [modes]);
  if (!modes) return null;
  const min = Math.max(1, modes.min);
  const ok = picked.length >= min && picked.length <= modes.max;
  const toggle = (i: number) =>
    setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : modes.max === 1 ? [i] : p.length < modes.max ? [...p, i] : p));
  // Planewide Celebration : le même mode peut être choisi plusieurs fois.
  const count = (i: number) => picked.filter((x) => x === i).length;
  const add = (i: number) => setPicked((p) => (p.length < modes.max ? [...p, i] : p));
  const remove = (i: number) => setPicked((p) => (p.includes(i) ? [...p.slice(0, p.lastIndexOf(i)), ...p.slice(p.lastIndexOf(i) + 1)] : p));
  return (
    <Modal title={modes.title} onClose={() => ui.closeModes(null)}>
      <p className="hint">{min === modes.max ? `Choisis ${min} mode${min > 1 ? "s" : ""}${modes.repeat ? " (le même mode peut être choisi plusieurs fois)" : ""}.` : `Choisis de ${min} à ${modes.max} modes.`}</p>
      <div className="modes-list">
        {modes.labels.map((label, i) =>
          modes.repeat ? (
            <div key={i} className="mode-option">
              <button onClick={() => remove(i)} disabled={count(i) === 0}>−</button>
              <strong>{count(i)}</strong>
              <button onClick={() => add(i)} disabled={picked.length >= modes.max}>+</button>
              <span>{label}</span>
            </div>
          ) : (
            <label key={i} className="mode-option">
              <input type={modes.max === 1 ? "radio" : "checkbox"} checked={picked.includes(i)} onChange={() => toggle(i)} />
              <span>{label}</span>
            </label>
          ),
        )}
      </div>
      <div className="row">
        <button onClick={() => ui.closeModes(null)}>Annuler</button>
        <button className="primary" data-raccourci="ok" disabled={!ok} onClick={() => ui.closeModes([...picked].sort((a, b) => a - b))}>
          Valider
        </button>
      </div>
    </Modal>
  );
}

/** Préférence : choisir soi-même les sources de mana en payant un sort ou une capacité. */
export function ManualManaToggle() {
  const [on, setOn] = useState(storage.getManualMana());
  return (
    <label className="gear-row" title="Quand tu lances un sort, choisis les terrains et artefacts engagés (proposition automatique modifiable)">
      <span className="gear-label">Choisir mes sources de mana</span>
      <span className="gear-control">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            storage.setManualMana(e.target.checked);
          }}
        />
      </span>
    </label>
  );
}

/** Règles 601.2g-h : le joueur choisit les sources de mana qu'il engage pour payer. */
export function ManaPickPrompt() {
  const { manaPick } = useUi();
  const [picked, setPicked] = useState<Record<string, number>>({});
  useEffect(() => {
    setPicked(Object.fromEntries((manaPick?.initial ?? []).map((s) => [s.cardId, s.choice ?? 0])));
  }, [manaPick]);
  if (!manaPick) return null;
  const toggle = (cardId: string, choice: number) =>
    setPicked((p) => {
      const next = { ...p };
      if (next[cardId] === choice) delete next[cardId];
      else next[cardId] = choice;
      return next;
    });
  const produced = manaPick.sources.flatMap((s) => (picked[s.cardId] === undefined ? [] : (s.options[picked[s.cardId]!] ?? [])));
  const confirm = () => ui.closeManaPick(Object.entries(picked).map(([cardId, choice]) => ({ cardId, choice })));
  return (
    <Modal title={manaPick.title} onClose={() => ui.closeManaPick(null)}>
      <p className="hint">
        Coût : <ManaText text={manaPick.cost || "{0}"} />. Choisis les sources à engager (les réductions et taxes éventuelles sont appliquées par le moteur ; le mana en trop reste dans ta réserve).
      </p>
      <div className="modes-list">
        {manaPick.sources.map((s) => (
          <div key={s.cardId} className="row">
            <strong>{s.name}</strong>
            {s.options.map((o, i) => (
              <button key={i} className={picked[s.cardId] === i ? "primary" : ""} onClick={() => toggle(s.cardId, i)}>
                <ManaText text={o.map((m) => `{${m}}`).join("")} />
              </button>
            ))}
          </div>
        ))}
      </div>
      <p className="hint">
        Mana choisi : {produced.length > 0 ? <ManaText text={produced.map((m) => `{${m}}`).join("")} /> : "aucun"}
      </p>
      <div className="row">
        <button onClick={() => ui.closeManaPick(null)}>Annuler</button>
        <button onClick={() => ui.closeManaPick([])}>Automatique</button>
        <button className="primary" data-raccourci="ok" onClick={confirm}>
          Payer
        </button>
      </div>
    </Modal>
  );
}
