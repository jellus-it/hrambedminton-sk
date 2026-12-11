import { useActionState, useState } from 'react';
import {
  Form,
  TextField,
  Label,
  Input,
  TextArea,
  FieldError,
  DatePicker,
  DateField,
  Calendar,
  TimeField,
  Button,
  Spinner,
  Alert,
  Select,
  ListBox,
  Disclosure,
  Switch,
  Description,
} from '@heroui/react';
import { useMutation } from 'urql';
import { Link as RouterLink, useNavigate, generatePath } from 'react-router';
import { ROUTES } from '../../constants';
import logger from '../../logger';
import { z, ZodError } from 'zod';
import InviteEmailsField, { MAX_INVITED_EMAILS } from './InviteEmailsField';

export const newMatchFormSchema = z.object({
  name: z
    .string()
    .min(1, { message: 'Názov zápasu musí mať aspoň 1 znak!' })
    .max(100, { message: 'Názov zápasu môže mať maximálne 100 znakov!' }),
  description: z.string().max(255, { message: 'Popis zápasu môže mať maximálne 255 znakov!' }).optional(),
  eventType: z.enum(['SINGLES', 'DOUBLES']),
  maxPlayers: z
    .number({ message: 'Maximálny počet hráčov musí byť číslo!' })
    .int({ message: 'Maximálny počet hráčov musí byť celé číslo!' })
    .min(2, { message: 'Maximálny počet hráčov musí byť aspoň 2!' })
    .max(32, { message: 'Maximálny počet hráčov môže byť maximálne 32!' })
    .nullable(),
  areGuestsAllowed: z.boolean(),
  areUsersAllowed: z.boolean(),
  duration: z.coerce
    .number()
    .min(15, { message: 'Trvanie zápasu musí byť aspoň 15 minút!' })
    .max(480, { message: 'Trvanie zápasu môže byť maximálne 480 minút!' }),
  date: z.string().min(1).max(10),
  time: z.string().min(1).max(10),
  place: z
    .string()
    .min(1, { message: 'Miesto musí mať aspoň 1 znak!' })
    .max(128, { message: 'Miesto môže mať maximálne 128 znakov!' }),
  court: z
    .string()
    .min(1, { message: 'Kurt(y) musí mať aspoň 1 znak!' })
    .max(64, { message: 'Kurt(y) môže mať maximálne 64 znakov!' }),
  invitedEmails: z
    .array(z.email({ message: 'Neplatná e-mailová adresa!' }))
    .max(MAX_INVITED_EMAILS, { message: `Môžete pozvať maximálne ${MAX_INVITED_EMAILS} hráčov!` }),
});

// Match length in minutes
const DURATION_OPTIONS = [30, 60, 90, 120, 150, 180];

// Fields in the collapsed "Rozšírené možnosti" section, which is opened when one of them has an error
const EXTENDED_OPTION_FIELDS = ['maxPlayers', 'areGuestsAllowed', 'areUsersAllowed'];

const CreateEventMutation = `
  mutation CreateEvent($input: CreateEventInput!) {
    createEvent(input: $input) {
      id
    }
  }
`;

export default function NewMatchForm({ user }: { user: User | null }) {
  const [, createEvent] = useMutation(CreateEventMutation);
  const navigate = useNavigate();
  const [invitedEmails, setInvitedEmails] = useState<string[]>([]);
  // Extended options are controlled and submitted through hidden inputs, so their values stay in the form
  // whether the section is expanded or not
  const [isExtendedExpanded, setIsExtendedExpanded] = useState(false);
  const [maxPlayersInput, setMaxPlayersInput] = useState('');
  const [areGuestsAllowed, setAreGuestsAllowed] = useState(false);
  const [areUsersAllowed, setAreUsersAllowed] = useState(false);

  const [state, formAction, isPending] = useActionState(
    async (_: unknown, state: FormData) => {
      const name = state.get('name') as string;
      const description = state.get('description') as string;
      const eventType = state.get('eventType') as string;
      const maxPlayersValue = ((state.get('maxPlayers') as string | null) || '').trim();
      // Empty means no limit
      const maxPlayers = maxPlayersValue === '' ? null : Number(maxPlayersValue);
      const areGuestsAllowed = state.get('areGuestsAllowed') === 'true';
      const areUsersAllowed = state.get('areUsersAllowed') === 'true';
      const duration = Number(state.get('duration') as string);
      const date = state.get('date') as string;
      const time = state.get('time') as string;
      const place = state.get('place') as string;
      const court = state.get('court') as string;
      const invitedEmails = state.getAll('invitedEmails') as string[];

      try {
        newMatchFormSchema.parse({
          name,
          description,
          eventType,
          maxPlayers,
          areGuestsAllowed,
          areUsersAllowed,
          duration,
          date,
          time,
          place,
          court,
          invitedEmails,
        });
      } catch (error: unknown) {
        logger.error('Error validating new match form', { error });

        const errors =
          error instanceof ZodError
            ? error.issues.reduce<Record<string, string>>((obj, current) => {
                obj[current.path[0] as string] = current.message;
                return obj;
              }, {})
            : {};

        // Otherwise the error would be hidden in the collapsed section
        if (EXTENDED_OPTION_FIELDS.some((field) => field in errors)) {
          setIsExtendedExpanded(true);
        }

        return {
          name,
          description,
          eventType,
          maxPlayers,
          duration,
          date,
          time,
          place,
          court,
          error: 'Formulár obsahuje chyby!',
          errors,
        };
      }

      logger.info('Creating guest event', {
        name,
        description,
        maxPlayers,
        areGuestsAllowed,
        areUsersAllowed,
        duration,
        date,
        time,
        place,
        court,
        invitedEmails,
      });

      // Assume the organizer is in the same time zone as the venue
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

      const result = await createEvent({
        input: {
          name,
          description,
          eventType,
          maxPlayers,
          areGuestsAllowed,
          areUsersAllowed,
          duration,
          date,
          time,
          timeZone,
          place,
          court,
          invitedEmails,
        },
      });

      if (result.error) {
        logger.error('Error creating guest event', { error: result.error });
        return {
          name,
          description,
          eventType,
          maxPlayers,
          duration,
          date,
          time,
          place,
          court,
          error: result.error.message,
          errors: {},
        };
      }

      setTimeout(
        () => navigate(generatePath(`/${ROUTES.sk.prefix}${ROUTES.sk.match}`, { id: result.data.createEvent.id })),
        100
      );

      return {
        name,
        description,
        eventType,
        maxPlayers,
        duration,
        date,
        time,
        place,
        court,
        error: null,
        errors: {},
      };
    },
    {
      name: '',
      description: '',
      eventType: '',
      maxPlayers: null as number | null,
      duration: 0,
      date: '',
      time: '',
      place: '',
      court: '',
      error: null,
      errors: {},
    }
  );

  return (
    <Form action={formAction} validationErrors={state.errors}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
        <div className="space-y-4">
          <TextField isRequired name="name" defaultValue={state.name} type="text">
            <Label>Názov zápasu</Label>
            <Input placeholder="Štvrtkové štvorhry" />
            <FieldError />
          </TextField>

          <Select isRequired name="eventType" defaultValue={state.eventType || undefined} fullWidth>
            <Label>Typ zápasu</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item id="SINGLES" textValue="Singles">
                  Singles
                  <ListBox.ItemIndicator />
                </ListBox.Item>
                <ListBox.Item id="DOUBLES" textValue="Doubles">
                  Doubles
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              </ListBox>
            </Select.Popover>
            <FieldError />
          </Select>

          <Select
            isRequired
            name="duration"
            defaultValue={state.duration ? String(state.duration) : undefined}
            fullWidth
          >
            <Label>Trvanie zápasu</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {DURATION_OPTIONS.map((minutes) => (
                  <ListBox.Item key={minutes} id={String(minutes)} textValue={`${minutes} minút`}>
                    {minutes} minút
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
            <FieldError />
          </Select>
        </div>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <DatePicker isRequired name="date">
              <Label>Dátum zápasu</Label>
              <DateField.Group>
                <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
                <DateField.Suffix>
                  <DatePicker.Trigger>
                    <DatePicker.TriggerIndicator />
                  </DatePicker.Trigger>
                </DateField.Suffix>
              </DateField.Group>
              <FieldError />
              <DatePicker.Popover>
                <Calendar aria-label="Dátum zápasu">
                  <Calendar.Header>
                    <Calendar.Heading />
                    <Calendar.NavButton slot="previous" />
                    <Calendar.NavButton slot="next" />
                  </Calendar.Header>
                  <Calendar.Grid>
                    <Calendar.GridHeader>
                      {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
                    </Calendar.GridHeader>
                    <Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
                  </Calendar.Grid>
                </Calendar>
              </DatePicker.Popover>
            </DatePicker>

            <TimeField isRequired name="time" hourCycle={24}>
              <Label>Čas zápasu</Label>
              <TimeField.Group>
                <TimeField.Input>{(segment) => <TimeField.Segment segment={segment} />}</TimeField.Input>
              </TimeField.Group>
              <FieldError />
            </TimeField>
          </div>

          <TextField isRequired name="place" defaultValue={state.place} type="text">
            <Label>Miesto</Label>
            <Input placeholder="Slávia Agrofert, NTC, Retro, ..." />
            <FieldError />
          </TextField>

          <TextField isRequired name="court" defaultValue={state.court} type="text">
            <Label>Kurt(y)</Label>
            <Input placeholder="1, 2, 3, ..." />
            <FieldError />
          </TextField>
        </div>
      </div>

      <div className="mt-4 w-full">
        <InviteEmailsField
          name="invitedEmails"
          emails={invitedEmails}
          onChange={setInvitedEmails}
          ownEmail={user?.email}
          isDisabled={user === null}
        />
      </div>

      <div className="mt-4">
        <TextField name="description" defaultValue={state.description}>
          <Label>Popis zápasu</Label>
          <TextArea placeholder="Popis zápasu" rows={6} />
          <FieldError />
        </TextField>
      </div>

      <div className="mt-4 w-full">
        <Disclosure isExpanded={isExtendedExpanded} onExpandedChange={setIsExtendedExpanded}>
          <Disclosure.Heading>
            <Disclosure.Trigger className="flex items-center gap-2 font-medium">
              Rozšírené možnosti
              <Disclosure.Indicator />
            </Disclosure.Trigger>
          </Disclosure.Heading>
          <Disclosure.Content>
            <Disclosure.Body className="space-y-4 pt-2">
              <TextField
                value={maxPlayersInput}
                onChange={setMaxPlayersInput}
                isInvalid={'maxPlayers' in state.errors}
                type="number"
              >
                <Label>Maximálny počet hráčov</Label>
                <Input placeholder="Bez limitu" min={2} max={32} />
                <Description>Nechajte prázdne, ak zápas nemá obmedzený počet hráčov.</Description>
                <FieldError>{(state.errors as Record<string, string>).maxPlayers}</FieldError>
              </TextField>

              <Switch isSelected={areUsersAllowed} onChange={setAreUsersAllowed}>
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <Label>Povoliť registrovaných hráčov</Label>
                </Switch.Content>
                <Description>Prihlásení používatelia sa môžu pridať do zápasu aj bez pozvánky.</Description>
              </Switch>

              <Switch isSelected={areGuestsAllowed} onChange={setAreGuestsAllowed}>
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <Label>Povoliť hostí</Label>
                </Switch.Content>
                <Description>Do zápasu sa môžu pridať aj ľudia bez účtu.</Description>
              </Switch>
            </Disclosure.Body>
          </Disclosure.Content>
        </Disclosure>

        <input type="hidden" name="maxPlayers" value={maxPlayersInput} />
        <input type="hidden" name="areUsersAllowed" value={String(areUsersAllowed)} />
        <input type="hidden" name="areGuestsAllowed" value={String(areGuestsAllowed)} />
      </div>

      {state.error !== null ? (
        <Alert status="danger" className="mt-4">
          <Alert.Content>
            <Alert.Title>{state.error}</Alert.Title>
          </Alert.Content>
        </Alert>
      ) : null}

      {user === null ? (
        <div className="mt-4">
          <Alert status="warning" className="border border-warning/20 bg-linear-to-br">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Na vytvorenie zápasu sa musíte prihlásiť</Alert.Title>
              <Alert.Description>
                Zápas môžu vytvoriť iba prihlásení používatelia.{' '}
                <RouterLink to={`/${ROUTES.sk.prefix}${ROUTES.sk.signIn}`} className="underline font-medium">
                  Prihláste sa
                </RouterLink>{' '}
                alebo sa{' '}
                <RouterLink to={`/${ROUTES.sk.prefix}${ROUTES.sk.signUp}`} className="underline font-medium">
                  zaregistrujte
                </RouterLink>
                .
              </Alert.Description>
            </Alert.Content>
          </Alert>
        </div>
      ) : null}

      <div className="flex justify-center w-full mt-4">
        <Button type="submit" size="lg" isPending={isPending} isDisabled={user === null}>
          {({ isPending }) => (
            <>
              {isPending ? <Spinner color="current" size="sm" /> : null}
              Vytvoriť zápas
            </>
          )}
        </Button>
      </div>
    </Form>
  );
}
