import { de } from "../../francais";
import { useEffect, useState } from "react";
import { dungeonRooms, counterLabel, apresSaut, choisiesPourMot, targetGroup, type GameView, type PlayerView, type VisibleCardView } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { Modal } from "../../components/Modal";
import { abilitySourceName } from "../../cards";
import { ui, useUi } from "../../ui-store";
import { act, canTargetCard, visibleCards } from "./utils";

/**
 * Fenêtre de choix commune : des cartes cachées ou hors de la table
 * (bibliothèque, main révélée, cimetière) ; on clique pour choisir, puis on valide.
 */
function CardPicker(props: {
  view: GameView;
  title: string;
  hint: string;
  options: VisibleCardView[];
  /** Joueurs choisissables en plus des cartes (prolifération) : identifiant de choix et libellé. */
  players?: { id: string; label: string }[];
  /** Cartes regardées mais non choisissables (affichées grisées à côté des options). */
  shown?: VisibleCardView[];
  /** La carte (sort ou capacité) qui pose la question, montrée en tête. */
  sourceCard?: VisibleCardView;
  min: number;
  max: number;
  onConfirm: (ids: string[]) => void;
  onCancel?: () => void;
}) {
  const { view, options, min, max } = props;
  const [picked, setPicked] = useState<string[]>([]);
  const key = [...options.map((c) => c.instanceId), ...(props.players ?? []).map((p) => p.id)].join(",");
  useEffect(() => setPicked([]), [key]);
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : max === 1 ? [id] : p.length < max ? [...p, id] : p));
  const ok = picked.length >= min && picked.length <= max;
  return (
    <Modal title={props.title} onClose={props.onCancel ?? (() => {})} wide peek>
      {props.sourceCard ? (
        <div className="choice-source">
          <Card view={view} card={props.sourceCard} size="small" />
          <p className="hint">{props.hint}</p>
        </div>
      ) : (
        <p className="hint">{props.hint}</p>
      )}
      <div className="zone-grid">
        {options.map((c) => (
          <Card key={c.instanceId} view={view} card={c} size="medium" selected={picked.includes(c.instanceId)} onSelect={() => toggle(c.instanceId)} />
        ))}
        {(props.shown ?? [])
          .filter((c) => !options.some((o) => o.instanceId === c.instanceId))
          .map((c) => (
            <div key={c.instanceId} style={{ opacity: 0.5 }}>
              <Card view={view} card={c} size="medium" />
            </div>
          ))}
      </div>
      {(props.players ?? []).length > 0 && (
        <div className="row">
          {props.players!.map((p) => (
            <button key={p.id} className={picked.includes(p.id) ? "primary" : ""} onClick={() => toggle(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <button className="primary" disabled={!ok} onClick={() => props.onConfirm(picked)}>
          {max === 0 ? "Continuer" : picked.length === 0 && min === 0 ? "Ne rien prendre" : max > 1 ? `Valider (${picked.length}/${max})` : "Valider"}
        </button>
        {props.onCancel && <button onClick={props.onCancel}>Annuler</button>}
      </div>
    </Modal>
  );
}

/** Un sort ou une capacité attend que je choisisse des cartes (recherche, main révélée). */
export function CardChoicePanel(props: { view: GameView }) {
  const { view } = props;
  const waiting = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.cardChoice));
  if (!waiting) return null;
  const choice = waiting.cardChoice!;
  const name = abilitySourceName(view, waiting);
  const chooser = choice.playerId ?? waiting.controllerId;
  if (chooser !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[chooser]?.name} choisit une carte pour <strong>{name}</strong>.
        </span>
      </div>
    );
  }
  // Oui / non : choisir l'unique option répond « oui » (Ad Nauseam : l'option est le sort lui-même, « répéter ? » ; explorer, affrontement : la carte révélée).
  if (choice.confirm) {
    const repeat = choice.options[0] === waiting.instanceId;
    return (
      <Modal title={name} onClose={() => {}} peek>
        <p className="hint">{choice.label}</p>
        <div className="row">
          <button className="primary" onClick={() => void act({ type: "chooseCards", cardId: waiting.instanceId!, cardIds: choice.options.slice(0, 1) })}>
            {repeat ? "Répéter" : "Oui"}
          </button>
          <button onClick={() => void act({ type: "chooseCards", cardId: waiting.instanceId!, cardIds: [] })}>{repeat ? "Arrêter" : "Non"}</button>
        </div>
      </Modal>
    );
  }
  const cards = visibleCards(view);
  const options = choice.options.map((id) => cards.get(id)).filter((c): c is VisibleCardView => Boolean(c));
  const shown = (choice.shown ?? []).map((id) => cards.get(id)).filter((c): c is VisibleCardView => Boolean(c));
  const respond = (ids: string[]) => void act({ type: "chooseCards", cardId: waiting.instanceId!, cardIds: ids });
  if (choice.kind === "pilesSplit") return <PilesSplitChoice view={view} title={name} hint={choice.label} cards={options} source={waiting} onConfirm={respond} />;
  if (choice.kind === "pilesPick") return <PilesPickChoice view={view} title={name} hint={choice.label} choice={choice} cards={cards} source={waiting} onPick={(i) => respond([choice.options[i]!])} />;
  if (choice.kind === "venture") return <VentureChoice view={view} title={name} hint={choice.label} choice={choice} source={waiting} playerId={chooser} onPick={(id) => respond([id])} />;
  if (choice.kind === "order") return <OrderChoice key={`${waiting.instanceId}:${choice.index}`} view={view} title={name} hint={choice.label} cards={options} source={waiting} onConfirm={respond} />;
  if (choice.kind === "vote") return <VoteChoice title={name} hint={choice.label} choice={choice} source={waiting} view={view} onVote={(id) => respond([id])} />;
  // Des permanents du champ de bataille : on les choisit en cliquant dessus, la table reste visible.
  if (options.length === choice.options.length && options.length > 0 && shown.length === 0 && options.every((c) => c.zone === "battlefield")) {
    return <BoardChoice key={`${waiting.instanceId}:${choice.index}`} view={view} title={name} hint={choice.label} options={options} min={choice.min} max={choice.max} source={waiting} onConfirm={respond} />;
  }
  // Prolifération : les joueurs qui ont des marqueurs se choisissent dans la même fenêtre.
  const players = [
    ...choice.options
      .filter((id) => id.startsWith("joueur:"))
      .map((id) => {
        const p = view.players[id.slice("joueur:".length)];
        const counters = [p && p.poison > 0 ? `${p.poison} poison` : "", ...Object.entries(p?.counters ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${counterLabel(k)}`)].filter(Boolean);
        // Affrontement : un adversaire sans marqueur s'affiche par son seul nom.
        return { id, label: counters.length > 0 ? `${p?.name ?? "?"} (${counters.join(", ")})` : (p?.name ?? "?") };
      }),
    // Effet de texte (New Blood) : un type de créature à choisir.
    ...choice.options.filter((id) => id.startsWith("type:")).map((id) => ({ id, label: id.slice("type:".length) })),
    // Vote : une option en mots (« grace », « condemnation »).
    ...choice.options.filter((id) => id.startsWith("choix:")).map((id) => ({ id, label: id.slice("choix:".length) })),
  ];
  return (
    <CardPicker
      view={view}
      title={name}
      hint={`${choice.label}.`}
      players={players}
      options={options}
      shown={shown}
      sourceCard={waiting}
      min={choice.min}
      max={choice.max}
      onConfirm={respond}
    />
  );
}

/** Permanents à choisir sur la table : bandeau, cartes entourées, et la fenêtre de liste en secours. */
function BoardChoice(props: { view: GameView; title: string; hint: string; options: VisibleCardView[]; min: number; max: number; source: VisibleCardView; onConfirm: (ids: string[]) => void }) {
  const { view, options, min, max } = props;
  const { boardPick } = useUi();
  const [asList, setAsList] = useState(false);
  const ids = options.map((c) => c.instanceId!).join(",");
  useEffect(() => {
    if (asList) return;
    ui.startBoardPick(ids.split(","), min, max);
    return () => ui.clearBoardPick();
  }, [ids, min, max, asList]);
  if (asList) {
    return <CardPicker view={view} title={props.title} hint={`${props.hint}.`} options={options} sourceCard={props.source} min={min} max={max} onConfirm={props.onConfirm} />;
  }
  const picked = boardPick?.picked ?? [];
  const ok = picked.length >= min && picked.length <= max;
  return (
    <div className="targeting-banner" role="status">
      <span>
        <strong>{props.title}</strong> : {props.hint}. Clique sur les cartes entourées ({picked.length}/{min === max ? max : `${min}–${max}`}).
      </span>
      <button className="primary" data-raccourci="ok" disabled={!ok} onClick={() => props.onConfirm(picked)}>
        Valider
      </button>
      <button onClick={() => setAsList(true)}>Voir la liste</button>
    </div>
  );
}

/** 401.4 : des cartes vont ensemble au même endroit de la bibliothèque : je les range, de la plus haute (à gauche) à la plus basse. */
function OrderChoice(props: { view: GameView; title: string; hint: string; cards: VisibleCardView[]; source: VisibleCardView; onConfirm: (ids: string[]) => void }) {
  const { view, cards } = props;
  const [order, setOrder] = useState<string[]>(() => cards.map((c) => c.instanceId!));
  const byId = new Map(cards.map((c) => [c.instanceId!, c]));
  const shift = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setOrder(next);
  };
  return (
    <Modal title={props.title} onClose={() => {}} wide peek>
      <div className="choice-source">
        <Card view={view} card={props.source} size="small" />
        <p className="hint">{props.hint}.</p>
      </div>
      <div className="zone-grid">
        {order.map((id, i) => {
          const card = byId.get(id);
          if (!card) return null;
          return (
            <div key={id} className="scry-card">
              <Card view={view} card={card} size="medium" />
              <div className="scry-buttons">
                <button onClick={() => shift(i, -1)} disabled={i === 0} aria-label="Plus haut">
                  ◀
                </button>
                <button onClick={() => shift(i, 1)} disabled={i === order.length - 1} aria-label="Plus bas">
                  ▶
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="row">
        <button className="primary" onClick={() => props.onConfirm(order)}>
          Valider l'ordre
        </button>
      </div>
    </Modal>
  );
}

/** Deux tas (Fact or Fiction) : on répartit les cartes révélées entre deux colonnes. */
function PilesSplitChoice(props: { view: GameView; title: string; hint: string; cards: VisibleCardView[]; source: VisibleCardView; onConfirm: (ids: string[]) => void }) {
  const { view, cards } = props;
  const [second, setSecond] = useState<string[]>([]);
  const pile = (n: 1 | 2) => cards.filter((c) => second.includes(c.instanceId!) === (n === 2));
  const move = (id: string) => setSecond((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <Modal title={props.title} onClose={() => {}} wide peek>
      <div className="choice-source">
        <Card view={view} card={props.source} size="small" />
        <p className="hint">{props.hint}. Clique une carte pour la passer dans l'autre tas.</p>
      </div>
      <div className="piles">
        {([1, 2] as const).map((n) => (
          <div key={n} className="choice-pile">
            <h4>
              Tas {n} ({pile(n).length})
            </h4>
            <div className="zone-grid">
              {pile(n).map((c) => (
                <Card key={c.instanceId} view={view} card={c} size="medium" onSelect={() => move(c.instanceId!)} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="row">
        <button className="primary" onClick={() => props.onConfirm(pile(1).map((c) => c.instanceId!))}>
          Valider le partage
        </button>
      </div>
    </Modal>
  );
}

/** Choix d'un des deux tas : les cartes de chaque tas sont visibles, un clic sur le tas répond. */
function PilesPickChoice(props: { view: GameView; title: string; hint: string; choice: NonNullable<VisibleCardView["cardChoice"]>; cards: Map<string, VisibleCardView>; source: VisibleCardView; onPick: (index: number) => void }) {
  const { view } = props;
  return (
    <Modal title={props.title} onClose={() => {}} wide peek>
      <div className="choice-source">
        <Card view={view} card={props.source} size="small" />
        <p className="hint">{props.hint}. Clique sur le tas voulu.</p>
      </div>
      <div className="piles">
        {(props.choice.piles ?? []).map((ids, i) => (
          <button key={i} className="choice-pile pick" onClick={() => props.onPick(i)}>
            <h4>
              Tas {i + 1} ({ids.length})
            </h4>
            <div className="zone-grid">
              {ids
                .map((id) => props.cards.get(id))
                .filter((c): c is VisibleCardView => Boolean(c))
                .map((c) => (
                  <Card key={c.instanceId} view={view} card={c} size="medium" />
                ))}
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** Carte d'un donjon (309) : ses salles, la salle du marqueur d'aventure et, au choix, les salles atteignables. */
function DungeonMap(props: { name: string; here?: string; selectable?: string[]; selected?: string | null; onSelect?: (room: string) => void }) {
  const rooms = dungeonRooms(props.name);
  return (
    <div className="dungeon-map">
      {rooms.map((r) => {
        const next = props.selectable?.includes(r.name);
        return (
          <button
            key={r.name}
            disabled={!next}
            className={`dungeon-room ${props.here === r.name ? "here" : ""} ${next ? "next" : ""} ${props.selected === r.name ? "on" : ""}`}
            onClick={() => next && props.onSelect?.(r.name)}
          >
            <strong>{r.name}</strong>
            {props.here === r.name && " (marqueur ici)"}
            <small>{r.effect}</small>
            {r.leadsTo.length > 0 && <small>Mène à : {r.leadsTo.join(", ")}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** Pastille de donjon d'un joueur ; un clic ouvre la carte du donjon (salles et salle courante). */
export function DungeonBadge(props: { player: PlayerView }) {
  const p = props.player;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="badge link"
        onClick={() => setOpen(true)}
        title={`${p.dungeon ? `Donjon : ${p.dungeon.name}, salle « ${p.dungeon.room} »` : "Aucun donjon en cours"}${p.completedDungeons?.length ? ` ; terminés : ${p.completedDungeons.join(", ")}` : ""}. Clique pour voir la carte.`}
      >
        donjon{p.dungeon ? ` : ${p.dungeon.room}` : ""}{p.completedDungeons?.length ? ` (${p.completedDungeons.length} terminé${p.completedDungeons.length > 1 ? "s" : ""})` : ""}
      </button>
      {open && (
        <Modal title={p.dungeon ? `${p.name} : ${p.dungeon.name}` : `Donjons ${de(p.name)}`} onClose={() => setOpen(false)}>
          {p.dungeon ? <DungeonMap name={p.dungeon.name} here={p.dungeon.room} /> : <p className="hint">Aucun donjon en cours.</p>}
          {p.completedDungeons?.length ? <p className="hint">Terminés : {p.completedDungeons.join(", ")}.</p> : null}
        </Modal>
      )}
    </>
  );
}

/** S'aventurer (701.49) : choix du donjon (ses salles) ou de la salle suivante (sur la carte du donjon). */
function VentureChoice(props: { view: GameView; title: string; hint: string; choice: NonNullable<VisibleCardView["cardChoice"]>; source: VisibleCardView; playerId: string; onPick: (optionId: string) => void }) {
  const { choice } = props;
  const word = (id: string) => id.slice("choix:".length);
  const current = props.view.players[props.playerId]?.dungeon;
  const [picked, setPicked] = useState<string | null>(null);
  const rooms = Boolean(current) && choice.options.every((o) => dungeonRooms(current!.name).some((r) => r.name === word(o)));
  return (
    <Modal title={props.title} onClose={() => {}} wide peek>
      <div className="choice-source">
        <Card view={props.view} card={props.source} size="small" />
        <p className="hint">{props.hint}</p>
      </div>
      {rooms ? (
        <DungeonMap name={current!.name} here={current!.room} selectable={choice.options.map(word)} selected={picked} onSelect={setPicked} />
      ) : (
        <div className="piles">
          {choice.options.map((o) => (
            <button key={o} className={`pile pick ${picked === word(o) ? "on" : ""}`} onClick={() => setPicked(word(o))}>
              <h4>{word(o)}</h4>
              <DungeonMap name={word(o)} />
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <button className="primary" disabled={!picked} onClick={() => picked && props.onPick(`choix:${picked}`)}>
          {picked ? `S'aventurer : ${picked}` : "Choisis une option"}
        </button>
      </div>
    </Modal>
  );
}

/** Vote (701.38) : le décompte des votes déjà exprimés est public. On vote pour un mot, un joueur ou un objet (permanent, carte du cimetière). */
function VoteChoice(props: { view: GameView; title: string; hint: string; choice: NonNullable<VisibleCardView["cardChoice"]>; source: VisibleCardView; onVote: (optionId: string) => void }) {
  const { view, choice } = props;
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [choice.index]);
  const votes = choice.votes ?? [];
  const cards = visibleCards(view);
  const mots = choice.options.filter((o) => o.startsWith("choix:"));
  const objets = choice.options.map((o) => cards.get(o)).filter((c): c is VisibleCardView => Boolean(c));
  const word = (id: string) => id.slice("choix:".length);
  const pour = (option: string) => votes.filter((v) => v.option === option);
  return (
    <Modal title={props.title} onClose={() => {}} wide={objets.length > 0} peek>
      <div className="choice-source">
        <Card view={view} card={props.source} size="small" />
        <p className="hint">{props.hint}</p>
      </div>
      {objets.length > 0 && (
        <div className="zone-grid">
          {objets.map((c) => (
            <div key={c.instanceId}>
              <Card view={view} card={c} size="medium" selected={picked === c.instanceId} onSelect={() => setPicked(c.instanceId!)} />
              <small>
                <strong>{pour(c.instanceId!).length}</strong> {pour(c.instanceId!).map((v) => v.name).join(", ")}
              </small>
            </div>
          ))}
        </div>
      )}
      <div className="vote-tally">
        {mots.map((o) => (
          <div key={o}>
            <strong>{pour(word(o)).length}</strong> {word(o)}
            <small> {pour(word(o)).map((v) => v.name).join(", ")}</small>
          </div>
        ))}
      </div>
      <div className="row">
        {objets.length > 0 && (
          <button className="primary" disabled={!picked} onClick={() => picked && props.onVote(picked)}>
            {picked ? "Voter pour cette carte" : "Choisis une carte"}
          </button>
        )}
        {mots.map((o) => (
          <button key={o} className="primary" onClick={() => props.onVote(o)}>
            Voter « {word(o)} »
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** Pendant le choix des cibles, une cible dans un cimetière se choisit dans la fenêtre de choix. */
export function GraveyardTargetPicker(props: { view: GameView }) {
  const { view } = props;
  const { targeting } = useUi();
  const spec = targeting?.specs[targeting.index];
  if (!targeting || (!spec?.graveyard && !spec?.suspended && !spec?.exiledOfEvent && !spec?.exiledWithSource && !spec?.exiledOfOpponent)) return null;
  // Une carte suspendue (en exil) se choisit aussi dans cette fenêtre, avec les permanents possibles ; Time Reaper : une carte en exil.
  const zones = spec.suspended ? ["graveyard", "exile", "battlefield"] : (spec.exiledOfEvent || spec.exiledWithSource || spec.exiledOfOpponent) ? ["exile"] : ["graveyard"];
  const index = targeting.index;
  // 115.3 : un objet déjà choisi pour un même mot « target » (ou un même coût) ne peut pas l'être de nouveau.
  const taken = new Set(spec.distinct ? choisiesPourMot(targeting.specs, targeting.index, targeting.chosen).map((t) => t.id) : []);
  const options = [...visibleCards(view).values()].filter((c) => zones.includes(c.zone) && !taken.has(c.instanceId!) && canTargetCard(view, spec, c, targeting.sourceId));
  // Plusieurs emplacements identiques (« up to six target cards », six cartes à exiler) : un seul passage, un seul Valider.
  const group = targetGroup(targeting.specs, index);
  const max = group?.count ?? 1;
  const min = Math.min(group ? group.min : apresSaut(targeting.specs, index) !== null ? 0 : 1, max);
  const what = spec.choice ? spec.label : `cible : ${spec.label}`;
  const total = targeting.specs.length;
  const where = total > 1 && max < total ? ` (${index + 1}${max > 1 ? `–${index + max}` : ""}/${total})` : "";
  const hint =
    options.length === 0
      ? `Aucune ${spec.label} : impossible de ${spec.choice ? "choisir" : "cibler"}.`
      : max > 1
        ? `Choisis ${min === max ? max : min === 0 ? `jusqu'à ${max}` : `de ${min} à ${max}`} ${spec.choice ? `× ${spec.label}` : `cibles différentes (${spec.label})`}${where}. Clique pour sélectionner ou désélectionner, puis valide.`
        : `Choisis une ${what}${where}.`;
  return (
    <CardPicker
      view={view}
      title={targeting.sourceName}
      hint={hint}
      options={options}
      min={min}
      max={max}
      onConfirm={(ids) => ui.pickTargets(ids.map((id) => ({ kind: "card" as const, id })), ids.length < max)}
      onCancel={() => ui.cancelTargeting()}
    />
  );
}
