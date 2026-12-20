import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from './app.module';

describe('mock core banking', () => {
  it('serves records and 404s unknown ids', async () => {
    const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    await app.init();
    const http = app.getHttpServer();
    await request(http).get('/customers/C-1001').expect(200).expect((r) => expect(r.body.name).toBe('Amira Haddad'));
    await request(http).get('/cards/K-2003').expect(200).expect((r) => expect(r.body.status).toBe('blocked'));
    await request(http).get('/customers/C-1001/transactions').expect(200).expect((r) => expect(r.body).toHaveLength(3));
    await request(http).get('/payments/P-9999').expect(404);
    // writes are idempotent per key
    await request(http).post('/cards/K-2001/block').set('Idempotency-Key', 'a1').send({ blockType: 'permanent' }).expect(201);
    await request(http).post('/cards/K-2001/block').set('Idempotency-Key', 'a1').send({}).expect(201);
    await request(http).post('/cards/K-2001/block').set('Idempotency-Key', 'a2').send({}).expect(409);
    await request(http).post('/refunds').send({ paymentId: 'P-3001', amount: 99999, reason: 'x' }).expect(409);
    await app.close();
  });
});
