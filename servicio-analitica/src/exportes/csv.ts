/**
 * Celda CSV segura: comillas escapadas y neutralización de fórmulas
 * (=, +, -, @, tabulador o retorno al inicio) para que Excel no las ejecute.
 */
export function celdaCsv(valor: unknown): string {
  if (valor === null || valor === undefined) return '""';
  let texto = String(valor);
  if (/^[=+\-@\t\r]/.test(texto) && !/^-?\d+(\.\d+)?$/.test(texto)) texto = `'${texto}`;
  return `"${texto.replace(/"/g, '""')}"`;
}

export function filaCsv(valores: unknown[]): string {
  return valores.map(celdaCsv).join(',');
}

/** BOM UTF-8: Excel abre bien tildes y eñes. */
export const BOM_UTF8 = '﻿';
