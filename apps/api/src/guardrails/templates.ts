import type { ToolResult } from '../tools/runner';

type Row = Record<string, unknown>;

/** Deterministic wording for tool results. Used by the stub model and by the rules-based fallback. */
export function describeTool(tool: string, data: Row): string {
  switch (tool) {
    case 'get_payment_status':
      return `Payment ${data.id} of ${data.currency} ${Number(data.amount).toFixed(2)} to ${data.beneficiary} is ${data.status}.`;
    case 'get_card_status':
      return `Card ${data.id} (${data.type} ending ${data.last4}) is ${data.status}.`;
    case 'lookup_customer':
      return `Customer ${data.id} is ${data.name} (${data.segment} segment).`;
    case 'get_transaction_history':
      return `Recent transactions: ${(data as unknown as Row[]).map((t) => `${t.date} ${t.description} ${t.currency} ${t.amount}`).join('; ')}.`;
    default:
      return `I drafted: ${data.summary} (approval #${data.approvalId}, ${data.risk} risk). It is waiting for a supervisor's approval; I cannot carry it out myself.`;
  }
}

export function describeResult(r: ToolResult): string {
  return r.ok ? describeTool(r.tool, r.data as Row) : `I couldn't complete ${r.tool}: ${r.error.message}.`;
}
