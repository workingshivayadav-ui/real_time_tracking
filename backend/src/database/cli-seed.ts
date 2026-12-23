import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from './database.service';

async function main() {
  const config = new ConfigService(process.env);
  const db = new DatabaseService(config);
  await db.initialize();
  await db.seedDefaultData();
  await db.onModuleDestroy();
  console.log('Database seed complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
