import { useState, useSyncExternalStore } from "react";
import { CARD_LANGUAGES, type ResolvedDeck } from "@magic-trims/core";
import { localizer } from "../localization";
import { session } from "../session";

/** Choix de la langue des cartes, propre à ce joueur. */
export function CardLanguageSelect(props: { label?: string; grille?: boolean }) {
  const lang = useSyncExternalStore(localizer.subscribe, () => localizer.lang);
  if (props.grille)
    return (
      <label className="gear-row" title="Les cartes jamais imprimées dans cette langue restent en anglais.">
        <span className="gear-label">{props.label ?? "Cartes"}</span>
        <span className="gear-control">
          <select value={lang} onChange={(e) => localizer.setLang(e.target.value)}>
            {CARD_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </span>
      </label>
    );
  return (
    <label className="inline card-lang" title="Les cartes jamais imprimées dans cette langue restent en anglais.">
      {props.label ?? "Cartes"}
      <select value={lang} onChange={(e) => localizer.setLang(e.target.value)}>
        {CARD_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Cherche à l'avance les traductions des cartes de mes decks (gardées sur ce PC, utiles hors ligne et en partie). */
export function DeckTranslationsButton(props: { decks: ResolvedDeck[] }) {
  const lang = useSyncExternalStore(localizer.subscribe, () => localizer.lang);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const english = lang === "en";
  const run = async () => {
    setProgress({ done: 0, total: 0 });
    try {
      const r = await localizer.cacheDecks(props.decks, (done, total) => setProgress({ done, total }));
      const parts = [`${r.translated} carte${r.translated > 1 ? "s" : ""} traduite${r.translated > 1 ? "s" : ""}`];
      if (r.english > 0) parts.push(`${r.english} sans version dans cette langue (restent en anglais)`);
      let text = `Traductions gardées sur ce PC : ${parts.join(", ")}.`;
      if (r.missing > 0) text += ` ${r.missing} carte${r.missing > 1 ? "s" : ""} sans réponse de Scryfall : réessaie plus tard.`;
      session.toast(text, r.missing > 0 ? "error" : "info");
    } finally {
      setProgress(null);
    }
  };
  return (
    <button
      data-testid="traduire-decks"
      disabled={english || progress !== null || props.decks.length === 0 || !window.magic}
      title={
        english
          ? "Choisis d'abord une autre langue des cartes."
          : "Cherche maintenant la traduction de toutes les cartes de tes decks, pour qu'elles s'affichent tout de suite en partie."
      }
      onClick={() => void run()}
    >
      {progress ? `Traductions… ${progress.done} / ${progress.total || "?"}` : "Traduire mes decks à l'avance"}
    </button>
  );
}
