const { parseSpellEffects } = await import(process.cwd() + "/packages/core/src/effects.ts");
const r = parseSpellEffects(process.argv[2]!.replace(/\\n/g,"\n"), "Test Card", {} as any);
console.log(JSON.stringify(r.effects), JSON.stringify(r.targets), "unk", JSON.stringify(r.unknown));
