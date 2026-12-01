import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

/**
 * Temporizadores de las tareas periódicas. Una ejecución nunca se solapa con la
 * anterior de la misma tarea en este proceso; entre réplicas lo evita GET_LOCK.
 */
@Injectable()
export class ProgramadorService implements OnModuleDestroy {
  private readonly logger = new Logger(ProgramadorService.name);
  private readonly temporizadores: NodeJS.Timeout[] = [];
  private readonly enCurso = new Set<string>();
  private detenido = false;

  cadaIntervalo(nombre: string, milisegundos: number, tarea: () => Promise<unknown>): void {
    const temporizador = setInterval(() => void this.ejecutar(nombre, tarea), milisegundos);
    temporizador.unref();
    this.temporizadores.push(temporizador);
  }

  async ejecutar(nombre: string, tarea: () => Promise<unknown>): Promise<void> {
    if (this.detenido || this.enCurso.has(nombre)) return;
    this.enCurso.add(nombre);
    try {
      await tarea();
    } catch (error) {
      this.logger.error(
        `Falló la tarea "${nombre}".`,
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.enCurso.delete(nombre);
    }
  }

  onModuleDestroy(): void {
    this.detenido = true;
    for (const temporizador of this.temporizadores) clearInterval(temporizador);
    this.temporizadores.length = 0;
  }
}
