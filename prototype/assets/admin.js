/* ===========================================================
   知旅原型 · 后台交互
   导航切换、内容校准抽屉、字段级人工覆盖、外链检测、状态切换
   =========================================================== */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const PAGE_NAMES = {
  dashboard: "数据看板",
  content: "内容校准台",
  tags: "标签库",
  tips: "贴士素材",
  links: "外链管理",
  users: "用户与日志",
};

/* ---------- toast ---------- */
const toastEl = document.createElement("div");
toastEl.className = "toast";
toastEl.id = "adminToast";
document.body.appendChild(toastEl);
let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("is-open"), 2000);
}

/* ---------- 导航 ---------- */
function showPage(page) {
  $$(".panel-page").forEach((p) => (p.hidden = p.dataset.page !== page));
  $$(".nav-item").forEach((n) => n.classList.toggle("is-on", n.dataset.page === page));
  $("#crumb").textContent = PAGE_NAMES[page] || page;
  $("#content").scrollTop = 0;
  if (location.hash !== "#" + page) history.replaceState(null, "", "#" + page);
}

document.addEventListener("click", (e) => {
  const nav = e.target.closest("[data-page]");
  if (nav) {
    e.preventDefault();
    showPage(nav.dataset.page);
    return;
  }

  /* 内容行 → 抽屉 */
  const row = e.target.closest("#contentTable tbody tr");
  if (row) {
    openDrawer(row.dataset.content, row.dataset.city);
    return;
  }

  /* 字段校准 */
  const calib = e.target.closest("[data-calibrate]");
  if (calib) return startCalibration(calib.closest(".field-row"));

  const saveCalib = e.target.closest("[data-save-calib]");
  if (saveCalib) return finishCalibration(saveCalib.closest(".field-row"), true);

  const cancelCalib = e.target.closest("[data-cancel-calib]");
  if (cancelCalib) return finishCalibration(cancelCalib.closest(".field-row"), false);

  /* 抽屉关闭 */
  if (e.target.closest("[data-close-drawer]")) return closeDrawer();

  /* 外链检测 */
  const check = e.target.closest("[data-check]");
  if (check) {
    const tr = check.closest("tr");
    tr.querySelector(".badge").className = "badge badge--ok";
    tr.querySelector(".badge").textContent = "有效";
    tr.children[3].textContent = "刚刚";
    check.textContent = "检测";
    toast("检测完成：该链接已恢复可访问");
    return;
  }

  /* 批量检测 */
  if (e.target.closest("#btnCheckAll")) {
    $$("[data-check]").forEach((b) => {
      const tr = b.closest("tr");
      tr.querySelector(".badge").className = "badge badge--ok";
      tr.querySelector(".badge").textContent = "有效";
      tr.children[3].textContent = "刚刚";
      b.textContent = "检测";
    });
    return toast("已检测 12 条外链，3 条已恢复");
  }

  /* 第三方同步 */
  if (e.target.closest("#btnSync")) {
    return toast("同步完成：更新 46 条，跳过 12 条已人工校准字段");
  }

  /* 贴士上下架 */
  const tip = e.target.closest("[data-toggle-tip]");
  if (tip) {
    const tr = tip.closest("tr");
    const badge = tr.querySelector(".badge");
    const on = badge.classList.contains("badge--ok");
    badge.className = on ? "badge badge--neutral" : "badge badge--ok";
    badge.textContent = on ? "已下架" : "已上架";
    tip.textContent = on ? "上架" : "下架";
    toast(on ? "已下架，C 端不再触发该贴士" : "已上架");
    return;
  }

  /* 游客停用 / 解封 */
  const disable = e.target.closest("[data-disable-user]");
  if (disable) {
    const tr = disable.closest("tr");
    const badge = tr.querySelector(".badge");
    const on = badge.textContent === "正常";
    badge.className = on ? "badge badge--bad" : "badge badge--ok";
    badge.textContent = on ? "已停用" : "正常";
    disable.textContent = on ? "解封" : "停用";
    toast(on ? "已停用：该账号无法登录，历史数据保留" : "已解封");
    return;
  }

  /* 抽屉操作 */
  if (e.target.closest("#btnSaveCalib")) {
    toast("已保存：人工校准字段永久优先，后续同步不会覆盖");
    closeDrawer();
    return;
  }
  if (e.target.closest("#btnOffline")) {
    toast("已下架：C 端任一入口立即不可达，可随时恢复");
    closeDrawer();
    return;
  }
});

/* ---------- 抽屉 ---------- */
function openDrawer(name, city) {
  $("#drawerTitle").textContent = name;
  $("#drawerSub").textContent = `景点 · ${city} · 第三方来源：高德 POI`;
  $("#drawer").classList.add("is-open");
}
function closeDrawer() {
  $("#drawer").classList.remove("is-open");
}

/* ---------- 字段级校准 ---------- */
function startCalibration(row) {
  const cells = row.querySelectorAll(".field-cell");
  const target = cells[1];
  target.dataset.before = target.innerHTML;
  target.innerHTML = `
    <div class="field-cell__label">人工校准值</div>
    <input class="input input--sm" value="1.5 小时" />
    <div class="row gap-6 mt-8">
      <button class="btn btn--xs btn--primary" data-save-calib>保存</button>
      <button class="btn btn--xs btn--ghost" data-cancel-calib>取消</button>
    </div>`;
  row.classList.add("is-editing");
  target.querySelector("input").focus();
}

function finishCalibration(row, save) {
  const target = row.querySelectorAll(".field-cell")[1];
  if (!save) {
    target.innerHTML = target.dataset.before || '<div class="field-cell__value muted">点击「校准」填写</div>';
    row.classList.remove("is-editing");
    return;
  }
  const value = target.querySelector("input").value || "1.5 小时";
  target.innerHTML = `<div class="field-cell__label">人工校准值</div><div class="field-cell__value is-manual">${value}</div>`;
  const badge = row.querySelector(".field-row__name .badge");
  badge.className = "badge badge--ok";
  badge.textContent = "已人工校准";
  row.classList.remove("is-editing");
  toast("已校准「建议时长」，后续第三方同步不会覆盖该字段");
}

/* ---------- 用户与日志 tab ---------- */
$$("#userTabs button").forEach((btn) => {
  btn.addEventListener("click", () => {
    $$("#userTabs button").forEach((b) => b.classList.toggle("is-on", b === btn));
    $$("[data-tab-panel]").forEach((p) => (p.hidden = p.dataset.tabPanel !== btn.dataset.tab));
  });
});

/* ---------- 柱状图 ---------- */
const GEN_DATA = [
  { label: "11-19", value: 148 },
  { label: "11-20", value: 176 },
  { label: "11-21", value: 162 },
  { label: "11-22", value: 205 },
  { label: "11-23", value: 232 },
  { label: "11-24", value: 198 },
  { label: "11-25", value: 163 },
];
const max = Math.max(...GEN_DATA.map((d) => d.value));
$("#genBars").innerHTML = GEN_DATA.map((d, i) => {
  const h = Math.round((d.value / max) * 100);
  const soft = i === GEN_DATA.length - 1;
  return `<div class="bar-item">
    <div class="bar__val">${d.value}</div>
    <div class="bar ${soft ? "bar--soft" : ""}" style="height:${h}%"></div>
    <div class="bar__label">${d.label}</div>
  </div>`;
}).join("");

const initialPage = location.hash.replace("#", "");
showPage(PAGE_NAMES[initialPage] ? initialPage : "dashboard");

window.addEventListener("hashchange", () => {
  const page = location.hash.replace("#", "");
  if (PAGE_NAMES[page]) showPage(page);
});
