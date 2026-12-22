import type { ExternalSemanticMapping } from "./semantics.ts";

export type OccurrenceTypeFamily =
  "general" | "life" | "institutional" | "organization" | "provenance";

export interface OccurrenceTypeDefinition {
  readonly id: string;
  readonly label: string;
  readonly family: OccurrenceTypeFamily;
  readonly semanticParent?: string;
  readonly expectedParticipantRoles: readonly string[];
  readonly supportsPlace: boolean;
  readonly supportsRange: boolean;
  readonly externalMappings: readonly ExternalSemanticMapping[];
}

function iso21127(
  identifier: string,
  relation: ExternalSemanticMapping["relation"] = "exact",
): ExternalSemanticMapping {
  return {
    scheme: "ISO 21127",
    version: "2023",
    identifier,
    relation,
  };
}

export const OCCURRENCE_TYPE_DEFINITIONS: readonly OccurrenceTypeDefinition[] = Object.freeze([
  {
    id: "event",
    label: "Event",
    family: "general",
    expectedParticipantRoles: [],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E5")],
  },
  {
    id: "activity",
    label: "Activity",
    family: "general",
    semanticParent: "event",
    expectedParticipantRoles: ["actor"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7")],
  },
  {
    id: "birth",
    label: "Birth",
    family: "life",
    semanticParent: "event",
    expectedParticipantRoles: ["born-person", "parent"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E67")],
  },
  {
    id: "death",
    label: "Death",
    family: "life",
    semanticParent: "event",
    expectedParticipantRoles: ["deceased"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E69")],
  },
  {
    id: "adoption",
    label: "Adoption",
    family: "life",
    semanticParent: "activity",
    expectedParticipantRoles: ["adopted-person", "adoptive-parent"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "marriage",
    label: "Marriage or partnership",
    family: "life",
    semanticParent: "activity",
    expectedParticipantRoles: ["partner"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "education",
    label: "Education",
    family: "life",
    semanticParent: "activity",
    expectedParticipantRoles: ["student", "institution"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "employment",
    label: "Employment",
    family: "life",
    semanticParent: "activity",
    expectedParticipantRoles: ["worker", "employer"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "residence",
    label: "Residence",
    family: "life",
    semanticParent: "activity",
    expectedParticipantRoles: ["resident"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "migration",
    label: "Migration",
    family: "life",
    semanticParent: "activity",
    expectedParticipantRoles: ["migrant"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "name-change",
    label: "Name change",
    family: "life",
    semanticParent: "activity",
    expectedParticipantRoles: ["person-or-organization"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "citizenship-change",
    label: "Citizenship or nationality change",
    family: "life",
    semanticParent: "activity",
    expectedParticipantRoles: ["person"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "joining",
    label: "Joining",
    family: "institutional",
    semanticParent: "activity",
    expectedParticipantRoles: ["joining-actor", "group"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E85")],
  },
  {
    id: "leaving",
    label: "Leaving",
    family: "institutional",
    semanticParent: "activity",
    expectedParticipantRoles: ["leaving-actor", "group"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E86")],
  },
  {
    id: "appointment",
    label: "Appointment or assumption of office",
    family: "institutional",
    semanticParent: "activity",
    expectedParticipantRoles: ["appointee", "organization"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "representation",
    label: "Representation or mandate",
    family: "institutional",
    semanticParent: "activity",
    expectedParticipantRoles: ["representative", "represented-actor"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "formation",
    label: "Formation or founding",
    family: "organization",
    semanticParent: "event",
    expectedParticipantRoles: ["formed-group", "founder"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E66")],
  },
  {
    id: "dissolution",
    label: "Dissolution",
    family: "organization",
    semanticParent: "event",
    expectedParticipantRoles: ["dissolved-group"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E68")],
  },
  {
    id: "creation",
    label: "Creation",
    family: "provenance",
    semanticParent: "activity",
    expectedParticipantRoles: ["creator", "created-entity"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E65")],
  },
  {
    id: "acquisition",
    label: "Acquisition",
    family: "provenance",
    semanticParent: "activity",
    expectedParticipantRoles: ["acquirer", "transferred-entity"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E8")],
  },
  {
    id: "transfer-custody",
    label: "Transfer of custody",
    family: "provenance",
    semanticParent: "activity",
    expectedParticipantRoles: ["from", "to", "custodied-entity"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E10")],
  },
  {
    id: "meeting",
    label: "Meeting",
    family: "general",
    semanticParent: "activity",
    expectedParticipantRoles: ["participant"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "communication",
    label: "Communication",
    family: "general",
    semanticParent: "activity",
    expectedParticipantRoles: ["sender", "recipient"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "decision",
    label: "Decision",
    family: "general",
    semanticParent: "activity",
    expectedParticipantRoles: ["decision-maker"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "publication",
    label: "Publication",
    family: "general",
    semanticParent: "activity",
    expectedParticipantRoles: ["publisher", "creator"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "incident",
    label: "Incident",
    family: "general",
    semanticParent: "event",
    expectedParticipantRoles: [],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E5", "broader")],
  },
  {
    id: "separation",
    label: "Separation",
    family: "life",
    semanticParent: "event",
    expectedParticipantRoles: ["partner"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "termination",
    label: "Termination",
    family: "institutional",
    semanticParent: "event",
    expectedParticipantRoles: ["employee", "employer"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E86", "broader")],
  },
  {
    id: "assumption-of-office",
    label: "Assumption of office",
    family: "institutional",
    semanticParent: "appointment",
    expectedParticipantRoles: ["office-holder", "office"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "resignation",
    label: "Resignation",
    family: "institutional",
    semanticParent: "leaving",
    expectedParticipantRoles: ["office-holder"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E86", "broader")],
  },
  {
    id: "merger",
    label: "Merger",
    family: "organization",
    semanticParent: "event",
    expectedParticipantRoles: ["merged-organization", "resulting-organization"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E81", "broader")],
  },
  {
    id: "reorganization",
    label: "Reorganization",
    family: "organization",
    semanticParent: "event",
    expectedParticipantRoles: ["organization"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "legal-form-change",
    label: "Legal-form change",
    family: "organization",
    semanticParent: "event",
    expectedParticipantRoles: ["organization"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "transfer",
    label: "Transfer",
    family: "provenance",
    semanticParent: "event",
    expectedParticipantRoles: ["transferor", "transferee", "object"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "modification",
    label: "Modification",
    family: "provenance",
    semanticParent: "event",
    expectedParticipantRoles: ["modifier", "object"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E11")],
  },
  {
    id: "destruction",
    label: "Destruction or loss",
    family: "provenance",
    semanticParent: "event",
    expectedParticipantRoles: ["object"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E6")],
  },
  {
    id: "transaction",
    label: "Transaction",
    family: "general",
    semanticParent: "activity",
    expectedParticipantRoles: ["party"],
    supportsPlace: true,
    supportsRange: false,
    externalMappings: [iso21127("E7", "broader")],
  },
  {
    id: "movement",
    label: "Movement",
    family: "general",
    semanticParent: "event",
    expectedParticipantRoles: ["mover"],
    supportsPlace: true,
    supportsRange: true,
    externalMappings: [iso21127("E9")],
  },
]);

const OCCURRENCE_TYPE_BY_ID = new Map(
  OCCURRENCE_TYPE_DEFINITIONS.map((definition) => [definition.id, definition]),
);

export function occurrenceTypeDefinition(id: string): OccurrenceTypeDefinition | undefined {
  return OCCURRENCE_TYPE_BY_ID.get(id.trim().toLocaleLowerCase());
}

export function validateOccurrenceTypeId(value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value !== "string" || !value.trim()) {
    return ["Occurrence type must be a non-empty string when present."];
  }
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value.trim())) {
    return ["Occurrence type must use a stable lowercase kebab-case identifier."];
  }
  return [];
}

export type OccurrenceTypeLocale = "en" | "es";

/** Spanish labels and the shared outline icon for each type (docs/OCCURRENCE-TYPES.md). Canonical ids never change. */
const PRESENTATION: Readonly<Record<string, { readonly es: string; readonly icon: string }>> =
  Object.freeze({
    event: { es: "Suceso", icon: "milestone" },
    activity: { es: "Actividad", icon: "milestone" },
    birth: { es: "Nacimiento", icon: "child" },
    death: { es: "Fallecimiento", icon: "coffin" },
    adoption: { es: "Adopción", icon: "parent" },
    marriage: { es: "Matrimonio", icon: "relation" },
    separation: { es: "Separación", icon: "relation" },
    education: { es: "Educación", icon: "note" },
    employment: { es: "Empleo", icon: "organization" },
    termination: { es: "Terminación de empleo", icon: "gate" },
    residence: { es: "Residencia", icon: "home" },
    migration: { es: "Migración", icon: "road" },
    "name-change": { es: "Cambio de nombre", icon: "note" },
    "citizenship-change": { es: "Cambio de nacionalidad", icon: "authority" },
    joining: { es: "Ingreso", icon: "group" },
    leaving: { es: "Salida", icon: "gate" },
    appointment: { es: "Nombramiento", icon: "authority" },
    "assumption-of-office": { es: "Toma de posesión", icon: "authority" },
    resignation: { es: "Renuncia", icon: "gate" },
    representation: { es: "Representación", icon: "statement" },
    formation: { es: "Constitución", icon: "organization" },
    merger: { es: "Fusión", icon: "organization" },
    reorganization: { es: "Reorganización", icon: "organization" },
    "legal-form-change": { es: "Cambio de forma jurídica", icon: "court" },
    dissolution: { es: "Disolución", icon: "organization" },
    creation: { es: "Creación", icon: "object" },
    acquisition: { es: "Adquisición", icon: "object" },
    transfer: { es: "Transferencia", icon: "relation" },
    "transfer-custody": { es: "Transferencia de custodia", icon: "relation" },
    modification: { es: "Modificación", icon: "object" },
    destruction: { es: "Destrucción o pérdida", icon: "danger" },
    meeting: { es: "Reunión", icon: "group" },
    communication: { es: "Comunicación", icon: "message" },
    transaction: { es: "Transacción", icon: "money" },
    movement: { es: "Desplazamiento", icon: "road" },
    decision: { es: "Decisión", icon: "decision" },
    publication: { es: "Publicación", icon: "media" },
    incident: { es: "Incidente", icon: "danger" },
  });

/** The label in a locale; an unknown type returns its own id so imported types stay readable. */
export function occurrenceTypeLabel(id: string, locale: string = "en"): string {
  const definition = occurrenceTypeDefinition(id);
  if (!definition) return id;
  return locale === "es" ? (PRESENTATION[definition.id]?.es ?? definition.label) : definition.label;
}

/** The core-vocabulary icon for a type; an unknown type gets the generic milestone. */
export function occurrenceTypeIcon(id: string): string {
  const definition = occurrenceTypeDefinition(id);
  return (definition && PRESENTATION[definition.id]?.icon) || "milestone";
}
