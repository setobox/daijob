import { BriefcaseBusiness, Files, LayoutDashboard, LibraryBig, Settings } from "lucide-react";

export const destinations = [
  { key: "d", to: "/", title: "工作台", icon: LayoutDashboard },
  { key: "f", to: "/facts", title: "事实库", icon: LibraryBig },
  { key: "j", to: "/jobs", title: "岗位", icon: BriefcaseBusiness },
  { key: "r", to: "/resumes", title: "简历", icon: Files },
  { key: "s", to: "/settings", title: "设置", icon: Settings },
];
