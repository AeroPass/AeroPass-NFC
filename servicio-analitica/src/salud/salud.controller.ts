import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { Publico } from '../auth/decoradores';
import { NucleoLecturaService } from '../nucleo/nucleo-lectura.service';

/** Prueba de vida para el orquestador o el balanceador. No expone datos. */
@ApiTags('Salud')
@Controller('salud')
export class SaludController {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly nucleo: NucleoLecturaService,
  ) {}

  @Get()
  @Publico()
  @ApiOperation({ summary: 'Estado de las conexiones (200 si ambas responden, 503 si no)' })
  async salud(@Res({ passthrough: true }) respuesta: Response) {
    const [analitica, nucleo] = await Promise.all([
      this.ds.query('SELECT 1').then(() => 'ok' as const, () => 'error' as const),
      this.nucleo.verificarConexion().then(() => 'ok' as const, () => 'error' as const),
    ]);
    const estado = analitica === 'ok' && nucleo === 'ok' ? 'ok' : 'degradado';
    if (estado !== 'ok') respuesta.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { estado, baseAnalitica: analitica, baseNucleo: nucleo };
  }
}
