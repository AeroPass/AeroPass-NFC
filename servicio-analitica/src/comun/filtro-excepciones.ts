import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

/**
 * Igual que en el núcleo: deja pasar las HttpException, traduce errores de
 * MySQL conocidos y nunca filtra detalles internos al cliente.
 */
@Catch()
export class FiltroExcepciones implements ExceptionFilter {
  private readonly logger = new Logger(FiltroExcepciones.name);

  catch(excepcion: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const respuesta = ctx.getResponse<Response>();
    const solicitud = ctx.getRequest<{ method?: string; url?: string }>();

    if (respuesta.headersSent) return;

    if (excepcion instanceof HttpException) {
      const estado = excepcion.getStatus();
      const cuerpo = excepcion.getResponse();
      return respuesta
        .status(estado)
        .json(typeof cuerpo === 'string' ? { statusCode: estado, message: cuerpo } : cuerpo);
    }

    const codigo = (excepcion as { code?: string } | null)?.code;
    if (codigo === 'ECONNREFUSED' || codigo === 'PROTOCOL_CONNECTION_LOST' || codigo === 'ETIMEDOUT') {
      return respuesta.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        message: 'No hay conexión con la base de datos.',
      });
    }
    if (codigo === 'ER_DUP_ENTRY') {
      return respuesta.status(HttpStatus.CONFLICT).json({
        statusCode: HttpStatus.CONFLICT,
        message: 'El registro ya existe.',
      });
    }

    this.logger.error(
      `Error no controlado en ${solicitud.method} ${solicitud.url}`,
      excepcion instanceof Error ? excepcion.stack : String(excepcion),
    );
    return respuesta.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Error interno del servidor.',
    });
  }
}
