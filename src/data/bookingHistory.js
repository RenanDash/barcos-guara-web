function tripKey(trip, date) {
  return [
    date,
    trip.kind,
    trip.tripId ?? `${trip.route}|${trip.departure}`,
  ].join('|');
}

function isSeatOccupied(booking, now) {
  if (['not_required', 'paid'].includes(booking.paymentStatus)) return true;
  return booking.paymentStatus === 'pending'
    && booking.paymentExpiresAt
    && new Date(booking.paymentExpiresAt).getTime() > now;
}

export function getHistoryTrips(scheduledTrips, bookings, date, today) {
  const trips = new Map();
  const includeScheduledTrips = date >= today;

  if (includeScheduledTrips) {
    for (const scheduledTrip of scheduledTrips) {
      const key = tripKey(scheduledTrip, date);
      trips.set(key, {
        ...scheduledTrip,
        key,
        date,
        bookings: [],
      });
    }
  }

  for (const booking of bookings.filter((item) => item.date === date)) {
    const key = tripKey(booking, date);
    const trip = trips.get(key) ?? {
      tripId: booking.tripId,
      kind: booking.kind,
      route: booking.route,
      departure: booking.departure,
      date,
      key,
      bookings: [],
    };
    trip.bookings.push(booking);
    trip.capacity = Math.max(
      Number(trip.capacity) || 0,
      Number(booking.capacitySnapshot) || 0,
    ) || null;
    trips.set(key, trip);
  }

  return [...trips.values()].sort((first, second) => (
    first.departure.localeCompare(second.departure)
      || first.route.localeCompare(second.route)
  ));
}

export function getSeatLayout(trip, now = Date.now()) {
  const knownCapacity = Math.max(
    Number(trip.capacity) || 0,
    ...trip.bookings.map((booking) => Number(booking.capacitySnapshot) || 0),
  );
  const occupiedSeats = new Map();

  for (const booking of trip.bookings) {
    if (!isSeatOccupied(booking, now)) continue;
    for (const seat of booking.seats) {
      if (seat.releasedAt) continue;
      if (occupiedSeats.has(seat.seatNumber)) {
        throw new Error(`O lugar ${seat.seatNumber} foi atribuído a mais de uma reserva.`);
      }
      occupiedSeats.set(seat.seatNumber, booking);
    }
  }

  const highestOccupiedSeat = Math.max(0, ...occupiedSeats.keys());
  const capacity = knownCapacity ? Math.max(knownCapacity, highestOccupiedSeat) : null;
  const rows = [];
  let rowIndex = 0;
  const seatNumbers = capacity
    ? Array.from({ length: capacity }, (_, index) => index + 1)
    : [...occupiedSeats.keys()].sort((first, second) => first - second);
  let seatIndex = 0;

  while (seatIndex < seatNumbers.length) {
    const rowCapacity = rowIndex === 0 ? 1 : rowIndex === 1 ? 2 : 3;
    const row = [];
    while (row.length < rowCapacity && seatIndex < seatNumbers.length) {
      const number = seatNumbers[seatIndex];
      row.push({
        number,
        booking: occupiedSeats.get(number) ?? null,
      });
      seatIndex += 1;
    }
    rows.push(row);
    rowIndex += 1;
  }

  return {
    capacity,
    configuredCapacity: knownCapacity || null,
    hasUnknownCapacity: knownCapacity === 0,
    exceedsCapacity: knownCapacity > 0 && highestOccupiedSeat > knownCapacity,
    occupiedCount: occupiedSeats.size,
    rows,
  };
}
