import {
  elementName,
  engineClassName,
  readableName,
  systemName,
  tagStart,
  unknownElement,
  unreadableName,
  urlSeparator,
} from './class-name.consts';

/**
 * Name of a heap node that is safe to print: only known shapes pass, so an unknown one cannot leak page data
 *
 * @param raw node name from the snapshot, which may hold DOM attributes and URLs of the page
 * @param type raw type of the node; only a `native` one can be a C++ class, as the page names its own classes freely
 */
export function cleanClassName(raw: string, type: string): string {
  const tag = elementName.exec(raw)?.groups?.['tag'];
  if (tag !== undefined) {
    return tagStart.test(tag) ? `<${tag}>` : unknownElement;
  }

  if (systemName.test(raw) || (type === 'native' && engineClassName.test(raw))) {
    return raw;
  }

  const [name = ''] = raw.split(urlSeparator, 1);
  return readableName.test(name) ? name : unreadableName;
}
