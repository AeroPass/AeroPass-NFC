import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export const ALCANCES = ['GLOBAL', 'GRUPO', 'HORARIO'] as const;
export const TIPOS_EXCEPCION = ['FESTIVO', 'RECESO', 'CLASE_CANCELADA', 'OTRO'] as const;

export class CrearExcepcionDto {
  @ApiProperty({ example: '2026-12-08', description: 'Primer día sin clases' })
  @Matches(FECHA, { message: 'fechaInicio debe tener el formato YYYY-MM-DD' })
  fechaInicio!: string;

  @ApiPropertyOptional({ example: '2026-12-08', description: 'Último día (por defecto, igual a fechaInicio)' })
  @IsOptional()
  @Matches(FECHA, { message: 'fechaFin debe tener el formato YYYY-MM-DD' })
  fechaFin?: string;

  @ApiProperty({ enum: ALCANCES, description: 'GLOBAL: toda la institución; GRUPO o HORARIO: solo ese grupo u horario' })
  @IsIn(ALCANCES)
  alcance!: (typeof ALCANCES)[number];

  @ApiPropertyOptional({ minimum: 1, description: 'Obligatorio si alcance = GRUPO' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  grupoId?: number;

  @ApiPropertyOptional({ minimum: 1, description: 'Obligatorio si alcance = HORARIO' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  horarioId?: number;

  @ApiProperty({ enum: TIPOS_EXCEPCION })
  @IsIn(TIPOS_EXCEPCION)
  tipo!: (typeof TIPOS_EXCEPCION)[number];

  @ApiProperty({ example: 'Día de la Inmaculada Concepción', maxLength: 255 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  motivo!: string;
}

export class ConsultarExcepcionesDto {
  @ApiPropertyOptional({ example: '2026-08-01' })
  @IsOptional()
  @Matches(FECHA, { message: 'desde debe tener el formato YYYY-MM-DD' })
  desde?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(FECHA, { message: 'hasta debe tener el formato YYYY-MM-DD' })
  hasta?: string;
}
