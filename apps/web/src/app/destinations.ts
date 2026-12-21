import { BriefcaseBusiness, Files, LibraryBig, Settings } from "lucide-react";

export const primaryDestinations = [
  { key: "f", to: "/facts", title: "事实库", icon: LibraryBig },
  { key: "j", to: "/jobs", title: "岗位", icon: BriefcaseBusiness },
  { key: "r", to: "/resumes", title: "简历", icon: Files },
] as const;

export const settingsDestination = {
  key: "s",
  to: "/settings",
  title: "设置",
  icon: Settings,
} as const;

export const destinations = [...primaryDestinations, settingsDestination] as const;
