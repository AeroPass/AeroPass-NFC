import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Permisos, Roles, UsuarioActual } from '../auth/decoradores';
import { Permiso, Rol, type UsuarioAutenticado } from '../auth/usuario-autenticado';
import { AnaliticaService } from './analitica.service';
import {
  EstudiantesGrupoDto,
  FiltrosDto,
  KpisDto,
  PaginacionFiltrosDto,
  RegistrosDto,
  SesionesDto,
} from './dto/filtros.dto';

@ApiTags('Analítica de asistencia')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Token ausente, inválido o expirado' })
@ApiForbiddenResponse({ description: 'Rol, permiso o alcance insuficiente' })
@Roles(Rol.ADMIN, Rol.ADMINISTRATIVO, Rol.DOCENTE)
@Permisos(Permiso.ASISTENCIAS_LEER)
@Controller('analitica')
export class AnaliticaController {
  constructor(private readonly analitica: AnaliticaService) {}

  @Get('kpis')
  @ApiOperation({
    summary: 'Indicadores de asistencia con desglose opcional',
    description:
      'Solo sesiones cerradas. Sin fechas, periodo ni grupo usa los últimos ANALITICA_DIAS_CONSULTA días. ' +
      'Un DOCENTE solo ve sus grupos.',
  })
  kpis(@Query() filtros: KpisDto, @UsuarioActual() usuario: UsuarioAutenticado) {
    return this.analitica.kpis(filtros, usuario);
  }

  @Get('sesiones/hoy')
  @ApiOperation({ summary: 'Sesiones de hoy con presentes, tardes y pendientes' })
  sesionesDeHoy(@Query() dto: SesionesDto, @UsuarioActual() usuario: UsuarioAutenticado) {
    return this.analitica.sesionesDelDia({ ...dto, fecha: undefined }, usuario);
  }

  @Get('sesiones')
  @ApiOperation({ summary: 'Sesiones programadas de un día (por defecto hoy)' })
  sesiones(@Query() dto: SesionesDto, @UsuarioActual() usuario: UsuarioAutenticado) {
    return this.analitica.sesionesDelDia(dto, usuario);
  }

  @Get('sesiones/:horarioId/:fecha')
  @ApiOperation({ summary: 'Lista de la sesión: estado de cada estudiante esperado' })
  detalleSesion(
    @Param('horarioId', ParseIntPipe) horarioId: number,
    @Param('fecha') fecha: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ) {
    return this.analitica.detalleSesion(horarioId, fecha, usuario);
  }

  @Get('grupos/:grupoId/resumen')
  @ApiOperation({ summary: 'Indicadores del grupo con desglose por materia' })
  resumenGrupo(
    @Param('grupoId', ParseIntPipe) grupoId: number,
    @Query() filtros: FiltrosDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ) {
    return this.analitica.resumenGrupo(grupoId, filtros, usuario);
  }

  @Get('grupos/:grupoId/estudiantes')
  @ApiOperation({ summary: 'Porcentajes, racha de ausencias y riesgo por estudiante y materia' })
  estudiantesDeGrupo(
    @Param('grupoId', ParseIntPipe) grupoId: number,
    @Query() dto: EstudiantesGrupoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ) {
    return this.analitica.estudiantesDeGrupo(grupoId, dto, usuario);
  }

  @Get('estudiantes/:estudianteId/historial')
  @ApiOperation({ summary: 'Historial por sesión y resumen por materia de un estudiante' })
  historial(
    @Param('estudianteId', ParseIntPipe) estudianteId: number,
    @Query() filtros: PaginacionFiltrosDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ) {
    return this.analitica.historialEstudiante(estudianteId, filtros, usuario);
  }

  @Get('alertas/riesgo')
  @ApiOperation({
    summary: 'Estudiantes sobre el umbral de fallas o con racha de ausencias',
    description: 'Por defecto evalúa los periodos académicos en curso completos.',
  })
  alertas(@Query() filtros: PaginacionFiltrosDto, @UsuarioActual() usuario: UsuarioAutenticado) {
    return this.analitica.alertasRiesgo(filtros, usuario);
  }

  @Get('registros')
  @ApiOperation({
    summary: 'Listado detallado por estudiante y sesión (incluye AUSENTE)',
    description: 'Incluye sesiones abiertas del día; excluye las sesiones de festivos o clases canceladas.',
  })
  registros(@Query() filtros: RegistrosDto, @UsuarioActual() usuario: UsuarioAutenticado) {
    return this.analitica.registros(filtros, usuario);
  }
}
