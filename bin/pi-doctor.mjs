#!/usr/bin/env node
import { lstatSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkInstalled } from '../lib/installed.mjs';

const usage = 'Usage: pi-doctor [--home DIR] [--installed PROFILE.json [--pi-package package.json]] [--json] [--help]';
const paths = new Map();
let json = false;
let help = false;
const pathFlags = ['--home', '--installed', '--pi-package'];
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === '--json') json = true;
  else if (arg === '--help') help = true;
  else if (pathFlags.includes(arg) && !paths.has(arg) && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) {
    paths.set(arg, process.argv[++i]);
  } else {
    console.error(usage);
    process.exit(2);
  }
}
if (help) {
  console.log(usage);
  process.exit(0);
}

if (paths.has('--pi-package') && !paths.has('--installed')) {
  console.error(usage);
  process.exit(2);
}
const home = paths.get('--home') ?? homedir();
const checks = [];
const add = (id, status, message) => checks.push({ id, status, message });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
function brokenLink(path) {
  // A missing child of a working Stow link is not itself a broken link.
  while (dirname(path) !== path) {
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (entry) return entry.isSymbolicLink() && !statSync(path, { throwIfNoEntry: false });
    path = dirname(path);
  }
  return false;
}
function load(id, path, required) {
  let content;
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 1024 * 1024) {
      add(id, 'fail', 'Expected a regular file no larger than 1 MiB.');
      return null;
    }
    content = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' && brokenLink(path)) add(id, 'fail', 'Broken configuration symlink. Restore its target.');
    else if (error.code === 'ENOENT' && !required) add(id, 'warn', 'Optional file is missing.');
    else add(id, 'fail', error.code === 'ENOENT' ? 'Required file is missing.' : 'File could not be read.');
    return null;
  }
  let value;
  try { value = JSON.parse(content); }
  catch { add(id, 'fail', 'File contains invalid JSON.'); return null; }
  if (!object(value)) { add(id, 'fail', 'Expected a JSON object.'); return null; }
  add(id, 'pass', 'File is a JSON object.');
  return value;
}

const agent = load('agent.settings', join(home, '.pi', 'agent', 'settings.json'), true);
if (agent) {
  const keys = ['defaultProvider', 'defaultModel'];
  if (keys.some(key => key in agent && !text(agent[key]))) {
    add('agent.defaults', 'fail', 'Configured defaults must be non-empty strings.');
  } else if (!keys.every(key => key in agent)) {
    add('agent.defaults', 'warn', 'Provider or model is implicit. Set both for reproducible startup.');
  } else add('agent.defaults', 'pass', 'Default provider and model are set.');
  if ('enabledModels' in agent) {
    const valid = Array.isArray(agent.enabledModels) && agent.enabledModels.every(text);
    add('agent.enabledModels', valid ? 'pass' : 'fail', valid ? 'Model cycle entries are strings.' : 'Enabled models must be an array of non-empty strings.');
  }
}
const workflows = load('workflows.settings', join(home, '.pi', 'workflows', 'settings.json'), false);
if (workflows) {
  for (const key of ['defaultConcurrency', 'defaultAgentTimeoutMs', 'defaultTokenBudget']) {
    if (!(key in workflows)) continue;
    const value = workflows[key];
    if (value === null && key !== 'defaultConcurrency') {
      add(`workflows.${key}`, 'warn', 'No default limit.');
      continue;
    }
    const valid = Number.isSafeInteger(value) && value > 0;
    add(`workflows.${key}`, valid ? 'pass' : 'fail', valid ? 'Positive integer.' : 'Expected a positive integer.');
  }
}
const tiersFile = load('model-tiers', join(home, '.pi', 'workflows', 'model-tiers.json'), false);
if (tiersFile) {
  const { tiers } = tiersFile;
  const valid = object(tiers) && Object.entries(tiers).every(([key, value]) => text(key) && text(value));
  add('model-tiers.entries', valid ? 'pass' : 'fail', valid ? 'Tier map has string entries; models not resolved.' : 'Expected a tiers object mapping names to non-empty strings.');
}
if (paths.has('--installed')) {
  checkInstalled({ home, agent, profile: paths.get('--installed'), piPackage: paths.get('--pi-package'), load, add });
}
const ok = !checks.some(check => check.status === 'fail');
if (json) console.log(JSON.stringify({ ok, checks }));
else for (const check of checks) console.log(`${check.status.toUpperCase()} ${check.id}: ${check.message}`);
process.exitCode = ok ? 0 : 1;
