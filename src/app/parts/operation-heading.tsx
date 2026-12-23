import type { AdminOperation } from '../../service/description.ts';
import { isDestructive } from '../../records/id-only.ts';
import { StoredText } from '../answer/index.ts';
import { ScreenHeading } from './screen-heading.tsx';

export function OperationHeading({ operation }: { readonly operation: AdminOperation }) {
  return (
    <div className="operation-heading">
      <p className="operation-kind">
        {operation.kind}
        {isDestructive(operation) && (
          <>
            {' '}
            <strong className="tag-destroys">Destroys</strong>
          </>
        )}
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
