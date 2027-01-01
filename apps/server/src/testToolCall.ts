/** Calls a tool through the MCP gateway, as an agent does. */
export const callTool = (
  { url, token }: { readonly url: string; readonly token: string },
  name: string,
  args: object = {},
) =>
  fetch(url, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
