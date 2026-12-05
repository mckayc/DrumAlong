// DrumAlong v1 — audio engine
// Real samples first (assets/samples/*.wav, CC0 Sonic Pi kit, trimmed).
// If a sample fails to load (e.g. opened as file:// in some browsers),
// that drum falls back to a Web Audio synthesized sound so playback
// never goes silent. No external libraries, no network needed for audio.

class DrumAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.buffers = {};      // sample name -> AudioBuffer
    this.loaded = {};       // sample name -> true/false
    this.loadState = 'not-started'; // not-started | loading | ready | partial
    this.volume = 0.9;
    this.kit = 'real';      // 'real' | 'synth'
    this.onLoad = null;     // callback(loadState, failedList)
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  async loadSamples() {
    this.ensureContext();
    this.loadState = 'loading';
    const files = new Set();
    for (const d of DRUMS) files.add(d.sample);
    files.add('kick-low.wav');
    files.add('snare-soft.wav');
    const failed = [];
    await Promise.all([...files].map(async (file) => {
      try {
        const res = await fetch('assets/samples/' + file);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const buf = await res.arrayBuffer();
        this.buffers[file] = await this.ctx.decodeAudioData(buf);
        this.loaded[file] = true;
      } catch (e) {
        this.loaded[file] = false;
        failed.push(file);
      }
    }));
    this.loadState = failed.length === 0 ? 'ready' : 'partial';
    if (this.onLoad) this.onLoad(this.loadState, failed);
    return this.loadState;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  // Play one drum hit at an exact audio-clock time. `when` defaults to now.
  play(drumId, when, opts = {}) {
    if (!this.ctx) return;
    const drum = DRUMS.find(d => d.id === drumId);
    if (!drum) return;
    const t = when || this.ctx.currentTime;
    const sampleName = opts.sample || drum.sample;
    if (this.kit === 'real' && this.buffers[sampleName]) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers[sampleName];
      if (opts.rate && opts.rate !== 1) src.playbackRate.value = opts.rate;
      // Gentle stereo spread so the kit feels wide, like the real MP3s.
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = opts.pan ?? this.defaultPan(drumId);
      const gain = this.ctx.createGain();
      gain.gain.value = opts.velocity ?? 1;
      src.connect(gain); gain.connect(pan); pan.connect(this.master);
      src.start(t);
    } else {
      this.playSynth(drumId, t, opts.velocity ?? 1);
    }
  }

  defaultPan(drumId) {
    switch (drumId) {
      case 'hat-closed': case 'hat-open': return -0.35;
      case 'tom-hi': return -0.3;
      case 'tom-mid': return 0;
      case 'tom-lo': return 0.3;
      case 'crash': return 0.35;
      case 'snare': return 0.05;
      default: return 0;
    }
  }

  // Synthesized fallback — same shapes used for the first DrumAlong test MP3s.
  playSynth(drumId, t, velocity = 1) {
    const ctx = this.ctx;
    const out = this.ctx.createGain();
    out.gain.value = velocity;
    const pan = ctx.createStereoPanner();
    pan.pan.value = this.defaultPan(drumId);
    out.connect(pan); pan.connect(this.master);

    function noiseBuffer(dur) {
      const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const data = b.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      return b;
    }
    function noise(dur, filterFreq, type = 'highpass') {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(dur);
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(out);
      src.start(t); src.stop(t + dur);
    }
    function tone(freqStart, freqEnd, dur, type = 'sine', peak = 1) {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(freqStart, t);
      o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(out);
      o.start(t); o.stop(t + dur);
    }

    if (drumId === 'kick') { tone(150, 40, 0.28, 'sine', 1); }
    else if (drumId === 'snare') { noise(0.18, 1800); tone(180, 120, 0.12, 'triangle', 0.5); }
    else if (drumId === 'hat-closed') { noise(0.06, 7500); }
    else if (drumId === 'hat-open') { noise(0.35, 7000); }
    else if (drumId === 'tom-hi') { tone(220, 130, 0.25, 'sine', 0.9); }
    else if (drumId === 'tom-mid') { tone(170, 100, 0.28, 'sine', 0.9); }
    else if (drumId === 'tom-lo') { tone(130, 70, 0.32, 'sine', 0.9); }
    else if (drumId === 'crash') { noise(1.2, 4500); }
    else if (drumId === 'ride') { noise(0.7, 5200); tone(620, 580, 0.5, 'sine', 0.25); }
  }
}
