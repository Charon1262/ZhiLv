import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode, POI_COVER_LIMIT } from '@zhilv/contracts';
import type {
  DestinationItem,
  PoiCard,
  PoiCoverItem,
  PoiDetail,
  TagGroupsResponse,
} from '@zhilv/contracts';
import { BrowseRepository } from './browse.repository';
import { FavoriteRepository } from '../travel/favorite.repository';
import { AmapPhotoService } from '../../shared/map/amap-photo.service';
import { RedisService } from '../../shared/cache/redis.module';

/** 列表封面接口限流：未登录可访问，必须防刷（单 IP 30 次/分钟） */
const COVER_RATE_LIMIT = 30;
const COVER_RATE_WINDOW_SECONDS = 60;

/** M11 内容浏览：目的地、城市内容、点位详情（C 端只读） */
@Injectable()
export class BrowseService {
  constructor(
    private readonly repo: BrowseRepository,
    private readonly favorites: FavoriteRepository,
    private readonly photos: AmapPhotoService,
    private readonly redis: RedisService,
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

  /**
   * 城市列表卡片封面：只给「没有自有封面」的点位实时取图（08 §17）。
   *
   * 列表页是最容易打爆配额的地方，所以三道闸：
   * ① 单次最多 6 个点位（契约与仓储都截断）；② 按 IP 限流；
   * ③ AMAP_PHOTO_LIST_ENABLED 可整体关停，关掉后列表保持文字占位、详情页不受影响。
   */
  async listPoiCovers(poiIds: number[], ip: string): Promise<PoiCoverItem[]> {
    if (!this.photos.listEnabled) return [];
    const ids = [...new Set(poiIds)].slice(0, POI_COVER_LIMIT);
    if (ids.length === 0) return [];

    await this.enforceCoverRateLimit(ip);

    const candidates = await this.repo.listCoverCandidatesByIds(ids, POI_COVER_LIMIT);
    const covers: PoiCoverItem[] = [];
    for (const candidate of candidates) {
      const [photo] = await this.photos.fetchPhotos(
        {
          poiId: Number(candidate.id),
          name: candidate.name,
          cityName: candidate.city_name,
          vendorRef: candidate.vendor_ref,
        },
        1,
        { wait: true },
      );
      if (photo) covers.push({ poiId: Number(candidate.id), url: photo.url });
    }
    return covers;
  }

  /** 封面接口按 IP 限流：不用登录，必须防止被刷爆高德配额 */
  private async enforceCoverRateLimit(ip: string): Promise<void> {
    const bucket = `zhilv:rl:poi-covers:${ip}`;
    const count = await this.redis.client.incr(bucket);
    if (count === 1) await this.redis.client.expire(bucket, COVER_RATE_WINDOW_SECONDS);
    if (count > COVER_RATE_LIMIT) {
      throw new HttpException(
        { code: ErrorCode.RateLimited, message: '操作过于频繁，请稍后再试' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  listTags(): Promise<TagGroupsResponse> {
    return this.repo.listTagGroups();
  }
}
