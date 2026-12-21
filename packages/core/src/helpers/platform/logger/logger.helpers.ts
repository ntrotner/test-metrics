/**
 * Writes every message of the packages to the console, with one prefix and a timestamp
 */
// oxlint-disable-next-line typescript/no-extraneous-class -- static facade, called and spied on as Logger.<level>() everywhere
export class Logger {
  /**
   * Dispatch log as info
   *
   * @param message main message
   * @param arguments_ values logged after the message, joined by commas
   */
  public static info(message: string, ...arguments_: unknown[]): void {
    console.log(this.prefix, this.getDate(), this.logLevels.info, message, arguments_.join(', '));
  }

  /**
   * Dispatch log as warning
   *
   * @param message main message
   * @param arguments_ values logged after the message, joined by commas
   */
  public static warning(message: string, ...arguments_: unknown[]): void {
    console.log(this.prefix, this.getDate(), this.logLevels.warning, message, arguments_.join(', '));
  }

  /**
   * Dispatch log as error
   *
   * @param message main message
   * @param arguments_ values logged after the message, joined by commas
   */
  public static error(message: string, ...arguments_: unknown[]): void {
    console.log(this.prefix, this.getDate(), this.logLevels.error, message, arguments_.join(', '));
  }

  /**
   * Write a line exactly as given, without prefix or timestamp, as a CI system only reads a command (e.g. a GitHub Actions workflow command) at the start of a line
   *
   * @param line complete line, without a trailing newline
   */
  public static raw(line: string): void {
    console.log(line);
  }

  /**
   * General prefix for every log
   */
  private static readonly prefix = '[PerformanceLogger]';

  /**
   * Supported log levels
   */
  private static readonly logLevels = {
    info: '[info]',
    warning: '[warning]',
    error: '[error]',
  };

  /**
   * Returns date for logging
   */
  private static getDate(): string {
    return `[${(new Date()).toISOString()}]`;
  }
}
