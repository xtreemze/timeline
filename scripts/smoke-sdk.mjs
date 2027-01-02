import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const version = JSON.parse(await readFile("package.json", "utf8")).version;
const browser = await chromium.launch();
try {
  for (const [bundle, tag] of [
    ["luum-embed", "luum-embed-timeline"],
    ["xtreemze-project-site", "xt-project-timeline"],
  ]) {
    const page = await browser.newPage();
    const path = join(process.argv[2], `${bundle}-${version}`, `${bundle}.js`);
    const source = await readFile(path);
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/")
        return route.fulfill({ contentType: "text/html", body: "<body></body>" });
      if (url.pathname === "/sdk.js")
        return route.fulfill({ contentType: "text/javascript", body: source });
      return route.abort();
    });
    await page.goto("http://sdk.invalid/");
    const result = await page.evaluate(async (name) => {
      const sdk = await import("/sdk.js");
      const element = document.createElement(name);
      document.body.append(element);
      await element.updateComplete;
      return [
        Boolean(customElements.get(name)),
        sdk.PROJECT_SITE_KIT_VERSION,
        sdk.LUUM_EMBED_VERSION ?? null,
      ];
    }, tag);
    assert.deepEqual(result, [true, "0.7.0", bundle === "luum-embed" ? version : null]);
    console.log(`${bundle} loaded without external modules`);
    if (bundle === "luum-embed") {
      const geographic = await readFile(
        join(process.argv[2], `luum-embed-${version}`, "luum-embed-geographic.js"),
      );
      await page.route("**/geographic.js", (route) =>
        route.fulfill({ contentType: "text/javascript", body: geographic }),
      );
      const result = await page.evaluate(async () => {
        if (customElements.get("luum-embed-geographic"))
          throw new Error("Geographic dependency leaked into default embed");
        const sdk = await import("/geographic.js");
        const map = document.createElement("luum-embed-geographic");
        document.body.append(map);
        await map.updateComplete;
        return [
          Boolean(customElements.get("luum-embed-geographic")),
          sdk.LUUM_GEOGRAPHIC_EMBED_VERSION,
          Boolean(map.shadowRoot?.querySelector(".leaflet-map-pane")),
        ];
      });
      assert.deepEqual(result, [true, version, true]);
      console.log("luum geographic loaded separately without external modules");
    }
    await page.close();
  }
} finally {
  await browser.close();
}
