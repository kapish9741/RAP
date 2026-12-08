/**
 * A loud, distinctive alert for new offers. Browsers only allow audio after a user gesture, so
 * `unlockOfferSound()` is called from the "Go online" tap. No audio file needed.
 */
let context: AudioContext | null = null;

export function unlockOfferSound(): void {
  try {
    context ??= new AudioContext();
    void context.resume();
  } catch {
    // Audio unavailable (rare); vibration and the full-screen card still alert the mechanic.
  }
}

export function playOfferSound(): void {
  navigator.vibrate?.([300, 100, 300, 100, 600]);
  if (!context || context.state !== 'running') return;
  const start = context.currentTime;
  for (let i = 0; i < 3; i++) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'square';
    osc.frequency.value = i % 2 === 0 ? 880 : 1175;
    gain.gain.setValueAtTime(0.0001, start + i * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.4, start + i * 0.35 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + i * 0.35 + 0.3);
    osc.connect(gain).connect(context.destination);
    osc.start(start + i * 0.35);
    osc.stop(start + i * 0.35 + 0.32);
  }
}
