import { useState } from 'react';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ds/components/InputGroup';
import { IconPlusMedium } from '@/ds/icons/central/IconPlusMedium';

/** A one-line field that adds a task a person wrote. */
export function AddTask({ onAddTask }: { onAddTask: (text: string) => void }) {
  const [text, setText] = useState('');

  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        if (!text.trim()) return;
        onAddTask(text.trim());
        setText('');
      }}
    >
      <InputGroup>
        <InputGroupAddon>
          <IconPlusMedium />
        </InputGroupAddon>
        <InputGroupInput
          aria-label="Add a task"
          placeholder="Add a task"
          value={text}
          onChange={event => setText(event.target.value)}
        />
      </InputGroup>
    </form>
  );
}
