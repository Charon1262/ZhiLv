import { Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { FavoriteItem } from '@zhilv/contracts';
import { FavoriteRepository } from './favorite.repository';
import { AnalyticsService } from '../../shared/analytics/analytics.module';

/** M11 收藏：景点与行程用同一张表（DQ-06），目标不可见时按 404 处理 */
@Injectable()
export class FavoriteService {
  constructor(
    private readonly repo: FavoriteRepository,
    private readonly analytics: AnalyticsService,
  ) {}

  list(userId: number): Promise<FavoriteItem[]> {
    return this.repo.list(userId);
  }

  async add(input: {
    userId: number;
    targetType: 'poi' | 'trip';
    targetId: number;
    note?: string;
    category?: string;
  }): Promise<{ id: number }> {
    const visible = await this.repo.targetVisible(input.targetType, input.targetId, input.userId);
    if (!visible) {
      throw new NotFoundException({
        code: ErrorCode.FavoriteTargetMissing,
        message: '收藏对象不存在或不可见',
      });
    }
    const id = await this.repo.add(input);
    await this.analytics.record({
      eventName: input.targetType === 'poi' ? 'poi_favorited' : 'trip_favorited',
      userId: input.userId,
      tripId: input.targetType === 'trip' ? input.targetId : null,
      props: { targetId: input.targetId },
    });
    return { id };
  }

  async update(
    favoriteId: number,
    userId: number,
    patch: { note?: string | null; category?: string | null },
  ): Promise<void> {
    const ok = await this.repo.update(favoriteId, userId, patch);
    if (!ok) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '收藏不存在' });
    }
  }

  async remove(favoriteId: number, userId: number): Promise<void> {
    const ok = await this.repo.remove(favoriteId, userId);
    if (!ok) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '收藏不存在' });
    }
  }

  exists(userId: number, targetType: string, targetId: number): Promise<boolean> {
    return this.repo.exists(userId, targetType, targetId);
  }
}