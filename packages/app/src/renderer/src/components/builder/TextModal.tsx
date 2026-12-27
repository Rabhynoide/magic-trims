import { texteErreur } from "../../erreurs";
import { useState } from "react";
import {
  builderText,
  deckSourceOf,
  diffDecks,
  isDiffEmpty,
  maybeLine,
  openBuilder,
  SITE_LABEL,
  toResolvedDeck,
  withMaybe,
  type BuilderDeck,
  type DeckDiff,
  type DeckTextFormat,
} from "@magic-trims/core";
import { session } from "../../session";
import { Modal } from "../Modal";

/** Cherche les cartes d'une liste (ou d'un lien) et en fait un deck d'éditeur, réserve et catégories comprises. */
export async function readDeckText(name: string, text: string): Promise<{ deck: BuilderDeck; warnings: string[] }> {
  const api = window.magic;
  if (!api) throw new Error("la lecture d'une liste n'est possible que dans l'appli.");
  const r = await api.importDeck(text);
  const opened = openBuilder(name || r.name || "", r.deck, r.text ?? text);
  const deck = opened.maybe.length > 0 ? withMaybe(opened.deck, opened.maybe, await api.resolveCards(opened.maybe.map(maybeLine))) : opened.deck;
  const warnings = [
    ...r.unresolved.map((e) => `Introuvable : ${e.name} (ligne ${e.line})`),
    ...r.parseErrors.map((e) => `Ligne ${e.line} illisible : « ${e.text.trim()} »`),
  ];
  return { deck, warnings };
}

export function DiffList(props: { diff: DeckDiff }) {
  const { diff } = props;
  if (isDiffEmpty(diff)) return <div className="issue issue-ok">Mêmes cartes que le deck actuel.</div>;
  return (
    <div className="import-diff" data-testid="diff-sync">
      <strong>Changements :</strong>
      <ul>
        {diff.added.map((c) => (
          <li key={`a${c.name}`}>+ {c.quantity} {c.name}</li>
        ))}
        {diff.removed.map((c) => (
          <li key={`r${c.name}`}>− {c.quantity} {c.name}</li>
        ))}
        {diff.changed.map((c) => (
          <li key={`c${c.name}`}>
            {c.name} : {c.from} → {c.to}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Modifier le deck comme un texte : coller une liste, corriger en masse, ou relire le deck sur son site. */
export function TextModal(props: { deck: BuilderDeck; sourceUrl?: string | undefined; onClose: () => void; onApply: (deck: BuilderDeck, fromSite: boolean) => void }) {
  const [text, setText] = useState(() => builderText(props.deck));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ deck: BuilderDeck; warnings: string[]; fromSite: boolean } | null>(null);
  const source = props.sourceUrl ? deckSourceOf(props.sourceUrl) : null;

  const check = async (input: string, fromSite: boolean) => {
    setBusy(true);
    try {
      const r = await readDeckText(props.deck.name, input);
      // Le site ne connaît pas les notes prises ici.
      setResult({ ...r, deck: fromSite ? { ...r.deck, notes: props.deck.notes } : r.deck, fromSite });
    } catch (err) {
      session.toast(`Lecture impossible : ${texteErreur(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Modifier la liste" onClose={props.onClose} wide>
      <p className="hint">
        Une carte par ligne. Tu peux coller ici l'export de Moxfield, d'Archidekt ou de deckstats (ou un lien Archidekt ou deckstats) : la liste collée remplace celle du deck.
        Les catégories s'écrivent entre crochets : <code>1 Sol Ring [Ramp]</code>. Rien ne change avant « Appliquer », et tu peux annuler ensuite.
      </p>
      <textarea
        className="deck-text"
        data-testid="liste-texte"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null);
        }}
        spellCheck={false}
      />
      <div className="row">
        <button className="primary" data-testid="verifier-liste" disabled={busy || !text.trim()} onClick={() => void check(text, false)}>
          {busy ? "Recherche des cartes…" : "Vérifier la liste"}
        </button>
        {source && (
          <button data-testid="synchroniser-deck" disabled={busy} title={`Relire le deck sur ${SITE_LABEL[source.site]} : ${source.url}`} onClick={() => void check(source.url, true)}>
            Synchroniser avec {SITE_LABEL[source.site]}
          </button>
        )}
      </div>
      {result && (
        <div className="import-result">
          {result.warnings.map((w) => (
            <div key={w} className="issue issue-warning">
              {w}
            </div>
          ))}
          <DiffList diff={diffDecks(toResolvedDeck(props.deck), toResolvedDeck(result.deck))} />
          <button className="primary" data-testid="appliquer-liste" onClick={() => props.onApply(result.deck, result.fromSite)}>
            Appliquer
          </button>
        </div>
      )}
    </Modal>
  );
}

const FORMATS: { id: DeckTextFormat; label: string }[] = [
  { id: "edition", label: "Avec les éditions (Moxfield, Archidekt)" },
  { id: "complet", label: "Avec mes catégories et mes notes (Archidekt)" },
  { id: "simple", label: "Noms seulement (tous les sites)" },
];

/** Exporter le deck en texte. */
export function ExportModal(props: { deck: BuilderDeck; onClose: () => void; onCopy: () => void }) {
  const [format, setFormat] = useState<DeckTextFormat>("edition");
  const [withMaybeCards, setWithMaybeCards] = useState(true);
  const text = builderText(withMaybeCards ? props.deck : { ...props.deck, unresolved: [], entries: props.deck.entries.filter((e) => e.zone !== "maybe") }, format);
  return (
    <Modal title="Exporter le deck" onClose={props.onClose} wide>
      <div className="row">
        <select value={format} data-testid="format-export" onChange={(e) => setFormat(e.target.value as DeckTextFormat)}>
          {FORMATS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={withMaybeCards} onChange={(e) => setWithMaybeCards(e.target.checked)} /> Avec la réserve
        </label>
        <button
          className="primary"
          data-testid="copier-export"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => session.toast("Liste copiée.", "info"),
              () => session.toast("Copie impossible : sélectionne le texte et copie-le."),
            )
          }
        >
          Copier le texte
        </button>
        <button data-testid="dupliquer-deck" title="Ajoute une copie de ce deck à « Mes decks »" onClick={props.onCopy}>
          Dupliquer le deck
        </button>
      </div>
      <textarea className="deck-text" readOnly value={text} data-testid="texte-export" spellCheck={false} />
    </Modal>
  );
}
