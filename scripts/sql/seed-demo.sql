-- =====================================================================
-- 开发环境演示数据（可重复执行）
-- 用途：让首页与后续生成链路有内容可看，不是生产数据。
-- 执行：docker cp scripts/sql/seed-demo.sql zhilv-postgres:/tmp/seed.sql
--       docker exec zhilv-postgres psql -U zhilv -d zhilv -f /tmp/seed.sql
-- =====================================================================

-- 长三角 4 城（首期范围，见 PRD 1.2）
insert into destination (city_code, name, province, status, is_hot, sort_order, intro)
select v.city_code, v.name, v.province, 'open', true, v.sort_order, v.intro
  from (values
    ('shanghai', '上海', '上海', 1, '外滩的夜色、梧桐区的街巷，适合第一次来长三角的人。'),
    ('suzhou',   '苏州', '江苏', 2, '园林与水巷，一天能走完古城核心，适合亲子慢游。'),
    ('hangzhou', '杭州', '浙江', 3, '西湖环线加龙井茶山，春秋两季最舒服。'),
    ('nanjing',  '南京', '江苏', 4, '六朝古都，博物馆与民国建筑密度高，适合人文向行程。')
  ) as v(city_code, name, province, sort_order, intro)
 where not exists (select 1 from destination d where d.city_code = v.city_code);

-- 每城少量内容，保证首页「N 个去处」不为 0
insert into poi (destination_id, poi_type, name, address, open_hours, suggested_minutes, avg_cost, status, source, vendor_ref, extra)
select d.id, v.poi_type, v.name, v.address, v.open_hours, v.minutes, v.avg_cost, 'visible', 'manual', v.ref, '{}'::jsonb
  from (values
    ('shanghai', 'sight', '外滩', '黄浦区中山东一路', '全天', 90,  0,    'seed-sh-01'),
    ('shanghai', 'sight', '上海博物馆（人民广场馆）', '黄浦区人民大道201号', '09:00-17:00 周一闭馆', 150, 0, 'seed-sh-02'),
    ('shanghai', 'food',  '南翔小笼（豫园店）', '黄浦区豫园路85号', '10:00-21:00', 60, 45, 'seed-sh-03'),
    ('suzhou',   'sight', '拙政园', '姑苏区东北街178号', '07:30-17:30', 120, 70, 'seed-sz-01'),
    ('suzhou',   'sight', '苏州博物馆', '姑苏区东北街204号', '09:00-17:00 周一闭馆', 120, 0, 'seed-sz-02'),
    ('suzhou',   'food',  '平江路小吃', '姑苏区平江路', '10:00-22:00', 90, 60, 'seed-sz-03'),
    ('hangzhou', 'sight', '西湖（断桥—白堤）', '西湖区北山街', '全天', 180, 0, 'seed-hz-01'),
    ('hangzhou', 'sight', '中国丝绸博物馆', '西湖区玉皇山路73-1号', '09:00-17:00 周一闭馆', 120, 0, 'seed-hz-02'),
    ('hangzhou', 'food',  '知味观（湖滨店）', '上城区仁和路83号', '10:00-21:00', 60, 80, 'seed-hz-03'),
    ('nanjing',  'sight', '南京博物院', '玄武区中山东路321号', '09:00-17:00 周一闭馆', 180, 0, 'seed-nj-01'),
    ('nanjing',  'sight', '总统府', '玄武区长江路292号', '08:30-17:00', 120, 40, 'seed-nj-02'),
    ('nanjing',  'food',  '狮子桥美食街', '鼓楼区湖南路', '10:00-22:00', 90, 70, 'seed-nj-03')
  ) as v(city_code, poi_type, name, address, open_hours, minutes, avg_cost, ref)
  join destination d on d.city_code = v.city_code
 where not exists (select 1 from poi p where p.vendor_ref = v.ref);

-- 首页贴士
insert into tip (title, content, status)
select v.title, v.content, 'online'
  from (values
    ('11 月末的江南怎么穿', '白天 12–16℃，早晚偏凉，建议外套加薄毛衣；博物馆内空调偏冷，可备披肩。'),
    ('博物馆多数周一闭馆', '上海博物馆、苏州博物馆、南京博物院均周一闭馆，排行程时避开。'),
    ('园林建议早上入园', '拙政园 9 点后团队客集中，8 点前后入园体验差别很大。')
  ) as v(title, content)
 where not exists (select 1 from tip t where t.title = v.title);
-- 四域标签（BR-07：人群 / 兴趣 / 节奏 / 预算四域独立）
insert into tag (domain, name, sort_order, status)
select v.domain, v.name, v.sort_order, 'active'
  from (values
    ('crowd',    '亲子',     1),
    ('crowd',    '情侣',     2),
    ('crowd',    '朋友',     3),
    ('crowd',    '独自',     4),
    ('crowd',    '带长辈',   5),
    ('interest', '美食',     1),
    ('interest', '人文',     2),
    ('interest', '自然',     3),
    ('interest', '亲子乐园', 4),
    ('interest', '夜景',     5),
    ('interest', '购物',     6),
    ('interest', '摄影',     7),
    ('pace',     '慢节奏',   1),
    ('pace',     '适中',     2),
    ('pace',     '紧凑',     3),
    ('budget',   '经济',     1),
    ('budget',   '舒适',     2),
    ('budget',   '品质',     3)
  ) as v(domain, name, sort_order)
 where not exists (select 1 from tag t where t.domain = v.domain and t.name = v.name);
-- 每城补足生成所需点位：景点 >=4、餐饮 >=3、住宿 >=2
insert into poi (destination_id, poi_type, name, address, open_hours, suggested_minutes, avg_cost, status, source, vendor_ref, extra)
select d.id, v.poi_type, v.name, v.address, v.open_hours, v.minutes, v.avg_cost, 'visible', 'manual', v.ref, '{}'::jsonb
  from (values
    ('shanghai', 'sight', '豫园', '黄浦区福佑路168号', '08:45-16:45', 90, 40, 'seed-sh-04'),
    ('shanghai', 'sight', '武康路历史街区', '徐汇区武康路', '全天', 120, 0, 'seed-sh-05'),
    ('shanghai', 'sight', '上海科技馆', '浦东新区世纪大道2000号', '09:00-17:00 周一闭馆', 180, 45, 'seed-sh-06'),
    ('shanghai', 'sight', '田子坊', '黄浦区泰康路210弄', '10:00-22:00', 90, 0, 'seed-sh-07'),
    ('shanghai', 'food',  '小杨生煎（吴江路店）', '静安区吴江路', '07:00-21:00', 45, 35, 'seed-sh-08'),
    ('shanghai', 'food',  '老吉士酒家', '徐汇区天平路41号', '11:00-21:00', 90, 150, 'seed-sh-09'),
    ('shanghai', 'stay',  '如家精选（人民广场店）', '黄浦区西藏中路', '全天', 0, 320, 'seed-sh-10'),
    ('shanghai', 'stay',  '外滩茂悦大酒店', '虹口区黄浦路199号', '全天', 0, 980, 'seed-sh-11'),

    ('suzhou',   'sight', '狮子林', '姑苏区园林路23号', '07:30-17:30', 90, 40, 'seed-sz-04'),
    ('suzhou',   'sight', '平江历史街区', '姑苏区平江路', '全天', 120, 0, 'seed-sz-05'),
    ('suzhou',   'sight', '虎丘', '姑苏区虎丘山门内8号', '07:30-17:30', 150, 70, 'seed-sz-06'),
    ('suzhou',   'sight', '金鸡湖景区', '工业园区星港街', '全天', 120, 0, 'seed-sz-07'),
    ('suzhou',   'food',  '同得兴面馆', '姑苏区十全街624号', '06:30-14:00', 45, 40, 'seed-sz-08'),
    ('suzhou',   'food',  '松鹤楼（观前店）', '姑苏区观前街', '10:30-21:00', 90, 120, 'seed-sz-09'),
    ('suzhou',   'stay',  '全季酒店（观前街店）', '姑苏区观前街', '全天', 0, 360, 'seed-sz-10'),
    ('suzhou',   'stay',  '苏州书香府邸酒店', '姑苏区平江路', '全天', 0, 880, 'seed-sz-11'),

    ('hangzhou', 'sight', '灵隐寺', '西湖区法云弄1号', '07:00-18:00', 150, 75, 'seed-hz-04'),
    ('hangzhou', 'sight', '河坊街', '上城区河坊街', '全天', 90, 0, 'seed-hz-05'),
    ('hangzhou', 'sight', '西溪湿地', '西湖区天目山路518号', '08:00-17:30', 180, 80, 'seed-hz-06'),
    ('hangzhou', 'sight', '龙井村茶园', '西湖区龙井村', '全天', 120, 0, 'seed-hz-07'),
    ('hangzhou', 'food',  '外婆家（湖滨店）', '上城区湖滨路', '10:30-21:00', 75, 70, 'seed-hz-08'),
    ('hangzhou', 'food',  '新白鹿餐厅', '上城区延安路', '10:30-21:00', 75, 60, 'seed-hz-09'),
    ('hangzhou', 'stay',  '全季酒店（西湖店）', '上城区解放路', '全天', 0, 380, 'seed-hz-10'),
    ('hangzhou', 'stay',  '西湖国宾馆', '西湖区杨公堤18号', '全天', 0, 1180, 'seed-hz-11'),

    ('nanjing',  'sight', '中山陵', '玄武区石象路7号', '08:30-17:00 周一闭馆', 150, 0, 'seed-nj-04'),
    ('nanjing',  'sight', '夫子庙秦淮风光带', '秦淮区贡院街', '全天', 120, 0, 'seed-nj-05'),
    ('nanjing',  'sight', '明孝陵', '玄武区明陵路', '06:30-18:00', 150, 70, 'seed-nj-06'),
    ('nanjing',  'sight', '先锋书店（五台山店）', '鼓楼区广州路173号', '10:00-22:00', 60, 0, 'seed-nj-07'),
    ('nanjing',  'food',  '南京大牌档（德基店）', '秦淮区中山南路', '10:30-21:00', 90, 90, 'seed-nj-08'),
    ('nanjing',  'food',  '鸭血粉丝汤（老门东）', '秦淮区老门东', '09:00-21:00', 45, 30, 'seed-nj-09'),
    ('nanjing',  'stay',  '南京中心大酒店', '玄武区中山路75号', '全天', 0, 420, 'seed-nj-10'),
    ('nanjing',  'stay',  '颐和公馆', '鼓楼区江苏路3号', '全天', 0, 1280, 'seed-nj-11')
  ) as v(city_code, poi_type, name, address, open_hours, minutes, avg_cost, ref)
  join destination d on d.city_code = v.city_code
 where not exists (select 1 from poi p where p.vendor_ref = v.ref);
-- ============ M15 标签：给点位打四域标签（可重复执行）============
insert into poi_tag (poi_id, tag_id)
select p.id, tg.id
  from (values
    ('seed-sh-01','夜景'), ('seed-sh-01','人文'), ('seed-sh-01','情侣'),
    ('seed-sh-02','人文'), ('seed-sh-02','亲子'),
    ('seed-sh-03','美食'), ('seed-sh-03','经济'),
    ('seed-sh-04','人文'), ('seed-sh-04','亲子'), ('seed-sh-04','慢节奏'),
    ('seed-sh-05','人文'), ('seed-sh-05','摄影'), ('seed-sh-05','慢节奏'),
    ('seed-sh-06','亲子'), ('seed-sh-06','亲子乐园'),
    ('seed-sh-07','购物'), ('seed-sh-07','摄影'), ('seed-sh-07','朋友'),
    ('seed-sh-08','美食'), ('seed-sh-08','经济'),
    ('seed-sh-09','美食'), ('seed-sh-09','品质'),

    ('seed-sz-01','人文'), ('seed-sz-01','亲子'), ('seed-sz-01','慢节奏'),
    ('seed-sz-02','人文'), ('seed-sz-02','亲子'),
    ('seed-sz-03','美食'), ('seed-sz-03','人文'),
    ('seed-sz-04','亲子'), ('seed-sz-04','人文'),
    ('seed-sz-05','人文'), ('seed-sz-05','慢节奏'), ('seed-sz-05','摄影'),
    ('seed-sz-06','人文'), ('seed-sz-06','自然'),
    ('seed-sz-07','夜景'), ('seed-sz-07','情侣'), ('seed-sz-07','朋友'),
    ('seed-sz-08','美食'), ('seed-sz-08','经济'),
    ('seed-sz-09','美食'), ('seed-sz-09','品质'),

    ('seed-hz-01','自然'), ('seed-hz-01','情侣'), ('seed-hz-01','慢节奏'),
    ('seed-hz-02','人文'), ('seed-hz-02','亲子'),
    ('seed-hz-03','美食'), ('seed-hz-03','经济'),
    ('seed-hz-04','人文'), ('seed-hz-04','自然'),
    ('seed-hz-05','购物'), ('seed-hz-05','美食'), ('seed-hz-05','人文'),
    ('seed-hz-06','自然'), ('seed-hz-06','亲子'), ('seed-hz-06','慢节奏'),
    ('seed-hz-07','自然'), ('seed-hz-07','慢节奏'), ('seed-hz-07','摄影'),
    ('seed-hz-08','美食'), ('seed-hz-08','经济'),
    ('seed-hz-09','美食'), ('seed-hz-09','经济'),

    ('seed-nj-01','人文'), ('seed-nj-01','亲子'),
    ('seed-nj-02','人文'),
    ('seed-nj-03','美食'), ('seed-nj-03','经济'),
    ('seed-nj-04','人文'), ('seed-nj-04','自然'),
    ('seed-nj-05','人文'), ('seed-nj-05','夜景'), ('seed-nj-05','美食'),
    ('seed-nj-06','人文'), ('seed-nj-06','自然'),
    ('seed-nj-07','人文'), ('seed-nj-07','摄影'), ('seed-nj-07','慢节奏'),
    ('seed-nj-08','美食'), ('seed-nj-08','经济'),
    ('seed-nj-09','美食'), ('seed-nj-09','经济')
  ) as v(ref, tag_name)
  join poi p on p.vendor_ref = v.ref
  join tag tg on tg.name = v.tag_name
 where not exists (select 1 from poi_tag pt where pt.poi_id = p.id and pt.tag_id = tg.id);

-- ============ M15 推荐理由规则（标签组合 → 固定短句）============
insert into reason_rule (combo, reason_text, priority, status)
select v.combo::jsonb, v.text, v.priority, 'active'
  from (values
    ('{"crowd":["亲子"],"interest":["人文"]}', '亲子友好的人文选择', 30),
    ('{"crowd":["亲子"],"interest":["亲子乐园"]}', '孩子能玩一下午的地方', 30),
    ('{"crowd":["亲子"]}', '适合带孩子', 20),
    ('{"crowd":["情侣"],"interest":["夜景"]}', '适合两人一起的夜景', 30),
    ('{"crowd":["情侣"]}', '适合两个人慢慢逛', 20),
    ('{"interest":["人文"]}', '人文密度高', 10),
    ('{"interest":["自然"]}', '自然风景为主', 10),
    ('{"interest":["美食"]}', '本地风味', 10),
    ('{"interest":["摄影"]}', '出片率高', 10),
    ('{"pace":["慢节奏"]}', '节奏轻松，不赶时间', 5)
  ) as v(combo, text, priority)
 where not exists (select 1 from reason_rule r where r.reason_text = v.text);
-- ============ M12 贴士挂载（可重复执行）============
insert into tip_target (tip_id, target_type, target_id)
select t.id, 'destination', d.id
  from (values
    ('11 月末的江南怎么穿', 'shanghai'),
    ('11 月末的江南怎么穿', 'suzhou'),
    ('博物馆多数周一闭馆', 'shanghai'),
    ('博物馆多数周一闭馆', 'suzhou'),
    ('博物馆多数周一闭馆', 'nanjing'),
    ('园林建议早上入园', 'suzhou')
  ) as v(tip_title, city_code)
  join tip t on t.title = v.tip_title
  join destination d on d.city_code = v.city_code
 where not exists (
   select 1 from tip_target x
    where x.tip_id = t.id and x.target_type = 'destination' and x.target_id = d.id
 );

-- 点位级挂载必须用 poi.id，不能用 destination.id（两者数值会撞车）
insert into tip_target (tip_id, target_type, target_id)
select t.id, 'poi', p.id
  from (values
    ('园林建议早上入园', 'seed-sz-01')
  ) as v(tip_title, poi_ref)
  join tip t on t.title = v.tip_title
  join poi p on p.vendor_ref = v.poi_ref
 where not exists (
   select 1 from tip_target x
    where x.tip_id = t.id and x.target_type = 'poi' and x.target_id = p.id
 );
-- ============ 城市封面（静态资源在 apps/web/public/covers）============
update destination set cover_url = case city_code
    when 'shanghai' then '/covers/shanghai.jpg'
    when 'suzhou'   then '/covers/suzhou.jpg'
    when 'hangzhou' then '/covers/hangzhou.jpg'
    when 'nanjing'  then '/covers/nanjing.jpg'
    else cover_url
  end
 where city_code in ('shanghai', 'suzhou', 'hangzhou', 'nanjing');

-- ============ 景点封面（静态资源在 apps/web/public/poi）============
update poi set cover_url='/poi/1.jpg' where id=1;
update poi set cover_url='/poi/2.jpg' where id=2;
update poi set cover_url='/poi/3.jpg' where id=3;
update poi set cover_url='/poi/4.jpg' where id=4;
update poi set cover_url='/poi/5.jpg' where id=5;
update poi set cover_url='/poi/7.jpg' where id=7;
update poi set cover_url='/poi/10.jpg' where id=10;
update poi set cover_url='/poi/11.jpg' where id=11;
update poi set cover_url='/poi/13.jpg' where id=13;
update poi set cover_url='/poi/14.jpg' where id=14;
update poi set cover_url='/poi/15.jpg' where id=15;
update poi set cover_url='/poi/16.jpg' where id=16;
update poi set cover_url='/poi/21.jpg' where id=21;
update poi set cover_url='/poi/22.jpg' where id=22;
update poi set cover_url='/poi/23.jpg' where id=23;
update poi set cover_url='/poi/24.jpg' where id=24;
update poi set cover_url='/poi/29.jpg' where id=29;
update poi set cover_url='/poi/30.jpg' where id=30;
update poi set cover_url='/poi/31.jpg' where id=31;
update poi set cover_url='/poi/32.jpg' where id=32;
update poi set cover_url='/poi/37.jpg' where id=37;
update poi set cover_url='/poi/38.jpg' where id=38;
update poi set cover_url='/poi/39.jpg' where id=39;

-- ============ 城市中心坐标（天气查询用）============
update destination set center_lat = 31.2304, center_lng = 121.4737 where city_code = 'shanghai';
update destination set center_lat = 30.2741, center_lng = 120.1551 where city_code = 'hangzhou';
update destination set center_lat = 31.2989, center_lng = 120.5853 where city_code = 'suzhou';
update destination set center_lat = 32.0603, center_lng = 118.7969 where city_code = 'nanjing';