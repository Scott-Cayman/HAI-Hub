import { describe, expect, it } from "vitest";
import { employeeCategory, isProjectManager } from "./employee-profile";

describe("employee profile classification", () => {
  it("keeps PM employees in a protected category", () => {
    const employee = { name: "交付把控型 PM", role: "Project Manager · 交付把控" };
    expect(isProjectManager(employee)).toBe(true);
    expect(employeeCategory(employee)).toBe("PM");
  });

  it("classifies planner, researcher and creative production roles", () => {
    expect(employeeCategory({ name: "策划师 C", role: "体验型策划" })).toBe("策划");
    expect(employeeCategory({ name: "事实核验员", role: "事实与合规核验" })).toBe("分析研究");
    expect(employeeCategory({ name: "视觉监制", role: "视觉质量管理" })).toBe("设计创作");
    expect(employeeCategory({ name: "Office 制作员", role: "文档与交付制作" })).toBe("交付支持");
  });
});
