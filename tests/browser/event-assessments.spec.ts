import { expect, test } from "@playwright/test";

const envelope = {
  $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
  format: "lum-project",
  interchangeVersion: 1,
  schemaVersion: 3,
  projectKey: "assessment-fixture",
  revision: 1,
  savedAt: "2026-12-12T10:00:00.000Z",
  project: {
    schemaVersion: 3,
    entities: [{ id: "ent-a", type: "person", name: "Person A", alternateNames: [], sourceIds: [], attributes: {} }],
    relationships: [],
    occurrences: [
      {
        id: "occ-incident",
        title: "Incident at the depot",
        time: { type: "instant", start: { value: "2020-03-01", precision: "day" }, end: null },
        participantContexts: [{ entityId: "ent-a" }],
        relationshipIds: [],
        sourceIds: ["src-report"],
        confidence: null,
        attributes: {
          description: "A vehicle was damaged at the depot.",
          assessments: [
            { id: "a1", kind: "hypothesis", name: "Debt dispute motive", text: "A dispute over a loan is one possible motive.", by: "Analyst", sourceIds: ["src-report"] },
            { id: "a2", kind: "investigation", name: "Prosecutor file", text: "File opened by the prosecutor.", by: "Prosecutor office", caseRef: "F-123", sourceIds: ["src-report"] },
            { id: "a3", kind: "finding", name: "Court ruling", text: "The court held one person responsible.", by: "Court", sourceIds: ["src-report"] },
            { id: "a4", kind: "outcome", name: "Sentence", text: "Ten years.", by: "Court", enforced: false, enforcement: "not carried out", sourceIds: ["src-report"] },
          ],
        },
      },
    ],
    places: [],
    sources: [{ id: "src-report", title: "Report", kind: "official-record", sourceName: "Office", attributes: {} }],
    categories: [],
    stories: [
      { id: "story-fixture", title: "Assessment fixture", occurrenceIds: ["occ-incident"], placeIds: [], attributes: {} },
    ],
  },
};

test.use({ storageState: { cookies: [], origins: [] } });

for (const scheme of ["light", "dark"] as const) {
  test(`reader keeps facts first and lets the why open (${scheme})`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: scheme });
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/lum/");
    await page.locator("#import-json").setInputFiles({
      name: "fixture.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(envelope)),
    });
    await page.locator(".timeline-event-terminal").first().click();
    const reader = page.locator("#occurrence-reader");
    await expect(reader).toBeVisible();
    await expect(reader).toContainText("A vehicle was damaged at the depot.");
    const sections = reader.locator(".occurrence-reader-assessments");
    await expect(sections).toHaveCount(4);
    for (const section of await sections.all()) await expect(section).not.toHaveAttribute("open", "");
    await sections.first().locator("summary").click();
    await expect(reader.locator("[data-epistemic=investigations]")).toContainText("Prosecutor file");
    await reader.locator("[data-epistemic=outcomes] summary").click();
    await expect(reader.locator("[data-epistemic=outcomes]")).toContainText("Not carried out");
    await reader.locator("[data-epistemic=reasoning] summary").click();
    await page.screenshot({ path: info.outputPath(`assessments-${scheme}.png`) });
  });
}
