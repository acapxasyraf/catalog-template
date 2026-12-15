// node --test --experimental-strip-types scripts/location.test.mjs — the pure location rules (template 1.11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATES, cleanMapUrl, mapsHref, parseOldLocation, placeLabel, placeOf, placeText, stateCode, stateName } from '../src/lib/location.ts';

const store = (city, region, country = 'MY') => ({ seo: { city, region, country, street: '', postcode: '' } });
const own = (o = {}) => ({ state: '', town: '', address: '', map_url: '', ...o });

test('16 states and territories, with English and Malay names', () => {
  assert.equal(STATES.length, 16);
  assert.equal(stateName('png', 'en'), 'Penang');
  assert.equal(stateName('png', 'ms'), 'Pulau Pinang');
  assert.equal(stateName('nope', 'en'), '');
});

test('state names in the forms people write them', () => {
  const cases = { 'Pulau Pinang': 'png', penang: 'png', 'P. Pinang': 'png', KL: 'kul', 'Wilayah Persekutuan Kuala Lumpur': 'kul', 'WP Labuan': 'lbn', 'N. Sembilan': 'nsn', 'negeri sembilan': 'nsn', kel: 'kel', Malacca: 'mlk', Johore: 'jhr', ' Kelantan ': 'kel' };
  for (const [name, code] of Object.entries(cases)) assert.equal(stateCode(name), code, name);
  assert.equal(stateCode('Bangkok'), '');
  assert.equal(stateCode(''), '');
});

test('old free-text property locations', () => {
  assert.deepEqual(parseOldLocation('Kota Bharu'), { state: '', town: 'Kota Bharu', address: '' });
  assert.deepEqual(parseOldLocation('Kota Bharu, Kelantan'), { state: 'kel', town: 'Kota Bharu', address: '' });
  assert.deepEqual(parseOldLocation('No 5, Jalan Sultan, 15000 Kota Bharu, Kelantan'), { state: 'kel', town: 'Kota Bharu', address: 'No 5, Jalan Sultan, 15000 Kota Bharu' });
  assert.deepEqual(parseOldLocation('Penang'), { state: 'png', town: '', address: '' });
  assert.deepEqual(parseOldLocation('  '), { state: '', town: '', address: '' });
  assert.equal(parseOldLocation('x'.repeat(100) + ', Johor').town.length, 60);
});

test('the place a listing shows', () => {
  const s = store('Kota Bharu', 'Kelantan');
  assert.deepEqual(placeOf(own({ town: 'Ipoh' }), s), { state: '', town: 'Ipoh', address: '', mapUrl: '', fromStore: false });
  assert.deepEqual(placeOf(own({ state: 'png', town: 'Georgetown', address: '1 Lebuh Pantai', map_url: 'https://maps.app.goo.gl/x' }), s), {
    state: 'png', town: 'Georgetown', address: '1 Lebuh Pantai', mapUrl: 'https://maps.app.goo.gl/x', fromStore: false,
  });
  assert.deepEqual(placeOf(own(), s), { state: 'kel', town: 'Kota Bharu', address: '', mapUrl: '', fromStore: true });
  assert.deepEqual(placeOf(own(), store('Shah Alam', 'Klang Valley')), { state: '', town: 'Shah Alam', address: '', mapUrl: '', fromStore: true });
  assert.equal(placeOf(own(), store('', '')), null);
  // Outside Malaysia the region is not a state.
  assert.deepEqual(placeOf(own(), store('Singapore', 'Singapore', 'SG')), { state: '', town: 'Singapore', address: '', mapUrl: '', fromStore: true });
});

test('labels, maps links and search text', () => {
  const pl = { state: 'png', town: 'Georgetown', address: '', mapUrl: '', fromStore: false };
  assert.equal(placeLabel(pl, 'en'), 'Georgetown, Penang');
  assert.equal(placeLabel(pl, 'ms'), 'Georgetown, Pulau Pinang');
  assert.equal(placeLabel({ ...pl, town: '' }, 'en'), 'Penang');
  assert.equal(mapsHref({ ...pl, mapUrl: 'https://maps.app.goo.gl/x' }), 'https://maps.app.goo.gl/x');
  assert.equal(mapsHref({ ...pl, address: '1 Lebuh Pantai' }), 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('1 Lebuh Pantai, Georgetown, Penang, Malaysia'));
  assert.equal(placeText(own({ state: 'png', town: 'Georgetown' })), 'Georgetown Penang Pulau Pinang');
  assert.equal(placeText(own()), '');
});

test('map links must be https', () => {
  assert.equal(cleanMapUrl('https://maps.app.goo.gl/abc'), 'https://maps.app.goo.gl/abc');
  assert.equal(cleanMapUrl(' javascript:alert(1)'), '');
  assert.equal(cleanMapUrl('http://maps.google.com'), '');
  assert.equal(cleanMapUrl('not a link'), '');
  assert.equal(cleanMapUrl('https://x.my/' + 'a'.repeat(600)), '');
});

// Fixes from the whole-branch review.
import { normaliseLocation } from '../src/lib/location.ts';

test('more address shapes (review)', () => {
  assert.deepEqual(parseOldLocation('Shah Alam, Selangor, Malaysia'), { state: 'sgr', town: 'Shah Alam', address: '' });
  assert.deepEqual(parseOldLocation('Petaling Jaya, Selangor Darul Ehsan'), { state: 'sgr', town: 'Petaling Jaya', address: '' });
  assert.equal(parseOldLocation('Johor Bahru, Johor Darul Takzim').state, 'jhr');
  assert.equal(stateCode('W.P. Kuala Lumpur'), 'kul');
  assert.equal(stateCode('Kelantan Darul Naim'), 'kel');
  assert.equal(parseOldLocation('Kota Bharu 15000, Kelantan').town, 'Kota Bharu');
});

test('a listing at the store keeps its own address and map link (review)', () => {
  const s = store('Kota Bharu', 'Kelantan');
  assert.deepEqual(placeOf(own({ address: 'Lot 3, Jalan Hamzah' }), s), { state: 'kel', town: 'Kota Bharu', address: 'Lot 3, Jalan Hamzah', mapUrl: '', fromStore: true });
});

test('Open in Maps adds the country only in Malaysia (review)', () => {
  const pl = { state: '', town: 'Tampines', address: '', mapUrl: '', fromStore: false };
  assert.equal(mapsHref(pl, 'SG'), 'https://www.google.com/maps/search/?api=1&query=Tampines');
  assert.ok(mapsHref({ ...pl, town: 'Ipoh' }, 'MY').endsWith(encodeURIComponent('Ipoh, Malaysia')));
});

test("a town that is the store's own town gets the store's state (review)", () => {
  const s = store('Kota Bharu', 'Kelantan');
  assert.deepEqual(normaliseLocation({ state: '', town: 'kota bharu', address: '', map_url: '' }, s), { state: 'kel', town: 'kota bharu', address: '', map_url: '' });
  assert.equal(normaliseLocation({ state: '', town: 'Ipoh', address: '', map_url: '' }, s).state, '');
  assert.equal(normaliseLocation({ state: '', town: 'Kota Bharu', address: '', map_url: '' }, store('Kota Bharu', 'Kelantan', 'SG')).state, '');
});
