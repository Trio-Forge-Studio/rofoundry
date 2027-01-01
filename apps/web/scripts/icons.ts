import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const assets = new URL("../public/", import.meta.url);
const svg = await readFile(new URL("favicon.svg", assets), "utf8");
const wordmark = await readFile(new URL("wordmark.svg", assets), "utf8");
await using browser = await chromium.launch();
await Promise.all(
  [32, 180, 192, 512].map(async (size) => {
    await using page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<style>body{margin:0;background:#ff6186}svg{display:block;width:100%}</style>${svg}`,
    );
    const name = size === 180 ? "apple-touch-icon" : `favicon-${size}`;
    await page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, assets)) });
  }),
);

// The logo of the emails, which cannot show an SVG: components/Logo.tsx at three times its size.
const mark =
  "M0 34H36V24H96V48L77 55C61 61 61 72 75 78L84 82V92H22V82L33 77C45 71 45 60 36 56C19 55 6 46 0 34ZM12 12L19 5L33 21L29 25ZM36 0H48L41 17H36Z";
await using page = await browser.newPage({
  viewport: { width: 167, height: 41 },
  deviceScaleFactor: 3,
});
await page.setContent(
  `<style>
    body{margin:0;display:flex;align-items:center;gap:10px;height:41px;color:#fff}
    i{display:grid;place-items:center;width:38px;height:38px;margin-bottom:3px;border-radius:10.4px;background:#ff6186;box-shadow:0 3px 0 #c6315b}
    i svg{width:25.6px;height:24px}
    body>svg{width:118px;margin-bottom:3px}
  </style><i><svg viewBox="0 0 96 92"><path fill="#fff" d="${mark}"/></svg></i>${wordmark}`,
);
await page.screenshot({
  path: fileURLToPath(new URL("email/logo.png", assets)),
  omitBackground: true,
});
