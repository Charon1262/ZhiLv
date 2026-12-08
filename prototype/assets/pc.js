/* ===========================================================
   知旅原型 · PC 查看端（只读，无编辑入口）
   =========================================================== */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const money = (n) => "¥" + Number(n).toLocaleString("zh-CN");

const KIND = { sight: "景点", food: "餐饮", stay: "住宿", move: "交通" };

const BUDGET = 3600;
const DAYS = [
  {
    label: "D1",
    city: "上海",
    date: "11月28日 周五",
    items: [
      { time: "09:00", name: "上海博物馆", kind: "sight", dur: "2.5 小时", cost: 0, verified: true, reason: "亲子友好 · 室内", open: "09:00–17:00（周一闭馆）", transport: "步行 12 分钟（预估）" },
      { time: "12:30", name: "老吉士酒家", kind: "food", dur: "1.2 小时", cost: 260, verified: false, reason: "本帮菜 · 适合家庭", open: "11:00–21:00", transport: "打车 15 分钟（预估）" },
      { time: "14:00", name: "武康路历史街区", kind: "sight", dur: "2 小时", cost: 0, verified: false, reason: "人文 · 步行少", open: "全天开放", transport: "步行 8 分钟（预估）" },
      { time: "18:00", name: "南翔小笼（豫园店）", kind: "food", dur: "1.5 小时", cost: 220, verified: false, reason: "小吃 · 人均 70", open: "10:00–20:30", transport: "打车 20 分钟（预估）" },
      { time: "19:40", name: "外滩", kind: "sight", dur: "1 小时", cost: 0, verified: false, reason: "夜景 · 步行 10 分钟可达", open: "全天开放", transport: "步行 10 分钟（预估）" },
      { time: "21:00", name: "外滩精品民宿", kind: "stay", dur: "整晚", cost: 900, verified: false, reason: "近外滩 · 家庭房", open: "入住 14:00 后", transport: "" },
      { time: "全日", name: "市内交通（地铁 + 打车）", kind: "move", dur: "—", cost: 80, verified: false, reason: "", open: "", transport: "" },
    ],
  },
  {
    label: "D2",
    city: "上海 → 苏州",
    date: "11月29日 周六",
    items: [
      { time: "09:30", name: "高铁 上海 → 苏州", kind: "move", dur: "0.5 小时", cost: 120, verified: true, reason: "", open: "", transport: "虹桥站发车" },
      { time: "11:00", name: "平江路历史街区", kind: "sight", dur: "1.5 小时", cost: 0, verified: false, reason: "人文 · 慢节奏", open: "全天开放", transport: "步行 10 分钟（预估）" },
      { time: "13:00", name: "松鹤楼（观前街店）", kind: "food", dur: "1.5 小时", cost: 320, verified: false, reason: "苏帮菜 · 老字号", open: "10:30–21:00", transport: "打车 12 分钟（预估）" },
      { time: "15:00", name: "苏州博物馆", kind: "sight", dur: "2.5 小时", cost: 0, verified: true, reason: "亲子友好 · 需提前预约", open: "09:00–17:00（周一闭馆）", transport: "步行 15 分钟（预估）" },
      { time: "18:30", name: "山塘街小吃", kind: "food", dur: "1.5 小时", cost: 240, verified: false, reason: "小吃 · 夜市", open: "17:00–22:00", transport: "打车 10 分钟（预估）" },
      { time: "20:30", name: "平江路精品民宿", kind: "stay", dur: "整晚", cost: 620, verified: false, reason: "已自动降档 · 节省 ¥420", open: "入住 14:00 后", transport: "" },
      { time: "全日", name: "市内交通（地铁 + 打车）", kind: "move", dur: "—", cost: 60, verified: false, reason: "", open: "", transport: "" },
    ],
  },
  {
    label: "D3",
    city: "苏州",
    date: "11月30日 周日",
    items: [
      { time: "09:00", name: "拙政园", kind: "sight", dur: "2 小时", cost: 210, verified: true, reason: "园林 · 早上人少", open: "07:30–17:30", transport: "步行 18 分钟（预估）" },
      { time: "12:00", name: "吴门人家", kind: "food", dur: "1.2 小时", cost: 180, verified: false, reason: "苏帮菜 · 人均 60", open: "11:00–21:00", transport: "打车 10 分钟（预估）" },
      { time: "14:30", name: "高铁 苏州 → 上海", kind: "move", dur: "0.5 小时", cost: 120, verified: true, reason: "", open: "", transport: "苏州站发车" },
      { time: "全日", name: "市内交通", kind: "move", dur: "—", cost: 40, verified: false, reason: "", open: "", transport: "" },
    ],
  },
];

function total() {
  return DAYS.reduce((s, d) => s + d.items.reduce((x, i) => x + i.cost, 0), 0);
}
function dayCost(day) {
  return day.items.reduce((s, i) => s + i.cost, 0);
}
function category() {
  const out = { stay: 0, food: 0, sight: 0, move: 0 };
  DAYS.forEach((d) => d.items.forEach((i) => (out[i.kind] += i.cost)));
  return out;
}

/* ---------- 渲染 ---------- */
function renderSummary() {
  const spent = total();
  const left = BUDGET - spent;
  const pct = Math.min(100, Math.round((spent / BUDGET) * 100));
  const cat = category();

  $("#budgetBody").innerHTML = `
    <div class="row-between" style="align-items:flex-end">
      <div>
        <div class="tiny muted">已用 / 预算</div>
        <div class="budget-used">${money(spent)}</div>
      </div>
      <div style="text-align:right">
        <div class="tiny muted">剩余</div>
        <div class="strong num" style="font-size:15px;color:var(--ok)">${money(left)}</div>
      </div>
    </div>
    <div class="budget-track"><div class="budget-fill" style="width:${pct}%"></div></div>
    <div class="budget-split">
      <span>住宿 <b>${money(cat.stay)}</b></span>
      <span>餐饮 <b>${money(cat.food)}</b></span>
      <span>门票 <b>${money(cat.sight)}</b></span>
      <span>交通 <b>${money(cat.move)}</b></span>
    </div>
    <div style="margin-top:14px;padding:10px 12px;border-radius:10px;background:#fbf7f1;border:1px dashed #ecd9c0;font-size:11.5px;line-height:1.6;color:#8a6134">
      降档记录：为控制预算，已将 D2 住宿由 4 星酒店（¥1,040）改为平江路精品民宿（¥620），节省 ¥420。
    </div>`;

  const rows = [
    { ok: true, name: "预算", text: `满足：已用 ${money(spent)}，剩余 ${money(left)}` },
    { ok: true, name: "天数", text: "满足：3 天，按 2 城分配（上海 2 天 / 苏州 1 天）" },
    { ok: true, name: "同行人", text: "满足：2 成人 + 1 儿童，已把 2 处步行改为打车" },
    { ok: true, name: "偏好", text: "满足：美食 4/5 · 人文 3/3 · 慢节奏已生效" },
    { ok: false, name: "时间", text: "部分为预估：18 个节点中 6 处交通耗时按地图推算" },
  ];
  $("#reportBadge").textContent = `${rows.filter((r) => r.ok).length} 项满足`;
  $("#reportBody").innerHTML = rows
    .map(
      (r) => `<div class="rule-item">
        <span class="rule-item__icon rule-item__icon--${r.ok ? "ok" : "warn"}">${r.ok ? "✓" : "!"}</span>
        <div><span class="rule-item__name">${r.name}</span><br /><span class="muted">${r.text}</span></div>
      </div>`
    )
    .join("");

  $("#pcSub").innerHTML = `
    <span class="badge badge--info">2 成人 · 1 儿童</span>
    <span class="badge badge--neutral">3 天 2 晚</span>
    <span class="badge badge--accent">已自动降档 1 次</span>
    <span class="badge badge--warn">时段为预估</span>
    <span class="badge badge--neutral">协作 2/6</span>`;
}

function renderDays() {
  $("#pcDays").innerHTML = DAYS.map(
    (d) => `
    <section class="day-col">
      <div class="day-col__head">
        <div class="day-badge">${d.label}</div>
        <div>
          <div class="day-col__city">${d.city}</div>
          <div class="day-col__date">${d.date}</div>
        </div>
        <div class="day-col__cost">当日 ${money(dayCost(d))}</div>
      </div>
      ${d.items
        .map(
          (i, idx) => `
        <div class="pc-node" data-node="${d.label}:${idx}">
          <div class="pc-node__top">
            <div class="pc-node__time">${i.time}</div>
            <div class="pc-node__name">${i.name}</div>
            <div class="pc-node__cost">${i.cost ? money(i.cost) : "免费"}</div>
          </div>
          <div class="pc-node__meta">
            <span class="badge ${i.verified ? "badge--ok" : "badge--neutral"}">${i.verified ? "开放时间已核实" : "时段预估"}</span>
            <span class="badge badge--neutral">${KIND[i.kind]}</span>
            <span class="badge badge--neutral">${i.dur}</span>
          </div>
        </div>`
        )
        .join("")}
    </section>`
  ).join("");
}

/* ---------- 交互 ---------- */
function toggleMap() {
  const card = $("#mapCard");
  const open = card.classList.toggle("is-open");
  $("#mapToggleText").textContent = open ? "收起" : "展开地图";
  $("#mapToggle").setAttribute("aria-expanded", String(open));
}

function openNode(key) {
  const [label, idx] = key.split(":");
  const day = DAYS.find((d) => d.label === label);
  const node = day.items[Number(idx)];
  $("#nodeName").textContent = node.name;
  $("#nodeMeta").textContent = `${KIND[node.kind]} · 预计 ${node.dur}`;
  $("#nodeImage").textContent = node.name;
  $("#nodeKv").innerHTML = `
    <div class="kv"><span class="kv__k">开放时间</span><span class="kv__v">${node.open || "—"} ${node.verified ? "· 已核实" : "· 预估"}</span></div>
    <div class="kv"><span class="kv__k">建议时长</span><span class="kv__v">${node.dur}（预估）</span></div>
    <div class="kv"><span class="kv__k">推荐理由</span><span class="kv__v">${node.reason || "—"}</span></div>
    <div class="kv"><span class="kv__k">交通</span><span class="kv__v">${node.transport || "—"}</span></div>
    <div class="kv"><span class="kv__k">费用</span><span class="kv__v">${node.cost ? money(node.cost) : "免费"}</span></div>`;
  $("#pcDrawer").classList.add("is-open");
  $$(".pc-node").forEach((n) => n.classList.toggle("is-active", n.dataset.node === key));
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("is-open");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("is-open"), 1900);
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#mapToggle")) return toggleMap();

  const pin = e.target.closest(".pc-map__pin");
  if (pin) return openNode(pin.dataset.node);

  const node = e.target.closest(".pc-node");
  if (node) return openNode(node.dataset.node);

  if (e.target.closest("#closeDrawer")) {
    $("#pcDrawer").classList.remove("is-open");
    $$(".pc-node").forEach((n) => n.classList.remove("is-active"));
    return;
  }

  if (e.target.closest("#btnExport")) {
    return toast("已导出 PDF（演示：含预估声明与生成时间）");
  }

  const side = e.target.closest(".side-trip");
  if (side) {
    const active = side.dataset.trip === "active";
    $$(".side-trip").forEach((s) => s.classList.toggle("is-on", s === side));
    if (!active) {
      toast("演示原型只包含「上海 · 苏州」的完整数据");
      $$(".side-trip").forEach((s) => s.classList.toggle("is-on", s.dataset.trip === "active"));
    }
    return;
  }

  const t = e.target.closest("[data-toast]");
  if (t) return toast(t.dataset.toast);
});

renderSummary();
renderDays();
