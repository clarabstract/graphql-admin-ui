// What the service sends the page, copied from the approved contracts of
// admin-ui-surface, graphql-command-runner and jwt-tenant-auth. Those
// packages run on the server only, so the page keeps its own copy of the
// types. Change them there first.

/** A JSON value. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/**
 * The shape of one value in an operation's `result`, as plain data.
 * `nullable` says whether an `ok` result can hold null there, so it
 * is `false` for an operation's own value where null is `notFound`.
 *
 * - `scalar`, `enum`: `type` is its GraphQL name.
 * - `link`: the ID of the entity type `type`, as a string.
 * - `object`: an entity in full, a value type, a payload or a page.
 *   Its `fields` are in schema order.
 * - `errors`: the payload's declared errors, a list. Each item is
 *   one of `members` with `__typename` added.
 */
export type ResponseShape = { readonly nullable: boolean } & (
  | { readonly kind: 'scalar' | 'enum'; readonly type: string }
  | { readonly kind: 'link'; readonly type: string }
  | { readonly kind: 'list'; readonly item: ResponseShape }
  | ObjectShape
  | {
      readonly kind: 'errors';
      readonly members: readonly ObjectShape[];
    }
);

/** The shape of an object, as `ResponseShape` says. */
export interface ObjectShape {
  readonly kind: 'object';
  readonly type: string;
  readonly fields: readonly {
    readonly name: string;
    readonly shape: ResponseShape;
  }[];
}

/**
 * One thing an entity spec holds. Every name is the spec's own key,
 * in kebab-case, such as `author-id`, never the schema's name for
 * it. `value` is one of a `one-of` property's `values`.
 */
export type SpecItem =
  | { readonly kind: 'entity'; readonly entity: string }
  | {
      readonly kind: 'property';
      readonly entity: string;
      readonly property: string;
    }
  | {
      readonly kind: 'value';
      readonly entity: string;
      readonly property: string;
      readonly value: string;
    }
  | {
      readonly kind: 'lifecycle';
      readonly entity: string;
      readonly lifecycle: string;
    }
  | {
      readonly kind: 'state';
      readonly entity: string;
      readonly lifecycle: string;
      readonly state: string;
    }
  | {
      readonly kind: 'transition';
      readonly entity: string;
      readonly lifecycle: string;
      readonly transition: string;
    };

/**
 * How a label writes one value, as an argument of an ICU message
 * says it: `{properties.joined-at, date, ::yMMM}` has the `type`
 * `date` and the `style` `::yMMM`. A style is `short`, `medium`,
 * `long` or `full` for a date or a time, `integer` or `percent` for a
 * number, or `::` and an ICU skeleton. FormatJS's intl-messageformat
 * reads each one given out here. It changes only how the value looks:
 * the filled label is handled as `EntityLabel` says all the same.
 */
export interface LabelFormat {
  readonly type: 'date' | 'time' | 'number';
  readonly style: string;
}

/**
 * One piece of a label. A `property` is a key of the entity's
 * properties. `link` is the key of the entity it links to, or `null`
 * when it isn't a link. `format` is there only when the label says
 * how the value is written: a `date` for a property that is a date,
 * a `date` or a `time` for a date-time, a `number` for a whole number
 * or a decimal.
 */
export type LabelPart =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'property';
      readonly property: string;
      readonly link: string | null;
      readonly format?: LabelFormat;
    };

/**
 * How a person recognises one of an entity's records, as its spec
 * says. The runner neither looks up the values nor fills them in.
 * Whoever does follows the format, which says how a link, an empty
 * property and white space read:
 * https://github.com/clarabstract/spec-component/blob/v0.10/references/entity-spec-format.md#label
 *
 * A filled label is data. Whatever shows one treats it as plain
 * text, escaped for where it goes, and never as markup, a link
 * target, a template or instructions to a model, whatever
 * `untrusted` says. When `sensitivity` isn't `none`, a filled label
 * stays out of logs, errors and diagnostics, which use the record's
 * ID instead. In a browser that includes the console, error
 * reports, addresses and storage. A filled label goes only to
 * someone who could read, under their own rights, every property in
 * it and in the labels of the records it links to. So it is filled
 * from reads made as that person, and a link to a record they can't
 * read shows its ID. The runner enforces none of this: these are
 * conditions on whoever fills or shows a label. `parts` hold no
 * record's data.
 */
export interface EntityLabel {
  /**
   * In order, at least one of them a `property`. Text is as the
   * spec has it, white space included. It is never empty, and no two
   * texts are next to each other.
   */
  readonly parts: readonly LabelPart[];
  /**
   * The strictest level of its properties and of the labels of the
   * entities its links point to, followed through, in the order
   * `none`, `confidential`, `personal`.
   */
  readonly sensitivity: PropertyDescription['sensitivity'];
  /**
   * Whether any property of the label, or of the label of an entity
   * its links point to, followed through, is `untrusted`. `false`
   * loosens none of the handling above.
   */
  readonly untrusted: boolean;
}

/** One property of an entity, as its spec has it. */
export interface PropertyDescription {
  readonly name: string;
  readonly meaning: string | null;
  /**
   * - `built-in`: `type` is the format's name for it.
   * - `one-of`: `values` are in the spec's order.
   * - `lifecycle`: the key of one of the entity's lifecycles.
   * - `link`: the key of the entity it links to.
   * - `scalar`, `value-type`: `type` is the reference as written,
   *   such as `scalars.room-code` or
   *   `contact-formats:scalars.email`. The runner isn't given that
   *   file, so it doesn't check that it exists.
   */
  readonly type:
    | {
        readonly kind: 'built-in';
        readonly type:
          | 'short-text'
          | 'long-text'
          | 'whole-number'
          | 'decimal'
          | 'yes-no'
          | 'date'
          | 'date-time';
      }
    | { readonly kind: 'one-of'; readonly values: readonly string[] }
    | { readonly kind: 'lifecycle'; readonly lifecycle: string }
    | { readonly kind: 'link'; readonly entity: string }
    | {
        readonly kind: 'scalar' | 'value-type';
        readonly type: string;
      };
  /**
   * `none` when the spec gives none. A service with a `sensitive` or
   * `secret` property is refused, so those never appear.
   */
  readonly sensitivity: 'none' | 'confidential' | 'personal';
  readonly untrusted: boolean;
}

/** One lifecycle of an entity, as its spec has it. */
export interface LifecycleDescription {
  readonly name: string;
  /** The state a new record is in. */
  readonly starts: string;
  readonly states: readonly {
    readonly name: string;
    readonly meaning: string;
    /** Whether a record never leaves it. */
    readonly final: boolean;
  }[];
  readonly transitions: readonly {
    readonly name: string;
    /** The states a record can leave by it, at least one. */
    readonly from: readonly string[];
    readonly to: string;
    /**
     * For a transition that happens on its own, when, as the spec
     * words it. Otherwise `null`.
     */
    readonly after: string | null;
  }[];
}

/**
 * The app at the token issuer that the page signs in with. It is a
 * public client: it has no secret, and there is nowhere here to give
 * one. The admin pages of several services may share one app. What
 * keeps the services apart is the `audience` each page asks for.
 */
export interface SignInApp {
  /**
   * One of the token check's `trustedIssuers`, written exactly the
   * same, which `signInProblems` checks. The page can sign in only
   * when it is also an Auth0 tenant or its custom domain, written
   * `https://<domain>/`. Nothing here checks that, and in
   * development and test mode it may be a local http issuer.
   */
  readonly issuer: string;
  /** The app's client ID, a non-empty string. */
  readonly clientId: string;
}

/**
 * How the page gets a token, as JSON at `ADMIN_UI_PATHS.signIn`. It
 * is the same for everyone and comes from the settings and the
 * service's scopes, never from the request.
 *
 * With an `app`, the page signs in like this:
 *
 * - It signs in at Auth0's own addresses, on the origin of
 *   `app.issuer`: `/authorize`, `/oauth/token` and, for signing out,
 *   `/oauth/revoke` and `/v2/logout`. It reads no discovery
 *   document.
 * - It uses an authorization code flow with PKCE. The code challenge
 *   method is `S256`. The page sends a fresh `state` each time and
 *   takes a code only with the `state` it sent. It asks for
 *   `audience`, every one of `scopes` and `openid`, always all of
 *   them. The issuer may grant fewer, and what the person may do
 *   then follows from the token they got.
 * - `offline_access`, the last of `scopes`, gets it a refresh token,
 *   which the page keeps in memory only. With it the page renews the
 *   sign-in at `/oauth/token` while it stays open, and never in a
 *   frame or a pop-up. It keeps only the newest refresh token the
 *   issuer gave it, and a renewal the issuer refuses signs the page
 *   out.
 * - `openid` only gets it an ID token, taken from `/oauth/token`.
 *   The page signs in only when that token's `iss` is exactly
 *   `app.issuer`, its `aud` is `app.clientId` and its `nonce` is the
 *   fresh one the page sent. It doesn't check the signature. It
 *   keeps the token in memory and never sends it to the service,
 *   and what a person may do never comes from it.
 * - The one return address is the page's own origin followed by
 *   `ADMIN_UI_PATHS.signInReturn`: exactly that for signing in,
 *   and that with only `?state=` and a value after it for coming
 *   back after signing out. The deployment setup registers that
 *   address for this service and no other, with no wildcard. An app
 *   that several services share has one such address for each.
 * - To sign out, the page asks `/oauth/revoke` to end its refresh
 *   token, sending only that token and the app's client ID, and waits
 *   at most 5 seconds for the answer. It then lets go of all its
 *   tokens, whether or not that worked, and sends the whole tab to
 *   `/v2/logout` with the app's client ID and, as `returnTo`, the
 *   return address with a fresh `state`. It sends no token, no hint
 *   and no `federated` there. Signing out at the issuer counts as
 *   done only when the tab is back with that `state`, which counts
 *   once.
 * - Signing out ends this page's tokens and the person's session at
 *   the issuer, which every admin page that signs in there shares. It
 *   doesn't reach another service's admin page that is already open:
 *   that page keeps its own refresh token until it signs out, is
 *   closed or reloaded, or its renewal is refused.
 * - On return, from signing in or from signing out, the page takes
 *   `code`, `state`, `error` and `error_description` out of the
 *   address before it does anything else. If it then goes back to
 *   where the person was, that is a path under `/admin/` on its own
 *   origin and nothing else.
 */
export interface SignInDetails {
  /**
   * `null` when no sign-in app is set, which happens only in
   * development and test mode.
   */
  readonly app:
    | (SignInApp & {
        readonly audience: string;
        /**
         * The service's read scope, its write scope and its admin
         * scope, then `offline_access`.
         */
        readonly scopes: readonly [
          read: string,
          write: string,
          admin: string,
          offline: 'offline_access',
        ];
      })
    | null;
  /**
   * Whether the page may offer a box to paste a token in. True in
   * development and test mode, and false in production.
   */
  readonly tokenByHand: boolean;
}

/**
 * Tenants' names, by tenant ID: text a person chose, to show to people as
 * plain text and for nothing else. A tenant without a name isn't in it:
 * show its ID instead. Two tenants may have the same name, and a name may
 * look like another tenant's ID. Never decide anything by one.
 */
export type TenantNames = { readonly [tenantId: string]: string | undefined };

/**
 * The JSON body of an answer to a request that came without a caller.
 * It says nothing of the service.
 */
export interface AdminRefusal {
  readonly message: string;
  /**
   * Only when the token is good and a request for the description has
   * to name its tenant: the token check's `tenants`. The person picks
   * one, and the page then names it in jwt-tenant-auth's
   * `TENANT_HEADER` on every request. It may hold just one, which
   * still isn't picked for them.
   */
  readonly tenants?: readonly string[];
  /**
   * Only with `tenants`: the names the token gives for them, as in
   * `AdminDescription`.
   */
  readonly tenantNames?: TenantNames;
}

/**
 * What the page draws: the service as one caller may use it, in one
 * tenant, as JSON at `ADMIN_UI_PATHS.description`. The page takes
 * these types from here, and nothing else of this package runs in a
 * browser.
 *
 * It holds the operations the caller may run. Types, entities,
 * properties, lifecycles and transitions are listed only where a
 * listed operation or a listed label needs them. An operation is
 * left out unless the runner's `execute` would let this caller's
 * scopes and roles run it. Someone who may run nothing
 * gets an empty `operations`, `types` and `entities`. Nothing says
 * that something was left out.
 *
 * It helps the page and guards nothing: the runner checks every call
 * again.
 *
 * **Running an operation.** The page sends a POST to `/graphql` on
 * its own origin, with the token as a bearer token and `tenantId` in
 * jwt-tenant-auth's `TENANT_HEADER`. The body is
 * `application/json`, an object of two members:
 *
 * - `query`: the operation's `document`, unchanged.
 * - `variables`: the arguments, by name.
 *
 * `AdminOperation` says how to read the answer.
 *
 * **Reading a record.** An object in an answer is a record of an
 * entity when its type's `refersTo` is that entity and it has an
 * `id`, which is the record's ID. No other object is a record.
 *
 * A record's state in a lifecycle is in the first field of its type,
 * in the order of `fields`, that isn't a list and where both hold:
 *
 * - The field's `refersTo` is that lifecycle of the record's own
 *   entity, or the property of that entity that holds it.
 * - The field's type is an enum whose `refersTo` is that same
 *   lifecycle.
 *
 * The state is the one that the `refersTo` of the enum value names.
 * The state can't be read when there is no such field, when the
 * answer doesn't hold it, as in a link, when it is null, or when its
 * value refers to no state.
 *
 * Every description, meaning and label text is the author's words,
 * shown as plain text. It holds no record's data. Names in
 * kebab-case are the entity specs' keys, as in the runner's
 * `SpecItem`. All others are the schema's.
 */
export interface AdminDescription {
  /** The service's name, such as `media-wishlist`. */
  readonly name: string;
  /** What the service says it is for, or `null`. */
  readonly description: string | null;
  /**
   * The tenant this describes, the caller's. The page names it on
   * the calls it makes from this description.
   */
  readonly tenantId: string;
  /**
   * Every tenant the token lists, for switching. What another one
   * allows takes another request, which names it.
   */
  readonly tenants: readonly string[];
  /**
   * The names the token gives for tenants in `tenants`, unchanged
   * from the token check. A tenant without one isn't in it, and it
   * is left out when no tenant has one. The page then shows the ID.
   * A name is somebody's text, shown as plain text. It never decides
   * anything, and two tenants may have the same one.
   */
  readonly tenantNames?: TenantNames;
  /** Queries, then mutations, each in schema order. */
  readonly operations: readonly AdminOperation[];
  /**
   * Every type of the schema that a listed operation takes or
   * returns, at any depth, sorted by name. The built-in scalars
   * `ID`, `String`, `Int`, `Float` and `Boolean` aren't listed, and
   * neither is the union of a payload's errors, whose members are.
   */
  readonly types: readonly AdminType[];
  /**
   * In the order the service gives them: each entity that a
   * `refersTo`, an `actsOn` or a `recordIds` here names, and each
   * that a listed entity's label links to.
   */
  readonly entities: readonly AdminEntity[];
}

/** One operation the caller may run. */
export interface AdminOperation {
  /** Its field name on `Query` or `Mutation`. */
  readonly name: string;
  readonly kind: 'query' | 'mutation';
  readonly description: string | null;
  /** As the runner gives it. `null` for a query. */
  readonly effect: 'WRITE' | 'DESTRUCTIVE' | null;
  /**
   * Whether the schema declares that running it again with the same
   * arguments changes nothing more. As the runner gives it: `false`
   * for a query, and a mutation where it is `false` takes
   * `idempotencyKey`.
   */
  readonly idempotent: boolean;
  /**
   * The text of its generated GraphQL document, as the runner gives
   * it, for the page to send.
   */
  readonly document: string;
  /**
   * Each field that `document` gives an alias, which only a declared
   * error or something inside one can have. In the answer the field
   * `field` of an object of the type `type` is under `responseKey`.
   * Every other field is under its own name. Usually empty.
   */
  readonly aliases: readonly {
    readonly type: string;
    readonly field: string;
    readonly responseKey: string;
  }[];
  /**
   * In schema order, then `expectedVersion` if it is an edit, then
   * `idempotencyKey` if it takes one. Each is a variable of the
   * document, of the same name.
   */
  readonly arguments: readonly AdminInputField[];
  /**
   * The name of the argument that takes the version an edit was
   * based on, as the runner gives it, or `null` when the operation
   * isn't an edit.
   *
   * With an `actsOn` it takes that record's `version`, which every
   * object type of an entity that can be edited has as a field. The
   * page sends the one it read together with the values it showed,
   * so that an edit of a record that has changed since is refused
   * with the `graphql` code of the runner's `outdated`. Then nothing
   * was changed. Without an `actsOn`, such as for an edit of several
   * records, the person enters it.
   */
  readonly versionArgument: 'expectedVersion' | null;
  /**
   * The JSON Schema (2020-12) of all its arguments as one object,
   * from graphql-input-json-schema, for checking what a person
   * enters. `Date`, `DateTime`, `Decimal`, `Cursor` and `ID` are
   * strings:
   *
   * - `ID` has the `pattern`
   *   `^[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}$`.
   * - `Date` has the `format` `date`, and `DateTime` `date-time`.
   * - `Decimal` has the `pattern` `^[+-]?[0-9]+(\.[0-9]+)?$`.
   *
   * A scalar the service declares is a string with no rule of its
   * own. The service may still refuse what fits.
   */
  readonly argumentsSchema: { readonly [keyword: string]: unknown };
  /** The type it returns, as the schema writes it: `ItemPage!`. */
  readonly returns: string;
  /**
   * The fields that come back, nested, as the runner gives them. It
   * describes the runner's `result`. The GraphQL answer to
   * `document` has the operation's value in `data`, under the
   * operation's name, and differs from the shape in three ways:
   *
   * - A `link` is an object with only `id`, not a string. In a list
   *   of links, each item is one.
   * - For an operation that returns an entity directly, the value is
   *   null when the record wasn't found, even where the shape says
   *   it is never null. A payload says so in its own errors.
   * - A field in `aliases` is under its `responseKey`.
   *
   * An answer with `errors` in place of `data` is a call that was
   * refused or failed, and has no value to read. Its HTTP status may
   * be other than 200, so the page goes by `extensions.code` of the
   * first of `errors`, one of the `graphql` codes in the runner's
   * `OUTCOME_CODES`. Only the one for `unauthenticated` means that
   * the person has to sign in again. It never lists tenants, as an
   * `AdminRefusal` can.
   */
  readonly responseShape: ResponseShape;
  /**
   * The one existing record it acts on, or `null` when the schema
   * and the entity specs don't say which that is. It is the record
   * whose state matters and whose values its form opens with.
   * `recordIds` says on which records it is offered.
   *
   * Its entity:
   *
   * - For a mutation, the one entity that its `performs`, `changes`
   *   and `removes` name between them. With none or several, or one
   *   that it also `creates`, it is `null`.
   * - For a query, the entity of the object type it returns
   *   directly. Otherwise, such as for a page, it is `null`.
   *
   * The values looked at for its ID are those of type `ID!` among
   * its arguments and, at any depth, the fields of an argument that
   * is an input object, but nothing in a list. A value is marked
   * when it refers to that entity itself, and a bare `id` when it is
   * named `id` and refers to nothing. The ID goes in:
   *
   * - The only marked value, when there is no bare `id`.
   * - The only marked value named `id`, when several are marked and
   *   there is no bare `id`.
   * - The only bare `id`, when none is marked.
   *
   * In any other case, such as a merge of the records `from` and
   * `to`, `actsOn` is `null`. An author whose operation has a bare
   * `id` beside a marked value gives `id` the same `path`, and it is
   * then the record acted on.
   *
   * Taking `id` for the record's own ID is a guess. Where it is
   * another entity's ID, the service's author gives the argument or
   * field a `@spec` `path` to that entity. With any `path` to
   * something else than the record's entity, the guess isn't made.
   */
  readonly actsOn: {
    readonly entity: string;
    /**
     * Where the ID goes: an argument's name, then the name of each
     * field below it, such as `['id']` or `['input', 'id']`.
     */
    readonly idPath: readonly [string, ...string[]];
    /**
     * The states a record has to be in, for each of the entity's
     * lifecycles the operation runs a transition of: each state one
     * of those transitions leaves from, in the lifecycle's order.
     * With the record in this place, the operation is offered only
     * when the record is in one of `states` in every lifecycle
     * listed. It isn't offered on one whose state in any of them
     * can't be read. Where the page would otherwise offer it, it
     * then says that the record's state is unknown and names the
     * operation held back, which the person can still run from its
     * own form. Empty when no state matters.
     *
     * For an idempotent operation that also `creates` a record, the
     * state each of those transitions leads to is in `states` too.
     * There the transition isn't needed any more, and the operation
     * can still do the rest of its work.
     */
    readonly allowedIn: readonly {
      readonly lifecycle: string;
      readonly states: readonly string[];
    }[];
  } | null;
  /**
   * Each value among its arguments that takes the ID of a record of
   * a known entity. In schema order, a field in its input object's
   * place. Empty when there is none. It serves two things:
   *
   * - **Picking.** In the operation's form, a person picks the
   *   record by its label.
   * - **Offering.** On a record of the entity, the operation is
   *   offered once for each entry that isn't `inList`, with the
   *   record's ID in that place. One that merges two items is
   *   offered twice on an item: as `from` and as `to`. Where it is
   *   offered more than once, the page names the place each time.
   *   `allowedIn` holds back only the one in the place that `actsOn`
   *   gives. When `actsOn` is `null`, nothing says whose state
   *   matters, so none is held back and the service refuses a record
   *   in the wrong state.
   *
   * The values looked at are the arguments and, at any depth, the
   * fields of input objects, those in lists included. One counts
   * when its type is `ID` or a list of `ID`, null allowed or not,
   * and the first of these that applies gives its entity:
   *
   * - It is where `actsOn` puts the ID, or a bare `id` of an
   *   operation that has the one entity `actsOn` looks for: that
   *   entity.
   * - It refers to an entity: that entity.
   * - It refers to a property that is a link: the entity linked to.
   *
   * An `ID` that none applies to isn't listed, and nothing says so.
   * The person types it, and the operation isn't offered for it. The
   * service's author gives such an argument or field a `@spec`
   * `path` to the entity, or to the link it is the new value of, to
   * have it picked and offered.
   */
  readonly recordIds: readonly {
    readonly entity: string;
    /**
     * An argument's name, then the name of each field below it, as
     * in `actsOn`. A list on the way adds nothing to it: each of the
     * list's items has the value, or is one.
     */
    readonly path: readonly [string, ...string[]];
    /** Whether it is a list, or anything on the way to it is. */
    readonly inList: boolean;
  }[];
}

/** An argument, or a field of an input object. */
export interface AdminInputField {
  readonly name: string;
  /** As the schema writes it, such as `[ItemKind!]!`. */
  readonly type: string;
  readonly description: string | null;
  /**
   * Its default, in the form it is sent in. Absent when it has none,
   * so that `null` is a default of null.
   */
  readonly default?: JsonValue;
  readonly refersTo: SpecItem | null;
}

/** A field that comes back. */
export interface AdminOutputField {
  readonly name: string;
  /** As the schema writes it, such as `String!`. */
  readonly type: string;
  readonly description: string | null;
  readonly refersTo: SpecItem | null;
}

/**
 * One type of the schema. `refersTo` is as in the runner's
 * `TypeDescription`, and `null` for a type the framework declares.
 * An object's `fields` are the ones a listed operation returns, in
 * schema order. For a type reached only as a link that is just `id`.
 * An input's `fields` and an enum's `values` are all there, in
 * schema order.
 */
export type AdminType = {
  readonly name: string;
  readonly description: string | null;
} & (
  | {
      readonly kind: 'object';
      readonly refersTo: SpecItem | null;
      readonly fields: readonly AdminOutputField[];
    }
  | {
      readonly kind: 'input';
      readonly refersTo: SpecItem | null;
      readonly fields: readonly AdminInputField[];
    }
  | {
      readonly kind: 'enum';
      readonly refersTo: SpecItem | null;
      readonly values: readonly {
        readonly name: string;
        readonly description: string | null;
        readonly refersTo: SpecItem | null;
      }[];
    }
  | { readonly kind: 'scalar' }
);

/** One entity, as far as the listed operations and labels need it. */
export interface AdminEntity {
  readonly name: string;
  readonly description: string;
  /**
   * How a person recognises a record, unchanged from the runner and
   * not filled in. Whoever fills it follows what the runner's
   * `EntityLabel` says about a filled label. Its `sensitivity` and
   * `untrusted` count the labels it links to.
   */
  readonly label: EntityLabel;
  /**
   * In the spec's order: each property that a `refersTo` here names,
   * itself or one of its values, that holds a listed lifecycle, or
   * that a listed label uses. A link's entity may not be among
   * `entities`. Then nothing but its key is given, and its records
   * are shown by ID.
   */
  readonly properties: readonly PropertyDescription[];
  /**
   * In the spec's order: each lifecycle that a `refersTo` here
   * names, itself or something in it, that an `allowedIn` names, or
   * that a listed property holds. Its states are all there. Its
   * `transitions` are only those that a listed operation performs or
   * that a `refersTo` here names, in the spec's order, and may be
   * empty. One that happens on its own is left out unless a
   * `refersTo` here names it. Nothing says that one was left out.
   */
  readonly lifecycles: readonly LifecycleDescription[];
  /**
   * The listed query that finds one record by its ID, for the label
   * of a record that is only linked to. `null` when there is none.
   * That doesn't say whether the service has one the caller may not
   * run.
   *
   * It is the first query in schema order whose `actsOn` is this
   * entity, that needs no value but the ID, and that returns `id`
   * and a field for every property in the label.
   *
   * Such a query can still return another record than the one asked
   * for, such as an item's parent. So the page uses an answer only
   * when its `id` is the ID it asked for, whatever the case of the
   * letters, and otherwise shows the ID. An author with such a query
   * puts the one that finds the record itself before it in the
   * schema.
   */
  readonly findById: {
    /** The query's name. */
    readonly operation: string;
    /** As its `actsOn` has it. */
    readonly idPath: readonly [string, ...string[]];
  } | null;
  /**
   * The listed query that lists this entity's records, for picking
   * one by its label. `null` when there is none, and the person
   * types the ID. That doesn't say whether the service has one the
   * caller may not run.
   *
   * All of these hold for it:
   *
   * - It returns an object with `items`, a list of an object type
   *   whose `refersTo` is this entity, and `next`, a `Cursor`.
   * - That object type has `id` and a field for every property in
   *   the label.
   * - It takes `first`, an `Int`, and `after`, a `Cursor`.
   *
   * The page sets `first` and `after` itself, so they don't count
   * as values below. With several such queries, it is the first in
   * schema order that needs no value, each argument being nullable
   * or having a default. If all need one, it is the first in schema
   * order.
   *
   * The page asks the person for each value it needs before it lists
   * anything, such as the room whose bookings to list. It offers
   * every other argument beside the list, such as a name to search
   * for, so that the person can narrow the list down to the record
   * they want. One with a default opens showing it. One left empty
   * isn't sent, and a `Boolean` that can be null can be left empty.
   * With none to offer, the person pages through the list.
   *
   * These values are entered as in the query's own form. One that
   * takes a record's ID is picked in the same way, but where that
   * would need a query the page is already picking from, the person
   * types the ID. A `next` that isn't null, sent as `after` with the
   * same values, gets the records that follow. When the person
   * submits changed values, the page lists from the start again,
   * without `after`.
   *
   * Such a query can leave records out, such as the closed ones, so
   * one that isn't in it may still exist, and the person can always
   * type an ID instead. An author with such a query puts the one
   * that lists them all before it in the schema.
   */
  readonly listRecords: {
    /** The query's name. */
    readonly operation: string;
  } | null;
}
