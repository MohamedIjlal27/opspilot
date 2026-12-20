import { Controller, Get, Inject } from '@nestjs/common';
import { Roles } from '../auth/auth';
import { UsageService } from './usage.service';

@Controller('metrics')
@Roles('supervisor')
export class MetricsController {
  constructor(@Inject(UsageService) private readonly usage: UsageService) {}

  @Get('summary')
  summary() {
    return this.usage.summary();
  }
}
