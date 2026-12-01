import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import type {
  DestinationItem,
  DestinationWeather,
  PoiCard,
  PoiDetail,
  TagGroupsResponse,
} from '@zhilv/contracts';
import { BrowseService } from './browse.service';
import { WeatherService } from '../../shared/weather/weather.service';

/** M11 内容浏览：未登录可看列表与详情，登录后详情带收藏状态 */
@Controller('v1')
export class BrowseController {
  constructor(
    private readonly browse: BrowseService,
    private readonly weather: WeatherService,
  ) {}

  @Get('destinations')
  destinations(): Promise<DestinationItem[]> {
    return this.browse.listDestinations();
  }

  @Get('destinations/:id/pois')
  pois(
    @Param('id', ParseIntPipe) destinationId: number,
    @Query('type') type?: string,
  ): Promise<PoiCard[]> {
    return this.browse.listPois(destinationId, type);
  }

  @Get('pois/:id')
  poi(@Param('id', ParseIntPipe) poiId: number): Promise<PoiDetail> {
    return this.browse.getPoi(poiId);
  }

  /** 城市天气：支持按 id 或城市名查询，行程页用城市名 */
  @Get('weather')
  currentWeather(
    @Query('destinationId') destinationId?: string,
    @Query('city') city?: string,
  ): Promise<DestinationWeather> {
    const id = destinationId ? Number(destinationId) : undefined;
    return this.weather.get({ destinationId: Number.isInteger(id) ? id : undefined, city });
  }

  @Get('tags')
  tags(): Promise<TagGroupsResponse> {
    return this.browse.listTags();
  }
}