const SCHEDULE_TYPES = ['weekly', 'tours', 'special'];

export function getScheduleTypeImage(schedule, type) {
  return schedule?.typeImages?.[type] ?? null;
}

export function removeLegacyTripImages(schedule) {
  const imagePaths = [];
  const config = { ...schedule };

  SCHEDULE_TYPES.forEach((type) => {
    config[type] = (schedule?.[type] ?? []).map((trip) => {
      if (trip.imagePath) imagePaths.push(trip.imagePath);
      const tripWithoutImage = { ...trip };
      delete tripWithoutImage.imagePath;
      delete tripWithoutImage.imageUrl;
      return tripWithoutImage;
    });
  });

  return { config, imagePaths: [...new Set(imagePaths)] };
}

export function getDestinationCards(schedule, fallbackImage) {
  if (!schedule) return [];

  const cardsByRoute = new Map();
  SCHEDULE_TYPES.forEach((type) => {
    const typeImageUrl = getScheduleTypeImage(schedule, type)?.imageUrl;
    (schedule[type] ?? []).forEach((trip) => {
      const [originPlace, destinationPlace] = trip.route.split(' → ');
      const routeKey = trip.route
        .split(' → ')
        .map((place) => place.trim().toLocaleLowerCase())
        .sort()
        .join('|');
      const existingCard = cardsByRoute.get(routeKey);
      if (!existingCard) {
        cardsByRoute.set(routeKey, {
          routeKey,
          originPlace,
          destinationPlace,
          imageUrl: typeImageUrl || fallbackImage,
          hasTypeImage: Boolean(typeImageUrl),
        });
      } else if (!existingCard.hasTypeImage && typeImageUrl) {
        existingCard.imageUrl = typeImageUrl;
        existingCard.hasTypeImage = true;
      }
    });
  });

  return [...cardsByRoute.values()].map(({ hasTypeImage, ...card }) => card);
}
