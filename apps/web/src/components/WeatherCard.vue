<template>
  <section v-if="weather" class="weather" :class="{ 'weather--open': expanded }">
    <button class="weather__main" type="button" @click="expanded = !expanded">
      <span class="weather__icon">{{ iconOf(weather.now.icon) }}</span>
      <span class="weather__now">
        <span class="weather__city">{{ weather.city }}</span>
        <span class="weather__temp">{{ weather.now.temperature }}°</span>
      </span>
      <span class="weather__desc">
        <span class="weather__text">{{ weather.now.text }}</span>
        <span v-if="weather.today" class="tiny">
          今天 {{ weather.today.min }}° ~ {{ weather.today.max }}°
        </span>
      </span>
      <span v-if="nextDays.length > 0" class="weather__peek">
        {{ nextDays[0].text }} {{ nextDays[0].min }}°~{{ nextDays[0].max }}°
      </span>
      <van-icon :name="expanded ? 'arrow-up' : 'arrow-down'" size="12" class="weather__toggle" />
    </button>

    <div v-if="expanded" class="weather__days">
      <div v-for="(day, index) in weather.days" :key="day.date" class="weather__day">
        <span class="weather__day-date">{{ dayLabel(day.date, index) }}</span>
        <span class="weather__day-icon">{{ iconOf(day.icon) }}</span>
        <span class="weather__day-text">{{ day.text }}</span>
        <span class="weather__day-temp">{{ day.min }}°~{{ day.max }}°</span>
      </div>
      <p class="tiny weather__foot">
        <template v-if="isBeyondForecast">
          行程日期超出 7 天预报范围，出发前 3 天再看更准。
        </template>
        <template v-else>
          数据来自 Open-Meteo，显示未来 7 天预报。
        </template>
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { DestinationWeather, WeatherIcon } from '@zhilv/contracts';
import { fetchWeather } from '@/api/http';

const props = defineProps<{
  /** 二选一：城市 id 或中文城市名 */
  destinationId?: number;
  city?: string;
  /** 行程开始日期（YYYY-MM-DD），用于判断是否超出预报窗口 */
  tripStartDate?: string;
}>();

const weather = ref<DestinationWeather | null>(null);
const expanded = ref(false);

const ICONS: Record<WeatherIcon, string> = {
  sunny: '☀️',
  partly: '🌤️',
  cloudy: '☁️',
  fog: '🌫️',
  drizzle: '🌦️',
  rain: '🌧️',
  snow: '❄️',
  thunder: '⛈️',
};

function iconOf(icon: WeatherIcon): string {
  return ICONS[icon] ?? '☁️';
}

/** 只取今天之后的两天做速览，避免和展开列表重复 */
const nextDays = computed(() => (weather.value?.days ?? []).slice(1, 3));

/** 行程日期晚于预报覆盖日 → 说明预报不可靠，提示临近再看 */
const isBeyondForecast = computed(() => {
  if (!props.tripStartDate || !weather.value) return false;
  return props.tripStartDate > weather.value.forecastUntil;
});

/**
 * 相对日期按预报数组下标判断：Open-Meteo 的第一条一定是城市当地的今天。
 * 不能用本地时间算差值——UTC 与北京时间有 8 小时偏移，凌晨会把「今天」算成「明天」。
 */
function dayLabel(date: string, index: number): string {
  if (index === 0) return '今天';
  if (index === 1) return '明天';
  if (index === 2) return '后天';
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const target = new Date(`${date}T00:00:00+08:00`);
  return weekdays[target.getDay()] ?? date.slice(5);
}

onMounted(async () => {
  try {
    weather.value = await fetchWeather({
      destinationId: props.destinationId,
      city: props.city,
    });
  } catch {
    // 天气是锦上添花：拿不到就不显示卡片，不打扰用户
    weather.value = null;
  }
});
</script>

<style scoped>
.weather {
  background: var(--zl-bg-card);
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-lg);
  overflow: hidden;
}

.weather__main {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px var(--zl-space-4);
  border: none;
  background: none;
  text-align: left;
}

.weather__icon {
  font-size: 24px;
  line-height: 1;
}

.weather__now {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.weather__city {
  font-size: 11px;
  color: var(--zl-text-3);
}

.weather__temp {
  font-size: 18px;
  font-weight: 700;
  color: var(--zl-text-1);
}

.weather__desc {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin-left: 4px;
}

.weather__text {
  font-size: var(--zl-font-sm);
  color: var(--zl-text-1);
}

.weather__peek {
  margin-left: auto;
  font-size: 11px;
  color: var(--zl-text-3);
  white-space: nowrap;
}

.weather__toggle {
  color: var(--zl-text-3);
}

.weather__days {
  padding: 0 var(--zl-space-4) 10px;
  border-top: 1px solid var(--zl-border);
}

.weather__day {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 0;
  font-size: var(--zl-font-sm);
  border-bottom: 1px solid var(--zl-border);
}

.weather__day:last-of-type {
  border-bottom: none;
}

.weather__day-date {
  flex: 0 0 44px;
  color: var(--zl-text-2);
}

.weather__day-icon {
  font-size: 15px;
}

.weather__day-text {
  flex: 1;
  color: var(--zl-text-2);
}

.weather__day-temp {
  color: var(--zl-text-1);
  font-variant-numeric: tabular-nums;
}

.weather__foot {
  margin: 6px 0 0;
  line-height: 1.6;
}

@media (min-width: 900px) {
  .weather__main {
    padding: 14px var(--zl-space-5);
  }
}
</style>
