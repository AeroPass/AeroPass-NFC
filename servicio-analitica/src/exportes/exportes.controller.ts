import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { createReadStream } from 'node:fs';
import type { Response } from 'express';
import { Permisos, Roles, UsuarioActual } from '../auth/decoradores';
import { Permiso, Rol, type UsuarioAutenticado } from '../auth/usuario-autenticado';
import { CrearExporteDto } from './exportes.dto';
import { ExportesService } from './exportes.service';

@ApiTags('Exportaciones')
@ApiBearerAuth()
@Roles(Rol.ADMIN, Rol.ADMINISTRATIVO, Rol.DOCENTE)
@Permisos(Permiso.ASISTENCIAS_LEER, Permiso.REPORTES_EXPORTAR)
@Controller('analitica/exportes')
export class ExportesController {
  constructor(private readonly exportes: ExportesService) {}

  @Post()
  @ApiOperation({
    summary: 'Solicitar una exportación CSV o PDF',
    description: 'Responde de inmediato con el id; el archivo se genera en segundo plano. Consulte su estado con GET.',
  })
  crear(@Body() dto: CrearExporteDto, @UsuarioActual() usuario: UsuarioAutenticado) {
    return this.exportes.crear(dto, usuario);
  }

  @Get()
  @ApiOperation({ summary: 'Mis últimas 50 exportaciones' })
  listar(@UsuarioActual() usuario: UsuarioAutenticado) {
    return this.exportes.listar(usuario);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Estado de una exportación' })
  obtener(@Param('id', new ParseUUIDPipe()) id: string, @UsuarioActual() usuario: UsuarioAutenticado) {
    return this.exportes.obtener(id, usuario);
  }

  @Get(':id/descarga')
  @ApiProduces('text/csv', 'application/pdf')
  @ApiOperation({ summary: 'Descargar el archivo de una exportación lista' })
  async descargar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    const archivo = await this.exportes.archivoParaDescarga(id, usuario);
    respuesta.setHeader('Content-Type', archivo.tipoContenido);
    respuesta.setHeader('Content-Disposition', `attachment; filename="${archivo.nombre}"`);
    return new StreamableFile(createReadStream(archivo.ruta));
  }
}
