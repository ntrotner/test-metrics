#!/usr/bin/env node
import process from 'node:process';
import {
  runMergeCli,
} from '../merge-cli';

// The entry of the `playwright-performance-reporter` bin, the only module that ends the process; the exit code lets stdout drain first
process.exitCode = await runMergeCli(process.argv.slice(2));
