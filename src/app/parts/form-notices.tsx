import { StoredText } from '../answer/index.ts';
import { pathText } from '../visits/path-text.ts';
import type { NamedProblem, Visit } from '../visits/visit.ts';

/** What changed around the form while the person wasn't looking at it. */
export function FormNotices({ visit }: { readonly visit: Visit }) {
  const { followed, gone, broughtBack, form, context } = visit;
  return (
    <div role="status">
      {gone && (
        <div className="notice notice-warn">
          <p>
            <code>{context.operation.name}</code> can’t be run any more. The service has taken it away from you.
          </p>
        </div>
      )}
      {!gone && followed && (
        <div className="notice notice-warn">
          <p>The service has changed, and this form with it.{followed.misfits.length > 0 && ' These no longer fit:'}</p>
          <Misfits misfits={followed.misfits} />
        </div>
      )}
      {broughtBack && broughtBack.misfits.length > 0 && (
        <div className="notice notice-warn">
          <p>Not all that you had entered could be put back:</p>
          <Misfits misfits={broughtBack.misfits} />
        </div>
      )}
      {broughtBack && broughtBack.toCheck.length > 0 && (
        <div className="notice notice-warn">
          <p>Check these lists. They were put together again from the record as it is now:</p>
          <ul>
            {broughtBack.toCheck.map((path) => (
              <li key={path.join('.')}>
                <code>{pathText(form, path)}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Misfits({ misfits }: { readonly misfits: readonly NamedProblem[] }) {
  return (
    misfits.length > 0 && (
      <ul>
        {misfits.map(({ where, message }, index) => (
          <li key={index}>
            {where !== '' && (
              <>
                <code>{where}</code>:{' '}
              </>
            )}
            <StoredText text={message} />
          </li>
        ))}
      </ul>
    )
  );
}
