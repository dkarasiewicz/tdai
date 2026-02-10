# Changelog

## 0.2.0 - 2026-02-10

### Added
- Ink-based rich TUI for `tdai start` in interactive terminals.
- Automatic plain fallback mode for non-TTY environments.
- Stage heartbeat progress events every 10 seconds for long-running agent steps.
- Manual run controls in TUI: `x` to abort current run and `q` to abort and quit session.
- Abort-signal support across orchestrator execution and shell command execution.
- Progress event fields for heartbeat and active stage elapsed time.
- Tests for progress line formatting and shell abort behavior.
- Initial `CatSnakeGame` implementation required by existing test suite.

### Changed
- `tdai run` remains plain log mode with structured one-line progress output.
- Release packaging now includes `dist/` explicitly via `package.json` `files` field.

### Fixed
- Reduced perceived hangs by emitting heartbeat/stall advisory updates while waiting on agent stages.
- Stabilized progress formatting to avoid multi-line progress records.
