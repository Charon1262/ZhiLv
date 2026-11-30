import { describe, expect, it } from 'vitest';
import { parseCsv } from '../src/modules/content/csv';

/**
 * 这些用例都来自「运营从 Excel 导出再改」的真实情形：
 * 带 BOM、字段里有逗号、引号转义、空行、Windows 换行。
 */
describe('parseCsv', () => {
  it('解析最基本的两行', () => {
    const rows = parseCsv('城市,名称\n上海,外滩');
    expect(rows).toEqual([
      ['城市', '名称'],
      ['上海', '外滩'],
    ]);
  });

  it('字段内有逗号时不会拆开', () => {
    const rows = parseCsv('城市,地址\n苏州,"姑苏区, 东北街178号"');
    expect(rows[1]).toEqual(['苏州', '姑苏区, 东北街178号']);
  });

  it('双引号转义为单个引号', () => {
    const rows = parseCsv('名称,备注\n某店,"招牌叫 ""老味道"" 的那家"');
    expect(rows[1][1]).toBe('招牌叫 "老味道" 的那家');
  });

  it('去除 Excel 常见 BOM', () => {
    const rows = parseCsv('\uFEFF城市,名称\n杭州,西湖');
    expect(rows[0][0]).toBe('城市');
  });

  it('兼容 Windows 换行与单独的回车', () => {
    expect(parseCsv('a,b\r\nc,d').length).toBe(2);
    expect(parseCsv('a,b\rc,d').length).toBe(2);
  });

  it('跳过空行与全空白行', () => {
    const rows = parseCsv('城市,名称\n\n   ,  \n杭州,西湖\n');
    expect(rows).toEqual([
      ['城市', '名称'],
      ['杭州', '西湖'],
    ]);
  });

  it('字段内的换行保留在引号里', () => {
    const rows = parseCsv('名称,说明\n某馆,"第一行\n第二行"');
    expect(rows[1][1]).toBe('第一行\n第二行');
  });

  it('最后一列无结尾换行也能收尾', () => {
    const rows = parseCsv('a,b\nc,d');
    expect(rows[1]).toEqual(['c', 'd']);
  });

  it('空字符串得到空数组', () => {
    expect(parseCsv('')).toEqual([]);
  });

  it('缺少列的行不会被丢弃（交给导入校验报错）', () => {
    const rows = parseCsv('城市,名称,地址\n杭州,西湖');
    expect(rows[1]).toEqual(['杭州', '西湖']);
  });
});
