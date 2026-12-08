// src/content/index.ts

// --- TYPES ---
interface Annotation {
  id: number;
  selector: string;
  tag: string;
  classes: string;
  text: string;
  componentStack: string | null;
  sourcePath: string | null;
  lineNumber: number | null;
  note: string;
  workType: string;
  priority: string;
  type: 'note' | 'move';
  moveData?: { x: number, y: number, overSelector: string };
}

// --- STATE ---
let isActive = true; 
let activeTool: 'select' | 'move' = 'select';
let markersHidden = false;
let animationsPaused = false;
let hoveredEl: HTMLElement | null = null;
let originalOutline = '';
let currentPageUrl = window.location.origin + window.location.pathname;
let annotations: Annotation[] = [];

// Drag State for Element moving
let draggedEl: HTMLElement | null = null;
let startX = 0;
let startY = 0;
let currentDiffX = 0;
let currentDiffY = 0;
let originalTransform = '';
let originalPosition = '';

// Drag State for Toolbar moving
let isDraggingToolbar = false;
let toolbarStartX = 0;
let toolbarStartY = 0;

// --- UTILS ---
type ReactSource = { stack: string | null; path: string | null; fullPath: string | null; line: number | null };
const EMPTY_SOURCE: ReactSource = { stack: null, path: null, fullPath: null, line: null };

function readDomSource(el: HTMLElement): ReactSource | null {
  let node: HTMLElement | null = el;
  while (node && node !== document.documentElement) {
    const componentPath = node.getAttribute('data-component-path');
    const lineAttr = node.getAttribute('data-component-line');
    if (componentPath) {
      const parsedLine = lineAttr ? Number(lineAttr) : NaN;
      return {
        stack: null,
        path: componentPath,
        fullPath: componentPath,
        line: Number.isFinite(parsedLine) ? parsedLine : null,
      };
    }
    const lovId = node.getAttribute('data-lov-id');
    if (lovId) {
      const match = lovId.match(/^(.*):(\d+):(\d+)$/);
      if (match) {
        return { stack: null, path: match[1], fullPath: match[1], line: Number(match[2]) };
      }
    }
    node = node.parentElement;
  }
  return null;
}

function readPageSource(el: HTMLElement): ReactSource {
  try {
    el.dispatchEvent(new CustomEvent('__disect_read_source__', { bubbles: true }));
    const raw = el.getAttribute('data-disect-source');
    el.removeAttribute('data-disect-source');
    if (!raw) return EMPTY_SOURCE;
    const parsed = JSON.parse(raw) as Partial<ReactSource>;
    return {
      stack: parsed.stack ?? null,
      path: parsed.path ?? null,
      fullPath: parsed.fullPath ?? null,
      line: typeof parsed.line === 'number' ? parsed.line : null,
    };
  } catch {
    return EMPTY_SOURCE;
  }
}

function getReactStack(el: HTMLElement): ReactSource {
  const dom = readDomSource(el);
  const page = readPageSource(el);
  if (page.path) return page;
  if (dom) return { ...page, path: dom.path, fullPath: page.fullPath || dom.fullPath, line: dom.line };
  return page.stack ? page : EMPTY_SOURCE;
}

function buildSelector(el: HTMLElement): string {
  if (el.id) return `#${CSS.escape(el.id)}`;
  const parts: string[] = [];
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body) {
    let part = cur.tagName.toLowerCase();
    if (cur.id) {
      part = `#${CSS.escape(cur.id)}`;
      parts.unshift(part);
      break;
    }
    const parent = cur.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName);
      if (siblings.length > 1) {
        part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
      }
    }
    parts.unshift(part);
    cur = parent;
  }
  return parts.join(' > ');
}

function generatePromptText(): string {
  let prompt = `# UI Changes for ${window.location.pathname}\n\n`;
  annotations.forEach(ann => {
    prompt += `## ${ann.id}. Element: ${ann.tag}\n`;
    if (ann.workType) prompt += `Type: ${ann.workType}\n`;
    if (ann.priority) prompt += `Priority: ${ann.priority}\n`;
    prompt += `Task: ${ann.note}\n\n`;
    prompt += `- Selector: \`${ann.selector}\`\n`;
    if (ann.componentStack) prompt += `- React component: \`${ann.componentStack}\`\n`;
    if (ann.sourcePath) prompt += `- Source: @${ann.sourcePath}${ann.lineNumber ? `:${ann.lineNumber}` : ''}\n`;
    if (ann.classes) prompt += `- Classes: \`${ann.classes}\`\n`;
    if (ann.type === 'move' && ann.moveData) {
      prompt += `- Move details: Moved ${ann.moveData.x > 0 ? 'right' : 'left'} ${Math.abs(ann.moveData.x)}px, ${ann.moveData.y > 0 ? 'down' : 'up'} ${Math.abs(ann.moveData.y)}px. Target: \`${ann.moveData.overSelector}\`\n`;
    }
    prompt += `\n---\n\n`;
  });
  return prompt;
}

// --- UI CREATION ---
function createUI() {
  const host = document.createElement('div');
  host.id = '__disect_ui_host__';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    .tool-wrapper { position: relative; display: flex; align-items: center; }
    .tool-wrapper:hover::after {
      content: attr(data-tooltip); position: absolute; bottom: 48px; left: 50%; transform: translateX(-50%);
      background: #18181b; color: #fff; padding: 4px 8px; border-radius: 6px;
      font-size: 12px; white-space: nowrap; pointer-events: none;
      border: 1px solid #27272a; box-shadow: 0 4px 12px rgba(0,0,0,0.5);
    }
    
    .hover-tooltip {
      position: fixed; z-index: 2147483647; pointer-events: none;
      background: #2563eb; color: white; font-family: system-ui, sans-serif;
      font-size: 11px; padding: 4px 8px; border-radius: 4px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.3); display: none;
      align-items: center; gap: 6px; font-weight: 500;
    }
    .hover-tooltip svg { width: 12px; height: 12px; opacity: 0.8; }

    .panel-base {
      background: #18181b; color: #cdd6f4; border-radius: 12px;
      font-family: system-ui, sans-serif; font-size: 13px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.6); border: 1px solid #27272a;
    }

    .note-panel {
      position: fixed; bottom: 80px; right: 20px; width: 340px; padding: 16px; display: none;
    }
    .note-panel .header { display: flex; justify-content: space-between; margin-bottom: 4px; color: #fff; font-weight: bold; }
    .note-panel .source-link { 
      font-size: 11px; 
      color: #a1a1aa; 
      margin-bottom: 12px; 
      font-family: monospace; 
      display: block; 
      word-break: break-all;
      line-height: 1.4;
    }
    .note-panel .source-link a {
      color: #a1a1aa; 
      text-decoration: none; 
      border-bottom: 1px dotted #a1a1aa;
    }
    .note-panel .source-link a:hover { color: #fff; border-bottom-color: #fff; }
    textarea { width: 100%; height: 60px; margin-bottom: 8px; background: #27272a; border: 1px solid #3f3f46; border-radius: 6px; color: #fff; padding: 8px; resize: none; box-sizing: border-box; font-family: inherit; }
    .controls { display: flex; gap: 8px; justify-content: flex-end; }
    button { background: #2563eb; color: #fff; border: none; padding: 6px 12px; border-radius: 6px; cursor: pointer; font-weight: 600; }
    button.cancel { background: #3f3f46; color: #fff; }
    button.remove-btn { background: transparent; border: 1px solid #3f3f46; color: #a1a1aa; font-size: 11px; padding: 4px 8px; margin-top: 8px; }
    .dropdown-item:hover { background: #3f3f46; }

    .review-modal {
      position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
      width: 500px; max-height: 85vh; display: none; flex-direction: column; z-index: 2147483648;
    }
    .modal-header { padding: 16px; border-bottom: 1px solid #27272a; display: flex; justify-content: space-between; align-items: center; font-weight: bold; color: #fff; }
    .modal-body { padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .review-item { background: #27272a; border-radius: 8px; padding: 12px; }
    .review-item .item-header { font-size: 12px; color: #a1a1aa; margin-bottom: 8px; display: flex; align-items: center; gap: 8px; }
    .review-item .item-header span.num { background: #2563eb; color: white; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; font-weight: bold; }
    .review-item .item-note { background: #18181b; padding: 10px; border-radius: 6px; border: 1px solid #3f3f46; color: #e4e4e7; }
    .prompt-preview { background: #09090b; padding: 12px; border-radius: 8px; border: 1px solid #27272a; font-family: monospace; font-size: 12px; color: #a1a1aa; white-space: pre-wrap; margin-top: 16px; }
    .modal-footer { padding: 16px; border-top: 1px solid #27272a; display: flex; justify-content: flex-end; }

    .toolbar {
      position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
      background: #18181b; padding: 6px; border-radius: 12px;
      display: flex; align-items: center; gap: 4px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.4); z-index: 2147483647;
      font-family: system-ui, sans-serif; border: 1px solid #27272a;
    }
    .tool-btn {
      background: transparent; color: #a1a1aa; border: none; width: 36px; height: 36px;
      display: flex; align-items: center; justify-content: center; border-radius: 8px;
      cursor: pointer; transition: all 0.2s;
    }
    .tool-btn:hover { background: #27272a; color: #fff; }
    .tool-btn.active { background: #2563eb; color: #fff; }
    .tool-btn.danger { color: #f87171; }
    .tool-btn.danger:hover { background: #451a1a; color: #fca5a5; }
    .drag-handle { cursor: grab; }
    .drag-handle:active { cursor: grabbing; }
    .review-btn {
      background: #fff; color: #000; border: none; height: 36px;
      padding: 0 12px; border-radius: 8px; font-weight: 600; font-size: 13px;
      display: flex; align-items: center; gap: 8px; cursor: pointer;
    }
    .badge { background: #18181b; color: #fff; padding: 2px 6px; border-radius: 10px; font-size: 11px; }
    .divider { width: 1px; height: 24px; background: #27272a; margin: 0 4px; }
  `;
  shadow.appendChild(style);

  const tooltip = document.createElement('div');
  tooltip.className = 'hover-tooltip';
  tooltip.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/></svg>
    <span id="tooltip-text"></span>
  `;
  shadow.appendChild(tooltip);

  const panel = document.createElement('div');
  panel.className = 'note-panel panel-base';
  panel.innerHTML = `
  <div class="header">
    <span id="target-info">Element</span>
    <span id="close-panel" style="cursor:pointer;">✕</span>
  </div>
  <div id="target-source" class="source-link"></div>
  
  <textarea id="note-input" placeholder="What should change?"></textarea>
  
  <div style="display: flex; gap: 8px; margin-bottom: 12px;">
    <div class="custom-select" id="work-type-select" style="flex: 1; background: #27272a; border: 1px solid #3f3f46; border-radius: 6px; padding: 6px 10px; color: #e4e4e7; font-size: 12px; cursor: pointer; position: relative; display: flex; justify-content: space-between; align-items: center; user-select: none;">
      <span id="work-type-label">Select type of work</span>
      <span>▾</span>
      <div class="dropdown-menu" id="work-type-menu" style="position: absolute; top: 100%; left: 0; width: 100%; margin-top: 4px; background: #27272a; border: 1px solid #3f3f46; border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.5); display: none; flex-direction: column; z-index: 2147483647;">
        <div class="dropdown-item" data-val="Fix" style="padding: 8px 12px; font-size: 12px; cursor: pointer;">Fix</div>
        <div class="dropdown-item" data-val="Change" style="padding: 8px 12px; font-size: 12px; cursor: pointer;">Change</div>
        <div class="dropdown-item" data-val="Question" style="padding: 8px 12px; font-size: 12px; cursor: pointer;">Question</div>
        <div class="dropdown-item" data-val="Approve" style="padding: 8px 12px; font-size: 12px; cursor: pointer;">Approve</div>
      </div>
    </div>

    <div class="custom-select" id="priority-select" style="flex: 1; background: #27272a; border: 1px solid #3f3f46; border-radius: 6px; padding: 6px 10px; color: #e4e4e7; font-size: 12px; cursor: pointer; position: relative; display: flex; justify-content: space-between; align-items: center; user-select: none;">
      <span id="priority-label">Select priority</span>
      <span>▾</span>
      <div class="dropdown-menu" id="priority-menu" style="position: absolute; top: 100%; left: 0; width: 100%; margin-top: 4px; background: #27272a; border: 1px solid #3f3f46; border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.5); display: none; flex-direction: column; z-index: 2147483647;">
        <div class="dropdown-item" data-val="Blocking" style="padding: 8px 12px; font-size: 12px; cursor: pointer;">Blocking</div>
        <div class="dropdown-item" data-val="Important" style="padding: 8px 12px; font-size: 12px; cursor: pointer;">Important</div>
        <div class="dropdown-item" data-val="Suggestion" style="padding: 8px 12px; font-size: 12px; cursor: pointer;">Suggestion</div>
      </div>
    </div>
  </div>

  <div class="controls">
    <button class="cancel" id="cancel-btn">Cancel</button>
    <button id="save-btn">Add</button>
  </div>
`;
  shadow.appendChild(panel);

  const modal = document.createElement('div');
  modal.className = 'review-modal panel-base';
  modal.innerHTML = `
    <div class="modal-header">
      <span>Comments and screenshots</span>
      <span id="close-modal" style="cursor:pointer;">✕</span>
    </div>
    <div class="modal-body" id="modal-list"></div>
    <div class="modal-footer">
      <button id="modal-copy-btn">Copy Prompt</button>
    </div>
  `;
  shadow.appendChild(modal);

  // ADDED CLOSE BUTTON BACK TO TOOLBAR
  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  toolbar.innerHTML = `
    <div class="tool-btn drag-handle" id="drag-handle">⋮⋮</div>
    <div class="tool-wrapper" data-tooltip="Annotate">
      <button class="tool-btn active" id="btn-select"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/></svg></button>
    </div>
    <div class="tool-wrapper" data-tooltip="Move Element (Drag & Drop)">
      <button class="tool-btn" id="btn-move"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v7m0 6v7M2 12h7m6 0h7"/></svg></button>
    </div>
    <div class="tool-wrapper" data-tooltip="Pause Animations">
      <button class="tool-btn" id="btn-pause"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg></button>
    </div>
    <div class="tool-wrapper" data-tooltip="Hide Markers">
      <button class="tool-btn" id="btn-hide"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>
    </div>
    <div class="divider"></div>
    <div class="tool-wrapper" data-tooltip="Copy Prompt">
      <button class="tool-btn" id="btn-copy"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>
    </div>
    <button class="review-btn" id="btn-review">Review <span class="badge" id="review-count">0</span></button>
    <div class="tool-wrapper" data-tooltip="Clear All">
      <button class="tool-btn danger" id="btn-delete"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
    </div>
    <div class="divider"></div>
    <div class="tool-wrapper" data-tooltip="Settings">
      <button class="tool-btn" id="btn-settings"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6"/></svg></button>
    </div>
    <div class="tool-wrapper" data-tooltip="Close">
      <button class="tool-btn" id="btn-close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
    </div>
  `;
  shadow.appendChild(toolbar);

  const settingsModal = document.createElement('div');
  settingsModal.className = 'settings-modal panel-base';
  settingsModal.style.cssText = "position: fixed; width: 320px; display: none; flex-direction: column; z-index: 2147483648;";
  settingsModal.innerHTML = `
    <div class="modal-header" style="padding: 16px; border-bottom: 1px solid #27272a; display: flex; justify-content: space-between; align-items: center; font-weight: bold; color: #fff;">
      <span>Output detail</span>
      <div style="display: flex; align-items: center; gap: 8px;">
        <div style="background: #27272a; padding: 4px 8px; border-radius: 6px; font-size: 12px; cursor:pointer;">Standard ▾</div>
        <span id="close-settings" style="cursor:pointer; color: #a1a1aa; font-size: 16px;">✕</span>
      </div>
    </div>
    
    <div style="padding: 16px; font-size: 13px; color: #cdd6f4;">
      <div style="font-weight: bold; margin-bottom: 8px;">Source file paths</div>
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <span style="font-family: monospace; font-size: 12px; color: #a1a1aa;">- Source: @src/Button.jsx<br>&nbsp;&nbsp;line: 12</span>
        <div style="background: #27272a; padding: 4px 8px; border-radius: 6px; font-size: 12px; cursor:pointer;">Relative ▾</div>
      </div>

      <div style="font-weight: bold; margin-bottom: 8px; margin-top: 16px;">Marker colour</div>
      <div style="display: flex; gap: 8px; margin-bottom: 16px;">
        <div style="width: 20px; height: 20px; border-radius: 50%; background: #2563eb; border: 2px solid #fff;"></div>
        <div style="width: 20px; height: 20px; border-radius: 50%; background: #ef4444;"></div>
        <div style="width: 20px; height: 20px; border-radius: 50%; background: #f59e0b;"></div>
        <div style="width: 20px; height: 20px; border-radius: 50%; background: #22c55e;"></div>
        <div style="width: 20px; height: 20px; border-radius: 50%; background: #a855f7;"></div>
        <div style="width: 20px; height: 20px; border-radius: 50%; background: #71717a;"></div>
      </div>

      <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;"><input type="checkbox" style="accent-color: #2563eb;"> Clear markers after copying</label>
      <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;"><input type="checkbox" checked style="accent-color: #2563eb;"> Block clicks on the page while annotating</label>
      <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;"><input type="checkbox" checked style="accent-color: #2563eb;"> Include component names and source files</label>
      <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;"><input type="checkbox" style="accent-color: #2563eb;"> Include the window size</label>
      <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;"><input type="checkbox" style="accent-color: #2563eb;"> Start every prompt with my instructions</label>
      
      <hr style="border: none; border-top: 1px solid #27272a; margin: 12px 0;">
      
      <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;"><input type="checkbox" checked style="accent-color: #2563eb;"> Write page URLs in DASH steps</label>
    </div>
  `;
  shadow.appendChild(settingsModal);

  return { host, shadow, panel, toolbar, modal, tooltip, settingsModal };
}

const ui = createUI();
document.body.appendChild(ui.host);

// --- DROPDOWN LOGIC ---
let selectedWorkType = 'Fix';
let selectedPriority = 'Important';

function setupDropdown(selectId: string, menuId: string, labelId: string, onSelect: (val: string) => void) {
  const select = ui.shadow.getElementById(selectId)!;
  const menu = ui.shadow.getElementById(menuId)!;
  const label = ui.shadow.getElementById(labelId)!;

  select.addEventListener('click', (e) => {
    e.stopPropagation();
    ui.shadow.querySelectorAll('.dropdown-menu').forEach(m => {
      if (m !== menu) (m as HTMLElement).style.display = 'none';
    });
    menu.style.display = menu.style.display === 'flex' ? 'none' : 'flex';
  });

  menu.querySelectorAll('.dropdown-item').forEach(item => {
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      const val = item.getAttribute('data-val')!;
      label.textContent = val;
      menu.style.display = 'none';
      onSelect(val);
    });
  });
}

setupDropdown('work-type-select', 'work-type-menu', 'work-type-label', (val) => { selectedWorkType = val; });
setupDropdown('priority-select', 'priority-menu', 'priority-label', (val) => { selectedPriority = val; });

ui.shadow.addEventListener('click', () => {
  ui.shadow.querySelectorAll('.dropdown-menu').forEach(m => {
    (m as HTMLElement).style.display = 'none';
  });
});

// --- HOVER TOOLTIP LOGIC ---
function updateTooltip(el: HTMLElement, e: MouseEvent) {
  const tagName = el.tagName.toLowerCase();
  const classes = typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : '';
  const text = el.textContent?.trim().slice(0, 30) || '';
  const { stack } = getReactStack(el);
  const componentName = stack ? stack.split(' > ').pop() : '';

  let label = `${tagName}${classes}`;
  if (text) label += ` "${text}"`;
  if (componentName) label += ` · ${componentName}`;

  const textEl = ui.shadow.getElementById('tooltip-text')!;
  textEl.textContent = label;

  ui.tooltip.style.display = 'flex';
  ui.tooltip.style.left = `${e.clientX + 15}px`;
  ui.tooltip.style.top = `${e.clientY + 15}px`;
}

// --- TOOLBAR LOGIC ---
function updateToolbar() {
  (ui.shadow.getElementById('review-count') as HTMLElement).textContent = annotations.length.toString();
  ui.toolbar.style.display = 'flex';
}

const dragHandle = ui.shadow.getElementById('drag-handle')!;
const toolbarEl = ui.toolbar;

dragHandle.addEventListener('mousedown', (e) => {
  isDraggingToolbar = true;
  const rect = toolbarEl.getBoundingClientRect();
  toolbarEl.style.transform = 'none';
  toolbarEl.style.left = `${rect.left}px`;
  toolbarEl.style.top = `${rect.top}px`;
  toolbarEl.style.bottom = 'auto';
  
  toolbarStartX = e.clientX - rect.left;
  toolbarStartY = e.clientY - rect.top;
});

document.addEventListener('mousemove', (e) => {
  if (!isDraggingToolbar) return;
  toolbarEl.style.left = `${e.clientX - toolbarStartX}px`;
  toolbarEl.style.top = `${e.clientY - toolbarStartY}px`;
  if (settingsModal.style.display === 'flex') placeSettingsAboveToolbar();
});

document.addEventListener('mouseup', () => {
  isDraggingToolbar = false;
});

const reviewModal = ui.modal;
const settingsModal = ui.shadow.querySelector('.settings-modal') as HTMLElement;

function placeSettingsAboveToolbar() {
  const rect = ui.toolbar.getBoundingClientRect();
  const width = 320;
  const gap = 8;
  const center = rect.left + rect.width / 2;
  const left = Math.min(Math.max(center - width / 2, 8), window.innerWidth - width - 8);
  settingsModal.style.top = 'auto';
  settingsModal.style.bottom = `${window.innerHeight - rect.top + gap}px`;
  settingsModal.style.left = `${left}px`;
  settingsModal.style.transform = 'none';
}

ui.shadow.getElementById('btn-settings')!.addEventListener('click', () => {
  placeSettingsAboveToolbar();
  settingsModal.style.display = 'flex';
});

ui.shadow.getElementById('close-settings')!.addEventListener('click', () => {
  settingsModal.style.display = 'none';
});

const modalList = ui.shadow.getElementById('modal-list')!;

ui.shadow.getElementById('btn-review')!.addEventListener('click', () => {
  if (annotations.length === 0) return alert('No annotations yet.');
  
  reviewModal.style.display = 'flex';
  modalList.innerHTML = '';

  annotations.forEach((ann, index) => {
    const div = document.createElement('div');
    div.className = 'review-item';
    div.innerHTML = `
      <div class="item-header">
        <span class="num">${ann.id}</span>
        <span>${ann.tag}${ann.classes ? '.' + ann.classes.split(' ')[0] : ''}</span>
      </div>
      <div style="font-size: 11px; color: #71717a; margin-bottom: 8px;">
        ${ann.sourcePath ? `Open ${ann.sourcePath}${ann.lineNumber ? `:${ann.lineNumber}` : ''}` : 'No source path'}
        ${ann.workType || ann.priority ? ` · ${[ann.workType, ann.priority].filter(Boolean).join(' · ')}` : ''}
      </div>
      <div class="item-note">${ann.note}</div>
      <button class="remove-btn" data-index="${index}">Remove</button>
    `;
    modalList.appendChild(div);
  });

  modalList.querySelectorAll('.remove-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const index = parseInt((e.target as HTMLElement).getAttribute('data-index')!);
      annotations.splice(index, 1);
      annotations.forEach((a, i) => a.id = i + 1);
      
      saveAnnotations();
      redrawMarkers();
      updateToolbar();
      ui.shadow.getElementById('btn-review')!.dispatchEvent(new Event('click'));
    });
  });

  const preview = document.createElement('div');
  preview.className = 'prompt-preview';
  preview.textContent = generatePromptText();
  modalList.appendChild(preview);
});

ui.shadow.getElementById('close-modal')!.addEventListener('click', () => {
  reviewModal.style.display = 'none';
});

ui.shadow.getElementById('modal-copy-btn')!.addEventListener('click', async () => {
  await navigator.clipboard.writeText(generatePromptText());
  const btn = ui.shadow.getElementById('modal-copy-btn') as HTMLButtonElement;
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = 'Copy Prompt'; }, 1500);
});

function openNotePanel(target: HTMLElement, type: 'note' | 'move', moveData?: any) {
  const { stack, path, fullPath, line } = getReactStack(target);
  const classes = typeof target.className === 'string' ? target.className : '';
  const tagName = target.tagName.toLowerCase();
  
  // Clean up the text (only take the very first text node to avoid duplicates)
  let rawText = '';
  for (const node of Array.from(target.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      rawText = node.textContent.trim();
      break;
    }
  }
  if (!rawText && target.textContent) {
    rawText = target.textContent.trim();
  }
  
  const displayText = rawText ? ` "${rawText.slice(0, 30)}${rawText.length > 30 ? '...' : ''}"` : '';

  const infoEl = ui.shadow.getElementById('target-info')!;
  const sourceEl = ui.shadow.getElementById('target-source')!;
  
  // Header: div.flex "What we do..."
  infoEl.textContent = `${tagName}${classes ? '.' + classes.split(' ')[0] : ''}${displayText}`;
  
  sourceEl.replaceChildren();
  if (path) {
    const isAbsolute = !!fullPath && fullPath.startsWith('/') && !fullPath.startsWith('/src/');
    const editorTarget = isAbsolute && fullPath ? fullPath : path;
    const lineLabel = line ? `:${line}` : '';
    const link = document.createElement('a');
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.href = `vscode://file/${editorTarget.replace(/^\//, '')}${lineLabel || ':1'}`;
    link.textContent = `Open ${path}${lineLabel}`;
    if (isAbsolute && fullPath) link.title = `Open ${fullPath}${lineLabel} in your editor`;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const spec = `${editorTarget}:${line || 1}:1`;
      const openProtocol = () => {
        const anchor = document.createElement('a');
        anchor.href = link.href;
        anchor.target = '_blank';
        anchor.rel = 'noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      };
      fetch(`/__open-in-editor?file=${encodeURIComponent(spec)}`)
        .then((res) => { if (!res.ok) openProtocol(); })
        .catch(openProtocol);
    });
    sourceEl.appendChild(link);
  } else {
    sourceEl.textContent = buildSelector(target);
  }
  sourceEl.style.display = 'block';

  ui.panel.style.display = 'block';
  const noteInput = ui.shadow.getElementById('note-input') as HTMLTextAreaElement;
  
  if (type === 'move' && moveData) {
    noteInput.value = `Move this element ${moveData.x > 0 ? 'right' : 'left'} by ${Math.abs(moveData.x)}px and ${moveData.y > 0 ? 'down' : 'up'} by ${Math.abs(moveData.y)}px.`;
  } else {
    noteInput.value = '';
  }
  noteInput.focus();

  selectedWorkType = 'Fix';
  selectedPriority = 'Important';
  ui.shadow.getElementById('work-type-label')!.textContent = 'Select type of work';
  ui.shadow.getElementById('priority-label')!.textContent = 'Select priority';

  const close = () => { ui.panel.style.display = 'none'; };
  ui.shadow.getElementById('close-panel')!.onclick = close;
  ui.shadow.getElementById('cancel-btn')!.onclick = () => {
    if (type === 'move') {
      target.style.transform = originalTransform;
      target.style.position = originalPosition;
    }
    close();
  };

  const saveBtn = ui.shadow.getElementById('save-btn') as HTMLButtonElement;
  const newSave = saveBtn.cloneNode(true) as HTMLButtonElement;
  saveBtn.replaceWith(newSave);

  newSave.addEventListener('click', () => {
    const note = noteInput.value.trim();
    if (!note && type === 'note') return close();

    const newAnn: Annotation = {
      id: annotations.length + 1,
      selector: buildSelector(target),
      tag: tagName,
      classes: classes,
      text: target.textContent?.slice(0, 100) || '',
      componentStack: stack,
      sourcePath: path,
      lineNumber: line,
      note: note || 'Moved element',
      workType: selectedWorkType,
      priority: selectedPriority,
      type: type,
      moveData: moveData
    };

    annotations.push(newAnn);
    saveAnnotations();
    redrawMarkers();
    updateToolbar();
    close();
  });
}
const selectBtn = ui.shadow.getElementById('btn-select')!;
const moveBtn = ui.shadow.getElementById('btn-move')!;

selectBtn.addEventListener('click', () => {
  activeTool = 'select';
  selectBtn.classList.add('active');
  moveBtn.classList.remove('active');
});

moveBtn.addEventListener('click', () => {
  activeTool = 'move';
  moveBtn.classList.add('active');
  selectBtn.classList.remove('active');
});

ui.shadow.getElementById('btn-pause')!.addEventListener('click', (e) => {
  animationsPaused = !animationsPaused;
  (e.currentTarget as HTMLElement).classList.toggle('active', animationsPaused);
  const styleId = '__disect_pause_anim__';
  let styleEl = document.getElementById(styleId);
  if (animationsPaused) {
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.innerHTML = `* { animation-play-state: paused !important; transition: none !important; }`;
      document.head.appendChild(styleEl);
    }
  } else { styleEl?.remove(); }
});

ui.shadow.getElementById('btn-hide')!.addEventListener('click', (e) => {
  markersHidden = !markersHidden;
  (e.currentTarget as HTMLElement).classList.toggle('active', markersHidden);
  document.querySelectorAll('.disect-marker').forEach((m: any) => {
    m.style.display = markersHidden ? 'none' : 'flex';
  });
});

ui.shadow.getElementById('btn-copy')!.addEventListener('click', async () => {
  if (annotations.length === 0) return alert('No notes to copy!');
  await navigator.clipboard.writeText(generatePromptText());
  const btn = ui.shadow.getElementById('btn-copy')!;
  const btnOriginal = btn.innerHTML;
  btn.innerHTML = '<span style="color:#22c55e">✓</span>';
  setTimeout(() => { btn.innerHTML = btnOriginal; }, 1000);
});

ui.shadow.getElementById('btn-delete')!.addEventListener('click', () => {
  if (confirm('Delete all notes on this page?')) {
    annotations = [];
    saveAnnotations();
    redrawMarkers();
    updateToolbar();
    reviewModal.style.display = 'none';
  }
});

// THIS IS THE CLOSE BUTTON LOGIC THAT WAS MISSING
ui.shadow.getElementById('btn-close')!.addEventListener('click', () => {
  deactivate();
  ui.toolbar.style.display = 'none';
  ui.panel.style.display = 'none';
  reviewModal.style.display = 'none';
  settingsModal.style.display = 'none';
  ui.tooltip.style.display = 'none';
  document.querySelectorAll('.disect-marker').forEach(m => m.remove());
  document.getElementById('__disect_pause_anim__')?.remove();
});

// --- INTERACTION HANDLERS ---
function onMouseOver(e: MouseEvent) {
  if (!isActive || draggedEl) return;
  const target = e.target as HTMLElement;
  if (!target || target.closest('#__disect_ui_host__') || target.closest('.disect-marker')) return;

  if (hoveredEl) hoveredEl.style.outline = originalOutline;
  hoveredEl = target;
  originalOutline = target.style.outline;
  target.style.outline = activeTool === 'move' ? '2px dashed #f59e0b' : '2px solid #2563eb';

  if (activeTool === 'select') {
    updateTooltip(target, e);
  }
}

function onMouseOut(e: MouseEvent) {
  if (!isActive || draggedEl) return;
  const target = e.target as HTMLElement;
  if (target === hoveredEl) {
    target.style.outline = originalOutline;
    hoveredEl = null;
    ui.tooltip.style.display = 'none';
  }
}

function onMouseMove(e: MouseEvent) {
  if (isDraggingToolbar) return;

  if (isActive && draggedEl) {
    currentDiffX = e.clientX - startX;
    currentDiffY = e.clientY - startY;
    
    draggedEl.style.transform = `translate(${currentDiffX}px, ${currentDiffY}px)`;
    draggedEl.style.pointerEvents = 'none';
    return;
  }

  if (isActive && hoveredEl && activeTool === 'select') {
    ui.tooltip.style.left = `${e.clientX + 15}px`;
    ui.tooltip.style.top = `${e.clientY + 15}px`;
  }
}

function onMouseDown(e: MouseEvent) {
  if (!isActive || activeTool !== 'move') return;
  const target = e.target as HTMLElement;
  if (!target || target.closest('#__disect_ui_host__')) return;
  
  draggedEl = target;
  startX = e.clientX;
  startY = e.clientY;
  currentDiffX = 0;
  currentDiffY = 0;
  
  originalTransform = draggedEl.style.transform;
  originalPosition = draggedEl.style.position;
  
  draggedEl.style.transition = 'none';
  draggedEl.style.zIndex = '999999';
  draggedEl.style.opacity = '0.8';
  
  e.preventDefault();
}

function onMouseUp(e: MouseEvent) {
  if (!isActive || !draggedEl) return;
  
  const dist = Math.sqrt(currentDiffX * currentDiffX + currentDiffY * currentDiffY);
  
  if (dist > 10) {
    draggedEl.style.pointerEvents = 'none';
    const dropTarget = document.elementFromPoint(e.clientX, e.clientY);
    
    draggedEl.style.pointerEvents = '';
    draggedEl.style.opacity = '';
    draggedEl.style.zIndex = '';

    const validDropTarget = dropTarget && dropTarget !== draggedEl && !dropTarget.closest('#__disect_ui_host__') 
      ? dropTarget : document.body;

    draggedEl.style.position = 'relative';
    draggedEl.style.transform = `translate(${currentDiffX}px, ${currentDiffY}px)`;
    
    openNotePanel(draggedEl, 'move', {
      x: Math.round(currentDiffX),
      y: Math.round(currentDiffY),
      overSelector: buildSelector(validDropTarget as HTMLElement)
    });
  } else {
    draggedEl.style.transform = originalTransform;
    draggedEl.style.position = originalPosition;
    draggedEl.style.pointerEvents = '';
    draggedEl.style.opacity = '';
    draggedEl.style.zIndex = '';
  }
  
  draggedEl = null;
}

function onClick(e: MouseEvent) {
  if (!isActive || activeTool !== 'select') return;
  const target = e.target as HTMLElement;
  if (!target || target.closest('#__disect_ui_host__') || target.closest('.disect-marker')) return;

  e.preventDefault();
  e.stopPropagation();
  if (hoveredEl) hoveredEl.style.outline = originalOutline;

  openNotePanel(target, 'note');
}

// --- ACTIVATION ---
function activate() {
  isActive = true;
  document.addEventListener('mouseover', onMouseOver, true);
  document.addEventListener('mouseout', onMouseOut, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('mousedown', onMouseDown, true);
  document.addEventListener('mousemove', onMouseMove, true);
  document.addEventListener('mouseup', onMouseUp, true);
  ui.toolbar.style.display = 'flex';
}

function deactivate() {
  isActive = false;
  document.removeEventListener('mouseover', onMouseOver, true);
  document.removeEventListener('mouseout', onMouseOut, true);
  document.removeEventListener('click', onClick, true);
  document.removeEventListener('mousedown', onMouseDown, true);
  document.removeEventListener('mousemove', onMouseMove, true);
  document.removeEventListener('mouseup', onMouseUp, true);
  if (hoveredEl) { hoveredEl.style.outline = originalOutline; hoveredEl = null; }
}

// --- STORAGE & MARKERS ---
function saveAnnotations() {
  chrome.storage.local.set({ [currentPageUrl]: annotations });
}

function loadAnnotations() {
  chrome.storage.local.get([currentPageUrl], (result) => {
    if (result[currentPageUrl]) {
      annotations = result[currentPageUrl];
      redrawMarkers();
      updateToolbar();
    }
  });
}

function redrawMarkers() {
  document.querySelectorAll('.disect-marker').forEach((m) => m.remove());
  
  annotations.forEach((ann) => {
    const el = document.querySelector(ann.selector) as HTMLElement;
    if (!el) return;
    
    const marker = document.createElement('div');
    marker.className = 'disect-marker';
    marker.textContent = ann.id.toString();
    marker.style.cssText = `
      position: absolute; z-index: 2147483647;
      background: ${ann.type === 'move' ? '#f59e0b' : '#2563eb'}; color: white; font-size: 11px;
      width: 20px; height: 20px; display: flex; align-items: center; justify-content: center;
      border-radius: 50%; pointer-events: none; transform: translate(-50%, -50%);
      box-shadow: 0 2px 4px rgba(0,0,0,0.2);
      display: ${markersHidden ? 'none' : 'flex'};
    `;
    
    const rect = el.getBoundingClientRect();
    marker.style.left = `${rect.left + window.scrollX + rect.width}px`;
    marker.style.top = `${rect.top + window.scrollY}px`;
    document.body.appendChild(marker);
  });
}

// --- INIT ---
loadAnnotations();
activate();
window.addEventListener('resize', redrawMarkers);

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === 'toggle-picker') {
    if (!isActive) activate();
    else ui.toolbar.style.display = 'flex';
  }
});