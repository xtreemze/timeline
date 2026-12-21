import { connectExternalSurreal } from "./external-preflight.mjs";

try {
  const driver = await connectExternalSurreal();
  await driver.close();
  process.stdout.write("External database and private identity preflight passed.\n");
} catch (error) {
  // Report only a recognized internal diagnostic; never print config or responses.
  const reasons = [
    "external_settings_invalid",
    "external_request_failed",
    "external_response_too_large",
    "external_version_mismatch",
    "external_identity_mismatch",
    "external_backend_required",
    "external_schema_or_backend_mismatch",
    "external_schema_mismatch",
  ];
  const reason = reasons.includes(error?.message)
    ? error.message
    : "external_connection_check_failed";
  process.stderr.write(`External database preflight failed: ${reason}\n`);
  process.exitCode = 1;
}
