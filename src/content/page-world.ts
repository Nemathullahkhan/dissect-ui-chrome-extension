// Runs in the page world so it can see React's fiber properties.
// The extension UI cannot: content scripts have a separate JavaScript realm.

const DISECT_SOURCE_EVENT = '__disect_read_source__';

type PageSource = {
  stack: string | null;
  path: string | null;
  fullPath: string | null;
  line: number | null;
};

const EMPTY_SOURCE: PageSource = { stack: null, path: null, fullPath: null, line: null };

function parseDebugStack(stack: string | undefined): { fileName: string; lineNumber: number } | null {
  if (!stack) return null;
  const re = /(https?:\/\/[^\s)]+|\/[^\s)]+\.(?:tsx|ts|jsx|js)):(\d+):(\d+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(stack))) {
    const fileName = match[1];
    if (/node_modules|react-dom|react-jsx|react-refresh|@vite\/client|@react-refresh/.test(fileName)) continue;
    return { fileName, lineNumber: Number(match[2]) };
  }
  return null;
}

function sourceFromFiber(fiber: any): { fileName: string; lineNumber: number | null } | null {
  if (fiber?._debugSource?.fileName) {
    return { fileName: fiber._debugSource.fileName, lineNumber: fiber._debugSource.lineNumber ?? null };
  }
  const fromStack = parseDebugStack(fiber?._debugStack?.stack);
  if (fromStack) return fromStack;
  const owner = fiber?._debugOwner;
  if (owner?._debugSource?.fileName) {
    return { fileName: owner._debugSource.fileName, lineNumber: owner._debugSource.lineNumber ?? null };
  }
  return parseDebugStack(owner?._debugStack?.stack);
}

function getFiber(el: Element): any {
  const key = Object.getOwnPropertyNames(el).find(
    (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
  );
  return key ? (el as any)[key] : null;
}

function cleanFileName(fileName: string): string {
  let raw = fileName.split('?')[0];
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    try {
      raw = decodeURIComponent(new URL(raw).pathname);
    } catch {
      // Keep the raw URL path when it cannot be parsed.
    }
  }
  if (raw.startsWith('/@fs/')) raw = raw.slice(4);
  if (raw.startsWith('file://')) raw = raw.slice('file://'.length);
  return raw;
}

function readReactSource(el: Element): PageSource {
  let node: Element | null = el;
  let fiber: any = null;
  while (node && !fiber) {
    fiber = getFiber(node);
    node = node.parentElement;
  }
  if (!fiber) return EMPTY_SOURCE;

  const components: string[] = [];
  let path: string | null = null;
  let fullPath: string | null = null;
  let line: number | null = null;
  let current = fiber;

  while (current) {
    if (current.type && typeof current.type === 'function') {
      const name = current.type.name || current.type.displayName;
      if (name && name !== 'Anonymous' && name.length > 2 && !name.startsWith('_')) {
        components.push(name);
      }
    }
    if (!path) {
      const source = sourceFromFiber(current);
      if (source?.fileName) {
        const raw = cleanFileName(String(source.fileName));
        fullPath = raw;
        const srcIndex = raw.indexOf('/src/');
        path = srcIndex !== -1 ? raw.slice(srcIndex + 1) : raw.split('/').slice(-3).join('/');
        line = source.lineNumber;
      }
    }
    current = current.return;
  }

  return {
    stack: components.length > 0 ? components.reverse().join(' > ') : null,
    path,
    fullPath,
    line,
  };
}

document.addEventListener(DISECT_SOURCE_EVENT, (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  let result = EMPTY_SOURCE;
  try {
    result = readReactSource(target);
  } catch {
    result = EMPTY_SOURCE;
  }
  target.setAttribute('data-disect-source', JSON.stringify(result));
}, true);
