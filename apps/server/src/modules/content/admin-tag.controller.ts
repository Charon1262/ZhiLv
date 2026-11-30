import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { AdminIdentity, AdminReasonRuleRow, AdminTagRow } from '@zhilv/contracts';
import {
  createReasonRuleSchema,
  createTagSchema,
  updateReasonRuleSchema,
  updateTagSchema,
} from '@zhilv/contracts';
import { parseOrThrow } from '../../shared/common/validate';
import { AdminGuard, CurrentAdmin, RequirePermission } from '../../shared/auth/admin.guard';
import { AdminTagService } from './admin-tag.service';

/** M15 标签与推荐理由维护 */
@Controller('admin/v1')
@UseGuards(AdminGuard)
export class AdminTagController {
  constructor(private readonly tags: AdminTagService) {}

  @Get('tags')
  @RequirePermission('content.tag.manage')
  list(): Promise<AdminTagRow[]> {
    return this.tags.listTags();
  }

  @Post('tags')
  @HttpCode(200)
  @RequirePermission('content.tag.manage')
  create(@CurrentAdmin() admin: AdminIdentity, @Body() body: unknown): Promise<{ id: number }> {
    return this.tags.createTag(parseOrThrow(createTagSchema, body), admin.id);
  }

  @Patch('tags/:id')
  @RequirePermission('content.tag.manage')
  update(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    return this.tags.updateTag(id, parseOrThrow(updateTagSchema, body), admin.id);
  }

  @Delete('tags/:id')
  @HttpCode(200)
  @RequirePermission('content.tag.manage')
  remove(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ ok: boolean }> {
    return this.tags.deleteTag(id, admin.id);
  }

  @Get('reason-rules')
  @RequirePermission('content.tag.manage')
  listRules(): Promise<AdminReasonRuleRow[]> {
    return this.tags.listReasonRules();
  }

  @Post('reason-rules')
  @HttpCode(200)
  @RequirePermission('content.tag.manage')
  createRule(
    @CurrentAdmin() admin: AdminIdentity,
    @Body() body: unknown,
  ): Promise<{ id: number }> {
    return this.tags.createReasonRule(parseOrThrow(createReasonRuleSchema, body), admin.id);
  }

  @Patch('reason-rules/:id')
  @RequirePermission('content.tag.manage')
  updateRule(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    return this.tags.updateReasonRule(id, parseOrThrow(updateReasonRuleSchema, body), admin.id);
  }

  @Delete('reason-rules/:id')
  @HttpCode(200)
  @RequirePermission('content.tag.manage')
  removeRule(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ ok: boolean }> {
    return this.tags.deleteReasonRule(id, admin.id);
  }
}