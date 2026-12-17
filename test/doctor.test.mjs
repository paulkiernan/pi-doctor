import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';

const cli = join(import.meta.dirname, '../bin/pi-doctor.mjs');
const agent = '.pi/agent/settings.json';
const workflows = '.pi/workflows/settings.json';
const tiers = '.pi/workflows/model-tiers.json';
const fixtures = {
  [agent]: { defaultProvider: 'p', defaultModel: 'm', enabledModels: ['p/m'] },
  [workflows]: { defaultConcurrency: 2 },
  [tiers]: { tiers: { medium: 'p/m:medium' } },
};

function home(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-doctor-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function put(dir, path, value) {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}
function healthy(dir) {
  for (const [path, value] of Object.entries(fixtures)) put(dir, path, value);
}
function run(dir, ...args) {
  const result = spawnSync(process.execPath, [cli, '--home', dir, ...args], {
    encoding: 'utf8', timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}
function json(result, exit, ok) {
  assert.equal(result.status, exit, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.ok, ok);
  assert.ok(Array.isArray(data.checks) && data.checks.length > 0);
  for (const check of data.checks) {
    assert.equal(typeof check.id, 'string');
    assert.ok(['pass', 'warn', 'fail'].includes(check.status));
    assert.equal(typeof check.message, 'string');
  }
  assert.equal(data.checks.some((check) => check.status === 'fail'), !ok);
  return data;
}

test('healthy configuration succeeds in JSON and human-readable modes', (t) => {
  const dir = home(t);
  healthy(dir);
  const data = json(run(dir, '--json'), 0, true);
  assert.ok(data.checks.some((check) => check.status === 'pass'));
  const text = run(dir);
  assert.equal(text.status, 0, text.stderr);
  assert.ok(text.stdout.trim());
});

test('missing optional files warn but missing required settings fails', (t) => {
  const dir = home(t);
  put(dir, agent, fixtures[agent]);
  const data = json(run(dir, '--json'), 0, true);
  assert.ok(data.checks.some((check) => check.status === 'warn'));
  rmSync(join(dir, agent));
  json(run(dir, '--json'), 1, false);
});

test('malformed JSON fails for each configuration file', async (t) => {
  for (const path of Object.keys(fixtures)) {
    await t.test(path, (t) => {
      const dir = home(t);
      healthy(dir);
      put(dir, path, '{ broken');
      json(run(dir, '--json'), 1, false);
    });
  }
});

test('invalid configuration types fail', async (t) => {
  const cases = [
    [agent, { ...fixtures[agent], defaultProvider: 42 }],
    [agent, { ...fixtures[agent], defaultModel: [] }],
    [agent, { ...fixtures[agent], enabledModels: 'p/m' }],
    [workflows, { defaultConcurrency: 'two' }],
    [workflows, { defaultTokenBudget: -1 }],
    [workflows, { defaultAgentTimeoutMs: 'fast' }],
    [tiers, { medium: 'p/m:medium' }],
    [tiers, { tiers: { small: ' ' } }],
    [tiers, { tiers: [] }],
  ];
  for (const [path, value] of cases) {
    await t.test(`${path}: ${JSON.stringify(value)}`, (t) => {
      const dir = home(t);
      healthy(dir);
      put(dir, path, value);
      json(run(dir, '--json'), 1, false);
    });
  }
});

test('configuration contents and parser errors are not disclosed', (t) => {
  const dir = home(t);
  healthy(dir);
  const secret = 'PRIVATE_SENTINEL_9f29';
  put(dir, agent, `{"defaultProvider":"${secret}", broken`);
  for (const args of [[], ['--json']]) {
    const result = run(dir, ...args);
    assert.equal(result.status, 1);
    assert.ok(!`${result.stdout}\n${result.stderr}`.includes(secret));
    assert.ok(!`${result.stdout}\n${result.stderr}`.includes('broken'));
  }
  put(dir, agent, { ...fixtures[agent], defaultProvider: secret, apiKey: secret });
  const result = run(dir, '--json');
  assert.ok(!`${result.stdout}\n${result.stderr}`.includes(secret));
});

test('invalid arguments exit with usage status', (t) => {
  const dir = home(t);
  for (const args of [['--unknown'], ['--home'], ['unexpected'], ['--json', 'extra']]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 5000, env: { ...process.env, HOME: dir } });
    assert.ifError(result.error);
    assert.equal(result.status, 2, `arguments: ${args.join(' ')}; stderr: ${result.stderr}`);
  }
});

test('Pi patterns and model specs without effort do not require exact matching', (t) => {
  const dir = home(t);
  put(dir, agent, { ...fixtures[agent], enabledModels: ['p/*'] });
  put(dir, workflows, { defaultTokenBudget: null });
  put(dir, tiers, { tiers: { small: 'm', big: 'p/model' } });
  json(run(dir, '--json'), 0, true);
});

test('healthy symlinked configuration files are accepted', (t) => {
  const dir = home(t);
  for (const [path, value] of Object.entries(fixtures)) {
    const target = join(dir, 'targets', path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(value));
    const link = join(dir, path);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(target, link);
  }
  json(run(dir, '--json'), 0, true);
});
