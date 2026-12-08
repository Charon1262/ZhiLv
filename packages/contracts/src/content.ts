/**
 * 内容浏览与收藏（M11）、场景贴士（M12）契约。
 */

import { z } from 'zod';

export const favoriteCreateSchema = z.object({
  targetType: z.enum(['poi', 'trip']),
  targetId: z.number().int().positive(),
  note: z.string().trim().max(200).optional(),
  category: z.string().trim().max(32).optional(),
});

export const favoriteUpdateSchema = z
  .object({
    note: z.string().trim().max(200).nullable().optional(),
    category: z.string().trim().max(32).nullable().optional(),
  })
  .refine((value) => value.note !== undefined || value.category !== undefined, {
    message: '没有需要修改的内容',
  });

export type FavoriteCreateInput = z.infer<typeof favoriteCreateSchema>;
export type FavoriteUpdateInput = z.infer<typeof favoriteUpdateSchema>;

export interface DestinationItem {
  id: number;
  name: string;
  cityCode: string;
  province: string | null;
  intro: string | null;
  coverUrl: string | null;
  poiCount: number;
}

export interface PoiCard {
  id: number;
  name: string;
  poiType: string;
  address: string | null;
  openHours: string | null;
  suggestedMinutes: number | null;
  avgCost: string;
  coverUrl: string | null;
  tags: string[];
}

export interface PoiExternalLink {
  platform: string;
  url: string;
  linkType: string;
}

/** 点位图片：来源为第三方实时接口，只用于当前这次渲染，不落库 */
export interface PoiPhoto {
  /** 图片说明，可能为空 */
  title: string | null;
  url: string;
}

/**
 * 列表卡片封面：只给「没有自有封面」的点位实时取一张高德图。
 * 与详情页同一合规口径：只展示，不落库、不缓存。
 */
export interface PoiCoverItem {
  poiId: number;
  url: string;
}

/** 一次最多 6 个点位，避免单次请求打爆高德配额（见 08 §17） */
export const POI_COVER_LIMIT = 6;

export const poiCoversQuerySchema = z.object({
  ids: z
    .string()
    .trim()
    .regex(/^\d+(,\d+)*$/, 'ids 应为逗号分隔的点位 id')
    .refine((value) => value.split(',').length <= POI_COVER_LIMIT, {
      message: `一次最多取 ${POI_COVER_LIMIT} 个点位的封面`,
    }),
});

export interface PoiDetail extends PoiCard {
  destination: { id: number; name: string; cityCode: string };
  links: PoiExternalLink[];
  tips: TipCard[];
  favorited: boolean;
  /** 已审核通过的介绍；未上线为 null（设计 08 §7） */
  intro: string | null;
  /** 实时图片，最多 6 张；获取失败为空数组 */
  photos: PoiPhoto[];
}

export interface FavoriteItem {
  id: number;
  targetType: 'poi' | 'trip';
  targetId: number;
  note: string | null;
  category: string | null;
  createdAt: string;
  title: string;
  subtitle: string | null;
  coverUrl: string | null;
  /** 收藏的是景点/餐饮/住宿；收藏行程时为 null */
  poiType: string | null;
}

export interface TipCard {
  id: number;
  title: string;
  content: string;
  imageUrl: string | null;
}

export interface TagGroupItem {
  id: number;
  name: string;
}

export interface TagGroupsResponse {
  crowd: TagGroupItem[];
  interest: TagGroupItem[];
  pace: TagGroupItem[];
  budget: TagGroupItem[];
}
