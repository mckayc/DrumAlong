// DrumAlong v1 — drum definitions + starter pattern / fill library
// Steps are 16th notes in one bar: 0..15. Beat 1 = steps 0-3, beat 2 = 4-7, etc.
// A pattern is { id, name, kind: 'pattern'|'fill', bpm, swing, kickAlt, steps: { drumId: [step, ...] } }

const DRUMS = [
  { id: 'crash',     label: 'Crash',     short: 'CRASH',  sample: 'crash.wav',     color: '#f59e0b', key: 'C' },
  { id: 'hat-open',  label: 'Open Hat',  short: 'OPEN',   sample: 'hat-open.wav',  color: '#38bdf8', key: 'O' },
  { id: 'hat-closed',label: 'Closed Hat',short: 'CLOSED', sample: 'hat-closed.wav',color: '#22d3ee', key: 'H' },
  { id: 'tom-hi',    label: 'High Tom',  short: 'HI TOM', sample: 'tom-hi.wav',    color: '#a78bfa', key: 'T' },
  { id: 'tom-mid',   label: 'Mid Tom',   short: 'MID TOM',sample: 'tom-mid.wav',   color: '#818cf8', key: 'M' },
  { id: 'tom-lo',    label: 'Floor Tom', short: 'FLOOR',  sample: 'tom-lo.wav',    color: '#6366f1', key: 'F' },
  { id: 'snare',     label: 'Snare',     short: 'SNARE',  sample: 'snare.wav',     color: '#f472b6', key: 'S' },
  { id: 'kick',      label: 'Kick',      short: 'KICK',   sample: 'kick.wav',      color: '#f87171', key: 'K' },
  // Ride: the second cymbal (top-right in McKay's kit photo). The sample is
  // the Sonic Pi hard cymbal trimmed to a ride-like 0.9s — a real ride
  // sample (or a recording of his own kit) is the v2 upgrade for this drum.
  { id: 'ride',      label: 'Ride',      short: 'RIDE',   sample: 'ride.wav',      color: '#fde047', key: 'R' },
];

// Editor rows, top to bottom — matches the player lanes left to right,
// with the two hat rows grouped (they share one lane and one pad in the player).
const EDITOR_ORDER = ['hat-closed', 'hat-open', 'crash', 'snare', 'tom-hi', 'kick', 'tom-mid', 'tom-lo', 'ride'];

// Player lanes, left to right — ordered by each drum's left-to-right position
// in the top-down kit, so a lane sits under the drum it belongs to:
// hi-hat (far left), crash, snare, high tom, kick (centre), mid tom, floor tom.
// Open and closed hats share one lane — they are one physical cymbal.
// Open-hat notes are drawn hollow so you can still tell them apart.
const PLAYER_LANES = [
  { id: 'hat',     label: 'HI-HAT', drums: ['hat-closed', 'hat-open'], color: '#22d3ee' },
  { id: 'crash',   label: 'CRASH',  drums: ['crash'],                  color: '#f59e0b' },
  { id: 'snare',   label: 'SNARE',  drums: ['snare'],                  color: '#f472b6' },
  { id: 'tom-hi',  label: 'HI TOM', drums: ['tom-hi'],                 color: '#a78bfa' },
  { id: 'kick',    label: 'KICK',   drums: ['kick'],                   color: '#f87171' },
  { id: 'tom-mid', label: 'MID TOM',drums: ['tom-mid'],                color: '#818cf8' },
  { id: 'tom-lo',  label: 'FLOOR',  drums: ['tom-lo'],                 color: '#6366f1' },
  { id: 'ride',    label: 'RIDE',   drums: ['ride'],                   color: '#fde047' },
];
function laneOf(drumId) {
  for (let i = 0; i < PLAYER_LANES.length; i++) {
    if (PLAYER_LANES[i].drums.includes(drumId)) return i;
  }
  return -1;
}

// Sticking: which limb plays each hit. R = right hand, L = left hand,
// F = foot (kick). Rules for a right-handed player, and the standard
// rock-groove sticking a beginner should learn first:
//  - Kick is always the foot. Crash is always the right hand.
//  - Snare on the backbeat is the left hand; in a fast roll it alternates.
//  - Hats / ride played on 8ths or sparser are right hand only (the classic
//    groove: right hand keeps the hats, left hand the snare). On 16ths they
//    alternate R/L, because one hand can't keep up.
//  - Toms in fills alternate R/L, starting with the right hand.
//  - If two hand-drums land on the same step wanting the same hand, the
//    lower-priority one flips (a hand can't be in two places at once).
// Pass leftHanded=true to mirror R and L. Returns { drumId: { step: limb } }.
function computeSticking(pattern, leftHanded) {
  const swap = (l) => leftHanded ? (l === 'R' ? 'L' : l === 'L' ? 'R' : l) : l;
  const out = {};
  for (const drum of DRUMS) {
    const hits = (pattern.steps[drum.id] || []).slice().sort((a, b) => a - b);
    if (!hits.length) continue;
    out[drum.id] = {};
    let minGap = 16;
    for (let i = 1; i < hits.length; i++) minGap = Math.min(minGap, hits[i] - hits[i - 1]);
    const isFast = minGap <= 1; // 16ths
    const alternate = (start) => {
      let limb = start;
      for (const s of hits) { out[drum.id][s] = swap(limb); limb = limb === 'R' ? 'L' : 'R'; }
    };
    const all = (limb) => { for (const s of hits) out[drum.id][s] = swap(limb); };
    if (drum.id === 'kick') all('F');
    else if (drum.id === 'crash') all('R');
    else if (drum.id === 'snare') { if (isFast) alternate('L'); else all('L'); }
    else if (drum.id === 'hat-closed' || drum.id === 'hat-open' || drum.id === 'ride') {
      if (isFast) alternate('R'); else all('R');
    } else { alternate('R'); } // toms
  }
  // Same-step conflict: two hand-drums wanting the same hand.
  const priority = ['snare', 'hat-closed', 'hat-open', 'ride', 'crash', 'tom-hi', 'tom-mid', 'tom-lo'];
  const byStep = {};
  for (const [d, map] of Object.entries(out)) {
    for (const s of Object.keys(map)) (byStep[s] = byStep[s] || []).push(d);
  }
  // Conflict resolution, per step:
  for (const [s, drums] of Object.entries(byStep)) {
    const seen = {};
    drums.slice().sort((a, b) => priority.indexOf(a) - priority.indexOf(b)).forEach((d) => {
      const limb = out[d][s];
      if (limb === 'F' || !limb) return;
      if (seen[limb]) out[d][s] = swap(limb === 'R' ? 'L' : 'R');
      else seen[limb] = true;
    });
  }
  return out;
}

function steps(obj) { return obj; }

const STARTER_PATTERNS = [
  {
    id: 'rock', name: 'Rock — Basic', kind: 'pattern', bpm: 120, swing: 0,
    steps: steps({
      'kick': [0, 8],
      'snare': [4, 12],
      'hat-closed': [0, 2, 4, 6, 8, 10, 12, 14],
    }),
  },
  {
    id: 'rock-fill', name: 'Rock — Fill', kind: 'fill', bpm: 120, swing: 0,
    steps: steps({
      'kick': [0, 8],
      'snare': [4, 14],
      'tom-hi': [8, 9],
      'tom-mid': [10, 11],
      'tom-lo': [12, 13],
      'crash': [15],
    }),
  },
  {
    id: 'rock-ride', name: 'Rock — Ride Groove', kind: 'pattern', bpm: 120, swing: 0,
    steps: steps({
      'kick': [0, 8],
      'snare': [4, 12],
      'ride': [0, 2, 4, 6, 8, 10, 12, 14],
    }),
  },
  {
    id: 'hiphop', name: 'Hip-Hop — Boom Bap', kind: 'pattern', bpm: 92, swing: 55,
    steps: steps({
      'kick': [0, 7, 10],
      'snare': [4, 12],
      'hat-closed': [0, 2, 4, 6, 8, 10, 12, 14],
    }),
  },
  {
    id: 'hiphop-fill', name: 'Hip-Hop — Fill', kind: 'fill', bpm: 92, swing: 55,
    steps: steps({
      'kick': [0],
      'snare': [4, 12, 13, 14, 15],
      'hat-closed': [0, 2, 4, 6, 8, 10],
      'crash': [0],
    }),
  },
  {
    id: 'dance', name: 'Dance — Four on the Floor', kind: 'pattern', bpm: 128, swing: 0,
    steps: steps({
      'kick': [0, 4, 8, 12],
      'snare': [4, 12],
      'hat-closed': [0, 4, 8, 12],
      'hat-open': [2, 6, 10, 14],
    }),
  },
  {
    id: 'dance-fill', name: 'Dance — Fill', kind: 'fill', bpm: 128, swing: 0,
    steps: steps({
      'kick': [0, 4],
      'snare': [8, 9, 10, 11, 12, 13, 14, 15],
      'hat-closed': [0, 2, 4, 6],
      'crash': [0],
    }),
  },
  {
    id: 'trap', name: 'Trap — Half-Time', kind: 'pattern', bpm: 140, swing: 0, kickAlt: 'kick-low.wav',
    steps: steps({
      'kick': [0, 6, 10],
      'snare': [8],
      'hat-closed': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    }),
  },
  {
    id: 'trap-fill', name: 'Trap — Fill', kind: 'fill', bpm: 140, swing: 0, kickAlt: 'kick-low.wav',
    steps: steps({
      'kick': [0, 10],
      'snare': [8, 15],
      'hat-closed': [0, 2, 4, 6, 8, 10, 12, 13, 14, 15],
      'crash': [0],
    }),
  },
  {
    id: 'blank', name: 'Blank — Start From Scratch', kind: 'pattern', bpm: 100, swing: 0,
    steps: steps({}),
  },
];

const STARTER_SONGS = [
  {
    id: 'song-rock', name: 'Rock Starter',
    blocks: [
      { patternId: 'rock', repeats: 4 },
      { patternId: 'rock-fill', repeats: 1 },
      { patternId: 'rock', repeats: 4 },
      { patternId: 'rock-fill', repeats: 1 },
    ],
  },
  {
    id: 'song-hiphop', name: 'Hip-Hop Starter',
    blocks: [
      { patternId: 'hiphop', repeats: 4 },
      { patternId: 'hiphop-fill', repeats: 1 },
    ],
  },
  {
    id: 'song-dance', name: 'Dance Starter',
    blocks: [
      { patternId: 'dance', repeats: 4 },
      { patternId: 'dance-fill', repeats: 1 },
    ],
  },
  {
    id: 'song-trap', name: 'Trap Starter',
    blocks: [
      { patternId: 'trap', repeats: 4 },
      { patternId: 'trap-fill', repeats: 1 },
    ],
  },
];

function emptySteps() {
  const out = {};
  for (const d of DRUMS) out[d.id] = [];
  return out;
}

function normalizePattern(p) {
  const s = emptySteps();
  for (const [drumId, arr] of Object.entries(p.steps || {})) {
    if (s[drumId]) s[drumId] = [...new Set(arr)].filter(n => n >= 0 && n < 16).sort((a, b) => a - b);
  }
  return { ...p, steps: s };
}

function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
