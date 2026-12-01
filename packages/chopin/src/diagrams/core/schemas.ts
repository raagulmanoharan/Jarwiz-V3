// Static schema imports keep renderDiagram free of filesystem and network access.
import bar from "./schemas/bar.schema.json" with { type: "json" };
import common from "./schemas/common.schema.json" with { type: "json" };
import fishbone from "./schemas/fishbone.schema.json" with { type: "json" };
import gantt from "./schemas/gantt.schema.json" with { type: "json" };
import graph from "./schemas/graph.schema.json" with { type: "json" };
import heatmap from "./schemas/heatmap.schema.json" with { type: "json" };
import journey from "./schemas/journey.schema.json" with { type: "json" };
import kanban from "./schemas/kanban.schema.json" with { type: "json" };
import layers from "./schemas/layers.schema.json" with { type: "json" };
import line from "./schemas/line.schema.json" with { type: "json" };
import loop from "./schemas/loop.schema.json" with { type: "json" };
import matrix from "./schemas/matrix.schema.json" with { type: "json" };
import nested from "./schemas/nested.schema.json" with { type: "json" };
import polar from "./schemas/polar.schema.json" with { type: "json" };
import process from "./schemas/process.schema.json" with { type: "json" };
import pyramid from "./schemas/pyramid.schema.json" with { type: "json" };
import quadrant from "./schemas/quadrant.schema.json" with { type: "json" };
import radar from "./schemas/radar.schema.json" with { type: "json" };
import sankey from "./schemas/sankey.schema.json" with { type: "json" };
import scatter from "./schemas/scatter.schema.json" with { type: "json" };
import sequence from "./schemas/sequence.schema.json" with { type: "json" };
import stages from "./schemas/stages.schema.json" with { type: "json" };
import story_map from "./schemas/story-map.schema.json" with { type: "json" };
import timeline from "./schemas/timeline.schema.json" with { type: "json" };
import tree from "./schemas/tree.schema.json" with { type: "json" };
import treemap from "./schemas/treemap.schema.json" with { type: "json" };
import venn from "./schemas/venn.schema.json" with { type: "json" };
import wardley from "./schemas/wardley.schema.json" with { type: "json" };
import waterfall from "./schemas/waterfall.schema.json" with { type: "json" };

export const SCHEMAS = {
	"bar": bar,
	"common": common,
	"fishbone": fishbone,
	"gantt": gantt,
	"graph": graph,
	"heatmap": heatmap,
	"journey": journey,
	"kanban": kanban,
	"layers": layers,
	"line": line,
	"loop": loop,
	"matrix": matrix,
	"nested": nested,
	"polar": polar,
	"process": process,
	"pyramid": pyramid,
	"quadrant": quadrant,
	"radar": radar,
	"sankey": sankey,
	"scatter": scatter,
	"sequence": sequence,
	"stages": stages,
	"story-map": story_map,
	"timeline": timeline,
	"tree": tree,
	"treemap": treemap,
	"venn": venn,
	"wardley": wardley,
	"waterfall": waterfall,
};
