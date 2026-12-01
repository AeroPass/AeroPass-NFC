import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { BloqueoService } from '../comun/bloqueo.service';
import { EstadoSincronizacionService } from '../comun/estado-sincronizacion.service';
import { fechaHoraEnZona } from '../comun/fechas';
import { ProgramadorService } from '../comun/programador.service';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import { ConciliacionService } from '../conciliacion/conciliacion.service';
import { AsistenciasService } from '../ingesta/asistencias.service';
import { CatalogosService } from '../ingesta/catalogos.service';
import { CierreService } from '../sesiones/cierre.service';

/**
 * Bloqueo compartido por todo lo que escribe hechos (sincronización, cierre,
 * conciliación y recálculos): así nunca se pisan entre sí.
 */
export const BLOQUEO_HECHOS = 'hechos';
const CLAVE_ULTIMA_CONCILIACION = 'conciliacion.ultima_fecha';

@Injectable()
export class TareasService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TareasService.name);

  constructor(
    @Inject(CONFIGURACION) private readonly config: ConfiguracionAnalitica,
    private readonly programador: ProgramadorService,
    private readonly bloqueo: BloqueoService,
    private readonly estado: EstadoSincronizacionService,
    private readonly catalogos: CatalogosService,
    private readonly asistencias: AsistenciasService,
    private readonly cierre: CierreService,
    private readonly conciliacion: ConciliacionService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.aplicacion.tareasHabilitadas) {
      this.logger.warn('Tareas programadas deshabilitadas (ANALITICA_TAREAS_HABILITADAS=false): solo API.');
      return;
    }
    const t = this.config.tareas;

    // Arranque: catálogos primero, luego asistencias y cierre, sin bloquear el listen.
    void this.programador.ejecutar('arranque', async () => {
      await this.catalogos.sincronizar(30);
      await this.sincronizarAsistencias();
      await this.cerrarSesiones();
    });

    this.programador.cadaIntervalo('catalogos', t.intervaloCatalogosMinutos * 60_000, () =>
      this.catalogos.sincronizar(),
    );
    this.programador.cadaIntervalo('asistencias', t.intervaloAsistenciasSegundos * 1000, () =>
      this.sincronizarAsistencias(),
    );
    this.programador.cadaIntervalo('cierre', t.intervaloCierreMinutos * 60_000, () => this.cerrarSesiones());
    this.programador.cadaIntervalo('conciliacion', 10 * 60_000, () => this.conciliarSiCorresponde());

    this.logger.log(
      `Tareas activas: asistencias cada ${t.intervaloAsistenciasSegundos}s, cierre cada ${t.intervaloCierreMinutos} min, ` +
        `catálogos cada ${t.intervaloCatalogosMinutos} min, conciliación diaria a las ${t.horaConciliacion}.`,
    );
  }

  sincronizarAsistencias() {
    return this.bloqueo.ejecutar(BLOQUEO_HECHOS, () => this.asistencias.sincronizarIncremental());
  }

  cerrarSesiones() {
    return this.bloqueo.ejecutar(BLOQUEO_HECHOS, () => this.cierre.cerrarPendientes());
  }

  async conciliarSiCorresponde(): Promise<void> {
    const ahora = fechaHoraEnZona(this.config.reglas.zonaHoraria);
    const hoy = ahora.slice(0, 10);
    if (ahora.slice(11, 16) < this.config.tareas.horaConciliacion) return;
    if ((await this.estado.leer(CLAVE_ULTIMA_CONCILIACION)) === hoy) return;

    await this.bloqueo.ejecutar(BLOQUEO_HECHOS, async () => {
      // Otra réplica pudo terminarla mientras se esperaba el bloqueo.
      if ((await this.estado.leer(CLAVE_ULTIMA_CONCILIACION)) === hoy) return;
      await this.catalogos.sincronizar(60);
      await this.conciliacion.conciliarUltimosDias();
      await this.estado.guardar(CLAVE_ULTIMA_CONCILIACION, hoy);
    });
  }
}
