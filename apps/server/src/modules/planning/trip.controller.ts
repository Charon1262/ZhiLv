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
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  GenerateAccepted,
  NodeCandidate,
  TripChangeEntry,
  TripDetail,
  TripListEntry,
  ValidationResult,
} from '@zhilv/contracts';
import {
  generateTripSchema,
  replaceNodeSchema,
  updateNodeSchema,
  updateTripSchema,
} from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../shared/auth/auth.module';
import { parseOrThrow } from '../../shared/common/validate';
import { TripService } from './trip.service';

@Controller('v1/trips')
@UseGuards(SessionGuard)
export class TripController {
  constructor(private readonly trips: TripService) {}

  /** 生成方案：异步任务，返回 taskId（04 §3.3） */
  @Post('generate')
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
  @Get(':id')
  detail(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<TripDetail> {
    return this.trips.getDetail(tripId, user.id);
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

  /** 编辑后校验：预算与时间冲突 */
  @Post(':id/validate')
  @HttpCode(200)
  validate(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<ValidationResult> {
    return this.trips.validate(tripId, user.id);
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
