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
    expect(cleanClassName(raw, 'native')).toBe(cleaned);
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
    expect(cleanClassName(raw, 'object')).toBe(cleaned);
  });

  it.each([
    'blink::UndoStep',
    'blink::NetworkResourcesData::ResourceData',
    'blink::HeapVectorBacking<cppgc::internal::BasicMember<blink::SimpleEditCommand, cppgc::internal::StrongMemberTag>>',
  ])('keeps the C++ class %s of the engine', raw => {
    expect(cleanClassName(raw, 'native')).toBe(raw);
  });

  it('replaces such a name of an object, which the page can give to its class', () => {
    expect(cleanClassName('T0KEN::Cart', 'object')).toBe('[unreadable name]');
  });

  it.each([
    'data:text/html,T0KEN',
    'https://h/T0KEN',
    'blob:https://h/T0KEN',
    '/home/T0KEN/file.js',
    'Cart (https://h/T0KEN)',
    'Cart (a) (T0KEN)',
    'Cart<T0KEN>',
    'blink::Cart<https://h/T0KEN>',
    'blink::Cart<div data-token="T0KEN">',
    'Cart\n<div data-token="T0KEN">',
    '',
  ])('replaces %j, which has no known shape', raw => {
    expect(cleanClassName(raw, 'native')).toBe('[unreadable name]');
  });
});
