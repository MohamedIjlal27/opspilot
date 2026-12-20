import { z } from 'zod';
import { CoreClient } from '../tools/core-client';
import type { ActionKind } from './actions';

const any = z.record(z.string(), z.unknown());

/**
 * The ONLY code that writes to core banking. It is constructed in the approvals module and called solely from
 * ApprovalsService.approve(), which a supervisor reaches over HTTP. Nothing the model can call holds a reference.
 */
export class ActionExecutor {
  constructor(private readonly core: CoreClient) {}

  /** `key` is the approval id: a retried execution replays instead of acting twice. */
  execute(kind: ActionKind, payload: Record<string, unknown>, key: string): Promise<unknown> {
    switch (kind) {
      case 'refund':
        return this.core.post('/refunds', payload, any, key);
      case 'card_block':
        return this.core.post(`/cards/${payload.cardId}/block`, { blockType: payload.blockType }, any, key);
      case 'escalation':
        return this.core.post('/cases', payload, any, key);
    }
  }
}
