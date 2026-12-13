import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getDestinationCards,
  getScheduleTypeImage,
  removeLegacyTripImages,
} from './scheduleTypeImages.js';

const makeTrip = (route, imageUrl) => ({
  route,
  ...(imageUrl ? { imageUrl } : {}),
});

test('uses the image for each trip type on its customer destination card', () => {
  const schedule = {
    weekly: [makeTrip('Origem → Destino')],
    tours: [makeTrip('Outro → Passeio')],
    special: [],
    typeImages: {
      weekly: { imageUrl: 'weekly.jpg' },
      tours: { imageUrl: 'tour.jpg' },
    },
  };

  assert.deepEqual(getDestinationCards(schedule, 'default.jpg'), [
    {
      routeKey: 'destino|origem',
      originPlace: 'Origem',
      destinationPlace: 'Destino',
      imageUrl: 'weekly.jpg',
    },
    {
      routeKey: 'outro|passeio',
      originPlace: 'Outro',
      destinationPlace: 'Passeio',
      imageUrl: 'tour.jpg',
    },
  ]);
});

test('uses the first available type image when a route belongs to multiple types', () => {
  const schedule = {
    weekly: [makeTrip('Origem → Destino')],
    tours: [makeTrip('Destino → Origem')],
    special: [],
    typeImages: {
      tours: { imageUrl: 'tour.jpg' },
    },
  };

  assert.equal(getDestinationCards(schedule, 'default.jpg')[0].imageUrl, 'tour.jpg');
});

test('does not use legacy trip images as type-image fallbacks', () => {
  const schedule = {
    weekly: [makeTrip('Origem → Destino', 'legacy.jpg')],
    tours: [],
    special: [],
  };

  assert.equal(getScheduleTypeImage(schedule, 'weekly'), null);
  assert.equal(getDestinationCards(schedule, 'default.jpg')[0].imageUrl, 'default.jpg');
  assert.deepEqual(getDestinationCards(null, 'default.jpg'), []);
});

test('removes legacy trip image fields and returns paths for storage cleanup', () => {
  const schedule = {
    weekly: [{ ...makeTrip('Origem → Destino', 'legacy.jpg'), imagePath: 'old/weekly.jpg' }],
    tours: [{ ...makeTrip('Outra → Rota', 'duplicate.jpg'), imagePath: 'old/weekly.jpg' }],
    special: [makeTrip('Sem imagem')],
    typeImages: { weekly: { imageUrl: 'current.jpg', imagePath: 'types/weekly.jpg' } },
  };

  const { config, imagePaths } = removeLegacyTripImages(schedule);

  assert.deepEqual(imagePaths, ['old/weekly.jpg']);
  assert.equal('imagePath' in config.weekly[0], false);
  assert.equal('imageUrl' in config.weekly[0], false);
  assert.deepEqual(config.typeImages, schedule.typeImages);
});
