# 城市封面图片来源

本目录图片用于本地演示，均取自 Wikimedia Commons，遵循各自的授权条款。
上线前请替换为自有素材或已获授权的商用图片。

| 文件 | 城市 | 原始文件 | 作者 | 授权 |
|---|---|---|---|---|
| `shanghai.jpg` | 上海 | [Shanghai skyline from the bund.jpg](https://commons.wikimedia.org/wiki/File:Shanghai_skyline_from_the_bund.jpg) | pxfuel（CC0 图库） | CC0 |
| `suzhou.jpg` | 苏州 | [Classical Gardens of Suzhou pavilion, August 2016.jpg](https://commons.wikimedia.org/wiki/File:Classical_Gardens_of_Suzhou_pavilion,_August_2016.jpg) | Jason Zhang | CC0 |
| `hangzhou.jpg` | 杭州 | [West lake and Leifeng pagoda -Hangzhou-China - panoramio.jpg](https://commons.wikimedia.org/wiki/File:West_lake_and_Leifeng_pagoda_-Hangzhou-China_-_panoramio.jpg) | Haluk Comertel | CC BY 3.0 |
| `nanjing.jpg` | 南京 | [Confucius Temple and Qinhuai River, Nanjing Night.jpg](https://commons.wikimedia.org/wiki/File:Confucius_Temple_and_Qinhuai_River,_Nanjing_Night.jpg) | Dick Rochester | CC BY-SA 2.0 |

## 授权说明

- **CC0**：可自由使用，无需署名。
- **CC BY 3.0 / CC BY-SA 2.0**：需署名作者、注明授权协议；CC BY-SA 还要求衍生作品同协议共享。
  本目录已按上述要求标注；若在对外产品中使用，请在「关于」或版权页保留同等信息。

## 替换方法

1. 新图放到 `apps/web/public/covers/`，保持文件名，或同步修改 `destination.cover_url`。
2. 建议宽 1200px 左右、横构图（约 16:9），单张控制在 300KB 内。
3. 前端按 `object-fit: cover` 裁切，任意比例都能铺满卡片。
4. 若某城市没有封面（`cover_url` 为空）或图片加载失败，卡片会自动回退为渐变色块。