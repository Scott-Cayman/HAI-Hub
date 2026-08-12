# Domain Model

核心 Schema 位于 `packages/agent-os`：

- `AIEmployee` 与不可变 `AIEmployeeVersion`
- `Capability` 与员工版本绑定
- `WorkflowDefinition`、Node、Edge 和显式 JSON Pointer Mapping
- `ProjectRun`、`NodeRun`、`RunEvent`
- `Artifact` 与 `inputArtifactIds` lineage
- `HumanDecision`
- `GraphPatch` / `GraphPatchProposal`
- `ContextPackage`

Node Run 快照员工版本、模型逻辑策略、能力、Prompt 与输入，历史结果不会因员工后续迭代而改变。

