import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { Permisos, Roles } from '../auth/decoradores';
import { Permiso, Rol } from '../auth/usuario-autenticado';
import { OperacionService } from './operacion.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

class RangoOpcionalDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(FECHA, { message: 'desde debe tener el formato YYYY-MM-DD' })
  desde?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(FECHA, { message: 'hasta debe tener el formato YYYY-MM-DD' })
  hasta?: string;
}

class RecalcularDto {
  @ApiProperty({ example: '2026-11-01' })
  @Matches(FECHA, { message: 'desde debe tener el formato YYYY-MM-DD' })
  desde!: string;

  @ApiProperty({ example: '2026-11-30' })
  @Matches(FECHA, { message: 'hasta debe tener el formato YYYY-MM-DD' })
  hasta!: string;
}

@ApiTags('Operación del servicio')
@ApiBearerAuth()
@Roles(Rol.ADMIN)
@Permisos(Permiso.ANALITICA_OPERATIVA)
@Controller('analitica/operacion')
export class OperacionController {
  constructor(private readonly operacion: OperacionService) {}

  @Get('dispositivos')
  @ApiOperation({ summary: 'Lecturas NFC por dispositivo y % de registros NFC por salón' })
  dispositivos(@Query() dto: RangoOpcionalDto) {
    return this.operacion.dispositivos(dto.desde, dto.hasta);
  }

  @Get('sincronizacion')
  @ApiOperation({ summary: 'Marcas de agua, retraso frente al núcleo y últimas conciliaciones' })
  sincronizacion() {
    return this.operacion.sincronizacion();
  }

  @Post('sincronizar')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ejecuta ya la sincronización de catálogos, asistencias y cierre' })
  sincronizar() {
    return this.operacion.sincronizarAhora();
  }

  @Post('recalcular')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Concilia con el núcleo y recalcula las sesiones de un rango (máx. 120 días)',
    description: 'Útil al cargar datos históricos o tras corregir horarios o matrículas en el núcleo.',
  })
  recalcular(@Body() dto: RecalcularDto) {
    return this.operacion.recalcular(dto.desde, dto.hasta);
  }
}
