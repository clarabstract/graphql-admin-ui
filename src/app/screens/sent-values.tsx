import { isJsonObject, type JsonObject } from '../../calls/json.ts';
import { entityOfId, samePath } from '../../forms/control-kind.ts';
import type { FormContext, FormPath } from '../../forms/form-state.ts';
import { argumentPlaces, fieldPlaces, inputTypeOf, itemPlace, type Place } from '../../forms/places.ts';
import type { LabelReader } from '../../records/labels.ts';
import type { RecordRef } from '../../records/records-in-answer.ts';
import type { JsonValue } from '../../service/description.ts';
import { ValueText } from '../answer/index.ts';
import { Nothing } from '../answer/value-text.tsx';
import { RecordName } from '../record/index.ts';

/** Every record that an ID among the values names, the one acted on first. */
export function recordsNamed(context: FormContext, variables: JsonObject): { readonly actsOn: RecordRef | null; readonly others: readonly RecordRef[] } {
  let actsOn: RecordRef | null = null;
  const others: RecordRef[] = [];
  const walk = (place: Place, value: JsonValue, path: FormPath): void => {
    if (value === null) return;
    if (Array.isArray(value)) {
      value.forEach((item: JsonValue, index) => walk(itemPlace(place), item, [...path, String(index)]));
    } else if (isJsonObject(value)) {
      for (const field of fieldPlaces(context, place)) {
        const inside = value[field.name];
        if (inside !== undefined) walk(field, inside, [...path, field.name]);
      }
    } else if (typeof value === 'string') {
      const record = recordAt(context, place, path, value);
      if (record && isActedOn(context, path)) actsOn = record;
      else if (record) others.push(record);
    }
  };
  for (const place of argumentPlaces(context)) {
    const value = variables[place.name];
    if (value !== undefined) walk(place, value, [place.name]);
  }
  return { actsOn, others };
}

function isActedOn({ operation }: FormContext, path: FormPath): boolean {
  return operation.actsOn !== null && samePath(operation.actsOn.idPath, path);
}

function recordAt(context: FormContext, place: Place, path: FormPath, id: string): RecordRef | null {
  if (place.type.kind !== 'named' || place.type.name !== 'ID') return null;
  const entity = entityOfId(context, path);
  return entity === null ? null : { entity, id };
}

interface SentValuesProps {
  readonly context: FormContext;
  readonly variables: JsonObject;
  readonly labels: LabelReader;
}

/**
 * The values that will be sent, but for the ID of the record acted on.
 * @spec(ui.screens.confirm.shows.values)
 */
export function SentValues({ context, variables, labels }: SentValuesProps) {
  return <Members context={context} labels={labels} places={argumentPlaces(context)} values={variables} path={[]} />;
}

interface MembersProps extends Omit<SentValuesProps, 'variables'> {
  readonly places: readonly Place[];
  readonly values: JsonObject;
  readonly path: FormPath;
}

function Members({ context, labels, places, values, path }: MembersProps) {
  const sent = places.filter(({ name }) => values[name] !== undefined && !isActedOn(context, [...path, name]));
  if (sent.length === 0) return <Nothing words="none" />;
  return (
    <dl className="sent-values">
      {sent.map((place) => (
        <div key={place.name}>
          <dt>
            <code>{place.name}</code>
          </dt>
          <dd>
            <SentValue context={context} labels={labels} place={place} value={values[place.name]!} path={[...path, place.name]} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface SentValueProps extends Omit<SentValuesProps, 'variables'> {
  readonly place: Place;
  readonly value: JsonValue;
  readonly path: FormPath;
}

function SentValue({ context, labels, place, value, path }: SentValueProps) {
  if (Array.isArray(value) && value.length > 0) {
    return (
      <ol>
        {value.map((item: JsonValue, index) => (
          <li key={index}>
            <SentValue context={context} labels={labels} place={itemPlace(place)} value={item} path={[...path, String(index)]} />
          </li>
        ))}
      </ol>
    );
  }
  if (isJsonObject(value) && inputTypeOf(context, place)) {
    return <Members context={context} labels={labels} places={fieldPlaces(context, place)} values={value} path={path} />;
  }
  const record = typeof value === 'string' ? recordAt(context, place, path, value) : null;
  if (record) return <RecordName entity={record.entity} id={record.id} labels={labels} />;
  const typeName = place.type.kind === 'named' ? place.type.name : '';
  return <ValueText value={value} typeName={typeName} description={context.description} />;
}
