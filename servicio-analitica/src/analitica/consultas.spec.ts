import { BadRequestException } from '@nestjs/common';
import { condicionesHechos, resolverRango } from './consultas';

describe('resolverRango', () => {
  it('sin filtros usa los últimos N días', () => {
    expect(resolverRango({}, '2026-11-30', 30)).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
  });

  it('con periodo o grupo no impone fechas', () => {
    expect(resolverRango({ periodoId: 3 }, '2026-11-30', 30)).toEqual({ desde: null, hasta: null });
    expect(resolverRango({ grupoId: 3 }, '2026-11-30', 30)).toEqual({ desde: null, hasta: null });
    expect(resolverRango({}, '2026-11-30', 30, false)).toEqual({ desde: null, hasta: null });
  });

  it('rechaza rangos invertidos, fechas imposibles y rangos enormes', () => {
    expect(() => resolverRango({ desde: '2026-11-30', hasta: '2026-11-01' }, '2026-11-30', 30)).toThrow(BadRequestException);
    expect(() => resolverRango({ desde: '2026-02-30' }, '2026-11-30', 30)).toThrow(BadRequestException);
    expect(() => resolverRango({ desde: '2020-01-01', hasta: '2026-11-30' }, '2026-11-30', 30)).toThrow(/731/);
  });
});

describe('condicionesHechos', () => {
  it('arma el WHERE con parámetros en orden', () => {
    const c = condicionesHechos({ grupoId: 4, materiaId: 2 }, { desde: '2026-11-01', hasta: '2026-11-30' }, null);
    expect(c.sql()).toBe('f.fecha_clase >= ? AND f.fecha_clase <= ? AND h.materia_id = ? AND h.grupo_id = ?');
    expect(c.parametros).toEqual(['2026-11-01', '2026-11-30', 2, 4]);
  });

  it('el alcance del DOCENTE reemplaza cualquier docenteId pedido', () => {
    const c = condicionesHechos({ docenteId: 99 }, { desde: null, hasta: null }, 7);
    expect(c.sql()).toBe('h.docente_id = ?');
    expect(c.parametros).toEqual([7]);
  });

  it('sin filtros devuelve una condición neutra', () => {
    expect(condicionesHechos({}, { desde: null, hasta: null }, null).sql()).toBe('1 = 1');
  });
});
