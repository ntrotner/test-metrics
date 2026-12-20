import {
  debuggingPortArgument,
} from './debugging-port.consts';

/**
 * Browser arguments that open the given debugging port instead of a configured one
 *
 * @param args launch arguments of the browser
 * @param port debugging port to open
 */
export function withDebuggingPortArgument(args: string[], port: number): string[] {
  return [...args.filter(argument => !argument.startsWith(debuggingPortArgument)), `${debuggingPortArgument}=${port}`];
}

/**
 * Debugging port of the browser arguments
 *
 * @param args launch arguments of the browser
 * @returns the port, undefined if the arguments open none
 */
export function configuredDebuggingPortOf(args: string[]): number | undefined {
  const port = args.find(argument => argument.startsWith(`${debuggingPortArgument}=`))?.split('=')[1];
  return port ? Number(port) : undefined;
}
