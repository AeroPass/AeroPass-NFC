/** Ayudas pequeñas para consultas SQL crudas con mysql2. */

/** mysql2 devuelve COUNT/SUM como texto o null: siempre se normaliza a número. */
export function numero(valor: unknown): number {
  if (valor === null || valor === undefined || valor === '') return 0;
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

export function numeroONulo(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

export function enLotes<T>(elementos: readonly T[], tamano: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < elementos.length; i += tamano) {
    lotes.push(elementos.slice(i, i + tamano));
  }
  return lotes;
}

/** '(?, ?, ?)' repetido para inserciones de varias filas. */
export function filasMarcadores(filas: number, columnas: number): string {
  const fila = `(${Array.from({ length: columnas }, () => '?').join(', ')})`;
  return Array.from({ length: filas }, () => fila).join(', ');
}

/** Acumulador de condiciones WHERE con sus parámetros en el mismo orden. */
export class Condiciones {
  private readonly partes: string[] = [];
  readonly parametros: unknown[] = [];

  agregar(condicion: string, ...parametros: unknown[]): this {
    this.partes.push(condicion);
    this.parametros.push(...parametros);
    return this;
  }

  agregarSi(valor: unknown, condicion: string, ...parametros: unknown[]): this {
    if (valor !== undefined && valor !== null && valor !== '') {
      this.agregar(condicion, ...parametros);
    }
    return this;
  }

  sql(): string {
    return this.partes.length ? this.partes.join(' AND ') : '1 = 1';
  }
}
