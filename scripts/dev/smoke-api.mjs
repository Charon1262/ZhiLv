#!/usr/bin/env node
/**
 * 关键路径冒烟测试（需要服务已启动：scripts\dev.ps1）。
 *
 *   node scripts/dev/smoke-api.mjs
 *
 * 覆盖：登录 → 行程列表/详情 → 行前准备勾选 → 内容详情 → 收藏增删
 *       → 生成行程（异步轮询）→ 删除 → 恢复 → 清理
 *
 * 不依赖测试框架，失败即以非 0 退出，供本地或 CI 直接调用。
 */

const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3000/api/v1';
const PHONE = process.env.SMOKE_PHONE ?? '13600002002';
const CODE = process.env.SMOKE_CODE ?? '123456';
const AGREEMENT = process.env.SMOKE_AGREEMENT ?? '2026-11';

let passed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failures.push(`${name}${detail ? `：${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? `：${detail}` : ''}`);
  }
}

async function call(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { raw: text };
  }
  return { status: response.status, payload };
}

/** 业务失败统一是 code !== 0，这里把它变成可读错误 */
function dataOf(result, label) {
  if (result.status >= 400 || result.payload?.code !== 0) {
    throw new Error(
      `${label} 失败：HTTP ${result.status} code=${result.payload?.code} ${result.payload?.message ?? ''}`,
    );
  }
  return result.payload.data;
}

/** 已删除的行程应当查不到：状态码报错或业务码非 0 */
async function isGone(path, token) {
  const result = await call('GET', path, { token });
  return result.status >= 400 || result.payload?.code !== 0;
}

async function waitForTask(taskId, token, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await call('GET', `/tasks/${taskId}`, { token });
    const task = dataOf(result, '查询任务');
    if (task.status === 'succeeded') return task;
    if (task.status === 'failed' || task.status === 'cancelled') {
      throw new Error(`生成任务未成功：${task.error?.message ?? task.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('生成任务超时');
}

async function main() {
  console.log(`冒烟测试目标：${BASE}\n`);

  // ---------- 1. 登录 ----------
  console.log('[1] 登录');
  const login = await call('POST', '/auth/login', {
    body: { phone: PHONE, code: CODE, agreementVersion: AGREEMENT },
  });
  const session = dataOf(login, '登录');
  const token = session.token;
  check('返回 token', typeof token === 'string' && token.length > 0);
  check('返回用户信息', Boolean(session.user?.id));

  // ---------- 2. 行程列表与详情 ----------
  console.log('[2] 行程列表 / 详情');
  const trips = dataOf(await call('GET', '/trips', { token }), '行程列表');
  check('列表是数组', Array.isArray(trips));
  check('列表不为空', trips.length > 0, `实际 ${trips.length} 条`);

  const tripId = trips[0]?.id;
  const detail = dataOf(await call('GET', `/trips/${tripId}`, { token }), '行程详情');
  check('详情含天与节点', Array.isArray(detail.days) && detail.days.length > 0);
  const nodeCount = detail.days.reduce((sum, day) => sum + (day.nodes?.length ?? 0), 0);
  check('节点数大于 0', nodeCount > 0, `实际 ${nodeCount}`);

  // ---------- 3. 行前准备清单 ----------
  console.log('[3] 行前准备清单');
  const checklist = dataOf(await call('GET', `/trips/${tripId}/checklist`, { token }), '清单');
  check('清单有分组', Array.isArray(checklist.groups) && checklist.groups.length > 0);
  check('总数与分组一致', checklist.total === checklist.groups.flatMap((g) => g.items).length);

  const firstItem = checklist.groups.flatMap((g) => g.items)[0];
  const toggleOn = await call('PATCH', `/trips/${tripId}/checklist/${firstItem.id}`, {
    token,
    body: { checked: true },
  });
  check('勾选成功', toggleOn.payload?.code === 0);
  const afterOn = dataOf(await call('GET', `/trips/${tripId}/checklist`, { token }), '清单复查');
  const target = afterOn.groups.flatMap((g) => g.items).find((item) => item.id === firstItem.id);
  check('勾选状态已持久化', target?.checked === true);

  await call('PATCH', `/trips/${tripId}/checklist/${firstItem.id}`, {
    token,
    body: { checked: false },
  });
  const afterOff = dataOf(await call('GET', `/trips/${tripId}/checklist`, { token }), '清单还原');
  const restored = afterOff.groups.flatMap((g) => g.items).find((item) => item.id === firstItem.id);
  check('取消勾选已持久化', restored?.checked === false);

  // ---------- 4. 内容详情 ----------
  console.log('[4] 内容详情');
  const poiId = detail.days[0].nodes[0].poiId;
  const poi = dataOf(await call('GET', `/pois/${poiId}`, { token }), '内容详情');
  check('返回名称与所属城市', Boolean(poi.name && poi.destination?.name));
  check('含外部链接字段', Array.isArray(poi.links));

  // ---------- 5. 收藏增删 ----------
  console.log('[5] 收藏');
  const before = dataOf(await call('GET', '/favorites', { token }), '收藏列表');
  const alreadyFavorited = before.some((item) => item.targetType === 'poi' && item.targetId === poiId);
  if (alreadyFavorited) {
    console.log('  - 该内容已在收藏中，跳过写入（避免留下测试数据）');
  } else {
    const created = dataOf(
      await call('POST', '/favorites', { token, body: { targetType: 'poi', targetId: poiId } }),
      '添加收藏',
    );
    check('添加收藏返回 id', Boolean(created.id));
    const removed = await call('DELETE', `/favorites/${created.id}`, { token });
    check('取消收藏成功', removed.payload?.code === 0);
  }

  // ---------- 6. 生成行程（异步） ----------
  console.log('[6] 生成行程（异步任务）');
  const generate = await call('POST', '/trips/generate', {
    token,
    body: {
      source: 'form',
      condition: {
        destinations: ['苏州'],
        startDate: new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10),
        dayCount: 2,
        travelers: { adults: 2, children: 0, elders: 0 },
        budgetAmount: '3000',
      },
    },
  });
  check('返回 202 与 taskId', generate.status === 202 && Boolean(generate.payload?.data?.taskId));

  const task = await waitForTask(generate.payload.data.taskId, token);
  check('任务完成并给出 tripId', Boolean(task.result?.tripId ?? task.tripId));
  const newTripId = task.result?.tripId ?? task.tripId;

  const newDetail = dataOf(await call('GET', `/trips/${newTripId}`, { token }), '新行程详情');
  const generatedNodes = newDetail.days.reduce((sum, day) => sum + (day.nodes?.length ?? 0), 0);
  check('新行程有节点', generatedNodes > 0, `实际 ${generatedNodes}`);
  check('新行程天数正确', newDetail.days.length === 2, `实际 ${newDetail.days.length}`);

  // ---------- 7. 删除与恢复 ----------
  console.log('[7] 删除与恢复');
  const removed = await call('DELETE', `/trips/${newTripId}`, { token });
  check('删除成功', removed.payload?.code === 0);

  check('删除后详情不可访问', await isGone(`/trips/${newTripId}`, token));

  const deletedList = dataOf(await call('GET', '/trips/deleted', { token }), '最近删除');
  check('出现在最近删除列表', deletedList.some((item) => item.id === newTripId));

  const restore = await call('POST', `/trips/${newTripId}/restore`, { token });
  check('恢复成功', restore.payload?.code === 0);

  const afterRestore = dataOf(await call('GET', `/trips/${newTripId}`, { token }), '恢复后详情');
  check('恢复后可以访问', afterRestore.id === newTripId);

  // ---------- 8. 清理 ----------
  console.log('[8] 清理测试数据');
  await call('DELETE', `/trips/${newTripId}`, { token });
  check('测试行程已删除', await isGone(`/trips/${newTripId}`, token));

  console.log(`\n通过 ${passed} 项${failures.length ? `，失败 ${failures.length} 项` : ''}`);
  if (failures.length) {
    console.log('\n失败明细：');
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(`\n冒烟测试中断：${error.message}`);
  process.exit(1);
});
