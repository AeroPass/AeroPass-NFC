import { createWriteStream, type WriteStream } from 'node:fs';
import { once } from 'node:events';
import PDFDocument from 'pdfkit';
import type { ColumnaExporte } from './columnas';
import { BOM_UTF8, filaCsv } from './csv';

type Fila = Record<string, unknown>;

export interface EscritorExporte {
  escribir(filas: Fila[]): Promise<void>;
  cerrar(): Promise<void>;
}

async function escribirConPresion(flujo: WriteStream, texto: string): Promise<void> {
  if (!flujo.write(texto)) await once(flujo, 'drain');
}

async function finalizar(flujo: WriteStream): Promise<void> {
  flujo.end();
  await once(flujo, 'finish');
}

export function escritorCsv(ruta: string, columnas: ColumnaExporte[]): EscritorExporte {
  const flujo = createWriteStream(ruta, { encoding: 'utf8' });
  let encabezado = false;
  return {
    async escribir(filas) {
      if (!encabezado) {
        await escribirConPresion(flujo, `${BOM_UTF8}${filaCsv(columnas.map((c) => c.titulo))}\n`);
        encabezado = true;
      }
      if (!filas.length) return;
      const bloque = filas.map((f) => filaCsv(columnas.map((c) => c.valor(f)))).join('\n');
      await escribirConPresion(flujo, `${bloque}\n`);
    },
    async cerrar() {
      if (!encabezado) await this.escribir([]);
      await finalizar(flujo);
    },
  };
}

/** Tabla PDF horizontal con encabezado repetido en cada página. */
export function escritorPdf(ruta: string, titulo: string, subtitulo: string, columnas: ColumnaExporte[]): EscritorExporte {
  const documento = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
  const flujo = createWriteStream(ruta);
  documento.pipe(flujo);

  const izquierda = documento.page.margins.left;
  const anchoUtil = documento.page.width - documento.page.margins.left - documento.page.margins.right;
  const fijos = columnas.reduce((s, c) => s + c.ancho, 0);
  const flexibles = columnas.filter((c) => c.ancho === 0).length || 1;
  const anchos = columnas.map((c) => (c.ancho === 0 ? Math.max(40, (anchoUtil - fijos) / flexibles) : c.ancho));
  const escala = Math.min(1, anchoUtil / anchos.reduce((s, a) => s + a, 0));
  const anchosFinales = anchos.map((a) => a * escala);
  const altoFila = 13;
  const limiteInferior = documento.page.height - documento.page.margins.bottom - altoFila;
  let y = 0;
  let numeroFila = 0;

  const fila = (valores: string[], negrita: boolean) => {
    documento.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(7);
    let x = izquierda;
    valores.forEach((valor, i) => {
      documento.text(valor, x + 2, y + 3, { width: anchosFinales[i] - 4, height: altoFila, ellipsis: true, lineBreak: false });
      x += anchosFinales[i];
    });
    y += altoFila;
  };

  const encabezado = () => {
    y = documento.page.margins.top;
    documento.font('Helvetica-Bold').fontSize(13).text(titulo, izquierda, y);
    documento.font('Helvetica').fontSize(8).fillColor('#555555').text(subtitulo, izquierda, y + 17);
    documento.fillColor('#000000');
    y += 34;
    documento.rect(izquierda, y, anchoUtil, altoFila).fill('#E8EEF5');
    documento.fillColor('#000000');
    fila(columnas.map((c) => c.titulo), true);
  };

  encabezado();

  return {
    async escribir(filas) {
      for (const f of filas) {
        if (y > limiteInferior) {
          documento.addPage();
          encabezado();
        }
        if (numeroFila % 2 === 1) {
          documento.rect(izquierda, y, anchoUtil, altoFila).fill('#F6F8FA');
          documento.fillColor('#000000');
        }
        fila(columnas.map((c) => (c.valor(f) === null || c.valor(f) === undefined ? '' : String(c.valor(f)))), false);
        numeroFila += 1;
      }
      // Cede el ciclo de eventos entre lotes para no bloquear la API.
      await new Promise((resolver) => setImmediate(resolver));
    },
    async cerrar() {
      documento.end();
      await once(flujo, 'finish');
    },
  };
}
