// Guards the public repo: nothing from your private profile may appear in a file
// git would commit. The values are read at test time, never written in this file.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIVATE = path.join(ROOT, 'private');

function privateValues() {
  if (!fs.existsSync(PRIVATE)) return [];
  const out = new Set();
  for (const f of fs.readdirSync(PRIVATE).filter((n) => /^profile.*\.json$/.test(n))) {
    // Profile values only; answers files are covered by the .gitignore patterns.
    const p = JSON.parse(fs.readFileSync(path.join(PRIVATE, f), 'utf8'));
    const me = p.personal || {};
    for (const v of [me.email, me.phone, p.links?.linkedin, me.dateOfBirth]) if (v) out.add(String(v));
    if (me.phone) out.add(String(me.phone).replace(/\D/g, '').slice(-10));
    for (const e of p.experience || []) if (e.description) out.add(e.description.slice(0, 60));
  }
  return [...out].filter((v) => v.length >= 6);
}

function filesGitWouldCommit() {
  try {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    return null;
  }
}

const values = privateValues();
const files = filesGitWouldCommit();

test('private files are gitignored', { skip: !files && 'git not available' }, () => {
  for (const f of files) assert.equal(/^(private|reference)\//.test(f) || /^(HANDOFF|START_PROMPT)\.md$/.test(f) || f === 'config/nim.local.json', false, f);
});

test('no personal value from private/profile*.json is in a committable file', { skip: (!files && 'git not available') || (!values.length && 'no private profile') }, () => {
  const hits = [];
  for (const f of files) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p) || fs.statSync(p).size > 2_000_000) continue;
    const text = fs.readFileSync(p, 'utf8');
    const digits = text.replace(/\D/g, '');
    for (const v of values) {
      if (text.includes(v) || (/^\d{10}$/.test(v) && digits.includes(v))) hits.push(f);
    }
  }
  assert.deepEqual([...new Set(hits)], []);
});
