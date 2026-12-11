import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { TextField, Label, Input, FieldError, Description, Button, TagGroup, Tag } from '@heroui/react';
import { z } from 'zod';

// One less than the maximum number of players, because the organizer takes one spot
export const MAX_INVITED_EMAILS = 31;

const emailSchema = z.email();

// Keys that confirm the typed address, in addition to the "Pridať" button
const SEPARATOR_KEYS = ['Enter', ',', ';', ' '];

interface InviteEmailsFieldProps {
  name: string;
  emails: string[];
  onChange: (emails: string[]) => void;
  ownEmail?: string;
  isDisabled?: boolean;
}

export default function InviteEmailsField({ name, emails, onChange, ownEmail, isDisabled }: InviteEmailsFieldProps) {
  const [inputValue, setInputValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const addEmails = (value: string) => {
    // Allow pasting several addresses at once
    const candidates = value
      .split(/[\s,;]+/)
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email.length > 0);

    if (candidates.length === 0) {
      return;
    }

    const nextEmails = [...emails];
    const invalid: string[] = [];

    for (const email of candidates) {
      if (!emailSchema.safeParse(email).success) {
        invalid.push(email);
        continue;
      }
      if (email === ownEmail?.toLowerCase() || nextEmails.includes(email)) {
        continue;
      }
      if (nextEmails.length >= MAX_INVITED_EMAILS) {
        setError(`Môžete pozvať maximálne ${MAX_INVITED_EMAILS} hráčov!`);
        break;
      }
      nextEmails.push(email);
    }

    if (invalid.length > 0) {
      setError(`Neplatná e-mailová adresa: ${invalid.join(', ')}`);
      // Keep the invalid addresses in the input so the user can fix them
      setInputValue(invalid.join(', '));
    } else {
      setInputValue('');
      if (nextEmails.length < MAX_INVITED_EMAILS || nextEmails.length === emails.length) {
        setError(null);
      }
    }

    if (nextEmails.length !== emails.length) {
      onChange(nextEmails);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (SEPARATOR_KEYS.includes(event.key)) {
      // Prevent Enter from submitting the whole form
      event.preventDefault();
      addEmails(inputValue);
    } else if (event.key === 'Backspace' && inputValue === '' && emails.length > 0) {
      onChange(emails.slice(0, -1));
    }
  };

  const handleRemove = (keys: Set<string | number>) => {
    onChange(emails.filter((email) => !keys.has(email)));
    setError(null);
  };

  return (
    <div className="space-y-2">
      <TextField
        value={inputValue}
        onChange={(value) => {
          setInputValue(value);
          setError(null);
        }}
        isInvalid={error !== null}
        isDisabled={isDisabled}
        type="email"
      >
        <Label>Pozvať hráčov</Label>
        <div className="flex gap-2">
          <Input
            className="flex-1"
            placeholder="hrac@example.com"
            onKeyDown={handleKeyDown}
            onBlur={() => addEmails(inputValue)}
          />
          <Button
            variant="secondary"
            isDisabled={isDisabled || inputValue.trim() === ''}
            onPress={() => addEmails(inputValue)}
          >
            Pridať
          </Button>
        </div>
        {error === null ? (
          <Description>Zadajte e-mailové adresy hráčov, ktorým pošleme pozvánku na zápas.</Description>
        ) : null}
        <FieldError>{error}</FieldError>
      </TextField>

      {emails.length > 0 ? (
        <TagGroup aria-label="Pozvaní hráči" onRemove={isDisabled ? undefined : handleRemove}>
          <TagGroup.List>
            {emails.map((email) => (
              <Tag key={email} id={email}>
                {email}
              </Tag>
            ))}
          </TagGroup.List>
        </TagGroup>
      ) : null}

      {emails.map((email) => (
        <input key={email} type="hidden" name={name} value={email} />
      ))}
    </div>
  );
}
