import "@fontsource-variable/manrope";
import "@xyflow/react/dist/style.css";
import "./globals.css";
import "./workspace-command-room.css";
import type { Metadata } from "next";
import { QueryProvider } from "@/components/query-provider";

export const metadata: Metadata = {
  title: "AgentHub · AI 员工协作平台",
  description: "在一张真实工作流里招聘、配置并调度 AI 员工。"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
