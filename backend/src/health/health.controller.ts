import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CacheService } from '../cache/cache.module';
import { DatabaseService } from '../database/database.service';
import { DispatchGateway } from '../realtime/dispatch.gateway';

@ApiTags('Health')
@Controller('api/v1/health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly cache: CacheService,
    private readonly gateway: DispatchGateway,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Service health, database mode, cache backend, and Socket.IO metrics' })
  async check() {
    await this.db.query('SELECT 1');
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      database: {
        engine: 'postgresql',
        mode: this.db.getMode(),
      },
      cache: {
        backend: this.cache.getBackendType(),
      },
      websocket: this.gateway.getConnectedMetrics(),
    };
  }
}

