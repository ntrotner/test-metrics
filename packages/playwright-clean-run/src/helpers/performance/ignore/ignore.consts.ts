/**
 * Texts of each list that have nothing in common, so a pattern that matches all of them ignores everything
 */
export const probes = {
  url: ['/', '/api/users/:id', 'https://cdn.example.test/app.js'],
  message: ['TypeError: x is not a function', 'boom', 'Uncaught (in promise) 42'],
} as const;

/**
 * What the texts of each list are called in an error
 */
export const listSubjects = {
  url: 'URL',
  message: 'message',
} as const;
