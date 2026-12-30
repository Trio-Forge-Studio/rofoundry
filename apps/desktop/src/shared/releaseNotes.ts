import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const Highlight = Schema.Struct({
  /** A short name for the change. A pull request title used as is has none. */
  label: Schema.optionalKey(Schema.String),
  text: Schema.String,
});
export type Highlight = typeof Highlight.Type;

export const ReleaseNote = Schema.Struct({
  version: Schema.String,
  date: Schema.String,
  /** By interface language. English is always there. */
  highlights: Schema.Record(Schema.String, Schema.Array(Highlight)),
  /** How many other fixes and improvements the release has. */
  more: Schema.Int,
});
export type ReleaseNote = typeof ReleaseNote.Type;

const decode = Schema.decodeUnknownOption(Schema.Array(ReleaseNote));

/** The `changelog` of an update feed, newest release first. Empty when the feed has none. */
export const readChangelog = (changelog: unknown): readonly ReleaseNote[] =>
  Option.getOrElse(decode(changelog), () => []);
