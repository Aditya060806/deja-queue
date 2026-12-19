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
      CREATE TABLE IF NOT EXISTS stock (
        sku TEXT PRIMARY KEY,
        available INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS reservations (
        id TEXT PRIMARY KEY,
        operation_id TEXT NOT NULL,
        sku TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS reservation_keys (
        idempotency_key TEXT PRIMARY KEY,
        operation_id TEXT NOT NULL,
        sku TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        reservation_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  public setStock(sku: string, units: number): void {
    const stmt = this.db.prepare('INSERT OR REPLACE INTO stock (sku, available) VALUES (?, ?)');
    stmt.run(sku, units);
  }

  public getStock(sku: string): number | null {
    const row = this.db.prepare('SELECT available FROM stock WHERE sku = ?').get(sku) as { available: number } | undefined;
    return row ? row.available : null;
  }

  public createReservation(req: {
    reservationId: string;
    operationId: string;
    sku: string;
    quantity: number;
    idempotencyKey?: string;
  }): { status: 'created' | 'replayed' | 'conflict' | 'insufficient'; reservationId: string } {
    const receivedAt = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (req.idempotencyKey) {
        const existingKey = this.db.prepare(
          'SELECT operation_id, sku, quantity, reservation_id FROM reservation_keys WHERE idempotency_key = ?'
        ).get(req.idempotencyKey) as { operation_id: string; sku: string; quantity: number; reservation_id: string } | undefined;

        if (existingKey) {
          if (existingKey.operation_id === req.operationId && existingKey.sku === req.sku && existingKey.quantity === req.quantity) {
            this.db.exec('COMMIT');
            return { status: 'replayed', reservationId: existingKey.reservation_id };
          } else {
            this.db.exec('COMMIT');
            return { status: 'conflict', reservationId: existingKey.reservation_id };
          }
        }
      }

      const stock = this.db.prepare('SELECT available FROM stock WHERE sku = ?').get(req.sku) as { available: number } | undefined;
      if (!stock || stock.available < req.quantity) {
        this.db.exec('COMMIT');
        return { status: 'insufficient', reservationId: req.reservationId };
      }

      const resStmt = this.db.prepare(
        'INSERT INTO reservations (id, operation_id, sku, quantity, created_at) VALUES (?, ?, ?, ?, ?)'
      );
      resStmt.run(req.reservationId, req.operationId, req.sku, req.quantity, receivedAt);

      if (req.idempotencyKey) {
        const keyStmt = this.db.prepare(
          'INSERT INTO reservation_keys (idempotency_key, operation_id, sku, quantity, reservation_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        keyStmt.run(req.idempotencyKey, req.operationId, req.sku, req.quantity, req.reservationId, receivedAt);
      }

      const stockStmt = this.db.prepare('UPDATE stock SET available = available - ? WHERE sku = ?');
      stockStmt.run(req.quantity, req.sku);

      this.db.exec('COMMIT');
      return { status: 'created', reservationId: req.reservationId };
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }

  public getReservations(): Array<{ id: string; operation_id: string; sku: string; quantity: number; created_at: string }> {
    const stmt = this.db.prepare('SELECT * FROM reservations ORDER BY rowid');
    return stmt.all() as any;
  }

  public getReservationCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) as count FROM reservations').get() as { count: number };
    return row.count;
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
