import type { AdminOperation } from '../../service/description.ts';
import { StoredText } from '../answer/index.ts';
import { KindIcon, OperationMarks } from './operation-marks.tsx';
import { ScreenHeading } from './screen-heading.tsx';

export function OperationHeading({ operation }: { readonly operation: AdminOperation }) {
  return (
    <div className="operation-heading">
      <p className="operation-kind">
        <KindIcon kind={operation.kind} />
        {operation.kind}
        <OperationMarks operation={operation} words />
      </p>
      <ScreenHeading>
        <code>{operation.name}</code>
      </ScreenHeading>
      {operation.description !== null && (
        <p className="lead">
          <StoredText text={operation.description} />
        </p>
      )}
    </div>
  );
}
