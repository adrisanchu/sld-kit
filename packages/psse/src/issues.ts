/**
 * The issue catalogue: everything the reader reports instead of guessing.
 * Codes never change meaning once published. Apps label them from the code;
 * the titles here are English defaults.
 */
export interface PsseIssueInfo {
  code: string;
  title: string;
  description: string;
}

/** Every issue the package reports, with an English title and description per code. */
export const PSSE_ISSUES = [
  {
    code: 'PSSE001',
    title: 'Not a PSS/E case',
    description:
      'The file is not a `.raw` or `.rawx` case: its first record has no system base (`params.reason` is `header`), its JSON is broken (`json`), or it has no buses (`buses`). There is no case.'
  },
  {
    code: 'PSSE002',
    title: 'Revision too old',
    description:
      'The case is older than revision 31 (`params.revision`, when the file says it), whose bus records are laid out differently. There is no case: save it again from a newer PSS/E.'
  },
  {
    code: 'PSSE003',
    title: 'Revision not checked',
    description:
      'The reader is checked on revisions 33 to 35. This one (`params.revision`) is read like the nearest of them: check the result.'
  },
  {
    code: 'PSSE010',
    title: 'File cut short',
    description:
      'The file ends before its network data does (in section `params.section`). The case has what comes before the cut.'
  },
  {
    code: 'PSSE011',
    title: 'Records not read',
    description:
      'Records (`params.count`) of a section (`params.section`) lack a bus number, or join a bus to itself. They are left out.'
  },
  {
    code: 'PSSE012',
    title: 'Repeated bus number',
    description: 'A bus number is used by more than one record (`params.count` extra ones). The first of each is kept.'
  },
  {
    code: 'PSSE013',
    title: 'Equipment on an unknown bus',
    description:
      "Records (`params.count`) of a section (`params.section`) name a bus the case doesn't have. They are left out."
  },
  {
    code: 'PSSE014',
    title: 'Section not read',
    description:
      'The case has data in a section no diagram shows yet (`params.section`): DC lines, FACTS devices, induction machines, or a `.raw` file’s substations. It is left out.'
  }
] as const satisfies readonly PsseIssueInfo[];

/** A code from {@link PSSE_ISSUES}. */
export type PsseIssueCode = (typeof PSSE_ISSUES)[number]['code'];

/** One problem found in a case. */
export interface PsseIssue {
  code: PsseIssueCode;
  /** Extra facts for the message (a section, a count). */
  params?: Record<string, string | number>;
}
