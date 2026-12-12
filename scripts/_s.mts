const { parseStaticLine } = await import(process.cwd() + "/packages/core/src/statics.ts");
for (const t of process.argv.slice(2)) console.log(JSON.stringify(parseStaticLine(t)), "<=", t);
