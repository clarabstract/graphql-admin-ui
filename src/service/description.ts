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
 * One piece of a label. A `property` is a key of the entity's
 * properties. `link` is the key of the entity it links to, or `null`
 * when it isn't a link.
 */
export type LabelPart =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'property';
      readonly property: string;
      readonly link: string | null;
    };

/**
 * How a person recognises one of an entity's records, as its spec
 * says. The runner neither looks up the values nor fills them in.
 * Whoever does follows the format, which says how a link, an empty
 * property and white space read:
 * https://github.com/clarabstract/spec-component/blob/v0.5/references/entity-spec-format.md#label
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
 * one.
 */
export interface SignInApp {
  /**
   * One of the token check's `trustedIssuers`, written exactly the
   * same.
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
 * - It reads `<issuer>.well-known/openid-configuration`, the issuer
 *   given a final `/` if it has none. It signs in only when that
 *   document's `issuer` is exactly `app.issuer` and its
 *   `authorization_endpoint` and `token_endpoint` are on the
 *   issuer's origin. An issuer that keeps either elsewhere can't be
 *   used.
 * - It uses an authorization code flow with PKCE. The code challenge
 *   method is `S256`. The page sends a fresh `state` each time and
 *   takes a code only with the `state` it sent. It asks for
 *   `audience` and every one of `scopes`, and for no refresh token.
 * - The one return address is the page's own origin followed by
 *   `ADMIN_UI_PATHS.signInReturn`, exactly, for signing in and for
 *   coming back after signing out. The deployment setup registers
 *   that address and no other, with no wildcard.
 * - On return the page takes `code` and `state` out of the address
 *   before it does anything else. If it then goes back to where the
 *   person was, that is a path under `/admin/` on its own origin and
 *   nothing else.
 */
export interface SignInDetails {
  /**
   * `null` when no sign-in app is set, which happens only in
   * development and test mode.
   */
  readonly app:
    | (SignInApp & {
        readonly audience: string;
        /** The service's read scope, its write scope, then its admin scope. */
        readonly scopes: readonly [string, string, string];
      })
    | null;
  /**
   * Whether the page may offer a box to paste a token in. True in
   * development and test mode, and false in production.
   */
  readonly tokenByHand: boolean;
}

/**
 * The JSON body of an answer to a request the token check gave no
 * caller for. It says nothing of the service.
 */
export interface AdminRefusal {
  readonly message: string;
  /**
   * Only when the token is good and the request has to name its
   * tenant: the token check's `tenants`. The person picks one, and
   * the page then names it in jwt-tenant-auth's `TENANT_HEADER` on
   * every request. It may hold just one, which still isn't picked
   * for them.
   */
  readonly tenants?: readonly string[];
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
 * left out unless the caller's scopes have its scope and the
 * caller's roles have one of its roles. Someone who may run nothing
 * gets an empty `operations`, `types` and `entities`. Nothing says
 * that something was left out.
 *
 * It helps the page and guards nothing: the runner checks every call
 * again.
 *
 * **Running an operation.** The page sends a POST to `/graphql` on
 * its own origin, with the token as a bearer token and `tenantId` in
 * jwt-tenant-auth's `TENANT_HEADER`. The body is
 * `application/json`, an object of two members, and never holds a
 * `query`:
 *
 * - `variables`: the arguments, by name.
 * - `extensions`: `{ "persistedQuery": { "version": 1,
 *   "sha256Hash": "<documentId>" } }`. The ID goes there as it is.
 *   It isn't a hash.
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
   * `refersTo` or an `actsOn` here names, and each that a listed
   * entity's label links to.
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
  /** The ID its document is registered under. Take it as it is. */
  readonly documentId: string;
  /**
   * That document's text, for the page's own cache. The page sends
   * only the ID.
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
   * In schema order, then `idempotencyKey` if it takes one. Each is
   * a variable of the document, of the same name.
   */
  readonly arguments: readonly AdminInputField[];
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
   * The existing record it acts on, or `null` when the schema and
   * the entity specs don't say. Then it is offered on no record, and
   * the person types any ID it takes.
   *
   * Its entity:
   *
   * - For a mutation, the one entity that its `performs`, `changes`
   *   and `removes` name between them. With none or several, or one
   *   that it also `creates`, it is `null`.
   * - For a query, the entity of the object type it returns
   *   directly. Otherwise, such as for a page, it is `null`.
   *
   * The record's ID goes in the one value among its arguments of
   * type `ID!` that refers to that entity itself. If none does, it
   * goes in the one of type `ID!` that is named `id` and refers to
   * nothing. The values looked at are the arguments and, at any
   * depth, the fields of an argument that is an input object, but
   * nothing in a list. When there isn't exactly one, `actsOn` is
   * `null`.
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
     * The operation is offered on a record that is in one of
     * `states` in every lifecycle listed. It isn't offered on one
     * whose state in any of them can't be read. Where the page would
     * otherwise offer it, it then says that the record's state is
     * unknown and names the operation held back, which the person
     * can still run from its own form. Empty when no state matters.
     */
    readonly allowedIn: readonly {
      readonly lifecycle: string;
      readonly states: readonly string[];
    }[];
  } | null;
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
}
