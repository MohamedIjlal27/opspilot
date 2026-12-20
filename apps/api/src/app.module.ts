import { Module } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ApprovalsModule } from './approvals/approvals.module';
import { AuthGuard, Authenticator, authConfigFromEnv } from './auth/auth';
import { HealthController } from './health.controller';
import { InfraModule } from './infra.module';
import { RagModule } from './rag/rag.module';

@Module({
  imports: [InfraModule, ApprovalsModule, RagModule],
  controllers: [HealthController],
  providers: [
    { provide: Authenticator, useFactory: () => new Authenticator(authConfigFromEnv()) },
    { provide: APP_GUARD, useFactory: (a: Authenticator, r: Reflector) => new AuthGuard(a, r), inject: [Authenticator, Reflector] },
  ],
})
export class AppModule {}
