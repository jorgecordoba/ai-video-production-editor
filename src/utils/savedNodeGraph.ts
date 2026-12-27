/** Nodes: what a node graph writes to the project, keeping the fields this version does not know (#95). */
import { unknownFieldsOf } from './unknownFields.ts';

type Data = { label: string; value?: string; selected?: string; options?: string[]; params?: Record<string, any> };
type GraphNode = { id: string; type?: string; position: { x: number; y: number }; data: Data };
type GraphEdge = {
  id: string; source: string; target: string;
  sourceHandle?: string | null; targetHandle?: string | null; animated?: boolean; type?: string;
};

// The second line of each list is what React Flow adds while the graph is on screen.
const NODE_FIELDS = ['id', 'type', 'position', 'data',
  'width', 'height', 'selected', 'dragging', 'resizing', 'positionAbsolute'];
const EDGE_FIELDS = ['id', 'source', 'target', 'sourceHandle', 'targetHandle', 'animated', 'type',
  'selected', 'sourceNode', 'targetNode', 'sourceX', 'sourceY', 'targetX', 'targetY'];
const DATA_FIELDS = ['label', 'value', 'selected', 'options', 'params', 'onChange'];

export const savedGraphNode = (node: GraphNode): GraphNode => {
  const { previewUrl, previewType, ...params } = node.data.params || {};
  return {
    ...unknownFieldsOf(node, NODE_FIELDS),
    id: node.id,
    type: node.type,
    position: node.position,
    data: {
      ...unknownFieldsOf(node.data, DATA_FIELDS),
      label: node.data.label,
      value: node.data.value,
      selected: node.data.selected,
      options: node.data.options,
      params,
    },
  };
};

export const savedGraphEdge = (edge: GraphEdge): GraphEdge => ({
  ...unknownFieldsOf(edge, EDGE_FIELDS),
  id: edge.id,
  source: edge.source,
  target: edge.target,
  sourceHandle: edge.sourceHandle,
  targetHandle: edge.targetHandle,
  animated: edge.animated,
  type: edge.type,
});

/** The graph to show: the project's own, with its own connections even when it has none, or the example. */
export const graphToShow = <N, E>(saved: { nodes?: N[]; edges?: E[] } | null | undefined, example: { nodes: N[]; edges: E[] }) =>
  (saved?.nodes?.length ? { nodes: saved.nodes, edges: saved.edges ?? [] } : example);
