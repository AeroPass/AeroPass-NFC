import {
  diaSemanaIso,
  diferenciaDias,
  esFechaIso,
  esHora,
  fechaHoraEnZona,
  minutosDeHora,
  rangoFechas,
  sumarDias,
  sumarMinutos,
} from './fechas';

describe('fechas', () => {
  it('valida fechas ISO reales', () => {
    expect(esFechaIso('2026-02-28')).toBe(true);
    expect(esFechaIso('2026-02-30')).toBe(false);
    expect(esFechaIso('2026-2-3')).toBe(false);
    expect(esFechaIso(20260228)).toBe(false);
  });

  it('valida horas', () => {
    expect(esHora('08:00')).toBe(true);
    expect(esHora('23:59:59')).toBe(true);
    expect(esHora('24:00')).toBe(false);
  });

  it('expresa un instante en la zona académica, no en la del servidor', () => {
    // 2026-11-30 03:30 UTC = 2026-11-29 22:30 en Bogotá (UTC-5).
    expect(fechaHoraEnZona('America/Bogota', new Date('2026-11-30T03:30:00Z'))).toBe('2026-11-29 22:30:00');
  });

  it('suma días cruzando meses y años', () => {
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28');
    expect(diferenciaDias('2026-11-01', '2026-11-30')).toBe(29);
  });

  it('usa la convención ISO del núcleo: lunes 1 … domingo 7', () => {
    expect(diaSemanaIso('2026-11-30')).toBe(1); // lunes
    expect(diaSemanaIso('2026-11-29')).toBe(7); // domingo
  });

  it('suma minutos a una hora de clase y cruza medianoche', () => {
    expect(sumarMinutos('2026-11-30', '10:00:00', 15)).toBe('2026-11-30 10:15:00');
    expect(sumarMinutos('2026-11-30', '23:50:00', 15)).toBe('2026-12-01 00:05:00');
    expect(minutosDeHora('08:25:00')).toBe(505);
  });

  it('genera rangos inclusivos', () => {
    expect(rangoFechas('2026-11-28', '2026-12-01')).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']);
    expect(rangoFechas('2026-11-28', '2026-11-28')).toEqual(['2026-11-28']);
  });
});
