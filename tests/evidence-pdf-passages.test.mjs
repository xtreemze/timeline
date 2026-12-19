import assert from "node:assert/strict";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { test } from "vite-plus/test";

import { normalizeRecord, sha256Blob } from "../site/evidence-store.ts";
import { stagePdfPassages } from "../site/evidence-pdf-passages.ts";
import { createEvidenceExtraction } from "../src/evidence-extraction-core.js";

const scope = { projectKey: "synthetic-pdf", revision: 3, digest: "a".repeat(64) };
const nativePage = "The synthetic source reports that a widget inspection was scheduled.";
const laterPage = "A later synthetic page records a different item for inspection.";

function syntheticPdf() {
  const page = (stream) =>
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources " +
    "<< /Font << /F1 9 0 R >> >> /Contents " +
    stream +
    " 0 R >>";
  const stream = (body) => "<< /Length " + body.length + " >>\nstream\n" + body + "\nendstream";
  const line = (body) => "BT /F1 14 Tf 50 700 Td (" + body + ") Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>",
    page(4),
    stream(line(nativePage)),
    page(6),
    stream("q 20 0 0 20 50 700 cm BI /W 1 /H 1 /CS /G /BPC 8 /F /AHx ID ff> EI Q"),
    page(8),
    stream(line(laterPage)),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let output = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = output.length;
  output += "xref\n0 10\n0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  output += `trailer\n<< /Size 10 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([output], { type: "application/pdf" });
}

async function evidenceWithExtraction(blob, maxPages) {
  const extractor = createEvidenceExtraction({
    pdfjs,
    root: {},
    now: () => "2026-01-01T00:00:00Z",
  });
  const sha256 = await sha256Blob(blob);
  const extraction = await extractor.extract(blob, { maxPages });
  const evidence = normalizeRecord({
    id: "synthetic-exhibit",
    type: "pdf",
    title: "Synthetic attachment",
    file: { mimeType: blob.type, size: blob.size, sha256 },
    extraction,
  });
  return { evidence, sha256 };
}

test("actual PDF.js text and OCR abstention produce exact page-linked local candidates", async () => {
  const original = syntheticPdf();
  const { evidence, sha256 } = await evidenceWithExtraction(original);
  const result = await stagePdfPassages({ scope, evidence, original });
  assert.equal(result.status, "partial");
  assert.deepEqual(
    result.passages.map((passage) => passage.locator.page),
    [1, 3],
  );
  assert.deepEqual(
    result.passages.map((passage) => passage.text),
    [nativePage, laterPage],
  );
  assert.deepEqual(result.passages[0].provenance, {
    ...scope,
    evidenceId: evidence.id,
    fileSha256: sha256,
    segmentId: "page-1",
    method: "pdf-text",
    tool: { name: "Timeline Evidence Extraction", version: "2" },
    generatedAt: "2026-01-01T00:00:00Z",
  });
  assert.deepEqual(
    result.unresolved.map((note) => note.locator.page),
    [2],
  );
  assert.match(result.unresolved[0].reason, /OCR/);
  assert.equal(await sha256Blob(original), sha256);
});

test("bounds extraction and marks skipped pages rather than claiming completeness", async () => {
  const original = syntheticPdf();
  const { evidence } = await evidenceWithExtraction(original, 1);
  assert.equal(evidence.extraction.status, "partial");
  const result = await stagePdfPassages({ scope, evidence, original });
  assert.deepEqual(
    result.passages.map((passage) => passage.locator.page),
    [1],
  );
  assert.deepEqual(
    result.unresolved.map((note) => note.locator.page),
    [2],
  );
  assert.match(result.unresolved[0].reason, /cap.*not inspected/i);
});

test("fails closed for missing or changed originals and ambiguous extraction locators", async () => {
  const original = syntheticPdf();
  const { evidence } = await evidenceWithExtraction(original);
  const bytes = new Uint8Array(await original.arrayBuffer());
  bytes[10] ^= 1;
  await assert.rejects(
    stagePdfPassages({ scope, evidence, original: null }),
    /original unavailable/i,
  );
  await assert.rejects(
    stagePdfPassages({ scope, evidence, original: new Blob([bytes], { type: "application/pdf" }) }),
    /digest mismatch/i,
  );
  evidence.extraction.tool.version = "1";
  await assert.rejects(
    stagePdfPassages({ scope, evidence, original }),
    /extraction is unavailable or invalid/i,
  );
  evidence.extraction.tool.version = "2";
  evidence.extraction.segments[0].locator.page = 2;
  await assert.rejects(stagePdfPassages({ scope, evidence, original }), /ambiguous page/i);
});
