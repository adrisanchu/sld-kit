import { getNodeValue, modify, parseTree, type Edit, type Node, type ParseError } from 'jsonc-parser';

/** A span of the source text, as offsets (converted to positions by the caller). */
export interface OffsetRange {
  offset: number;
  length: number;
}

export interface ParsedJson {
  /** The syntax tree; `undefined` for an empty file. */
  root: Node | undefined;
  /** The parsed value; `undefined` when the text has syntax errors (VS Code's JSON support reports those). */
  value: unknown;
}

export function parseJson(text: string): ParsedJson {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: false, disallowComments: true });
  return { root, value: root && errors.length === 0 ? getNodeValue(root) : undefined };
}

/** RFC 6901: `/a/b~1c/0` → `['a', 'b/c', '0']`; `''` is the whole document. */
export function parsePointer(pointer: string): string[] {
  if (pointer === '') return [];
  return pointer
    .slice(1)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/**
 * Where to underline the value a JSON Pointer names. Walks as deep as the text
 * goes (a missing property lands on its closest existing ancestor), then marks
 * the property key when the node is a property value, the value itself when
 * it is an array item, or just the opening bracket of a container, so an error
 * about a whole element doesn't underline twenty lines.
 */
export function pointerRange(root: Node | undefined, pointer: string): OffsetRange {
  if (!root) return { offset: 0, length: 0 };
  let node = root;
  for (const segment of parsePointer(pointer)) {
    const next = child(node, segment);
    if (!next) break;
    node = next;
  }
  const key = node.parent?.type === 'property' ? node.parent.children?.[0] : undefined;
  if (key) return { offset: key.offset, length: key.length };
  if (node.type === 'object' || node.type === 'array') return { offset: node.offset, length: 1 };
  return { offset: node.offset, length: node.length };
}

function child(node: Node, segment: string): Node | undefined {
  if (node.type === 'object') {
    const prop = node.children?.find((p) => p.children?.[0]?.value === segment);
    return prop?.children?.[1];
  }
  if (node.type === 'array' && /^(0|[1-9]\d*)$/.test(segment)) return node.children?.[Number(segment)];
  return undefined;
}

/**
 * The edits that set the top-level `$schema` (as its first property), indented
 * like the rest of the file so the insertion looks hand-written.
 */
export function setSchemaEdits(text: string, url: string): Edit[] {
  const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? '  ';
  return modify(text, ['$schema'], url, {
    formattingOptions: {
      insertSpaces: !indent.startsWith('\t'),
      tabSize: indent.startsWith('\t') ? 1 : indent.length,
      eol: text.includes('\r\n') ? '\r\n' : '\n'
    },
    getInsertionIndex: () => 0
  });
}
