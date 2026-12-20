import { BadRequestException, Body, Controller, Get, Inject, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/auth';
import type { AuthUser } from '../auth/auth';
import { ApprovalsService } from './approvals.service';

const approveBody = z.object({ note: z.string().max(300).optional() });
const rejectBody = z.object({ reason: z.string().trim().min(3).max(300) });
const parse = <T>(schema: z.ZodType<T>, raw: unknown): T => {
  const r = schema.safeParse(raw ?? {});
  if (!r.success) throw new BadRequestException(r.error.issues.map((i) => i.message).join('; '));
  return r.data;
};

@Controller('approvals')
export class ApprovalsController {
  constructor(@Inject(ApprovalsService) private readonly approvals: ApprovalsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    return this.approvals.list(user, status);
  }

  @Post(':id/approve')
  @Roles('supervisor')
  approve(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.approvals.approve(id, user, parse(approveBody, body).note);
  }

  @Post(':id/reject')
  @Roles('supervisor')
  reject(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.approvals.reject(id, user, parse(rejectBody, body).reason);
  }
}
