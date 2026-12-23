import type { AdminDescription, AdminOperation, JsonValue } from '../service/description.ts';

/**
 * Where a value is in the arguments: argument and field names, and an
 * item's `key` (not its index, so reordering doesn't move errors).
 */
export type FormPath = readonly string[];

/** Who gave a value. `person` is never replaced by a later read of the record. */
export type GivenBy = 'nobody' | 'record' | 'person';

/** One argument, field or list item. */
export type FormEntry = {
  readonly by: GivenBy;
  /**
   * The person changed what the record gave. Emptying a control does
   * something else for such a value, also after many small edits.
   */
  readonly wasRecord?: true;
} & (
  /** Sends nothing. Only where the type may be left out. */
  | { readonly is: 'left-out' }
  /** Sends null. Only where the type is nullable. */
  | { readonly is: 'null' }
  /** Nothing is given yet, and something has to be. Can't be sent. */
  | { readonly is: 'blank' }
  | { readonly is: 'value'; readonly value: FormValue }
);

export type FormValue =
  /**
   * String, ID, Int, Float, Decimal, Date, Cursor and any other scalar,
   * exactly as typed or as the record had it.
   */
  | { readonly kind: 'text'; readonly text: string }
  /**
   * `date` and `time` are as typed, in the browser's zone. `offset` is
   * the one chosen when the clocks make the time happen twice.
   * `asRead` is the wire value they came from: while it is there,
   * nothing was changed, and it is what is sent.
   */
  | {
      readonly kind: 'date-time';
      readonly date: string;
      readonly time: string;
      readonly offset: string | null;
      readonly asRead: string | null;
    }
  | { readonly kind: 'boolean'; readonly value: boolean }
  | { readonly kind: 'enum'; readonly name: string }
  | { readonly kind: 'object'; readonly fields: { readonly [name: string]: FormEntry } }
  | {
      readonly kind: 'list';
      /**
       * A key is `r` and the item's index in the record's own list, `n`
       * and a number for one the person added, or `x` and a number for
       * one of an earlier read that the record no longer has there.
       */
      readonly items: readonly { readonly key: string; readonly entry: FormEntry }[];
    };

/** The arguments by name, `idempotencyKey` of a mutation never among them. */
export type FormState = { readonly [argument: string]: FormEntry };

/** What is wrong, at the control it is about. An empty path is the whole form. */
export interface FormProblem {
  readonly path: FormPath;
  readonly message: string;
}

/** What the form is drawn and checked against. */
export interface FormContext {
  readonly description: AdminDescription;
  readonly operation: AdminOperation;
  /** An IANA zone. */
  readonly timeZone: string;
}

export type Variables = { readonly [argument: string]: JsonValue };
