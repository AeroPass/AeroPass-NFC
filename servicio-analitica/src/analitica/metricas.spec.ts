import { calcularMetricas, conteosDesdeFila, evaluarRiesgo, porcentaje } from './metricas';

describe('métricas', () => {
  it('usa los esperados como denominador, no solo los registros', () => {
    // 10 esperados: 2 a tiempo, 1 tarde, 1 justificada, 6 ausentes; 2 de las 3 asistencias por NFC.
    const m = calcularMetricas({ registros: 10, presentes: 2, tardes: 1, justificadas: 1, ausentes: 6, nfc: 2 });
    expect(m).toEqual({
      porcentajeAsistencia: 30,
      porcentajeAsistenciaEfectiva: 40,
      porcentajePuntualidad: 66.67,
      porcentajeAusencias: 60,
      porcentajeLecturasNfc: 66.67,
    });
  });

  it('cuenta TARDANZA como asistencia (el reporte del núcleo no lo hacía)', () => {
    const m = calcularMetricas({ registros: 4, presentes: 0, tardes: 4, justificadas: 0, ausentes: 0, nfc: 4 });
    expect(m.porcentajeAsistencia).toBe(100);
    expect(m.porcentajePuntualidad).toBe(0);
  });

  it('devuelve null en vez de 0 cuando no hay datos', () => {
    expect(calcularMetricas(conteosDesdeFila(undefined)).porcentajeAsistencia).toBeNull();
    expect(porcentaje(1, 0)).toBeNull();
  });

  it('normaliza los textos que devuelve mysql2', () => {
    expect(conteosDesdeFila({ registros: '7', presentes: '3', tardes: null, justificadas: '0', ausentes: '4', nfc: '1' })).toEqual({
      registros: 7,
      presentes: 3,
      tardes: 0,
      justificadas: 0,
      ausentes: 4,
      nfc: 1,
    });
  });

  it('marca riesgo por umbral de fallas o por racha', () => {
    expect(evaluarRiesgo(25, 0, 20, 3)).toEqual({ enRiesgo: true, motivos: ['UMBRAL_FALLAS'] });
    expect(evaluarRiesgo(10, 3, 20, 3)).toEqual({ enRiesgo: true, motivos: ['RACHA_AUSENCIAS'] });
    expect(evaluarRiesgo(20, 5, 20, 3).motivos).toEqual(['UMBRAL_FALLAS', 'RACHA_AUSENCIAS']);
    expect(evaluarRiesgo(null, 0, 20, 3)).toEqual({ enRiesgo: false, motivos: [] });
  });
});
