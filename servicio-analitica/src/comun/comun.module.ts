import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CONFIGURACION, cargarConfiguracion } from '../config/configuracion';
import { NucleoLecturaService } from '../nucleo/nucleo-lectura.service';
import { BloqueoService } from './bloqueo.service';
import { EstadoSincronizacionService } from './estado-sincronizacion.service';
import { ProgramadorService } from './programador.service';

/** Servicios compartidos por todos los módulos. */
@Global()
@Module({
  providers: [
    {
      provide: CONFIGURACION,
      // ConfigService se inyecta para garantizar que el .env ya se cargó.
      inject: [ConfigService],
      useFactory: () => cargarConfiguracion(process.env),
    },
    BloqueoService,
    EstadoSincronizacionService,
    ProgramadorService,
    NucleoLecturaService,
  ],
  exports: [
    CONFIGURACION,
    BloqueoService,
    EstadoSincronizacionService,
    ProgramadorService,
    NucleoLecturaService,
  ],
})
export class ComunModule {}
