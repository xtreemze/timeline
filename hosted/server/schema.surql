-- Schema owned by the hosted persistence adapter; canonical Lūm interchange stays unchanged.
DEFINE TABLE IF NOT EXISTS lum_project_head SCHEMAFULL TYPE NORMAL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS project_key ON lum_project_head TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_project_head TYPE int;
DEFINE FIELD IF NOT EXISTS saved_at ON lum_project_head TYPE datetime;
DEFINE FIELD IF NOT EXISTS digest ON lum_project_head TYPE string;
DEFINE FIELD IF NOT EXISTS counts_json ON lum_project_head TYPE string;

DEFINE TABLE IF NOT EXISTS lum_project_revision SCHEMAFULL TYPE NORMAL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS project_key ON lum_project_revision TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_project_revision TYPE int;
DEFINE FIELD IF NOT EXISTS saved_at ON lum_project_revision TYPE datetime;
DEFINE FIELD IF NOT EXISTS digest ON lum_project_revision TYPE string;
DEFINE FIELD IF NOT EXISTS document_json ON lum_project_revision TYPE string;
DEFINE FIELD IF NOT EXISTS actor_issuer ON lum_project_revision TYPE string;
DEFINE FIELD IF NOT EXISTS actor_subject ON lum_project_revision TYPE string;
DEFINE INDEX IF NOT EXISTS revision_identity ON lum_project_revision FIELDS project_key,revision UNIQUE;

DEFINE TABLE IF NOT EXISTS lum_index_record SCHEMAFULL TYPE NORMAL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS project_key ON lum_index_record TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_index_record TYPE int;
DEFINE FIELD IF NOT EXISTS collection ON lum_index_record TYPE string;
DEFINE FIELD IF NOT EXISTS record_id ON lum_index_record TYPE string;
DEFINE FIELD IF NOT EXISTS field_json ON lum_index_record TYPE string;
DEFINE FIELD IF NOT EXISTS search_text ON lum_index_record TYPE string;
DEFINE INDEX IF NOT EXISTS indexed_record_identity ON lum_index_record FIELDS project_key,revision,collection,record_id UNIQUE;

DEFINE TABLE IF NOT EXISTS lum_graph_action SCHEMAFULL TYPE RELATION IN lum_index_record OUT lum_index_record ENFORCED PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS in ON lum_graph_action TYPE record<lum_index_record>;
DEFINE FIELD IF NOT EXISTS out ON lum_graph_action TYPE record<lum_index_record>;
DEFINE FIELD IF NOT EXISTS project_key ON lum_graph_action TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_graph_action TYPE int;
DEFINE FIELD IF NOT EXISTS record_id ON lum_graph_action TYPE string;
DEFINE FIELD IF NOT EXISTS subject_id ON lum_graph_action TYPE string;
DEFINE FIELD IF NOT EXISTS object_id ON lum_graph_action TYPE string;
DEFINE FIELD IF NOT EXISTS predicate ON lum_graph_action TYPE string;
DEFINE INDEX IF NOT EXISTS graph_action_identity ON lum_graph_action FIELDS project_key,revision,record_id UNIQUE;
DEFINE INDEX IF NOT EXISTS graph_action_subject ON lum_graph_action FIELDS project_key,revision,subject_id;
DEFINE INDEX IF NOT EXISTS graph_action_object ON lum_graph_action FIELDS project_key,revision,object_id;

DEFINE TABLE IF NOT EXISTS lum_project_grant SCHEMAFULL TYPE NORMAL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS project_key ON lum_project_grant TYPE string;
DEFINE FIELD IF NOT EXISTS issuer ON lum_project_grant TYPE string;
DEFINE FIELD IF NOT EXISTS subject ON lum_project_grant TYPE string;
DEFINE FIELD IF NOT EXISTS role ON lum_project_grant TYPE string;
DEFINE FIELD IF NOT EXISTS actions ON lum_project_grant TYPE array<string>;
DEFINE FIELD IF NOT EXISTS actions.* ON lum_project_grant TYPE string;
DEFINE FIELD IF NOT EXISTS task_scope_json ON lum_project_grant TYPE option<string>;
DEFINE INDEX IF NOT EXISTS project_grant_identity ON lum_project_grant FIELDS project_key,issuer,subject UNIQUE;

-- Private, bounded transport batches for a single unpublished write attempt.
DEFINE TABLE IF NOT EXISTS lum_publication_batch TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS attempt ON lum_publication_batch TYPE string;
DEFINE FIELD IF NOT EXISTS project_key ON lum_publication_batch TYPE string;
DEFINE FIELD IF NOT EXISTS ordinal ON lum_publication_batch TYPE int;
DEFINE FIELD IF NOT EXISTS text ON lum_publication_batch TYPE string;
DEFINE FIELD IF NOT EXISTS created_at ON lum_publication_batch TYPE datetime;
DEFINE INDEX IF NOT EXISTS publication_attempt ON lum_publication_batch FIELDS attempt,ordinal UNIQUE;
DEFINE INDEX IF NOT EXISTS publication_age ON lum_publication_batch FIELDS project_key,created_at;

-- Tracks only derived retrieval artifacts, never canonical records.
DEFINE TABLE IF NOT EXISTS lum_ranked_artifact TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS artifact_id ON lum_ranked_artifact TYPE string;
DEFINE FIELD IF NOT EXISTS kind ON lum_ranked_artifact TYPE string;
DEFINE FIELD IF NOT EXISTS scope_id ON lum_ranked_artifact TYPE string;
DEFINE FIELD IF NOT EXISTS project_key ON lum_ranked_artifact TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_ranked_artifact TYPE int;
DEFINE FIELD IF NOT EXISTS digest ON lum_ranked_artifact TYPE string;
DEFINE FIELD IF NOT EXISTS started_at ON lum_ranked_artifact TYPE datetime;
DEFINE FIELD IF NOT EXISTS published_at ON lum_ranked_artifact TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS superseded_at ON lum_ranked_artifact TYPE option<datetime>;
DEFINE INDEX IF NOT EXISTS ranked_artifact_project ON lum_ranked_artifact FIELDS project_key,started_at;
DEFINE INDEX IF NOT EXISTS ranked_artifact_revision ON lum_ranked_artifact FIELDS project_key,revision;
