import { useState } from "react";
import { deckSourceOf, diffDecks, isDiffEmpty, SITE_LABEL } from "@magic-trims/core";
import { Modal } from "../components/Modal";
import { session } from "../session";
import { storage, type SavedDeck } from "../storage";
import type { DeckImportResult } from "../../../shared/api";

const PLACEHOLDER = `Commander
1 Atraxa, Praetors' Voice

Deck
1 Sol Ring
1 Command Tower
…`;

/** Importer un deck (Moxfield, deckstats, Archidekt…) : coller la liste ou un lien, vérifier, enregistrer. */
export function DeckImport(props: { onClose: () => void; onSaved: (deck: SavedDeck) => void; initial?: SavedDeck }) {
  const [text, setText] = useState(props.initial?.text ?? "");
  const [name, setName] = useState(props.initial?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeckImportResult | null>(null);

  const run = async (override?: string) => {
    const input = override ?? text;
    if (override !== undefined) setText(override);
    const api = window.magic;
    if (!api) return session.toast("L'import de deck n'est possible que dans l'appli Windows.");
    setBusy(true);
    try {
      const r = await api.importDeck(input);
      setResult(r);
      if (!name && r.name) setName(r.name);
      else if (!name && r.deck.commanders[0]) setName(r.deck.commanders.map((c) => c.name).join(" & "));
    } catch (err) {
      session.toast(`Import impossible : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!result) return;
    const deck: SavedDeck = {
      id: props.initial?.id ?? crypto.randomUUID(),
      name: name.trim() || "Deck sans nom",
      text,
      deck: result.deck,
      importedAt: Date.now(),
      ...(result.sourceUrl ? { sourceUrl: result.sourceUrl } : {}),
    };
    const others = storage.getDecks().filter((d) => d.id !== deck.id);
    storage.setDecks([...others, deck]);
    props.onSaved(deck);
  };

  const source = props.initial?.sourceUrl ? deckSourceOf(props.initial.sourceUrl) : null;
  // Différences avec le deck enregistré, quand on vient de resynchroniser avec le site.
  const diff = result && props.initial && result.sourceUrl ? diffDecks(props.initial.deck, result.deck) : null;
  const count = result ? result.deck.commanders.length + result.deck.cards.reduce((n, c) => n + c.quantity, 0) : 0;

  return (
    <Modal title="Importer un deck" onClose={props.onClose} wide>
      <p className="hint">
        <strong>Moxfield</strong> : ouvre ton deck puis <strong>Export</strong> → <strong>Copy for Moxfield</strong>.{" "}
        <strong>Archidekt</strong> et <strong>deckstats.net</strong> : colle simplement le lien du deck (public) : il sera gardé et tu pourras le resynchroniser depuis « Modifier ». Moxfield : colle l'export (pas de lecture automatique). Sinon, colle la liste ici.
        Le commandant doit être dans une section « Commander » (ou marqué « # !Commander » sur deckstats, ou dans la
        catégorie « Commander » sur Archidekt).
      </p>
      <textarea
        className="deck-text"
        value={text}
        placeholder={PLACEHOLDER}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null);
        }}
        spellCheck={false}
      />
      <div className="row">
        <button className="primary" disabled={busy || !text.trim()} onClick={() => void run()}>
          {busy ? "Recherche des cartes sur Scryfall…" : "Vérifier le deck"}
        </button>
        {source && (
          <button
            data-testid="synchroniser-deck"
            disabled={busy}
            title={`Relire le deck sur ${SITE_LABEL[source.site]} : ${source.url}`}
            onClick={() => void run(source.url)}
          >
            Synchroniser avec {SITE_LABEL[source.site]}
          </button>
        )}
      </div>
      {result?.sourceUrl && (
        <p className="hint">Lien gardé : le deck pourra être resynchronisé depuis « Modifier ».</p>
      )}
      {diff && (
        <div className="import-diff" data-testid="diff-sync">
          {isDiffEmpty(diff) ? (
            <div className="issue issue-ok">Le deck est identique à celui du site.</div>
          ) : (
            <>
              <strong>Changements depuis ta dernière synchronisation :</strong>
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
              <span className="hint">Clique sur « Enregistrer le deck » pour appliquer ces changements.</span>
            </>
          )}
        </div>
      )}

      {result && (
        <div className="import-result">
          <p>
            <strong>{count} cartes</strong>
            {result.deck.commanders.length > 0
              ? ` · commandant : ${result.deck.commanders.map((c) => c.name).join(" & ")}`
              : ""}
          </p>
          {result.unresolved.length > 0 && (
            <div className="issue issue-error">
              Introuvables sur Scryfall : {result.unresolved.map((e) => `${e.name} (ligne ${e.line})`).join(", ")}
            </div>
          )}
          {result.parseErrors.length > 0 && (
            <div className="issue issue-warning">
              Lignes ignorées : {result.parseErrors.map((e) => `ligne ${e.line} « ${e.text.trim()} »`).join(", ")}
            </div>
          )}
          {result.issues.map((i) => (
            <div key={i.message} className={`issue issue-${i.level}`}>
              {i.message}
            </div>
          ))}
          {result.issues.length === 0 && result.unresolved.length === 0 && (
            <div className="issue issue-ok">Deck valide pour le Commander.</div>
          )}
          <label className="field">
            Nom du deck
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </label>
          <div className="row">
            <button className="primary" onClick={save} disabled={result.deck.commanders.length === 0}>
              Enregistrer le deck
            </button>
            {result.deck.commanders.length === 0 && (
              <span className="hint">Ajoute une section « Commander » à la liste pour pouvoir l'enregistrer.</span>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
