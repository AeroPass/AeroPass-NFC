import { Module } from '@nestjs/common';
import { ConciliacionService } from '../conciliacion/conciliacion.service';
import { CierreService } from '../sesiones/cierre.service';
import { TareasService } from '../tareas/tareas.service';
import { AsistenciasService } from './asistencias.service';
import { CatalogosService } from './catalogos.service';
import { HechosService } from './hechos.service';

/** Todo lo que alimenta la base analítica: catálogos, hechos, cierre y conciliación. */
@Module({
  providers: [
    HechosService,
    CatalogosService,
    AsistenciasService,
    CierreService,
    ConciliacionService,
    TareasService,
  ],
  exports: [
    HechosService,
    CatalogosService,
    AsistenciasService,
    CierreService,
    ConciliacionService,
    TareasService,
  ],
})
export class IngestaModule {}
