import { Controller, Get, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import type { TaskState } from '@zhilv/contracts';
import { ErrorCode } from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../shared/auth/auth.module';
import { TaskService } from '../../shared/queue/queue.module';
import { NotFoundException } from '@nestjs/common';

/** 公共任务查询：生成、导出等异步操作共用 */
@Controller('v1/tasks')
@UseGuards(SessionGuard)
export class TaskController {
  constructor(private readonly tasks: TaskService) {}

  @Get(':id')
  async get(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) taskId: number,
  ): Promise<TaskState> {
    void user;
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
