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
      CREATE TABLE IF NOT EXISTS idempotency_keys (
        idempotency_key TEXT PRIMARY KEY,
        operation_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        invoice_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS receiver_requests (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        received_at TEXT NOT NULL,
        idempotency_key TEXT,
        operation_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS barrier_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event TEXT NOT NULL,
        timestamp TEXT NOT NULL
      );
    `);
  }

  public createInvoice(req: {
    invoiceId: string;
    operationId: string;
    amount: number;
    idempotencyKey?: string;
  }): { status: 'created' | 'replayed' | 'conflict'; invoiceId: string } {
    const receivedAt = new Date().toISOString();

    if (!req.idempotencyKey) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const stmt = this.db.prepare(
          'INSERT INTO invoices (id, operation_id, amount, created_at) VALUES (?, ?, ?, ?)'
        );
        stmt.run(req.invoiceId, req.operationId, req.amount, receivedAt);
        const reqStmt = this.db.prepare(
          'INSERT INTO receiver_requests (received_at, idempotency_key, operation_id, amount, status) VALUES (?, ?, ?, ?, ?)'
        );
        reqStmt.run(receivedAt, null, req.operationId, req.amount, 'created');
        this.db.exec('COMMIT');
        return { status: 'created', invoiceId: req.invoiceId };
      } catch (err) {
        try { this.db.exec('ROLLBACK'); } catch {}
        throw err;
      }
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existingKey = this.db.prepare(
        'SELECT operation_id, amount, invoice_id FROM idempotency_keys WHERE idempotency_key = ?'
      ).get(req.idempotencyKey) as { operation_id: string; amount: number; invoice_id: string } | undefined;

      if (existingKey) {
        if (existingKey.operation_id === req.operationId && existingKey.amount === req.amount) {
          const reqStmt = this.db.prepare(
            'INSERT INTO receiver_requests (received_at, idempotency_key, operation_id, amount, status) VALUES (?, ?, ?, ?, ?)'
          );
          reqStmt.run(receivedAt, req.idempotencyKey, req.operationId, req.amount, 'replayed');
          this.db.exec('COMMIT');
          return { status: 'replayed', invoiceId: existingKey.invoice_id };
        } else {
          const reqStmt = this.db.prepare(
            'INSERT INTO receiver_requests (received_at, idempotency_key, operation_id, amount, status) VALUES (?, ?, ?, ?, ?)'
          );
          reqStmt.run(receivedAt, req.idempotencyKey, req.operationId, req.amount, 'conflict');
          this.db.exec('COMMIT');
          return { status: 'conflict', invoiceId: existingKey.invoice_id };
        }
      }

      // Insert invoice and key
      const invStmt = this.db.prepare(
        'INSERT INTO invoices (id, operation_id, amount, created_at) VALUES (?, ?, ?, ?)'
      );
      invStmt.run(req.invoiceId, req.operationId, req.amount, receivedAt);

      const keyStmt = this.db.prepare(
        'INSERT INTO idempotency_keys (idempotency_key, operation_id, amount, invoice_id, created_at) VALUES (?, ?, ?, ?, ?)'
      );
      keyStmt.run(req.idempotencyKey, req.operationId, req.amount, req.invoiceId, receivedAt);

      const reqStmt = this.db.prepare(
        'INSERT INTO receiver_requests (received_at, idempotency_key, operation_id, amount, status) VALUES (?, ?, ?, ?, ?)'
      );
      reqStmt.run(receivedAt, req.idempotencyKey, req.operationId, req.amount, 'created');

      this.db.exec('COMMIT');
      return { status: 'created', invoiceId: req.invoiceId };
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }

  public getRequests(): Array<{
    seq: number;
    received_at: string;
    idempotency_key: string | null;
    operation_id: string;
    amount: number;
    status: string;
  }> {
    const stmt = this.db.prepare('SELECT * FROM receiver_requests');
    return stmt.all() as any;
  }

  public recordBarrier(event: string) {
    const stmt = this.db.prepare('INSERT INTO barrier_log (event, timestamp) VALUES (?, ?)');
    stmt.run(event, new Date().toISOString());
  }

  public getBarriers(): Array<{ id: number; event: string; timestamp: string }> {
    const stmt = this.db.prepare('SELECT * FROM barrier_log');
    return stmt.all() as any;
  }

  public getInvoices() {
    const stmt = this.db.prepare('SELECT * FROM invoices');
    return stmt.all() as Array<{ id: string; operation_id: string; amount: number; created_at: string }>;
  }

  public getInvoiceCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) as count FROM invoices').get() as { count: number };
    return row.count;
  }

  public commitInvoice(id: string, operationId: string, amount: number): boolean {
    try {
      const result = this.createInvoice({
        invoiceId: id,
        operationId,
        amount,
      });
      return result.status === 'created' || result.status === 'replayed';
    } catch {
      return false;
    }
  }

  public close() {
    this.db.close();
  }
}
