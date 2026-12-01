import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MENSAJE_FECHA = 'debe tener el formato YYYY-MM-DD';

export class FiltrosDto {
  @ApiPropertyOptional({ description: 'Fecha inicial (incluida)', example: '2026-11-01' })
  @IsOptional()
  @Matches(FECHA, { message: `desde ${MENSAJE_FECHA}` })
  desde?: string;

  @ApiPropertyOptional({ description: 'Fecha final (incluida)', example: '2026-11-30' })
  @IsOptional()
  @Matches(FECHA, { message: `hasta ${MENSAJE_FECHA}` })
  hasta?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  periodoId?: number;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  carreraId?: number;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  semestreId?: number;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  materiaId?: number;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  grupoId?: number;

  @ApiPropertyOptional({ minimum: 1, description: 'Ignorado para DOCENTE: siempre ve solo lo suyo' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  docenteId?: number;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  estudianteId?: number;
}

export class PaginacionFiltrosDto extends FiltrosDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina = 1;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limite = 50;
}

export const AGRUPACIONES = ['carrera', 'semestre', 'materia', 'grupo', 'docente', 'periodo', 'salon', 'fecha'] as const;
export type Agrupacion = (typeof AGRUPACIONES)[number];

export class KpisDto extends FiltrosDto {
  @ApiPropertyOptional({ enum: AGRUPACIONES, description: 'Desglose además del resumen general' })
  @IsOptional()
  @IsIn(AGRUPACIONES)
  agruparPor?: Agrupacion;
}

export const ESTADOS_REGISTRO = ['PRESENTE', 'TARDE', 'JUSTIFICADA', 'AUSENTE'] as const;

export class RegistrosDto extends PaginacionFiltrosDto {
  @ApiPropertyOptional({ enum: ESTADOS_REGISTRO })
  @IsOptional()
  @IsIn(ESTADOS_REGISTRO)
  estado?: (typeof ESTADOS_REGISTRO)[number];
}

export class SesionesDto {
  @ApiPropertyOptional({ description: 'Día a consultar (por defecto, hoy en la zona académica)', example: '2026-11-30' })
  @IsOptional()
  @Matches(FECHA, { message: `fecha ${MENSAJE_FECHA}` })
  fecha?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  grupoId?: number;

  @ApiPropertyOptional({ minimum: 1, description: 'Ignorado para DOCENTE' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  docenteId?: number;
}

export class EstudiantesGrupoDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  materiaId?: number;

  @ApiPropertyOptional({ example: '2026-08-01' })
  @IsOptional()
  @Matches(FECHA, { message: `desde ${MENSAJE_FECHA}` })
  desde?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(FECHA, { message: `hasta ${MENSAJE_FECHA}` })
  hasta?: string;

  @ApiPropertyOptional({ description: 'true: solo estudiantes en riesgo' })
  @IsOptional()
  @IsIn(['true', 'false'])
  soloRiesgo?: 'true' | 'false';
}
