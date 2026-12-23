/**
 * Simulated Multi-Driver Load Test (Bonus Requirement)
 * Simulates concurrent GPS updates across drivers and prints throughput & latency percentiles.
 *
 * Usage:
 *   npx ts-node scripts/load-test.ts
 */

const BASE_URL = process.env.LOAD_TEST_URL || 'http://localhost:4000/api/v1';
const ROUNDS = Number(process.env.LOAD_TEST_ROUNDS || 10);

interface LoginResponse {
  accessToken: string;
}

async function login(email: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Chauffeur@2026' }),
  });
  if (!res.ok) {
    throw new Error(`Login failed for ${email}: ${res.status}`);
  }
  const data = (await res.json()) as LoginResponse;
  return data.accessToken;
}

async function main() {
  console.log(`Starting GPS load test against ${BASE_URL} (${ROUNDS} rounds)...`);

  const drivers = [
    { id: 'DRIVER-001', email: 'driver1@luxdrive.io', bookingId: 'BOOKING-001', lat: 51.5074, lng: -0.1278 },
    { id: 'DRIVER-002', email: 'driver2@luxdrive.io', bookingId: 'BOOKING-002', lat: 51.5155, lng: -0.1419 },
    { id: 'DRIVER-003', email: 'driver3@luxdrive.io', bookingId: 'BOOKING-003', lat: 51.5054, lng: -0.0235 },
  ];

  const tokens = await Promise.all(drivers.map((d) => login(d.email)));
  const latencies: number[] = [];
  let succeeded = 0;
  let failed = 0;
  const startedAt = performance.now();

  for (let round = 0; round < ROUNDS; round++) {
    await Promise.all(
      drivers.map(async (driver, idx) => {
        const t0 = performance.now();
        const res = await fetch(`${BASE_URL}/drivers/location`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokens[idx]}`,
          },
          body: JSON.stringify({
            driverId: driver.id,
            bookingId: driver.bookingId,
            latitude: Number((driver.lat + round * 0.0004).toFixed(6)),
            longitude: Number((driver.lng - round * 0.0005).toFixed(6)),
            accuracy: 6,
            heading: 240,
            speed: 11.8,
            recordedAt: new Date(Date.now() + round * 1000).toISOString(),
          }),
        });
        const elapsed = performance.now() - t0;
        latencies.push(elapsed);
        if (res.ok) succeeded++;
        else failed++;
      }),
    );
  }

  const totalMs = performance.now() - startedAt;
  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
  const max = latencies[latencies.length - 1] ?? 0;

  console.log('\n=== Load Test Summary ===');
  console.log(`Total requests: ${succeeded + failed} (OK: ${succeeded}, Failed: ${failed})`);
  console.log(`Total duration: ${totalMs.toFixed(1)} ms`);
  console.log(`Throughput: ${((succeeded + failed) / (totalMs / 1000)).toFixed(1)} req/s`);
  console.log(`Latency p50: ${p50.toFixed(1)} ms | p95: ${p95.toFixed(1)} ms | max: ${max.toFixed(1)} ms`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

