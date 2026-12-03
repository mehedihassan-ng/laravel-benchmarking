import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BenchController } from './bench.controller';
import { Author, Chirp } from './entities';

@Controller()
class HealthController {
  @Get('up')
  up() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/bench',
      entities: [Author, Chirp],
      synchronize: false,
      logging: false,
      extra: { max: parseInt(process.env.DB_MAX_CONNECTIONS ?? '20', 10) },
    }),
    TypeOrmModule.forFeature([Chirp]),
  ],
  controllers: [HealthController, BenchController],
})
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    logger: ['error', 'warn'],
  });
  await app.listen(parseInt(process.env.PORT ?? '8000', 10), '0.0.0.0');
}

bootstrap();
