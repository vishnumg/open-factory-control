// Message text rendered as Markdown, the way Claude's apps show it: GitHub
// flavoured Markdown (tables, task lists, strikethrough, autolinks), code
// blocks with syntax highlighting and a copy button, links in a new tab.
//
// Agent and human text is untrusted. react-markdown never renders raw HTML
// (it shows it as text) and drops unsafe link targets such as javascript:.

import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

function CodeBlock({ children, ...rest }: ComponentProps<"pre">) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const code = (Array.isArray(children) ? children[0] : children) as { props?: { className?: string } } | undefined;
  const lang = /language-([\w+#.-]+)/.exec(code?.props?.className ?? "")?.[1];
  const copy = () => {
    const text = ref.current?.textContent ?? "";
    navigator.clipboard?.writeText(text.replace(/\n$/, "")).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => undefined,
    );
  };
  return (
    <div className="md-code">
      <div className="md-code-head">
        <span>{lang ?? "text"}</span>
        <button type="button" className="md-copy" onClick={copy} aria-label="Copy code">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre ref={ref} {...rest}>
        {children}
      </pre>
    </div>
  );
}

const components: Components = {
  pre: ({ node: _node, ...props }) => <CodeBlock {...props} />,
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  table: ({ node: _node, ...props }) => (
    <div className="md-table">
      <table {...props} />
    </div>
  ),
};

const plugins = [remarkGfm];
const humanPlugins = [remarkGfm, remarkBreaks];
const rehype = [rehypeHighlight];

/**
 * Markdown for a message. `human` keeps single line breaks as typed, since
 * people press Enter meaning a new line; agent text follows Markdown rules.
 */
export function Markdown({ text, human, className }: { text: string; human?: boolean; className?: string }): ReactNode {
  return (
    <div className={className ? `md ${className}` : "md"}>
      <ReactMarkdown remarkPlugins={human ? humanPlugins : plugins} rehypePlugins={rehype} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
