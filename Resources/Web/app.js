(() => {
    const bridge = window.webkit?.messageHandlers;
    const initial = window.__MENU_NOTE_INITIAL__ || { html: '' };
    const editor = document.querySelector('#editor');
    const saveStatus = document.querySelector('#save-status');
    const saveStatusText = document.querySelector('#save-status-text');
    const windowModeButton = document.querySelector('#window-mode-button');
    const themeButton = document.querySelector('#theme-button');
    const awakeButton = document.querySelector('#awake-button');
    const finderButton = document.querySelector('#finder-button');
    const linkPopover = document.querySelector('#link-popover');
    const linkInput = document.querySelector('#link-input');
    const linkConfirm = document.querySelector('#link-confirm');
    const colorPopover = document.querySelector('#color-popover');
    const linkCommandButton = document.querySelector('[data-command="link"]');
    const colorCommandButton = document.querySelector('[data-command="color"]');
    const colorButtons = Array.from(colorPopover.querySelectorAll('[data-color]'));
    const pageButtons = document.querySelectorAll('.mode-picker button');
    const notePane = document.querySelector('#note-pane');
    const boardPane = document.querySelector('#board-pane');
    let editorRange = null;
    let statusTimer = null;
    let saveTimer = null;
    let activePopover = null;

    const colorMarkers = {
        default: 'rgb(1, 2, 3)',
        pink: 'rgb(234, 118, 203)',
        mauve: 'rgb(136, 57, 239)',
        red: 'rgb(210, 15, 57)',
        peach: 'rgb(254, 100, 11)',
        green: 'rgb(64, 160, 43)',
        blue: 'rgb(30, 102, 245)',
        maroon: 'rgb(230, 69, 83)'
    };
    const legacyColorNames = { orange: 'peach', purple: 'mauve' };

    editor.innerHTML = typeof initial.html === 'string' ? initial.html : '';
    normalizeColorSpans();
    prepareTodoRows();
    setExpanded(initial.expanded === true);
    setTheme(window.__MENU_NOTE_THEME__ === 'light' ? 'light' : 'dark', false);
    setAwakeEnabled(window.__MENU_NOTE_AWAKE__ === true);
    setFinderExtensionEnabled(window.__MENU_NOTE_FINDER_ENABLED__ === true);
    document.execCommand('styleWithCSS', false, false);
    selectPage(initial.page === 'board' ? 'board' : 'note', false);

    pageButtons.forEach(button => {
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', () => selectPage(button.dataset.page, true));
    });
    document.addEventListener('menu-note-status', event => {
        window.clearTimeout(statusTimer);
        saveStatusText.textContent = event.detail;
        statusTimer = window.setTimeout(() => { saveStatusText.textContent = saveTimer ? '保存中' : '已保存'; }, 2000);
    });

    document.querySelectorAll('[data-command]').forEach((button) => {
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => runCommand(button.dataset.command));
    });

    editor.addEventListener('input', () => {
        normalizeColorSpans();
        prepareTodoRows();
        scheduleSave();
        updateToolbarState();
    });
    editor.addEventListener('keydown', handleEditorKeyDown);
    editor.addEventListener('paste', handlePaste);
    editor.addEventListener('mousedown', (event) => {
        if (event.shiftKey && event.button === 0 && event.target.closest('.todo-row')) event.preventDefault();
    });
    editor.addEventListener('click', handleEditorClick);
    document.addEventListener('selectionchange', () => {
        const selection = window.getSelection();
        if (!notePane.hidden && selection?.rangeCount && editor.contains(selection.getRangeAt(0).commonAncestorContainer)) {
            editorRange = selection.getRangeAt(0).cloneRange();
        }
        updateToolbarState();
    });

    windowModeButton.addEventListener('mousedown', (event) => event.preventDefault());
    windowModeButton.addEventListener('click', () => bridge?.menuNoteWindowMode?.postMessage(windowModeButton.getAttribute('aria-pressed') !== 'true'));
    const shortcutButton = document.querySelector('#shortcut-button');
    if (bridge?.menuNoteShortcutSettings) shortcutButton.addEventListener('click', () => bridge.menuNoteShortcutSettings.postMessage(true));
    else shortcutButton.remove();
    themeButton.addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true));
    awakeButton.addEventListener('click', () => {
        const enabled = awakeButton.getAttribute('aria-pressed') !== 'true';
        setAwakeEnabled(enabled);
        bridge?.menuNoteAwake?.postMessage(enabled);
    });
    finderButton.addEventListener('click', () => bridge?.menuNoteFinder?.postMessage(true));
    document.querySelector('#quit-button').addEventListener('click', () => {
        flushSave();
        bridge?.menuNoteQuit?.postMessage(true);
    });
    linkInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            confirmLink();
        }
    });
    linkConfirm.addEventListener('click', confirmLink);
    colorButtons.forEach((button) => {
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => applyTextColor(button.dataset.color));
    });
    document.addEventListener('mousedown', (event) => {
        if (!event.target.closest('.floating-popover, [data-command="link"], [data-command="color"]')) closeEditorPopover();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !activePopover || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        closeEditorPopover();
    });
    // The editor and board consume Escape first when a dialog or drag is active.
    window.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        if (!bridge?.menuNoteDismiss) return;
        event.preventDefault();
        if (event.repeat) return;
        if (saveTimer) flushSave();
        bridge.menuNoteDismiss.postMessage(true);
    });

    function runCommand(command) {
        if (command === 'todo') {
            insertTodo();
        } else if (command === 'code') {
            toggleInlineCode();
        } else if (command === 'link') {
            toggleEditorPopover(linkPopover, linkCommandButton);
        } else if (command === 'color') {
            toggleEditorPopover(colorPopover, colorCommandButton);
        } else if (command === 'quote') {
            toggleQuote();
        } else {
            document.execCommand(command, false);
            editor.focus();
            contentChanged();
        }
    }

    function handleEditorKeyDown(event) {
        if (event.metaKey && event.key.toLowerCase() === 'b') {
            event.preventDefault();
            runCommand('bold');
            return;
        }
        if (event.metaKey && event.key.toLowerCase() === 'i') {
            event.preventDefault();
            runCommand('italic');
            return;
        }
        if (event.metaKey && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            toggleEditorPopover(linkPopover, linkCommandButton);
            return;
        }

        const checkboxRow = event.target.closest('.todo-check')?.closest('.todo-row');
        if (checkboxRow) {
            if (event.shiftKey && (event.key === ' ' || event.key === 'Enter')) {
                event.preventDefault();
                if (!event.repeat) toggleTodo(checkboxRow, true);
            }
            return;
        }

        const todoText = todoTextAtSelection();
        if (!todoText) return;
        if (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.altKey && !event.ctrlKey) {
            event.preventDefault();
            splitTodoRow(todoText);
        } else if (event.key === 'Backspace' && caretIsAtStart(todoText)) {
            event.preventDefault();
            convertTodoToParagraph(todoText.closest('.todo-row'));
        }
    }

    function handlePaste(event) {
        event.preventDefault();
        const text = event.clipboardData?.getData('text/plain') || '';
        document.execCommand('insertText', false, text);
    }

    function handleEditorClick(event) {
        const row = event.target.closest('.todo-row');
        if (row && (event.shiftKey || event.target.closest('.todo-check'))) {
            event.preventDefault();
            toggleTodo(row, event.shiftKey);
            return;
        }
        if (event.target.closest('a')) event.preventDefault();
    }

    function toggleTodo(row, toggleProgress) {
        const checked = row.dataset.checked;
        if (toggleProgress) {
            row.dataset.checked = checked === 'mixed' ? 'false' : 'mixed';
        } else {
            row.dataset.checked = String(checked !== 'true');
        }
        contentChanged();
    }

    function insertTodo() {
        editor.focus();
        const selection = window.getSelection();
        const selectedText = selection?.toString().trim() || '';
        const lines = selectedText ? selectedText.split(/\n+/).filter(Boolean) : [''];
        const token = `todo-${Date.now().toString(36)}`;
        const rows = lines.map(() => todoHTML(false, token)).join('');
        document.execCommand('insertHTML', false, rows);
        const inserted = [...editor.querySelectorAll(`[data-focus-token="${token}"]`)];
        inserted.forEach((row, index) => {
            const text = document.createElement('span');
            text.className = 'todo-text';
            text.textContent = lines[index];
            ensureEditableContent(text);
            row.append(text);
            row.removeAttribute('data-focus-token');
        });
        prepareTodoRows();
        const target = inserted.at(-1)?.querySelector('.todo-text');
        if (target) placeCaretAtEnd(target);
        contentChanged();
    }

    function splitTodoRow(todoText) {
        const selection = window.getSelection();
        if (!selection?.rangeCount) return;
        const range = selection.getRangeAt(0);
        if (!range.collapsed) range.deleteContents();

        if (!todoText.textContent.trim() && caretIsAtStart(todoText)) {
            convertTodoToParagraph(todoText.closest('.todo-row'));
            return;
        }

        const tailRange = document.createRange();
        tailRange.setStart(range.startContainer, range.startOffset);
        tailRange.setEnd(todoText, todoText.childNodes.length);
        const tail = tailRange.extractContents();
        ensureEditableContent(todoText);

        const newRow = createTodoRow(false);
        const newText = newRow.querySelector('.todo-text');
        newText.replaceChildren(tail);
        ensureEditableContent(newText);
        todoText.closest('.todo-row').after(newRow);
        placeCaretAtStart(newText);
        contentChanged();
    }

    function convertTodoToParagraph(row) {
        if (!row) return;
        const paragraph = document.createElement('div');
        const text = row.querySelector('.todo-text');
        while (text?.firstChild) paragraph.append(text.firstChild);
        ensureEditableContent(paragraph);
        row.replaceWith(paragraph);
        placeCaretAtStart(paragraph);
        contentChanged();
    }

    function createTodoRow(checked) {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = todoHTML(checked);
        return wrapper.firstElementChild;
    }

    function todoHTML(checked, focusToken = '') {
        // WebKit can move inline text out of a block inserted in a formatted paragraph. Fill the row after the native undoable insertion.
        const token = focusToken ? ` data-focus-token="${focusToken}"` : '';
        const text = focusToken ? '' : '<span class="todo-text"><br></span>';
        const label = checked ? '标记为未完成' : '标记为已完成';
        return [
            `<div class="todo-row" data-checked="${checked}"${token}>`,
            `<button class="todo-check" type="button" contenteditable="false" role="checkbox" aria-checked="${checked}" aria-label="${label}"></button>`,
            `${text}</div>`
        ].join('');
    }

    function prepareTodoRows() {
        editor.querySelectorAll('.todo-row').forEach((row) => {
            const checked = ['true', 'mixed'].includes(row.dataset.checked) ? row.dataset.checked : 'false';
            row.dataset.checked = checked;
            const check = row.querySelector('.todo-check');
            if (check) {
                const label = checked === 'mixed' ? '进行中，标记为已完成' : checked === 'true' ? '标记为未完成' : '标记为已完成';
                check.contentEditable = 'false';
                check.setAttribute('role', 'checkbox');
                check.setAttribute('aria-checked', checked);
                check.setAttribute('aria-label', label);
                check.setAttribute('aria-keyshortcuts', 'Shift+Space Shift+Enter');
                check.title = `${label}（${checked === 'mixed' ? '⇧ 点击取消进行中' : '⇧ 点击标记为进行中'}）`;
            }
            const text = row.querySelector('.todo-text');
            if (text) ensureEditableContent(text);
        });
    }

    function toggleInlineCode() {
        editor.focus();
        const selection = window.getSelection();
        if (!selection?.rangeCount) return;
        const range = selection.getRangeAt(0);
        const existing = closestFromNode(range.startContainer, 'code');
        if (existing && editor.contains(existing)) {
            const fragment = document.createDocumentFragment();
            while (existing.firstChild) fragment.append(existing.firstChild);
            existing.replaceWith(fragment);
        } else if (range.collapsed) {
            document.execCommand('insertHTML', false, '<code>代码</code>');
        } else {
            const code = document.createElement('code');
            code.append(range.extractContents());
            range.insertNode(code);
            selectContents(code);
        }
        contentChanged();
    }

    function toggleQuote() {
        editor.focus();
        const selection = window.getSelection();
        const quote = selection?.rangeCount ? closestFromNode(selection.anchorNode, 'blockquote') : null;
        document.execCommand('formatBlock', false, quote ? 'div' : 'blockquote');
        contentChanged();
    }

    function confirmLink() {
        if (activePopover?.panel !== linkPopover) return;
        const range = activePopover.range;
        const rawValue = linkInput.value.trim();
        closeEditorPopover();
        if (!rawValue) return;
        const href = /^https?:\/\//i.test(rawValue) ? rawValue : `https://${rawValue}`;
        if (range.collapsed) {
            const anchor = document.createElement('a');
            anchor.href = href;
            anchor.textContent = href;
            range.insertNode(anchor);
            const afterLink = document.createRange();
            afterLink.setStartAfter(anchor);
            afterLink.collapse(true);
            replaceSelection(afterLink);
        } else {
            document.execCommand('createLink', false, href);
        }
        contentChanged();
    }

    function applyTextColor(colorName) {
        if (activePopover?.panel !== colorPopover || !colorMarkers[colorName]) return;
        closeEditorPopover();
        document.execCommand('styleWithCSS', false, true);
        document.execCommand('foreColor', false, colorMarkers[colorName]);
        document.execCommand('styleWithCSS', false, false);
        normalizeColorSpans();
        contentChanged();
    }

    function normalizeColorSpans() {
        const markerEntries = Object.entries(colorMarkers).map(([name, value]) => [name, compactColor(value)]);
        editor.querySelectorAll('span[style*="color"]').forEach((span) => {
            const match = markerEntries.find(([, marker]) => compactColor(span.style.color) === marker);
            if (!match) return;
            Array.from(span.classList).filter((name) => name.startsWith('text-color-')).forEach((name) => span.classList.remove(name));
            span.classList.add(`text-color-${match[0]}`);
            span.style.removeProperty('color');
            if (!span.getAttribute('style')) span.removeAttribute('style');
        });
    }

    function compactColor(value) {
        return value.toLowerCase().replace(/\s/g, '');
    }

    function activeTextColor(node) {
        const colorElement = closestFromNode(node, '[class*="text-color-"]');
        const colorClass = Array.from(colorElement?.classList || []).find((name) => name.startsWith('text-color-'));
        const colorName = colorClass ? colorClass.replace('text-color-', '') : 'default';
        return legacyColorNames[colorName] || colorName;
    }

    function updateColorButtons(activeColor) {
        colorButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.color === activeColor)));
    }

    function updateToolbarState() {
        const selection = window.getSelection();
        if (!selection?.rangeCount || !editor.contains(selection.anchorNode)) return;
        const states = {
            bold: document.queryCommandState('bold'),
            italic: document.queryCommandState('italic'),
            strikeThrough: document.queryCommandState('strikeThrough'),
            insertUnorderedList: document.queryCommandState('insertUnorderedList'),
            insertOrderedList: document.queryCommandState('insertOrderedList'),
            code: Boolean(closestFromNode(selection.anchorNode, 'code')),
            quote: Boolean(closestFromNode(selection.anchorNode, 'blockquote')),
            todo: Boolean(closestFromNode(selection.anchorNode, '.todo-row'))
        };
        Object.entries(states).forEach(([command, active]) => {
            document.querySelector(`[data-command="${command}"]`)?.setAttribute('aria-pressed', String(active));
        });
        const textColor = activeTextColor(selection.anchorNode);
        colorCommandButton.setAttribute('aria-pressed', String(textColor !== 'default'));
        colorCommandButton.dataset.activeColor = textColor;
        updateColorButtons(textColor);
    }

    function contentChanged() {
        editor.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function scheduleSave() {
        window.clearTimeout(statusTimer);
        saveStatusText.textContent = '保存中';
        saveStatus.classList.add('saving');
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(flushSave, 180);
    }

    function flushSave() {
        window.clearTimeout(saveTimer);
        saveTimer = null;
        bridge?.menuNoteSave?.postMessage({ html: editor.innerHTML });
        saveStatusText.textContent = '已保存';
        saveStatus.classList.remove('saving');
    }

    function setTheme(theme, notifyHost) {
        document.documentElement.dataset.theme = theme;
        themeButton.setAttribute('aria-label', theme === 'dark' ? '切换为浅色模式' : '切换为深色模式');
        themeButton.title = theme === 'dark' ? '切换为浅色模式' : '切换为深色模式';
        if (notifyHost) bridge?.menuNoteTheme?.postMessage(theme);
    }

    function toggleEditorPopover(panel, trigger) {
        if (activePopover?.panel === panel) {
            closeEditorPopover();
            return;
        }
        closeEditorPopover(true);
        editor.focus({ preventScroll: true });
        const selection = window.getSelection();
        if (!selection?.rangeCount || !editor.contains(selection.anchorNode)) return;
        activePopover = { panel, trigger, range: selection.getRangeAt(0).cloneRange() };
        const other = panel === linkPopover ? colorPopover : linkPopover;
        other.hidden = true;
        panel.hidden = false;
        panel.inert = false;
        // Resolve the entry style before activating its transition in the same frame.
        panel.getBoundingClientRect();
        panel.dataset.open = 'true';
        trigger.setAttribute('aria-expanded', 'true');
        if (panel === linkPopover) {
            linkInput.value = '';
            linkInput.focus({ preventScroll: true });
        } else {
            updateColorButtons(activeTextColor(selection.anchorNode));
            colorPopover.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        }
    }

    function closeEditorPopover(immediate = false, restoreFocus = true) {
        if (!activePopover) return;
        const { panel, trigger, range } = activePopover;
        activePopover = null;
        trigger.setAttribute('aria-expanded', 'false');
        if (restoreFocus && editor.contains(range.commonAncestorContainer)) replaceSelection(range);
        panel.inert = true;
        panel.dataset.open = 'false';
        const fade = !immediate && panel.getAnimations().find(animation => animation.transitionProperty === 'opacity');
        if (fade) {
            fade.finished.then(() => { if (panel.inert) panel.hidden = true; }, () => {});
        } else {
            panel.hidden = true;
        }
    }

    function selectPage(page, fromUser) {
        const showNote = page === 'note';
        if (fromUser && page === document.body.dataset.page) return;
        if (!showNote) {
            if (activePopover) editorRange = activePopover.range.cloneRange();
            closeEditorPopover(true, false);
            if (saveTimer) flushSave();
        }
        document.body.dataset.page = page;
        notePane.hidden = !showNote;
        boardPane.hidden = showNote;
        pageButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.page === page)));
        if (fromUser) bridge?.menuNotePage?.postMessage(page);
        document.dispatchEvent(new CustomEvent('menu-note-page', { detail: page }));
        requestAnimationFrame(() => {
            if (page !== document.body.dataset.page) return;
            if (showNote) {
                if (editorRange && editor.contains(editorRange.commonAncestorContainer)) replaceSelection(editorRange);
                else focusEditorStart();
            } else {
                document.querySelector('.mode-picker [data-page="board"]').focus({ preventScroll: true });
            }
        });
    }

    function setExpanded(expanded) {
        windowModeButton.setAttribute('aria-pressed', String(expanded));
        windowModeButton.title = expanded ? '收起为小窗口' : '展开为居中大窗口';
    }

    function setAwakeEnabled(enabled) {
        const isEnabled = Boolean(enabled);
        awakeButton.setAttribute('aria-pressed', String(isEnabled));
        awakeButton.setAttribute('aria-label', isEnabled ? '停止保持 Mac 唤醒' : '保持 Mac 唤醒');
        awakeButton.title = isEnabled ? '停止保持 Mac 唤醒' : '保持 Mac 唤醒（caffeinate）';
    }

    function setFinderExtensionEnabled(enabled) {
        const isEnabled = Boolean(enabled);
        finderButton.setAttribute('aria-pressed', String(isEnabled));
        finderButton.setAttribute('aria-label', isEnabled ? 'Finder 右键菜单已启用，点击管理' : '启用 Finder 右键菜单');
        finderButton.title = isEnabled ? 'Finder 右键菜单已启用' : '启用 Finder 右键菜单';
    }

    window.__MENU_NOTE_SET_EXPANDED__ = setExpanded;
    window.__MENU_NOTE_SET_AWAKE__ = setAwakeEnabled;
    window.__MENU_NOTE_SET_FINDER_ENABLED__ = setFinderExtensionEnabled;

    function todoTextAtSelection() {
        const selection = window.getSelection();
        if (!selection?.rangeCount) return null;
        const text = closestFromNode(selection.anchorNode, '.todo-text');
        return text && editor.contains(text) ? text : null;
    }

    function closestFromNode(node, selector) {
        const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
        return element?.closest(selector) || null;
    }

    function caretIsAtStart(element) {
        const selection = window.getSelection();
        if (!selection?.rangeCount || !selection.isCollapsed) return false;
        const before = selection.getRangeAt(0).cloneRange();
        before.selectNodeContents(element);
        before.setEnd(selection.anchorNode, selection.anchorOffset);
        return before.toString().length === 0;
    }

    function ensureEditableContent(element) {
        if (!element.textContent && !element.querySelector('br')) element.append(document.createElement('br'));
    }

    function placeCaretAtStart(element) {
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(true);
        replaceSelection(range);
    }

    function placeCaretAtEnd(element) {
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
        replaceSelection(range);
    }

    function selectContents(element) {
        const range = document.createRange();
        range.selectNodeContents(element);
        replaceSelection(range);
    }

    function replaceSelection(range) {
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        editor.focus();
    }

    function focusEditorStart() {
        editor.focus();
        if (!editor.childNodes.length) return;
        placeCaretAtStart(editor.firstElementChild || editor);
    }

})();
