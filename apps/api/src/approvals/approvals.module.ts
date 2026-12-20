import { Global, Module } from '@nestjs/common';
import { DB } from '../infra.module';
import { AuditController } from '../audit/audit.controller';
import { AuditService } from '../audit/audit.service';
import type { Db } from '../rag/db';
import { CoreClient } from '../tools/core-client';
import { DraftTools } from '../tools/drafts';
import { ToolRunner } from '../tools/runner';
import { Toolbox } from '../tools/toolbox';
import { MetricsController } from '../observability/metrics.controller';
import { UsageService } from '../observability/usage.service';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';
import { ActionExecutor } from './executor';

@Global()
@Module({
  controllers: [ApprovalsController, AuditController, MetricsController],
  providers: [
    { provide: AuditService, useFactory: (db: Db) => new AuditService(db), inject: [DB] },
    { provide: UsageService, useFactory: (db: Db) => new UsageService(db), inject: [DB] },
    { provide: ActionExecutor, useFactory: (core: CoreClient) => new ActionExecutor(core), inject: [CoreClient] },
    {
      provide: ApprovalsService,
      useFactory: (db: Db, a: AuditService, x: ActionExecutor) => new ApprovalsService(db, a, x),
      inject: [DB, AuditService, ActionExecutor],
    },
    {
      provide: Toolbox,
      useFactory: (core: CoreClient, approvals: ApprovalsService, audit: AuditService) =>
        new Toolbox(new ToolRunner(core), new DraftTools(core, approvals), audit),
      inject: [CoreClient, ApprovalsService, AuditService],
    },
  ],
  exports: [AuditService, Toolbox, UsageService],
})
export class ApprovalsModule {}
