import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function ReplyMarkdown({ text }: { text: string }) {
  return <div className="jz-chat-markdown"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
    img: ({ alt }) => <span>{alt}</span>,
    a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
  }}>{text}</ReactMarkdown></div>;
}
