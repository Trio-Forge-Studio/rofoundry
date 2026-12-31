import type { SoundName } from "./game.ts";

// Six short examples, made with oscillators and noise as they play.
interface Desk {
  context: AudioContext;
  output: GainNode;
  meter: AnalyserNode;
  levels: Uint8Array<ArrayBuffer>;
}
let desk: Desk | undefined;

function openDesk(): Desk {
  const context = new AudioContext();
  const output = context.createGain();
  output.gain.value = 0.55;
  const meter = context.createAnalyser();
  meter.fftSize = 1024;
  meter.smoothingTimeConstant = 0.7;
  output.connect(meter);
  meter.connect(context.destination);
  return { context, output, meter, levels: new Uint8Array(meter.frequencyBinCount) };
}

function tone(
  { context, output }: Desk,
  type: OscillatorType,
  frequency: number,
  start: number,
  length: number,
  volume: number,
  slideTo?: number,
) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, start + length * 0.8);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  oscillator.connect(gain).connect(output);
  oscillator.start(start);
  oscillator.stop(start + length + 0.02);
}

function hiss(
  { context, output }: Desk,
  start: number,
  length: number,
  pitch: number,
  volume: number,
) {
  const buffer = context.createBuffer(1, context.sampleRate * length, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++)
    samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 2;
  const noise = context.createBufferSource();
  noise.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = pitch;
  const gain = context.createGain();
  gain.gain.value = volume;
  noise.connect(filter).connect(gain).connect(output);
  noise.start(start);
}

const sounds: Record<SoundName, (desk: Desk, start: number) => void> = {
  coin: (to, at) => {
    tone(to, "square", 988, at, 0.07, 0.12);
    tone(to, "square", 1319, at + 0.07, 0.3, 0.12);
  },
  jump: (to, at) => tone(to, "triangle", 220, at, 0.26, 0.4, 720),
  hammer: (to, at) => {
    tone(to, "sine", 523, at, 0.9, 0.2);
    tone(to, "sine", 1408, at, 0.9, 0.16);
    tone(to, "sine", 2217, at, 0.9, 0.1);
    tone(to, "sine", 3140, at, 0.9, 0.06);
    hiss(to, at, 0.05, 3000, 0.4);
  },
  splash: (to, at) => {
    hiss(to, at, 0.55, 700, 0.6);
    tone(to, "sine", 300, at, 0.3, 0.2, 80);
  },
  portal: (to, at) => {
    tone(to, "sawtooth", 110, at, 0.9, 0.08, 440);
    tone(to, "sine", 220, at, 0.9, 0.22, 880);
    tone(to, "sine", 331, at + 0.1, 0.8, 0.16, 1320);
  },
  victory: (to, at) => {
    for (const [index, pitch] of [523, 659, 784, 1047, 784, 1047].entries()) {
      const start = at + index * 0.12;
      tone(to, "triangle", pitch, start, index === 5 ? 0.7 : 0.14, 0.32);
      tone(to, "sine", pitch / 2, start, 0.2, 0.2);
    }
  },
};

export function playSound(name: SoundName) {
  desk ??= openDesk();
  void desk.context.resume();
  sounds[name](desk, desk.context.currentTime + 0.01);
}

const bars = 36;

/** Draws the sound that plays as a row of stacked blocks. */
export function drawSound(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
) {
  context.clearRect(0, 0, width, height);
  desk?.meter.getByteFrequencyData(desk.levels);
  const step = width / (bars + 8);
  const block = step * 0.66;
  const ground = height * 0.74;
  for (let bar = 0; bar < bars; bar++) {
    // Low sounds sit in the middle, high ones at both ends.
    const side = Math.abs(bar - (bars - 1) / 2) / (bars / 2);
    const level = (desk?.levels[2 + Math.floor(side ** 1.6 * 150)] ?? 0) / 255;
    const idle = 0.05 + 0.035 * (1 + Math.sin(time * 1.8 + bar * 0.45)) * (1 - side * 0.6);
    const rise = Math.max(idle, level * (1.25 - side * 0.35));
    const blocks = Math.max(1, Math.round((rise * height * 0.62) / (block + 3)));
    for (let row = 0; row < blocks; row++) {
      context.fillStyle = row === blocks - 1 ? "#ff789b" : row % 2 ? "#a78fdc" : "#bca6ee";
      context.beginPath();
      context.roundRect(
        step * (4 + bar),
        ground - row * (block + 3) - block,
        block,
        block,
        block * 0.2,
      );
      context.fill();
    }
  }
}
