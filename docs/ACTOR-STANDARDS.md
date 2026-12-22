# Actor standards: persons, organizations and legal entities

How Lūm keeps the durable record of an actor small and identity-focused, and what the audit checks. The types and validators are in `src/domain/semantics.ts` and `src/domain/entity.ts` (`identifiers`, `appellations`, participation contexts); the checks are in `src/application/actor-standards.ts` and run in `lum-query audit`.

Standards are mapped for interoperability. This is not a claim of certification or conformance.

## Terms (ISO/IEC 24760-1)

An **identity** is the set of attributes that describes an actor in a context. An **identifier** is an attribute that distinguishes one actor in a scheme. An **attribute** describes the actor itself. Lūm's stable entity `id` is canonical identity; typed `identifiers` are optional external identifiers; `appellations` are names. A fact about what happened to an actor is an occurrence, not an attribute.

## ISO standards

| Standard | Use in Lūm | Checked |
| --- | --- | --- |
| ISO/IEC 24760-1 | Identity, identifier and attribute vocabulary, as above | doc |
| ISO 27729 (ISNI) | `identifiers` with scheme `ISNI` for public identities; never required for a private person | check digits (`identifier-invalid`) |
| ISO/IEC 6523 | Organization and organization-part identification schemes, as `identifiers` with an issuer | uniqueness |
| ISO 17442-1 (LEI) | `identifiers` with scheme `LEI` where a legal entity has one | check digits |
| ISO 20275 | Entity legal-form code in `attributes.legalFormCode` | four-character format |
| ISO 5009 | Official organizational role codes as mappings on a participation context's `roleType` | doc |
| ISO 21127 (CIDOC CRM) | Person to E21, actor to E39, group to E74; participation to E5 and E7 | doc |
| ISO 639, ISO 3166 | Language tags on appellations, country codes where an external record uses them | doc |

## Not ISO

UNESCO ISCED (education level and programme) and ILO ISCO (occupations) are international classifications but are not ISO publications. Use them through `externalMappings` and never describe them as ISO.

## Rules

1. **Identifiers are optional.** A malformed ISNI or LEI is reported; a missing one never is.
2. **One identifier, one entity** (`identifier-duplicate`, an error). The same scheme and value on two entities means a duplicate entity or a typo.
3. **Occurrence-first biography.** Birthplace, school, employer, profession, residence, nationality, marital status and office are not scalar fields on a person (`scalar-biographical-field`). Each is an occurrence with participants, time, place and evidence; the person view derives "born in" or "worked at" as a projection.
4. **Capacity is contextual.** A participation context records `roleType`, `organizationId` and `representedEntityId` without changing graph endpoints. A natural person and the entity they represent stay two nodes (`representation-collapsed`).
5. **Names keep history.** An appellation carries kind, language and sources. A legal-name or legal-form change is an occurrence; the entity's canonical identity does not change and the old name stays as a `historical` appellation.

## Audit

| Kind | Severity | Meaning |
| --- | --- | --- |
| `identifier-invalid` | warning | ISNI or LEI check digits fail, or a legal-form code is not four characters. |
| `identifier-duplicate` | error | One identifier on two entities. |
| `scalar-biographical-field` | info | A biographical fact is held as a scalar field on a person. |
| `representation-collapsed` | warning | A participant is recorded as representing themselves. |
