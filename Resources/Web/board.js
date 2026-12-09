(() => {
    const root = document.querySelector('main.editor-card');
    const boardPane = root.querySelector(':scope > .board-pane');
    const slot = name => boardPane.querySelector('[data-slot="' + name + '"]');
    const lanes = slot('lanes');
    const tabs = slot('tabs');
    const overlay = root.querySelector(':scope > #board-overlay');
    const feedback = boardPane.querySelector('.move-feedback');
    const deleteFeedback = boardPane.querySelector('.delete-feedback');
    const newTaskButton = boardPane.querySelector('[data-action="new"]');
    const compact = matchMedia('(max-width: 609px)');
    const names = { todo: '待办', doing: '进行中', done: '已完成' };
    const states = Object.keys(names);
    const priorities = { low: '低', medium: '中', high: '高' };
    const paths = {
        plus: '<path d="M10 4v12M4 10h12"/>',
        tag: '<path d="M3.2 4.7c0-.8.6-1.4 1.4-1.4H10l6.7 6.7a1.5 1.5 0 0 1 0 2.1l-4.6 4.6a1.5 1.5 0 0 1-2.1 0l-6.8-6.8z"/><circle cx="6.8" cy="6.9" r="1.7" fill="currentColor" stroke="none"/>',
        trash: '<path d="M3.4 5.5h13.2M7.1 5.5V3.8c0-.5.4-.9.9-.9h4c.5 0 .9.4.9.9v1.7M5.3 5.5l.6 10.4c0 .8.6 1.3 1.4 1.3h5.4c.8 0 1.4-.5 1.4-1.3l.6-10.4M8.2 8.3v6.2m3.6-6.2v6.2"/>',
        grip: '<g fill="currentColor" stroke="none"><circle cx="7" cy="4" r="1.4"/><circle cx="13" cy="4" r="1.4"/><circle cx="7" cy="10" r="1.4"/><circle cx="13" cy="10" r="1.4"/>' +
            '<circle cx="7" cy="16" r="1.4"/><circle cx="13" cy="16" r="1.4"/></g>'
    };
    const dragType = 'application/x-menu-note-task';
    const initial = window.__MENU_NOTE_INITIAL__?.board || {};
    const tasks = Array.isArray(initial.tasks) ? initial.tasks.filter(task => task && typeof task.id === 'string' && typeof task.title === 'string' && states.includes(task.state))
        .map(task => ({ id: task.id, title: task.title, state: task.state, priority: normalizePriority(task.priority), description: readDescription(task) })) : [];
    const oldDraft = initial.draft;
    let draft = typeof oldDraft?.title === 'string' ? makeDraft(oldDraft.title, normalizePriority(oldDraft.priority), readDescription(oldDraft)) : null;
    let filter = states.includes(initial.filter) ? initial.filter : 'todo';
    let trigger = null;
    let feedbackTimer;
    let dragging = null;
    let inertRegions = [];
    let closingFade = null;
    const deletions = [];
    const undoDuration = 8000;
    let undoRemaining = 0;
    let undoStarted = null;
    let undoTimer;

    function normalizePriority(value) {
        return Object.hasOwn(priorities, value) ? value : 'medium';
    }

    function readDescription(entry) {
        if (typeof entry.description === 'string') return entry.description;
        return typeof entry.note === 'string' ? entry.note : '';
    }

    function makeDraft(title, priority, description) {
        return title.trim() || description || priority !== 'medium' ? { title, priority, description } : null;
    }

    function announce(message) {
        document.dispatchEvent(new CustomEvent('menu-note-status', { detail: message }));
    }

    function persist(message) {
        try {
            const bridge = window.webkit?.messageHandlers?.menuNoteBoardSave;
            if (!bridge) throw new Error('缺少本地存储');
            const board = { tasks, filter };
            if (draft) board.draft = draft;
            bridge.postMessage(board);
            if (message) announce(message);
        } catch {
            announce('看板尚未保存');
        }
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function icon(name) {
        const className = name === 'tag' ? ' class="priority-tag-icon"' : '';
        return '<svg' + className + ' viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            paths[name] + '</svg>';
    }

    function iconButton(className, name, label) {
        const button = element('button', className);
        button.type = 'button';
        button.setAttribute('aria-label', label);
        button.title = label;
        button.innerHTML = icon(name);
        return button;
    }

    function stateIcon(state) {
        const mark = element('span', 'state-icon ' + state);
        mark.setAttribute('aria-hidden', 'true');
        return mark;
    }

    function priorityTag(className, value) {
        const tag = element('span', className);
        tag.innerHTML = icon('tag');
        tag.append(element('span', '', priorities[value]));
        return tag;
    }

    function taskCard(task) {
        const card = element('article', 'task-card');
        card.dataset.task = task.id;
        card.draggable = true;
        const main = element('button', 'task-main');
        main.type = 'button';
        const title = element('span', 'task-title', task.title);
        title.title = task.title;
        const copy = element('span', 'task-copy');
        copy.append(title);
        if (task.description.trim()) {
            copy.append(element('span', 'task-description', task.description));
            main.setAttribute('aria-description', task.description);
        }
        const priority = priorityTag('task-priority', task.priority);
        priority.dataset.priority = task.priority;
        const priorityLabel = priority.textContent + '优先级';
        priority.title = priorityLabel;
        main.setAttribute('aria-label', '编辑任务：' + task.title + '，' + priorityLabel);
        main.append(copy, priority);
        const grip = iconButton('task-grip', 'grip', '拖动任务：' + task.title);
        grip.draggable = true;
        grip.setAttribute('aria-pressed', 'false');
        grip.setAttribute('aria-description', '按空格或回车拾取，使用左右方向键选择状态，再按空格或回车放下。按 Esc 取消。');
        grip.title = '拖动以更改状态，键盘可用空格拾取，左右键选择，空格放下';
        card.append(main, grip);
        return card;
    }

    function showFilter(state) {
        filter = state;
        for (const tab of tabs.children) {
            const active = tab.dataset.filter === state;
            tab.classList.toggle('is-selected', active);
            tab.setAttribute('aria-pressed', String(active));
        }
        for (const lane of lanes.children) lane.classList.toggle('is-selected', lane.dataset.state === state);
    }

    function render() {
        const scroll = new Map([...lanes.children].map(lane => [lane.dataset.state, lane.querySelector('.task-list').scrollTop]));
        tabs.replaceChildren();
        lanes.replaceChildren();
        for (const state of states) {
            const group = tasks.filter(task => task.state === state);
            const tab = element('button', '');
            tab.type = 'button';
            tab.dataset.filter = state;
            tab.append(stateIcon(state), element('span', '', names[state]), element('span', 'count', group.length));
            tabs.append(tab);
            const lane = element('section', 'lane');
            lane.dataset.state = state;
            lane.classList.toggle('is-selected', state === filter);
            lane.setAttribute('aria-label', names[state]);
            const header = element('div', 'lane-header');
            header.append(stateIcon(state), element('h3', '', names[state]), element('span', 'count', group.length));
            if (state === 'todo') header.append(iconButton('lane-add', 'plus', '新建待办任务'));
            const list = element('div', 'task-list');
            for (const task of group) list.append(taskCard(task));
            if (!group.length) {
                list.append(element('p', 'empty-lane', '暂无' + names[state] + '任务'));
                if (state === 'todo') {
                    const create = element('button', 'empty-add', '新建任务');
                    create.type = 'button';
                    list.append(create);
                }
            }
            lane.append(header, list);
            lanes.append(lane);
            list.scrollTop = scroll.get(state) || 0;
        }
        const done = tasks.filter(task => task.state === 'done').length;
        slot('total').textContent = tasks.length + ' 项任务';
        slot('progress-text').textContent = '已完成 ' + done + ' 项';
        slot('progress').style.width = (tasks.length ? 100 * done / tasks.length : 0) + '%';
        showFilter(filter);
    }

    function focusTarget(target) {
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    function closeOverlay({ restoreFocus = true, discardDraft = false } = {}) {
        const layer = overlay.firstElementChild;
        if (!layer || layer.inert) return;
        if (layer.querySelector('[data-new-task]') && draft) {
            if (discardDraft) {
                draft = null;
                persist();
            } else if (restoreFocus) announce('已保留草稿');
        }
        layer.classList.remove('is-open');
        layer.inert = true;
        for (const region of inertRegions) region.inert = false;
        inertRegions = [];
        const fade = layer.getAnimations().find(animation => animation.transitionProperty === 'opacity');
        closingFade = fade;
        if (fade) {
            const remove = () => { if (closingFade === fade && layer.inert) layer.remove(); };
            fade.finished.then(remove, remove);
        } else layer.remove();
        if (restoreFocus) (trigger?.isConnected ? trigger : newTaskButton).focus({ preventScroll: true });
        trigger = null;
        updateUndoTimer();
    }

    function blockBackground() {
        for (let current = overlay; current !== root; current = current.parentElement) {
            for (const region of current.parentElement.children) {
                if (region !== current && !region.inert) {
                    region.inert = true;
                    inertRegions.push(region);
                }
            }
        }
    }

    function hideFeedback() {
        clearTimeout(feedbackTimer);
        feedback.hidden = true;
        feedback.closest('.board-foot').classList.remove('has-feedback');
    }

    function showFeedback(message, temporary = true) {
        if (deletions.length) {
            announce(message);
            return;
        }
        clearTimeout(feedbackTimer);
        feedback.hidden = false;
        feedback.closest('.board-foot').classList.add('has-feedback');
        feedback.querySelector('[role="status"]').textContent = message;
        if (temporary) feedbackTimer = setTimeout(hideFeedback, 2400);
    }

    function updateUndoTimer(reset = false) {
        clearTimeout(undoTimer);
        if (undoStarted !== null) undoRemaining -= performance.now() - undoStarted;
        undoStarted = null;
        if (reset) undoRemaining = undoDuration;
        if (!deletions.length || document.body.dataset.page !== 'board' || document.hidden || deleteFeedback.matches(':hover,:focus-within') || overlay.querySelector('.scrim:not([inert])')) return;
        undoStarted = performance.now();
        undoTimer = setTimeout(() => {
            deletions.length = 0;
            undoStarted = null;
            deleteFeedback.hidden = true;
            deleteFeedback.closest('.board-foot').classList.remove('has-deletion');
        }, Math.max(0, undoRemaining));
    }

    function showDeletion() {
        hideFeedback();
        const last = deletions.at(-1);
        deleteFeedback.hidden = !last;
        deleteFeedback.closest('.board-foot').classList.toggle('has-deletion', !!last);
        if (last) deleteFeedback.querySelector('[role="status"]').textContent = '已删除「' + last.task.title + '」';
        updateUndoTimer(true);
    }

    function findCard(id) {
        return [...lanes.querySelectorAll('.task-card')].find(card => card.dataset.task === id);
    }

    function deleteTask(id) {
        const index = tasks.findIndex(task => task.id === id);
        if (index < 0) return;
        const task = tasks[index];
        const siblings = tasks.filter(item => item.state === task.state);
        const position = siblings.indexOf(task);
        const neighbor = siblings[position + 1] || siblings[position - 1];
        deletions.push({ task, nextId: tasks[index + 1]?.id });
        tasks.splice(index, 1);
        closeOverlay({ restoreFocus: false });
        render();
        persist('已保存');
        showDeletion();
        const fallback = compact.matches ? tabs.querySelector('[aria-pressed="true"]') : newTaskButton;
        focusTarget(findCard(neighbor?.id)?.querySelector('.task-main') || fallback);
    }

    function undoDelete() {
        const last = deletions.pop();
        if (!last) return;
        const index = tasks.findIndex(task => task.id === last.nextId);
        tasks.splice(index < 0 ? tasks.length : index, 0, last.task);
        if (compact.matches) filter = last.task.state;
        render();
        persist('已恢复任务');
        showDeletion();
        if (deletions.length) {
            focusTarget(deleteFeedback.querySelector('[data-undo-delete]'));
        } else {
            focusTarget(findCard(last.task.id)?.querySelector('.task-main'));
            showFeedback('已恢复「' + last.task.title + '」');
        }
    }

    function openForm(task, button) {
        trigger = button;
        const scrim = overlay.querySelector('.scrim[inert]') || element('div', 'scrim');
        closingFade = null;
        const form = element('form', 'form-panel');
        const heading = task ? '编辑任务' : '新建任务';
        form.setAttribute('role', 'dialog');
        form.setAttribute('aria-modal', 'true');
        form.setAttribute('aria-label', heading);
        form.innerHTML = '<h3></h3><label>任务名称<input name="title" required maxlength="120" autocomplete="off" placeholder="要做什么？"></label>' +
            '<label>描述（选填）<textarea name="description" rows="2" placeholder="补充任务细节"></textarea></label>' +
            '<fieldset class="priority-picker"><legend>优先级</legend><div class="priority-options"></div></fieldset>' +
            '<div class="form-actions"><button type="button" data-dismiss>取消</button><button class="primary" type="submit"></button></div>';
        form.querySelector('h3').textContent = heading;
        const fields = form.elements;
        const values = task || draft || { title: '', priority: 'medium' };
        fields.title.value = values.title;
        fields.description.value = values.description || '';
        const options = form.querySelector('.priority-options');
        for (const value of Object.keys(priorities)) {
            const option = element('label', 'priority-option');
            option.dataset.priority = value;
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'priority';
            radio.value = value;
            radio.checked = value === values.priority;
            const choice = priorityTag('priority-choice', value);
            option.append(radio, choice);
            options.append(option);
        }
        form.querySelector('[type="submit"]').textContent = task ? '保存' : '添加任务';
        if (task) {
            const remove = iconButton('delete-task', 'trash', '删除任务');
            remove.dataset.deleteTask = task.id;
            remove.append('删除');
            form.querySelector('.form-actions').prepend(remove);
        } else {
            form.dataset.newTask = '';
            if (draft) announce('已恢复草稿');
        }
        form.addEventListener('input', () => {
            fields.title.setCustomValidity('');
            if (!task) {
                draft = makeDraft(fields.title.value, fields.priority.value, fields.description.value);
                persist();
            }
        });
        form.addEventListener('submit', event => {
            event.preventDefault();
            const title = fields.title.value.trim();
            if (!title) {
                fields.title.setCustomValidity('请输入任务名称');
                fields.title.reportValidity();
                return;
            }
            const entry = task || { id: crypto.randomUUID(), state: 'todo' };
            Object.assign(entry, { title, priority: fields.priority.value, description: fields.description.value });
            if (!task) {
                tasks.unshift(entry);
                draft = null;
                if (compact.matches) filter = 'todo';
            }
            closeOverlay({ restoreFocus: false });
            render();
            persist(task ? '已保存修改' : '已添加任务');
            focusTarget(findCard(entry.id)?.querySelector('.task-main'));
        });
        scrim.replaceChildren(form);
        if (!scrim.isConnected) overlay.replaceChildren(scrim);
        scrim.inert = false;
        blockBackground();
        updateUndoTimer();
        form.getBoundingClientRect();
        scrim.classList.add('is-open');
        fields.title.focus({ preventScroll: true });
    }

    root.addEventListener('click', event => {
        if (document.body.dataset.page !== 'board') return;
        const target = event.target;
        if (target.closest('[data-dismiss]')) return closeOverlay({ discardDraft: true });
        if (target.matches('.scrim')) return closeOverlay();
        const button = target.closest('button');
        if (!button) return;
        if (button.matches('[data-delete-task]')) return deleteTask(button.dataset.deleteTask);
        if (button.matches('[data-undo-delete]')) return undoDelete();
        if (button.matches('[data-filter]') && filter !== button.dataset.filter) {
            showFilter(button.dataset.filter);
            persist();
            return;
        }
        if (button.matches('[data-action="new"],.lane-add,.empty-add')) {
            return openForm(null, button);
        }
        if (button.matches('.task-grip') && event.detail === 0) {
            toggleKeyboardDrag(button);
        } else if (button.matches('.task-main')) {
            const task = tasks.find(item => item.id === button.closest('.task-card').dataset.task);
            openForm(task, button);
        }
    });

    document.addEventListener('keydown', event => {
        if (document.body.dataset.page !== 'board' || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
        if (event.key === 'Escape' && dragging?.mode === 'pointer') {
            event.stopPropagation();
            return;
        }
        if (overlay.firstElementChild && !overlay.firstElementChild.inert) {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeOverlay();
            } else if (event.key === 'Tab') {
                const controls = [...overlay.querySelectorAll('input,textarea,button')];
                if (event.shiftKey ? document.activeElement === controls[0] : document.activeElement === controls.at(-1)) {
                    event.preventDefault();
                    (event.shiftKey ? controls.at(-1) : controls[0]).focus();
                }
            }
            return;
        }
        const grip = event.target.closest('.task-grip');
        if (grip && !event.metaKey && !event.ctrlKey && !event.altKey && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            if (!event.repeat) toggleKeyboardDrag(grip);
            return;
        }
        if (dragging?.mode === 'keyboard') {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                const index = states.indexOf(dragging.target) + (event.key === 'ArrowLeft' ? -1 : 1);
                setDropTarget(states[Math.max(0, Math.min(index, states.length - 1))]);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                clearDrag();
                showFeedback('已取消拖动');
            }
            return;
        }
        if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.key.toLowerCase() !== 'n' || event.target.closest('input,textarea,select,[contenteditable=true]')) return;
        event.preventDefault();
        newTaskButton.click();
    });

    function clearDrag() {
        if (!dragging) return;
        dragging.card.classList.remove('is-dragging');
        dragging.grip.setAttribute('aria-pressed', 'false');
        boardPane.querySelector('.is-drop-target')?.classList.remove('is-drop-target');
        if (dragging.mode === 'keyboard') hideFeedback();
        dragging = null;
    }

    function startDrag(card, mode) {
        clearDrag();
        hideFeedback();
        const task = tasks.find(item => item.id === card.dataset.task);
        const grip = card.querySelector('.task-grip');
        dragging = { task, card, grip, mode, target: null };
        card.classList.add('is-dragging');
        grip.setAttribute('aria-pressed', 'true');
        if (mode === 'keyboard') setDropTarget(task.state);
    }

    function setDropTarget(state) {
        if (dragging.target === state) return;
        boardPane.querySelector('.is-drop-target')?.classList.remove('is-drop-target');
        dragging.target = state;
        if (!state) return;
        const target = compact.matches ? tabs.querySelector('[data-filter="' + state + '"]') : lanes.querySelector('[data-state="' + state + '"]');
        target.classList.add('is-drop-target');
        if (dragging.mode === 'keyboard') showFeedback('拖动中，目标「' + names[state] + '」', false);
    }

    function dropTask(state) {
        const { task, mode } = dragging;
        clearDrag();
        if (!states.includes(state) || task.state === state) {
            if (mode === 'keyboard') showFeedback('任务仍在「' + names[task.state] + '」');
            return;
        }
        task.state = state;
        if (compact.matches) filter = state;
        render();
        persist('已保存');
        const card = findCard(task.id);
        card.classList.add('move-arrival');
        setTimeout(() => card.classList.remove('move-arrival'), 1000);
        focusTarget(card.querySelector('.task-grip'));
        showFeedback('已移至「' + names[state] + '」');
    }

    function toggleKeyboardDrag(grip) {
        if (dragging?.mode === 'keyboard' && dragging.grip === grip) dropTask(dragging.target);
        else startDrag(grip.closest('.task-card'), 'keyboard');
    }

    function stateAt(target) {
        if (!(target instanceof Element) || !boardPane.contains(target)) return null;
        if (compact.matches) return target.closest('[data-filter]')?.dataset.filter || null;
        return target.closest('.lane')?.dataset.state || null;
    }

    lanes.addEventListener('dragstart', event => {
        const card = event.target.closest('.task-card');
        if (!card || document.body.dataset.page !== 'board' || !event.dataTransfer) return event.preventDefault();
        startDrag(card, 'pointer');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData(dragType, dragging.task.id);
        const bounds = card.getBoundingClientRect();
        event.dataTransfer.setDragImage(card, event.clientX - bounds.left, event.clientY - bounds.top);
    });
    boardPane.addEventListener('dragover', event => {
        if (dragging?.mode !== 'pointer') return;
        const state = stateAt(event.target);
        setDropTarget(state);
        if (!state) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    });
    boardPane.addEventListener('dragleave', event => {
        if (dragging?.mode === 'pointer' && !stateAt(event.relatedTarget)) setDropTarget(null);
    });
    document.addEventListener('drop', event => {
        if (dragging?.mode !== 'pointer') return;
        const state = stateAt(event.target);
        if (!state || event.dataTransfer?.getData(dragType) !== dragging.task.id) return clearDrag();
        event.preventDefault();
        dropTask(state);
    });
    document.addEventListener('dragend', clearDrag);
    document.addEventListener('pointerdown', () => { if (dragging?.mode === 'keyboard') clearDrag(); });
    document.addEventListener('focusout', event => { if (dragging?.mode === 'keyboard' && event.target === dragging.grip) clearDrag(); });
    window.addEventListener('resize', clearDrag);
    window.addEventListener('pagehide', clearDrag);
    window.addEventListener('blur', clearDrag);
    for (const event of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) deleteFeedback.addEventListener(event, () => queueMicrotask(updateUndoTimer));
    document.addEventListener('visibilitychange', () => updateUndoTimer());
    document.addEventListener('menu-note-page', event => {
        updateUndoTimer();
        if (event.detail === 'board') return;
        closeOverlay({ restoreFocus: false });
        clearDrag();
        hideFeedback();
    });
    render();
})();
