import { createRouter, createWebHistory } from "vue-router";
import LibraryPage from "./pages/LibraryPage.vue";
import ResumesPage from "./pages/ResumesPage.vue";
import AgentPage from "./pages/AgentPage.vue";
import SettingsPage from "./pages/SettingsPage.vue";
import AboutPage from "./pages/AboutPage.vue";
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: LibraryPage },
    { path: "/resumes", component: ResumesPage },
    { path: "/agent", component: AgentPage },
    { path: "/settings", component: SettingsPage },
    { path: "/about", component: AboutPage },
  ],
});
