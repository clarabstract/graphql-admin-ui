import { memo, useMemo } from 'react';
import { memberShape } from '../../calls/call-operation.ts';
import { isJsonObject, member, type JsonObject } from '../../calls/json.ts';
import type { LabelReader } from '../../records/labels.ts';
import type { ShownQuery } from '../../records/offers.ts';
import { recordOf, recordsIn } from '../../records/records-in-answer.ts';
import type { AdminDescription, AdminOperation, JsonValue, ObjectShape, ResponseShape } from '../../service/description.ts';
import { RecordName } from '../record/record-name.tsx';
import { RecordOffers, type ActOnRecord } from '../record/record-offers.tsx';
import {
  canBeTable,
  errorPath,
  fieldPath,
  itemPath,
  rootPath,
  type ListPath,
  type ListView,
  type ListViews,
} from './list-path.ts';
import { holdsRecord, shapeFields, type ShapeField } from './shape-fields.ts';
import { StoredText } from './stored-text.tsx';
import { typeWords } from './type-words.ts';
import { browserTimeZone, Nothing, ValueText } from './value-text.tsx';

export interface ReturnedFieldsProps {
  readonly operation: AdminOperation;
  readonly description: AdminDescription;
  /**
   * The operation's value as `answerValue` gives it. Without one, only the
   * fields that would come back show.
   */
  readonly answer?: JsonValue | undefined;
  readonly labels: LabelReader;
  /** A new object whenever a view has changed, and the same one otherwise. */
  readonly listViews: ListViews;
  /** The same function from one render to the next, or a large answer is drawn again. */
  readonly onAct: ActOnRecord;
  readonly shown: ShownQuery | null;
  /** The level of the heading that names an outermost record. Default: 3. */
  readonly headingLevel?: number;
  /** Default: the browser's. */
  readonly timeZone?: string | undefined;
  readonly locale?: string | undefined;
}

type ListShape = Extract<ResponseShape, { kind: 'list' }>;
type ErrorsShape = Extract<ResponseShape, { kind: 'errors' }>;
type LinkShape = Extract<ResponseShape, { kind: 'link' }>;

/** What every part of one answer is drawn with. */
interface Drawing extends Pick<ReturnedFieldsProps, 'description' | 'labels' | 'listViews' | 'onAct' | 'shown' | 'locale'> {
  readonly timeZone: string;
}

/** Where a value is. */
interface At {
  readonly drawing: Drawing;
  readonly path: ListPath;
  /** The field's name, or the operation's, for what a list is called aloud. */
  readonly name: string;
  readonly level: number;
  /** In an item of a list, where a field's type and description would be said again and again. */
  readonly repeated: boolean;
  /** In a table's cell, where long text would make its row too tall. */
  readonly inCell: boolean;
}

/** The fields an operation returns, nested as the schema has them, with the answer's values in them. */
export const ReturnedFields = memo(function ReturnedFields(props: ReturnedFieldsProps) {
  const { operation, description, answer, labels, listViews, onAct, shown, headingLevel = 3, locale } = props;
  const timeZone = props.timeZone ?? browserTimeZone();
  // Before any label is asked for, so that a record that is here in full
  // isn't looked up for a link to it. Doing it twice changes nothing.
  labels.hold(recordsIn(description, operation.responseShape, answer));
  const drawing = useMemo<Drawing>(
    () => ({ description, labels, listViews, onAct, shown, timeZone, locale }),
    [description, labels, listViews, onAct, shown, timeZone, locale],
  );
  const at: At = { drawing, path: rootPath(operation), name: operation.name, level: headingLevel, repeated: false, inCell: false };
  return (
    <div className="returned-fields">
      <p className="answer-type">{typeWords(operation.returns)}</p>
      {answer === undefined ? (
        <Structure at={at} shape={operation.responseShape} />
      ) : (
        <Value at={at} shape={operation.responseShape} value={answer} />
      )}
    </div>
  );
});

/** What is inside a type, or nothing for one without fields. */
function Structure({ at, shape }: { readonly at: At; readonly shape: ResponseShape }) {
  switch (shape.kind) {
    case 'scalar':
    case 'enum':
      return null;
    case 'list':
      return <Structure at={at} shape={shape.item} />;
    case 'link':
    case 'object':
      return (
        <dl className="answer-fields">
          {shapeFields(at.drawing.description, shape).map((field) => (
            <div key={field.name} className="answer-field answer-field-nested">
              <FieldName field={field} repeated={false} />
              <dd>
                <Structure at={at} shape={field.shape} />
              </dd>
            </div>
          ))}
        </dl>
      );
    case 'errors':
      return (
        <ul className="answer-errors">
          {shape.members.map((error) => (
            <li key={error.type}>
              <code className="answer-error-type">{error.type}</code>
              <Structure at={at} shape={{ nullable: false, ...error }} />
            </li>
          ))}
        </ul>
      );
  }
}

interface ValueProps<Shape extends ResponseShape = ResponseShape> {
  readonly at: At;
  readonly shape: Shape;
  readonly value: JsonValue;
}

function Value({ at, shape, value }: ValueProps) {
  if (value === null) return <Nothing words="no value" />;
  if ((shape.kind === 'list' || shape.kind === 'errors') && Array.isArray(value)) {
    const items = value as readonly JsonValue[];
    if (items.length === 0) return <Nothing words="none" />;
    return shape.kind === 'list' ? (
      <ListValue at={at} shape={shape} items={items} />
    ) : (
      <DeclaredErrors at={at} shape={shape} items={items} />
    );
  }
  if (isJsonObject(value)) {
    if (shape.kind === 'link') return <LinkValue at={at} shape={shape} value={value} />;
    if (shape.kind === 'object') return <ObjectValue at={at} shape={shape} value={value} />;
  }
  const { description, timeZone, locale } = at.drawing;
  const typeName = 'type' in shape ? shape.type : '';
  return <ValueText value={value} typeName={typeName} description={description} timeZone={timeZone} locale={locale} clampAs={at.inCell ? at.name : undefined} />;
}

/** Whether a field's value goes below its name rather than beside it. */
function goesBelow(shape: ResponseShape, value: JsonValue): boolean {
  if (value === null) return false;
  if (shape.kind === 'object') return true;
  if (shape.kind !== 'list' && shape.kind !== 'errors') return false;
  return Array.isArray(value) && value.length > 0 && !(shape.kind === 'list' && isPlain(shape.item));
}

const isPlain = (shape: ResponseShape) => shape.kind === 'scalar' || shape.kind === 'enum';

function FieldName({ field, repeated }: { readonly field: ShapeField; readonly repeated: boolean }) {
  return (
    <dt>
      <code className="answer-name">{field.name}</code>
      {!repeated && field.type !== null && <span className="answer-type"> {typeWords(field.type)}</span>}
      {!repeated && field.description !== null && (
        <span className="answer-description">
          {' '}
          <StoredText text={field.description} />
        </span>
      )}
    </dt>
  );
}

function Fields({ at, shape, value, without }: ValueProps & { readonly shape: ObjectShape; readonly value: JsonObject; readonly without?: string }) {
  const fields = shapeFields(at.drawing.description, shape).filter(({ name }) => name !== without);
  if (fields.length === 0) return null;
  return (
    <dl className="answer-fields">
      {fields.map((field) => {
        const inside = member(value, field.name) ?? null;
        return (
          <div key={field.name} className={goesBelow(field.shape, inside) ? 'answer-field answer-field-nested' : 'answer-field'}>
            <FieldName field={field} repeated={at.repeated} />
            <dd>
              <Value at={{ ...at, path: fieldPath(at.path, field.name), name: field.name }} shape={field.shape} value={inside} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** An object's fields, below its name and offers when it is a record. */
function ObjectValue({ at, shape, value, number }: ValueProps & { readonly shape: ObjectShape; readonly value: JsonObject; readonly number?: number }) {
  const { description, labels, shown, onAct } = at.drawing;
  const record = recordOf(description, shape.type, value);
  const Heading = `h${Math.min(at.level, 6)}` as 'h3';
  return (
    <>
      {record ? (
        <div className="record-head">
          <Heading>
            {number !== undefined && <ItemNumber number={number} />}
            <RecordName entity={record.entity} id={record.id} labels={labels} holding={record} />
          </Heading>
          <RecordOffers description={description} record={record} shown={shown} onAct={onAct} asMenu={at.repeated} />
        </div>
      ) : (
        number !== undefined && <ItemNumber number={number} />
      )}
      <Fields at={record ? { ...at, level: at.level + 1 } : at} shape={shape} value={value} />
    </>
  );
}

function ItemNumber({ number }: { readonly number: number }) {
  return <span className="answer-item-number">{number} </span>;
}

/** Another record, of which only the ID comes back. */
function LinkValue({ at, shape, value }: ValueProps & { readonly shape: LinkShape; readonly value: JsonObject }) {
  const { description, labels, shown, onAct } = at.drawing;
  const record = recordOf(description, shape.type, value);
  return (
    <div className="record-link">
      <dl>
        <dt>
          <code className="answer-name">id</code>
        </dt>
        <dd>
          {record ? (
            <RecordName entity={record.entity} id={record.id} labels={labels} holding={record} />
          ) : (
            <ValueText value={member(value, 'id')} typeName="ID" description={description} />
          )}
        </dd>
      </dl>
      {record && <RecordOffers description={description} record={record} shown={shown} onAct={onAct} asMenu />}
    </div>
  );
}

interface ListProps<Shape extends ResponseShape> {
  readonly at: At;
  readonly shape: Shape;
  /** At least one. */
  readonly items: readonly JsonValue[];
}

function ListValue({ at, shape, items }: ListProps<ListShape>) {
  const { listViews } = at.drawing;
  const { item } = shape;
  if (isPlain(item)) {
    return (
      <ul className="answer-values">
        {items.map((value, index) => (
          <li key={index}>
            <Value at={at} shape={item} value={value} />
          </li>
        ))}
      </ul>
    );
  }
  const view = canBeTable(shape) ? listViews.viewOf(at.path) : 'blocks';
  return (
    <div className="answer-list">
      <div className="answer-list-bar">
        <span>{items.length === 1 ? '1 item' : `${items.length} items`}</span>
        {canBeTable(shape) && <ViewSwitch name={at.name} view={view} onChoose={(chosen) => listViews.choose(at.path, chosen)} />}
      </div>
      {view === 'table' && (item.kind === 'object' || item.kind === 'link') ? (
        <TableOfItems at={at} item={item} items={items} />
      ) : (
        <ol className="answer-items">
          {items.map((value, index) => (
            <BlockItem key={index} {...at} path={itemPath(at.path)} shape={item} value={value} number={index + 1} />
          ))}
        </ol>
      )}
    </div>
  );
}

const VIEWS: readonly (readonly [ListView, string])[] = [
  ['blocks', 'Blocks'],
  ['table', 'Table'],
];

function ViewSwitch({ name, view, onChoose }: { readonly name: string; readonly view: ListView; readonly onChoose: (view: ListView) => void }) {
  return (
    <span className="answer-view-switch" role="group" aria-label={`Show ${name} as`}>
      {VIEWS.map(([one, words]) => (
        <button key={one} type="button" aria-pressed={one === view} onClick={() => onChoose(one)}>
          {words}
        </button>
      ))}
    </span>
  );
}

/** `At` in separate props, so that an item that hasn't changed isn't drawn again when more are added. */
interface ItemProps extends Omit<At, 'repeated'> {
  readonly shape: ResponseShape;
  readonly value: JsonValue;
}

const BlockItem = memo(function BlockItem({ shape, value, number, ...place }: ItemProps & { readonly number: number }) {
  const at: At = { drawing: place.drawing, path: place.path, name: place.name, level: place.level, repeated: true, inCell: place.inCell };
  return (
    <li>
      {shape.kind === 'object' && isJsonObject(value) ? (
        <ObjectValue at={at} shape={shape} value={value} number={number} />
      ) : (
        <>
          <ItemNumber number={number} />
          <Value at={at} shape={shape} value={value} />
        </>
      )}
    </li>
  );
});

type RowShape = Extract<ResponseShape, { kind: 'object' | 'link' }>;

function TableOfItems({ at, item, items }: { readonly at: At; readonly item: RowShape; readonly items: readonly JsonValue[] }) {
  const { description } = at.drawing;
  return (
    // It scrolls sideways, so the keyboard has to be able to reach it.
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- a box that scrolls needs the focus
    <div className="answer-table-box" role="group" aria-label={`${at.name}, as a table`} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {holdsRecord(description, item) && <th scope="col" className="answer-record-column">Record</th>}
            {shapeFields(description, item).map((field) => (
              <th key={field.name} scope="col">
                <code className="answer-name">{field.name}</code>
                {field.type !== null && <span className="answer-type"> {typeWords(field.type)}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((value, index) => (
            <TableRow key={index} {...at} path={itemPath(at.path)} shape={item} value={value} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const TableRow = memo(function TableRow({ shape, value, ...place }: ItemProps & { readonly shape: RowShape }) {
  const { drawing, path, name, level } = place;
  const { description, labels, shown, onAct } = drawing;
  const at = { drawing, repeated: true, inCell: true };
  const fields = shapeFields(description, shape);
  const hasRecords = holdsRecord(description, shape);
  if (!isJsonObject(value)) {
    return (
      <tr>
        <td colSpan={fields.length + (hasRecords ? 1 : 0)}>
          <Value at={{ ...at, path, name, level }} shape={shape} value={value} />
        </td>
      </tr>
    );
  }
  const record = recordOf(description, shape.type, value);
  return (
    <tr>
      {hasRecords && (
        <th scope="row">
          {record ? (
            <div className="record-cell">
              <RecordName entity={record.entity} id={record.id} labels={labels} holding={record} />
              <RecordOffers description={description} record={record} shown={shown} onAct={onAct} asMenu />
            </div>
          ) : (
            <Nothing words="no value" />
          )}
        </th>
      )}
      {fields.map((field) => (
        <td key={field.name}>
          <Value
            at={{ ...at, path: fieldPath(path, field.name), name: field.name, level: record ? level + 1 : level }}
            shape={field.shape}
            value={member(value, field.name) ?? null}
          />
        </td>
      ))}
    </tr>
  );
});

/** Always as blocks, however lists are shown. */
function DeclaredErrors({ at, shape, items }: ListProps<ErrorsShape>) {
  return (
    <ul className="answer-errors answer-errors-given">
      {items.map((value, index) => {
        const error = memberShape(shape, value);
        const typeName = error?.type ?? member(value, '__typename');
        const message = member(value, 'message');
        const said = typeof message === 'string' && message !== '';
        return (
          <li key={index}>
            {typeof typeName === 'string' && (
              <code className="answer-error-type">
                <StoredText text={typeName} />
              </code>
            )}{' '}
            {said && <StoredText text={message} />}
            {error && isJsonObject(value) && (
              <Fields
                at={{ ...at, path: errorPath(at.path, error.type), repeated: true }}
                shape={{ nullable: false, ...error }}
                value={value}
                {...(said ? { without: 'message' } : {})}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
