import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  cleanClassName,
} from './class-name.helpers';

describe('cleanClassName', () => {
  it.each([
    ['<div data-token="T0KEN">', '<div>'],
    ['Detached <div data-token="T0KEN">', '<div>'],
    ['<iframe src="/f?tok=T0KEN">', '<iframe>'],
    ['<div data-x="T0KEN', '<div>'],
    ['<br/>', '<br>'],
    ['<my-cart>', '<my-cart>'],
    ['<div', '<div>'],
    ['< T0KEN>', '<?>'],
    ['<"T0KEN">', '<?>'],
  ])('keeps only the tag of the element %s', (raw, cleaned) => {
    expect(cleanClassName(raw)).toBe(cleaned);
  });

  it.each([
    ['system / Context', 'system / Context'],
    ['Window / http://h/T0KEN', 'Window'],
    ['Detached Window / http://h/T0KEN', 'Detached Window'],
    ['HTMLDivElement (prototype) / http://h/T0KEN', 'HTMLDivElement (prototype)'],
    ['system / Context / http://h/T0KEN', 'system'],
    ['system / https://h/T0KEN', 'system'],
    ['Cart', 'Cart'],
    ['$Cart_2.Item', '$Cart_2.Item'],
    ['Größe', 'Größe'],
  ])('keeps the class of %s without its URL', (raw, cleaned) => {
    expect(cleanClassName(raw)).toBe(cleaned);
  });

  it.each([
    'data:text/html,T0KEN',
    'https://h/T0KEN',
    'blob:https://h/T0KEN',
    '/home/T0KEN/file.js',
    'Cart (https://h/T0KEN)',
    'Cart (a) (T0KEN)',
    'Cart\n<div data-token="T0KEN">',
    '',
  ])('replaces %j, which has no known shape', raw => {
    expect(cleanClassName(raw)).toBe('[unreadable name]');
  });
});
