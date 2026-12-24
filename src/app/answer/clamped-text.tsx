import { useLayoutEffect, useRef, useState } from 'react';
import { StoredText } from './stored-text.tsx';

/** Shorter text fits on the lines that show, even in the widest letters. */
const MAY_BE_CUT = 100;
/** As in answer.css. */
const LINES = 6;

interface ClampedTextProps {
  readonly text: string;
  /** What the text is, for the button's name. */
  readonly name: string;
}

/** Stored text of which the first lines show, and the rest when asked. */
export function ClampedText({ text, name }: ClampedTextProps) {
  return text.length > MAY_BE_CUT || text.split('\n').length > LINES ? <LongText key={text} text={text} name={name} /> : <StoredText text={text} />;
}

function LongText({ text, name }: ClampedTextProps) {
  const element = useRef<HTMLDivElement>(null);
  const [isWhole, setIsWhole] = useState(false);
  const [isCut, setIsCut] = useState(false);
  useLayoutEffect(() => {
    const box = element.current?.firstElementChild;
    if (!box || isWhole) return;
    const measure = () => setIsCut(box.scrollHeight > box.clientHeight + 1);
    measure();
    const watching = new ResizeObserver(measure);
    watching.observe(box);
    return () => watching.disconnect();
  }, [text, isWhole]);
  return (
    <>
      <div ref={element} className={isWhole ? undefined : 'clamped'}>
        <StoredText text={text} />
      </div>
      {isCut && (
        <button type="button" className="show-all" aria-expanded={isWhole} aria-label={`${isWhole ? 'Show less' : 'Show all'} of ${name}`} onClick={() => setIsWhole(!isWhole)}>
          {isWhole ? 'Show less' : 'Show all'}
        </button>
      )}
    </>
  );
}
