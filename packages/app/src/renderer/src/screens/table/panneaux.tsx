import { de } from "../../francais";
import { useEffect, useState } from "react";
import { modesMax, parseSpellEffects, stackTrigger, counterLabel, type GameView, type VisibleCardView, type Zone } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { Fenetre, Question, RANG, useVoirTable } from "./dock";
import { ManaText } from "../../components/ManaText";
import { cardName, abilityText, abilitySourceName, localizeLogMessage } from "../../cards";
import { storage } from "../../storage";
import { bilanDuChoix, choixInitiaux, sourcesChoisies } from "../../choix-mana";
import { ui, useUi, type ManaPickOption } from "../../ui-store";
import { act, findCard } from "./utils";

/**
 * Regard (« Scry 2 ») : je range les cartes du dessus de ma bibliothèque,
 * au-dessus (dans l'ordre choisi) ou au-dessous ; les autres voient que j'y réfléchis.
 * Un clic sur une carte la change de côté ; l'ordre se règle dans la colonne de droite.
 */
export function ScryPanel(props: { view: GameView }) {
  const { view } = props;
  const scrying = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.scry && !c.scry.done));
  const mine = scrying?.controllerId === view.viewerId;
  const looked = mine ? view.players[view.viewerId]!.zones.library.slice(0, scrying!.scry!.count) : [];
  const ids = looked.map((c) => c.instanceId ?? "").join(",");
  const [top, setTop] = useState<string[]>([]);
  const [bottom, setBottom] = useState<string[]>([]);
  const voir = useVoirTable(ids);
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
      <Question calme titre={`${view.players[scrying.controllerId]?.name} regarde des cartes`}>
        <p>
          {view.players[scrying.controllerId]?.name} range les cartes de {scrying.scry!.surveil ? "sa surveillance" : "son regard"} (<strong>{name}</strong>).
        </p>
      </Question>
    );
  }
  const byId = new Map(looked.map((c) => [c.instanceId ?? "", c]));
  // Ponder : tout revient au-dessus, dans l'ordre choisi ; mélanger ensuite si on veut.
  const topOnly = !!scrying.scry!.topOnly;
  // Surveillance : les cartes écartées vont au cimetière au lieu du dessous.
  const surveil = !!scrying.scry!.surveil;
  // Thassa's Oracle : une carte au plus reste au-dessus, les autres vont dessous dans un ordre aléatoire.
  const keepOne = !!scrying.scry!.keepOne;
  const titre = topOnly ? `Dessus de la bibliothèque (${name})` : `${surveil ? "Surveillance" : "Regard"} ${scrying.scry!.count} (${name})`;
  const ailleurs = surveil ? "Au cimetière" : "Au-dessous";
  const move = (id: string, to: "top" | "bottom") => {
    setTop((t) => (to === "top" ? [...t.filter((x) => x !== id), id] : t.filter((x) => x !== id)));
    setBottom((b) => (to === "bottom" ? [...b.filter((x) => x !== id), id] : b.filter((x) => x !== id)));
  };
  const tas = (list: string[], where: "top" | "bottom") =>
    list.map((id) => {
      const card = byId.get(id);
      if (!card) return null;
      const bloquee = topOnly || (keepOne && where === "bottom" && top.length >= 1);
      return <Card key={id} view={view} card={card} size="medium" {...(bloquee ? {} : { onSelect: () => move(id, where === "top" ? "bottom" : "top") })} />;
    });
  const ordre = (list: string[], set: (l: string[]) => void, titreListe: string) =>
    list.length > 1 && (
      <>
        <p className="dock-sous-titre">{titreListe} (le plus haut en premier)</p>
        <ListeOrdre ids={list} nom={(id) => (byId.get(id) ? cardName(view, byId.get(id)!) : "?")} onChange={set} />
      </>
    );
  const valider = (shuffle: boolean) => void act({ type: "scry", cardId: scrying.instanceId!, top, bottom, ...(shuffle ? { shuffle: true } : {}) });
  return (
    <>
      <Fenetre titre={titre} cachee={voir.cachee}>
        <div className="tas-cote-a-cote">
          <div className="choice-pile">
            <h3>Au-dessus</h3>
            <div className="zone-grid">{top.length > 0 ? tas(top, "top") : <p className="hint">Aucune carte.</p>}</div>
          </div>
          {!topOnly && (
            <div className="choice-pile">
              <h3>{ailleurs}</h3>
              <div className="zone-grid">{bottom.length > 0 ? tas(bottom, "bottom") : <p className="hint">Aucune carte.</p>}</div>
            </div>
          )}
        </div>
      </Fenetre>
      <Question
        titre={titre}
        view={view}
        carte={scrying}
        pied={{
          rang: RANG.choix,
          ok: { label: "Valider", detail: topOnly ? undefined : `${top.length} au-dessus, ${bottom.length} ${surveil ? "au cimetière" : "au-dessous"}`, onClick: () => valider(false) },
          secondaire: voir.bouton,
        }}
        actions={scrying.scry!.mayShuffle && <button className="dock-option" onClick={() => valider(true)}>Valider et mélanger</button>}
      >
        <p>
          {topOnly
            ? "Remets les cartes au-dessus de ta bibliothèque dans l'ordre de ton choix."
            : `Clique sur une carte pour la passer ${surveil ? "au cimetière ou au-dessus" : "au-dessus ou au-dessous"} de ta bibliothèque.${keepOne ? " Une carte au plus reste au-dessus ; les autres iront au-dessous dans un ordre aléatoire." : ""}`}
        </p>
        {ordre(top, setTop, "Au-dessus")}
        {!topOnly && !keepOne && ordre(bottom, setBottom, ailleurs)}
      </Question>
    </>
  );
}

/** Une liste à ranger dans la colonne de droite : glisser une ligne ou utiliser les flèches. */
export function ListeOrdre(props: { ids: string[]; nom: (id: string) => React.ReactNode; onChange: (ids: string[]) => void }) {
  const { ids } = props;
  const [dragged, setDragged] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= ids.length || from === to) return;
    const next = [...ids];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    props.onChange(next);
  };
  return (
    <ol className="trigger-order-list">
      {ids.map((id, i) => (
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
          <span className="trigger-order-text">{props.nom(id)}</span>
          <span className="trigger-order-fleches">
            <button type="button" aria-label="Monter" disabled={i === 0} onClick={() => move(i, i - 1)}>
              ▲
            </button>
            <button type="button" aria-label="Descendre" disabled={i === ids.length - 1} onClick={() => move(i, i + 1)}>
              ▼
            </button>
          </span>
        </li>
      ))}
    </ol>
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
  useEffect(() => setOrder(mine?.ids ?? []), [key]);
  const others = (view.triggerOrder ?? []).filter((o) => o.playerId !== view.viewerId);
  const banner = others.length > 0 && (
    <Question calme titre="Ordre des capacités">
      <p>{others.map((o) => view.players[o.playerId]?.name).join(", ")} choisit l'ordre de ses capacités déclenchées.</p>
    </Question>
  );
  if (!mine) return <>{banner}</>;
  const label = (id: string) => {
    const c = view.stack.find((x) => !x.hidden && x.instanceId === id) as VisibleCardView | undefined;
    return { name: c ? abilitySourceName(view, c) : "?", text: c ? abilityText(view, c) : "" };
  };
  return (
    <>
      {banner}
      <Question titre="Ordre de tes capacités" pied={{ rang: RANG.choix, ok: { label: "Valider l'ordre", onClick: () => void act({ type: "orderTriggers", ids: order }) } }}>
        <p>La première de la liste se résout en premier.</p>
        <ListeOrdre
          ids={order}
          onChange={setOrder}
          nom={(id) => (
            <>
              <strong>{label(id).name}</strong> : <ManaText text={label(id).text} />
            </>
          )}
        />
      </Question>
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

/** Au-delà de ce nombre d'options sans image, un champ de recherche apparaît. */
const LISTE_LONGUE = 15;

/** Règle 616.1 : plusieurs effets de remplacement s'appliquent au même événement : le joueur concerné choisit lequel passe en premier. */
export function ReplacementChoicePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.replacementChoice;
  const cle = pending ? `${pending.what}:${pending.options.map((o) => o.id).join(",")}` : "";
  const [picked, setPicked] = useState<string | null>(null);
  const [filtre, setFiltre] = useState("");
  const voir = useVoirTable(cle);
  useEffect(() => {
    setPicked(null);
    setFiltre("");
  }, [cle]);
  if (!pending) return null;
  if (pending.playerId !== view.viewerId) {
    return (
      <Question calme titre={`${view.players[pending.playerId]?.name} choisit`}>
        <p>
          {view.players[pending.playerId]?.name} {pending.kind === "choice" ? "décide" : "choisit l'ordre des effets de remplacement"} ({pending.what}).
        </p>
      </Question>
    );
  }
  // Les options qui désignent une carte s'affichent en image (langue du client) au centre ; les autres dans la colonne.
  const withCard = pending.options.filter((o) => o.card);
  // Une longue liste (« nomme une carte ») se filtre en tapant quelques lettres, en français ou en anglais.
  const sansCarte = pending.options.filter((o) => !o.card);
  const longue = sansCarte.length > LISTE_LONGUE;
  const cherche = filtre.trim().toLowerCase();
  const plain = sansCarte
    .map((o) => ({ ...o, affiche: longue ? localizeLogMessage(view, o.label) : o.label }))
    .filter((o) => !longue || !cherche || o.id === picked || `${o.affiche} ${o.label}`.toLowerCase().includes(cherche));
  const conseil = (id: string) => (id === pending.recommended ? " (conseillé)" : "");
  const choisie = pending.options.find((o) => o.id === picked);
  return (
    <>
      {withCard.length > 0 && (
        <Fenetre titre="Effets de remplacement" cachee={voir.cachee}>
          <div className="zone-grid" data-testid="replacement-cards">
            {withCard.map((o) => (
              <div key={o.id} className="scry-card">
                <Card view={view} card={o.card!} size="medium" selected={picked === o.id} onSelect={() => setPicked(o.id)} />
                <small>
                  {replacementLabel(view, o.card!, o.label)}
                  {conseil(o.id)}
                </small>
              </div>
            ))}
          </div>
        </Fenetre>
      )}
      <Question
        titre="Effets de remplacement"
        pied={{
          rang: RANG.choix,
          ok: {
            label: "Valider",
            detail: choisie ? undefined : "choisis un effet",
            disabled: !choisie,
            onClick: () => choisie && void act({ type: "chooseReplacement", optionId: choisie.id }),
          },
          ...(withCard.length > 0 ? { secondaire: voir.bouton } : {}),
        }}
      >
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
        {longue && <input type="search" data-testid="filtre-choix" value={filtre} onChange={(e) => setFiltre(e.target.value)} placeholder="Chercher un nom" aria-label="Chercher un nom" autoFocus />}
        {plain.map((o) => (
          <button key={o.id} className="dock-option" role="radio" aria-checked={picked === o.id} onClick={() => setPicked(o.id)}>
            {o.affiche}
            {conseil(o.id)}
          </button>
        ))}
      </Question>
    </>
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
      <Question calme titre={`${view.players[pending.playerId]?.name} choisit`}>
        <p>{view.players[pending.playerId]?.name} choisit les couleurs de son mana ({pending.sourceName}).</p>
      </Question>
    );
  }
  const choisir = (mana: string[]) => {
    void act({ type: "chooseMana", mana: mana as never });
    setPicked([]);
  };
  // Une seule couleur à choisir : le gros bouton se partage, un clic suffit.
  if (pending.count === 1 || pending.sameColor) {
    return (
      <Question
        titre={pending.sourceName}
        pied={{ rang: RANG.choix, partage: pending.allowed.map((m) => ({ label: <ManaText text={`{${m}}`} />, onClick: () => choisir(Array(pending.count).fill(m)) })) }}
      >
        <p>Quelle couleur de mana ?</p>
      </Question>
    );
  }
  const done = picked.length === pending.count;
  return (
    <Question
      titre={pending.sourceName}
      pied={{
        rang: RANG.choix,
        ok: { label: "Valider", detail: `${picked.length} sur ${pending.count}`, disabled: !done, onClick: () => choisir(picked) },
        annuler: { label: "Effacer", disabled: picked.length === 0, onClick: () => setPicked([]) },
      }}
    >
      <p>Choisis la couleur de chaque mana :</p>
      <div className="dock-pastilles">
        {pending.allowed.map((m) => (
          <button key={m} disabled={done} onClick={() => setPicked([...picked, m])}>
            <ManaText text={`{${m}}`} />
          </button>
        ))}
      </div>
      <p>
        Choisis : {picked.length > 0 ? <ManaText text={picked.map((m) => `{${m}}`).join("")} /> : "aucun"}
      </p>
    </Question>
  );
}

/** Règle 704.5j : je contrôle plusieurs légendes de même nom : je choisis celle que je garde. */
export function LegendRulePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.legendChoices ?? [];
  const mine = pending.find((c) => c.playerId === view.viewerId);
  const [picked, setPicked] = useState<string | null>(null);
  const cle = mine?.ids.join(",") ?? "";
  useEffect(() => setPicked(null), [cle]);
  if (!mine) {
    if (pending.length === 0) return null;
    return (
      <Question calme titre="Règle des légendes">
        <p>{[...new Set(pending.map((c) => view.players[c.playerId]?.name))].join(", ")} choisit quelle légende garder.</p>
      </Question>
    );
  }
  return (
    <Question titre="Règle des légendes" pied={{ rang: RANG.choix, ok: { label: "Garder", disabled: !picked, onClick: () => picked && void act({ type: "keepLegend", cardId: picked }) } }}>
      <p>
        Tu contrôles plusieurs exemplaires de <strong>{mine.name}</strong>. Choisis celui que tu gardes : les autres vont au cimetière.
      </p>
      {mine.ids.map((id, i) => {
        const card = findCard(view, id) as VisibleCardView | undefined;
        const counters = card && !card.hidden ? Object.entries(card.counters ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${counterLabel(k)}`).join(", ") : "";
        return (
          <button key={id} className="dock-option" role="radio" aria-checked={picked === id} onClick={() => setPicked(id)}>
            {i === 0 ? "Le plus ancien" : i === mine.ids.length - 1 ? "Le plus récent" : `Le n° ${i + 1}`}
            {counters ? ` (${counters})` : ""}
          </button>
        );
      })}
    </Question>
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
      <Question calme titre="Commandant">
        <p>{pending.map((c) => view.players[c.ownerId]?.name).join(", ")} choisit si son commandant va dans la zone de commandement.</p>
      </Question>
    );
  }
  const where: Record<string, string> = { graveyard: "au cimetière", exile: "en exil", hand: "en main", library: "dans ta bibliothèque" };
  const card = Object.values(view.players[mine.ownerId]!.zones).flat().find((c) => c.instanceId === mine.cardId);
  const visible = card && !card.hidden ? (card as VisibleCardView) : undefined;
  const name = visible ? cardName(view, visible) : "Ton commandant";
  const place = where[mine.zone] ?? "hors du jeu";
  return (
    <Question
      titre="Ton commandant"
      view={view}
      carte={visible}
      pied={{
        rang: RANG.choix,
        oui: { label: "Zone de commandement", onClick: () => void act({ type: "commanderZone", cardId: mine.cardId, accept: true }) },
        non: { label: `Le laisser ${place}`, onClick: () => void act({ type: "commanderZone", cardId: mine.cardId, accept: false }) },
      }}
    >
      <p>
        <strong>{name}</strong> est {place}. Le mettre dans la zone de commandement ?
      </p>
    </Question>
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
      <Question calme titre={`${view.players[choosing.controllerId]?.name} choisit`}>
        <p>
          {view.players[choosing.controllerId]?.name} choisit les modes de <strong>{name}</strong>.
        </p>
      </Question>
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
  const min = spec.countX ? max : spec.aucun ? 0 : Math.max(1, spec.min);
  const ok = picked.length >= min && picked.length <= max;
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : max === 1 ? [i] : p.length < max ? [...p, i] : p));
  // Planewide Celebration : le même mode peut être choisi plusieurs fois.
  const count = (i: number) => picked.filter((x) => x === i).length;
  const add = (i: number) => setPicked((p) => (p.length < max ? [...p, i] : p));
  const remove = (i: number) => setPicked((p) => (p.includes(i) ? [...p.slice(0, p.lastIndexOf(i)), ...p.slice(p.lastIndexOf(i) + 1)] : p));
  return (
    <Question
      titre={`Modes ${de(ability?.sourceName ?? name)}`}
      view={view}
      carte={choosing}
      pied={{ rang: RANG.choix, ok: { label: "Valider", detail: `${picked.length} sur ${max}`, disabled: !ok, onClick: () => void act({ type: "chooseModes", cardId: choosing.instanceId!, modes: picked }) } }}
    >
      <p>{min === max ? `Choisis ${min} mode${min > 1 ? "s" : ""}${spec.repeat ? " (le même mode peut être choisi plusieurs fois)" : ""}.` : `Choisis de ${min} à ${max} modes.`}{parJoueur.length > 0 ? " Chaque mode vise un joueur différent." : ""}</p>
      <div className="modes-list">
        {spec.list.map((mode, i) =>
          spec.repeat ? (
            <div key={i} className="mode-option">
              <span className="mode-compte">
                <button onClick={() => remove(i)} disabled={count(i) === 0} aria-label="Moins">−</button>
                <strong>{count(i)}</strong>
                <button onClick={() => add(i)} disabled={picked.length >= max} aria-label="Plus">+</button>
              </span>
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
    </Question>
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
    <Question
      titre={modes.title}
      pied={{
        rang: RANG.lancement,
        ok: { label: "Valider", detail: `${picked.length} sur ${modes.max}`, disabled: !ok, onClick: () => ui.closeModes([...picked].sort((a, b) => a - b)) },
        annuler: { label: "Annuler", onClick: () => ui.closeModes(null) },
      }}
    >
      <p>{min === modes.max ? `Choisis ${min} mode${min > 1 ? "s" : ""}${modes.repeat ? " (le même mode peut être choisi plusieurs fois)" : ""}.` : `Choisis de ${min} à ${modes.max} modes.`}</p>
      <div className="modes-list">
        {modes.labels.map((label, i) =>
          modes.repeat ? (
            <div key={i} className="mode-option">
              <span className="mode-compte">
                <button onClick={() => remove(i)} disabled={count(i) === 0} aria-label="Moins">−</button>
                <strong>{count(i)}</strong>
                <button onClick={() => add(i)} disabled={picked.length >= modes.max} aria-label="Plus">+</button>
              </span>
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
    </Question>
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

/** Règles 601.2g-h : le joueur choisit les sources de mana qu'il engage pour payer. Les sources prises s'entourent. */
export function ManaPickPrompt() {
  const { manaPick } = useUi();
  const [picked, setPicked] = useState<Record<string, number>>({});
  useEffect(() => {
    setPicked(manaPick ? choixInitiaux(manaPick) : {});
  }, [manaPick]);
  const prises = manaPick ? Object.keys(picked).join(",") : "";
  useEffect(() => {
    ui.setManaSel(prises ? prises.split(",") : []);
  }, [prises]);
  if (!manaPick) return null;
  const toggle = (cardId: string, choice: number) =>
    setPicked((p) => {
      const next = { ...p };
      if (next[cardId] === choice) delete next[cardId];
      else next[cardId] = choice;
      return next;
    });
  const { produced, aPayer } = bilanDuChoix(manaPick, picked);
  const net = produced.length - aPayer;
  const confirm = () => ui.closeManaPick(sourcesChoisies(manaPick, picked));
  // Les sources identiques à une seule possibilité (trois Forêts) se comptent sur une ligne.
  const groupes = new Map<string, typeof manaPick.sources>();
  for (const source of manaPick.sources) {
    const cle = source.options.length === 1 ? `${source.name}|${source.options[0]!.cout ?? ""}|${source.options[0]!.mana.join("")}` : source.cardId;
    groupes.set(cle, [...(groupes.get(cle) ?? []), source]);
  }
  const mana = (o: string[]) => <ManaText text={o.map((m) => `{${m}}`).join("")} />;
  const option = (o: ManaPickOption) => (
    <>
      {o.cout && (
        <>
          <ManaText text={o.cout} /> →{" "}
        </>
      )}
      {mana(o.mana)}
    </>
  );
  return (
    <Question
      titre={manaPick.title}
      pied={{
        rang: RANG.lancement,
        ok: { label: "Payer", detail: net > 0 ? `${net} mana choisi${net > 1 ? "s" : ""}` : "rien de choisi", onClick: confirm },
        secondaire: { label: "Automatique", onClick: () => ui.closeManaPick([]) },
        annuler: { label: "Annuler", onClick: () => ui.closeManaPick(null) },
      }}
    >
      <p title="Les réductions et taxes éventuelles sont appliquées par le moteur ; le mana en trop reste dans ta réserve.">
        Coût : <ManaText text={manaPick.cost || "{0}"} />. Choisis ce que tu engages.
      </p>
      {[...groupes.entries()].map(([cle, sources]) => {
        const source = sources[0]!;
        const pris = sources.filter((s) => picked[s.cardId] !== undefined);
        return source.options.length === 1 ? (
          <div key={cle} className="dock-ligne">
            <span>
              {source.name} {option(source.options[0]!)}
            </span>
            <Compteur
              nom={source.name}
              valeur={pris.length}
              max={sources.length}
              onMoins={() => toggle(pris[pris.length - 1]!.cardId, 0)}
              onPlus={() => toggle(sources.find((s) => picked[s.cardId] === undefined)!.cardId, 0)}
            />
          </div>
        ) : (
          <div key={cle} className="dock-ligne">
            <span>{source.name}</span>
            <span className="dock-pastilles">
              {source.options.map((o, i) => (
                <button key={i} className={picked[source.cardId] === i ? "pris" : ""} aria-pressed={picked[source.cardId] === i} onClick={() => toggle(source.cardId, i)}>
                  {option(o)}
                </button>
              ))}
            </span>
          </div>
        );
      })}
      <p>
        Mana choisi : {produced.length > 0 ? mana(produced) : "aucun"}
        {aPayer > 0 ? `, dont ${aPayer} pour activer ce qui coûte du mana` : ""}
      </p>
    </Question>
  );
}

/** « − n + » d'une ligne de la colonne de droite. */
export function Compteur(props: { nom: string; valeur: number; max?: number; onMoins: () => void; onPlus: () => void }) {
  return (
    <span className="dock-compteur">
      <button type="button" aria-label={`Moins (${props.nom})`} disabled={props.valeur <= 0} onClick={props.onMoins}>
        −
      </button>
      <strong>{props.valeur}</strong>
      <button type="button" aria-label={`Plus (${props.nom})`} disabled={props.max !== undefined && props.valeur >= props.max} onClick={props.onPlus}>
        +
      </button>
    </span>
  );
}
