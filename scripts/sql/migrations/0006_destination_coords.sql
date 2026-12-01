-- =====================================================================
-- 知旅 · 0006 补齐城市中心坐标
--
-- 天气按经纬度查询（Open-Meteo），城市坐标是前提。
-- 坐标为各市行政中心附近的公开位置，精度到 4 位小数（约 11 米），
-- 对天气查询（分辨率数公里）完全够用。
-- =====================================================================

update destination set center_lat = 31.2304, center_lng = 121.4737 where city_code = 'shanghai';
update destination set center_lat = 30.2741, center_lng = 120.1551 where city_code = 'hangzhou';
update destination set center_lat = 31.2989, center_lng = 120.5853 where city_code = 'suzhou';
update destination set center_lat = 32.0603, center_lng = 118.7969 where city_code = 'nanjing';