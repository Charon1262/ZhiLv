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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  AdminIdentity,
  AdminLinkRow,
  AdminTipDetail,
  AdminTipRow,
  LinkCheckResult,
  LinkStats,
} from '@zhilv/contracts';
import {
  createLinkSchema,
  createTipSchema,
  setTipTargetsSchema,
  setTipTriggersSchema,
  updateLinkSchema,
  updateTipSchema,
} from '@zhilv/contracts';
import { parseOrThrow } from '../../shared/common/validate';
import { AdminGuard, CurrentAdmin, RequirePermission } from '../../shared/auth/admin.guard';
import { AdminContentExtrasService } from './admin-content-extras.service';

/** M16 贴士素材 */
@Controller('admin/v1/tips')
@UseGuards(AdminGuard)
export class AdminTipController {
  constructor(private readonly extras: AdminContentExtrasService) {}

  @Get()
  @RequirePermission('content.tip.manage')
  list(@Query('status') status?: string): Promise<AdminTipRow[]> {
    return this.extras.listTips(status || undefined);
  }

  @Get(':id')
  @RequirePermission('content.tip.manage')
  detail(@Param('id', ParseIntPipe) id: number): Promise<AdminTipDetail> {
    return this.extras.getTip(id);
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('content.tip.manage')
  create(@CurrentAdmin() admin: AdminIdentity, @Body() body: unknown): Promise<{ id: number }> {
    return this.extras.createTip(parseOrThrow(createTipSchema, body), admin.id);
  }

  @Patch(':id')
  @RequirePermission('content.tip.manage')
  update(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    return this.extras.updateTip(id, parseOrThrow(updateTipSchema, body), admin.id);
  }

  @Put(':id/targets')
  @RequirePermission('content.tip.manage')
  targets(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    const input = parseOrThrow(setTipTargetsSchema, body);
    return this.extras.setTipTargets(id, input.targets, admin.id);
  }

  @Put(':id/triggers')
  @RequirePermission('content.tip.manage')
  triggers(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    const input = parseOrThrow(setTipTriggersSchema, body);
    return this.extras.setTipTriggers(id, input.triggers, admin.id);
  }
}

/** M17 外链管理 */
@Controller('admin/v1/links')
@UseGuards(AdminGuard)
export class AdminLinkController {
  constructor(private readonly extras: AdminContentExtrasService) {}

  @Get()
  @RequirePermission('content.link.manage')
  list(
    @Query('status') status?: string,
    @Query('poiId') poiId?: string,
  ): Promise<AdminLinkRow[]> {
    return this.extras.listLinks({
      status: status || undefined,
      poiId: poiId ? Number(poiId) : undefined,
    });
  }

  @Get('stats')
  @RequirePermission('content.link.manage')
  stats(): Promise<LinkStats> {
    return this.extras.linkStats();
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('content.link.manage')
  create(@CurrentAdmin() admin: AdminIdentity, @Body() body: unknown): Promise<{ id: number }> {
    return this.extras.createLink(parseOrThrow(createLinkSchema, body), admin.id);
  }

  @Patch(':id')
  @RequirePermission('content.link.manage')
  update(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    return this.extras.updateLink(id, parseOrThrow(updateLinkSchema, body), admin.id);
  }

  @Delete(':id')
  @HttpCode(200)
  @RequirePermission('content.link.manage')
  remove(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ ok: boolean }> {
    return this.extras.deleteLink(id, admin.id);
  }

  @Post('check')
  @HttpCode(200)
  @RequirePermission('content.link.manage')
  check(@CurrentAdmin() admin: AdminIdentity): Promise<LinkCheckResult> {
    return this.extras.checkLinks(admin.id);
  }
}