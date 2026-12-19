import type { SymbolName } from "./symbols";

/**
 * One Material Symbol from the sprite, sized by the font size (1em) like the
 * icon font it stands in for. Decorative; label the control around it.
 */
export function MsIcon({ name, className }: { name: SymbolName; className?: string }) {
  return (
    <svg className={`ms${className ? ` ${className}` : ""}`} width="1em" height="1em" fill="currentColor" aria-hidden="true">
      <use href={`#ms-${name}`} />
    </svg>
  );
}
