import { calcularMinutosRetraso, estadoDesdeResultado } from './mapeo';

describe('mapeo de resultados del núcleo', () => {
  it('traduce cada resultado y deja ANULADA sin estado', () => {
    expect(estadoDesdeResultado('ASISTENCIA')).toBe('PRESENTE');
    expect(estadoDesdeResultado('TARDANZA')).toBe('TARDE');
    expect(estadoDesdeResultado('JUSTIFICADA')).toBe('JUSTIFICADA');
    expect(estadoDesdeResultado('ANULADA')).toBeNull();
  });

  it('rechaza resultados desconocidos en vez de inventar un estado', () => {
    expect(() => estadoDesdeResultado('OTRO' as never)).toThrow(/desconocido/);
  });

  it('calcula el retraso desde el inicio de la clase, nunca negativo', () => {
    expect(calcularMinutosRetraso('TARDE', '2026-11-30 08:25:10', '08:00:00')).toBe(25);
    expect(calcularMinutosRetraso('PRESENTE', '2026-11-30 07:55:00', '08:00:00')).toBe(0);
    expect(calcularMinutosRetraso('JUSTIFICADA', '2026-11-30 09:00:00', '08:00:00')).toBeNull();
    expect(calcularMinutosRetraso('PRESENTE', '2026-11-30 08:10:00', undefined)).toBeNull();
  });
});
