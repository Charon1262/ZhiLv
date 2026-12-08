/**
 * 后台异步任务进度查询。
 * 设计见 docs/design/08.景点图文补全设计.md §9（04 §2.9 规划、本期补上）。
 * 前端 2s 轮询，服务端只读 Redis 中的任务快照。
 */

import { Controller, Get, NotFoundException, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { TaskState } from '@zhilv/contracts';
import { AdminGuard, RequirePermission } from '../../shared/auth/admin.guard';
import { TaskService } from '../../shared/queue/queue.module';

@Controller('admin/v1')
@UseGuards(AdminGuard)
export class AdminTaskController {
  constructor(private readonly tasks: TaskService) {}

  @Get('tasks/:taskId')
  @RequirePermission('content.poi.read')
  async get(@Param('taskId', ParseIntPipe) taskId: number): Promise<TaskState> {
    const task = await this.tasks.get(taskId);
    if (!task) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '任务不存在或已过期' });
    }
    return {
      taskId: task.taskId,
      status: task.status,
      progress: task.progress,
      stage: task.stage,
      result: task.result,
      error: task.error,
    };
  }
}
