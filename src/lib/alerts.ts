// Web Audio API siren alarm + repeating device vibration for Restaurant, Manager & Courier apps
let audioCtx: AudioContext | null = null;
let alarmInterval: number | null = null;
let vibrateInterval: number | null = null;

function ensureAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playBeepSequence(urgent = false) {
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const tones = urgent ? [880, 1174, 880, 1318] : [660, 880, 990];
  tones.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = urgent ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, now + idx * 0.14);
    gain.gain.setValueAtTime(0.001, now + idx * 0.14);
    gain.gain.exponentialRampToValueAtTime(urgent ? 0.22 : 0.16, now + idx * 0.14 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + idx * 0.14);
    osc.stop(now + idx * 0.14 + 0.14);
  });
}

export function triggerOrderAlarm(options?: { repeat?: boolean; urgent?: boolean }) {
  const repeat = options?.repeat ?? false;
  const urgent = options?.urgent ?? false;

  playBeepSequence(urgent);
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(urgent ? [500, 150, 500, 150, 700] : [350, 120, 350]);
    } catch {
      // Ignore on unsupported devices
    }
  }

  stopOrderAlarm();
  if (repeat && typeof window !== 'undefined') {
    alarmInterval = window.setInterval(() => playBeepSequence(urgent), urgent ? 1800 : 2600);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      vibrateInterval = window.setInterval(() => {
        try {
          navigator.vibrate(urgent ? [450, 150, 450] : [300, 150, 300]);
        } catch {
          // Ignore
        }
      }, 2800);
    }
  }
}

export function stopOrderAlarm() {
  if (alarmInterval !== null && typeof window !== 'undefined') {
    window.clearInterval(alarmInterval);
    alarmInterval = null;
  }
  if (vibrateInterval !== null && typeof window !== 'undefined') {
    window.clearInterval(vibrateInterval);
    vibrateInterval = null;
  }
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
}

export function playMessageChime() {
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(587.33, now);
  osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.23);
}
