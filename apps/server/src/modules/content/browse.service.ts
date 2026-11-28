import { Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { DestinationItem, PoiCard, PoiDetail, TagGroupsResponse } from '@zhilv/contracts';
import { BrowseRepository } from './browse.repository';
import { FavoriteRepository } from '../travel/favorite.repository';

/** M11 内容浏览：目的地、城市内容、点位详情（C 端只读） */
@Injectable()
export class BrowseService {
  constructor(
    private readonly repo: BrowseRepository,
    private readonly favorites: FavoriteRepository,
  ) {}

  listDestinations(): Promise<DestinationItem[]> {
    return this.repo.listDestinations();
  }

  listPois(destinationId: number, poiType?: string): Promise<PoiCard[]> {
    return this.repo.listPoisByDestination(destinationId, poiType);
  }

  async getPoi(poiId: number, userId?: number): Promise<PoiDetail> {
    const detail = await this.repo.findPoiDetail(poiId);
    if (!detail) {
      throw new NotFoundException({ code: ErrorCode.ContentOffline, message: '内容不存在或已下架' });
    }
    const favorited = userId ? await this.favorites.exists(userId, 'poi', poiId) : false;
    return { ...detail, favorited };
  }

  listTags(): Promise<TagGroupsResponse> {
    return this.repo.listTagGroups();
  }
}
