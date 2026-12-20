import { BadRequestException, Body, Controller, Get, Inject, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../auth/auth';
import type { AuthUser } from '../auth/auth';
import { UsageService } from '../observability/usage.service';
import { ChatService } from './chat.service';

const body = z.object({ question: z.string().trim().min(1).max(1000), conversationId: z.string().uuid().optional() });

@Controller()
export class ChatController {
  constructor(
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(UsageService) private readonly usage: UsageService,
  ) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /** NDJSON stream: citations first, then the verified answer in word chunks. Text is released only after checks pass. */
  @Post('chat')
  async post(@Body() raw: unknown, @CurrentUser() user: AuthUser, @Res() res: Response) {
    const parsed = body.safeParse(raw);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((i) => i.message).join('; '));
    const started = Date.now();
    const result = await this.chat.answer(parsed.data.question, user, parsed.data.conversationId);
    // The question text is not logged (it may contain customer data); its length and the outcome are.
    await this.audit.append({
      actor: user.id, role: user.role, event: 'chat', subject: result.conversationId,
      details: { questionChars: parsed.data.question.length, refused: result.refused, reason: result.reason ?? null, fallback: result.fallback ?? null, tokens: result.usage, tools: result.toolCalls.map((t) => t.name) },
    });

    await this.usage.record({
      conversationId: result.conversationId, userId: user.id, provider: this.chat.provider.name, model: this.chat.provider.model,
      inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, latencyMs: Date.now() - started,
      refused: result.refused, fallback: result.fallback ?? null, reason: result.reason ?? null,
    });
    for (const g of result.guardrails) {
      await this.audit.append({ actor: user.id, role: user.role, event: 'guardrail', subject: result.conversationId, details: { ...g } });
    }

    res.setHeader('Content-Type', 'application/x-ndjson');
    const send = (o: unknown) => res.write(JSON.stringify(o) + '\n');
    send({ type: 'sources', citations: result.citations });
    for (const word of result.answer.split(/(\s+)/)) if (word) send({ type: 'token', text: word });
    send({ type: 'done', conversationId: result.conversationId, refused: result.refused, reason: result.reason ?? null, fallback: result.fallback ?? null, drafts: result.drafts, toolCalls: result.toolCalls });
    res.end();
  }
}
