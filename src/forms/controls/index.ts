/*
 * The form of an operation. Classes for the stylesheet:
 *
 * operation-form, form-problems
 * field, with field-<kind> (number, date, date-time, boolean, enum, id,
 *   text, long-text, object, list), field-is-<state> (left-out, null,
 *   blank, value) and field-invalid
 * field-heading, field-name, field-type, field-need, field-description,
 *   field-default, field-state, field-note, field-problem, field-empty
 * field-sending, folded-fields, folded-field
 * text-control, text-control-long
 * number-control, number-input, number-step
 * id-control, id-input, id-label
 * enum-control, enum-select, enum-description
 * boolean-control, boolean-choice, boolean-clear
 * date-control, date-input, calendar, calendar-button, calendar-popover
 *   (and react-day-picker's own, rdp-*)
 * date-time-control, date-part, time-part, time-input, date-time-offset,
 *   date-time-skipped, date-time-twice, date-time-choice
 * object-control, object-one-of
 * list-control, list-items, list-item, list-item-actions, list-move,
 *   list-remove, list-add
 */
import './controls.css';

export { OperationFormFields, type OperationFormFieldsProps } from './operation-form-fields.tsx';
