# Contributing to DrumAlong

DrumAlong is a small, plain web app — no build step, no framework, no
accounts. That is deliberate: anyone should be able to open `index.html`
in a browser and understand what it does.

## Ways to contribute

- **Patterns and fills** — the most welcome contribution. See
  `patterns/README.md` for the file format. One groove or fill per file,
  one bar, tested in the app.
- **Bug fixes and small features** — open an issue first if the change is
  bigger than a few lines, so we can agree on the direction.
- **Samples** — we would love a real ride cymbal sample and recordings of
  a real kit. Samples must be CC0 or recorded by you, and small (under
  ~100 KB each, trimmed, 44.1 kHz mono WAV).

## Running it

```bash
python3 -m http.server 8321
# then open http://localhost:8321
```

No install, no build. Edit the files, refresh the browser.

## Code conventions

- Vanilla HTML/CSS/JS. No dependencies for the app itself.
- Keep the player usable in a 1920×1080 OBS Browser Source — that is how
  the videos are recorded.
- Every user-facing number (BPM, bars, fills) should be editable, not
  hard-coded.
- Test with `node --check js/*.js` before opening a PR.
