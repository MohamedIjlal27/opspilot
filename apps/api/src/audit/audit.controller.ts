import { Controller, Get, Inject, Query } from '@nestjs/common';
import { Roles } from '../auth/auth';
import { AuditService } from './audit.service';

@Controller('audit')
@Roles('supervisor')
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @Get()
  list(@Query('limit') limit?: string) {
    return this.audit.list(Number(limit) || 100);
  }

  @Get('verify')
  verify() {
    return this.audit.verify();
  }
}
