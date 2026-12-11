/** URL des images de fond de table, par identifiant (`assets/fonds/<id>.webp`, 1920 × 1088). */
const FILES = import.meta.glob<string>("./assets/fonds/*.webp", { eager: true, query: "?url", import: "default" });

export const TABLE_BG_IMAGES: Record<string, string> = Object.fromEntries(
  Object.entries(FILES).map(([path, url]) => [path.replace(/^.*\/([^/]+)\.webp$/, "$1"), url]),
);
