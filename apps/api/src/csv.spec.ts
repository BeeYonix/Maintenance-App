import { CsvParseError, parseCsv } from './csv';

describe('parseCsv', () => {
  it('parses CRLF rows, strips a BOM, and preserves commas and escaped quotes', () => {
    expect(parseCsv('\uFEFFsite_code,name,description\r\nP1,"Lathe, line 1","Bearing ""A"""')).toEqual([
      ['site_code', 'name', 'description'], ['P1', 'Lathe, line 1', 'Bearing "A"'],
    ]);
  });

  it('supports a newline inside a quoted cell and ignores blank rows', () => {
    expect(parseCsv('name,description\nMotor,"Line one\nLine two"\n\n')).toEqual([
      ['name', 'description'], ['Motor', 'Line one\nLine two'], [''],
    ]);
  });

  it('rejects unclosed quotes and data after a closing quote', () => {
    expect(() => parseCsv('a,"unfinished')).toThrow(CsvParseError);
    expect(() => parseCsv('a,"closed"x')).toThrow(CsvParseError);
  });
});
