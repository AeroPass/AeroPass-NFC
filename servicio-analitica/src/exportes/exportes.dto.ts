import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { ESTADOS_REGISTRO, FiltrosDto } from '../analitica/dto/filtros.dto';

export const TIPOS_EXPORTE = ['detalle', 'estudiantes'] as const;
export const FORMATOS_EXPORTE = ['csv', 'pdf'] as const;
export type TipoExporte = (typeof TIPOS_EXPORTE)[number];
export type FormatoExporte = (typeof FORMATOS_EXPORTE)[number];

export class CrearExporteDto extends FiltrosDto {
  @ApiProperty({
    enum: TIPOS_EXPORTE,
    description: 'detalle: una fila por estudiante y sesión; estudiantes: porcentajes y riesgo por estudiante y materia',
  })
  @IsIn(TIPOS_EXPORTE)
  tipo!: TipoExporte;

  @ApiProperty({ enum: FORMATOS_EXPORTE })
  @IsIn(FORMATOS_EXPORTE)
  formato!: FormatoExporte;

  @ApiPropertyOptional({ enum: ESTADOS_REGISTRO, description: 'Solo para tipo detalle' })
  @IsOptional()
  @IsIn(ESTADOS_REGISTRO)
  estado?: (typeof ESTADOS_REGISTRO)[number];
}
