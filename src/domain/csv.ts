/**
 * Reading and writing CSV files, as spreadsheets and other workout apps make
 * them. Pure, no I/O.
 *
 * Reading copes with what real exports contain: a byte-order mark at the
 * start, Windows line endings (CRLF) or old Mac ones (CR), quoted fields with
 * commas, line breaks and doubled quotes inside, and a semicolon in place of
 * the comma, which apps use in countries where the comma is the decimal
 * point. Writing quotes only the fields that need it, so the file opens
 * cleanly in Numbers, Excel and Google Sheets.
 */

export type Delimiter = ',' | ';' | '\t';

/**
 * The delimiter a file uses, from its first line: whichever of comma,
 * semicolon and tab appears most often outside quotes. A file with none of
 * them (one column) reads as comma-separated.
 */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && (c === ',' || c === ';' || c === '\t')) counts[c] += 1;
  }
  if (counts[';'] > counts[','] && counts[';'] >= counts['\t']) return ';';
  if (counts['\t'] > counts[','] && counts['\t'] > counts[';']) return '\t';
  return ',';
}

/**
 * Every row of the file as a list of fields. Blank lines are dropped. A quote
 * left open at the end of the file closes there, so a truncated file gives
 * what it has rather than nothing.
 */
export function parseCsv(input: string, delimiter: Delimiter = detectDelimiter(stripBom(input))): string[][] {
  const text = stripBom(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  // Whether the current field has anything in it, quotes included: `""` is an
  // empty field that is there, which matters only for telling a blank line
  // from a row of one empty field.
  let started = false;

  const endField = () => {
    row.push(field);
    field = '';
    started = false;
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"' && !started) {
      quoted = true;
      started = true;
    } else if (c === delimiter) {
      endField();
    } else if (c === '\r') {
      endRow();
      if (text[i + 1] === '\n') i++;
    } else if (c === '\n') {
      endRow();
    } else {
      // A stray quote in the middle of an unquoted field is kept as text.
      field += c;
      started = true;
    }
  }
  if (started || field !== '' || row.length > 0) endRow();
  return rows;
}

/** The text without a leading byte-order mark. */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** One field, quoted when it holds the delimiter, a quote, a line break or edge spaces. */
export function csvField(value: string | number | boolean | null | undefined, delimiter: Delimiter = ','): string {
  if (value == null) return '';
  const s = String(value);
  if (s.includes(delimiter) || /["\r\n]/.test(s) || s !== s.trim()) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Text a spreadsheet would run as a formula ("=HYPERLINK(...)", "+1", "-x",
 * "@x") gets a leading apostrophe, which spreadsheets show as plain text.
 * Text that already starts with apostrophes before one of those gets one
 * more, so `formulaUnescape` gives back exactly what went in.
 */
export function formulaEscape(text: string): string {
  return /^'*[=+\-@]/.test(text) ? `'${text}` : text;
}

/** Undoes `formulaEscape`: one apostrophe off text it would have escaped. */
export function formulaUnescape(text: string): string;
export function formulaUnescape(text: string | undefined): string | undefined;
export function formulaUnescape(text: string | undefined): string | undefined {
  return text != null && /^'+[=+\-@]/.test(text) ? text.slice(1) : text;
}

/** Rows as CSV text, with Windows line endings, which every spreadsheet reads. */
export function toCsv(rows: readonly (readonly (string | number | boolean | null | undefined)[])[], delimiter: Delimiter = ','): string {
  return rows.map((r) => r.map((v) => csvField(v, delimiter)).join(delimiter)).join('\r\n') + '\r\n';
}
