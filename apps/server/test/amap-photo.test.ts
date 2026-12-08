import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { AmapPhotoService } from '../src/shared/map/amap-photo.service';

/** 用最简 ConfigService 桩：只实现 get */
function makeService(overrides: Record<string, string> = {}): AmapPhotoService {
  const values: Record<string, string> = {
    AMAP_KEY: 'test-key',
    AMAP_PHOTO_ENABLED: 'true',
    AMAP_PHOTO_QPS: '1000',
    AMAP_PHOTO_TIMEOUT_MS: '1200',
    ...overrides,
  };
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
  return new AmapPhotoService(config);
}

/** 把 fetch 换成固定响应，同时记录请求 URL（用于断言走的是 ID 检索还是名称检索） */
function stubFetch(body: unknown, calls: string[] = [], ok = true): string[] {
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url));
    return {
      ok,
      status: ok ? 200 : 403,
      json: async () => body,
    } as unknown as Response;
  });
  return calls;
}

const poi = {
  poiId: 12,
  name: '西湖',
  cityName: '杭州市',
  vendorRef: 'B023B0A0F1',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AmapPhotoService', () => {
  it('未配置 Key 时直接返回空数组，且不发起请求', async () => {
    const calls = stubFetch({ status: '1', pois: [] });
    const service = makeService({ AMAP_KEY: '' });

    expect(service.configured).toBe(false);
    await expect(service.fetchPhotos(poi)).resolves.toEqual([]);
    expect(calls.length).toBe(0);
  });

  it('开关关闭时即使有 Key 也不取图', async () => {
    const calls = stubFetch({ status: '1', pois: [] });
    const service = makeService({ AMAP_PHOTO_ENABLED: 'false' });

    expect(service.configured).toBe(false);
    await expect(service.fetchPhotos(poi)).resolves.toEqual([]);
    expect(calls.length).toBe(0);
  });

  it('有 vendorRef 时走 ID 检索，并只保留 https 图片', async () => {
    const calls = stubFetch({
      status: '1',
      pois: [
        {
          photos: [
            { title: '断桥', url: 'https://store.is.autonavi.com/showpic/1' },
            { title: '不安全的图', url: 'http://example.com/a.jpg' },
            { url: 'https://store.is.autonavi.com/showpic/2' },
          ],
        },
      ],
    });
    const service = makeService();

    const photos = await service.fetchPhotos(poi);

    expect(calls[0]).toContain('/v5/place/detail');
    expect(calls[0]).toContain('show_fields=photos');
    expect(photos).toEqual([
      { title: '断桥', url: 'https://store.is.autonavi.com/showpic/1' },
      { title: null, url: 'https://store.is.autonavi.com/showpic/2' },
    ]);
  });

  it('高德 http 图片升级为 https，其它域名的 http 图片丢弃', async () => {
    stubFetch({
      status: '1',
      pois: [
        {
          photos: [
            { title: null, url: 'http://store.is.autonavi.com/showpic/a' },
            { title: null, url: 'http://cdn.example.com/b.jpg' },
            { title: null, url: 'https://store.is.autonavi.com/showpic/c' },
          ],
        },
      ],
    });
    const service = makeService();

    const photos = await service.fetchPhotos(poi);

    expect(photos.map((photo) => photo.url)).toEqual([
      'https://store.is.autonavi.com/showpic/a',
      'https://store.is.autonavi.com/showpic/c',
    ]);
  });

  it('没有 vendorRef 时退回名称检索，并带上城市与 city_limit', async () => {
    const calls = stubFetch({ status: '1', pois: [{ photos: [] }] });
    const service = makeService();

    await service.fetchPhotos({ ...poi, vendorRef: null });

    expect(calls[0]).toContain('/v5/place/text');
    expect(calls[0]).toContain('city_limit=true');
    expect(decodeURIComponent(calls[0] ?? '')).toContain('keywords=西湖');
  });

  it('vendorRef 不像高德 POI id 时退回名称检索，避免白耗配额', async () => {
    const calls = stubFetch({ status: '1', pois: [{ photos: [] }] });
    const service = makeService();

    await service.fetchPhotos({ ...poi, vendorRef: 'seed-sz-01' });

    expect(calls[0]).toContain('/v5/place/text');
    expect(calls[0]).not.toContain('/v5/place/detail');
  });

  it('数量超过上限时只取前 limit 张', async () => {
    const photos = Array.from({ length: 9 }, (_unused, index) => ({
      title: null,
      url: `https://store.is.autonavi.com/showpic/${index}`,
    }));
    stubFetch({ status: '1', pois: [{ photos }] });
    const service = makeService();

    const result = await service.fetchPhotos(poi, 6);
    expect(result.length).toBe(6);
  });

  it('高德返回失败状态时返回空数组，不抛错', async () => {
    stubFetch({ status: '0', info: 'INVALID_USER_KEY', infocode: '10001' });
    const service = makeService();

    await expect(service.fetchPhotos(poi)).resolves.toEqual([]);
  });

  it('HTTP 非 2xx 时返回空数组', async () => {
    stubFetch({}, [], false);
    const service = makeService();

    await expect(service.fetchPhotos(poi)).resolves.toEqual([]);
  });

  it('请求抛错（超时 / 网络）时返回空数组，由调用方降级', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('aborted');
    });
    const service = makeService();

    await expect(service.fetchPhotos(poi)).resolves.toEqual([]);
  });

  it('超过限速时直接放弃本次取图，不排队也不抛错', async () => {
    const calls = stubFetch({
      status: '1',
      pois: [{ photos: [{ title: null, url: 'https://store.is.autonavi.com/showpic/1' }] }],
    });
    // QPS 1 → 相邻请求至少间隔 1 秒，连续两次调用必然第二次被放弃
    const service = makeService({ AMAP_PHOTO_QPS: '1' });

    const first = await service.fetchPhotos(poi);
    const second = await service.fetchPhotos(poi);

    expect(first.length).toBe(1);
    expect(second).toEqual([]);
    expect(calls.length).toBe(1);
  });
});
