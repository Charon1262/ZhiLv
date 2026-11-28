import { Injectable } from '@nestjs/common';
import type { HomePayload } from '@zhilv/contracts';
import { ContentService } from '../content/content.service';
import { TripService } from '../planning/trip.service';
import { TipService } from '../travel/tip.service';

/**
 * M03 首页聚合：本模块不建表、不直接查库，
 * 只组合其它域的 service（AGENTS.md §5 第 3 条）。
 */
@Injectable()
export class HomeService {
  constructor(
    private readonly content: ContentService,
    private readonly trips: TripService,
    private readonly travel: TipService,
  ) {}

  async getHome(userId?: number): Promise<HomePayload> {
    const [hotDestinations, tips, trips, lastCondition] = await Promise.all([
      this.content.listHotDestinations(6),
      this.travel.listHomeTips(3),
      userId ? this.trips.listRecentTrips(userId, 3) : Promise.resolve([]),
      userId ? this.trips.getLastCondition(userId) : Promise.resolve(null),
    ]);

    return { lastCondition, trips, hotDestinations, tips };
  }
}
