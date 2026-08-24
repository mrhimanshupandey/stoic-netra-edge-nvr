# Upstream provenance

- **Upstream:** https://github.com/blakeblackshear/frigate
- **Branch:** `dev`
- **Commit:** `ad79e66` (2026-08-22)
- **Vendoring method:** `git archive HEAD | tar -x` (no upstream git history carried)
- **Stripped:** `web/` (replaced by our Stoic Netra glass frontend), `.devcontainer/`,
  `.github/workflows/`, `CLAUDE.md`, `AGENTS.md`, `AI_POLICY.md`, `CODEOWNERS`,
  `netlify.toml`. Original README moved to `docs/upstream-readme.md`.

## License & trademark

Frigate's code is MIT — see `LICENSE`. The marks **Frigate™ / Frigate NVR™** are
trademarks of Frigate, Inc. (`TRADEMARK.md`). Stoic Netra Edge NVR is an independent
product, not affiliated with Frigate, Inc.; the "Frigate" name is used only for
attribution of the vendored backend.

## Re-sync procedure

To pull a newer upstream backend release:
1. `git -C ~/frigate fetch && git -C ~/frigate checkout <tag>`
2. `git -C ~/frigate archive HEAD | tar -x -C /tmp/fresh-frigate`
3. `rsync -a --delete /tmp/fresh-frigate/frigate/ frigate/` (backend only)
4. Re-apply any local backend patches (keep them minimal; none as of v0.1).
5. Update this file with the new commit hash.
