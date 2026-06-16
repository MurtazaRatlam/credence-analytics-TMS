import fs from 'fs';
import path from 'path';
import { pool } from '../src/config/database';

async function migrate() {
  const schemaPath = path.join(__dirname, '../database/schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf-8');

  console.log('Running migrations...');
  await pool.query(sql);
  console.log('Done.');
  await pool.end();
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
