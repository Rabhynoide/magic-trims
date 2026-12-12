const { cardSupport } = await import(process.cwd() + "/packages/core/src/effects.ts");
for (const t of process.argv.slice(2)) {
  const s = cardSupport({ name: "Test Aura", typeLine: "Enchantment — Aura", oracleText: "Enchant creature\n" + t } as any);
  console.log(s.level, JSON.stringify(s.unknown), "<=", t.slice(0, 100));
}
