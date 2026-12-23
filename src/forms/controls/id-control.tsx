import { readId } from '../../service/addresses.ts';
import { entityOfId } from '../control-kind.ts';
import { textIn, type ControlProps } from './control-props.ts';
import { SingleLineInput } from './single-line-input.tsx';

export function IdControl(props: ControlProps) {
  const { shared, place, path, entry } = props;
  const entity = entityOfId(shared.context, place, path);
  const id = readId(textIn(entry).trim());
  return (
    <span className="id-control">
      <SingleLineInput {...props} input={{ className: 'id-input' }} />
      {entity !== null && id !== null && shared.labelFor && <span className="id-label">{shared.labelFor(entity, id)}</span>}
    </span>
  );
}
