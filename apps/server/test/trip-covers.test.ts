import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { TripService } from '../src/modules/planning/trip.service';
import type { TripRepository } from '../src/modules/planning/trip.repository';
import type { AmapPhotoService } from '../src/shared/map/amap-photo.service';

/**
 * 时间轴封面：合规上要求「实时取、不落库、不缓存」，所以这里重点验证
 * ①只对候选点位逐张取图；②没图的点位被跳过而不是报错；③非参与者看不到。
 */
function makeService(options: {
  visible?: boolean;
  candidates?: Array<{ poi_id: string; name: string; city_name: string; vendor_ref: string | null }>;
  photoFor?: (poiId: number) => string | null;
} = {}) {
  const visible = options.visible ?? true;
  const candidates = options.candidates ?? [];
  const photoFor = options.photoFor ?? (() => null);
  const fetchPhotos = vi.fn(async (query: { poiId: number }) => {
    const url = photoFor(query.poiId);
    return url ? [{ title: null, url }] : [];
  });

  const repo = {
    findTrip: async () => ({ id: 2001, owner_id: '1001', status: 'confirmed' }),
    isVisibleTo: async () => visible,
    listCoverCandidates: vi.fn(async () => candidates),
  } as unknown as TripRepository;

  const photos = { fetchPhotos, listEnabled: true } as unknown as AmapPhotoService;

  const service = new TripService(
    repo,
    {} as never,
    { record: vi.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    photos,
  );

  return { service, fetchPhotos, repo };
}

const candidates = [
  { poi_id: '5', name: '上海博物馆', city_name: '上海市', vendor_ref: null },
  { poi_id: '6', name: '狮子桥美食街', city_name: '南京市', vendor_ref: 'B023B0A0F1' },
  { poi_id: '7', name: '没有图的点', city_name: '苏州市', vendor_ref: null },
];

describe('TripService.listDayCovers', () => {
  it('只返回取到图的点位，没图的不报错', async () => {
    const { service, fetchPhotos } = makeService({
      candidates,
      photoFor: (poiId) => (poiId === 7 ? null : `https://store.is.autonavi.com/${poiId}.jpg`),
    });

    const items = await service.listDayCovers(2001, 3001, 1001);

    expect(items).toEqual([
      { poiId: 5, url: 'https://store.is.autonavi.com/5.jpg' },
      { poiId: 6, url: 'https://store.is.autonavi.com/6.jpg' },
    ]);
    // 每个点位最多取 1 张
    expect(fetchPhotos).toHaveBeenCalledTimes(3);
    expect(fetchPhotos.mock.calls[0]?.[1]).toBe(1);
  });

  it('候选为空时不调用高德', async () => {
    const { service, fetchPhotos } = makeService({ candidates: [] });

    await expect(service.listDayCovers(2001, 3001, 1001)).resolves.toEqual([]);
    expect(fetchPhotos).not.toHaveBeenCalled();
  });

  it('非参与者的行程返回 404，不去取图', async () => {
    const { service, fetchPhotos } = makeService({ visible: false, candidates });

    await expect(service.listDayCovers(2001, 3001, 999)).rejects.toBeInstanceOf(NotFoundException);
    expect(fetchPhotos).not.toHaveBeenCalled();
  });
});
