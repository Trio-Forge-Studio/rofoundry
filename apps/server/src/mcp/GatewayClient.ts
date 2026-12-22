import { once } from "node:events";
import { type IncomingMessage, request } from "node:http";
import { text } from "node:stream/consumers";

/**
 * How long a tool call may stay silent. Claude gives an HTTP server 60 seconds by default, and a
 * call can wait much longer for its turn with Studio.
 */
export const toolCallMs = 6 * 60 * 60 * 1000;

/** Posts to the gateway without the five-minute limit that `fetch` puts on a reply. */
export async function post(
  { url, token }: { url: string; token: string },
  body: unknown,
  signal: AbortSignal,
) {
  const call = request(url, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", authorization: "Bearer " + token },
  });
  call.end(JSON.stringify(body));
  const [response]: IncomingMessage[] = await once(call, "response");
  if (response?.statusCode === 200) return text(response);
  response?.resume();
  return undefined;
}
