<template>
  <div class="zl-page detail">
    <!-- 打印专用：一次输出全部日程，界面只显示当天 -->
    <section v-if="trip" class="print-doc">
      <h1 class="print-doc__title">{{ trip.cities }} · {{ nightsText }}</h1>
      <p class="print-doc__meta">
        {{ dateRange }} · {{ travelersText }} · 预算 ¥{{ trip.budget.amount }}（已用
        ¥{{ trip.budget.spent }}，剩余 ¥{{ trip.budget.remaining }}）
      </p>

      <div v-for="day in trip.days" :key="`p-${day.id}`" class="print-doc__day">
        <h2 class="print-doc__day-title">
          DAY {{ day.dayIndex }} · {{ day.date }} · {{ day.cityLabel }}
          <span class="print-doc__day-cost">¥{{ day.dayCost }}</span>
        </h2>
        <table class="print-doc__table">
          <thead>
            <tr>
              <th>时间</th>
              <th>安排</th>
              <th>类型</th>
              <th>交通</th>
              <th>费用</th>
              <th>开放时间 / 地址</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="node in day.nodes" :key="`p-${day.id}-${node.id}`">
              <td class="nowrap">{{ node.startTime }}–{{ node.endTime }}</td>
              <td>
                {{ node.name }}
                <span v-if="nodeFlag(node)" class="print-doc__flag">{{ nodeFlag(node) }}</span>
                <span v-if="node.timeConfidence === 'estimate'" class="print-doc__flag">时间估算</span>
              </td>
              <td>{{ typeText(node.nodeType) }}</td>
              <td class="nowrap">{{ printTransport(node) }}</td>
              <td class="nowrap">
                {{ Number(node.costAmount) > 0 ? `¥${node.costAmount}` : '免费' }}
              </td>
              <td class="print-doc__note">
                {{ node.openHours || '' }}
                <template v-if="node.openHours && node.address"> · </template>
                {{ node.address || '' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p class="print-doc__foot">
        开放时间来自第三方内容库，停留时长与交通耗时由系统推算；出行前请核实预约与闭馆日。
      </p>
    </section>
    <!-- 城市风貌 -->
    <header v-if="trip" :class="['hero', heroCover ? 'hero--photo' : 'hero--plain']">
      <img
        v-if="heroCover"
        :src="heroCover"
        :alt="trip.cities"
        class="hero__img"
        @error="coverFailed = true"
      />
      <button class="hero__back" aria-label="返回" @click="back">
        <van-icon name="arrow-left" size="18" />
      </button>
      <div class="hero__body">
        <span class="hero__badge">
          <van-icon name="fire-o" size="11" />
          AI 定制行程
        </span>
        <h1 class="hero__title">{{ trip.cities }}</h1>
        <div class="hero__meta">
          <span>
            <van-icon name="calendar-o" size="12" />
            {{ nightsText }}深度游
          </span>
          <span>
            <van-icon name="location-o" size="12" />
            {{ totalNodes }} 个打卡点
          </span>
        </div>
      </div>
    </header>

    <section v-if="loading" class="zl-card">
      <van-skeleton title :rows="6" />
    </section>

    <section v-else-if="error" class="zl-card">
      <p class="err">{{ error }}</p>
      <van-button size="small" plain type="primary" @click="load">重试</van-button>
    </section>

    <template v-else-if="trip">


      <!-- 悬浮：日程切换 + 快捷操作 -->
      <div class="daybar">
        <div class="daybar__tabs">
          <button
            v-for="day in trip.days"
            :key="day.id"
            :class="['daytab', activeDay === day.id ? 'is-on' : '']"
            @click="activeDay = day.id"
          >
            DAY {{ day.dayIndex }}
          </button>
        </div>
        <div class="daybar__actions">
          <button class="daybar__act" @click="openCollab">
            <van-icon name="share-o" size="14" />
            <span>分享</span>
          </button>
          <button class="daybar__act" @click="doPrint">
            <van-icon name="printer" size="14" />
            <span>打印</span>
          </button>
        </div>
      </div>

      <!-- 城市天气 -->
      <WeatherCard
        v-if="primaryCity"
        :city="primaryCity"
        :trip-start-date="trip.startDate"
        class="weather-slot"
      />

      <!-- 草稿：保存为正式 -->
      <section v-if="trip.status === 'draft' && trip.myRole === 'owner'" class="zl-card save">
        <div>
          <p class="save__title">保存为我的行程</p>
          <p class="zl-muted">保存后才能邀请同行人一起编辑</p>
        </div>
        <van-button size="small" type="primary" :loading="busy" @click="confirm">保存</van-button>
      </section>
      <!-- 编辑模式提示 -->
      <div v-if="editMode" class="edit-banner">
        <van-icon name="edit" size="14" />
        <span>编辑模式：点任意节点可调整时间、更换或删除。</span>
      </div>
      <div class="plan-summary">
        <span class="badge badge--info">{{ travelersText }}</span>
        <span class="badge badge--neutral">{{ dateRange }}</span>
        <span v-if="trip.status === 'draft'" class="badge badge--muted">草稿</span>
      </div>

      <!-- 预算：合计 + 四类目（D16） -->
      <section class="zl-card budget-card">
        <div class="budget-top">
          <div>
            <p class="tiny">已用 / 预算</p>
            <p :class="['budget-used', budgetOver ? 'is-over' : '']">¥{{ trip.budget.spent }}</p>
          </div>
          <div class="budget-right">
            <p class="tiny">{{ budgetOver ? '超出' : '剩余' }}</p>
            <p :class="['budget-rest', budgetOver ? 'is-over' : '']">
              ¥{{ budgetOver ? overAmount : trip.budget.remaining }}
            </p>
          </div>
        </div>
        <div class="bar">
          <div
            class="bar__fill"
            :class="{ 'bar__fill--over': budgetOver }"
            :style="{ width: usedPercent + '%' }"
          />
        </div>
        <div class="breakdown">
          <div v-for="item in budgetBreakdown" :key="item.key" class="breakdown__cell">
            <span class="breakdown__k">{{ item.label }}</span>
            <span class="breakdown__v">¥{{ item.value }}</span>
          </div>
        </div>
        <p class="tiny">总预算 ¥{{ trip.budget.amount }} · 出行 {{ travelersText }}</p>
        <p v-if="budgetOver" class="tiny budget-over-tip">
          超出 ¥{{ overAmount }}，可在下方「预算调整」里勾选要省的项
        </p>
      </section>

      <!-- 行前准备清单 -->
      <section v-if="checklist && checklist.total > 0" class="zl-card checklist-card">
        <button class="checklist-head" @click="checklistOpen = true">
          <div class="checklist-head__main">
            <p class="checklist-title">行前准备</p>
            <p class="tiny">
              已完成 {{ checklist.done }}/{{ checklist.total }}
              <template v-if="checklistNext"> · 下一项「{{ checklistNext.title }}」</template>
            </p>
          </div>
          <span class="checklist-pct">{{ checklistPercent }}%</span>
        </button>
        <div class="bar">
          <div class="bar__fill bar__fill--checklist" :style="{ width: checklistPercent + '%' }" />
        </div>
      </section>
      <!-- 时间推算说明 -->
      <div class="notice">
        <van-icon name="warning-o" size="14" />
        <span>本页时间均为系统推算：开放时间来自第三方（可核实），停留时长与交通耗时为预估，请以现场为准。</span>
      </div>

      <!-- 约束满足报告（可折叠） -->
      <section class="zl-card report-card">
        <button class="report-head" @click="reportOpen = !reportOpen">
          <van-icon :name="reportSatisfied ? 'checked' : 'warning-o'" size="15" />
          <div class="report-head__main">
            <p class="report-title">约束满足报告</p>
            <p class="tiny">{{ reportSummary }}</p>
          </div>
          <van-icon :name="reportOpen ? 'arrow-up' : 'arrow-down'" size="13" />
        </button>

        <div v-if="reportOpen" class="report-body">
          <ul class="report">
            <li v-for="item in trip.constraintReport.items" :key="item.name" class="report__item">
              <span :class="['dot', item.satisfied ? '' : 'dot--warn']" />
              <span class="report__name">{{ item.name }}</span>
              <span class="report__text">{{ item.reason }}</span>
            </li>
          </ul>
          <div v-if="(trip.constraintReport.downgrades?.length ?? 0) > 0" class="downgrades">
            <p class="tiny">已自动降档：</p>
            <p v-for="(item, index) in trip.constraintReport.downgrades" :key="index" class="downgrade">
              {{ item.from }} → {{ item.to }}（省 ¥{{ item.saved }}）
            </p>
          </div>
          <button class="link" @click="openChanges">查看变更记录</button>
        </div>
      </section>

      <!-- 超预算：预算调整（D12/D13，数据来自实时校验接口，不是生成时的快照） -->
      <section v-if="showAdjustPanel" class="zl-card adjust-card">
        <div class="adjust-head">
          <van-icon name="balance-o" size="15" />
          <div class="adjust-head__main">
            <p class="adjust-title">预算调整</p>
            <p class="tiny">已超出 ¥{{ overAmount }}，勾选要应用的调整项，由你决定怎么省</p>
          </div>
        </div>

        <p v-if="validationLoading" class="zl-muted adjust-loading">正在计算可调整项…</p>

        <div v-for="group in adjustGroups" :key="group.type" class="adjust-group">
          <p class="adjust-group__label">{{ group.label }}</p>
          <div
            v-for="option in group.options"
            :key="option.id"
            class="adjust-row"
            @click="toggleOption(option.id)"
          >
            <van-checkbox :model-value="selectedOptionIds.includes(option.id)" />
            <div class="adjust-row__body">
              <p class="adjust-row__title">
                <span class="adjust-row__name">{{ option.title }}</span>
                <span class="adjust-row__saving">省 ¥{{ moneyText(option.savingAmount) }}</span>
              </p>
              <p class="tiny">{{ option.detail }}</p>
              <p v-if="option.affectsOtherDays || option.isAnchor" class="adjust-row__tags">
                <span v-if="option.affectsOtherDays" class="adjust-tag">影响其他天</span>
                <span v-if="option.isAnchor" class="adjust-tag adjust-tag--anchor">来自攻略</span>
              </p>
            </div>
          </div>
        </div>

        <div class="adjust-foot">
          <span class="adjust-foot__sum">已选 {{ selectedOptionIds.length }} 项，可省 ¥{{ selectedSaving }}</span>
          <van-button
            size="small"
            type="primary"
            :loading="adjusting"
            :disabled="selectedOptionIds.length === 0"
            @click="applyAdjust"
          >
            应用调整
          </van-button>
        </div>
        <p class="tiny adjust-hint">应用后仍超支可以继续调整；也可以保留当前方案，按硬约束如实标出超出额。</p>
      </section>

      <!-- 全程地图（09 §4）：默认折叠，展开时才加载高德 SDK -->
      <TripMapCard
        v-if="trip"
        :nodes="mapNodes"
        :day-count="trip.dayCount"
        @select="openNodeById"
        @expanded="onMapExpanded"
        @load-failed="onMapLoadFailed"
      />

      <!-- 当天时间轴 -->
      <section v-if="activeDayData" class="timeline">
        <div class="timeline__head">
          <span class="timeline__date">{{ activeDayData.date }}</span>
          <span class="timeline__city">{{ activeDayData.cityLabel }}</span>
          <span class="timeline__cost">¥{{ activeDayData.dayCost }}</span>
        </div>

        <article
          v-for="(node, index) in activeDayData.nodes"
          :key="node.id"
          class="tl-item"
        >
          <div class="tl-rail">
            <span :class="['tl-num', editMode ? 'tl-num--editing' : '']">{{ index + 1 }}</span>
            <span v-if="index < activeDayData.nodes.length - 1" class="tl-line" />
          </div>

          <div :class="['tl-card', editMode ? 'tl-card--editing' : '']" @click="openNode(node)">
            <div :class="['tl-photo', coverOf(node) ? '' : 'tl-photo--plain']">
              <img
                v-if="coverOf(node)"
                :src="coverOf(node) ?? ''"
                :alt="node.name"
                class="tl-photo__img"
                loading="lazy"
                @error="onCoverError(node)"
              />
              <span v-else class="tl-photo__fallback">{{ node.name.slice(0, 2) }}</span>
              <span v-if="node.transport && node.transport.minutes > 0" class="tl-photo__tag">
                {{ node.transport.mode }}
              </span>
            </div>

            <div class="tl-body">
              <div class="tl-head">
                <h3 class="tl-name">{{ node.name }}</h3>
                <span
                  v-if="nodeFlag(node)"
                  :class="['tl-source', node.isPendingInfo ? 'tl-source--pending' : '']"
                >
                  {{ nodeFlag(node) }}
                </span>
                <span v-if="node.timeConfidence === 'estimate'" class="tl-flag">时间估算</span>
              </div>

              <p class="tl-sub">
                {{ typeText(node.nodeType) }} · {{ approachText(node) }}
                <template v-if="node.tags && node.tags.length > 0">
                  · {{ node.tags.slice(0, 2).join(' / ') }}
                </template>
              </p>

              <p v-if="node.reasonText" class="tl-desc">{{ node.reasonText }}</p>

              <div class="tl-meta">
                <div class="tl-meta__cell">
                  <span class="tl-meta__k">预计用时</span>
                  <span class="tl-meta__v">{{ durationText(node) }}</span>
                </div>
                <div class="tl-meta__cell">
                  <span class="tl-meta__k">参考费用</span>
                  <span class="tl-meta__v">{{ costText(node) }}</span>
                </div>
                <div class="tl-meta__cell">
                  <span class="tl-meta__k">建议时段</span>
                  <span class="tl-meta__v">{{ slotText(node) }}</span>
                </div>
                <div class="tl-meta__cell">
                  <span class="tl-meta__k">通勤</span>
                  <span class="tl-meta__v">{{ commuteText(node) }}</span>
                </div>
              </div>

              <div v-if="node.openHours || node.address" class="tl-tip">
                <van-icon name="light-o" size="13" />
                <span>
                  <template v-if="node.openHours">{{ node.openHours }}</template>
                  <template v-if="node.openHours && node.address"> · </template>
                  <template v-if="node.address">{{ node.address }}</template>
                </span>
              </div>
            </div>
          </div>
        </article>
      </section>

      <!-- 场景贴士 -->
      <section v-if="tips.length > 0" class="zl-card tips-card">
        <div class="tips-head">
          <span class="tips-head__title">
            <van-icon name="info-o" size="14" />
            已触发 {{ tips.length }} 条场景贴士
          </span>
        </div>
        <div v-for="tip in tips" :key="tip.id" class="tip">
          <div class="tip__body">
            <p class="tip__title">{{ tip.title }}</p>
            <p class="tiny">{{ tip.content }}</p>
          </div>
          <button class="tip__close" @click="closeTip(tip.id)">不再提示</button>
        </div>
      </section>

      <!-- 同行人 -->
      <section class="zl-card members-card">
        <div class="zl-row">
          <p class="sec__title">同行人</p>
          <button v-if="trip.myRole === 'owner' && trip.status === 'confirmed'" class="link" @click="openCollab">
            邀请
          </button>
        </div>
        <div class="members">
          <span v-for="member in members" :key="member.userId" class="member">
            {{ member.nickname }}<em v-if="member.role === 'owner'">创建者</em>
          </span>
        </div>
      </section>
    </template>

    <!-- 底部固定操作条（对齐原型） -->
    <div v-if="trip" class="cta-bar">
      <button class="cta cta--ghost" @click="toggleEdit">
        {{ editMode ? '完成' : '编辑行程' }}
      </button>
      <button class="cta cta--ghost" @click="openCollab">邀请</button>
      <button class="cta cta--primary" @click="openAgent">
        <van-icon name="fire-o" size="14" />
        AI 改一改
      </button>
    </div>
    <!-- 行前准备清单 -->
    <van-popup v-model:show="checklistOpen" position="bottom" round>
      <div class="sheet">
        <div class="checklist-sheet__head">
          <div>
            <p class="sheet__title">行前准备</p>
            <p class="tiny">按行程条件生成，同行人共享同一份进度</p>
          </div>
          <span class="checklist-pct">{{ checklist?.done ?? 0 }}/{{ checklist?.total ?? 0 }}</span>
        </div>

        <div v-for="group in checklist?.groups ?? []" :key="group.category" class="checklist-group">
          <p class="checklist-group__title">{{ group.label }}</p>
          <div
            v-for="item in group.items"
            :key="item.id"
            :class="['checklist-item', item.checked ? 'is-done' : '']"
          >
            <van-checkbox
              :model-value="item.checked"
              :disabled="togglingId === item.id"
              @update:model-value="toggleChecklist(item, Boolean($event))"
            />
            <span class="checklist-item__body">
              <span class="checklist-item__title">{{ item.title }}</span>
              <span v-if="item.note" class="checklist-item__note">{{ item.note }}</span>
              <span v-if="item.checked && item.checkedBy" class="checklist-item__by">
                {{ item.checkedBy }} 已准备
              </span>
            </span>
          </div>
        </div>
      </div>
    </van-popup>
    <!-- 节点操作 -->
    <van-action-sheet
      v-model:show="nodeSheet"
      :actions="nodeActions"
      cancel-text="取消"
      close-on-click-action
      @select="onNodeAction"
    />

    <!-- 节点详情（非编辑态：只读，不能改） -->
    <van-popup v-model:show="detailSheet" position="bottom" round>
      <div v-if="detailNode" class="sheet">
        <div class="node-detail__head">
          <div>
            <p class="sheet__title">{{ detailNode.name }}</p>
            <p class="zl-muted">
              {{ typeText(detailNode.nodeType) }} · 预计 {{ detailNode.durationMinutes }} 分钟
            </p>
          </div>
          <div class="node-detail__badges">
            <span :class="['badge', detailNode.timeConfidence === 'estimate' ? 'badge--warn' : '']">
              {{ detailNode.timeConfidence === 'estimate' ? '时间为预估' : '时间可核实' }}
            </span>
            <span v-if="nodeFlag(detailNode)" class="badge badge--info">{{ nodeFlag(detailNode) }}</span>
          </div>
        </div>

        <div class="kv">
          <span class="kv__k">时间</span>
          <span class="kv__v">{{ detailNode.startTime }} – {{ detailNode.endTime }}</span>
        </div>
        <div v-if="detailNode.transport && detailNode.transport.minutes > 0" class="kv">
          <span class="kv__k">交通</span>
          <span class="kv__v">
            {{ detailNode.transport.mode }} {{ detailNode.transport.minutes }} 分钟 · ¥{{ moneyText(detailNode.transportCost) }}
          </span>
        </div>
        <div class="kv">
          <span class="kv__k">费用</span>
          <span class="kv__v">
            {{ Number(detailNode.costAmount) > 0 ? `¥${detailNode.costAmount}` : '免费' }}
          </span>
        </div>
        <div v-if="detailNode.reasonText" class="kv">
          <span class="kv__k">推荐理由</span>
          <span class="kv__v">{{ detailNode.reasonText }}</span>
        </div>

        <p v-if="detailNode.sourceType === 'guide'" class="node-detail__source">
          名称与时长来自你导入的攻略，时间由系统推算。
        </p>

        <p class="node-detail__hint">
          想调整这个节点？先点下方「编辑行程」进入编辑模式。
        </p>
        <div class="node-detail__actions">
          <van-button v-if="detailNavUrl" block plain type="primary" @click="openNavigation">
            导航到此地点
          </van-button>
          <van-button v-if="detailNode.poiId" block plain @click="openPoiPage(detailNode.poiId)">
            查看完整介绍
          </van-button>
          <van-button block plain @click="enterEditFromDetail">进入编辑</van-button>
        </div>
      </div>
    </van-popup>

    <!-- 换一个 -->
    <van-popup v-model:show="candidateSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">换一个</p>
        <p v-if="candidatesLoading" class="zl-muted">加载中…</p>
        <p v-else-if="candidates.length === 0" class="zl-muted">附近没有可替换的内容</p>
        <div
          v-for="item in candidates"
          :key="item.poiId"
          class="candidate"
          @click="applyReplace(item)"
        >
          <div>
            <p class="candidate__name">{{ item.name }}</p>
            <p class="zl-muted">建议 {{ item.suggestedMinutes }} 分钟 · 人均 ¥{{ item.avgCost }}</p>
          </div>
          <span :class="['delta', Number(item.budgetDelta) > 0 ? 'delta--up' : '']">
            {{ Number(item.budgetDelta) >= 0 ? '+' : '' }}{{ item.budgetDelta }}
          </span>
        </div>
      </div>
    </van-popup>

    <!-- 改时间 -->
    <van-popup v-model:show="timeSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">调整时间</p>
        <div class="time-row">
          <input v-model="timeDraft.start" type="time" class="time-input" />
          <input v-model.number="timeDraft.duration" type="number" min="15" max="480" class="time-input" />
          <span class="zl-muted">分钟</span>
        </div>
        <van-button block type="primary" :loading="busy" @click="applyTime">保存</van-button>
      </div>
    </van-popup>

    <!-- 邀请同行人 -->
    <van-popup v-model:show="collabSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">邀请同行人</p>

        <div v-if="invitation" class="invite">
          <p class="invite__code">{{ invitation.code }}</p>
          <p class="zl-muted">
            {{ invitation.memberCount }}/{{ invitation.maxMembers }} 人 · 有效期至
            {{ formatDate(invitation.expiresAt) }}
          </p>
          <div class="invite__actions">
            <van-button size="small" type="primary" plain @click="copyCode">复制邀请码</van-button>
            <van-button size="small" plain @click="resetCode">重置</van-button>
          </div>
        </div>
        <van-button v-else block type="primary" :loading="busy" @click="resetCode">生成邀请码</van-button>

        <div class="member-list">
          <div v-for="member in members" :key="member.userId" class="member-row">
            <span>{{ member.nickname }}<em v-if="member.role === 'owner'">创建者</em></span>
            <span v-if="member.role !== 'owner'" class="member-actions">
              <button class="link" @click="onTransfer(member)">转交</button>
              <button class="link link--danger" @click="onRemove(member)">移除</button>
            </span>
          </div>
        </div>
      </div>
    </van-popup>

    <!-- 变更记录 -->
    <van-popup v-model:show="changesSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">变更记录</p>
        <p v-if="changes.length === 0" class="zl-muted">还没有修改记录</p>
        <div v-for="item in changes" :key="item.id" class="change">
          <p class="change__type">{{ changeText(item.changeType) }}</p>
          <p class="zl-muted">{{ formatTime(item.createdAt) }} · {{ item.actorRole === 'owner' ? '创建者' : '成员' }}</p>
          <p v-if="item.before" class="change__detail">{{ changeDetail(item) }}</p>
        </div>
      </div>
    </van-popup>

    <!-- AI 改一改 -->
    <van-popup v-model:show="agentSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">AI 改一改</p>
        <p class="zl-muted">说说想怎么调，AI 给出改动方案，确认后才写入行程。</p>

        <div class="ai__input">
          <input v-model="aiInstruction" placeholder="例如：第二天晚点出门 / 住宿换个便宜的" maxlength="200" @keyup.enter="askAi" />
          <van-button size="small" type="primary" :loading="aiLoading" @click="askAi">生成</van-button>
        </div>

        <div v-if="proposal" class="proposal">
          <p class="proposal__summary">{{ proposal.summary }}</p>
          <ul class="proposal__list">
            <li v-for="(change, index) in proposal.changes" :key="index">{{ change.display }}</li>
          </ul>
          <p class="proposal__impact">
            费用 ¥{{ proposal.impact.costBefore }} → ¥{{ proposal.impact.costAfter }} · {{ proposal.impact.note }}
          </p>
          <div class="proposal__actions">
            <van-button size="small" plain @click="dismissProposal">放弃</van-button>
            <van-button size="small" type="primary" :loading="applying" @click="acceptProposal">应用</van-button>
          </div>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import WeatherCard from '@/components/WeatherCard.vue';
import TripMapCard from '@/components/TripMapCard.vue';
import { showConfirmDialog, showToast } from 'vant';
import type {
  BudgetAdjustOption,
  BudgetAdjustType,
  DestinationItem,
  InvitationInfo,
  NodeCandidate,
  ProposalDetail,
  TripChangeEntry,
  TripDetail,
  ChecklistItem,
  TripChecklist,
  TripMemberInfo,
  TripNode,
  ValidationResult,
} from '@zhilv/contracts';
import {
  adjustBudget,
  applyProposal,
  confirmTrip,
  createInvitation,
  createProposal,
  dismissTripTip,
  fetchCandidates,
  fetchChecklist,
  fetchDestinations,
  fetchChanges,
  fetchInvitation,
  fetchMembers,
  fetchPendingProposal,
  fetchTask,
  fetchTrip,
  fetchTripCovers,
  fetchTripTips,
  rejectProposal,
  removeMember,
  removeNode,
  replaceNode,
  reportEvent,
  transferOwner,
  updateChecklistItem,
  updateNode,
  validateTrip,
} from '@/api/http';
import { buildAmapNavigationUrl, navModeOf } from '@/utils/navigation';

const route = useRoute();
const router = useRouter();
const trip = ref<TripDetail | null>(null);
const destinations = ref<DestinationItem[]>([]);
/** 当前展示的日子（参考样式一次只看一天） */
const activeDay = ref<number | null>(null);
/** 行程页天气按首个城市展示，避免多城行程卡片过多 */
const primaryCity = computed(() => trip.value?.days?.[0]?.cityLabel ?? '');
const coverFailed = ref(false);
const checklist = ref<TripChecklist | null>(null);
const checklistOpen = ref(false);
const togglingId = ref<number | null>(null);
const loading = ref(true);
const error = ref('');
const busy = ref(false);

const nodeSheet = ref(false);
const detailSheet = ref(false);
const detailNode = ref<TripNode | null>(null);
const activeNode = ref<TripNode | null>(null);
const nodeActions = [
  { name: '换一个', value: 'replace' },
  { name: '调整时间', value: 'time' },
  { name: '删除', value: 'remove', color: '#dc2626' },
];

const candidateSheet = ref(false);
const candidates = ref<NodeCandidate[]>([]);
const candidatesLoading = ref(false);

const timeSheet = ref(false);
const timeDraft = reactive({ start: '09:00', duration: 90 });

const changesSheet = ref(false);
const changes = ref<TripChangeEntry[]>([]);

const collabSheet = ref(false);
const members = ref<TripMemberInfo[]>([]);
const tips = ref<Array<{ id: number; title: string; content: string }>>([]);
const agentSheet = ref(false);
const editMode = ref(false);
const reportOpen = ref(false);
const aiInstruction = ref('');
const aiLoading = ref(false);
const applying = ref(false);
const proposal = ref<ProposalDetail | null>(null);
const invitation = ref<InvitationInfo | null>(null);

const tripId = computed(() => Number(route.params.id));

const budgetOver = computed(() => {
  if (!trip.value) return false;
  return Number(trip.value.budget.spent) > Number(trip.value.budget.amount);
});

const dateRange = computed(() => {
  const t = trip.value;
  if (!t) return '';
  return `${formatMd(t.startDate)} - ${formatMd(t.endDate)}`;
});

const travelersText = computed(() => {
  const t = trip.value?.travelers;
  if (!t) return '';
  const parts: string[] = [];
  if (t.adults > 0) parts.push(`${t.adults} 成人`);
  if ((t.children ?? 0) > 0) parts.push(`${t.children} 儿童`);
  if ((t.elders ?? 0) > 0) parts.push(`${t.elders} 老人`);
  return parts.join(' · ');
});

const reportSatisfied = computed(() =>
  (trip.value?.constraintReport.items ?? []).every((item) => item.satisfied),
);

const reportSummary = computed(() => {
  const items = trip.value?.constraintReport.items ?? [];
  const ok = items.filter((item) => item.satisfied).length;
  return `${items.length} 项约束，${ok} 项满足`;
});

const overAmount = computed(() => {
  const t = trip.value;
  if (!t) return '0.00';
  return Math.max(0, Number(t.budget.spent) - Number(t.budget.amount)).toFixed(2);
});

const usedPercent = computed(() => {
  if (!trip.value) return 0;
  const spent = Number(trip.value.budget.spent);
  const amount = Number(trip.value.budget.amount);
  if (amount <= 0) return 0;
  return Math.min(100, Math.round((spent / amount) * 100));
});

/* ---------- 预算四类目与超预算调整（D12–D16） ---------- */

const validation = ref<ValidationResult | null>(null);
const validationLoading = ref(false);
const selectedOptionIds = ref<string[]>([]);
const adjusting = ref(false);

const ADJUST_TYPE_LABELS: Record<BudgetAdjustType, string> = {
  remove_node: '删节点',
  downgrade_stay: '住宿降档',
  downgrade_food: '餐标下调',
  change_transport: '交通方式',
};

const budgetBreakdown = computed(() => {
  // 迁移前的行程可能没有 breakdown，缺省按 0 展示，不让页面崩
  const breakdown = trip.value?.budget.breakdown;
  return [
    { key: 'sight', label: '门票', value: breakdown?.sight ?? '0.00' },
    { key: 'food', label: '餐饮', value: breakdown?.food ?? '0.00' },
    { key: 'stay', label: '住宿', value: breakdown?.stay ?? '0.00' },
    { key: 'transport', label: '交通', value: breakdown?.transport ?? '0.00' },
  ];
});

const budgetOptions = computed<BudgetAdjustOption[]>(() => validation.value?.budgetOptions ?? []);

/** 未超支、或服务端没给建议时不留空壳面板 */
const showAdjustPanel = computed(() => budgetOver.value && budgetOptions.value.length > 0);

const adjustGroups = computed(() => {
  const order: BudgetAdjustType[] = ['remove_node', 'downgrade_stay', 'downgrade_food', 'change_transport'];
  return order
    .map((type) => ({
      type,
      label: ADJUST_TYPE_LABELS[type],
      options: budgetOptions.value.filter((option) => option.type === type),
    }))
    .filter((group) => group.options.length > 0);
});

const selectedSaving = computed(() => {
  const total = selectedOptionIds.value.reduce((sum, id) => {
    const option = budgetOptions.value.find((item) => item.id === id);
    return sum + Number(option?.savingAmount ?? 0);
  }, 0);
  return moneyText(total);
});

/** 每次拿到新建议都回到默认勾选（省钱最多且不影响其他天），换掉已失效的旧 id */
function syncRecommendedSelection(): void {
  const available = new Set(budgetOptions.value.map((option) => option.id));
  selectedOptionIds.value = (validation.value?.recommendedOptionIds ?? []).filter((id) =>
    available.has(id),
  );
}

async function loadValidation(): Promise<void> {
  validationLoading.value = true;
  try {
    validation.value = await validateTrip(tripId.value);
    syncRecommendedSelection();
  } catch (err) {
    validation.value = null;
    selectedOptionIds.value = [];
    showToast((err as Error).message);
  } finally {
    validationLoading.value = false;
  }
}

function toggleOption(optionId: string): void {
  const index = selectedOptionIds.value.indexOf(optionId);
  if (index >= 0) selectedOptionIds.value.splice(index, 1);
  else selectedOptionIds.value.push(optionId);
}

async function applyAdjust(): Promise<void> {
  if (selectedOptionIds.value.length === 0) {
    showToast('请先勾选要应用的调整');
    return;
  }
  adjusting.value = true;
  try {
    const result = await adjustBudget(tripId.value, [...selectedOptionIds.value]);
    // 行程与校验都要刷新：校验结果里的建议是实时算的，不是生成时的快照
    await load();
    const notes: string[] = [];
    if (result.skipped.length > 0) notes.push(`${result.skipped.length} 项已失效`);
    if (Number(overAmount.value) > 0) notes.push(`仍超出 ¥${overAmount.value}`);
    showToast(
      notes.length > 0
        ? `已调整，节省 ¥${result.saving}（${notes.join('，')}）`
        : `已调整，节省 ¥${result.saving}`,
    );
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    adjusting.value = false;
  }
}

function statusText(status: string): string {
  const map: Record<string, string> = {
    draft: '草稿',
    confirmed: '已确认',
    archived: '已归档',
    deleted: '已删除',
  };
  return map[status] ?? status;
}

/** 2027-10-01 → 10月1日，与原型展示一致 */
function formatMd(date: string): string {
  const [, month, day] = date.split('-');
  return `${Number(month)}月${Number(day)}日`;
}

function typeText(type: string): string {
  const map: Record<string, string> = {
    sight: '景点',
    food: '餐饮',
    stay: '住宿',
    transport: '交通',
  };
  return map[type] ?? type;
}

function changeText(type: string): string {
  const map: Record<string, string> = {
    node_add: '新增节点',
    node_remove: '删除节点',
    node_replace: '更换节点',
    node_move: '移动节点',
    node_time: '调整时间',
    condition_change: '修改行程信息',
  };
  return map[type] ?? type;
}

function changeDetail(item: TripChangeEntry): string {
  const before = (item.before ?? {}) as Record<string, unknown>;
  const after = (item.after ?? {}) as Record<string, unknown>;
  if (item.changeType === 'node_time') {
    return `${String(before.startTime ?? '')} → ${String(after.startTime ?? '')}`;
  }
  if (item.changeType === 'node_replace' || item.changeType === 'node_remove') {
    return String(before.name ?? '');
  }
  if (item.changeType === 'condition_change') {
    return `${String(before.title ?? '')} → ${String(after.title ?? '')}`;
  }
  return '';
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false });
}

/* ---------- 顶部风貌与当天筛选 ---------- */
const heroCover = computed(() => {
  if (coverFailed.value) return null;
  // 行程可能跨城，取第一个城市的风貌图
  const first = trip.value?.cities?.split(' · ')[0] ?? '';
  return destinations.value.find((item) => item.name === first)?.coverUrl ?? null;
});

const totalNodes = computed(
  () => trip.value?.days.reduce((sum, day) => sum + day.nodes.length, 0) ?? 0,
);

/** 地图卡点位序列：按天与节点顺序摊平，与时间轴阅读顺序一致 */
const mapNodes = computed<TripNode[]>(() => trip.value?.days.flatMap((day) => day.nodes) ?? []);

const activeDayData = computed(
  () => trip.value?.days.find((day) => day.id === activeDay.value) ?? trip.value?.days[0] ?? null,
);

/* ---------- 时间轴封面：自有封面优先，缺图时按天实时取高德图 ---------- */

/**
 * 实时封面只存在内存里：合规要求图片不落库不缓存（设计 08），
 * 这份映射只服务本次页面会话，刷新即失效。
 */
const liveCovers = ref<Record<number, string>>({});
/** 已请求过的 poiId：高德没图的点位不重复请求，避免切天来回刷配额 */
const coverAttempted = new Set<number>();
/** 加载失败的 poiId：图挂了就退回占位，不再重试 */
const failedCoverIds = ref<number[]>([]);

function coverOf(node: TripNode): string | null {
  if (node.coverUrl) return node.coverUrl;
  if (!node.poiId || failedCoverIds.value.includes(node.poiId)) return null;
  return liveCovers.value[node.poiId] ?? null;
}

function onCoverError(node: TripNode): void {
  if (node.coverUrl) {
    node.coverUrl = null;
    return;
  }
  if (node.poiId && !failedCoverIds.value.includes(node.poiId)) {
    failedCoverIds.value = [...failedCoverIds.value, node.poiId];
  }
}

/** 当前天「还没有封面且没请求过」的点位；变化时触发一次按天取图 */
const missingCoverKey = computed(() => {
  const day = activeDayData.value;
  if (!day) return '';
  return day.nodes
    .filter(
      (node) =>
        node.poiId &&
        !node.coverUrl &&
        !liveCovers.value[node.poiId] &&
        !coverAttempted.has(node.poiId),
    )
    .map((node) => node.poiId)
    .join(',');
});

async function loadDayCovers(): Promise<void> {
  const day = activeDayData.value;
  if (!day || !missingCoverKey.value) return;

  const pending = day.nodes.filter(
    (node) => node.poiId && missingCoverKey.value.includes(String(node.poiId)),
  );
  pending.forEach((node) => coverAttempted.add(node.poiId as number));

  try {
    const items = await fetchTripCovers(tripId.value, day.id);
    if (items.length === 0) return;
    const next = { ...liveCovers.value };
    for (const item of items) next[item.poiId] = item.url;
    liveCovers.value = next;
  } catch {
    // 取图失败不打扰用户：保留占位，详情页仍可看图
  }
}

watch(
  missingCoverKey,
  (key) => {
    if (key) void loadDayCovers();
  },
  { immediate: true },
);

/** 天数描述：2 天 1 晚 */
const nightsText = computed(() => {
  const days = trip.value?.dayCount ?? 0;
  return days > 1 ? `${days}天${days - 1}晚` : '1天';
});

function durationText(node: TripNode): string {
  if (node.nodeType === 'stay') return '过夜';
  const minutes = node.durationMinutes ?? 0;
  if (minutes < 60) return `${minutes}分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}小时` : `${hours}小时${rest}分`;
}

function costText(node: TripNode): string {
  const value = Number(node.avgCost ?? node.costAmount ?? 0);
  return value > 0 ? `¥${value}` : '免费';
}

/** 金额展示去掉无意义的小数尾巴：0.00 → 0，12.50 → 12.50 */
function moneyText(value: string | number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return '0';
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

/** 攻略点位标识：未核实的更明确标出来（D8 / D14） */
function nodeFlag(node: TripNode): string {
  if (node.isPendingInfo) return '来自攻略 · 未核实';
  if (node.sourceType === 'guide') return '来自攻略';
  return '';
}

/** 打印表格里的交通列：与页面同口径 */
function printTransport(node: TripNode): string {
  const transport = node.transport;
  const cost = `¥${moneyText(node.transportCost)}`;
  if (!transport || transport.minutes <= 0) return Number(node.transportCost ?? 0) > 0 ? cost : '—';
  return `${transport.mode} ${transport.minutes}分 · ${cost}`;
}

/** 从开始时间推断时段，不额外编造数据 */
function slotText(node: TripNode): string {
  const hour = Number((node.startTime ?? '09:00').slice(0, 2));
  if (hour < 11) return '上午';
  if (hour < 14) return '中午';
  if (hour < 18) return '下午';
  return '晚间';
}

function commuteText(node: TripNode): string {
  const transport = node.transport;
  if (!transport || transport.minutes <= 0) return '起点';
  return `${transport.mode} ${transport.minutes}分`;
}

/** 卡片副行的交通描述：方式 + 耗时 + 费用，例如「步行 15 分钟 · ¥0」 */
function approachText(node: TripNode): string {
  const transport = node.transport;
  const cost = Number(node.transportCost ?? 0);
  const costLabel = `¥${moneyText(node.transportCost)}`;
  if (!transport || transport.minutes <= 0) return cost > 0 ? costLabel : '出发点';
  return `${transport.mode} ${transport.minutes} 分钟 · ${costLabel}`;
}

const checklistPercent = computed(() => {
  const total = checklist.value?.total ?? 0;
  if (total === 0) return 0;
  return Math.round(((checklist.value?.done ?? 0) / total) * 100);
});

/** 卡片上提示的「下一项」：第一个没勾的 */
const checklistNext = computed(() => {
  for (const group of checklist.value?.groups ?? []) {
    const found = group.items.find((item) => !item.checked);
    if (found) return found;
  }
  return null;
});

async function loadChecklist(): Promise<void> {
  try {
    checklist.value = await fetchChecklist(tripId.value);
  } catch {
    // 清单是辅助信息，加载失败不影响主流程
    checklist.value = null;
  }
}

async function toggleChecklist(item: ChecklistItem, checked: boolean): Promise<void> {
  if (!checklist.value) return;
  togglingId.value = item.id;
  const before = item.checked;
  item.checked = checked; // 先乐观更新，避免勾选有明显延迟
  try {
    await updateChecklistItem(tripId.value, item.id, checked);
    await loadChecklist();
  } catch (err) {
    item.checked = before;
    showToast((err as Error).message);
  } finally {
    togglingId.value = null;
  }
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    if (!Number.isInteger(tripId.value) || tripId.value <= 0) throw new Error('行程编号不正确');
    const [detail, destinationList] = await Promise.all([
      fetchTrip(tripId.value),
      // 城市风貌图来自内容库；取不到就回退渐变，不影响行程本身
      fetchDestinations().catch(() => [] as DestinationItem[]),
    ]);
    trip.value = detail;
    destinations.value = destinationList;
    activeDay.value = detail.days[0]?.id ?? null;
    void loadChecklist();
    // 校验与预算建议实时拉取：任何节点编辑后 load() 都会刷新，避免用生成时的快照
    await loadValidation();
  } catch (err) {
    error.value = `行程加载失败：${(err as Error).message}`;
  } finally {
    loading.value = false;
  }
}

/** 打印：直接调用浏览器打印，走系统对话框另存 PDF */
function doPrint(): void {
  window.print();
}

async function confirm(): Promise<void> {
  busy.value = true;
  try {
    trip.value = await confirmTrip(tripId.value);
    showToast('已保存为我的行程');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
  }
}

function openNode(node: TripNode): void {
  // 非编辑态只展示详情：否则「编辑行程」这个开关等于没有，
  // 用户随手一点就把已确认的行程改了
  if (!editMode.value) {
    detailNode.value = node;
    detailSheet.value = true;
    return;
  }

  activeNode.value = node;
  nodeSheet.value = true;
}

/** 地图标记点击：与时间轴点击走同一入口，编辑态行为保持一致 */
function openNodeById(nodeId: number): void {
  const node = mapNodes.value.find((item) => item.id === nodeId);
  if (!node) return;
  openNode(node);
}

function onMapExpanded(payload: {
  pointCount: number;
  missingCoordCount: number;
  loadMs: number;
}): void {
  reportEvent({
    eventName: 'map_expanded',
    tripId: tripId.value,
    props: {
      pointCount: payload.pointCount,
      missingCoordCount: payload.missingCoordCount,
      loadMs: payload.loadMs,
    },
  });
}

function onMapLoadFailed(payload: { reason: 'key' | 'load' | 'timeout'; host: string }): void {
  reportEvent({
    eventName: 'map_load_failed',
    tripId: tripId.value,
    props: { reason: payload.reason, host: payload.host },
  });
}

/** 从详情弹层直接进入编辑，省得用户再找底部按钮 */
/** 跳到内容详情页（同一 POI 的完整介绍） */
function openPoiPage(poiId: number): void {
  detailSheet.value = false;
  void router.push(`/pois/${poiId}`);
}

/** 无坐标的节点不提供导航入口（09 §5.3），按钮直接不渲染而不是置灰 */
const detailNavUrl = computed(() => {
  const node = detailNode.value;
  if (!node?.coordinate) return null;
  return buildAmapNavigationUrl({
    name: node.name,
    coordinate: node.coordinate,
    mode: navModeOf(node.transport?.mode),
  });
});

/**
 * 当前页跳高德 URI：移动端由高德 App 承接路线，用户返回后仍停在方案页，
 * 因此不做新标签页打开。
 */
function openNavigation(): void {
  const node = detailNode.value;
  const url = detailNavUrl.value;
  if (!node || !url) return;

  reportEvent({
    eventName: 'node_navigate_clicked',
    tripId: tripId.value,
    props: {
      nodeId: node.id,
      nodeType: node.nodeType,
      mode: navModeOf(node.transport?.mode),
      platform: 'mobile',
    },
  });
  window.location.href = url;
}

function enterEditFromDetail(): void {
  const node = detailNode.value;
  detailSheet.value = false;
  editMode.value = true;
  if (node) {
    activeNode.value = node;
    nodeSheet.value = true;
  }
}

async function onNodeAction(action: { value: string }): Promise<void> {
  const node = activeNode.value;
  if (!node) return;

  if (action.value === 'replace') {
    candidateSheet.value = true;
    candidatesLoading.value = true;
    try {
      candidates.value = await fetchCandidates(tripId.value, node.id);
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      candidatesLoading.value = false;
    }
    return;
  }

  if (action.value === 'time') {
    timeDraft.start = node.startTime ?? '09:00';
    timeDraft.duration = node.durationMinutes ?? 90;
    timeSheet.value = true;
    return;
  }

  if (action.value === 'remove') {
    try {
      await showConfirmDialog({ title: '删除这个节点？', message: node.name });
    } catch {
      return;
    }
    busy.value = true;
    try {
      const removed = await removeNode(tripId.value, node.id);
      await load();
      showToast(removed.budget.over ? '已删除，注意预算已超' : '已删除');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      busy.value = false;
    }
  }
}

async function applyReplace(item: NodeCandidate): Promise<void> {
  const node = activeNode.value;
  if (!node) return;
  busy.value = true;
  try {
    await replaceNode(tripId.value, node.id, item.poiId);
    candidateSheet.value = false;
    await load();
    showToast('已更换');
  } catch (err) {
    const message = (err as Error).message;
    showToast(message);
  } finally {
    busy.value = false;
  }
}

async function applyTime(): Promise<void> {
  const node = activeNode.value;
  if (!node) return;
  busy.value = true;
  try {
    await updateNode(tripId.value, node.id, {
      startTime: timeDraft.start,
      durationMinutes: timeDraft.duration,
    });
    timeSheet.value = false;
    await load();
    showToast('已调整');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
  }
}

function toggleEdit(): void {
  editMode.value = !editMode.value;
  // 退出编辑时收起可能还开着的节点操作弹层，避免用户以为还能改
  if (!editMode.value) {
    nodeSheet.value = false;
  }
}

function openAgent(): void {
  agentSheet.value = true;
}

function back(): void {
  router.back();
}

/** 刷新页面后恢复未处理的提案，避免生成完就消失 */
async function loadPendingProposal(): Promise<void> {
  try {
    proposal.value = await fetchPendingProposal(tripId.value);
  } catch {
    proposal.value = null;
  }
}

/** AI 调整：生成提案 → 用户确认后才真正改行程 */
async function askAi(): Promise<void> {
  const instruction = aiInstruction.value.trim();
  if (instruction.length < 2) {
    showToast('多说一点想怎么调整');
    return;
  }
  aiLoading.value = true;
  try {
    proposal.value = await createProposal(tripId.value, instruction);
  } catch (err) {
    showToast((err as Error).message);
    proposal.value = null;
  } finally {
    aiLoading.value = false;
  }
}

async function acceptProposal(): Promise<void> {
  if (!proposal.value) return;
  applying.value = true;
  try {
    await applyProposal(proposal.value.id);
    proposal.value = null;
    aiInstruction.value = '';
    await load();
    showToast('已按方案调整');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    applying.value = false;
  }
}

async function dismissProposal(): Promise<void> {
  if (!proposal.value) return;
  try {
    await rejectProposal(proposal.value.id);
  } catch {
    // 取消失败不阻断本地收起
  }
  proposal.value = null;
}

async function loadTips(): Promise<void> {
  try {
    tips.value = await fetchTripTips(tripId.value);
  } catch {
    tips.value = [];
  }
}

async function closeTip(tipId: number): Promise<void> {
  try {
    await dismissTripTip(tripId.value, tipId);
    tips.value = tips.value.filter((item) => item.id !== tipId);
  } catch (err) {
    showToast((err as Error).message);
  }
}

async function loadMembers(): Promise<void> {
  try {
    members.value = await fetchMembers(tripId.value);
  } catch {
    members.value = [];
  }
}

async function openCollab(): Promise<void> {
  collabSheet.value = true;
  await loadMembers();
  try {
    invitation.value = await fetchInvitation(tripId.value);
  } catch {
    invitation.value = null;
  }
}

async function resetCode(): Promise<void> {
  busy.value = true;
  try {
    invitation.value = await createInvitation(tripId.value);
    showToast('邀请码已生成');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
  }
}

async function copyCode(): Promise<void> {
  if (!invitation.value) return;
  try {
    await navigator.clipboard.writeText(invitation.value.code);
    showToast('已复制');
  } catch {
    showToast(invitation.value.code);
  }
}

async function onRemove(member: TripMemberInfo): Promise<void> {
  try {
    await showConfirmDialog({ title: '移除该成员？', message: member.nickname });
  } catch {
    return;
  }
  try {
    await removeMember(tripId.value, member.userId);
    await loadMembers();
    showToast('已移除');
  } catch (err) {
    showToast((err as Error).message);
  }
}

async function onTransfer(member: TripMemberInfo): Promise<void> {
  try {
    await showConfirmDialog({
      title: '转交行程给 TA？',
      message: `转交后「${member.nickname}」成为创建者，你变为普通成员。`,
    });
  } catch {
    return;
  }
  try {
    await transferOwner(tripId.value, member.userId);
    await loadMembers();
    await load();
    collabSheet.value = false;
    showToast('已转交');
  } catch (err) {
    showToast((err as Error).message);
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('zh-CN');
}

async function openChanges(): Promise<void> {
  changesSheet.value = true;
  try {
    changes.value = await fetchChanges(tripId.value);
  } catch (err) {
    showToast((err as Error).message);
  }
}

onMounted(async () => {
  await load();
  await loadMembers();
  await loadTips();
  await loadPendingProposal();
});
</script>

<style scoped>
.weather-slot {
  margin-top: var(--zl-space-3);
}

/* ================= 打印 ================= */
.print-doc {
  display: none;
}

@media print {
  /* 屏幕上的交互外壳一律不打印 */
  :global(body) {
    background: #fff;
  }

  :global(.van-tabbar),
  :global(.van-popup),
  :global(.van-overlay),
  :global(.van-action-sheet) {
    display: none !important;
  }

  .hero,
  .daybar,
  .plan-summary,
  .budget-card,
  .save,
  .edit-banner,
  .notice,
  .report-card,
  .adjust-card,
  .checklist-card,
  .timeline,
  .timeline__head,
  .tips-card,
  .members-card,
  .cta-bar,
  .sheet {
    display: none !important;
  }

  .detail {
    padding: 0 !important;
    background: #fff;
  }

  .print-doc {
    display: block;
    color: #000;
  }

  .print-doc__title {
    margin: 0 0 4px;
    font-size: 20px;
    font-weight: 700;
  }

  .print-doc__meta {
    margin: 0 0 14px;
    font-size: 11px;
    color: #444;
  }

  .print-doc__day {
    margin-bottom: 14px;
    break-inside: avoid;
  }

  .print-doc__day-title {
    display: flex;
    justify-content: space-between;
    margin: 0 0 5px;
    padding-bottom: 3px;
    border-bottom: 1px solid #999;
    font-size: 13px;
  }

  .print-doc__day-cost {
    font-weight: 600;
  }

  .print-doc__table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10.5px;
  }

  .print-doc__table th {
    text-align: left;
    padding: 3px 4px;
    border-bottom: 1px solid #ccc;
    color: #555;
    font-weight: 600;
  }

  .print-doc__table td {
    padding: 3px 4px;
    border-bottom: 1px solid #eee;
    vertical-align: top;
  }

  .print-doc__flag {
    margin-left: 4px;
    font-size: 9px;
    color: #b45309;
  }

  .print-doc__note {
    color: #555;
  }

  .nowrap {
    white-space: nowrap;
  }

  /* 类型 / 交通 列内容短，别让它们折成两行 */
  .print-doc__table th:nth-child(3),
  .print-doc__table td:nth-child(3),
  .print-doc__table th:nth-child(4),
  .print-doc__table td:nth-child(4) {
    white-space: nowrap;
  }

  .print-doc__foot {
    margin-top: 10px;
    font-size: 9.5px;
    color: #777;
  }

  /* 表格行尽量不要被分页截断 */
  .print-doc__table tr {
    break-inside: avoid;
  }
}

/* ---------- 行前准备 ---------- */
/* ---------- 行前准备 ---------- */
.checklist-card {
  padding: var(--zl-space-3) var(--zl-space-4);
}

.checklist-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
  width: 100%;
  border: none;
  background: none;
  padding: 0;
  text-align: left;
}

.checklist-title {
  margin: 0 0 2px;
  font-size: 14px;
  font-weight: 600;
}

.checklist-pct {
  flex: none;
  font-size: 15px;
  font-weight: 700;
  color: var(--zl-color-primary);
}

.bar__fill--checklist {
  background: linear-gradient(90deg, #10b981, #0f766e);
}

.checklist-card .bar {
  margin-top: var(--zl-space-2);
}

.checklist-sheet__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--zl-space-3);
  margin-bottom: var(--zl-space-3);
}

.checklist-group {
  margin-bottom: var(--zl-space-3);
}

.checklist-group__title {
  margin: 0 0 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--zl-text-3);
  letter-spacing: 0.3px;
}

.checklist-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid var(--zl-border);
}

.checklist-item:last-child {
  border-bottom: none;
}

.checklist-item__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.checklist-item__title {
  font-size: var(--zl-font-sm);
  color: var(--zl-text-1);
}

.checklist-item.is-done .checklist-item__title {
  color: var(--zl-text-3);
  text-decoration: line-through;
}

.checklist-item__note {
  font-size: 11px;
  line-height: 1.5;
  color: var(--zl-text-3);
}

.checklist-item__by {
  font-size: 10.5px;
  color: var(--zl-color-primary);
}

/* ================= 城市风貌 ================= */
.hero {
  position: relative;
  height: 240px;
  margin: calc(var(--zl-space-3) * -1) calc(var(--zl-space-4) * -1) var(--zl-space-3);
  overflow: hidden;
  display: flex;
  align-items: flex-end;
}

.hero--plain {
  background: linear-gradient(135deg, #1e3a5f 0%, #2d5b8e 55%, #3f6fa8 100%);
}

.hero__img {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.hero--photo::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(
    to top,
    rgba(8, 15, 24, 0.9) 0%,
    rgba(8, 15, 24, 0.45) 48%,
    rgba(8, 15, 24, 0.15) 100%
  );
}

.hero__back {
  position: absolute;
  top: var(--zl-space-3);
  left: var(--zl-space-4);
  z-index: 3;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.86);
  color: var(--zl-text-1);
  backdrop-filter: blur(6px);
}

.hero__body {
  position: relative;
  z-index: 2;
  width: 100%;
  padding: var(--zl-space-4);
}

.hero__badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  margin-bottom: 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  border: 1px solid rgba(255, 255, 255, 0.28);
  color: #fff;
  font-size: 10.5px;
  letter-spacing: 0.4px;
  backdrop-filter: blur(4px);
}

.hero__title {
  margin: 0 0 8px;
  font-size: 28px;
  line-height: 1.15;
  font-weight: 700;
  color: #fff;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
}

.hero__meta {
  display: flex;
  gap: 14px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
}

.hero__meta span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

/* ================= 悬浮日程条 ================= */
.daybar {
  position: relative;
  z-index: 5;
  /* 上移压住风貌图底部，形成悬浮卡片效果（宽屏取消，见文件末尾媒体查询） */
  margin-top: -22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
  padding: 7px 8px 7px 10px;
  margin-bottom: var(--zl-space-3);
  border-radius: 999px;
  background: #fff;
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.12);
}

.daybar__tabs {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}

.daybar__tabs::-webkit-scrollbar {
  display: none;
}

.daytab {
  flex: none;
  padding: 7px 14px;
  border: none;
  border-radius: 999px;
  background: none;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--zl-text-3);
  white-space: nowrap;
}

.daytab.is-on {
  background: #0f172a;
  color: #fff;
}

.daybar__actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.daybar__act {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 7px 10px;
  border: none;
  border-radius: 999px;
  background: none;
  font-size: 12px;
  color: var(--zl-text-2);
}

.daybar__act--primary {
  background: var(--zl-color-primary);
  color: #fff;
  font-weight: 600;
}

.plan-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: var(--zl-space-2) 0 var(--zl-space-3);
}

/* ================= 时间轴 ================= */
.timeline {
  margin-top: var(--zl-space-5);
}

.timeline__head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: var(--zl-space-3) 2px var(--zl-space-4);
  font-size: 12px;
  color: var(--zl-text-3);
}

.timeline__date {
  font-weight: 600;
  color: var(--zl-text-1);
}

.timeline__city {
  flex: 1;
}

.tl-item {
  display: flex;
  gap: 10px;
}

.tl-rail {
  flex: none;
  width: 30px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.tl-num {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #fff;
  border: 1px solid var(--zl-border);
  font-size: 12px;
  font-weight: 600;
  color: var(--zl-text-2);
}

.tl-num--editing {
  border-color: var(--zl-color-primary);
  color: var(--zl-color-primary);
}

.tl-line {
  flex: 1;
  width: 0;
  margin: 4px 0;
  border-left: 1px dashed var(--zl-border);
}

.tl-card {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 12px;
  margin-bottom: var(--zl-space-3);
  padding: 10px;
  border-radius: var(--zl-radius-lg);
  background: #fff;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
}

.tl-card--editing {
  box-shadow: inset 0 0 0 1px rgba(15, 118, 110, 0.4), 0 2px 10px rgba(15, 23, 42, 0.06);
}

.tl-photo {
  position: relative;
  flex: none;
  width: 108px;
  height: 108px;
  border-radius: var(--zl-radius-md);
  overflow: hidden;
  background: #e8eef5;
}

.tl-photo--plain {
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #e0ece8, #cfe3f0);
}

.tl-photo__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.tl-photo__fallback {
  font-size: 20px;
  font-weight: 600;
  color: var(--zl-color-primary);
  opacity: 0.65;
}

.tl-photo__tag {
  position: absolute;
  left: 5px;
  top: 5px;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.62);
  color: #fff;
  font-size: 9.5px;
  backdrop-filter: blur(4px);
}

.tl-body {
  flex: 1;
  min-width: 0;
}

.tl-head {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-bottom: 3px;
}

.tl-name {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--zl-text-1);
}

.tl-flag {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: #fffbeb;
  color: #b45309;
  font-size: 9.5px;
}

/* 攻略点位标识 */
.tl-source {
  flex: none;
  padding: 1px 6px;
  border-radius: var(--zl-radius-full);
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
  font-size: 9.5px;
  white-space: nowrap;
}

.tl-source--pending {
  background: var(--zl-bg-page);
  color: var(--zl-color-warning);
}

.tl-sub {
  margin: 0 0 5px;
  font-size: 11px;
  color: var(--zl-text-3);
}

.tl-desc {
  margin: 0 0 8px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--zl-text-2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.tl-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px 10px;
  padding: 7px 0;
  border-top: 1px solid var(--zl-border);
}

.tl-meta__cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.tl-meta__k {
  font-size: 9.5px;
  color: var(--zl-text-3);
  white-space: nowrap;
}

.tl-meta__v {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--zl-text-1);
}

.tl-tip {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 8px;
  padding: 7px 9px;
  border-radius: var(--zl-radius-md);
  background: #f6f8fa;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--zl-text-2);
}

/* 窄屏：图片改为上方通栏，避免文字被挤成两三个字一行 */
@media (max-width: 389px) {
  .tl-card {
    flex-direction: column;
  }

  .tl-photo {
    width: 100%;
    height: 132px;
  }
}

/* 宽屏：卡片更宽，图片放大 */
@media (min-width: 900px) {
  .hero {
    height: 280px;
    margin: 0 0 var(--zl-space-4);
    border-radius: var(--zl-radius-lg);
  }

  .daybar {
    /* 风貌图在宽屏有圆角，不再压上去，否则会盖住行程摘要 */
    margin-top: 0;
  }

  .tl-photo {
    width: 160px;
    height: 120px;
  }

  .tl-name {
    font-size: 16px;
  }

  .tl-desc {
    font-size: 12.5px;
    -webkit-line-clamp: 3;
  }

  .tl-meta {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
/* ---------- 节点详情（只读） ---------- */
.node-detail__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--zl-space-3);
  margin-bottom: var(--zl-space-3);
}

.node-detail__head .sheet__title {
  margin-bottom: 2px;
}

.node-detail__badges {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--zl-space-1);
  flex: none;
}

.node-detail__source {
  margin: var(--zl-space-3) 0 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
  line-height: 1.6;
}

.node-detail__actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.node-detail__hint {
  margin: var(--zl-space-4) 0 var(--zl-space-2);
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
  text-align: center;
}

.kv {
  display: flex;
  align-items: flex-start;
  gap: var(--zl-space-3);
  padding: 9px 0;
  border-bottom: 1px solid var(--zl-border);
  font-size: var(--zl-font-sm);
}

.kv:last-of-type {
  border-bottom: none;
}

.kv__k {
  flex: 0 0 68px;
  color: var(--zl-text-3);
}

.kv__v {
  flex: 1;
  text-align: right;
  color: var(--zl-text-1);
}

/* ---------- 编辑态提示 ---------- */
.nodes--editing .node--editing {
  border-radius: var(--zl-radius-md);
  background: var(--zl-color-primary-bg);
  box-shadow: inset 0 0 0 1px rgba(15, 118, 110, 0.28);
  cursor: pointer;
}

.nodes--editing .node--editing + .node--editing {
  margin-top: 6px;
}
/* ---------- 顶栏 ---------- */
.appbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 0 10px;
}

.appbar__main {
  flex: 1;
  min-width: 0;
}

.appbar__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.appbar__sub {
  margin: 1px 0 0;
  font-size: 11.5px;
  color: var(--zl-text-3);
}

.appbar__right {
  display: flex;
  gap: 2px;
}

.appbar__icon {
  width: 34px;
  height: 34px;
  flex: none;
  border: none;
  background: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--zl-text-2);
}

/* ---------- 编辑提示 ---------- */
.edit-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding: 9px 12px;
  border-radius: 12px;
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
  font-size: 11.5px;
  line-height: 1.5;
}

/* ---------- 方案标题 ---------- */
.plan-head {
  margin: 4px 2px 12px;
}

.plan-name {
  margin: 0 0 7px;
  font-size: 19px;
  font-weight: 700;
}

.plan-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  background: #f1f5f9;
  color: var(--zl-text-2);
}

.badge--info {
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
}

.badge--neutral {
  background: #f1f5f9;
  color: var(--zl-text-2);
}

.badge--muted {
  background: #fef3c7;
  color: #b45309;
}

/* ---------- 预算卡 ---------- */
.budget-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 10px;
}

.budget-right {
  text-align: right;
}

.budget-used {
  margin: 2px 0 0;
  font-size: 22px;
  font-weight: 700;
}

.budget-used.is-over {
  color: var(--zl-color-danger);
}

.budget-rest {
  margin: 2px 0 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--zl-color-primary);
}

.budget-rest.is-over {
  color: var(--zl-color-danger);
}

/* 四类目 */
.breakdown {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--zl-space-2);
  margin-bottom: var(--zl-space-2);
  padding: var(--zl-space-2) 0;
  border-top: 1px dashed var(--zl-border);
}

.breakdown__cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.breakdown__k {
  font-size: 10px;
  color: var(--zl-text-3);
}

.breakdown__v {
  font-size: var(--zl-font-xs);
  font-weight: 600;
  color: var(--zl-text-1);
}

.budget-over-tip {
  margin-top: var(--zl-space-1);
  color: var(--zl-color-danger);
}

/* ---------- 预算调整面板 ---------- */
.adjust-head {
  display: flex;
  align-items: flex-start;
  gap: var(--zl-space-2);
  margin-bottom: var(--zl-space-3);
  color: var(--zl-color-danger);
}

.adjust-head__main {
  flex: 1;
  min-width: 0;
}

.adjust-title {
  margin: 0 0 2px;
  font-size: var(--zl-font-md);
  font-weight: 600;
  color: var(--zl-text-1);
}

.adjust-loading {
  margin: 0 0 var(--zl-space-2);
}

.adjust-group + .adjust-group {
  margin-top: var(--zl-space-3);
}

.adjust-group__label {
  margin: 0 0 var(--zl-space-1);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.3px;
  color: var(--zl-text-3);
}

.adjust-row {
  display: flex;
  align-items: flex-start;
  gap: var(--zl-space-2);
  padding: var(--zl-space-2) 0;
  border-bottom: 1px solid var(--zl-border);
}

.adjust-row:last-child {
  border-bottom: none;
}

.adjust-row__body {
  flex: 1;
  min-width: 0;
}

.adjust-row__title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--zl-space-2);
  margin: 0 0 2px;
}

.adjust-row__name {
  font-size: var(--zl-font-sm);
  font-weight: 600;
  color: var(--zl-text-1);
}

.adjust-row__saving {
  flex: none;
  font-size: var(--zl-font-sm);
  font-weight: 600;
  color: var(--zl-color-primary);
}

.adjust-row__tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--zl-space-1);
  margin: 4px 0 0;
}

.adjust-tag {
  padding: 1px 6px;
  border-radius: var(--zl-radius-full);
  background: var(--zl-bg-page);
  color: var(--zl-text-2);
  font-size: 9.5px;
}

.adjust-tag--anchor {
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
}

.adjust-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-3);
  padding-top: var(--zl-space-3);
  border-top: 1px solid var(--zl-border);
}

.adjust-foot__sum {
  font-size: var(--zl-font-xs);
  color: var(--zl-text-2);
}

.adjust-hint {
  margin-top: var(--zl-space-2);
  line-height: 1.6;
}

.tiny {
  margin: 0;
  font-size: 10.5px;
  color: var(--zl-text-3);
}

/* ---------- 时间推算说明 ---------- */
.notice {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 9px 12px;
  margin: 10px 0;
  border-radius: 12px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
  font-size: 11px;
  line-height: 1.6;
}

/* ---------- 约束报告 ---------- */
.report-card {
  padding: 0;
  overflow: hidden;
}

.report-head {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 13px 14px;
  border: none;
  background: none;
  text-align: left;
  color: var(--zl-color-primary);
}

.report-head__main {
  flex: 1;
  min-width: 0;
}

.report-title {
  margin: 0 0 1px;
  font-size: 13px;
  font-weight: 600;
  color: var(--zl-text-1);
}

.report-body {
  padding: 0 14px 13px;
}

.report-body .link {
  margin-top: 6px;
}

/* ---------- 场景贴士 ---------- */
.tips-card {
  background: #fffdf9;
  border-color: #f0e2cf;
}

.tips-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.tips-head__title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: #bb6b34;
}

.tips-card .tip {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 7px 0;
  border-top: 1px dashed #f0e2cf;
}

.tips-card .tip__body {
  flex: 1;
  min-width: 0;
}

.tips-card .tip__title {
  margin: 0 0 2px;
  font-size: 12.5px;
  font-weight: 600;
  color: #6a5540;
}

.tips-card .tip__close {
  flex: none;
  border: none;
  background: none;
  padding: 0;
  font-size: 11px;
  color: #bb6b34;
}

/* ---------- 同行人 ---------- */
.members-card .sec__title {
  margin: 0;
}

/* ---------- 底部固定操作条 ---------- */
.cta-bar {
  position: fixed;
  left: 50%;
  bottom: calc(var(--zl-tabbar-height));
  transform: translateX(-50%);
  width: 100%;
  max-width: var(--zl-content-width);
  display: flex;
  gap: 8px;
  padding: 10px var(--zl-space-4) 10px;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(10px);
  border-top: 1px solid var(--zl-border);
  z-index: 20;
}

.cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 10px 14px;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--zl-border);
  background: #fff;
  color: var(--zl-text-1);
  flex: 1;
}

.cta--ghost {
  background: #fff;
}


.cta--primary {
  flex: 1.25;
  border-color: var(--zl-color-primary);
  background: var(--zl-color-primary);
  color: #fff;
}

/* 给底部操作条让位，最后一张卡不被遮挡 */
.detail {
  padding-bottom: calc(var(--zl-tabbar-height) + 76px);
}

/* ---------- AI 弹层 ---------- */
.ai__input {
  display: flex;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-3);
}

.ai__input input {
  flex: 1;
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-md);
  padding: 8px 12px;
  font-size: var(--zl-font-sm);
  outline: none;
}


.ai__head {
  margin-bottom: var(--zl-space-3);
}

.ai__title {
  margin: 0 0 2px;
  font-weight: 600;
}


.proposal {
  margin-top: var(--zl-space-3);
  padding: var(--zl-space-3);
  background: var(--zl-color-primary-bg);
  border-radius: var(--zl-radius-md);
}

.proposal__summary {
  margin: 0 0 6px;
  font-weight: 600;
  font-size: var(--zl-font-sm);
}

.proposal__list {
  margin: 0 0 6px;
  padding-left: 18px;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-2);
}

.proposal__impact {
  margin: 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-color-primary);
}

.proposal__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-3);
}
.export :deep(.van-button),
.save :deep(.van-button) {
  /* 侧栏变窄时按钮会被压成两行，固定不收缩 */
  flex: none;
}

.export {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
}

.export__title {
  margin: 0 0 2px;
  font-weight: 600;
}
.tips .tip {
  display: flex;
  align-items: flex-start;
  gap: var(--zl-space-3);
  padding: var(--zl-space-2) 0;
  border-top: 1px solid var(--zl-border);
}

.tip__body {
  flex: 1;
}

.tip__title {
  margin: 0 0 2px;
  font-size: var(--zl-font-sm);
  font-weight: 600;
}

.tip__close {
  border: none;
  background: none;
  color: var(--zl-text-3);
  font-size: 18px;
  line-height: 1;
  padding: 0 4px;
}
.members {
  display: flex;
  flex-wrap: wrap;
  gap: var(--zl-space-2);
}

.member {
  font-size: var(--zl-font-sm);
  color: var(--zl-text-2);
  background: #f1f5f9;
  padding: 2px 10px;
  border-radius: var(--zl-radius-full);
}

.member em {
  margin-left: 4px;
  font-style: normal;
  font-size: 10px;
  color: var(--zl-color-primary);
}

.invite {
  text-align: center;
  margin-bottom: var(--zl-space-3);
}

.invite__code {
  margin: 0 0 var(--zl-space-1);
  font-size: 26px;
  font-weight: 700;
  letter-spacing: 6px;
  color: var(--zl-color-primary);
}

.invite__actions {
  display: flex;
  justify-content: center;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-3);
}

.member-list {
  margin-top: var(--zl-space-3);
  border-top: 1px solid var(--zl-border);
}

.member-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--zl-space-2) 0;
  font-size: var(--zl-font-sm);
  border-bottom: 1px solid var(--zl-border);
}

.member-row em {
  margin-left: 4px;
  font-style: normal;
  font-size: 10px;
  color: var(--zl-color-primary);
}

.member-actions {
  display: flex;
  gap: var(--zl-space-3);
}

.link--danger {
  color: var(--zl-color-danger);
}

.back {
  display: inline-block;
  margin-bottom: var(--zl-space-2);
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

.head {
  margin: var(--zl-space-2) 0 var(--zl-space-4);
}

.head__title {
  margin: 0 0 var(--zl-space-1);
  font-size: var(--zl-font-xl);
}

.head__tags {
  display: flex;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-2);
}

.tag {
  font-size: var(--zl-font-xs);
  color: var(--zl-color-primary);
  background: var(--zl-color-primary-bg);
  padding: 2px 8px;
  border-radius: var(--zl-radius-full);
}

.tag--muted {
  color: var(--zl-text-3);
  background: #f1f5f9;
}

.save {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
  border-color: #ccfbf1;
  background: var(--zl-color-primary-bg);
}

.save__title {
  margin: 0;
  font-weight: 600;
}

.sec__title {
  margin: 0 0 var(--zl-space-3);
  font-size: var(--zl-font-md);
  font-weight: 600;
}

.link {
  border: none;
  background: none;
  color: var(--zl-color-primary);
  font-size: var(--zl-font-sm);
  padding: 0;
}

.bar {
  height: 8px;
  border-radius: var(--zl-radius-full);
  background: #e2e8f0;
  overflow: hidden;
  margin-bottom: var(--zl-space-2);
}

.bar__fill {
  height: 100%;
  background: linear-gradient(90deg, var(--zl-color-primary), var(--zl-color-primary-light));
}

.bar__fill--over {
  background: linear-gradient(90deg, #dc2626, #f97316);
}

.warn {
  margin: var(--zl-space-1) 0 0;
  color: var(--zl-color-danger);
  font-size: var(--zl-font-xs);
}

.report {
  margin: 0;
  padding: 0;
  list-style: none;
}

.report__item {
  display: flex;
  align-items: center;
  gap: var(--zl-space-2);
  padding: var(--zl-space-1) 0;
  font-size: var(--zl-font-sm);
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--zl-color-success);
  flex: none;
}

.dot--warn {
  background: var(--zl-color-warning);
}

.report__name {
  min-width: 72px;
  color: var(--zl-text-1);
}

.report__text {
  color: var(--zl-text-3);
  font-size: var(--zl-font-xs);
}

.downgrades {
  margin-top: var(--zl-space-2);
  padding-top: var(--zl-space-2);
  border-top: 1px dashed var(--zl-border);
}

.downgrade {
  margin: 2px 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-color-warning);
}

.day {
  margin-top: var(--zl-space-4);
}

.day__head {
  display: flex;
  align-items: center;
  gap: var(--zl-space-2);
  margin-bottom: var(--zl-space-2);
}

.day__index {
  font-weight: 600;
  color: var(--zl-color-primary);
}

.day__date {
  font-size: var(--zl-font-sm);
  color: var(--zl-text-2);
}

.day__city {
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.day__cost {
  margin-left: auto;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.nodes {
  border-left: 2px solid var(--zl-border);
  margin-left: 6px;
  padding-left: var(--zl-space-4);
}

.node {
  position: relative;
  padding: var(--zl-space-2) 0;
  cursor: pointer;
}

.node:active {
  background: #f8fafc;
}

.node::before {
  content: '';
  position: absolute;
  left: calc(-1 * var(--zl-space-4) - 5px);
  top: 14px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--zl-color-primary);
}

.node__time {
  display: flex;
  gap: var(--zl-space-2);
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.node__end::before {
  content: '→ ';
}

.node__name {
  margin: 2px 0 0;
  font-size: var(--zl-font-md);
  font-weight: 600;
}


.node__reason {
  margin: 2px 0 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.foot {
  margin-top: var(--zl-space-5);
  text-align: center;
}

.sheet {
  padding: var(--zl-space-5);
}

.sheet__title {
  margin: 0 0 var(--zl-space-4);
  font-weight: 600;
  text-align: center;
}

.candidate {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
  padding: var(--zl-space-3) 0;
  border-bottom: 1px solid var(--zl-border);
}

.candidate__name {
  margin: 0 0 2px;
  font-weight: 600;
}

.delta {
  color: var(--zl-color-success);
  font-size: var(--zl-font-sm);
}

.delta--up {
  color: var(--zl-color-danger);
}

.time-row {
  display: flex;
  align-items: center;
  gap: var(--zl-space-3);
  margin-bottom: var(--zl-space-4);
}

.time-input {
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-sm);
  padding: 8px 10px;
  font-size: var(--zl-font-sm);
  width: 100%;
}

.change {
  padding: var(--zl-space-2) 0;
  border-bottom: 1px solid var(--zl-border);
}

.change__type {
  margin: 0 0 2px;
  font-size: var(--zl-font-sm);
  font-weight: 600;
}

.change__detail {
  margin: 2px 0 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-2);
}

.err {
  margin: 0 0 var(--zl-space-3);
  color: var(--zl-color-danger);
  font-size: var(--zl-font-sm);
}
</style>
