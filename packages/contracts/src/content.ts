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
