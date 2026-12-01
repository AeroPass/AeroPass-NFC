import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BloqueoService } from '../comun/bloqueo.service';
import { EstadoSincronizacionService } from '../comun/estado-sincronizacion.service';
import { enLotes, filasMarcadores } from '../comun/sql';
import { NucleoLecturaService } from '../nucleo/nucleo-lectura.service';

export interface ResultadoCatalogos {
  horarios: number;
  estudiantes: number;
  docentes: number;
  matriculas: number;
  matriculasRetiradas: number;
  dispositivos: number;
}

const LOTE = 1000;

/**
 * Copia completa de los catálogos del núcleo a las tablas dim_*. Son tablas
 * pequeñas (miles de filas), así que un refresco total cada pocos minutos es
 * más simple y robusto que seguir cambios fila por fila.
 */
@Injectable()
export class CatalogosService {
  private readonly logger = new Logger(CatalogosService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly nucleo: NucleoLecturaService,
    private readonly estado: EstadoSincronizacionService,
    private readonly bloqueo: BloqueoService,
  ) {}

  /**
   * Siempre bajo el bloqueo "catalogos": dos refrescos simultáneos podrían
   * borrarse mutuamente las matrículas al limpiar las que ya no existen.
   * Devuelve null si otro proceso lo está ejecutando y no se liberó a tiempo.
   */
  async sincronizar(esperaSegundos = 0): Promise<ResultadoCatalogos | null> {
    const { ejecutado, resultado } = await this.bloqueo.ejecutar(
      'catalogos',
      () => this.sincronizarSinBloqueo(),
      esperaSegundos,
    );
    return ejecutado ? (resultado ?? null) : null;
  }

  private async sincronizarSinBloqueo(): Promise<ResultadoCatalogos> {
    const [{ ahora }] = (await this.ds.query('SELECT NOW(3) AS ahora')) as Array<{ ahora: string }>;

    const [horarios, estudiantes, docentes, matriculas, dispositivos] = await Promise.all([
      this.nucleo.leerHorarios(),
      this.nucleo.leerEstudiantes(),
      this.nucleo.leerDocentes(),
      this.nucleo.leerMatriculas(),
      this.nucleo.leerDispositivos(),
    ]);

    await this.upsert(
      'dim_horario',
      [
        'horario_id', 'asignacion_docente_id', 'grupo_id', 'grupo_codigo', 'grupo_nombre', 'grupo_estado',
        'materia_id', 'materia_codigo', 'materia_nombre', 'docente_id', 'docente_nombre',
        'carrera_id', 'carrera_nombre', 'semestre_id', 'semestre_nombre',
        'periodo_id', 'periodo_codigo', 'periodo_inicio', 'periodo_fin', 'periodo_estado',
        'salon_id', 'salon_codigo', 'salon_nombre', 'dia_semana', 'hora_inicio', 'hora_fin',
        'vigencia_inicio', 'vigencia_fin', 'horario_estado', 'asignacion_estado',
        'asignacion_inicio', 'asignacion_fin', 'sincronizado_en',
      ],
      horarios.map((h) => [
        h.horario_id, h.asignacion_docente_id, h.grupo_id, h.grupo_codigo, h.grupo_nombre, h.grupo_estado,
        h.materia_id, h.materia_codigo, h.materia_nombre, h.docente_id, h.docente_nombre,
        h.carrera_id, h.carrera_nombre, h.semestre_id, h.semestre_nombre,
        h.periodo_id, h.periodo_codigo, h.periodo_inicio, h.periodo_fin, h.periodo_estado,
        h.salon_id, h.salon_codigo, h.salon_nombre, h.dia_semana, h.hora_inicio, h.hora_fin,
        h.vigencia_inicio, h.vigencia_fin, h.horario_estado, h.asignacion_estado,
        h.asignacion_inicio, h.asignacion_fin, ahora,
      ]),
    );

    await this.upsert(
      'dim_estudiante',
      ['estudiante_id', 'persona_id', 'codigo', 'nombre_completo', 'estado', 'sincronizado_en'],
      estudiantes.map((e) => [e.estudiante_id, e.persona_id, e.codigo_estudiante, e.nombre_completo, e.estado, ahora]),
    );

    await this.upsert(
      'dim_docente',
      ['docente_id', 'persona_id', 'codigo', 'nombre_completo', 'estado', 'sincronizado_en'],
      docentes.map((d) => [d.docente_id, d.persona_id, d.codigo_docente, d.nombre_completo, d.estado, ahora]),
    );

    await this.upsert(
      'dim_matricula',
      ['matricula_id', 'estudiante_id', 'grupo_id', 'fecha_inicio', 'fecha_fin', 'estado', 'sincronizado_en'],
      matriculas.map((m) => [m.matricula_id, m.estudiante_id, m.grupo_id, m.fecha_inicio, m.fecha_fin, m.estado, ahora]),
    );
    // Una matrícula borrada en el núcleo deja de contar como "esperada".
    const retiradas = (await this.ds.query('DELETE FROM dim_matricula WHERE sincronizado_en < ?', [
      ahora,
    ])) as { affectedRows?: number };

    await this.upsert(
      'dim_dispositivo',
      ['dispositivo_id', 'codigo', 'nombre', 'ubicacion', 'estado', 'sincronizado_en'],
      dispositivos.map((d) => [d.dispositivo_id, d.codigo, d.nombre, d.ubicacion, d.estado, ahora]),
    );

    const resultado: ResultadoCatalogos = {
      horarios: horarios.length,
      estudiantes: estudiantes.length,
      docentes: docentes.length,
      matriculas: matriculas.length,
      matriculasRetiradas: Number(retiradas?.affectedRows ?? 0),
      dispositivos: dispositivos.length,
    };
    await this.estado.guardar('catalogos.ultima_ejecucion', JSON.stringify({ en: ahora, ...resultado }));
    this.logger.log(`Catálogos sincronizados: ${JSON.stringify(resultado)}`);
    return resultado;
  }

  private async upsert(tabla: string, columnas: string[], filas: unknown[][]): Promise<void> {
    const actualizar = columnas
      .slice(1)
      .map((c) => `${c} = VALUES(${c})`)
      .join(', ');
    for (const lote of enLotes(filas, LOTE)) {
      await this.ds.query(
        `INSERT INTO ${tabla} (${columnas.join(', ')})
         VALUES ${filasMarcadores(lote.length, columnas.length)}
         ON DUPLICATE KEY UPDATE ${actualizar}`,
        lote.flat(),
      );
    }
  }
}
