import type { ApolloClient } from '@apollo/client';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { DESCRIPTION_QUERY, descriptionFailure, tenantNamesIn, type DescriptionFailure } from '../calls/description-query.ts';
import type { AdminDescription, TenantNames } from '../service/description.ts';

export type Described =
  | { readonly is: 'loading' }
  | { readonly is: 'described'; readonly description: AdminDescription }
  | { readonly is: 'refused'; readonly message: string }
  /** `isNotRenewed`: the sign-in couldn't be, so nothing was sent. */
  | { readonly is: 'unavailable'; readonly isNotRenewed: boolean };

interface DescriptionState {
  /** What the address names. */
  readonly tenantId: string | null;
  readonly now: Described;
  /** Why it is being read again while the screen stays, null when it isn't. */
  readonly inDoubt: 'refused' | 'renewed' | null;
  readonly renewals: number;
  /** Set until a tenant was chosen and described. */
  readonly toChooseFrom: readonly string[] | null;
  /** The last tenants listed, for the screens without a description. */
  readonly tenants: readonly string[];
  /** The last given, for them or for those to choose from. */
  readonly tenantNames: TenantNames;
}

interface UseDescriptionOptions {
  readonly client: ApolloClient;
  readonly tenantId: string | null;
  /** Goes up when the sign-in was renewed, as its roles may have changed. */
  readonly renewals: number;
  /** Before the screens see it. */
  readonly onDescribed: (description: AdminDescription) => void;
}

/**
 * The description of the tenant in the address. It decides which screen
 * there is at all, and a reading that fails can leave the last one in
 * place. That is more than `useQuery` tells apart, so it asks the client.
 * @spec(ui.everywhere.follows-the-service)
 * @spec(ui.everywhere.description-refused)
 */
export function useDescription({ client, tenantId, renewals, onDescribed }: UseDescriptionOptions) {
  const [state, setState] = useState<DescriptionState>({
    tenantId,
    now: { is: 'loading' },
    inDoubt: null,
    renewals,
    toChooseFrom: null,
    tenants: [],
    tenantNames: {},
  });
  if (state.tenantId !== tenantId) {
    // The address got the token's default, which is what was described.
    const isSame = state.tenantId === null && state.now.is === 'described' && state.now.description.tenantId === tenantId;
    setState({ ...state, tenantId, ...(isSame ? {} : { now: { is: 'loading' }, inDoubt: null }) });
  } else if (state.renewals !== renewals) {
    setState({ ...state, renewals, inDoubt: state.inDoubt ?? (state.now.is === 'described' ? 'renewed' : null) });
  }
  const isLoading = state.now.is === 'loading';
  const isAsking = isLoading || state.inDoubt !== null;

  const arrived = useEffectEvent((answer: AdminDescription | DescriptionFailure) => {
    if (!('is' in answer)) {
      onDescribed(answer);
      setState((before) => ({
        ...before,
        now: { is: 'described', description: answer },
        inDoubt: null,
        toChooseFrom: null,
        tenants: answer.tenants,
        tenantNames: tenantNamesIn(answer),
      }));
      return;
    }
    setState((before) => {
      const next = { ...before, inDoubt: null };
      // Nobody did anything for a renewal, so nothing they see goes for it.
      if (before.inDoubt === 'renewed') return next;
      switch (answer.is) {
        case 'refused':
          return { ...next, now: answer, toChooseFrom: null };
        case 'choose-tenant':
          return { ...next, now: { is: 'unavailable', isNotRenewed: false }, toChooseFrom: answer.tenants, tenantNames: answer.tenantNames };
        case 'not-sent':
        case 'unavailable':
          return before.now.is === 'described'
            ? next
            : { ...next, now: { is: 'unavailable', isNotRenewed: answer.is === 'not-sent' && answer.because === 'not-renewed' } };
      }
    });
  });

  useEffect(() => {
    if (!isAsking) return;
    let isWaitedFor = true;
    const answered = (answer: AdminDescription | DescriptionFailure) => {
      if (isWaitedFor) arrived(answer);
    };
    client.query({ query: DESCRIPTION_QUERY, variables: { tenant: tenantId }, fetchPolicy: 'no-cache' }).then(
      ({ data }) => answered(data?.adminDescription ?? { is: 'unavailable' }),
      (error: unknown) => answered(descriptionFailure(error)),
    );
    return () => {
      isWaitedFor = false;
    };
  }, [client, tenantId, isAsking]);

  return {
    ...state,
    tryAgain: () => setState((before) => ({ ...before, now: { is: 'loading' } })),
    /** The service said something that a changed description would explain. */
    readAgain: useCallback(
      () => setState((before) => (before.now.is === 'described' ? { ...before, inDoubt: 'refused' } : before)),
      [],
    ),
  };
}
