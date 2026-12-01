import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import { AutenticacionGuard } from './autenticacion.guard';
import { AutorizacionGuard } from './autorizacion.guard';
import { IdentidadService } from './identidad.service';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [CONFIGURACION],
      useFactory: (config: ConfiguracionAnalitica) => ({
        secret: config.jwt.secreto,
        verifyOptions: {
          algorithms: ['HS256'],
          issuer: config.jwt.emisor,
          audience: config.jwt.audiencia,
        },
      }),
    }),
  ],
  providers: [
    IdentidadService,
    // Orden: primero autenticar, luego autorizar.
    { provide: APP_GUARD, useClass: AutenticacionGuard },
    { provide: APP_GUARD, useClass: AutorizacionGuard },
  ],
  exports: [IdentidadService],
})
export class AuthModule {}
