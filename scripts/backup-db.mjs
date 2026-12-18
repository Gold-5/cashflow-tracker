import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = path.resolve(process.env.DB_PATH || 'data/cashflow.sqlite');
if (!fs.existsSync(dbPath)) {
  console.error(`База данных не найдена: ${dbPath}`);
  process.exit(1);
}

const backupDir = path.resolve(process.env.BACKUP_DIR || path.join(path.dirname(dbPath), 'backups'));
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[-:.]/g, '').replace('T', '-');
const target = path.join(backupDir, `cashflow-${stamp}.sqlite`);
const sqlTarget = target.replace(/\\/g, '/').replace(/'/g, "''");

const db = new DatabaseSync(dbPath);
try {
  db.exec('PRAGMA busy_timeout = 5000;');
  // VACUUM INTO создаёт согласованную копию даже при включённом WAL и открытом основном файле.
  db.exec(`VACUUM INTO '${sqlTarget}'`);
} finally {
  db.close();
}

const keepDays = Number(process.env.BACKUP_KEEP_DAYS || 0);
let removed = 0;
if (Number.isFinite(keepDays) && keepDays > 0) {
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  for (const name of fs.readdirSync(backupDir)) {
    if (name === path.basename(target) || !/^cashflow-\d{8}-\d+Z\.sqlite$/.test(name)) continue;
    const filePath = path.join(backupDir, name);
    if (fs.statSync(filePath).mtimeMs < cutoff) {
      fs.rmSync(filePath, { force: true });
      removed += 1;
    }
  }
}

const sizeKb = Math.max(1, Math.round(fs.statSync(target).size / 1024));
console.log(`Резервная копия создана: ${target} (${sizeKb} КБ)`);
if (keepDays > 0) console.log(`Удалено старых копий (старше ${keepDays} дн.): ${removed}`);
