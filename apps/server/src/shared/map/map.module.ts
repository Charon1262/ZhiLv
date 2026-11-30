import { Global, Module } from '@nestjs/common';
import { AmapGeocodeService } from './amap-geocode.service';
import { AmapPoiService } from './amap-poi.service';
import { TransportService } from './transport.service';

/** 地图能力：坐标补全与交通耗时估算（未配置 AMAP_KEY 时降级为本地估算） */
@Global()
@Module({
  providers: [TransportService, AmapGeocodeService, AmapPoiService],
  exports: [TransportService, AmapGeocodeService, AmapPoiService],
})
export class MapModule {}