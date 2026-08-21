"use client";

import { create } from "zustand";
import { createClientId } from "../lib/client-id";
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from "@/lib/types";

type WorkflowState = {
  definition: WorkflowDefinition | null;
  history: WorkflowDefinition[];
  selectedNodeId: string | null;
  dirty: boolean;
  setDefinition: (definition: WorkflowDefinition) => void;
  selectNode: (nodeId: string | null) => void;
  updateNode: (nodeId: string, patch: Partial<WorkflowNode>) => void;
  updateWorkflowMetadata: (patch: Record<string, unknown>) => void;
  updatePosition: (nodeId: string, position: WorkflowNode["position"]) => void;
  addNode: (node: WorkflowNode) => void;
  insertNodeAt: (node: WorkflowNode, index: number, options?: { preserveLayout?: boolean }) => void;
  removeNodes: (ids: string[]) => void;
  addEdge: (edge: WorkflowEdge) => void;
  reconnectEdge: (edgeId: string, connection: { sourceNodeId: string; targetNodeId: string }) => void;
  removeEdges: (ids: string[]) => void;
  checkpoint: () => void;
  undo: () => void;
  markSaved: () => void;
};

const remember = (history: WorkflowDefinition[], definition: WorkflowDefinition) => [...history.slice(-29), structuredClone(definition)];

export const useWorkflowStore = create<WorkflowState>((set) => ({
  definition: null,
  history: [],
  selectedNodeId: null,
  dirty: false,
  setDefinition: (definition) => set({ definition, history: [], selectedNodeId: null, dirty: false }),
  selectNode: (selectedNodeId) => set({ selectedNodeId }),
  updateNode: (nodeId, patch) => set((state) => state.definition ? ({ history: remember(state.history, state.definition), definition: { ...state.definition, nodes: state.definition.nodes.map((node) => node.id === nodeId ? { ...node, ...patch } : node) }, dirty: true }) : state),
  updateWorkflowMetadata: (patch) => set((state) => state.definition ? ({ history: remember(state.history, state.definition), definition: { ...state.definition, metadata: { ...(state.definition.metadata ?? {}), ...patch } }, dirty: true }) : state),
  updatePosition: (nodeId, position) => set((state) => state.definition ? ({ definition: { ...state.definition, nodes: state.definition.nodes.map((node) => node.id === nodeId ? { ...node, position } : node) }, dirty: true }) : state),
  addNode: (node) => set((state) => state.definition ? ({ history: remember(state.history, state.definition), definition: { ...state.definition, nodes: [...state.definition.nodes, node] }, selectedNodeId: node.id, dirty: true }) : state),
  insertNodeAt: (node, index, options) => set((state) => {
    if (!state.definition) return state;
    const insertIndex = Math.max(0, Math.min(index, state.definition.nodes.length));
    const nodes = [...state.definition.nodes];
    nodes.splice(insertIndex, 0, node);
    const positionedNodes = options?.preserveLayout ? nodes : nodes.map((item, nodeIndex) => ({ ...item, position: { x: nodeIndex * 166, y: 46 } }));
    const previous = positionedNodes[insertIndex - 1];
    const next = positionedNodes[insertIndex + 1];
    let edges = state.definition.edges;
    if (previous && next) edges = edges.filter((edge) => !(edge.sourceNodeId === previous.id && edge.targetNodeId === next.id));
    const insertedEdges: WorkflowEdge[] = [];
    if (previous) insertedEdges.push({ id: `edge-${createClientId()}`, sourceNodeId: previous.id, targetNodeId: node.id, mappings: [{ sourcePath: "/content", targetPath: "/inputs", required: true }], metadata: { handoff: true } });
    if (next) insertedEdges.push({ id: `edge-${createClientId()}`, sourceNodeId: node.id, targetNodeId: next.id, mappings: [{ sourcePath: "/content", targetPath: "/inputs", required: true }], metadata: { handoff: true } });
    return { history: remember(state.history, state.definition), definition: { ...state.definition, nodes: positionedNodes, edges: [...edges, ...insertedEdges] }, selectedNodeId: node.id, dirty: true };
  }),
  removeNodes: (ids) => set((state) => state.definition ? ({ history: remember(state.history, state.definition), definition: { ...state.definition, nodes: state.definition.nodes.filter((node) => !ids.includes(node.id)), edges: state.definition.edges.filter((edge) => !ids.includes(edge.sourceNodeId) && !ids.includes(edge.targetNodeId)) }, selectedNodeId: ids.includes(state.selectedNodeId ?? "") ? null : state.selectedNodeId, dirty: true }) : state),
  addEdge: (edge) => set((state) => state.definition ? ({ history: remember(state.history, state.definition), definition: { ...state.definition, edges: [...state.definition.edges, edge] }, dirty: true }) : state),
  reconnectEdge: (edgeId, connection) => set((state) => {
    if (!state.definition || connection.sourceNodeId === connection.targetNodeId) return state;
    const original = state.definition.edges.find((edge) => edge.id === edgeId);
    if (!original) return state;
    const reconnected = { ...original, sourceNodeId: connection.sourceNodeId, targetNodeId: connection.targetNodeId };
    const edges = state.definition.edges.filter((edge) => edge.id !== edgeId && !(edge.sourceNodeId === connection.sourceNodeId && edge.targetNodeId === connection.targetNodeId));
    return { history: remember(state.history, state.definition), definition: { ...state.definition, edges: [...edges, reconnected] }, dirty: true };
  }),
  removeEdges: (ids) => set((state) => state.definition ? ({ history: remember(state.history, state.definition), definition: { ...state.definition, edges: state.definition.edges.filter((edge) => !ids.includes(edge.id)) }, dirty: true }) : state),
  checkpoint: () => set((state) => state.definition ? ({ history: remember(state.history, state.definition) }) : state),
  undo: () => set((state) => {
    const previous = state.history.at(-1);
    if (!previous) return state;
    return { definition: previous, history: state.history.slice(0, -1), selectedNodeId: previous.nodes.some((node) => node.id === state.selectedNodeId) ? state.selectedNodeId : null, dirty: true };
  }),
  markSaved: () => set({ dirty: false })
}));
