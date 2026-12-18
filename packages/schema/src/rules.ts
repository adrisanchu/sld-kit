/**
 * The validation rule catalogue: every problem the validators report, with a
 * stable code. Codes never change meaning once published; a retired rule keeps
 * its code reserved. Implementations in other languages report the same codes,
 * and the conformance suite tags each invalid fixture with the codes it must
 * produce.
 *
 * `structural` marks a rule the JSON Schema files also enforce (types, enums,
 * required fields, string and array lengths). The rest are semantic: they need
 * the whole document (unique ids, references between elements, positions
 * inside the grid), so a JSON Schema validator alone cannot catch them.
 */
export interface ValidationRule {
  /** Stable identifier: `D###` for diagrams, `C###` for composites. */
  code: string;
  /** One-line summary. */
  title: string;
  /** What the rule requires, in plain English. */
  description: string;
  /** Also enforced by the JSON Schema files (see above). */
  structural: boolean;
}

export const DIAGRAM_RULES = [
  // ── Document ──
  {
    code: 'D001',
    structural: true,
    title: 'Document is an object',
    description: 'The document must be a JSON object (not an array, string or null).'
  },
  { code: 'D002', structural: true, title: 'Version is an integer', description: '`version` must be an integer.' },
  {
    code: 'D003',
    structural: true,
    title: 'Version is supported',
    description: '`version` must not be newer than the version this implementation reads.'
  },
  {
    code: 'D004',
    structural: true,
    title: 'Version can be migrated',
    description: 'An older `version` must have a registered migration path up to the current one.'
  },
  // ── Meta ──
  { code: 'D010', structural: true, title: 'Meta block present', description: '`meta` must be an object.' },
  { code: 'D011', structural: true, title: 'Meta id', description: '`meta.id` must be a non-empty string.' },
  {
    code: 'D012',
    structural: true,
    title: 'Meta name',
    description: '`meta.name` must be a string (it may be empty).'
  },
  // ── Grid ──
  { code: 'D020', structural: true, title: 'Grid block present', description: '`grid` must be an object.' },
  {
    code: 'D021',
    structural: true,
    title: 'Grid dimensions',
    description: '`grid.rows` and `grid.cols` must be non-negative integers.'
  },
  // ── Elements ──
  { code: 'D030', structural: true, title: 'Element list present', description: '`elements` must be an array.' },
  {
    code: 'D040',
    structural: true,
    title: 'Element id',
    description: 'Every element must have a non-empty string `id`.'
  },
  {
    code: 'D041',
    structural: false,
    title: 'Unique ids',
    description: 'Element ids must be unique within the document.'
  },
  {
    code: 'D042',
    structural: true,
    title: 'Element label',
    description: 'Every element must have a string `label` (it may be empty).'
  },
  {
    code: 'D043',
    structural: true,
    title: 'Element kind',
    description: '`kind` must be `busbar`, `position` or `connection`.'
  },
  // ── Bus bars ──
  {
    code: 'D050',
    structural: false,
    title: 'Bus bar row in range',
    description: 'A bus bar `row` must be a non-negative integer smaller than `grid.rows`.'
  },
  // ── Positions ──
  {
    code: 'D060',
    structural: true,
    title: 'Position type',
    description: 'A position must have a non-empty string `type`. Any string is accepted; the defaults are suggestions.'
  },
  {
    code: 'D061',
    structural: false,
    title: 'Position row in range',
    description: 'A position `row` must be a non-negative integer smaller than `grid.rows`.'
  },
  {
    code: 'D062',
    structural: false,
    title: 'Position columns in range',
    description:
      'A position `col` must be a non-negative integer, `colSpan` (default 1) a positive integer, and `col + colSpan` must not exceed `grid.cols`.'
  },
  {
    code: 'D063',
    structural: true,
    title: 'Position sub-elements',
    description: '`subElements`, when present, must be an array.'
  },
  {
    code: 'D064',
    structural: true,
    title: 'Position state',
    description: '`state`, when present, must be `open` or `closed`.'
  },
  {
    code: 'D065',
    structural: false,
    title: 'Position off bus-bar rows',
    description: 'A position must not sit on a row a bus bar occupies.'
  },
  // ── Connection endpoints ──
  {
    code: 'D070',
    structural: true,
    title: 'Endpoint is an object',
    description: 'A connection `from` / `to` endpoint must be an object.'
  },
  {
    code: 'D071',
    structural: true,
    title: 'Element endpoint id',
    description: 'An `element` endpoint must carry a string `id`.'
  },
  {
    code: 'D072',
    structural: true,
    title: 'Element endpoint tap',
    description: '`tap`, when present, must be `above` or `below`.'
  },
  {
    code: 'D073',
    structural: true,
    title: 'External asset',
    description: 'An `external` endpoint `asset` must be one of the external asset kinds.'
  },
  {
    code: 'D074',
    structural: true,
    title: 'External label',
    description: 'An `external` endpoint must carry a string `label`.'
  },
  {
    code: 'D075',
    structural: true,
    title: 'External direction',
    description: '`direction`, when present, must be `up`, `down`, `left` or `right`.'
  },
  {
    code: 'D076',
    structural: true,
    title: 'External lane side',
    description: '`side`, when present, must be `left` or `right`.'
  },
  {
    code: 'D077',
    structural: false,
    title: 'Three-winding branch present',
    description: 'A `transformer3w` external endpoint must carry a `branch` (its third winding).'
  },
  { code: 'D078', structural: true, title: 'Branch id', description: 'A `branch` must have a non-empty string `id`.' },
  { code: 'D079', structural: true, title: 'Branch label', description: 'A `branch` must have a string `label`.' },
  {
    code: 'D080',
    structural: false,
    title: 'Branch only on three-winding',
    description: 'Only a `transformer3w` external endpoint may carry a `branch`.'
  },
  {
    code: 'D081',
    structural: true,
    title: 'Endpoint kind',
    description: 'An endpoint `kind` must be `element` or `external`.'
  },
  // ── References ──
  {
    code: 'D090',
    structural: false,
    title: 'Endpoint references an element',
    description: 'An `element` endpoint `id` must name an element of the document.'
  },
  {
    code: 'D091',
    structural: false,
    title: 'No connection-to-connection',
    description: 'An `element` endpoint must not reference another connection.'
  },
  {
    code: 'D092',
    structural: false,
    title: 'Unique branch ids',
    description: 'A branch `id` must not equal any element id or another branch id.'
  }
] as const satisfies readonly ValidationRule[];

export const COMPOSITE_RULES = [
  // ── Document ──
  {
    code: 'C001',
    structural: true,
    title: 'Composite is an object',
    description: 'The composite must be a JSON object.'
  },
  { code: 'C002', structural: true, title: 'Version is an integer', description: '`version` must be an integer.' },
  {
    code: 'C003',
    structural: true,
    title: 'Version is supported',
    description: '`version` must not be newer than the version this implementation reads.'
  },
  { code: 'C004', structural: true, title: 'Kind is composite', description: '`kind` must be the string `composite`.' },
  // ── Meta ──
  { code: 'C010', structural: true, title: 'Meta block present', description: '`meta` must be an object.' },
  { code: 'C011', structural: true, title: 'Meta id', description: '`meta.id` must be a non-empty string.' },
  {
    code: 'C012',
    structural: true,
    title: 'Meta name',
    description: '`meta.name` must be a string (it may be empty).'
  },
  // ── Children ──
  { code: 'C020', structural: true, title: 'Child list present', description: '`children` must be an array.' },
  { code: 'C021', structural: true, title: 'Child id', description: 'Every child must have a non-empty string `id`.' },
  {
    code: 'C022',
    structural: false,
    title: 'Unique child ids',
    description: 'Child ids must be unique within the composite.'
  },
  {
    code: 'C023',
    structural: true,
    title: 'Child library id',
    description:
      '`libraryId` must be a non-empty string. It may name a diagram that is missing (drawn as a placeholder).'
  },
  {
    code: 'C024',
    structural: true,
    title: 'Child transform',
    description: '`x`, `y` and `angleDeg` must be finite numbers.'
  },
  {
    code: 'C025',
    structural: true,
    title: 'Child label anchor',
    description: '`labelAnchor`, when present, must be one of the eight label anchors.'
  },
  {
    code: 'C026',
    structural: true,
    title: 'Child label direction',
    description: '`labelDirection`, when present, must be a finite number (it is snapped to a quarter turn).'
  },
  {
    code: 'C027',
    structural: true,
    title: 'Port directions map',
    description: '`portDirections`, when present, must be an object.'
  },
  {
    code: 'C028',
    structural: true,
    title: 'Port direction value',
    description: 'Each `portDirections` value must be `up`, `down`, `left` or `right`.'
  },
  { code: 'C029', structural: true, title: 'Child lock', description: '`locked`, when present, must be a boolean.' },
  // ── Lines ──
  { code: 'C040', structural: true, title: 'Line list', description: '`lines`, when present, must be an array.' },
  { code: 'C041', structural: true, title: 'Line id', description: 'Every line must have a non-empty string `id`.' },
  {
    code: 'C042',
    structural: false,
    title: 'Unique line ids',
    description: 'Line ids must be unique within the composite.'
  },
  {
    code: 'C043',
    structural: true,
    title: 'Line kind',
    description: '`kind`, when present, must be a non-empty string.'
  },
  {
    code: 'C044',
    structural: true,
    title: 'Line routing',
    description: '`routing`, when present, must be a non-empty string.'
  },
  { code: 'C045', structural: true, title: 'Line name', description: '`name`, when present, must be a string.' },
  {
    code: 'C046',
    structural: true,
    title: 'Line name placement',
    description: '`namePlacement`, when present, must hold a valid `along`, `side` and `orientation`.'
  },
  {
    code: 'C047',
    structural: true,
    title: 'Line vertices',
    description: '`vertices` must be an array of at least two vertices.'
  },
  { code: 'C048', structural: true, title: 'Point vertex', description: 'A `point` vertex needs finite `x` and `y`.' },
  {
    code: 'C049',
    structural: true,
    title: 'Relative vertex',
    description: 'A `rel` vertex needs finite `t`, `ox` and `oy`.'
  },
  {
    code: 'C050',
    structural: true,
    title: 'Anchor vertex',
    description: 'An `anchor` vertex needs non-empty string `instanceId` and `connectionId`.'
  },
  {
    code: 'C051',
    structural: true,
    title: 'Vertex kind',
    description: 'A vertex `kind` must be `point`, `rel`, `anchor` or `tower`.'
  },
  {
    code: 'C052',
    structural: true,
    title: 'Tower vertex',
    description: 'A `tower` vertex needs a non-empty string `towerId`.'
  },
  {
    code: 'C053',
    structural: false,
    title: 'Tower vertex references a tower',
    description: 'A `tower` vertex `towerId` must name a tower of the composite.'
  },
  {
    code: 'C054',
    structural: false,
    title: 'Tower is not a line end',
    description: "A `tower` vertex can't be a line's first or last vertex: a line ends at a feeder or a free point."
  },
  {
    code: 'C055',
    structural: false,
    title: 'A line passes a tower once',
    description: 'A line must not list the same tower twice.'
  },
  // ── Towers ──
  { code: 'C060', structural: true, title: 'Tower list', description: '`towers`, when present, must be an array.' },
  { code: 'C061', structural: true, title: 'Tower id', description: 'Every tower must have a non-empty string `id`.' },
  {
    code: 'C062',
    structural: false,
    title: 'Unique tower ids',
    description: 'Tower ids must be unique within the composite.'
  },
  {
    code: 'C063',
    structural: true,
    title: 'Tower position',
    description: '`x` and `y`, when present, must be finite numbers.'
  },
  {
    code: 'C064',
    structural: false,
    title: 'Pinned tower has both coordinates',
    description: 'A tower gives both `x` and `y` (pinned) or neither (it rides its lines).'
  },
  { code: 'C065', structural: true, title: 'Tower name', description: '`name`, when present, must be a string.' },
  { code: 'C066', structural: true, title: 'Tower axis', description: '`axis`, when present, must be `h` or `v`.' },
  {
    code: 'C067',
    structural: true,
    title: 'Tower circuit order',
    description: '`circuitOrder`, when present, must be an array of line ids (strings).'
  },
  { code: 'C068', structural: true, title: 'Tower lock', description: '`locked`, when present, must be a boolean.' }
] as const satisfies readonly ValidationRule[];

/** A code from {@link DIAGRAM_RULES}. */
export type DiagramRuleCode = (typeof DIAGRAM_RULES)[number]['code'];
/** A code from {@link COMPOSITE_RULES}. */
export type CompositeRuleCode = (typeof COMPOSITE_RULES)[number]['code'];
