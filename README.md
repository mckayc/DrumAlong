# DrumAlong

Learn drum patterns by playing along — a beginner practice app for the drum kit in front of your TV.

## What it does

- **Pattern & fill editor** — click squares on a 16-step grid to program kick, snare, hats, toms and crash.
- **Song builder** — chain patterns and fills, e.g. Rock ×4 + Fill, then loop it.
- **Practice Focus** — instead of your song, generate a practice loop around
  one pattern and its fills. **Patterns** focus: about 8 bars of groove
  before each fill. **Fills** focus: only about 2 bars before each fill.
  You set the bars-before-fill, how many different fills to cycle through,
  and which fills to practice — all editable.
- **8 drums, including a Ride** — kick, snare, closed/open hat (one lane),
  high/mid/floor toms, crash, and a ride cymbal top-right, like the kit in
  the reference photo.
- **Limb labels (R/L/F)** — every note shows which limb plays it: R right
  hand, L left hand, F foot. The kit shows a blue badge on the flashing
  drum with the same letter, and the editor grid shows the letters in the
  cells. There is a Left-handed toggle that mirrors R and L.
- **Speed trainer** — set From / To / +BPM per loop. Play starts slow and
  gets faster every full loop until it reaches the target, then holds.
- **Community pattern library** — the `patterns/` folder is the shared
  library: one JSON file per pattern or fill, listed in
  `patterns/index.json`. The app loads those files at startup. See
  `patterns/README.md` and `CONTRIBUTING.md` for the format.
- **Play-along screen (split screen)**
  - Left: notes scroll down Guitar Hero style to a hit line. The lanes run
    left to right in the same order as the drums sit in the kit on the
    right (hi-hat, crash, snare, high tom, kick, mid tom, floor tom).
    Open and closed hats share the hi-hat lane — open hats are hollow.
  - Right: a top-down drum kit that lights up on every hit, so you can see *which* drum to play.
  - The visuals run on the audio clock minus the measured output latency,
    so the flash and the note land on the sound you actually hear; the
    Sync slider fine-tunes this by ear.
  - **Look-ahead slider** (top bar) — how far ahead notes appear, 0.5–2
    bars. Turn it down to spread notes out, up to see more at once. Note
    height also shrinks automatically on dense patterns, so 16th-note hats
    never merge into a solid column.
  - **Kit hits** — every hit restarts the pad flash, alternates with an
    inner-circle pulse, and spawns its own expanding ripple ring, so rapid
    repeats (16ths ~107ms apart) each read as a separate hit.
- **Practice controls** — BPM 60–180, swing (for hip-hop), 1-bar count-in, loop, volume, real-kit / synth-kit switch.
- **Play Mode (OBS)** — a clean full-screen view with the editor hidden, made for screen-recording with OBS and uploading to YouTube. Press Esc to go back to editing.
- **Starter library** — Rock (120 BPM), Hip-Hop / Boom Bap (92 BPM, swung), Dance (128 BPM), Trap (140 BPM), each with a fill, plus a Rock / Hip-Hop / Dance / Trap starter song.

## How to run it

**Easiest:** double-click `start.bat`. It starts a tiny local web server
(on port 8321 — not the common 8000, which other tools often grab) and opens
`http://localhost:8321` in your browser. Leave that window open while you play.
The server runs in its own minimized window — close it when you are done.

**Or:** open `index.html` directly in Chrome/Edge. The real drum samples load best
over the local server above — if you open the file directly and a sample fails to
load, that drum falls back to a synthesized sound automatically.

## How to record it with OBS

Use a **Browser Source** — not a Window Capture or Display Capture of Chrome.
A window/display capture shows your tabs, other windows, and the desktop
around the app, and it never fills the frame properly. A Browser Source
renders just the page, at the size you set.

1. Run `start.bat` (above) and wait for the app to open in your browser.
   (If an old server is still running on port 8000, close its window —
   the app moved to port 8321.)
2. In OBS, in the scene you record with, add a **Browser Source**:
   - URL: `http://localhost:8321/?obs=1` — the `?obs=1` opens the app
     straight in Play Mode, so no clicking is needed in OBS.
   - Width **1920**, Height **1080**.
   - Tick **"Refresh browser when scene becomes active"** so OBS reloads
     the page instead of showing a stale / blank load if the server was
     not up yet when OBS first tried.
   - Make sure this source is the **topmost** source in the scene, and
     hide or remove any Display Capture / Window Capture underneath it —
     otherwise the desktop shows through around it.
   - Right-click the source → Transform → **Fit to Screen**, so it fills
     the 1920×1080 canvas exactly.
3. Click the source, then press **Interact** if you need to change song or
   BPM from inside OBS. Otherwise set the song/BPM in your browser first —
   OBS shows the same page.
4. Pick a song, set your BPM, press Play (Space works too), and record.
   Browsers block sound autoplay, so Play always needs one click.
5. Test 30 seconds first: check the hat flash lines up with the hat sound
   before recording a full song.

### If the picture and the sound don't line up

The app already corrects the visuals by your audio device's measured
output latency (shown next to "Real kit loaded ✓" as `latency ~Xms`).
If it still looks early or late — OBS adds its own audio delay — use the
**Sync** slider in the top bar: + delays the visuals, − makes them earlier.
Nudge it 25ms at a time while a hat pattern plays until the flash and the
note crossing the hit line land exactly on the sound you hear. It saves
automatically.

Tip: keep the browser window at 1920×1080 — the recording is only as sharp as the browser size.

## Sounds

The real kit is the Sonic Pi acoustic drum kit (CC0, public domain) — `assets/samples/*.wav`,
trimmed for this app. If a sample ever fails to load, the app synthesizes that drum
with Web Audio instead, so playback never goes silent.

## Files

- `index.html` — the app page
- `css/style.css` — all styling
- `js/patterns.js` — drum definitions + starter patterns, fills and songs
- `js/audio.js` — audio engine (samples + synth fallback)
- `js/app.js` — editor, song builder, scheduler, scrolling lanes, kit display
- `assets/samples/` — real drum samples (WAV)

## No build step

Plain HTML / CSS / vanilla JS — no Node, no npm, no bundler. Edit a file, refresh the browser.

## v1 limits (on purpose)

- No video export yet — record with OBS (that's the v1 workflow).
- No mic / scoring — that's a v2 idea.
- Patterns are 1 bar (16 steps) each; songs are chains of 1-bar blocks.
- Saves live in your browser (localStorage). Use **Export JSON** for a backup.
