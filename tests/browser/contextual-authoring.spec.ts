import { expect, type Locator, type Page, test } from "@playwright/test";
import { WORLD_TOUCH_HOLD_MS } from "../../src/interaction/world-touch-hold.ts";
import { touchscreen } from "../support/touch-gestures.ts";

type FractionPoint = { readonly x: number; readonly y: number };

async function certifyWebGlWorld(page: Page): Promise<boolean> {
  await page.goto("/lum/");
  const webgl2 = await page.evaluate(() => {
    try {
      return Boolean(document.createElement("canvas").getContext("webgl2"));
    } catch {
      return false;
    }
  });
  if (webgl2) {
    // The World bundle loads lazily (deck.gl from source under the dev server
    // takes ~8.5s cold), so startup gets its own budget instead of the 5s
    // interaction default. Behavioural assertions keep their normal timeouts.
    await expect(page.locator(".temporal-graph-canvas canvas").first()).toBeVisible({
      timeout: 30_000,
    });
  }
  return webgl2;
}

async function canvasPoint(page: Page, fraction: FractionPoint) {
  const box = await page.locator(".temporal-graph-canvas canvas").first().boundingBox();
  if (!box) throw new Error("World canvas has no live bounds.");
  return {
    x: box.x + box.width * fraction.x,
    y: box.y + box.height * fraction.y,
  };
}

async function installContextRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const world = document.querySelector(".temporal-graph-canvas");
    if (!world) throw new Error("World surface root is missing.");
    (
      globalThis as typeof globalThis & {
        __contextAuthoringRequests?: unknown[];
      }
    ).__contextAuthoringRequests = [];
    world.addEventListener("worldcontextrequest", (event) => {
      const request = event as CustomEvent<{
        source?: string;
        position?: { longitude?: number; latitude?: number; altitudeMeters?: number };
      }>;
      (
        globalThis as typeof globalThis & {
          __contextAuthoringRequests?: unknown[];
        }
      ).__contextAuthoringRequests?.push({
        source: request.detail?.source ?? null,
        position: request.detail?.position
          ? {
              longitude: Number(request.detail.position.longitude),
              latitude: Number(request.detail.position.latitude),
              altitudeMeters: Number(request.detail.position.altitudeMeters ?? 0),
            }
          : null,
      });
    });
  });
}

async function contextRequests(page: Page) {
  return page.evaluate(
    () =>
      (
        globalThis as typeof globalThis & {
          __contextAuthoringRequests?: Array<{
            source: string | null;
            position: {
              longitude: number;
              latitude: number;
              altitudeMeters: number;
            } | null;
          }>;
        }
      ).__contextAuthoringRequests ?? [],
  );
}

async function closeComposer(page: Page): Promise<void> {
  const composer = page.locator("#occurrence-composer");
  if ((await composer.getAttribute("active")) === null) return;
  await composer.locator("input").press("Escape");
  await expect(composer).not.toHaveAttribute("active", "");
}

async function discoverEmptyWorldPoint(page: Page): Promise<FractionPoint> {
  const composer = page.locator("#occurrence-composer");
  const candidates: readonly FractionPoint[] = [
    { x: 0.12, y: 0.18 },
    { x: 0.88, y: 0.18 },
    { x: 0.12, y: 0.82 },
    { x: 0.88, y: 0.82 },
    { x: 0.5, y: 0.16 },
    { x: 0.5, y: 0.84 },
    { x: 0.22, y: 0.5 },
    { x: 0.78, y: 0.5 },
    { x: 0.5, y: 0.5 },
    // Spaced markers can occupy any fixed point, so also sweep a coarse grid over the canvas.
    ...[0.1, 0.25, 0.4, 0.55, 0.7, 0.85].flatMap((y) =>
      [0.08, 0.25, 0.4, 0.55, 0.7, 0.85, 0.95].map((x) => ({ x, y })),
    ),
  ];

  // The probe reads the published context requests, so it records them itself.
  await installContextRecorder(page);

  for (const candidate of candidates) {
    const point = await canvasPoint(page, candidate);
    const before = (await contextRequests(page)).length;
    await page.mouse.click(point.x, point.y, { button: "right" });
    // Hit-testing decides: only empty world space publishes a context request with a world
    // coordinate. A marker or place pin under the pointer opens its own composer without one.
    const empty = await expect
      .poll(async () => (await contextRequests(page)).length > before, { timeout: 600 })
      .toBe(true)
      .then(
        () => true,
        () => false,
      );
    if (empty && (await composer.getAttribute("active")) !== null) return candidate;
    await closeComposer(page);
  }
  throw new Error("Could not find empty WorldSurface space through real context-menu input.");
}

interface RelationshipFocus {
  readonly focusId: string;
  readonly relationshipId: string;
  readonly subjectId: string;
  readonly objectId: string;
  readonly predicate: string;
}

async function relationshipFocuses(page: Page): Promise<RelationshipFocus[]> {
  await expect.poll(() => page.locator(".timeline-semantic-occurrence").count()).toBeGreaterThan(0);
  return page.evaluate(() => {
    const agentAPI = (
      window as typeof window & {
        TimelineAgentAPI?: {
          getProject?: () => {
            relationships?: Array<{
              id?: unknown;
              subjectId?: unknown;
              objectId?: unknown;
              predicate?: unknown;
              itemIds?: unknown[];
            }>;
          };
        };
      }
    ).TimelineAgentAPI;
    const relationships = agentAPI?.getProject?.()?.relationships ?? [];
    const focusIds = new Set(
      [...document.querySelectorAll<HTMLElement>(".timeline-semantic-occurrence")]
        .map((button) => button.dataset.id ?? "")
        .filter(Boolean),
    );

    const itemOwnerCounts = new Map<string, number>();
    for (const relationship of relationships) {
      for (const itemId of relationship.itemIds ?? []) {
        const id = String(itemId);
        itemOwnerCounts.set(id, (itemOwnerCounts.get(id) ?? 0) + 1);
      }
    }

    return relationships
      .map((relationship) => {
        const relationshipId = String(relationship.id ?? "");
        const exactRelationshipFocus = focusIds.has(relationshipId) ? relationshipId : "";
        const uniqueItemFocus =
          (relationship.itemIds ?? [])
            .map((itemId) => String(itemId))
            .find((itemId) => focusIds.has(itemId) && itemOwnerCounts.get(itemId) === 1) ?? "";
        const focusId = exactRelationshipFocus || uniqueItemFocus;
        return {
          focusId,
          relationshipId,
          subjectId: String(relationship.subjectId ?? ""),
          objectId: String(relationship.objectId ?? ""),
          predicate: String(relationship.predicate ?? ""),
        };
      })
      .filter(
        (relationship) =>
          relationship.focusId &&
          relationship.relationshipId &&
          relationship.subjectId &&
          relationship.objectId &&
          relationship.predicate,
      );
  });
}

/** Skips the test when an optional fixture is absent and narrows it otherwise. */
function requireFixture<T>(value: T | null | undefined, reason: string): T {
  if (value === null || value === undefined) test.skip(true, reason);
  return value as T;
}

async function focusRelationship(page: Page, relationship: RelationshipFocus): Promise<void> {
  const semantic = page.locator(`.timeline-semantic-occurrence[data-id="${relationship.focusId}"]`);
  await semantic.evaluate((button: HTMLButtonElement) => button.click());
  await expect(semantic).toHaveAttribute("data-selected", "");
}

async function openPersistentComposer(page: Page): Promise<Locator> {
  const composer = page.locator("#occurrence-composer");
  if ((await composer.getAttribute("active")) === null) {
    await composer.locator("button.compact").click();
  }
  await expect(composer).toHaveAttribute("active", "");
  await expect(composer.locator("input")).toBeFocused();
  return composer;
}

async function assertComposerInsideFooter(page: Page): Promise<void> {
  const composer = page.locator("#occurrence-composer");
  const input = composer.locator("input");
  const footer = page.locator(".app-tool-dock.app-footer-bar");
  await expect(composer).toHaveAttribute("active", "");
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();

  const [footerBox, inputBox] = await Promise.all([footer.boundingBox(), input.boundingBox()]);
  if (!footerBox || !inputBox) {
    throw new Error("Contextual composer footer geometry is unavailable.");
  }
  expect(inputBox.x).toBeGreaterThanOrEqual(footerBox.x - 1);
  expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(footerBox.x + footerBox.width + 1);
  expect(inputBox.y).toBeGreaterThanOrEqual(footerBox.y - 1);
  expect(inputBox.y + inputBox.height).toBeLessThanOrEqual(footerBox.y + footerBox.height + 1);

  const viewport = page.viewportSize();
  if (!viewport) throw new Error("Browser project has no viewport.");
  const documentSize = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  expect(documentSize.width).toBeLessThanOrEqual(viewport.width + 2);
  expect(documentSize.height).toBeLessThanOrEqual(viewport.height + 2);
}

async function selectEntityWithTimelineContext(page: Page): Promise<string> {
  const outline = page.getByRole("navigation", { name: "World objects" });
  const entities = outline
    .locator("h2", { hasText: "Entities" })
    .locator("xpath=following-sibling::ul[1]//button");
  await expect.poll(() => entities.count()).toBeGreaterThan(0);

  for (let index = 0; index < (await entities.count()); index += 1) {
    const button = entities.nth(index);
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");

    const selectedChronology = page.locator(
      '.timeline-semantic-occurrence[data-selected][aria-label^="Selected:"]',
    );
    if ((await selectedChronology.count()) === 0) continue;

    const id = await page.locator('.temporal-graph-canvas [role="status"]').evaluate((status) => {
      const match = status.textContent?.match(/Selected entity ([^\s(]+)/);
      return match?.[1] ?? "";
    });
    if (id) return id;
  }

  throw new Error("No accessible World entity projected to selected chronology context.");
}

test("reading mode does not silently activate or consume World authoring requests", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  test.skip(!(await certifyWebGlWorld(page)), "WebGL2 unavailable; WorldSurface is not active.");
  await expect(page.locator("#app-shell")).toHaveAttribute("data-reading", "true");
  const composer = page.locator("#occurrence-composer");
  const world = page.locator(".temporal-graph-canvas");
  await installContextRecorder(page);

  await world.focus();
  await page.keyboard.press("Shift+F10");
  expect((await contextRequests(page)).at(-1)?.source).toBe("keyboard");
  await expect(composer).not.toHaveAttribute("active", "");
  await expect(composer).toBeHidden();

  const accepted = await world.evaluate((element) =>
    element.dispatchEvent(
      new CustomEvent("worldcontextrequest", {
        bubbles: true,
        cancelable: true,
        detail: { position: { longitude: 12, latitude: 40 } },
      }),
    ),
  );
  expect(accepted, "reading mode leaves the context request unconsumed").toBe(true);
  await expect(composer).not.toHaveAttribute("active", "");

  await page.locator("#project-menu-toggle").click();
  await page.locator("#editing-mode-toggle").click();
  await expect(page.locator("#app-shell")).toHaveAttribute("data-reading", "false");
  await world.focus();
  await page.keyboard.press("Shift+F10");
  await assertComposerInsideFooter(page);
});

test.describe("contextual world authoring certification", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("lum:editing", "on"));
  });
  test("real empty-world context menu opens the footer composer at a world coordinate", async ({
    page,
  }) => {
    test.skip(!(await certifyWebGlWorld(page)), "WebGL2 unavailable; WorldSurface is not active.");
    await installContextRecorder(page);

    await discoverEmptyWorldPoint(page);
    await assertComposerInsideFooter(page);

    const request = (await contextRequests(page)).at(-1);
    expect(request?.position).not.toBeNull();
    expect(Number.isFinite(request?.position?.longitude)).toBe(true);
    expect(Number.isFinite(request?.position?.latitude)).toBe(true);
  });

  test("stationary empty-world long press opens authoring while quick movement does not", async ({
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch, "Requires a touch-enabled browser project.");
    test.skip(!(await certifyWebGlWorld(page)), "WebGL2 unavailable; WorldSurface is not active.");

    const empty = await discoverEmptyWorldPoint(page);
    await closeComposer(page);

    const start = await canvasPoint(page, empty);
    const swipeFinger = await touchscreen(page);
    await swipeFinger.move([start]);
    const inwardDx = empty.x > 0.5 ? -54 : 54;
    await swipeFinger.move([{ x: start.x + inwardDx, y: start.y }]);
    await page.waitForTimeout(WORLD_TOUCH_HOLD_MS + 120);
    await expect(page.locator("#occurrence-composer")).not.toHaveAttribute("active", "");
    await swipeFinger.end();

    const settled = await canvasPoint(page, empty);
    const holdFinger = await touchscreen(page);
    await holdFinger.move([settled]);
    await expect
      .poll(() => page.locator("#occurrence-composer").getAttribute("active"), {
        timeout: WORLD_TOUCH_HOLD_MS + 1_500,
      })
      .not.toBeNull();
    await holdFinger.end();

    await assertComposerInsideFooter(page);
  });

  test("Shift+F10 launches contextual authoring from the keyboard on the current world", async ({
    page,
  }) => {
    test.skip(!(await certifyWebGlWorld(page)), "WebGL2 unavailable; WorldSurface is not active.");
    await installContextRecorder(page);

    const world = page.locator(".temporal-graph-canvas");
    await world.focus();
    await page.keyboard.press("Shift+F10");

    await assertComposerInsideFooter(page);
    const request = (await contextRequests(page)).at(-1);
    expect(request?.source).toBe("keyboard");
    expect(Number.isFinite(request?.position?.longitude)).toBe(true);
    expect(Number.isFinite(request?.position?.latitude)).toBe(true);
  });

  test("accepting an action advances the live combobox to object suggestions", async ({
    page,
  }, testInfo) => {
    await page.goto("/lum/");
    const entityIds = await page.evaluate(() => {
      const project = (
        window as typeof window & {
          TimelineAgentAPI?: {
            getProject?: () => { entities?: Array<{ id?: unknown }> };
          };
        }
      ).TimelineAgentAPI?.getProject?.();
      return (project?.entities ?? [])
        .map((entity) => String(entity.id ?? ""))
        .filter(Boolean)
        .slice(0, 2);
    });
    test.skip(entityIds.length < 2, "Example project needs at least two entities.");

    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");
    const guidance = composer.locator(".stage");
    const subjectId = requireFixture(entityIds[0], "World exposes no entity to compose with.");

    await input.press("ControlOrMeta+a");
    await input.pressSequentially(`@${subjectId} rece`);
    await expect(guidance).toHaveText("↑↓ choose · Enter accept");
    const keyboardAction = composer.getByRole("option", { name: /^receives\b/ }).first();
    await expect(keyboardAction).toBeVisible();
    // Model a fast user replacing the accepted action before the deferred
    // caret reinforcement has run. The user's selection owns the next frame.
    await page.clock.install();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
    await input.press("Enter");

    await expect(input).toHaveValue(`@${subjectId} receives `);
    await expect(composer.getByRole("option").first()).toBeVisible();

    await input.press("ControlOrMeta+a");
    await page.clock.runFor(64);
    await expect(input).toHaveJSProperty("selectionStart", 0);
    await expect(input).toHaveJSProperty("selectionEnd", `@${subjectId} receives `.length);
    await page.clock.resume();
    await input.pressSequentially(`@${subjectId} rece`);
    const pointerAction = composer.getByRole("option", { name: /^receives\b/ }).first();
    await expect(pointerAction).toBeVisible();
    if (testInfo.project.use.hasTouch) {
      await pointerAction.tap();
    } else {
      await pointerAction.click();
    }

    await expect(input).toHaveValue(`@${subjectId} receives `);
    await expect(composer.getByRole("option").first()).toBeVisible();
  });

  test("selected occurrence composition edits the canonical relationship in place", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const [candidate] = await relationshipFocuses(page);
    const relationship = requireFixture(
      candidate,
      "Example project exposes no focusable relationship occurrence.",
    );

    await focusRelationship(page, relationship);
    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");
    const initial = await input.inputValue();
    expect(initial).toContain(
      `@${relationship.subjectId} ${relationship.predicate} @${relationship.objectId}`,
    );

    const beforeCount = await page.evaluate(
      () =>
        (
          window as typeof window & {
            TimelineAgentAPI?: { getProject?: () => { relationships?: unknown[] } };
          }
        ).TimelineAgentAPI?.getProject?.()?.relationships?.length ?? 0,
    );
    const replacementPredicate = relationship.predicate === "reframes" ? "recounts" : "reframes";
    const edited = initial.replace(
      `@${relationship.subjectId} ${relationship.predicate} @${relationship.objectId}`,
      `@${relationship.subjectId} ${replacementPredicate} @${relationship.objectId}`,
    );
    expect(edited).not.toBe(initial);
    await input.fill(edited);
    await input.press("Enter");

    await expect
      .poll(async () =>
        page.evaluate((relationshipId) => {
          const project = (
            window as typeof window & {
              TimelineAgentAPI?: {
                getProject?: () => {
                  relationships?: Array<{ id?: unknown; predicate?: unknown }>;
                };
              };
            }
          ).TimelineAgentAPI?.getProject?.();
          const relationships = project?.relationships ?? [];
          return {
            count: relationships.length,
            predicate: String(
              relationships.find((candidate) => String(candidate.id) === relationshipId)
                ?.predicate ?? "",
            ),
          };
        }, relationship.relationshipId),
      )
      .toEqual({
        count: beforeCount,
        predicate: replacementPredicate,
      });

    const persisted = await page.evaluate((relationshipId) => {
      const relationships =
        (
          window as typeof window & {
            TimelineAgentAPI?: {
              getProject?: () => {
                relationships?: Array<{ id?: unknown; predicate?: unknown }>;
              };
            };
          }
        ).TimelineAgentAPI?.getProject?.()?.relationships ?? [];
      return relationships.filter((candidate) => String(candidate.id) === relationshipId);
    }, relationship.relationshipId);
    expect(persisted).toHaveLength(1);
    expect(String(persisted[0]?.predicate)).toBe(replacementPredicate);
    expect(await input.inputValue()).toContain(
      `@${relationship.subjectId} ${replacementPredicate} @${relationship.objectId}`,
    );
  });

  test("compatibility item links do not impose false canonical time equality", async ({ page }) => {
    await page.goto("/lum/");
    const validation = await page.evaluate(() => {
      const api = (
        window as typeof window & {
          TimelineAgentAPI?: {
            getProject?: () => any;
            validateProject?: (project: any) => {
              valid?: boolean;
              errors?: string[];
            };
          };
        }
      ).TimelineAgentAPI;
      const project = api?.getProject?.();
      if (!project || !api?.validateProject) return null;

      const items = Array.isArray(project.items) ? project.items : [];
      const relationship = (project.relationships ?? []).find((candidate: any) => {
        const ids = Array.isArray(candidate.itemIds) ? candidate.itemIds.map(String) : [];
        if (ids.length !== 1 || !candidate.time || candidate.time.end) return false;
        const item = items.find((entry: any) => String(entry.id) === ids[0]);
        return item?.kind === "event" && Boolean(item?.time?.start?.value);
      });
      if (!relationship) return null;
      const item = items.find((entry: any) => String(entry.id) === String(relationship.itemIds[0]));
      if (!item) return null;

      item.start = "2099-01-16";
      item.time = {
        ...structuredClone(item.time),
        start: {
          ...structuredClone(item.time.start),
          value: "2099-01-16",
        },
      };
      return api.validateProject(project);
    });
    const checked = requireFixture(
      validation,
      "Example project needs an event-backed relationship.",
    );

    expect(checked.valid).toBe(true);
    expect(checked.errors ?? []).not.toContainEqual(
      expect.stringMatching(/Canonical occurrence time and its linked projections must agree/i),
    );
  });

  test("material occurrence edits surface semantic-support review and invalidate confidence", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const [candidate] = await relationshipFocuses(page);
    const relationship = requireFixture(
      candidate,
      "Example project exposes no focusable relationship occurrence.",
    );

    await page.evaluate((relationshipId) => {
      const api = (
        window as typeof window & {
          TimelineAgentAPI?: {
            getProject?: () => any;
            replaceProject?: (project: any) => unknown;
          };
        }
      ).TimelineAgentAPI;
      const project = api?.getProject?.();
      if (!project || !api?.replaceProject) throw new Error("Timeline agent API is unavailable.");
      const candidate = (project.relationships ?? []).find(
        (entry: any) => String(entry.id) === relationshipId,
      );
      if (!candidate) throw new Error("Relationship fixture disappeared.");
      candidate.confidence = 0.91;
      api.replaceProject(project);
    }, relationship.relationshipId);

    await focusRelationship(page, relationship);
    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");
    const initial = await input.inputValue();
    const replacementPredicate = relationship.predicate === "reframes" ? "recounts" : "reframes";
    const edited = initial.replace(
      `@${relationship.subjectId} ${relationship.predicate} @${relationship.objectId}`,
      `@${relationship.subjectId} ${replacementPredicate} @${relationship.objectId}`,
    );
    expect(edited).not.toBe(initial);

    await input.fill(edited);
    await input.press("Enter");

    await expect(page.locator("#status")).toContainText(
      "Review its evidence, confidence, and semantic context",
    );
    await expect
      .poll(async () =>
        page.evaluate((relationshipId) => {
          const relationship = (
            window as typeof window & {
              TimelineAgentAPI?: { getProject?: () => any };
            }
          ).TimelineAgentAPI?.getProject?.()?.relationships?.find(
            (candidate: any) => String(candidate.id) === relationshipId,
          );
          return {
            confidence: relationship?.confidence ?? null,
            review: relationship?.attributes?.semanticReview ?? null,
          };
        }, relationship.relationshipId),
      )
      .toEqual({
        confidence: null,
        review: {
          required: true,
          reasons: ["predicate-changed"],
        },
      });
  });

  test("editing canonical time from one timeline projection updates every linked projection", async ({
    page,
  }) => {
    await page.goto("/lum/");

    const fixture = await page.evaluate(() => {
      const api = (
        window as typeof window & {
          TimelineAgentAPI?: {
            getProject?: () => any;
            replaceProject?: (project: any) => unknown;
          };
        }
      ).TimelineAgentAPI;
      const project = api?.getProject?.();
      if (!project || !api?.replaceProject) return null;

      const items = Array.isArray(project.items) ? project.items : [];
      const relationships = Array.isArray(project.relationships) ? project.relationships : [];
      const relationship = relationships.find((candidate: any) => {
        const ids = Array.isArray(candidate.itemIds) ? candidate.itemIds.map(String) : [];
        if (ids.length !== 1 || candidate.time?.end) return false;
        const item = items.find((entry: any) => String(entry.id) === ids[0]);
        return item?.kind === "event" && Boolean(candidate.time?.start?.value ?? item?.start);
      });
      if (!relationship) return null;

      const sourceId = String(relationship.itemIds[0]);
      const sourceItem = items.find((entry: any) => String(entry.id) === sourceId);
      if (!sourceItem) return null;
      const copyId = `${sourceId}-temporal-projection-test`;
      project.items = items.filter((entry: any) => String(entry.id) !== copyId);
      project.items.push({
        ...structuredClone(sourceItem),
        id: copyId,
        title: `${String(sourceItem.title ?? sourceId)} projection`,
      });
      relationship.itemIds = [sourceId, copyId];
      for (const story of Array.isArray(project.stories) ? project.stories : []) {
        const storyItemIds = Array.isArray(story.itemIds) ? story.itemIds.map(String) : [];
        if (storyItemIds.includes(sourceId) && !storyItemIds.includes(copyId)) {
          story.itemIds = [...storyItemIds, copyId];
        }
      }
      api.replaceProject(project);
      return {
        relationshipId: String(relationship.id),
        sourceId,
        copyId,
        oldStart: String(relationship.time?.start?.value ?? sourceItem.start),
      };
    });
    const seeded = requireFixture(
      fixture,
      "Example project needs a simple event-backed relationship.",
    );

    const copiedProjection = page.locator(
      `.timeline-semantic-occurrence[data-id="${seeded.copyId}"]`,
    );
    await expect(copiedProjection).toBeVisible();
    // Semantic occurrence buttons are the timeline's accessibility mirror and sit
    // under the World canvas; activate them the way focusRelationship() does.
    await copiedProjection.evaluate((button: HTMLButtonElement) => button.click());
    await expect(copiedProjection).toHaveAttribute("data-selected", "");

    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");
    const initial = await input.inputValue();
    expect(initial).toContain(` on ${seeded.oldStart}`);

    const replacementStart = "2099-01-15";
    const edited = initial.replace(` on ${seeded.oldStart}`, ` on ${replacementStart}`);
    expect(edited).not.toBe(initial);
    await input.fill(edited);
    await input.press("Enter");

    await expect
      .poll(async () =>
        page.evaluate(
          ({ relationshipId, itemIds }) => {
            const project = (
              window as typeof window & {
                TimelineAgentAPI?: { getProject?: () => any };
              }
            ).TimelineAgentAPI?.getProject?.();
            const relationship = (project?.relationships ?? []).find(
              (candidate: any) => String(candidate.id) === relationshipId,
            );
            return {
              relationshipStart: String(relationship?.time?.start?.value ?? ""),
              items: itemIds.map((itemId: string) => {
                const item = (project?.items ?? []).find(
                  (candidate: any) => String(candidate.id) === itemId,
                );
                return {
                  id: itemId,
                  start: String(item?.start ?? ""),
                  timeStart: String(item?.time?.start?.value ?? ""),
                };
              }),
            };
          },
          {
            relationshipId: seeded.relationshipId,
            itemIds: [seeded.sourceId, seeded.copyId],
          },
        ),
      )
      .toEqual({
        relationshipStart: replacementStart,
        items: [
          { id: seeded.sourceId, start: replacementStart, timeStart: replacementStart },
          { id: seeded.copyId, start: replacementStart, timeStart: replacementStart },
        ],
      });
  });

  test("dirty composer draft requires explicit adoption of a newly selected occurrence", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const relationships = await relationshipFocuses(page);
    test.skip(relationships.length < 2, "Example project needs two focusable relationships.");
    const first = requireFixture(
      relationships[0],
      "Example project needs two focusable relationships.",
    );
    const second = requireFixture(
      relationships.find((relationship) => relationship.relationshipId !== first.relationshipId),
      "Example project needs two distinct focusable relationships.",
    );

    await focusRelationship(page, first);
    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");
    const baseline = await input.inputValue();
    const dirty = `${baseline} `;
    await input.fill(dirty);
    await input.press("Escape");
    await expect(composer).not.toHaveAttribute("active", "");

    await focusRelationship(page, second);
    await openPersistentComposer(page);

    await expect(input).toHaveValue(dirty);
    const pending = composer.locator('[data-context-kind="pending-selection"]');
    await expect(pending).toBeVisible();
    await expect(pending).toContainText("Use selected context");

    await pending.click();
    await expect(input).not.toHaveValue(dirty);
    const adopted = await input.inputValue();
    expect(adopted).toContain(`@${second.subjectId} ${second.predicate} @${second.objectId}`);
  });

  test("canonical World selection propagates to timeline and survives as the composer @id seed", async ({
    page,
  }) => {
    test.skip(!(await certifyWebGlWorld(page)), "WebGL2 unavailable; WorldSurface is not active.");

    const entityId = await selectEntityWithTimelineContext(page);
    await expect(
      page.locator('.timeline-semantic-occurrence[data-selected][aria-label^="Selected:"]'),
    ).not.toHaveCount(0);

    const world = page.locator(".temporal-graph-canvas");
    await world.focus();
    await page.keyboard.press("Shift+F10");

    const input = page.locator("#occurrence-composer input");
    await expect(input).toHaveValue("@" + entityId + " ");
    const canonicalExists = await page.evaluate((id) => {
      const agentAPI = (
        window as typeof window & { TimelineAgentAPI?: { getProject?: () => unknown } }
      ).TimelineAgentAPI;
      const project = agentAPI?.getProject?.();
      return Boolean(project?.entities?.some((entity) => String(entity.id) === id));
    }, entityId);
    expect(canonicalExists).toBe(true);

    await input.press("Escape");
    await expect(page.locator("#occurrence-composer")).not.toHaveAttribute("active", "");
    await expect(
      page.locator('.timeline-semantic-occurrence[data-selected][aria-label^="Selected:"]'),
    ).not.toHaveCount(0);
  });

  test("closing contextual authoring restores its World invoker without changing selection or scroll", async ({
    page,
  }) => {
    test.skip(!(await certifyWebGlWorld(page)), "WebGL2 unavailable; WorldSurface is not active.");

    const entityId = await selectEntityWithTimelineContext(page);
    const selectedChronology = page.locator(
      '.timeline-semantic-occurrence[data-selected][aria-label^="Selected:"]',
    );
    await expect(selectedChronology).not.toHaveCount(0);

    const world = page.locator(".temporal-graph-canvas");
    await world.focus();
    await expect(world).toBeFocused();

    const beforeScroll = await page.evaluate(() => ({
      x: globalThis.scrollX,
      y: globalThis.scrollY,
    }));

    await page.keyboard.press("Shift+F10");
    const composer = page.locator("#occurrence-composer");
    const input = composer.locator("input");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("@" + entityId + " ");

    await input.press("Escape");
    await expect(composer).not.toHaveAttribute("active", "");
    await expect(world).toBeFocused();
    await expect(selectedChronology).not.toHaveCount(0);

    const afterScroll = await page.evaluate(() => ({
      x: globalThis.scrollX,
      y: globalThis.scrollY,
    }));
    expect(afterScroll).toEqual(beforeScroll);
  });

  test("live place and time defaults stay visible without restoring a duplicate context row", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const composer = await openPersistentComposer(page);
    await composer.evaluate((element) => {
      const live = element as HTMLElement & {
        setWorldContext?: (longitude: number, latitude: number, zoom: number) => void;
        setTimelineViewport?: (start: number, end: number) => void;
      };
      live.setWorldContext?.(18.0686, 59.3293, 12);
      const center = Date.UTC(2026, 8, 28, 12, 0, 0);
      live.setTimelineViewport?.(center - 3_600_000, center + 3_600_000);
    });

    const place = composer.locator('[data-chip-kind="live-place"]');
    const time = composer.locator('[data-chip-kind="live-time"]');
    await expect(place).toBeVisible();
    await expect(time).toBeVisible();
    await expect(place).toHaveAttribute("data-chip-variant", "ghost");
    await expect(time).toHaveAttribute("data-chip-variant", "ghost");
    await expect(composer.locator(".context-row")).toHaveCount(0);
    await expect(composer.locator("button.context-chip")).toHaveCount(0);
  });

  test("visible Approve occurrence control commits a sentence edit without pressing Enter", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const [candidate] = await relationshipFocuses(page);
    const relationship = requireFixture(
      candidate,
      "Example project exposes no focusable relationship occurrence.",
    );

    await focusRelationship(page, relationship);
    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");
    const initial = await input.inputValue();
    const replacementPredicate = relationship.predicate === "reframes" ? "recounts" : "reframes";
    const edited = initial.replace(
      `@${relationship.subjectId} ${relationship.predicate} @${relationship.objectId}`,
      `@${relationship.subjectId} ${replacementPredicate} @${relationship.objectId}`,
    );
    expect(edited).not.toBe(initial);
    await input.fill(edited);

    const approve = composer.getByRole("button", { name: "Approve occurrence" });
    await expect(approve).toBeEnabled();
    await approve.click();

    await expect
      .poll(async () =>
        page.evaluate((relationshipId) => {
          const relationship = (
            window as typeof window & {
              TimelineAgentAPI?: { getProject?: () => any };
            }
          ).TimelineAgentAPI?.getProject?.()?.relationships?.find(
            (candidate: any) => String(candidate.id) === relationshipId,
          );
          return relationship?.predicate ?? null;
        }, relationship.relationshipId),
      )
      .toBe(replacementPredicate);
  });

  test("Ctrl+Enter finalizes the same sentence transaction without consuming a suggestion", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const [candidate] = await relationshipFocuses(page);
    const relationship = requireFixture(
      candidate,
      "Example project exposes no focusable relationship occurrence.",
    );

    await focusRelationship(page, relationship);
    const composer = await openPersistentComposer(page);
    const input = composer.locator('input[role="combobox"]');
    const initial = await input.inputValue();
    const replacementPredicate = relationship.predicate === "reframes" ? "recounts" : "reframes";
    const edited = initial.replace(
      `@${relationship.subjectId} ${relationship.predicate} @${relationship.objectId}`,
      `@${relationship.subjectId} ${replacementPredicate} @${relationship.objectId}`,
    );
    expect(edited).not.toBe(initial);
    await input.fill(edited);
    await input.press("Control+Enter");

    await expect
      .poll(async () =>
        page.evaluate((relationshipId) => {
          const relationship = (
            window as typeof window & {
              TimelineAgentAPI?: { getProject?: () => any };
            }
          ).TimelineAgentAPI?.getProject?.()?.relationships?.find(
            (candidate: any) => String(candidate.id) === relationshipId,
          );
          return relationship?.predicate ?? null;
        }, relationship.relationshipId),
      )
      .toBe(replacementPredicate);
  });

  test("Ctrl+Enter commits while a mid-sentence suggestion is highlighted", async ({ page }) => {
    await page.goto("/lum/");
    const [candidate] = await relationshipFocuses(page);
    const relationship = requireFixture(
      candidate,
      "Example project exposes no focusable relationship occurrence.",
    );

    await focusRelationship(page, relationship);
    const composer = await openPersistentComposer(page);
    const input = composer.locator('input[role="combobox"]');
    const initial = await input.inputValue();
    const replacementPredicate = relationship.predicate === "reframes" ? "recounts" : "reframes";
    const edited = initial.replace(
      `@${relationship.subjectId} ${relationship.predicate} @${relationship.objectId}`,
      `@${relationship.subjectId} ${replacementPredicate} @${relationship.objectId}`,
    );
    expect(edited).not.toBe(initial);
    await input.fill(edited);
    // Caret inside the action, where plain Enter would accept the highlighted suggestion.
    await input.evaluate((field: HTMLInputElement, action: string) => {
      const offset = field.value.indexOf(action) + 2;
      field.setSelectionRange(offset, offset);
      field.dispatchEvent(new Event("select", { bubbles: true }));
    }, replacementPredicate);
    await expect(composer.getByRole("option").first()).toBeVisible();
    await input.press("Control+Enter");

    await expect
      .poll(() =>
        page.evaluate((relationshipId) => {
          const project = (
            window as typeof window & {
              TimelineAgentAPI?: {
                getProject?: () => {
                  relationships?: Array<{ id?: unknown; predicate?: unknown }>;
                };
              };
            }
          ).TimelineAgentAPI?.getProject?.();
          const match = (project?.relationships ?? []).find(
            (entry) => String(entry.id) === relationshipId,
          );
          return String(match?.predicate ?? "");
        }, relationship.relationshipId),
      )
      .toBe(replacementPredicate);
    await expect(input).toHaveValue(edited);
  });

  test("Details bridges an existing occurrence into the full edge editor", async ({ page }) => {
    await page.goto("/lum/");
    const [candidate] = await relationshipFocuses(page);
    const relationship = requireFixture(
      candidate,
      "Example project exposes no focusable relationship occurrence.",
    );

    await focusRelationship(page, relationship);
    const composer = await openPersistentComposer(page);
    await composer.getByRole("button", { name: "Details" }).click();

    await expect(page.locator("#graph-edge-id")).toHaveValue(relationship.relationshipId);
    await expect(page.locator("#graph-edge-predicate")).toHaveValue(relationship.predicate);
  });

  test("selected occurrence context stays inside the promoted composer card", async ({ page }) => {
    await page.goto("/lum/");
    const [candidate] = await relationshipFocuses(page);
    const relationship = requireFixture(
      candidate,
      "Example project exposes no focusable relationship occurrence.",
    );

    await focusRelationship(page, relationship);
    const composer = await openPersistentComposer(page);
    await expect(composer.locator(".composer-occurrence-card")).toBeVisible();
    await expect(composer.locator(".composer-card-heading")).toBeVisible();
    await expect(composer.locator('button.context-chip[data-context-kind="details"]')).toHaveCount(
      0,
    );
    await expect(page.locator("#graph-edge-id")).not.toBeVisible();
  });

  test("mobile touch can finalize an occurrence edit through the visible approval control", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "Mobile Chrome",
      "Touch parity is certified on Mobile Chrome.",
    );
    await page.goto("/lum/");
    const [candidate] = await relationshipFocuses(page);
    const relationship = requireFixture(
      candidate,
      "Example project exposes no focusable relationship occurrence.",
    );

    await focusRelationship(page, relationship);
    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");
    const initial = await input.inputValue();
    const replacementPredicate = relationship.predicate === "reframes" ? "recounts" : "reframes";
    const edited = initial.replace(
      `@${relationship.subjectId} ${relationship.predicate} @${relationship.objectId}`,
      `@${relationship.subjectId} ${replacementPredicate} @${relationship.objectId}`,
    );
    expect(edited).not.toBe(initial);
    await input.fill(edited);

    const approve = composer.getByRole("button", { name: "Approve occurrence" });
    await approve.tap();
    await expect
      .poll(async () =>
        page.evaluate((relationshipId) => {
          const relationship = (
            window as typeof window & {
              TimelineAgentAPI?: { getProject?: () => any };
            }
          ).TimelineAgentAPI?.getProject?.()?.relationships?.find(
            (candidate: any) => String(candidate.id) === relationshipId,
          );
          return relationship?.predicate ?? null;
        }, relationship.relationshipId),
      )
      .toBe(replacementPredicate);
  });

  test("suggestion clicks compose subject action and object without erasing accepted components", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");
    await input.fill("");
    await input.focus();

    const firstOption = composer.locator(".option").first();
    await expect(firstOption).toBeVisible();
    await firstOption.click();
    const subject = await input.inputValue();
    expect(subject.trim().length).toBeGreaterThan(0);
    expect(subject.endsWith(" ")).toBe(true);

    await expect(firstOption).toBeVisible();
    await firstOption.click();
    const subjectAndAction = await input.inputValue();
    expect(subjectAndAction.startsWith(subject)).toBe(true);
    expect(subjectAndAction.length).toBeGreaterThan(subject.length);

    await expect(firstOption).toBeVisible();
    await firstOption.click();
    const subjectActionObject = await input.inputValue();
    expect(subjectActionObject.startsWith(subjectAndAction)).toBe(true);
    expect(subjectActionObject.length).toBeGreaterThan(subjectAndAction.length);
  });

  test("suggestion rows render semantic glyphs in the SVG namespace with their accent styling", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const composer = await openPersistentComposer(page);
    const input = composer.locator("input");

    await page.evaluate(() => {
      const liveComposer = document.querySelector("#occurrence-composer") as HTMLElement & {
        setData?: (data: unknown) => void;
      };
      liveComposer.setData?.({
        entities: [
          {
            id: "icon-contract-alice",
            name: "Icon Contract Alice",
            type: "person",
            icon: "person",
            attributes: { style: { color: "#42658a" } },
          },
        ],
        places: [],
        categories: [],
        tags: [],
        predicates: [],
      });
    });

    await input.fill("");
    await input.focus();
    const option = composer.getByRole("option", { name: /Icon Contract Alice/ }).first();
    await expect(option).toBeVisible();
    await expect(option).toHaveAttribute("data-semantic-color", "true");

    const icon = option.locator(".option-icon");
    await expect(icon).toBeVisible();
    await expect.poll(async () => icon.locator("path").count()).toBeGreaterThan(0);
    expect(
      await icon
        .locator("path")
        .first()
        .evaluate((path) => path.namespaceURI),
    ).toBe("http://www.w3.org/2000/svg");
    expect(
      await option.evaluate((element) =>
        getComputedStyle(element).getPropertyValue("--suggestion-accent").trim(),
      ),
    ).not.toBe("");
  });

  test("promoted occurrence-card heading renders its semantic glyph in the SVG namespace", async ({
    page,
  }) => {
    await page.goto("/lum/");
    const composer = await openPersistentComposer(page);

    await page.evaluate(() => {
      const liveComposer = document.querySelector("#occurrence-composer") as HTMLElement & {
        setSelectionContext?: (context: unknown) => void;
      };
      liveComposer.setSelectionContext?.({
        selectedOccurrenceId: "icon-contract-occurrence",
        title: "Icon Contract Occurrence",
        appearance: { icon: "evidence", color: "#8a5a42" },
      });
    });

    const headingIcon = composer.locator(".composer-heading-icon");
    await expect(headingIcon).toBeVisible();
    await expect.poll(async () => headingIcon.locator("path").count()).toBeGreaterThan(0);
    expect(
      await headingIcon
        .locator("path")
        .first()
        .evaluate((path) => path.namespaceURI),
    ).toBe("http://www.w3.org/2000/svg");
  });

  test("S23-class portrait and landscape keep contextual composer fully contained without document scroll", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "Mobile Chrome",
      "Run the explicit S23-size certification once on the touch/mobile project.",
    );
    // Two sequential cold app loads (one per orientation) exceed the 30s default.
    test.setTimeout(90_000);

    const cases = [
      { name: "portrait", width: 360, height: 780 },
      { name: "landscape", width: 780, height: 360 },
    ] as const;

    for (const viewport of cases) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      test.skip(
        !(await certifyWebGlWorld(page)),
        "WebGL2 unavailable; WorldSurface is not active.",
      );

      await discoverEmptyWorldPoint(page);
      await assertComposerInsideFooter(page);

      const composer = page.locator("#occurrence-composer");
      const input = composer.locator("input");
      await expect(input).toHaveAttribute("role", "combobox");
      await expect(input).toHaveAttribute("aria-expanded");
      await expect(input).toBeFocused();

      const visualContainment = await page.evaluate(() => {
        const visual = window.visualViewport;
        const composer = document.querySelector("#occurrence-composer");
        const footer = document.querySelector(".app-tool-dock.app-footer-bar");
        if (!(composer instanceof HTMLElement) || !(footer instanceof HTMLElement)) return null;
        const composerRect = composer.getBoundingClientRect();
        const footerRect = footer.getBoundingClientRect();
        const visualWidth = visual?.width ?? window.innerWidth;
        const visualHeight = visual?.height ?? window.innerHeight;
        return {
          composer: {
            left: composerRect.left,
            right: composerRect.right,
            top: composerRect.top,
            bottom: composerRect.bottom,
          },
          footer: {
            left: footerRect.left,
            right: footerRect.right,
            top: footerRect.top,
            bottom: footerRect.bottom,
          },
          visualWidth,
          visualHeight,
          shell: (() => {
            const element = document.querySelector("#app-shell");
            if (!(element instanceof HTMLElement)) return null;
            const rect = element.getBoundingClientRect();
            return { top: rect.top, bottom: rect.bottom, height: rect.height };
          })(),
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
        };
      });
      if (!visualContainment) throw new Error("S23 contextual authoring geometry is unavailable.");

      expect(visualContainment.composer.left, viewport.name).toBeGreaterThanOrEqual(-1);
      expect(visualContainment.composer.right, viewport.name).toBeLessThanOrEqual(
        visualContainment.visualWidth + 1,
      );
      expect(visualContainment.composer.top, viewport.name).toBeGreaterThanOrEqual(-1);
      expect(visualContainment.composer.bottom, viewport.name).toBeLessThanOrEqual(
        visualContainment.visualHeight + 1,
      );
      const { shell } = visualContainment;
      if (!shell) throw new Error(`App shell is missing in ${viewport.name}.`);
      expect(shell.top, viewport.name).toBeGreaterThanOrEqual(-1);
      expect(shell.bottom, viewport.name).toBeGreaterThanOrEqual(
        visualContainment.visualHeight - 1,
      );
      expect(shell.height, viewport.name).toBeGreaterThanOrEqual(
        visualContainment.visualHeight - 1,
      );
      expect(visualContainment.scrollWidth, viewport.name).toBeLessThanOrEqual(viewport.width + 2);
      expect(visualContainment.scrollHeight, viewport.name).toBeLessThanOrEqual(
        viewport.height + 2,
      );

      await input.press("Escape");
      await expect(composer).not.toHaveAttribute("active", "");
      // Focus returns to the World invoker: the root or its deck canvas, depending
      // on which element the pointer interaction focused.
      await expect(page.locator(".temporal-graph-canvas:focus-within")).toHaveCount(1);

      // Start the next orientation from a settled, closed authoring state.
      await page.goto("/lum/");
    }
  });
});
