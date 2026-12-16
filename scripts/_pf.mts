const { parsePermanentFilter } = await import(process.cwd() + "/packages/core/src/effects-filters.ts");
for (const t of process.argv.slice(2)) console.log(JSON.stringify(parsePermanentFilter(t)), "<=", t);
