import { Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { DestinationItem, PoiCard, PoiDetail, TagGroupsResponse } from '@zhilv/contracts';
import { BrowseRepository } from './browse.repository';
import { FavoriteRepository } from '../travel/favorite.repository';
import { AmapPhotoService } from '../../shared/map/amap-photo.service';

/** M11 内容浏览：目的地、城市内容、点位详情（C 端只读） */
@Injectable()
export class BrowseService {
  constructor(
    private readonly repo: BrowseRepository,
    private readonly favorites: FavoriteRepository,
    private readonly photos: AmapPhotoService,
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

    // 读库与取图并行：图片依赖外部接口，串行会把高德的网络耗时叠加到详情页 P99 上。
    // fetchPhotos 内部已兜底，任何失败都返回空数组，不会抛错。
    const { photoQuery, ...rest } = detail;
    const [photos, favorited] = await Promise.all([
      this.photos.fetchPhotos({ poiId: detail.id, ...photoQuery }),
      userId ? this.favorites.exists(userId, 'poi', poiId) : Promise.resolve(false),
    ]);

    return { ...rest, photos, favorited };
  }

  listTags(): Promise<TagGroupsResponse> {
    return this.repo.listTagGroups();
  }
}
