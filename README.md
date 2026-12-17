# pi-doctor

Read-only configuration checks for a Pi profile. Node.js 22+, no dependencies or Pi installation required. From a checkout:

```sh
./bin/pi-doctor.mjs                 # current user's home
./bin/pi-doctor.mjs --home ../dotfiles/pi --json
node --test
```

`--home` points at the parent of `.pi`, not `.pi` itself. Use a trusted home: the checker follows Stow symlinks. It reads only these configuration paths (regular files up to 1 MiB):

- `.pi/agent/settings.json` — required for this profile check. Checks types of configured defaults and model cycle entries; implicit defaults warn.
- `.pi/workflows/settings.json` — optional. Checks configured concurrency, timeout and token budget as positive integers; null timeout or budget warns.
- `.pi/workflows/model-tiers.json` — optional. Checks the `tiers` map has nonempty string keys and values.

Missing optional files warn. No model resolution, login checks, extension execution, project overlays or network access. A pass does not establish that Pi can start or a provider will respond.

`--json` emits `{ok, checks: [{id, status, message}]}` without configuration values. Exit 0: no failures (inspect `warn` entries); 1: at least one `fail`; 2: CLI usage error on stderr. To isolate drift, compare the checkout and live-home reports. For a failed check inspect the corresponding source file locally; don't paste credentials into bug reports.
