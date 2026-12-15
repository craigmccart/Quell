# Quell - Project Status

Quell 2.9.3 adds restore confirmation and a refreshed sidebar. The scanner and local Claude plugin are distributed separately.

The test suite covers 277 scanner cases, 63 hook cases and four restore policy cases. See the [README](README.md) for coverage and limits.

## Snapshot

- **Repo**: [craigmccart/Quell](https://github.com/craigmccart/Quell)
- **Publisher**: `Sonofg0tham`
- **Licence**: MIT
- **VS Code extension**: v2.9.3 (released 2026-12-15), live on the
  [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Sonofg0tham.quell)
  and [Open VSX](https://open-vsx.org/extension/Sonofg0tham/quell)
- **Scanner package**: [`@sonofg0tham/quell-scanner@0.3.0`](https://www.npmjs.com/package/@sonofg0tham/quell-scanner)
  on npm. Engines: `SecretScanner`, `PromptGuard`, `McpGuard`, plus `EnvRedactor`
- **Claude Code plugin**: v0.2.0, in the repo at
  [`packages/claude-plugin/`](packages/claude-plugin). Not published to npm or a
  plugin marketplace. Install it locally with
  `claude --plugin-dir ./packages/claude-plugin`

## What's in the box

Quell guards both directions between a developer and their AI tools:

- **Outbound**: helps redact detected secrets before sharing. Regex plus Shannon entropy
  detection, redaction to `{{SECRET_…}}` placeholders, real values kept in the
  OS keychain.
- **Inbound**: flags prompt injection hidden in files the model will read.
  Unicode Tags-block smuggling (decoded back to readable text), zero-width
  characters, bidi overrides, homoglyphs and model-directed instructions.
- **MCP configs**: `McpGuard` flags hardcoded credentials, poisoned tool
  descriptions and plain-HTTP transport in MCP server configs.

The same engines run in three places: the VS Code extension, the npm scanner
package and the Claude Code plugin (`UserPromptSubmit`, `PreToolUse` and
`PostToolUse` hooks). See [README.md](README.md) and [USAGE.md](USAGE.md) for
details.

## Latest release: v2.9.2

A metadata-only release. It updated repository, documentation and
publisher-profile links after the GitHub account was renamed from
`Sonofg0tham` to `craigmccart`, so both marketplace listings show the current
links. The `Sonofg0tham` publisher ID and Open VSX namespace were kept, so the
extension identity and update path are unchanged. No runtime behaviour changed.

## Tests

Measured on 2026-11-18 on `main`:

| Suite | Passing |
|---|---|
| SecretScanner | 143 |
| PromptGuard | 79 |
| EnvRedactor | 25 |
| McpGuard | 30 |
| **Scanner total** (`npm test`) | **277** |
| Plugin `UserPromptSubmit` hook | 6 |
| Plugin `PreToolUse` hook | 40 |
| Plugin `PostToolUse` hook | 17 |
| **Plugin total** (`npm test` in `packages/claude-plugin`) | **63** |
| **Overall** | **340** |

## CI and security tooling

- **CI** (`ci.yml`): runs the scanner tests and the plugin hook tests on every
  push and pull request to `main`. It also fails if the plugin's bundled copy
  of the scanner is out of date.
- **CodeQL** (`codeql.yml`): runs on pushes and pull requests to `main` and
  weekly, with the `security-extended` and `security-and-quality` query packs.
  A version mismatch between the CodeQL `init`, `autobuild` and `analyze`
  actions broke the scheduled scan in November 2026. That was fixed in #137
  and scans are passing again.
- **Dependabot**: weekly updates for npm and GitHub Actions. The CodeQL actions
  are grouped so they always move together, which prevents the mismatch above
  from recurring. Major npm bumps and `@types/vscode` are left for manual
  review.
- All third-party actions are pinned to commit SHAs.

## Release process

1. Update the extension version, lockfile and changelog. Merge the changes into `main`.
2. Tag the merged commit with `v` followed by the extension version and push that tag.
3. The [Release workflow](.github/workflows/release.yml) runs tests, packages the extension and checks the publisher, name and version inside the VSIX. It attaches that file to the GitHub release.
4. When the repository variable `MARKETPLACE_READY` is `true`, separate jobs automatically publish the same file to both stores. Disabling the variable still allows GitHub releases.

### Publishing access

The [Microsoft Trusted Publishing policy](https://marketplace.visualstudio.com/manage/publishers/sonofg0tham)
for `Sonofg0tham` trusts `craigmccart/Quell`, workflow `release.yml` and GitHub environment
`quell-marketplace`. The environment accepts the `main` branch and `v*.*.*` tags.
Only the Microsoft job requests a short-lived credential using `vsce publish --oidc`.
Keep these names in sync if you rename the repository, workflow or environment.

Open VSX uses the separate `OVSX_PAT` repository secret. A failure in one store
does not prevent the other job from running.

### Retry an existing release

In GitHub Actions, choose **Release**, then **Run workflow** on `main`.
Enter the existing version without the `v` prefix, for example `2.9.3`.
The retry retrieves the original VSIX from the GitHub release, checks its identity
and skips versions already present in each store. It can publish to a store
where that version is missing. It does not rebuild or retag the extension.

## Possible future work

None of this is scheduled. These are open items that would be worth doing if
the project picks up again.

- **Plugin vault and `/quell-restore`.** The plugin blocks a prompt containing
  a secret and offers a redacted version, but it does not keep the original
  values. A vault keyed by placeholder plus a restore command would make the
  block-and-resubmit flow usable day to day.
- **Plugin distribution.** Publish the plugin through a Claude Code plugin
  marketplace so it can be installed without a repo checkout.
- **MCP tool-definition pinning.** `McpGuard` catches a malicious tool
  description that is present today. Pinning would hash each server's tool
  descriptions on approval and warn when they change, which catches the
  rug-pull case (CVE-2025-54136).
- **Intercepting other extensions' prompts.** It is unverified whether a VS Code
  extension can intercept prompts sent by another extension. The Chat
  Participant and Language Model APIs let you contribute, not intercept. This
  needs a spike before any Cursor or Windsurf interception is claimed.

Feature requests are welcome as issues. If an idea is already listed above, a
comment on why it matters to you is still useful.
