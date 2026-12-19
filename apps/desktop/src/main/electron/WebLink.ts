import * as Option from "effect/Option";

/**
 * The address of a web page, as the browser receives it. Every other scheme is refused: the
 * operating system would start whatever program handles it.
 */
export const parse = (address: unknown): Option.Option<string> => {
  const url = typeof address === "string" ? URL.parse(address) : null;
  return url?.protocol === "http:" || url?.protocol === "https:"
    ? Option.some(url.href)
    : Option.none();
};
