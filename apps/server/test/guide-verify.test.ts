import { describe, expect, it } from 'vitest';
import {
  diceCoefficient,
  mapAmapType,
  namesMatch,
  normalizeCity,
  normalizeName,
} from '../src/modules/planning/import/guide-verify.service';

/**
 * 攻略点位核验的判定逻辑。
 * 这些规则直接决定「一个片段会不会被当成地点写进公共内容库」，是回归重点。
 */
describe('normalizeName', () => {
  it('去掉括号说明与全角空白', () => {
    expect(normalizeName('小杨生煎（吴江路店）')).toBe('小杨生煎');
    expect(normalizeName('上海博物馆 (人民广场馆)')).toBe('上海博物馆');
    expect(normalizeName('外滩　')).toBe('外滩');
  });

  it('只去掉片区类后缀，名称主体保留', () => {
    expect(normalizeName('平江历史街区')).toBe('平江');
    // 「博物馆」是名称主体，不能去掉，否则「苏州博物馆」会退化成城市名「苏州」
    expect(normalizeName('苏州博物馆')).toBe('苏州博物馆');
    expect(normalizeName('上海博物馆')).toBe('上海博物馆');
  });
});

describe('normalizeCity', () => {
  it('「上海市」与「上海」视为同一城市', () => {
    expect(normalizeCity('上海市')).toBe('上海');
    expect(normalizeCity('上海')).toBe('上海');
  });
});

describe('namesMatch', () => {
  it('归一化后完全一致视为同一地点', () => {
    expect(namesMatch('外滩', '外滩')).toBe(true);
    expect(namesMatch('上海博物馆（人民广场馆）', '上海博物馆')).toBe(true);
  });

  it('短名包含在长名里且足够长时视为同一地点', () => {
    expect(namesMatch('小杨生煎', '小杨生煎（吴江路店）')).toBe(true);
  });

  it('只有两三个字的短名不靠包含关系放行', () => {
    // 「外滩」与「外滩源」是两个地方，不能因为包含就合并
    expect(namesMatch('外滩', '外滩源')).toBe(false);
  });

  it('描述性片段不能匹配到真实地点', () => {
    expect(namesMatch('百年商业街', '南京路步行街')).toBe(false);
    expect(namesMatch('本帮菜', '老吉士酒家')).toBe(false);
    expect(namesMatch('船划算', '外滩')).toBe(false);
  });

  it('字面相近但确实不同的地名不合并', () => {
    expect(namesMatch('南京路步行街', '南京东路步行街')).toBe(false);
  });
});

describe('diceCoefficient', () => {
  it('完全相同的串系数为 1', () => {
    expect(diceCoefficient('豫园', '豫园')).toBe(1);
  });

  it('无交集时为 0', () => {
    expect(diceCoefficient('外滩', '西湖')).toBe(0);
  });
});

describe('mapAmapType', () => {
  it('风景名胜、体育休闲归为景点', () => {
    expect(mapAmapType('110000')).toBe('sight');
    expect(mapAmapType('110100')).toBe('sight');
    expect(mapAmapType('080300')).toBe('sight');
  });

  it('餐饮归为餐饮、住宿归为住宿', () => {
    expect(mapAmapType('050000')).toBe('food');
    expect(mapAmapType('050100')).toBe('food');
    expect(mapAmapType('100000')).toBe('stay');
  });

  it('购物类等无法归入三类的类型不映射（不入库）', () => {
    expect(mapAmapType('060000')).toBeNull();
    expect(mapAmapType(null)).toBeNull();
  });

  it('只有中文分类文本时按关键词兜底', () => {
    expect(mapAmapType('餐饮服务;中餐厅')).toBe('food');
    expect(mapAmapType('住宿服务;宾馆酒店')).toBe('stay');
  });
});
