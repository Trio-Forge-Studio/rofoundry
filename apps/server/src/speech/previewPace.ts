/** New audio a preview waits for: one second at 16 kHz. */
export const PREVIEW_STEP_SAMPLES = 16_000;

export interface PreviewPace {
  /** Samples the last preview read. */
  readonly samples: number;
  /** When the last preview ended, in milliseconds. */
  readonly endedAt: number;
  /** How long the last preview took, in milliseconds. */
  readonly tookMs: number;
}

export const firstPreview: PreviewPace = { samples: 0, endedAt: 0, tookMs: 0 };

/**
 * Whether to decode the whole recording again for the preview. The model cannot stream, so each
 * preview reads everything heard so far. It waits for a second of new audio, and for as long as
 * the last preview took, so previews use at most half of the device.
 */
export const previewDue = (pace: PreviewPace, samples: number, now: number) =>
  samples - pace.samples >= PREVIEW_STEP_SAMPLES && now - pace.endedAt >= pace.tookMs;
