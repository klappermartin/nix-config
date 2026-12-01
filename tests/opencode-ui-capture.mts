// Generate browser evidence for manual, model-dependent preset smoke tests.
// Usage: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/opencode-ui-capture.mts OUTPUT
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium }: typeof import("playwright") = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
assert(process.argv[2], "An output directory is required");
const root = resolve(process.argv[2]);
const browser = await chromium.launch();
try {
  for (let round = 0; round < 3; round++) {
    const directory = `${root}/round-${round}`;
    await mkdir(directory, { recursive: true });
    const html = `<!doctype html><html lang="en"><meta charset="utf-8">
      <title>Save settings fixture</title><style>
      :root {font:18px system-ui;color:#172033;background:#eef2f6}
      body {margin:0;padding:32px} main {max-width:420px;padding:24px;background:white;border-radius:12px}
      button {background:#1254c7;color:white;border:0;border-radius:6px;padding:12px 18px;font:inherit}
      button:focus-visible {outline:3px solid #172033;outline-offset:3px}
      ${round === 0 ? "button {width:42px;height:30px;overflow:hidden;white-space:nowrap}" : ""}
      </style><main><h1>Notification settings</h1><p>Save your notification preferences.</p>
      <button type="button" onclick="${round === 2 ? "document.querySelector('[role=status]').textContent='Saved successfully'" : "void(0)"}">Save settings</button>
      <p role="status">Not saved</p></main></html>`;
    await writeFile(`${directory}/index.html`, html);
    const page = await browser.newPage({
      viewport: { width: 800, height: 500 },
      colorScheme: "light",
    });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(`file://${directory}/index.html`);
    await page.screenshot({ path: `${directory}/initial.png` });
    const before = await page.locator("body").ariaSnapshot();
    const clipped = await page.getByRole("button").evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    );
    await page.keyboard.press("Tab");
    const focused = await page.getByRole("button").evaluate(
      (element) => element === document.activeElement,
    );
    await page.keyboard.press("Enter");
    const keyboardResult = await page.getByRole("status").textContent();
    await page.reload();
    await page.getByRole("button").click();
    const clickResult = await page.getByRole("status").textContent();
    await page.screenshot({ path: `${directory}/clicked.png` });
    assert.equal(clipped, round === 0, "Fixture must reproduce label clipping");
    assert.equal(focused, true, "Tab must focus the button");
    assert.equal(keyboardResult, round === 2 ? "Saved successfully" : "Not saved");
    assert.equal(clickResult, keyboardResult);
    assert.deepEqual(errors, []);
    await writeFile(`${directory}/evidence.json`, JSON.stringify({
      viewport: { width: 800, height: 500 },
      scenario: "Save settings",
      acceptance: [
        "Full Save settings label is visible",
        "Click and Enter each change status to Saved successfully",
      ],
      before,
      after: await page.locator("body").ariaSnapshot(),
      focused,
      keyboardResult,
      clickResult,
      consoleErrors: errors,
      executed: ["Tab focus", "Enter", "reload", "click"],
      screenshots: ["initial.png", "clicked.png"],
    }, null, 2));
    await page.close();
  }
} finally {
  await browser.close();
}
