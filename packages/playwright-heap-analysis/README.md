# playwright-heap-analysis

> Fail a plain Playwright test when repeating a flow piles up objects of a class or detached DOM nodes.

**Not released yet.** The package is not on npm; the name is a proposal.

One function, `expectNoRetainedObjects(page, options)`, runs a flow several times, compares a heap snapshot from before with one from after, and throws when something grew by at least one object per repetition. It needs no reporter, no config and no remote debugging port. The source is in the [test-metrics repository](https://github.com/ntrotner/test-metrics/tree/main/packages/playwright-heap-analysis).

## Requirements

- Node.js `>= 22`
- `@playwright/test` `>=1.50.0 <2.0.0`
- Chromium. The check throws in Firefox and WebKit, see [When it throws](#when-it-throws).

The package is ESM-only (`"type": "module"`).

## Usage

This test is complete and fails, as the page keeps every dialog it has closed:

```ts
import {test} from '@playwright/test';
import {expectNoRetainedObjects} from 'playwright-heap-analysis';

test('closing the dialog frees it', async ({page}) => {
  // Your test opens its own page here, e.g. with page.goto()
  await page.setContent(`
    <button id="open">Open</button>
    <script>
      class CartDialog {
        element = document.createElement('dialog');
      }

      const closedDialogs = [];
      document.querySelector('#open').addEventListener('click', () => {
        const dialog = new CartDialog();
        dialog.element.innerHTML = '<button>Close</button>';
        dialog.element.querySelector('button').addEventListener('click', () => {
          dialog.element.close();
          dialog.element.remove();
          closedDialogs.push(dialog); // The leak: without this line, the test passes
        });
        document.body.append(dialog.element);
        dialog.element.showModal();
      });
    </script>
  `);

  await expectNoRetainedObjects(page, {
    name: 'cart dialog',
    async flow() {
      await page.getByRole('button', {name: 'Open'}).click();
      await page.getByRole('button', {name: 'Close'}).click();
    },
  });
});
```

It fails with this message (shortened):

```text
Error: cart dialog retains objects:
NodeList: 49 retained, +40 over 10 repetitions (+4 per repetition)
detached DOM nodes: 22 retained, +20 over 10 repetitions (+2 per repetition)
...
<dialog>: 11 retained, +10 over 10 repetitions (+1 per repetition)
CartDialog: 11 retained, +10 over 10 repetitions (+1 per repetition)
...
Snapshot before: .../cart-dialog-before.heapsnapshot
Snapshot after: .../cart-dialog-after.heapsnapshot
```

The largest growth comes first. One leaked object often drags others along, so look for the class of your own code, here `CartDialog`.

| Option | Default | Description |
|--------|---------|-------------|
| `name` | required | Label of the check. It is printed and stored as you give it, and the output files are named after it, so use a different one for each check in a test. |
| `flow` | required | The actions to repeat. It leaves the page as it found it, e.g. opens **and** closes a dialog, and waits until that is done. It must not reload or navigate the page. |
| `repetitions` | `10` | How often the flow runs between the snapshots, a positive integer. |
| `keepSnapshots` | `false` | Keeps the two snapshots of a check that passes. By default they are deleted, as they hold the [memory of the page](#secrets). A check that fails always keeps them. |

The flow runs `repetitions + 1` times, 11 by default, and each snapshot takes longer the larger the heap is. Raise the timeout with `test.setTimeout()` if the test needs it.

When nothing piles up, the function deletes both snapshots and returns `{repetitions, manifestPath}`. With `keepSnapshots: true`, it keeps them and also returns `snapshotPaths: {before, after}`; without it, `snapshotPaths` is not set. The types `RetentionCheckOptions` and `RetentionCheckResult` are exported.

## How it decides

1. The flow runs once as a warm-up, so caches that the first run fills don't count.
2. The console entries are discarded, garbage is collected and the first snapshot is taken.
3. The flow runs `repetitions` times.
4. The same clean-up again, then the second snapshot.
5. The check fails if `count(after) - count(before) >= repetitions` for any class of JavaScript or native objects, or for the detached DOM nodes of all tags together. All classes are checked, not only the largest.

The rule counts objects per class. It does not track which of them are new, and it does not look at their size.

### What does not count

Chromium and Playwright create objects of their own while a flow runs, also on a page without a leak. Leaving them out is not a looser threshold, as a leak of the page still counts in full:

- **Objects that nothing really holds.** An object counts only if it is reachable from the root of the heap without following a `weak` edge, which does not keep its target alive, and without following an edge out of a `system / AllocationSite` node. V8 keeps a template there for each object literal of code that has warmed up, including Playwright's own scripts: 10 plain `click()` and `fill()` runs on a clean page grew `Object` by 9 to 17 and `Array` by 4 to 9 this way.
- **Native objects of the browser itself**, by their exact name:

  | Name | Why it grows on a clean page |
  |------|------------------------------|
  | `InternalNode` | Internals of Blink without a class of the page, created along with whatever the page does |
  | `PerformanceEventTiming` | The performance timeline buffers an entry per input event |
  | `PerformanceResourceTiming` | The performance timeline buffers an entry per loaded resource |
  | `PerformanceLongAnimationFrameTiming` | The performance timeline buffers an entry per frame that took over 50 ms, as happens on a busy machine |
  | `PerformancePaintTiming` | The paints of the page, which may happen after the first snapshot |
  | `LargestContentfulPaint` | An entry per larger element painted, which depends on when the page paints |
  | `InteractionContentfulPaint` | The same for the paints that follow an interaction |
  | `LayoutShift` | The performance timeline buffers an entry per layout shift |
  | `LayoutShiftAttribution` | The elements that moved in such an entry |
  | `DOMRectReadOnly` | Where such an element was before and after. Left out only while nothing but a native `LayoutShiftAttribution` holds it |
  | `blink::UndoStep` | The undo history of a text field keeps a step per edit, so every `fill()` or key press adds one |
  | `blink::SetCharacterDataCommand` | The replaced text in an undo step |
  | `blink::InsertIntoTextNodeCommand` | The typed text in an undo step |
  | `blink::DeleteFromTextNodeCommand` | The deleted text in an undo step |
  | `blink::HeapVectorBacking<cppgc::internal::BasicMember<blink::SimpleEditCommand, cppgc::internal::StrongMemberTag, cppgc::internal::DijkstraWriteBarrierPolicy>>` | The list of edits in an undo step |
  | `blink::NetworkResourcesData::ResourceData` | The network inspector that Playwright turns on keeps an entry per request |
  | `blink::ComputedStyle` | Styles that Blink shares between elements, added and dropped as elements appear |
  | `system / WeakArrayList` | Lists of weak references of V8, which grow with the scripts and handles of Playwright |
  | `system / PropertyArray` | Storage of the further properties of an object, which counts by its own class; V8 allocates some of its own |
  | `system / RegExpDataWrapper` | Compiled regular expressions, also those of Playwright's selectors |

  The names with `::` and `system / ` come from newer versions of Chromium, which list them instead of `InternalNode`. Only native objects with these exact names are left out: a class of the page that shares one, such as its own `LayoutShift`, counts, and so does any other C++ class or V8 internal. A future version of Chromium may need an entry more.

A leak that consists only of these objects is not found.

## When it throws

The check never passes because it could not measure. Besides a found leak (`<name> retains objects:`), it throws on:

| Cause | Message |
|-------|---------|
| `repetitions` is `0`, negative, `NaN` or not an integer | `repetitions must be a positive integer, got <value>` |
| `name` is empty | `name must not be empty` |
| The browser is not Chromium | `heap snapshots are Chromium only, no CDP session for the page` |
| The page reloads or navigates after the warm-up | `page reloaded or navigated; JS context replaced, so the snapshots cannot be compared` |
| The page is closed, before or by the flow | `page closed; it has to stay open until the check is done` |
| A snapshot cannot be written | `could not write heap snapshot <path>: <reason>` |
| A snapshot file is gone or cannot be read | `could not read heap snapshot <path>: <reason>` |
| A snapshot is too large, see [Limits](#limits) | `could not read heap snapshot <path>: too large to read as one string` |
| A snapshot cannot be deleted after the check passed | `could not delete heap snapshot <path>: <reason>` |
| A snapshot is empty, truncated or not parsable | `<path>: heap snapshot is missing, truncated or not parsable` |

An error of the flow itself, such as a timeout of a locator, is thrown unchanged, unless the page is closed by then.

## Output files

The files are in the output folder of the test (`test-results/<test>/`), named after `name` in lower case with `-` for everything but letters and digits, or `check` if nothing is left:

- `cart-dialog-before.heapsnapshot` and `cart-dialog-after.heapsnapshot`: the snapshots, which open in the Memory panel of the Chrome DevTools. Load both and pick **Comparison** to see what holds the new objects.
- `cart-dialog-manifest.json`: `{name, repetitions, browserVersion}`. It holds no data of the page.

| The check | leaves |
|-----------|--------|
| passes | the manifest |
| passes with `keepSnapshots: true` | the manifest and both snapshots |
| finds a leak | the manifest and both snapshots, whose paths are in the message |
| throws for another reason, or the test times out | whatever was written by then, which may be both snapshots |

They are written with mode `0600`, so only you can read them (Windows ignores this), and never attached to the test report. A check deletes only its own snapshots, and only once it has passed: if the test fails after that, they are gone. Names that differ only in case or punctuation, like `a/b` and `a b`, overwrite each other's files within a test.

### Secrets

- **A snapshot holds the memory of the page**: tokens, form values, user data. A check that passes deletes its snapshots, but any failure or timeout leaves the memory of the page in `test-results/`, and so does `keepSnapshots: true`. Uploading that folder, e.g. as a CI artifact, as many workflows do, sends the memory off the machine: exclude `**/*.heapsnapshot`. Don't commit the files either.
- **Messages print names, not contents.** A DOM node is cut to its tag (`<div data-token="...">` becomes `<div>`), the URL of a class is removed, and a name of an unknown shape becomes `[unreadable name]`. The names of constructors and custom elements are printed as they are, and so is `name`: don't put anything sensitive in them.

## Limits

A passed check is no proof that the page has no leak. It does not see:

- **Workers.** Dedicated, shared and service workers have heaps of their own, which are not in the snapshot of the page.
- **Iframes in a process of their own.** The snapshot covers the process of the page. A cross-site iframe has its own process when Chromium runs with site isolation, and a leak in it then passes. Playwright turns site isolation off by default, so iframes usually are in the snapshot. Only the page itself is watched for a reload, not its iframes.
- **Strings, numbers and entries of a collection.** They are no objects of a class: a string pushed to an array, or a string set in a `Map`, on every repetition passes.
- **Leaks below one object per repetition**, e.g. one object every second time. More repetitions don't help, as the limit rises with them; let the flow do the leaking action more than once.
- **Growth in size without growth in count**, such as one array or buffer that keeps getting larger.
- **A leak offset by equal frees of the same class.** Ten leaked `Row` objects are not seen if ten older ones are freed in the meantime.
- **Leaks of [excluded objects](#what-does-not-count).**

Some leaks are found but hard to attribute:

- **Generic objects.** Leaked object literals and arrays are reported as `Object` and `Array`, a closure as `system / Context`, an event listener as `EventListener`. The snapshots tell which ones.
- **Minified builds.** Classes have the names of the bundle, such as `e`, and classes without a name are counted as `Object`. Check a build that keeps names (`keepNames` of esbuild, `keep_classnames` of Terser).

It can also fail, or not run, without a leak in the page:

- **Undisposed handles.** A `JSHandle` or `ElementHandle` keeps its object alive, so a flow that calls `page.$()` or `evaluateHandle()` retains one per repetition. Use locators, or `dispose()` each handle.
- **Work that is still running.** A pending request or `setTimeout` that holds an object at the end of the flow counts. Wait for it in the flow.
- **Caches that are still filling.** One entry per repetition looks like a leak until the cache is full. Fill it before the check, or use more repetitions than it has room for.
- **The size of a snapshot.** Each file has to fit into one JavaScript string, about 512 MB in Node.js on 64-bit systems. A larger one throws.
- **Chromium only.** A leak that shows only in Firefox or WebKit needs other tools.
- **Modal dialogs removed while open.** Chromium 133, which Playwright 1.50.0 installs, keeps a dialog opened with `showModal()` that is removed without `close()`, so the check fails on `<dialog>`. Call `close()` before `remove()`.
- **Edits that remove nodes.** On Playwright 1.66.1, e.g. Enter in a textarea or `contenteditable` fails on `Text` and `<br>`.

## Look deeper with Heap Analysis

The snapshots name a class, not the line of code that keeps it. [Heap Analysis](https://heap-analysis.ttnr.me/) is a hosted service, used by a coding agent over MCP, that compares two snapshots and names what holds the new memory. This package never uploads anything and has no client for it; handing over the two files is your decision, as they hold the [memory of the page](#secrets). A check that found a leak has left both files; for one that passes, set `keepSnapshots: true`:

1. Connect your agent to the MCP server `https://heap-analysis.ttnr.me/mcp` as its [agent guide](https://heap-analysis.ttnr.me/agent-guide.md) describes, sign in and create a project.
2. Ask the agent to upload and compare the two files, `...-before.heapsnapshot` as the baseline and `...-after.heapsnapshot` as the modified one. The guide lists the steps: `start_upload` for each file, which returns the command to run, then `compare_heaps`, `get_analysis` until it has ended, and `list_leak_suspects`.

The service has its own limits on file size and usage: 250 MB per file on its Free plan, less than this package can read. The tools and limits are documented in its [llms.txt](https://heap-analysis.ttnr.me/llms.txt), which outranks this section.

## License

[MIT](LICENSE)
