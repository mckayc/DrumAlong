// DrumAlong v1 — UI, editor, song builder, scheduler, scrolling lanes + kit
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'drumalong-v1';
  const audio = new DrumAudio();

  // ---------- State ----------
  let patterns = {};   // id -> pattern
  let songs = [];      // [{id, name, blocks:[{patternId, repeats}]}]
  let currentSongId = null;
  let editingPatternId = 'rock';
  let bpm = 120;
  let swing = 0;       // 0-60 (%)
  let syncOffsetMs = 0; // manual visual delay, ms (+ = visuals later). Saved.
  let limbsOn = true;   // show R/L/F sticking on notes, kit badges, editor cells
  let leftHanded = false;
  const stickingCache = {}; // pattern id + handedness -> computeSticking result
  function getSticking(pattern) {
    const key = pattern.id + (leftHanded ? ':L' : ':R');
    if (!stickingCache[key]) stickingCache[key] = computeSticking(pattern, leftHanded);
    return stickingCache[key];
  }
  function clearStickingCache() { for (const k of Object.keys(stickingCache)) delete stickingCache[k]; }
  let isPlaying = false;
  let loopSong = true;
  let countIn = true;
  // Practice Focus — generates a practice sequence instead of playing the
  // song as written. mode: 'song' (play my song as-is), 'patterns' (many
  // pattern bars before each fill), 'fills' (few pattern bars, fills often).
  let practice = {
    mode: 'song',
    basePatternId: 'rock',
    barsBeforeFill: 8,
    fillsPerPattern: 2,
    fillIds: [], // empty = all fills in the library
  };
  let activePracticeMode = 'song'; // the mode the current playback was started with
  // Speed Trainer — start slow, get faster every full loop until the target.
  let speedTrainer = { enabled: false, from: 70, to: 120, step: 5 };

  // Scheduler state
  let queue = [];      // expanded bars: [{pattern, blockLabel, barInBlock, blockIndex}]
  let queueIndex = 0;  // next bar to schedule
  let stepInBar = 0;   // next 16th to schedule (0..15)
  let nextNoteTime = 0;
  let timerId = null;
  let visualEvents = []; // {time, drumId, fired}
  // Visual scheduler runs AHEAD of the audio scheduler: audio is only
  // scheduled ~0.15s ahead (for tight timing), but the lanes need to show
  // ~2 bars of upcoming notes. These pointers mirror the audio ones, using
  // the same step durations, so visual times match audio times exactly.
  let visualQueueIndex = 0;
  let visualStepInBar = 0;
  let visualNextTime = 0;
  let minNoteGapSteps = 2; // smallest step-gap between hits on one drum, in the song playing
  // How far ahead the lanes show, in bars. Lower = notes more spread out
  // (they have less distance to cover, so the gaps between them grow);
  // higher = more notes on screen at once, but denser. Adjustable in the
  // top bar ("Look-ahead" slider). Default 1 bar — at 2 bars, 8th-note hats
  // sat only 19px apart while the notes were 22px tall, so they merged
  // into one solid column (the bunching in McKay's 60 BPM screenshot).
  let visualLeadBars = 1;
  let startTime = 0;
  let totalBarsPlayed = 0;
  let previewOnly = false;

  // ---------- Persistence ----------
  function save() {
    try {
      clearStickingCache(); // patterns may have changed; sticking is recomputed
      localStorage.setItem(STORE_KEY, JSON.stringify({ patterns, songs, currentSongId, bpm, syncOffsetMs, visualLeadBars, practice, limbsOn, leftHanded, speedTrainer }));
      $('saveStatus').textContent = 'Saved ✓ ' + new Date().toLocaleTimeString();
    } catch (e) { $('saveStatus').textContent = 'Could not save (browser storage blocked)'; }
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (data.patterns && data.songs) {
        patterns = data.patterns; songs = data.songs;
        currentSongId = data.currentSongId || songs[0].id;
        bpm = data.bpm || 120;
        syncOffsetMs = data.syncOffsetMs || 0;
        visualLeadBars = data.visualLeadBars || 1;
        if (data.practice && ['song', 'patterns', 'fills'].includes(data.practice.mode)) {
          practice = { ...practice, ...data.practice };
        }
        if (typeof data.limbsOn === 'boolean') limbsOn = data.limbsOn;
        if (typeof data.leftHanded === 'boolean') leftHanded = data.leftHanded;
        if (data.speedTrainer) speedTrainer = { ...speedTrainer, ...data.speedTrainer };
        return true;
      }
    } catch (e) { /* fall through to starter library */ }
    return false;
  }
  function resetToStarter() {
    patterns = {};
    for (const p of STARTER_PATTERNS) patterns[p.id] = normalizePattern(clone(p));
    songs = clone(STARTER_SONGS);
    currentSongId = songs[0].id;
    editingPatternId = 'rock';
    practice = {
      mode: 'song',
      basePatternId: 'rock',
      barsBeforeFill: 8,
      fillsPerPattern: 2,
      fillIds: Object.values(patterns).filter(p => p.kind === 'fill').map(p => p.id),
    };
    save();
  }

  function currentSong() {
    return songs.find(s => s.id === currentSongId) || songs[0];
  }
  function editingPattern() {
    return patterns[editingPatternId] || patterns['rock'];
  }

  // ---------- Kit SVG (top-down) ----------
  // Top-down layout matching McKay's kit photo:
  // crash top-left, ride top-right, rack toms top-centre, hi-hat mid-left,
  // snare centre-left, floor tom centre-right, kick bottom-centre
  // (player sits below the kick).
  const KIT_POS = {
    'crash':     { x: 95,  y: 62,  r: 46 },
    'hat-open':  { x: 82,  y: 198, r: 40 },
    'hat-closed':{ x: 82,  y: 198, r: 40 },
    'tom-hi':    { x: 232, y: 82,  r: 36 },
    'tom-mid':   { x: 368, y: 82,  r: 36 },
    'tom-lo':    { x: 462, y: 202, r: 42 },
    'snare':     { x: 205, y: 202, r: 44 },
    'kick':      { x: 305, y: 258, r: 54 },
    'ride':      { x: 505, y: 62,  r: 44 },
  };
  const YOU_POS = { x: 305, y: 368, r: 11 };
  function buildKit() {
    const seen = new Set();
    let parts = ['<svg viewBox="0 0 600 380" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Top-down drum kit">'];
    for (const drum of DRUMS) {
      const pos = KIT_POS[drum.id];
      if (!pos) continue;
      // Hats share one pad — draw it once.
      if (drum.id === 'hat-open') continue;
      const key = drum.id === 'hat-closed' ? 'hat' : drum.id;
      if (seen.has(key)) continue;
      seen.add(key);
      const label = drum.id === 'hat-closed' ? 'Hi-Hat' : drum.label;
      // Limb badge (top-right of the pad): shows R / L / F for the hit
      // currently flashing, so you can see which limb to use at a glance.
      const bx = pos.x + pos.r * 0.62, by = pos.y - pos.r * 0.62;
      parts.push(
        `<g id="kit-${key}" class="kit-hit" style="color:${drum.color}">` +
        `<circle cx="${pos.x}" cy="${pos.y}" r="${pos.r}" fill="#1a232e" stroke="${drum.color}" stroke-width="3"/>` +
        `<circle class="kit-inner" cx="${pos.x}" cy="${pos.y}" r="${Math.max(8, pos.r - 22)}" fill="none" stroke="${drum.color}" stroke-width="1.5" opacity="0.55"/>` +
        `<text x="${pos.x}" y="${pos.y + pos.r + 20}" text-anchor="middle" fill="#e8eef4" font-size="15" font-weight="600">${label}</text>` +
        `<g class="limb-badge" id="limb-${key}" opacity="0"><circle cx="${bx}" cy="${by}" r="13" fill="#0ea5e9" stroke="#e8eef4" stroke-width="1.5"/><text x="${bx}" y="${by + 4}" text-anchor="middle" fill="#fff" font-size="13" font-weight="700"></text></g>` +
        `</g>`
      );
    }
    // Throne / player position, for orientation — below the kick, clear of its label
    parts.push(`<circle cx="${YOU_POS.x}" cy="${YOU_POS.y}" r="${YOU_POS.r}" fill="#26313d" stroke="#93a3b3" stroke-width="2"/><text x="${YOU_POS.x}" y="${YOU_POS.y + 4}" text-anchor="middle" fill="#93a3b3" font-size="9">YOU</text>`);
    parts.push('</svg>');
    $('kitWrap').innerHTML = parts.join('');
  }
  // Rapid repeats: the old flash lasted 130ms, but 16th notes at 128–140 BPM
  // are only ~107–117ms apart — and adding a CSS class that is already on
  // does nothing, so the second hit's flash never showed at all. Three
  // layers now, so every hit reads even when they overlap in time:
  const hitCounts = {};
  function flashKit(drumId, limb) {
    const key = drumId === 'hat-open' ? 'hat' : (drumId === 'hat-closed' ? 'hat' : drumId);
    const el = document.getElementById('kit-' + key);
    if (!el) return;
    // Limb badge: show which limb plays this hit (R / L / F).
    if (limbsOn && limb) {
      const badge = document.getElementById('limb-' + key);
      if (badge) {
        badge.querySelector('text').textContent = limb;
        badge.setAttribute('opacity', '1');
        clearTimeout(badge._timer);
        badge._timer = setTimeout(() => badge.setAttribute('opacity', '0'), 220);
      }
    }
    // 1) Pad flash — remove the class, force a reflow, re-add it, so the
    // flash restarts on every hit instead of being ignored while it is on.
    el.classList.remove('hit');
    void el.getBoundingClientRect();
    el.classList.add('hit');
    clearTimeout(el._hitTimer);
    el._hitTimer = setTimeout(() => el.classList.remove('hit'), 110);
    // 2) Alternating inner-circle pulse — every other hit pulses the inner
    // circle instead, so two hits in a row look different from each other.
    hitCounts[key] = (hitCounts[key] || 0) + 1;
    const inner = el.querySelector('.kit-inner');
    if (inner && hitCounts[key] % 2 === 0) {
      inner.classList.remove('hit-inner');
      void inner.getBoundingClientRect();
      inner.classList.add('hit-inner');
      clearTimeout(inner._hitTimer);
      inner._hitTimer = setTimeout(() => inner.classList.remove('hit-inner'), 110);
    }
    // 3) Ripple ring — every hit spawns its own expanding ring, which fades
    // over ~0.4s. Rings are independent, so even hits 100ms apart each get
    // a visible event that can overlap the previous one in time.
    const posKey = (drumId === 'hat-open' || drumId === 'hat-closed') ? 'hat-closed' : drumId;
    const pos = KIT_POS[posKey];
    if (pos) {
      const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      ring.setAttribute('cx', pos.x);
      ring.setAttribute('cy', pos.y);
      ring.setAttribute('r', pos.r);
      ring.setAttribute('class', 'kit-ring');
      el.appendChild(ring);
      setTimeout(() => ring.remove(), 400);
    }
  }

  // ---------- Scrolling lanes (canvas) ----------
  const canvas = $('laneCanvas');
  const ctx2d = canvas.getContext('2d');
  const HIT_Y = 360;
  // The clock the visuals run on. The Web Audio clock says when a sound is
  // *scheduled*, but the sound reaches your ears / OBS later — the audio
  // device's output latency (often 20–100ms on Windows, more through OBS).
  // If visuals used the raw clock, the flash and the note would hit the line
  // BEFORE you heard the drum. So visuals run on (clock − output latency),
  // plus the manual Sync slider, so a note crosses the hit line when the
  // sound is actually heard. Both the lanes and the kit flash use this clock,
  // so they stay together with each other as well as with the audio.
  function visualNow() {
    if (!audio.ctx) return 0;
    const latency = audio.ctx.outputLatency || audio.ctx.baseLatency || 0;
    return audio.ctx.currentTime - latency - syncOffsetMs / 1000;
  }
  function drawLanes() {
    const W = canvas.width, H = canvas.height;
    const now = visualNow();
    const secPerBeat = 60 / bpm;
    const barDur = secPerBeat * 4;
    const leadDur = visualLeadBars * barDur; // how far ahead notes are shown
    const TOP_Y = 56; // notes appear below the lane labels (and the HTML heading)
    // Adaptive note height, from the actual density of the song playing:
    // the on-screen gap between two hits is (gap in steps ÷ lead) × travel.
    // Shrink the notes so that gap never disappears — even 16th-note trap
    // hats at max look-ahead stay separate — but don't shrink them for a
    // sparse pattern (8th-note hats stay full-size).
    const gapPx = (minNoteGapSteps * (barDur / 16) / leadDur) * (HIT_Y - TOP_Y);
    const noteH = Math.max(8, Math.min(22, gapPx * 0.72));
    ctx2d.clearRect(0, 0, W, H);
    // Background
    ctx2d.fillStyle = '#05080b';
    ctx2d.fillRect(0, 0, W, H);
    const laneW = W / PLAYER_LANES.length;
    // Lane separators + labels, drawn below the "SCROLLING BEATS" heading.
    // Lanes run left to right in the same order as the drums sit in the
    // top-down kit, so each lane sits under its drum.
    ctx2d.font = '600 11px Inter, system-ui, sans-serif';
    ctx2d.textAlign = 'center';
    PLAYER_LANES.forEach((lane, i) => {
      const x = i * laneW;
      ctx2d.fillStyle = i % 2 === 0 ? '#0a0f15' : '#0d1219';
      ctx2d.fillRect(x, 0, laneW, H);
      ctx2d.strokeStyle = '#1c2632';
      ctx2d.beginPath(); ctx2d.moveTo(x, 0); ctx2d.lineTo(x, H); ctx2d.stroke();
      ctx2d.fillStyle = lane.color;
      ctx2d.fillText(lane.label, x + laneW / 2, 48);
    });
    // Hit line + a small label at its right end (no long caption under it —
    // a note sitting on the line used to cover that text).
    ctx2d.strokeStyle = '#38bdf8';
    ctx2d.lineWidth = 3;
    ctx2d.beginPath(); ctx2d.moveTo(0, HIT_Y); ctx2d.lineTo(W, HIT_Y); ctx2d.stroke();
    ctx2d.lineWidth = 1;
    ctx2d.fillStyle = '#38bdf8';
    ctx2d.font = '700 10px Inter, system-ui, sans-serif';
    ctx2d.textAlign = 'right';
    ctx2d.fillText('HIT', W - 8, HIT_Y - 8);
    ctx2d.textAlign = 'center';

    if (!isPlaying && visualEvents.length === 0) {
      ctx2d.fillStyle = '#93a3b3';
      ctx2d.font = '16px Inter, system-ui, sans-serif';
      ctx2d.fillText('Press Play — notes will scroll down to the hit line', W / 2, 200);
      return;
    }
    // Fire kit flashes whose time has come
    for (const ev of visualEvents) {
      if (!ev.fired && audio.ctx && now >= ev.time) { ev.fired = true; flashKit(ev.drumId, ev.limb); }
    }
    // Draw upcoming notes, up to ~2 bars ahead, so the lanes always look full.
    for (const ev of visualEvents) {
      const dt = ev.time - now;
      if (dt < -0.08 || dt > leadDur) continue;
      const lane = laneOf(ev.drumId);
      if (lane < 0) continue;
      const drum = DRUMS.find(d => d.id === ev.drumId);
      const y = HIT_Y - (dt / leadDur) * (HIT_Y - TOP_Y);
      const x = lane * laneW + 6;
      const w = laneW - 12;
      ctx2d.beginPath();
      ctx2d.roundRect(x, y - noteH / 2, w, noteH, 6);
      if (ev.drumId === 'hat-open') {
        // Open hat shares the hi-hat lane — draw it hollow so it reads
        // as different from a closed hat hit in the same lane.
        ctx2d.fillStyle = '#05080b';
        ctx2d.fill();
        ctx2d.strokeStyle = drum.color;
        ctx2d.lineWidth = 2;
        ctx2d.stroke();
        ctx2d.lineWidth = 1;
        ctx2d.fillStyle = drum.color;
      } else {
        ctx2d.fillStyle = drum.color;
        ctx2d.fill();
        ctx2d.fillStyle = 'rgba(0,0,0,0.55)';
      }
      if (noteH >= 14) {
        ctx2d.font = '700 11px Inter, system-ui, sans-serif';
        // With limb labels on, the note shows which limb plays it (R/L/F)
        // — the lane label already says which drum it is.
        ctx2d.fillText(limbsOn && ev.limb ? ev.limb : drum.short.slice(0, 4), x + w / 2, y + 4);
      } else if (noteH >= 10 && limbsOn && ev.limb) {
        ctx2d.font = '700 10px Inter, system-ui, sans-serif';
        ctx2d.fillText(ev.limb, x + w / 2, y + 3.5);
      }
    }
    // Drop events older than 0.5s
    visualEvents = visualEvents.filter(ev => ev.time > now - 0.5);
  }
  function animationLoop() {
    // Top up the visual queue here too, not only in the 25ms timer:
    // timers get throttled when a tab / OBS browser source is in the
    // background, but frames keep the lanes fed while the page is visible.
    if (isPlaying) scheduleVisualAhead();
    drawLanes();
    requestAnimationFrame(animationLoop);
  }

  // ---------- Scheduler ----------
  function expandSong(song) {
    const out = [];
    song.blocks.forEach((block, blockIndex) => {
      const pat = patterns[block.patternId];
      if (!pat) return;
      for (let r = 0; r < (block.repeats || 1); r++) {
        out.push({ pattern: pat, blockIndex, barInBlock: r + 1, blockRepeats: block.repeats || 1 });
      }
    });
    return out;
  }
  // Practice Focus queue: the base pattern repeated N bars, then a fill,
  // then the pattern again, then the next fill — cycling through the chosen
  // fills. Patterns focus = many bars (default 8) so the groove sinks in;
  // Fills focus = few bars (default 2) so fills come around constantly.
  function buildPracticeQueue() {
    const base = patterns[practice.basePatternId] || patterns['rock'];
    const allFills = Object.values(patterns).filter(p => p.kind === 'fill');
    const chosen = (practice.fillIds && practice.fillIds.length
      ? practice.fillIds.map(id => patterns[id]).filter(p => p && p.kind === 'fill')
      : allFills);
    const fills = chosen.slice(0, Math.max(1, practice.fillsPerPattern));
    const bars = Math.max(1, Math.min(16, practice.barsBeforeFill || 1));
    const out = [];
    const pushPattern = (blockIndex) => {
      for (let r = 0; r < bars; r++) {
        out.push({ pattern: base, blockIndex, barInBlock: r + 1, blockRepeats: bars });
      }
    };
    if (fills.length === 0) { pushPattern(0); return out; }
    fills.forEach((fill, fi) => {
      pushPattern(fi * 2);
      out.push({ pattern: fill, blockIndex: fi * 2 + 1, barInBlock: 1, blockRepeats: 1 });
    });
    return out;
  }
  // Smallest gap (in 16th steps) between two hits on the same drum, anywhere
  // in the queued song. Drives the adaptive note height in the lanes.
  function computeMinGapSteps() {
    let minGap = 16;
    for (const bar of queue) {
      for (const drum of DRUMS) {
        const hits = (bar.pattern.steps[drum.id] || []).slice().sort((a, b) => a - b);
        for (let i = 1; i < hits.length; i++) minGap = Math.min(minGap, hits[i] - hits[i - 1]);
      }
    }
    return minGap === 16 ? 2 : Math.max(1, minGap);
  }
  function stepDuration(step) {
    // Swing: delay odd 16ths (the "e" and "a") by a fraction of one 16th.
    const base = (60 / bpm) / 4;
    if (step % 2 === 1 && swing > 0) return base * (1 + swing / 100);
    return base;
  }
  function scheduleStep(step, time, pattern) {
    // Audio only — visuals are scheduled separately, further ahead (see below).
    for (const drum of DRUMS) {
      const hits = pattern.steps[drum.id] || [];
      if (!hits.includes(step)) continue;
      const opts = {};
      if (drum.id === 'kick' && pattern.kickAlt) opts.sample = pattern.kickAlt;
      // Tiny humanization on velocity only — timing stays tight for learning.
      opts.velocity = 0.92 + Math.random() * 0.08;
      audio.play(drum.id, time, opts);
    }
  }
  // Push visual events for every hit in one 16th step, at its predicted time.
  function scheduleVisualStep(step, time, pattern) {
    const sticking = limbsOn ? getSticking(pattern) : null;
    for (const drum of DRUMS) {
      if ((pattern.steps[drum.id] || []).includes(step)) {
        visualEvents.push({ time, drumId: drum.id, fired: false, limb: sticking ? (sticking[drum.id] || {})[step] : undefined });
      }
    }
  }
  // Keep ~2 bars of notes queued for the lanes, ahead of the audio scheduler.
  // Uses the same step durations and the same bar order, so a note's visual
  // time is exactly its audio time.
  function scheduleVisualAhead() {
    if (!audio.ctx) return;
    const barDur = (60 / bpm) * 4;
    const horizon = audio.ctx.currentTime + visualLeadBars * barDur + 0.2;
    while (visualNextTime < horizon) {
      if (visualQueueIndex >= queue.length) {
        if (loopSong && !previewOnly) { visualQueueIndex = 0; }
        else return;
      }
      const bar = queue[visualQueueIndex];
      scheduleVisualStep(visualStepInBar, visualNextTime, bar.pattern);
      visualNextTime += stepDuration(visualStepInBar);
      visualStepInBar++;
      if (visualStepInBar >= 16) { visualStepInBar = 0; visualQueueIndex++; }
    }
  }
  function schedulerTick() {
    if (!isPlaying || !audio.ctx) return;
    scheduleVisualAhead();
    const ahead = audio.ctx.currentTime + 0.15;
    while (nextNoteTime < ahead) {
      if (queueIndex >= queue.length) {
        // Speed Trainer keeps looping even if Loop is off — it needs
        // another pass to get faster.
        if ((loopSong || speedTrainer.enabled) && !previewOnly) {
          queueIndex = 0; totalBarsPlayed = 0;
          if (speedTrainer.enabled && bpm < speedTrainer.to) {
            bpm = Math.min(speedTrainer.to, bpm + speedTrainer.step);
            $('rngBpm').value = bpm;
            $('bpmValue').textContent = bpm;
            $('trainerHint').textContent = `Speed trainer: now ${bpm} BPM${bpm >= speedTrainer.to ? ' — target reached, holding here' : ' → target ' + speedTrainer.to + ' BPM'}`;
          }
        }
        else { stopPlayback(); return; }
      }
      const bar = queue[queueIndex];
      scheduleStep(stepInBar, nextNoteTime, bar.pattern);
      // Advance
      const dur = stepDuration(stepInBar);
      nextNoteTime += dur;
      stepInBar++;
      if (stepInBar >= 16) {
        stepInBar = 0;
        queueIndex++;
        totalBarsPlayed++;
        updateNowPlaying();
      }
    }
  }
  function updateNowPlaying() {
    const song = currentSong();
    const bar = queue[Math.min(queueIndex, queue.length - 1)];
    const nextBar = queue[queueIndex + 1] || queue[0];
    if (previewOnly) {
      $('nowPattern').textContent = bar ? bar.pattern.name : 'Preview';
    } else if (activePracticeMode === 'song') {
      $('nowPattern').textContent = song.name;
    } else {
      const base = patterns[practice.basePatternId];
      const focus = activePracticeMode === 'patterns' ? 'Patterns focus' : 'Fills focus';
      $('nowPattern').textContent = `Practice: ${base ? base.name : ''} — ${focus}`;
    }
    if (bar) {
      $('nowBlock').textContent = `${bar.pattern.name} — bar ${bar.barInBlock} of ${bar.blockRepeats}`;
      $('nowBar').textContent = `Bar ${totalBarsPlayed + 1} of ${queue.length} in this pass`;
      $('nowNext').textContent = nextBar && nextBar !== bar ? `Next: ${nextBar.pattern.name}` : '';
    }
  }

  async function startPlayback(previewPattern) {
    audio.ensureContext();
    if (audio.loadState === 'not-started' || audio.loadState === 'loading') {
      $('audioStatus').textContent = 'Loading drum kit…';
      await audio.loadSamples();
      updateAudioStatus();
    }
    const song = currentSong();
    previewOnly = !!previewPattern;
    activePracticeMode = previewOnly ? 'song' : practice.mode;
    queue = previewOnly ? [{ pattern: previewPattern, blockIndex: 0, barInBlock: 1, blockRepeats: 1 }]
                        : (practice.mode === 'song' ? expandSong(song) : buildPracticeQueue());
    if (queue.length === 0) { alert('This song has no blocks yet — add a pattern block below.'); return; }
    // Speed Trainer: start at the "from" tempo; each full loop gets faster.
    if (speedTrainer.enabled && !previewOnly) {
      bpm = Math.max(40, Math.min(200, speedTrainer.from));
      $('rngBpm').value = bpm;
      $('bpmValue').textContent = bpm;
      $('trainerHint').textContent = `Speed trainer: starting at ${bpm} BPM, +${speedTrainer.step} per loop → target ${speedTrainer.to} BPM`;
    }
    minNoteGapSteps = computeMinGapSteps();
    queueIndex = 0; stepInBar = 0; totalBarsPlayed = 0;
    visualEvents = [];
    visualQueueIndex = 0; visualStepInBar = 0;
    const now = audio.ctx.currentTime;
    if (countIn && !previewOnly) {
      // 1 bar count-in: closed hat on each beat, then the song starts.
      nextNoteTime = now + 0.1;
      for (let b = 0; b < 4; b++) {
        audio.play('hat-closed', nextNoteTime + b * (60 / bpm), { velocity: 0.7 });
        visualEvents.push({ time: nextNoteTime + b * (60 / bpm), drumId: 'hat-closed', fired: false, limb: 'R' });
      }
      nextNoteTime += 4 * (60 / bpm);
      $('nowBlock').textContent = 'Count-in — 1 · 2 · 3 · 4 …';
    } else {
      nextNoteTime = now + 0.1;
    }
    visualNextTime = nextNoteTime;
    startTime = nextNoteTime;
    isPlaying = true;
    $('btnPlay').textContent = '⏸ Pause';
    updateNowPlaying();
    timerId = setInterval(schedulerTick, 25);
    schedulerTick();
  }
  function stopPlayback() {
    isPlaying = false;
    if (timerId) { clearInterval(timerId); timerId = null; }
    $('btnPlay').textContent = '▶ Play';
    $('nowBlock').textContent = 'Stopped — press Play to go again';
    visualEvents = [];
  }
  function togglePlay() {
    if (isPlaying) { stopPlayback(); }
    else { startPlayback(null); }
  }
  function updateAudioStatus() {
    const el = $('audioStatus');
    // Show the measured audio latency — it is what the visuals are
    // corrected by, so if sync still looks off, this number is the clue.
    const latMs = audio.ctx ? Math.round(((audio.ctx.outputLatency || audio.ctx.baseLatency || 0)) * 1000) : null;
    const lat = latMs === null ? '' : ` · latency ~${latMs}ms`;
    if (audio.loadState === 'ready') { el.textContent = 'Real kit loaded ✓' + lat; el.className = 'status ok'; }
    else if (audio.loadState === 'partial') { el.textContent = 'Some samples missing — synth fallback in use' + lat; el.className = 'status warn'; }
    else { el.textContent = 'Kit not loaded yet'; el.className = 'status'; }
  }
  audio.onLoad = updateAudioStatus;

  // ---------- Editor grid ----------
  function buildGrid() {
    const pat = editingPattern();
    const table = $('gridTable');
    let html = '<tr><th></th>';
    for (let s = 0; s < 16; s++) {
      const beat = Math.floor(s / 4) + 1;
      html += `<th class="step-head ${s % 4 === 0 ? 'beat' : ''}">${s % 4 === 0 ? beat : '·'}</th>`;
    }
    html += '</tr>';
    const sticking = limbsOn ? getSticking(pat) : null;
    for (const drumId of EDITOR_ORDER) {
      const drum = DRUMS.find(d => d.id === drumId);
      html += `<tr><td class="drum-label"><button class="small" data-drum="${drum.id}" style="border:none;background:none;padding:0;cursor:pointer"><span class="dot" style="background:${drum.color}"></span>${drum.label}</button></td>`;
      for (let s = 0; s < 16; s++) {
        const on = (pat.steps[drumId] || []).includes(s);
        const limb = on && sticking ? (sticking[drumId] || {})[s] || '' : '';
        html += `<td><button class="cell ${on ? 'on' : ''} ${s % 4 === 0 ? 'beat-start' : ''}" style="--cell-color:${drum.color}" data-drum="${drumId}" data-step="${s}" aria-label="${drum.label} step ${s + 1}${limb ? ' (' + limb + ')' : ''}">${limb}</button></td>`;
      }
      html += '</tr>';
    }
    table.innerHTML = html;
    // Click handlers
    table.querySelectorAll('button.cell').forEach(btn => {
      btn.addEventListener('click', () => {
        const drumId = btn.dataset.drum;
        const step = Number(btn.dataset.step);
        const arr = editingPattern().steps[drumId];
        const i = arr.indexOf(step);
        if (i >= 0) arr.splice(i, 1); else arr.push(step);
        arr.sort((a, b) => a - b);
        clearStickingCache(); // sticking depends on the whole pattern
        buildGrid(); // re-render so limb letters update
        save();
      });
    });
    table.querySelectorAll('button[data-drum].small').forEach(btn => {
      btn.addEventListener('click', () => {
        audio.ensureContext();
        if (audio.loadState === 'not-started') audio.loadSamples().then(updateAudioStatus);
        audio.play(btn.dataset.drum);
      });
    });
  }

  // ---------- Song builder UI ----------
  function refreshSelects() {
    const selPat = $('selPattern');
    selPat.innerHTML = Object.values(patterns).map(p =>
      `<option value="${p.id}" ${p.id === editingPatternId ? 'selected' : ''}>${p.name}${p.kind === 'fill' ? ' (fill)' : ''}${p.source === 'community' ? ' · community' : ''}</option>`).join('');
    $('txtPatternName').value = editingPattern().name;
    $('chkIsFill').checked = editingPattern().kind === 'fill';

    const selSong = $('selSong');
    selSong.innerHTML = songs.map(s =>
      `<option value="${s.id}" ${s.id === currentSongId ? 'selected' : ''}>${s.name}</option>`).join('');
    $('txtSongName').value = currentSong().name;

    const selAdd = $('selAddPattern');
    selAdd.innerHTML = Object.values(patterns).map(p =>
      `<option value="${p.id}">${p.name}${p.kind === 'fill' ? ' (fill)' : ''}${p.source === 'community' ? ' · community' : ''}</option>`).join('');
  }
  function renderSongList() {
    const song = currentSong();
    const list = $('songList');
    const totalBars = song.blocks.reduce((n, b) => n + (b.repeats || 1), 0);
    const mins = (totalBars * 4 * 60 / bpm / 60).toFixed(1);
    $('songMeta').textContent = `${totalBars} bars · about ${mins} min at ${bpm} BPM`;
    list.innerHTML = song.blocks.map((block, i) => {
      const pat = patterns[block.patternId];
      const name = pat ? pat.name : '(missing pattern)';
      return `<li data-index="${i}">
        <span class="block-name">${i + 1}. ${name}</span>
        <span class="block-meta">× ${block.repeats || 1} ${pat && pat.kind === 'fill' ? '· fill' : ''}</span>
        <span style="flex:1"></span>
        <button class="small" data-act="up" data-i="${i}">↑</button>
        <button class="small" data-act="down" data-i="${i}">↓</button>
        <button class="small danger" data-act="del" data-i="${i}">Remove</button>
      </li>`;
    }).join('') || '<li>No blocks yet — add one above.</li>';
    list.querySelectorAll('button[data-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.i);
        const act = btn.dataset.act;
        if (act === 'del') song.blocks.splice(i, 1);
        if (act === 'up' && i > 0) [song.blocks[i - 1], song.blocks[i]] = [song.blocks[i], song.blocks[i - 1]];
        if (act === 'down' && i < song.blocks.length - 1) [song.blocks[i + 1], song.blocks[i]] = [song.blocks[i], song.blocks[i + 1]];
        save(); renderSongList();
      });
    });
  }

  // ---------- Practice Focus UI ----------
  function refreshFocusUI() {
    document.querySelectorAll('#focusButtons button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.focus === practice.mode);
    });
    const isSong = practice.mode === 'song';
    $('focusControls').style.opacity = isSong ? '0.45' : '1';
    $('focusControls').style.pointerEvents = isSong ? 'none' : 'auto';
    $('focusHint').textContent = isSong
      ? 'Playing your song exactly as listed above.'
      : (practice.mode === 'patterns'
        ? `Patterns focus: ${practice.barsBeforeFill} bars of the pattern, then a fill, cycling ${Math.max(1, practice.fillsPerPattern)} fill(s).`
        : `Fills focus: only ${practice.barsBeforeFill} bar(s) of the pattern, then a fill — fills come around constantly.`);
    const sel = $('selFocusPattern');
    sel.innerHTML = Object.values(patterns).filter(p => p.kind === 'pattern').map(p =>
      `<option value="${p.id}" ${p.id === practice.basePatternId ? 'selected' : ''}>${p.name}</option>`).join('');
    $('numFocusBars').value = practice.barsBeforeFill;
    $('numFocusFills').value = practice.fillsPerPattern;
    const fills = Object.values(patterns).filter(p => p.kind === 'fill');
    const checked = (practice.fillIds && practice.fillIds.length) ? practice.fillIds : fills.map(f => f.id);
    $('focusFillList').innerHTML = fills.map(f =>
      `<label style="display:flex;gap:5px;align-items:center;font-size:14px"><input type="checkbox" data-fill="${f.id}" ${checked.includes(f.id) ? 'checked' : ''}> ${f.name}</label>`).join('')
      || '<span class="status">No fills yet — save a pattern as a fill in the editor below.</span>';
    $('focusFillList').querySelectorAll('input[data-fill]').forEach(box => {
      box.addEventListener('change', () => {
        practice.fillIds = [...$('focusFillList').querySelectorAll('input[data-fill]:checked')].map(b => b.dataset.fill);
        save();
      });
    });
  }

  // ---------- Community patterns (GitHub patterns/ folder) ----------
  // The patterns/ folder is the shared library: one JSON file per pattern
  // or fill, listed in patterns/index.json. Files are merged in at startup
  // (new ids only — your saved library always wins for the same id), so a
  // pattern someone contributes on GitHub shows up in the app. If the app
  // is opened as file:// the fetch fails silently and the built-in
  // starters are all you get.
  async function loadCommunityPatterns() {
    try {
      const res = await fetch('patterns/index.json');
      if (!res.ok) return;
      const manifest = await res.json();
      let added = 0;
      for (const file of manifest.patterns || []) {
        try {
          const r = await fetch('patterns/' + file);
          if (!r.ok) continue;
          const p = await r.json();
          if (!p.id || patterns[p.id]) continue;
          const pat = normalizePattern(p);
          pat.source = 'community';
          patterns[p.id] = pat;
          added++;
        } catch (e) { /* one bad file must not break the rest */ }
      }
      if (added > 0) {
        refreshSelects(); buildGrid(); renderSongList(); refreshFocusUI();
        $('saveStatus').textContent = `Loaded ${added} community pattern(s) from patterns/ ✓`;
      }
    } catch (e) { /* offline or file:// — built-ins only */ }
  }

  // ---------- Wiring ----------
  function init() {
    if (!load()) resetToStarter();
    loadCommunityPatterns();
    buildKit();
    refreshSelects();
    buildGrid();
    renderSongList();
    refreshFocusUI();
    $('rngBpm').value = bpm;
    $('bpmValue').textContent = bpm;
    $('rngSwing').value = swing;
    $('swingValue').textContent = swing + '%';
    $('rngSync').value = syncOffsetMs;
    $('syncValue').textContent = (syncOffsetMs > 0 ? '+' : '') + syncOffsetMs + 'ms';
    $('rngLead').value = visualLeadBars;
    $('leadValue').textContent = visualLeadBars + (visualLeadBars === 1 ? ' bar' : ' bars');
    animationLoop();
    // OBS: opening http://localhost:8321/?obs=1 goes straight to Play Mode,
    // so a Browser Source needs no clicking. (Autoplay with sound is blocked
    // by browsers, so Play itself still needs one click / Space.)
    const params = new URLSearchParams(location.search);
    if (params.has('obs') || params.has('play')) togglePlayMode();

    $('btnPlay').addEventListener('click', togglePlay);
    $('btnStop').addEventListener('click', stopPlayback);
    $('chkCountIn').addEventListener('change', e => { countIn = e.target.checked; });
    $('chkLimbs').checked = limbsOn;
    $('chkLefty').checked = leftHanded;
    $('chkLimbs').addEventListener('change', e => {
      limbsOn = e.target.checked;
      save(); buildGrid(); // editor cells gain/lose their R/L/F letters
    });
    $('chkLefty').addEventListener('change', e => {
      leftHanded = e.target.checked;
      save(); clearStickingCache(); buildGrid();
    });
    $('chkLoop').addEventListener('change', e => { loopSong = e.target.checked; });
    $('rngBpm').addEventListener('input', e => {
      bpm = Number(e.target.value);
      $('bpmValue').textContent = bpm;
      renderSongList(); save();
    });
    $('rngSwing').addEventListener('input', e => {
      swing = Number(e.target.value);
      $('swingValue').textContent = swing + '%';
    });
    $('rngSync').addEventListener('input', e => {
      syncOffsetMs = Number(e.target.value);
      $('syncValue').textContent = (syncOffsetMs > 0 ? '+' : '') + syncOffsetMs + 'ms';
      save();
    });
    $('rngLead').addEventListener('input', e => {
      visualLeadBars = Number(e.target.value);
      $('leadValue').textContent = visualLeadBars + (visualLeadBars === 1 ? ' bar' : ' bars');
      save();
    });
    $('rngVol').addEventListener('input', e => {
      audio.ensureContext();
      audio.setVolume(Number(e.target.value) / 100);
    });
    $('selKit').addEventListener('change', e => { audio.kit = e.target.value; });

    $('selSong').addEventListener('change', e => {
      currentSongId = e.target.value;
      $('txtSongName').value = currentSong().name;
      renderSongList(); save();
    });
    $('btnNewSong').addEventListener('click', () => {
      const name = $('txtSongName').value.trim() || 'New Song';
      const id = 'song-' + Date.now();
      songs.push({ id, name, blocks: [{ patternId: 'rock', repeats: 4 }, { patternId: 'rock-fill', repeats: 1 }] });
      currentSongId = id;
      refreshSelects(); renderSongList(); save();
    });
    $('btnRenameSong').addEventListener('click', () => {
      const name = $('txtSongName').value.trim();
      if (name) { currentSong().name = name; refreshSelects(); save(); }
    });
    $('btnDeleteSong').addEventListener('click', () => {
      if (songs.length <= 1) { alert('Keep at least one song.'); return; }
      if (!confirm('Delete song "' + currentSong().name + '"?')) return;
      songs = songs.filter(s => s.id !== currentSongId);
      currentSongId = songs[0].id;
      refreshSelects(); renderSongList(); save();
    });
    $('btnAddBlock').addEventListener('click', () => {
      const song = currentSong();
      song.blocks.push({ patternId: $('selAddPattern').value, repeats: Math.max(1, Math.min(8, Number($('numRepeats').value) || 1)) });
      renderSongList(); save();
    });

    // Practice Focus controls
    document.querySelectorAll('#focusButtons button').forEach(btn => {
      btn.addEventListener('click', () => {
        practice.mode = btn.dataset.focus;
        // Switching focus sets that mode's sensible default for bars —
        // 8 for Patterns, 2 for Fills — and you can still edit it after.
        if (practice.mode === 'patterns') practice.barsBeforeFill = 8;
        if (practice.mode === 'fills') practice.barsBeforeFill = 2;
        save(); refreshFocusUI();
      });
    });
    $('selFocusPattern').addEventListener('change', e => {
      practice.basePatternId = e.target.value;
      save();
    });
    $('numFocusBars').addEventListener('input', e => {
      practice.barsBeforeFill = Math.max(1, Math.min(16, Number(e.target.value) || 1));
      save(); refreshFocusUI();
    });
    $('numFocusFills').addEventListener('input', e => {
      practice.fillsPerPattern = Math.max(1, Math.min(4, Number(e.target.value) || 1));
      save(); refreshFocusUI();
    });

    // Speed Trainer controls
    const refreshTrainerUI = () => {
      $('chkTrainer').checked = speedTrainer.enabled;
      $('numTrainerFrom').value = speedTrainer.from;
      $('numTrainerTo').value = speedTrainer.to;
      $('numTrainerStep').value = speedTrainer.step;
      if (!isPlaying) {
        $('trainerHint').textContent = speedTrainer.enabled
          ? `Starts at ${speedTrainer.from} BPM, +${speedTrainer.step} every full loop until ${speedTrainer.to} BPM.`
          : 'Play at a fixed BPM.';
      }
    };
    refreshTrainerUI();
    $('chkTrainer').addEventListener('change', e => {
      speedTrainer.enabled = e.target.checked;
      save(); refreshTrainerUI();
    });
    $('numTrainerFrom').addEventListener('input', e => {
      speedTrainer.from = Math.max(40, Math.min(200, Number(e.target.value) || 70));
      save(); refreshTrainerUI();
    });
    $('numTrainerTo').addEventListener('input', e => {
      speedTrainer.to = Math.max(40, Math.min(200, Number(e.target.value) || 120));
      save(); refreshTrainerUI();
    });
    $('numTrainerStep').addEventListener('input', e => {
      speedTrainer.step = Math.max(1, Math.min(10, Number(e.target.value) || 5));
      save(); refreshTrainerUI();
    });

    $('selPattern').addEventListener('change', e => {
      editingPatternId = e.target.value;
      refreshSelects(); buildGrid();
    });
    $('btnSavePattern').addEventListener('click', () => {
      const pat = editingPattern();
      pat.name = $('txtPatternName').value.trim() || pat.name;
      pat.kind = $('chkIsFill').checked ? 'fill' : 'pattern';
      refreshSelects(); save();
      $('saveStatus').textContent = 'Pattern saved ✓';
    });
    $('btnNewPattern').addEventListener('click', () => {
      const id = 'pat-' + Date.now();
      patterns[id] = normalizePattern({ id, name: $('txtPatternName').value.trim() || 'My Pattern', kind: 'pattern', bpm, swing: 0, steps: {} });
      editingPatternId = id;
      refreshSelects(); buildGrid(); save();
    });
    $('btnDeletePattern').addEventListener('click', () => {
      const pat = editingPattern();
      if (Object.keys(patterns).length <= 1) { alert('Keep at least one pattern.'); return; }
      if (!confirm('Delete pattern "' + pat.name + '"? Songs using it will skip it.')) return;
      delete patterns[editingPatternId];
      editingPatternId = Object.keys(patterns)[0];
      refreshSelects(); buildGrid(); renderSongList(); refreshFocusUI(); save();
    });
    $('btnPreviewPattern').addEventListener('click', () => {
      if (isPlaying) stopPlayback();
      startPlayback(editingPattern());
    });

    $('btnExport').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ patterns, songs }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'drumalong-library.json';
      a.click();
      URL.revokeObjectURL(a.href);
    });
    $('btnImport').addEventListener('click', () => $('fileImport').click());
    $('fileImport').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (data.patterns) patterns = data.patterns;
        if (data.songs) songs = data.songs;
        currentSongId = songs[0].id;
        editingPatternId = Object.keys(patterns)[0];
        refreshSelects(); buildGrid(); renderSongList(); refreshFocusUI(); save();
        $('saveStatus').textContent = 'Imported ✓';
      } catch (err) { alert('That file did not look like a DrumAlong export.'); }
    });
    $('btnReset').addEventListener('click', () => {
      if (!confirm('Reset to the starter library? Your custom patterns and songs will be replaced. Export first if you want to keep them.')) return;
      resetToStarter();
      refreshSelects(); buildGrid(); renderSongList(); refreshFocusUI();
    });

    $('btnPlayMode').addEventListener('click', togglePlayMode);
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        e.preventDefault(); togglePlay();
      }
      if (e.key === 'Escape' && document.body.classList.contains('play-mode')) togglePlayMode();
    });
  }

  function togglePlayMode() {
    const on = document.body.classList.toggle('play-mode');
    $('btnPlayMode').textContent = on ? '✎ Back to Editor' : '📺 Play Mode (OBS)';
    if (on) {
      try { document.documentElement.requestFullscreen(); } catch (e) { /* OBS browser source: fullscreen is fine to skip */ }
    } else {
      try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* ignore */ }
    }
    // Resize canvas backing store to match the bigger play-mode box
    setTimeout(() => {
      const box = canvas.parentElement;
      canvas.width = Math.max(620, box.clientWidth);
      canvas.height = Math.max(420, box.clientHeight - 4);
    }, 50);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
