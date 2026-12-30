/**
 * Physical-Modeling Realistic Billiards Acoustic Engine (Web Audio API)
 *
 * Models authentic tournament pool hall acoustics:
 *  - Subtle wooden pool-hall room convolution reverb (procedural IR) + stereo panning
 *  - Master dynamics compressor so 15-ball breaks crack cleanly without clipping
 *  - Ball-ball collision: Hertzian 1.8ms impulse crack + 4 fixed-pitch Aramith phenolic
 *    resin modal resonators (2.8k / 4.3k / 6.1k / 8.5k Hz) with velocity-scaled brightness
 *  - Cue strike: Leather tip compression snap + hard maple shaft wood resonance + chalk bite
 *  - Cushion rebound: Heavy slate/mahogany low thud + damped K-66 rubber slap
 *  - Pocket drop: Leather lip thump -> basket/chute drop -> muffled pocket ball clatter!
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.masterBus = null;
    this.reverbSend = null;
    this.noiseBuffer = null;
    this.lastBallTime = 0;
    this.lastCushionTime = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this._buildMasterGraph();
      this._createNoiseBuffer();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    return this.enabled;
  }

  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  _buildMasterGraph() {
    const ctx = this.ctx;

    // Dynamics compressor prevents distortion during heavy 15-ball breaks
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-10, ctx.currentTime);
    comp.knee.setValueAtTime(14, ctx.currentTime);
    comp.ratio.setValueAtTime(4, ctx.currentTime);
    comp.attack.setValueAtTime(0.001, ctx.currentTime);
    comp.release.setValueAtTime(0.08, ctx.currentTime);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.92, ctx.currentTime);

    comp.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.masterBus = comp;

    // Procedural subtle wooden pool-hall early-reflection reverb (340ms)
    const convolver = ctx.createConvolver();
    convolver.buffer = this._createRoomIR(0.36);

    const reverbFilter = ctx.createBiquadFilter();
    reverbFilter.type = 'lowpass';
    reverbFilter.frequency.setValueAtTime(4200, ctx.currentTime);

    const reverbWet = ctx.createGain();
    reverbWet.gain.setValueAtTime(0.16, ctx.currentTime);

    convolver.connect(reverbFilter);
    reverbFilter.connect(reverbWet);
    reverbWet.connect(comp);
    this.reverbSend = convolver;
  }

  _createRoomIR(durationSec) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const ir = ctx.createBuffer(2, len, rate);

    // Distinct early reflections (table -> wood walls/ceiling) + warm diffuse tail
    const earlyTaps = [
      { ms: 7, amp: 0.42 },
      { ms: 15, amp: 0.34 },
      { ms: 26, amp: 0.25 },
      { ms: 41, amp: 0.18 },
      { ms: 63, amp: 0.12 },
    ];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // Fast warm wooden-hall decay
        const env = Math.pow(1 - t, 3.6);
        data[i] = (Math.random() * 2 - 1) * env * 0.22;
      }
      for (const tap of earlyTaps) {
        const offset = Math.floor(((tap.ms + ch * 1.4) / 1000) * rate);
        if (offset < len) {
          data[offset] += tap.amp * (ch === 0 ? 1 : -0.92);
        }
      }
    }
    return ir;
  }

  _createNoiseBuffer() {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 0.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  _createPannedOutput(panValue = 0) {
    const ctx = this.ctx;
    const clampedPan = Math.max(-0.75, Math.min(0.75, panValue || 0));
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clampedPan, ctx.currentTime);
      panner.connect(this.masterBus);
      if (this.reverbSend) panner.connect(this.reverbSend);
      return panner;
    }
    return this.masterBus;
  }

  play(event) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const intensity = Math.max(0.03, Math.min(1, event.intensity || 0.5));
    const pan = event.pan || 0;

    switch (event.type) {
      case 'ball':
        // Allow rich break cluster chatter without audio pile-up
        if (now - this.lastBallTime < 0.008) return;
        this.lastBallTime = now;
        this._playBallCollision(now, intensity, pan);
        break;
      case 'cue':
        this._playCueStrike(now, intensity, pan, event.spin || 0);
        break;
      case 'miscue':
        this._playMiscue(now, intensity, pan);
        break;
      case 'cushion':
        if (now - this.lastCushionTime < 0.018) return;
        this.lastCushionTime = now;
        this._playCushionBounce(now, intensity, pan);
        break;
      case 'pocket':
        this._playPocketDrop(now, intensity, pan, event.pocketedCount || 1);
        break;
      case 'chalk':
        this._playChalkBrush(now);
        break;
      case 'tick':
        this._playUiTick(now, intensity);
        break;
    }
  }

  /**
   * Authentic Aramith Phenolic Resin Ball-to-Ball Clack
   * Fixed inharmonic sphere modes + sub-2ms Hertzian contact crack (zero synth pitch sweep!)
   */
  _playBallCollision(now, intensity, pan) {
    const ctx = this.ctx;
    const out = this._createPannedOutput(pan);
    const vol = Math.pow(intensity, 0.72) * 0.78 + 0.04;
    const jitter = 0.985 + Math.random() * 0.03;

    // Layer 1: Ultra-crisp Hertzian contact impulse crack (1.6ms - 3.5ms)
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1900 + intensity * 1400, now);

      const peak = ctx.createBiquadFilter();
      peak.type = 'peaking';
      peak.frequency.setValueAtTime(4350 * jitter, now);
      peak.Q.setValueAtTime(2.6, now);
      peak.gain.setValueAtTime(8 + intensity * 5, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol * 1.15, now + 0.0004);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.0048 + intensity * 0.003);

      src.connect(hp);
      hp.connect(peak);
      peak.connect(g);
      g.connect(out);
      src.start(now, Math.random() * 0.15, 0.014);
    }

    // Layer 2: Fixed-pitch Aramith phenolic sphere modal resonances
    // Higher modes decay faster & scale up with impact velocity (authentic bright crack on hard hits!)
    const modes = [
      { freq: 2790, gain: 0.42, decay: 0.019 },
      { freq: 4290, gain: 0.34 * (0.45 + intensity * 0.65), decay: 0.014 },
      { freq: 6180, gain: 0.22 * (0.25 + intensity * 0.85), decay: 0.0095 },
      { freq: 8650, gain: 0.13 * intensity, decay: 0.006 },
    ];

    for (const m of modes) {
      if (m.gain < 0.01) continue;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(m.freq * jitter, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol * m.gain, now + 0.0004);
      g.gain.exponentialRampToValueAtTime(0.0006, now + m.decay);

      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + m.decay + 0.003);
    }

    // Layer 3: Subtle solid body knock (gives realistic physical weight on medium/hard impacts)
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(1180 * jitter, now);
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(vol * 0.16, now);
    bodyG.gain.exponentialRampToValueAtTime(0.0008, now + 0.012);
    bodyOsc.connect(bodyG);
    bodyG.connect(out);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.015);
  }

  /**
   * Authentic Cue-Stick Strike: Leather Tip Compression + Hard Maple Shaft Resonance + Chalk Bite
   */
  _playCueStrike(now, intensity, pan, spinAmount = 0) {
    const ctx = this.ctx;
    const out = this._createPannedOutput(pan);
    const vol = Math.pow(intensity, 0.7) * 0.72 + 0.08;
    const jitter = 0.97 + Math.random() * 0.06;

    // Layer 1: Hard maple shaft longitudinal wood tap ("TOCK" - fixed woody formants)
    const woodModes = [
      { freq: 410, gain: 0.42, decay: 0.032 },
      { freq: 760, gain: 0.36, decay: 0.022 },
      { freq: 1480, gain: 0.24 * (0.4 + intensity * 0.6), decay: 0.014 },
    ];
    for (const m of woodModes) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(m.freq * jitter, now);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(m.freq * 2.2, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol * m.gain, now + 0.0008);
      g.gain.exponentialRampToValueAtTime(0.0008, now + m.decay);

      osc.connect(lp);
      lp.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + m.decay + 0.005);
    }

    // Layer 2: Damped Kamui leather tip compression pop (tight bandpassed impulse)
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime((1650 + intensity * 950) * jitter, now);
      bp.Q.setValueAtTime(1.5, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol * 0.95, now + 0.0009);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.014 + intensity * 0.006);

      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(now, Math.random() * 0.15, 0.03);

      // Layer 3: Subtle chalk-on-resin micro-grip transient (more audible on English/draw!)
      const chalkLevel = 0.22 + Math.min(1, spinAmount * 1.4) * 0.45;
      const chalkSrc = ctx.createBufferSource();
      chalkSrc.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(4600, now);
      hp.Q.setValueAtTime(2.0, now);

      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(vol * chalkLevel * 0.5, now + 0.0012);
      cg.gain.exponentialRampToValueAtTime(0.0008, now + 0.011);

      chalkSrc.connect(hp);
      hp.connect(cg);
      cg.connect(out);
      chalkSrc.start(now, Math.random() * 0.15, 0.02);
    }
  }

  /**
   * Authentic Miscue: Slipping ferrule glassy clink + dry chalk scrape
   */
  _playMiscue(now, intensity, pan) {
    const ctx = this.ctx;
    const out = this._createPannedOutput(pan);
    const vol = 0.28 + intensity * 0.35;

    // Hollow Juma ferrule clink
    for (const freq of [1920, 3480]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * 0.35, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.04);
    }

    // Dry glancing chalk scrape
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3900, now);
      bp.Q.setValueAtTime(1.8, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * 0.65, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(now, 0, 0.07);
    }
  }

  /**
   * Authentic K-66 Rubber Cushion & Heavy Mahogany Rail Thud
   */
  _playCushionBounce(now, intensity, pan) {
    const ctx = this.ctx;
    const out = this._createPannedOutput(pan);
    const vol = Math.pow(intensity, 0.78) * 0.62 + 0.05;
    const jitter = 0.95 + Math.random() * 0.1;

    // Layer 1: Deep table-frame & slate low thump (no synth sweep!)
    const low = ctx.createOscillator();
    low.type = 'sine';
    low.frequency.setValueAtTime(84 * jitter, now);
    low.frequency.exponentialRampToValueAtTime(58 * jitter, now + 0.065);

    const lowG = ctx.createGain();
    lowG.gain.setValueAtTime(0.0001, now);
    lowG.gain.linearRampToValueAtTime(vol * 0.72, now + 0.003);
    lowG.gain.exponentialRampToValueAtTime(0.0008, now + 0.082);

    low.connect(lowG);
    lowG.connect(out);
    low.start(now);
    low.stop(now + 0.09);

    // Layer 2: Damped K-66 rubber compression slap (muffled low-mid burst)
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(340 + intensity * 260, now);
      lp.Q.setValueAtTime(1.1, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol * 0.85, now + 0.0025);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);

      src.connect(lp);
      lp.connect(g);
      g.connect(out);
      src.start(now, Math.random() * 0.15, 0.06);
    }
  }

  /**
   * Authentic Pocket Drop:
   *  1) Leather pocket rim / liner bump (t = 0ms)
   *  2) Drop into deep leather/rubber pocket cup (t = 95ms)
   *  3) Muffled ball-on-ball clack & roll rattle inside the pocket basket (t = 175ms..260ms)
   */
  _playPocketDrop(now, intensity, pan, pocketedCount = 1) {
    const ctx = this.ctx;
    const out = this._createPannedOutput(pan);
    const vol = 0.28 + intensity * 0.44;

    // Helper for muffled leather/pocket thump
    const leatherThump = (tStart, freq, gainAmt, dur) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, tStart);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.62, tStart + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tStart);
      g.gain.linearRampToValueAtTime(gainAmt, tStart + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, tStart + dur);

      osc.connect(g);
      g.connect(out);
      osc.start(tStart);
      osc.stop(tStart + dur + 0.01);

      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(420, tStart);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(gainAmt * 0.65, tStart);
        ng.gain.exponentialRampToValueAtTime(0.0008, tStart + dur * 0.75);
        src.connect(lp);
        lp.connect(ng);
        ng.connect(out);
        src.start(tStart, Math.random() * 0.15, dur);
      }
    };

    // Helper for muffled resin ball-on-ball knock inside pocket basket / ball return
    const muffledPocketClack = (tStart, gainAmt) => {
      const jitter = 0.96 + Math.random() * 0.08;
      for (const m of [
        { freq: 1850, amp: 0.45, dec: 0.018 },
        { freq: 2950, amp: 0.25, dec: 0.012 },
      ]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(m.freq * jitter, tStart);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, tStart);
        g.gain.linearRampToValueAtTime(gainAmt * m.amp, tStart + 0.0008);
        g.gain.exponentialRampToValueAtTime(0.0008, tStart + m.dec);
        osc.connect(g);
        g.connect(out);
        osc.start(tStart);
        osc.stop(tStart + m.dec + 0.004);
      }
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1600 * jitter, tStart);
        bp.Q.setValueAtTime(1.4, tStart);
        const g = ctx.createGain();
        g.gain.setValueAtTime(gainAmt * 0.5, tStart);
        g.gain.exponentialRampToValueAtTime(0.0008, tStart + 0.012);
        src.connect(bp);
        bp.connect(g);
        g.connect(out);
        src.start(tStart, Math.random() * 0.15, 0.02);
      }
    };

    // Stage 1: Ball drops off slate lip into rubber/leather liner
    leatherThump(now, 175, vol * 0.55, 0.065);

    // Stage 2: Ball lands at bottom of leather drop pocket
    const tLand = now + 0.088 + Math.random() * 0.018;
    leatherThump(tLand, 118, vol * 0.72, 0.085);

    // Stage 3: Authentic settle bounce / muffled clack against pocket liner or pocketed balls
    const tClack1 = tLand + 0.068 + Math.random() * 0.02;
    muffledPocketClack(tClack1, vol * (pocketedCount > 1 ? 0.52 : 0.30));

    if (pocketedCount > 1 || intensity > 0.45) {
      const tClack2 = tClack1 + 0.055 + Math.random() * 0.025;
      muffledPocketClack(tClack2, vol * 0.24);
    }
    leatherThump(tClack1 + 0.04, 96, vol * 0.28, 0.06);
  }

  /**
   * Authentic Master Chalk Cube Brushing Sound (3 rhythmic gritty dry swipes over leather tip!)
   */
  _playChalkBrush(now) {
    if (!this.noiseBuffer) return;
    const ctx = this.ctx;
    const out = this.masterBus;

    [0, 0.11, 0.22].forEach((offset, idx) => {
      const t = now + offset;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3200 + idx * 450, t);
      bp.Q.setValueAtTime(1.4, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.082);

      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(t, Math.random() * 0.12, 0.09);
    });
  }

  /**
   * Tactile micro-click for power bar tension thresholds
   */
  _playUiTick(now, intensity = 0.4) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920 + intensity * 520, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.012);
    osc.connect(g);
    g.connect(this.masterBus);
    osc.start(now);
    osc.stop(now + 0.015);
  }
}
