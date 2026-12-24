import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { GripVertical } from 'lucide-react';
import type { ReactNode } from 'react';

interface ReorderableListProps {
  readonly keys: readonly string[];
  /** What the list is of, for those who hear the page. */
  readonly name: string;
  readonly disabled: boolean;
  readonly onMove: (key: string, to: number) => void;
  readonly children: ReactNode;
}

/**
 * Items that are dragged into another order by their handles, or moved from
 * the keyboard: Space on a handle, the arrows, and Space again.
 * dnd-kit's older packages, because the page's policy blocks the style
 * element that its newer ones add.
 */
export function ReorderableList({ keys, name, disabled, onMove, children }: ReorderableListProps) {
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const nth = (key: string | number) => keys.indexOf(String(key)) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up item ${nth(active.id)} of ${keys.length} in ${name}.`,
    onDragOver: ({ over }) => (over ? `Now at place ${nth(over.id)} of ${keys.length}.` : undefined),
    onDragEnd: ({ over }) => (over ? `Put at place ${nth(over.id)} of ${keys.length}.` : 'Put back.'),
    onDragCancel: () => 'Put back.',
  };
  const drop = ({ active, over }: DragEndEvent) => {
    if (over && over.id !== active.id) onMove(String(active.id), keys.indexOf(String(over.id)));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={drop}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: 'Press Space to pick the item up, the arrow keys to move it, Space to put it down, and Escape to put it back.' },
      }}
    >
      <SortableContext items={[...keys]} strategy={verticalListSortingStrategy} disabled={disabled}>
        <ol className="list-items">{children}</ol>
      </SortableContext>
    </DndContext>
  );
}

interface ReorderableItemProps {
  readonly itemKey: string;
  /** Such as `Move item 2 of tags`. */
  readonly handleLabel: string;
  readonly disabled: boolean;
  readonly children: ReactNode;
}

export function ReorderableItem({ itemKey, handleLabel, disabled, children }: ReorderableItemProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: itemKey });
  return (
    <li
      ref={setNodeRef}
      className={isDragging ? 'list-item is-dragged' : 'list-item'}
      // Moved and not scaled: items differ in height.
      style={{ transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined, transition }}
    >
      <button ref={setActivatorNodeRef} type="button" className="list-handle" {...attributes} {...listeners} aria-label={handleLabel} title="Drag to reorder" disabled={disabled}>
        <GripVertical className="icon" aria-hidden="true" />
      </button>
      {children}
    </li>
  );
}
