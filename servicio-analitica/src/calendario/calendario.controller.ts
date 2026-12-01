import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permisos, Roles, UsuarioActual } from '../auth/decoradores';
import { Permiso, Rol, type UsuarioAutenticado } from '../auth/usuario-autenticado';
import { ConsultarExcepcionesDto, CrearExcepcionDto } from './calendario.dto';
import { CalendarioService } from './calendario.service';

@ApiTags('Calendario académico')
@ApiBearerAuth()
@Controller('analitica/calendario')
export class CalendarioController {
  constructor(private readonly calendario: CalendarioService) {}

  @Get()
  @Roles(Rol.ADMIN, Rol.ADMINISTRATIVO, Rol.DOCENTE)
  @Permisos(Permiso.ASISTENCIAS_LEER)
  @ApiOperation({ summary: 'Festivos, recesos y clases canceladas registrados' })
  listar(@Query() dto: ConsultarExcepcionesDto) {
    return this.calendario.listar(dto);
  }

  @Post()
  @Roles(Rol.ADMIN, Rol.ADMINISTRATIVO)
  @Permisos(Permiso.ANALITICA_CALENDARIO)
  @ApiOperation({
    summary: 'Registrar un día o rango sin clases',
    description: 'Las sesiones afectadas que ya cerraron se recalculan al instante: sus AUSENTE desaparecen.',
  })
  crear(@Body() dto: CrearExcepcionDto, @UsuarioActual() usuario: UsuarioAutenticado) {
    return this.calendario.crear(dto, usuario);
  }

  @Delete(':id')
  @Roles(Rol.ADMIN, Rol.ADMINISTRATIVO)
  @Permisos(Permiso.ANALITICA_CALENDARIO)
  @ApiOperation({ summary: 'Eliminar una excepción y recalcular las sesiones afectadas' })
  eliminar(@Param('id', ParseIntPipe) id: number) {
    return this.calendario.eliminar(id);
  }
}
