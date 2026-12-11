import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { validationException } from './common/validation/validation-exception';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalFilters(new AllExceptionsFilter());
  // Invalid input is rejected before it reaches a service, and the client gets
  // one message per field instead of class-validator's raw text.
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, exceptionFactory: validationException }),
  );

  // Credentials are required so the HttpOnly refresh cookie travels between the
  // web app and the API. Origins come from configuration, never from the request.
  const origins = Array.from(
    new Set(
      [
        ...(process.env.CORS_ORIGINS ?? '').split(','),
        process.env.APP_WEB_URL ?? 'http://localhost:3000',
        process.env.APP_ADMIN_URL ?? 'http://localhost:3002',
      ]
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  );
  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    // `X-Branch-Id` selects which branch a request works in. It is only a hint:
    // the API checks it against the caller's branch access before using it.
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Branch-Id'],
  });

  if (process.env.SWAGGER_ENABLED !== 'false') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Pharmacy Stock Intelligence API')
      .setDescription(
        'Workspace API and platform administration API for Pharmacy Stock Intelligence.',
      )
      .setVersion('1.0')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'access-token',
      )
      .addCookieAuth('psi_refresh', { type: 'apiKey', in: 'cookie' }, 'workspace-refresh')
      .addCookieAuth('psi_admin_refresh', { type: 'apiKey', in: 'cookie' }, 'admin-refresh')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  await app.listen(process.env.PORT ?? 3001);
}

bootstrap().catch((error: NodeJS.ErrnoException) => {
  const port = process.env.PORT ?? 3001;
  if (error?.code === 'EADDRINUSE') {
    // The default stack trace does not say what to do about it.
    console.error(
      `Port ${port} is already in use. Stop the process listening on it, or set PORT to a free port and point NEXT_PUBLIC_API_URL at it (the web app runs on 3000 by default).`,
    );
  } else {
    console.error('The API failed to start.', error);
  }
  process.exit(1);
});
