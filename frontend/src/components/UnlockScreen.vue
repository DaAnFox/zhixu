<script lang="ts" setup>
import {ref} from 'vue'
import {unlock} from '../api/crypto'

const emit = defineEmits<{ (e: 'unlocked'): void }>()
const password = ref('')
const loading = ref(false)

async function onSubmit() {
  if (!password.value) return
  loading.value = true
  try {
    await unlock(password.value)
    emit('unlocked')
  } catch {
    // 拦截器已提示错误
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="unlock-mask">
    <a-card class="unlock-card" :bordered="false">
      <h2 class="text-h3">知序已加密</h2>
      <p class="text-caption">请输入主密码解锁笔记内容</p>
      <a-input-password v-model:value="password" placeholder="主密码" @pressEnter="onSubmit" />
      <a-button type="primary" block :loading="loading" @click="onSubmit">解锁</a-button>
    </a-card>
  </div>
</template>

<style scoped>
.unlock-mask {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--ant-color-bg-layout);
}
.unlock-card {
  width: 360px;
}
.unlock-card :deep(h2) {
  margin-bottom: 4px;
}
.unlock-card :deep(p) {
  margin: 0 0 16px;
}
.unlock-card :deep(.ant-input-affix-wrapper) {
  margin-bottom: 12px;
}
</style>
