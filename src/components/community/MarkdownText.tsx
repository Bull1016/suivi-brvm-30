import React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/** Link written by a member: never vouched for, and opened apart. */
const MemberLink: React.FC<{ href?: string; children?: React.ReactNode }> = ({ href, children }) =>
  href ? (
    <a href={href} target="_blank" rel="nofollow ugc noopener noreferrer" className="underline break-all hover:no-underline">
      {children}
    </a>
  ) : (
    <>{children}</>
  );

/** Headings of a member stay below those of the page. */
const Heading: React.FC<{ children?: React.ReactNode }> = ({ children }) => <p className="font-bold mt-3 mb-1">{children}</p>;

const COMPONENTS: Components = {
  a: ({ href, children }) => <MemberLink href={href}>{children}</MemberLink>,
  // An image would call another site from the reader's browser: it is shown as a link.
  img: ({ src, alt }) => <MemberLink href={typeof src === "string" ? src : undefined}>{alt || "Image"}</MemberLink>,
  h1: ({ children }) => <Heading>{children}</Heading>,
  h2: ({ children }) => <Heading>{children}</Heading>,
  h3: ({ children }) => <Heading>{children}</Heading>,
  h4: ({ children }) => <Heading>{children}</Heading>,
  h5: ({ children }) => <Heading>{children}</Heading>,
  h6: ({ children }) => <Heading>{children}</Heading>,
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="border-l-4 border-ink/30 pl-3 mb-2 text-ink/80">{children}</blockquote>,
  pre: ({ children }) => <pre className="overflow-x-auto border border-ink/30 bg-paper/40 p-2 mb-2 text-xs">{children}</pre>,
  table: ({ children }) => (
    <div className="overflow-x-auto mb-2">
      <table className="text-left border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="p-2 border border-ink/30 font-bold">{children}</th>,
  td: ({ children }) => <td className="p-2 border border-ink/30">{children}</td>,
};

/** Markdown written by a member, without raw HTML nor remote images. */
const MarkdownText: React.FC<{ text: string }> = ({ text }) => (
  <div className="text-sm leading-relaxed break-words">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
      {text}
    </ReactMarkdown>
  </div>
);

export default MarkdownText;
