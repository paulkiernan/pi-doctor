# pi-doctor

Read-only configuration checks for a Pi profile. Node.js 22+, no dependencies or Pi installation required. From a checkout:

```sh
./bin/pi-doctor.mjs                 # current user's home
./bin/pi-doctor.mjs --home ../dotfiles/pi --json
./bin/pi-doctor.mjs --installed ../dotfiles/setup/pi-profile.json
node --test
```

`--home` points at the parent of `.pi`, not `.pi` itself. Use a trusted home: the checker follows Stow symlinks. By default it reads only these configuration paths (regular files up to 1 MiB):

- `.pi/agent/settings.json` — required for this profile check. Checks types of configured defaults and model cycle entries; implicit defaults warn.
- `.pi/workflows/settings.json` — optional. Checks configured concurrency, timeout and token budget as positive integers; null timeout or budget warns.
- `.pi/workflows/model-tiers.json` — optional. Checks the `tiers` map has nonempty string keys and values.

Missing optional files warn; dangling configuration symlinks fail.

## Check an installation

`--installed PROFILE.json` additionally compares the manifest's `pi` version with the package metadata at `~/.local/share/pi-npm/lib/node_modules/@earendil-works/pi-coding-agent/package.json`. Override that path with `--pi-package /path/to/package.json` for other prefixes. This checks files, not which executable wins on PATH.

Installed mode checks `agent.settings` package entries against the home’s `.pi/agent/npm/node_modules` and `.pi/agent/git/github.com` trees. Exact `npm:name@x.y.z` and `git:github.com/owner/repo@<40 hex digits>` pins are supported. Missing packages and mismatches fail. Symbolic Git HEAD and unsupported sources warn; checkout contents and transitive dependencies are not verified. Indexes in findings are zero-based.

For configured `~/` skill directories, missing roots and dangling child links fail. Empty roots and repeated immediate child directory names containing `SKILL.md` warn. This is not a full scan of Pi discovery paths or frontmatter.

## Limits and output

No model resolution, login checks, extension execution, project overlays or network access. A pass does not establish that Pi can start or a provider will respond.

`--json` emits `{ok, checks: [{id, status, message}]}` without configuration values. Exit 0: no failures (inspect `warn` entries); 1: at least one `fail`; 2: CLI usage error on stderr. To isolate drift, compare the checkout and live-home reports. For a failed check inspect the corresponding source file locally; don't paste credentials into bug reports.
