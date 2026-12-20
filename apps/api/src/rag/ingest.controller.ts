import { Controller, Inject, Post } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth';
import type { AuthUser } from '../auth/auth';
import type { IngestQueue } from './ingest-queue';

export const INGEST_QUEUE = 'INGEST_QUEUE';

@Controller('admin')
@Roles('supervisor')
export class IngestController {
  constructor(
    @Inject(INGEST_QUEUE) private readonly queue: IngestQueue,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Re-ingests the configured policy directory (never a caller-supplied path). */
  @Post('ingest')
  async ingest(@CurrentUser() user: AuthUser) {
    const r = await this.queue.enqueue();
    await this.audit.append({ actor: user.id, role: user.role, event: 'ingest_requested', details: { ...r } });
    return r;
  }
}
