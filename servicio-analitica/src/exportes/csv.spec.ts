import { celdaCsv, filaCsv } from './csv';

describe('CSV', () => {
  it('escapa comillas y deja vacíos los nulos', () => {
    expect(celdaCsv('Pérez "Toño"')).toBe('"Pérez ""Toño"""');
    expect(celdaCsv(null)).toBe('""');
    expect(filaCsv([1, 'a,b', undefined])).toBe('"1","a,b",""');
  });

  it('neutraliza fórmulas (inyección CSV) pero no números negativos', () => {
    expect(celdaCsv('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(celdaCsv('@SUM(A1)')).toBe('"\'@SUM(A1)"');
    expect(celdaCsv('+57 300')).toBe('"\'+57 300"');
    expect(celdaCsv('-5')).toBe('"-5"');
    expect(celdaCsv(-2.5)).toBe('"-2.5"');
  });
});
