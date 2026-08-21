export type EmployeeCategory = "PM" | "策划" | "分析研究" | "设计创作" | "交付支持";

export function isProjectManager(employee: { name: string; role: string }) {
  return /(^|\s)PM($|\s)|Project Manager|Manager/i.test(`${employee.name} ${employee.role}`);
}

export function employeeCategory(employee: { name: string; role: string }): EmployeeCategory {
  const value = `${employee.name} ${employee.role}`;
  if (isProjectManager(employee)) return "PM";
  if (/策划|Planner|创意|体验/.test(value)) return "策划";
  if (/分析|研究|情报|核验|勘察|Research|Analyst/.test(value)) return "分析研究";
  if (/设计|视觉|品牌资产|Director|Design/.test(value)) return "设计创作";
  return "交付支持";
}
