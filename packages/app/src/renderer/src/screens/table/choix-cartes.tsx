import { de } from "../../francais";
import { useEffect, useState, type ReactNode } from "react";
import { dungeonRooms, counterLabel, apresSaut, choisiesPourMot, targetGroup, type GameView, type PlayerView, type VisibleCardView } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { Modal } from "../../components/Modal";
import { Fenetre, Question, RANG, useVoirTable } from "./dock";
import { ListeOrdre } from "./panneaux";
import { abilitySourceName, cardName } from "../../cards";
import { ui, useUi } from "../../ui-store";
import { act, canTargetCard, visibleCards } from "./utils";

/**
 * Fenêtre de choix commune : des cartes cachées ou hors de la table
 * (bibliothèque, main révélée, cimetière) ; on clique pour choisir, puis on valide en bas à droite.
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
  const voir = useVoirTable(key);
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : max === 1 ? [id] : p.length < max ? [...p, id] : p));
  const ok = picked.length >= min && picked.length <= max;
  return (
    <>
      <Fenetre titre={props.title} cachee={voir.cachee} onClose={props.onCancel}>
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
      </Fenetre>
      <Question
        titre={props.title}
        view={view}
        carte={props.sourceCard}
        testid="choix-cartes"
        pied={{
          rang: RANG.invite,
          ok: {
            label: max === 0 ? "Continuer" : picked.length === 0 && min === 0 ? "Ne rien prendre" : "Valider",
            detail: max > 1 ? `${picked.length} sur ${max}` : undefined,
            disabled: !ok,
            onClick: () => props.onConfirm(picked),
          },
          secondaire: voir.bouton,
          ...(props.onCancel ? { annuler: { label: "Annuler", onClick: props.onCancel } } : {}),
        }}
      >
        <p>{props.hint}</p>
        {(props.players ?? []).map((p) => (
          <button key={p.id} className="dock-option" aria-pressed={picked.includes(p.id)} onClick={() => toggle(p.id)}>
            {p.label}
          </button>
        ))}
      </Question>
    </>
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
    const vote = choice.kind === "vote";
    return (
      <Question calme titre={`${view.players[chooser]?.name} ${vote ? "vote" : "choisit"}`}>
        <p>
          {view.players[chooser]?.name} {vote ? "vote pour" : "choisit une carte pour"} <strong>{name}</strong>.
        </p>
        {vote && !waiting.secretVotes && <Decompte view={view} choice={choice} />}
      </Question>
    );
  }
  // Oui / non : choisir l'unique option répond « oui » (Ad Nauseam : l'option est le sort lui-même, « répéter ? » ; explorer, affrontement : la carte révélée).
  if (choice.confirm) {
    const repeat = choice.options[0] === waiting.instanceId;
    return (
      <Question
        titre={name}
        view={view}
        carte={waiting}
        pied={{
          rang: RANG.choix,
          oui: { label: repeat ? "Répéter" : "Oui", onClick: () => void act({ type: "chooseCards", cardId: waiting.instanceId!, cardIds: choice.options.slice(0, 1) }) },
          non: { label: repeat ? "Arrêter" : "Non", onClick: () => void act({ type: "chooseCards", cardId: waiting.instanceId!, cardIds: [] }) },
        }}
      >
        <p>{choice.label}</p>
      </Question>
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
    <Question
      titre={props.title}
      view={view}
      carte={props.source}
      pied={{
        rang: RANG.choix,
        ok: { label: "Valider", detail: `${picked.length} sur ${min === max ? max : `${min}–${max}`}`, disabled: !ok, onClick: () => props.onConfirm(picked) },
        secondaire: { label: "Voir la liste", onClick: () => setAsList(true) },
      }}
    >
      <p>{props.hint}. Clique sur les cartes entourées.</p>
    </Question>
  );
}

/** 401.4 : des cartes vont ensemble au même endroit de la bibliothèque : je les range, de la plus haute (à gauche) à la plus basse. */
function OrderChoice(props: { view: GameView; title: string; hint: string; cards: VisibleCardView[]; source: VisibleCardView; onConfirm: (ids: string[]) => void }) {
  const { view, cards } = props;
  const [order, setOrder] = useState<string[]>(() => cards.map((c) => c.instanceId!));
  const byId = new Map(cards.map((c) => [c.instanceId!, c]));
  const voir = useVoirTable(order.length.toString());
  return (
    <>
      <Fenetre titre={props.title} cachee={voir.cachee}>
        <div className="zone-grid">
          {order.map((id, i) => {
            const card = byId.get(id);
            if (!card) return null;
            return (
              <div key={id} className="scry-card">
                <Card view={view} card={card} size="medium" />
                <small>{i + 1}</small>
              </div>
            );
          })}
        </div>
      </Fenetre>
      <Question titre={props.title} view={view} carte={props.source} pied={{ rang: RANG.choix, ok: { label: "Valider l'ordre", onClick: () => props.onConfirm(order) }, secondaire: voir.bouton }}>
        <p>{props.hint}.</p>
        <ListeOrdre ids={order} onChange={setOrder} nom={(id) => (byId.get(id) ? cardName(view, byId.get(id)!) : "?")} />
      </Question>
    </>
  );
}

/** Deux tas (Fact or Fiction) : on répartit les cartes révélées entre deux colonnes. */
function PilesSplitChoice(props: { view: GameView; title: string; hint: string; cards: VisibleCardView[]; source: VisibleCardView; onConfirm: (ids: string[]) => void }) {
  const { view, cards } = props;
  const [second, setSecond] = useState<string[]>([]);
  const pile = (n: 1 | 2) => cards.filter((c) => second.includes(c.instanceId!) === (n === 2));
  const move = (id: string) => setSecond((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const voir = useVoirTable(cards.length.toString());
  return (
    <>
      <Fenetre titre={props.title} cachee={voir.cachee}>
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
      </Fenetre>
      <Question
        titre={props.title}
        view={view}
        carte={props.source}
        pied={{ rang: RANG.choix, ok: { label: "Valider le partage", detail: `${pile(1).length} et ${pile(2).length}`, onClick: () => props.onConfirm(pile(1).map((c) => c.instanceId!)) }, secondaire: voir.bouton }}
      >
        <p>{props.hint}. Clique une carte pour la passer dans l'autre tas.</p>
      </Question>
    </>
  );
}

/** Choix d'un des deux tas : les cartes de chaque tas sont visibles, un clic sur le tas répond. */
function PilesPickChoice(props: { view: GameView; title: string; hint: string; choice: NonNullable<VisibleCardView["cardChoice"]>; cards: Map<string, VisibleCardView>; source: VisibleCardView; onPick: (index: number) => void }) {
  const { view } = props;
  const piles = props.choice.piles ?? [];
  const voir = useVoirTable(piles.map((p) => p.join(",")).join("|"));
  return (
    <>
      <Fenetre titre={props.title} cachee={voir.cachee}>
        <div className="piles">
          {piles.map((ids, i) => (
            <div key={i} className="choice-pile">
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
            </div>
          ))}
        </div>
      </Fenetre>
      <Question
        titre={props.title}
        view={view}
        carte={props.source}
        pied={{ rang: RANG.choix, partage: piles.map((ids, i) => ({ label: `Tas ${i + 1} (${ids.length})`, onClick: () => props.onPick(i) })), secondaire: voir.bouton }}
      >
        <p>{props.hint}. Quel tas ?</p>
      </Question>
    </>
  );
}

/** Visuels officiels des cartes de donjon (Scryfall n'en a pas en français : l'anglais sert de repli). */
const DONJONS: Record<string, string> = {
  "Lost Mine of Phandelver": "5/9/59b11ff8-f118-4978-87dd-509dc0c8c932.jpg?1783926340",
  "Dungeon of the Mad Mage": "6/f/6f509dbe-6ec7-4438-ab36-e20be46c9922.jpg?1789711206",
  "Tomb of Annihilation": "7/0/70b284bd-7a8f-4b60-8238-f746bdc5b236.jpg?1783926339",
  Undercity: "2/c/2c65185b-6cf0-451d-985e-56aa45d9a57d.jpg?1788840929",
};

/** L'image de la carte du donjon ; rien si elle ne se charge pas (hors ligne) : `secours` la remplace alors. */
function DungeonImage(props: { name: string; secours?: ReactNode }) {
  const [manque, setManque] = useState(false);
  const image = DONJONS[props.name];
  if (!image || manque) return <>{props.secours}</>;
  return <img className="dungeon-image" src={`https://cards.scryfall.io/normal/front/${image}`} alt={props.name} draggable={false} onError={() => setManque(true)} />;
}

/** Carte d'un donjon (309) : ses salles, la salle du marqueur d'aventure et, au choix, les salles atteignables. */
function DungeonMap(props: { name: string; here?: string; selectable?: string[]; selected?: string | null; onSelect?: (room: string) => void }) {
  const rooms = dungeonRooms(props.name);
  return (
    <div className="dungeon-map">
      {rooms.map((r) => {
        const next = props.selectable?.includes(r.name);
        // Sans choix de salle (aperçu d'un donjon), pas de bouton : un bouton désactivé avalerait le clic du donjon (#1153).
        const Salle = props.onSelect ? "button" : "div";
        return (
          <Salle
            key={r.name}
            {...(props.onSelect ? { disabled: !next, onClick: () => next && props.onSelect?.(r.name) } : {})}
            className={`dungeon-room ${props.here === r.name ? "here" : ""} ${next ? "next" : ""} ${props.selected === r.name ? "on" : ""}`}
          >
            <strong>{r.name}</strong>
            {props.here === r.name && " (marqueur ici)"}
            <small>{r.effect}</small>
            {r.leadsTo.length > 0 && <small>Mène à : {r.leadsTo.join(", ")}</small>}
          </Salle>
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
          {p.dungeon ? (
            <div className="dungeon-vue">
              <DungeonImage name={p.dungeon.name} />
              <DungeonMap name={p.dungeon.name} here={p.dungeon.room} />
            </div>
          ) : (
            <p className="hint">Aucun donjon en cours.</p>
          )}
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
  const voir = useVoirTable(choice.options.join(","));
  const rooms = Boolean(current) && choice.options.every((o) => dungeonRooms(current!.name).some((r) => r.name === word(o)));
  return (
    <>
      <Fenetre titre={props.title} cachee={voir.cachee}>
        {rooms ? (
          <div className="dungeon-vue">
            <DungeonImage name={current!.name} />
            <DungeonMap name={current!.name} here={current!.room} selectable={choice.options.map(word)} selected={picked} onSelect={setPicked} />
          </div>
        ) : (
          <div className="dungeon-vue">
            {choice.options.map((o) => (
              <button key={o} className={`dungeon-choix ${picked === word(o) ? "on" : ""}`} onClick={() => setPicked(word(o))}>
                <h4>{word(o)}</h4>
                <DungeonImage name={word(o)} secours={<DungeonMap name={word(o)} />} />
              </button>
            ))}
          </div>
        )}
      </Fenetre>
      <Question
        titre={props.title}
        view={props.view}
        carte={props.source}
        pied={{
          rang: RANG.choix,
          ok: { label: "S'aventurer", detail: picked ?? "choisis une option", disabled: !picked, onClick: () => picked && props.onPick(`choix:${picked}`) },
          secondaire: voir.bouton,
        }}
      >
        <p>{props.hint}</p>
      </Question>
    </>
  );
}

/** Décompte public des votes (701.38), pour le votant comme pour les autres : par mot, ou par carte votée. */
function Decompte(props: { view: GameView; choice: NonNullable<VisibleCardView["cardChoice"]> }) {
  const votes = props.choice.votes ?? [];
  const cards = visibleCards(props.view);
  const word = (id: string) => id.slice("choix:".length);
  // Les options « choix:… » comptent même à zéro ; une carte n'apparaît qu'une fois qu'elle a reçu un vote.
  const options = [...new Set([...props.choice.options.filter((o) => o.startsWith("choix:")).map(word), ...votes.map((v) => v.option)])];
  if (options.length === 0) return null;
  return (
    <div className="vote-tally">
      {options.map((o) => {
        const pour = votes.filter((v) => v.option === o);
        const carte = cards.get(o);
        return (
          <div key={o}>
            <strong>{pour.length}</strong> {carte ? cardName(props.view, carte) : o}
            <small> {pour.map((v) => v.name).join(", ")}</small>
          </div>
        );
      })}
    </div>
  );
}

/** Vote (701.38) : le décompte des votes déjà exprimés est public. On vote pour un mot, un joueur ou un objet (permanent, carte du cimetière). */
function VoteChoice(props: { view: GameView; title: string; hint: string; choice: NonNullable<VisibleCardView["cardChoice"]>; source: VisibleCardView; onVote: (optionId: string) => void }) {
  const { view, choice } = props;
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [choice.index]);
  const voir = useVoirTable(String(choice.index));
  const votes = choice.votes ?? [];
  const cards = visibleCards(view);
  const mots = choice.options.filter((o) => o.startsWith("choix:"));
  const objets = choice.options.map((o) => cards.get(o)).filter((c): c is VisibleCardView => Boolean(c));
  const word = (id: string) => id.slice("choix:".length);
  const pour = (option: string) => votes.filter((v) => v.option === option);
  const contenu = (
    <>
      <p>{props.hint}</p>
      <Decompte view={view} choice={choice} />
    </>
  );
  if (objets.length === 0) {
    return (
      <Question titre={props.title} view={view} carte={props.source} pied={{ rang: RANG.choix, partage: mots.map((o) => ({ label: `Voter « ${word(o)} »`, onClick: () => props.onVote(o) })) }}>
        {contenu}
      </Question>
    );
  }
  return (
    <>
      <Fenetre titre={props.title} cachee={voir.cachee}>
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
      </Fenetre>
      <Question
        titre={props.title}
        view={view}
        carte={props.source}
        pied={{
          rang: RANG.choix,
          ok: { label: "Voter", detail: picked ? undefined : "choisis une carte", disabled: !picked, onClick: () => picked && props.onVote(picked) },
          secondaire: voir.bouton,
        }}
      >
        {contenu}
        {mots.map((o) => (
          <button key={o} className="dock-option" onClick={() => props.onVote(o)}>
            Voter « {word(o)} »
          </button>
        ))}
      </Question>
    </>
  );
}

/** Pendant le choix des cibles, une cible dans un cimetière se choisit dans la fenêtre de choix. */
export function GraveyardTargetPicker(props: { view: GameView }) {
  const { view } = props;
  const { targeting } = useUi();
  const spec = targeting?.specs[targeting.index];
  if (!targeting || (!spec?.graveyard && !spec?.suspended && !spec?.exiledOfEvent && !spec?.exiledWithSource && !spec?.exiledOfOpponent && !spec?.exiledFaceUp)) return null;
  // Une carte suspendue (en exil) se choisit aussi dans cette fenêtre, avec les permanents possibles ; Time Reaper : une carte en exil.
  const zones = spec.suspended ? ["graveyard", "exile", "battlefield"] : (spec.exiledOfEvent || spec.exiledWithSource || spec.exiledOfOpponent || spec.exiledFaceUp) ? ["exile"] : ["graveyard"];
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
