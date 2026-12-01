import { useMemo } from 'react';
import { Diagram } from '@jarwiz/chopin/diagram';
import { Wireframe } from '@jarwiz/chopin/wireframe';
import { parseDiagramSource, parseWireframe } from '@jarwiz/chopin/diagrams';
import '@jarwiz/chopin/diagram.css';
import '@jarwiz/chopin/wireframe.css';
import type { VisualSpec } from '@jarwiz/shared';

export default function IdeaVisual({ visual }: { visual: VisualSpec }) {
  const wire = useMemo(() => visual.kind === 'wireframe' ? parseWireframe(visual.source) : undefined, [visual]);
  const diagram = useMemo(() => visual.kind === 'diagram' ? parseDiagramSource(visual.source) : undefined, [visual]);
  return <figure className="jz-idea-visual">
    {wire?.ok ? <Wireframe wireframe={wire.wireframe} /> : diagram?.ok ? <Diagram spec={diagram.spec} /> : null}
    <figcaption>{visual.alt}</figcaption>
  </figure>;
}
