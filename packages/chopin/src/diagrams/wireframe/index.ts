export {
	describeWireframePart,
	describeWireframeProblem,
	wireframeCallouts,
	wireframeLabel,
	wireframeName,
} from "./outline.js";
export type { WireframeCallout } from "./outline.js";
export { parseWireframe, resolveWireframeTarget } from "./parse.js";
export { printWireframe } from "./print.js";
export {
	isWireframeKind,
	MAX_WIREFRAME_DEPTH,
	MAX_WIREFRAME_ID,
	MAX_WIREFRAME_LABEL,
	MAX_WIREFRAME_NODES,
	MAX_WIREFRAME_PROBLEMS,
	MAX_WIREFRAME_SOURCE_BYTES,
	WIREFRAME_KINDS,
} from "./schema.js";
export type {
	Wireframe,
	WireframeItem,
	WireframeKind,
	WireframeKindSpec,
	WireframeNode,
	WireframeProblem,
	WireframeResult,
	WireframeSpan,
	WireframeValue,
} from "./schema.js";
