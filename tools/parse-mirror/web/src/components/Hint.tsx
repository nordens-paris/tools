/** A small "?" that explains a number on hover, or on tap (focus) on phones. */
export function Hint({ text }: { text: string }) {
  return (
    <span className="hint" tabIndex={0} role="note" aria-label={text} data-tip={text}>
      ?
    </span>
  );
}

/** Text or a pill with an explanation of its own: on hover, by keyboard, or on tap (focus) on phones. */
export function Tip({ text, className = '', children }: { text?: string; className?: string; children: React.ReactNode }) {
  if (!text) return <span className={className}>{children}</span>;
  return (
    <span className={`${className} tip`} tabIndex={0} data-tip={text} aria-description={text}>
      {children}
    </span>
  );
}
