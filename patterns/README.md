# DrumAlong pattern library

This folder is the shared library of patterns and fills for DrumAlong. The app
loads every file listed in `index.json` when it starts, so a pattern you add
here shows up in the editor and the song builder for everyone who has the app.

## File format

One JSON file per pattern or fill. Example — `rock.json`:

```json
{
  "id": "rock",
  "name": "Rock — Basic",
  "kind": "pattern",
  "bpm": 120,
  "swing": 0,
  "steps": {
    "kick": [0, 8],
    "snare": [4, 12],
    "hat-closed": [0, 2, 4, 6, 8, 10, 12, 14]
  }
}
```

- `id` — unique, lowercase, dashes instead of spaces. This is the filename
  too (`rock.json`). Never reuse an id.
- `name` — what shows up in the app.
- `kind` — `"pattern"` for a groove, `"fill"` for a fill.
- `bpm` — the tempo the pattern was written for. The app plays it at the
  current BPM, but this is a good hint for the user.
- `swing` — 0–60. Only set it above 0 for swung grooves (hip-hop, jazz).
- `steps` — one bar, 16 steps (16th notes). Step 0 is beat 1, step 4 is beat 2,
  step 8 is beat 3, step 12 is beat 4. Only list drums that actually play.
  Drum ids: `kick`, `snare`, `hat-closed`, `hat-open`, `crash`, `ride`,
  `tom-hi`, `tom-mid`, `tom-lo`.

## Adding a pattern

1. Copy an existing file and give it a new `id` and filename.
2. Edit the steps. Keep it to one bar and one idea — a groove someone can
   loop, or a fill someone can drop after a groove.
3. Add the filename to `index.json` (alphabetical order, please).
4. Open a pull request. Say what style it is and what tempo it works at.

## Rules for contributions

- Patterns must be original grooves you wrote, not transcriptions of a
  copyrighted song's drum part. Generic grooves (rock backbeat, boom bap,
  four-on-the-floor) are fine.
- One idea per file. If it needs two bars to make sense, it is two patterns.
- Fills should end on a crash or a snare — somewhere a groove can pick up.
- Test it in the app before opening the PR: it should loop cleanly and the
  sticking (R/L/F) should look right.
