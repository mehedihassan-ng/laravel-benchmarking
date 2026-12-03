import { Controller, Get, NotFoundException, Param, ParseIntPipe, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Chirp } from './entities';

const PER_PAGE = 50;

/** Benchmark endpoints. Every framework in this repo exposes the same four. */
@Controller('api/v1')
export class BenchController {
  constructor(@InjectRepository(Chirp) private readonly chirps: Repository<Chirp>) {}

  /** GET /api/v1/ping — smallest possible JSON response. */
  @Get('ping')
  ping() {
    return { message: 'pong' };
  }

  /** GET /api/v1/json — serialize 50 in-memory objects (no database). */
  @Get('json')
  json() {
    const items = [];
    for (let i = 1; i <= 50; i++) {
      items.push({
        id: i,
        name: `User ${i}`,
        email: `user${i}@example.com`,
        active: i % 2 === 0,
        score: i * 1.5,
        tags: ['alpha', 'beta', 'gamma'],
      });
    }
    return items;
  }

  /** GET /api/v1/chirps?page=N — 50 per page, author eager-loaded, newest first. */
  @Get('chirps')
  async index(@Query('page') pageParam?: string) {
    const page = Math.max(1, parseInt(pageParam ?? '1', 10) || 1);
    // Same two queries Laravel's paginate() runs: a count, then the page.
    const [data, total] = await this.chirps.findAndCount({
      relations: { author: true },
      order: { id: 'DESC' },
      skip: (page - 1) * PER_PAGE,
      take: PER_PAGE,
    });
    const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));
    const from = data.length ? (page - 1) * PER_PAGE + 1 : null;
    return {
      current_page: page,
      data,
      from,
      last_page: lastPage,
      per_page: PER_PAGE,
      to: from === null ? null : from + data.length - 1,
      total,
      next_page_url: page < lastPage ? `/api/v1/chirps?page=${page + 1}` : null,
      prev_page_url: page > 1 ? `/api/v1/chirps?page=${page - 1}` : null,
    };
  }

  /** GET /api/v1/chirps/:id — one row with its author, or 404. */
  @Get('chirps/:id')
  async show(@Param('id', ParseIntPipe) id: number) {
    const chirp = await this.chirps.findOne({ where: { id }, relations: { author: true } });
    if (!chirp) throw new NotFoundException();
    return chirp;
  }

}
