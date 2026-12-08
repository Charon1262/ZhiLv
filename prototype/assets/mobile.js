/* ===========================================================
   知旅原型 · 移动端交互
   纯前端状态演示：生成流程、时间轴渲染、局部替换、预算校验、
   邀请码、收藏加入行程、导出预览
   =========================================================== */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const money = (n) => "¥" + Number(n).toLocaleString("zh-CN");

/* ---------------- 数据 ---------------- */

const state = {
  budget: 3600,
  travelers: { adults: 2, children: 1, elders: 0 },
  relation: "家庭",
  prefs: new Set(["亲子", "美食", "人文", "慢节奏"]),
  overAllowed: false,
  gapMode: false,
  edit: false,
  inviteCode: "ZL-7F3K",
  members: [
    { name: "林一", role: "创建者", initial: "林" },
    { name: "陈默", role: "成员", initial: "陈" },
  ],
  savedPlan: 2910,
};

const plan = {
  title: "上海 · 苏州",
  days: [
    {
      id: "d1",
      label: "D1",
      date: "11月28日 周五",
      city: "上海",
      items: [
        { id: "n1", time: "09:00", dur: "2.5 小时", kind: "sight", name: "上海博物馆", cost: 0, reason: "亲子友好 · 室内", verified: true, open: "09:00–17:00（周一闭馆）", transport: "步行 12 分钟（预估）" },
        { id: "n2", time: "12:30", dur: "1.2 小时", kind: "food", name: "老吉士酒家", cost: 260, reason: "本帮菜 · 适合家庭", verified: false, open: "11:00–21:00", transport: "打车 15 分钟（预估）" },
        { id: "n3", time: "14:00", dur: "2 小时", kind: "sight", name: "武康路历史街区", cost: 0, reason: "人文 · 步行少", verified: false, open: "全天开放", transport: "步行 8 分钟（预估）" },
        { id: "n4", time: "18:00", dur: "1.5 小时", kind: "food", name: "南翔小笼（豫园店）", cost: 220, reason: "小吃 · 人均 70", verified: false, open: "10:00–20:30", transport: "打车 20 分钟（预估）" },
        { id: "n5", time: "19:40", dur: "1 小时", kind: "sight", name: "外滩", cost: 0, reason: "夜景 · 步行 10 分钟可达", verified: false, open: "全天开放", transport: "步行 10 分钟（预估）" },
        { id: "n6", time: "21:00", dur: "整晚", kind: "stay", name: "外滩精品民宿", cost: 900, reason: "近外滩 · 家庭房", verified: false, open: "入住 14:00 后", transport: "" },
        { id: "n7", time: "全日", dur: "—", kind: "move", name: "市内交通（地铁 + 打车）", cost: 80, reason: "", verified: false, open: "", transport: "" },
      ],
    },
    {
      id: "d2",
      label: "D2",
      date: "11月29日 周六",
      city: "上海 → 苏州",
      items: [
        { id: "n8", time: "09:30", dur: "0.5 小时", kind: "move", name: "高铁 上海 → 苏州", cost: 120, reason: "", verified: true, open: "", transport: "虹桥站发车，按点出行" },
        { id: "n9", time: "11:00", dur: "1.5 小时", kind: "sight", name: "平江路历史街区", cost: 0, reason: "人文 · 慢节奏", verified: false, open: "全天开放", transport: "步行 10 分钟（预估）" },
        { id: "n10", time: "13:00", dur: "1.5 小时", kind: "food", name: "松鹤楼（观前街店）", cost: 320, reason: "苏帮菜 · 老字号", verified: false, open: "10:30–21:00", transport: "打车 12 分钟（预估）" },
        { id: "n11", time: "15:00", dur: "2.5 小时", kind: "sight", name: "苏州博物馆", cost: 0, reason: "亲子友好 · 需提前预约", verified: true, open: "09:00–17:00（周一闭馆）", transport: "步行 15 分钟（预估）" },
        { id: "n12", time: "18:30", dur: "1.5 小时", kind: "food", name: "山塘街小吃", cost: 240, reason: "小吃 · 夜市", verified: false, open: "17:00–22:00", transport: "打车 10 分钟（预估）" },
        { id: "n13", time: "20:30", dur: "整晚", kind: "stay", name: "平江路精品民宿", cost: 620, reason: "已自动降档 · 节省 ¥420", verified: false, open: "入住 14:00 后", transport: "" },
        { id: "n14", time: "全日", dur: "—", kind: "move", name: "市内交通（地铁 + 打车）", cost: 60, reason: "", verified: false, open: "", transport: "" },
      ],
    },
    {
      id: "d3",
      label: "D3",
      date: "11月30日 周日",
      city: "苏州",
      items: [
        { id: "n15", time: "09:00", dur: "2 小时", kind: "sight", name: "拙政园", cost: 210, reason: "园林 · 早上人少", verified: true, open: "07:30–17:30", transport: "步行 18 分钟（预估）" },
        { id: "n16", time: "12:00", dur: "1.2 小时", kind: "food", name: "吴门人家", cost: 180, reason: "苏帮菜 · 人均 60", verified: false, open: "11:00–21:00", transport: "打车 10 分钟（预估）" },
        { id: "n17", time: "14:30", dur: "0.5 小时", kind: "move", name: "高铁 苏州 → 上海", cost: 120, reason: "", verified: true, open: "", transport: "苏州站发车" },
        { id: "n18", time: "全日", dur: "—", kind: "move", name: "市内交通", cost: 40, reason: "", verified: false, open: "", transport: "" },
      ],
    },
  ],
};

/* 地图卡示意数据：按时间轴顺序排列；x / y 为占位地图内的百分比坐标，
   为 null 表示该点位暂无坐标（仅视觉示意，不接任何地图服务） */
const MAP_POINTS = [
  { node: "d1:n1", name: "上海博物馆", x: 24, y: 30 },
  { node: "d1:n2", name: "老吉士酒家", x: 36, y: 44 },
  { node: "d1:n3", name: "武康路历史街区", x: 14, y: 46 },
  { node: "d1:n4", name: "南翔小笼（豫园店）", x: 28, y: 62 },
  { node: "d1:n5", name: "外滩", x: 42, y: 78 },
  { node: "d2:n9", name: "平江路历史街区", x: 58, y: 30 },
  { node: "d2:n10", name: "松鹤楼（观前街店）", x: 70, y: 44 },
  { node: "d2:n11", name: "苏州博物馆", x: 64, y: 16 },
  { node: "d2:n12", name: "山塘街小吃", x: 84, y: 26 },
  { node: "d2:n13", name: "平江路精品民宿", x: null, y: null },
  { node: "d3:n15", name: "拙政园", x: 78, y: 60 },
  { node: "d3:n16", name: "吴门人家", x: null, y: null },
];

const CANDIDATES = {
  上海: {
    sight: [
      { name: "上海自然博物馆", dur: "3 小时", cost: 270, reason: "亲子首选 · 室内", verified: true, open: "09:00–17:15（周一闭馆）", transport: "打车 18 分钟（预估）" },
      { name: "豫园", dur: "1.5 小时", cost: 120, reason: "人文 · 园林", verified: true, open: "09:00–16:30", transport: "打车 14 分钟（预估）" },
      { name: "上海迪士尼乐园", dur: "6 小时", cost: 1725, reason: "亲子首选 · 体力消耗大", verified: true, open: "08:30–20:30", transport: "打车 45 分钟（预估）" },
    ],
    food: [
      { name: "绿波廊", dur: "1.5 小时", cost: 380, reason: "本帮菜 · 老字号", verified: false, open: "11:00–21:00", transport: "打车 12 分钟（预估）" },
      { name: "大壶春（生煎）", dur: "1 小时", cost: 120, reason: "小吃 · 人均 40", verified: false, open: "07:00–20:00", transport: "步行 15 分钟（预估）" },
    ],
  },
  苏州: {
    sight: [
      { name: "西园寺", dur: "1.5 小时", cost: 0, reason: "安静 · 人少", verified: false, open: "08:00–17:00", transport: "打车 15 分钟（预估）" },
      { name: "网师园", dur: "1.5 小时", cost: 150, reason: "园林 · 小而精", verified: true, open: "07:30–17:00", transport: "打车 12 分钟（预估）" },
      { name: "苏州乐园森林世界", dur: "5 小时", cost: 810, reason: "亲子 · 体力消耗大", verified: true, open: "09:30–17:00", transport: "打车 35 分钟（预估）" },
    ],
    food: [
      { name: "裕兴记面馆", dur: "0.8 小时", cost: 120, reason: "苏式面 · 人均 40", verified: false, open: "06:30–19:00", transport: "步行 10 分钟（预估）" },
      { name: "得月楼", dur: "1.5 小时", cost: 420, reason: "苏帮菜 · 老字号", verified: false, open: "11:00–21:00", transport: "打车 14 分钟（预估）" },
    ],
  },
};

const FAVORITES = [
  { id: "f1", kind: "sight", name: "上海自然博物馆", city: "上海", meta: "亲子 · 室内 · 3 小时" },
  { id: "f2", kind: "food", name: "松鹤楼（观前街店）", city: "苏州", meta: "苏帮菜 · 人均 160" },
  { id: "f3", kind: "sight", name: "武康路历史街区", city: "上海", meta: "人文 · 步行 2 小时" },
  { id: "f4", kind: "stay", name: "平江路精品民宿", city: "苏州", meta: "¥620/晚 · 近平江路" },
  { id: "f5", kind: "sight", name: "西园寺", city: "苏州", meta: "安静 · 人少 · 1.5 小时" },
];

const KIND_LABEL = { sight: "景点", food: "餐饮", stay: "住宿", move: "交通" };
const tabScreens = ["home", "history", "favorites", "profile"];

/* ---------------- 通用 ---------------- */

let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-open"), 1900);
}

let currentScreen = "login";
function go(name) {
  if (!document.querySelector(`.screen[data-screen="${name}"]`)) name = "home";
  currentScreen = name;

  $$(".screen").forEach((s) => s.classList.toggle("is-active", s.dataset.screen === name));
  const scroller = $(`.screen[data-screen="${name}"] .app-scroll`);
  if (scroller) scroller.scrollTop = 0;

  $$(".tabbar .tab").forEach((t) => t.classList.toggle("is-on", t.dataset.tab === name));
  $$(".tabbar").forEach((bar) => (bar.hidden = !tabScreens.includes(name)));

  $$(".proto-nav__item").forEach((i) => i.classList.toggle("is-on", i.dataset.go === name));
  closeSheets();

  if (name === "chat") startChat();
  if (name === "import") resetImport();

  if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name);
}

window.addEventListener("hashchange", () => {
  const name = location.hash.replace("#", "");
  if (name && name !== currentScreen) go(name);
});

function openSheet(name) {
  closeModal();
  const panel = $(`#sheet-${name}`);
  if (!panel) return;
  $("#backdrop").classList.add("is-open");
  panel.classList.add("is-open");
  if (name === "agent") renderAgentGreeting();
  $$(".proto-nav__item").forEach((i) => i.classList.toggle("is-on", i.dataset.sheet === name));
}
function closeSheets() {
  $("#backdrop").classList.remove("is-open");
  $$("[data-sheet-panel]").forEach((p) => p.classList.remove("is-open"));
}
function openModal(id) {
  closeSheets();
  $("#backdrop").classList.add("is-open");
  $(id).classList.add("is-open");
}
function closeModal() {
  $$(".modal").forEach((m) => m.classList.remove("is-open"));
  $("#backdrop").classList.remove("is-open");
}

/* ---------------- 计算 ---------------- */

function dayCost(day) {
  return day.items.reduce((sum, i) => sum + i.cost, 0);
}
function totalCost() {
  return plan.days.reduce((sum, d) => sum + dayCost(d), 0);
}
function categoryCost() {
  const out = { stay: 0, food: 0, sight: 0, move: 0 };
  plan.days.forEach((d) => d.items.forEach((i) => (out[i.kind] += i.cost)));
  return out;
}

/* ---------------- 渲染：方案页 ---------------- */

function renderPlan() {
  const spent = totalCost();
  const budget = state.budget;
  const over = spent - budget;
  const pct = Math.min(100, Math.round((spent / budget) * 100));
  const isOver = over > 0;

  $("#planTitle").textContent = plan.title;
  $("#planSub").textContent = "11月28日 - 11月30日 · " + plan.days.length + " 天";
  $("#planName").textContent = `${plan.days.length}天${plan.days.length - 1}晚 · 上海 → 苏州`;
  $("#planTags").innerHTML = [
    `<span class="badge badge--info">${state.travelers.adults} 成人 · ${state.travelers.children} 儿童</span>`,
    `<span class="badge badge--neutral">${plan.days.length} 天</span>`,
    `<span class="badge badge--accent">已自动降档 1 次</span>`,
    `<span class="badge badge--warn">时段为预估</span>`,
  ].join("");

  const cat = categoryCost();
  $("#budgetCard").innerHTML = `
    <div class="budget-top">
      <div>
        <div class="tiny muted">已用 / 预算</div>
        <div class="budget-used">${money(spent)}</div>
      </div>
      <div style="text-align:right">
        <div class="tiny muted">${isOver ? "超出" : "剩余"}</div>
        <div class="strong num" style="font-size:15px;color:${isOver ? "var(--bad)" : "var(--ok)"}">${money(Math.abs(over))}</div>
      </div>
    </div>
    <div class="budget-track"><div class="budget-fill ${isOver ? "is-over" : pct > 90 ? "is-warn" : ""}" style="width:${pct}%"></div></div>
    <div class="budget-split">
      <span>住宿 <b>${money(cat.stay)}</b></span>
      <span>餐饮 <b>${money(cat.food)}</b></span>
      <span>门票 <b>${money(cat.sight)}</b></span>
      <span>交通 <b>${money(cat.move)}</b></span>
    </div>`;

  renderReport(spent, over);
  renderMapCard();

  $("#planDays").innerHTML = plan.days.map(renderDay).join("");
  updateAgentContext();
}

function renderReport(spent, over) {
  const isOver = over > 0;
  const rows = [
    {
      state: isOver ? "warn" : "ok",
      name: "预算",
      text: isOver
        ? `未满足：超出 ${money(over)}，已按住宿 → 景点 → 餐标降档，仍无空间可降${state.overAllowed ? "（你已允许超支）" : ""}`
        : `满足：已用 ${money(spent)}，剩余 ${money(-over)}`,
    },
    { state: "ok", name: "天数", text: `满足：${plan.days.length} 天，按 2 城分配（上海 2 天 / 苏州 1 天）` },
    { state: "ok", name: "同行人", text: "满足：2 成人 + 1 儿童，已把 2 处步行改为打车，降低步行强度" },
    { state: "ok", name: "偏好", text: "满足：美食 4/5 · 人文 3/3 · 慢节奏已生效" },
    { state: "warn", name: "时间", text: "部分为预估：18 个节点中 6 处交通耗时按地图推算，开放时间 4 处来自第三方" },
  ];
  const okCount = rows.filter((r) => r.state === "ok").length;
  const warnCount = rows.length - okCount;

  $("#reportTitle").textContent = isOver ? "约束满足报告 · 有缺口" : "约束满足报告";
  $("#reportSummary").textContent = `${rows.length} 项约束，${okCount} 项满足${warnCount ? ` · ${warnCount} 项需注意` : ""}`;
  $("#reportBody").innerHTML =
    rows
      .map(
        (r) => `
      <div class="rule-item">
        <span class="rule-item__icon rule-item__icon--${r.state}">${r.state === "ok" ? "✓" : "!"}</span>
        <div><span class="rule-item__name">${r.name}</span><br /><span class="muted">${r.text}</span></div>
      </div>`
      )
      .join("") +
    `<div class="rule-item">
      <span class="rule-item__icon rule-item__icon--ok">↧</span>
      <div><span class="rule-item__name">降档记录</span><br /><span class="muted">D2 住宿由 4 星酒店（¥1,040）改为平江路精品民宿（¥620），节省 ¥420</span></div>
    </div>`;
}

function renderMapCard() {
  const nodeIds = new Set(plan.days.flatMap((d) => d.items.map((i) => `${d.id}:${i.id}`)));
  const points = MAP_POINTS.filter((p) => nodeIds.has(p.node));
  const located = points.filter((p) => p.x !== null && p.y !== null);
  const missing = points.length - located.length;

  $("#mapSummary").textContent =
    `${plan.title} · ${plan.days.length} 天 · ${points.length} 个点位` +
    (missing ? ` · ${missing} 个点位暂无坐标` : "");

  // 占位地图最多显示 6 个标记，序号即时间轴顺序
  $("#mapPins").innerHTML = located
    .slice(0, 6)
    .map(
      (p, i) =>
        `<div class="map-card__pin" data-node="${p.node}" title="${p.name}" style="left:${p.x}%;top:${p.y}%">${i + 1}</div>`
    )
    .join("");

  const miss = $("#mapMissing");
  miss.textContent = missing ? `${missing} 个点位暂无坐标，未显示在地图上` : "";
  miss.hidden = !missing;
}

function renderDay(day) {
  const items = day.items
    .map((item, index) => {
      const cost = item.cost ? money(item.cost) : "免费";
      const verifiedBadge = item.verified
        ? `<span class="badge badge--ok">开放时间已核实</span>`
        : `<span class="badge badge--neutral">时段预估</span>`;
      const reason = item.reason ? `<div class="node__reason">✦ ${item.reason}</div>` : "";
      const transport = item.transport ? `<div class="node__meta">${item.transport}</div>` : "";
      const guideBadge = item.fromGuide ? `<span class="badge badge--accent">来自攻略</span>` : "";
      const pendingBadge = item.pending ? `<span class="badge badge--warn">待补全</span>` : "";
      const actions = `
        <div class="edit-actions">
          <button class="btn btn--xs btn--ghost" data-move="${day.id}:${item.id}:-1">上移</button>
          <button class="btn btn--xs btn--ghost" data-move="${day.id}:${item.id}:1">下移</button>
          <button class="btn btn--xs btn--soft" data-replace="${day.id}:${item.id}">换一个</button>
          <button class="btn btn--xs btn--danger" data-del="${day.id}:${item.id}">删除</button>
        </div>`;
      return `
      <div class="tl-item tl-item--${item.kind}">
        <div class="tl-time"><b>${item.time}</b>${item.dur}</div>
        <div class="tl-rail"><span class="tl-dot"></span></div>
        <div class="node ${item.kind === "move" ? "node--move" : ""}" data-node="${day.id}:${item.id}">
          <div class="node__top">
            <div class="node__name">${item.name}</div>
            <div class="node__cost">${item.kind === "move" ? money(item.cost) : cost}</div>
          </div>
          <div class="node__meta">${verifiedBadge}${guideBadge}${pendingBadge}<span>·</span><span>${KIND_LABEL[item.kind]}</span><span>·</span><span>${item.dur}</span></div>
          ${reason}
          ${transport}
          ${actions}
        </div>
      </div>`;
    })
    .join("");

  return `
    <div class="day-block">
      <div class="day-head">
        <div class="day-badge">${day.label}</div>
        <div>
          <div class="day-city">${day.city}</div>
          <div class="day-date">${day.date}</div>
        </div>
        <div class="day-cost">当日 ${money(dayCost(day))}</div>
      </div>
      ${items}
    </div>`;
}

/* ---------------- 渲染：收藏 ---------------- */

let favFilter = "all";
function renderFavorites() {
  const list = FAVORITES.filter((f) => favFilter === "all" || f.kind === favFilter);
  $("#favCount").textContent = FAVORITES.length + " 条";
  $("#favList").innerHTML = list.length
    ? list
        .map(
          (f) => `
      <div class="list-item">
        <div class="grow">
          <div class="list-item__title">${f.name}</div>
          <div class="list-item__sub">${f.city} · ${f.meta}</div>
        </div>
        <div class="list-item__right">
          <span class="badge badge--neutral">${KIND_LABEL[f.kind]}</span>
          <button class="btn btn--xs btn--ghost" data-addfav="${f.id}">加入行程</button>
        </div>
      </div>`
        )
        .join("")
    : `<div class="empty">这一类还没有收藏</div>`;
}

/* ---------------- 渲染：邀请 ---------------- */

function renderMembers() {
  $("#memberCount").textContent = state.members.length;
  $("#inviteCode").textContent = state.inviteCode;
  $("#memberList").innerHTML = state.members
    .map(
      (m) => `
      <div class="member-row">
        <div class="avatar ${m.role === "成员" ? "avatar--soft" : ""}">${m.initial}</div>
        <div class="grow">
          <div class="strong small">${m.name}</div>
          <div class="tiny muted">${m.role === "创建者" ? "可改预算、管成员、删行程" : "可增删节点、调整时段"}</div>
        </div>
        <span class="badge ${m.role === "创建者" ? "badge--info" : "badge--neutral"}">${m.role}</span>
        ${m.role === "创建者" ? "" : `<button class="btn btn--xs btn--link" data-remove-member="${m.name}">移除</button>`}
      </div>`
    )
    .join("");
}

/* ---------------- 渲染：PDF ---------------- */

function renderPdf() {
  const spent = totalCost();
  const days = plan.days
    .map(
      (d) => `
      <div class="pdf-day">
        <h5>${d.label} · ${d.date} · ${d.city}</h5>
        ${d.items
          .filter((i) => i.kind !== "move")
          .map(
            (i) => `<div class="pdf-line"><span>${i.time}</span><span class="grow">${i.name}</span><span>${i.cost ? money(i.cost) : "—"}</span></div>`
          )
          .join("")}
      </div>`
    )
    .join("");

  $("#pdfPreview").innerHTML = `
    <h4>${plan.title} ${plan.days.length}天${plan.days.length - 1}晚</h4>
    <div style="color:#6b7684;font-size:10.5px">11月28日 - 11月30日 · ${state.travelers.adults} 成人 ${state.travelers.children} 儿童</div>
    ${days}
    <div class="pdf-day"><h5>预算</h5><div class="pdf-line"><span>合计</span><span class="grow">${money(spent)} / 预算 ${money(state.budget)}</span><span>${spent > state.budget ? "超出 " + money(spent - state.budget) : "剩余 " + money(state.budget - spent)}</span></div></div>
    <div class="pdf-foot">
      本文件由知旅生成于 2026-11-25 22:10。<br />
      所有时间均为系统推算：开放时间来自第三方数据，停留时长与交通耗时为预估，请以现场实际情况为准。价格与库存以外部平台为准，知旅不提供预订服务。
    </div>`;
}

/* ---------------- 交互：生成 ---------------- */

let genTimer = null;
function startGenerate(budgetOverride) {
  const cities = $$("[data-city-chip].is-on").map((c) => c.dataset.cityChip);
  if (!cities.length) return toast("请至少选择一个目的地");
  const budget = typeof budgetOverride === "number" ? budgetOverride : Number($("#budgetInput").value || 0);
  if (!budget || budget < 300) return toast("请填写合理的预算");

  state.budget = budget;
  state.gapMode = budget < 2500;
  $("#genSub").textContent = `${cities.join(" · ")} · ${plan.days.length} 天 · ${state.travelers.adults} 成人 ${state.travelers.children} 儿童`;
  go("generating");

  let pct = 0;
  clearInterval(genTimer);
  genTimer = setInterval(() => {
    pct = Math.min(100, pct + 7);
    $("#genRing").style.setProperty("--p", pct + "%");
    $("#genPct").textContent = pct + "%";
    $$("#genSteps .gen-step").forEach((el, i) => {
      const threshold = i * 20;
      el.classList.toggle("is-done", pct > threshold + 14);
      el.classList.toggle("is-now", pct > threshold - 2 && pct <= threshold + 14);
      if (pct > threshold + 14) el.querySelector(".gen-step__dot").textContent = "✓";
    });
    if (pct >= 100) {
      clearInterval(genTimer);
      setTimeout(() => {
        renderPlan();
        go("plan");
        if (state.gapMode) toast("预算不足：已给出最接近方案");
        else toast("方案已生成，可以开始调整");
      }, 320);
    }
  }, 120);
}

/* ---------------- 节点详情 ---------------- */

function openNodeDetail(dayId, nodeId) {
  const day = plan.days.find((d) => d.id === dayId);
  const node = day && day.items.find((i) => i.id === nodeId);
  if (!node) return;

  $("#nodeName").textContent = node.name;
  $("#nodeMeta").textContent = `${KIND_LABEL[node.kind]} · 预计 ${node.dur}`;
  $("#nodeImage").textContent = node.name;
  $("#nodeKv").innerHTML = `
    <div class="kv"><span class="kv__k">开放时间</span><span class="kv__v">${node.open || "—"} ${node.verified ? "· 已核实" : "· 预估"}</span></div>
    <div class="kv"><span class="kv__k">建议时长</span><span class="kv__v">${node.dur}（预估）</span></div>
    <div class="kv"><span class="kv__k">推荐理由</span><span class="kv__v">${node.reason || "—"}</span></div>
    <div class="kv"><span class="kv__k">交通</span><span class="kv__v">${node.transport || "—"}</span></div>
    <div class="kv"><span class="kv__k">费用</span><span class="kv__v">${node.cost ? money(node.cost) : "免费"}</span></div>`;
  openSheet("node");
}

/* ---------------- 交互：替换 ---------------- */

let replaceCtx = null;
function openReplace(dayId, nodeId) {
  const day = plan.days.find((d) => d.id === dayId);
  const node = day.items.find((i) => i.id === nodeId);
  const cityKey = day.city.includes("苏州") && day.label === "D2" ? "苏州" : day.city.split(" ")[0];
  const city = CANDIDATES[cityKey] ? cityKey : "上海";
  const pool = (CANDIDATES[city] && CANDIDATES[city][node.kind]) || [];
  if (!pool.length) return toast("这个节点暂无候选，可手动删除后从收藏加入");

  replaceCtx = { dayId, nodeId };
  $("#replaceTitle").textContent = `换一个 · ${day.label} ${day.city}`;
  const total = totalCost();
  $("#replaceList").innerHTML = pool
      .map((c, i) => {
        const delta = c.cost - node.cost;
        return `
        <div class="cand" data-pick="${i}">
          <div class="cand__head">
            <div class="cand__name grow">${c.name}</div>
            <span class="cand__delta ${delta > 0 ? "delta--up" : delta < 0 ? "delta--down" : "muted"}">
              ${delta === 0 ? "预算不变" : (delta > 0 ? "+" : "−") + money(Math.abs(delta)).slice(1)}
            </span>
          </div>
          <div class="cand__reason">${c.reason} · ${c.dur} · ${c.verified ? "开放时间已核实" : "开放时间预估"}</div>
          <div class="cand__reason" style="color:var(--faint)">替换后总花费 ${money(total - node.cost + c.cost)}</div>
        </div>`;
      })
      .join("");
  openSheet("replace");
}

function applyReplace(index) {
  const day = plan.days.find((d) => d.id === replaceCtx.dayId);
  const node = day.items.find((i) => i.id === replaceCtx.nodeId);
  const cityKey = day.city.includes("苏州") && day.label === "D2" ? "苏州" : day.city.split(" ")[0];
  const city = CANDIDATES[cityKey] ? cityKey : "上海";
  const cand = CANDIDATES[city][node.kind][index];

  const before = totalCost();
  const after = before - node.cost + cand.cost;

  const commit = () => {
    node.name = cand.name;
    node.cost = cand.cost;
    node.dur = cand.dur;
    node.reason = cand.reason;
    node.verified = cand.verified;
    node.open = cand.open;
    node.transport = cand.transport;
    closeSheets();
    renderPlan();
    toast("已替换，仅影响当天");
  };

  if (after > state.budget) {
    state.pendingReplace = commit;
    $("#modalBudget").textContent = money(state.budget);
    $("#modalSpent").textContent = money(after);
    $("#modalOver").textContent = money(after - state.budget);
    $("#budgetModalText").textContent = "替换后总花费将超出预算。系统不会静默超支，是否允许？允许后会记录为一次“约束让步”。";
    openModal("#modal-budget");
  } else {
    commit();
  }
}

/* ---------------- 事件绑定 ---------------- */

document.addEventListener("click", (e) => {
  const goEl = e.target.closest("[data-go]");
  if (goEl) {
    e.preventDefault();
    const target = goEl.dataset.go;
    if (target === "generating") startGenerate();
    else go(target);
    return;
  }

  const sheetEl = e.target.closest("[data-sheet]");
  if (sheetEl) {
    e.preventDefault();
    if (sheetEl.dataset.sheet === "deactivate") return openModal("#modal-deactivate");
    if (sheetEl.dataset.sheet === "node") {
      const firstSight = plan.days[0].items.find((i) => i.kind === "sight");
      return openNodeDetail("d1", firstSight.id);
    }
    if (sheetEl.dataset.sheet === "replace") {
      const firstSight = plan.days[0].items.find((i) => i.kind === "sight");
      return openReplace("d1", firstSight.id);
    }
    openSheet(sheetEl.dataset.sheet);
    return;
  }

  if (e.target.closest("[data-close-sheet]")) return closeSheets();

  /* 对话与导入 */
  if (e.target.closest("[data-chat-example]")) return chatUserSaid("下周末带娃去上海苏州玩三天，预算三千五");
  const dateChip = e.target.closest("[data-chat-date]");
  if (dateChip) {
    chatPush("me", dateChip.dataset.chatDate);
    return chatStepConfirm(dateChip.dataset.chatDate);
  }
  if (e.target.closest("[data-chat-edit]")) return chatEditConditions();
  if (e.target.closest("[data-chat-go]")) return startGenerate(CHAT_BUDGET);

  const agentSugg = e.target.closest("[data-agent-sugg]");
  if (agentSugg) return agentUserSaid(agentSugg.textContent.trim(), agentSugg.dataset.agentSugg);
  const agentApplyBtn = e.target.closest("[data-agent-apply]");
  if (agentApplyBtn) return agentApply(agentApplyBtn.dataset.agentApply);
  if (e.target.closest("[data-agent-ignore]")) {
    agentPush("me", "先不用");
    agentBot("好，这份行程我不动。要改别的地方随时说。", 520);
    return;
  }

  const poiRow = e.target.closest("[data-poi-row]");
  if (poiRow) {
    const idx = Number(poiRow.dataset.poiRow);
    if (checkedPois.has(idx)) checkedPois.delete(idx);
    else checkedPois.add(idx);
    renderPoiList();
    return;
  }
  if (e.target.closest("#btnParse")) return parseGuide();
  if (e.target.closest("#btnImportGen")) return importGenerate();
  if (e.target.closest("#btnImportBack")) return resetImport();

  const modeBtn = e.target.closest("#importMode [data-mode]");
  if (modeBtn) {
    $$("#importMode .seg__item").forEach((b) => b.classList.toggle("is-on", b === modeBtn));
    $("#importTextMode").hidden = modeBtn.dataset.mode !== "text";
    $("#importLinkMode").hidden = modeBtn.dataset.mode !== "link";
    $("#importResult").hidden = true;
    return;
  }
  if (e.target.closest("[data-close-modal]")) {
    state.pendingReplace = null;
    return closeModal();
  }
  if (e.target.id === "backdrop") return (closeSheets(), closeModal());

  const chip = e.target.closest("[data-city-chip]");
  if (chip) {
    chip.classList.toggle("is-on");
    const n = $$("[data-city-chip].is-on").length;
    $("#cityCount").textContent = "已选 " + n + " 城";
    return;
  }

  const pref = e.target.closest("[data-pref-chip]");
  if (pref) {
    pref.classList.toggle("is-on");
    state.prefs = new Set($$("[data-pref-chip].is-on").map((c) => c.dataset.prefChip));
    return;
  }

  const rel = e.target.closest("[data-rel]");
  if (rel) {
    $$("#relationSeg .seg__item").forEach((b) => b.classList.remove("is-on"));
    rel.classList.add("is-on");
    state.relation = rel.dataset.rel;
    return;
  }

  const step = e.target.closest("[data-step]");
  if (step) {
    const [key, dir] = step.dataset.step.split(":");
    const next = Math.max(0, state.travelers[key] + Number(dir));
    if (key === "adults" && next < 1) return toast("至少 1 位成人");
    state.travelers[key] = next;
    $(`#${key}Val`).textContent = next;
    return;
  }

  const favBtn = e.target.closest("[data-addfav]");
  if (favBtn) {
    state.pendingFav = favBtn.dataset.addfav;
    return openSheet("addfav");
  }

  const favFilterBtn = e.target.closest("[data-fav-filter]");
  if (favFilterBtn) {
    favFilter = favFilterBtn.dataset.favFilter;
    $$("#favFilter .seg__item").forEach((b) => b.classList.toggle("is-on", b === favFilterBtn));
    renderFavorites();
    return;
  }

  const pick = e.target.closest("[data-pick]");
  if (pick) return applyReplace(Number(pick.dataset.pick));

  const rep = e.target.closest("[data-replace]");
  if (rep) {
    const [dayId, nodeId] = rep.dataset.replace.split(":");
    return openReplace(dayId, nodeId);
  }

  const move = e.target.closest("[data-move]");
  if (move) {
    const [dayId, nodeId, dir] = move.dataset.move.split(":");
    const day = plan.days.find((d) => d.id === dayId);
    const idx = day.items.findIndex((i) => i.id === nodeId);
    const next = idx + Number(dir);
    if (next < 0 || next >= day.items.length) return toast("已到边界");
    [day.items[idx], day.items[next]] = [day.items[next], day.items[idx]];
    renderPlan();
    return toast("已调整顺序");
  }

  const del = e.target.closest("[data-del]");
  if (del) {
    const [dayId, nodeId] = del.dataset.del.split(":");
    const day = plan.days.find((d) => d.id === dayId);
    day.items = day.items.filter((i) => i.id !== nodeId);
    renderPlan();
    return toast("已删除该节点");
  }

  const nodeCard = e.target.closest("[data-node]");
  if (nodeCard && !e.target.closest(".edit-actions") && $(".screen[data-screen='plan']").dataset.edit !== "on") {
    const [dayId, nodeId] = nodeCard.dataset.node.split(":");
    openNodeDetail(dayId, nodeId);
    return;
  }

  const removeMember = e.target.closest("[data-remove-member]");
  if (removeMember) {
    state.members = state.members.filter((m) => m.name !== removeMember.dataset.removeMember);
    renderMembers();
    return toast("已移除成员，对方立即失去访问权");
  }
});

/* 登录 */
$("#agreeRow").addEventListener("click", () => $("#agreeBox").classList.toggle("is-on"));
$("#btnPhone").addEventListener("click", () => {
  if (!$("#agreeBox").classList.contains("is-on")) return toast("请先阅读并同意《用户协议》与《隐私政策》");
  go("bind");
});
$("#btnWechat").addEventListener("click", () => {
  toast("微信登录将在后续版本提供，当前请用手机号登录");
});
$("#btnBind").addEventListener("click", () => {
  const phone = $("#bindPhone").value.trim();
  const code = $("#bindCode").value.trim();
  if (!/^1\d{10}$/.test(phone)) return toast("请输入 11 位手机号");
  if (code.length !== 6) return toast("请输入 6 位验证码");
  go("home");
  toast("手机号已绑定，历史行程已合并");
});
$("#btnCode").addEventListener("click", () => toast("验证码已发送（演示：任意 6 位）"));
$("#skipLogin").addEventListener("click", (e) => {
  e.preventDefault();
  go("home");
  toast("未登录可浏览内容，规划与收藏需要登录");
});

/* 生成 */
$("#btnGenerate").addEventListener("click", startGenerate);
$("#btnCancelGen").addEventListener("click", () => {
  clearInterval(genTimer);
  toast("已取消，未产生半成品行程");
});

/* 编辑模式 */
$("#btnEdit").addEventListener("click", () => {
  const screen = $(".screen[data-screen='plan']");
  state.edit = !state.edit;
  screen.dataset.edit = state.edit ? "on" : "off";
  $("#btnEdit").textContent = state.edit ? "完成编辑" : "编辑行程";
  toast(state.edit ? "进入编辑模式：可调整当天顺序与节点" : "已保存，其他天未改动");
});

/* 报告展开 */
$("#reportHead").addEventListener("click", () => $("#report").classList.toggle("is-open"));

/* 地图卡展开 / 收起 */
$("#mapToggle").addEventListener("click", () => {
  const isOpen = $("#mapCard").classList.toggle("is-open");
  $("#mapToggleText").textContent = isOpen ? "收起" : "展开地图";
});

/* 预算超支 */
$("#btnAllowOver").addEventListener("click", () => {
  state.overAllowed = true;
  if (state.pendingReplace) state.pendingReplace();
  state.pendingReplace = null;
  closeModal();
  renderPlan();
  toast("已记录一次约束让步，方案会标注超支");
});

/* 邀请码 */
$("#btnCopyCode").addEventListener("click", async () => {
  const code = state.inviteCode;
  try {
    await navigator.clipboard.writeText(code);
    toast("邀请码已复制");
  } catch (err) {
    const ta = document.createElement("textarea");
    ta.value = code;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      toast("邀请码已复制");
    } catch (e2) {
      toast("复制失败，请手动记录：" + code);
    }
    ta.remove();
  }
});
$("#btnResetCode").addEventListener("click", () => {
  state.inviteCode = "ZL-" + Math.random().toString(36).slice(2, 6).toUpperCase();
  renderMembers();
  toast("邀请码已重置，原码立即失效");
});

/* 收藏加入行程 */
let favDay = 1;
$("#favDaySeg").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-day]");
  if (!btn) return;
  favDay = Number(btn.dataset.day);
  $$("#favDaySeg .seg__item").forEach((b) => b.classList.toggle("is-on", b === btn));
});
$("#btnAddFav").addEventListener("click", () => {
  const fav = FAVORITES.find((f) => f.id === state.pendingFav);
  if (!fav) return;
  const day = plan.days[favDay - 1];
  const kind = fav.kind === "stay" ? "stay" : fav.kind === "food" ? "food" : "sight";
  day.items.push({
    id: "added-" + Date.now(),
    time: "可安排",
    dur: "1.5 小时",
    kind,
    name: fav.name,
    cost: 0,
    reason: "来自你的收藏",
    verified: false,
    open: "以现场为准",
    transport: "",
  });
  closeSheets();
  renderPlan();
  go("plan");
  toast(`已加入 ${day.label}，位置可再调整`);
});

/* 导出 */
$("#btnExport").addEventListener("click", () => {
  toast("已导出 PDF（演示：含预估声明与生成时间）");
});
$("#dismissTip").addEventListener("click", (e) => {
  e.target.closest(".card").style.display = "none";
  toast("已关闭该贴士，仅对你生效");
});

/* 注销 */
$("#btnConfirmDeactivate").addEventListener("click", () => {
  closeModal();
  toast("已提交注销，15 天内可撤销");
  setTimeout(() => go("login"), 700);
});

/* ===========================================================
   对话式规划
   =========================================================== */

const CHAT_BUDGET = 3500;

function chatScrollBottom() {
  const box = $("#chatScroll");
  if (box) box.scrollTop = box.scrollHeight;
}

function chatPush(role, html) {
  const list = $("#chatList");
  if (!list) return null;
  const el = document.createElement("div");
  el.className = "msg" + (role === "me" ? " msg--me" : "");
  el.innerHTML = `<div class="msg__avatar">${role === "me" ? "林" : "知"}</div><div class="bubble">${html}</div>`;
  list.appendChild(el);
  chatScrollBottom();
  return el;
}

function chatTyping() {
  return chatPush("bot", '<span class="typing"><i></i><i></i><i></i></span>');
}

function chatBot(html, delay = 620) {
  const bubble = chatTyping();
  return new Promise((resolve) => {
    setTimeout(() => {
      if (bubble) bubble.remove();
      chatPush("bot", html);
      resolve();
    }, delay);
  });
}

function startChat() {
  const list = $("#chatList");
  if (!list || list.dataset.done === "1") return;
  list.dataset.done = "1";
  list.innerHTML = "";
  chatPush("bot", "你好，我是知旅。<br />想去哪、几天、带谁、预算多少，说一句就行，我帮你解析成条件。");
  setTimeout(() => {
    chatPush(
      "bot",
      `也可以直接点一个例子：<div class="quick-chips">
        <button class="chip" data-chat-example>下周末带娃去上海苏州玩三天，预算三千五</button>
      </div>`
    );
  }, 460);
}

function chatUserSaid(text) {
  if (!text || !text.trim()) return;
  chatPush("me", text);
  const input = $("#chatInput");
  if (input) input.value = "";
  chatStepDate();
}

async function chatStepDate() {
  await chatBot(`我理解为：<b>上海 · 苏州 · 3 天 · 2 成人 1 儿童 · 预算 ¥3,500</b>。<br />还差一个出发日期，想定哪天？
    <div class="quick-chips">
      <button class="chip" data-chat-date="11月28日 周五">11月28日 周五</button>
      <button class="chip" data-chat-date="12月5日 周六">12月5日 周六</button>
      <button class="chip" data-chat-date="还没定">还没定</button>
    </div>
    <div class="tiny muted mt-8">追问 1/3</div>`);
}

async function chatStepConfirm(label) {
  const pending = label === "还没定";
  await chatBot(
    pending
      ? "日期先按 11月28日 排，之后随时能改。条件齐了，确认一下就开排："
      : `好，${label} 出发。条件齐了，确认一下就开排：`
  );
  chatPush("bot", chatCondCard(pending));
}

function chatCondCard(pending) {
  return `<div class="cond-card">
      <div class="cond-row"><span class="cond-row__k">目的地</span><span class="cond-row__v">上海 · 苏州</span></div>
      <div class="cond-row"><span class="cond-row__k">日期</span><span class="cond-row__v">${pending ? "11月28日（待确认）" : "11月28日 - 30日"}</span></div>
      <div class="cond-row"><span class="cond-row__k">同行人</span><span class="cond-row__v">2 成人 · 1 儿童</span></div>
      <div class="cond-row"><span class="cond-row__k">预算</span><span class="cond-row__v">¥3,500</span></div>
      <div class="cond-row"><span class="cond-row__k">偏好</span><span class="cond-row__v">亲子 · 美食</span></div>
    </div>
    <div class="cond-actions">
      <button class="btn btn--sm btn--ghost" data-chat-edit style="flex:1">修改条件</button>
      <button class="btn btn--sm btn--primary" data-chat-go style="flex:1">确认并生成</button>
    </div>
    <div class="tiny muted mt-8">确认前不会生成，也不会替你猜日期。</div>`;
}

function chatEditConditions() {
  $("#budgetInput").value = CHAT_BUDGET;
  $$("[data-pref-chip]").forEach((c) => c.classList.toggle("is-on", ["亲子", "美食"].includes(c.dataset.prefChip)));
  go("form");
  toast("已把对话里的条件带到表单，可逐项修改");
}

/* ===========================================================
   攻略导入
   =========================================================== */

const GUIDE_POIS = [
  { name: "武康路历史街区", src: "D1 下午先去武康路走走", dur: "2 小时" },
  { name: "外滩", src: "傍晚去外滩看夜景", dur: "1 小时" },
  { name: "平江路历史街区", src: "D2 上午逛平江路", dur: "1.5 小时" },
  { name: "松鹤楼（观前街店）", src: "中午松鹤楼吃饭", dur: "1.5 小时" },
  { name: "苏州博物馆", src: "下午苏州博物馆（记得提前预约）", dur: "2.5 小时", note: "需预约" },
  { name: "拙政园", src: "D3 拙政园一定要一早去", dur: "2 小时" },
  { name: "西园寺", src: "时间够的话可以加一个西园寺", dur: "待补全", pending: true },
];

let checkedPois = new Set();
let imported = false;

function resetImport() {
  const result = $("#importResult");
  if (!result) return;
  result.hidden = true;
  $("#importTextMode").hidden = false;
  $("#importLinkMode").hidden = true;
  $$("#importMode .seg__item").forEach((b) => b.classList.toggle("is-on", b.dataset.mode === "text"));
  const btn = $("#btnParse");
  if (btn) {
    btn.disabled = false;
    btn.textContent = "解析攻略";
  }
}

function renderPoiList() {
  $("#poiList").innerHTML = GUIDE_POIS.map((p, i) => {
    const on = checkedPois.has(i);
    return `<div class="poi-row ${on ? "" : "is-off"}" data-poi-row="${i}">
      <span class="checkbox ${on ? "is-on" : ""}"></span>
      <span class="poi-row__body">
        <span class="poi-row__name">${p.name}${p.pending ? '<span class="badge badge--warn">待补全</span>' : ""}${p.note ? `<span class="badge badge--neutral">${p.note}</span>` : ""}</span>
        <span class="poi-row__src">来自原文：${p.src} · 预计 ${p.dur}</span>
      </span>
    </div>`;
  }).join("");
}

function parseGuide() {
  const text = $("#guideText").value.trim();
  if (text.length < 20) return toast("内容太短，至少粘贴一段正文");
  const btn = $("#btnParse");
  btn.disabled = true;
  btn.textContent = "解析中…";
  setTimeout(() => {
    btn.disabled = false;
    btn.textContent = "重新解析";
    checkedPois = new Set(GUIDE_POIS.map((_, i) => i));
    renderPoiList();
    $("#poiCount").textContent = GUIDE_POIS.length;
    $("#importTextMode").hidden = true;
    $("#importResult").hidden = false;
    const box = $(".screen[data-screen='import'] .app-scroll");
    if (box) box.scrollTop = 0;
  }, 1100);
}

function importGenerate() {
  if (!checkedPois.size) return toast("至少保留一个点位");
  const names = [...checkedPois].map((i) => GUIDE_POIS[i].name);
  plan.days.forEach((d) => d.items.forEach((it) => {
    if (names.includes(it.name)) it.fromGuide = true;
  }));

  if (!imported) {
    const pending = GUIDE_POIS.filter((p, i) => p.pending && checkedPois.has(i));
    if (pending.length) {
      plan.days[2].items.unshift({
        id: "imp-" + Date.now(),
        time: "待安排",
        dur: "待补全",
        kind: "sight",
        name: pending[0].name,
        cost: 0,
        reason: "来自攻略 · 原文未提开放时间",
        verified: false,
        open: "原文未提及",
        transport: "",
        fromGuide: true,
        pending: true,
      });
    }
    imported = true;
  }
  startGenerate(state.budget);
}

/* 对话发送 */
$("#chatSend").addEventListener("click", () => chatUserSaid($("#chatInput").value));
$("#chatInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") chatUserSaid(e.target.value);
});

/* AI 调整助手发送 */
$("#agentSend").addEventListener("click", () => agentUserSaid($("#agentInput").value));
$("#agentInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") agentUserSaid(e.target.value);
});

/* ===========================================================
   方案内 AI 调整助手
   助手不直接改行程，只产出「改动提案」，用户点应用才落地
   =========================================================== */

const AGENT_KINDS = ["relax", "save", "cheaper"];

function updateAgentContext() {
  const el = $("#agentContext");
  if (!el) return;
  const spent = totalCost();
  const left = state.budget - spent;
  el.textContent = `${plan.days.length}天${plan.days.length - 1}晚 · 已用 ${money(spent)} · 预算 ${money(state.budget)}` + (left < 0 ? " · 已超支" : "");
}

function agentPush(role, html, wide) {
  const list = $("#agentList");
  if (!list) return null;
  const el = document.createElement("div");
  el.className = "msg" + (role === "me" ? " msg--me" : "");
  el.innerHTML = `<div class="msg__avatar">${role === "me" ? "林" : "✦"}</div><div class="bubble ${wide ? "bubble--wide" : ""}">${html}</div>`;
  list.appendChild(el);
  const body = $(".agent-body");
  if (body) body.scrollTop = body.scrollHeight;
  return el;
}

function agentTyping() {
  return agentPush("bot", '<span class="typing"><i></i><i></i><i></i></span>');
}

function agentBot(html, delay = 700, wide) {
  const bubble = agentTyping();
  return new Promise((resolve) => {
    setTimeout(() => {
      if (bubble) bubble.remove();
      agentPush("bot", html, wide);
      resolve();
    }, delay);
  });
}

function renderAgentGreeting() {
  const list = $("#agentList");
  if (!list || list.dataset.done === "1") return;
  list.dataset.done = "1";
  list.innerHTML = "";
  agentPush("bot", `我看过这份行程了。想怎么改就怎么说，我会先给一份改动建议，你确认了我再动。
    <div class="quick-chips">
      <button class="chip" data-agent-sugg="relax">第二天太赶了，松一松</button>
      <button class="chip" data-agent-sugg="save">住宿想省一点</button>
      <button class="chip" data-agent-sugg="cheaper">午餐再便宜点</button>
    </div>`, true);
  updateAgentContext();
}

function agentSuggestion(kind) {
  if (kind === "relax") {
    return {
      intro: "D2 确实偏满：平江路、苏博、山塘街挤在 10 小时里，中间还要跨城。建议：",
      rows: [
        { text: '删除 D2 的「山塘街小吃」', delta: -240 },
        { text: "「苏州博物馆」时段由 15:00 后移到 15:30", delta: 0 },
      ],
      impact: "当天 -1.5 小时 · 其他天不变 · 预算剩余 ¥470 · 不触碰住宿",
      apply() {
        const d2 = plan.days[1];
        d2.items = d2.items.filter((i) => i.name !== "山塘街小吃");
        const node = d2.items.find((i) => i.name === "苏州博物馆");
        if (node) node.time = "15:30";
      },
      done: "已应用：D2 少了一个点，其他天没动。预算剩余 ¥470。",
    };
  }
  if (kind === "save") {
    return {
      intro: "D1 的住宿是整份行程里最贵的一项。建议：",
      rows: [
        { text: "D1 住宿「外滩精品民宿 ¥900」→「虹桥商务酒店 ¥620」", delta: -280 },
        { text: "位置从外滩移到地铁 2 号线沿线，夜间回程多 15 分钟", delta: 0 },
      ],
      impact: "省 ¥280 · 其余节点不变 · 预算剩余 ¥510",
      apply() {
        const node = plan.days[0].items.find((i) => i.kind === "stay");
        if (node) {
          node.name = "虹桥商务酒店（经济）";
          node.cost = 620;
          node.reason = "地铁直达 · 已按你的要求降档";
        }
      },
      done: "已应用：D1 换成虹桥商务酒店，其他节点没动。预算剩余 ¥510。",
    };
  }
  return {
    intro: "D2 午餐的松鹤楼人均偏高（约 ¥107）。建议：",
    rows: [
      { text: "「松鹤楼（观前街店）」→「裕兴记面馆」", delta: -200 },
      { text: "苏式汤面 · 人均 ¥40 · 与下午苏博顺路", delta: 0 },
    ],
    impact: "省 ¥200 · 用餐时长 -30 分钟 · 预算剩余 ¥430",
    apply() {
      const node = plan.days[1].items.find((i) => i.name.indexOf("松鹤楼") === 0);
      if (node) {
        node.name = "裕兴记面馆";
        node.cost = 120;
        node.dur = "1 小时";
        node.reason = "苏式汤面 · 人均 40";
      }
    },
    done: "已应用：D2 午餐换成裕兴记，省了 ¥200。",
  };
}

function agentProposalHtml(kind) {
  const p = agentSuggestion(kind);
  const rows = p.rows
    .map(
      (r) => `<div class="proposal__row">
        <span style="color:var(--brand-2)">·</span>
        <span class="grow">${r.text}</span>
        ${r.delta ? `<span class="proposal__delta">${r.delta > 0 ? "+" : "−"}¥${Math.abs(r.delta)}</span>` : ""}
      </div>`
    )
    .join("");
  return `${p.intro}
    <div class="proposal">
      <div class="proposal__head">建议改动</div>
      ${rows}
      <div class="proposal__impact">影响：${p.impact}</div>
      <div class="proposal__actions">
        <button class="btn btn--sm btn--primary" data-agent-apply="${kind}" style="flex:1">应用此改动</button>
        <button class="btn btn--sm btn--ghost" data-agent-ignore style="flex:1">不采纳</button>
      </div>
    </div>`;
}

function agentUserSaid(text, kind) {
  if (!kind && (!text || !text.trim())) return;
  agentPush("me", text || "帮我看看");
  const input = $("#agentInput");
  if (input) input.value = "";
  if (kind) {
    updateAgentContext();
    agentBot(agentProposalHtml(kind), 780, true);
  } else {
    agentBot(
      `这条我还没法直接落成改动。目前能帮你做的是：<div class="quick-chips">
        <button class="chip" data-agent-sugg="relax">松一松 D2</button>
        <button class="chip" data-agent-sugg="save">住宿省一点</button>
        <button class="chip" data-agent-sugg="cheaper">午餐便宜点</button>
      </div>
      <div class="tiny muted mt-8">也可以直接点右边「编辑行程」手动改。</div>`,
      720,
      true
    );
  }
}

function agentApply(kind) {
  const p = agentSuggestion(kind);
  p.apply();
  closeSheets();
  renderPlan();
  updateAgentContext();
  toast("已应用：行程已更新，其他天未改动");
}

/* 首次渲染 */
renderPlan();
renderFavorites();
renderMembers();
renderPdf();
renderAgentGreeting();

const initial = location.hash.replace("#", "");
const SHEET_LINKS = ["invite", "replace", "node", "addfav", "agent"];

function autoChat() {
  setTimeout(() => chatUserSaid("下周末带娃去上海苏州玩三天，预算三千五"), 700);
  setTimeout(() => {
    chatPush("me", "11月28日 周五");
    chatStepConfirm("11月28日 周五");
  }, 2100);
}

if (initial === "chat-demo") {
  go("chat");
  autoChat();
} else if (initial === "agent-demo") {
  go("plan");
  openSheet("agent");
  setTimeout(() => agentUserSaid("第二天太赶了，松一松", "relax"), 900);
} else if (initial === "import-result") {
  go("import");
  parseGuide();
} else if (SHEET_LINKS.includes(initial)) {
  go("plan");
  if (initial === "node") {
    openNodeDetail("d1", "n1");
  } else if (initial === "replace") {
    openReplace("d1", "n1");
  } else {
    openSheet(initial);
  }
} else {
  go(initial && document.querySelector(`.screen[data-screen="${initial}"]`) ? initial : "login");
}
