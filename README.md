# Publish Dynamo Package to Orkestra

A GitHub Action that publishes a Dynamo package to your Orkestra hubs/workspaces from CI, using an Orkestra API key. No presigned-URL juggling, no manual hashing. Point it at your package folder and go.

## Quick start

1. Create a **user** API key with the `packages:write` scope in Orkestra (Settings > API Keys).
2. Add it to your repo as a secret, e.g. `ORKESTRA_API_KEY`.
3. Add a step:

```yaml
- uses: OrkestraOnline/publish-dynamo-package@v1
  with:
    api-key: ${{ secrets.ORKESTRA_API_KEY }}
    package-path: ./dist/MyPackage        # the folder containing pkg.json
    targets: "Structures Hub"             # hub or workspace, by name or GUID
```

That's it. `name` and `version` are read from your package's `pkg.json`; the content hash is computed for you; unchanged packages are de-duplicated automatically.

## Targeting hubs & workspaces

`targets` accepts a comma/newline-separated list. Each entry is either:

- an **orkestraObject GUID** (recommended for long-lived workflows, since names can change), or
- a **name path**: `"My Hub"` or `"My Hub/My Workspace"`.

**Target the hub** unless you specifically want a workspace-local package set. Publishing to a workspace that currently inherits from its hub is refused unless you pass `allow-workspace-override: true`, which permanently detaches that workspace from hub inheritance.

> Resolving names uses the key's access. To *browse/confirm* your hub and workspace GUIDs via the read API (`public/v1/content/tree`) your key also needs `content:read`, or just copy the GUID from the desktop app.

## Inputs

| Input | Required | Default | Description |
|---|---|---|---|
| `api-key` | yes | - | A **user** key with `packages:write`. Org keys are rejected. |
| `package-path` | yes | - | Folder containing `pkg.json`. |
| `targets` | yes | - | Hub/workspace GUIDs or names (comma/newline separated). |
| `version` | no | from `pkg.json` | Override the version. |
| `write-version` | no | `false` | If true, rewrite `pkg.json` to `version` before zipping (changes the hash). |
| `allow-workspace-override` | no | `false` | Allow detaching a workspace from hub inheritance. |
| `force-republish` | no | `false` | Overwrite a same-name+version entry that has a different hash. |
| `dry-run` | no | `false` | Resolve targets and compute the hash, but don't upload or publish. |
| `fail-on-partial` | no | `true` | Fail the job if any target fails. |
| `api-url` | no | prod | Orkestra API base URL. |
| `change-note` | no | run URL + SHA | Note recorded in package history. |

## Outputs

`hash`, `name`, `version`, `deduplicated`, `size-bytes`, `file-count`, `results` (JSON array of per-target `{ targetId, resolvedName, ok, wasInheriting, errorCode }`).

## Monorepo (multiple packages)

Publish each package as a matrix job, serially, to avoid lost updates when several jobs write the same target:

```yaml
strategy:
  max-parallel: 1
  matrix:
    package: [PkgA, PkgB, PkgC]
steps:
  - uses: OrkestraOnline/publish-dynamo-package@v1
    with:
      api-key: ${{ secrets.ORKESTRA_API_KEY }}
      package-path: ./packages/${{ matrix.package }}
      targets: ${{ vars.ORKESTRA_HUB }}
```

## Notes

- **Bump the version on every publish.** Older desktop clients key off `name`+`version`, so a same-version republish with new content may not be picked up. (The action warns/fails on a same-version-different-hash conflict unless `force-republish: true`.)
- **Line endings.** Content hashing means the same repo checked out with `autocrlf` on Windows vs. LF on Linux yields different bytes for text files, hence a different hash (a harmless dedup miss). Pin end-of-line via `.gitattributes` or a fixed runner OS if you want stable dedup.
- Zero runtime dependencies. The action runs on Node 20 core modules only.

## License

MIT. See [LICENSE](LICENSE).
