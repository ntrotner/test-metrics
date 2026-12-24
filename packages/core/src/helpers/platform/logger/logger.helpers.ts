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
    this.write(this.prefix, this.getDate(), this.logLevels.info, message, arguments_.join(', '));
  }

  /**
   * Dispatch log as warning
   *
   * @param message main message
   * @param arguments_ values logged after the message, joined by commas
   */
  public static warning(message: string, ...arguments_: unknown[]): void {
    this.write(this.prefix, this.getDate(), this.logLevels.warning, message, arguments_.join(', '));
  }

  /**
   * Dispatch log as error
   *
   * @param message main message
   * @param arguments_ values logged after the message, joined by commas
   */
  public static error(message: string, ...arguments_: unknown[]): void {
    this.write(this.prefix, this.getDate(), this.logLevels.error, message, arguments_.join(', '));
  }

  /**
   * Write a line exactly as given, without prefix or timestamp, as a CI system only reads a command (e.g. a GitHub Actions workflow command) at the start of a line.
   * It follows `writeToStandardError` like every log, as GitHub Actions reads commands on stderr as well.
   *
   * @param line complete line, without a trailing newline
   */
  public static raw(line: string): void {
    this.write(line);
  }

  /**
   * Send every later log to stderr instead of stdout, so a command line keeps stdout for its own output, e.g. JSON
   */
  public static writeToStandardError(): void {
    this.standardError = true;
  }

  /**
   * Whether logs go to stderr, set by `writeToStandardError`
   */
  private static standardError = false;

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
   * Prints one log line to stdout, or to stderr after `writeToStandardError`
   *
   * @param values parts of the line, separated by spaces
   */
  private static write(...values: string[]): void {
    if (this.standardError) {
      console.error(...values);
      return;
    }

    console.log(...values);
  }

  /**
   * Returns date for logging
   */
  private static getDate(): string {
    return `[${(new Date()).toISOString()}]`;
  }
}
