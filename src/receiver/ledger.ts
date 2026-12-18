import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export class ReceiverLedger {
  private db: DatabaseSync;

  constructor(dbPath: string = ':memory:') {
    const dir = path.dirname(dbPath);
    if (dir && dir !== '.' && !fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath === ':memory:' ? ':memory:' : path.resolve(dbPath));
    this.init();
  }

  private init() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        operation_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS barrier_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event TEXT NOT NULL,
        timestamp TEXT NOT NULL
      );
    `);
  }

  public commitInvoice(id: string, operationId: string, amount: number): boolean {
    try {
      const stmt = this.db.prepare(
        'INSERT INTO invoices (id, operation_id, amount, created_at) VALUES (?, ?, ?, ?)'
      );
      stmt.run(id, operationId, amount, new Date().toISOString());
      return true;
    } catch {
      return false;
    }
  }

  public recordBarrier(event: string) {
    const stmt = this.db.prepare('INSERT INTO barrier_log (event, timestamp) VALUES (?, ?)');
    stmt.run(event, new Date().toISOString());
  }

  public getInvoices() {
    const stmt = this.db.prepare('SELECT * FROM invoices');
    return stmt.all() as Array<{ id: string; operation_id: string; amount: number; created_at: string }>;
  }

  public getInvoiceCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) as count FROM invoices').get() as { count: number };
    return row.count;
  }

  public close() {
    this.db.close();
  }
}
