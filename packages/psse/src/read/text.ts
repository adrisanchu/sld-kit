/** Text helpers for the two PSS/E formats. */

/** The file's text: UTF-8 when it is valid as such, else the single-byte encoding PSS/E writes. */
export function decode(input: Uint8Array | ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    return new TextDecoder('windows-1252').decode(input);
  }
}

/**
 * The values of a `.raw` record. They are separated by commas or blanks; a
 * comma, a blank or a slash inside quotes belongs to the value, and a slash
 * outside them starts a comment. Two commas in a row leave an empty value (its
 * default). An apostrophe inside a quoted name closes it only when a separator
 * follows, so `'L'ORME'` is one name.
 */
export function splitRecord(line: string): string[] {
  const out: string[] = [];
  const blank = (c: string) => c === ' ' || c === '\t';
  let i = 0;
  for (;;) {
    while (i < line.length && blank(line[i])) i++;
    if (i >= line.length || line[i] === '/') return out;
    if (line[i] === ',') {
      out.push('');
      i++;
      continue;
    }
    const quote = line[i];
    if (quote === "'" || quote === '"') {
      let end = i + 1;
      while (end < line.length && !(line[end] === quote && /^(?:[\s,/]|$)/.test(line.slice(end + 1, end + 2)))) end++;
      out.push(line.slice(i + 1, end).trim());
      i = end + 1;
    } else {
      const start = i;
      while (i < line.length && !blank(line[i]) && line[i] !== ',' && line[i] !== '/') i++;
      out.push(line.slice(start, i));
    }
    while (i < line.length && blank(line[i])) i++;
    if (line[i] === ',') i++;
  }
}

/**
 * Parse `.rawx`. PSS/E writes some numbers with a bare decimal point (`25.`),
 * which JSON doesn't allow: they are completed, outside strings, when the text
 * doesn't parse as it is.
 */
export function parseRawx(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return JSON.parse(
      source.replace(/"(?:[^"\\]|\\.)*"|(\d)\.(?=[\s,\]}eE])/g, (match, digit?: string) =>
        digit === undefined ? match : `${digit}.0`
      )
    );
  }
}
