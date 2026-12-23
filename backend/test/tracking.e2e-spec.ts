import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { io as ioClient, Socket } from 'socket.io-client';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { GlobalHttpExceptionFilter } from '../src/common/filters/http-exception.filter';

describe('Real-Time Driver GPS Tracking E2E (All 7 Assignment Scenarios)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let dispatcherToken: string;
  let driver1Token: string;
  let driver2Token: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.USE_EMBEDDED_PG = 'true';
    process.env.PGLITE_DATA_DIR = 'memory://';
    process.env.JWT_SECRET = 'test-secret-for-e2e';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new GlobalHttpExceptionFilter());

    await app.listen(0);
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Authenticate Dispatcher, Driver 1, and Driver 2
    const dispRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'dispatch@luxdrive.io', password: 'Chauffeur@2026' })
      .expect(200);
    dispatcherToken = dispRes.body.accessToken;

    const d1Res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'driver1@luxdrive.io', password: 'Chauffeur@2026' })
      .expect(200);
    driver1Token = d1Res.body.accessToken;

    const d2Res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'driver2@luxdrive.io', password: 'Chauffeur@2026' })
      .expect(200);
    driver2Token = d2Res.body.accessToken;
  }, 30_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('Scenario 5a: Rejects unauthenticated REST & Socket.IO connections and invalid/spoofed updates', async () => {
    // Missing token -> 401
    await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .send({
        driverId: 'DRIVER-001',
        latitude: 51.5074,
        longitude: -0.1278,
        recordedAt: new Date().toISOString(),
      })
      .expect(401);

    // Invalid latitude (> 90) -> 400
    await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        driverId: 'DRIVER-001',
        bookingId: 'BOOKING-001',
        latitude: 120.5,
        longitude: -0.1278,
        recordedAt: new Date().toISOString(),
      })
      .expect(400);

    // Driver 1 spoofing Driver 2 -> 403
    await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        driverId: 'DRIVER-002',
        bookingId: 'BOOKING-002',
        latitude: 51.5074,
        longitude: -0.1278,
        recordedAt: new Date().toISOString(),
      })
      .expect(403);

    // Booking mismatch -> 403
    await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        driverId: 'DRIVER-001',
        bookingId: 'BOOKING-002',
        latitude: 51.5074,
        longitude: -0.1278,
        recordedAt: new Date().toISOString(),
      })
      .expect(403);

    // Unauthorized Socket.IO connection gets rejected/disconnected
    const unauthSocket = ioClient(baseUrl, {
      auth: { token: 'invalid.jwt.token' },
      transports: ['websocket'],
      reconnection: false,
    });

    await new Promise<void>((resolve) => {
      unauthSocket.on('auth:error', () => {
        unauthSocket.close();
        resolve();
      });
      unauthSocket.on('disconnect', () => {
        unauthSocket.close();
        resolve();
      });
    });
  });

  it('Scenarios 1, 2 & 3: Real-time Socket.IO broadcast & independent multi-driver tracking', async () => {
    const socket: Socket = ioClient(baseUrl, {
      auth: { token: dispatcherToken },
      transports: ['websocket'],
      reconnection: false,
    });

    await new Promise<void>((resolve, reject) => {
      socket.on('connection:authenticated', () => resolve());
      socket.on('connect_error', reject);
    });

    const receivedUpdates: Array<{ driverId: string; latitude: number; longitude: number }> = [];
    socket.on('driver:location_updated', (payload) => {
      receivedUpdates.push(payload);
    });

    const t1 = new Date().toISOString();
    const t2 = new Date(Date.now() + 500).toISOString();

    await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        driverId: 'DRIVER-001',
        bookingId: 'BOOKING-001',
        latitude: 51.5081,
        longitude: -0.1312,
        accuracy: 7,
        heading: 250,
        speed: 13.4,
        recordedAt: t1,
      })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver2Token}`)
      .send({
        driverId: 'DRIVER-002',
        bookingId: 'BOOKING-002',
        latitude: 51.5142,
        longitude: -0.1195,
        accuracy: 6,
        heading: 95,
        speed: 10.2,
        recordedAt: t2,
      })
      .expect(200);

    // Wait briefly for WebSocket delivery
    await new Promise((r) => setTimeout(r, 250));
    socket.disconnect();

    expect(receivedUpdates.some((u) => u.driverId === 'DRIVER-001' && u.latitude === 51.5081)).toBe(
      true,
    );
    expect(receivedUpdates.some((u) => u.driverId === 'DRIVER-002' && u.latitude === 51.5142)).toBe(
      true,
    );

    // Verify GET /api/v1/dispatch/live-drivers returns independent live state
    const liveRes = await request(app.getHttpServer())
      .get('/api/v1/dispatch/live-drivers')
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .expect(200);

    const d1 = liveRes.body.drivers.find((d: { driverId: string }) => d.driverId === 'DRIVER-001');
    const d2 = liveRes.body.drivers.find((d: { driverId: string }) => d.driverId === 'DRIVER-002');
    expect(d1.location.latitude).toBeCloseTo(51.5081, 4);
    expect(d2.location.latitude).toBeCloseTo(51.5142, 4);
  });

  it('Scenario 4: Handles duplicate, out-of-order, and offline batch recovery without regressing live position', async () => {
    const newerIso = new Date(Date.now() + 2000).toISOString();
    const olderIso = new Date(Date.now() - 10_000).toISOString();

    // Send newer coordinate
    const freshRes = await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        driverId: 'DRIVER-001',
        bookingId: 'BOOKING-001',
        latitude: 51.509,
        longitude: -0.135,
        recordedAt: newerIso,
      })
      .expect(200);
    expect(freshRes.body.latestUpdated).toBe(true);
    expect(freshRes.body.deduplicated).toBe(false);

    // Duplicate exact timestamp -> deduplicated
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        driverId: 'DRIVER-001',
        bookingId: 'BOOKING-001',
        latitude: 51.509,
        longitude: -0.135,
        recordedAt: newerIso,
      })
      .expect(200);
    expect(dupRes.body.deduplicated).toBe(true);

    // Out-of-order delayed fix -> stored in history, MUST NOT overwrite latest position
    const oooRes = await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        driverId: 'DRIVER-001',
        bookingId: 'BOOKING-001',
        latitude: 51.501,
        longitude: -0.11,
        recordedAt: olderIso,
      })
      .expect(200);
    expect(oooRes.body.isOutOfOrder).toBe(true);
    expect(oooRes.body.latestUpdated).toBe(false);

    const latestRes = await request(app.getHttpServer())
      .get('/api/v1/drivers/DRIVER-001/location')
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .expect(200);
    expect(latestRes.body.location.latitude).toBeCloseTo(51.509, 4);

    // Network recovery batch flush
    const batchRes = await request(app.getHttpServer())
      .post('/api/v1/drivers/location/batch')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        updates: [
          {
            driverId: 'DRIVER-001',
            bookingId: 'BOOKING-001',
            latitude: 51.5095,
            longitude: -0.138,
            recordedAt: new Date(Date.now() + 3000).toISOString(),
          },
          {
            driverId: 'DRIVER-001',
            bookingId: 'BOOKING-001',
            latitude: 51.51,
            longitude: -0.141,
            recordedAt: new Date(Date.now() + 4000).toISOString(),
          },
        ],
      })
      .expect(200);
    expect(batchRes.body.processed).toBe(2);
    expect(batchRes.body.latestUpdatedCount).toBe(2);
  });

  it('Scenarios 6 & 7: Completing booking stops tracking and historical route is retrievable', async () => {
    // Complete BOOKING-001
    const completeRes = await request(app.getHttpServer())
      .post('/api/v1/bookings/BOOKING-001/complete')
      .set('Authorization', `Bearer ${driver1Token}`)
      .expect(200)
      .catch(async () =>
        request(app.getHttpServer())
          .post('/api/v1/bookings/BOOKING-001/complete')
          .set('Authorization', `Bearer ${driver1Token}`)
          .expect(201),
      );
    expect(completeRes.body.status).toBe('COMPLETED');

    // Subsequent update for completed booking is rejected (409)
    await request(app.getHttpServer())
      .post('/api/v1/drivers/location')
      .set('Authorization', `Bearer ${driver1Token}`)
      .send({
        driverId: 'DRIVER-001',
        bookingId: 'BOOKING-001',
        latitude: 51.511,
        longitude: -0.145,
        recordedAt: new Date(Date.now() + 6000).toISOString(),
      })
      .expect(409);

    // Retrieve location history for BOOKING-001
    const histRes = await request(app.getHttpServer())
      .get('/api/v1/drivers/DRIVER-001/history?bookingId=BOOKING-001')
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .expect(200);

    expect(histRes.body.pointCount).toBeGreaterThanOrEqual(4);
    expect(histRes.body.totalDistanceMeters).toBeGreaterThan(0);
    // Verify chronological ordering
    const points = histRes.body.points;
    for (let i = 1; i < points.length; i++) {
      expect(Date.parse(points[i].recordedAt)).toBeGreaterThanOrEqual(
        Date.parse(points[i - 1].recordedAt),
      );
    }
  });
});

