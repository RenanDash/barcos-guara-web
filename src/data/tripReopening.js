export function getReopenedTripDeparture(travelDate, departureTime, delayHours) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(travelDate);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(departureTime);
  if (
    !dateMatch
    || !timeMatch
    || !Number.isInteger(delayHours)
    || delayHours < 1
    || delayHours > 6
  ) {
    throw new Error('Data, horário ou intervalo para reabrir a viagem inválido.');
  }

  const [, yearText, monthText, dayText] = dateMatch;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const originalDate = new Date(Date.UTC(year, month - 1, day));
  if (
    originalDate.getUTCFullYear() !== year
    || originalDate.getUTCMonth() !== month - 1
    || originalDate.getUTCDate() !== day
  ) {
    throw new Error('A data da viagem para reabertura é inválida.');
  }

  const minutesAfterMidnight = Number(timeMatch[1]) * 60
    + Number(timeMatch[2])
    + (delayHours * 60);
  const dayOffset = Math.floor(minutesAfterMidnight / (24 * 60));
  const reopenedDate = new Date(Date.UTC(year, month - 1, day + dayOffset));
  const reopenedMinutes = minutesAfterMidnight % (24 * 60);

  return {
    date: reopenedDate.toISOString().slice(0, 10),
    departure: `${String(Math.floor(reopenedMinutes / 60)).padStart(2, '0')}:${String(
      reopenedMinutes % 60,
    ).padStart(2, '0')}`,
  };
}
