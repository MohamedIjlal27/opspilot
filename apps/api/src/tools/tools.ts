import { z } from 'zod';
import { CoreClient } from './core-client';

export type Role = 'agent' | 'supervisor';

export interface ToolDef<I extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  input: I;
  allowedRoles: Role[];
  run: (input: z.infer<I>, core: CoreClient) => Promise<unknown>;
}

// IDs are interpolated into URLs, so a strict pattern is also the path-injection defence.
export const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}-\\d{4}$`), `expected ${prefix}-NNNN`);

export const customer = z.object({
  id: z.string(), name: z.string(), segment: z.string(), email: z.string(),
  phone: z.string(), accountNumber: z.string(), openedOn: z.string(),
});
export const payment = z.object({
  id: z.string(), customerId: z.string(), amount: z.number(), currency: z.string(),
  status: z.enum(['completed', 'pending', 'failed']), beneficiary: z.string(), createdAt: z.string(),
});
export const card = z.object({
  id: z.string(), customerId: z.string(), last4: z.string(), type: z.string(),
  status: z.enum(['active', 'blocked']), expiry: z.string(),
});
const txns = z.array(z.object({
  id: z.string(), customerId: z.string(), date: z.string(), description: z.string(),
  amount: z.number(), currency: z.string(),
}));

const both: Role[] = ['agent', 'supervisor'];

/** Read-only tools. Anything that changes state is a draft (see drafts.ts) and goes through human approval. */
export const tools: ToolDef[] = [
  {
    name: 'lookup_customer',
    description: 'Look up a customer profile by customer ID (C-NNNN).',
    input: z.object({ customerId: id('C') }),
    allowedRoles: both,
    run: ({ customerId }: { customerId: string }, core) => core.get(`/customers/${customerId}`, customer),
  },
  {
    name: 'get_payment_status',
    description: 'Get the status of a payment by payment ID (P-NNNN).',
    input: z.object({ paymentId: id('P') }),
    allowedRoles: both,
    run: ({ paymentId }: { paymentId: string }, core) => core.get(`/payments/${paymentId}`, payment),
  },
  {
    name: 'get_card_status',
    description: 'Get the status of a card by card ID (K-NNNN).',
    input: z.object({ cardId: id('K') }),
    allowedRoles: both,
    run: ({ cardId }: { cardId: string }, core) => core.get(`/cards/${cardId}`, card),
  },
  {
    name: 'get_transaction_history',
    description: 'List recent transactions for a customer ID (C-NNNN). Supervisors only: full history is sensitive.',
    input: z.object({ customerId: id('C') }),
    allowedRoles: ['supervisor'],
    run: ({ customerId }: { customerId: string }, core) => core.get(`/customers/${customerId}/transactions`, txns),
  },
] as ToolDef[];
