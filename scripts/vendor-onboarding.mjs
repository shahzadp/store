#!/usr/bin/env node
/**
 * Generate the one SQL script a new vendor runs.
 *
 *   node scripts/vendor-onboarding.mjs --name "Vendor Name"
 *
 * It creates a single-use invite in the store's Supabase project, picks a
 * random webhook secret, and fills supabase/vendor-onboarding.template.sql.
 * The output file contains the secret: it goes to D:\dev\Scratch by default
 * (or --out) and must never be committed.
 *
 * The vendor runs that one file in their Supabase SQL editor. The first
 * product change spends the invite and registers the vendor; there is no
 * second snippet for the shopkeeper to run.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const flag = (name, fallback = '') => {
  const i = argv.indexOf(name);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};

const name = flag('--name').trim();
if (!name) {
  console.error('Use: node scripts/vendor-onboarding.mjs --name "Vendor Name" [--out file.sql]');
  process.exit(1);
}

const project = flag('--project', 'eyiyoluyrkgtquvqipxk');
const functionUrl = flag(
  '--function-url',
  `https://${project}.supabase.co/functions/v1/vendor-catalog`,
);
const supabaseCli = process.env.SUPABASE_CLI || 'D:/dev/BuildTools/npm/supabase.cmd';
const dryRun = argv.includes('--dry-run');

const slug = name
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'vendor';
const out = resolve(flag('--out', `D:/dev/Scratch/vendor-onboarding-${slug}.sql`));

const secret = randomBytes(32).toString('hex');
const invite = randomBytes(24).toString('hex');
const inviteHash = createHash('sha256').update(invite).digest('hex');

if (!dryRun) {
  const work = mkdtempSync(join(tmpdir(), 'alex-vendor-'));
  const inviteSql = join(work, 'invite.sql');
  const vendorLiteral = name.replace(/'/g, "''");
  writeFileSync(
    inviteSql,
    `insert into public.vendor_invites (code_hash, vendor)\n` +
      `values ('${inviteHash}', '${vendorLiteral}');\n`,
    'utf8',
  );
  try {
    const command =
      `"${supabaseCli}" db query --remote=${project} --yes --file "${inviteSql}"`;
    const result = spawnSync(command, { shell: true, stdio: 'inherit' });
    if (result.status !== 0) {
      console.error('Could not create the invite in the store project.');
      process.exit(result.status ?? 1);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const template = readFileSync(
  resolve('supabase/vendor-onboarding.template.sql'),
  'utf8',
);
const sql = template
  .replaceAll('__VENDOR_NAME__', name.replace(/[\r\n]+/g, ' ').replace(/--/g, '-'))
  .replaceAll('__FUNCTION_URL__', functionUrl)
  .replaceAll('__VENDOR_SECRET__', secret)
  .replaceAll('__INVITE_CODE__', invite);

const left = sql.match(/__[A-Z_]+__/g);
if (left) throw new Error(`Unfilled template values: ${[...new Set(left)].join(', ')}`);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, sql, 'utf8');

console.log(`Generated ${out} for "${name}".`);
console.log('It contains the webhook secret - give it to the vendor and do not commit it.');
