import { Body, ConflictException, Controller, Get, Headers, NotFoundException, Param, Post } from '@nestjs/common';
import { cards, customers, payments, transactions } from './data';

function found<T>(row: T | undefined, what: string): T {
  if (!row) throw new NotFoundException(`${what} not found`);
  return row;
}

let refundSeq = 0;
let caseSeq = 0;

@Controller()
export class CoreController {
  @Get('customers/:id')
  customer(@Param('id') id: string) {
    return found(customers.find((c) => c.id === id), 'customer');
  }

  @Get('payments/:id')
  payment(@Param('id') id: string) {
    return found(payments.find((p) => p.id === id), 'payment');
  }

  @Get('cards/:id')
  card(@Param('id') id: string) {
    return found(cards.find((c) => c.id === id), 'card');
  }

  @Get('customers/:id/transactions')
  history(@Param('id') id: string) {
    found(customers.find((c) => c.id === id), 'customer');
    return transactions.filter((t) => t.customerId === id);
  }

  // --- writes: only ever reached via the API's approval executor, never from model-driven tools ---
  // Idempotency-Key replays return the first result, so a retried execution cannot act twice.
  private readonly done = new Map<string, unknown>();
  private once<T>(key: string | undefined, run: () => T): T {
    if (key && this.done.has(key)) return this.done.get(key) as T;
    const out = run();
    if (key) this.done.set(key, out);
    return out;
  }

  @Post('cards/:id/block')
  block(@Param('id') id: string, @Body() body: { blockType?: string }, @Headers('idempotency-key') key?: string) {
    return this.once(key, () => {
      const card = found(cards.find((c) => c.id === id), 'card');
      if (card.status === 'blocked') throw new ConflictException('card already blocked');
      card.status = 'blocked';
      return { ...card, blockType: body.blockType ?? 'permanent' };
    });
  }

  @Post('refunds')
  refund(@Body() body: { paymentId: string; amount: number; reason: string }, @Headers('idempotency-key') key?: string) {
    return this.once(key, () => {
      const p = found(payments.find((x) => x.id === body.paymentId), 'payment');
      if (!(body.amount > 0 && body.amount <= p.amount)) throw new ConflictException('invalid refund amount');
      return { refundId: `R-${String(++refundSeq).padStart(4, '0')}`, paymentId: p.id, amount: body.amount, status: 'queued' };
    });
  }

  @Post('cases')
  open(@Body() body: { customerId: string; priority: string; summary: string }, @Headers('idempotency-key') key?: string) {
    return this.once(key, () => {
      found(customers.find((c) => c.id === body.customerId), 'customer');
      return { caseId: `CASE-${String(++caseSeq).padStart(4, '0')}`, customerId: body.customerId, priority: body.priority, status: 'open' };
    });
  }

  @Get('health')
  health() {
    return { status: 'ok' };
  }
}
