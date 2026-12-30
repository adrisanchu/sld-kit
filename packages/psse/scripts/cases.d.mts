import type { PsseCase } from '../src/model/case';

/** An invented grid of 37 buses, with one of everything a case usually has. */
export function exampleCase(): PsseCase;
/** Rarer records, on 9 invented buses. */
export function extrasCase(): PsseCase;
/** An invented grid of about `size` buses. */
export function largeCase(size: number): PsseCase;
/** The case as `.raw` text. */
export function toRaw(c: PsseCase, revision?: 33 | 34 | 35): string;
/** The case as `.rawx` text (revision 35). */
export function toRawx(c: PsseCase): string;
