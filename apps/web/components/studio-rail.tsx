"use client";

import {
  Blocks,
  Bot,
  Boxes,
  FileText,
  FolderKanban,
  Home,
  Settings,
  Waypoints
} from "lucide-react";
import Link from "next/link";
import { EmployeeAvatar } from "@/components/employee-avatar";

const items = [
  { key: "overview", href: "/", label: "概览", icon: Home },
  { key: "workflow", href: "/projects", label: "工作台", icon: Waypoints },
  { key: "files", href: "/projects", label: "文件", icon: FileText },
  { key: "employees", href: "/employees", label: "AI 员工", icon: Bot },
  { key: "capabilities", href: "/capabilities", label: "能力", icon: Blocks }
];

export type StudioSection = "overview" | "workflow" | "workspace" | "employees" | "capabilities" | "admin";

export function StudioRail({ active }: { active: StudioSection }) {
  return (
    <aside className="studio-rail" aria-label="工作台导航">
      <Link href="/" className="studio-rail-logo" aria-label="AgentHub 首页">
        <Boxes size={20} strokeWidth={2.1} />
      </Link>
      <nav>
        {items.map(({ key, href, label, icon: Icon }) => {
          const selected = key === active || (key === "workflow" && active === "workspace");
          return (
            <Link href={href} className={selected ? "is-active" : ""} key={key}>
              <Icon size={19} strokeWidth={1.8} />
              <span>{key === "workflow" && active === "workspace" ? "工作空间" : label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="studio-rail-bottom">
        <span className="studio-user-avatar">你</span>
        <Link href="/admin" className={active === "admin" ? "is-active system-settings-entry" : "system-settings-entry"} aria-label="系统设置与 API 控制台" title="系统设置与 API 控制台"><Settings size={19} /><span>系统设置</span></Link>
        <Link href="/projects" aria-label="项目"><FolderKanban size={18} /></Link>
      </div>
    </aside>
  );
}

export function StudioAvatar({ name, avatar, tone = 0 }: { name: string; avatar?: string | null | undefined; tone?: number }) {
  return <EmployeeAvatar name={name} src={avatar} className={`studio-avatar avatar-tone-${tone % 5}`} />;
}
