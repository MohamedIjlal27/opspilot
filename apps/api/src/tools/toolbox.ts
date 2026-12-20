import type { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth';
import type { DraftTools } from './drafts';
import { withSpan } from '../observability/tracing';
import type { ToolResult, ToolRunner } from './runner';

export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** The single surface the model sees: read tools (filtered by role) plus draft tools. Every call is audited. */
export class Toolbox {
  constructor(
    private readonly reads: ToolRunner,
    private readonly drafts: DraftTools,
    private readonly audit: AuditService,
  ) {}

  specsFor(user: AuthUser): ToolSpec[] {
    return [...this.reads.specsFor(user.role), ...this.drafts.specs()];
  }

  async call(name: string, input: unknown, user: AuthUser, conversationId: string): Promise<ToolResult> {
    const result = await withSpan('tool.call', { 'tool.name': name, 'user.role': user.role }, async (set) => {
      const r = this.drafts.has(name)
        ? await this.drafts.draft(name, input, user, conversationId)
        : await this.reads.run(name, input, user.role);
      set('tool.ok', r.ok);
      if (!r.ok) set('tool.error_code', r.error.code);
      return r;
    });
    // Drafts already write their own draft_created entry; log every call (incl. denied/failed) with its outcome.
    await this.audit.append({
      actor: user.id, role: user.role, event: 'tool_call', subject: name,
      details: { input, ok: result.ok, errorCode: result.ok ? null : result.error.code, conversationId },
    });
    return result;
  }
}
