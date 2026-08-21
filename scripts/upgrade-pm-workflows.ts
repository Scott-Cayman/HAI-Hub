import { closeDb, createWorkflowRevision, getWorkflowForProject, listEmployees, listProjects } from "../packages/db/src/index.ts";
import { upgradeWorkflowToProjectManager } from "../packages/shared/src/index.ts";

const employees = await listEmployees();
const defaultPm = employees.find((employee) => /(^|\s)PM($|\s)|Project Manager|Manager/i.test(`${employee.name} ${employee.role}`) && employee.status === "active" && employee.version);
let upgraded = 0;

for (const project of await listProjects()) {
  const workflow = await getWorkflowForProject(project.id);
  if (!workflow) continue;
  const configuredPmId = typeof workflow.definition.metadata?.projectManagerEmployeeId === "string" ? workflow.definition.metadata.projectManagerEmployeeId : undefined;
  const configuredPm = employees.find((employee) => employee.id === configuredPmId && employee.version) ?? defaultPm;
  const result = upgradeWorkflowToProjectManager(workflow.definition, configuredPm?.version ? { id: configuredPm.id, versionId: configuredPm.version.id, name: configuredPm.name, role: configuredPm.role } : undefined);
  if (!result.changed) continue;
  await createWorkflowRevision(workflow.workflowId, result.definition, workflow.version);
  upgraded += 1;
}

console.log(`PM workflow upgrade complete: ${upgraded} project(s) upgraded.`);
await closeDb();
