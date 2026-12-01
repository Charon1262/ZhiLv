import { Global, Module } from '@nestjs/common';
import { OpenMeteoService } from './open-meteo.service';
import { WeatherService } from './weather.service';

/**
 * 天气能力。全局导出，内容域与行程域都可以直接用，避免重复注册。
 */
@Global()
@Module({
  providers: [OpenMeteoService, WeatherService],
  exports: [OpenMeteoService, WeatherService],
})
export class WeatherModule {}