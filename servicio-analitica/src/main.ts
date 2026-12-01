import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { FiltroExcepciones } from './comun/filtro-excepciones';
import { CONFIGURACION, type ConfiguracionAnalitica } from './config/configuracion';

async function iniciar() {
  const app = await NestFactory.create(AppModule);
  const config = app.get<ConfiguracionAnalitica>(CONFIGURACION);
  const { prefijoApi, puerto, origenesCors } = config.aplicacion;

  app.setGlobalPrefix(prefijoApi);
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.useGlobalFilters(new FiltroExcepciones());
  app.enableShutdownHooks();
  if (origenesCors.length) {
    app.enableCors({ origin: origenesCors, methods: ['GET', 'POST', 'DELETE'], allowedHeaders: ['Authorization', 'Content-Type'] });
  }

  const documento = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('AeroPass NFC · Servicio de analítica')
      .setDescription(
        'Indicadores, inasistencias calculadas, alertas y exportaciones. Usa el mismo token Bearer que emite el núcleo.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup(`${prefijoApi}/docs`, app, documento, {
    customSiteTitle: 'AeroPass NFC · Analítica',
  });

  await app.listen(puerto);
  new Logger('Arranque').log(`Servicio de analítica en http://localhost:${puerto}/${prefijoApi} (docs: /${prefijoApi}/docs)`);
}

void iniciar();
