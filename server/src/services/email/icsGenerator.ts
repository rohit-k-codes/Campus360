import { createEvent, type DateArray } from 'ics';

export interface IcsEventInput {
  title: string;
  description: string;
  startIso: string;
  durationMinutes: number;
  location?: string;
}

function toDateArrayUtc(date: Date): DateArray {
  return [
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
  ];
}

export function generateIcsInvite(input: IcsEventInput): string {
  const start = new Date(input.startIso);
  if (Number.isNaN(start.getTime())) {
    throw new Error('Invalid ISO date for calendar invite');
  }

  const hours = Math.floor(input.durationMinutes / 60);
  const minutes = input.durationMinutes % 60;

  const { error, value } = createEvent({
    title: input.title,
    description: input.description,
    start: toDateArrayUtc(start),
    startInputType: 'utc',
    startOutputType: 'utc',
    duration: { hours, minutes },
    location: input.location ?? 'Campus360 Study Session',
    status: 'CONFIRMED',
    productId: 'campus360/calendar',
  });

  if (error || !value) {
    throw new Error(`Failed to generate ICS invite: ${error?.message ?? 'unknown error'}`);
  }

  return value;
}
