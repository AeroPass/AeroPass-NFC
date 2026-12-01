import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EstadoSincronizacionService } from '../comun/estado-sincronizacion.service';
import { numero } from '../comun/sql';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import { NucleoLecturaService } from '../nucleo/nucleo-lectura.service';
import { CatalogosService } from './catalogos.service';
import { HechosService } from './hechos.service';

export const CLAVE_MARCA_ASISTENCIAS = 'asistencias.marca_epoch';
const MAX_PAGINAS_POR_EJECUCION = 50;

export interface ResultadoSincronizacionAsistencias {
  leidas: number;
  aplicadas: number;
  eliminadas: number;
  ausentesCompletados: number;
  marcaEpoch: number;
}

/**
 * Lectura incremental de asistencias del núcleo por fecha de actualización
 * (columna updated_at, indexada por sql/01).
 *
 * Captura todo lo que cambia una asistencia —tap NFC, registro manual,
 * corrección o anulación— sin tocar el código del núcleo. Cada ejecución
 * vuelve a leer una ventana de solape para no perder filas confirmadas en el
 * mismo segundo; la aplicación es idempotente, así que releer no duplica nada.
 */
@Injectable()
export class AsistenciasService {
  private readonly logger = new Logger(AsistenciasService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(CONFIGURACION) private readonly config: ConfiguracionAnalitica,
    private readonly nucleo: NucleoLecturaService,
    private readonly hechos: HechosService,
    private readonly catalogos: CatalogosService,
    private readonly estado: EstadoSincronizacionService,
  ) {}

  async sincronizarIncremental(): Promise<ResultadoSincronizacionAsistencias> {
    const { solapeSegundos, loteSincronizacion } = this.config.tareas;
    const marca = numero(await this.estado.leer(CLAVE_MARCA_ASISTENCIAS));
    let cursor = { epoch: Math.max(0, marca - solapeSegundos), id: 0 };
    let marcaNueva = marca;
    const total: ResultadoSincronizacionAsistencias = {
      leidas: 0,
      aplicadas: 0,
      eliminadas: 0,
      ausentesCompletados: 0,
      marcaEpoch: marca,
    };

    let catalogosRefrescados = false;
    for (let pagina = 0; pagina < MAX_PAGINAS_POR_EJECUCION; pagina += 1) {
      const filas = await this.nucleo.leerAsistenciasDesde(cursor.epoch, cursor.id, loteSincronizacion);
      if (!filas.length) break;

      if (!catalogosRefrescados && (await this.faltanHorarios(filas.map((f) => Number(f.horario_id))))) {
        await this.catalogos.sincronizar(30);
        catalogosRefrescados = true;
      }
      const resultado = await this.hechos.aplicarAsistencias(filas);
      total.leidas += filas.length;
      total.aplicadas += resultado.aplicadas;
      total.eliminadas += resultado.eliminadas;
      total.ausentesCompletados += resultado.ausentesCompletados;

      const ultima = filas[filas.length - 1];
      cursor = { epoch: numero(ultima.actualizado_epoch), id: Number(ultima.asistencia_id) };
      marcaNueva = Math.max(marcaNueva, cursor.epoch);
      if (filas.length < loteSincronizacion) break;
    }

    if (marcaNueva !== marca) {
      await this.estado.guardar(CLAVE_MARCA_ASISTENCIAS, String(marcaNueva));
    }
    total.marcaEpoch = marcaNueva;
    if (total.aplicadas || total.eliminadas) {
      this.logger.log(`Asistencias sincronizadas: ${JSON.stringify(total)}`);
    }
    return total;
  }

  /** Una asistencia de un horario creado hace poco puede llegar antes que su catálogo. */
  private async faltanHorarios(horarioIds: number[]): Promise<boolean> {
    const unicos = [...new Set(horarioIds)];
    const [{ conocidos }] = (await this.ds.query(
      'SELECT COUNT(*) AS conocidos FROM dim_horario WHERE horario_id IN (?)',
      [unicos],
    )) as Array<{ conocidos: string | number }>;
    return numero(conocidos) < unicos.length;
  }
}
