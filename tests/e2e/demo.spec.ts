import { expect, test } from "@playwright/test";

test("机器人话剧从 Brief 到修改反馈、再次确认并完成", async ({ page, request }) => {
  test.setTimeout(90_000);
  await page.goto("/projects/new");
  await page.getByLabel("给项目起个名字").fill(`机器人话剧预热视觉 ${Date.now()}`);
  await page.getByLabel("把需求说给 Manager").fill("我买了 3 个机器人，在它们正式进行话剧表演之前，先做一张机器人话剧的视觉图片，用于前期展示。画面要有真实舞台感、年轻、有戏剧性，但不要冰冷。");
  await page.getByRole("button", { name: "生成项目工作流" }).click();
  await expect(page).toHaveURL(/\/projects\/.+\/workflow/);
  await expect(page.getByText("视觉需求整理", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "确认并执行" }).click();
  await expect(page).toHaveURL(/\/workspace\?run=/);
  await expect(page.getByText("需要你的确认")).toBeVisible({ timeout: 35_000 });
  await expect(page.getByText("MOCK PREVIEW")).toBeVisible();
  await page.getByPlaceholder("可选：告诉团队需要调整什么…").fill("舞台感再强一点，三台机器人之间要有更明确的戏剧关系。");
  await page.getByRole("button", { name: "要求修改" }).click();
  await expect(page.getByText("机器人话剧视觉 V2", { exact: true }).first()).toBeVisible({ timeout: 35_000 });
  await expect(page.getByText("需要你的确认")).toBeVisible({ timeout: 35_000 });
  const runId = new URL(page.url()).searchParams.get("run");
  expect(runId).toBeTruthy();
  const runResponse = await request.get(`/api/runs/${runId}`);
  expect(runResponse.ok()).toBeTruthy();
  const snapshot = await runResponse.json() as { artifacts: Array<{ artifactType: string; version: number; content: { prompt?: string } }> };
  const imageV2 = snapshot.artifacts.find((artifact) => artifact.artifactType === "image" && artifact.version === 2);
  expect(imageV2?.content.prompt).toContain("舞台感再强一点");
  await page.getByRole("button", { name: "通过并继续" }).click();
  await expect(page.locator(".run-state")).toContainText("已完成", { timeout: 35_000 });
});
