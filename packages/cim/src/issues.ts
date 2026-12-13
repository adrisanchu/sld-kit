/**
 * The issue catalogue: everything the translator and the reader report instead of guessing.
 * Codes never change meaning once published. Apps label them from the code;
 * the titles here are English defaults.
 */
export interface CimIssueInfo {
  code: string;
  title: string;
  description: string;
}

/** Every issue the translator reports, with an English title and description per code. */
export const CIM_ISSUES = [
  {
    code: 'CIM001',
    title: 'Diagram has no voltage',
    description:
      'The diagram has no `meta.voltageKv`, so its VoltageLevel is exported without a BaseVoltage (CGMES requires one).'
  },
  {
    code: 'CIM002',
    title: 'Diagram exported twice',
    description: 'Another diagram in the export has the same identity (`meta.id` or pinned mRID). This one is skipped.'
  },
  {
    code: 'CIM003',
    title: 'Identity clash',
    description:
      'An element has the same mRID as an element of a diagram already exported (for example a copied diagram that kept its ids). The diagram is skipped.'
  },
  {
    code: 'CIM004',
    title: 'Composite child not resolved',
    description: "The resolver returned no diagram for the child's `libraryId`, so the child is not exported."
  },
  {
    code: 'CIM010',
    title: 'Bay is not connected to a bus bar',
    description: "The position connects to no bus bar. Its devices are exported, but the bay's first node is left open."
  },
  {
    code: 'CIM011',
    title: 'Link between two positions not exported',
    description:
      'A connection joins two positions directly (breaker-and-a-half diameters, stacked bays). The first version does not translate it.'
  },
  {
    code: 'CIM012',
    title: 'Coupler needs two bus bars',
    description: 'A coupler template joins exactly two bus bars; this one connects to a different number.'
  },
  {
    code: 'CIM013',
    title: 'Open bay without a breaker',
    description:
      'The position is open, but its template has no Breaker to carry `Switch.normalOpen`. The state is lost.'
  },
  {
    code: 'CIM014',
    title: 'Template anchor not found',
    description:
      "A template attaches equipment to a device role or a feeder that this bay doesn't have, so that equipment is skipped."
  },
  {
    code: 'CIM015',
    title: 'Link between two bus bars not exported',
    description: 'A connection joins two bus bars directly. Model the tie as a coupler position instead.'
  },
  {
    code: 'CIM020',
    title: 'Line has one end',
    description:
      'The line feeder appears in one diagram only, so its ACLineSegment has a single terminal. Export the remote diagram with it (same feeder id) to close it.'
  },
  {
    code: 'CIM021',
    title: 'Transformer has one end',
    description:
      'The transformer feeder appears in one diagram only, so its PowerTransformer has a single end. Export the other voltage levels with it (same feeder id).'
  },
  {
    code: 'CIM022',
    title: 'Third winding not resolved',
    description: "The three-winding transformer's branch end does not appear in any exported diagram."
  },
  {
    code: 'CIM030',
    title: 'File not readable',
    description:
      'The file is not well-formed XML, has no `rdf:RDF` root, or is a difference model. It is skipped; `params.reason` says why.'
  },
  {
    code: 'CIM031',
    title: 'Object without an id',
    description: 'An object has neither `rdf:ID` nor `rdf:about`, so nothing can refer to it. It is skipped.'
  },
  {
    code: 'CIM032',
    title: 'Object defined twice',
    description:
      'Two files (or two places in one) give different values for the same object and key. The first value read is kept.'
  },
  {
    code: 'CIM033',
    title: 'Reference not resolved',
    description:
      'A reference, or an `rdf:about` extension, points at an object no file defines (often one in a boundary set). The reference is kept.'
  },
  {
    code: 'CIM034',
    title: 'Value not read',
    description:
      'A value in a namespace the reader does not know (`params.namespace`), or a nested value it cannot represent. It is dropped.'
  }
] as const satisfies readonly CimIssueInfo[];

/** A code from {@link CIM_ISSUES}. */
export type CimIssueCode = (typeof CIM_ISSUES)[number]['code'];

/** One problem found while translating or reading. */
export interface CimIssue {
  code: CimIssueCode;
  /** The diagram (`meta.id`) it was found in; for the reader, the file's model id (or `#<index>`). */
  documentId: string;
  /** The element concerned, when there is one. */
  elementId?: string;
  /** Extra facts for the message (a role, a count). */
  params?: Record<string, string | number>;
}
