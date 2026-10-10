<script setup lang="ts">
import { notice, errorNotice } from "./api";
import ThemeMenu from "./components/ThemeMenu.vue";
const links = [
  { to: "/", icon: "i-lucide-library", label: "资料库" },
  { to: "/resumes", icon: "i-lucide-file-user", label: "简历" },
  { to: "/agent", icon: "i-lucide-messages-square", label: "助手" },
];
</script>
<template>
  <div class="app-shell">
    <aside class="sidebar">
      <RouterLink to="/" class="brand" aria-label="daijob 首页"
        ><span class="brand-avatar"
          ><img src="/brand/avatar-128.png" alt="" width="40" height="40" /></span
        ><strong>daijob</strong></RouterLink
      >
      <nav aria-label="主导航">
        <RouterLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          exact-active-class="active"
          class="nav-link"
          ><span class="icon" :class="link.icon" aria-hidden="true" /><span>{{
            link.label
          }}</span></RouterLink
        >
      </nav>
      <div class="sidebar-bottom">
        <RouterLink to="/settings" class="nav-link" exact-active-class="active" aria-label="设置"
          ><span class="icon i-lucide-settings-2" aria-hidden="true" /><span>设置</span></RouterLink
        >
        <RouterLink to="/about" class="nav-link" exact-active-class="active" aria-label="关于"
          ><span class="icon i-lucide-info" aria-hidden="true" /><span>关于</span></RouterLink
        >
        <ThemeMenu />
      </div>
    </aside>
    <main class="workspace">
      <div v-if="errorNotice" class="banner error" role="alert">
        {{ errorNotice
        }}<button class="icon-button" aria-label="关闭错误" @click="errorNotice = ''">
          <span class="icon i-lucide-x" aria-hidden="true" />
        </button>
      </div>
      <div v-if="notice" class="banner success" role="status">
        {{ notice
        }}<button class="icon-button" aria-label="关闭提示" @click="notice = ''">
          <span class="icon i-lucide-x" aria-hidden="true" />
        </button>
      </div>
      <RouterView />
    </main>
  </div>
</template>
