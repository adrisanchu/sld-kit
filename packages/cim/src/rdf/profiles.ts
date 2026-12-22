/**
 * Which CGMES profile (instance file) each class and attribute belongs to.
 * One CIM graph holds every profile's objects; the writer picks a profile's
 * slice. Classes default to EQ; the steady-state attributes of EQ classes
 * (`Switch.open`, `ACDCTerminal.connected`…) go to SSH.
 */

/**
 * The profiles the writer can slice a graph into: the CGMES ones (EQ, SSH,
 * DL, GL) and `AS`, the IEC 61968 asset side, which CGMES has no profile for.
 */
export type CgmesProfile = 'EQ' | 'SSH' | 'DL' | 'GL' | 'AS';

/** Decide a class's profile (`key` absent) or an attribute's (`key` set); `undefined` for the default. */
export type ProfileOf = (cls: string, key?: string) => CgmesProfile | undefined;

/** The Diagram Layout classes (IEC 61970-453). */
export const DL_CLASSES: ReadonlySet<string> = new Set([
  'Diagram',
  'DiagramObject',
  'DiagramObjectPoint',
  'DiagramStyle',
  'DiagramObjectStyle',
  'DiagramObjectGluePoint',
  'TextDiagramObject',
  'VisibilityLayer'
]);

/** The Geographical Location classes. */
export const GL_CLASSES: ReadonlySet<string> = new Set(['Location', 'PositionPoint', 'CoordinateSystem']);

/** The asset classes (IEC 61968) the AS slice carries, besides every `…Info` class. */
export const ASSET_CLASSES: ReadonlySet<string> = new Set([
  'Asset',
  'ProductAssetModel',
  'Manufacturer',
  'AssetInfo',
  'Tower'
]);

/** Attributes of EQ classes that the SSH profile carries. */
export const SSH_KEYS: ReadonlySet<string> = new Set([
  'Switch.open',
  'Switch.locked',
  'ACDCTerminal.connected',
  'EnergyConsumer.p',
  'EnergyConsumer.q',
  'RotatingMachine.p',
  'RotatingMachine.q',
  'SynchronousMachine.operatingMode',
  'SynchronousMachine.referencePriority',
  'ShuntCompensator.sections',
  'TapChanger.step',
  'TapChanger.controlEnabled',
  'RegulatingCondEq.controlEnabled',
  'RegulatingControl.enabled',
  'RegulatingControl.targetValue',
  'ExternalNetworkInjection.p',
  'ExternalNetworkInjection.q',
  'ExternalNetworkInjection.referencePriority',
  'EquivalentInjection.p',
  'EquivalentInjection.q',
  'PowerElectronicsConnection.p',
  'PowerElectronicsConnection.q'
]);

/** The profile of a class: DL for diagram layout classes, GL for locations, AS for asset classes, else EQ. */
export function classProfile(cls: string, profileOf?: ProfileOf): CgmesProfile {
  const own = profileOf?.(cls);
  if (own) return own;
  if (DL_CLASSES.has(cls)) return 'DL';
  if (GL_CLASSES.has(cls)) return 'GL';
  if (ASSET_CLASSES.has(cls) || /Info$/.test(cls)) return 'AS';
  return 'EQ';
}

/** The profile of an attribute, enum or reference: SSH for steady-state keys, else its class's. */
export function keyProfile(cls: string, key: string, profileOf?: ProfileOf): CgmesProfile {
  return profileOf?.(cls, key) ?? (SSH_KEYS.has(key) ? 'SSH' : classProfile(cls, profileOf));
}
