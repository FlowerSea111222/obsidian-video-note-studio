# Contributing to Video Note Studio

Thanks for helping improve this plugin! Please read the notes below before opening an issue or pull request.

## Getting started

- Source lives in `src/main.js`, `src/modules/*.js`, `src/lib/*.js` and `src/styles.css`.
- Root `main.js`, `styles.css`, `pdfjs.pack` are **build/distribution artifacts** — do not edit them by hand. Run `npm run build` to regenerate them.
- `AGENTS.md` describes the concatenated single-scope module architecture, mixin injection (`SUBSYS_TOOLS`), and test layout.
- `DESIGN-SYSTEM.md` is the single source of truth for UI changes (tokens, components, layout). Read it before touching any visible control.
- `SETUP.md` walks through a fresh development environment.

## Before submitting a PR

```bash
npm ci
npm run build
npm test
npm run lint:js
npm run lint:css
npm run lint:ui
npm run typecheck
npm run check:mixin
```

- Keep line endings **LF** (`.editorconfig` / `.gitattributes`).
- Add or update tests in `tests/behavior.cjs` for behavior changes; do not rely on source-regex assertions in `tests/run.cjs` for new tests. If you intentionally change the Settings page layout/copy, run `npm run visual:update` and commit the updated `tests/visual/settings.snapshot.html` alongside your change.
- Run `npm run facts` after changing version, artifact sizes or settings count so the README facts block stays accurate.
- Keep the README / CHANGELOG / `versions.json` in sync when changing release metadata.

## Reporting bugs

Use [GitHub Issues](https://github.com/FlowerSea111222/obsidian-video-note-studio/issues) and include your Obsidian version, plugin version, and reproduction steps. Settings → Support & feedback → **Copy diagnostics** produces a redacted diagnostic bundle you can paste directly.

## Security

Please report suspected vulnerabilities privately via GitHub Security Advisories rather than public issues. Do not include API keys or cookies in logs, screenshots, or issue comments.

## License

By contributing you agree that your contributions are licensed under the MIT License (see [LICENSE](LICENSE)).
