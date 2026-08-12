import type {
  HumanDecision,
  WorkflowDefinition,
  WorkflowNodeDefinition
} from "@agenthub/agent-os";
import {
  canonicalWorkflowHash,
  validateWorkflow
} from "@agenthub/agent-os";
import {
  Annotation,
  Command,
  END,
  MemorySaver,
  START,
  StateGraph,
  interrupt,
  isInterrupted,
  type BaseCheckpointSaver,
  type CompiledStateGraph
} from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

export type RuntimeStatus =
  | "queued"
  | "running"
  | "waiting_human"
  | "completed"
  | "failed"
  | "canceled";

export type CompiledWorkflow = {
  definition: WorkflowDefinition;
  order: string[];
  definitionHash: string;
  runtime: "mock" | "langgraph";
  durable: boolean;
};

export type RunHandle = {
  runId: string;
  status: RuntimeStatus;
  currentNodeId: string | null;
  waitingNodeId: string | null;
  visitedNodeIds: string[];
  error?: string;
};

export type RuntimeNodeExecutionInput = {
  runId: string;
  node: WorkflowNodeDefinition;
  previousNodeId: string | null;
  nextNodeId: string | null;
  humanFeedback: string;
  visitedNodeIds: string[];
};

export type RuntimeNodeExecutionResult = {
  output?: Record<string, unknown>;
  artifactId?: string;
  title?: string;
};

export type RuntimeHumanInterruptInput = {
  runId: string;
  node: WorkflowNodeDefinition;
  allowedActions: HumanDecision["action"][];
};

export type RuntimeHumanDecisionInput = RuntimeHumanInterruptInput & {
  decision: HumanDecision;
};

export type RuntimeHooks = {
  executeNode?: (
    input: RuntimeNodeExecutionInput
  ) => Promise<RuntimeNodeExecutionResult>;
  onHumanInterrupt?: (input: RuntimeHumanInterruptInput) => Promise<void>;
  onHumanDecision?: (input: RuntimeHumanDecisionInput) => Promise<void>;
};

export interface WorkflowRuntimeAdapter {
  compile(definition: WorkflowDefinition): Promise<CompiledWorkflow>;
  start(input: {
    runId: string;
    definition: WorkflowDefinition;
  }): Promise<RunHandle>;
  resume(input: {
    runId: string;
    definition: WorkflowDefinition;
    decision: HumanDecision;
  }): Promise<RunHandle>;
  cancel(runId: string): Promise<void>;
  getStatus(runId: string, definition?: WorkflowDefinition): Promise<RunHandle>;
  close(): Promise<void>;
}

const RuntimeState = Annotation.Root({
  runId: Annotation<string>(),
  currentNodeId: Annotation<string | null>(),
  waitingNodeId: Annotation<string | null>(),
  visitedNodeIds: Annotation<string[]>(),
  humanFeedback: Annotation<string>(),
  decisionAction: Annotation<HumanDecision["action"] | null>(),
  lastOutput: Annotation<Record<string, unknown>>(),
  status: Annotation<RuntimeStatus>()
});

type GraphState = typeof RuntimeState.State;
type RuntimeGraph = CompiledStateGraph<GraphState, Partial<GraphState>, string>;
type DynamicGraphBuilder = {
  addNode(
    key: string,
    action: (state: GraphState) => Promise<unknown>,
    options?: {
      ends?: string[];
      retryPolicy?: {
        maxAttempts: number;
        initialInterval: number;
        jitter: boolean;
        retryOn: (error: unknown) => boolean;
      };
    }
  ): DynamicGraphBuilder;
  addEdge(start: string | string[], end: string): DynamicGraphBuilder;
  compile(options: {
    checkpointer: BaseCheckpointSaver;
    name: string;
  }): RuntimeGraph;
};

const allowedActions: HumanDecision["action"][] = [
  "approve",
  "request_changes",
  "regenerate",
  "reject"
];

function validateAndOrder(definition: WorkflowDefinition): string[] {
  const validation = validateWorkflow(definition);
  if (!validation.valid) throw new Error(validation.errors.join("；"));
  return validation.order;
}

function emptyHandle(runId: string, status: RuntimeStatus): RunHandle {
  return {
    runId,
    status,
    currentNodeId: null,
    waitingNodeId: null,
    visitedNodeIds: []
  };
}

export class MockRuntimeAdapter implements WorkflowRuntimeAdapter {
  private readonly runs = new Map<string, RunHandle>();

  async compile(definition: WorkflowDefinition): Promise<CompiledWorkflow> {
    const order = validateAndOrder(definition);
    return {
      definition,
      order,
      definitionHash: canonicalWorkflowHash(definition),
      runtime: "mock",
      durable: false
    };
  }

  async start(input: {
    runId: string;
    definition: WorkflowDefinition;
  }): Promise<RunHandle> {
    const compiled = await this.compile(input.definition);
    const handle: RunHandle = {
      ...emptyHandle(input.runId, "running"),
      currentNodeId: compiled.order[0] ?? null
    };
    this.runs.set(input.runId, handle);
    return handle;
  }

  async resume(input: {
    runId: string;
    definition: WorkflowDefinition;
    decision: HumanDecision;
  }): Promise<RunHandle> {
    await this.compile(input.definition);
    const current = await this.getStatus(input.runId);
    const handle: RunHandle = {
      ...current,
      status: input.decision.action === "reject" ? "canceled" : "running",
      waitingNodeId: null
    };
    this.runs.set(input.runId, handle);
    return handle;
  }

  async cancel(runId: string): Promise<void> {
    const current = this.runs.get(runId) ?? emptyHandle(runId, "queued");
    this.runs.set(runId, { ...current, status: "canceled" });
  }

  async getStatus(runId: string): Promise<RunHandle> {
    return this.runs.get(runId) ?? emptyHandle(runId, "queued");
  }

  async close(): Promise<void> {}
}

export type LangGraphRuntimeOptions = {
  hooks?: RuntimeHooks;
  connectionString?: string;
  checkpointSchema?: string;
};

/**
 * LangGraph is contained inside this adapter: callers only exchange AgentOS
 * domain objects. Product artifacts and audit events remain outside the graph
 * and are written by injected hooks.
 */
export class LangGraphRuntimeAdapter implements WorkflowRuntimeAdapter {
  readonly provider = "langgraph";
  private readonly hooks: RuntimeHooks;
  private readonly checkpointer: BaseCheckpointSaver;
  private readonly postgresSaver?: PostgresSaver;
  private readonly graphs = new Map<string, RuntimeGraph>();
  private readonly definitionsByRun = new Map<string, WorkflowDefinition>();
  private readonly canceledRuns = new Set<string>();
  private readonly pendingResume = new Set<string>();
  private setupPromise?: Promise<void>;

  constructor(options: LangGraphRuntimeOptions = {}) {
    this.hooks = options.hooks ?? {};
    if (options.connectionString) {
      this.postgresSaver = PostgresSaver.fromConnString(options.connectionString, {
        schema: options.checkpointSchema ?? "agenthub_runtime"
      });
      this.checkpointer = this.postgresSaver;
    } else {
      this.checkpointer = new MemorySaver();
    }
  }

  async compile(definition: WorkflowDefinition): Promise<CompiledWorkflow> {
    await this.ensureSetup();
    const order = validateAndOrder(definition);
    const definitionHash = canonicalWorkflowHash(definition);
    if (!this.graphs.has(definitionHash)) {
      this.graphs.set(definitionHash, this.buildGraph(definition, order));
    }
    return {
      definition,
      order,
      definitionHash,
      runtime: "langgraph",
      durable: Boolean(this.postgresSaver)
    };
  }

  async start(input: {
    runId: string;
    definition: WorkflowDefinition;
  }): Promise<RunHandle> {
    const { graph } = await this.graphFor(input.runId, input.definition);
    if (this.canceledRuns.has(input.runId)) return emptyHandle(input.runId, "canceled");
    const config = this.config(input.runId);
    const snapshot = await graph.getState(config);
    if (this.snapshotIsInterrupted(snapshot)) {
      return this.handleFromSnapshot(input.runId, snapshot, "waiting_human");
    }
    if (this.snapshotHasRun(snapshot, input.runId)) {
      if (snapshot.next.length === 0) return this.handleFromSnapshot(input.runId, snapshot);
      const result = await graph.invoke(null, config);
      return this.handleFromResult(input.runId, result);
    }
    const result = await graph.invoke(
      {
        runId: input.runId,
        currentNodeId: null,
        waitingNodeId: null,
        visitedNodeIds: [],
        humanFeedback: "",
        decisionAction: null,
        lastOutput: {},
        status: "running"
      },
      config
    );
    return this.handleFromResult(input.runId, result);
  }

  async resume(input: {
    runId: string;
    definition: WorkflowDefinition;
    decision: HumanDecision;
  }): Promise<RunHandle> {
    if (input.decision.runId !== input.runId) throw new Error("人工决策与运行 ID 不一致");
    const { graph } = await this.graphFor(input.runId, input.definition);
    const config = this.config(input.runId);
    const snapshot = await graph.getState(config);

    if (!this.snapshotIsInterrupted(snapshot)) {
      if (!this.snapshotHasRun(snapshot, input.runId)) throw new Error("运行尚未开始，无法恢复");
      if (snapshot.next.length === 0) return this.handleFromSnapshot(input.runId, snapshot);
      const recovered = await graph.invoke(null, config);
      return this.handleFromResult(input.runId, recovered);
    }

    this.pendingResume.add(input.runId);
    try {
      const result = await graph.invoke(new Command({ resume: input.decision }), config);
      return this.handleFromResult(input.runId, result);
    } finally {
      this.pendingResume.delete(input.runId);
    }
  }

  async cancel(runId: string): Promise<void> {
    this.canceledRuns.add(runId);
    const deleteThread = (this.checkpointer as BaseCheckpointSaver & {
      deleteThread?: (threadId: string) => Promise<void>;
    }).deleteThread;
    if (deleteThread) await deleteThread.call(this.checkpointer, runId);
  }

  async getStatus(runId: string, definition?: WorkflowDefinition): Promise<RunHandle> {
    if (this.canceledRuns.has(runId)) return emptyHandle(runId, "canceled");
    const knownDefinition = definition ?? this.definitionsByRun.get(runId);
    if (!knownDefinition) return emptyHandle(runId, "queued");
    const { graph } = await this.graphFor(runId, knownDefinition);
    const snapshot = await graph.getState(this.config(runId));
    if (!this.snapshotHasRun(snapshot, runId)) return emptyHandle(runId, "queued");
    return this.handleFromSnapshot(
      runId,
      snapshot,
      this.snapshotIsInterrupted(snapshot) ? "waiting_human" : undefined
    );
  }

  async close(): Promise<void> {
    if (this.postgresSaver) await this.postgresSaver.end();
  }

  private async ensureSetup(): Promise<void> {
    if (!this.postgresSaver) return;
    this.setupPromise ??= this.postgresSaver.setup();
    await this.setupPromise;
  }

  private async graphFor(runId: string, definition: WorkflowDefinition) {
    const compiled = await this.compile(definition);
    const graph = this.graphs.get(compiled.definitionHash);
    if (!graph) throw new Error("LangGraph 编译结果不存在");
    this.definitionsByRun.set(runId, definition);
    return { graph, compiled };
  }

  private buildGraph(definition: WorkflowDefinition, order: string[]): RuntimeGraph {
    // LangGraph's builder accumulates literal node-name types. AgentHub node IDs
    // are data, so this single internal cast keeps that vendor detail contained.
    const builder = new StateGraph(RuntimeState) as unknown as DynamicGraphBuilder;
    for (const [index, nodeId] of order.entries()) {
      const node = definition.nodes.find((item) => item.id === nodeId);
      if (!node) throw new Error(`节点不存在：${nodeId}`);
      const previousNodeId = order[index - 1] ?? null;
      const nextNodeId = order[index + 1] ?? null;

      if (node.nodeType === "human_confirmation") {
        builder.addNode(
          node.id,
          async (state) => this.executeHumanNode(state, node, nextNodeId),
          { ends: [...new Set([node.reviewNodeId, nextNodeId, END].filter(Boolean))] as string[] }
        );
      } else {
        builder.addNode(
          node.id,
          async (state) => {
            const result = await this.hooks.executeNode?.({
              runId: state.runId,
              node,
              previousNodeId,
              nextNodeId,
              humanFeedback: state.humanFeedback,
              visitedNodeIds: state.visitedNodeIds
            });
            return {
              currentNodeId: node.id,
              waitingNodeId: null,
              visitedNodeIds: [...state.visitedNodeIds, node.id],
              lastOutput: result?.output ?? {},
              status: "running" as const
            };
          },
          {
            retryPolicy: {
              maxAttempts: node.retryPolicy.maxAttempts,
              initialInterval: node.retryPolicy.backoffMs,
              jitter: false,
              retryOn: () => true
            }
          }
        );
      }
    }

    const firstNodeId = order[0];
    if (!firstNodeId) throw new Error("工作流没有可执行节点");
    builder.addEdge(START, firstNodeId);
    for (const [index, nodeId] of order.entries()) {
      const node = definition.nodes.find((item) => item.id === nodeId);
      if (!node || node.nodeType === "human_confirmation") continue;
      builder.addEdge(nodeId, order[index + 1] ?? END);
    }
    return builder.compile({
      checkpointer: this.checkpointer,
      name: `agenthub-${canonicalWorkflowHash(definition)}`
    }) as RuntimeGraph;
  }

  private async executeHumanNode(
    state: GraphState,
    node: WorkflowNodeDefinition,
    nextNodeId: string | null
  ) {
    const isResuming = this.pendingResume.has(state.runId);
    if (!isResuming) {
      await this.hooks.onHumanInterrupt?.({
        runId: state.runId,
        node,
        allowedActions
      });
    }
    const decision = interrupt<
      RuntimeHumanInterruptInput,
      HumanDecision
    >({ runId: state.runId, node, allowedActions });
    if (isResuming) this.pendingResume.delete(state.runId);
    await this.hooks.onHumanDecision?.({
      runId: state.runId,
      node,
      allowedActions,
      decision
    });

    const visitedNodeIds = [...state.visitedNodeIds, node.id];
    if (decision.action === "reject") {
      return new Command({
        update: {
          currentNodeId: node.id,
          waitingNodeId: null,
          visitedNodeIds,
          humanFeedback: decision.feedback,
          decisionAction: decision.action,
          status: "canceled" as const
        },
        goto: END
      });
    }

    const requiresRevision =
      decision.action === "request_changes" || decision.action === "regenerate";
    const destination = requiresRevision ? node.reviewNodeId : nextNodeId;
    if (requiresRevision && !destination) {
      throw new Error(`人工确认节点 ${node.id} 未配置复核节点`);
    }
    return new Command({
      update: {
        currentNodeId: node.id,
        waitingNodeId: null,
        visitedNodeIds,
        humanFeedback: decision.feedback,
        decisionAction: decision.action,
        status: "running" as const
      },
      goto: destination ?? END
    });
  }

  private config(runId: string) {
    return { configurable: { thread_id: runId } };
  }

  private snapshotHasRun(
    snapshot: Awaited<ReturnType<RuntimeGraph["getState"]>>,
    runId: string
  ): boolean {
    return (snapshot.values as Partial<GraphState>).runId === runId;
  }

  private snapshotIsInterrupted(
    snapshot: Awaited<ReturnType<RuntimeGraph["getState"]>>
  ): boolean {
    return snapshot.tasks.some((task) => task.interrupts.length > 0);
  }

  private handleFromResult(runId: string, result: unknown): RunHandle {
    if (isInterrupted<RuntimeHumanInterruptInput>(result)) {
      const values = result as Partial<GraphState>;
      const interruption = result.__interrupt__[0]?.value;
      return {
        runId,
        status: "waiting_human",
        currentNodeId: interruption?.node.id ?? values.currentNodeId ?? null,
        waitingNodeId: interruption?.node.id ?? null,
        visitedNodeIds: values.visitedNodeIds ?? []
      };
    }
    const values = result as Partial<GraphState>;
    const status = values.status === "canceled" ? "canceled" : "completed";
    return {
      runId,
      status,
      currentNodeId: values.currentNodeId ?? null,
      waitingNodeId: null,
      visitedNodeIds: values.visitedNodeIds ?? []
    };
  }

  private handleFromSnapshot(
    runId: string,
    snapshot: Awaited<ReturnType<RuntimeGraph["getState"]>>,
    statusOverride?: RuntimeStatus
  ): RunHandle {
    const values = snapshot.values as Partial<GraphState>;
    const interruption = snapshot.tasks
      .flatMap((task) => task.interrupts)
      .map((item) => item.value)
      .find((value): value is RuntimeHumanInterruptInput =>
        Boolean(value && typeof value === "object" && "node" in value)
      );
    const status =
      statusOverride ??
      (values.status === "canceled"
        ? "canceled"
        : snapshot.next.length === 0
          ? "completed"
          : "running");
    return {
      runId,
      status,
      currentNodeId: interruption?.node.id ?? values.currentNodeId ?? null,
      waitingNodeId:
        status === "waiting_human" ? interruption?.node.id ?? null : null,
      visitedNodeIds: values.visitedNodeIds ?? []
    };
  }
}
