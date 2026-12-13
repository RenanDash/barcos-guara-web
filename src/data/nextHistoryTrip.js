import { getHistoryTrips } from './bookingHistory.js';
import { isTripDeparturePassed } from './scheduleTime.js';

function isActiveBooking(booking, now) {
  if (['paid', 'not_required'].includes(booking.paymentStatus)) return true;
  return booking.paymentStatus === 'pending'
    && booking.paymentExpiresAt
    && new Date(booking.paymentExpiresAt).getTime() > now.getTime();
}

export function findNextHistoryTrip(
  config,
  bookings,
  today,
  now,
  getScheduledTripsForDate,
  cancelledTrips = [],
) {
  if (!config) return null;

  const candidateDates = new Set();
  const firstDay = new Date(`${today}T12:00:00Z`);
  for (let offset = 0; offset <= 7; offset += 1) {
    const date = new Date(firstDay);
    date.setUTCDate(date.getUTCDate() + offset);
    candidateDates.add(date.toISOString().slice(0, 10));
  }
  (config.special ?? []).forEach((trip) => {
    if (trip.date >= today) candidateDates.add(trip.date);
  });
  bookings.forEach((booking) => {
    if (booking.date >= today) candidateDates.add(booking.date);
  });

  for (const date of [...candidateDates].sort()) {
    const scheduledTrips = getScheduledTripsForDate(config, date);
    const trips = getHistoryTrips(scheduledTrips, bookings, date, today)
      .filter((trip) => {
        const isScheduled = scheduledTrips.some((scheduledTrip) => (
          scheduledTrip.kind === trip.kind
          && scheduledTrip.tripId === trip.tripId
          && scheduledTrip.route === trip.route
          && scheduledTrip.departure === trip.departure
        ));
        const hasActiveBooking = trip.bookings.some((booking) => isActiveBooking(booking, now));
        const isCancelled = cancelledTrips.some((cancelledTrip) => (
          cancelledTrip.tripId === trip.tripId
          && cancelledTrip.kind === trip.kind
          && cancelledTrip.date === trip.date
        ));
        return (isScheduled || hasActiveBooking)
          && !isCancelled
          && !isTripDeparturePassed(date, trip.departure, now);
      })
      .sort((first, second) => first.departure.localeCompare(second.departure));

    if (trips.length > 0) return trips[0];
  }

  return null;
}
