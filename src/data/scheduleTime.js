const saoPauloDateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function isTripDeparturePassed(travelDate, departureTime, now = new Date()) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)
    || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(departureTime)
    || Number.isNaN(now.getTime())
  ) {
    return false;
  }

  const parts = Object.fromEntries(
    saoPauloDateTimeFormatter.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  const currentDate = `${parts.year}-${parts.month}-${parts.day}`;
  const currentTime = `${parts.hour}:${parts.minute}`;
  const scheduledTime = departureTime.slice(0, 5);

  return travelDate < currentDate
    || (travelDate === currentDate && scheduledTime <= currentTime);
}

export function formatTripTime(time) {
  if (typeof time !== 'string') return '';

  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(time);
  if (!match) return time;

  const hour = Number(match[1]);
  return match[2] === '00' ? `${hour}h` : `${hour}h${match[2]}`;
}

export function formatSaoPauloTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';

  const parts = Object.fromEntries(
    saoPauloDateTimeFormatter.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  const hour = Number(parts.hour);
  return parts.minute === '00' ? `${hour}h` : `${hour}h${parts.minute}`;
}

export function sortTripsByDeparture(trips) {
  return [...trips].sort((first, second) => (
    first.departure.localeCompare(second.departure)
  ));
}
