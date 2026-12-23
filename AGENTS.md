## OpenSpec for scrobble.life

For larger features, use one OpenSpec change across the website, streamer and
browser extension. From the checkout root, run `openspec list` and
`openspec list --specs`. Resume a matching plan when one exists. Small fixes
can go directly to the relevant tests.

The plan lives in the shared `scrobble-life` store in the project
`scrobble-life-specs`. Use the path reported by `openspec list --json`.
If Windows Codex redirects LOCALAPPDATA to a sandbox and cannot find the
store, run `$env:XDG_DATA_HOME = Join-Path $HOME 'AppData\Local'` in the same
PowerShell invocation before OpenSpec. Check the resolved path with
`openspec doctor`. Avoid creating a second store for the same work.
