import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import * as Draft from '@jarwiz/chopin/draft';
import { summarize } from '@jarwiz/chopin/question';
import type { BoardDecision, CardReference } from '@jarwiz/shared';
import { boardRequest, boardUrl } from '../lib/boardApi';
import { assetUrl, VisualBlock } from './IdeaContent';

const ReplyMarkdown = lazy(() => import('./ReplyMarkdown'));

export default function DecisionCard({ room, decision, disabled, reveal, research }: {
  room: string; decision: BoardDecision; disabled: boolean; reveal: (id: string) => void;
  research: (decision: BoardDecision) => Promise<void>;
}) {
  const question = decision.definition.questions[0];
  const draft = question && decision.drafts[question.id];
  const [option, choose] = useState(draft?.choice ?? '');
  const [answer, setAnswer] = useState(draft?.custom ?? '');
  const [model, setModel] = useState(() => Draft.restore(decision.rationaleDraft).fork());
  const [note, setNote] = useState(() => Draft.read(model));
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const editingNote = useRef(false);
  const pending = useRef<Promise<BoardDecision> | undefined>(undefined);
  const current = useRef(decision);
  if (decision.revision > current.current.revision || (decision.revision === current.current.revision && decision.draftRevision >= current.current.draftRevision)) current.current = decision;

  useEffect(() => {
    if (working) return;
    if (!editingNote.current) {
      const next = Draft.restore(decision.rationaleDraft).fork();
      setModel(next); setNote(Draft.read(next));
    }
    choose(draft?.choice ?? ''); setAnswer(draft?.custom ?? '');
  }, [decision.draftRevision, decision.revision, working]);

  if (!question) return null;
  const post = (action: string, extra: object = {}) => {
    const last = current.current;
    return boardRequest<BoardDecision>(boardUrl(room, '/ideas/decision'), { id: decision.id, action,
      revision: last.revision, draftRevision: last.draftRevision, ...extra });
  };
  async function act(action: string, data?: object) {
    setWorking(true); setProblem('');
    try {
      if (pending.current) await pending.current;
      const next = await post(action, data);
      current.current = next;
    } catch (failure) { setProblem(failure instanceof Error ? failure.message : String(failure)); }
    finally { setWorking(false); }
  }
  function patch(extra: object) {
    setProblem('');
    const request = (pending.current?.catch(() => current.current) ?? Promise.resolve(current.current)).then(() => post('draft', extra));
    pending.current = request;
    void request.then((next) => { current.current = next; }).catch((failure) => setProblem(failure.message)).finally(() => {
      if (pending.current === request) pending.current = undefined;
    });
  }
  function saveNote() {
    if (note === Draft.read(model)) return;
    try {
      const delta = Draft.change(model, note);
      if (delta) { setModel(Draft.apply(model, delta)); patch({ patch: delta }); }
    }
    catch (failure) { setProblem(failure instanceof Error ? failure.message : String(failure)); }
  }
  const jump = (card: CardReference) => <button className="jz-reference" type="button" key={card.cardId} onClick={() => reveal(card.cardId)}>{card.title}</button>;

  return <section className="jz-decision" aria-label={question.question}>
    <h3>{question.question}</h3>
    {question.description && <p>{question.description}</p>}
    {decision.scope && jump(decision.scope)}
    {decision.evidence?.map(jump)}
    {decision.status === 'decided' && decision.answer ? <>
      <strong>{decision.answer.values.map(summarize).join(', ')}</strong><small>Chosen by {decision.answer.by.name}</small>
      {decision.answer.rationale && <p>{decision.answer.rationale}</p>}
      <button className="jz-quiet" type="button" disabled={disabled || working} onClick={() => void act('reopen')}>Reopen decision</button>
    </> : decision.status === 'deferred' ? <div className="jz-decision-actions"><span>Decide later</span>
      <button className="jz-quiet" type="button" disabled={disabled || working} onClick={() => void act('reopen')}>Reopen decision</button></div>
      : <form onSubmit={(event) => {
        event.preventDefault(); saveNote(); void act('settle', { option: option || undefined, text: answer.trim(), rationale: note.trim() });
      }}>
        {question.options.length > 0 && <fieldset disabled={disabled || working} className="jz-decision-options"><legend>Options</legend>
          {question.options.map((choice) => <label key={choice.id}>
            <input type="radio" name={'decision-' + decision.id} checked={option === choice.id} onChange={() => { choose(choice.id); patch({ option: choice.id }); }} />
            <div><strong>{choice.label}</strong>{choice.description && <small>{choice.description}</small>}
              {choice.preview && <OptionPreview room={room} label={choice.label} source={choice.preview} />}</div>
          </label>)}
        </fieldset>}
        <label className="jz-decision-input">{question.options.length ? 'Or write your own answer' : 'Your answer'}
          <input value={answer} maxLength={4000} disabled={disabled || working} onChange={(event) => { setAnswer(event.target.value); choose(''); }}
            onBlur={() => { if (answer !== (draft?.custom ?? '')) patch({ option: '', text: answer }); }} /></label>
        <label className="jz-decision-input">Reason <span>(optional)</span>
          <input value={note} maxLength={2048} disabled={disabled || working} onFocus={() => { editingNote.current = true; }} onChange={(event) => setNote(event.target.value)}
            onBlur={() => { editingNote.current = false; saveNote(); }} /></label>
        <div className="jz-decision-actions">
          <button className="jz-button jz-primary" type="submit" disabled={disabled || working || (!option && !answer.trim())}>Save decision</button>
          <button className="jz-quiet" type="button" disabled={disabled || working} onClick={async () => {
            setProblem(''); setWorking(true);
            try { await research(decision); } catch (failure) { setProblem(failure instanceof Error ? failure.message : String(failure)); }
            finally { setWorking(false); }
          }}>Research this</button>
          <button className="jz-quiet" type="button" disabled={disabled || working} onClick={() => void act('defer')}>Decide later</button>
        </div>
      </form>}
    {decision.history.length > 0 && <details><summary>Decision history</summary><ul>{decision.history.map((entry) =>
      <li key={entry.at}>{entry.by.name} chose {entry.values.map(summarize).join(', ')}{entry.rationale && ' · ' + entry.rationale}</li>)}</ul></details>}
    {problem && <p className="jz-problem" role="alert">{problem}</p>}
  </section>;
}

function OptionPreview({ room, label, source }: { room: string; label: string; source: string }) {
  const visual = /^\s*```(diagram|wireframe)\s*\n([\s\S]+?)\n```\s*$/.exec(source);
  const image = /^!\[([^\]]*)\]\(asset:([0-9a-f]{64})\)$/.exec(source.trim());
  return <div role="group" aria-label={'Preview of ' + label} className="jz-option-preview">
    {visual ? <VisualBlock visual={{ kind: visual[1] === 'diagram' ? 'diagram' : 'wireframe', source: visual[2]!, alt: label }} />
      : image ? <img src={assetUrl(room, image[2]!)} alt={image[1] || label} loading="lazy" />
        : <Suspense fallback={source}><ReplyMarkdown text={source} /></Suspense>}
  </div>;
}
