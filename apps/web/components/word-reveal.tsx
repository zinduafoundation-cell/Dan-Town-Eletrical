import { Fragment } from "react";

export function WordReveal({ text }: { text: string }) {
  const words = text.trim().split(/\s+/).filter(Boolean);

  return (
    <span className="word-reveal">
      <span className="word-reveal-visual">
        {words.map((word, index) => (
          <Fragment key={`${index}-${word}`}>
            <span className="word-reveal-word" style={{ animationDelay: `${index * 35}ms` }}>
              {word}
            </span>
            {index < words.length - 1 ? " " : null}
          </Fragment>
        ))}
      </span>
    </span>
  );
}
