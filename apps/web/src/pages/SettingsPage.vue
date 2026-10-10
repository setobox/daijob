<script setup lang="ts">
import AppCheckbox from "../components/AppCheckbox.vue";
import { ref, onMounted } from "vue";
import type { PublicSettings } from "@daijob/core/contracts";
import { api, json, attempt, notice } from "../api";
const restored = ref<{ directory: string; message: string } | null>(null);
async function restore(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  await attempt(async () => {
    const data = new FormData();
    data.append("file", file);
    restored.value = await api("/backup/restore", { method: "POST", body: data });
  });
}
const config = ref<PublicSettings | null>(null);
const keys = ref({ chat: "", embedding: "", jev: "" });
const clear = ref({ chat: false, embedding: false, jev: false });
const busy = ref(false);
async function load() {
  config.value = await api<PublicSettings>("/settings");
}
async function save() {
  if (!config.value) return;
  busy.value = true;
  await attempt(async () => {
    const s = config.value!;
    config.value = await api<PublicSettings>(
      "/settings",
      json("PUT", {
        chat: {
          baseURL: s.chat.baseURL,
          modelId: s.chat.modelId,
          apiKey: keys.value.chat,
          clearKey: clear.value.chat,
        },
        embedding: {
          baseURL: s.embedding.baseURL,
          modelId: s.embedding.modelId,
          enabled: s.embedding.enabled,
          apiKey: keys.value.embedding,
          clearKey: clear.value.embedding,
        },
        jev: {
          enabled: s.jev.enabled,
          modelId: s.jev.modelId,
          apiKey: keys.value.jev,
          clearKey: clear.value.jev,
        },
      }),
    );
    keys.value = { chat: "", embedding: "", jev: "" };
    clear.value = { chat: false, embedding: false, jev: false };
    notice.value = "设置已保存。";
  });
  busy.value = false;
}
onMounted(() => attempt(load));
</script>
<template>
  <div class="page settings-page">
    <header class="page-heading">
      <div>
        <h1>设置</h1>
      </div>
    </header>
    <form v-if="config" class="form-stack" @submit.prevent="save">
      <section class="settings-card">
        <h2>生成模型</h2>
        <p class="hint">
          用于助手回答和改写建议。支持 OpenAI 兼容接口；只在你发起 AI 操作时发送所需资料。
        </p>
        <div class="form-row">
          <label
            >接口地址<input
              v-model="config.chat.baseURL"
              placeholder="https://你的服务地址/v1"
              type="url" /></label
          ><label
            >模型名称<input v-model="config.chat.modelId" placeholder="填写服务商的模型名称"
          /></label>
        </div>
        <label
          >API Key<input
            v-model="keys.chat"
            type="password"
            autocomplete="new-password"
            :placeholder="
              config.chat.hasKey ? '已保存，留空保持原值' : '未配置（本地模型可不填）'
            " /></label
        ><label v-if="config.chat.hasKey" class="checkbox"
          ><AppCheckbox v-model="clear.chat" />删除已保存的生成模型凭据</label
        >
      </section>
      <section class="settings-card">
        <h2>向量检索 <span class="kind-tag">可选</span></h2>
        <label class="checkbox"
          ><AppCheckbox v-model="config.embedding.enabled" />启用独立 Embedding 模型</label
        >
        <p class="hint">
          关闭或服务暂不可用时使用关键词检索。开启后，确认资料会在后台发送到此接口建立向量索引。
        </p>
        <div v-if="config.embedding.enabled" class="form-stack">
          <div class="form-row">
            <label>Embedding 接口地址<input v-model="config.embedding.baseURL" type="url" /></label
            ><label>Embedding 模型<input v-model="config.embedding.modelId" /></label>
          </div>
          <label
            >Embedding API Key<input
              v-model="keys.embedding"
              type="password"
              autocomplete="new-password"
              :placeholder="config.embedding.hasKey ? '已保存，留空保持原值' : '未配置'" /></label
          ><label v-if="config.embedding.hasKey" class="checkbox"
            ><AppCheckbox v-model="clear.embedding" />删除已保存的 Embedding 凭据</label
          >
        </div>
      </section>
      <section class="settings-card">
        <h2>Jev <span class="kind-tag">可选</span></h2>
        <label class="checkbox"
          ><AppCheckbox v-model="config.jev.enabled" />启用 Jev 重排与简历评估</label
        >
        <p class="hint">默认关闭。只有开启且配置了凭据后才会调用；普通检索与生成可以独立使用。</p>
        <details>
          <summary>配置 TypeSafe 官方服务</summary>
          <div class="form-stack">
            <label>Jev 模型<input v-model="config.jev.modelId" placeholder="jev-latest" /></label
            ><label
              >TypeSafe API Key<input
                v-model="keys.jev"
                type="password"
                autocomplete="new-password"
                :placeholder="config.jev.hasKey ? '已保存，留空保持原值' : '未配置'" /></label
            ><label v-if="config.jev.hasKey" class="checkbox"
              ><AppCheckbox v-model="clear.jev" />删除已保存的 Jev 凭据</label
            >
          </div>
        </details>
      </section>
      <footer class="editor-footer">
        <span class="hint">凭据保存在本机服务端，页面不会读取明文。</span
        ><button class="primary" :disabled="busy" type="submit">保存设置</button>
      </footer>
    </form>
    <section class="settings-card backup-card">
      <h2>备份与恢复</h2>
      <p class="hint">
        备份包含资料、草稿、历史、简历与 PDF 文件，不包含模型凭据。恢复到独立目录，保留当前工作区。
      </p>
      <div class="actions">
        <a href="/api/backup" class="button secondary">下载完整备份</a
        ><label class="button secondary upload"
          >从备份恢复<input hidden type="file" accept=".gz" @change="restore"
        /></label>
      </div>
      <div v-if="restored" class="banner">
        <p>{{ restored.message }}</p>
        <code>{{ restored.directory }}</code>
      </div>
    </section>
  </div>
</template>
