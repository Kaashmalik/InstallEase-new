// Run stub -> legacy V2 schema -> baseline tests -> migrations -> tests, using
// PGlite (PostgreSQL compiled to WebAssembly; no Docker or virtualization).
//
//   npm install --no-save @electric-sql/pglite
//   node supabase/tests/local/run-pglite.mjs
//
// Baseline failures show the legacy holes; the run fails if any check fails
// after the migrations. Touches no remote database.
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const sb = process.argv[2] ?? join(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(join(sb, p), 'utf8');

// Minimal psql emulation: \set NAME 'value' + :NAME substitution; drop other meta-commands.
function psqlToSql(text) {
  const vars = {};
  const lines = text.split(/\r?\n/).flatMap((line) => {
    const m = /^\\set\s+(\w+)\s+(.*)$/.exec(line);
    if (m) { if (m[1] !== 'QUIET') vars[m[1]] = m[2].replace(/^'(.*)'$/, '$1').replace(/''/g, "'"); return []; }
    return line.startsWith('\\') ? [] : [line];
  });
  return lines.join('\n').replace(/:([A-Za-z]\w*)/g, (all, name) => (name in vars ? vars[name] : all));
}

async function runTests(db, title) {
  const sql = psqlToSql(read('tests/phase1_security.test.sql'));
  const body = sql.slice(0, sql.indexOf('-- Report'));
  console.log(`\n== ${title}`);
  try {
    await db.exec(body);
    const { rows } = await db.query('SELECT passed, label, detail FROM results ORDER BY id');
    for (const r of rows) console.log(`${r.passed ? 'ok  ' : 'FAIL'} ${r.label}${r.passed ? '' : `  -> ${r.detail}`}`);
    const failed = rows.filter((r) => !r.passed).length;
    console.log(`-- ${rows.length - failed}/${rows.length} passed`);
    return failed;
  } finally {
    await db.exec('RESET ROLE; ROLLBACK;').catch(() => {});
  }
}

const db = new PGlite({ extensions: { uuid_ossp } });
await db.exec(read('tests/local/00_supabase_stub.sql'));
await db.exec(read('legacy-sql/COMPLETE_SCHEMA_V2.sql'));
await db.exec(read('legacy-sql/SCHEMA_V2_ADDITIONS.sql'));

await runTests(db, 'BEFORE migrations (legacy schema; failures expected)');

for (const f of readdirSync(join(sb, 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  console.log(`\n== Applying ${f}`);
  await db.exec(read(join('migrations', f)));
}

const failed = await runTests(db, 'AFTER migrations');
process.exit(failed ? 1 : 0);
