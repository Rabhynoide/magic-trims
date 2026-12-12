const { cardSupport } = await import(process.cwd() + "/packages/core/src/effects.ts");
for (const t of process.argv.slice(2)) {
  const s = cardSupport({ name: "Test Card", typeLine: /^This land/.test(t) ? "Land" : !/^(When|Whenever|At )|:/.test(t) ? "Sorcery" : "Creature — Test", oracleText: t.replace(/\\n/g, "\n") } as any);
  console.log(s.level, JSON.stringify(s.unknown), "<=", t.slice(0, 90));
}
