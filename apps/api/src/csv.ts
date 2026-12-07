export class CsvParseError extends Error {}

export function parseCsv(source: string): string[][] {
  const input = source.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let closedQuote = false;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') { cell += '"'; index += 1; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else cell += char;
      continue;
    }
    if (closedQuote && char !== ',' && char !== '\n' && char !== '\r' && !/\s/.test(char)) throw new CsvParseError('Unexpected character after a quoted field');
    if (closedQuote && /\s/.test(char) && char !== '\n' && char !== '\r') continue;
    if (char === '"') {
      if (cell.length > 0) throw new CsvParseError('Quote inside an unquoted field');
      quoted = true;
    } else if (char === ',') {
      row.push(cell); cell = ''; closedQuote = false;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      row.push(cell); cell = ''; closedQuote = false;
      rows.push(row);
      row = [];
    } else cell += char;
  }
  if (quoted) throw new CsvParseError('Unclosed quoted field');
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
