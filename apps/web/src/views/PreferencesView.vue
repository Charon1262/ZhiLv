<template>
  <div class="zl-page">
    <h1 class="zl-title">偏好设置</h1>
    <p class="zl-muted">规划时默认带入，减少每次重复填写。</p>

    <section v-for="group in groups" :key="group.key" class="zl-card">
      <div class="zl-row">
        <h2 class="group__title">{{ group.label }}</h2>
        <span class="zl-muted">{{ group.hint }}</span>
      </div>
      <div class="chips">
        <span
          v-for="tag in group.options"
          :key="tag"
          :class="['chip', isActive(group.key, tag) ? 'chip--on' : '']"
          @click="toggle(group.key, tag)"
        >
          {{ tag }}
        </span>
      </div>
    </section>

    <section class="zl-card">
      <h2 class="group__title">同行人模板</h2>
      <p class="zl-muted">新建方案时默认按此人数计算预算。</p>

      <van-cell title="成人">
        <template #right-icon><van-stepper v-model="template.adults" :min="1" :max="20" /></template>
      </van-cell>
      <van-cell title="儿童">
        <template #right-icon><van-stepper v-model="template.children" :min="0" :max="20" /></template>
      </van-cell>
      <van-cell title="老人">
        <template #right-icon><van-stepper v-model="template.elders" :min="0" :max="20" /></template>
      </van-cell>
      <van-cell title="同行关系">
        <template #right-icon>
          <select v-model="template.relation" class="select">
            <option value="">不指定</option>
            <option value="family">亲子家庭</option>
            <option value="couple">情侣</option>
            <option value="friends">朋友</option>
            <option value="colleagues">同事</option>
          </select>
        </template>
      </van-cell>
    </section>

    <van-button block type="primary" :loading="saving" @click="save">保存偏好</van-button>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { showToast } from 'vant';
import { fetchPreferences, savePreferences } from '@/api/http';

/**
 * 临时标签选项：M15 标签模块接入后改为 GET /api/v1/tags 拉取，
 * 这里先保证偏好设置可用，不引入第二份权威数据源。
 */
const groups = [
  {
    key: 'crowd' as const,
    label: '同行人群',
    hint: '可多选',
    options: ['亲子', '情侣', '朋友', '独自', '带长辈'],
  },
  {
    key: 'interest' as const,
    label: '兴趣偏好',
    hint: '可多选',
    options: ['美食', '人文', '自然', '亲子乐园', '夜景', '购物', '摄影'],
  },
  {
    key: 'pace' as const,
    label: '行程节奏',
    hint: '可多选',
    options: ['慢节奏', '适中', '紧凑'],
  },
  {
    key: 'budget' as const,
    label: '预算倾向',
    hint: '可多选',
    options: ['经济', '舒适', '品质'],
  },
];

const selected = reactive<Record<string, string[]>>({
  crowd: [],
  interest: [],
  pace: [],
  budget: [],
});

const template = reactive({
  adults: 2,
  children: 0,
  elders: 0,
  relation: '',
});

const saving = ref(false);

function isActive(key: string, tag: string): boolean {
  return selected[key]?.includes(tag) ?? false;
}

function toggle(key: string, tag: string): void {
  const list = selected[key] ?? [];
  const index = list.indexOf(tag);
  if (index >= 0) list.splice(index, 1);
  else list.push(tag);
  selected[key] = list;
}

async function load(): Promise<void> {
  try {
    const prefs = await fetchPreferences();
    selected.crowd = [...prefs.prefTags.crowd];
    selected.interest = [...prefs.prefTags.interest];
    selected.pace = [...prefs.prefTags.pace];
    selected.budget = [...prefs.prefTags.budget];
    template.adults = prefs.travelerTemplate.adults;
    template.children = prefs.travelerTemplate.children;
    template.elders = prefs.travelerTemplate.elders;
    template.relation = prefs.travelerTemplate.relation ?? '';
  } catch {
    // 首次使用没有数据，保留默认值
  }
}

async function save(): Promise<void> {
  saving.value = true;
  try {
    await savePreferences({
      prefTags: {
        crowd: selected.crowd,
        interest: selected.interest,
        pace: selected.pace,
        budget: selected.budget,
      },
      travelerTemplate: {
        adults: template.adults,
        children: template.children,
        elders: template.elders,
        relation: template.relation || undefined,
      },
    });
    showToast('偏好已保存');
  } catch (error) {
    showToast((error as Error).message);
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.group__title {
  margin: 0;
  font-size: var(--zl-font-md);
  font-weight: 600;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-3);
}

.chip {
  padding: 6px 14px;
  border-radius: var(--zl-radius-full);
  border: 1px solid var(--zl-border);
  background: var(--zl-bg-card);
  color: var(--zl-text-2);
  font-size: var(--zl-font-sm);
}

.chip--on {
  border-color: var(--zl-color-primary);
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
  font-weight: 600;
}

.select {
  border: none;
  background: transparent;
  color: var(--zl-text-2);
  font-size: var(--zl-font-sm);
}
</style>
