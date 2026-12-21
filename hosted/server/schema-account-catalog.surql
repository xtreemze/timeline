-- Optional additive migration for the hosted account project selector.
-- Apply explicitly to the approved Lūm namespace/database with an operator.
DEFINE INDEX IF NOT EXISTS project_grant_account ON lum_project_grant FIELDS issuer,subject;
