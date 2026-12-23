import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from './database.service';

async function main() {
  const config = new ConfigService(process.env);
  const db = new DatabaseService(config);
  await db.initialize();
  await db.onModuleDestroy();
  console.log('Migrations & seed verification complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

