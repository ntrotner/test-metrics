#!/usr/bin/env node
import process from 'node:process';
import {
  runMergeCli,
} from '../merge-cli';

// A failed write, e.g. EPIPE on a closed pipe, also emits `error` on the stream, which would crash with exit code 1; runMergeCli already gets the error from its write and exits with 2
process.stdout.on('error', () => undefined);
process.stderr.on('error', () => undefined);

// The entry of the `playwright-performance-reporter` bin, the only module that sets the exit code; the exit code lets stdout drain first, and runMergeCli never rejects
process.exitCode = await runMergeCli(process.argv.slice(2));
