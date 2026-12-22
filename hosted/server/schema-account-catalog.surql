-- Optional additive migration for the hosted account project selector.
-- Apply explicitly to the approved Lūm namespace/database with an operator.
DEFINE INDEX IF NOT EXISTS project_grant_account ON lum_project_grant FIELDS issuer,subject;
DEFINE TABLE IF NOT EXISTS lum_account_preference SCHEMAFULL TYPE NORMAL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS project_key ON lum_account_preference TYPE string;
