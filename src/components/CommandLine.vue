<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import MIcon from "./MIcon.vue";

/* 可直接複製到終端機執行的一行指令 */
const props = defineProps<{ command: string }>();
const { t } = useI18n();
const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

const copy = async () => {
  try {
    await navigator.clipboard.writeText(props.command);
  } catch {
    return; // 瀏覽器不允許時，指令仍可自行選取
  }
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => {
    copied.value = false;
  }, 2000);
};
onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <div class="command-line">
    <code>{{ command }}</code>
    <button
      type="button"
      class="sl-btn-icon-secondary"
      :aria-label="t('command.copy')"
      :title="t(copied ? 'command.copied' : 'command.copy')"
      @click="copy"
    >
      <MIcon :name="copied ? 'check' : 'content_copy'" :size="16" />
    </button>
    <span class="command-line__status" role="status">{{
      copied ? t("command.copied") : ""
    }}</span>
  </div>
</template>

<style scoped lang="scss">
.command-line {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: $spacing-8;

  code {
    flex: 1;
    min-width: 0;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: $radius-8;
    color: var(--color-text-primary);
    font-size: $font-size-12;
    overflow-wrap: anywhere;
    user-select: all;
  }
}

/* 只給螢幕閱讀器：畫面上由圖示變化表示 */
.command-line__status {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
