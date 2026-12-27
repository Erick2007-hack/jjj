// Background-ready long ringtone engine (PCM WAV <audio loop>) + Web Audio fallback + strong repeating vibration + Wake Lock

export type RingtoneId = 'siren' | 'bell' | 'long';

export interface AlertSettings {
  tone: RingtoneId;
  volume: number; // 0.2 to 1.0
  durationSeconds: 10 | 30 | 0; // 0 = hasta silenciar manualmente
  vibration: boolean;
  backgroundGuard: boolean;
}

const SETTINGS_KEY = 'domiya_alert_settings';

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  tone: 'siren',
  volume: 0.9,
  durationSeconds: 30,
  vibration: true,
  backgroundGuard: true,
};

export function loadAlertSettings(): AlertSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_ALERT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      tone: ['siren', 'bell', 'long'].includes(parsed.tone) ? parsed.tone : 'siren',
      volume: typeof parsed.volume === 'number' ? Math.max(0.2, Math.min(1, parsed.volume)) : 0.9,
      durationSeconds: [10, 30, 0].includes(parsed.durationSeconds) ? parsed.durationSeconds : 30,
      vibration: typeof parsed.vibration === 'boolean' ? parsed.vibration : true,
      backgroundGuard: typeof parsed.backgroundGuard === 'boolean' ? parsed.backgroundGuard : true,
    };
  } catch {
    return DEFAULT_ALERT_SETTINGS;
  }
}

export function saveAlertSettings(settings: AlertSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

// Pure JS PCM WAV synthesizer -> plays reliably in background tabs & locked mobile screens!
function buildWavBlobUrl(tone: RingtoneId): string {
  const sampleRate = 22050;
  const durationSec = tone === 'long' ? 4.8 : 3.2;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;

    if (tone === 'siren') {
      // Strong Rappi/DiDi alternating urgent siren
      const cycle = t % 0.8;
      const freq = cycle < 0.4 ? 880 + (cycle / 0.4) * 440 : 1320 - ((cycle - 0.4) / 0.4) * 440;
      const gap = t % 1.6 > 1.38 ? 0 : 1;
      sample = (Math.sin(2 * Math.PI * freq * t) * 0.72 + Math.sin(4 * Math.PI * freq * t) * 0.22) * gap;
    } else if (tone === 'bell') {
      // Bright kitchen bell chime repeated 4 times
      const beat = t % 0.8;
      const env = Math.exp(-beat * 5.2);
      const freqs = [1046.5, 1318.5, 1568.0];
      const idx = Math.floor(t / 0.8) % freqs.length;
      const f = freqs[idx];
      sample = (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2 * t)) * env * 0.65;
    } else {
      // Deep continuous 4.8s multi-note ringtone
      const notes = [587.33, 739.99, 880, 1174.66, 880, 1174.66];
      const step = Math.floor((t / 0.4) % notes.length);
      const beat = t % 0.4;
      const env = beat < 0.02 ? beat / 0.02 : Math.max(0.15, Math.exp(-beat * 2.2));
      const f = notes[step];
      sample = (Math.sin(2 * Math.PI * f * t) * 0.7 + Math.sin(2 * Math.PI * f * 1.5 * t) * 0.2) * env;
    }

    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, clamped * 32767, true);
  }

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function buildSilentKeepAliveWav(): string {
  const sampleRate = 8000;
  const numSamples = sampleRate * 2;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

const toneCache: Partial<Record<RingtoneId, string>> = {};
let audioEl: HTMLAudioElement | null = null;
let keepAliveEl: HTMLAudioElement | null = null;
let wakeLockSentinel: { release: () => Promise<void> } | null = null;
let audioCtx: AudioContext | null = null;
let vibrateInterval: number | null = null;
let stopTimer: number | null = null;

function getToneUrl(tone: RingtoneId): string {
  if (!toneCache[tone]) {
    toneCache[tone] = buildWavBlobUrl(tone);
  }
  return toneCache[tone]!;
}

export function unlockAudioForBackground() {
  if (typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    }
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.preload = 'auto';
    }
    const settings = loadAlertSettings();
    if (settings.backgroundGuard) {
      enableBackgroundGuard();
    }
  } catch {
    // Non-fatal
  }
}

export async function enableBackgroundGuard() {
  if (typeof window === 'undefined') return;
  // Silent keep-alive audio loop helps mobile browsers keep alerting in background
  try {
    if (!keepAliveEl) {
      keepAliveEl = new Audio(buildSilentKeepAliveWav());
      keepAliveEl.loop = true;
      keepAliveEl.volume = 0.01;
    }
    await keepAliveEl.play();
  } catch {
    // Browser requires user gesture first
  }

  // Screen Wake Lock keeps tablet/phone awake for restaurant & courier shifts
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (nav.wakeLock && !wakeLockSentinel) {
      wakeLockSentinel = await nav.wakeLock.request('screen');
    }
  } catch {
    // Not supported in all iframes/browsers
  }
}

export function disableBackgroundGuard() {
  try {
    keepAliveEl?.pause();
  } catch {
    // Ignore
  }
  if (wakeLockSentinel) {
    wakeLockSentinel.release().catch(() => {});
    wakeLockSentinel = null;
  }
}

export function triggerOrderAlarm(options?: { repeat?: boolean; urgent?: boolean; tone?: RingtoneId }) {
  if (typeof window === 'undefined') return;
  const settings = loadAlertSettings();
  const tone = options?.tone || settings.tone;
  const repeat = options?.repeat ?? true;
  const urgent = options?.urgent ?? false;

  stopOrderAlarm();

  // 1. Play long synthesized WAV ringtone via HTML5 <audio> (continues even in background/locked screen)
  try {
    if (!audioEl) {
      audioEl = new Audio();
    }
    audioEl.src = getToneUrl(tone);
    audioEl.loop = repeat;
    audioEl.volume = Math.max(0.2, Math.min(1, settings.volume));
    audioEl.currentTime = 0;
    audioEl.play().catch(() => {
      playFallbackBeep(urgent);
    });
  } catch {
    playFallbackBeep(urgent);
  }

  // 2. Strong repeating vibration pattern
  if (settings.vibration && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    const pattern = urgent ? [800, 150, 800, 150, 1000] : [550, 160, 550, 160, 750];
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore on unsupported devices
    }
    if (repeat) {
      vibrateInterval = window.setInterval(() => {
        try {
          navigator.vibrate(pattern);
        } catch {
          // Ignore
        }
      }, 2600);
    }
  }

  // 3. Auto-stop after configured duration (0 = loop until silenced!)
  if (repeat && settings.durationSeconds > 0) {
    stopTimer = window.setTimeout(() => {
      stopOrderAlarm();
    }, settings.durationSeconds * 1000);
  }
}

export function stopOrderAlarm() {
  if (audioEl) {
    try {
      audioEl.pause();
      audioEl.currentTime = 0;
    } catch {
      // Ignore
    }
  }
  if (vibrateInterval !== null && typeof window !== 'undefined') {
    window.clearInterval(vibrateInterval);
    vibrateInterval = null;
  }
  if (stopTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
}

function playFallbackBeep(urgent = false) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime;
    const tones = urgent ? [880, 1174, 880, 1318] : [660, 880, 990];
    tones.forEach((freq, idx) => {
      const osc = audioCtx!.createOscillator();
      const gain = audioCtx!.createGain();
      osc.type = urgent ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.24, now + idx * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.15);
      osc.connect(gain);
      gain.connect(audioCtx!.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.16);
    });
  } catch {
    // Ignore
  }
}

export function playMessageChime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  } catch {
    // Ignore
  }
}

// Show OS notification via Service Worker (works in background) with window Notification fallback
export async function showBackgroundOrderNotification(
  title: string,
  body: string,
  options?: { urgent?: boolean; url?: string; tag?: string }
) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.active) {
        reg.active.postMessage({
          type: 'SHOW_ORDER_NOTIFICATION',
          payload: { title, body, urgent: options?.urgent, url: options?.url || '/', tag: options?.tag },
        });
        return;
      }
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          requireInteraction: true,
          tag: options?.tag || 'domiya-order-alert',
        });
        return;
      }
    }
  } catch {
    // Fallback below
  }

  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      requireInteraction: true,
      tag: options?.tag || 'domiya-order-alert',
    });
  } catch {
    // Ignore
  }
}
