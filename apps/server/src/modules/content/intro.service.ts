/**
 * 景点介绍的批量生成与人工审核。
 * 设计见 docs/design/08.景点图文补全设计.md §6.4 / §7 / §10.3。
 * 生成走 worker 串行执行：单条失败不影响整批，失败原因回写任务结果。
 */

import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ErrorCode, ErrorMessage } from '@zhilv/contracts';
import type {
  AdminIntroRow,
  IntroBatchAccepted,
  IntroGenerateInput,
  IntroReviewInput,
  IntroReviewResult,
} from '@zhilv/contracts';
import { AuditService } from '../../shared/audit/audit.module';
import { DeepseekClient } from '../../shared/llm/deepseek.client';
import { POI_INTRO_GENERATE_JOB, QueueService, TaskService } from '../../shared/queue/queue.module';
import { buildIntroMessages, introOutputSchema, validateIntro } from './intro.prompt';
import { IntroRepository } from './intro.repository';

/** 单次批量条数默认值（设计 §6.4：默认 20、上限 50 由契约 zod 约束） */
const DEFAULT_LIMIT = 20;
/** 每条之间留出间隔，避开 DeepSeek 的 QPS 限制 */
const GENERATE_INTERVAL_MS = 300;

export interface IntroGeneratePayload {
  taskId: number;
  destinationId: number;
  limit: number;
  includeApproved: boolean;
}

export interface IntroGenerateFailure {
  id: number;
  name: string;
  reason: string;
}

@Injectable()
export class IntroService {
  private readonly logger = new Logger(IntroService.name);

  constructor(
    private readonly repo: IntroRepository,
    private readonly deepseek: DeepseekClient,
    private readonly tasks: TaskService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {}

  /**
   * 起批量生成任务。
   * 未配置 AI 时先失败，不建空任务（设计 §9.1）；没有待补点位时也不建任务。
   */
  async generate(input: IntroGenerateInput, adminId: number): Promise<IntroBatchAccepted> {
    if (!this.deepseek.configured) {
      throw new ServiceUnavailableException({
        code: ErrorCode.InternalError,
        message: 'AI 服务未配置（缺少 DEEPSEEK_API_KEY），请先配置后再使用',
      });
    }

    const limit = input.limit ?? DEFAULT_LIMIT;
    const includeApproved = input.includeApproved ?? false;
    const candidates = await this.repo.listCandidates(input.destinationId, limit, includeApproved);
    const total = candidates.length;
    if (total === 0) return { taskId: 0, total: 0 };

    const taskId = await this.tasks.create('排队中');
    await this.queue.add(POI_INTRO_GENERATE_JOB, {
      taskId,
      destinationId: input.destinationId,
      limit,
      includeApproved,
      adminId,
    });
    this.logger.log(`介绍生成任务已入队 taskId=${taskId} 城市=${input.destinationId} 条数=${total}`);
    return { taskId, total };
  }

  /**
   * worker 调用：逐条串行生成。
   * worker 与接口之间可能有时间差，这里重新选点；整个过程不向外抛异常，
   * 任何失败最终落成任务 failed，避免 BullMQ 重试把整批再跑一遍。
   */
  async runGeneration(payload: IntroGeneratePayload): Promise<void> {
    const { taskId } = payload;
    try {
      const candidates = await this.repo.listCandidates(
        payload.destinationId,
        payload.limit,
        payload.includeApproved,
      );
      const total = candidates.length;
      const failed: IntroGenerateFailure[] = [];
      let generated = 0;
      let done = 0;

      for (const poi of candidates) {
        try {
          const messages = buildIntroMessages({
            name: poi.name,
            city: poi.cityName,
            poiType: poi.poiType,
            address: poi.address,
            openHours: poi.openHours,
            avgCost: poi.avgCost,
            suggestedMinutes: poi.suggestedMinutes,
            tags: poi.tags,
          });
          const output = await this.deepseek.chatJson(
            messages,
            (raw) => introOutputSchema.parse(raw),
            { maxTokens: 600 },
          );
          const checked = validateIntro(output.intro);
          if (checked.ok) {
            await this.repo.saveDraft(poi.id, checked.text);
            generated += 1;
          } else {
            failed.push({ id: poi.id, name: poi.name, reason: checked.reason });
          }
        } catch (error) {
          // 单条异常（AI 超时、限流、JSON 不合法）只记账，不中断整批
          failed.push({ id: poi.id, name: poi.name, reason: (error as Error).message });
        }

        done += 1;
        await this.tasks.progress(
          taskId,
          Math.round((done / total) * 100),
          `生成中 ${done}/${total}`,
        );
        if (done < total) await sleep(GENERATE_INTERVAL_MS);
      }

      await this.tasks.succeed(taskId, { total, generated, failed });
      // 只记条数与失败数，日志里不出现生成正文
      this.logger.log(
        `介绍生成完成 taskId=${taskId} 城市=${payload.destinationId} 总数=${total} 成功=${generated} 失败=${failed.length}`,
      );
    } catch (error) {
      this.logger.error(
        `介绍生成任务失败 taskId=${taskId} 城市=${payload.destinationId}: ${(error as Error).message}`,
      );
      await this.tasks.fail(taskId, ErrorCode.InternalError, '介绍生成失败');
    }
  }

  /**
   * 审核通过 / 驳回。
   * expectedStatus 是乐观锁：两人同审同一条时后到者拿 14003（设计 §7.2、AC-10）。
   */
  async review(
    poiId: number,
    input: IntroReviewInput,
    adminId: number,
  ): Promise<IntroReviewResult> {
    const target = await this.repo.findReviewTarget(poiId);
    if (!target || target.status !== 'visible') {
      throw new NotFoundException({
        code: ErrorCode.ContentOffline,
        message: '内容不存在或已下架',
      });
    }

    if (target.introStatus !== input.expectedStatus) {
      throw new ConflictException({
        code: ErrorCode.IntroReviewConflict,
        message: ErrorMessage[ErrorCode.IntroReviewConflict],
      });
    }

    if (input.action === 'approve') {
      const finalText = input.text ?? target.introDraft;
      if (!finalText || finalText.trim().length === 0) {
        throw new ConflictException({
          code: ErrorCode.IntroReviewConflict,
          message: ErrorMessage[ErrorCode.IntroReviewConflict],
        });
      }

      // 人工改写才留痕；直接采纳草稿不算人工校准（BR-05）
      const manualEdited = Boolean(input.text) && input.text !== target.introDraft;
      await this.repo.approve(poiId, finalText, adminId, manualEdited);
      await this.recordReview(poiId, adminId, 'approve', 'none', finalText.length);

      return { poiId, introStatus: 'none', intro: finalText };
    }

    // 驳回只对「待审」有效；已驳回再驳回属于重复操作
    if (target.introStatus !== 'pending') {
      throw new ConflictException({
        code: ErrorCode.IntroReviewConflict,
        message: ErrorMessage[ErrorCode.IntroReviewConflict],
      });
    }

    await this.repo.reject(poiId, adminId);
    await this.recordReview(poiId, adminId, 'reject', 'rejected', target.introDraft?.length ?? 0);

    return { poiId, introStatus: 'rejected', intro: target.intro ?? null };
  }

  /** 后台审核列表，直接转调 repository */
  listIntros(
    status: AdminIntroRow['introStatus'],
    destinationId: number | undefined,
    page: number,
    pageSize: number,
  ): Promise<{ items: AdminIntroRow[]; total: number }> {
    return this.repo.listIntros(status, destinationId, page, pageSize);
  }

  /** 审计只记动作、状态与长度，不落正文 */
  private async recordReview(
    poiId: number,
    adminId: number,
    action: 'approve' | 'reject',
    status: string,
    length: number,
  ): Promise<void> {
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'poi.intro.review',
      targetType: 'poi',
      targetId: poiId,
      detail: { action, status, length },
    });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
