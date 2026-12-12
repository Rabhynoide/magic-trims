declare module "*.mp3" {
  const url: string;
  export default url;
}

/** `import.meta.glob` de Vite (types de `vite/client` non chargés dans ce projet). */
interface ImportMeta {
  glob<T = unknown>(pattern: string, options: { eager: true; query?: string; import?: string }): Record<string, T>;
}
