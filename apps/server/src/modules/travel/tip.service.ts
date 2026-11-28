import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { TipCard } from '@zhilv/contracts';
import { TipRepository } from './tip.repository';
import { TripRepository } from '../planning/trip.repository';

/** M12 场景贴士：首页通用 / 城市贴士 / 行程内贴士与关闭 */
@Injectable()
export class TipService {
  constructor(
    private readonly repo: TipRepository,
    private readonly trips: TripRepository,
  ) {}

  listHomeTips(limit = 3): Promise<TipCard[]> {
    return this.repo.listOnlineTips(limit);
  }

  listByDestination(destinationId: number, limit = 5): Promise<TipCard[]> {
    return this.repo.listByDestination(destinationId, limit);
  }

  async listForTrip(tripId: number, userId: number): Promise<TipCard[]> {
    const visible = await this.trips.isVisibleTo(tripId, userId);
    if (!visible) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }
    return this.repo.listForTrip(tripId, userId, 3);
  }

  async dismiss(tripId: number, tipId: number, userId: number): Promise<void> {
    const visible = await this.trips.isVisibleTo(tripId, userId);
    if (!visible) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }
    await this.repo.dismiss(userId, tripId, tipId);
  }
}