import { Global, Module } from '@nestjs/common';
import { AmapGeocodeService } from './amap-geocode.service';
import { AmapPhotoService } from './amap-photo.service';
import { AmapPoiService } from './amap-poi.service';
import { TransportService } from './transport.service';

/** 地图能力：坐标补全、交通耗时估算、图片实时展示（未配置 AMAP_KEY 时各项降级） */
@Global()
@Module({
  providers: [TransportService, AmapGeocodeService, AmapPoiService, AmapPhotoService],
  exports: [TransportService, AmapGeocodeService, AmapPoiService, AmapPhotoService],
})
export class MapModule {}
