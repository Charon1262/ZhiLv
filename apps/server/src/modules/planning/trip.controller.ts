import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  BudgetAdjustResult,
  GenerateAccepted,
  NodeCandidate,
  TripChangeEntry,
  DeletedTripEntry,
  TripCoverItem,
  TripDetail,
  TripChecklist,
  ChecklistGroup,
  TripListEntry,
  ValidationResult,
} from '@zhilv/contracts';
import {
  budgetAdjustSchema,
  generateTripSchema,
  replaceNodeSchema,
  tripCoverQuerySchema,
  updateNodeSchema,
  updateTripSchema,
  updateChecklistItemSchema,
  CHECKLIST_CATEGORIES,
  CATEGORY_LABEL,
} from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../shared/auth/auth.module';
import { parseOrThrow } from '../../shared/common/validate';
import { TripService } from './trip.service';
import { ChecklistService } from './checklist.service';

@Controller('v1/trips')
@UseGuards(SessionGuard)
export class TripController {
  constructor(
    private readonly trips: TripService,
    private readonly checklist: ChecklistService,
  ) {}

  /** 生成方案：异步任务，返回 taskId（04 §3.3） */
  @Post('generate')
  @HttpCode(202)
  async generate(
    @CurrentUser() user: { id: number },
    @Body() body: unknown,
  ): Promise<GenerateAccepted> {
    const input = parseOrThrow(generateTripSchema, body);
    return this.trips.requestGenerate(user.id, input);
  }

  /** 我的行程列表 */
  @Get()
  list(@CurrentUser() user: { id: number }): Promise<TripListEntry[]> {
    return this.trips.listTrips(user.id);
  }

  /** 行程详情：时间轴、预算、约束报告 */
  /** 最近删除的行程 */
  @Get('deleted')
  getDeleted(@CurrentUser() user: { id: number }): Promise<DeletedTripEntry[]> {
    return this.trips.listDeleted(user.id);
  }

  /** 恢复已删除行程 */
  @Post(':id/restore')
  @HttpCode(200)
  async restore(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<{ ok: boolean }> {
    await this.trips.restore(tripId, user.id);
    return { ok: true };
  }

  @Get(':id')
  detail(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<TripDetail> {
    return this.trips.getDetail(tripId, user.id);
  }

  /**
   * 时间轴封面：按天给「没有自有封面」的节点实时取一张高德图（04 §3.22）。
   * 响应不可缓存：图 URL 属高德数据，只允许当次渲染使用。
   */
  @Get(':id/covers')
  @Header('Cache-Control', 'no-store')
  covers(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Query() query: unknown,
  ): Promise<TripCoverItem[]> {
    const { dayId } = parseOrThrow(tripCoverQuerySchema, query);
    return this.trips.listDayCovers(tripId, dayId, user.id);
  }

  /** 草稿转正式（BR-18：转正式后才能邀请） */
  @Post(':id/confirm')
  @HttpCode(200)
  confirm(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<TripDetail> {
    return this.trips.confirm(tripId, user.id);
  }

  /** 改标题 */
  @Patch(':id')
  update(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Body() body: unknown,
  ): Promise<TripDetail> {
    const input = parseOrThrow(updateTripSchema, body);
    return this.trips.updateTitle(tripId, user.id, input.title as string);
  }

  /** 软删除（30 天内可恢复） */
  @Delete(':id')
  @HttpCode(200)
  async remove(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<{ ok: boolean }> {
    await this.trips.remove(tripId, user.id);
    return { ok: true };
  }

  /* ------------------------------ 行前准备清单 ------------------------------ */

  @Get(':id/checklist')
  async getChecklist(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<TripChecklist> {
    await this.trips.assertMember(tripId, user.id);
    const { items } = await this.checklist.list(tripId);

    const groups: ChecklistGroup[] = CHECKLIST_CATEGORIES.map((category) => ({
      category,
      label: CATEGORY_LABEL[category],
      items: items.filter((item) => item.category === category),
    })).filter((group) => group.items.length > 0);

    return {
      tripId,
      done: items.filter((item) => item.checked).length,
      total: items.length,
      groups,
    };
  }

  @Patch(':id/checklist/:itemId')
  @HttpCode(200)
  async updateChecklistItem(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    await this.trips.assertMember(tripId, user.id);
    const input = parseOrThrow(updateChecklistItemSchema, body);
    const ok = await this.checklist.setChecked(itemId, tripId, user.id, input.checked);
    if (!ok) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '清单项不存在' });
    }
    return { ok: true };
  }

  /** 复制为新行程（不带成员） */
  @Post(':id/copy')
  @HttpCode(200)
  async copy(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<{ tripId: number }> {
    const newTripId = await this.trips.copy(tripId, user.id);
    return { tripId: newTripId };
  }

  /** 变更记录 */
  @Get(':id/changes')
  changes(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<TripChangeEntry[]> {
    return this.trips.listChanges(tripId, user.id);
  }

  /** 编辑后校验：预算与时间冲突；超支时带实时调整建议 */
  @Post(':id/validate')
  @HttpCode(200)
  validate(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<ValidationResult> {
    return this.trips.validate(tripId, user.id);
  }

  /**
   * 应用超预算调整（06 §13.4）：勾选建议后执行，写变更记录并返回最新校验结果。
   * 请求体只允许动作编码，服务端逐个复核，失效的进 skipped。
   */
  @Post(':id/budget-adjust')
  @HttpCode(200)
  async budgetAdjust(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Body() body: unknown,
  ): Promise<BudgetAdjustResult> {
    const input = parseOrThrow(budgetAdjustSchema, body);
    return this.trips.applyBudgetAdjust(tripId, user.id, input.actionIds);
  }

  /** 修改节点 */
  @Patch(':id/nodes/:nodeId')
  updateNode(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Param('nodeId', ParseIntPipe) nodeId: number,
    @Body() body: unknown,
  ) {
    const input = parseOrThrow(updateNodeSchema, body);
    return this.trips.updateNode(tripId, nodeId, user.id, input);
  }

  /** 删除节点 */
  @Delete(':id/nodes/:nodeId')
  @HttpCode(200)
  removeNode(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Param('nodeId', ParseIntPipe) nodeId: number,
  ): Promise<ValidationResult> {
    return this.trips.removeNode(tripId, nodeId, user.id);
  }

  /** 换一个：候选列表 */
  @Get(':id/nodes/:nodeId/candidates')
  candidates(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Param('nodeId', ParseIntPipe) nodeId: number,
    @Query('limit') limit?: string,
  ): Promise<NodeCandidate[]> {
    const parsed = Number(limit);
    return this.trips.listCandidates(tripId, nodeId, user.id, Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 10) : 5);
  }

  /** 应用替换 */
  @Post(':id/nodes/:nodeId/replace')
  @HttpCode(200)
  replace(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Param('nodeId', ParseIntPipe) nodeId: number,
    @Body() body: unknown,
  ) {
    const input = parseOrThrow(replaceNodeSchema, body);
    return this.trips.replaceNode(tripId, nodeId, user.id, input);
  }
}
