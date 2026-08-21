"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { StudioRail, type StudioSection } from "./studio-rail";

export type ProductNavKey = "intro" | "employees" | "workflow" | "cases";

const productNavigation: { href: string; label: string; key: ProductNavKey }[] = [
  { href: "/", label: "产品介绍", key: "intro" },
  { href: "/employees", label: "AI员工", key: "employees" },
  { href: "/projects", label: "工作流", key: "workflow" },
  { href: "/projects", label: "案例", key: "cases" }
];

function sectionForPath(path: string): StudioSection {
  if (path.startsWith("/employees")) return "employees";
  if (path.startsWith("/capabilities")) return "capabilities";
  if (path.startsWith("/admin")) return "admin";
  if (path.startsWith("/projects")) return "workflow";
  return "overview";
}

function productNavForPath(path: string): ProductNavKey | undefined {
  if (path.startsWith("/employees")) return "employees";
  if (path.startsWith("/projects")) return "workflow";
  if (path.startsWith("/admin") || path.startsWith("/capabilities")) return undefined;
  return "intro";
}

export function ProductHeader({ active }: { active: ProductNavKey | undefined }) {
  return (
    <header className="product-header">
      <Link href="/" className="product-brand" aria-label="AgentHub 首页">
        <span aria-hidden="true"><i /><i /><i /></span>
        <strong>AgentHub</strong>
      </Link>
      <nav aria-label="产品导航">
        {productNavigation.map((item) => (
          <Link className={item.key === active ? "is-active" : ""} href={item.href} key={item.key}>{item.label}</Link>
        ))}
      </nav>
      <Link href="/projects" className="workbench-button">进入工作台</Link>
    </header>
  );
}

function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <div className="studio-screen product-studio-screen">
      <StudioRail active={sectionForPath(path)} />
      <div className="studio-surface">
        <ProductHeader active={productNavForPath(path)} />
        <main className="app-main">{children}</main>
      </div>
    </div>
  );
}

export function ProductPage({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
