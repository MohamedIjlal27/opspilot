import { createDb, Db } from '../rag/db';
import { migrateOps } from '../rag/schema';
import { AuditService } from './audit.service';

let db: Db;
let audit: AuditService;
beforeEach(async () => {
  db = await createDb('');
  await migrateOps(db);
  audit = new AuditService(db);
}, 30000);
afterEach(() => db.close());

const e = (event: string, details = {}) => ({ actor: 'sam', role: 'supervisor', event, details });

describe('audit log', () => {
  it('chains entries and verifies', async () => {
    await audit.append(e('a', { z: 1, a: { y: 2, b: 3 } })); // key order must not matter after a jsonb round trip
    await audit.append(e('b'));
    expect(await audit.verify()).toEqual({ ok: true, checked: 2 });
  });

  it('rejects UPDATE and DELETE at the database', async () => {
    await audit.append(e('a'));
    await expect(db.query("UPDATE audit_log SET event='x'")).rejects.toThrow(/append-only/);
    await expect(db.query('DELETE FROM audit_log')).rejects.toThrow(/append-only/);
  });

  it('detects tampering even if the trigger is bypassed (e.g. a DBA)', async () => {
    await audit.append(e('a'));
    await audit.append(e('b'));
    await audit.append(e('c'));
    await db.query('ALTER TABLE audit_log DISABLE TRIGGER audit_no_change');
    await db.query("UPDATE audit_log SET details='{\"forged\":true}'::jsonb WHERE id=2");
    expect(await audit.verify()).toMatchObject({ ok: false, brokenAtId: 2 });
  });

  it('detects a deleted row', async () => {
    for (const x of ['a', 'b', 'c']) await audit.append(e(x));
    await db.query('ALTER TABLE audit_log DISABLE TRIGGER audit_no_change');
    await db.query('DELETE FROM audit_log WHERE id=2');
    expect((await audit.verify()).ok).toBe(false);
  });

  it('concurrent appends never fork the chain', async () => {
    await Promise.all(Array.from({ length: 6 }, (_, i) => audit.append(e(`c${i}`))));
    expect(await audit.verify()).toEqual({ ok: true, checked: 6 });
  });
});
