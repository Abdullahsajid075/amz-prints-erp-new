let audioContext;

// Prepare audio during the save gesture, then play only after the save succeeds.
export function preparePaymentChime() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return undefined;

    audioContext ??= new AudioContext();
    const context = audioContext;
    const ready = context.state === 'running' ? Promise.resolve() : context.resume();

    // Browsers may disable audio. That must never affect the payment.
    ready.catch(() => {});
    return () => {
      void ready.then(() => {
        const now = context.currentTime;
        const notes = [[659, 0, 0.16], [988, 0.11, 0.25]];
        for (const [frequency, offset, duration] of notes) {
          const start = now + offset;
          const oscillator = context.createOscillator();
          const volume = context.createGain();
          oscillator.frequency.value = frequency;
          volume.gain.setValueAtTime(0.001, start);
          volume.gain.exponentialRampToValueAtTime(0.30, start + 0.008);
          volume.gain.exponentialRampToValueAtTime(0.001, start + duration);
          oscillator.connect(volume).connect(context.destination);
          oscillator.start(start);
          oscillator.stop(start + duration);
        }
      }).catch(() => {});
    };
  } catch {
    return undefined;
  }
}
