import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { analyticsEventSchema, type AnalyticsEventAccepted } from '@zhilv/contracts';
import { OptionalSessionGuard } from '../../shared/auth/optional-session.guard';
import { parseOrThrow } from '../../shared/common/validate';
import type { TracedRequest } from '../../shared/common/trace.middleware';
import { AnalyticsEventService } from './analytics-event.service';

/**
 * M20 埋点上报：允许匿名（仅浏览类事件），白名单与限流见 04 §3.21。
 * 客户端用 sendBeacon 发送并忽略响应，所以这里不返回业务数据，只回 accepted。
 */
@Controller('v1/events')
export class AnalyticsEventController {
  constructor(private readonly events: AnalyticsEventService) {}

  @Post()
  @HttpCode(200)
  @UseGuards(OptionalSessionGuard)
  async report(@Req() req: TracedRequest, @Body() body: unknown): Promise<AnalyticsEventAccepted> {
    const input = parseOrThrow(analyticsEventSchema, body);
    await this.events.ingest(input, req.user ?? null, req.ip ?? 'unknown');
    return { accepted: true };
  }
}
