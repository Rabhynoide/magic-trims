import { useRef, useState } from "react";
import { defaultSleeve, SLEEVE_PRESETS, type ResolvedDeck } from "@magic-trims/core";
import {
  deckSleeve,
  identityLabel,
  imageToSleeve,
  setDeckSleeve,
  SLEEVE_IDENTITIES,
  SLEEVE_LABELS,
  sleeveCss,
} from "../sleeves";
import { session } from "../session";

/** Petit dos de carte (aperçu d'un sleeve). */
export function SleeveThumb(props: { sleeve: string | undefined | null; title?: string; testId?: string }) {
  const css = sleeveCss(props.sleeve);
  return (
    <span
      className="sleeve-thumb"
      data-testid={props.testId}
      data-sleeve={props.sleeve && !props.sleeve.startsWith("data:") ? props.sleeve : props.sleeve ? "image" : ""}
      title={props.title}
      style={css ? { background: css } : undefined}
    />
  );
}

/**
 * Choix du dos de carte d'un deck, dans le salon : par défaut celui de l'identité de couleur du commandant,
 * sinon une image fournie, un motif ou une image du joueur. Mémorisé par deck sur ce PC, envoyé aux autres.
 */
export function SleevePicker(props: { deckId: string; deck: ResolvedDeck; onChange: (sleeve: string | null) => void }) {
  const [choice, setChoice] = useState<string | null>(() => deckSleeve(props.deckId));
  const [shown, setShown] = useState(props.deckId);
  const file = useRef<HTMLInputElement>(null);
  // Changement de deck : relire le choix mémorisé pour ce deck.
  if (shown !== props.deckId) {
    setShown(props.deckId);
    setChoice(deckSleeve(props.deckId));
  }
  const auto = defaultSleeve(props.deck);
  const apply = (value: string | null) => {
    setChoice(value);
    setDeckSleeve(props.deckId, value);
    props.onChange(value);
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    const image = await imageToSleeve(f).catch(() => null);
    if (image) apply(image);
    else session.toast("Image illisible ou trop lourde : choisis un fichier PNG, JPEG ou WebP.");
  };
  const custom = choice?.startsWith("data:") ? choice : null;
  const value = choice === null ? "" : custom ? "perso" : choice;
  const autoLabel = identityLabel(auto.slice("couleurs-".length));
  return (
    <div className="sleeve-picker">
      <SleeveThumb sleeve={choice ?? auto} testId="apercu-sleeve" />
      <label className="field">
        Dos des cartes (sleeve)
        <select
          data-testid="choix-sleeve"
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "importer") file.current?.click();
            else if (v !== "perso") apply(v || null);
          }}
        >
          <option value="">Couleurs du commandant : {autoLabel}</option>
          <optgroup label="Par couleurs">
            {SLEEVE_IDENTITIES.map((id) => (
              <option key={id} value={`couleurs-${id}`}>
                {identityLabel(id)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Motifs">
            {SLEEVE_PRESETS.map((id) => (
              <option key={id} value={id}>
                {SLEEVE_LABELS[id]}
              </option>
            ))}
          </optgroup>
          {custom && <option value="perso">Mon image</option>}
          <option value="importer">Importer une image…</option>
        </select>
        <span className="hint">Vu par les autres joueurs sur ta bibliothèque et ta main. Mémorisé pour ce deck.</span>
      </label>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        data-testid="fichier-sleeve"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
