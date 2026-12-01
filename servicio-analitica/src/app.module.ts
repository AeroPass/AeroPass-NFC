import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnaliticaController } from './analitica/analitica.controller';
import { AnaliticaService } from './analitica/analitica.service';
import { AuthModule } from './auth/auth.module';
import { CalendarioController } from './calendario/calendario.controller';
import { CalendarioService } from './calendario/calendario.service';
import { ComunModule } from './comun/comun.module';
import { CONFIGURACION, type ConfiguracionAnalitica } from './config/configuracion';
import { ExportesController } from './exportes/exportes.controller';
import { ExportesService } from './exportes/exportes.service';
import { IngestaModule } from './ingesta/ingesta.module';
import { OperacionController } from './operacion/operacion.controller';
import { OperacionService } from './operacion/operacion.service';
import { NUCLEO, opcionesBaseAnalitica, opcionesBaseNucleo } from './persistencia/opciones-bd';
import { SaludController } from './salud/salud.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ComunModule,
    TypeOrmModule.forRootAsync({
      inject: [CONFIGURACION],
      useFactory: (config: ConfiguracionAnalitica) => opcionesBaseAnalitica(config.baseAnalitica),
    }),
    TypeOrmModule.forRootAsync({
      name: NUCLEO,
      inject: [CONFIGURACION],
      useFactory: (config: ConfiguracionAnalitica) => opcionesBaseNucleo(config.baseNucleo),
    }),
    AuthModule,
    IngestaModule,
  ],
  controllers: [
    AnaliticaController,
    CalendarioController,
    ExportesController,
    OperacionController,
    SaludController,
  ],
  providers: [AnaliticaService, CalendarioService, ExportesService, OperacionService],
})
export class AppModule {}
