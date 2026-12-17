import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Only derive paths for exact pins in supported Pi layouts, never arbitrary URLs.
const npmPin = /^npm:((?:@[a-z0-9_-][a-z0-9_.-]*\/)?[a-z0-9_-][a-z0-9_.-]*)@(\d+\.\d+\.\d+)$/;
const githubPin = /^git:github\.com\/([\w-]+)\/([\w-][\w.-]*)@([0-9a-f]{40})$/i;
const piName = '@earendil-works/pi-coding-agent';

function checkGit(dir, rev, id, add) {
  const path = join(dir, '.git', 'HEAD');
  let head;
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 1024) throw new Error();
    head = readFileSync(path, 'utf8').trim();
  } catch {
    return add(id, 'fail', 'Pinned Git checkout missing or HEAD unreadable.');
  }
  if (head.startsWith('ref: ')) return add(id, 'warn', 'Symbolic Git HEAD; pin not verified.');
  if (head.toLowerCase() !== rev.toLowerCase()) return add(id, 'fail', 'Git revision differs from pin.');
  add(id, 'pass', 'Detached Git HEAD matches pin.');
}

function checkSkills(home, skills, add) {
  if (!Array.isArray(skills)) return add('agent.skills', 'fail', 'Expected a skills list.');
  const names = new Set();
  skills.forEach((source, i) => {
    const id = `agent.skills[${i}]`;
    if (typeof source !== 'string' || !source.trim()) return add(id, 'fail', 'Invalid skill path.');
    if (!/^~\/(?:[.\w-]+\/)*[.\w-]+\/?$/.test(source) || source.split('/').includes('..')) {
      return add(id, 'warn', 'Only home-relative skill directories are checked.');
    }
    const root = join(home, source.slice(2));
    try {
      if (!statSync(root).isDirectory()) return add(id, 'warn', 'Single skill file not checked.');
      let count = 0;
      let duplicate = false;
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const child = join(root, entry.name);
        if (!statSync(child).isDirectory()) continue;
        if (!statSync(join(child, 'SKILL.md'), { throwIfNoEntry: false })?.isFile()) continue;
        count++;
        if (names.has(entry.name)) duplicate = true;
        names.add(entry.name);
      }
      if (duplicate) add(id, 'warn', 'Repeated skill directory name across configured roots.');
      else if (!count) add(id, 'warn', 'No immediate child skill directories found.');
      else add(id, 'pass', 'Configured skill directory contains skill files.');
    } catch {
      add(id, 'fail', 'Skill directory or child link missing or unreadable.');
    }
  });
}

export function checkInstalled({ home, agent, profile, piPackage, load, add }) {
  const manifest = load('profile', profile, true);
  const metadata = piPackage ?? join(home, '.local/share/pi-npm/lib/node_modules', piName, 'package.json');
  function checkPackage(id, path, name, version) {
    const pkg = load(`${id}.metadata`, path, true);
    if (!pkg) return;
    if (pkg.name !== name || pkg.version !== version) {
      add(id, 'fail', 'Installed package name or version differs from pin.');
    } else add(id, 'pass', 'Installed package metadata matches pin.');
  }
  if (manifest) {
    if (typeof manifest.pi !== 'string' || !/^\d+\.\d+\.\d+$/.test(manifest.pi)) {
      add('profile.pi', 'fail', 'Expected an exact Pi version in the profile.');
    } else checkPackage('installed.pi', metadata, piName, manifest.pi);
  }
  if (agent && 'skills' in agent) checkSkills(home, agent.skills, add);
  if (!agent || !('packages' in agent)) return;
  if (!Array.isArray(agent.packages)) return add('agent.packages', 'fail', 'Expected a package list.');
  const root = join(home, '.pi/agent');
  agent.packages.forEach((entry, index) => {
    const id = `agent.packages[${index}]`;
    const source = typeof entry === 'string' ? entry : entry?.source;
    if (typeof source !== 'string' || !source.trim()) return add(id, 'fail', 'Missing package source.');
    const npm = npmPin.exec(source);
    const git = githubPin.exec(source);
    if (npm) checkPackage(id, join(root, 'npm/node_modules', npm[1], 'package.json'), npm[1], npm[2]);
    else if (git) checkGit(join(root, 'git/github.com', git[1], git[2]), git[3], id, add);
    else add(id, 'warn', 'Unsupported source or non-exact pin; package not checked.');
  });
}
