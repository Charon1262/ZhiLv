/**
 * 极简 CSV 解析：支持引号包裹、字段内逗号、双引号转义（""）。
 * 不引第三方库——运营从 Excel 导出的 CSV 就这几种情况，
 * 但也不能用 split(',') 糊弄，否则「上海, 苏州」这种字段必炸。
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let index = 0;

  // 统一换行，去掉 BOM（Excel 导出常带）
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  while (index < input.length) {
    const char = input[index];

    if (inQuotes) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      index += 1;
      continue;
    }

    if (char === ',') {
      row.push(field);
      field = '';
      index += 1;
      continue;
    }

    if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      index += 1;
      continue;
    }

    field += char;
    index += 1;
  }

  // 收尾：最后一个字段/行
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((line) => line.some((cell) => cell.trim().length > 0));
}
