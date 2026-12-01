import { Body, Controller, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import type { GuideConfirmResult, GuideParseResult } from '@zhilv/contracts';
import { guideConfirmSchema, guideImportSchema } from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../../shared/auth/auth.module';
import { parseOrThrow } from '../../../shared/common/validate';
import { GuideService } from './guide.service';

@Controller('v1/guide-imports')
@UseGuards(SessionGuard)
export class GuideController {
  constructor(private readonly guide: GuideService) {}

  /** 解析攻略：粘贴正文或小红书链接，语义抽取 + 高德核验，不保存原文（BR-16 / 设计 07） */
  @Post()
  @HttpCode(200)
  parse(@CurrentUser() user: { id: number }, @Body() body: unknown): Promise<GuideParseResult> {
    const input = parseOrThrow(guideImportSchema, body);
    return this.guide.parse(user.id, input);
  }

  /** 确认点位与条件：核验通过的库外点位在此入库，返回可生成的条件对象 */
  @Post(':id/confirm')
  @HttpCode(200)
  confirm(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) importId: number,
    @Body() body: unknown,
  ): Promise<GuideConfirmResult> {
    const input = parseOrThrow(guideConfirmSchema, body);
    return this.guide.confirm(user.id, importId, input);
  }
}
