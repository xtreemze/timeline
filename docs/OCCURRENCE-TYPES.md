# Occurrence types

A controlled, extensible registry answers **what kind of occurrence is this?** (`src/domain/occurrence-type.ts`, `occurrence.occurrenceType`). It is separate from the directed edge predicate, which answers **what action relates subject and object?**, so an event type and a predicate stay distinct concepts. Example: `occurrenceType = employment`, subject a person, predicate `worksFor`, object an organization, role `engineer`, time `2018..2023`.

## Families

- **Life:** birth, death, adoption, marriage, separation, education, employment, termination, residence, migration, name-change, citizenship-change.
- **Institutional:** joining, leaving, appointment, assumption-of-office, resignation, representation.
- **Organization:** formation, merger, reorganization, legal-form-change, dissolution.
- **Provenance:** creation, acquisition, transfer, transfer-custody, modification, destruction.
- **General:** event, activity, meeting, communication, transaction, movement, decision, publication, incident.

## Registry record

`id` (stable lowercase kebab-case, never localized), `label`, `family`, optional `semanticParent`, `expectedParticipantRoles`, `supportsPlace`, `supportsRange`, and `externalMappings`.

- **Mappings.** Each type maps to an ISO 21127:2023 (CIDOC CRM) class with `exact` or `broader` relation, where the Lūm type is a specialization. Mappings are interoperability semantics, not a claim of certification or conformance, and no external identifier becomes canonical identity.
- **Labels and icons** come from the type, not from the record's name: `occurrenceTypeLabel(id, locale)` (English and Spanish; an unknown locale falls back to English, an unknown type to its id) and `occurrenceTypeIcon(id)`, always from the core icon vocabulary in [ICON-RULES.md](ICON-RULES.md).
- **Participant roles guide, never block.** `expectedParticipantRoles` drive forms and the audit hint `type-roles-missing`; unusual evidence is allowed.

## Extensibility and imports

Projects and adapters may use other type ids. An unregistered type survives import and export unchanged; the audit reports `unknown-occurrence-type` (info) so a reviewer can register or map it.

## Audit

| Kind | Severity | Meaning |
| --- | --- | --- |
| `unknown-occurrence-type` | info | The type is not in the registry. |
| `type-roles-missing` | info | Roles are stated, but none is a role the type expects. |
