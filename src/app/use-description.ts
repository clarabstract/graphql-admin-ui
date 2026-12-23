import type { ApolloClient } from '@apollo/client';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { DESCRIPTION_QUERY, descriptionFailure, type DescriptionFailure } from '../calls/description-query.ts';
import type { AdminDescription } from '../service/description.ts';

export type Described =
  | { readonly is: 'loading' }
  | { readonly is: 'described'; readonly description: AdminDescription }
  | { readonly is: 'refused'; readonly message: string }
  | { readonly is: 'unavailable' };

interface DescriptionState {
  /** What the address names. */
  readonly tenantId: string | null;
  readonly now: Described;
  /** It is being read again while the screen stays. */
  readonly inDoubt: boolean;
  /** Set until a tenant was chosen and described. */
  readonly toChooseFrom: readonly string[] | null;
  /** The last tenants listed, for the screens without a description. */
  readonly tenants: readonly string[];
}

interface UseDescriptionOptions {
  readonly client: ApolloClient;
  readonly tenantId: string | null;
  /** Before the screens see it. */
  readonly onDescribed: (description: AdminDescription) => void;
  readonly onSignInEnded: (message: string | null) => void;
}

/**
 * The description of the tenant in the address. It decides which screen
 * there is at all, and a reading that fails can leave the last one in
 * place. That is more than `useQuery` tells apart, so it asks the client.
 */
export function useDescription({ client, tenantId, onDescribed, onSignInEnded }: UseDescriptionOptions) {
  const [state, setState] = useState<DescriptionState>({
    tenantId,
    now: { is: 'loading' },
    inDoubt: false,
    toChooseFrom: null,
    tenants: [],
  });
  if (state.tenantId !== tenantId) {
    // The address got the token's default, which is what was described.
    const isSame = state.tenantId === null && state.now.is === 'described' && state.now.description.tenantId === tenantId;
    setState({ ...state, tenantId, ...(isSame ? {} : { now: { is: 'loading' }, inDoubt: false }) });
  }
  const isLoading = state.now.is === 'loading';
  const isAsking = isLoading || state.inDoubt;

  const arrived = useEffectEvent((answer: AdminDescription | DescriptionFailure) => {
    if (!('is' in answer)) {
      onDescribed(answer);
      setState((before) => ({
        ...before,
        now: { is: 'described', description: answer },
        inDoubt: false,
        toChooseFrom: null,
        tenants: answer.tenants,
      }));
      return;
    }
    switch (answer.is) {
      case 'unauthenticated':
        onSignInEnded(answer.message);
        return;
      case 'refused':
        setState((before) => ({ ...before, now: answer, inDoubt: false, toChooseFrom: null }));
        return;
      case 'choose-tenant':
        setState((before) => ({ ...before, now: { is: 'unavailable' }, inDoubt: false, toChooseFrom: answer.tenants }));
        return;
      case 'unavailable':
        setState((before) => ({ ...before, now: before.now.is === 'described' ? before.now : answer, inDoubt: false }));
    }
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
      () => setState((before) => (before.now.is === 'described' ? { ...before, inDoubt: true } : before)),
      [],
    ),
  };
}
