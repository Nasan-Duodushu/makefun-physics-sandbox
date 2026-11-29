// Tiny synthesized sound: an engine hum that follows speed, a snap, a thud and
// a win jingle. Everything is WebAudio oscillators and noise — no audio files,
// no network. Sound starts only after a user gesture (unlock).

export function createAudio() {
  let ctx = null;
  let muted = false;
  let hum = null;
  let humGain = null;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    return ctx;
  }

  return {
    unlock() {
      const c = ensure();
      if (c && c.state === 'suspended') c.resume();
    },
    setMuted(m) {
      muted = m;
      if (humGain) humGain.gain.value = 0;
    },
    engine(speed, driving) {
      if (muted) return;
      const c = ensure();
      if (!c) return;
      if (!hum) {
        hum = c.createOscillator();
        hum.type = 'sawtooth';
        humGain = c.createGain();
        humGain.gain.value = 0;
        const filter = c.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 420;
        hum.connect(filter);
        filter.connect(humGain);
        humGain.connect(c.destination);
        hum.start();
      }
      const target = driving ? 0.05 + Math.min(0.06, Math.abs(speed) / 9000) : 0;
      hum.frequency.value = 55 + Math.abs(speed) * 0.12;
      humGain.gain.setTargetAtTime(target, c.currentTime, 0.08);
    },
    snap() {
      if (muted) return;
      const c = ensure();
      if (!c) return;
      const dur = 0.09;
      const buffer = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      const src = c.createBufferSource();
      src.buffer = buffer;
      const gain = c.createGain();
      gain.gain.value = 0.25;
      src.connect(gain);
      gain.connect(c.destination);
      src.start();
    },
    thud() {
      if (muted) return;
      const c = ensure();
      if (!c) return;
      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(90, c.currentTime);
      osc.frequency.exponentialRampToValueAtTime(38, c.currentTime + 0.14);
      const gain = c.createGain();
      gain.gain.setValueAtTime(0.22, c.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start();
      osc.stop(c.currentTime + 0.18);
    },
    win() {
      if (muted) return;
      const c = ensure();
      if (!c) return;
      const notes = [523, 659, 784, 1047];
      notes.forEach((freq, i) => {
        const osc = c.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const gain = c.createGain();
        const t = c.currentTime + i * 0.11;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.2, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
        osc.connect(gain);
        gain.connect(c.destination);
        osc.start(t);
        osc.stop(t + 0.45);
      });
    },
  };
}
