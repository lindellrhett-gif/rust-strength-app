import { csvField, detectDelimiter, parseCsv, stripBom, toCsv } from '../src/domain/csv';

describe('reading CSV', () => {
  it('reads plain rows', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
  });

  it('keeps empty fields, including a trailing one', () => {
    expect(parseCsv('a,,c,\n')).toEqual([['a', '', 'c', '']]);
  });

  it('reads quoted fields with commas, doubled quotes and line breaks inside', () => {
    const text = 'name,notes\n"Bench Press (Barbell)","Paused, then ""touch and go""\nsecond line"\n';
    expect(parseCsv(text)).toEqual([
      ['name', 'notes'],
      ['Bench Press (Barbell)', 'Paused, then "touch and go"\nsecond line'],
    ]);
  });

  it('handles Windows and old Mac line endings, and a last line with none', () => {
    expect(parseCsv('a,b\r\n1,2\r\n3,4')).toEqual([['a', 'b'], ['1', '2'], ['3', '4']]);
    expect(parseCsv('a,b\r1,2\r')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('"x\r\ny",z\r\n')).toEqual([['x\r\ny', 'z']]);
  });

  it('drops a byte-order mark and blank lines', () => {
    expect(parseCsv('﻿Date,Reps\n\n2026-12-15,5\n\n')).toEqual([['Date', 'Reps'], ['2026-12-15', '5']]);
    expect(stripBom('﻿x')).toBe('x');
  });

  it('finds the delimiter from the first line, ignoring quoted ones', () => {
    expect(detectDelimiter('Date;Workout Name;Weight\n2026;Push;102,5')).toBe(';');
    expect(detectDelimiter('"a;b;c",d,e\n')).toBe(',');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('single')).toBe(',');
  });

  it('reads semicolon files with decimal commas left in the field', () => {
    expect(parseCsv('Weight;Reps\n102,5;5\n')).toEqual([['Weight', 'Reps'], ['102,5', '5']]);
  });

  it('keeps a stray quote in the middle of a field as text', () => {
    expect(parseCsv('a,6" box jump,c\n')).toEqual([['a', '6" box jump', 'c']]);
  });

  it('gives what it has when a quote is never closed', () => {
    expect(parseCsv('a,"unfinished\nmore')).toEqual([['a', 'unfinished\nmore']]);
  });
});

describe('writing CSV', () => {
  it('quotes only what needs it', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('two\nlines')).toBe('"two\nlines"');
    expect(csvField(' padded')).toBe('" padded"');
    expect(csvField(null)).toBe('');
    expect(csvField(102.5)).toBe('102.5');
    expect(csvField('a;b', ';')).toBe('"a;b"');
  });

  it('reads back exactly what it wrote', () => {
    const rows = [
      ['Exercise', 'Notes', 'Weight'],
      ['Bench Press, paused', 'Felt "heavy"\nlast set', '102.5'],
      ['', ' leading space', '0'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});
