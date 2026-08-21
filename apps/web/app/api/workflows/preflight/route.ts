import { preflightWorkflow } from "@agenthub/agent-os";
import { listEmployees } from "@agenthub/db";
import { routeError } from "@/lib/server";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { definition?: unknown };
    const employees = await listEmployees();
    const preflight = preflightWorkflow(body.definition, {
      employees: employees.map((employee) => ({
        id: employee.id,
        versionId: employee.version?.id,
        status: employee.status,
        capabilityKeys: employee.version?.capabilityKeys ?? []
      }))
    });
    return Response.json(preflight, { status: preflight.executable ? 200 : 422 });
  } catch (error) { return routeError(error); }
}
