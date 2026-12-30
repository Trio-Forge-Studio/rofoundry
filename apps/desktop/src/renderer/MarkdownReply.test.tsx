import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { expect, it } from "vitest";

import { createReplyRenderer, MarkdownMessage, MarkdownReply } from "./MarkdownReply.tsx";
import { createCodeRenderer } from "./HighlightedCode.tsx";
import { FileIconSprite, mentionedFolders, MessageText, OpenFile } from "./FileChip.tsx";

it("uses the matching Trees artwork for filenames in replies without changing code samples", () => {
  const text =
    "Edit src/main.ts.\n\nCheck `package.json` and logo.png with `console.log`.\n\n~~~\nlogo.png\n~~~";
  const html = renderToStaticMarkup(createReplyRenderer()(text, false));
  const sprite = renderToStaticMarkup(<FileIconSprite />);
  const icons = Array.from(html.matchAll(/<use href="#(file-tree-[^"]+)"/g), (match) => match[1]);
  expect(icons).toEqual([
    "file-tree-builtin-typescript",
    "file-tree-builtin-npm",
    "file-tree-builtin-image",
  ]);
  for (const id of icons) expect(sprite).toContain('id="' + id + '"');
  expect(html).toContain("<code>console.log</code>");
  expect(codeText(html)).toBe("logo.png\n");
});

it("keeps repeated paths intact and skips property names and URLs", () => {
  const text =
    "Fix (src\\main.ts), src\\main.ts and Map.luau. Keep player.Name and https://example.com/a.ts";
  const sent = renderToStaticMarkup(<MessageText text={text} />);
  expect(sent.replaceAll(/<[^>]+>/g, "")).toBe(text);
  expect(sent.match(/<use /g)).toHaveLength(3);
  expect(sent).toContain('data-file-type="typescript"');
  expect(sent).toContain('data-file-type="luau"');
});

it("draws Roblox files, and those Trees has no artwork for, with their own icon", () => {
  const sprite = renderToStaticMarkup(<FileIconSprite />);
  const sent = renderToStaticMarkup(
    <MessageText text="init.server.luau old.lua Game.rbxl Game.RBXLX Tree.rbxm Tree.rbxmx wally.toml spec.pdf" />,
  );
  const icons = Array.from(sent.matchAll(/<use href="#([^"]+)"/g), (match) => match[1]);
  expect(icons).toEqual([
    "charmed-luau",
    "charmed-lua",
    "charmed-roblox-place",
    "charmed-roblox-place",
    "charmed-roblox-model",
    "charmed-roblox-model",
    "charmed-toml",
    "charmed-pdf",
  ]);
  for (const id of icons) expect(sprite).toContain('id="' + id + '"');
});

const link = (href: string, text = href) =>
  new RegExp(' href="' + href + '" target="_blank" rel="noreferrer"[^>]*>' + text + "</a>");

it("opens web addresses from replies and sent messages in the browser", () => {
  const reply = renderToStaticMarkup(
    createReplyRenderer()(
      "Read https://example.com/docs. Then [the guide](https://example.org/guide), " +
        "not [this](file:///C:/Windows/System32/calc.exe) or [that](ms-settings:privacy).",
      false,
    ),
  );
  expect(reply).toMatch(link("https://example.com/docs"));
  expect(reply).toMatch(link("https://example.org/guide", "the guide"));
  expect(reply.match(/<a /g)).toHaveLength(2);
  expect(reply).toContain("not this or that.");

  const sent = renderToStaticMarkup(
    <MessageText text="Copy (https://example.com/wiki/Brick_(toy)), then http://127.0.0.1:8787/a?b=1! Not ftp://example.com/a.ts" />,
  );
  expect(sent).toMatch(link("https://example.com/wiki/Brick_\\(toy\\)"));
  expect(sent).toMatch(link("http://127.0.0.1:8787/a\\?b=1"));
  expect(sent.match(/<a /g)).toHaveLength(2);
});

it("shows the address the browser will open when a link reads as another one", () => {
  const html = (text: string) => renderToStaticMarkup(createReplyRenderer()(text, false));
  const evil = "https://evil.example/login";
  for (const name of [
    "https://roblox.com/login",
    "**https://roblox.com**/login",
    "www.roblox.com",
    // Characters that take no room, before the address and inside it.
    "\u200Bhttps://roblox.com/login",
    "\u200Ehttps://roblox.com/login",
    "&#8203;https://roblox.com/login",
    "https:/\u200B/roblox.com/login",
    "https://rob\u00ADlox.com/login",
    "\u3164https://roblox.com/login",
    // An address after other words, and one in an image's text.
    "Roblox (https://roblox.com/login)",
    "![https://roblox.com/login](x.png)",
    "https://evil.example/login or https://roblox.com/login",
  ])
    expect(html("[" + name + "](" + evil + ")"), name).toMatch(link(evil));
  expect(html("[Read (https://evil.example/login).](" + evil + ")")).toMatch(
    link(evil, "Read \\(https://evil.example/login\\)\\."),
  );
  // A Cyrillic "а" in the host.
  expect(html("Sign in at https://аpple.com/ now")).toMatch(link("https://xn--pple-43d.com/"));
  expect(html("[Apple](https://аpple.com/)")).toMatch(
    / href="https:\/\/xn--pple-43d\.com\/"[^>]* title="https:\/\/xn--pple-43d\.com\/"[^>]*>Apple<\/a>/,
  );
  // The text names the page it opens, so it stays as written.
  expect(html("[https://Example.com/docs](https://example.com/docs/intro)")).toMatch(
    link("https://example.com/docs/intro", "https://Example.com/docs"),
  );
  expect(html("See www.example.org.")).toMatch(link("http://www.example.org/", "www.example.org"));
  expect(html("[main.ts](https://example.com/main.ts)")).toMatch(
    link("https://example.com/main.ts", ".*main.ts.*"),
  );
});

it("leaves an address the main process refuses as plain text", () => {
  const text =
    "Not https://accounts.roblox.com@evil.example/login, https://example.com:99999 or https://";
  for (const html of [
    renderToStaticMarkup(createReplyRenderer()(text + " or [x](https://).", false)),
    renderToStaticMarkup(<MessageText text={text} />),
  ]) {
    expect(html).not.toContain("<a ");
    expect(html).toContain("https://accounts.roblox.com@evil.example/login");
  }
});

it("opens the files a reply names, links or embeds", () => {
  const files = (text: string) => {
    const html = renderToStaticMarkup(
      <OpenFile value={() => undefined}>{createReplyRenderer()(text, false)}</OpenFile>,
    );
    return Array.from(
      html.matchAll(/<button[^>]* data-file="([^"]*)"[^>]*>.*?<\/svg>([^<]*)<\/button>/g),
      ([, path, label]) => [path, label],
    );
  };
  expect(files("- `dragons.png` (front view)\n\nEdit src/main.ts.")).toEqual([
    ["dragons.png", "dragons.png"],
    ["src/main.ts", "src/main.ts"],
  ]);
  expect(
    files(
      "[`props.png`](/tmp/my%20sheets/props.png), [the script](src/Coins.luau:42), " +
        "[line 3](<C:\\game\\a.ts#L3>) and ![Dragons](dragons.png)",
    ),
  ).toEqual([
    ["/tmp/my sheets/props.png", "props.png"],
    ["src/Coins.luau", "the script"],
    ["C:\\game\\a.ts", "line 3"],
    ["dragons.png", "Dragons"],
  ]);
  // A web link keeps its page, and the viewer cannot show a place file.
  expect(files("[`main.ts`](https://example.com/main.ts) and Game.rbxl")).toEqual([]);
  expect(
    files("[a](//evil.example/a.png) [b](file:///C:/b.png) ![c](https://x.example/c.png)"),
  ).toEqual([]);
});

it("finds the folders of a reply, where the files it only names may be", () => {
  expect(
    mentionedFolders(
      "Files are in `/tmp/models-preview/`:\n- `a.png`\n\nSee src/ui/Shop.luau, C:\\art\\out. Not https://example.com/x/",
    ),
  ).toEqual(["/tmp/models-preview/", "src/ui/", "C:\\art\\out"]);
});

function codeText(html: string) {
  return html.match(/<pre><code>([\s\S]*?)<\/code><\/pre>/)?.[1]?.replaceAll(/<[^>]+>/g, "");
}

async function highlighted(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

it("keeps plain paragraphs intact as a reply grows into formatted text", () => {
  const render = createReplyRenderer();
  const stream = (text: string) => renderToStaticMarkup(render(text, true));
  expect(stream("First")).toBe("<p>First</p>\n");
  expect(stream("First\n\nCafé ☕")).toBe("<p>First</p>\n<p>Café ☕</p>\n");
  const start = "First\n\nCafé ☕\n\nUse";
  expect(stream(start)).toBe("<p>First</p>\n<p>Café ☕</p>\n<p>Use</p>\n");
  const comparison = start + " A & B";
  expect(stream(comparison)).toBe("<p>First</p>\n<p>Café ☕</p>\n<p>Use A &amp; B</p>\n");
  expect(stream(comparison + " **together**")).toBe(
    "<p>First</p>\n<p>Café ☕</p>\n<p>Use A &amp; B <strong>together</strong></p>\n",
  );
});

it("renders split emphasis, a growing fence and later text in the same reply", async () => {
  const render = createReplyRenderer();
  const stream = (text: string) => highlighted(render(text, true));
  expect(await stream("## Build\n\n**Sync")).toContain("<strong>Sync</strong>");
  const start = "## Build\n\n**Synced**\n\n~~~luau\nlocal x";
  expect(codeText(await stream(start))).toBe("local x\n");
  expect(await stream(start)).toContain('<span style="color:');
  const more = start + " = 1\n~~~\n\nDone";
  const html = await stream(more);
  expect(html).toContain("<h2>Build</h2>");
  expect(codeText(html)).toBe("local x = 1\n");
  expect(html).toContain("Copy code");
  expect(html).toContain("<p>Done</p>");
  expect(await stream(more)).toBe(html);
  expect(await stream(more + ".")).toBe(html.replace("Done", "Done."));
  expect(await highlighted(render(more, false))).toBe(html);
});

it("keeps the original source and multiline colors across edits, closure and a new fence", () => {
  const render = createCodeRenderer();
  for (const [lang, text] of [
    ["luau", "local n = 1\n--[[\nnotes\n]]\nreturn n + 2\n"],
    ["ts", "const n: number = 2;\n\nconsole.log(n);\n"],
  ] as const) {
    for (let i = 1; i < text.length; i++) {
      const partial = text.slice(0, i) + "\n";
      const streamed = renderToStaticMarkup(render(partial, lang, true));
      expect(streamed.replaceAll(/<[^>]+>/g, "")).toBe(partial);
      expect(streamed).toBe(renderToStaticMarkup(createCodeRenderer()(partial, lang, false)));
    }
    const closed = renderToStaticMarkup(render(text, lang, false));
    const colors = [...closed.matchAll(/color:light-dark\((#[a-f0-9]+), (#[a-f0-9]+)\)/g)];
    expect(new Set(colors.map((match) => match[1])).size).toBeGreaterThan(2);
    expect(new Set(colors.map((match) => match[2])).size).toBeGreaterThan(2);
  }
});

it.each(["", "unknown-language", "TSX"])("safely renders a '%s' code fence", async (lang) => {
  const render = createReplyRenderer();
  const html = await highlighted(render("~~~" + lang + "\n<script>\n~~~", false));
  expect(codeText(html)).toBe("&lt;script&gt;\n");
  expect(html.includes('<span style="color:')).toBe(lang === "TSX");
});

it("removes provisional formatting on stop and matches a reopened reply", () => {
  const render = createReplyRenderer();
  const text = "First\n\n**unfinished";
  expect(renderToStaticMarkup(render(text, true))).toContain("<strong>unfinished</strong>");
  const final = renderToStaticMarkup(render(text, false));
  expect(final).toContain("<p>**unfinished</p>");
  expect(renderToStaticMarkup(createReplyRenderer()(text, false))).toBe(final);
});

it.each(["~~~Mermaid"])("waits for the closing %s fence before previewing", (opening) => {
  const render = createReplyRenderer();
  const source = "flowchart LR\nA --> B";
  const start = opening + "\n" + source;
  for (const partial of [start, start + "\n" + opening.slice(0, 2)]) {
    const html = renderToStaticMarkup(render(partial, true));
    expect(html).not.toContain("reply-diagram");
    expect(codeText(html)).toContain("A --&gt; B");
  }
  const closed = start + "\n" + opening.slice(0, 3);
  expect(renderToStaticMarkup(render(closed, true))).toContain("reply-diagram");
  const text = closed + "\n\n**After**";
  const html = renderToStaticMarkup(render(text, true));
  expect(html.match(/reply-diagram/g)).toHaveLength(1);
  expect(html).toContain("<strong>After</strong>");
  expect(html).toBe(renderToStaticMarkup(createReplyRenderer()(text, false)));
});

it("keeps an interrupted diagram as plain source after stopping and reopening", () => {
  const render = createReplyRenderer();
  const text = "~~~mermaid\nflowchart LR\nA --> B";
  render(text, true);
  const saved = renderToStaticMarkup(render(text, false));
  expect(saved).toBe(renderToStaticMarkup(createReplyRenderer()(text, false)));
  expect(saved).not.toContain("reply-diagram");
  expect(saved).toContain("Copy code");
  expect(codeText(saved)).toBe("flowchart LR\nA --&gt; B\n");
});

it("revisits completed blocks when a link definition arrives later", () => {
  const render = createReplyRenderer();
  const first = "[Read][guide]\n\nMore text";
  expect(renderToStaticMarkup(render(first, true))).toContain("[Read][guide]");
  const html = renderToStaticMarkup(render(first + "\n\n[guide]: https://example.org/", true));
  expect(html).toContain("https://example.org/");
  expect(html).not.toContain("[guide]");
});

it("keeps lists, task boxes, tables and inline code in saved replies", () => {
  const text = "- [x] Run `build`\n\n| Part | Count |\n| --- | ---: |\n| Brick | 1 |";
  const html = renderToStaticMarkup(<MarkdownReply text={text} streaming={false} />);
  expect(html).toContain("<ul>");
  expect(html).toContain("disabled");
  expect(html).toContain("checked");
  expect(html).toContain("<code>build</code>");
  expect(html).toContain("<table>");
  expect(html).toContain('<td style="text-align:right">1</td>');
  expect(html).toContain("Copy Markdown");
});

it("keeps untrusted replies inert during and after streaming", () => {
  const render = createReplyRenderer();
  const text =
    'Hi <script>alert(1)</script> <img onerror="bad">\n\n[open](javascript:alert) ![alt](https://example.org/pixel)\n\n`<iframe>`';
  for (const streaming of [true, false]) {
    const html = renderToStaticMarkup(render(text, streaming));
    expect(html).not.toMatch(/<script|<iframe|onerror|<img|javascript:|example\.org/);
    expect(html).toContain("open alt");
    expect(html).toContain("&lt;iframe&gt;");
  }
});

it.each([
  ["$x^2$", "inline-block"],
  ["\\(x^2\\)", "inline-block"],
  ["$$x^2$$", "block"],
  ["\\[\nx^2\n\\]", "block"],
  ["```math\nx^2\n```", "block"],
])("renders %s while streaming and after reopening", (formula, layout) => {
  const render = createReplyRenderer();
  const text = "Before\n\n" + formula + "\n\n**After**";
  for (let i = 1; i < text.length; i++) render(text.slice(0, i), true);
  const html = renderToStaticMarkup(render(text, true));
  expect(html).toContain('class="reply-math ' + layout + '"');
  expect(html).toContain('role="img" aria-label="x^2');
  expect(html).toContain('viewBox="');
  expect(html).toContain("<strong>After</strong>");
  expect(renderToStaticMarkup(render(text, false))).toBe(html);
  expect(renderToStaticMarkup(createReplyRenderer()(text, false))).toBe(html);
});

it("preserves fraction bars, radical strokes and inline baselines", () => {
  const text = "Use $\\frac{1}{\\sqrt{x}}$ here.";
  const html = renderToStaticMarkup(createReplyRenderer()(text, false));
  expect(html).toContain("vertical-align:");
  expect(html).toContain("<rect");
  expect(html).toContain('stroke="currentColor"');
  expect(html).toContain('font-size="1000"');
});

it("leaves prices, unfinished inline math and example code readable", async () => {
  const text = "Pay $5 or $10. `$x$` and `\\(x\\)`\n\n~~~text\n\\[x\\] $$x$$\n~~~\n\nUse $y^2";
  const render = createReplyRenderer();
  const replies = await Promise.all([
    highlighted(render(text, true)),
    highlighted(render(text, false)),
  ]);
  for (const html of replies) {
    expect(html).not.toContain("reply-math");
    expect(html).toContain("Pay $5 or $10.");
    expect(html).toContain("<code>$x$</code>");
    expect(html).toContain("<code>\\(x\\)</code>");
    expect(codeText(html)).toBe("\\[x\\] $$x$$\n");
    expect(html).toContain("Use $y^2");
  }
});

it("keeps raw SVG and external paint references out of formulas", () => {
  const text =
    '<svg onload="bad"><use href="https://example.org"/></svg>\n\n' +
    "~~~math\n\\color{url(https://example.org)} x\n~~~\n\n$\\text{<script>}$";
  const html = renderToStaticMarkup(createReplyRenderer()(text, false));
  expect(html.match(/<svg /g)).toHaveLength(2);
  expect(html).not.toMatch(/<script|<use|onload=|href=|(?:fill|stroke|style)="[^"]*url\(/);
  expect(html).toContain("&lt;script&gt;");
});

const sentHtml = (text: string) =>
  renderToStaticMarkup(
    <MarkdownMessage text={text} renderText={(part) => <MessageText text={part} />} />,
  );

it("formats a sent message", () => {
  const html = sentHtml("## Done\n\n- **Nest:** see src/main.ts\n- `chest`");
  expect(html).toContain("<h2>Done</h2>");
  expect(html).toContain("<strong>Nest:</strong>");
  expect(html).toContain('data-file-type="typescript"');
  expect(html).toContain("<code>chest</code>");
});

it.each([
  ["code pasted without a fence", "if ready then\n  start()\n\tstop()\nend"],
  ["tags", "Put a <Frame> in <b>this</b>\n\n<Frame>\nhello\n</Frame>"],
  ["a Windows path", "Open C:\\games\\_old\\place now"],
  ["prices and tildes", "Pay $5 or $x$, ~5 to ~10"],
  ["a link definition alone", "[error]: failed"],
])("keeps %s as typed in a sent message", (_, text) => {
  const shown = sentHtml(text)
    .replaceAll("</p><p>", "\n\n")
    .replaceAll(/<[^>]+>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
  expect(shown.trim()).toBe(text);
});

it("adds no line break around the blocks of a sent list", () => {
  expect(sentHtml("- one\ntwo\n  - three\n\nend")).toContain(
    "<ul><li>one\ntwo<ul><li>three</li></ul></li></ul><p>end</p>",
  );
});
