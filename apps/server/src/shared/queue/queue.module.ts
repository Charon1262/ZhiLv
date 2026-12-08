import { Global, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { RedisService } from '../cache/redis.module';

export const MAIN_QUEUE = 'zhilv';
export const TRIP_GENERATE_JOB = 'trip.generate';
export const POI_INTRO_GENERATE_JOB = 'poi.intro.generate';


export interface TaskRecord {
  taskId: number;
  status: 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number;
  stage?: string;
  result?: unknown;
  error?: { code: number; message: string };
  createdAt: string;
}

function taskKey(taskId: number): string {
  return `zhilv:task:${taskId}`;
}

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly queue: Queue;

  constructor(config: ConfigService) {
    const url = new URL(config.getOrThrow<string>('REDIS_URL'));
    this.queue = new Queue(MAIN_QUEUE, {
      connection: {
        host: url.hostname,
        port: Number(url.port || 6379),
        password: url.password || undefined,
        maxRetriesPerRequest: null,
      },
    });
  }

  async add(name: string, data: Record<string, unknown>): Promise<void> {
    await this.queue.add(name, data, {
      attempts: 2,
      backoff: { type: 'fixed', delay: 1000 },
      removeOnComplete: 50,
      removeOnFail: 50,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
  }
}

/** 任务状态读写：客户端轮询只读 Redis，不占 worker */
@Injectable()
export class TaskService {
  private static readonly TTL_SECONDS = 3600;

  constructor(private readonly redis: RedisService) {}

  async create(stage = 'queued'): Promise<number> {
    const taskId = await this.redis.client.incr('zhilv:task:seq');
    await this.write({
      taskId,
      status: 'running',
      progress: 0,
      stage,
      createdAt: new Date().toISOString(),
    });
    return taskId;
  }

  async get(taskId: number): Promise<TaskRecord | null> {
    const raw = await this.redis.client.get(taskKey(taskId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as TaskRecord;
    } catch {
      return null;
    }
  }

  async succeed(taskId: number, result: unknown): Promise<void> {
    const current = await this.get(taskId);
    if (!current) return;
    await this.write({ ...current, status: 'succeeded', progress: 100, stage: 'done', result });
  }

  async fail(taskId: number, code: number, message: string): Promise<void> {
    const current = await this.get(taskId);
    if (!current) return;
    await this.write({ ...current, status: 'failed', error: { code, message } });
  }

  async progress(taskId: number, progress: number, stage: string): Promise<void> {
    const current = await this.get(taskId);
    if (!current) return;
    await this.write({ ...current, progress, stage });
  }

  private async write(record: TaskRecord): Promise<void> {
    await this.redis.client.set(
      taskKey(record.taskId),
      JSON.stringify(record),
      'EX',
      TaskService.TTL_SECONDS,
    );
  }
}

@Global()
@Module({
  providers: [QueueService, TaskService],
  exports: [QueueService, TaskService],
})
export class QueueModule {}
