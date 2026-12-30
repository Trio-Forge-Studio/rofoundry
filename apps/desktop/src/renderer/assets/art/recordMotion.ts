import { BufferTarget, CanvasSource, Output, WebMOutputFormat } from "mediabunny";

export async function recordMotion(
  canvas: HTMLCanvasElement,
  seconds: number,
  draw: (at: number) => void,
) {
  const target = new BufferTarget();
  const output = new Output({ format: new WebMOutputFormat(), target });
  const track = new CanvasSource(canvas, { codec: "vp9", bitrate: 5_000_000 });
  const rate = 60;
  output.addVideoTrack(track, { frameRate: rate });
  await output.start();
  try {
    await Array.fromAsync({ length: Math.ceil(seconds * rate - 1e-5) }, async (_, frame) => {
      const at = frame / rate;
      draw(at);
      await track.add(at, Math.min(1 / rate, seconds - at));
    });
    await output.finalize();
    if (!target.buffer) throw new Error("Empty film");
    return new Blob([target.buffer], { type: "video/webm" });
  } catch (error) {
    await output.cancel();
    throw error;
  }
}
